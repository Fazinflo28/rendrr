// Audit: edits on a REVERSED V1 clip. Premiere: a split/cut/trim on a reversed clip keeps what plays elsewhere.
import { describe, expect, it } from "vitest";
import { raw, edit, v1, srcAtEdit, view } from "./precision-helpers";

const setup = () => {
  let s = edit(raw(), { op: "set_clips", track: "v1", clips: [{ start: 2, end: 6, id: "A" }, { start: 10, end: 14, id: "B" }] } as never);
  s = edit(s, { op: "set_speed", clipId: "A", reverse: true } as never);
  return s;
};

describe("audit: reversed clips", () => {
  it("split_clip on a reversed clip does not change what plays", () => {
    const s = setup();
    // Reversed A plays footage 6 -> 2 over edit 0..4. At edit 1.0 we see footage 5.0.
    expect(srcAtEdit(s, 1)).toBeCloseTo(5, 6);
    expect(srcAtEdit(s, 3)).toBeCloseTo(3, 6);
    // Split A at its footage moment 4 (edit 2.0). Nothing should move.
    const t = edit(s, { op: "split_clip", track: "v1", clipId: "A", at: 4 } as never);
    expect(srcAtEdit(t, 1)).toBeCloseTo(5, 6); // actual: 3 (halves swapped)
    expect(srcAtEdit(t, 3)).toBeCloseTo(3, 6); // actual: 5
  });

  it("split_clip edit:true on a reversed clip does not change what plays", () => {
    const s = setup();
    const t = edit(s, { op: "split_clip", track: "v1", clipId: "A", at: 1, edit: true } as never);
    expect(srcAtEdit(t, 0.5)).toBeCloseTo(5.5, 6);
    expect(srcAtEdit(t, 3.5)).toBeCloseTo(2.5, 6);
  });

  it("cut_words edit:true range on a reversed clip removes that stretch of the edit", () => {
    const s = setup();
    const before = view(s).total; // 8
    const t = edit(s, { op: "cut_words", from: 1, to: 2, edit: true } as never);
    // Premiere ripple delete of edit 1..2: 1 s shorter; edit 0..1 still shows 6->5, then 4->2.
    expect(view(t).total).toBeCloseTo(before - 1, 3);
    expect(srcAtEdit(t, 0.5)).toBeCloseTo(5.5, 6);
    expect(srcAtEdit(t, 1.5)).toBeCloseTo(3.5, 6);
  });

  it("trim_clip edit:true on a reversed clip trims it (no error)", () => {
    const s = setup();
    // Keep edit 0.5..4 of A: footage 5.5 -> 2.
    const t = edit(s, { op: "trim_clip", track: "v1", clipId: "A", start: 0.5, end: 4, edit: true } as never);
    const a = v1(t).find((c) => c.id === "A")!;
    expect([a.sourceIn, a.sourceOut]).toEqual([2, 5.5]);
  });

  it("roll_edit after a reversed clip moves the cut, not the clip's head", () => {
    const s = setup();
    // The cut after A is at edit 4, showing A's footage 2 (its sourceIn). Roll it 0.5 s later: A should play 6 -> 1.5,
    // so the start of the edit (edit 0.25) is unchanged at footage 5.75.
    const t = edit(s, { op: "roll_edit", clipId: "A", by: 0.5 } as never);
    expect(srcAtEdit(t, 0.25)).toBeCloseTo(5.75, 6); // actual: 6.25 (sourceOut moved, the head changed)
    expect(view(t).total).toBeCloseTo(view(s).total, 6);
  });
});

describe("audit: reversed clips (footage-range cut)", () => {
  it("cut_words from/to inside a reversed clip keeps the reversed play order", () => {
    const s = setup(); // A: 6 -> 2 over edit 0..4
    const t = edit(s, { op: "cut_words", from: 3.5, to: 4.5 } as never);
    // Left: 6 -> 4.5 (edit 0..1.5), then 3.5 -> 2 (edit 1.5..3).
    expect(srcAtEdit(t, 0.5)).toBeCloseTo(5.5, 6); // actual: 3.0 (the low half plays first)
    expect(srcAtEdit(t, 2.0)).toBeCloseTo(3.0, 6);
  });
});
