// By creator videos (the By creator page): a creator's video measured ONCE (its frames, filmstrip and style file) in
// the library of the admin who added it. A user gets it as their own reference video when they press Recreate, or when
// they give its id to their AI (any tool that takes a video or reference id): the measured files are copied into their
// library once, so the editor's Reference monitor, the Breakdown tab, get_filmstrip, get_style and compare_to_reference
// all work at once, with nothing measured again. Its id is the short code users copy: 16 letters and digits.
import { randomInt } from "node:crypto";
import { AppError, copyObject, getText, listPrefix, notFound, signGet } from "@rendrr/core";
import { prisma, Prisma, type CreatorReference, type Video } from "@rendrr/db";
import { PREFIX, publicBreakdown, referenceSpec, type FilmstripManifest, type StyleFile } from "@rendrr/shared";
import { analyzeReference } from "./styleFiles";
import { createWaitingEdit } from "./projects";

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // no 0/o, 1/l: easy to read out and type
export const CREATOR_REF_LEN = 16;
/** A creator video's id: exactly 16 lowercase letters and digits, at least one of each. */
export const CREATOR_REF_RE = /^(?=[a-z0-9]*[a-z])(?=[a-z0-9]*[0-9])[a-z0-9]{16}$/;
export const isCreatorRefCode = (s: unknown): s is string => typeof s === "string" && CREATOR_REF_RE.test(s.trim().toLowerCase());

export function newCreatorRefCode(): string {
  for (;;) {
    const s = Array.from({ length: CREATOR_REF_LEN }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    if (CREATOR_REF_RE.test(s)) return s;
  }
}

type WithVideo = CreatorReference & { video: Video };

/** The By creator page's list (open to everyone): each video with its picture and a link to play it. */
export async function listCreatorRefs() {
  const rs = await prisma.creatorReference.findMany({ include: { video: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
  return Promise.all(rs.map((r) => creatorRefOut(r)));
}

export async function creatorRefOut(r: WithVideo) {
  const v = r.video;
  return {
    id: r.id, handle: r.handle, title: r.title, ori: r.ori, views: r.views, recreates: r.recreates, at: r.createdAt.getTime(),
    seconds: Math.round(v.seconds * 100) / 100,
    poster: v.thumbKey ? await signGet(v.thumbKey, 6 * 3600, { contentType: "image/jpeg" }) : null,
    video: v.proxyKey && v.status === "ready" ? await signGet(v.proxyKey, 6 * 3600, { contentType: "video/mp4" }) : null,
  };
}

async function findRef(code: string): Promise<WithVideo> {
  const r = await prisma.creatorReference.findUnique({ where: { id: code.trim().toLowerCase() }, include: { video: true } });
  if (!r) throw notFound("There is no By creator video with that id. Copy it again from the By creator page.");
  return r;
}

// ---------------------------------------------------------------------------------------------
// Admin: add a reference video from their library to the By creator page
// ---------------------------------------------------------------------------------------------
export async function addCreatorRef(adminId: string, i: { videoId: string; handle: string; title: string; views?: string; ori?: string }) {
  const v = await prisma.video.findUnique({ where: { id: i.videoId } });
  if (!v || v.userId !== adminId || v.deletedAt) throw notFound("That video is not in your library.");
  if (v.status !== "ready" || !v.proxyKey) throw new AppError(`"${v.name}" is not ready yet (${v.status}). Add it once it is.`, 409, "not-ready");
  if (await prisma.creatorReference.findUnique({ where: { videoId: v.id } })) throw new AppError("That video is on the By creator page already.", 409, "exists");
  const ori = i.ori || ((v.width ?? 9) > (v.height ?? 16) ? "16:9" : v.width === v.height ? "1:1" : "9:16");
  // Kept for good: a reference here never expires with the 30-day preview copies, and it is a reference, never footage.
  await prisma.video.update({ where: { id: v.id }, data: { kind: "reference", previewExpiresAt: null } });
  let r: WithVideo | null = null;
  for (let k = 0; !r && k < 5; k++) {
    try { r = await prisma.creatorReference.create({ data: { id: newCreatorRefCode(), handle: i.handle.replace(/^@/, "").trim().toLowerCase(), title: i.title.trim(), views: (i.views || "").trim(), ori, videoId: v.id }, include: { video: true } }); }
    catch (e) { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e; }
  }
  if (!r) throw new AppError("Could not make an id for it. Try again.", 500);
  // Broken down once, here: the style file (cuts, text, zooms, sound, key frames). Users get a copy.
  await analyzeReference(adminId, { videoId: v.id }).catch(() => null);
  return creatorRefOut(r);
}

export async function removeCreatorRef(code: string) {
  await prisma.creatorReference.delete({ where: { id: code.trim().toLowerCase() } }).catch(() => { throw notFound("No such By creator video."); });
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// A user's own copy (their reference video), made once
// ---------------------------------------------------------------------------------------------
const copying = new Map<string, Promise<Video>>();

/** The user's reference video for this By creator video: theirs from before, or copied now with every measurement. */
export async function creatorRefToLibrary(userId: string, code: string): Promise<Video> {
  const r = await findRef(code);
  if (r.video.userId === userId) return r.video; // the admin who added it uses the original
  const k = `${userId}:${r.id}`;
  let p = copying.get(k);
  if (!p) { p = copyFor(userId, r).finally(() => copying.delete(k)); copying.set(k, p); }
  return p;
}

async function copyFor(userId: string, r: WithVideo): Promise<Video> {
  const had = await prisma.video.findFirst({ where: { userId, creatorRefId: r.id }, orderBy: { createdAt: "desc" } });
  if (had && had.status === "ready") {
    if (had.deletedAt) return prisma.video.update({ where: { id: had.id }, data: { deletedAt: null } });
    return had;
  }
  const src = await prisma.video.findUniqueOrThrow({ where: { id: r.videoId }, include: { analysis: true } });
  if (src.status !== "ready" || !src.proxyKey) throw new AppError("That By creator video is still being prepared. Try again in a minute.", 409, "not-ready");
  const style = await prisma.styleFile.findFirst({ where: { userId: src.userId, videoId: src.id, status: "ready" }, orderBy: { createdAt: "desc" } });

  const dst = await prisma.video.create({ data: {
    userId, name: `@${r.handle}: ${r.title}`.slice(0, 200), kind: "reference", source: "upload", status: "processing", creatorRefId: r.id,
    seconds: src.seconds, sizeBytes: src.sizeBytes, orientation: src.orientation, fps: src.fps, width: src.width, height: src.height, hasAudio: src.hasAudio,
    originalName: src.originalName, originalSize: src.originalSize, art: src.art, hdr: src.hdr, timecode: src.timecode, previewSizeBytes: src.previewSizeBytes, previewExpiresAt: null,
  } });
  // Every key of the original names its owner and its id: the copy's are the same with the user's and the copy's.
  const rw = (s: string) => s.split(src.id).join(dst.id).split(`/${src.userId}/`).join(`/${userId}/`);
  const rwJson = <T,>(x: T): T => (x == null ? x : JSON.parse(rw(JSON.stringify(x))));
  try {
    const keys = new Set<string>();
    const take = (x: unknown) => { if (typeof x === "string") { if (x.includes(src.id) && /^[\w.\-/]+$/.test(x)) keys.add(x); } else if (Array.isArray(x)) x.forEach(take); else if (x && typeof x === "object") Object.values(x).forEach(take); };
    take([src.proxyKey, src.audioKey, src.thumbKey, src.analysis, style?.data]);
    // Files kept under the video's folder (frames, contact sheets, filmstrips, the deeper measurements).
    for (const pre of Object.values(PREFIX)) for (const base of [`${pre}${src.userId}/${src.id}`, `${pre}${src.id}`]) for (const o of await listPrefix(base, 20_000)) keys.add(o.key);
    const list = [...keys];
    for (let i = 0; i < list.length; i += 24) await Promise.all(list.slice(i, i + 24).map((key) => copyObject(key, rw(key)).catch((e) => { if (key === src.proxyKey) throw e; })));

    const a = src.analysis;
    await prisma.$transaction([
      ...(a ? [prisma.footageAnalysis.create({ data: {
        videoId: dst.id, transcriber: a.transcriber, transcript: rwJson(a.transcript) as never, silences: rwJson(a.silences) as never, sceneCuts: rwJson(a.sceneCuts) as never, keyFrames: rwJson(a.keyFrames) as never,
        musicBeats: (rwJson(a.musicBeats) ?? Prisma.DbNull) as never, faces: (rwJson(a.faces) ?? Prisma.DbNull) as never, ocrText: (rwJson(a.ocrText) ?? Prisma.DbNull) as never, breakdown: (rwJson(a.breakdown) ?? Prisma.DbNull) as never,
        audio: (rwJson(a.audio) ?? Prisma.DbNull) as never, alignment: (rwJson(a.alignment) ?? Prisma.DbNull) as never, vision: (rwJson(a.vision) ?? Prisma.DbNull) as never,
        deepVersion: a.deepVersion, deepError: a.deepError, deepAt: a.deepAt,
      } })] : []),
      ...(style ? [prisma.styleFile.create({ data: { userId, videoId: dst.id, name: `@${r.handle}: ${r.title}`.slice(0, 120), status: "ready", progress: 100, data: rwJson(style.data) as never } })] : []),
      prisma.video.update({ where: { id: dst.id }, data: { status: "ready", proxyKey: src.proxyKey ? rw(src.proxyKey) : null, audioKey: src.audioKey ? rw(src.audioKey) : null, thumbKey: src.thumbKey ? rw(src.thumbKey) : null } }),
    ]);
    // Not measured on the original yet: measure the copy (the Breakdown tab shows it coming).
    if (!style) await analyzeReference(userId, { videoId: dst.id }).catch(() => null);
    return prisma.video.findUniqueOrThrow({ where: { id: dst.id } });
  } catch (e) {
    await prisma.video.delete({ where: { id: dst.id } }).catch(() => {});
    throw new AppError(`Could not bring that By creator video into your library: ${(e as Error).message.slice(0, 200)}`, 502, "copy-failed");
  }
}

/** Recreate on the By creator page: a new edit waiting for the user's footage, this video attached as its reference. */
export async function recreateFromCreatorRef(userId: string, code: string, i: { folderId?: string | null } = {}) {
  const r = await findRef(code);
  const v = await creatorRefToLibrary(userId, r.id);
  const p = await createWaitingEdit(userId, { reference: { kind: "video", id: v.id }, name: `Recreate: ${r.title}`.slice(0, 200), folderId: i.folderId, aspect: r.ori });
  await prisma.creatorReference.update({ where: { id: r.id }, data: { recreates: { increment: 1 } } }).catch(() => {});
  return { project: p, videoId: v.id };
}

/** The ids a tool was sent: a By creator id becomes the user's own reference video (copied the first time). */
export async function swapCreatorRefIds(userId: string, input: Record<string, unknown>): Promise<string[]> {
  const swapped: string[] = [];
  const swap = async (s: unknown) => {
    if (!isCreatorRefCode(s)) return s;
    const own = await prisma.video.findFirst({ where: { id: s, userId }, select: { id: true } });
    if (own) return s;
    const v = await creatorRefToLibrary(userId, s);
    swapped.push(`${s.trim().toLowerCase()} = reference video ${v.id} "${v.name}"`);
    return v.id;
  };
  for (const f of ["videoId", "referenceId"]) if (f in input) input[f] = await swap(input[f]);
  if (Array.isArray(input.edits)) for (const e of input.edits as Record<string, unknown>[]) if (e && e.op === "set_reference" && "videoId" in e) e.videoId = await swap(e.videoId);
  return swapped;
}

/** The By creator videos Rendrr ships with: each a measured reference already in an admin's library. Put on the page at
 *  start when missing (nothing happens once it is there, or when the video is gone). */
const BUILT_IN: { videoId: string; handle: string; title: string; ori: string }[] = [
  { videoId: "cmx8u5l9d00jzo04mqqxbxn8e", handle: "hormozi", title: "Comment TEAMS to get the free $100M Sales Teams Training", ori: "9:16" },
];
export async function seedCreatorRefs(): Promise<number> {
  let added = 0;
  for (const b of BUILT_IN) {
    if (await prisma.creatorReference.findUnique({ where: { videoId: b.videoId } })) continue;
    const v = await prisma.video.findUnique({ where: { id: b.videoId } });
    if (!v || v.deletedAt || v.status !== "ready") continue;
    await prisma.video.update({ where: { id: v.id }, data: { kind: "reference", previewExpiresAt: null } });
    await prisma.creatorReference.create({ data: { id: newCreatorRefCode(), handle: b.handle, title: b.title, ori: b.ori, videoId: v.id } });
    added++;
  }
  return added;
}

/** The side panel of one By creator video (open to everyone): its details, the full breakdown, its frames (the key
 *  frames and the filmstrip's contact sheets) and its recreate spec as code (every cut, text, zoom and sound as rows). */
export async function creatorRefDetail(code: string) {
  const r = await findRef(code);
  const v = r.video;
  const [sf, an] = await Promise.all([
    prisma.styleFile.findFirst({ where: { userId: v.userId, videoId: v.id, status: "ready" }, orderBy: { createdAt: "desc" }, select: { data: true } }),
    prisma.footageAnalysis.findUnique({ where: { videoId: v.id }, select: { keyFrames: true } }),
  ]);
  const data = sf?.data as unknown as StyleFile | undefined;
  const sign = (k: string) => signGet(k, 6 * 3600, { contentType: "image/jpeg" });
  const frames = await Promise.all((((an?.keyFrames as { t: number; key: string }[] | null) || []).filter((f) => f && typeof f.key === "string").slice(0, 24)).map(async (f) => ({ t: Math.round(f.t * 100) / 100, url: await sign(f.key) })));
  // The filmstrip made when it was added (the one covering the most of the video).
  let sheets: { from: number; to: number; url: string }[] = [];
  try {
    const ms = (await listPrefix(`${PREFIX.frames}${v.userId}/${v.id}/`, 2000)).filter((o) => /filmstrip.*\.json$|\.json$/.test(o.key));
    let best: FilmstripManifest | null = null;
    for (const o of ms.slice(0, 20)) {
      try { const m = JSON.parse(await getText(o.key)) as FilmstripManifest; if (Array.isArray(m?.sheets) && (!best || m.to - m.from > best.to - best.from)) best = m; } catch { /* not a filmstrip */ }
    }
    if (best) sheets = await Promise.all(best.sheets.filter((x) => x.key).map(async (x) => ({ from: x.times[0], to: x.times[x.times.length - 1], url: await sign(x.key!) })));
  } catch { /* no filmstrip yet */ }
  return {
    ...(await creatorRefOut(r)),
    width: v.width, height: v.height, fps: v.fps,
    status: data ? "ready" : "measuring",
    breakdown: data ? publicBreakdown(data) : null,
    spec: data ? referenceSpec(data) : null,
    frames, sheets,
  };
}
