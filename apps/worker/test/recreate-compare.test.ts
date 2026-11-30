// Recreate a reference end to end (Rendrr's port of reanimate), the frames: a filmstrip of a reference (labelled contact
// sheets, every frame at its time) and a preview compared with the reference frame by frame through the frames queue's
// job: the same video matches (no pixels differ, cuts on time), a recreation whose first cut is 0.2 s late is caught
// (the cut's error, the pixels around it), the sheets are saved and asking again reads them back.
// Needs ffmpeg, Python with numpy and Pillow, a database and storage (as in .env).
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { Job } from "bullmq";
import type { CompareReport, FilmstripManifest } from "@rendrr/shared";
import { run } from "../src/lib/ffmpeg";

const db = !!process.env.DATABASE_URL && !!process.env.S3_BUCKET;
const run6 = Math.random().toString(36).slice(2, 8);

/** Three shots: a moving pattern, bars, a fractal; the cuts at a and b seconds (6 s in all). */
async function threeShots(out: string, a: number, b: number) {
  await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=360x640:r=30:d=${a}`, "-f", "lavfi", "-i", `smptebars=s=360x640:r=30:d=${b - a}`, "-f", "lavfi", "-i", "mandelbrot=s=360x640:r=30",
    "-filter_complex", `[2]trim=duration=${6 - b},setpts=PTS-STARTPTS[m];[0][1][m]concat=n=3:v=1:a=0,format=yuv420p`, "-c:v", "libx264", "-preset", "ultrafast", "-g", "15", out]);
}

describe("recreate: filmstrips and a render compared with its reference, frame by frame", { skip: !db && "needs a database and storage" }, () => {
  let dir = "", userId = "", refId = "", same = "", late = "";
  const keys: string[] = [];
  before(async () => {
    const { prisma } = await import("@rendrr/db");
    const { uploadFile } = await import("@rendrr/core");
    const { buildInitialTimeline, stubTranscript } = await import("@rendrr/shared");
    dir = await mkdtemp(join(tmpdir(), "recreate-"));
    await threeShots(join(dir, "ref.mp4"), 2, 4);
    await threeShots(join(dir, "late.mp4"), 2.2, 4);
    userId = (await prisma.user.create({ data: { clerkId: `rec_${run6}`, email: `rec-${run6}@test.rendrr.dev`, name: "Rec" } })).id;
    const folder = await prisma.folder.create({ data: { userId, name: "F", workspace: "W" } });
    const refKey = `proxies/${userId}/ref-${run6}.mp4`;
    await uploadFile(refKey, join(dir, "ref.mp4"), "video/mp4"); keys.push(refKey);
    refId = (await prisma.video.create({ data: { userId, name: "Reference", kind: "reference", seconds: 6, width: 360, height: 640, fps: 30, source: "drive", status: "ready", proxyKey: refKey } })).id;
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(6) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const video = await prisma.video.create({ data: { userId, name: "mine", seconds: 6, width: 360, height: 640, source: "drive", status: "ready", analysis } });
    const projectId = (await prisma.project.create({ data: { userId, folderId: folder.id, videoId: video.id, name: "p", timeline: buildInitialTimeline(stubTranscript(6), 6) as never } })).id;
    for (const [name, file] of [["same", "ref.mp4"], ["late", "late.mp4"]] as const) {
      const out = `previews/${userId}/${projectId}/${name}-${run6}.mp4`;
      await uploadFile(out, join(dir, file), "video/mp4"); keys.push(out);
      const id = (await prisma.render.create({ data: { projectId, userId, kind: "preview", version: 1, status: "done", outputKey: out, seconds: 6, steps: [] } })).id;
      if (name === "same") same = id; else late = id;
    }
  });
  after(async () => {
    const { prisma } = await import("@rendrr/db");
    const { deleteObjects } = await import("@rendrr/core");
    await deleteObjects(keys).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } });
    if (!process.env.KEEP) await rm(dir, { recursive: true, force: true }); else console.log("kept", dir);
  });
  const job = async (data: Record<string, unknown>) => {
    const { framesJob } = await import("../src/jobs/frames");
    return framesJob({ signal: new AbortController().signal, dir, isLastAttempt: true, job: { data: { times: [], ...data } } } as unknown as Job) as Promise<{ key: string }>;
  };
  const read = async <T,>(key: string) => JSON.parse(await (await import("@rendrr/core")).getText(key)) as T;
  const compareKeyOf = async (renderId: string) => {
    const { prisma } = await import("@rendrr/db");
    const { compareKey } = await import("@rendrr/shared");
    const r = await prisma.render.findUniqueOrThrow({ where: { id: renderId } });
    return compareKey(r.outputKey!, refId, { refFrom: 0, refTo: 6, fps: 25 });
  };

  it("a filmstrip of the reference: every frame at its time, on labelled sheets, kept", async () => {
    const { filmstripKey } = await import("@rendrr/shared");
    const key = filmstripKey(`frames/${userId}/${refId}/`, { from: 0, to: 6, fps: 2, cols: 4, rows: 3, tile: 200 });
    const { key: k } = await job({ videoId: refId, filmstrip: { key, from: 0, to: 6, fps: 2, cols: 4, rows: 3, tile: 200 } });
    const m = await read<FilmstripManifest>(k);
    keys.push(k, ...m.sheets.map((s) => s.key!));
    assert.equal(m.frames, 12);
    assert.equal(m.sheets.length, 1);
    assert.deepEqual(m.sheets[0].times, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
    assert.match(m.sheets[0].key!, /-1\.jpg$/);
  });

  it("the same video: nothing differs, both cuts on time", async () => {
    const key = await compareKeyOf(same);
    const { key: k } = await job({ renderId: same, compare: { key, refVideoId: refId, refFrom: 0, refTo: 6, fps: 25 } });
    const r = await read<CompareReport>(k);
    keys.push(k, ...r.sheets.map((s) => s.key!));
    assert.equal(r.offset, 0);
    assert.ok(r.meanMismatch < 0.002, `mismatch ${r.meanMismatch}`);
    assert.deepEqual(r.cuts.pairs.map((p) => [p.ref, p.errorS]), [[2, 0], [4, 0]]);
    assert.ok(r.sheets.length >= 1 && r.sheets.every((s) => /compare-.*-\d\.jpg$/.test(s.key!)));
  });

  it("the first cut 0.2 s late: caught (its error and the pixels around it); asked again, read back", async () => {
    const key = await compareKeyOf(late);
    const { key: k } = await job({ renderId: late, compare: { key, refVideoId: refId, refFrom: 0, refTo: 6, fps: 25 } });
    const r = await read<CompareReport>(k);
    keys.push(k, ...r.sheets.map((s) => s.key!));
    assert.deepEqual(r.cuts.pairs.map((p) => [p.ref, p.errorS]), [[2, 0.2], [4, 0]]);
    assert.ok(r.worst.some((w) => w.t >= 2 && w.t < 2.2 && w.mismatch > 0.5), `worst ${JSON.stringify(r.worst)}`);
    const { compareText } = await import("@rendrr/shared");
    const t = compareText(r, { fidelity: "timing", renderVersion: 1, editVersion: 1, refName: "Reference" });
    console.log(t.split("\n").slice(0, 6).join("\n"));
    assert.match(t, /Cuts seen in the frames: 2\.00s \+0\.20 FAIL, 4\.00s \+0\.00 \(1 of 2 on time\)/);
    const t0 = Date.now();
    assert.deepEqual(await job({ renderId: late, compare: { key, refVideoId: refId, refFrom: 0, refTo: 6, fps: 25 } }), { key: k });
    assert.ok(Date.now() - t0 < 2000, "read back, not made again");
  });

  it("with the reference's cuts as measured: the same cuts as the spec, each timed on both sides alike", async () => {
    // The spec says cuts at 2 s and 4 s, and one at 3 s the frames do not show (the render has none there either).
    const key = `${await compareKeyOf(late)}-seeded`;
    const { key: k } = await job({ renderId: late, compare: { key, refVideoId: refId, refFrom: 0, refTo: 6, fps: 25, refCuts: [2, 3, 4] } });
    const r = await read<CompareReport>(k);
    keys.push(k, ...r.sheets.map((s) => s.key!));
    assert.deepEqual(r.cuts.pairs.map((p) => [p.ref, p.errorS]), [[2, 0.2], [3, null], [4, 0]]);
    assert.deepEqual(r.cuts.extra, []);
  });
});
