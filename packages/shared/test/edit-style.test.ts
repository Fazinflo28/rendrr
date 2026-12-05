import { describe, expect, it } from "vitest";
import { EditOpSchema, editRecipe, editStyleChecklist, editStyleCode, editStyleOps, editStyleSummary, type Timeline } from "../src";

// A 60 s edit: 12 shots of 5 s, every cut a 0.3 s dissolve, 4 zooms, 3 b-roll clips, a lower third twice, a title,
// one music bed under it all, 6 sound effects, a grade on every shot, bold captions with a style, a loud voice.
const shots = Array.from({ length: 12 }, (_, k) => ({ id: `c${k}`, start: k * 6, end: k * 6 + 5, transition: k ? { type: "dissolve" as const, duration: 0.3 } : undefined, grade: { contrast: 12, saturation: 110 } }));
const tl = {
  model: "B", duration: 72, cut: [], captionsOn: true, captionLook: "bold", captionText: {},
  captionStyle: { fontSize: 72, color: "#FFFFFF" },
  tracks: {
    v1: shots,
    v2: [
      ...[0, 1, 2, 3].map((k) => ({ id: `z${k}`, start: 3 + k * 14, end: 4.5 + k * 14, kind: "zoom" as const, zoom: k % 2 ? 1.3 : 1.15 })),
      ...[0, 1, 2].map((k) => ({ id: `b${k}`, start: 10 + k * 15, end: 13 + k * 15, kind: "broll" as const, videoId: `v${k}` })),
    ],
    v3: [
      { id: "g1", start: 2, end: 6, kind: "graphic" as const, graphicId: "lt1" },
      { id: "g2", start: 30, end: 34, kind: "graphic" as const, graphicId: "lt1" },
      { id: "t1", start: 0, end: 2, kind: "text" as const, text: "HOW I GREW 10X", anim: "pop" },
    ],
    a1: [],
    a2: [{ id: "m1", start: 0, end: 60, trackId: "lofi-07", gainDb: -18 }],
    a3: Array.from({ length: 6 }, (_, k) => ({ id: `s${k}`, start: k * 10, end: k * 10 + 0.5, sfxId: k % 2 ? "whoosh" : "pop" })),
  },
  audio: { cleanup: "studio", loudness: -14 },
  background: { color: "#101010" },
} as unknown as Timeline;

describe("style files from an edit", () => {
  const r = editRecipe(tl, { project: "Launch video", aspect: "9:16", graphicNames: { lt1: "Lower third" }, notes: ["Punch in on every punchline."] });

  it("reads the edit's pace, zooms, b-roll, graphics, music and sound effects as rates", () => {
    expect(r.source.seconds).toBe(60);
    expect(r.pacing).toMatchObject({ clips: 12, medianShot: 5, cutsPerMin: 11 });
    expect(r.zooms).toMatchObject({ count: 4, perMin: 4, minScale: 1.15, maxScale: 1.3, avgLen: 1.5 });
    expect(r.broll).toMatchObject({ count: 3, avgLen: 3, share: 0.15, firstAt: 10 });
    expect(r.graphics).toEqual([{ graphicId: "lt1", name: "Lower third", count: 2, avgLen: 4, firstAt: 2 }]);
    expect(r.transitions).toEqual([{ type: "dissolve", count: 11, duration: 0.3 }]);
    expect(r.music).toEqual([{ trackId: "lofi-07", gainDb: -18, share: 1 }]);
    expect(r.sfx).toMatchObject({ count: 6, perMin: 6, ids: ["pop", "whoosh"] });
    expect(r.grade).toEqual({ contrast: 12, saturation: 110 });
    expect(editStyleSummary(r)).toBe("9:16: bold captions, 11 cuts/min, 4 zooms/min, b-roll 15%, 1 graphic, music, 6 sfx, graded.");
  });

  it("makes the fixed settings valid edit ops, and leaves the rest to a checklist", () => {
    const ops = editStyleOps(r);
    for (const o of ops) expect(EditOpSchema.safeParse(o).success).toBe(true);
    expect(ops.map((o) => o.op)).toEqual(["set_captions", "set_caption_style", "set_audio", "set_grade", "set_background", "set_transition", "add_music"]);
    expect(ops.find((o) => o.op === "set_grade")).toMatchObject({ all: true, contrast: 12 });
    expect(ops.find((o) => o.op === "add_music")).toMatchObject({ trackId: "lofi-07", gainDb: -18 });
    const list = editStyleChecklist(r).join("\n");
    expect(list).toContain("about 11 cuts a minute");
    expect(list).toContain("Zooms: about 4 a minute (4 in 60s), 1.15-1.3x, 1.5s each");
    expect(list).toContain("add_graphic graphicId lt1");
    expect(list).toContain('Text layers like "HOW I GREW 10X", animation pop');
    expect(list).not.toContain("Music:");   // the bed is a fixed setting
  });

  it("keeps the valid fields of a stored setting that is partly out of range", () => {
    const odd = editRecipe({ ...tl, audio: { cleanup: "studio", loudness: -99 } } as unknown as Timeline, { project: "x", aspect: "16:9" });
    expect(editStyleOps(odd).find((o) => o.op === "set_audio")).toEqual({ op: "set_audio", cleanup: "studio" });
  });

  it("writes the code as a skill file with its id, the ops, the checklist and the notes", () => {
    const code = editStyleCode("My launch style", r, "sf_123");
    expect(code.startsWith("---\nname: my-launch-style\n")).toBe(true);
    expect(code).toContain('apply_edits [{"op": "apply_style", "styleId": "sf_123"}]');
    expect(code).toContain("## Fixed settings (apply_edits)");
    expect(code).toContain('"op": "set_transition"');
    expect(code).toContain("## How this edit was made\n\n- Punch in on every punchline.");
    const json = code.match(/## Fixed settings \(apply_edits\)\n\n```json\n([\s\S]*?)\n```/)![1];
    expect(JSON.parse(json)).toEqual(editStyleOps(r));
  });

  it("an empty edit makes a small style file without failing", () => {
    const empty = { duration: 30, cut: [], captionsOn: false, captionLook: "clean", captionText: {}, tracks: { v1: [], v2: [], v3: [], a1: [], a2: [], a3: [] } } as unknown as Timeline;
    const e = editRecipe(empty, { project: "Raw", aspect: "16:9" });
    expect(editStyleOps(e)).toEqual([{ op: "set_captions", on: false, look: "clean" }]);
    expect(editStyleChecklist(e).join("\n")).toContain("Zooms: none. Add none.");
  });
});
