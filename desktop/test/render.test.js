// Renders on this Mac (render.js), against a stand-in Rendrr: a task is refused when it names anything outside its own
// folder; a real one fetches its footage (once: the second render takes it from the cache), its captions and fonts,
// runs FFmpeg, uploads the result where it is told, keeps a final in "Downloads" and says it is done; Rendrr saying
// stop stops it without a word more; a run that fails is reported. RENDRR_FFMPEG: the FFmpeg to test (the app's own on
// the Mac build), else the one on the PATH.
"use strict";
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { checkTask, probeFfmpeg, runTask, stopOnRendrr, lightArgs, keepCopy } = require("../render");

const FFMPEG = process.env.RENDRR_FFMPEG || "ffmpeg";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rendrr-render-test-"));
const fontDir = path.join(__dirname, "..", "..", "apps", "web", "public", "fonts");
const font = fs.existsSync(fontDir) ? fs.readdirSync(fontDir).find((f) => f.endsWith(".ttf")) : null;
let server, base = "";
const got = { puts: {}, reports: [], gets: {} };
let stopAfter = null; // stop the task at its first render report

before(async () => {
  // A 3 s clip with sound, as storage would hold a preview copy.
  execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(tmp, "clip.mp4")]);
  server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    // An original in "Google Drive": needs a fresh sign-in (the task's own has run out; Rendrr gives a fresh one).
    if (req.method === "GET" && u.pathname.startsWith("/drive/")) {
      got.gets[u.pathname] = (got.gets[u.pathname] || 0) + 1;
      if (req.headers.authorization !== "Bearer fresh") { res.statusCode = 401; return res.end(); }
      return fs.createReadStream(path.join(tmp, path.basename(u.pathname))).pipe(res);
    }
    if (req.method === "GET" && u.pathname.startsWith("/files/")) {
      const f = u.pathname === "/files/font.ttf" ? path.join(fontDir, font) : path.join(tmp, path.basename(u.pathname));
      got.gets[u.pathname] = (got.gets[u.pathname] || 0) + 1;
      return fs.createReadStream(f).pipe(res);
    }
    if (req.method === "PUT" && u.pathname.startsWith("/up/")) {
      const chunks = []; req.on("data", (c) => chunks.push(c));
      req.on("end", () => { got.puts[u.pathname] = { body: Buffer.concat(chunks), type: req.headers["content-type"], length: Number(req.headers["content-length"]) }; res.setHeader("etag", `"e${u.pathname.split("/").pop()}"`); res.end(); });
      return;
    }
    if (req.method === "POST" && u.pathname.startsWith("/desktop/tasks/")) {
      let b = ""; req.on("data", (c) => (b += c));
      req.on("end", () => {
        const what = u.pathname.split("/").pop(), body = JSON.parse(b || "{}");
        got.reports.push({ what, body, token: req.headers["x-rendrr-task-token"] });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(what === "progress" ? { stop: stopAfter && body.phase === "render" ? stopAfter : null } : what === "parts" ? { uploadId: "up1", partBytes: 100000, urls: Array.from({ length: Math.ceil(body.size / 100000) }, (_, k) => `${base}/up/part/${k + 1}`) } : what === "link" ? { url: `${base}/drive/${body.name === "source" ? "clip.mp4" : "none"}`, headers: { authorization: "Bearer fresh" } } : { ok: true }));
      });
      return;
    }
    res.statusCode = 404; res.end();
  }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const size = (f) => fs.statSync(path.join(tmp, f)).size;
const ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: 320\nPlayResY: 180\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, BackColour, Bold, Alignment\nStyle: Default,Inter,24,&H00FFFFFF,&H00000000,1,2\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:00.00,0:00:03.00,Default,Made on this Mac\n`;
const task = (over = {}) => ({
  v: 1, id: "11111111-2222-3333-4444-555555555555", token: "tok", api: base, renderId: "r1", kind: "final", label: "Final v1 of Test",
  inputs: [
    { name: "source", url: `${base}/files/clip.mp4`, size: size("clip.mp4"), cache: "proxies/u/v.mp4#etag1" },
    { name: "captions.ass", data: Buffer.from(ass).toString("base64") },
  ],
  fonts: font ? [{ name: font, url: `${base}/files/font.ttf`, size: fs.statSync(path.join(fontDir, font)).size }] : [],
  commands: [{
    args: ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-i", "source", "-filter_complex_script", "__FILTER_SCRIPT__", "-map", "[vout]", "-map", "0:a", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "3", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", "out.mp4"],
    graph: `[0:v]scale=320:180,ass=filename='captions.ass'${font ? ":fontsdir='fonts'" : ""}[vout]`, seconds: 3,
  }],
  outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/r1.mp4`, type: "video/mp4", save: "Test final v1.mp4" }],
  stallSec: 60,
  ...over,
});
const opts = () => ({ ffmpeg: FFMPEG, cacheDir: path.join(tmp, "cache"), workDir: tmp, saveDir: fs.mkdtempSync(path.join(tmp, "downloads-")), allowHttp: true });

test("a task naming anything outside its own folder (a Mac's or a Windows PC's), a protocol, or a plain-http link is refused", () => {
  assert.doesNotThrow(() => checkTask(task(), { allowHttp: true }));
  assert.throws(() => checkTask(task()), /not a Rendrr render task|bad link/, "http only in tests");
  const withArg = (a) => task({ commands: [{ args: ["-i", a, "out.mp4"] }] });
  for (const a of ["/etc/passwd", "~/x", "../x", "a/../../b", "concat:a|b", "http://evil/x", "file:x", "C:\\Windows\\x", "\\\\server\\share\\x", "a\\..\\..\\b"]) assert.throws(() => checkTask(withArg(a), { allowHttp: true }), /path|protocol/, a);
  for (const g of ["movie=/etc/passwd[v]", "ass=filename='/Users/x/a.ass'", "amovie=http://x/y", "lut3d=file=../x", "movie=C\\:/Windows/x[v]", "lut3d=file='D:\\\\looks\\\\a.cube'", "movie=\\\\\\\\server\\\\x[v]"]) assert.throws(() => checkTask(task({ commands: [{ args: ["-i", "source", "out.mp4"], graph: g }] }), { allowHttp: true }), /graph/, g);
  assert.throws(() => checkTask(task({ inputs: [{ name: "../x", data: "" }] }), { allowHttp: true }), /input name/);
  assert.throws(() => checkTask(task({ inputs: [{ name: "fonts/x.ttf", data: "" }] }), { allowHttp: true }), /input name/);
  assert.throws(() => checkTask(task({ outputs: [{ name: "out.mp4", url: `${base}/up/x`, type: "video/mp4", save: "../../evil" }] }), { allowHttp: true }), /file name/);
  // Security audit (28 Nov): tricks that got past the checks before. Reading any file (subfile with commas, escaped
  // slashes, a path after a separator), writing any file (tee, segments), a playlist or a concat list naming files
  // outside, an output on top of an input, and an original on this computer named anywhere but after -i.
  for (const a of ["subfile,,start,0,end,0,,:/Users/x/.ssh/id_rsa", "[f=data]/Users/x/Library/LaunchAgents/x.plist", "drawtext=textfile=/etc/passwd", "movie=\\/etc\\/passwd", "x=C:/Windows/x"]) assert.throws(() => checkTask(withArg(a), { allowHttp: true }), /path|protocol/, a);
  for (const f of ["tee", "hls", "segment", "data"]) assert.throws(() => checkTask(task({ commands: [{ args: ["-i", "source", "-f", f, "out.mp4"] }] }), { allowHttp: true }), /format/, f);
  for (const g of ["drawtext=textfile=\\/etc\\/passwd", "movie=filename=x:subfile,,start,0,end,0,,:/etc/passwd"]) assert.throws(() => checkTask(task({ commands: [{ args: ["-i", "source", "out.mp4"], graph: g }] }), { allowHttp: true }), /graph/, g);
  const listOf = (text) => task({ inputs: [{ name: "source", url: `${base}/files/clip.mp4`, size: 1 }, { name: "list.txt", data: Buffer.from(text).toString("base64") }] });
  for (const l of ["file '/etc/passwd'\n", "file 'a/../../x'\n", "#EXTM3U\n#EXTINF:1,\n/etc/passwd\n", "ffconcat version 1.0\nfile 'file:/etc/hosts'\n"]) assert.throws(() => checkTask(listOf(l), { allowHttp: true }), /playlist|outside/, l);
  assert.doesNotThrow(() => checkTask(listOf("file 'piece-0.mov'\nfile 'pieces/piece-1.mov'\n"), { allowHttp: true }));
  assert.throws(() => checkTask(task({ outputs: [{ name: "source", url: `${base}/up/x`, type: "video/mp4" }] }), { allowHttp: true }), /overwrite/);
  assert.throws(() => checkTask(task({ inputs: [{ name: "clip.mp4", local: { videoId: "v1", size: 10 } }], commands: [{ args: ["-i", "x", "-y", "clip.mp4"] }] }), { allowHttp: true }), /only be read/);
  assert.doesNotThrow(() => checkTask(task({ inputs: [{ name: "clip.mp4", local: { videoId: "v1", size: 10 } }], commands: [{ args: ["-i", "clip.mp4", "out.mp4"] }] }), { allowHttp: true }));
  assert.throws(() => checkTask(task({ fonts: [{ name: "..", url: `${base}/files/font.ttf`, size: 1 }] }), { allowHttp: true }), /font/);
  // Division and colons in a real graph are fine.
  assert.doesNotThrow(() => checkTask(task({ commands: [{ args: ["-i", "source", "out.mp4"], graph: "[0:v]scale=iw/2:-2,overlay=x='(W-w)/2':y=H/2[v]" }] }), { allowHttp: true }));
});

test("the cloud's runs are said the way this Mac's FFmpeg reads them (FFmpeg 7 and later: -/filter_complex)", () => {
  const { adaptArgs } = require("../render");
  const a = ["-i", "source", "-filter_complex_script", "graph-0.txt", "out.mp4"];
  assert.deepEqual(adaptArgs(a, 6), a);
  assert.deepEqual(adaptArgs(a, 9), ["-i", "source", "-/filter_complex", "graph-0.txt", "out.mp4"]);
});

test("this Mac's FFmpeg says its version and what it can do", async () => {
  const p = await probeFfmpeg(FFMPEG);
  assert.equal(p.ok, true);
  assert.ok(p.version);
  for (const f of ["libx264", "ass", "lut3d", "sendcmd"]) assert.ok(p.have.includes(f), `has ${f} (${p.have.join(", ")})`);
  const none = await probeFfmpeg(path.join(tmp, "no-ffmpeg"));
  assert.equal(none.ok, false);
});

test("a render: fetched, made with captions in its fonts, uploaded, kept in Downloads, reported done; the second takes the footage from the cache", async () => {
  const o = opts();
  const r = await runTask(task(), o);
  assert.equal(r.ok, true, r.error);
  const put = got.puts["/up/finals/u/p/r1.mp4"];
  assert.ok(put && put.body.length > 1000 && put.length === put.body.length && put.type === "video/mp4", "uploaded with its length and type");
  fs.writeFileSync(path.join(tmp, "got.mp4"), put.body);
  const info = execFileSync(FFMPEG, ["-hide_banner", "-i", path.join(tmp, "got.mp4"), "-f", "null", "-"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) + "";
  assert.ok(typeof info === "string");
  const probe = (() => { try { execFileSync(FFMPEG, ["-hide_banner", "-i", path.join(tmp, "got.mp4")], { stdio: "pipe" }); } catch (e) { return String(e.stderr); } return ""; })();
  assert.match(probe, /320x180/, "the picture the run made");
  assert.match(probe, /Audio: aac/);
  assert.equal(fs.readFileSync(r.savedPath).length, put.body.length, "the same file kept in Downloads");
  assert.equal(path.basename(r.savedPath), "Test final v1.mp4");
  const done = got.reports.filter((x) => x.what === "done").at(-1);
  assert.deepEqual(done.body, { outputs: { "out.mp4": put.body.length }, saved: "Test final v1.mp4" });
  assert.ok(got.reports.every((x) => x.token === "tok"), "every report carries the task's token");
  assert.ok(got.reports.some((x) => x.what === "progress" && x.body.phase === "render"), "it said how far it was");
  assert.ok(!fs.readdirSync(tmp).some((f) => f.startsWith("rendrr-render-")), "its folder is gone");
  // Again: the footage is not fetched a second time; a second final with the same name gets a new one.
  const before = got.gets["/files/clip.mp4"];
  const r2 = await runTask(task(), { ...o });
  assert.equal(r2.ok, true, r2.error);
  assert.equal(got.gets["/files/clip.mp4"], before, "from the cache");
  assert.equal(path.basename(r2.savedPath), "Test final v1 (2).mp4");
});

test("an original in Google Drive: a sign-in that ran out is renewed, and it is kept, so the next final fetches nothing", async () => {
  const o = opts();
  const drive = (n) => task({ id: `11111111-2222-3333-4444-55555555555${n}`, inputs: [
    { name: "source", url: `${base}/drive/clip.mp4`, headers: { authorization: "Bearer stale" }, size: size("clip.mp4"), keep: "drive:file1#" + size("clip.mp4") + "#1700000000000" },
    { name: "captions.ass", data: Buffer.from(ass).toString("base64") },
  ], outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/d${n}.mp4`, type: "video/mp4" }] });
  const r = await runTask(drive(1), o);
  assert.equal(r.ok, true, r.error);
  assert.ok(got.puts["/up/finals/u/p/d1.mp4"].body.length > 1000);
  assert.ok(got.reports.some((x) => x.what === "link" && x.body.name === "source"), "asked Rendrr for a fresh link");
  const fetched = got.gets["/drive/clip.mp4"];
  assert.equal(fetched, 2, "refused once, then fetched with the fresh sign-in");
  const r2 = await runTask(drive(2), o);
  assert.equal(r2.ok, true, r2.error);
  assert.equal(got.gets["/drive/clip.mp4"], fetched, "the second final takes it from the cache");
  // A changed file in Drive (another size or time) is a new key: fetched again.
  const r3 = await runTask(task({ id: "11111111-2222-3333-4444-555555555553", inputs: [{ name: "source", url: `${base}/drive/clip.mp4`, headers: { authorization: "Bearer fresh" }, size: size("clip.mp4"), keep: "drive:file1#" + size("clip.mp4") + "#1800000000000" }, { name: "captions.ass", data: Buffer.from(ass).toString("base64") }], outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/d3.mp4`, type: "video/mp4" }] }), o);
  assert.equal(r3.ok, true, r3.error);
  assert.equal(got.gets["/drive/clip.mp4"], fetched + 1, "changed in Drive: fetched again");
});

test("Rendrr says stop (the user stopped it, or the cloud took over): it stops and says nothing more", async () => {
  stopAfter = "stopped";
  const reports = got.reports.length;
  const slow = task({ commands: [{ args: ["-hide_banner", "-nostdin", "-y", "-re", "-stream_loop", "-1", "-i", "source", "-c:v", "libx264", "-preset", "ultrafast", "-t", "60", "-progress", "pipe:1", "-nostats", "out.mp4"], seconds: 60 }] });
  const r = await runTask(slow, opts());
  stopAfter = null;
  assert.equal(r.ok, false);
  assert.equal(r.stopped, "stopped");
  assert.ok(!got.reports.slice(reports).some((x) => x.what === "failed" || x.what === "done"), "no failure or done reported");
});

test("Stop Export on this computer: it stops at once, reports no failure, and Rendrr is told to end it", async () => {
  const reports = got.reports.length;
  const slow = task({ commands: [{ args: ["-hide_banner", "-nostdin", "-y", "-re", "-stream_loop", "-1", "-i", "source", "-c:v", "libx264", "-preset", "ultrafast", "-t", "60", "-progress", "pipe:1", "-nostats", "out.mp4"], seconds: 60 }] });
  const stopper = new AbortController();
  const t0 = Date.now();
  setTimeout(() => { stopper.abort(); stopOnRendrr(slow); }, 1500);
  const r = await runTask(slow, { ...opts(), signal: stopper.signal });
  assert.equal(r.ok, false);
  assert.equal(r.stopped, "stopped by you");
  assert.ok(Date.now() - t0 < 15000, "it stopped well before the 60 s run");
  await new Promise((res) => setTimeout(res, 200));
  const mine = got.reports.slice(reports);
  assert.ok(mine.some((x) => x.what === "stop" && x.token === "tok"), "Rendrr told, with the task's token");
  assert.ok(!mine.some((x) => x.what === "failed" || x.what === "done"), "no failure or done reported");
});

test("a run that fails is reported, with FFmpeg's reason", async () => {
  const r = await runTask(task({ commands: [{ args: ["-hide_banner", "-nostdin", "-y", "-i", "source", "-filter_complex_script", "__FILTER_SCRIPT__", "-map", "[vout]", "out.mp4"], graph: "[0:v]nosuchfilter[vout]" }] }), opts());
  assert.equal(r.ok, false);
  const failed = got.reports.filter((x) => x.what === "failed").at(-1);
  assert.match(failed.body.error, /^the (Mac|PC) could not render it: FFmpeg failed/);
});

test("an FFmpeg the system stops (memory ran out) is reported as that, not as 'FFmpeg failed (null)'", { skip: process.platform === "win32" }, async () => {
  // A stand-in FFmpeg that says its version, then is ended by a signal it was not sent by the app (as macOS ends the
  // biggest program when memory runs out).
  const fake = path.join(tmp, "ffmpeg-killed.sh");
  fs.writeFileSync(fake, '#!/bin/sh\ncase "$*" in *-version*) echo "ffmpeg version 7.1"; exit 0;; esac\nkill -9 $$\n', { mode: 0o755 });
  const r = await runTask(task(), { ...opts(), ffmpeg: fake });
  assert.equal(r.ok, false);
  const failed = got.reports.filter((x) => x.what === "failed").at(-1);
  assert.match(failed.body.error, /^the (Mac|PC) could not render it: FFmpeg was stopped by the system \(SIGKILL\) at 0\.0 s, most likely out of memory$/);
});

test("a run the system stopped for memory is made once more, light (one thread each, H.264 looking 10 frames ahead), and the render goes on", { skip: process.platform === "win32" }, async () => {
  // A stand-in FFmpeg: the first render run is ended by the system; the next ones are the real FFmpeg (their args kept).
  const mark = path.join(tmp, "killed-once"), log = path.join(tmp, "light-args.txt");
  const fake = path.join(tmp, "ffmpeg-killed-once.sh");
  fs.writeFileSync(fake, `#!/bin/sh\ncase "$*" in *-version*) exec "${FFMPEG}" "$@";; esac\nif [ ! -f "${mark}" ]; then touch "${mark}"; kill -9 $$; fi\necho "$*" > "${log}"\nexec "${FFMPEG}" "$@"\n`, { mode: 0o755 });
  const r = await runTask(task({ id: "11111111-2222-3333-4444-555555555556", outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/light.mp4`, type: "video/mp4", save: "Light final.mp4" }] }), { ...opts(), ffmpeg: fake });
  assert.equal(r.ok, true, r.error);
  assert.ok(got.puts["/up/finals/u/p/light.mp4"].body.length > 1000, "made and uploaded");
  const args = fs.readFileSync(log, "utf8");
  assert.match(args, /-c:v libx264 -rc-lookahead 10 /);
  assert.match(args, /-threads 2 out\.mp4/);
});

test("light: inputs one thread, the graph one, the encoder two; nothing else changes", () => {
  const a = ["-threads", "6", "-i", "a.mp4", "-threads", "2", "-c:v", "libvpx-vp9", "-i", "g.webm", "-filter_complex_threads", "4", "-/filter_complex", "graph-0.txt", "-map", "[vout]", "-c:v", "libx264", "-crf", "16", "-threads", "6", "-progress", "pipe:1", "out.mp4"];
  assert.deepEqual(lightArgs(a), ["-threads", "1", "-i", "a.mp4", "-threads", "1", "-c:v", "libvpx-vp9", "-i", "g.webm", "-filter_complex_threads", "1", "-/filter_complex", "graph-0.txt", "-map", "[vout]", "-c:v", "libx264", "-rc-lookahead", "10", "-crf", "16", "-threads", "2", "-progress", "pipe:1", "out.mp4"]);
  // The Mac's graphics chip encoding: no lookahead to set; an encoder with no -threads gets two.
  assert.deepEqual(lightArgs(["-i", "a.mp4", "-c:v", "h264_videotoolbox", "out.mp4"]), ["-i", "a.mp4", "-c:v", "h264_videotoolbox", "-threads", "2", "out.mp4"]);
});

test("a final Downloads will not take (the user said no to the Mac's question) goes to the next folder, and the render is still done", async () => {
  const refused = path.join(tmp, "not-a-folder");
  fs.writeFileSync(refused, "a file where Downloads would be: nothing can be written in it");
  const spare = path.join(tmp, "Movies", "Rendrr");
  const r = await runTask(task({ id: "11111111-2222-3333-4444-555555555557", outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/spare.mp4`, type: "video/mp4", save: "Spare final.mp4" }] }), { ...opts(), saveDir: refused, saveDirs: [spare] });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.savedPath, path.join(spare, "Spare final.mp4"));
  assert.equal(fs.statSync(r.savedPath).size, got.puts["/up/finals/u/p/spare.mp4"].body.length);
  // No folder takes it: the render is done all the same (Rendrr has the file), saved nowhere.
  const r2 = await runTask(task({ id: "11111111-2222-3333-4444-555555555558", outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/none.mp4`, type: "video/mp4", save: "None.mp4" }] }), { ...opts(), saveDir: refused, saveDirs: [path.join(refused, "x")] });
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r2.savedPath, null);
  assert.deepEqual(got.reports.filter((x) => x.what === "done").at(-1).body.saved, null);
  assert.equal(await keepCopy(path.join(tmp, "clip.mp4"), "c.mp4", [null, refused]), null);
});

test("a long export's pieces (one stage) are made at the same time, the progress says their seconds together, and they join", async () => {
  const piece = (n, a) => ({ args: ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-ss", String(a), "-t", "1", "-i", "source", "-an", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-progress", "pipe:1", "-nostats", `piece-${n}.mov`], seconds: 1, stage: 1 });
  const list = "file 'piece-0.mov'\nfile 'piece-1.mov'\nfile 'piece-2.mov'\n";
  const t = task({
    id: "22222222-2222-3333-4444-555555555555", parallel: 3,
    inputs: [{ name: "source", url: `${base}/files/clip.mp4`, size: size("clip.mp4"), cache: "proxies/u/v.mp4#etag1" }, { name: "pieces.txt", data: Buffer.from(list).toString("base64") }],
    fonts: [],
    commands: [
      { args: ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-i", "source", "-vn", "-c:a", "pcm_s16le", "-ar", "48000", "-progress", "pipe:1", "-nostats", "sound.wav"], stage: 1 },
      piece(0, 0), piece(1, 1), piece(2, 2),
      { args: ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-f", "concat", "-i", "pieces.txt", "-i", "sound.wav", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", "out.mp4"] },
    ],
    outputs: [{ name: "out.mp4", url: `${base}/up/finals/u/p/r2.mp4`, type: "video/mp4" }],
  });
  const before = got.reports.length;
  const r = await runTask(t, opts());
  assert.equal(r.ok, true, r.error);
  const put = got.puts["/up/finals/u/p/r2.mp4"];
  fs.writeFileSync(path.join(tmp, "joined.mp4"), put.body);
  const probe = (() => { try { execFileSync(FFMPEG, ["-hide_banner", "-i", path.join(tmp, "joined.mp4")], { stdio: "pipe" }); } catch (e) { return String(e.stderr); } return ""; })();
  assert.match(probe, /Duration: 00:00:0(2\.9|3\.0)/, "three 1 s pieces joined");
  assert.match(probe, /Audio: aac/);
  const sums = got.reports.slice(before).filter((x) => x.what === "progress" && x.body.sum != null).map((x) => x.body.sum);
  assert.ok(sums.length > 0 && Math.max(...sums) <= 3.0001, "the stage's seconds together, never past its pieces");
});

test("stages: runs next to each other with the same stage go together; the rest alone", () => {
  const { stages } = require("../render");
  const g = stages([{ args: [] }, { args: [], stage: 1 }, { args: [], stage: 1 }, { args: [] }, { args: [], stage: 1 }]);
  assert.deepEqual(g.map((x) => x.map(([k]) => k)), [[0], [1, 2], [3], [4]]);
});

test("a final measured here: its stderr kept as a log and uploaded with its check frame; a failing optional run leaves only its file out", async () => {
  const t = task({
    id: "33333333-2222-3333-4444-555555555555",
    inputs: [{ name: "source", url: `${base}/files/clip.mp4`, size: size("clip.mp4") }],
    fonts: [],
    commands: [
      { args: ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", "-t", "1", "-i", "source", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "out.mp4"] },
      { args: ["-hide_banner", "-nostdin", "-nostats", "-i", "out.mp4", "-vn", "-af", "silencedetect=noise=-45dB:d=0.15,ebur128=peak=true", "-f", "null", "-"], log: "measure.log", optional: true },
      { args: ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss", "0.5", "-i", "out.mp4", "-frames:v", "1", "-vf", "scale=320:-2", "mf0.jpg"], optional: true },
      { args: ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", "nothing-here.mp4", "mf1.jpg"], optional: true },
    ],
    outputs: [
      { name: "out.mp4", url: `${base}/up/finals/u/p/r3.mp4`, type: "video/mp4" },
      { name: "measure.log", url: `${base}/up/finals/u/p/r3-measure.log`, type: "text/plain", optional: true },
      { name: "mf0.jpg", url: `${base}/up/finals/u/p/r3-f0.jpg`, type: "image/jpeg", optional: true },
      { name: "mf1.jpg", url: `${base}/up/finals/u/p/r3-f1.jpg`, type: "image/jpeg", optional: true },
    ],
  });
  const r = await runTask(t, opts());
  assert.equal(r.ok, true, r.error);
  assert.match(String(got.puts["/up/finals/u/p/r3-measure.log"].body), /Summary:[\s\S]*I:\s+-?[\d.]+ LUFS/);
  assert.ok(got.puts["/up/finals/u/p/r3-f0.jpg"].body.length > 100);
  assert.equal(got.puts["/up/finals/u/p/r3-f1.jpg"], undefined);
  assert.equal(r.outputs["mf1.jpg"], undefined);
});

test("a big output goes up in parts at the same time, put together by their ETags in order", async () => {
  const { uploadInParts } = require("../render");
  const file = path.join(tmp, "big.bin");
  fs.writeFileSync(file, Buffer.alloc(350000, 7));
  let bytes = 0;
  const n = await uploadInParts({ api: base, id: "44444444-2222-3333-4444-555555555555", token: "tok" }, { name: "out.mp4", url: `${base}/up/finals/u/p/big.mp4` }, file, (b) => { bytes += b; }, undefined, 1);
  assert.equal(n, 350000);
  assert.equal(bytes, 350000);
  assert.deepEqual([1, 2, 3, 4].map((k) => got.puts[`/up/part/${k}`].body.length), [100000, 100000, 100000, 50000]);
  const done = got.reports.filter((x) => x.what === "done" && x.body.uploadId === "up1").pop();
  assert.deepEqual(done.body.etags, ['"e1"', '"e2"', '"e3"', '"e4"']);
  // Parts signed for anywhere else: not sent there (one stream instead).
  const other = await uploadInParts({ api: base, id: "44444444-2222-3333-4444-555555555555", token: "tok" }, { name: "out.mp4", url: "https://elsewhere.example/x.mp4" }, file, null, undefined, 1);
  assert.equal(other, null);
});

test("an edit's footage fetched ahead into the cache: once, and a render after finds it there; links that are not plain files are skipped", async () => {
  const { prefetch } = require("../render");
  const cacheDir = path.join(tmp, "cache-pre");
  const item = { url: `${base}/files/clip.mp4`, size: size("clip.mp4"), cache: "proxies/u/pre.mp4#e1" };
  const before = got.gets["/files/clip.mp4"] || 0;
  assert.equal(await prefetch([item, { url: "file:///etc/passwd", size: 10, cache: "x" }, { ...item, size: 0 }], cacheDir, { allowHttp: true }), 1);
  assert.equal(got.gets["/files/clip.mp4"], before + 1);
  assert.equal(await prefetch([item], cacheDir, { allowHttp: true }), 1);
  assert.equal(got.gets["/files/clip.mp4"], before + 1, "already in the cache: not fetched again");
  const r = await runTask(task({ id: "55555555-2222-3333-4444-555555555555", inputs: [{ name: "source", ...item }, task().inputs[1]] }), { ...opts(), cacheDir });
  assert.equal(r.ok, true, r.error);
  assert.equal(got.gets["/files/clip.mp4"], before + 1, "the render took it from the cache");
});
