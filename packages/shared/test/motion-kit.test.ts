import { describe, expect, it } from "vitest";
import { blurTable, cameraTracksText, GRAPHIC_CLOCK, GRAPHIC_MOTION_KIT, matchText, type CameraTrack, type MatchScore } from "../src";

const track: CameraTrack = { from: 1, to: 2, fps: 10, anchor: 1.5, trusted: 1, moves: true, v: Array.from({ length: 10 }, (_, k) => [1 + k * 0.1, 640 + k * 10, 360] as [number, number, number]) };

const score: MatchScore = {
  fps: 30, size: [640, 360], refFrom: 2, refTo: 3, cloneFrom: 0,
  thresholds: { mean: 0.92, p05: 0.85, cell: 0.75 },
  ssim: { frames: 30, mean: 0.9, p05: 0.8, min: 0.7, cellP05: 0.6 }, cells: [], pass: false, pixelsPass: false, worst: [],
  missingContent: { share: 0, spans: [], pass: true, texture: { share: 0, spans: [] } },
  cuts: { reference: [], render: [], pairs: [], missing: [], extra: [], notCuts: [], pass: true },
  sound: { offsetMs: null, pass: true, note: "neither has sound" }, duration: { reference: 1, render: 1, pass: true }, perFrame: [],
  blur: { v: [[0, 4.4], [0, 3.9], [-2, 0], [0, 0], [0, 0]], add: [{ from: 2, to: 2.067, x: 0, y: 4.4, way: "down" }], remove: [{ from: 2.067, to: 2.1, x: 2, y: 0, way: "across" }] },
};

describe("motion kit (window.rendrr)", () => {
  it("plays a camera track on a world, blurs along a move and plays the measured blur table", async () => {
    // A tiny DOM: enough for the kit (transforms, filters and an SVG defs it makes once).
    const els: Record<string, any> = {};
    const mk = (tag: string): any => ({ tag, style: {} as Record<string, string>, attrs: {} as Record<string, string>, children: [] as any[],
      setAttribute(k: string, v: string) { this.attrs[k] = v; if (k === "id") els[v] = this; }, appendChild(c: any) { this.children.push(c); c.parent = this; return c; }, get firstChild() { return this.children[0]; } });
    const g: any = { innerWidth: 1280, innerHeight: 720, Math, document: { body: mk("body"), createElementNS: (_: string, t: string) => mk(t), getElementById: (id: string) => els[id] } };
    g.window = g;
    new Function("window", "document", GRAPHIC_MOTION_KIT)(g, g.document);
    const R = g.rendrr, world = mk("div");
    const c = R.camera(world, track, 1.5, { w: 1280, h: 720 });
    expect(c[0]).toBeCloseTo(1.5, 5);
    expect(world.style.transform).toBe(`translate(${(640 - 1.5 * 690).toFixed(2)}px,${(360 - 1.5 * 360).toFixed(2)}px) scale(1.50000)`);
    expect(R.camAt(track, 1.55)[1]).toBeCloseTo(695, 5);           // between frames: linear in position
    const box = mk("div");
    R.moveBlur(box, (t: number) => [t * 300, 0], 1, { shutter: 0.5, fps: 30 });   // 300 px/s, half a frame = 5 px
    expect(box.style.filter).toMatch(/^url\(#rendrr-mb-\d+\)$/);
    const id = box.style.filter.slice(5, -1);
    expect(els[id].firstChild.attrs.stdDeviation).toBe("2.50 0.00");
    R.moveBlur(box, () => [10, 10], 1);
    expect(box.style.filter).toBe("");                              // no move, no blur
    const root = mk("div"), table = blurTable(score)!;
    R.frameBlur(root, table, 2 + 0.5 / 30);
    const rid = root.style.filter.slice(5, -1);
    expect(els[rid].firstChild.attrs.stdDeviation).toBe("0.00 4.15");
    expect(R.kf(0.5, [[0, 0], [1, 100, "inOut"]])[0]).toBeCloseTo(50, 5);
    expect(R.scramble("OFF", 10, 0, 1)).toBe("OFF");
    expect(R.dash(0.5, 2)).toBe("0.2500 0.2500 0.2500 0.2500");
    expect(GRAPHIC_CLOCK).not.toContain("rendrr.camera");
  });
});

describe("camera tracks and blur in the spec and the score", () => {
  it("says what each part's camera does and where to get the numbers", () => {
    const t = cameraTracksText([track, { ...track, from: 2, to: 3, moves: false, v: [] }], 0, 3).join("\n");
    expect(t).toContain("get_style {styleId, camera: true}");
    expect(t).toContain("moves the WHOLE world");
    expect(t).toContain("1.00-2.00s: world = the frame at 1.50s");
    expect(t).toContain("zoom 1.00-1.90x, travel 90 px across");
    expect(t).toContain("2.00-3.00s: still.");
    expect(t).toContain("hands over");
    expect(cameraTracksText(undefined, 0, 3)).toEqual([]);
  });
  it("reports where the reference is more blurred and where the render is, with the table to add", () => {
    const t = matchText(score, "pixel").join("\n");
    expect(t).toContain("the reference is MORE blurred at 2.00-2.07s down (x 0, y 4.4 px)");
    expect(t).toContain("the render is MORE blurred");
    expect(t).toContain('BLUR TABLE');
    expect(blurTable(score)).toEqual({ fps: 30, from: 2, v: [[0, 4.4], [0, 3.9]] });
    expect(blurTable({ ...score, blur: { v: [[-1, 0]], add: [], remove: [] } })).toBeNull();
  });
});
