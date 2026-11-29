// Audit: speed changes and edit precision.
import { describe, expect, it } from "vitest";
import { raw, edit, v1, srcAtEdit, view } from "./precision-helpers";

const two = () => edit(raw(), { op: "set_clips", track: "v1", clips: [{ start: 2, end: 6, id: "A" }, { start: 10, end: 14, id: "B" }] } as never);

describe("audit: speed", () => {
  it("roll_edit next to a 2x clip keeps the edit's length (a roll never ripples)", () => {
    const s = edit(two(), { op: "set_speed", clipId: "A", speed: 2 } as never);
    const before = view(s).total; // 2 + 4 = 6
    const t = edit(s, { op: "roll_edit", clipId: "A", by: 0.5 } as never);
    expect(view(t).total).toBeCloseTo(before, 6); // actual: 5.75
  });

  it("b-roll hung on a 2x clip lands on the same footage moment when that clip is replaced (reattach)", () => {
    // V1: A = main 0..10 at 2x, B = main 0..10 at 1x. B-roll hung on A at footage 6 (edit 3).
    let s = edit(raw(), { op: "set_clips", track: "v1", clips: [{ start: 0, end: 10, id: "A" }, { start: 0, end: 10, id: "B" }] } as never);
    s = edit(s, { op: "set_speed", clipId: "A", speed: 2 } as never);
    s = edit(s, { op: "add_broll", videoId: "b", start: 3, end: 4, sourceStart: 0, edit: true } as never);
    const br = (s.timeline.tracks.v2 as never as { anchorId: string; anchorAt: number }[])[0];
    expect(br.anchorId).toBe("A");
    expect(br.anchorAt).toBeCloseTo(6, 3);
    // A goes: the b-roll is put back by its footage (footage 6 now plays in B, at edit 6).
    const t = edit(s, { op: "delete_clip", track: "v1", clipId: "A" } as never);
    const nb = (t.timeline.tracks.v2 as never as { anchorId: string; anchorAt: number }[])[0];
    expect(nb.anchorId).toBe("B");
    expect(nb.anchorAt).toBeCloseTo(6, 3); // actual: 3 (rate 1 assumed in reattach)
  });

  it("a ramped clip is as long in the render (24 fps) as in the editor, within a frame", () => {
    let s = two();
    s = edit(s, { op: "set_speed", clipId: "A", ramp: [{ at: 2, speed: 0.5 }, { at: 6, speed: 2 }] } as never);
    const exact = view(s).clip("A")!;
    const at24 = view(s, 24).clip("A")!;
    const F = 1 / 24;
    expect(Math.abs((at24.end - at24.start) - (exact.end - exact.start))).toBeLessThanOrEqual(F); // actual ~6 frames longer
  });

  for (const fps of [24, 24000 / 1001, 25, 30000 / 1001, 30, 60]) {
    it(`a ramped clip plays only its own footage in the render: never steps back, never past sourceOut (${fps.toFixed(3)} fps)`, () => {
      let s = two();
      s = edit(s, { op: "set_speed", clipId: "A", ramp: [{ at: 2, speed: 0.5 }, { at: 6, speed: 2 }] } as never);
      const pics = view(s, fps).picture.filter((p) => p.clipIds.includes("A"));
      let back = 0;
      for (let i = 1; i < pics.length; i++) if (pics[i].srcIn < pics[i - 1].srcOut - 1e-6) back++;
      expect(back).toBe(0); // actual: 9 to 13 steps start before the previous step ended (24 fps: 2 frames shown twice)
      // The ramp's sound follows those steps: it must not replay footage either.
      const snd = view(s, fps).sound.filter((x) => x.clipId === "A");
      let replay = 0;
      for (let i = 1; i < snd.length; i++) replay = Math.max(replay, snd[i - 1].srcOut - snd[i].srcIn);
      expect(replay).toBeLessThanOrEqual(1e-6); // actual: up to 37 ms (24 fps), 20 ms (30 fps) of sound heard twice
      expect(pics[pics.length - 1].srcOut).toBeLessThanOrEqual(6 + 1e-6); // 29.97: 6.0023
    });
  }
});
