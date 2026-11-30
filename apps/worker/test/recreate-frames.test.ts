// The frames side of recreate (python/recreate.py), without a database: a filmstrip's frame at each time is the first
// frame at or after it, labelled with its own time (a slow rate's nearest frame can be half a step late: the Skydo ad's
// "0.00" showed a frame from 0.3 s), and a render's cut is timed on the jump nearest the reference's, not the biggest
// one close by (the Skydo render's graphic popping on 0.12 s before its cut). Needs ffmpeg and Python with numpy, Pillow.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const PY = join(dirname(fileURLToPath(import.meta.url)), "../python");
let ok = true;
try { execFileSync("python3", ["-c", "import numpy, PIL"]); execFileSync("ffmpeg", ["-version"]); } catch { ok = false; }
const py = (code: string, ...args: string[]) => JSON.parse(execFileSync("python3", ["-I", "-c", `import sys, json\nsys.path.insert(0, sys.argv[1])\nimport recreate\n${code}`, PY, ...args], { encoding: "utf8" }));

describe("recreate's frames: filmstrip times, cut timing", { skip: !ok && "needs ffmpeg and Python with numpy and Pillow" }, () => {
  let dir = "";
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "rec-frames-"));
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=180x320:r=24:d=4", "-c:v", "libx264", "-preset", "ultrafast", join(dir, "in.mp4")]);
  });
  after(async () => { await rm(dir, { recursive: true, force: true }); });

  it("a filmstrip at 1.42 fps: the first frame at or after each time, with its own time", () => {
    const at = py("fs, at = recreate.frames_at(sys.argv[2], 0, 4, 1 / 1.42, 90, 160)\nprint(json.dumps(at))", join(dir, "in.mp4")) as number[];
    assert.deepEqual(at, [0, 0.708, 1.417, 2.125, 2.833, 3.542]);
    at.forEach((t, k) => assert.ok(t >= k / 1.42 - 1e-6 && t - k / 1.42 < 1 / 24 + 1e-6, `frame ${k} at ${t}`));
  });
  it("a render's cut: the jump nearest the reference's, not a bigger one close by", () => {
    // Change per frame at 25 fps: a graphic pops on at frame 47 (0.9), the cut is at frame 50 (0.6).
    const act = Array(100).fill(0.01); act[47] = 0.9; act[50] = 0.6;
    assert.equal(py("print(json.dumps(recreate.peak_near(json.loads(sys.argv[2]), 50, 12)))", JSON.stringify(act)), 50);
    // Nothing that stands out within reach: no cut.
    assert.equal(py("print(json.dumps(recreate.peak_near(json.loads(sys.argv[2]), 20, 12)))", JSON.stringify(act)), null);
  });
});
