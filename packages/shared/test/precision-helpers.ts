import { applyOp, buildRawTimeline, sequenceView, STYLES, stubTranscript, type EditContext, type EditOp, type Snapshot } from "../src/index";
export const tr = stubTranscript(30);
export const words = tr.flatMap((l) => l.words);
export const videos: Record<string, { id: string; name: string; seconds: number; ready: boolean }> = {
  b: { id: "b", name: "broll", seconds: 20, ready: true },
};
export const ctx: EditContext = { videoId: "v", transcript: tr, silences: [], sceneCuts: [], duration: 30, getStyle: (id) => STYLES.find((s) => s.id === id), getVideo: (id) => videos[id] as never };
export const raw = (): Snapshot => ({ timeline: buildRawTimeline(tr, 30, [], "v"), name: "t", aspect: "16:9", styleId: null });
export const edit = (s: Snapshot, ...ops: EditOp[]) => applyOp(s, { op: "batch", ops } as unknown as EditOp, ctx).snap;
export const v1 = (s: Snapshot) => s.timeline.tracks.v1 as unknown as { id: string; sourceIn: number; sourceOut: number; speed?: number; reverse?: boolean; audioStart?: number; anchorAt?: number }[];
/** Footage moment playing at edit time t (exact view). */
export const srcAtEdit = (s: Snapshot, t: number) => {
  const v = sequenceView(s.timeline, words, { seconds: { v: 30 } });
  const p = v.pieceAt(t)!;
  const r = p.rate ?? 1;
  return r === 0 ? p.srcIn : r > 0 ? p.srcIn + (t - p.start) * r : p.srcOut + (t - p.start) * r;
};
export const view = (s: Snapshot, align?: number) => sequenceView(s.timeline, words, { seconds: { v: 30, b: 20 }, ...(align ? { align } : {}) });
