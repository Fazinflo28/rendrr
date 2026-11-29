import { it, expect } from "vitest";
import { applyOp, buildInitialTimeline, buildTranscript, type EditContext, type Op, type Snapshot } from "../src/index";
import { planRender } from "../src/renderPlan";
const tr = buildTranscript([Array.from({ length: 30 }, (_, i) => ({ text: `w${i}`, start: 0.5 + i * 0.5, end: 0.9 + i * 0.5 }))], { maxWordsPerLine: 8 }).map((l) => ({ ...l, words: l.words.map((w) => ({ ...w, filler: false })) }));
const ctx: EditContext = { videoId: "v", transcript: tr, silences: [], sceneCuts: [], duration: 30, getStyle: () => undefined };
const edit = (s: Snapshot, op: Op) => applyOp(s, op, ctx).snap;
const one = () => edit({ timeline: buildInitialTimeline(tr, 30, "clean", [], "v"), name: "t", aspect: "16:9", styleId: null }, { op: "set_clips", track: "v1", clips: [{ id: "a", start: 0, end: 10, label: "" }] } as Op);
it("probe: with frame-exact times (no r2) the split and trim land on the shown frame", () => {
  const bad: string[] = [];
  for (let k = 2; k <= 60; k++) {
    let t = 0; for (let i = 0; i < k; i++) t += 1 / 30;
    const exact = Math.round(t * 30) / 30;
    let s = edit(one(), { op: "split_clip", track: "v1", clipId: "a", at: exact, edit: true } as Op);
    s = edit(s, { op: "delete_clip", track: "v1", clipId: "a" } as Op);
    const p = planRender({ kind: "preview", snapshot: s, transcript: tr, source: { width: 1920, height: 1080, fps: 30, seconds: 30, hasAudio: true }, videoId: "v" });
    if (Math.round(p.parts[0].srcIn * 30) !== k) bad.push("split" + k + ":" + p.parts[0].srcIn);
    const s2 = edit(one(), { op: "trim_clip", track: "v1", clipId: "a", start: exact, end: 10 } as Op);
    const p2 = planRender({ kind: "preview", snapshot: s2, transcript: tr, source: { width: 1920, height: 1080, fps: 30, seconds: 30, hasAudio: true }, videoId: "v" });
    if (Math.round(p2.parts[0].srcIn * 30) !== k) bad.push("trim" + k + ":" + (s2.timeline.tracks.v1[0] as any).sourceIn + "->" + p2.parts[0].srcIn);
  }
  console.log("bad with exact times:", bad);
  expect(bad).toEqual([]);
});
