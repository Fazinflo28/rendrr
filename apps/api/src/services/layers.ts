// create_graphic layersFrom: a video's frame (a reference's scene, a screenshot in footage) split into its elements and rebuilt
// as an editable graphic, layer by layer (the "Design Breakdown" idea: screenshot in, animatable layers out). The
// worker measures (python/elements.py: each text, image, icon, button and card, the background painted clean, how each
// came on since the scene began); this builds the graphic's code from it (layersGraphicHtml), each layer a
// <div data-el="E3"> that create_graphic codeFrom with edits can animate.
import { AppError, enqueue, getBytes, getText, headObject, newRedis, type FramesJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { PREFIX, QUEUES, layersGraphicHtml, pictureElementsText, type ElementType, type PictureElements } from "@rendrr/shared";
import { QueueEvents } from "bullmq";

const WAIT_MS = 50_000;
let events: QueueEvents | null = null;

export type LayersInput = {
  at: number; entrance?: "pop" | "reference" | "none"; seconds?: number; name?: string;
  texts?: Record<string, { text: string; font?: string; weight?: number }>;
};
type Stored = PictureElements & {
  at: number;
  layers: { size: [number, number]; plate: string; plateKey: string; files: Record<string, { file: string; box: [number, number, number, number]; key: string }> };
};

/** The scene the moment is in (from the reference's map, else the video's shots), so entrances are measured from its start. */
async function sceneStart(userId: string, videoId: string, at: number, shots: { start: number; end: number }[]): Promise<number> {
  const sf = await prisma.styleFile.findFirst({ where: { userId, videoId, status: "ready" }, orderBy: { createdAt: "desc" }, select: { data: true } });
  const map = (sf?.data as { map?: { scenes?: { start: number; end: number }[] } } | null)?.map;
  const scenes = map?.scenes?.length ? map.scenes : shots;
  const s = scenes.find((x) => at >= x.start && at < x.end);
  return s ? s.start : Math.max(0, at - 3);
}

/** The frame split (made once per moment, kept with the video's frames), or null while the worker is still at it. */
async function measured(userId: string, video: { id: string }, at: number, from: number): Promise<Stored | null> {
  const key = `${PREFIX.frames}${userId}/${video.id}/layers-${Math.round(at * 1000)}ms-from${Math.round(from * 1000)}`;
  if (!(await headObject(`${key}.json`))) {
    events ||= new QueueEvents(QUEUES.frames.name, { connection: newRedis() });
    const job = await enqueue<FramesJob>("frames", { videoId: video.id, times: [], layers: { key, at, from } }, { jobId: `layers-${key.replace(/[^\w-]/g, "_").slice(-180)}` });
    try { await job.waitUntilFinished(events, WAIT_MS); }
    catch (e) {
      if (/timed out|before finishing/i.test((e as Error).message)) return null;
      throw new AppError(`Rendrr could not split the frame: ${(e as Error).message.slice(0, 300)}`, 502, "layers-failed");
    }
  }
  return JSON.parse(await getText(`${key}.json`)) as Stored;
}

/** The graphic's code and the elements in words, or null while the worker is still measuring. */
export async function layersOf(userId: string, video: { id: string; name: string; seconds: number }, shots: { start: number; end: number }[], i: LayersInput) {
  const at = Math.round(Math.min(Math.max(0, i.at), Math.max(0, video.seconds - 0.05)) * 1000) / 1000;
  const from = await sceneStart(userId, video.id, at, shots);
  const d = await measured(userId, video, at, from);
  if (!d) return null;
  if (!d.elements.length) return { empty: true as const, at };
  const pictures: Record<string, { url: string; box: [number, number, number, number] }> = {};
  for (const [id, f] of Object.entries(d.layers.files)) pictures[id] = { url: `data:image/webp;base64,${(await getBytes(f.key)).toString("base64")}`, box: f.box };
  const plate = `data:image/webp;base64,${(await getBytes(d.layers.plateKey)).toString("base64")}`;
  // Times relative to the moment's scene: the graphic starts where the scene starts.
  const els: PictureElements = { ...d, elements: d.elements.map((e) => (e.in ? { ...e, in: { ...e.in, t: Math.max(0, e.in.t - from) } } : e)) };
  const entrance = i.entrance ?? "pop";
  const last = Math.max(0, ...els.elements.map((e) => (e.in && e.in.kind !== "there" ? e.in.t + (e.in.ms ?? 0) / 1000 : 0)));
  const seconds = i.seconds ?? Math.max(3, entrance === "reference" ? last + 1.5 : entrance === "pop" ? 0.15 + els.elements.length * 0.06 + 2 : 3);
  const unknown = Object.keys(i.texts ?? {}).filter((k) => !els.elements.some((e) => e.id === k && e.type === "text"));
  if (unknown.length) throw new AppError(`texts names ${unknown.join(", ")}, which ${unknown.length === 1 ? "is not a text element" : "are not text elements"} of this frame. Call without texts first to see the elements.`, 400, "bad-layers");
  const code = layersGraphicHtml(els, { pictures, plate, texts: i.texts, entrance, seconds });
  return { empty: false as const, at, from, size: d.size, code, seconds, lines: pictureElementsText(els), counts: d.counts as Record<ElementType, number> };
}
