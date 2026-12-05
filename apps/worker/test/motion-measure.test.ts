// python/motion_measure.py without a database: the camera of a made-up move over a still picture is read back frame by
// frame (no lag, the zoom within 1%, the centre within a few pixels), and a frame blurred by a known amount along one
// axis shows as that blur, along that axis only (the match score's blur gap). Needs ffmpeg and Python with numpy, OpenCV.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const PY = join(dirname(fileURLToPath(import.meta.url)), "../python");
let ok = true;
try { execFileSync("python3", ["-c", "import numpy, cv2"]); execFileSync("ffmpeg", ["-version"]); } catch { ok = false; }
const py = (code: string, ...args: string[]) => execFileSync("python3", ["-I", "-c", `import sys, json\nsys.path.insert(0, sys.argv[1])\n${code}`, PY, ...args], { encoding: "utf8" });

// The made-up camera: still 0.3 s, a 0.5 s eased push in to 1.4x and across, still again (frame = s * (world - c) + centre).
const MAKE = `
import numpy as np, cv2, subprocess
W, H, fps, N = 480, 270, 30, 40
rng = np.random.default_rng(3)
world = cv2.GaussianBlur(rng.integers(0, 255, (H * 2, W * 2, 3), dtype=np.uint8), (0, 0), 3)
for k in range(60):
    x, y = rng.integers(0, W * 2, 2); cv2.rectangle(world, (int(x), int(y)), (int(x) + 30, int(y) + 18), tuple(int(c) for c in rng.integers(0, 255, 3)), -1)
def cam(i):
    p = min(1, max(0, (i / fps - 0.3) / 0.5)); e = (1 - np.cos(np.pi * p)) / 2
    return 1 + 0.4 * e, 240 - 60 * e, 135 + 20 * e
p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-", "-c:v", "libx264", "-crf", "14", "-pix_fmt", "yuv420p", sys.argv[2]], stdin=subprocess.PIPE)
truth = []
for i in range(N):
    s, cx, cy = cam(i); truth.append([s, cx, cy])
    M = np.array([[s / 2, 0, W / 2 - s * cx], [0, s / 2, H / 2 - s * cy]], np.float32)   # world pixels are half the picture's
    p.stdin.write(cv2.warpAffine(world, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT).tobytes())
p.stdin.close(); p.wait()
print(json.dumps(truth))`;

describe("motion_measure: the camera frame by frame, the blur gap", { skip: !ok && "needs ffmpeg and Python with numpy and OpenCV" }, () => {
  let dir = "", truth: [number, number, number][] = [];
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "motion-"));
    truth = JSON.parse(py(MAKE, join(dir, "in.mp4")));
  });
  after(async () => { await rm(dir, { recursive: true, force: true }); });

  it("reads the camera back on its frames, in the anchor frame's pixels", async () => {
    execFileSync("python3", [join(PY, "motion_measure.py"), "camera", "--video", join(dir, "in.mp4"), "--cuts", "[]", "--out", join(dir, "cam.json")]);
    const cam = JSON.parse(await readFile(join(dir, "cam.json"), "utf8")) as { scenes: { from: number; anchor: number; moves: boolean; v: [number, number, number][] }[] };
    assert.equal(cam.scenes.length, 1);
    const sc = cam.scenes[0];
    assert.ok(sc.moves);
    assert.equal(sc.v.length, truth.length);
    // the truth in the anchor's world: s' = s / sa, c' = sa * (c - ca) + centre
    const a = Math.round(sc.anchor * 30), [sa, ca, cya] = truth[a];
    let worstS = 0, worstC = 0;
    sc.v.forEach(([s, cx, cy], i) => {
      const [ts, tcx, tcy] = truth[i];
      worstS = Math.max(worstS, Math.abs(s - ts / sa) / (ts / sa));
      worstC = Math.max(worstC, Math.hypot(cx - (sa * (tcx - ca) + 240), cy - (sa * (tcy - cya) + 135)));
    });
    assert.ok(worstS < 0.012, `zoom off by ${(worstS * 100).toFixed(2)}%`);
    assert.ok(worstC < 4, `centre off by ${worstC.toFixed(1)} px`);
  });

  it("a frame blurred 3 px across shows as 3 px across, and the other way round as the render's blur", () => {
    const out = JSON.parse(py(`
import numpy as np, cv2
from motion_measure import blur_gap
rng = np.random.default_rng(5)
A = cv2.GaussianBlur(rng.integers(0, 255, (180, 320), dtype=np.uint8).astype(np.float32), (0, 0), 1.2)
for k in range(40):
    x, y = rng.integers(0, 300, 2); cv2.rectangle(A, (int(x), int(y) % 160), (int(x) + 20, int(y) % 160 + 14), float(rng.integers(0, 255)), -1)
B = cv2.GaussianBlur(A, (0, 0), sigmaX=3, sigmaY=0.01)
print(json.dumps([blur_gap(B, A, 1.0), blur_gap(A, B, 1.0), blur_gap(A, A, 1.0)]))`));
    const [refBlurred, renderBlurred, same] = out as [number, number][];
    assert.ok(refBlurred[0] > 2.2 && refBlurred[0] < 3.8, `across ${refBlurred[0]}`);
    assert.equal(refBlurred[1], 0);
    assert.ok(renderBlurred[0] < -2.2, `render blurred ${renderBlurred[0]}`);
    assert.deepEqual(same, [0, 0]);
  });
});
