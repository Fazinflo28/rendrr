// The connector's undo pressed twice goes back two changes. An undo saves a new version; the second undo steps back
// from the version the first one went back to, not from that copy (which brought the undone change back).
// Needs a database, Redis and storage (as in .env).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const run = Math.random().toString(36).slice(2, 8);

describe("undo twice", { skip: !ready && "needs DATABASE_URL, REDIS_URL and storage" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, MCP_TOOLS } = await import("@rendrr/shared");
  const { createProject } = await import("../src/services/projects");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { redis, sealLatestVersion } = await import("@rendrr/core");
  let userId = "", projectId = "";
  const c = () => ({ userId, ai: "claude" as const });
  const tool = (name: string, input: Record<string, unknown>) => TOOL_HANDLERS[name](c(), MCP_TOOLS.find((t) => t.name === name)!.input.parse(input));
  const texts = async () => ((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).timeline as { tracks: { v3: { kind?: string; text?: string }[] } }).tracks.v3.filter((x) => x.kind === "text").map((x) => x.text).sort();
  before(async () => {
    userId = (await prisma.user.create({ data: { clerkId: `undo2_${run}`, email: `undo2-${run}@test.rendrr.dev`, name: "Ana" } })).id;
    await prisma.folder.create({ data: { userId, name: "Client", workspace: "Ana's Workspace" } });
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(20) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const videoId = (await prisma.video.create({ data: { userId, name: `Talk ${run}`, seconds: 20, width: 1920, height: 1080, source: "drive", status: "ready", proxyKey: `proxies/${run}.mp4`, analysis } })).id;
    projectId = (await createProject(userId, { videoId, styleId: null })).id;
  });
  after(async () => {
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await redis().quit().catch(() => {});
  });

  it("two changes, undo, undo: both are gone", async () => {
    const start = await texts();
    await tool("apply_edits", { projectId, edits: [{ op: "add_text", text: "First", start: 2, end: 3, edit: true }] });
    await sealLatestVersion(projectId);
    await tool("apply_edits", { projectId, edits: [{ op: "add_text", text: "Second", start: 5, end: 6, edit: true }] });
    await sealLatestVersion(projectId);
    assert.deepEqual(await texts(), [...start, "First", "Second"].sort());
    await tool("undo", { projectId });
    assert.deepEqual(await texts(), [...start, "First"].sort());
    await tool("undo", { projectId });
    assert.deepEqual(await texts(), start, "the second undo does not bring the second change back");
  });
});
