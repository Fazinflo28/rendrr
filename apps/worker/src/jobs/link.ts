import { enqueue, uploadFile, type LinkJob, type ProxyJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { LINK_DOWNLOAD_TIMEOUT_MS, LINK_INFO_TIMEOUT_MS, LINK_MAX_BYTES, LINK_MAX_HEIGHT, LINK_MAX_SECONDS, LINK_SITE_NAMES, PREFIX, linkErrorText, socialLink, type LinkSite } from "@rendrr/shared";
import { spawn } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { JobError } from "../lib/ffmpeg";
import type { Ctx } from "../lib/job";

/**
 * A reference from a YouTube, TikTok or Instagram link (add_footage url, the Library's Link tab): yt-dlp on this worker
 * reads the video's details (length, title), then downloads it (1080p at most, mp4), and it is kept like an upload: its
 * preview made by the proxy job. Every step has a time limit, the length and size are capped, and anything the site
 * refuses becomes a plain message on the video (never a hang: the job's own limit is LINK_JOB_TIMEOUT_MS).
 */
const YTDLP = process.env.YTDLP_BIN || "yt-dlp";
// Only these sites' extractors: the link was checked already, and nothing else (a generic page) is ever fetched.
const EXTRACTORS = "youtube,YoutubeYtBe,TikTok,vm.tiktok,Instagram";

/** The arguments every call shares: no config files, no playlists, the JavaScript runtime YouTube needs, retries kept short. */
export function baseArgs(): string[] {
  const a = ["--no-config", "--no-playlist", "--no-warnings", "--use-extractors", EXTRACTORS, "--socket-timeout", "20", "--retries", "2", "--extractor-retries", "1", "--no-cache-dir", "--js-runtimes", `node:${process.execPath}`];
  // Optional: a proxy for the downloads (a residential one gets past most server blocks) and a cookies file.
  if (process.env.LINK_DOWNLOAD_PROXY) a.push("--proxy", process.env.LINK_DOWNLOAD_PROXY);
  if (process.env.LINK_DOWNLOAD_COOKIES) a.push("--cookies", process.env.LINK_DOWNLOAD_COOKIES);
  return a;
}
/** The download: the best mp4 picture up to LINK_MAX_HEIGHT with its sound (merged by FFmpeg), stopped past LINK_MAX_BYTES. */
export function downloadArgs(info: string, out: string): string[] {
  const h = LINK_MAX_HEIGHT;
  return [...baseArgs(), "--load-info-json", info, "-f", `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/bv*[height<=${h}]+ba/b[height<=${h}]/b`,
    "--merge-output-format", "mp4", "--max-filesize", String(LINK_MAX_BYTES), "--no-part", "--no-mtime", "--concurrent-fragments", "4", "-o", out];
}

/** Runs yt-dlp with a hard time limit; resolves with what it printed, rejects with its log. */
function ytdlp(args: string[], ms: number, signal: AbortSignal, cwd: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("time limit"));
    const p = spawn(YTDLP, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PYTHONUNBUFFERED: "1" } });
    let stdout = "", stderr = "", done = false;
    const kill = () => { try { p.kill("SIGKILL"); } catch { /* gone */ } };
    const timer = setTimeout(() => { stderr += "\nERROR: timed out (time limit)"; kill(); }, ms);
    signal.addEventListener("abort", kill, { once: true });
    p.stdout.on("data", (d: Buffer) => { if (stdout.length < 20_000_000) stdout += d.toString(); });
    p.stderr.on("data", (d: Buffer) => { stderr = (stderr + d.toString()).slice(-8000); });
    const end = (e: Error | null) => { if (done) return; done = true; clearTimeout(timer); signal.removeEventListener("abort", kill); if (e) reject(Object.assign(e, { stderr })); else resolve({ stdout, stderr }); };
    p.on("error", (e) => end(new Error(/ENOENT/.test(String(e)) ? "yt-dlp is not installed on this server" : String(e))));
    p.on("close", (code) => end(code === 0 ? null : new Error(`yt-dlp exited ${code}`)));
  });
}

type Info = { title?: string; duration?: number; is_live?: boolean; live_status?: string; _type?: string; extractor_key?: string; uploader?: string };

export async function linkJob(ctx: Ctx): Promise<{ videoId: string; bytes: number } | { skipped: string }> {
  const d = ctx.job.data as LinkJob;
  const v = await prisma.video.findUnique({ where: { id: d.videoId } });
  if (!v || v.deletedAt) return { skipped: "gone" };
  if (v.sourceKey) return { skipped: "already downloaded" };
  const link = socialLink(v.linkUrl);
  const site: LinkSite = link?.site ?? "youtube";
  const fail = async (message: string) => {
    await prisma.video.update({ where: { id: v.id }, data: { status: "failed", error: message, step: null, progress: null } }).catch(() => {});
    return new JobError(message, "link-download", false);
  };
  if (!link) throw await fail("That is not a YouTube, TikTok or Instagram video link.");
  const say = (e: unknown) => linkErrorText(site, `${(e as { stderr?: string }).stderr ?? ""} ${(e as Error).message ?? ""}`);
  await prisma.video.update({ where: { id: v.id }, data: { status: "linking", step: 1, progress: 5, error: null } });

  // 1. The video's details: is it one video, not live, not too long. (One page read; the download reuses it.)
  const infoPath = join(ctx.dir, "info.json");
  let info: Info;
  try {
    const r = await ytdlp([...baseArgs(), "--dump-single-json", "--skip-download", "--", link.url], LINK_INFO_TIMEOUT_MS, ctx.signal, ctx.dir);
    info = JSON.parse(r.stdout) as Info;
    const { writeFile } = await import("node:fs/promises");
    await writeFile(infoPath, r.stdout);
  } catch (e) { console.warn(`[link] ${v.id} info:`, String((e as { stderr?: string }).stderr ?? e).slice(-600)); throw await fail(say(e)); }
  const name = LINK_SITE_NAMES[site];
  if (info._type === "playlist") throw await fail(`That ${name} link is a list of videos: send the link of one video.`);
  if (info.is_live || info.live_status === "is_live" || info.live_status === "is_upcoming") throw await fail(`That ${name} link is a live stream or not out yet: send it once it is a normal video.`);
  if ((info.duration ?? 0) > LINK_MAX_SECONDS) throw await fail(`That ${name} video is ${Math.round((info.duration ?? 0) / 60)} minutes long; a reference from a link can be up to ${LINK_MAX_SECONDS / 60} minutes. Send a shorter part (download it and trim it), or the link of a shorter video.`);
  const title = (info.title || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  await prisma.video.update({ where: { id: v.id }, data: { progress: 20, ...(d.named || !title ? {} : { name: title }), ...(title ? { originalName: `${title} (${name})`.slice(0, 300) } : {}) } });

  // 2. The download (time and size capped; yt-dlp stops itself past the size).
  const out = join(ctx.dir, "video.mp4");
  try { await ytdlp(downloadArgs(infoPath, out), LINK_DOWNLOAD_TIMEOUT_MS, ctx.signal, ctx.dir); }
  catch (e) { console.warn(`[link] ${v.id} download:`, String((e as { stderr?: string }).stderr ?? e).slice(-600)); throw await fail(say(e)); }
  const file = (await stat(out).catch(() => null)) ? out : await (async () => { const f = (await readdir(ctx.dir)).find((x) => /^video\.(mp4|mkv|webm|mov)$/.test(x)); return f ? join(ctx.dir, f) : null; })();
  const size = file ? (await stat(file)).size : 0;
  if (!file || !size) throw await fail(linkErrorText(site, "file is larger than max-filesize")
    .replace(/^.*?MB at 1080p, the most taken from a link\./, `${name} sent no video file (it may be over ${Math.round(LINK_MAX_BYTES / 1024 / 1024)} MB, the most taken from a link).`));
  if (size > LINK_MAX_BYTES) throw await fail(linkErrorText(site, "file is larger than max-filesize"));
  const head = (await readFile(file)).subarray(0, 12);
  if (head.subarray(4, 8).toString("latin1") !== "ftyp" && head.readUInt32BE(0) !== 0x1a45dfa3) throw await fail(`${name} did not send a video file. Try again in a few minutes.`);

  // 3. Kept like an upload: the proxy job makes its preview (and checks its length against the plan, as for any upload).
  const ext = file.endsWith(".mp4") ? "mp4" : file.split(".").pop()!;
  const key = `${PREFIX.uploads}${v.userId}/${v.id}/source.${ext}`;
  await uploadFile(key, file, "application/octet-stream");
  const still = await prisma.video.findUnique({ where: { id: v.id }, select: { id: true } });
  if (!still) return { skipped: "deleted while downloading" };
  await prisma.video.update({ where: { id: v.id }, data: { sourceKey: key, sizeBytes: BigInt(size), originalSize: BigInt(size), progress: 40 } });
  await enqueue<ProxyJob>("proxy", { videoId: v.id });
  return { videoId: v.id, bytes: size };
}
