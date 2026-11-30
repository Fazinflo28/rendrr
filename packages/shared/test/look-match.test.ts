// match_look: a reference picture's colour grade copied onto footage as a LUT. Known looks (grades) are put on one
// made-up picture (the reference) and on another (the truth): the footage matched to the reference must end up nearer
// the truth than it started. A black-and-white reference takes the colour out; a reference that is the footage
// itself changes almost nothing; the .cube parses and holds the same numbers.
import { describe, expect, it } from "vitest";
import { applyOp, buildInitialTimeline, buildLookCube, buildTranscript, gradeFn, lookTransfer, oklabToRgb, parseCube, rgbToOklab, sampleLut, type EditContext, type Grade, type Op, type Snapshot } from "../src/index";

/** A made-up picture: smooth patches of colour and light (a seeded random field), RGB bytes. */
function picture(seed: number, w = 96, h = 64): Uint8Array {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const blobs = Array.from({ length: 9 }, () => ({ x: rnd() * w, y: rnd() * h, r: 10 + rnd() * 30, c: [rnd(), rnd(), rnd()] }));
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0.25 + 0.5 * (y / h), g = r, b = r, tw = 1;
    for (const o of blobs) { const k = Math.exp(-((x - o.x) ** 2 + (y - o.y) ** 2) / (o.r * o.r)); r += o.c[0] * k * 2; g += o.c[1] * k * 2; b += o.c[2] * k * 2; tw += k * 2; }
    const i = (y * w + x) * 3;
    out[i] = Math.round((r / tw) * 255); out[i + 1] = Math.round((g / tw) * 255); out[i + 2] = Math.round((b / tw) * 255);
  }
  return out;
}
const through = (px: Uint8Array, f: (r: number, g: number, b: number) => number[]) => {
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 3) { const o = f(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255); out[i] = Math.round(o[0] * 255); out[i + 1] = Math.round(o[1] * 255); out[i + 2] = Math.round(o[2] * 255); }
  return out;
};
/** Mean Oklab distance (x100) between two pictures. */
const dist = (a: Uint8Array, b: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 3) { const p = rgbToOklab(a[i] / 255, a[i + 1] / 255, a[i + 2] / 255), q = rgbToOklab(b[i] / 255, b[i + 1] / 255, b[i + 2] / 255); s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
  return (s / (a.length / 3)) * 100;
};

const LOOKS: Record<string, Grade> = {
  tealOrange: { curves: { r: [[0, 0.02], [0.5, 0.52], [1, 1]], g: [[0, 0.06], [0.5, 0.5], [1, 0.95]], b: [[0, 0.16], [0.5, 0.48], [1, 0.82]] }, saturation: 115 },
  warmFaded: { temperature: 35, saturation: 70, curves: { master: [[0, 0.12], [1, 0.9]] } },
  coolMoody: { temperature: -30, exposure: -0.3, saturation: 85, contrast: 20 },
};

describe("match_look: a picture's look copied as a LUT", () => {
  const footage = picture(7), other = picture(1234);
  for (const [name, g] of Object.entries(LOOKS)) {
    it(`${name}: the footage ends up nearer the same look put on it`, () => {
      const look = gradeFn(g);
      const ref = through(other, look), truth = through(footage, look);
      const t = lookTransfer(footage, ref);
      const after = through(footage, t.fn);
      expect(dist(after, truth)).toBeLessThan(dist(footage, truth));
      expect(t.text).toMatch(/brightness/);
    });
  }
  it("a black-and-white reference takes the colour out", () => {
    const ref = through(other, gradeFn({ saturation: 0 }));
    const t = lookTransfer(footage, ref);
    expect(t.stats.mono).toBe(true);
    expect(t.stats.colourTo).toBeLessThan(t.stats.colourFrom * 0.1);
    expect(t.text).toMatch(/black and white/);
  });
  it("the footage as its own reference changes almost nothing", () => {
    const t = lookTransfer(footage, footage);
    expect(dist(through(footage, t.fn), footage)).toBeLessThan(1.5);
  });
  it("a look from a very different picture stays inside its limits", () => {
    const night = through(other, gradeFn({ exposure: -2.5, temperature: -80, saturation: 160 }));
    const t = lookTransfer(footage, night);
    expect(Math.abs(t.stats.medianTo - t.stats.medianFrom)).toBeLessThan(0.17);
    expect(t.stats.colourTo / t.stats.colourFrom).toBeLessThan(1.6);
  });
  it("the .cube parses and holds the same numbers", () => {
    const t = lookTransfer(footage, through(other, gradeFn(LOOKS.tealOrange)));
    const lut = parseCube(buildLookCube(t.fn, 'My "look"'));
    expect(lut.kind).toBe("3d");
    expect(lut.size).toBe(33);
    expect(lut.title).toBe("My look");
    for (const [r, g, b0] of [[0, 0, 0], [1, 1, 1], [0.5, 0.25, 0.75]]) {
      const a = t.fn(r, g, b0), b = sampleLut(lut, r, g, b0);
      for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.002);
    }
  });
  it("Oklab there and back is the same colour", () => {
    for (const p of [[0.2, 0.4, 0.6], [1, 0, 0], [0.9, 0.85, 0.1]]) {
      const q = oklabToRgb(...rgbToOklab(p[0], p[1], p[2]));
      for (let k = 0; k < 3; k++) expect(Math.abs(q[k] - p[k])).toBeLessThan(0.002);
    }
  });
  it("the op itself is made on the server", () => {
    const tr = buildTranscript([[{ text: "a", start: 0.5, end: 0.9 }]], { maxWordsPerLine: 8 }).map((l) => ({ ...l, words: l.words.map((w) => ({ ...w, filler: false })) }));
    const ctx: EditContext = { videoId: "v", transcript: tr, silences: [], sceneCuts: [], duration: 4, getStyle: () => undefined };
    const s: Snapshot = { timeline: buildInitialTimeline(tr, 4, "clean", [], "v"), name: "t", aspect: "16:9", styleId: "s2" };
    expect(() => applyOp(s, { op: "match_look", all: true, videoId: "pic" } as Op, ctx)).toThrow(/server/);
  });
});
