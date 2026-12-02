// Add files in the Rendrr app as Claude shows it: the app page in a sandboxed frame under the host's content security
// policy, talking MCP Apps to a stand-in host. Checks: the + button opens the Add files panel; a picture and a song
// chosen there each get a one-time link (app_upload_link) and go straight to it from the card (not through the host),
// with a progress bar; each says where it went; the AI is told in one line what arrived (its id); "Ask Claude to use
// them" sends a message naming both; a chat whose policy blocks the card's uploads says so and offers Rendrr instead.
// Real Chromium (Playwright).
//   node test/app-upload.mjs   (from apps/mcp)
import { readFileSync } from "node:fs";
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

// Rendrr's upload links: any page may send (CORS), the body is the file; the answer names what it became.
const got = [];
const uploads = createServer((req, res) => {
  res.setHeader("access-control-allow-origin", req.headers.origin || "*");
  res.setHeader("access-control-allow-methods", "POST, PUT, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const u = new URL(req.url, "http://x"), name = (u.searchParams.get("filename") || "").replace(/\.\w+$/, "");
    const body = Buffer.concat(chunks);
    got.push({ path: u.pathname, filename: u.searchParams.get("filename"), type: req.headers["content-type"], bytes: body.length, origin: req.headers.origin });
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
  if (name === "app_get_project") return view();
  if (name === "app_upload_link") return { url: `${U}/footage/upload/tok${++n}` };
  throw new Error("no tool " + name);
}

const page = (connect) => {
  const csp = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; img-src data:; font-src https://fonts.gstatic.com; connect-src ${connect}; frame-src 'none'; base-uri 'none'`;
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
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(300_000, 7)]);

// 1. The panel, two files, straight to Rendrr.
const { p, ctx, app, hostLog } = await openCard();
const plus = app.locator('button[aria-label="Add files"]');
check((await plus.count()) === 1, "the edit has an Add files (+) button");
await plus.click();
await app.locator(".add .drop").waitFor({ timeout: 3000 });
check(/Drop files here/.test(await app.locator(".add").innerText()) && /not through the chat/.test(await app.locator(".add").innerText()), "the panel says to drop files and that they go straight into Rendrr");
await app.locator('.add input[type="file"]').setInputFiles([{ name: "Logo shot.png", mimeType: "image/png", buffer: png }, { name: "Beat.mp3", mimeType: "audio/mpeg", buffer: mp3 }]);
for (let i = 0; i < 50 && (await app.locator(".add .upf .upbar").count()); i++) await sleep(100);
const panel = await app.locator(".add").innerText();
check(calls.filter((c) => c.name === "app_upload_link").length === 2 && calls.every((c) => c.name !== "app_upload_link" || (c.args.projectId === "p1" && !c.args.as)), "a link for each file, for this edit");
check(got.length === 2 && got.every((g) => /^\/footage\/upload\/tok\d$/.test(g.path)) && got.some((g) => g.filename === "Beat.mp3" && g.type === "audio/mpeg" && g.bytes === mp3.length) && got.some((g) => g.filename === "Logo shot.png" && g.bytes === png.length), `both files sent whole to the links (${JSON.stringify(got.map((g) => [g.filename, g.bytes]))})`);
check(!(await hostLog()).some((m) => m.method === "tools/call" && JSON.stringify(m.params).length > 2000), "the files never go through the host");
check(/Added to this edit's Media panel/.test(panel) && /Added to your audio/.test(panel), "each says where it went");
const told = (await hostLog()).filter((m) => m.method === "ui/update-model-context").pop();
const toldText = told ? told.params.content[0].text : "";
check(/added 2 files to "Knee pain reel" \(p1\)/.test(toldText) && /videoId vid1/.test(toldText) && /soundId snd1/.test(toldText) && /add_music\{soundId: "snd1"\}/.test(toldText), `the AI is told what arrived, with the ids (${toldText.slice(0, 160)}…)`);
await app.locator(".add .btn.primary").click();
await sleep(200);
const msg = (await hostLog()).filter((m) => m.method === "ui/message").pop();
check(msg && /I added "Logo shot" \(videoId vid1\), "Beat" \(soundId snd1\) to "Knee pain reel" \(p1\) in Rendrr\. Use them in the edit\./.test(msg.params.content[0].text), "Ask Claude to use them sends one message naming both");
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }).catch(() => {});
await ctx.close();

// 2. Logos: kept as elements when asked.
const second = await openCard();
await second.app.locator('button[aria-label="Add files"]').click();
await second.app.locator(".add .logo input").check();
await second.app.locator('.add input[type="file"]').setInputFiles([{ name: "Brand.png", mimeType: "image/png", buffer: png }]);
await sleep(800);
check(calls.filter((c) => c.name === "app_upload_link").pop().args.as === "element", "with Keep pictures as logos ticked, a picture is asked for as an element");
await second.ctx.close();

// 3. A chat whose policy blocks the card's uploads: it says so and offers Rendrr.
const blocked = await openCard("?blocked");
await blocked.app.locator('button[aria-label="Add files"]').click();
await blocked.app.locator('.add input[type="file"]').setInputFiles([{ name: "Song.mp3", mimeType: "audio/mpeg", buffer: mp3 }]);
for (let i = 0; i < 30 && (await blocked.app.locator(".add .upf .upbar").count()); i++) await sleep(100);
const bt = await blocked.app.locator(".add").innerText();
check(/did not let the card send the file/.test(bt) && /Add them in Rendrr instead/.test(bt) && (await blocked.app.locator('.add button:has-text("Open in Rendrr")').count()) === 1, "blocked: it says so and offers to open the edit in Rendrr");
await blocked.ctx.close();

check(!errors.length, `no page errors (${errors.slice(0, 3).join(" | ")})`);
await browser.close(); uploads.close(); host.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log("\nall passed");
