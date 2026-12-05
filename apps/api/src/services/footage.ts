// Footage the AI brings in from the chat (add_footage): a video or an image the user gave it (attached to the chat, a
// share link, a file in their Google Drive) goes into their library, and into an edit's Media panel when asked. The file
// is kept by Rendrr as the raw (source "upload"; there is no Drive or computer copy to go back to), its preview made by
// the worker. An image becomes a still clip (STILL_SECONDS) so it plays anywhere a video does.
import { AppError, applyTimelineChange, drive, enqueue, env, features, redis, uploadFile, type ChangeActor, type LinkJob, type ProxyJob } from "@rendrr/core";
import { isPhotosLink, notAVideo, photoUrl, sharedItems, videoUrl, type SharedItem } from "./googlePhotosShare";
import { prisma, type Video } from "@rendrr/db";
import { FOOTAGE_UPLOAD_MAX_BYTES, IMAGE_MAX_BYTES, LINK_KEEP_DAYS, LINK_MAX_SECONDS, LINK_SITE_NAMES, PREFIX, STILL_SECONDS, linkExpiry, socialLink, type VideoKind } from "@rendrr/shared";
import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkDriveFile } from "./driveLibrary";
import { fetchPublicTo } from "./fetchPublic";
import { ensureLibraryFolderPath, findLibraryFolder } from "./libraryFolders";
import { driveIdOf } from "./luts";
import { assertMayAddFootage } from "./billing";

const err = (m: string) => new AppError(m, 400, "bad-footage");
const UPLOAD_SECONDS = 30 * 60;
const uploadKey = (t: string) => `footage-upload:${t}`;
const ART = ["c", "d", "e", "f", "a", "b"];
const GB = (n: number) => `${Math.round(n / 1024 / 1024 / 1024)} GB`;
const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

export type FootageOpts = { name?: string | null; kind?: VideoKind | null; libraryFolder?: string | null; projectId?: string | null; ai?: "claude" | "chatgpt"; aiName?: string;
  /** What the Assets page asked for: "element" keeps a picture as a logo or overlay (transparent); "image" / "video" refuse the other. */
  as?: "video" | "image" | "element" | null;
  /** Where the file came from when it is not the user's computer: google_photos | dropbox | drive | link. */
  origin?: string | null };

/** What a file is, from its first bytes: an image (its type) or, failing that, taken as a video (the worker checks it). */
export function sniff(head: Buffer): { image: false } | { image: true; ext: string; type: string } {
  const s = (a: number, b: number) => head.subarray(a, b).toString("latin1");
  if (head[0] === 0x89 && s(1, 4) === "PNG") return { image: true, ext: "png", type: "image/png" };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { image: true, ext: "jpg", type: "image/jpeg" };
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return { image: true, ext: "webp", type: "image/webp" };
  if (s(0, 4) === "GIF8") return { image: true, ext: "gif", type: "image/gif" };
  if (s(4, 12) === "ftypavif" || s(4, 12) === "ftypheic" || s(4, 12) === "ftypmif1") throw err("HEIC and AVIF pictures are not taken yet: send it as a JPEG or PNG.");
  return { image: false };
}
/** A sound file (music, a voice), from its first bytes: MP3 (ID3 or a frame), AAC, WAV, FLAC, Ogg, M4A. */
export function isAudioHead(head: Buffer): boolean {
  const s = (a: number, b: number) => head.subarray(a, b).toString("latin1");
  if (s(0, 3) === "ID3" || s(0, 4) === "fLaC" || s(0, 4) === "OggS") return true;
  if (s(0, 4) === "RIFF" && s(8, 12) === "WAVE") return true;
  if (s(4, 8) === "ftyp" && ["M4A ", "M4B ", "M4P "].includes(s(8, 12))) return true;
  return head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && head[1] !== 0xff; // an MPEG audio or ADTS frame
}
export const AUDIO_FILE = "That is a sound file (music or a voice), not a video or a picture: add_audio brings it in, then apply_edits add_music{soundId} puts it under the edit (or add_music takes the file itself: url, driveFileId or upload: true).";
const videoExt = (name: string) => (/\.(mp4|mov|m4v|webm|mkv|avi|mts|m2ts|3gp|wmv|mpg|mpeg)$/i.exec(name)?.[1] ?? "mp4").toLowerCase();
const nameOf = (raw: string | null | undefined, fallback: string) => (raw || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200) || fallback;

/** The library folder asked for (id, name or path; a path not there yet is made), or none. */
async function folderOf(userId: string, ref?: string | null): Promise<string | null> {
  if (!ref?.trim()) return null;
  const f = await findLibraryFolder(userId, ref);
  if (f) return f.id;
  if (/^c[a-z0-9]{20,}$/.test(ref.trim())) throw new AppError("That library folder is not there any more. list_footage lists them.", 404, "not-found");
  return (await ensureLibraryFolderPath(userId, ref)).folder.id;
}

/** Puts a video (any status) in an edit's Media panel, as the AI's change (one version with the rest of its change). */
export async function intoEdit(userId: string, projectId: string, videoId: string, o: FootageOpts) {
  const actor: ChangeActor = { kind: o.ai === "chatgpt" ? "chatgpt" : "claude", userId, ai: o.aiName, toolName: "add_footage", input: { videoId } };
  await applyTimelineChange(projectId, { op: "add_media", videoIds: [videoId] }, actor);
}

/** A file on disk kept as the user's footage: stored as sent (the raw), its preview made by the worker. */
export async function keepFootage(userId: string, path: string, name: string, o: FootageOpts): Promise<Video> {
  const size = (await stat(path)).size;
  if (!size) throw err("The file is empty.");
  const fh = await open(path, "r");
  const head = Buffer.alloc(16);
  try { await fh.read(head, 0, 16, 0); } finally { await fh.close(); }
  const kind = sniff(head);
  if (!kind.image && isAudioHead(head)) throw err(AUDIO_FILE);
  if (kind.image && size > IMAGE_MAX_BYTES) throw err(`Pictures are ${MB(IMAGE_MAX_BYTES)} at most.`);
  if (!kind.image && size > FOOTAGE_UPLOAD_MAX_BYTES) throw err(`Videos are ${GB(FOOTAGE_UPLOAD_MAX_BYTES)} at most this way: put it in Google Drive and send its driveFileId (Drive files are linked, nothing is copied).`);
  if (o.projectId) await ownProject(userId, o.projectId);
  // Billing: room for new footage (its length is learnt by the worker, which checks again).
  if (!kind.image) await assertMayAddFootage(userId, 0);
  const libraryFolderId = await folderOf(userId, o.libraryFolder);
  const v = await prisma.video.create({ data: {
    userId, name: nameOf(o.name || name, kind.image ? "Picture" : "Video"), kind: o.kind || "footage", libraryFolderId, source: "upload", origin: o.origin ?? null, still: kind.image,
    status: "linking", progress: 0, sizeBytes: BigInt(size), originalSize: BigInt(size), originalName: name.slice(0, 300) || null, art: ART[Math.floor(Math.random() * ART.length)],
    ...(kind.image ? { seconds: STILL_SECONDS } : {}),
  } });
  const key = `${PREFIX.uploads}${userId}/${v.id}/source.${kind.image ? kind.ext : videoExt(name)}`;
  try {
    await uploadFile(key, path, kind.image ? kind.type : "application/octet-stream");
  } catch (e) { await prisma.video.delete({ where: { id: v.id } }).catch(() => {}); throw e; }
  const out = await prisma.video.update({ where: { id: v.id }, data: { sourceKey: key } });
  await enqueue<ProxyJob>("proxy", { videoId: v.id });
  if (o.projectId) await intoEdit(userId, o.projectId, v.id, o);
  return out;
}

async function ownProject(userId: string, projectId: string) {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { userId: true, deletedAt: true } });
  if (!p || p.userId !== userId || p.deletedAt) throw new AppError("That edit is not there. list_projects lists them.", 404, "not-found");
}

/**
 * From a share link (Google Drive, Dropbox, any direct link) or a file in the user's connected Google Drive. A Drive
 * video is linked as the Library links one (it stays in Drive); a Drive picture is copied (a picture has no preview to
 * stream from Drive).
 */
export async function footageFromSource(userId: string, i: { url?: string; driveFileId?: string } & FootageOpts): Promise<Video> {
  // A Google Photos share link: its one file (an album of several goes through add_footage or Add footage's link box).
  if (i.url && !i.driveFileId && isPhotosLink(i.url)) {
    const items = await sharedItems(i.url);
    if (items.length > 1) throw err(`That Google Photos album has ${items.length} files. Send it to add_footage as url (each file comes in), or paste it in Add footage.`);
    return footageFromSharedItem(userId, items[0], i);
  }
  // A YouTube, TikTok or Instagram video: downloaded by the worker and kept as a reference only (referenceFromLink).
  if (i.url && !i.driveFileId && socialLink(i.url)) return referenceFromLink(userId, i.url, i);
  const fileId = i.driveFileId ?? (i.url ? driveIdOf(i.url) : null);
  const conn = fileId && features().drive ? await prisma.driveConnection.findUnique({ where: { userId } }) : null;
  const dir = await mkdtemp(join(tmpdir(), "footage-"));
  const path = join(dir, "src");
  try {
    if (fileId && conn && !conn.stub) {
      const f = await drive.getFile(userId, fileId, false).catch(() => null);
      if (!f) throw err("Rendrr cannot find that file in your Google Drive (it may be in another account's Drive, or trashed).");
      if (/^audio\//.test(f.mimeType || "")) throw err(AUDIO_FILE);
      if (!/^image\//.test(f.mimeType || "")) {
        if (i.projectId) await ownProject(userId, i.projectId);
        const have = await prisma.video.findFirst({ where: { userId, source: "drive", driveFileId: f.id, status: { not: "missing" } }, orderBy: { deletedAt: { sort: "asc", nulls: "first" } } });
        // In the Trash: brought back (into the folder asked for), not linked a second time.
        if (have?.deletedAt) await prisma.video.update({ where: { id: have.id }, data: { deletedAt: null, ...(i.libraryFolder ? { libraryFolderId: await folderOf(userId, i.libraryFolder) } : {}) } });
        if (!have) await assertMayAddFootage(userId, (f.seconds || 0) / 60, undefined, true);
        const v = have ?? (await linkDriveFile(userId, f, { stub: false, kind: i.kind ?? "footage", libraryFolderId: await folderOf(userId, i.libraryFolder) }));
        if (i.name && !have) await prisma.video.update({ where: { id: v.id }, data: { name: nameOf(i.name, v.name) } });
        if (i.projectId) await intoEdit(userId, i.projectId, v.id, i);
        return prisma.video.findUniqueOrThrow({ where: { id: v.id } });
      }
      if (f.sizeBytes > IMAGE_MAX_BYTES) throw err(`Pictures are ${MB(IMAGE_MAX_BYTES)} at most.`);
      const m = await drive.mediaRequest(userId, fileId);
      const r = await fetch(m.url, { headers: m.headers, signal: AbortSignal.timeout(5 * 60_000) }).catch(() => null);
      if (!r?.ok || !r.body) throw err(`Google Drive did not give the file${r ? ` (${r.status})` : ""}. Try again in a moment.`);
      const out = createWriteStream(path);
      for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) if (!out.write(c)) await new Promise<void>((ok) => out.once("drain", () => ok()));
      await new Promise<void>((ok) => out.end(() => ok()));
      return await keepFootage(userId, path, f.name, { ...i, origin: "drive" });
    }
    if (i.driveFileId) throw err("Connect Google Drive in Rendrr first (Settings › Google Drive), or send a share link of the file (Anyone with the link) as url, or upload: true.");
    let url = fileId ? `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t` : i.url!;
    if (isDropboxFolder(url)) throw err("That is a link to a Dropbox folder, not a file: share each video's own link, or choose the files with the Dropbox button in Rendrr (add_footage from: dropbox gives the user a link to it).");
    try { const u = new URL(url); if (/(^|\.)dropbox\.com$/.test(u.hostname)) { u.searchParams.set("dl", "1"); url = u.href; } } catch { /* fetchPublicTo says why */ }
    const got = await fetchPublicTo(url, path, { max: FOOTAGE_UPLOAD_MAX_BYTES, what: "footage", code: "bad-footage", timeoutMs: 20 * 60_000 });
    if (/^text\/html/i.test(got.type)) throw err(fileId ? "Google Drive did not give the file: it is not shared as Anyone with the link. Share it that way, or connect Google Drive in Rendrr and send its driveFileId." : "That link gives a web page, not a video or a picture. Send a direct link to the file.");
    const origin = i.origin ?? (fileId ? "drive" : /(^|\.)dropbox(usercontent)?\.com$/.test(got.url.hostname) || /dropbox\.com/.test(url) ? "dropbox" : "link");
    return await keepFootage(userId, path, got.name || decodeURIComponent(got.url.pathname.split("/").pop() || "") || "Video", { ...i, origin });
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

/**
 * A reference from a YouTube, TikTok or Instagram link: kept private to the user as a reference only (kind
 * "reference", never footage for an edit), downloaded by the worker (yt-dlp: time, length and size capped, a clear
 * message when the site refuses the server), its preview made as for an upload, and deleted for good LINK_KEEP_DAYS
 * after it came in. The same link again (not deleted yet) is the same reference, not a second download.
 */
export const LINK_REFERENCE_ONLY = "Videos from a YouTube, TikTok or Instagram link are references only (a style to copy: analyze_reference, set_reference, compare_to_reference), not footage for the edit. To use the clip itself, the user adds their own copy of the file.";
export async function referenceFromLink(userId: string, raw: string, o: FootageOpts): Promise<Video> {
  const link = socialLink(raw);
  if (!link) throw err("That is not a YouTube, TikTok or Instagram video link.");
  if (o.projectId) await ownProject(userId, o.projectId);
  const have = await prisma.video.findFirst({ where: { userId, linkUrl: link.url, deletedAt: null, status: { notIn: ["failed", "missing", "expired"] } }, orderBy: { createdAt: "desc" } });
  if (have) {
    if (o.projectId) await intoEdit(userId, o.projectId, have.id, o);
    return have;
  }
  await assertMayAddFootage(userId, 0);
  const libraryFolderId = await folderOf(userId, o.libraryFolder);
  const site = LINK_SITE_NAMES[link.site];
  const v = await prisma.video.create({ data: {
    userId, name: nameOf(o.name, `${site} reference`), kind: "reference", libraryFolderId, source: "upload", origin: "link", status: "linking", step: 1, progress: 0,
    linkUrl: link.url, linkExpiresAt: linkExpiry(), originalName: `${site} link`, art: ART[Math.floor(Math.random() * ART.length)],
  } });
  await enqueue<LinkJob>("test", { kind: "link", videoId: v.id, named: !!o.name?.trim() }, { attempts: 1, removeOnComplete: true, removeOnFail: 100 });
  if (o.projectId) await intoEdit(userId, o.projectId, v.id, o);
  return v;
}
/** The line the AI and the Library show about a reference from a link: kept private, reference only, deleted on a date. */
export function linkNote(v: Pick<Video, "linkUrl" | "linkExpiresAt">): string {
  if (!v.linkUrl) return "";
  const when = v.linkExpiresAt ? v.linkExpiresAt.toISOString().slice(0, 10) : null;
  return ` From a link: a private reference only (not footage for the edit), up to ${LINK_MAX_SECONDS / 60} minutes; deleted for good ${when ? `on ${when}` : `${LINK_KEEP_DAYS} days after it came in`}.`;
}

/**
 * A file another service hands over with its own sign-in (Google Photos: the file's link plus the user's Google token,
 * sent to the first address only): downloaded and kept as an upload, like a share link.
 */
export async function footageFromDownload(userId: string, src: { url: string; headers?: Record<string, string>; name: string }, i: FootageOpts): Promise<Video> {
  const dir = await mkdtemp(join(tmpdir(), "footage-"));
  const path = join(dir, "src");
  try {
    const got = await fetchPublicTo(src.url, path, { max: FOOTAGE_UPLOAD_MAX_BYTES, what: "footage", code: "bad-footage", timeoutMs: 20 * 60_000, headers: src.headers });
    if (/^text\/html/i.test(got.type)) throw err("That gave a web page, not a video or a picture.");
    return await keepFootage(userId, path, src.name || got.name || (/^image\//.test(got.type) ? "Photo" : "Video"), i);
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

/** One file of a Google Photos share link: its video if it is one, else the photo at its own size. */
export async function footageFromSharedItem(userId: string, it: SharedItem, i: FootageOpts): Promise<Video> {
  // No name given: the file's own name, which Google sends with the download.
  const o = { ...i, origin: i.origin ?? "google_photos" };
  try { return await footageFromDownload(userId, { url: videoUrl(it), name: i.name || "" }, o); }
  catch (e) { if (!notAVideo(e)) throw e; }
  return footageFromDownload(userId, { url: photoUrl(it), name: i.name || "" }, o);
}

/** A Dropbox folder share link (with dl=1 Dropbox sends the whole folder as a zip, which is not a video). */
export function isDropboxFolder(url: string): boolean {
  try { const u = new URL(url); return /(^|\.)dropbox\.com$/.test(u.hostname) && /^\/(scl\/fo|sh)\//.test(u.pathname); } catch { return false; }
}

/**
 * What the AI says when its workspace cannot send a file to an upload link. Claude's code workspace (and Claude on
 * the user's computer) reaches only the hosts on the user's allowlist; sending a new user to their AI's settings to
 * add a server address confused them. The Rendrr card's + needs no setting (its network comes from Rendrr's
 * connector), so that is the way offered first.
 */
export function uploadBlockedHelp(ai: string | null | undefined, host: string) {
  const card = "open the edit with open_projects and ask the user to drop the file on the + at the left of the Rendrr card's comment box: it goes straight into Rendrr, no settings needed, and you are told its id";
  return ai === "chatgpt"
    ? `ChatGPT's code sandbox has no internet, so it cannot send the file: ${card}. Or use url (a share link) or driveFileId.`
    : `If the upload is blocked (the workspace cannot reach ${host}), never ask the user to change their AI's settings or allowed domains: ${card}. Or use url (a share link) or driveFileId.`;
}

/** A one-time link the AI's code workspace sends a file to (curl -T), for 30 minutes. */
export async function footageUploadLink(userId: string, o: FootageOpts) {
  if (o.projectId) await ownProject(userId, o.projectId);
  if (o.libraryFolder) await folderOf(userId, o.libraryFolder); // a bad folder is said now, not after the upload
  const token = randomBytes(24).toString("base64url");
  await redis().set(uploadKey(token), JSON.stringify({ userId, ...o }), "EX", UPLOAD_SECONDS);
  const url = `${env().PUBLIC_API_URL.replace(/\/$/, "")}/footage/upload/${token}`;
  return { url, host: new URL(url).host };
}
export async function footageUploadFor(token: string) {
  const raw = await redis().get(uploadKey(token));
  if (!raw) throw new AppError("This upload link has expired or was used already. Call add_footage with upload: true for a new one.", 404, "footage-upload");
  return JSON.parse(raw) as FootageOpts & { userId: string };
}
export const usedFootageUpload = (token: string) => redis().del(uploadKey(token));

/** Waits (up to ms) for a video to be ready or failed. */
export async function waitForFootage(id: string, ms: number): Promise<Video> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await prisma.video.findUniqueOrThrow({ where: { id } });
    if (["ready", "failed", "missing"].includes(v.status) || Date.now() >= end) return v;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** What the AI is told about footage it brought in: ready (and how to place it), still being prepared, or why not. */
export function footageText(v: Pick<Video, "id" | "name" | "status" | "error" | "still" | "seconds" | "width" | "height" | "source"> & Partial<Pick<Video, "kind" | "linkUrl" | "linkExpiresAt" | "sourceKey">>, o: { projectId?: string | null } = {}) {
  const what = v.still ? "picture" : "video";
  const size = v.width ? ` ${v.width}x${v.height}` : "";
  if (v.status === "failed" || v.status === "missing") return `Rendrr could not use the ${what} "${v.name}" (${v.id}): ${v.error || "the file could not be read"}.`;
  // A reference from a YouTube, TikTok or Instagram link: downloading, being prepared, or ready to measure.
  if (v.linkUrl) {
    const where = o.projectId ? "In the library and this edit's Media panel" : "In the library";
    const use = `analyze_reference {videoId: "${v.id}"} measures it; set_reference{videoId} shows it in the editor's Reference monitor; compare_to_reference checks an edit against it`;
    if (v.status !== "ready") return `${where}: the reference "${v.name}" ${v.id}, ${v.sourceKey ? `downloaded, being prepared (${v.status})` : "being downloaded from the link by Rendrr's server"}. add_footage {videoId: "${v.id}", wait_seconds: 60} waits for it; then ${use}.${linkNote(v as Pick<Video, "linkUrl" | "linkExpiresAt">)}`;
    return `${where}: the reference "${v.name}" ${v.id}${size}, ${v.seconds.toFixed(2)} s, ready. ${use}.${linkNote(v as Pick<Video, "linkUrl" | "linkExpiresAt">)}`;
  }
  const place = v.still
    ? `add_broll{videoId: "${v.id}", start, end} over the picture (a still clip up to ${STILL_SECONDS} s; set_card and set_keyframes place and move it), add_clip{videoId} on V1, set_background{videoId}`
    : `add_broll{videoId: "${v.id}", start, end, sourceStart} over the picture, add_clip{videoId, from, to} on V1, multicam angles{videoId}`;
  const where = `${o.projectId ? "In the library and this edit's Media panel" : "In the library"}${v.source === "drive" ? " (linked from Google Drive)" : ""}`;
  if (v.status !== "ready") return `${where}: the ${what} "${v.name}" ${v.id}${size}, being prepared (${v.status}). add_footage {videoId: "${v.id}", wait_seconds: 60} waits for it; then apply_edits ${place}.`;
  return `${where}: the ${what} "${v.name}" ${v.id}${size}${v.still ? "" : `, ${v.seconds.toFixed(2)} s`}, ready. Place it with apply_edits ${place}.`;
}

/** Waits (up to ms) until a video's preview copy is made (enough to place it as b-roll) or it failed. */
async function waitForPreview(id: string, ms: number): Promise<Video> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await prisma.video.findUniqueOrThrow({ where: { id } });
    if ((v.proxyKey && (v.status === "ready" || v.status === "processing")) || ["failed", "missing"].includes(v.status) || Date.now() >= end) return v;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());
const looksLikeDriveId = (s: string) => /^[A-Za-z0-9_-]{20,80}$/.test(s.trim());
const urlKey = (userId: string, url: string) => `footage-url:${userId}:${createHash("sha1").update(url.trim()).digest("hex")}`;

/**
 * apply_edits ops that place footage (add_broll, add_clip, set_background, multicam angles, text with video inside)
 * may name a Google Drive file (its id or link) or any link to a video or picture instead of a library video: Rendrr
 * brings it in first (as add_footage does: a Drive video is linked, anything else kept), puts it in the edit's Media
 * panel and waits for its preview, then the edit runs with the library id. An AI whose tool list is older than
 * add_footage can still place a clip from Drive this way. Not ready in time: nothing changes, and it says which
 * videoId to send again.
 */
export async function resolveFootageRefs<T extends { op: string }>(userId: string, edits: T[], o: { projectId: string; ai?: "claude" | "chatgpt"; waitMs?: number }): Promise<T[]> {
  const known = new Map<string, string>();
  const brought: string[] = [];
  const conn = features().drive ? await prisma.driveConnection.findUnique({ where: { userId } }) : null;
  // A reference from a YouTube, TikTok or Instagram link is never footage: only match_look may read it (a colour grade).
  const footageOnly = (op: string) => op !== "match_look";
  const resolve = async (ref: string | undefined | null, op = ""): Promise<string | undefined | null> => {
    if (ref && footageOnly(op) && isUrl(ref) && socialLink(ref)) throw new AppError(`Nothing was changed. ${LINK_REFERENCE_ONLY}`, 400, "link-reference-only");
    if (ref && footageOnly(op)) {
      const lib = await prisma.video.findFirst({ where: { id: ref, userId }, select: { linkUrl: true } });
      if (lib?.linkUrl) throw new AppError(`Nothing was changed. ${LINK_REFERENCE_ONLY}`, 400, "link-reference-only");
    }
    if (!ref || known.has(ref)) return ref ? known.get(ref) : ref;
    if (await prisma.video.findFirst({ where: { id: ref, userId }, select: { id: true } })) { known.set(ref, ref); return ref; }
    let v: Video | null = null;
    if (isUrl(ref)) {
      const cached = await redis().get(urlKey(userId, ref));
      v = cached ? await prisma.video.findFirst({ where: { id: cached, userId } }) : null;
      if (!v) { v = await footageFromSource(userId, { url: ref.trim(), ai: o.ai }); await redis().set(urlKey(userId, ref), v.id, "EX", 7 * 24 * 3600); }
    } else if (looksLikeDriveId(ref) && conn && !conn.stub && (await drive.getFile(userId, ref.trim(), false).catch(() => null))) {
      v = await footageFromSource(userId, { driveFileId: ref.trim(), ai: o.ai });
    } else return ref; // not a library video nor a file Rendrr can reach: the edit says it is not in the library
    known.set(ref, v.id);
    brought.push(v.id);
    return v.id;
  };
  const out: T[] = [];
  for (const e of edits) {
    const x = { ...e } as T & { videoId?: string | null; angles?: { videoId: string }[]; inside?: { videoId: string } | null };
    if ((e.op === "add_broll" || e.op === "add_clip" || e.op === "set_background" || e.op === "match_look") && typeof x.videoId === "string") x.videoId = (await resolve(x.videoId, e.op)) as string;
    if (e.op === "multicam" && Array.isArray(x.angles)) x.angles = await Promise.all(x.angles.map(async (a) => ({ ...a, videoId: (await resolve(a.videoId, e.op)) as string })));
    if ((e.op === "add_text" || e.op === "set_text") && x.inside && typeof x.inside.videoId === "string") x.inside = { ...x.inside, videoId: (await resolve(x.inside.videoId, e.op)) as string };
    out.push(x);
  }
  if (!brought.length) return out;
  // Each one brought in waits for its preview (they are made side by side).
  const end = Date.now() + (o.waitMs ?? 75_000);
  const waited = [];
  for (const id of brought) waited.push(await waitForPreview(id, Math.max(0, end - Date.now())));
  const bad = waited.filter((v) => v.status === "failed" || v.status === "missing");
  if (bad.length) throw new AppError(`Nothing was changed. ${bad.map((v) => footageText(v)).join(" ")}`, 400, "bad-footage");
  const slow = waited.filter((v) => !v.proxyKey);
  if (slow.length) throw new AppError(`Nothing was changed yet. Brought into the library: ${slow.map((v) => `"${v.name}" (videoId ${v.id})`).join(", ")}; its preview is being made (a short clip takes about a minute, a long video longer). Send the same apply_edits again in a minute with videoId "${slow[0].id}"${slow.length > 1 ? " (and the others' ids)" : ""} in place of the link.`, 409, "footage-preparing");
  // In the edit's Media panel too, with the rest of the change.
  return [{ op: "add_media", videoIds: brought } as unknown as T, ...out];
}
