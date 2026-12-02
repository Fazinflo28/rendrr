// What happens at a cut (python/reference.py classify_cut, per frame light and detail at 30 fps): a flash between
// bright shots (the Skydo ad's white flash into its dashboard), one that lasts past the frames either side, a whip in a
// bright office, a dip, and a plain cut from a dark shot to a bright one, which is neither a flash nor a dip.
// Needs Python with numpy (OpenCV is only for reading frames, so it is stubbed when missing).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const PY = join(dirname(fileURLToPath(import.meta.url)), "../python");
const SCRIPT = `
import sys, types, json
try:
    import cv2
except ImportError:
    sys.modules["cv2"] = types.ModuleType("cv2")
sys.path.insert(0, sys.argv[1])
import numpy as np
from reference import classify_cut
def series(a, b, events, n=60, k=30):
    L = np.array([a[0]] * k + [b[0]] * (n - k), float); S = np.array([a[1]] * k + [b[1]] * (n - k), float)
    for i, l, s in events: L[i], S[i] = l, s
    return classify_cut(L, S, k)
cases = json.loads(sys.argv[2])
print(json.dumps({name: series(*c) for name, c in cases.items()}))
`;
const cases = {
  "a white flash between mid shots": [[0.6, 100], [0.6, 100], [[29, 0.97, 2], [30, 0.98, 1], [31, 0.95, 5]]],
  "a white flash into a bright dashboard": [[0.6, 100], [0.9, 80], [[29, 0.97, 3], [30, 0.98, 1], [31, 0.97, 4]]],
  "a flash that lasts 13 frames": [[0.6, 100], [0.7, 100], Array.from({ length: 13 }, (_, k) => [18 + k, 0.96, 2])],
  "a whip": [[0.6, 100], [0.6, 100], [[28, 0.6, 30], [29, 0.58, 10], [30, 0.62, 12], [31, 0.6, 40]]],
  "a whip in a bright office": [[0.8, 90], [0.8, 90], [[29, 0.8, 8], [30, 0.79, 10]]],
  "a dip to black": [[0.6, 100], [0.6, 100], [[29, 0.03, 1], [30, 0.02, 1]]],
  // As the Skydo ad measures (video range): its circle shot (0.5), the flash (0.83, almost no detail), its dashboard (0.77).
  "the Skydo flash into its dashboard": [[0.5, 780], [0.77, 1500], [[30, 0.83, 1.8]]],
  // Its laptop shot: a white screen with little detail (0.76, a tenth of the detail): no flash.
  "a white screen with little detail": [[0.58, 800], [0.6, 700], [[29, 0.76, 100], [30, 0.76, 100]]],
  "a cut from dark to bright": [[0.3, 100], [0.86, 100], []],
  "a cut from bright to dark": [[0.8, 100], [0.05, 100], []],
};

let python = true;
try { execFileSync("python3", ["-c", "import numpy"]); } catch { python = false; }

describe("what happens at a cut", { skip: !python && "needs Python with numpy" }, () => {
  it("flashes (bright shots, long ones), whips, a dip, and plain cuts between dark and bright", () => {
    const out = JSON.parse(execFileSync("python3", ["-I", "-c", SCRIPT, PY, JSON.stringify(cases)], { encoding: "utf8" })) as Record<string, [string, number]>;
    // A white screen is bright with little detail, but keeps a tenth of it: not a flash (what else it is, lost detail
    // alone cannot say).
    assert.notEqual(out["a white screen with little detail"][0], "flash");
    delete out["a white screen with little detail"];
    assert.deepEqual(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v[0]])), {
      "a white flash between mid shots": "flash", "a white flash into a bright dashboard": "flash", "a flash that lasts 13 frames": "flash",
      "the Skydo flash into its dashboard": "flash",
      "a whip": "whip", "a whip in a bright office": "whip", "a dip to black": "dip-black", "a cut from dark to bright": "cut", "a cut from bright to dark": "cut",
    });
    assert.equal(out["a white flash into a bright dashboard"][1], 99, "three white frames, not the bright shot after it");
  });
});
