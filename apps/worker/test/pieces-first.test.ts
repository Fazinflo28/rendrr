// A very heavy final is made in pieces from the start (its one pass runs out of memory after many minutes);
// previews and ordinary finals keep the one pass.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { piecesFirst } from "../src/jobs/render";

describe("pieces first", () => {
  it("a final with dozens of inputs or many scalers", () => {
    assert.equal(piecesFirst("final", { inputs: 43, scalers: 224 }), true); // the V30 edit that timed out
    assert.equal(piecesFirst("final", { inputs: 10, scalers: 160 }), true);
  });
  it("not an ordinary final, nor a preview however heavy", () => {
    assert.equal(piecesFirst("final", { inputs: 12, scalers: 60 }), false);
    assert.equal(piecesFirst("preview", { inputs: 43, scalers: 224 }), false);
  });
});

describe("a final the Mac ran out of memory on is made there again in pieces", async () => {
  const { macRanOutOfRoom } = await import("../src/lib/macPieces");
  it("the system stopped FFmpeg (this app), it failed with no exit code (older apps), or it froze", () => {
    assert.equal(macRanOutOfRoom("the Mac could not render it: FFmpeg was stopped by the system (SIGKILL) at 12.4 s, most likely out of memory"), true);
    assert.equal(macRanOutOfRoom("the Mac could not render it: FFmpeg failed (null):"), true);
    assert.equal(macRanOutOfRoom("the Mac could not render it: FFmpeg froze at 0.0 s"), true);
  });
  it("not when it never took it, lacked a feature, lost a file or FFmpeg refused the edit", () => {
    for (const why of [null, "your Mac did not pick it up", "your Mac stopped answering", "the Mac's FFmpeg lacks zscale", "the Mac could not render it: download failed (404)", "the Mac could not render it: FFmpeg failed (1): No such filter"]) assert.equal(macRanOutOfRoom(why), false, String(why));
  });
});

describe("a long export on the user's computer is made in pieces at the same time", async () => {
  const { macParallel, parallelEvery, hwOptsFor } = await import("../src/lib/macPieces");
  const base = { have: ["parallel-runs"], cpus: 10, seconds: 300, width: 1920, height: 1080 };
  it("2 to 4 at once from its threads; 2 at most at 4K", () => {
    assert.equal(macParallel(base), 2);
    assert.equal(macParallel({ ...base, cpus: 16 }), 4);
    assert.equal(macParallel({ ...base, cpus: 24 }), 4);
    assert.equal(macParallel({ ...base, cpus: 16, width: 3840, height: 2160 }), 2);
  });
  it("one pass: an older app, few threads, or a short edit", () => {
    assert.equal(macParallel({ ...base, have: [] }), 1);
    assert.equal(macParallel({ ...base, cpus: 4 }), 1);
    assert.equal(macParallel({ ...base, seconds: 30 }), 1);
  });
  it("pieces about three per run at once, never under 20 s, never past about 118 runs", () => {
    assert.equal(parallelEvery(600, 4), 50);
    assert.equal(parallelEvery(60, 4), 20);
    assert.equal(Math.ceil(7200 / parallelEvery(7200, 2)) <= 1200, true);
    assert.ok(7200 / parallelEvery(7200, 4) <= 118.0001);
  });
  it("the chip's encoders from what the app reported", () => {
    assert.deepEqual(hwOptsFor(["h264_videotoolbox", "hevc_videotoolbox", "hevc10"]), { hwEncoder: "h264_videotoolbox", hwHevc: "hevc_videotoolbox", hwHevc10: true });
    assert.deepEqual(hwOptsFor(["h264_qsv", "hevc_qsv"]), { hwEncoder: "h264_qsv", hwHevc: "hevc_qsv" });
    assert.deepEqual(hwOptsFor(["libx264"]), {});
  });
});
