import { downloadFile, getBytes, type StyleJob } from "@rendrr/core";
import { Prisma, prisma } from "@rendrr/db";
import { allWords, buildStyleFile, type Breakdown, type DeepAudio, type ReferenceMap, type ReferenceMeasure, type StyleFile, type Transcript, type VisionDetails, type VisionSummary } from "@rendrr/shared";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { JobError, probe, run } from "../lib/ffmpeg";
import type { Ctx } from "../lib/job";

const HERE = dirname(fileURLToPath(import.meta.url));
const PYTHON = process.env.PYTHON_BIN || "python3";

/**
 * Engine Part 4.4: analyze_reference. A reference video measured into a style file (python/reference.py: text on screen,
 * what happens at each cut, the grade, the sound; with its breakdown, words and faces) and mapped end to end
 * (python/reference_map.py: scenes, camera moves, animations, colours, music, sound effects), saved on the style file row
 * for the AI only. Progress on the row; a failure is written there, in plain words.
 */
export async function styleJob(ctx: Ctx) {
  const { styleFileId } = ctx.job.data as StyleJob;
  const sf = await prisma.styleFile.findUnique({ where: { id: styleFileId } });
  if (!sf || sf.status === "ready" || !sf.videoId) return;
  const v = await prisma.video.findUnique({ where: { id: sf.videoId }, include: { analysis: true } });
  if (!v || v.userId !== sf.userId) throw new JobError("That video is gone.", "not-found", false);
  if (!v.proxyKey || v.status !== "ready") throw new JobError(`"${v.name}" has no preview copy yet (it is ${v.status}).`, "not-ready", false);
  const started = Date.now();
  let last = -1;
  // Progress is best effort: a failed write must not become a rejected promise nobody waits for.
  const report = async (pct: number) => { if (pct !== last) { last = pct; await prisma.styleFile.update({ where: { id: sf.id }, data: { progress: Math.min(99, pct) }, select: { id: true } }).catch(() => {}); } };

  const proxy = join(ctx.dir, "ref.mp4");
  await downloadFile(v.proxyKey, proxy);
  const info = await probe(proxy, { signal: ctx.signal });
  await report(3);
  const a = v.analysis;
  const words = allWords((a?.transcript as unknown as Transcript) || []).map((w) => ({ t: w.t, end: w.end ?? w.t + 0.3, w: w.text }));
  const breakdown = (a?.breakdown as unknown as Breakdown | null) ?? null;
  // The cuts: the breakdown's shots (one per scene), else the scene cuts measured at upload, put on their frames by
  // python/frame_match.py (HyperFrames' cuts: every frame, punch-ins and jump cuts too, flashes and whips told apart).
  const found = breakdown?.shots?.length ? breakdown.shots.slice(1).map((s) => s.start) : ((a?.sceneCuts as unknown as number[]) || []);
  const cuts = await exactCuts(ctx, proxy, found);
  const audio = (a?.audio as unknown as DeepAudio | null) ?? null;
  const speech = audio?.speech?.length ? audio.speech : words.map((w) => [w.t, w.end]);
  await writeFile(join(ctx.dir, "cuts.json"), JSON.stringify(cuts));
  await writeFile(join(ctx.dir, "speech.json"), JSON.stringify(speech));

  // Read at a short side of 360 (text 1.2% of the frame tall and up is found), keeping the shape.
  const W0 = info.width || v.width || 1080, H0 = info.height || v.height || 1920, k = 360 / Math.min(W0, H0);
  const w = Math.max(2, Math.round((W0 * k) / 2) * 2), h = Math.max(2, Math.round((H0 * k) / 2) * 2);
  const out = join(ctx.dir, "reference.json");
  await run(PYTHON, [join(HERE, "../../python/reference.py"), "--video", proxy, "--seconds", String(info.seconds || v.seconds), "--w", String(w), "--h", String(h),
    "--cuts", join(ctx.dir, "cuts.json"), "--speech", join(ctx.dir, "speech.json"), "--out", out],
    { signal: ctx.signal, onLine: (line) => { const m = /^PROGRESS (\d+)/.exec(line); if (m) void report(3 + Math.round(Number(m[1]) * 0.6)); } });
  const measure = JSON.parse(await readFile(out, "utf8")) as ReferenceMeasure;

  // The map, end to end. Best effort, with its own time limit (a minute plus 0.4 s a second of video): without it the
  // style file still has everything measured above.
  const mapOut = join(ctx.dir, "map.json");
  let map: ReferenceMap | null = null;
  try {
    await run(PYTHON, [join(HERE, "../../python/reference_map.py"), "--video", proxy, "--seconds", String(info.seconds || v.seconds), "--cuts", join(ctx.dir, "cuts.json"), "--speech", join(ctx.dir, "speech.json"), "--out", mapOut, "--width", String(W0), "--height", String(H0)],
      { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(60_000 + Math.round((info.seconds || v.seconds) * 400))]), stallMs: 120_000, onLine: (line) => { const m = /^PROGRESS (\d+)/.exec(line); if (m) void report(63 + Math.round(Number(m[1]) * 0.33)); } });
    map = JSON.parse(await readFile(mapOut, "utf8")) as ReferenceMap;
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    console.warn(`[style] ${v.id}: the map could not be made (${(e as Error).message.slice(0, 200)}); the style file goes without it`);
  }

  // The elements of each scene (text, images, icons, buttons, cards) and how each came on. Best effort, its own limit.
  if (map) {
    const elOut = join(ctx.dir, "elements.json");
    try {
      await run(PYTHON, [join(HERE, "../../python/elements.py"), "--video", proxy, "--map", mapOut, "--out", elOut],
        { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(45_000 + Math.round((info.seconds || v.seconds) * 300))]), stallMs: 90_000 });
      const el = JSON.parse(await readFile(elOut, "utf8")) as { scenes?: ReferenceMap["elements"] };
      if (el.scenes?.length) map.elements = el.scenes;
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      console.warn(`[style] ${v.id}: the elements could not be read (${(e as Error).message.slice(0, 200)}); the map goes without them`);
    }
  }

  if (map) await frameByFrame(ctx, proxy, map, W0, H0, v.id);

  // The faces at 10 fps (measured at upload), for punch-ins and zooms.
  const vs = (a?.vision as unknown as VisionSummary | null) ?? null;
  const vision = vs?.key ? await getBytes(vs.key).then((b) => JSON.parse(gunzipSync(b).toString()) as VisionDetails).catch(() => null) : null;
  const file = buildStyleFile({ video: { id: v.id, name: v.name, seconds: info.seconds || v.seconds, width: W0, height: H0 }, measure, breakdown, words, cuts, audio, vision, map });
  // The AI's notes on this reference (fonts, logo, what each scene shows) carry over from its newest earlier style file.
  const prev = await prisma.styleFile.findFirst({ where: { userId: sf.userId, videoId: v.id, status: "ready", id: { not: sf.id } }, orderBy: { createdAt: "desc" }, select: { data: true } }).catch(() => null);
  const notes = (prev?.data as unknown as { notes?: StyleFile["notes"] } | null)?.notes;
  if (notes) file.notes = notes;
  await prisma.styleFile.update({ where: { id: sf.id }, data: { status: "ready", progress: 100, error: null, data: file as unknown as Prisma.InputJsonValue }, select: { id: true } });
  console.log(`[style] ${v.id}: ${Math.round(info.seconds || v.seconds)}s reference measured in ${Math.round((Date.now() - started) / 1000)}s: ${measure.texts.length} texts, ${measure.transitions.length} cuts${map ? `, ${map.moves.length} camera moves, ${map.animations.length} animations, ${map.sfx.length} sound effects` : ", no map"}`);
}

/** The job failed for good: get_style says why. */
export async function styleFailed(styleFileId: string, message: string) {
  await prisma.styleFile.update({ where: { id: styleFileId }, data: { status: "failed", error: message.slice(0, 500) }, select: { id: true } }).catch(() => {});
}

/** The cuts on their frames: frame_match.py's every cut, and each earlier-found cut it has none near (a slow
 *  dissolve, which changes too little a frame to read as a cut) kept as it was. Its flashes and whips are not cuts.
 *  Best effort: without it, the cuts as found. */
async function exactCuts(ctx: Ctx, proxy: string, found: number[]): Promise<number[]> {
  const out = join(ctx.dir, "exact-cuts.json");
  try {
    await run(PYTHON, [join(HERE, "../../python/frame_match.py"), "cuts", "--video", proxy, "--out", out], { signal: ctx.signal });
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    console.warn(`[style] frame-exact cuts failed, keeping the cuts as found: ${(e as Error).message.slice(0, 200)}`);
    return found;
  }
  const r = JSON.parse(await readFile(out, "utf8")) as { fps: number; cuts: { t: number }[]; notCuts: { t: number }[] };
  const exact = r.cuts.map((c) => c.t);
  const near = (t: number, xs: number[], s: number) => xs.some((x) => Math.abs(x - t) <= s);
  const kept = found.filter((t) => !near(t, exact, 0.25) && !near(t, r.notCuts.map((n) => n.t), 2 / r.fps));
  return [...exact, ...kept].sort((x, y) => x - y);
}

/** HyperFrames' measures (python/frame_match.py) added to the map: when each part of the frame changes (events), and
 *  every move of each element over its scene (curves: position, size and fade on their frames, the ease by name and as
 *  a CSS linear() easing). Best effort, each with its own limit. */
async function frameByFrame(ctx: Ctx, proxy: string, map: ReferenceMap, W: number, H: number, id: string) {
  const script = join(HERE, "../../python/frame_match.py");
  const limit = (ms: number) => ({ signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(ms)]), stallMs: 90_000 });
  try {
    const out = join(ctx.dir, "events.json");
    await run(PYTHON, [script, "events", "--video", proxy, "--out", out], limit(120_000));
    const ev = JSON.parse(await readFile(out, "utf8")) as { events: NonNullable<ReferenceMap["events"]> };
    if (ev.events.length) map.events = ev.events.slice(0, 600);
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    console.warn(`[style] ${id}: the screen events could not be read (${(e as Error).message.slice(0, 200)})`);
  }
  // Every part's camera frame by frame (python/motion_measure.py camera): the reference's own path, for a graphic to
  // move its whole world along (references up to 2 minutes, about 5 s of work a second of video; longer ones keep the camera moves in words).
  const seconds = map.scenes.length ? map.scenes[map.scenes.length - 1].end : 0;
  if (seconds > 0 && seconds <= 120) {
    try {
      const out = join(ctx.dir, "camera.json");
      await run(PYTHON, [join(HERE, "../../python/motion_measure.py"), "camera", "--video", proxy, "--cuts", JSON.stringify(map.cuts), "--out", out], limit(60_000 + Math.round(seconds * 8_000)));
      const cam = JSON.parse(await readFile(out, "utf8")) as { scenes: NonNullable<ReferenceMap["cameraTracks"]> };
      map.cameraTracks = cam.scenes;
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      console.warn(`[style] ${id}: the camera tracks could not be read (${(e as Error).message.slice(0, 200)})`);
    }
  }
  // The 40 biggest elements that are not just there (or every one, when fewer), each tracked in its box with room to move.
  const items = (map.elements ?? []).flatMap((sc) => sc.elements.map((e) => ({ sc, e })))
    .filter(({ e }) => e.box[2] * e.box[3] < 0.5)
    .sort((a, b) => b.e.box[2] * b.e.box[3] - a.e.box[2] * a.e.box[3]).slice(0, 40)
    .map(({ sc, e }) => {
      const [x, y, w, h] = [e.box[0] * W, e.box[1] * H, e.box[2] * W, e.box[3] * H];
      const pad = Math.max(8, 0.5 * Math.max(w, h));
      const x0 = Math.max(0, x - pad), y0 = Math.max(0, y - pad);
      const roi = [x0, y0, Math.min(W - x0, w + 2 * pad), Math.min(H - y0, h + 2 * pad)].map((v) => Math.floor(v / 2) * 2);
      return { id: `${sc.start}:${e.id}`, roi, from: sc.start, to: sc.end, el: e };
    });
  if (!items.length) return;
  try {
    const inFile = join(ctx.dir, "curve-items.json"), out = join(ctx.dir, "curves.json");
    await writeFile(inFile, JSON.stringify(items.map(({ el: _el, ...i }) => i)));
    await run(PYTHON, [script, "curves", "--video", proxy, "--items", inFile, "--out", out], limit(60_000 + items.length * 5_000));
    const moves = JSON.parse(await readFile(out, "utf8")) as Record<string, NonNullable<(typeof items)[number]["el"]["moves"]>>;
    for (const it of items) if (moves[it.id]?.length) it.el.moves = moves[it.id];
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    console.warn(`[style] ${id}: the element curves could not be read (${(e as Error).message.slice(0, 200)})`);
  }
}
