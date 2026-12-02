// Audit: captions and b-roll land on the exact word after cuts and speed changes.
import { describe, expect, it } from "vitest";
import { planRender, sequenceCaptionGroups } from "../src/renderPlan";
import { raw, edit, view, tr, words } from "./precision-helpers";

const input = (s: ReturnType<typeof raw>, fps = 30) => ({ kind: (fps === 30 ? "preview" : "final") as "preview" | "final", snapshot: s, transcript: tr, source: { width: 1920, height: 1080, fps, seconds: 30, hasAudio: true }, videoId: "v" });

describe("audit: captions and b-roll on words", () => {
  for (const fps of [30, 24000 / 1001]) {
    it(`caption words on a 1.5x clip after cut words start when the word is heard (${fps.toFixed(3)})`, () => {
      let s = edit(raw(), { op: "set_captions", on: true, look: "clean" } as never);
      s = edit(s, { op: "set_clips", track: "v1", clips: [{ start: 0.4, end: 3, id: "A" }, { start: 6.28, end: 12, id: "B" }] } as never);
      s = edit(s, { op: "cut_words", wordIds: ["w1", "w21"] } as never);
      s = edit(s, { op: "set_speed", clipId: "B", speed: 1.5 } as never);
      const v = view(s, fps);
      const groups = sequenceCaptionGroups(input(s, fps) as never, v).flat();
      // w24 (footage 6.949) is in B: heard at B's sound moment for 6.949.
      const snd = v.sound.find((x) => x.clipId === "B" && x.srcIn <= 6.949 && x.srcOut >= 6.949)!;
      const heard = snd.start + (6.949 - snd.srcIn) / (snd.rate ?? 1);
      const w = words.find((x) => x.id === "w24")!;
      const cap = groups.find((g) => g.text === w.text && Math.abs(g.start - heard) < 0.5)!;
      expect(cap).toBeTruthy();
      expect(Math.abs(cap.start - heard)).toBeLessThanOrEqual(0.0015);
    });
  }

  it("b-roll added at a word's footage time after earlier cuts starts on the frame that word is heard (23.976)", () => {
    const fps = 24000 / 1001;
    let s = edit(raw(), { op: "cut_words", wordIds: ["w2", "w5", "w11"] } as never);
    s = edit(s, { op: "add_broll", videoId: "b", start: 6.949, end: 8, sourceStart: 0 } as never);
    const p = planRender({ ...input(s, fps), brollSeconds: { b: 20 } } as never);
    const v = view(s, fps);
    const t = v.videoToEdit("v", 6.949)!;
    expect(Math.abs(p.broll[0].start - Math.round(t * fps) / fps)).toBeLessThanOrEqual(1e-3);
  });
});
