// Files on the user's computer the AI asks Rendrr to bring in (add_audio / add_footage fromComputer): with no Rendrr
// app able to send files open, the AI is told to use the card's + (never its own settings) and nothing is queued; with
// one open, the file waits for that computer, its web page claims it once, the app's answer comes back to the tool as
// the file's id; "no" from the user, a request still sending, and other users' requests. Needs a database and Redis.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const run = Math.random().toString(36).slice(2, 8);

describe("files from the user's computer, sent by the Rendrr app", { skip: !ready && "needs DATABASE_URL, REDIS_URL and storage" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, MCP_TOOLS } = await import("@rendrr/shared");
  const { createProject } = await import("../src/services/projects");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { redis } = await import("@rendrr/core");
  const { buildServer } = await import("../src/server");
  let app: Awaited<ReturnType<typeof buildServer>>;
  let userId = "", otherId = "", projectId = "";
  const clerkId = `dfiles_${run}`, otherClerk = `dfiles2_${run}`;
  const A = `devF${run}xxxxxxxx`;
  const tool = (name: string, input: Record<string, unknown>) => TOOL_HANDLERS[name]({ userId, ai: "claude" as const }, MCP_TOOLS.find((t) => t.name === name)!.input.parse(input));
  const headers = (who = clerkId) => ({ "x-internal-secret": process.env.INTERNAL_API_SECRET!, "x-rendrr-clerk-id": who });
  const ping = (files: boolean) => app.inject({ method: "POST", url: "/desktop/ping", headers: headers(), payload: { version: "0.1.30", device: "Studio-Mac.local", platform: "mac", deviceId: A, ...(files ? { files: true } : {}) } });
  const waiting = async () => (await app.inject({ method: "GET", url: `/desktop/files?device=${A}`, headers: headers() })).json().tasks as { id: string; path: string; ai: string; project: string | null }[];
  const until = async (fn: () => Promise<boolean>, ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("timed out"); };

  before(async () => {
    app = await buildServer();
    userId = (await prisma.user.create({ data: { clerkId, email: `dfiles-${run}@test.rendrr.dev`, name: "Ana" } })).id;
    otherId = (await prisma.user.create({ data: { clerkId: otherClerk, email: `dfiles2-${run}@test.rendrr.dev`, name: "Other" } })).id;
    await prisma.folder.create({ data: { userId, name: "White Rock Legal", workspace: "Personal" } });
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(20) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const videoId = (await prisma.video.create({ data: { userId, name: `Talk ${run}`, seconds: 20, width: 1280, height: 720, source: "local", status: "ready", proxyKey: `proxies/${run}.mp4`, analysis } })).id;
    projectId = (await createProject(userId, { videoId, name: `V12 ${run}` })).id;
  });
  after(async () => {
    await redis().del(`mac:devices:${userId}`, `mac:on:${userId}`, `dfiles:${userId}`);
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.folder.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
    await app.close();
  });

  it("no Rendrr app that can send files: the card's + instead, never the AI's settings, and nothing queued", async () => {
    const none = await tool("add_audio", { fromComputer: "~/Downloads/V12_enhanced_v2.wav" });
    assert.match(none.text, /^The Rendrr app \(Mac or Windows\) is not open on the user's computer, or is too old to send files/);
    assert.match(none.text, /drop the file on the \+ at the left of the Rendrr card's comment box/);
    assert.match(none.text, /Never ask the user to change their AI's settings/);
    // An app too old to send files (its ping does not say so) is not asked either.
    await ping(false);
    assert.match((await tool("add_audio", { fromComputer: "~/Downloads/V12_enhanced_v2.wav" })).text, /is not open on the user's computer, or is too old/);
    assert.deepEqual(await waiting(), []);
  });

  it("with the app open: the file waits for that computer, is claimed once, and the app's answer comes back as its id", async () => {
    await ping(true);
    const asked = tool("add_audio", { fromComputer: "/Users/ana/Downloads/V12_enhanced_v2.wav", name: "V12 enhanced" });
    await until(async () => (await waiting()).length === 1);
    const [w] = await waiting();
    assert.equal(w.path, "/Users/ana/Downloads/V12_enhanced_v2.wav");
    assert.equal(w.ai, "Claude");
    const claim = await app.inject({ method: "POST", url: `/desktop/files/${w.id}/claim`, headers: headers(), payload: {} });
    const task = claim.json().task as { id: string; path: string; uploadUrl: string };
    assert.equal(task.id, w.id);
    assert.match(task.uploadUrl, /\/footage\/upload\/[\w-]+$/, "the same one-time link an upload uses");
    const again = await app.inject({ method: "POST", url: `/desktop/files/${w.id}/claim`, headers: headers(), payload: {} });
    assert.equal(again.json().task, null, "taken once");
    assert.deepEqual(await waiting(), [], "no longer waiting");
    // Another user cannot report on it.
    const theirs = await app.inject({ method: "POST", url: `/desktop/files/${w.id}/done`, headers: headers(otherClerk), payload: { result: { soundId: "x" } } });
    assert.equal(theirs.statusCode, 404);
    const done = await app.inject({ method: "POST", url: `/desktop/files/${w.id}/done`, headers: headers(), payload: { result: { soundId: "snd_v12", name: "V12 enhanced", status: "ready", seconds: 41.2, text: 'Added audio "V12 enhanced" snd_v12: 41.2s. Use it with apply_edits: set_voice{soundId: "snd_v12"}', extra: "dropped" } } });
    assert.equal(done.statusCode, 200, done.body);
    const out = await asked;
    assert.match(out.text, /^Sent by the Rendrr app on "Studio Mac": Added audio "V12 enhanced" snd_v12: 41\.2s\. Use it with apply_edits: set_voice\{soundId: "snd_v12"\}$/);
    assert.equal((out.data as { soundId: string }).soundId, "snd_v12");
    assert.equal((out.data as Record<string, unknown>).extra, undefined, "only the answer's own fields");
  });

  it("the user says no: the AI is told, with no settings to change", async () => {
    const asked = tool("add_footage", { fromComputer: "/Users/ana/Downloads/logo.png", projectId, as: "element" });
    await until(async () => (await waiting()).length === 1);
    const [w] = await waiting();
    assert.equal(w.project, `V12 ${run}`, "the app's question names the edit");
    await app.inject({ method: "POST", url: `/desktop/files/${w.id}/claim`, headers: headers(), payload: {} });
    await app.inject({ method: "POST", url: `/desktop/files/${w.id}/failed`, headers: headers(), payload: { error: "The user said no." } });
    const out = await asked;
    assert.match(out.text, /^The Rendrr app on "Studio Mac" could not send \/Users\/ana\/Downloads\/logo\.png: The user said no\. Never ask the user to change their AI's settings\.$/);
  });

  it("still sending when the tool stops waiting: fileTaskId waits for it later; another user's id is not found", async () => {
    const { queueFileTask } = await import("../src/services/desktopFiles");
    const t = (await queueFileTask(userId, "/Users/ana/Movies/take2.mov", { projectId, ai: "claude" }))!;
    const later = await tool("add_footage", { fileTaskId: t.id, wait_seconds: 0 });
    assert.match(later.text, /^\/Users\/ana\/Movies\/take2\.mov: waiting for the Rendrr app on "Studio Mac" to take it\. The user may need to click Allow in the Rendrr app\. add_footage \{fileTaskId: "[\w-]+", wait_seconds: 60\} waits for it/);
    await assert.rejects(TOOL_HANDLERS.add_footage({ userId: otherId, ai: "claude" as const }, MCP_TOOLS.find((x) => x.name === "add_footage")!.input.parse({ fileTaskId: t.id, wait_seconds: 0 })), /That file request is gone/);
  });
});
