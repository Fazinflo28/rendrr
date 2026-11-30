import { createHash } from "node:crypto";
import { AppError, enqueue, newRedis, type ColorSamples, type FramesJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { buildLookCube, decodeB64, gradeFn, lookIds, lookTransfer, QUEUES, STILL_SECONDS, type ClipLook, type EditOp, type Grade, type Timeline } from "@rendrr/shared";
import { QueueEvents } from "bullmq";
import { colorSamples } from "./color";
import { saveLut } from "./luts";

// match_look: a reference picture's look (its colour grade) copied onto clips. The clips are measured as their grade
// shows them (without a LUT: the look's LUT replaces theirs), the picture as it is; the look is made into a LUT kept
// with the user's LUTs and set on the clips (set_grade lut, amount = strength), so the editor, every render and the
// LUT slider treat it like any imported LUT. From the AI (apply_edits) and the editor's Color tab (a picture file).

type MatchLook = Extract<EditOp, { op: "match_look" }>;
/** Pixels of a picture: RGB bytes, base64 (the editor sends a small copy it drew itself). */
export type RefPixels = { w: number; h: number; rgb: string };

let events: QueueEvents | null = null;
const WAIT_MS = 60_000;

/** Small frames of a library picture (or a moment of a library video), as it is: its own shape, nothing cut. */
async function referencePixels(userId: string, videoId: string, at?: number): Promise<{ px: Uint8Array; name: string }> {
  const v = await prisma.video.findFirst({ where: { id: videoId, userId }, select: { id: true, name: true, status: true, proxyKey: true, width: true, height: true, seconds: true, still: true } });
  if (!v) throw new AppError(`"${videoId}" is not in your library. Bring the picture in first (add_footage: a link, a Google Drive file, or upload: true for one in your workspace), or send its link as videoId. Nothing was changed.`, 400, "invalid-edit");
  if (!v.proxyKey) throw new AppError(`"${v.name}" is still being prepared. Send the same edit again in a minute. Nothing was changed.`, 409, "footage-preparing");
  const W = v.width || 16, H = v.height || 9, k = 96 / Math.max(W, H);
  const w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k));
  const len = v.still ? Math.min(1, STILL_SECONDS) : Math.max(0.1, v.seconds || 0.1);
  const from = at != null && !v.still ? Math.min(Math.max(0, at), Math.max(0, len - 0.05)) : 0;
  const to = at != null && !v.still ? from + 0.04 : len;
  events ||= new QueueEvents(QUEUES.frames.name, { connection: newRedis() });
  const job = await enqueue<FramesJob>("frames", { times: [], colorSamples: { w, h, clips: [{ id: "ref", videoId: v.id, srcIn: from, srcOut: to, rotate: 0, fitY: 0.5 }] } });
  try {
    const got = (await job.waitUntilFinished(events, WAIT_MS)) as ColorSamples;
    if (!got.ref) throw new Error("no frames");
    return { px: decodeB64(got.ref.rgb), name: v.name };
  } catch (e) {
    const msg = (e as Error).message || "";
    throw new AppError(/timed out/i.test(msg) ? `Reading the picture took over ${WAIT_MS / 1000} s and was stopped. Nothing was changed; try again.` : `Could not read the picture "${v.name}": ${msg.slice(0, 200)}. Nothing was changed.`, 503, "measure");
  }
}

/** The clips (at most 40, spread evenly) measured as their grade shows them without a LUT: pixels already through
 *  each clip's grade, one after another. */
async function clipPixels(tl: Timeline, aspect: string, ids: string[]): Promise<Uint8Array> {
  const pick = ids.length <= 40 ? ids : Array.from({ length: 40 }, (_, i) => ids[Math.floor((i * ids.length) / 40)]);
  const got = await colorSamples(tl, aspect, pick);
  const looks = new Map([...tl.tracks.v1, ...tl.tracks.v2].map((c) => [c.id, c as unknown as ClipLook]));
  const parts: Uint8Array[] = [];
  for (const id of pick) {
    const s = got[id];
    if (!s) continue;
    const px = decodeB64(s.rgb), g = looks.get(id)?.grade as Grade | undefined;
    if (g && Object.keys(g).some((k) => k !== "lut")) {
      const { lut: _l, ...rest } = g;
      const f = gradeFn(rest);
      for (let i = 0; i + 2 < px.length; i += 3) { const o = f(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255); px[i] = Math.round(o[0] * 255); px[i + 1] = Math.round(o[1] * 255); px[i + 2] = Math.round(o[2] * 255); }
    }
    parts.push(px);
  }
  const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * The look of a reference picture made for these clips and kept as a LUT. The name is the picture's and the project's
 * (and which clips): matching the same picture onto the same clips again replaces that LUT (its grades update), a
 * new picture or other clips make a new one.
 */
export async function makeLook(userId: string, project: { id: string; name: string; timeline: unknown; aspect: string }, target: { clipId?: string; clipIds?: string[]; all?: boolean; video?: string }, ref: { videoId: string; at?: number } | { pixels: RefPixels; name: string }, name?: string) {
  const tl = project.timeline as Timeline;
  const t = target.clipId || target.clipIds?.length || target.all || target.video ? target : { all: true };
  let ids: string[];
  try { ids = lookIds(tl, t); } catch (e) { throw new AppError(`${(e as Error).message} Nothing was changed.`, 400, "invalid-edit"); }
  let refPx: Uint8Array, refName: string;
  if ("pixels" in ref) {
    const { w, h, rgb } = ref.pixels;
    refPx = decodeB64(rgb);
    if (w < 4 || h < 4 || w * h > 512 * 512 || refPx.length !== w * h * 3) throw new AppError("Send the picture's pixels as RGB bytes (w x h x 3, at most 512 x 512).", 400, "invalid-edit");
    refName = ref.name;
  } else ({ px: refPx, name: refName } = await referencePixels(userId, ref.videoId, ref.at));
  const px = await clipPixels(tl, project.aspect, ids);
  let look;
  try { look = lookTransfer(px, refPx); } catch (e) { throw new AppError(`Could not measure the look: ${(e as Error).message} Nothing was changed.`, 400, "invalid-edit"); }
  const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  const key = createHash("sha1").update([...ids].sort().join(",")).digest("hex").slice(0, 4);
  const lutName = name?.trim() || `Look of ${short(refName.replace(/\.[a-z0-9]{2,4}$/i, ""), 40)} · ${short(project.name, 30)} · ${key}`;
  const lut = await saveLut(userId, lutName, buildLookCube(look.fn, lutName));
  return { lut, ids, text: look.text, refName };
}

/** apply_edits: each match_look becomes set_grade lut on its clips, the look made first (with what it did, for the
 *  answer). Measured on the edit as it is before this call: clips made in the same apply_edits are not there yet. */
export async function resolveLookMatch<T extends { op: string }>(userId: string, projectId: string, edits: T[]): Promise<{ edits: T[]; notes: string[] }> {
  if (!edits.some((e) => e.op === "match_look")) return { edits, notes: [] };
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { id: true, name: true, timeline: true, aspect: true } });
  const out: T[] = [], notes: string[] = [];
  for (const e of edits) {
    if (e.op !== "match_look") { out.push(e); continue; }
    const m = e as unknown as MatchLook;
    const r = await makeLook(userId, p, m, { videoId: m.videoId, at: m.at }, m.name);
    const amount = m.strength ?? 1;
    out.push({ op: "set_grade", clipIds: r.ids, lut: { id: r.lut.id, amount } } as unknown as T);
    notes.push(`Look of "${r.refName}" matched onto ${r.ids.length === 1 ? "1 clip" : `${r.ids.length} clips`} as LUT "${r.lut.name}" (${r.lut.id}) at ${Math.round(amount * 100)}%: ${r.text}. A lower strength: set_grade{clipIds, lut: {id: "${r.lut.id}", amount}}; the clips' other grade settings still work on top.`);
  }
  return { edits: out, notes };
}

/** Closes the queue listener (tests). */
export async function closeLookEvents() { await events?.close(); events = null; }
