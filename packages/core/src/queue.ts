import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";
import { QUEUES, type Aspect } from "@rendrr/shared";
import { env } from "./env";

// BullMQ needs its own connections; pub/sub needs dedicated ones too.
let conn: Redis | null = null;
export function redis(): Redis {
  if (!conn) conn = new Redis(env().REDIS_URL, { maxRetriesPerRequest: null, family: 0 });
  return conn;
}
export function newRedis(): Redis {
  return new Redis(env().REDIS_URL, { maxRetriesPerRequest: null, family: 0 });
}

export type QueueName = keyof typeof QUEUES;
const queues = new Map<string, Queue>();
export function queue(name: QueueName): Queue {
  let q = queues.get(name);
  if (!q) { q = new Queue(QUEUES[name].name, { connection: redis() }); queues.set(name, q); }
  return q;
}

/** Which line a render waits in: finals in "render", everything else (previews, samples, storyboards) in "preview",
 *  so a long final never holds up a preview. The worker takes both, each at its own pace. */
export const renderQueueOf = (kind: string): QueueName => (kind === "final" ? "render" : "preview");
/** Both lines a render can be in (a render queued before the preview line existed is still in "render"). */
export const RENDER_QUEUES: QueueName[] = ["preview", "render"];

/** How many renders are ahead of this one in its line (those running and those queued before it); null once it runs
 *  or when it is not in the line. The export window shows it while a render waits (audit #27). */
export async function renderAhead(renderId: string, kind: string): Promise<number | null> {
  const q = queue(renderQueueOf(kind));
  const job = await q.getJob(renderId).catch(() => null);
  if (!job) return null;
  const state = await job.getState().catch(() => "unknown");
  if (state !== "waiting" && state !== "prioritized" && state !== "delayed") return null;
  const [waiting, active] = await Promise.all([q.getJobs(["waiting", "prioritized"], 0, 499).catch(() => []), q.getActiveCount().catch(() => 0)]);
  // Ahead: a faster plan's render (a lower priority number) whenever it came, the same plan's that came first.
  const pr = (j: { opts?: { priority?: number } }) => j.opts?.priority || 0;
  return active + waiting.filter((j) => j && j.id !== job.id && (pr(j) < pr(job) || (pr(j) === pr(job) && j.timestamp <= job.timestamp))).length;
}

export type ProxyJob = { videoId: string };
export type AnalyzeJob = { videoId: string };
export type RenderJob = { renderId: string };
/** A finished final copied into the user's Google Drive (the render's driveSave says where). */
export type DriveSaveJob = { renderId: string };
/** params: record a variant of a custom graphic with these window.params (all of them, defaults filled in). */
export type GraphicJob = { graphicId: string; params?: Record<string, unknown> };
/** remove_background: one block of a video's matte (footage k x MATTE_BLOCK s on), made ahead of the render. */
export type MatteJob = { videoId: string; userId: string; k: number; turn: number };
export type MaintenanceJob = { task: "cleanup" | "ensure-assets" | "stuck" | "storage" };
/** Frames at given times: from a render (output times) or from footage / a reference (original times). */
/** overlays: a PNG (storage key) laid over the frame at the same index, the drawing on a comment (the app in the chat). */
export type FramesJob = { renderId?: string; videoId?: string; times: number[]; overlays?: (string | null)[];
  /** A pinned comment's spot (shares of the frame) at each time: that frame comes back ringed, then a close-up of it. */
  pins?: ({ x: number; y: number } | null)[]; colorSamples?: ColorSampleJob; faces?: FaceJob; track?: TrackJob;
  /** A storyboard's panel pictures (storage keys) with a comment's drawing (a clear PNG's key) laid on each. */
  stills?: { key: string; overlay: string }[];
  /** The footage picker: make the tiny hover preview of this video (hoverKeyOf), once. */
  hover?: string;
  /** Recreate (reanimate's port): labelled contact sheets of a video (original seconds) or a render (edit seconds),
   *  saved at key (key.json, key-N.jpg). */
  filmstrip?: FilmstripJob;
  /** Recreate: a render's frames against a reference video's, frame by frame, saved at key (key.json, key-N.jpg). */
  compare?: CompareJob;
  /** create_graphic layersFrom: a video's frame at `at` split into its elements and their layers (python/elements.py), with how
   *  each came on since `from` (the scene's start), saved at key (key.json, key/<id>.webp, key/plate.webp). */
  layers?: LayersJob };
export type LayersJob = { key: string; at: number; from?: number };
export type FilmstripJob = { key: string; from: number; to: number; fps: number; cols: number; rows: number; tile: number };
/** refCuts: the reference's cuts as measured (seconds of the reference): the frames list the same cuts as the spec. */
/** drawn: elements scored by themselves (python/frame_match.py): box as shares of the frame, window in reference seconds. */
export type CompareJob = { key: string; refVideoId: string; refFrom: number; refTo: number; fps: number; offset?: number | null; refCuts?: number[]; drawn?: DrawnItem[] };
export type DrawnItem = { id: string; box: [number, number, number, number]; window: [number, number]; text?: boolean };
/** Object tracking: a box drawn at footage second `at` on a clip's fitted frame (shares), followed over [srcIn, srcOut]. */
export type TrackJob = { videoId: string; srcIn: number; srcOut: number; rotate: number; fitY: number; focus?: { x: number; y: number }; w: number; h: number; at: number; box: { x: number; y: number; w: number; h: number } };
/** Phase 6: small frames of clips as the editor shows them (turned, fitted), for shot matching. fitY: 0.4 for V1
 *  (40% down, like the render's fit), 0.5 for b-roll; focus: a reframed V1 clip's (the fit cuts around it). */
export type ColorSampleJob = { w: number; h: number; clips: { id: string; videoId: string; srcIn: number; srcOut: number; rotate: number; fitY: number; focus?: { x: number; y: number } }[] };
export type ColorSamples = Record<string, { w: number; h: number; rgb: string }>;
/** Where the face is in V1 clips (set_framing fitFaceTo), found on 3 frames per clip turned and fitted at w x h. */
export type FaceJob = ColorSampleJob;
/** By clip: the face's centre (u across, v down, 0-1 of the fitted frame) and half its height as a share of the
 *  frame's, the median of the frames it was found on (found of `of`); null when no frame had a face. */
export type FaceSamples = Record<string, { u: number; v: number; r: number; found: number; of: number } | null>;
export type BreakdownJob = { videoId: string };
/** The deeper measurements of a video (sound every 10 ms, word alignment, faces and picture). */
/** force: measure again even when the video already has this version's measurements (its analysis just ran). */
export type DeepJob = { videoId: string; force?: boolean };
/** Engine Part 5: test_graphic. A few seconds of a graphic (a template or a custom graphic, with these params) over a
 *  video at a time, or a plain frame, at 540p. key: the test's hash (its files and result are kept under it a day). */
/** One picture of a page drawn by the graphics browser (a library item's preview frame, a sheet of icons), stored at
 *  `${PREFIX.tests}${userId}/${key}.png`. Sent on the test queue: `kind` tells it from a TestGraphicJob. */
/** Engine Part 4.4: measure a reference video into the style file row styleFileId. */
export type StyleJob = { styleFileId: string };
/** A blank canvas for an edit made from scratch: a solid colour, silent, at the edit's shape (the test queue). */
export type CanvasJob = { kind: "canvas"; videoId: string; width: number; height: number; seconds: number; color: string };
/** The user's own audio file (add_audio): the file as sent (srcKey) made into AAC 48 kHz stereo, its length measured. */
export type SoundJob = { kind: "sound"; soundId: string; srcKey: string };
/** An element (a logo or overlay picture, Assets page): the picture as sent (srcKey, kept) made into a 1 s transparent
 *  WebM that plays as a graphic, and a small PNG thumbnail (the test queue). */
export type ElementJob = { kind: "element"; graphicId: string; srcKey: string };
/** A reference from a YouTube, TikTok or Instagram link (Video.linkUrl): downloaded with yt-dlp, kept as an upload, then
 *  its preview made (the test queue). named: the user gave it a name (else it takes the video's title). */
export type LinkJob = { kind: "link"; videoId: string; named?: boolean };
/** Phase 22: read the start timecode of videos whose timecode was never read (made before it was read on probe). */
export type TimecodeJob = { kind: "timecode"; videoIds: string[] };
export type SnapshotJob = { kind: "snapshot"; userId: string; key: string; html: string; width: number; height: number; at: number };
export type SnapshotResult = { image: string; width: number; height: number; errors: string[]; ms: number };
/** fresh: a custom graphic drawn from its code for this test (rerecord), not from a kept recording. */
export type TestGraphicJob = { userId: string; key: string; graphicId: string; params?: Record<string, unknown>; fresh?: boolean; at: number; seconds: number; length?: number; aspect: Aspect; over?: { videoId: string; time: number } };
/** Storage keys of the clip and its frames (at `times`, test seconds); how long the graphic took to record (0: it had
 *  a recording) and the whole test; what of the frame and of the face it covers (Engine Part 3's measures). */
export type TestGraphicResult = {
  clip: string; frames: string[]; times: number[]; width: number; height: number; from: number; seconds: number; recordedMs: number; totalMs: number;
  cover: { min: number; avg: number; max: number; samples: number; visible: number } | null; face: { max: number; at: number; of: number } | null | undefined; warnings: string[];
};
/** Engine Part 3: a finished preview's sound transcribed again (its render's plan keeps it as `heard`). */
export type HeardJob = { renderId: string };
/** Where a video's deeper measurements are: the step, its percent and the time left (Redis, an hour). */
export type DeepProgress = { step: string; percent: number; etaSec: number | null };
const deepKey = (videoId: string) => `deep:${videoId}:progress`;
export async function writeDeepProgress(videoId: string, p: DeepProgress | null) {
  if (p) await redis().set(deepKey(videoId), JSON.stringify(p), "EX", 3600).catch(() => {});
  else await redis().del(deepKey(videoId)).catch(() => {});
}
export async function readDeepProgress(videoId: string): Promise<DeepProgress | null> {
  const s = await redis().get(deepKey(videoId)).catch(() => null);
  return s ? (JSON.parse(s) as DeepProgress) : null;
}

export async function enqueue<T extends object>(name: QueueName, data: T, opts: JobsOptions = {}) {
  const def = QUEUES[name];
  return queue(name).add(name, data, {
    attempts: def.attempts,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 7 * 86400, count: 2000 },
    removeOnFail: { age: 14 * 86400, count: 2000 },
    ...opts,
  });
}

// ---- live progress (renders, footage processing, project edits) ----
/** etaSec (Phase 7): seconds left, estimated; null while there is nothing to estimate from yet. */
/** on: where the render is being made now ("mac": the user's Mac app took it; device: that Mac's name). */
export type RenderProgress = { status: "queued" | "running" | "done" | "failed"; step: number; steps: string[]; percent: number; etaSec?: number | null; error?: string; code?: string; on?: "mac" | "cloud"; device?: string | null; platform?: "mac" | "windows";
  /** On the cloud for now, the user's computer expected to make the video next (the cloud gets it ready first: the
   *  footage, graphics, checks). */
  next?: { device: string | null; platform?: "mac" | "windows" } | null };
export const renderChannel = (id: string) => `render:${id}`;
export const projectChannel = (id: string) => `project:${id}`;

export async function publishRender(id: string, p: RenderProgress) {
  const r = redis();
  await r.set(renderChannel(id), JSON.stringify(p), "EX", 6 * 3600);
  await r.set(renderAlive(id), "1", "EX", 600);
  await r.publish(renderChannel(id), JSON.stringify(p));
}
/** Set with each progress report for ten minutes: a render past its time limit that still reports is not stuck (its
 *  limit was moved later while the user's computer fetched its files). */
export const renderAlive = (id: string) => `render:${id}:alive`;
export async function renderIsAlive(id: string): Promise<boolean> { return (await redis().exists(renderAlive(id))) > 0; }
export async function readRender(id: string): Promise<RenderProgress | null> {
  const s = await redis().get(renderChannel(id));
  return s ? (JSON.parse(s) as RenderProgress) : null;
}
/** A custom graphic's recording progress, for list_graphics and create_graphic (kept an hour). */
export type GraphicProgress = { percent: number; etaSec: number | null };
const graphicKey = (id: string) => `graphic:${id}:progress`;
export async function publishGraphic(id: string, p: GraphicProgress) {
  await redis().set(graphicKey(id), JSON.stringify(p), "EX", 3600);
}
export async function readGraphic(id: string): Promise<GraphicProgress | null> {
  const s = await redis().get(graphicKey(id)).catch(() => null);
  return s ? (JSON.parse(s) as GraphicProgress) : null;
}

export async function publishProject(id: string, msg: { version: number; by: string; text?: string }) {
  await redis().publish(projectChannel(id), JSON.stringify(msg));
}
