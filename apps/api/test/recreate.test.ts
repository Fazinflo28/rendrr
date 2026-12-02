// Recreate a reference end to end (Rendrr's port of reanimate), the AI's side: get_style spec true gives the reference's
// spec row by row; compare_to_reference checks the edit's plan against it (nothing rendered: each row with its error),
// then reads the preview's frame comparison the worker saved (its text and sheets); check_edit says in one line how the
// edit stands against the reference set_reference attached; get_filmstrip reads back the sheets the worker saved.
// Needs a database, Redis and storage (as in .env). Run: pnpm --filter @rendrr/api test
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL && !!process.env.S3_BUCKET;
const run = Math.random().toString(36).slice(2, 8);

describe("recreate a reference: the spec, the check, the frames", { skip: !ready && "needs DATABASE_URL, REDIS_URL and storage" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { stubTranscript, MCP_TOOLS, buildStyleFile, filmstripKey, compareKey, PREFIX } = await import("@rendrr/shared");
  const { createProject } = await import("../src/services/projects");
  const { TOOL_HANDLERS } = await import("../src/tools");
  const { putObject, deleteObjects, redis } = await import("@rendrr/core");

  let userId = "", refId = "", projectId = "", styleId = "", renderId = "";
  const keys: string[] = [];
  const tool = (name: string, input: Record<string, unknown>) => TOOL_HANDLERS[name]({ userId, ai: "claude" }, MCP_TOOLS.find((t) => t.name === name)!.input.parse(input));
  before(async () => {
    userId = (await prisma.user.create({ data: { clerkId: `rec_${run}`, email: `rec-${run}@test.rendrr.dev`, name: "Ana" } })).id;
    await prisma.folder.create({ data: { userId, name: "Client A", workspace: "Ana's Workspace" } });
    // The reference: 30 s, cuts at 10 s and 20 s (a flash), a text at 5-7 s, measured into a style file.
    refId = (await prisma.video.create({ data: { userId, name: `Ref ${run}`, kind: "reference", seconds: 30, width: 1080, height: 1920, fps: 30, source: "drive", status: "ready", proxyKey: `proxies/${run}-ref.mp4` } })).id;
    const t = (o: object) => ({ start: 0, end: 1, box: [0.1, 0.15, 0.4, 0.04], height: 0.08, color: "#FFFFFF", highlight: null, stroke: null, boxColor: null, weight: 0.2, words: 2, changes: [], in: { kind: "cut", ms: 0 }, out: { kind: "cut", ms: 0 }, ...o });
    const data = buildStyleFile({ video: { id: refId, name: `Ref ${run}`, seconds: 30, width: 1080, height: 1920 }, cuts: [10, 20], words: [],
      measure: { v: 1, size: [360, 640], texts: [t({ start: 5, end: 7, in: { kind: "pop", ms: 150 }, out: { kind: "pop", ms: 250 } })] as never, transitions: [[10, "cut", 0], [20, "flash", 400]], grade: [], sound: null } });
    styleId = (await prisma.styleFile.create({ data: { userId, videoId: refId, name: "Ref style", status: "ready", progress: 100, data: data as never } })).id;
    // The edit: other footage, cut at 10 s and 21 s (one second late), no text yet.
    const analysis = { create: { transcriber: "stub", transcript: stubTranscript(40) as never, silences: [] as never, sceneCuts: [], keyFrames: [] } };
    const video = await prisma.video.create({ data: { userId, name: `Mine ${run}`, seconds: 40, width: 1080, height: 1920, fps: 30, source: "drive", status: "ready", proxyKey: `proxies/${run}.mp4`, analysis } });
    projectId = (await createProject(userId, { videoId: video.id, name: `Recreate ${run}` })).id;
    await tool("apply_edits", { projectId, edits: [{ op: "set_captions", on: false }, { op: "set_clips", track: "v1", clips: [{ start: 0, end: 10 }, { start: 12, end: 23 }, { start: 25, end: 34 }] }] });
    renderId = (await prisma.render.create({ data: { projectId, userId, kind: "preview", version: 1, status: "done", outputKey: `previews/${userId}/${projectId}/${run}.mp4`, seconds: 30, quality: "540p", steps: [] } })).id;
  });
  after(async () => {
    await deleteObjects(keys).catch(() => {});
    await prisma.project.deleteMany({ where: { userId } });
    await prisma.video.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await redis().quit().catch(() => {});
  });

  it("get_style spec true: the reference's rows, each a check", async () => {
    const out = await tool("get_style", { styleId, spec: true });
    console.log(out.text.split("\n").slice(0, 6).join("\n"));
    assert.match(out.text, /^RECREATE SPEC of "Ref \w+" \(30s, 9:16\) from style file/);
    assert.match(out.text, /^C2 \| 20\.00 \| – \| cut with a flash \(400 ms\)/m);
    assert.match(out.text, /^T1 \| 5\.00 \| 7\.00 \| text at the top-left/m);
    // Without spec: the style file's habits, as before.
    assert.match((await tool("get_style", { styleId })).text, /^STYLE FILE /);
  });

  it("compare_to_reference: the plan row by row (a cut a second late, the flash and the text missing), then no preview's frames yet", async () => {
    const out = await tool("compare_to_reference", { projectId, referenceId: refId, frames: false });
    console.log(out.text);
    assert.match(out.text, /^CHECK AGAINST "Ref \w+" \(timing-faithful; reference 0-30s; these rows are read from the edit's plan, not from a render\)\./);
    assert.match(out.text, /^C1 cut 10\.00 \| cut 10\.00 \| \+0\.00 \| PASS$/m);
    assert.match(out.text, /^C2 cut 20\.00 flash \| – \|  \| MISSING/m);
    assert.match(out.text, /^– \| cut 21\.00 \|  \| EXTRA/m);
    assert.match(out.text, /^T1 text 5\.00-7\.00 \| – \|  \| MISSING: nothing in the edit within 0\.5 s → add_text start 5\.00 end 7\.00, anim pop/m);
    // A style file id works as the reference too.
    assert.match((await tool("compare_to_reference", { projectId, referenceId: styleId, frames: false })).text, /^CHECK AGAINST/);
  });

  it("the cut moved and the text and flash added: it passes", async () => {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const ids = (p.timeline as { tracks: { v1: { id: string }[] } }).tracks.v1.map((c) => c.id);
    await tool("apply_edits", { projectId, edits: [
      { op: "trim_clip", track: "v1", clipId: ids[1], start: 12, end: 22 },
      { op: "trim_clip", track: "v1", clipId: ids[2], start: 25, end: 35 },
      { op: "set_transition", clipId: ids[2], type: "flash", duration: 0.4 },
      { op: "add_text", text: "Claim", start: 5, end: 7, anim: "pop", edit: true },
    ] });
    const out = await tool("compare_to_reference", { projectId, referenceId: refId, frames: false });
    assert.match(out.text, /^Result: 3 pass, 0 fail, 0 missing, 0 extra: the edit matches the spec\.$/m);
  });

  it("the preview's frames: the comparison the worker saved, read back with its sheets", async () => {
    const r = await prisma.render.findUniqueOrThrow({ where: { id: renderId } });
    const key = compareKey(r.outputKey!, refId, { refFrom: 0, refTo: 30, fps: 25 });
    const report = { fps: 25, size: [128, 228], refFrom: 0, refTo: 30, offset: 0, offsetS: 0, align: "activity", pixelThreshold: 0.15, frames: 750, compared: 750, warnings: [],
      meanMismatch: 0.61, maxMismatch: 0.97, worst: [{ t: 20, mismatch: 0.97 }], atRest: 0.6,
      motion: { reference: { first: 1, last: 749, peak: 250, durationS: 29.96 }, render: { first: 1, last: 749, peak: 250, durationS: 29.96 }, timingError: { startS: 0, endS: 0, peakS: 0, durationS: 0 } },
      cuts: { pairs: [{ ref: 10, render: 10, errorS: 0 }, { ref: 20, render: 20.04, errorS: 0.04 }], extra: [] },
      activity: { reference: Array(750).fill(0.01), render: Array(750).fill(0.01) }, perFrame: Array(750).fill(0.6),
      sheets: [{ file: "compare-1.jpg", key: `${key}-1.jpg`, times: [0, 1] }] };
    await putObject(`${key}.json`, JSON.stringify(report), "application/json");
    await putObject(`${key}-1.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg");
    keys.push(`${key}.json`, `${key}-1.jpg`);
    const out = await tool("compare_to_reference", { projectId, referenceId: refId });
    assert.match(out.text, /^FRAMES: preview v1 against "Ref \w+" 0-30s, 750 of 750 frames at 25 fps \(128x228\)\. The edit is v2 now: this compares the preview of v1\.$/m);
    assert.match(out.text, /^Cuts seen in the frames: 10\.00s \+0\.00, 20\.00s \+0\.04 \(2 of 2 on time\)\.$/m);
    assert.equal(out.images?.length, 1);
  });

  it("check_edit: one line on how the edit stands against the reference set_reference attached", async () => {
    await prisma.project.update({ where: { id: projectId }, data: { reference: { kind: "video", id: refId, name: `Ref ${run}` } } });
    const out = await tool("check_edit", { projectId });
    assert.match(out.text, /\nREFERENCE "Ref \w+" \(moment by moment\): the edit matches its spec\. compare_to_reference shows each row and checks the preview's frames\./);
    // compare_to_reference with no referenceId uses it.
    assert.match((await tool("compare_to_reference", { projectId, frames: false })).text, /^CHECK AGAINST "Ref \w+"/);
  });

  it("get_filmstrip: the sheets the worker saved, read back with their times", async () => {
    const opts = { from: 0, to: 30, fps: 1.6, cols: 4, rows: 3, tile: 240 };
    const key = filmstripKey(`${PREFIX.frames}${userId}/${refId}/`, opts);
    const sheets = [0, 1, 2, 3].map((k) => ({ file: `sheet-${k + 1}.jpg`, key: `${key}-${k + 1}.jpg`, times: Array.from({ length: 12 }, (_, j) => Math.round(((k * 12 + j) / 1.6) * 1000) / 1000) }));
    await putObject(`${key}.json`, JSON.stringify({ ...opts, tile: [240, 427], frames: 48, sheets }), "application/json");
    keys.push(`${key}.json`);
    const out = await tool("get_filmstrip", { videoId: refId });
    console.log(out.text.split("\n").slice(0, 3).join("\n"));
    assert.match(out.text, /^FILMSTRIP of the reference "Ref \w+", 0-30s at 1\.6 fps: 48 frames on 4 sheets of 4 x 3/);
    assert.match(out.text, /^Sheet 2: 7\.50-14\.38s$/m);
    assert.equal(out.images?.length, 4);
  });
});
