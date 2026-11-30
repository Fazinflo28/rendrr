// A reference from a YouTube, TikTok or Instagram link: add_footage url downloads it on the worker (yt-dlp; a stand-in
// script here, so no site is reached) and keeps it as a private reference only, in the library and the edit's Media
// panel, ready for analyze_reference. The same link again is the same reference. A site's refusal and a video that is
// too long become plain messages on the video. It is never footage for an edit, and it is deleted for good after
// LINK_KEEP_DAYS. Needs a database, Redis, storage and FFmpeg (as in .env).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
delete process.env.ASSEMBLYAI_API_KEY;
process.env.YTDLP_BIN = fileURLToPath(new URL("./fixtures/fake-ytdlp.mjs", import.meta.url));
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const ff = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const run = Math.random().toString(36).slice(2, 8);

describe("a reference from a YouTube, TikTok or Instagram link", { skip: (!ready || !ff) && "needs a database, Redis, storage and FFmpeg" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { MCP_TOOLS, QUEUES, LINK_KEEP_DAYS, stubTranscript } = await import("@rendrr/shared");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { createProject } = await import("../src/services/projects");
  const { deletePrefix, headObject, newRedis, redis } = await import("@rendrr/core");
  const { Worker } = await import("bullmq");
  const { proxyJob } = await import("../../worker/src/jobs/proxy");
  const { analyzeJob } = await import("../../worker/src/jobs/analyze");
  const { linkJob } = await import("../../worker/src/jobs/link");
  const { purgeLinkReferences } = await import("../../worker/src/jobs/maintenance");

  let userId = "", projectId = "";
  const workers: InstanceType<typeof Worker>[] = [];
  const dir = mkdtempSync(join(tmpdir(), "link-ref-"));
  const tool = (name: string, input: Record<string, unknown>) => TOOL_HANDLERS[name]({ userId, ai: "claude" as const }, MCP_TOOLS.find((t) => t.name === name)!.input.parse(input));
  const ctx = (job: unknown) => ({ job, dir: mkdtempSync(join(dir, "job-")), signal: new AbortController().signal, isLastAttempt: true }) as never;

  before(async () => {
    process.env.FAKE_CLIP = join(dir, "ad.mp4");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=3", "-f", "lavfi", "-i", "sine=f=330:d=3", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", process.env.FAKE_CLIP]);
    userId = (await prisma.user.create({ data: { clerkId: `lnk_${run}`, email: `lnk-${run}@test.rendrr.dev`, name: "Ana" } })).id;
    await prisma.folder.create({ data: { userId, name: "Edits", workspace: "Ana's Workspace" } });
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(20) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const videoId = (await prisma.video.create({ data: { userId, name: `Talk ${run}`, seconds: 20, width: 1920, height: 1080, source: "local", status: "ready", proxyKey: `proxies/${run}.mp4`, analysis } })).id;
    projectId = (await createProject(userId, { videoId, name: `Promo ${run}` })).id;
    workers.push(new Worker(QUEUES.proxy.name, async (job) => proxyJob(ctx(job)), { connection: newRedis() as never }));
    workers.push(new Worker(QUEUES.analyze.name, async (job) => analyzeJob(ctx(job)), { connection: newRedis() as never }));
    workers.push(new Worker(QUEUES.test.name, async (job) => linkJob(ctx(job)).catch((e) => ({ failed: (e as Error).message })), { connection: newRedis() as never }));
  });
  after(async () => {
    for (const w of workers) await w.close();
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    for (const p of ["uploads/", "proxies/", "audio/", "frames/"]) await deletePrefix(`${p}${userId}/`).catch(() => {});
    await redis().quit().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });

  let refId = "";
  it("downloads it on the server and keeps it as a private reference in the library and the edit's Media panel", async () => {
    const out = await tool("add_footage", { url: "https://www.youtube.com/watch?v=abcDEF12345&si=track", projectId });
    const id = (out.data as { videoId: string }).videoId;
    const v0 = await prisma.video.findUniqueOrThrow({ where: { id } });
    assert.equal(v0.kind, "reference");
    assert.equal(v0.linkUrl, "https://www.youtube.com/watch?v=abcDEF12345");
    const days = (v0.linkExpiresAt!.getTime() - Date.now()) / 86_400_000;
    assert.ok(days > LINK_KEEP_DAYS - 0.01 && days <= LINK_KEEP_DAYS, String(days));
    const waited = await tool("add_footage", { videoId: id, wait_seconds: 90 });
    assert.match(waited.text, /^In the library: the reference "My Ad Reference" \w+ 360x640, 3\.\d+ s, ready\. analyze_reference \{videoId: "\w+"\} measures it/, waited.text);
    assert.match(waited.text, /From a link: a private reference only \(not footage for the edit\), up to 15 minutes; deleted for good on \d{4}-\d\d-\d\d\./);
    const v = await prisma.video.findUniqueOrThrow({ where: { id } });
    assert.equal(v.status, "ready");
    assert.equal(v.source, "upload");
    assert.match(v.sourceKey!, new RegExp(`^uploads/${userId}/${id}/source\\.mp4$`));
    assert.ok(await headObject(v.sourceKey!));
    const media = ((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).timeline as { media?: string[] }).media ?? [];
    assert.ok(media.includes(id));
    refId = id;
  });

  it("the same link again (another share form) is the same reference, not a second download", async () => {
    const out = await tool("add_footage", { url: "https://m.youtube.com/watch?v=abcDEF12345&t=3s".replace("&t=3s", "") });
    assert.equal((out.data as { videoId: string }).videoId, refId);
    assert.equal(await prisma.video.count({ where: { userId, linkUrl: { not: null } } }), 1);
  });

  it("is never footage: apply_edits refuses it and refuses a social link as b-roll", async () => {
    await assert.rejects(tool("apply_edits", { projectId, edits: [{ op: "add_broll", videoId: refId, start: 1, end: 2, edit: true }] }), /references only/);
    await assert.rejects(tool("apply_edits", { projectId, edits: [{ op: "add_broll", videoId: "https://www.tiktok.com/@a/video/123456789", start: 1, end: 2, edit: true }] }), /references only/);
    assert.equal(await prisma.video.count({ where: { userId, linkUrl: { contains: "tiktok" } } }), 0);
  });

  it("a site that blocks the server and a video that is too long say so on the video, plainly", async () => {
    const bot = await tool("add_footage", { url: "https://youtu.be/BOTCHECKx01", wait_seconds: 30 });
    assert.match(bot.text, /Rendrr could not use the video "YouTube reference" \(\w+\): YouTube blocked Rendrr's server from downloading this video .* Download it yourself and add it to Rendrr as a reference/, bot.text);
    const long = await tool("add_footage", { url: "https://www.instagram.com/reel/LONGVIDEO1/", name: "Long one", wait_seconds: 30 });
    assert.match(long.text, /Rendrr could not use the video "Long one" \(\w+\): That Instagram video is 60 minutes long; a reference from a link can be up to 15 minutes/, long.text);
  });

  it("is deleted for good, with its files, after LINK_KEEP_DAYS", async () => {
    const v = await prisma.video.findUniqueOrThrow({ where: { id: refId } });
    assert.equal(await purgeLinkReferences(new Date()), 0);
    const n = await purgeLinkReferences(new Date(Date.now() + (LINK_KEEP_DAYS + 1) * 86_400_000));
    assert.ok(n >= 1);
    assert.equal(await prisma.video.findUnique({ where: { id: refId } }), null);
    assert.equal(await headObject(v.sourceKey!).catch(() => null), null);
  });
});
