import { describe, expect, it } from "vitest";
import { cellWords, matchText, type MatchScore } from "../src";

const base: MatchScore = {
  fps: 25, size: [360, 640], refFrom: 0, refTo: 6, cloneFrom: 0,
  thresholds: { mean: 0.92, p05: 0.85, cell: 0.75 },
  ssim: { frames: 150, mean: 0.955, p05: 0.96, min: 0.47, cellP05: 0.77 },
  cells: Array.from({ length: 16 }, (_, i) => (i === 13 ? 0.8 : 0.99)),
  pass: false, pixelsPass: true,
  worst: [{ t: 2.08, ssim: 0.47, cell: { index: 15, row: 3, col: 3, roi: [540, 960, 180, 320], ssim: 0.011 }, key: "k" }],
  missingContent: { share: 0, spans: [], pass: true, texture: { share: 0, spans: [] } },
  cuts: { reference: [2, 4], render: [2.1, 4], pairs: [{ ref: 2, render: 2.1, frames: 3, off: true }, { ref: 4, render: 4, frames: 0 }], missing: [], extra: [], notCuts: [{ t: 5, kind: "flash" }], pass: false },
  sound: { offsetMs: 0, match: 1, pass: true },
  duration: { reference: 6, render: 6, pass: true },
  perFrame: [],
};

describe("match score text", () => {
  it("names the cell, the late cut, the flash and the verdict", () => {
    const t = matchText(base, "pixel").join("\n");
    expect(cellWords(3, 1)).toBe("bottom centre-left");
    expect(t).toContain("bottom centre-left 0.800");
    expect(t).toContain("OFF 2s by +3 frames");
    expect(t).toContain("flash at 5s");
    expect(matchText(base, "pixel")[0]).toMatch(/→ PASS\.$/);
    expect(t).toContain("not a match yet");
    expect(t).toContain("2.08s: whole frame 0.470, bottom right 0.011");
  });
  it("does not judge pixels of other footage", () => {
    expect(matchText(base, "timing")[0]).toContain("other footage differs anyway");
  });
});

describe("matching rules", () => {
  it("carry the frame-exact rules and the skill points to them", async () => {
    const { MATCHING_RULES, EDITING_SKILL } = await import("../src");
    for (const part of ["frame ÷ fps, rounded down", "Size text from its ink", "feGaussianBlur", "Never play the reference's own frames"]) expect(MATCHING_RULES).toContain(part);
    expect(EDITING_SKILL).toContain("frame-exact rules at the end of `get_style` `spec: true`");
  });
});
