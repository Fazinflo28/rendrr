// Files the user's AI asked Rendrr to bring in from this computer (files.js): which paths may be sent, and the file
// sent whole to the upload link.
//   npm test   (from desktop/)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { allowedRoots, checkFile, kindOf, sendFile } = require("../files");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "rendrr-files-"));
const dirs = { downloads: path.join(home, "Downloads"), desktop: path.join(home, "Desktop"), videos: path.join(home, "Movies"), music: path.join(home, "Music") };
for (const d of Object.values(dirs)) fs.mkdirSync(d);
fs.mkdirSync(path.join(home, ".ssh"));
fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "secret");
fs.writeFileSync(path.join(dirs.downloads, "V12_enhanced_v2.wav"), Buffer.alloc(200_000, 1));
fs.writeFileSync(path.join(dirs.downloads, "empty.wav"), "");
fs.mkdirSync(path.join(dirs.downloads, "folder"));
fs.symlinkSync(path.join(home, ".ssh", "id_rsa"), path.join(dirs.downloads, "looks-fine.wav"));
const roots = allowedRoots((n) => dirs[n] ?? path.join(home, "nope-" + n));

test("only Downloads, Desktop, Movies and Music are allowed (folders that are not there are left out)", () => {
  assert.deepEqual(roots.sort(), Object.values(dirs).map((d) => fs.realpathSync(d)).sort());
});

test("a file in Downloads may be sent: its kind, size and folder", () => {
  const f = checkFile(path.join(dirs.downloads, "V12_enhanced_v2.wav"), roots);
  assert.equal(f.ok, true, f.why);
  assert.deepEqual([f.kind, f.size, f.name, f.folder], ["audio", 200_000, "V12_enhanced_v2.wav", "Downloads"]);
});

test("anything else is refused, with a reason", () => {
  const no = (p, re) => { const f = checkFile(p, roots); assert.equal(f.ok, false, p); assert.match(f.why, re, p); };
  no(path.join(home, ".ssh", "id_rsa"), /only takes files from your Downloads/);
  no(path.join(dirs.downloads, "looks-fine.wav"), /only takes files from your Downloads/); // a link out of Downloads
  no(path.join(dirs.downloads, "..", ".ssh", "id_rsa"), /only takes files from your Downloads/);
  no("Downloads/V12_enhanced_v2.wav", /full path/);
  no(path.join(dirs.downloads, "missing.wav"), /There is no file/);
  no(path.join(dirs.downloads, "folder"), /folder, not a file/);
  no(dirs.downloads, /only takes files from your Downloads/); // the folder itself
  no(path.join(dirs.downloads, "empty.wav"), /empty/);
  no("", /No file/);
  no(null, /No file/);
});

test("each kind has its limit", () => {
  assert.deepEqual(["a.WAV", "b.mp3", "c.png", "d.jpeg", "e.mov", "f.mp4"].map(kindOf), ["audio", "audio", "picture", "picture", "video", "video"]);
  const big = path.join(dirs.desktop, "huge.png");
  fs.writeFileSync(big, "");
  fs.truncateSync(big, 51 * 1024 * 1024);
  assert.match(checkFile(big, roots).why, /Over 50 MB: pictures go up to 50 MB/);
});

test("the file is sent whole to the upload link, named, and its answer comes back", async () => {
  const got = { bytes: 0 };
  const srv = http.createServer((req, res) => {
    got.method = req.method; got.url = req.url; got.type = req.headers["content-type"]; got.length = Number(req.headers["content-length"]);
    req.on("data", (c) => { got.bytes += c.length; });
    req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ soundId: "snd1", text: "ready" })); });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.on("listening", r));
  const pcts = [];
  const out = await sendFile(path.join(dirs.downloads, "V12_enhanced_v2.wav"), `http://127.0.0.1:${srv.address().port}/footage/upload/tok`, { onPct: (x) => pcts.push(x) });
  srv.close();
  assert.deepEqual(out, { soundId: "snd1", text: "ready" });
  assert.equal(got.method, "POST");
  assert.equal(got.url, "/footage/upload/tok?filename=V12_enhanced_v2.wav");
  assert.equal(got.type, "audio/wav");
  assert.equal(got.bytes, 200_000);
  assert.equal(got.length, 200_000);
  assert.equal(pcts[pcts.length - 1], 1);
});

test("an upload link that says no, or is not a web link, fails with its reason", async () => {
  const srv = http.createServer((req, res) => { req.resume(); req.on("end", () => { res.statusCode = 404; res.end(JSON.stringify({ error: { message: "This upload link has expired." } })); }); }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.on("listening", r));
  await assert.rejects(sendFile(path.join(dirs.downloads, "V12_enhanced_v2.wav"), `http://127.0.0.1:${srv.address().port}/x`), /expired/);
  srv.close();
  await assert.rejects(sendFile(path.join(dirs.downloads, "V12_enhanced_v2.wav"), "file:///etc/passwd"), /not a web link/);
});

test.after(() => fs.rmSync(home, { recursive: true, force: true }));
