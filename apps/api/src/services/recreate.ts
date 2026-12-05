// Recreate a reference end to end (Rendrr's port of reanimate, MIT, github.com/NiazMorshed2007/reanimate). The AI reads
// the reference frame by frame (get_filmstrip) and as a spec (get_style spec, from its style file), builds the edit, and
// checks it (compare_to_reference): the edit's plan against the spec, row by row, nothing rendered; and the latest
// preview's frames against the reference's, frame by frame (the worker's frames queue, kept in storage).
import { AppError, enqueue, getText, headObject, newRedis, notFound, signGet, type FramesJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import {
  PREFIX, QUEUES, STYLE_FILE_VERSION, cameraTracksText, checkAgainstReference, checkText, compareKey, compareText, filmstripKey, referenceSpec, COPY_KEYS, type CopyChoices, specText, withFrames,
  type CompareReport, specDrawn, type FilmstripManifest, type Fidelity, type ReferenceCheck, type Snapshot, type StyleFile, type Transcript,
} from "@rendrr/shared";
import { planRender, type RenderPlan, type SourceInfo } from "@rendrr/shared/renderPlan";
import { QueueEvents } from "bullmq";
import { getOwnedProject } from "./projects";
import { analyzeReference } from "./styleFiles";
import { otherVideoIds } from "./sequence";

/** How long a tool waits for the worker before saying "ask again" (clients drop calls after about a minute). */
const WAIT_MS = 50_000;
const FILM = { cols: 4, rows: 3, tile: 240 };
/** At most this many sheets of 12 frames on one call (the chat takes up to 8 pictures). */
const SHEETS_MAX = 8;
const COMPARE_FPS = 25;
const r2 = (n: number) => Math.round(n * 100) / 100;

let events: QueueEvents | null = null;
/** The frames job's answer, or null when it is still working after `ms` (it keeps going and saves what it makes). */
async function work(data: FramesJob, ms = WAIT_MS): Promise<{ key: string } | null> {
  events ||= new QueueEvents(QUEUES.frames.name, { connection: newRedis() });
  const job = await enqueue<FramesJob>("frames", data, { jobId: `recreate-${(data.filmstrip ?? data.compare)!.key.replace(/[^\w-]/g, "_").slice(-180)}` });
  try { return (await job.waitUntilFinished(events, ms)) as { key: string }; }
  catch (e) {
    if (/timed out|before finishing/i.test((e as Error).message)) return null;
    throw new AppError(`Rendrr could not read the frames: ${(e as Error).message.slice(0, 300)}`, 502, "frames-failed");
  }
}
const readJson = async <T,>(key: string) => JSON.parse(await getText(key)) as T;

// ---------------------------------------------------------------------------------------------
// get_filmstrip
// ---------------------------------------------------------------------------------------------
export async function filmstrip(userId: string, i: { videoId?: string; renderId?: string; projectId?: string; from?: number; to?: number; fps?: number }): Promise<{ text: string; images?: string[] }> {
  let base: string, seconds: number, what: string, src: { videoId?: string; renderId?: string }, edit = false;
  if (i.videoId) {
    const v = await prisma.video.findUnique({ where: { id: i.videoId }, select: { id: true, userId: true, name: true, seconds: true, status: true, proxyKey: true, kind: true } });
    if (!v || v.userId !== userId) throw notFound("That video is not in the library. Use list_footage for the ids.");
    if (!v.proxyKey || v.status !== "ready") return { text: `"${v.name}" has no preview copy to read yet (${v.status}).` };
    base = `${PREFIX.frames}${userId}/${v.id}/`; seconds = v.seconds; what = `${v.kind === "reference" ? "the reference" : "the video"} "${v.name}"`; src = { videoId: v.id };
  } else {
    const r = i.renderId
      ? await prisma.render.findFirst({ where: { id: i.renderId, userId, status: "done", outputKey: { not: null } } })
      : i.projectId ? await prisma.render.findFirst({ where: { projectId: (await getOwnedProject(userId, i.projectId)).id, kind: "preview", status: "done", outputKey: { not: null } }, orderBy: { createdAt: "desc" } }) : null;
    if (!r) return { text: i.renderId ? "That render is not done, or not yours." : i.projectId ? "This edit has no preview yet: render_preview first." : "Send videoId (a video or a reference), renderId, or projectId (its latest preview)." };
    if (!/\.mp4$/.test(r.outputKey!)) return { text: "That render is not a video (a sound-only file or a GIF): it has no frames to read." };
    base = r.outputKey!.replace(/\.mp4$/, "-"); seconds = r.seconds; what = `${r.kind === "final" ? "final" : "preview"} v${r.version}`; src = { renderId: r.id }; edit = true;
  }
  const from = Math.max(0, Math.min(seconds, i.from ?? 0)), to = Math.max(from + 0.1, Math.min(seconds, i.to ?? seconds));
  const per = FILM.cols * FILM.rows, len = to - from;
  // Every frame of the range up to 8 sheets: a frame rate that fits (or the one asked, capped to it).
  const most = per * SHEETS_MAX;
  const fps = r2(Math.max(0.2, Math.min(30, i.fps ?? Math.min(10, (per * 4) / len), most / len)));
  const opts = { from: r2(from), to: r2(to), fps, ...FILM };
  const key = filmstripKey(base, opts);
  let have = (await headObject(`${key}.json`)) ? { key: `${key}.json` } : null;
  if (!have) have = await work({ ...src, times: [], filmstrip: { key, ...opts } });
  if (!have) return { text: `Making the filmstrip of ${what} (${Math.round(len * fps)} frames): call get_filmstrip again with the same values in a moment.` };
  const m = await readJson<FilmstripManifest>(have.key);
  const images = await Promise.all(m.sheets.slice(0, SHEETS_MAX).map((s) => signGet(s.key!, 900)));
  const L = [`FILMSTRIP of ${what}, ${m.from}-${m.to}s at ${m.fps} fps: ${m.frames} frames on ${m.sheets.length} sheets of ${m.cols} x ${m.rows}, each frame labelled with its ${edit ? "edit " : ""}time and number.`];
  m.sheets.forEach((s, k) => L.push(`Sheet ${k + 1}: ${s.times[0].toFixed(2)}-${s.times[s.times.length - 1].toFixed(2)}s`));
  L.push("Read every sheet, row by row: for each thing on screen, the first frame it changes and the frame it rests; what does not move matters too. Narrow from/to and raise fps to read a moment closer.");
  return { text: L.join("\n"), images };
}

// ---------------------------------------------------------------------------------------------
// compare_to_reference
// ---------------------------------------------------------------------------------------------
/** The reference: a library video (its newest ready style file) or a style file id; else the edit's own reference. */
async function referenceOf(userId: string, p: { reference: unknown }, refId?: string): Promise<{ videoId: string; name: string; file: { id: string; name: string; data: StyleFile } | null; note: string }> {
  let id = refId?.trim();
  if (!id) {
    const r = p.reference as { kind?: string; id?: string } | null;
    if (r?.kind === "video" && r.id) id = r.id;
    else throw new AppError("Which reference? Send referenceId (the reference video's id, or its style file's), or attach one to the edit with set_reference.", 400, "invalid-input");
  }
  const sf = await prisma.styleFile.findFirst({ where: { id, userId } });
  const videoId = sf?.videoId ?? id;
  const v = await prisma.video.findUnique({ where: { id: videoId }, select: { id: true, userId: true, name: true } });
  if (!v || v.userId !== userId) throw notFound("That reference is not in the library. list_footage kind reference lists them.");
  const ready = sf?.status === "ready" ? sf : await prisma.styleFile.findFirst({ where: { userId, videoId: v.id, status: "ready" }, orderBy: { createdAt: "desc" } });
  if (ready) return { videoId: v.id, name: v.name, file: { id: ready.id, name: ready.name, data: ready.data as unknown as StyleFile }, note: (ready.data as { v?: number } | null)?.v === STYLE_FILE_VERSION ? "" : " (measured by an older Rendrr: analyze_reference again true keeps every cut and caption chunk)" };
  // Not measured yet: measure it now (it answers when a short one is done, else says how far it got).
  const a = await analyzeReference(userId, { videoId: v.id });
  const made = await prisma.styleFile.findFirst({ where: { userId, videoId: v.id, status: "ready" }, orderBy: { createdAt: "desc" } });
  return { videoId: v.id, name: v.name, file: made ? { id: made.id, name: made.name, data: made.data as unknown as StyleFile } : null, note: made ? "" : a.text };
}

/** The edit's render plan now (a preview's), for its rows: what plays, where, how. */
export async function planOf(userId: string, p: { id: string; videoId: string; timeline: unknown; name: string; aspect: string; styleId: string | null }): Promise<{ plan: RenderPlan; sceneCuts: Record<string, number[]> }> {
  const v = await prisma.video.findUniqueOrThrow({ where: { id: p.videoId }, include: { analysis: true } });
  const snapshot = { timeline: p.timeline, name: p.name, aspect: p.aspect, styleId: p.styleId } as unknown as Snapshot;
  const transcript = (v.analysis?.transcript as unknown as Transcript) || [];
  const src = (x: { width: number | null; height: number | null; fps: number | null; seconds: number; hasAudio: boolean }): SourceInfo => ({ width: x.width ?? 1080, height: x.height ?? 1920, fps: x.fps ?? 30, seconds: x.seconds, hasAudio: x.hasAudio });
  const ids = otherVideoIds(snapshot.timeline, p.videoId);
  const v2 = (snapshot.timeline.tracks.v2 as { videoId?: string }[]).map((c) => c.videoId).filter((x): x is string => !!x);
  const graphics = (snapshot.timeline.tracks.v3 as { id: string; kind?: string }[]).filter((c) => c.kind === "graphic").map((c) => c.id);
  const rows = ids.length || v2.length ? await prisma.video.findMany({ where: { id: { in: [...ids, ...v2] }, userId }, include: { analysis: true } }) : [];
  // Each video's own cuts (measured at upload): edited footage cuts inside a clip.
  const sceneCuts = Object.fromEntries([v, ...rows].map((x) => [x.id, ((x.analysis?.sceneCuts as unknown as number[]) || []).filter((c) => typeof c === "number")]));
  const plan = planRender({
    kind: "preview", snapshot, transcript, source: src(v), videoId: v.id,
    sources: Object.fromEntries(rows.filter((o) => ids.includes(o.id)).map((o) => [o.id, src(o)])),
    transcripts: Object.fromEntries(rows.filter((o) => ids.includes(o.id)).map((o) => [o.id, (o.analysis?.transcript as unknown as Transcript) || []])),
    brollSeconds: Object.fromEntries(rows.map((o) => [o.id, o.seconds])),
    graphicsReady: Object.fromEntries(graphics.map((g) => [g, true])),
  });
  return { plan, sceneCuts };
}

export type ComparedOut = { text: string; images?: string[]; data?: { check: ReferenceCheck | null; report: CompareReport | null; styleFileId: string | null; renderId: string | null; pending?: boolean } };

/** The edit's copy choices (set_reference copy), when its reference is this video. */
function copyOf(p: { reference: unknown }, videoId: string): CopyChoices | null {
  const r = p.reference as { kind?: string; id?: string; copy?: CopyChoices } | null;
  return r?.kind === "video" && r.id === videoId ? r.copy ?? null : null;
}

export async function compareToReference(userId: string, i: { projectId: string; referenceId?: string; fidelity?: Fidelity; from?: number; to?: number; renderId?: string; frames?: boolean }): Promise<ComparedOut> {
  const p = await getOwnedProject(userId, i.projectId);
  const fidelity = i.fidelity ?? "timing";
  const ref = await referenceOf(userId, p, i.referenceId);
  if (!ref.file) return { text: `"${ref.name}" is being measured first (the spec comes from its measurements): ${ref.note}\ncompare_to_reference again once it is ready.`, data: { check: null, report: null, styleFileId: null, renderId: null, pending: true } };
  const spec = referenceSpec(ref.file.data, { from: i.from, to: i.to }, copyOf(p, ref.videoId));
  const L: string[] = [];
  // 1. The edit's plan against the spec: every row, nothing rendered.
  let check: ReferenceCheck | null = null;
  try {
    const { plan, sceneCuts } = await planOf(userId, p);
    check = checkAgainstReference(plan, spec, fidelity, { sceneCuts });
  } catch (e) {
    L.push(`The edit could not be read as a plan: ${(e as Error).message}. Fix that first (check_edit says more).`);
  }
  const planAt = L.length;
  // 2. The latest preview's frames against the reference's, frame by frame.
  let report: CompareReport | null = null, images: string[] = [], renderId: string | null = null;
  if (i.frames !== false) {
    const r = i.renderId
      ? await prisma.render.findFirst({ where: { id: i.renderId, projectId: p.id, status: "done", outputKey: { not: null } } })
      : await prisma.render.findFirst({ where: { projectId: p.id, kind: "preview", status: "done", outputKey: { not: null } }, orderBy: { createdAt: "desc" } });
    if (!r) L.push("", "FRAMES: no preview of this edit yet, so only the plan was checked. When the plan passes, render_preview once and compare again for the frames.");
    else if (!/\.mp4$/.test(r.outputKey!)) L.push("", "FRAMES: the latest render is not a video, so only the plan was checked.");
    else {
      renderId = r.id;
      const o = { refFrom: spec.from, refTo: spec.to, fps: COMPARE_FPS };
      const key = compareKey(r.outputKey!, ref.videoId, o);
      const have = (await headObject(`${key}.json`)) ? { key: `${key}.json` } : await work({ renderId: r.id, times: [], compare: { key, refVideoId: ref.videoId, ...o, refCuts: spec.rows.filter((x) => x.kind === "cut").map((x) => x.start), drawn: specDrawn(spec) } });
      if (!have) L.push("", `FRAMES: comparing preview v${r.version} with the reference frame by frame (${Math.round((spec.to - spec.from) * COMPARE_FPS)} frames). compare_to_reference again with the same values in a minute shows it.`);
      else {
        report = await readJson<CompareReport>(have.key);
        // The worst moments first (where it differs, at full size), then the sheets.
        const worst = (report.match?.worst ?? []).filter((w) => w.key).slice(0, 3).map((w) => w.key!);
        images = await Promise.all([...worst, ...report.sheets.slice(0, 6 - worst.length).map((s) => s.key!)].map((k) => signGet(k, 900)));
        // The preview is of this version: what the plan could not see is judged on its frames.
        if (check && r.version === p.currentVersion) check = withFrames(check, report, r.version);
        L.push("", compareText(report, { fidelity, renderVersion: r.version, editVersion: p.currentVersion, refName: ref.name }));
      }
    }
  }
  if (check) L.splice(planAt, 0, checkText(ref.name, check) + ref.note);
  return { text: L.join("\n"), images, data: { check, report, styleFileId: ref.file.id, renderId } };
}

/** get_style spec: the reference's spec (every cut, text, zoom, hit and caption chunk), from its style file. */
export async function specOut(userId: string, styleId: string, range: { from?: number; to?: number }): Promise<string | null> {
  const f = await prisma.styleFile.findUnique({ where: { id: styleId } });
  if (!f || f.userId !== userId) return null;
  if (f.status !== "ready") return f.status === "failed" ? `Style file ${f.id} failed: ${f.error ?? "unknown error"}.` : `Style file ${f.id} is being measured (${f.progress}%). Ask again in a little while.`;
  return specText(f.id, f.name, referenceSpec(f.data as unknown as StyleFile, range));
}

/** get_style {camera: true}: each part's camera frame by frame as JSON, ready to paste into a graphic (rendrr.camera),
 *  with how to use it. Only the parts inside from-to; times stay the reference's. */
export async function cameraOut(userId: string, styleId: string, range: { from?: number; to?: number }): Promise<string | null> {
  const f = await prisma.styleFile.findUnique({ where: { id: styleId } });
  if (!f || f.userId !== userId) return null;
  if (f.status !== "ready") return f.status === "failed" ? `Style file ${f.id} failed: ${f.error ?? "unknown error"}.` : `Style file ${f.id} is being measured (${f.progress}%). Ask again in a little while.`;
  const data = f.data as unknown as StyleFile;
  const all = data.map?.cameraTracks;
  if (!all) return `Style file ${f.id} has no camera tracks (measured before they were added): analyze_reference {videoId, again: true} measures it again with them.`;
  const from = range.from ?? 0, to = range.to ?? Infinity;
  const tracks = all.filter((t) => t.to > from && t.from < to);
  return [`CAMERA TRACKS of style file ${f.id} "${f.name}" (${data.video.size.join("x")}), seconds of the reference. Each moving part: v[k] = [scale, cx, cy] for the frame at from + k/fps: the world point at the centre of the frame, in the pixels of the frame at "anchor" (draw that part's world, background included, as the anchor frame shows it), and the zoom. In the graphic: var CAM = <a track>; rendrr.camera(worldEl, CAM, t - <where the part starts in your graphic> + CAM.from) every frame; the world element holds the background too, so everything moves together. Parts with moves false hold still.`,
    ...cameraTracksText(tracks, from, Math.min(to, data.video.seconds), data.video.size),
    "", JSON.stringify(tracks)].join("\n");
}

/** check_edit's line about the reference attached to the edit (set_reference with a measured reference video): how the
 *  edit stands against its spec, in one line. Nothing when there is none or it is not measured. */
export async function referenceCheckLine(userId: string, p: { id: string; videoId: string; timeline: unknown; name: string; aspect: string; styleId: string | null; reference: unknown }): Promise<string> {
  const r = p.reference as { kind?: string; id?: string } | null;
  if (r?.kind !== "video" || !r.id) return "";
  try {
    const f = await prisma.styleFile.findFirst({ where: { userId, videoId: r.id, status: "ready" }, orderBy: { createdAt: "desc" } });
    const v = f ? await prisma.video.findUnique({ where: { id: r.id }, select: { name: true } }) : null;
    if (!f || !v) return "";
    const spec = referenceSpec(f.data as unknown as StyleFile, {}, copyOf(p, r.id));
    // A recreation of the whole reference is about as long as it; a much shorter edit is in its style, so habits only.
    const { plan, sceneCuts } = await planOf(userId, p);
    const fidelity: Fidelity = Math.abs(plan.outputSeconds - spec.to) <= Math.max(1, spec.to * 0.1) ? "timing" : "style";
    const c = checkAgainstReference(plan, spec, fidelity, { sceneCuts });
    return `REFERENCE "${v.name}" (${fidelity === "timing" ? "moment by moment" : "habits"}): ${c.pass ? "the edit matches its spec" : `${c.counts.pass} rows pass, ${c.counts.fail} fail, ${c.counts.missing} missing, ${c.counts.extra} too many${c.habits.length ? `; ${c.habits.filter((h) => h.pass).length} of ${c.habits.length} habits` : ""}`}. compare_to_reference shows each row and checks the preview's frames.`;
  } catch { return ""; }
}

// ---------------------------------------------------------------------------------------------
// The editor's Breakdown tab (the Reference monitor): the reference's spec, measured on request, and the check
// ---------------------------------------------------------------------------------------------
/** What the web shows of a spec: plain rows (when, what kind, what) and nothing else. The full spec (how each row is
 *  made, its easing, the tools to use) is the AI's only, over MCP (get_style spec, compare_to_reference). */
export type WebSpec = { rows: { id: string; kind: string; start: number; end: number | null; what: string; copied: boolean }[]; copying: string[]; notCopying: string[]; asked: boolean };
/** A row's words without the making of it (curves, element ids). */
const plainWhat = (w: string) => w.replace(/,?\s*cubic-bezier\([^)]*\)/g, "").replace(/\b(image|icon|text|button|card|shape) E\d+\b/g, "$1").replace(/,\s*inside E\d+/g, "").replace(/\s{2,}/g, " ").trim();
const webSpec = (f: StyleFile, copy: CopyChoices | null): WebSpec => {
  const s = referenceSpec(f, {}, copy);
  return { rows: s.rows.map((r) => ({ id: r.id, kind: r.kind, start: r.start, end: r.end, what: plainWhat(r.what), copied: !r.optional })),
    copying: COPY_KEYS.filter((k) => s.copy[k].on), notCopying: COPY_KEYS.filter((k) => !s.copy[k].on), asked: s.copyAsked };
};
export type BreakdownOut = { reference: { id: string; name: string } | null; status: "none" | "measuring" | "ready" | "failed"; progress: number; error: string | null; styleFileId: string | null; spec: WebSpec | null };
export async function breakdownOf(userId: string, projectId: string): Promise<BreakdownOut> {
  const p = await getOwnedProject(userId, projectId);
  const r = p.reference as { kind?: string; id?: string; name?: string } | null;
  if (r?.kind !== "video" || !r.id) return { reference: null, status: "none", progress: 0, error: null, styleFileId: null, spec: null };
  const v = await prisma.video.findUnique({ where: { id: r.id }, select: { id: true, name: true, userId: true } });
  if (!v || v.userId !== userId) return { reference: null, status: "none", progress: 0, error: null, styleFileId: null, spec: null };
  const f = await prisma.styleFile.findFirst({ where: { userId, videoId: v.id }, orderBy: { createdAt: "desc" } });
  const ready = f?.status === "ready" ? f : await prisma.styleFile.findFirst({ where: { userId, videoId: v.id, status: "ready" }, orderBy: { createdAt: "desc" } });
  const ref = { id: v.id, name: v.name };
  if (f && f.status !== "ready" && f.status !== "failed" && (!ready || ready.createdAt < f.createdAt)) return { reference: ref, status: "measuring", progress: f.progress, error: null, styleFileId: f.id, spec: ready ? webSpec(ready.data as unknown as StyleFile, copyOf(p, v.id)) : null };
  if (ready) return { reference: ref, status: "ready", progress: 100, error: null, styleFileId: ready.id, spec: webSpec(ready.data as unknown as StyleFile, copyOf(p, v.id)) };
  if (f?.status === "failed") return { reference: ref, status: "failed", progress: 0, error: f.error, styleFileId: f.id, spec: null };
  return { reference: ref, status: "none", progress: 0, error: null, styleFileId: null, spec: null };
}
/** Break the reference down (measure it into a style file); again: measure a measured one again. */
export async function startBreakdown(userId: string, projectId: string, again = false): Promise<BreakdownOut> {
  const b = await breakdownOf(userId, projectId);
  if (!b.reference) throw new AppError("Attach a reference video first (the Reference monitor, or your AI's set_reference).", 400, "invalid-input");
  if (b.status !== "measuring" && (again || b.status !== "ready")) await analyzeReference(userId, { videoId: b.reference.id, again: again || b.status === "failed" });
  return breakdownOf(userId, projectId);
}
