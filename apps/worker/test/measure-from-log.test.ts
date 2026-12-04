// A final made on the user's computer is measured there (its stderr comes back as a log): the log, read here, must
// give what measuring the file here gives. Needs ffmpeg.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { measureArgs, measureFile, measureFromLog, run } from "../src/lib/ffmpeg";

test("the computer's measuring log gives the same loudness, peak, silences and lengths as measuring here", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mlog-"));
  try {
    const out = join(dir, "final.mp4");
    await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=3",
      "-f", "lavfi", "-i", "sine=f=440:d=1:sample_rate=48000", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono:d=0.6", "-f", "lavfi", "-i", "sine=f=440:d=1.4:sample_rate=48000",
      "-filter_complex", "[1:a][2:a][3:a]concat=n=3:v=0:a=1[a]", "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", out]);
    const log = spawnSync("ffmpeg", measureArgs(out), { encoding: "utf8" }).stderr;
    const there = await measureFromLog(out, log);
    const here = await measureFile(out, { timeoutMs: 60_000, picture: false });
    assert.equal(there.lufs, here.lufs);
    assert.equal(there.peakDb, here.peakDb);
    assert.deepEqual(there.silences, here.silences);
    assert.equal(there.videoSeconds, here.videoSeconds);
    assert.equal(there.audioSeconds, here.audioSeconds);
    assert.ok(there.silences.length === 1 && there.lufs != null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
