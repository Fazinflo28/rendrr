// Recreate a reference end to end (Rendrr's port of reanimate): the reference's spec (every cut and its transition,
// every text with its entrance, punch-ins, slow zooms, sound hits, caption chunks), the same rows read from an edit's
// plan, and the check: matched by time, each with its timing error; a cut moved, a text missing, a zoom too many are
// each named with the fix; habits for a style recreation.
import { describe, expect, it } from "vitest";
import { applyOp, buildInitialTimeline, type EditContext, type Op, type Snapshot } from "../src/index";
import { buildStyleFile, type MeasuredText, type ReferenceMeasure, type StyleFile } from "../src/styleFile";
import { checkAgainstReference, checkText, planRows, referenceSpec, specText } from "../src/recreate";
import { planRender, type SourceInfo } from "../src/renderPlan";

const text = (o: Partial<MeasuredText>): MeasuredText => ({ start: 0, end: 1, box: [0.2, 0.7, 0.6, 0.05], height: 0.08, color: "#FFFFFF", highlight: null, stroke: null, boxColor: null, weight: 0.2, words: 2, changes: [], in: { kind: "cut", ms: 0 }, out: { kind: "cut", ms: 0 }, ...o });

// The reference: 30 s, cuts at 10 s (a punch-in) and 20 s (a flash), a text at 5-7 s sliding in, a slow zoom in the last
// shot, captions changing every 0.6 s, a sound hit at the flash.
const measure: ReferenceMeasure = {
  v: 1, size: [360, 640],
  texts: [
    text({ start: 0, end: 30, changes: Array.from({ length: 49 }, (_, k) => 0.6 * (k + 1)), highlight: "#FFD400", chunkIn: ["pop"] }),
    text({ start: 5, end: 7, box: [0.1, 0.15, 0.4, 0.04], boxColor: "#FF66AA", in: { kind: "slide", ms: 300, dir: "left", easing: "ease-out-cubic" }, out: { kind: "cut", ms: 0 } }),
  ],
  transitions: [[10, "cut", 0], [20, "flash", 400]],
  grade: [[0, 0.5, 0.3, 0.5, 0.08, 0]],
  sound: { speechDb: -20, pauseDb: -60, lowSpeechDb: -70, lowPauseDb: -70, pauseFrames: 20, hitsAtCuts: [[20, -12]] },
};
const frames = Array.from({ length: 300 }, (_, k): [number, never[]] => { const t = k / 10, h = t < 10 ? 0.2 : t < 20 ? 0.26 : 0.26 + (t - 20) * 0.006; return [t, [[1, 0.4, 0.2, 0.2, h, 0.9, null, null, null, null]] as never]; });
const words = Array.from({ length: 60 }, (_, k) => ({ t: k * 0.5, end: k * 0.5 + 0.3 }));
const sf: StyleFile = buildStyleFile({ video: { id: "ref", name: "Ref", seconds: 30, width: 1080, height: 1920 }, measure, words, cuts: [10, 20], audio: { speech: [[0, 30]], lufs: -14, truePeakDb: -1 }, vision: { frames } });

// An edit of other footage built to the spec: three clips of 10 s.
const SECONDS = 40;
const ctx: EditContext = { videoId: "v", transcript: [], silences: [], sceneCuts: [], duration: SECONDS, getStyle: () => undefined };
const source: SourceInfo = { width: 1080, height: 1920, fps: 30, seconds: SECONDS, hasAudio: true };
function edit(extra: (ids: string[]) => Op[] = () => []): Snapshot {
  let s = applyOp({ timeline: buildInitialTimeline([], SECONDS, "clean", [], "v"), name: "t", aspect: "9:16", styleId: "s2" } as Snapshot,
    { op: "batch", ops: [{ op: "set_captions", on: false }, { op: "set_clips", track: "v1", clips: [{ start: 0, end: 10 }, { start: 12, end: 22 }, { start: 25, end: 35 }] }] } as never, ctx).snap;
  const ids = ((s.timeline as unknown as { sequence?: { id: string }[] }).sequence ?? (s.timeline.tracks as unknown as { v1: { id: string }[] }).v1).map((c) => c.id);
  const ops: Op[] = [
    // The punch-in at 10 s holds after the flash (the reference's face stays as big).
    { op: "set_framing", clipIds: [ids[1], ids[2]], scale: 1.3 },
    { op: "set_transition", clipId: ids[2], type: "flash", duration: 0.4 },
    // The reference's text slides in and goes straight off: anim none, the entrance as keyframes.
    { op: "add_text", text: "Big claim", start: 5, end: 7, anim: "none", edit: true },
    { op: "add_zoom", start: 20.2, end: 29.8, scale: 1.2, edit: true },
    ...extra(ids),
  ] as Op[];
  s = applyOp(s, { op: "batch", ops } as never, ctx).snap;
  const text = (s.timeline.tracks as unknown as { v3: { id: string; kind?: string }[] }).v3.find((c) => c.kind === "text");
  if (text) s = applyOp(s, { op: "set_keyframes", track: "v3", clipId: text.id, keys: [{ t: 0, x: -0.4 }, { t: 0.3, x: 0 }] } as never, ctx).snap;
  return s;
}
const plan = (s: Snapshot) => planRender({ kind: "preview", snapshot: s, transcript: [], source, videoId: "v" });

describe("the reference's spec", () => {
  it("every cut (with its transition), the text, punch-in, slow zoom, sound hit and caption chunks, in time order", () => {
    const s = referenceSpec(sf);
    expect(s.old).toBe(false);
    const by = (k: string) => s.rows.filter((r) => r.kind === k);
    expect(by("cut").map((r) => [r.start, r.type, r.ms ?? null])).toEqual([[10, "cut", null], [20, "flash", 400]]);
    expect(by("text")).toHaveLength(1);
    expect(by("text")[0]).toMatchObject({ start: 5, end: 7, inKind: "slide", inMs: 300, place: "top-left" });
    expect(by("zoom").map((r) => r.type)).toEqual(["punch", "slow"]);
    expect(by("zoom")[0]).toMatchObject({ start: 10, scale: 1.3 });
    expect(by("hit")).toEqual([expect.objectContaining({ start: 20 })]);
    expect(by("caption").length).toBe(50);
    expect(by("caption")[0]).toMatchObject({ start: 0, end: 0.6, words: 2 });
    const t = specText("sf1", "Ref style", s);
    expect(t).toMatch(/^STRUCTURE: 2 cuts, 3 shots \(10, 10, 10s\); transitions: C2 flash\.$/m);
    expect(t).toMatch(/^C2 \| 20\.00 \| – \| cut with a flash \(400 ms\) \| set_transition flash duration 0\.40 on the clip after the cut$/m);
    expect(t).toMatch(/^T1 \| 5\.00 \| 7\.00 \| text at the top-left/m);
    expect(t).toMatch(/^NOT IN THE SPEC: read them from the reference's frames \(get_filmstrip/m);
  });
  it("with the map (analyze_reference's end-to-end measure): every camera move with its easing, every sound effect, the animations", () => {
    const withMap = { ...sf, map: {
      camera: { list: [{ start: 2, end: 2.12, ms: 120, kind: "zoom in", zoom: 1.2, pan: [0, 0], easing: "ease-out", pace: "fast" }, { start: 12, end: 14, ms: 2000, kind: "pan left", zoom: 1, pan: [-0.1, 0], easing: "linear", pace: "slow" }] },
      sfx: { list: [{ t: 9.95, kind: "whoosh", ms: 300, db: -14, jumpDb: 10, near: [10, "cut"] }] },
      animations: { list: [{ start: 5, end: 5.3, ms: 300, kind: "slide in", box: [0.1, 0.1, 0.3, 0.05], easing: "ease-out" }] },
    } } as unknown as StyleFile;
    const s = referenceSpec(withMap);
    expect(s.rows.filter((r) => r.kind === "zoom").map((r) => [r.start, r.end, r.type, r.scale ?? null, r.easing])).toEqual([[2, null, "punch", 1.2, "ease-out"], [12, 14, "pan", null, "linear"]]);
    expect(s.rows.filter((r) => r.kind === "hit").map((r) => [r.start, r.type])).toEqual([[9.95, "whoosh"]]);
    const t = specText("sf1", "Ref", s);
    expect(t).toMatch(/^Z2 \| 12\.00 \| 14\.00 \| camera pan left over 2000 ms, linear \| set_keyframes x\/y on the clip over 12\.00-14\.00, ease linear$/m);
    expect(t).toMatch(/^H1 \| 9\.95 \| – \| whoosh sound effect \(-14 dB, on the cut\) \| a whoosh sound effect on a3 here/m);
    expect(t).toMatch(/^ANIMATIONS \(1, from the map; the preview's frames check them\): 5\.00-5\.30 slide in at the top-left 300 ms ease-out\.$/m);
  });
  it("a part of the reference: only its rows, and edit time = reference time − from", () => {
    const s = referenceSpec(sf, { from: 8, to: 22 });
    expect(s.rows.filter((r) => r.kind === "cut").map((r) => r.start)).toEqual([10, 20]);
    expect(s.rows.some((r) => r.kind === "text")).toBe(false);
    expect(specText("sf1", "Ref", s)).toMatch(/8-22s of it, which is edit time 0-14s/);
  });
  it("an older style file (no cuts kept) says so and lists the cuts it has", () => {
    const old = { ...sf, cuts: undefined, captionChunks: undefined };
    const s = referenceSpec(old);
    expect(s.old).toBe(true);
    expect(s.rows.filter((r) => r.kind === "cut").map((r) => r.start)).toEqual([20]);
    expect(specText("sf1", "Ref", s)).toMatch(/analyze_reference again true/);
  });
});

describe("the edit checked against the spec (nothing rendered)", () => {
  it("the edit's own rows: cuts where the picture jumps, the flash, the text, the punch-in from framing, the zoom", () => {
    const rows = planRows(plan(edit()));
    expect(rows.filter((r) => r.kind === "cut").map((r) => [r.start, r.type])).toEqual([[10, "cut"], [20, "flash"]]);
    expect(rows.find((r) => r.kind === "text")).toMatchObject({ start: 5, end: 7, inKind: "slide", inMs: 300, outKind: "cut" });
    expect(rows.filter((r) => r.kind === "zoom").map((r) => r.type)).toEqual(["punch", "slow"]);
  });
  it("footage that is itself edited cuts inside a clip: its scene cuts, where they play", () => {
    const one = applyOp({ timeline: buildInitialTimeline([], SECONDS, "clean", [], "v"), name: "t", aspect: "9:16", styleId: "s2" } as Snapshot,
      { op: "batch", ops: [{ op: "set_captions", on: false }, { op: "set_clips", track: "v1", clips: [{ start: 2, end: 20 }] }] } as never, ctx).snap;
    const rows = planRows(plan(one), { sceneCuts: { v: [1, 5, 12.5, 25] } });
    expect(rows.filter((r) => r.kind === "cut").map((r) => r.start)).toEqual([3, 10.5]);
    expect(planRows(plan(one)).filter((r) => r.kind === "cut")).toEqual([]);
  });
  it("built to the spec: every row passes (the captions are a habit: off here, so that one fails)", () => {
    const c = checkAgainstReference(plan(edit()), referenceSpec(sf));
    const fails = c.rows.filter((r) => r.verdict !== "pass");
    expect(fails.map((r) => `${r.ref?.id ?? r.edit?.id} ${r.verdict} ${r.why.join("; ")}`)).toEqual(["H1 missing nothing in the edit within 0.5 s"]);
    expect(c.length).toEqual({ ref: 30, edit: 30, pass: true });
    expect(c.habits).toEqual([{ what: "captions", ref: "50 chunks", edit: "none", pass: false }]);
    expect(c.pass).toBe(false);
    const t = checkText("Ref", c);
    expect(t).toMatch(/^C2 cut 20\.00 flash \| cut 20\.00 flash \| \+0\.00 \| PASS$/m);
    expect(t).toMatch(/^H1 hit 20\.00 \| – \|  \| MISSING: nothing in the edit within 0\.5 s → a sound effect on a3 here/m);
    expect(t).toMatch(/^Result: 5 pass, 0 fail, 1 missing, 0 extra; 0 of 1 habits/m);
  });
  it("without the captions and the hit in the spec, the same edit passes", () => {
    const s = referenceSpec({ ...sf, captions: null, captionChunks: [], sound: null });
    const c = checkAgainstReference(plan(edit()), s);
    expect(c.counts).toEqual({ pass: 5, fail: 0, missing: 0, extra: 0 });
    expect(c.pass).toBe(true);
    expect(checkText("Ref", c)).toMatch(/the edit matches the spec\.$/);
  });
  it("a cut 0.2 s late, a text gone, a zoom too many: each named with its error and the fix", () => {
    const s = referenceSpec({ ...sf, captions: null, captionChunks: [], sound: null });
    // The first cut moved: the first clip 0.2 s longer; a zoom at 2 s; the text deleted.
    const base = edit((ids) => [{ op: "trim_clip", track: "v1", clipId: ids[0], start: 0, end: 10.2 }, { op: "add_zoom", start: 2, end: 3, scale: 1.4, edit: true }] as Op[]);
    const textId = (base.timeline.tracks as unknown as { v3: { id: string; kind?: string }[] }).v3.find((c) => c.kind === "text")!.id;
    const snap = applyOp(base, { op: "delete_clip", clipId: textId } as never, ctx).snap;
    const c = checkAgainstReference(plan(snap), s);
    const t = checkText("Ref", c);
    expect(t).toMatch(/^C1 cut 10\.00 \| cut 10\.20 \| \+0\.20 \| FAIL: starts 0\.20 s late → move the cut −0\.20 s/m);
    expect(t).toMatch(/^T1 text 5\.\d\d-7\.\d\d \| – \|  \| MISSING/m);
    expect(t).toMatch(/^– \| zoom 2\.00 \|  \| EXTRA: the reference has no zoom near 2\.00 s → take this zoom off$/m);
    expect(c.pass).toBe(false);
  });
  it("style: habits only (cuts a minute, shot length, texts, zooms, transitions), no row by row", () => {
    const c = checkAgainstReference(plan(edit()), referenceSpec(sf), "style");
    expect(c.rows).toEqual([]);
    expect(c.habits.map((h) => h.what)).toEqual(["captions", "cuts a minute", "texts a minute", "zooms a minute", "sound hits a minute", "average shot", "transitions that are not plain cuts"]);
    expect(c.habits.find((h) => h.what === "cuts a minute")).toMatchObject({ ref: "4.0", edit: "4.0", pass: true });
  });
});

describe("a reference like the Skydo ad: word-by-word captions, a logo over a busy picture, an end card", () => {
  // Captions a word or two at a time at 65% down (each its own short text, widths with the words), the logo top right
  // found and lost again over the picture (the same box each time), and an end card whose four lines come on at once.
  const words2 = ["You've", "seen Skydo,", "you know", "it's", "an easier", "way", "to receive", "international"];
  const caps = words2.map((w, k) => text({ start: 0.4 + k * 0.5, end: 0.85 + k * 0.5, box: [0.5 - w.length * 0.012, 0.63, w.length * 0.024, 0.04], words: w.split(" ").length, in: { kind: "pop", ms: 150 } }));
  const logo = [0, 1.2, 2.5, 3.6].map((t0) => text({ start: t0, end: t0 + 0.9, box: [0.72, 0.04, 0.2, 0.05], color: "#FCFBF6" }));
  const card = [0.2, 0.35, 0.5, 0.65].map((y) => text({ start: 29, end: 33.5, box: [0.2, y, 0.6, 0.05], color: "#EAF0FA" }));
  const m2: ReferenceMeasure = { ...measure, texts: [...caps, ...logo, ...card], transitions: [], sound: null };
  const f2 = buildStyleFile({ video: { id: "sky", name: "Skydo", seconds: 34, width: 720, height: 1280 }, measure: m2, words: Array.from({ length: 60 }, (_, k) => ({ t: k * 0.45, end: k * 0.45 + 0.35 })), cuts: [], audio: { speech: [[0, 28]], lufs: -14, truePeakDb: -2 } });
  it("the word-by-word texts are the captions (not graphics); the flickering logo is not", () => {
    expect(f2.captions).toMatchObject({ animation: "pop", wordsAtOnce: 2 });
    expect(f2.captionChunks).toHaveLength(8);
    expect(f2.textGraphics.filter((t) => t.start < 28 && t.box[1] > 0.6 && t.box[1] < 0.7)).toEqual([]);
  });
  it("in the spec the logo is one text that stays on, and the end card's lines one row", () => {
    const s = referenceSpec(f2);
    const texts = s.rows.filter((r) => r.kind === "text");
    expect(texts.map((r) => [r.start, r.end])).toEqual([[0, 4.5], [29, 33.5]]);
    expect(texts[0].what).toMatch(/^a text that stays on \(the same box, read again and again: a logo or a title\) at the top-right/);
    expect(texts[1].what).toMatch(/^4 texts come on together/);
    expect(s.rows.filter((r) => r.kind === "caption")).toHaveLength(8);
  });
});
