// Hard rule: Rendrr's cloud server renders only with the user's yes. With no computer of the user's able to render,
// the AI's render tools render nothing and ask the AI to ask the user (useCloud: true after the yes), and the Rendrr
// card in the chat asks too (Allow cloud). When the user's computer fails renders back to back, renders switch to the
// cloud by themselves and the AI is told to tell the user. Needs a database, Redis and storage (as in .env).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const run = Math.random().toString(36).slice(2, 8);

describe("ask before Rendrr's cloud", { skip: !ready && "needs DATABASE_URL, REDIS_URL and storage" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, APP_TOOLS, MCP_TOOLS, MCP_INSTRUCTIONS, EDITING_SKILL } = await import("@rendrr/shared");
  const { createProject } = await import("../src/services/projects");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { APP_HANDLERS, appProject } = await import("../src/services/claudeApp");
  const core = await import("@rendrr/core");
  const { buildServer } = await import("../src/server");
  let app: Awaited<ReturnType<typeof buildServer>>;
  let userId = "", projectId = "";
  const clerkId = `cloudask_${run}`;
  const A = `devC${run}xxxxxxxx`;
  const c = () => ({ userId, ai: "claude" as const, clerkId });
  const appTool = (name: string, input: Record<string, unknown>) => APP_HANDLERS[name](c(), APP_TOOLS.find((t) => t.name === name)!.input.parse(input));
  const headers = () => ({ "x-internal-secret": process.env.INTERNAL_API_SECRET!, "x-rendrr-clerk-id": clerkId });
  const render = { protocol: 1, ready: true, enabled: true, busy: false, cpus: 8, have: ["libx264", "ass"], ffmpeg: "9.0" };
  const ping = () => app.inject({ method: "POST", url: "/desktop/ping", headers: headers(), payload: { version: "0.2.0", device: "Studio-Mac.local", platform: "mac", deviceId: A, render } });
  const finish = () => prisma.render.updateMany({ where: { userId, status: { in: ["queued", "running"] } }, data: { status: "done", outputKey: `renders/test-${run}/x.mp4` } });
  const latest = () => prisma.render.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: "desc" } });
  const keys = () => [`mac:on:${userId}`, `mac:devices:${userId}`, `mac:choice:${userId}`, `mac:exports:${userId}`, `mac:tasks:${userId}`, `mac:fails:${userId}`, `mac:cloudask:${userId}`, `mac:mode:${userId}`];

  before(async () => {
    app = await buildServer();
    userId = (await prisma.user.create({ data: { clerkId, email: `cloudask-${run}@test.rendrr.dev`, name: "Cloud" } })).id;
    await prisma.folder.create({ data: { userId, name: "Edits", workspace: "Personal" } });
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(20) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const videoId = (await prisma.video.create({ data: { userId, name: `Talk ${run}`, seconds: 20, width: 1280, height: 720, source: "drive", status: "ready", proxyKey: `proxies/${run}.mp4`, analysis } })).id;
    projectId = (await createProject(userId, { videoId, name: `Promo ${run}` })).id;
  });
  after(async () => {
    for (const j of await core.queue("render").getJobs(["waiting", "delayed", "prioritized"])) if (await prisma.render.findFirst({ where: { id: (j.data as { renderId: string }).renderId, userId } })) await j.remove().catch(() => {});
    await core.redis().del(...keys()).catch(() => {});
    await prisma.render.deleteMany({ where: { userId } });
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.folder.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close(); await core.redis().quit().catch(() => {});
  });

  it("the card's Local / Cloud switch: Cloud renders on the cloud without asking (AI and card); Local asks again", async () => {
    await appTool("app_render_mode", { mode: "cloud" });
    assert.equal((await appProject(userId, projectId)).mac?.mode, "cloud", "the card shows Cloud");
    const r = await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true } as never);
    assert.match(r.text, /the user switched the Rendrr card to Cloud/);
    assert.equal((await latest()).target, "cloud");
    await finish();
    const card = await appTool("app_render_preview", { projectId });
    assert.doesNotMatch(card.text, /Nothing rendered/);
    assert.equal((await latest()).target, "cloud");
    await finish();
    await appTool("app_render_mode", { mode: "local" });
    assert.equal((await appProject(userId, projectId)).mac?.mode, "local");
    const back = await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true } as never);
    assert.match(back.text, /Hard rule: Rendrr never renders on its cloud server without the user's yes\./);
    await prisma.render.deleteMany({ where: { userId } });
    await core.redis().del(`mac:cloudask:${userId}`);
  });

  it("no computer: every AI render tool renders nothing and asks; useCloud after the yes renders on the cloud", async () => {
    for (const tool of ["render_preview", "render_samples", "create_storyboard"] as const) {
      const input = tool === "render_samples" ? { projectId, frames: [1] } : tool === "create_storyboard" ? { projectId, panels: [{ text: "Hook" }] } : { projectId, newRequest: true, again: true };
      const r = await TOOL_HANDLERS[tool](c(), input as never);
      assert.match(r.text, /nothing was rendered\. Hard rule: Rendrr never renders on its cloud server without the user's yes\./, tool);
      assert.match(r.text, new RegExp(`call ${tool} again with useCloud: true`), tool);
    }
    assert.equal(await prisma.render.count({ where: { userId } }), 0, "nothing rendered");
    const r = await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true, useCloud: true });
    assert.match(r.text, /^Rendering on Rendrr's cloud server \(the user said yes\)/);
    assert.equal(await prisma.render.count({ where: { userId } }), 1);
    // device "cloud" (the user's pick) counts as the yes too, as before.
    await finish();
    assert.ok(MCP_TOOLS.filter((t) => ["render_preview", "render_final", "render_samples", "create_storyboard"].includes(t.name)).every((t) => "useCloud" in (t.input as { shape: object }).shape), "every render tool takes useCloud");
    assert.match(MCP_INSTRUCTIONS, /HARD RULE/);
    assert.match(EDITING_SKILL, /Cloud only with the user's yes/);
  });

  it("the card's own Render preview with no computer: asks (Allow cloud), and Allow renders it on the cloud", async () => {
    await prisma.render.deleteMany({ where: { userId } });
    const asked = await appTool("app_render_preview", { projectId });
    const view = asked.data as { cloudAsk?: { from: string; why: string } | null };
    assert.equal(view.cloudAsk?.from, "app");
    assert.match(view.cloudAsk!.why, /The Rendrr app isn't open on your computer\./);
    assert.equal(await prisma.render.count({ where: { userId } }), 0, "nothing rendered without the press");
    const allowed = await appTool("app_render_preview", { projectId, useCloud: true });
    assert.match(allowed.text, /^Rendering a preview/);
    assert.equal((await latest()).target, "cloud");
    assert.equal((allowed.data as { cloudAsk?: unknown }).cloudAsk, null);
    await finish();
  });

  it("a computer that renders: no question, it renders there", async () => {
    await ping();
    const r = await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true });
    assert.doesNotMatch(r.text, /nothing was rendered/);
    assert.equal((await latest()).target, A);
    assert.equal((await appProject(userId, projectId)).cloudAsk, null);
    await finish();
  });

  it("the computer fails renders back to back: the next renders switch to the cloud by themselves, and the AI says so", async () => {
    await ping();
    assert.equal(await core.noteMacOutcome(userId, false), 1);
    // One failure: still the computer.
    await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true });
    assert.equal((await latest()).target, A);
    await finish();
    assert.equal(await core.noteMacOutcome(userId, false), 2);
    const r = await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true });
    assert.match(r.text, /^Switching to Rendrr's cloud server: the user's computer \("Studio Mac" \(Mac\)\) could not make the last 2 renders back to back\. Tell the user in one line/);
    assert.equal((await latest()).target, "cloud");
    await finish();
    // The user names the computer: it is tried again; one it makes starts the count again.
    await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true, device: "Studio Mac" });
    assert.equal((await latest()).target, A);
    await finish();
    assert.equal(await core.noteMacOutcome(userId, true), 0);
    assert.equal(await core.macFailStreak(userId), 0);
    await core.redis().del(`mac:choice:${userId}`);
  });

  it("a render the computer could not make, made on the cloud instead: the answer tells the AI to tell the user", async () => {
    await TOOL_HANDLERS.render_preview(c(), { projectId, newRequest: true, again: true });
    const r = await latest();
    await prisma.render.update({ where: { id: r.id }, data: { status: "done", outputKey: `renders/test-${run}/s.mp4`, seconds: 20, made: { on: "cloud", device: null, why: "the Mac went quiet for 60 s" } } });
    const out = await TOOL_HANDLERS.get_render(c(), { renderId: r.id });
    assert.match(out.text, /Switched to Rendrr's cloud server \(US East\): the user's computer could not make this render \(the Mac went quiet for 60 s\)\. Tell the user in one line, in words like: "Switching to the cloud server/);
    // Made on the computer: nothing said.
    await prisma.render.update({ where: { id: r.id }, data: { made: { on: "mac", device: "Studio Mac", why: null } } });
    assert.doesNotMatch((await TOOL_HANDLERS.get_render(c(), { renderId: r.id })).text, /Switched to/);
  });
});
