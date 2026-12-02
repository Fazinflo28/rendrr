// Add files from the comment box of the Rendrr app as Claude shows it: the app page in a sandboxed frame under the
// host's content security policy, talking MCP Apps to a stand-in host. Checks: the + is the first thing in the comment
// box's row and opens the upload section with the limits; a picture and a song each get a one-time link
// (app_upload_link) and go straight to it from the card (not through the host), each a chip with a spinner while it
// goes up, then a tick; a picture over 50 MB is refused before anything is sent; Comment waits for the uploads, then
// sends the words with a Files line holding both ids, and the AI is told what each is; × stops an upload; logos are
// asked for as elements; a chat whose policy blocks the card's uploads says so and offers Rendrr. Real Chromium.
//   node test/app-upload.mjs   (from apps/mcp; SHOT=<file.png> keeps a picture of the section mid-upload)
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright-core", { paths: [join(root, "apps/web"), root, ...(process.env.NODE_PATH || "").split(":").filter(Boolean)] }));
const APP = readFileSync(join(here, "../src/app/projects.html"), "utf8");
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Rendrr's upload links: any page may send (CORS), the body is the file; the answer names what it became. Each answer
// waits until `hold` is let go, so the test can see the uploads running.
const got = [], stopped = [];
let hold = null;
const holdOn = () => { let go; const p = new Promise((r) => { go = r; }); hold = { p, go }; };
const uploads = createServer((req, res) => {
  res.setHeader("access-control-allow-origin", req.headers.origin || "*");
  res.setHeader("access-control-allow-methods", "POST, PUT, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  res.on("close", () => { if (!res.writableEnded) stopped.push(req.url); });
  req.on("end", async () => {
    const u = new URL(req.url, "http://x"), name = (u.searchParams.get("filename") || "").replace(/\.\w+$/, "");
    const body = Buffer.concat(chunks);
    got.push({ path: u.pathname, filename: u.searchParams.get("filename"), type: req.headers["content-type"], bytes: body.length });
    if (hold) await hold.p;
    res.setHeader("content-type", "application/json");
    if (/audio/.test(req.headers["content-type"] || "")) res.end(JSON.stringify({ soundId: "snd1", name, status: "ready", seconds: 5, text: `Your audio "${name}" (snd1), 5.0 s, ready: add_music{soundId: "snd1"} puts it under the edit as music.` }));
    else res.end(JSON.stringify({ videoId: "vid1", name, status: "ready", still: true, text: `In the library and this edit's Media panel: the picture "${name}" vid1 1000x700, ready.` }));
  });
}).listen(0, "127.0.0.1");
await new Promise((r) => uploads.on("listening", r));
const U = `http://127.0.0.1:${uploads.address().port}`;

const view = () => ({ project: { id: "p1", name: "Knee pain reel", folder: "Spine clinic", folderId: "f1", aspect: "9:16", status: "In review", version: 2, updated: Date.now(), seconds: 8, editorUrl: "https://app.rendrr.live/editor/p1" },
  preview: null, versions: [], rendering: null, failed: null, comments: [], mac: { online: false, device: null } });
const calls = [];
let n = 0;
function tool(name, args) {
  calls.push({ name, args });
  if (name === "app_log") return {};
  if (name === "app_get_project" || name === "app_add_comment" || name === "app_render_preview") return view();
  if (name === "app_upload_link") return { url: `${U}/footage/upload/tok${++n}` };
  throw new Error("no tool " + name);
}

const page = (connect) => {
  const csp = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; img-src data: blob:; font-src https://fonts.gstatic.com; connect-src ${connect}; frame-src 'none'; base-uri 'none'`;
  const doc = APP.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
  return `<!doctype html><meta charset=utf8><body style="margin:0;background:#fff"><iframe id=app sandbox="allow-scripts" style="width:900px;border:0;height:900px"></iframe><script>
const f = document.getElementById("app");
window.log = [];
window.addEventListener("message", async (e) => {
  if (e.source !== f.contentWindow) return;
  const m = e.data; window.log.push(m);
  const reply = (result) => f.contentWindow.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
  if (m.method === "ui/initialize") reply({ protocolVersion: "2026-01-26", hostInfo: { name: "test-host", version: "1" }, hostCapabilities: { openLinks: {}, serverTools: {}, message: { text: {} }, updateModelContext: { text: {} } }, hostContext: { displayMode: "inline", availableDisplayModes: ["inline"] } });
  else if (m.method === "ui/notifications/initialized") {
    f.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { projectId: "p1" } } }, "*");
    const data = await window.hostTool("open", {});
    f.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [{ type: "text", text: "Showing" }], structuredContent: data } }, "*");
  }
  else if (m.method === "tools/call") { try { const d = await window.hostTool(m.params.name, m.params.arguments); reply({ content: [{ type: "text", text: "ok" }], structuredContent: d }); } catch (err) { reply({ content: [{ type: "text", text: String(err.message || err) }], isError: true }); } }
  else if (m.method === "ui/message" || m.method === "ui/open-link" || m.method === "ui/update-model-context") reply({});
  else if (m.method === "ui/notifications/size-changed") f.style.height = Math.min(1600, m.params.height) + "px";
});
f.srcdoc = ${JSON.stringify(doc).replace(/<\//g, "<\\/")};
</script>`;
};
const host = createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(page(req.url.includes("blocked") ? "'none'" : U)); }).listen(0, "127.0.0.1");
await new Promise((r) => host.on("listening", r));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" }).catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" })).catch(() => chromium.launch());
const errors = [];
async function openCard(q = "") {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1300 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.exposeFunction("hostTool", (name, args) => (name === "open" ? { open: view(), webUrl: "https://app.rendrr.live" } : tool(name, args)));
  await p.goto(`http://127.0.0.1:${host.address().port}/${q}`);
  const app = p.frameLocator("#app");
  await app.locator(".pv").waitFor({ timeout: 10000 });
  return { p, ctx, app, hostLog: () => p.evaluate(() => window.log.map((m) => ({ method: m.method, params: m.params }))) };
}
const waitFor = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await sleep(100); } return false; };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(300_000, 7)]);

// 1. The + opens the section; two files go up as chips with spinners; Comment waits, then carries their ids.
const { p, ctx, app, hostLog } = await openCard();
const row = app.locator(".compose > .row").last();
check((await row.locator("> *").first().getAttribute("aria-label")) === "Add files", "the + is the first thing in the comment box's row");
check((await app.locator(".pv .top button[aria-label='Add files']").count()) === 0, "no + in the card's top bar any more");
await row.locator("button[aria-label='Add files']").click();
await app.locator(".upsec .updrop").waitFor({ timeout: 3000 });
const sec = await app.locator(".upsec").innerText();
check(/Audio up to 500 MB/.test(sec) && /Video up to 2 GB/.test(sec) && /Pictures up to 50 MB/.test(sec), "the section gives the limits: audio 500 MB, video 2 GB, pictures 50 MB");
check(/not through the chat/.test(sec), "it says the files go straight into Rendrr");
holdOn();
await app.locator('.upsec input[type="file"]').setInputFiles([{ name: "Logo shot.png", mimeType: "image/png", buffer: png }, { name: "Beat.mp3", mimeType: "audio/mpeg", buffer: mp3 }]);
check(await waitFor(async () => (await app.locator(".upchip .upspin").count()) === 2), "each file is a chip with a spinner while it uploads");
check(await waitFor(() => got.length === 2), "both files reach the upload links");
await app.locator("textarea").fill("Put the song under the whole video and the picture at the start");
check(await app.locator(".compose .btn.primary").isDisabled() && /Uploading/.test(await app.locator(".compose .btn.primary").innerText()), "Comment waits while files upload (Uploading…)");
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
hold.go(); hold = null;
check(await waitFor(async () => (await app.locator(".upchip.done").count()) === 2), "then each chip shows a tick");
check(calls.filter((c) => c.name === "app_upload_link").length === 2 && calls.every((c) => c.name !== "app_upload_link" || (c.args.projectId === "p1" && !c.args.as)), "a link for each file, for this edit");
check(got.some((g) => g.filename === "Beat.mp3" && g.type === "audio/mpeg" && g.bytes === mp3.length) && got.some((g) => g.filename === "Logo shot.png" && g.bytes === png.length), "both files sent whole");
check(!(await hostLog()).some((m) => m.method === "tools/call" && JSON.stringify(m.params).length > 3000), "the files never go through the host");
await app.locator(".compose .btn.primary").click();
check(await waitFor(() => calls.some((c) => c.name === "app_add_comment")), "Comment sends the comment");
const sent = calls.find((c) => c.name === "app_add_comment");
check(/^Put the song under the whole video and the picture at the start\nFiles: "Logo shot" \(videoId vid1\), "Beat" \(soundId snd1\)$/.test(sent.args.text), `its text holds the words and a Files line with both ids (${JSON.stringify(sent.args.text)})`);
await waitFor(async () => (await hostLog()).some((m) => m.method === "ui/update-model-context"));
const told = (await hostLog()).filter((m) => m.method === "ui/update-model-context").pop();
const toldText = told ? told.params.content[0].text : "";
check(/added a comment/.test(toldText) && /Files the user added to Rendrr with it/.test(toldText) && /add_music\{soundId: "snd1"\}/.test(toldText) && /videoId vid1/.test(toldText), "the AI is told the comment and what each file is");
check(await waitFor(async () => (await app.locator(".upchip").count()) === 0), "the chips clear with the comment");

// 2. Too big: refused before anything is sent. × stops a running upload.
await row.locator("button[aria-label='Add files']").click().catch(() => {});
if (!(await app.locator(".upsec").count())) await app.locator(".compose > .row").last().locator("button[aria-label='Add files']").click();
const before = got.length, links = calls.filter((c) => c.name === "app_upload_link").length;
const huge = join(mkdtempSync(join(tmpdir(), "rendrr-upload-")), "Huge.png");
writeFileSync(huge, Buffer.alloc(51 * 1024 * 1024, 1));
await app.locator('.upsec input[type="file"]').setInputFiles(huge);
await sleep(400);
check(/Over 50 MB: pictures go up to 50 MB/.test(await app.locator(".upchip.err").innerText()) && got.length === before && calls.filter((c) => c.name === "app_upload_link").length === links, "a picture over 50 MB is refused, nothing sent");
await app.locator(".upchip.err .x").click();
holdOn();
await app.locator('.upsec input[type="file"]').setInputFiles([{ name: "Long take.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(4 * 1024 * 1024, 2) }]);
await waitFor(async () => (await app.locator(".upchip .upspin").count()) === 1);
await app.locator(".upchip .x").click();
await sleep(300);
check((await app.locator(".upchip").count()) === 0 && !(await app.locator(".compose .btn.primary").innerText()).includes("Uploading"), "× stops an upload and takes it off");
hold.go(); hold = null;
await ctx.close();

// 3. Logos: kept as elements when asked.
const second = await openCard();
await second.app.locator("button[aria-label='Add files']").click();
await second.app.locator(".uplogo input").check();
await second.app.locator('.upsec input[type="file"]').setInputFiles([{ name: "Brand.png", mimeType: "image/png", buffer: png }]);
await waitFor(async () => (await second.app.locator(".upchip.done").count()) === 1);
check(calls.filter((c) => c.name === "app_upload_link").pop().args.as === "element", "with Keep pictures as logos ticked, a picture is asked for as an element");
await second.ctx.close();

// 4. A chat whose policy blocks the card's uploads: it says so and offers Rendrr.
const blocked = await openCard("?blocked");
await blocked.app.locator("button[aria-label='Add files']").click();
await blocked.app.locator('.upsec input[type="file"]').setInputFiles([{ name: "Song.mp3", mimeType: "audio/mpeg", buffer: mp3 }]);
await waitFor(async () => (await blocked.app.locator(".upchip.err").count()) === 1);
const bt = await blocked.app.locator(".compose").innerText();
check(/did not let the card send the file/.test(bt) && /Add them in Rendrr instead/.test(bt) && (await blocked.app.locator('.upsec button:has-text("Open in Rendrr")').count()) === 1, "blocked: it says so and offers to open the edit in Rendrr");
await blocked.ctx.close();

check(!errors.length, `no page errors (${errors.slice(0, 3).join(" | ")})`);
await browser.close(); uploads.close(); host.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log("\nall passed");
