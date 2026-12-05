// Real Rendrr renders through the desktop app's renderer (desktop/render.js), on whatever computer runs this: edits
// made with the same ops the AI sends (captions in the bundled fonts, a zoom, dissolves, b-roll, a text layer, music),
// planned and made into FFmpeg runs as the render job does for a Mac or PC (lib/macPieces for a long export in pieces
// made at the same time, the optional measure and check-frame runs of a final), packaged as a task the way
// lib/macTask.ts does (paths relative to the job, files outside it as ext/, small files inline, the fonts by link),
// served from a local stand-in for Rendrr and storage, then run by runTask and the outputs read back.
// The Windows test workflow runs it on windows-latest; it runs anywhere with Node and FFmpeg.
//   pnpm --filter @rendrr/worker exec tsx scripts/desktop-real-renders.ts [--ffmpeg path] [--keep]
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { applyOp, buildInitialTimeline, STYLES, type EditContext, type Op, type Snapshot, type Transcript } from "@rendrr/shared";
import { buildTranscript } from "@rendrr/shared";
import { ffmpegArgs, planRender, type PlanFiles, type RenderPlan, type SourceInfo } from "@rendrr/shared/renderPlan";
import { frameArgs, measureArgs } from "../src/lib/ffmpeg";
import { hwOptsFor, macPieceRuns } from "../src/lib/macPieces";

const execFileP = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const render = require(join(ROOT, "desktop/render.js")) as {
  probeFfmpeg: (ff: string) => Promise<{ ok: boolean; version: string | null; have: string[]; why: string | null }>;
  checkTask: (t: unknown, o?: { allowHttp?: boolean }) => void;
  runTask: (t: unknown, o: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; stopped?: string; outputs?: Record<string, number>; savedPath?: string | null }>;
};
const FONTS_DIR = join(ROOT, "apps/web/public/fonts").split("\\").join("/");

const argv = process.argv.slice(2);
const opt = (name: string) => { const k = argv.indexOf(name); return k >= 0 ? argv[k + 1] : undefined; };
const FFMPEG = opt("--ffmpeg") || process.env.FFMPEG || "ffmpeg";
const FFPROBE = opt("--ffprobe") || process.env.FFPROBE || (FFMPEG === "ffmpeg" ? "ffprobe" : join(dirname(FFMPEG), basename(FFMPEG).replace(/ffmpeg/i, "ffprobe")));
const KEEP = argv.includes("--keep");
const ONLY = opt("--only");

const ff = async (args: string[]) => { await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { maxBuffer: 64 << 20 }); };
const probeOut = async (file: string) => JSON.parse((await execFileP(FFPROBE, ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate", "-of", "json", file])).stdout) as { format: { duration: string }; streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string }[] };

// ---- The stand-in for Rendrr and storage ----
type Report = { what: string; body: Record<string, unknown> };
function standIn(root: string) {
  const reports: Report[] = [];
  const uploaded = new Map<string, number>();
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://x");
    try {
      if (req.method === "GET" && url.pathname.startsWith("/files/")) {
        const p = join(root, "served", decodeURIComponent(url.pathname.slice(7)));
        const st = await stat(p).catch(() => null);
        if (!st) { res.writeHead(404).end(); return; }
        // Ranges, as storage sends them (the app fetches big files in parallel ranges).
        const m = /bytes=(\d+)-(\d+)?/.exec(req.headers.range || "");
        if (m) {
          const a = Number(m[1]), b = Math.min(st.size - 1, m[2] ? Number(m[2]) : st.size - 1);
          res.writeHead(206, { "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${st.size}` });
          createReadStream(p, { start: a, end: b }).pipe(res);
        } else { res.writeHead(200, { "content-length": st.size }); createReadStream(p).pipe(res); }
        return;
      }
      if (req.method === "PUT" && url.pathname.startsWith("/out/")) {
        const name = decodeURIComponent(url.pathname.slice(5));
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const buf = Buffer.concat(chunks);
        const p = join(root, "uploaded", name);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, buf);
        uploaded.set(name, buf.length);
        res.writeHead(200, { etag: `"${createHash("md5").update(buf).digest("hex")}"` }).end();
        return;
      }
      const t = /^\/desktop\/tasks\/([^/]+)\/(.+)$/.exec(url.pathname);
      if (req.method === "POST" && t) {
        if (req.headers["x-rendrr-task-token"] !== "tok") { res.writeHead(401).end(); return; }
        let text = "";
        for await (const c of req) text += c;
        const body = text ? JSON.parse(text) : {};
        reports.push({ what: t[2], body });
        // No multipart here: the app sends a big output in one stream (as it does when storage cannot).
        if (t[2] === "parts") { res.writeHead(404).end(); return; }
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404).end();
    } catch (e) { res.writeHead(500).end(String(e)); }
  });
  return { server, reports, uploaded };
}

// ---- A task from runs, as lib/macTask.ts makes one (without storage: every file served by link or inline) ----
type Run = { args: string[]; graph?: string; seconds?: number; stage?: number; log?: string; optional?: boolean };
type Out = { path: string; type: string; save?: string; optional?: boolean };
const NAME_OK = (n: string) => /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(n) && !n.split("/").some((p) => p === "." || p === "..");
const isText = (b: Buffer) => !b.subarray(0, 8192).includes(0);
const words = (s: string) => new Set(s.match(/[A-Za-z0-9._/-]+/g) ?? []);
async function listFiles(dir: string, out: string[] = []): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await listFiles(p, out); else out.push(p);
  }
  return out;
}
/** Slashes as the worker writes them (it runs on Linux): this script's own paths are made with the same separator. */
const fwd = (p: string) => p.split(sep).join("/");
/** Paths as the Linux worker gives them (forward slashes; Windows takes them too). */
const jn = (...p: string[]) => fwd(join(...p));

async function taskFor(o: { id: string; api: string; root: string; dir: string; runs: Run[]; outputs: Out[]; parallel?: number; inlineMax?: number; local?: Map<string, string> }) {
  const dir = fwd(o.dir).replace(/\/+$/, "");
  const fonts = fwd(FONTS_DIR);
  const outPaths = new Set(o.outputs.map((x) => fwd(x.path)));
  const ext = new Map<string, string>();
  for (const r of o.runs) for (const raw of r.args) {
    const a = fwd(raw);
    if (!/^(\/|[A-Za-z]:\/)/.test(a) || a.startsWith(dir + "/") || outPaths.has(a) || ext.has(a)) continue;
    if (!existsSync(a)) throw new Error(`a run reads ${a}, which is not a file here`);
    ext.set(a, `ext/${ext.size}-${basename(a).replace(/[^A-Za-z0-9._-]+/g, "_")}`);
  }
  const swaps: [string, string][] = [...ext.entries(), [dir + "/", ""] as [string, string], [fonts, "fonts"] as [string, string]].sort((a, b) => b[0].length - a[0].length);
  const rewrite = (s: string) => swaps.reduce((acc, [from, to]) => acc.split(from).join(to), fwd(s));
  // A graph names paths with FFmpeg's escapes (C\:/...): those are rewritten too.
  const rewriteGraph = (g: string) => swaps.reduce((acc, [from, to]) => acc.split(from.replace(/:/g, "\\:")).join(to).split(from).join(to), g);
  const runs = o.runs.map((r) => ({ args: r.args.map(rewrite), ...(r.graph != null ? { graph: rewriteGraph(r.graph) } : {}), ...(r.seconds != null ? { seconds: r.seconds } : {}), ...(r.stage != null ? { stage: r.stage } : {}), ...(r.log ? { log: rewrite(r.log) } : {}), ...(r.optional ? { optional: true } : {}) }));
  for (const r of runs) {
    for (const a of r.args) if (/^(\/|[A-Za-z]:\/)/.test(a)) throw new Error(`an argument still names a path here (${a})`);
    if (r.graph && (r.graph.includes(dir) || r.graph.includes(fonts))) throw new Error("the filter graph still names a path here");
  }
  const usesFonts = runs.some((r) => /fontsdir='?fonts'?/.test(r.graph ?? ""));
  const all = new Map<string, string>();
  for (const p of await listFiles(o.dir)) { const n = fwd(relative(o.dir, p)); if (NAME_OK(n) && !outPaths.has(fwd(p))) all.set(n, p); }
  for (const [p, n] of ext) all.set(n, p);
  const named = new Set<string>();
  for (const r of runs) { for (const w of words(r.args.join(" "))) named.add(w); for (const w of words(r.graph ?? "")) named.add(w); }
  const inputs: Record<string, unknown>[] = [];
  const done = new Set<string>();
  const queue = [...all.keys()].filter((n) => named.has(n));
  while (queue.length) {
    const name = queue.shift()!;
    if (done.has(name)) continue;
    done.add(name);
    const path = all.get(name)!;
    let buf = await readFile(path);
    if (buf.length <= 2 << 20 && isText(buf)) {
      buf = Buffer.from(rewrite(buf.toString("utf8")), "utf8");
      for (const w of words(buf.toString("utf8"))) if (all.has(w) && !done.has(w)) queue.push(w);
    }
    // An original kept on this PC: named by its video, read where it is (linked into the job, or by its path).
    if (o.local?.has(name)) { inputs.push({ name, local: { videoId: o.local.get(name), size: buf.length } }); continue; }
    if (buf.length <= (o.inlineMax ?? 384 * 1024)) inputs.push({ name, data: buf.toString("base64") });
    else {
      const served = join(o.root, "served", o.id, name);
      await mkdir(dirname(served), { recursive: true });
      await writeFile(served, buf);
      // Footage comes cached by its storage key, as the worker sends it (cache), the rest by plain link.
      const big = buf.length > 1 << 20;
      inputs.push({ name, url: `${o.api}/files/${o.id}/${name}`, size: buf.length, ...(big ? { cache: `media#${createHash("md5").update(buf).digest("hex")}` } : {}) });
    }
  }
  const fontList: Record<string, unknown>[] = [];
  if (usesFonts) for (const n of (await readdir(FONTS_DIR)).sort()) {
    if (!/\.(ttf|otf|ttc)$/i.test(n) || !NAME_OK(n)) continue;
    const served = join(o.root, "served", "fonts", n);
    if (!existsSync(served)) { await mkdir(dirname(served), { recursive: true }); await writeFile(served, await readFile(join(FONTS_DIR, n))); }
    fontList.push({ name: n, url: `${o.api}/files/fonts/${n}`, size: (await stat(served)).size });
  }
  const outputs = o.outputs.map((x) => {
    const name = fwd(relative(o.dir, x.path));
    if (!runs.some((r) => r.args.includes(name) || r.log === name)) throw new Error(`the output ${name} is not made by a run`);
    return { name, url: `${o.api}/out/${o.id}/${name}`, type: x.type, ...(x.save ? { save: x.save } : {}), ...(x.optional ? { optional: true } : {}) };
  });
  return { v: 1, id: o.id, token: "tok", api: o.api, inputs, ...(fontList.length ? { fonts: fontList } : {}), commands: runs, outputs, stallSec: 120, ...(o.parallel && o.parallel > 1 ? { parallel: o.parallel } : {}) };
}

// ---- The edits ----
const SECONDS = 45;
const SRC: SourceInfo = { width: 1280, height: 720, fps: 30, seconds: SECONDS, hasAudio: true };
const tr: Transcript = buildTranscript([Array.from({ length: Math.floor((SECONDS - 1) / 0.45) }, (_, i) => ({ text: ["Here", "is", "how", "we", "grew", "the", "channel", "ten", "times", "faster"][i % 10], start: 0.5 + i * 0.45, end: 0.5 + i * 0.45 + 0.38 }))], { maxWordsPerLine: 5 })
  .map((l) => ({ ...l, words: l.words.map((w) => ({ ...w, filler: false })) }));
const ctx: EditContext = { videoId: "v", transcript: tr, silences: [], sceneCuts: [], duration: SECONDS, getStyle: (id) => STYLES.find((s) => s.id === id), getVideo: (id: string) => (id === "br" ? { id, name: "b-roll", seconds: 6, ready: true } : undefined) } as EditContext;

type Case = { name: string; aspect: "16:9" | "9:16"; ops: Op[]; kind: "preview" | "final"; pieces?: number; localSource?: boolean };
const CASES: Case[] = [
  { name: "captions-zoom-text", aspect: "16:9", kind: "preview", ops: [
    { op: "set_caption_style", font: "Montserrat", weight: 900, size: 8, color: "#FFFFFF", highlight: "#FFD400", wordsAtOnce: 3, wordsPerLine: 3, lines: 1, y: 0.8 } as Op,
    { op: "add_zoom", start: 3, end: 6, scale: 1.3, edit: true } as Op,
    { op: "add_text", text: "HOW WE GREW 10X", start: 0.5, end: 4, edit: true, preset: "callout", y: 0.2, anim: "pop" } as Op,
  ] },
  { name: "cuts-dissolves-broll-music-final", aspect: "9:16", kind: "final", ops: [
    { op: "set_clips", track: "v1", clips: [{ id: "a", start: 0, end: 7, label: "" }, { id: "b", start: 8, end: 15, label: "" }, { id: "c", start: 16, end: 30, label: "" }] } as Op,
    { op: "set_transition", all: true, type: "dissolve", duration: 0.4 } as Op,
    { op: "add_broll", videoId: "br", start: 9, end: 12, sourceStart: 0, edit: true } as Op,
    { op: "add_music", trackId: "m_lofi", gainDb: -16 } as Op,
    { op: "set_captions", on: true, look: "bold" } as Op,
  ] },
  { name: "final-in-parallel-pieces", aspect: "16:9", kind: "final", pieces: 3, ops: [
    { op: "add_zoom", start: 10, end: 14, scale: 1.2, edit: true } as Op,
    { op: "set_captions", on: true, look: "clean" } as Op,
  ] },
  // A final from the original that stays on this computer (never uploaded): the app links it into the job.
  { name: "final-from-original-on-this-computer", aspect: "16:9", kind: "final", localSource: true, ops: [
    { op: "set_clips", track: "v1", clips: [{ id: "a", start: 2, end: 12, label: "" }, { id: "b", start: 20, end: 30, label: "" }] } as Op,
    { op: "set_captions", on: true, look: "bold" } as Op,
  ] },
  // The first edit again: its footage now comes from the app's cache.
  { name: "captions-zoom-text-again", aspect: "16:9", kind: "preview", ops: [
    { op: "add_zoom", start: 3, end: 6, scale: 1.3, edit: true } as Op,
  ] },
];

async function makeMedia(dir: string) {
  const media = { src: jn(dir, "job", "source.mp4"), broll: jn(dir, "job", "broll.mp4"), music: jn(dir, "assets", "Lo Fi Track.m4a") };
  await mkdir(jn(dir, "job"), { recursive: true }); await mkdir(jn(dir, "assets"), { recursive: true });
  await ff(["-f", "lavfi", "-i", `testsrc2=s=1280x720:r=30:d=${SECONDS}`, "-f", "lavfi", "-i", `sine=f=220:d=${SECONDS}:sample_rate=48000`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", media.src]);
  await ff(["-f", "lavfi", "-i", "mandelbrot=s=1280x720:r=30", "-t", "6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", media.broll]);
  await ff(["-f", "lavfi", "-i", `sine=f=500:d=${SECONDS}:sample_rate=48000`, "-c:a", "aac", media.music]);
  return media;
}

async function runCase(c: Case, o: { root: string; api: string; have: string[]; cpus: number; reports: Report[]; uploaded: Map<string, number> }) {
  const base = jn(o.root, c.name);
  const media = await makeMedia(base);
  const job = jn(base, "job");
  let s: Snapshot = { timeline: buildInitialTimeline(tr, SECONDS, "clean", [], "v"), name: c.name, aspect: c.aspect, styleId: "s2" };
  s = applyOp(s, { op: "batch", ops: c.ops as never }, ctx).snap;
  const plan: RenderPlan = planRender({ kind: c.kind, snapshot: s, transcript: tr, source: SRC, videoId: "v", brollSeconds: { br: 6 } } as Parameters<typeof planRender>[0]);
  const files: PlanFiles = { source: media.src, output: jn(job, "out.mp4"), assPath: jn(job, "captions.ass"), fontsDir: FONTS_DIR, broll: Object.fromEntries(plan.broll.map((b) => [b.clipId, media.broll])), audio: Object.fromEntries(plan.audio.map((a) => [a.clipId, media.music])), graphics: {}, graphicSeconds: {}, videos: {}, under: {}, looks: {} };
  if (plan.ass) await writeFile(files.assPath!, plan.ass);
  if (plan.assBehind) { files.assBehindPath = jn(job, "behind.ass"); await writeFile(files.assBehindPath, plan.assBehind); }
  const hw = hwOptsFor(o.have);
  const runs: Run[] = [];
  const outputs: Out[] = [];
  const finalPath = c.kind === "final" ? jn(job, "final.mp4") : files.output;
  let pieces = 0;
  if (c.pieces) {
    const p = await macPieceRuns({ plan, files: { ...files, output: finalPath }, source: SRC, dir: job, cpus: o.cpus, gainDb: 0, audioBitrate: "192k", hw, parallel: c.pieces });
    if (!p) throw new Error("the export did not split into pieces");
    runs.push(...p.runs);
    pieces = p.count;
  } else {
    const a = ffmpegArgs(plan, { ...files, output: finalPath }, SRC, { threads: o.cpus, inputThreads: o.cpus * 2, loudnessGainDb: 0, ...hw });
    runs.push({ args: a.args, graph: a.filterGraph, seconds: plan.outputSeconds });
  }
  outputs.push({ path: finalPath, type: "video/mp4", ...(c.kind === "final" ? { save: `${c.name}.mp4` } : {}) });
  if (c.kind === "final") {
    const log = jn(job, "measure.log");
    runs.push({ args: measureArgs(finalPath), log, optional: true });
    outputs.push({ path: log, type: "text/plain", optional: true });
    [0.25, 0.75].forEach((f, k) => {
      const fp = jn(job, `mf${k}.jpg`);
      runs.push({ args: frameArgs(finalPath, plan.outputSeconds * f, fp, 960), optional: true });
      outputs.push({ path: fp, type: "image/jpeg", optional: true });
    });
  }
  // The original kept elsewhere on this computer (its own folder, a name with spaces).
  let original: string | null = null;
  if (c.localSource) {
    original = jn(base, "My Videos", "Original take 1.mp4");
    await mkdir(dirname(original), { recursive: true });
    await writeFile(original, await readFile(media.src));
  }
  const task = await taskFor({ id: c.name, api: o.api, root: o.root, dir: job, runs, outputs, parallel: c.pieces, ...(original ? { local: new Map([["source.mp4", "vid_original1"]]) } : {}) });
  if (original && !task.inputs.some((i) => i.local)) throw new Error("the source was not sent as an original on this computer");
  render.checkTask(task, { allowHttp: true });
  const states = new Set<string>();
  const t0 = Date.now();
  const saveDir = jn(base, "Downloads");
  await mkdir(jn(base, "work"), { recursive: true });
  await mkdir(saveDir, { recursive: true });
  const r = await render.runTask(task, { ffmpeg: FFMPEG, cacheDir: jn(o.root, "cache"), workDir: jn(base, "work"), saveDir, allowHttp: true, localFile: async (id: string, size: number) => (original && id === "vid_original1" && (await stat(original)).size === size ? original : null), onState: (st: { phase: string }) => states.add(st.phase) });
  const secs = (Date.now() - t0) / 1000;
  if (!r.ok) throw new Error(`runTask failed: ${r.error || r.stopped}`);
  // Read back what was uploaded.
  const up = jn(o.root, "uploaded", c.name);
  const outName = fwd(relative(job, finalPath));
  const p = await probeOut(jn(up, outName));
  const v = p.streams.find((x) => x.codec_type === "video"), au = p.streams.find((x) => x.codec_type === "audio");
  const dur = Number(p.format.duration);
  const problems: string[] = [];
  if (!v || v.width !== plan.width || v.height !== plan.height) problems.push(`picture ${v?.width}x${v?.height}, wanted ${plan.width}x${plan.height}`);
  if (!au) problems.push("no sound");
  if (Math.abs(dur - plan.outputSeconds) > 0.25) problems.push(`length ${dur.toFixed(2)}s, wanted ${plan.outputSeconds.toFixed(2)}s`);
  if (!["download", "render", "upload"].every((x) => states.has(x))) problems.push(`phases seen: ${[...states].jn(",")}`);
  if (c.kind === "final") {
    for (const n of ["measure.log", "mf0.jpg", "mf1.jpg"]) if (!existsSync(jn(up, n))) problems.push(`no ${n} uploaded`);
    if (existsSync(jn(up, "measure.log")) && !/I:\s+-?\d/.test(await readFile(jn(up, "measure.log"), "utf8"))) problems.push("measure.log has no loudness");
    if (!r.savedPath || !existsSync(r.savedPath)) problems.push("the final was not kept in Downloads");
  }
  // A frame from the middle is not one flat colour (the edit drew something).
  const mid = await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-ss", String(plan.outputSeconds / 2), "-i", jn(up, outName), "-frames:v", "1", "-vf", "scale=64:-2,format=gray", "-f", "rawvideo", "pipe:1"], { encoding: "buffer", maxBuffer: 8 << 20 });
  const px = mid.stdout as Buffer;
  if (!px.length || Math.max(...px) - Math.min(...px) < 20) problems.push("the middle frame is flat");
  const done = o.reports.filter((x) => x.what === "done").length, failed = o.reports.filter((x) => x.what === "failed");
  if (original && !existsSync(original)) problems.push("the original was removed");
  if (failed.length) problems.push(`reported failed: ${JSON.stringify(failed.map((f) => f.body))}`);
  if (!done) problems.push("never reported done");
  return { secs, plan: `${plan.width}x${plan.height} ${plan.outputSeconds.toFixed(2)}s`, codec: v?.codec_name, pieces, inputs: task.inputs.length, fonts: task.fonts?.length ?? 0, problems };
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), "rendrr-desktop-real-"));
  const { server, reports, uploaded } = standIn(root);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const info = await render.probeFfmpeg(FFMPEG);
  console.log(`platform ${process.platform} ${process.arch}, node ${process.version}, ffmpeg ${info.version} (${info.ok ? "ok" : info.why})`);
  console.log(`have: ${info.have.join(" ")}`);
  if (!info.ok) process.exit(1);
  const missing = ["ass", "libx264"].filter((f) => !info.have.includes(f));
  if (missing.length) console.log(`WARNING: this FFmpeg lacks ${missing.join(", ")}`);
  const cpus = (await import("node:os")).cpus().length;
  let failures = 0;
  for (const c of CASES) {
    if (ONLY && c.name !== ONLY) continue;
    reports.length = 0;
    try {
      const r = await runCase(c, { root, api, have: info.have, cpus, reports, uploaded });
      const ok = !r.problems.length;
      if (!ok) failures++;
      console.log(`${ok ? "PASS" : "FAIL"} ${c.name}: ${r.plan} ${r.codec}${r.pieces ? `, ${r.pieces} pieces` : ""}, ${r.inputs} inputs, ${r.fonts} fonts, ${r.secs.toFixed(1)}s${ok ? "" : `\n  - ${r.problems.join("\n  - ")}`}`);
    } catch (e) {
      failures++;
      console.log(`FAIL ${c.name}: ${(e as Error).stack || e}`);
      const failed = reports.filter((x) => x.what === "failed");
      if (failed.length) console.log(`  reported: ${JSON.stringify(failed.map((f) => f.body))}`);
    }
  }
  server.close();
  if (KEEP) console.log(`kept ${root}`); else await rm(root, { recursive: true, force: true }).catch(() => {});
  console.log(failures ? `${failures} failed` : "all passed");
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
