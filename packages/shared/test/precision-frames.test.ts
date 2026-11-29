// Audit: frame accuracy (flash frames, freeze frames, J/L precision).
import { describe, expect, it } from "vitest";
import { raw, edit, v1, view } from "./precision-helpers";

describe("audit: frames", () => {
  for (const fps of [30, 24000 / 1001, 25, 30000 / 1001, 60]) {
    it(`freeze_frame holds the frame on screen at that moment, no frame jumps back after it (${fps.toFixed(3)} fps)`, () => {
      const s0 = raw();
      const c = v1(s0)[0];
      // A moment past the middle of a footage frame.
      const at = Math.round((Math.floor(5 * fps) + 0.7) / fps * 1000) / 1000;
      const s = edit(s0, { op: "freeze_frame", clipId: c.id, at, length: 1 } as never);
      const pics = view(s, fps).picture;
      const i = pics.findIndex((p) => p.rate === 0);
      const before = pics[i - 1], still = pics[i], after = pics[i + 1];
      const shownAt = Math.floor(at * fps + 1e-6); // the footage frame covering `at`
      // The frame order never goes back: last frame before <= held frame <= first frame after.
      expect(Math.round(still.srcIn * fps)).toBeLessThanOrEqual(Math.round(after.srcIn * fps)); // actual: held frame is 1 after the next frame shown
      expect(Math.round(before.srcOut * fps) - 1).toBeLessThanOrEqual(Math.round(still.srcIn * fps));
      expect(Math.round(still.srcIn * fps)).toBe(shownAt); // actual: shownAt + 1 (rounded, not floored)
    });
  }

  it("trim_clip A1 linked:false keeps J/L offsets to the millisecond (like set_audio_offset)", () => {
    let s = edit(raw(), { op: "set_clips", track: "v1", clips: [{ start: 2, end: 6, id: "A" }, { start: 10, end: 14, id: "B" }] } as never);
    // B's sound starts 0.237 s before its picture (J cut): its dialogue's footage in 10 -> 9.763.
    s = edit(s, { op: "trim_clip", track: "a1", clipId: "B", start: 9.763, end: 14, linked: false } as never);
    const b = v1(s).find((c) => c.id === "B")!;
    expect(b.audioStart).toBe(-0.237); // actual: -0.24 (r2)
  });
});

