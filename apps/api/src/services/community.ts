// The Rendrr community (packages/shared/src/community.ts and the shared contract): profiles with handles, follows, a
// feed of posts with likes and replies, chat channels and DMs with reactions and unread marks, the Creators list and
// the Academy (YouTube lessons an admin adds). Every shape here is the one the contract names.
import { AppError, deleteObject, forbidden, isAdmin, notFound, redis, signGet, signPut, unauthorized } from "@rendrr/core";
import { prisma, Prisma, type ChatMessage, type GalleryItem, type Post, type Profile } from "@rendrr/db";
import {
  CHAT_ATTACHMENT_MAX_BYTES, CHAT_ATTACHMENT_TYPES, COMMUNITY_RATE, COVER_MAX_BYTES, COVER_TYPES, POST_VIDEO_MAX_BYTES, POST_VIDEO_TYPES,
  RESERVED_HANDLES, handleProblem, parseHashtags, parseMentions, slugHandle, youtubeId,
  type AcademyAdd, type ChatInput, type CommunityProfilePatch, type PostInput, type UploadRequest,
} from "@rendrr/shared";
import { randomInt } from "node:crypto";
import type { z } from "zod";
import { templatesOut } from "./marketplace";

const SIGN_SECONDS = 6 * 3600;
const PAGE = 20;
const CHAT_PAGE = 50;
const DAY = 86_400_000;
/** Storage keys of what people upload to the community: covers, feed videos and chat attachments. */
const KEY = { cover: "community/covers/", video: "community/videos/", attachment: "community/attachments/" } as const;
export const LIVE_CHANNEL = "community:live";

// ---------------------------------------------------------------- small helpers

/** Per user, per minute (a Redis counter for the current minute). */
async function rateCheck(userId: string, what: keyof typeof COMMUNITY_RATE) {
  const slot = Math.floor(Date.now() / 60_000);
  const k = `cm:rate:${what}:${userId}:${slot}`;
  const n = await redis().incr(k);
  if (n === 1) await redis().expire(k, 70);
  if (n > COMMUNITY_RATE[what]) throw new AppError("You are going a bit fast. Wait a minute and try again.", 429, "rate-limit");
}

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function dec<T>(s: string | undefined | null): T | null {
  if (!s) return null;
  try { return JSON.parse(Buffer.from(String(s), "base64url").toString("utf8")) as T; } catch { return null; }
}
const sign = (key: string | null | undefined) => (key ? signGet(key, SIGN_SECONDS) : Promise.resolve(null));
/** Explore's aspect names as the community says them. */
export const oriWord = (ori: string | null | undefined): "vertical" | "horizontal" => (ori === "9:16" || ori === "4:5" || ori === "vertical" ? "vertical" : "horizontal");
const VERTICAL = ["9:16", "4:5"];

async function adminCheck(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  return !!u && isAdmin(u);
}

// ---------------------------------------------------------------- uploads

type UploadMeta = { userId: string; purpose: keyof typeof KEY; contentType: string; bytes: number; name: string };
const uploadMetaKey = (key: string) => `cm:upload:${key}`;
const extOf = (contentType: string, name?: string) => {
  const fromName = (name || "").match(/\.([A-Za-z0-9]{1,8})$/)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const map: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav", "audio/x-wav": "wav", "application/pdf": "pdf", "application/zip": "zip", "text/plain": "txt" };
  return map[contentType] || "bin";
};

/** A one-hour link the browser PUTs the file to (the same bucket as everything else), and the key to send back. */
export async function startUpload(userId: string, purpose: keyof typeof KEY, input: z.infer<typeof UploadRequest>) {
  const rules = {
    cover: { types: COVER_TYPES as readonly string[], max: COVER_MAX_BYTES, what: "a PNG, JPG, WebP or GIF picture" },
    video: { types: POST_VIDEO_TYPES as readonly string[], max: POST_VIDEO_MAX_BYTES, what: "an MP4, MOV or WebM video" },
    attachment: { types: CHAT_ATTACHMENT_TYPES as readonly string[], max: CHAT_ATTACHMENT_MAX_BYTES, what: "a picture, video, audio file, PDF, ZIP or text file" },
  }[purpose];
  if (!rules.types.includes(input.contentType)) throw new AppError(`That file type is not supported here. Send ${rules.what}.`, 400, "bad-type");
  if (input.bytes > rules.max) throw new AppError(`That file is too big. The limit is ${Math.round(rules.max / 1024 / 1024)} MB.`, 400, "too-big");
  const name = (input.name || "").replace(/[\\/\r\n\t]/g, "_").slice(0, 200) || "file";
  const key = `${KEY[purpose]}${userId}/${Date.now().toString(36)}${randomInt(1e9).toString(36)}.${extOf(input.contentType, input.name)}`;
  const meta: UploadMeta = { userId, purpose, contentType: input.contentType, bytes: input.bytes, name };
  await redis().set(uploadMetaKey(key), JSON.stringify(meta), "EX", 2 * DAY / 1000);
  return { uploadUrl: await signPut(key, input.contentType, 3600), key };
}

/** The key must be one this user was given for this purpose. */
async function ownUpload(userId: string, purpose: keyof typeof KEY, key: string): Promise<UploadMeta> {
  if (!key.startsWith(`${KEY[purpose]}${userId}/`) || key.includes("..")) throw new AppError("That upload is not one of yours. Upload the file again.", 400, "bad-upload");
  const raw = await redis().get(uploadMetaKey(key));
  const meta = raw ? (JSON.parse(raw) as UploadMeta) : null;
  if (!meta || meta.userId !== userId || meta.purpose !== purpose) throw new AppError("That upload has expired. Upload the file again.", 400, "upload-expired");
  return meta;
}

// ---------------------------------------------------------------- profiles and user cards

/** Is this name really the email's first half (the account was made with no name)? Then it is not used for a handle. */
function nameFromEmail(name: string, email: string) {
  const local = (email || "").split("@")[0].trim().toLowerCase();
  const n = (name || "").trim().toLowerCase();
  return !n || n.includes("@") || (!!local && (n === local || slugHandle(n) === slugHandle(local)));
}
const digits = (n: number) => String(randomInt(10 ** n)).padStart(n, "0");

/** The handle to try on attempt i: the name, the name with a few digits, then "creator" and 4 digits. */
export function handleCandidate(base: string, i: number) {
  const ok = base.length >= 3 && !handleProblem(base);
  if (ok && i === 0) return base;
  if (ok && i <= 3) return `${base}${digits(i === 1 ? 2 : i === 2 ? 3 : 4)}`;
  return i < 14 ? `creator${digits(4)}` : `creator${digits(8)}`;
}

async function createProfile(u: { id: string; name: string; email: string }): Promise<Profile> {
  const base = nameFromEmail(u.name, u.email) ? "" : slugHandle(u.name);
  for (let i = 0; i < 20; i++) {
    const handle = handleCandidate(base, i);
    if (await prisma.profile.findUnique({ where: { handle }, select: { id: true } })) continue;
    try {
      return await prisma.profile.create({ data: { userId: u.id, handle } });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      const have = await prisma.profile.findUnique({ where: { userId: u.id } });
      if (have) return have; // made by another request at the same moment
    }
  }
  throw new AppError("We could not make your profile just now. Please try again.", 500);
}

/** Every given user's profile, made on first use. */
export async function ensureProfiles(userIds: string[]): Promise<Map<string, Profile>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, Profile>();
  if (!ids.length) return out;
  for (const p of await prisma.profile.findMany({ where: { userId: { in: ids } } })) out.set(p.userId, p);
  const missing = ids.filter((id) => !out.has(id));
  if (missing.length) {
    const users = await prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true, email: true } });
    for (const u of users) out.set(u.id, await createProfile(u));
  }
  return out;
}

export type UserCard = { id: string; handle: string; name: string; photo: string | null; bio: string; followers: number; works: number; verified: boolean; isMe: boolean; following: boolean };

/** User cards for these people, as `me` sees them (following: do I follow them). */
export async function cardsFor(userIds: string[], me: string): Promise<Map<string, UserCard>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, UserCard>();
  if (!ids.length) return out;
  const [profiles, users, followers, works, mine] = await Promise.all([
    ensureProfiles(ids),
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, photoKey: true } }),
    prisma.follow.groupBy({ by: ["followingId"], where: { followingId: { in: ids } }, _count: { _all: true } }),
    prisma.galleryItem.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true } }),
    me ? prisma.follow.findMany({ where: { followerId: me, followingId: { in: ids } }, select: { followingId: true } }) : Promise.resolve([] as { followingId: string }[]),
  ]);
  const fc = new Map<string, number>(followers.map((f) => [f.followingId, f._count._all]));
  const wc = new Map<string, number>(works.map((w) => [w.userId, w._count._all]));
  const followed = new Set(mine.map((f) => f.followingId));
  for (const u of users) {
    const p = profiles.get(u.id);
    if (!p) continue;
    out.set(u.id, {
      id: u.id, handle: p.handle, name: u.name || p.handle, photo: await sign(u.photoKey), bio: p.bio,
      followers: fc.get(u.id) ?? 0, works: wc.get(u.id) ?? 0, verified: p.verified, isMe: !!me && u.id === me, following: followed.has(u.id),
    });
  }
  return out;
}
const cardList = async (ids: string[], me: string) => { const m = await cardsFor(ids, me); return ids.map((id) => m.get(id)).filter((c): c is UserCard => !!c); };

async function profileByHandle(handle: string): Promise<Profile> {
  const h = String(handle || "").trim().toLowerCase().replace(/^@/, "");
  const p = /^[a-z0-9_]{1,40}$/.test(h) ? await prisma.profile.findUnique({ where: { handle: h } }) : null;
  if (!p) throw notFound("There is no creator with that handle.");
  return p;
}

/** The full profile of one person, as `me` sees it. */
export async function profileOut(userId: string, me: string) {
  const card = (await cardsFor([userId], me)).get(userId);
  if (!card) throw notFound("There is no creator with that handle.");
  const [p, user, following, followingMe, workLikes, postLikes] = await Promise.all([
    prisma.profile.findUniqueOrThrow({ where: { userId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } }),
    prisma.follow.count({ where: { followerId: userId } }),
    me && me !== userId ? prisma.follow.count({ where: { followerId: userId, followingId: me } }) : Promise.resolve(0),
    prisma.galleryItem.aggregate({ where: { userId }, _sum: { likes: true } }),
    prisma.post.aggregate({ where: { userId }, _sum: { likes: true } }),
  ]);
  const links = (p.links && typeof p.links === "object" && !Array.isArray(p.links) ? p.links : {}) as Record<string, string>;
  return {
    ...card,
    cover: await sign(p.coverKey),
    links: Object.fromEntries(Object.entries(links).filter(([, v]) => typeof v === "string" && v)),
    badges: p.badges,
    memberSince: user.createdAt.getTime(),
    following, // how many people they follow (the contract's Profile.following is a count)
    followersCount: card.followers,
    likes: (workLikes._sum.likes ?? 0) + (postLikes._sum.likes ?? 0),
    followingMe: followingMe > 0,
    followedByMe: card.following, // UserCard.following (do I follow them), kept under its own name on a profile
  };
}

export async function myProfile(me: string) {
  await ensureProfiles([me]);
  return profileOut(me, me);
}

export async function publicProfile(handle: string, me: string) {
  const p = await profileByHandle(handle);
  return profileOut(p.userId, me);
}

export async function patchProfile(me: string, patch: z.infer<typeof CommunityProfilePatch>) {
  const p = (await ensureProfiles([me])).get(me)!;
  const data: Prisma.ProfileUpdateInput = {};
  if (patch.handle !== undefined && patch.handle !== p.handle) {
    const bad = handleProblem(patch.handle);
    if (bad) throw new AppError(bad, 400, RESERVED_HANDLES.has(patch.handle) ? "handle-reserved" : "bad-handle");
    const taken = await prisma.profile.findUnique({ where: { handle: patch.handle }, select: { userId: true } });
    if (taken && taken.userId !== me) throw new AppError("That handle is taken. Try another one.", 409, "handle-taken");
    data.handle = patch.handle;
  }
  if (patch.bio !== undefined) data.bio = patch.bio.trim();
  if (patch.links !== undefined) {
    const links: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch.links)) {
      if (!v) continue;
      if (k === "website" && !/^https?:\/\//i.test(v)) links[k] = `https://${v}`;
      else links[k] = v;
    }
    data.links = links;
  }
  let oldCover: string | null = null;
  if (patch.coverKey !== undefined) {
    if (patch.coverKey === null) { oldCover = p.coverKey; data.coverKey = null; }
    else if (patch.coverKey !== p.coverKey) {
      if (!patch.coverKey.startsWith(`${KEY.cover}${me}/`) || patch.coverKey.includes("..")) throw new AppError("That upload is not one of yours. Upload the picture again.", 400, "bad-upload");
      oldCover = p.coverKey; data.coverKey = patch.coverKey;
    }
  }
  try {
    if (Object.keys(data).length) await prisma.profile.update({ where: { userId: me }, data });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new AppError("That handle is taken. Try another one.", 409, "handle-taken");
    throw e;
  }
  if (patch.name !== undefined) await prisma.user.update({ where: { id: me }, data: { name: patch.name } });
  if (oldCover) void deleteObject(oldCover).catch(() => {});
  return profileOut(me, me);
}

// ---------------------------------------------------------------- follows

export async function follow(me: string, handle: string, on: boolean) {
  const p = await profileByHandle(handle);
  if (p.userId === me) throw new AppError("You cannot follow yourself.", 400, "self");
  await rateCheck(me, "follows");
  if (on) await prisma.follow.createMany({ data: [{ followerId: me, followingId: p.userId }], skipDuplicates: true });
  else await prisma.follow.deleteMany({ where: { followerId: me, followingId: p.userId } });
  return { following: on, followers: await prisma.follow.count({ where: { followingId: p.userId } }) };
}

export async function followList(handle: string, which: "followers" | "following", me: string) {
  const p = await profileByHandle(handle);
  const rows = which === "followers"
    ? (await prisma.follow.findMany({ where: { followingId: p.userId }, orderBy: { createdAt: "desc" }, take: 200, select: { followerId: true } })).map((r) => r.followerId)
    : (await prisma.follow.findMany({ where: { followerId: p.userId }, orderBy: { createdAt: "desc" }, take: 200, select: { followingId: true } })).map((r) => r.followingId);
  return { users: await cardList(rows, me) };
}

// ---------------------------------------------------------------- works and shorts

export async function userWorks(handle: string, me: string, shorts: boolean) {
  const p = await profileByHandle(handle);
  const items = await prisma.galleryItem.findMany({ where: { userId: p.userId, ...(shorts ? { ori: { in: VERTICAL } } : {}) }, orderBy: { createdAt: "desc" }, take: 120 });
  return { items: await templatesOut(items, me) };
}

// ---------------------------------------------------------------- posts

type PostRow = Post & { galleryItem: GalleryItem | null };

export async function postsOut(posts: PostRow[], me: string) {
  const [cards, liked] = await Promise.all([
    cardsFor(posts.map((p) => p.userId), me),
    me && posts.length ? prisma.postLike.findMany({ where: { userId: me, postId: { in: posts.map((p) => p.id) } }, select: { postId: true } }).then((r) => new Set(r.map((x) => x.postId))) : Promise.resolve(new Set<string>()),
  ]);
  const out = [];
  for (const p of posts) {
    const author = cards.get(p.userId);
    if (!author) continue;
    const g = p.galleryItem;
    out.push({
      id: p.id, at: p.createdAt.getTime(), author, text: p.text,
      video: p.videoKey ? { url: (await sign(p.videoKey))!, poster: await sign(p.posterKey), ori: oriWord(p.ori) } : null,
      template: g ? { id: g.id, title: g.title, poster: await sign(g.posterKey), ori: oriWord(g.ori) } : null,
      likes: p.likes, liked: liked.has(p.id), replies: p.replies, parentId: p.parentId, mine: !!me && p.userId === me,
    });
  }
  return out;
}

type TimeCursor = { t: number; id: string };
async function chronological(where: Prisma.PostWhereInput, cursor: string | undefined, me: string) {
  const c = dec<TimeCursor>(cursor);
  const at = c && Number.isFinite(c.t) ? new Date(c.t) : null;
  const rows = await prisma.post.findMany({
    where: at ? { AND: [where, { OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: String(c!.id) } }] }] } : where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PAGE + 1, include: { galleryItem: true },
  });
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return { posts: await postsOut(page, me), next: more && last ? enc({ t: last.createdAt.getTime(), id: last.id }) : null };
}

/** "For you": the newest top-level posts, each lifted a little by its likes (3 hours per e-fold of likes). */
async function forYou(cursor: string | undefined, me: string) {
  const c = dec<{ s: number; id: string }>(cursor);
  const cs = c && Number.isFinite(c.s) ? c.s : null;
  const rows = await prisma.$queryRaw<{ id: string; score: number }[]>`
    SELECT id, score FROM (
      SELECT "id", (extract(epoch from "createdAt")::float8 + 10800.0 * ln(1.0 + "likes")) AS score FROM "Post" WHERE "parentId" IS NULL
    ) p
    WHERE ${cs}::float8 IS NULL OR (p.score, p.id) < (${cs}::float8, ${c ? String(c.id) : ""}::text)
    ORDER BY p.score DESC, p.id DESC LIMIT ${PAGE + 1}`;
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE);
  const found = await prisma.post.findMany({ where: { id: { in: page.map((r) => r.id) } }, include: { galleryItem: true } });
  const byId = new Map(found.map((p) => [p.id, p]));
  const ordered = page.map((r) => byId.get(r.id)).filter((p): p is PostRow => !!p);
  const last = page[page.length - 1];
  return { posts: await postsOut(ordered, me), next: more && last ? enc({ s: Number(last.score), id: last.id }) : null };
}

export async function feed(tab: string, cursor: string | undefined, me: string) {
  if (tab === "following") {
    if (!me) throw unauthorized("Please log in to see the people you follow.");
    const follows = await prisma.follow.findMany({ where: { followerId: me }, select: { followingId: true }, take: 5000 });
    return chronological({ parentId: null, userId: { in: [me, ...follows.map((f) => f.followingId)] } }, cursor, me);
  }
  return forYou(cursor, me);
}

export async function userPosts(handle: string, cursor: string | undefined, me: string) {
  const p = await profileByHandle(handle);
  return chronological({ userId: p.userId, parentId: null }, cursor, me);
}

export async function createPost(me: string, input: z.infer<typeof PostInput>) {
  const text = input.text.trim();
  let videoKey: string | null = null;
  if (input.videoKey) { await ownUpload(me, "video", input.videoKey); videoKey = input.videoKey; }
  let galleryItemId: string | null = null;
  if (input.galleryItemId) {
    const g = await prisma.galleryItem.findUnique({ where: { id: input.galleryItemId }, select: { id: true } });
    if (!g) throw notFound("That video is not on Explore any more.");
    galleryItemId = g.id;
  }
  if (!text && !videoKey && !galleryItemId) throw new AppError("Write something, or add a video, first.", 400, "empty");
  let parentId: string | null = null;
  if (input.parentId) {
    const parent = await prisma.post.findUnique({ where: { id: input.parentId }, select: { id: true, parentId: true } });
    if (!parent) throw notFound("That post was deleted.");
    parentId = parent.parentId ?? parent.id; // a reply to a reply joins the same thread
  }
  await rateCheck(me, "posts");
  const handles = parseMentions(text);
  const mentions = handles.length ? (await prisma.profile.findMany({ where: { handle: { in: handles } }, select: { handle: true } })).map((m) => m.handle) : [];
  const created = await prisma.$transaction(async (tx) => {
    const p = await tx.post.create({ data: { userId: me, text, videoKey, ori: videoKey ? (input.ori ?? "vertical") : null, galleryItemId, parentId, tags: parseHashtags(text), mentions }, include: { galleryItem: true } });
    if (parentId) await tx.post.update({ where: { id: parentId }, data: { replies: { increment: 1 } } });
    return p;
  });
  return (await postsOut([created], me))[0];
}

export async function getPost(id: string, me: string) {
  const p = await prisma.post.findUnique({ where: { id }, include: { galleryItem: true } });
  if (!p) throw notFound("That post was deleted.");
  const replies = await prisma.post.findMany({ where: { parentId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 300, include: { galleryItem: true } });
  const all = await postsOut([p, ...replies], me);
  return { post: all[0], replies: all.slice(1) };
}

export async function deletePost(id: string, me: string) {
  const p = await prisma.post.findUnique({ where: { id } });
  if (!p) throw notFound("That post was deleted.");
  if (p.userId !== me && !(await adminCheck(me))) throw forbidden("You can only delete your own posts.");
  const videos = (await prisma.post.findMany({ where: { OR: [{ id }, { parentId: id }], videoKey: { not: null } }, select: { videoKey: true, posterKey: true } }));
  await prisma.$transaction(async (tx) => {
    await tx.post.delete({ where: { id } });
    if (p.parentId) await tx.post.updateMany({ where: { id: p.parentId, replies: { gt: 0 } }, data: { replies: { decrement: 1 } } });
  });
  for (const v of videos) { void deleteObject(v.videoKey).catch(() => {}); void deleteObject(v.posterKey).catch(() => {}); }
  return { ok: true };
}

export async function likePost(id: string, me: string, on: boolean) {
  const p = await prisma.post.findUnique({ where: { id }, select: { id: true } });
  if (!p) throw notFound("That post was deleted.");
  if (on) {
    const r = await prisma.postLike.createMany({ data: [{ userId: me, postId: id }], skipDuplicates: true });
    if (r.count) await prisma.post.update({ where: { id }, data: { likes: { increment: 1 } } });
  } else {
    const r = await prisma.postLike.deleteMany({ where: { userId: me, postId: id } });
    if (r.count) await prisma.post.updateMany({ where: { id, likes: { gt: 0 } }, data: { likes: { decrement: 1 } } });
  }
  const after = await prisma.post.findUniqueOrThrow({ where: { id }, select: { likes: true } });
  return { likes: after.likes, liked: on };
}

// ---------------------------------------------------------------- trending, suggestions and creators

type CreatorStats = { likes: number; views: number; followers: number; rising: number; posts: number; works: number; joined: number };

/** Everyone who has published to Explore or posted on the feed, with the numbers the lists sort by. */
async function creatorPool(): Promise<Map<string, CreatorStats>> {
  const since = new Date(Date.now() - 7 * DAY);
  const [works, posts, followers, newFollowers, recentPosts, recentWorks] = await Promise.all([
    prisma.galleryItem.groupBy({ by: ["userId"], _sum: { likes: true, views: true }, _count: { _all: true }, orderBy: { _sum: { likes: "desc" } }, take: 1000 }),
    prisma.post.groupBy({ by: ["userId"], where: { parentId: null }, _sum: { likes: true }, _count: { _all: true }, orderBy: { _sum: { likes: "desc" } }, take: 1000 }),
    prisma.follow.groupBy({ by: ["followingId"], _count: { _all: true } }),
    prisma.follow.groupBy({ by: ["followingId"], where: { createdAt: { gt: since } }, _count: { _all: true } }),
    prisma.post.groupBy({ by: ["userId"], where: { createdAt: { gt: since } }, _sum: { likes: true } }),
    prisma.galleryItem.groupBy({ by: ["userId"], where: { createdAt: { gt: since } }, _sum: { likes: true } }),
  ]);
  const pool = new Map<string, CreatorStats>();
  const get = (id: string) => { let s = pool.get(id); if (!s) { s = { likes: 0, views: 0, followers: 0, rising: 0, posts: 0, works: 0, joined: 0 }; pool.set(id, s); } return s; };
  for (const w of works) { const s = get(w.userId); s.likes += w._sum.likes ?? 0; s.views += w._sum.views ?? 0; s.works = w._count._all; }
  for (const p of posts) { const s = get(p.userId); s.likes += p._sum.likes ?? 0; s.posts = p._count._all; }
  const inPool = (id: string) => pool.get(id);
  for (const f of followers) { const s = inPool(f.followingId); if (s) s.followers = f._count._all; }
  for (const f of newFollowers) { const s = inPool(f.followingId); if (s) s.rising += 3 * f._count._all; }
  for (const p of recentPosts) { const s = inPool(p.userId); if (s) s.rising += p._sum.likes ?? 0; }
  for (const w of recentWorks) { const s = inPool(w.userId); if (s) s.rising += w._sum.likes ?? 0; }
  if (pool.size) {
    const users = await prisma.user.findMany({ where: { id: { in: [...pool.keys()] } }, select: { id: true, createdAt: true } });
    const known = new Set(users.map((u) => u.id));
    for (const u of users) pool.get(u.id)!.joined = u.createdAt.getTime();
    for (const id of [...pool.keys()]) if (!known.has(id)) pool.delete(id);
  }
  return pool;
}

function sortPool(pool: Map<string, CreatorStats>, sort: string): string[] {
  const list = [...pool.entries()];
  const by: Record<string, (a: CreatorStats, b: CreatorStats) => number> = {
    top: (a, b) => b.likes - a.likes || b.followers - a.followers || b.views - a.views || b.joined - a.joined,
    new: (a, b) => b.joined - a.joined,
    rising: (a, b) => b.rising - a.rising || b.likes - a.likes || b.joined - a.joined,
  };
  return list.sort((a, b) => (by[sort] ?? by.top)(a[1], b[1]) || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
}

export async function creators(sort: string, q: string | undefined, me: string) {
  const pool = await creatorPool();
  let ids = sortPool(pool, sort);
  const query = (q || "").trim().toLowerCase().replace(/^@/, "").slice(0, 60);
  if (query) {
    const profiles = await ensureProfiles(ids);
    const names = new Map<string, string>((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name.toLowerCase()]));
    ids = ids.filter((id) => profiles.get(id)?.handle.includes(query) || names.get(id)?.includes(query));
  }
  ids = ids.slice(0, 60);
  const profiles = await ensureProfiles(ids);
  const [cards, works] = await Promise.all([
    cardsFor(ids, me),
    ids.length ? prisma.galleryItem.findMany({ where: { userId: { in: ids } }, orderBy: [{ likes: "desc" }, { createdAt: "desc" }], select: { id: true, userId: true, posterKey: true, ori: true }, take: 2000 }) : Promise.resolve([] as { id: string; userId: string; posterKey: string | null; ori: string }[]),
  ]);
  const top = new Map<string, typeof works>();
  for (const w of works) { const l = top.get(w.userId) ?? []; if (l.length < 3) l.push(w); top.set(w.userId, l); }
  const out = [];
  for (const id of ids) {
    const card = cards.get(id), s = pool.get(id)!;
    if (!card) continue;
    out.push({
      ...card, likes: s.likes, views: s.views, cover: await sign(profiles.get(id)?.coverKey),
      topWorks: await Promise.all((top.get(id) ?? []).map(async (w) => ({ id: w.id, poster: await sign(w.posterKey), ori: oriWord(w.ori) }))),
    });
  }
  return { creators: out };
}

export async function trending(me: string) {
  const since = new Date(Date.now() - 7 * DAY);
  const tags = await prisma.$queryRaw<{ tag: string; posts: number }[]>`
    SELECT t AS tag, count(*)::int AS posts FROM "Post", unnest("tags") AS t
    WHERE "createdAt" > ${since} GROUP BY t ORDER BY posts DESC, t ASC LIMIT 10`;
  const ids = sortPool(await creatorPool(), "rising").filter((id) => id !== me).slice(0, 5);
  return { tags: tags.map((t) => ({ tag: t.tag, posts: Number(t.posts) })), creators: await cardList(ids, me) };
}

export async function suggestions(me: string) {
  const [pool, mine, recent] = await Promise.all([
    creatorPool(),
    prisma.follow.findMany({ where: { followerId: me }, select: { followingId: true }, take: 5000 }),
    prisma.profile.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { userId: true } }),
  ]);
  const skip = new Set([me, ...mine.map((f) => f.followingId)]);
  const ids = sortPool(pool, "top").filter((id) => !skip.has(id));
  for (const r of recent) if (!skip.has(r.userId) && !ids.includes(r.userId)) ids.push(r.userId);
  return { users: await cardList(ids.slice(0, 8), me) };
}

// ---------------------------------------------------------------- chat

type Reaction = { emoji: string; count: number; mine: boolean };
type FullReaction = { emoji: string; count: number; users: string[] };
type MsgRow = ChatMessage & { replyTo: (ChatMessage & { user: { id: string; name: string; profile: { handle: string } | null } }) | null; reactions: { emoji: string; userId: string; createdAt: Date }[] };
const MSG_INCLUDE = { replyTo: { include: { user: { select: { id: true, name: true, profile: { select: { handle: true } } } } } }, reactions: { orderBy: { createdAt: "asc" as const }, select: { emoji: true, userId: true, createdAt: true } } } as const;

function fullReactions(rows: { emoji: string; userId: string }[]): FullReaction[] {
  const m = new Map<string, string[]>();
  for (const r of rows) m.set(r.emoji, [...(m.get(r.emoji) ?? []), r.userId]);
  return [...m.entries()].map(([emoji, users]) => ({ emoji, count: users.length, users }));
}
export const reactionsFor = (full: FullReaction[], me: string): Reaction[] => full.map((r) => ({ emoji: r.emoji, count: r.count, mine: !!me && r.users.includes(me) }));

/** Messages as `me` sees them. With `full`, each one keeps who reacted (for live events; personalised per stream). */
async function messagesOut(msgs: MsgRow[], me: string, full = false) {
  const cards = await cardsFor(msgs.map((m) => m.userId), me);
  if (msgs.some((m) => m.replyTo && !m.replyTo.user.profile)) await ensureProfiles(msgs.filter((m) => m.replyTo && !m.replyTo.user.profile).map((m) => m.replyTo!.userId));
  const out = [];
  for (const m of msgs) {
    const author = cards.get(m.userId);
    if (!author) continue;
    const rt = m.replyTo;
    const rtHandle = rt ? rt.user.profile?.handle ?? (await prisma.profile.findUnique({ where: { userId: rt.userId }, select: { handle: true } }))?.handle ?? "" : "";
    const fr = fullReactions(m.reactions);
    out.push({
      id: m.id, at: m.createdAt.getTime(), author, text: m.text, mentions: m.mentions,
      replyTo: rt ? { id: rt.id, author: { handle: rtHandle, name: rt.user.name || rtHandle }, text: rt.text.slice(0, 300) } : null,
      attachment: m.attachmentKey ? { url: (await sign(m.attachmentKey))!, name: m.attachmentName || "file", kind: (m.attachmentKind || "file") as "image" | "video" | "file", size: m.attachmentSize ?? 0 } : null,
      reactions: full ? fr : reactionsFor(fr, me),
      mine: !!me && m.userId === me, edited: !!m.editedAt,
    });
  }
  return out;
}

/** Live events go to every open /chat/live stream; `to` limits a DM's events to its two people. */
async function publish(evt: Record<string, unknown> & { type: string }, to: string[] | null) {
  await redis().publish(LIVE_CHANNEL, JSON.stringify({ ...evt, to })).catch(() => {});
}

/** One live event as this listener sees it (null when it is not for them). */
export function personalize(raw: string, me: string): Record<string, unknown> | null {
  let e: Record<string, unknown> & { to?: string[] | null };
  try { e = JSON.parse(raw); } catch { return null; }
  if (Array.isArray(e.to) && !e.to.includes(me)) return null;
  const { to: _to, ...evt } = e;
  const fix = (m: Record<string, unknown>) => {
    const author = { ...(m.author as Record<string, unknown>) };
    author.isMe = author.id === me;
    author.following = false;
    return { ...m, author, mine: author.id === me, reactions: reactionsFor((m.reactions as FullReaction[]) || [], me) };
  };
  if ((evt.type === "message" || evt.type === "edit") && evt.message) return { ...evt, message: fix(evt.message as Record<string, unknown>) };
  if (evt.type === "react") return { ...evt, reactions: reactionsFor((evt.reactions as FullReaction[]) || [], me) };
  return evt;
}

async function channelBySlug(slug: string) {
  const c = await prisma.channel.findUnique({ where: { slug: String(slug || "").toLowerCase() } });
  if (!c) throw notFound("That channel does not exist.");
  return c;
}
async function dmFor(id: string, me: string) {
  const d = await prisma.dmThread.findUnique({ where: { id } });
  if (!d || (d.userAId !== me && d.userBId !== me)) throw notFound("That conversation does not exist.");
  return d;
}
const readKey = { channel: (id: string) => `c:${id}`, dm: (id: string) => `d:${id}` };
async function markRead(me: string, key: string) {
  await prisma.chatRead.upsert({ where: { userId_key: { userId: me, key } }, create: { userId: me, key, lastReadAt: new Date() }, update: { lastReadAt: new Date() } });
}

async function dmOut(d: { id: string; userAId: string; userBId: string }, me: string, reads?: Map<string, Date>) {
  const other = d.userAId === me ? d.userBId : d.userAId;
  const [card, last, read] = await Promise.all([
    cardsFor([other], me).then((m) => m.get(other)!),
    prisma.chatMessage.findFirst({ where: { dmId: d.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    reads ? Promise.resolve(reads.get(readKey.dm(d.id)) ?? null) : prisma.chatRead.findUnique({ where: { userId_key: { userId: me, key: readKey.dm(d.id) } } }).then((r) => r?.lastReadAt ?? null),
  ]);
  const unread = await prisma.chatMessage.count({ where: { dmId: d.id, userId: { not: me }, ...(read ? { createdAt: { gt: read } } : {}) } });
  return { id: d.id, other: card, last: last ? { text: last.text || (last.attachmentName ? `Sent ${last.attachmentName}` : ""), at: last.createdAt.getTime(), mine: last.userId === me } : null, unread };
}

export async function channelsList(me: string) {
  const profile = (await ensureProfiles([me])).get(me)!;
  const [channels, reads, threads] = await Promise.all([
    prisma.channel.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    prisma.chatRead.findMany({ where: { userId: me } }),
    prisma.dmThread.findMany({ where: { OR: [{ userAId: me }, { userBId: me }] }, orderBy: { lastAt: "desc" }, take: 50 }),
  ]);
  const readAt = new Map<string, Date>(reads.map((r) => [r.key, r.lastReadAt]));
  const outChannels = await Promise.all(channels.map(async (c) => ({
    id: c.id, slug: c.slug, name: c.name, topic: c.topic, kind: (c.kind === "announce" ? "announce" : "text") as "text" | "announce", position: c.position,
    unread: await prisma.chatMessage.count({ where: { channelId: c.id, userId: { not: me }, createdAt: { gt: readAt.get(readKey.channel(c.id)) ?? profile.createdAt } } }),
  })));
  const dms = await Promise.all(threads.map((t) => dmOut(t, me, readAt)));
  return { channels: outChannels, dms };
}

async function pageOfMessages(where: Prisma.ChatMessageWhereInput, before: string | undefined, me: string) {
  let w: Prisma.ChatMessageWhereInput = where;
  if (before) {
    const b = await prisma.chatMessage.findUnique({ where: { id: before }, select: { createdAt: true, id: true } });
    if (b) w = { AND: [where, { OR: [{ createdAt: { lt: b.createdAt } }, { createdAt: b.createdAt, id: { lt: b.id } }] }] };
  }
  const rows = await prisma.chatMessage.findMany({ where: w, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: CHAT_PAGE + 1, include: MSG_INCLUDE });
  const more = rows.length > CHAT_PAGE;
  const page = rows.slice(0, CHAT_PAGE).reverse();
  return { messages: await messagesOut(page as MsgRow[], me), more };
}

export async function channelMessages(slug: string, before: string | undefined, me: string) {
  const c = await channelBySlug(slug);
  const r = await pageOfMessages({ channelId: c.id }, before, me);
  if (!before) await markRead(me, readKey.channel(c.id));
  return r;
}

export async function dmMessages(id: string, before: string | undefined, me: string) {
  const d = await dmFor(id, me);
  const r = await pageOfMessages({ dmId: d.id }, before, me);
  if (!before) await markRead(me, readKey.dm(d.id));
  return r;
}

async function sendMessage(me: string, where: { channelId: string; slug: string } | { dmId: string; to: string[] }, input: z.infer<typeof ChatInput>) {
  const text = input.text.trim();
  let attachment: { key: string; name: string; kind: string; size: number } | null = null;
  if (input.attachmentKey) {
    const meta = await ownUpload(me, "attachment", input.attachmentKey);
    const kind = meta.contentType.startsWith("image/") ? "image" : meta.contentType.startsWith("video/") ? "video" : "file";
    attachment = { key: input.attachmentKey, name: (input.attachmentName || meta.name || "file").slice(0, 200), kind, size: meta.bytes };
  }
  if (!text && !attachment) throw new AppError("Write something first.", 400, "empty");
  let replyToId: string | null = null;
  if (input.replyToId) {
    const r = await prisma.chatMessage.findUnique({ where: { id: input.replyToId }, select: { id: true, channelId: true, dmId: true } });
    const same = r && ("channelId" in where ? r.channelId === where.channelId : r.dmId === where.dmId);
    if (!same) throw notFound("The message you replied to was deleted.");
    replyToId = r!.id;
  }
  await rateCheck(me, "chat");
  const handles = parseMentions(text);
  const mentions = handles.length ? (await prisma.profile.findMany({ where: { handle: { in: handles } }, select: { handle: true } })).map((m) => m.handle) : [];
  const created = await prisma.chatMessage.create({
    data: {
      userId: me, text, mentions, replyToId,
      ...("channelId" in where ? { channelId: where.channelId } : { dmId: where.dmId }),
      ...(attachment ? { attachmentKey: attachment.key, attachmentName: attachment.name, attachmentKind: attachment.kind, attachmentSize: attachment.size } : {}),
    },
    include: MSG_INCLUDE,
  });
  if ("dmId" in where) await prisma.dmThread.update({ where: { id: where.dmId }, data: { lastAt: created.createdAt } });
  await markRead(me, "channelId" in where ? readKey.channel(where.channelId) : readKey.dm(where.dmId));
  const [live] = await messagesOut([created as MsgRow], "", true);
  if (live) await publish({ type: "message", where: "channelId" in where ? `channel:${where.slug}` : `dm:${where.dmId}`, message: live }, "dmId" in where ? where.to : null);
  return (await messagesOut([created as MsgRow], me))[0];
}

export async function postToChannel(me: string, slug: string, input: z.infer<typeof ChatInput>) {
  const c = await channelBySlug(slug);
  if (c.kind === "announce" && !(await adminCheck(me))) throw forbidden("Only the Rendrr team posts in announcements.");
  return sendMessage(me, { channelId: c.id, slug: c.slug }, input);
}

export async function postToDm(me: string, id: string, input: z.infer<typeof ChatInput>) {
  const d = await dmFor(id, me);
  return sendMessage(me, { dmId: d.id, to: [d.userAId, d.userBId] }, input);
}

/** A message `me` can see (any channel, or a DM they are in), with where its live events go. */
async function visibleMessage(id: string, me: string) {
  const m = await prisma.chatMessage.findUnique({ where: { id }, include: { dm: true } });
  if (!m || (m.dm && m.dm.userAId !== me && m.dm.userBId !== me)) throw notFound("That message was deleted.");
  return { m, to: m.dm ? [m.dm.userAId, m.dm.userBId] : null };
}

export async function react(me: string, id: string, emoji: string) {
  const { m, to } = await visibleMessage(id, me);
  const r = await prisma.messageReaction.deleteMany({ where: { messageId: m.id, userId: me, emoji } });
  if (!r.count) {
    if ((await prisma.messageReaction.count({ where: { messageId: m.id, userId: me } })) >= 20) throw new AppError("That is enough reactions on one message.", 400, "too-many");
    await prisma.messageReaction.createMany({ data: [{ messageId: m.id, userId: me, emoji }], skipDuplicates: true });
  }
  const full = fullReactions(await prisma.messageReaction.findMany({ where: { messageId: m.id }, orderBy: { createdAt: "asc" }, select: { emoji: true, userId: true } }));
  await publish({ type: "react", id: m.id, reactions: full }, to);
  return { reactions: reactionsFor(full, me) };
}

export async function editMessage(me: string, id: string, text: string) {
  const { m, to } = await visibleMessage(id, me);
  if (m.userId !== me) throw forbidden("You can only edit your own messages.");
  const handles = parseMentions(text);
  const mentions = handles.length ? (await prisma.profile.findMany({ where: { handle: { in: handles } }, select: { handle: true } })).map((x) => x.handle) : [];
  const u = await prisma.chatMessage.update({ where: { id: m.id }, data: { text: text.trim(), mentions, editedAt: new Date() }, include: MSG_INCLUDE });
  const [live] = await messagesOut([u as MsgRow], "", true);
  if (live) await publish({ type: "edit", message: live }, to);
  return (await messagesOut([u as MsgRow], me))[0];
}

export async function deleteMessage(me: string, id: string) {
  const { m, to } = await visibleMessage(id, me);
  if (m.userId !== me && !(await adminCheck(me))) throw forbidden("You can only delete your own messages.");
  await prisma.chatMessage.delete({ where: { id: m.id } });
  if (m.attachmentKey) void deleteObject(m.attachmentKey).catch(() => {});
  await publish({ type: "delete", id: m.id }, to);
  return { ok: true };
}

export async function openDm(me: string, handle: string) {
  const p = await profileByHandle(handle);
  if (p.userId === me) throw new AppError("You cannot message yourself.", 400, "self");
  const [a, b] = [me, p.userId].sort();
  let d = await prisma.dmThread.findUnique({ where: { userAId_userBId: { userAId: a, userBId: b } } });
  if (!d) {
    try { d = await prisma.dmThread.create({ data: { userAId: a, userBId: b } }); }
    catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      d = await prisma.dmThread.findUniqueOrThrow({ where: { userAId_userBId: { userAId: a, userBId: b } } });
    }
  }
  return dmOut(d, me);
}

// ---------------------------------------------------------------- academy

export function academyOut(v: { id: string; youtubeId: string; title: string; category: string; minutes: number | null; position: number }) {
  return { id: v.id, youtubeId: v.youtubeId, title: v.title, category: v.category, minutes: v.minutes ?? null, position: v.position };
}

export async function academy() {
  const videos = await prisma.academyVideo.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  const categories: string[] = [];
  for (const v of videos) if (!categories.includes(v.category)) categories.push(v.category);
  return { videos: videos.map(academyOut), categories };
}

/** The video's title from YouTube's oEmbed (no key needed); null when YouTube does not answer in time. */
export async function youtubeTitle(id: string): Promise<string | null> {
  try {
    const watch = `https://www.youtube.com/watch?v=${id}`;
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { title?: unknown };
    const t = typeof j.title === "string" ? j.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return t || null;
  } catch {
    return null;
  }
}

export async function addAcademyVideo(me: string, input: z.infer<typeof AcademyAdd>) {
  if (!(await adminCheck(me))) throw forbidden("This is for Rendrr's team.");
  const id = youtubeId(input.url);
  if (!id) throw new AppError("That is not a YouTube video link. Paste a youtube.com/watch, youtu.be or Shorts link.", 400, "bad-url");
  const title = (await youtubeTitle(id)) || input.title?.trim() || "YouTube video";
  const last = await prisma.academyVideo.aggregate({ _max: { position: true } });
  const v = await prisma.academyVideo.create({ data: { youtubeId: id, title, category: input.category, minutes: input.minutes ?? null, position: (last._max.position ?? -1) + 1 } });
  return academyOut(v);
}

export async function deleteAcademyVideo(me: string, id: string) {
  if (!(await adminCheck(me))) throw forbidden("This is for Rendrr's team.");
  const r = await prisma.academyVideo.deleteMany({ where: { id } });
  if (!r.count) throw notFound("That video is already gone.");
  return { ok: true };
}
