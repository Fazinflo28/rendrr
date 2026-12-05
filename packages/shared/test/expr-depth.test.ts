// Long FFmpeg expressions stay shallow. Newer FFmpeg builds (the Mac app's) refuse an expression nested past about 100
// levels, and say "Cannot allocate memory" before the first frame: Hooks 2 to 5 of an edit failed on a Mac with a 1.6 to
// 2 s eased zoom-in (97 to 121 terms added in a chain), while 1.2 s zooms rendered. Sums are now a balanced tree.
import { describe, expect, it } from "vitest";
import { duckExpr, keyExpr, keyTracks, motionAt, motionExpr } from "../src";
import { exprDepth, sumExpr } from "../src/exprSum";

const clip = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), gte = (a: number, b: number) => +(a >= b);
const evalAt = (e: string, t: number) => (new Function("t", "clip", "gte", `return ${e};`) as (t: number, c: typeof clip, g: typeof gte) => number)(t, clip, gte);

describe("long FFmpeg expressions stay shallow", () => {
  it("a sum of any length is a few levels deep and adds up the same", () => {
    for (const n of [1, 2, 4, 5, 17, 120, 1000]) {
      const terms = Array.from({ length: n }, (_, i) => String(i + 1));
      const e = sumExpr(terms);
      expect(exprDepth(e)).toBeLessThanOrEqual(16);
      expect(evalAt(e, 0)).toBe((n * (n + 1)) / 2);
    }
    expect(sumExpr([])).toBe("0");
  });
  it("an eased zoom of any length: the same curve, the same shallow depth (the Mac failed at 1.6 s and longer)", () => {
    for (const end of [1.2, 1.6, 2, 5, 20]) {
      const tr = keyTracks([{ t: 0, ease: [0.45, 0, 0.15, 1], scale: 1.2 }, { t: end, scale: 1 }] as never);
      const e = motionExpr(tr, "scale", "t");
      expect(exprDepth(e), `zoom ${end} s`).toBeLessThan(20);
      for (let i = 0; i <= 50; i++) { const t = (end * 1.2 * i) / 50; expect(evalAt(e, t)).toBeCloseTo(motionAt(tr, t).scale, 9); }
    }
  });
  it("music ducking under 400 stretches of speech and 300 volume keys stay shallow", () => {
    const ranges = Array.from({ length: 400 }, (_, i) => ({ start: i * 2, end: i * 2 + 1.2 }));
    expect(exprDepth(duckExpr(ranges))).toBeLessThan(20);
    const keys = Array.from({ length: 300 }, (_, i) => ({ t: i * 0.5, gainDb: i % 2 ? -6 : 0 }));
    expect(exprDepth(keyExpr(keys as never))).toBeLessThan(20);
  });
});
