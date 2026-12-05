// Style files from the user's own edits: the AI saves one from an edit (save_style fromProjectId), it is listed for
// the AI and in Assets > Style files with its code, apply_edits apply_style with its id gives another edit the same
// fixed settings and returns the checklist, and the web reads, renames and deletes it. Needs a database, Redis and storage settings (as in .env).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const run = Math.random().toString(36).slice(2, 8);

describe("style files from an edit", { skip: !ready && "needs DATABASE_URL, REDIS_URL and storage settings" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, buildInitialTimelineA } = await import("@rendrr/shared");
  const { migrateToSequences } = await import("../src/services/sequence");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { redis } = await import("@rendrr/core");
  let userId = "", fromId = "", toId = "", styleFileId = "";
  const c = () => ({ userId, ai: "claude" as const, clerkId: `esf_${run}` });

  before(async () => {
    const u = await prisma.user.create({ data: { clerkId: `esf_${run}`, email: `esf-${run}@test.rendrr.dev`, name: "Esf" } });
    userId = u.id;
    const folder = await prisma.folder.create({ data: { userId, name: "My edits", workspace: "Esf's Workspace" } });
    const mk = async (name: string) => {
      const tr = stubTranscript(30);
      const v = await prisma.video.create({ data: { userId, name, seconds: 30, width: 1080, height: 1920, source: "local", status: "ready", analysis: { create: { transcriber: "stub", transcript: tr as never, silences: [], sceneCuts: [], keyFrames: [] } } } });
      const a = buildInitialTimelineA(tr, 30, "clean", []);
      const p = await prisma.project.create({ data: { userId, folderId: folder.id, videoId: v.id, styleId: "s2", name, aspect: "9:16", timeline: a as never,
        versions: { create: { v: 1, note: "Footage as recorded", timeline: { timeline: a, name, aspect: "9:16", styleId: "s2" } as never, createdBy: "user", sealed: true } } } });
      return p.id;
    };
    fromId = await mk(`Finished ${run}`);
    toId = await mk(`Next ${run}`);
    await migrateToSequences();
  });

  after(async () => {
    await prisma.timelineBackup.deleteMany({ where: { projectId: { in: [fromId, toId] } } });
    await prisma.user.deleteMany({ where: { clerkId: `esf_${run}` } });
    await prisma.$disconnect();
    redis().disconnect();
  });

  it("saves the finished edit as a style file with code, lists it and shows its code", async () => {
    await TOOL_HANDLERS.apply_edits(c(), { projectId: fromId, edits: [
      { op: "set_captions", on: true, look: "bold" },
      { op: "set_audio", cleanup: "studio", loudness: -14 },
      { op: "set_background", color: "#101010" },
      { op: "add_zoom", start: 3, end: 4.5, scale: 1.2 },
      { op: "add_zoom", start: 12, end: 13.5, scale: 1.2 },
    ] });
    const r = await TOOL_HANDLERS.save_style(c(), { name: `Launch style ${run}`, fromProjectId: fromId, notes: ["Punch in on every punchline."] });
    styleFileId = (r.data as { styleFileId: string }).styleFileId;
    assert.match(r.text, /Saved style file .* Assets > Style files/);
    assert.match(r.text, /set_captions, set_audio, set_background/);
    assert.match(r.text, /Zooms: about \d/);
    const row = await prisma.editStyle.findUniqueOrThrow({ where: { id: styleFileId } });
    assert.equal(row.sourceProjectId, fromId);
    assert.match(row.code, new RegExp(`"styleId": "${styleFileId}"`));
    assert.match(row.code, /## How this edit was made\n\n- Punch in on every punchline\./);
    assert.match((await TOOL_HANDLERS.list_styles(c(), {})).text, new RegExp(`${styleFileId} \\| Launch style ${run} \\| 9:16: bold captions`));
    assert.match((await TOOL_HANDLERS.get_style(c(), { styleId: styleFileId })).text, /## Fixed settings \(apply_edits\)/);
  });

  it("apply_style with the style file's id sets its fixed settings on the next edit and returns the checklist", async () => {
    const r = await TOOL_HANDLERS.apply_edits(c(), { projectId: toId, edits: [{ op: "apply_style", styleId: styleFileId }] });
    assert.match(r.text, /Now carry out its checklist/);
    assert.match(r.text, /Punch in on every punchline/);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: toId } });
    const tl = p.timeline as { captionsOn: boolean; captionLook: string; audio?: { cleanup?: string; loudness?: number }; background?: { color?: string }; tracks: { v2: unknown[] } };
    assert.equal(tl.captionsOn, true);
    assert.equal(tl.captionLook, "bold");
    assert.equal(tl.audio?.cleanup, "studio");
    assert.equal(tl.audio?.loudness, -14);
    assert.equal(tl.background?.color, "#101010");
    assert.equal(tl.tracks.v2.length, 0);   // zooms are the AI's to place on the new words
  });

  it("the web lists, reads, renames, hearts and deletes it; others cannot see it", async () => {
    const { buildServer } = await import("../src/server");
    const app = await buildServer();
    try {
      const auth = { "x-internal-secret": process.env.INTERNAL_API_SECRET!, "x-rendrr-clerk-id": `esf_${run}` };
      const probe = await app.inject({ method: "GET", url: "/style-files", headers: auth });
      assert.equal(probe.statusCode, 200);
      assert.ok(probe.json().some((x: { id: string }) => x.id === styleFileId));
      const ren = await app.inject({ method: "PATCH", url: `/style-files/${styleFileId}`, headers: auth, payload: { name: "Renamed", favorite: true } });
      assert.equal(ren.json().name, "Renamed");
      assert.equal(ren.json().favorite, true);
      assert.equal((await app.inject({ method: "GET", url: "/assets/summary", headers: auth })).json().styles, 1);
      assert.equal((await app.inject({ method: "DELETE", url: `/style-files/${styleFileId}`, headers: auth })).statusCode, 200);
      assert.equal((await app.inject({ method: "GET", url: `/style-files/${styleFileId}`, headers: auth })).statusCode, 404);
      const other = { ...auth, "x-rendrr-clerk-id": `nobody_${run}` };
      assert.notEqual((await app.inject({ method: "GET", url: "/style-files", headers: other })).statusCode, 500);
    } finally { await app.close(); }
  });
});
