// Audit: dialogue after cuts (J/L into cut words, fades and volume keys after a split).
import { describe, expect, it } from "vitest";
import { planRender } from "../src/renderPlan";
import { raw, edit, v1, view, tr, words } from "./precision-helpers";

const plan = (s: ReturnType<typeof raw>) => planRender({ kind: "preview", snapshot: s, transcript: tr, source: { width: 1920, height: 1080, fps: 30, seconds: 30, hasAudio: true }, videoId: "v" });

describe("audit: dialogue", () => {
  it("a J cut never plays a word the user cut (cut words are left out wherever they play)", () => {
    let s = edit(raw(), { op: "set_clips", track: "v1", clips: [{ start: 0.4, end: 2.12, id: "A" }, { start: 6.28, end: 8.141, id: "B" }] } as never);
    s = edit(s, { op: "cut_words", wordIds: ["w20"] } as never); // w20: 6.28..6.422 (its cut region runs to w21 at 6.447)
    s = edit(s, { op: "set_audio_offset", clipId: "B", start: -0.3 } as never);
    const b = view(s).sound.filter((x) => x.clipId === "B");
    const heard = b.filter((x) => x.srcOut > 6.28 + 1e-6 && x.srcIn < 6.447 - 1e-6);
    expect(heard).toEqual([]); // actual: B's J-cut sound plays 6.147..6.447, the cut word w20 with it
  });

  it("splitting a clip with a dialogue fade-out does not put a fade in the middle of its sound", () => {
    let s = raw();
    const id = v1(s)[0].id;
    s = edit(s, { op: "set_clip_audio", clipId: id, fadeOut: 0.5 } as never);
    s = edit(s, { op: "split_clip", track: "v1", clipId: id, at: 10 } as never);
    const spans = plan(s).audioMix!.dialogue;
    // Only the end of the original clip (edit 30) fades out.
    const fadesAt = spans.filter((d) => d.fadeOut > 0).map((d) => d.end);
    expect(fadesAt).toEqual([30]); // actual: [10, 30] (a 0.5 s dip at the split)
  });

  it("a range cut through a clip with a dialogue fade-in does not fade in again after the cut", () => {
    let s = raw();
    const id = v1(s)[0].id;
    s = edit(s, { op: "set_clip_audio", clipId: id, fadeIn: 0.5 } as never);
    s = edit(s, { op: "cut_words", from: 10, to: 11 } as never);
    const spans = plan(s).audioMix!.dialogue;
    expect(spans.filter((d) => d.fadeIn > 0).map((d) => d.start)).toEqual([0]); // actual: [0, 10]
  });

  it("dialogue volume keys stay at their footage moment after a split", () => {
    let s = raw();
    const id = v1(s)[0].id;
    // A dip to -20 dB at 15 s of the clip (edit 15).
    s = edit(s, { op: "set_clip_audio", clipId: id, keys: [{ t: 14, gainDb: 0 }, { t: 15, gainDb: -20 }, { t: 16, gainDb: 0 }] } as never);
    s = edit(s, { op: "split_clip", track: "v1", clipId: id, at: 10 } as never);
    const keyed = plan(s).audioMix!.dialogue.flatMap((d) => d.keys ?? []);
    const dip = keyed.filter((k) => k.gainDb === -20).map((k) => k.t);
    expect(dip).toEqual([15]); // actual: [15, 25] (the second half replays the keys 10 s late)
  });
});
