// match_look in the API: apply_edits with a reference picture in the library; the worker reads frames of the clips and
// of the picture (their preview copies), the look is made into a LUT kept with the user's LUTs and set on the clips as
// set_grade lut at the strength; the answer says what it did. Again on the same clips replaces that LUT. Needs a
// database, Redis, the storage (as in .env) and FFmpeg. Run: pnpm --filter @rendrr/api test
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL;
const run = Math.random().toString(36).slice(2, 8);

describe("match_look: a picture's look as a LUT", { skip: !ready && "needs DATABASE_URL and REDIS_URL" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, parseCube } = await import("@rendrr/shared");
  const { TOOL_HANDLERS } = await import("../src/tools");
  let userId = "", footId = "", picId = "", projectId = "";
  const c = () => ({ userId, ai: "claude" as const, clerkId: `look_${run}` });

  before(async () => {
    userId = (await prisma.user.create({ data: { clerkId: `look_${run}`, email: `look-${run}@test.rendrr.dev`, name: "Look" } })).id;
    await prisma.folder.create({ data: { userId, name: "My edits", workspace: "Look's Workspace" } });
    footId = (await prisma.video.create({ data: { userId, name: `Footage ${run}`, seconds: 10, width: 320, height: 180, source: "local", status: "ready", analysis: { create: { transcriber: "stub", transcript: stubTranscript(10) as never, silences: [], sceneCuts: [], keyFrames: [] } } } })).id;
    picId = (await prisma.video.create({ data: { userId, name: `Reference still ${run}.jpg`, seconds: 60, width: 240, height: 160, source: "local", status: "ready", still: true, analysis: { create: { transcriber: "stub", transcript: [] as never, silences: [], sceneCuts: [], keyFrames: [] } } } })).id;
    const r = await TOOL_HANDLERS.create_project(c(), { videoId: footId, name: "Look test" });
    projectId = (r.data as { projectId: string }).projectId;
  });
  after(async () => {
    await prisma.lut.deleteMany({ where: { userId } });
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.folder.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  it("the worker measures the clips and the picture; the clips get the look's LUT at the strength", async (t) => {
    const { putObject } = await import("@rendrr/core");
    try { await putObject(`luts/${userId}/probe.txt`, "x", "text/plain"); } catch { t.skip("needs the storage in .env (S3_ENDPOINT)"); return; }
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Worker } = await import("bullmq");
    const { newRedis, uploadFile, getText } = await import("@rendrr/core");
    const { QUEUES } = await import("@rendrr/shared");
    const { framesJob } = await import("../../worker/src/jobs/frames");
    const dir = mkdtempSync(join(tmpdir(), "look-api-"));
    // The footage: neutral greys with some colour; the reference: the same kind of picture, warm and faded.
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=10,format=gbrp,geq=r='40+X*0.5':g='40+Y*0.9':b='60+X*0.4'", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "foot.mp4")]);
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=black:s=240x160:r=30:d=2,format=gbrp,geq=r='110+X*0.5':g='80+Y*0.6':b='50+X*0.2'", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "pic.mp4")]);
    await uploadFile(`proxies/${userId}/${footId}.mp4`, join(dir, "foot.mp4"), "video/mp4");
    await uploadFile(`proxies/${userId}/${picId}.mp4`, join(dir, "pic.mp4"), "video/mp4");
    await prisma.video.update({ where: { id: footId }, data: { proxyKey: `proxies/${userId}/${footId}.mp4` } });
    await prisma.video.update({ where: { id: picId }, data: { proxyKey: `proxies/${userId}/${picId}.mp4` } });
    const conn = newRedis();
    const worker = new Worker(QUEUES.frames.name, async (job) => framesJob({ job, dir, signal: new AbortController().signal, isLastAttempt: true } as never), { connection: conn });
    try {
      const r = await TOOL_HANDLERS.apply_edits(c(), { projectId, edits: [{ op: "match_look", videoId: picId, strength: 0.7 }] });
      assert.match(r.text, /Look of "Reference still .*" matched onto 1 clip as LUT "Look of Reference still .* · Look test · \w{4}" \(\w+\) at 70%: brightness \(median\)/);
      assert.match(r.text, /LUT "Look of Reference still[^"]*" 70%/);
      const luts = await prisma.lut.findMany({ where: { userId } });
      assert.equal(luts.length, 1);
      const lut = parseCube(await getText(luts[0].key));
      assert.equal(lut.size, 33);
      // Warmer: a mid grey comes out with more red than blue.
      const i = (16 + 16 * 33 + 16 * 33 * 33) * 3;
      assert.ok(lut.data[i] > lut.data[i + 2] + 0.02, `warmer (${lut.data[i]} ${lut.data[i + 2]})`);
      const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
      const g = (p.timeline as { tracks: { v1: { grade?: { lut?: { id: string; amount?: number } } }[] } }).tracks.v1[0].grade;
      assert.deepEqual(g?.lut, { id: luts[0].id, amount: 0.7 });
      // The same picture on the same clips again: that LUT is replaced, not a new one.
      await TOOL_HANDLERS.apply_edits(c(), { projectId, edits: [{ op: "match_look", all: true, videoId: picId }] });
      assert.equal(await prisma.lut.count({ where: { userId } }), 1);
      // A picture that is not in the library: refused, with the reason, nothing changed.
      await assert.rejects(async () => TOOL_HANDLERS.apply_edits(c(), { projectId, edits: [{ op: "match_look", videoId: "nope" }] }), /not in your library/);
    } finally {
      await worker.close();
      conn.disconnect();
      await (await import("../src/services/color")).closeColorEvents();
      await (await import("../src/services/lookMatch")).closeLookEvents();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
