// Names the UI shows. These strings are part of the contract with ui/rendrr-ui.html: do not reword them.
export const PROC_STEPS = ["Transcribing", "Finding silences", "Finding scene cuts", "Reading the frames"] as const;
export const DRIVE_STEPS = ["Linking", "Making preview", ...PROC_STEPS] as const;
export const LOCAL_STEPS = ["Making preview in your browser", "Uploading preview", ...PROC_STEPS] as const;
/** Footage brought in from the chat (add_footage): kept by Rendrr, its preview made on the server. */
export const UPLOAD_STEPS = ["Bringing it in", "Making preview", ...PROC_STEPS] as const;

export const PREVIEW_STEPS = ["Reading timeline", "Measuring loudness", "Cutting clips", "Burning captions", "Packing preview"] as const;
export const FINAL_RENDER_STEPS = ["Reading timeline", "Measuring loudness", "Cutting clips", "Adding zooms", "Mixing music", "Burning captions", "Encoding 1080p", "Cleaning up raw file"] as const;
export const FINAL_DRIVE_STEPS = ["Fetching raw from Drive", ...FINAL_RENDER_STEPS] as const;
export const ORIGINAL_UPLOAD_STEPS = ["Uploading original"] as const;

export const VIDEO_STATUSES = ["linking", "preview", "previewing", "uploading", "paused", "processing", "ready", "failed", "missing", "expired"] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];
export const BUSY_STATUSES: VideoStatus[] = ["linking", "preview", "previewing", "uploading", "processing"];

export const PROJECT_STATUSES = ["Draft", "Rendering", "Preview ready", "In review", "Changes requested", "Approved", "Final ready"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const ASPECTS = ["16:9", "9:16", "1:1", "4:5", "16:10"] as const;
export type Aspect = (typeof ASPECTS)[number];
/** Width over height of each shape (4:5 is Instagram's tall feed post). */
export const ASPECT_RATIO: Record<Aspect, number> = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5, "16:10": 16 / 10 };
/** The shape's name for people. */
export const ASPECT_NAME: Record<Aspect, string> = { "16:9": "Horizontal", "9:16": "Vertical", "1:1": "Square", "4:5": "Portrait", "16:10": "Mac screen" };
const evenPx = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** A frame of this shape whose short side is `short` pixels (even sizes, as encoders want). */
export function aspectSize(aspect: string, short: number): { width: number; height: number } {
  const r = ASPECT_RATIO[aspect as Aspect] ?? 16 / 9;
  return r >= 1 ? { width: evenPx(short * r), height: evenPx(short) } : { width: evenPx(short), height: evenPx(short / r) };
}
export const CAPTION_LOOKS = ["clean", "bold", "outline"] as const;
export type CaptionLook = (typeof CAPTION_LOOKS)[number];

export const ACTORS = ["user", "claude", "chatgpt", "rendrr"] as const;
export type Actor = (typeof ACTORS)[number];

// Queues and their hard limits (guard rails). Timeouts in ms.
export const QUEUES = {
  proxy: { name: "proxy", timeoutMs: 10 * 60_000, attempts: 2 },
  analyze: { name: "analyze", timeoutMs: 10 * 60_000, attempts: 2 },
  render: { name: "render", timeoutMs: 15 * 60_000, attempts: 1 },
  // Previews, samples and storyboards: their own line, so a long final never makes them wait (audit #2).
  preview: { name: "preview", timeoutMs: 15 * 60_000, attempts: 1 },
  graphic: { name: "graphic", timeoutMs: 2 * 60_000, attempts: 3 },
  maintenance: { name: "maintenance", timeoutMs: 10 * 60_000, attempts: 1 },
  frames: { name: "frames", timeoutMs: 60_000, attempts: 1 },
  breakdown: { name: "breakdown", timeoutMs: 10 * 60_000, attempts: 1 },
  deep: { name: "deep", timeoutMs: 10 * 60_000, attempts: 2 },
  // The transcriber gives up after 8 minutes; this is the job's limit around it.
  heard: { name: "heard", timeoutMs: 10 * 60_000, attempts: 2 },
  // Engine Part 5: test_graphic, a few seconds of a graphic over the footage; the tool waits under 10 s for it.
  test: { name: "test", timeoutMs: 90_000, attempts: 1 },
  // Engine Part 4.4: analyze_reference, a reference video measured into a style file (styleTimeoutMs).
  style: { name: "style", timeoutMs: 30 * 60_000, attempts: 1 },
  // A final copied into the user's Google Drive (save_to_drive): read from storage and sent in chunks.
  drive: { name: "drive", timeoutMs: 60 * 60_000, attempts: 2 },
  // remove_background: the person's matte of a video, made block by block ahead of the render (matteTimeoutMs).
  matte: { name: "matte", timeoutMs: 10 * 60_000, attempts: 2 },
} as const;
/** A matte job's limit: 3 minutes a block (about 1 minute for 10 s of 30 fps footage; twice that at 60 fps) and 2 minutes. */
export const matteTimeoutMs = (blocks: number) => 2 * 60_000 + blocks * 180_000;
/** A reference is read at about 7x its speed on the worker; the limit allows 0.5 s a second of video and 4 minutes. */
export const styleTimeoutMs = (seconds: number) => 5 * 60_000 + Math.round(seconds * 900); // the map (reference_map.py) adds about 0.4 s a second
/** The deeper measurements' limit grows with the footage: 0.6x its length (faces at 10 fps are most of it) plus a
 *  fixed 5 minutes; a 22-minute video gets 18 minutes. */
export const deepTimeoutMs = (seconds: number) => 5 * 60_000 + Math.round(seconds * 600);
export const PREVIEW_TIMEOUT_MS = 3 * 60_000;
export const FINAL_TIMEOUT_MS = 15 * 60_000;

/**
 * Render limits grow with the footage: the brief's 3 and 15 minutes hold footage up to 10 minutes long. Phase 7: a
 * final's limit also grows with its quality label (renders.quality): 4K x3, HEVC x2 (x265 is the slow encoder).
 */
export function renderTimeoutMs(kind: "preview" | "final", sourceSeconds: number, quality?: string | null): number {
  const s = Math.max(0, Number(sourceSeconds) || 0);
  if (kind === "preview") return Math.max(PREVIEW_TIMEOUT_MS, Math.round(s * 300));
  // Best quality encodes more carefully (and may render in pieces), so it gets twice the time.
  const k = (/4K/i.test(quality || "") ? 3 : 1) * (/HEVC/i.test(quality || "") ? 2 : 1) * (/best/i.test(quality || "") ? 2 : 1);
  return Math.max(FINAL_TIMEOUT_MS * k, Math.round(s * 1500 * k));
}

/** Phase 7: a final's quality label, e.g. "1080p", "4K HEVC", "1080p HEVC HDR" (HDR kept is always HEVC); "best" at the
 *  end for a final rendered at the best quality (render_final quality "best"; the worker reads it from the label). */
export function qualityLabel(o: { resolution?: string | null; codec?: string | null; hdr?: boolean; best?: boolean }): string {
  const res = o.resolution === "4k" ? "4K" : o.resolution === "720p" ? "720p" : "1080p";
  return [res, o.hdr || o.codec === "hevc" ? "HEVC" : null, o.hdr ? "HDR" : null, o.best ? "best" : null].filter(Boolean).join(" ");
}
/** Whether a render's quality label asks for the best quality. */
export const isBestQuality = (quality?: string | null) => /\bbest\b/i.test(quality || "");
/**
 * The best final resolution for footage of this size in an edit of this shape: 4K when the largest frame of the edit's
 * shape that fits inside the footage is 4K or more on its short side (no scaling up), else 1080p (smaller footage is
 * still made 1080p). Vertical 4K phone footage in a 9:16 edit: 4K; landscape 4K in a 9:16 edit (a crop of 1215 px
 * wide): 1080p.
 */
export function bestResolution(aspect: string, width?: number | null, height?: number | null): "4k" | "1080p" {
  const [aw, ah] = String(aspect).split(":").map(Number);
  if (!aw || !ah || !width || !height) return "1080p";
  const short = Math.min(aw, ah) * Math.min(width / aw, height / ah);
  return short >= 2160 * 0.98 ? "4k" : "1080p";
}
/** Preview copy and analysis limits: 10 minutes, or more for footage longer than about 17 minutes. */
export function processTimeoutMs(sourceSeconds: number): number {
  return Math.max(10 * 60_000, Math.round(Math.max(0, Number(sourceSeconds) || 0) * 600));
}

// Plans on the Billing page. Payments are not switched on (Stripe is stubbed): a plan is a label plus its storage figure.
export const PLANS = [
  { name: "Free", price: "$0", note: "3 renders a month, 720p", storageGB: 10 },
  { name: "Pro", price: "$29", note: "Unlimited renders, 1080p, 100 GB", storageGB: 100 },
  { name: "Studio", price: "$79", note: "4K, 1 TB, team seats", storageGB: 1000 },
] as const;

export const DAY_MS = 86_400_000;
export const PREVIEW_RETENTION_DAYS = 30;
export const TEMP_ORIGINAL_HOURS = 24;

// Storage key prefixes. One private bucket, one prefix per kind, retention enforced by the daily cleanup job.
export const PREFIX = {
  proxies: "proxies/",
  audio: "audio/",
  frames: "frames/",
  posters: "posters/", // one small picture per video, kept as long as the video (never expires with the preview)
  tempRaw: "temp-raw/",
  finals: "finals/",
  previews: "previews/",
  comments: "comments/",
  graphics: "graphics/",
  references: "references/",
  brand: "brand/",
  assets: "assets/",
  samples: "samples/",
  luts: "luts/",
  fonts: "fonts/",
  tests: "tests/", // test_graphic clips and frames, swept after a day
  mac: "mac/", // files a render on the user's Mac needs (per render, swept after a day; mac/fonts/ kept)
  canvas: "canvas/", // the blank canvas of an edit made from scratch (no footage)
  sounds: "sounds/", // the user's own audio files (add_audio): a voice made better outside Rendrr, their own music
  uploads: "uploads/", // videos and images the AI brought in from the chat (add_footage): kept as the raw file
} as const;
/** Audit #13: the pieces of an edit's last cloud preview (picture only), kept so the next preview makes only the pieces
 *  that changed. One preview's worth per edit; gone with the edit. */
export const pieceCachePrefix = (userId: string, projectId: string) => `${PREFIX.previews}${userId}/${projectId}/pieces/`;
/** Footage the AI brings in from the chat (add_footage): the biggest file taken through an upload link or a share link
 *  (bigger: link it from Google Drive, which copies nothing). An image becomes a still clip this long: it plays as a
 *  video anywhere one does (b-roll, a V1 clip, a background, inside text); a background loops it. */
export const FOOTAGE_UPLOAD_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const STILL_SECONDS = 60;
export const IMAGE_MAX_BYTES = 50 * 1024 * 1024;
/** The user's own audio files: the longest kept, and the biggest file taken. */
export const SOUND_MAX_SECONDS = 4 * 3600;
export const SOUND_MAX_BYTES = 500 * 1024 * 1024;
/** An edit from scratch: its blank canvas (a solid colour, silent) lasts up to an hour of edit, and twice the length asked
 *  for (at least a minute more) so the edit can grow with trim_clip. */
export const CANVAS_MAX_SECONDS = 3600;
export const canvasFileSeconds = (seconds: number) => Math.min(2 * CANVAS_MAX_SECONDS, Math.max(seconds + 60, seconds * 2));

export const FILLER_WORDS = ["um", "uh", "like", "basically", "honestly"] as const;
// Drawn-out spellings the transcriber writes for the same sounds: umm, uhh, erm, hmm.
export const FILLER_SOUNDS = /^(u+m+|u+h+|e+r+m*|h+m+)$/;
export const FILLER_PHRASES = [["you", "know"]] as const;

export const MCP_RATE_LIMIT_PER_MIN = 120;
export const REVIEW_SIGNED_URL_SECONDS = 600;
