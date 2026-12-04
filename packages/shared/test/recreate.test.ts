// Recreate a reference end to end (Rendrr's port of reanimate): the reference's spec (every cut and its transition,
// every text with its entrance, punch-ins, slow zooms, sound hits, caption chunks), the same rows read from an edit's
// plan, and the check: matched by time, each with its timing error; a cut moved, a text missing, a zoom too many are
// each named with the fix; habits for a style recreation.
import { describe, expect, it } from "vitest";
import { applyOp, buildInitialTimeline, type EditContext, type Op, type Snapshot } from "../src/index";
import { buildStyleFile, type MeasuredText, type ReferenceMeasure, type StyleFile } from "../src/styleFile";
import { checkAgainstReference, checkText, planRows, referenceSpec, specText, withFrames, type CompareReport } from "../src/recreate";
import { planRender, type SourceInfo } from "../src/renderPlan";
import { layersGraphicHtml } from "../src/elementLayers";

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
/** The user said yes to the zooms and camera moves (a talking head does not copy them otherwise). */
const YES = { zooms: true, camera: true };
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
    const s = referenceSpec(withMap, {}, YES);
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
    const c = checkAgainstReference(plan(edit()), referenceSpec(sf, {}, YES));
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
    const s = referenceSpec({ ...sf, captions: null, captionChunks: [], sound: null }, {}, YES);
    const c = checkAgainstReference(plan(edit()), s);
    expect(c.counts).toEqual({ pass: 5, fail: 0, missing: 0, extra: 0 });
    expect(c.pass).toBe(true);
    expect(checkText("Ref", c)).toMatch(/the edit matches the spec\.$/);
  });
  it("a cut 0.2 s late, a text gone, a zoom too many: each named with its error and the fix", () => {
    const s = referenceSpec({ ...sf, captions: null, captionChunks: [], sound: null }, {}, YES);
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
    const c = checkAgainstReference(plan(edit()), referenceSpec(sf, {}, YES), "style");
    expect(c.rows).toEqual([]);
    expect(c.habits.map((h) => h.what)).toEqual(["captions", "cuts a minute", "texts a minute", "zooms a minute", "sound hits a minute", "average shot", "transitions that are not plain cuts"]);
    expect(c.habits.find((h) => h.what === "cuts a minute")).toMatchObject({ ref: "4.0", edit: "4.0", pass: true });
  });
});

describe("what to copy (the edit's copy choices, else the defaults by kind of video)", () => {
  const noCaps = { ...sf, captions: null, captionChunks: [], sound: null } as StyleFile;
  it("a talking head: its zooms are listed but not copied, and an edit without them passes", () => {
    const s = referenceSpec(noCaps);
    expect(s.kind).toBe("talking head");
    expect(s.copy.zooms).toMatchObject({ on: false });
    expect(s.copyAsked).toBe(false);
    const zs = s.rows.filter((r) => r.kind === "zoom");
    expect(zs.length).toBeGreaterThan(0);
    expect(zs.every((r) => r.optional)).toBe(true);
    const t = specText("sf1", "Ref", s);
    expect(t).toMatch(/^COPY CHOICES \(not asked yet: the defaults for a talking head video\. Before building, ask the user once/m);
    expect(t).toMatch(/^Z1 \| .* \| not copied: zooms off/m);
    // An edit with no zooms at all: nothing missing.
    const bare = edit((ids) => [{ op: "set_framing", clipIds: [ids[1], ids[2]], scale: 1 }] as Op[]);
    const noZoom = applyOp(bare, { op: "batch", ops: [] } as never, ctx).snap;
    const c = checkAgainstReference(plan(noZoom), s);
    expect(c.rows.filter((r) => r.verdict === "missing")).toEqual([]);
  });
  it("zooms off: the user's own zoom is not counted too many", () => {
    const s = referenceSpec(noCaps, {}, { zooms: false });
    const withZoom = edit(() => [{ op: "add_zoom", start: 2, end: 3, scale: 1.4, edit: true }] as Op[]);
    const c = checkAgainstReference(plan(withZoom), s);
    expect(c.rows.filter((r) => r.verdict === "extra")).toEqual([]);
    expect(c.counts).toEqual({ pass: 3, fail: 0, missing: 0, extra: 0 });
    expect(c.pass).toBe(true);
    expect(s.copyAsked).toBe(true);
  });
  it("zooms on (the user said yes): a missing zoom fails as before", () => {
    const s = referenceSpec(noCaps, {}, YES);
    const bare = edit((ids) => [{ op: "set_framing", clipIds: [ids[1], ids[2]], scale: 1 }] as Op[]);
    const c = checkAgainstReference(plan(bare), s);
    expect(c.rows.some((r) => r.ref?.kind === "zoom" && r.verdict === "missing")).toBe(true);
    expect(c.pass).toBe(false);
  });
  it("motion graphics follow the reference's camera: copied without asking, and a missing move fails", () => {
    const mg = { ...noCaps, zooms: null, map: { kind: "motion graphics", scenes: [{ start: 0, end: 30, sec: 30, kind: "graphic / screen", colours: [], says: "", moves: 1, animations: 0 }],
      camera: { list: [{ start: 12, end: 13.5, ms: 1500, kind: "zoom in", zoom: 1.25, pan: [0, 0], easing: "ease-in-out", pace: "even", ease: [0.45, 0, 0.15, 1], holdBefore: 2, holdAfter: 1.2 }] } } } as unknown as StyleFile;
    const s = referenceSpec(mg);
    expect(s.copy.zooms).toMatchObject({ on: true });
    expect(s.copy.camera).toMatchObject({ on: true });
    expect(s.rows.find((r) => r.kind === "zoom")).toMatchObject({ start: 12, type: "slow" });
    expect(s.rows.find((r) => r.kind === "zoom")!.optional).toBeUndefined();
    const c = checkAgainstReference(plan(edit((ids) => [{ op: "set_framing", clipIds: [ids[1], ids[2]], scale: 1 }] as Op[])), s);
    expect(c.rows.find((r) => r.ref?.kind === "zoom")?.verdict).toBe("missing");
    // The measured curve and holds: hold, travel, hold, with the exact bezier.
    const t = specText("mg", "MG", s);
    expect(t).toMatch(/^Z1 \| 12\.00 \| 13\.50 \| camera zoom in \(1\.25x\) over 1500 ms, cubic-bezier\(\.45,0,\.15,1\); holds 2\.00s before, 1\.20s after \| set_keyframes scale on the clip: .*ease \[0\.45,0,0\.15,1\]/m);
  });
  it("a graphic scene's elements: listed as rows with their entrances, never counted missing; rebuilt as layers", () => {
    const els = { start: 0, end: 30, at: 29.6, size: [720, 1280], background: "#F5F5F5", counts: { text: 1, image: 1, icon: 0, button: 1, card: 0, shape: 0 },
      elements: [
        { id: "E1", type: "button", box: [0.3, 0.8, 0.4, 0.06], color: "#2563EB", radius: 0.5, in: { kind: "slide", t: 12.4, ms: 600, dir: "up", px: 120, easing: "ease-out", ease: [0.2, 0.5, 0.35, 1] } },
        { id: "E2", type: "text", box: [0.35, 0.81, 0.3, 0.03], color: "#FFFFFF", parent: "E1", in: { kind: "slide", t: 12.4, ms: 600, dir: "up", px: 120, easing: "ease-out", ease: [0.2, 0.5, 0.35, 1] } },
        { id: "E3", type: "image", box: [0.1, 0.2, 0.8, 0.4], color: "#884422", in: { kind: "there", t: 0 } },
      ] };
    const mg = { ...noCaps, zooms: null, map: { kind: "motion graphics", saas: true, elements: [els], scenes: [{ start: 0, end: 30, sec: 30, kind: "graphic / screen", colours: [], says: "", moves: 0, animations: 0 }], camera: { list: [] } } } as unknown as StyleFile;
    const s = referenceSpec(mg);
    const rows = s.rows.filter((r) => r.kind === "element");
    expect(rows.map((r) => r.id)).toEqual(["E1", "E2"]); // the one already there is not a row
    expect(rows[0].what).toMatch(/button E1 .* slides up 120 px at 12\.40s over 600 ms cubic-bezier\(0\.2,0\.5,0\.35,1\)/);
    expect(s.copy.camera.why).toMatch(/SaaS/);
    const c = checkAgainstReference(plan(edit(() => [] as Op[])), s);
    expect(c.rows.some((r) => r.ref?.kind === "element")).toBe(false);
    expect(specText("mg", "MG", s)).toMatch(/^E1 \| 12\.40 \| 13\.00 \| .*create_graphic layersFrom/m);
    const html = layersGraphicHtml(els as never, { pictures: { E3: { url: "data:image/webp;base64,AA", box: [0.1, 0.2, 0.8, 0.4] } }, plate: "data:image/webp;base64,BB", entrance: "reference", seconds: 15 });
    expect(html).toMatch(/<div class="L b" data-el="E1"[^>]*background:#2563EB;border-radius:/);
    expect(html).toMatch(/data-el="E1"[^]*data-el="E2"[^]*<\/div><\/div>/); // the label sits inside its button
    expect(html).toMatch(/\[data-el="E1"\]\{animation:E1k 600ms cubic-bezier\(0\.2,0\.5,0\.35,1\) 12\.40s both\}/);
    expect(html).not.toMatch(/\[data-el="E3"\]\{animation/);
  });
  it("a mix: graphic scenes follow the camera, talking-head scenes do not", () => {
    const mix = { ...noCaps, zooms: null, map: { kind: "mixed", scenes: [{ start: 0, end: 10, sec: 10, kind: "talking head" }, { start: 10, end: 30, sec: 20, kind: "graphic / screen" }],
      camera: { list: [{ start: 2, end: 2.1, ms: 100, kind: "zoom in", zoom: 1.2, pan: [0, 0], easing: "ease-out", pace: "fast" }, { start: 15, end: 16.5, ms: 1500, kind: "pan left", zoom: 1, pan: [-0.2, 0], easing: "ease-in-out", pace: "even" }] } } } as unknown as StyleFile;
    const s = referenceSpec(mix);
    const [a, b] = s.rows.filter((r) => r.kind === "zoom");
    expect(a.optional).toBe(true);
    expect(a.skip).toMatch(/talking-head scene/);
    expect(b.optional).toBeUndefined();
    expect(specText("m", "Mix", s)).toMatch(/scene by scene: zooms, camera/);
  });
});

describe("the font analyzer's guesses", () => {
  it("votes the texts' guesses into one per kind, and checks the captions' font", async () => {
    const { voteFonts } = await import("../src/styleFile");
    const g = (family: string, weight: number, score: number) => ({ family, weight, italic: false, caption: true, score });
    const v = voteFonts([{ fontGuess: [g("Montserrat", 800, 0.7), g("Poppins", 800, 0.6)] }, { fontGuess: [g("Montserrat", 800, 0.6), g("Inter", 800, 0.5)] }, { fontGuess: [g("Poppins", 800, 0.65)] }]);
    expect(v[0]).toMatchObject({ family: "Montserrat", weight: 800 });
    const withFonts = { ...sf, fonts: [{ role: "captions", texts: 3, guesses: v }] } as StyleFile;
    const s = referenceSpec(withFonts, {}, YES);
    expect(s.captionFont).toEqual({ family: "Montserrat", weight: 800, sure: false });
    expect(specText("f", "F", s)).toMatch(/^CAPTION FONT: Montserrat 800 \(the font analyzer's nearest caption font: confirm it from the frames; set_caption_style font and weight, checked\)\.$/m);
    const on = (font: string, weight: number) => edit(() => [{ op: "set_captions", on: true }, { op: "set_caption_style", font, weight }] as Op[]);
    const ok = checkAgainstReference(plan(on("Montserrat", 800)), s).habits.find((h) => /font/.test(h.what));
    expect(ok).toMatchObject({ pass: true, ref: "Montserrat 800" });
    const bad = checkAgainstReference(plan(on("Bebas Neue", 400)), s).habits.find((h) => /font/.test(h.what));
    expect(bad).toMatchObject({ pass: false, edit: "Bebas Neue 400" });
    // Fonts not copied: no check.
    expect(checkAgainstReference(plan(on("Bebas Neue", 400)), referenceSpec(withFonts, {}, { ...YES, fonts: false })).habits.some((h) => /font/.test(h.what))).toBe(false);
  });
});

describe("a reference like the Skydo ad: word-by-word captions, a logo over a busy picture, an end card", () => {
  // Captions a word or two at a time at 65% down (each its own short text, widths with the words), the logo top right
  // found and lost again over the picture (the same box each time), and an end card whose four lines come on at once.
  // They run through the speech (0-28 s), as captions do: a few words that only show at the start are not captions.
  const words2 = ["You've", "seen Skydo,", "you know", "it's", "an easier", "way", "to receive", "international"];
  const caps = Array.from({ length: 52 }, (_, k) => words2[k % 8]).map((w, k) => text({ start: 0.4 + k * 0.5, end: 0.85 + k * 0.5, box: [0.5 - w.length * 0.012, 0.63, w.length * 0.024, 0.04], words: w.split(" ").length, in: { kind: "pop", ms: 150 } }));
  const logo = [0, 1.2, 2.5, 3.6].map((t0) => text({ start: t0, end: t0 + 0.9, box: [0.72, 0.04, 0.2, 0.05], color: "#FCFBF6" }));
  const card = [0.2, 0.35, 0.5, 0.65].map((y) => text({ start: 29, end: 33.5, box: [0.2, y, 0.6, 0.05], color: "#EAF0FA" }));
  const m2: ReferenceMeasure = { ...measure, texts: [...caps, ...logo, ...card], transitions: [], sound: null };
  const f2 = buildStyleFile({ video: { id: "sky", name: "Skydo", seconds: 34, width: 720, height: 1280 }, measure: m2, words: Array.from({ length: 60 }, (_, k) => ({ t: k * 0.45, end: k * 0.45 + 0.35 })), cuts: [], audio: { speech: [[0, 28]], lufs: -14, truePeakDb: -2 } });
  it("the word-by-word texts are the captions (not graphics); the flickering logo is not", () => {
    expect(f2.captions).toMatchObject({ animation: "pop", wordsAtOnce: 2 });
    expect(f2.captionChunks).toHaveLength(52);
    expect(f2.textGraphics.filter((t) => t.start < 28 && t.box[1] > 0.6 && t.box[1] < 0.7)).toEqual([]);
  });
  it("in the spec the logo is one text that stays on, and the end card's lines one row", () => {
    const s = referenceSpec(f2);
    const texts = s.rows.filter((r) => r.kind === "text");
    expect(texts.map((r) => [r.start, r.end])).toEqual([[0, 4.5], [29, 33.5]]);
    expect(texts[0].what).toMatch(/^a text that stays on \(the same box, read again and again: a logo or a title\) at the top-right/);
    expect(texts[1].what).toMatch(/^4 texts come on together/);
    expect(s.rows.filter((r) => r.kind === "caption")).toHaveLength(52);
  });
});

describe("backtested on the Skydo ad: screens, a logo on every talking shot, the reference's own footage", () => {
  // 34 s: talking 0-4, a dashboard screen 4-8 (whip), talking 8-20 (whip), b-roll of a newspaper 20-24, talking 24-30, an
  // end card 30-34 (dip to black). The logo top right on every talking shot; one kinetic title at 10-11. Short grey texts
  // on a row at 28% down inside the screens (the dashboard's words, not captions); no captions found.
  const scene = (start: number, end: number, kind: string) => ({ start, end, kind, flat: 0.5, noise: 0.1, colourful: 0.2, light: 0.6, split: null, colours: [["#888888", 1]] as [string, number][] });
  const map = { v: 1, fps: 12, size: [360, 640] as [number, number], cuts: [4, 8, 20, 24, 30], moves: [], animations: [], palette: [], music: null, sfx: [],
    scenes: [scene(0, 4, "camera footage"), scene(4, 8, "graphic / screen"), scene(8, 20, "camera footage"), scene(20, 24, "camera footage"), scene(24, 30, "camera footage"), scene(30, 34, "graphic / screen")] };
  const talking = (t: number) => t < 4 || (t >= 8 && t < 20) || (t >= 24 && t < 30);
  const faceFrames = Array.from({ length: 340 }, (_, k): [number, never[]] => { const t = k / 10; return [t, (talking(t) ? [[1, 0.4, 0.2, 0.2, 0.3, 0.9, null, null, null, null]] : []) as never]; });
  const ui = (t0: number) => Array.from({ length: 5 }, (_, k) => text({ start: t0 + k * 0.6, end: t0 + k * 0.6 + 0.55, box: [0.3, 0.26, 0.1 + k * 0.05, 0.03], color: "#888F9A", words: 1 }));
  const screen = [0.4, 0.5, 0.6, 0.7].map((y, k) => text({ start: 4.2 + k * 0.1, end: 7.6, box: [0.1, y, 0.5, 0.03], color: "#2E3341" }));
  const logo = [[0, 3.9], [8.1, 19.9], [24.1, 29.9]].map(([a, b]) => text({ start: a, end: b, box: [0.72, 0.04, 0.2, 0.05], color: "#FCFBF6" }));
  const card = [0.2, 0.35, 0.5, 0.65].map((y) => text({ start: 30.1, end: 33.9, box: [0.2, y, 0.6, 0.05], color: "#EAF0FA" }));
  const title = text({ start: 10, end: 11, box: [0.3, 0.45, 0.4, 0.06], in: { kind: "pop", ms: 300 }, out: { kind: "pop", ms: 300 } });
  const m3: ReferenceMeasure = { ...measure, texts: [...ui(4.3), ...screen, ...ui(20.3), ...logo, ...card, title], transitions: [[4, "whip", 100], [8, "whip", 100], [30, "dip-black", 130]], sound: null };
  // The reference video is "v": the footage the edits below play.
  const f3 = buildStyleFile({ video: { id: "v", name: "IMG_7692", seconds: 34, width: 720, height: 1280 }, measure: m3, words: Array.from({ length: 75 }, (_, k) => ({ t: k * 0.45, end: k * 0.45 + 0.35 })), cuts: [4, 8, 20, 24, 30],
    audio: { speech: [[0, 34]], lufs: -14, truePeakDb: -2 }, vision: { frames: faceFrames }, map: map as never });
  const s3 = referenceSpec(f3);
  const SKY = 34;
  const skyCtx: EditContext = { ...ctx, duration: SKY };
  const skySource: SourceInfo = { ...source, seconds: SKY };
  const skyEdit = (clips: { start: number; end: number }[], ops: Op[] = []) => {
    let s = applyOp({ timeline: buildInitialTimeline([], SKY, "clean", [], "v"), name: "t", aspect: "9:16", styleId: "s2" } as Snapshot,
      { op: "batch", ops: [{ op: "set_captions", on: false }, { op: "set_clips", track: "v1", clips }] } as never, skyCtx).snap;
    if (ops.length) s = applyOp(s, { op: "batch", ops } as never, skyCtx).snap;
    return planRender({ kind: "preview", snapshot: s, transcript: [], source: skySource, videoId: "v" });
  };

  it("the screens' words are not captions: none found rather than the wrong row", () => {
    expect(f3.captions).toBeNull();
    expect(f3.captionChunks).toEqual([]);
    expect(specText("sf3", "Skydo", s3)).toMatch(/^CAPTIONS: none found\.$/m);
    // What the AI saw in the frames (analyze_reference notes) says what measuring missed.
    const noted = referenceSpec({ ...f3, notes: { fonts: [{ family: "Poppins", weight: "Bold", color: "#FFFFFF", use: "captions: white, 2 to 3 words at a time, about 65% down" }] } } as StyleFile);
    expect(specText("sf3", "Skydo", noted)).toMatch(/^CAPTIONS: not found by measuring \(white or thin captions over a bright picture can be missed\), but the notes say: Poppins Bold #FFFFFF, captions: white, 2 to 3 words at a time, about 65% down\. Read their words/m);
  });
  it("in the spec: a screen's words are its shot, the logo one text with its times, the title a text", () => {
    const pics = s3.rows.filter((r) => r.kind === "picture");
    expect(pics.map((r) => [r.start, r.end, r.texts])).toEqual([[4, 8, 9], [20, 24, 5], [30, 34, 4]]);
    const texts = s3.rows.filter((r) => r.kind === "text");
    expect(texts.map((r) => [r.start, r.end, r.type ?? null])).toEqual([[0, 29.9, "recurring"], [10, 11, null]]);
    expect(texts[0].spans).toEqual([[0, 3.9], [8.1, 19.9], [24.1, 29.9]]);
    const t = specText("sf3", "Skydo", s3);
    expect(t).toMatch(/^P1 \| 4\.00 \| 8\.00 \| a shot with words in its picture \(9 texts at the .*; a screen or a graphic\) \| a shot with these words in its picture over 4\.00-8\.00: b-roll/m);
    expect(t).toMatch(/^T1 \| 0\.00 \| 29\.90 \| a text that comes back 3 times in the same place \(a logo or a watermark\) at the top-right, .*; on 0\.00-3\.90, 8\.10-19\.90, 24\.10-29\.90 \|/m);
  });
  it("the edit plays the reference's own footage at the same moments: its whips, logo, screens and title are in it", () => {
    const c = checkAgainstReference(skyEdit([{ start: 0, end: 34 }]), s3, "timing", { sceneCuts: { v: [4, 8, 20, 24, 30] } });
    expect(c.counts).toEqual({ pass: 10, fail: 0, missing: 0, extra: 0 });
    expect(c.pass).toBe(true);
    const t = checkText("IMG_7692", c);
    expect(t).toMatch(/^C1 cut 4\.00 whip \| its own footage \|  \| PASS \(the reference's own footage plays here at the same moment/m);
    expect(t).toMatch(/^T1 text 0\.00-29\.90 \| its own footage \|  \| PASS/m);
  });
  it("a graphic over the reference's own footage hides it, and muted sound is not its sound: those rows are checked as usual", () => {
    const p = skyEdit([{ start: 0, end: 34 }]);
    const withHit = { ...s3, rows: [...s3.rows, { id: "H1", kind: "hit" as const, start: 26, end: null, what: "hit sound effect" }] };
    expect(checkAgainstReference(p, withHit, "timing").rows.find((r) => r.ref?.id === "H1")).toMatchObject({ verdict: "pass", shown: "its own footage" });
    // The Skydo recreation: a graphic over everything after 4 s (it drew black where its b-roll goes), the sound muted.
    p.graphics.push({ clipId: "g1", start: 4, end: 34, sourceStart: 0, graphicId: "gr1" });
    p.dialogueMutes.push({ start: 16, end: 34 });
    const c = checkAgainstReference(p, withHit, "timing", { sceneCuts: { v: [4, 8, 20, 24, 30] } });
    // Nothing is its own footage now: the first cut (4 s) and the logo (back at 4.1 s) are under the graphic.
    expect(c.rows.filter((r) => r.shown === "its own footage").map((r) => r.ref!.id)).toEqual([]);
    // The screen shots: a graphic is over them, which the plan cannot see inside (the preview's frames say what it shows).
    expect(c.rows.find((r) => r.ref?.id === "P1")).toMatchObject({ verdict: "pass", shown: "a graphic over 100%" });
    expect(c.rows.find((r) => r.ref?.id === "H1")).toMatchObject({ verdict: "missing" });
    expect(c.pass).toBe(false);
  });
  it("with the preview's frames (of this version): what the plan could not see is judged on them", () => {
    const p = skyEdit([{ start: 0, end: 34 }]);
    const pixel = checkAgainstReference(p, s3, "pixel", { sceneCuts: { v: [4, 8, 20, 24, 30] } });
    expect(pixel.counts.fail).toBe(0);
    // The preview: no cut at 4 s, the 20 s cut on time, and the newspaper shot (20-24) all different.
    const per = Array.from({ length: 850 }, (_, i) => (i >= 500 && i < 600 ? 0.95 : 0.01));
    const report = { fps: 25, refFrom: 0, perFrame: per, cuts: { pairs: [{ ref: 4, render: null, errorS: null }, { ref: 20, render: 20.04, errorS: 0.04 }], extra: [] } } as unknown as CompareReport;
    const c = withFrames(pixel, report, 2);
    expect(c.rows.find((r) => r.ref?.id === "C1")).toMatchObject({ verdict: "fail", why: ["the preview's frames show no cut here"] });
    expect(c.rows.find((r) => r.ref?.id === "C3")!.verdict).toBe("pass");
    expect(c.rows.find((r) => r.ref?.id === "P2")).toMatchObject({ verdict: "fail", why: ["95% of the pixels differ in the preview's frames here: what the reference shows is not there"] });
    expect(c.counts).toMatchObject({ fail: 2 });
    expect(c.pass).toBe(false);
    expect(checkText("IMG_7692", c)).toMatch(/^Rows the plan cannot see \(a cut inside the footage, a shot under a graphic, the reference's own footage\) are judged on preview v2's frames: 2 of them differ there\.$/m);
    // Timing fidelity: other footage differs in its pixels anyway, so only the cuts are judged on the frames.
    expect(withFrames(checkAgainstReference(p, s3, "timing", { sceneCuts: { v: [4, 8, 20, 24, 30] } }), report, 2).counts.fail).toBe(1);
  });
  it("the same footage cut out of order: a cut inside the footage passes on time (the frames say how it cuts); added on top is extra", () => {
    // 0-4 played at 0-4, then the footage from 30 s (its end card), so nothing after 4 s is at the reference's moment.
    const p = skyEdit([{ start: 0, end: 6 }, { start: 30, end: 34 }], [{ op: "add_text", text: "LOGO", start: 0, end: 10, y: 0.06, edit: true } as Op]);
    const rows = planRows(p, { sceneCuts: { v: [4, 8, 20, 24, 30] } });
    expect(rows.filter((r) => r.kind === "cut").map((r) => [r.start, r.type])).toEqual([[4, "footage"], [6, "cut"]]);
    const c = checkAgainstReference(p, s3, "timing", { sceneCuts: { v: [4, 8, 20, 24, 30] } });
    const t = checkText("IMG_7692", c);
    // C1 at 4 s: the edit's footage cuts there itself (whip baked in or not: the frames say), so only its time is judged.
    expect(t).toMatch(/^C1 cut 4\.00 whip \| its own footage \|  \| PASS/m);
    expect(t).toMatch(/^– \| cut 6\.00 \|  \| EXTRA/m);
    // The logo: the edit's text at the top covers its first time, not the others.
    expect(t).toMatch(/^T1 text 0\.00-29\.90 \| on 1 of 3 times \|  \| FAIL: on 1 of its 3 times; not on 8\.10-19\.90, 24\.10-29\.90 → put it on 8\.10-19\.90, 24\.10-29\.90 too/m);
    // The dashboard shot (4-8): the reference's own footage plays at 4-6 (the screen), then its end card: half the shot.
    expect(t).toMatch(/^P1 picture 4\.00-8\.00 \| its own footage over 50% \|  \| FAIL: its own footage over only 50% of the shot → a shot with these words/m);
  });
  it("a cut inside other footage where the reference whips: on time it passes, with a note", () => {
    const other = { ...s3, video: { ...s3.video, id: "elsewhere" } };
    const c = checkAgainstReference(skyEdit([{ start: 0, end: 10 }]), other, "timing", { sceneCuts: { v: [4, 8] } });
    const c1 = c.rows.find((r) => r.ref?.id === "C1")!;
    expect(c1).toMatchObject({ verdict: "pass", dStart: 0 });
    expect(c1.note).toMatch(/the clip's footage cuts here itself; whether it cuts with a whip like the reference, the preview's frames say/);
    expect(checkText("x", c)).toMatch(/^C1 cut 4\.00 whip \| cut 4\.00 in the footage \| \+0\.00 \| PASS \(the clip's footage cuts here itself/m);
  });
});
