// Rendrr for Mac and Windows. A native window on the Rendrr web app (app.rendrr.live): the editor is the web app
// itself, so every UI change on the site shows up here on the next launch or reload, with no new download.
// The app adds: a Dock or taskbar icon, menus and shortcuts, files saved straight to Downloads, login through the
// browser, links to other sites in the default browser, an offline page, full speed while the window is hidden, and
// renders made on this computer (render.js: Rendrr hands the app each render's encode while it is open; its own FFmpeg
// makes it).
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, powerMonitor, powerSaveBlocker, screen, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
// Security: the downloaded app never takes its start page or its FFmpeg from the environment (another program on the
// computer could point it at a look-alike site or a fake FFmpeg). Running from source still reads them.
if (app.isPackaged) { delete process.env.RENDRR_URL; delete process.env.RENDRR_FFMPEG; }
const { START_URL, linkKind, cleanUserAgent, uniquePath, fitBounds, authGrant, browserMayOpen, macName, shouldKeepAwake, awakeKeeper, lockToRendrr } = require("./links");
const LOCKED = app.isPackaged;
if (LOCKED) lockToRendrr();
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const render = require("./render");
const files = require("./files");
const IS_WIN = process.platform === "win32";
// "Mac" or "PC", for what the app says ("Made on this PC").
const MACHINE = IS_WIN ? "PC" : "Mac";
// This computer's name (a Mac's System Settings › General › About; a PC's name), sent with the app's ping so Rendrr can
// say which computer a final went to.
const deviceName = (() => {
  let cn = "";
  if (IS_WIN) cn = process.env.COMPUTERNAME || "";
  else try { cn = execFileSync("scutil", ["--get", "ComputerName"], { timeout: 1500 }).toString(); } catch { /* not macOS */ }
  return macName(cn, os.hostname());
})();

const DARK = "#0b0c0e";
const SMOKE_OUT = process.env.RENDRR_SMOKE_OUT; // set by the build check on GitHub: load the app, report, quit

app.setName("Rendrr");
// This computer's own id for Rendrr (one account can be open on several computers; Rendrr tells them apart by it and
// hands each render to the one the user picked). Made once, kept in the app's data.
const deviceId = (() => {
  const f = path.join(app.getPath("userData"), "device.json");
  try { const j = JSON.parse(fs.readFileSync(f, "utf8")); if (/^[A-Za-z0-9_-]{8,64}$/.test(j.id)) return j.id; } catch { /* first run */ }
  const id = require("node:crypto").randomUUID().replace(/-/g, "");
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ id })); } catch { /* a new id next time */ }
  return id;
})();
// Windows: notifications and the taskbar know the app by the id its installer gave its shortcut (electron-builder's appId).
if (IS_WIN) app.setAppUserModelId("live.rendrr.mac");
// Google refuses to sign in apps whose user agent says "Electron"; to Google this is plain Chrome.
app.userAgentFallback = cleanUserAgent(app.userAgentFallback);

// Only one Rendrr: a second start (Windows starts the app again to hand it a login link) gives way to the open one,
// which gets the link through second-instance below; the second one does nothing else before it quits.
const firstInstance = !!SMOKE_OUT || app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

// ---- Log in through the browser: the Allow page hands the login back with rendrr://auth?grant=… ----
app.setAsDefaultProtocolClient("rendrr");
let pendingLink = null; // a link that opened the app before it was ready
let quitting = false; // Quit (Cmd+Q): windows close for real
app.on("before-quit", () => { quitting = true; });
// The install check on GitHub (RENDRR_LINK_OUT): each login link Windows hands the app is written down, then the page
// it opened (its address and words), so the check sees the browser's rendrr:// link reach the app, started or not.
const LINK_OUT = process.env.RENDRR_LINK_OUT;
function noteLink(target, how) {
  if (!LINK_OUT) return;
  const add = (o) => { try { fs.appendFileSync(LINK_OUT, JSON.stringify(o) + "\n"); } catch { /* ignore */ } };
  add({ target, how });
  app.whenReady().then(() => setTimeout(async () => {
    const w = liveWindows().find((x) => x.webContents.getURL().includes("/desktop-login")) || liveWindows()[0];
    if (!w) return add({ page: null });
    const text = await w.webContents.executeJavaScript("document.body ? document.body.innerText.slice(0, 400) : ''").catch(() => "");
    add({ page: w.webContents.getURL(), text, windows: liveWindows().length });
  }, 15000));
}
function openAuthLink(url) {
  const grant = authGrant(url);
  if (!grant) return;
  const target = new URL("/desktop-login?grant=" + encodeURIComponent(grant), START_URL).toString();
  noteLink(target, app.isReady() ? "running" : "started");
  if (!app.isReady()) { pendingLink = target; return; }
  const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && linkKind(x.webContents.getURL()) !== "auth");
  if (!w) { createWindow(target); return; }
  if (w.isMinimized()) w.restore();
  w.webContents.loadURL(target);
  w.show(); w.focus(); app.focus({ steal: true });
}
// A Mac hands the link to the open app; Windows starts the app again with the link as an argument (second-instance
// below), or starts it with the link when it was closed.
app.on("open-url", (e, url) => { e.preventDefault(); openAuthLink(url); });
const linkIn = (argv) => (argv || []).find((a) => typeof a === "string" && /^rendrr:\/\//i.test(a)) || null;
if (IS_WIN && firstInstance && linkIn(process.argv)) openAuthLink(linkIn(process.argv));
const browserOpened = []; // the build check records instead of opening a browser
ipcMain.on("rendrr:open-browser", (e, url) => {
  // Only Rendrr's own pages may ask, and only for Rendrr or sign-in pages.
  if (linkKind(e.senderFrame?.url || "") !== "app" || !browserMayOpen(url)) return;
  if (SMOKE_OUT) browserOpened.push(url);
  else shell.openExternal(url).catch(() => {});
});

// ---- Renders on this computer (render.js) ----
// The app's own FFmpeg (in its Resources; RENDRR_FFMPEG or the one on the PATH when run from source), checked at start:
// its version and features go with the web app's ping, so Rendrr only hands this computer renders it can make.
const ffmpegPath = () => process.env.RENDRR_FFMPEG || (app.isPackaged ? path.join(process.resourcesPath, "ffmpeg", IS_WIN ? "ffmpeg.exe" : "ffmpeg") : "ffmpeg");
// Footage this computer fetched, kept for the next render (up to 20 GB): ~/Library/Caches/Rendrr on a Mac, the local
// (not roaming) app data on Windows.
const cacheDir = () => {
  if (IS_WIN) return path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "Rendrr", "Cache");
  try { return path.join(app.getPath("cache"), "Rendrr"); } catch { return path.join(app.getPath("userData"), "Cache"); }
};
const renderFile = () => path.join(app.getPath("userData"), "render.json");
const renders = { ready: false, busy: false, version: null, have: [], why: `Checking this ${MACHINE}'s FFmpeg`, enabled: true, current: null };
try { renders.enabled = JSON.parse(fs.readFileSync(renderFile(), "utf8")).enabled !== false; } catch { /* first run: on */ }
const renderInfo = () => ({ protocol: render.PROTOCOL, ready: renders.ready, enabled: renders.enabled, busy: renders.busy, cpus: os.availableParallelism ? os.availableParallelism() : os.cpus().length, have: renders.have, ffmpeg: renders.version, why: renders.why, label: renders.current });
// A Mac stays awake while the app is open and can render here (links.js awakeKeeper): checked whenever that changes.
const keepAwake = awakeKeeper(powerSaveBlocker);
const syncAwake = () => { if (!IS_WIN) keepAwake.sync(shouldKeepAwake(renders)); };
// Every Rendrr window hears when this Mac starts or finishes a render (it tells Rendrr straight away).
const tellWindows = () => { syncAwake(); for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send("rendrr:render-state", renderInfo()); };
async function checkFfmpeg() {
  const p = await render.probeFfmpeg(ffmpegPath());
  Object.assign(renders, { ready: p.ok && p.have.includes("libx264"), version: p.version, have: p.have, why: p.ok ? (p.have.includes("libx264") ? null : `this ${MACHINE}'s FFmpeg cannot make H.264`) : p.why });
  tellWindows();
}
const fromApp = (e) => linkKind(e.senderFrame?.url || "") === "app";
ipcMain.handle("rendrr:render-info", (e) => (fromApp(e) ? renderInfo() : null));
ipcMain.handle("rendrr:render-enable", (e, on) => {
  if (!fromApp(e)) return null;
  renders.enabled = !!on;
  try { fs.writeFileSync(renderFile(), JSON.stringify({ enabled: renders.enabled })); } catch { /* kept for this run */ }
  tellWindows();
  return renderInfo();
});
// Originals kept on this computer: footage added in the app stays here (never uploaded); Rendrr knows it by its video and
// size, and a final made here reads the file where it is. Kept in originals.json; one that moved or changed is not used.
const originalsFile = () => path.join(app.getPath("userData"), "originals.json");
let originals = {};
try { originals = JSON.parse(fs.readFileSync(originalsFile(), "utf8")) || {}; } catch { /* none yet */ }
const saveOriginals = () => { try { fs.writeFileSync(originalsFile(), JSON.stringify(originals)); } catch { /* kept for this run */ } };
ipcMain.handle("rendrr:keep-original", async (e, videoId, file) => {
  if (!fromApp(e) || !/^[A-Za-z0-9_-]{1,64}$/.test(String(videoId)) || typeof file !== "string" || !path.isAbsolute(file)) return null;
  const st = await fs.promises.stat(file).catch(() => null);
  if (!st || !st.isFile()) return null;
  const info = await render.probeFile(ffmpegPath(), file);
  if (!info) return null;
  originals[videoId] = { path: file, size: st.size, mtimeMs: st.mtimeMs, name: path.basename(file) };
  saveOriginals();
  return { size: st.size, name: path.basename(file), ...info };
});
const localFile = async (videoId, size) => {
  const o = originals[videoId];
  if (!o) return null;
  const st = await fs.promises.stat(o.path).catch(() => null);
  return st && st.isFile() && st.size === o.size && st.size === size ? o.path : null;
};

// Preview copies made here (audit #14): footage added in the app gets its 720p proxy and transcript sound from this
// computer's FFmpeg instead of the page's (ffmpeg.wasm), then uploaded from here to the links Rendrr gives. Only a file
// the user picked or dropped (its path comes from the preload, never from the page), only to https links.
const previews = new Map(); // id -> { dir, proxy, audio }
const dropPreview = (id) => { const p = previews.get(id); previews.delete(id); if (p) fs.promises.rm(p.dir, { recursive: true, force: true }).catch(() => {}); };
ipcMain.handle("rendrr:preview-make", async (e, job, file) => {
  if (!fromApp(e) || !renders.ready || typeof job !== "string" || job.length > 80 || typeof file !== "string" || !path.isAbsolute(file)) return null;
  const st = await fs.promises.stat(file).catch(() => null);
  if (!st || !st.isFile()) return null;
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "rendrr-preview-"));
  const hw = render.HW_ENCODERS.find((x) => renders.have.includes(x)) || null;
  try {
    const r = await render.makePreview(ffmpegPath(), file, dir, { hw, onPct: (pct) => { if (!e.sender.isDestroyed()) e.sender.send("rendrr:preview-progress", job, "make", pct); } });
    const id = require("node:crypto").randomUUID();
    previews.set(id, { dir, proxy: r.proxy, audio: r.audio });
    setTimeout(() => dropPreview(id), 6 * 3600_000).unref?.();
    return { id, info: r.info, proxySize: r.proxySize, audioSize: r.audioSize };
  } catch (err) {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    return { error: String((err && err.message) || err).slice(0, 300) };
  }
});
ipcMain.handle("rendrr:preview-upload", async (e, job, id, urls) => {
  const p = previews.get(id);
  if (!fromApp(e) || !p || typeof job !== "string" || !urls || !urls.proxy || !urls.audio) return { ok: false };
  const parts = [[p.proxy, urls.proxy], [p.audio, urls.audio]];
  if (parts.some(([, u]) => !render.linkOk(String(u.url)) || typeof u.contentType !== "string")) return { ok: false };
  const total = parts.reduce((a, [f]) => a + fs.statSync(f).size, 0);
  let sent = 0;
  try {
    await Promise.all(parts.map(([f, u]) => render.upload(String(u.url), f, u.contentType, (n) => { sent += n; if (!e.sender.isDestroyed()) e.sender.send("rendrr:preview-progress", job, "upload", total ? (sent / total) * 100 : 100); })));
    return { ok: true };
  } catch (err) { return { ok: false, error: String((err && err.message) || err).slice(0, 300) }; }
  finally { dropPreview(id); }
});
ipcMain.handle("rendrr:preview-drop", (e, id) => { if (fromApp(e)) dropPreview(id); return null; });

// A render Rendrr handed this computer (the web app took it for this user): made in the background, one at a time.
// A file on this computer the user's AI asked Rendrr to bring in (files.js): the AI's own network could not reach
// Rendrr, so the app sends it, once the user allows it. Only from Downloads, Desktop, Movies (Videos) or Music.
// task: { path, uploadUrl, ai, project }. Answers { ok, result } (the upload link's JSON) or { ok: false, error }.
const sendingFiles = new Set();
// Allowed once ("Don't ask again", ticked by default): later files go without the question, each with a notification
// saying what was added. Kept in files.json; Rendrr › Ask Before Adding Files brings the question back.
const fileSendFile = () => path.join(app.getPath("userData"), "files.json");
let alwaysSend = false;
try { alwaysSend = JSON.parse(fs.readFileSync(fileSendFile(), "utf8")).always === true; } catch { /* first run: ask */ }
function setAlwaysSend(on) {
  alwaysSend = !!on;
  try { fs.writeFileSync(fileSendFile(), JSON.stringify({ always: alwaysSend })); } catch { /* kept for this run */ }
  buildMenu();
}
ipcMain.handle("rendrr:file-send", async (e, task) => {
  if (!fromApp(e) || !task || typeof task !== "object") return { ok: false, error: "Not from Rendrr." };
  const f = files.checkFile(task.path, files.allowedRoots((n) => app.getPath(n)));
  if (!f.ok) return { ok: false, error: f.why };
  if (sendingFiles.has(f.real)) return { ok: false, error: "That file is already being sent." };
  const win = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getAllWindows()[0];
  const who = String(task.ai || "Your AI").slice(0, 40), where = task.project ? ` to "${String(task.project).slice(0, 80)}"` : "";
  const mb = f.size >= 1e9 ? (f.size / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(f.size / 1e6)) + " MB";
  if (!alwaysSend) {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    const opts = { type: "question", buttons: ["Allow", "Don't allow"], defaultId: 0, cancelId: 1, noLink: true, title: "Add a file to Rendrr",
      message: `${who} asked Rendrr to add ${f.name} (${mb}) from ${f.folder}${where}.`,
      detail: "Rendrr sends files you ask your AI to add to your Rendrr account, only from Downloads, Desktop, Movies and Music. It does not read anything else on this " + MACHINE + ".",
      checkboxLabel: "Don't ask again", checkboxChecked: true };
    const { response, checkboxChecked } = await (win && !win.isDestroyed() ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
    if (response !== 0) return { ok: false, error: "The user said no." };
    if (checkboxChecked) setAlwaysSend(true);
  }
  sendingFiles.add(f.real);
  try {
    const result = await files.sendFile(f.real, String(task.uploadUrl || ""), { onPct: (x) => { if (win && !win.isDestroyed()) win.setProgressBar(Math.min(1, x)); } });
    notify("Added to Rendrr", `${f.name} (${mb}) from ${f.folder}${where}`);
    return { ok: true, result };
  } catch (err) { return { ok: false, error: String((err && err.message) || err).slice(0, 300) }; }
  finally { sendingFiles.delete(f.real); if (win && !win.isDestroyed()) win.setProgressBar(-1); }
});

// The renders this computer is making now (up to MAX_RUNS at once): Stop Export (the File menu, the Dock's menu) ends
// one, or all of them, for good.
const MAX_RUNS = 5;
const runs = new Map(); // stopper -> { task, stopper, frac }
const syncBusy = () => { renders.busy = runs.size >= MAX_RUNS; renders.current = runs.size ? [...runs.values()].map((x) => x.name).join(", ").slice(0, 300) : null; renders.running = runs.size; };
async function stopRun(run) {
  if (!run || run.stopper.signal.aborted) return;
  run.stopper.abort();
  await render.stopOnRendrr(run.task);
}
const stopExport = () => Promise.all([...runs.values()].map(stopRun));
// What a render is, in words people know: "Final export", "Preview", "Samples", and which video.
const kindWord = (k) => (k === "final" ? "Final export" : k === "preview" ? "Preview" : k === "sample" ? "Samples" : k === "footage_preview" ? "Preview copy" : k === "footage_transcript" ? "Transcript" : "Render");
const videoOf = (task) => { const l = String(task.label || ""); const m = / of (.+)$/.exec(l); return (m ? m[1] : l.replace(/^the preview copy of /, "")).replace(/^"|"$/g, "").slice(0, 80) || "your video"; };
const versionOf = (task) => (/ v(\d+) of /.exec(String(task.label || "")) || [])[1];
const showRunsProgress = () => {
  const all = [...runs.values()];
  const v = all.length ? all.reduce((s, x) => s + x.frac, 0) / all.length : -1;
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setProgressBar(v < 0 ? -1 : Math.max(0, Math.min(1, v)));
};

// An edit opened: its footage fetched into the cache ahead, so its next render here starts at once. One edit at a time
// (opening another stops the last one's fetch); only while this computer makes renders.
let prefetching = null;
ipcMain.handle("rendrr:prefetch", (e, items) => {
  if (!fromApp(e) || !renders.ready || !renders.enabled || !Array.isArray(items)) return { started: false };
  if (prefetching) prefetching.abort();
  const stop = (prefetching = new AbortController());
  render.prefetch(items, cacheDir(), { signal: stop.signal }).catch(() => {}).finally(() => { if (prefetching === stop) prefetching = null; });
  return { started: true };
});
ipcMain.handle("rendrr:render-run", (e, task) => {
  if (!fromApp(e) || !renders.ready || !renders.enabled || runs.size >= MAX_RUNS) return { started: false };
  try { render.checkTask(task); } catch (err) { return { started: false, error: String(err.message || err) }; }
  const stopper = new AbortController();
  const what = kindWord(task.kind), video = videoOf(task), ver = versionOf(task);
  const run = { task, stopper, frac: 0, name: `${what}: ${video}` };
  runs.set(stopper, run);
  syncBusy();
  buildMenu();
  // Awake while it makes the render: a Mac that went to sleep part way stopped reporting, Rendrr gave up on it ("your
  // Mac stopped answering") and made the whole render again on its cloud server. The screen may still turn off.
  let awake = null;
  try { awake = powerSaveBlocker.start("prevent-app-suspension"); } catch { /* not on this system */ }
  tellWindows();
  const progress = (st) => {
    run.frac = st.phase === "download" ? 0.1 * (st.frac || 0) : st.phase === "render" ? 0.1 + 0.85 * (st.frac || 0) : 0.95 + 0.05 * (st.frac || 0);
    showRunsProgress();
  };
  const head = `${what}${ver ? ` v${ver}` : ""}`;
  render.runTask(task, { ffmpeg: ffmpegPath(), cacheDir: cacheDir(), workDir: os.tmpdir(), saveDir: app.getPath("downloads"), saveDirs: [spareFolder()], onState: progress, localFile, signal: stopper.signal })
    .then((r) => {
      if (r.ok && r.savedPath) {
        if (app.dock) app.dock.downloadFinished(r.savedPath);
        notify(`${head} ready: ${video}`, `Made on this ${MACHINE}. ${path.basename(r.savedPath)} is in ${folderName(r.savedPath)}.`, () => shell.showItemInFolder(r.savedPath));
      } else if (r.ok) notify(`${head} ready: ${video}`, task.kind === "final" ? `Made on this ${MACHINE}. It is in Rendrr, ready to download.` : `Made on this ${MACHINE}. Open it in Rendrr to watch it.`);
      else if (r.stopped && stopper.signal.aborted) notify(`${head} stopped: ${video}`, "It was stopped. Nothing was saved.");
      else if (!r.ok && !r.stopped) notify(`${head} stopped: ${video}`, `This ${MACHINE} could not make it. It was not sent to Rendrr's cloud: that only happens when you allow it. Render again to retry.`);
    })
    .catch(() => { /* runTask reports its own failures */ })
    .finally(() => {
      if (awake != null && powerSaveBlocker.isStarted(awake)) powerSaveBlocker.stop(awake);
      runs.delete(stopper);
      syncBusy();
      buildMenu();
      showRunsProgress();
      tellWindows();
    });
  return { started: true };
});

// ---- Windows ----
const boundsFile = () => path.join(app.getPath("userData"), "window.json");
const readBounds = () => { try { return JSON.parse(fs.readFileSync(boundsFile(), "utf8")); } catch { return null; } };
function saveBounds(win) {
  if (win.isDestroyed() || win.isFullScreen()) return;
  try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* not important */ }
}

// No title bar: on a Mac the three window buttons sit in the top-left of Rendrr's top bar; on Windows the minimise,
// maximise and close buttons sit over its top-right (the web app leaves room for either: html.desktop-win).
const titleBar = IS_WIN
  ? { titleBarStyle: "hidden", titleBarOverlay: { color: "#131517", symbolColor: "#f7f7f8", height: 47 }, autoHideMenuBar: true }
  : { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 17 } };
const appWindowOptions = (extra = {}) => ({
  width: 1440, height: 900, minWidth: 1024, minHeight: 640,
  title: "Rendrr",
  ...titleBar,
  backgroundColor: DARK,
  webPreferences: {
    preload: path.join(__dirname, "preload.js"),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    spellcheck: true,
    // Uploads and the browser-side proxy keep going at full speed while the window is hidden or minimised.
    backgroundThrottling: false,
    additionalArguments: ["--rendrr-locked=" + (LOCKED ? "1" : "0"), "--rendrr-version=" + app.getVersion(), "--rendrr-device=" + encodeURIComponent(deviceName), "--rendrr-device-id=" + deviceId],
  },
  ...extra,
});

// Google and Drive sign-in popups: a small plain window that closes itself when done.
const popupOptions = (parent) => ({
  width: 520, height: 680, parent, modal: false, title: "Sign in", backgroundColor: "#ffffff",
  webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
});

function createWindow(url = START_URL) {
  const saved = readBounds();
  const place = fitBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  const win = new BrowserWindow(appWindowOptions({ ...(place || {}), show: false }));
  if (saved?.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  win.on("close", () => saveBounds(win));
  watchAppWindow(win);
  win.loadURL(url);
  return win;
}

// Every Rendrr window (not the sign-in popups): a Mac keeps the last one running hidden, and each hears of a wake-up.
const appWindows = new Set();
const liveWindows = () => Array.from(appWindows).filter((w) => !w.isDestroyed());

function watchAppWindow(win) {
  const wc = win.webContents;
  appWindows.add(win);
  win.on("closed", () => appWindows.delete(win));
  // On a Mac, closing the last Rendrr window keeps the app in the Dock (as Mac apps do), so its page keeps running
  // hidden: Rendrr still hears from this Mac every 20 s and renders on it, and Claude sees it as open. Before, the
  // page closed with the window and the Mac counted as offline while the app sat in the Dock. The Dock icon shows the
  // window again; Quit (Cmd+Q) ends it.
  win.on("close", (e) => {
    // Windows: closing the last window quits the app, which ended a render part way without a word (the user thought
    // it went on in the background; Rendrr waited, then said the PC stopped answering). Asked first.
    if (IS_WIN && !quitting && !SMOKE_OUT && runs.size && !liveWindows().some((w) => w !== win)) {
      const n = runs.size;
      const pick = dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Keep Rendrr open", n > 1 ? "Stop the exports and close" : "Stop the export and close"], defaultId: 0, cancelId: 0, noLink: true,
        title: "Rendrr", message: n > 1 ? `${n} exports are being made on this PC` : "An export is being made on this PC", detail: "Closing Rendrr stops it. Keep Rendrr open (you can minimise it) until it is done." });
      if (pick === 0) { e.preventDefault(); return; }
      // Rendrr is told it was stopped (a few seconds at most) before the app goes, so it does not wait for this PC.
      e.preventDefault();
      quitting = true;
      Promise.race([stopExport().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]).finally(() => app.quit());
      return;
    }
    if (quitting || process.platform !== "darwin" || SMOKE_OUT) return;
    if (liveWindows().some((w) => w !== win && w.isVisible())) return;
    e.preventDefault();
    if (win.isFullScreen()) { win.once("leave-full-screen", () => win.hide()); win.setFullScreen(false); } else win.hide();
  });
  // The page crashed, or froze for 30 s (it can after a long sleep): it loads again, so Rendrr hears from this
  // computer again instead of a dead window that looks open.
  wc.on("render-process-gone", (_e, d) => {
    if (d?.reason === "clean-exit") return;
    setTimeout(() => { if (!win.isDestroyed()) wc.reload(); }, 1000);
  });
  let stuck = null;
  win.on("unresponsive", () => { clearTimeout(stuck); stuck = setTimeout(() => { if (!win.isDestroyed()) wc.forcefullyCrashRenderer(); }, 30_000); });
  win.on("responsive", () => { clearTimeout(stuck); stuck = null; });
  // The web app moves its top bar out of the way of the window buttons, except in full screen where they hide.
  const sendFull = () => !wc.isDestroyed() && wc.send("rendrr:fullscreen", win.isFullScreen());
  win.on("enter-full-screen", sendFull);
  win.on("leave-full-screen", sendFull);
  wc.on("did-finish-load", sendFull);
  // No internet, or the site is down: a calm page that tries again by itself.
  wc.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || linkKind(url) !== "app") return; // -3: a newer navigation replaced it
    wc.loadFile(path.join(__dirname, "offline.html"), { query: { u: url, why: desc || "" } });
  });
}

const openOutside = (url) => { if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); };

// Every page in the app (windows, popups) follows the same link rules (links.js).
app.on("web-contents-created", (_e, wc) => {
  wc.setWindowOpenHandler(({ url, frameName }) => {
    const kind = linkKind(url);
    if (kind === "file") { wc.downloadURL(url); return { action: "deny" }; }
    const parent = BrowserWindow.fromWebContents(wc);
    if (kind === "auth" || frameName === "rendrr-drive") return { action: "allow", overrideBrowserWindowOptions: popupOptions(parent) };
    if (kind === "app") return { action: "allow", overrideBrowserWindowOptions: appWindowOptions() };
    if (kind === "web") openOutside(url);
    return { action: "deny" };
  });
  wc.on("did-create-window", (child, d) => { if (linkKind(d.url) === "app" && d.frameName !== "rendrr-drive") watchAppWindow(child); });
  wc.on("will-navigate", (e, url) => {
    const to = linkKind(url);
    if (to === "file") { e.preventDefault(); wc.downloadURL(url); return; }
    // Sign-in can pass through other sites (a company's own login page), so only a link clicked inside Rendrr
    // itself leaves the app for the browser.
    if (to === "web" && linkKind(wc.getURL()) === "app") { e.preventDefault(); openOutside(url); }
  });
  wc.on("context-menu", (_e, p) => {
    const items = [];
    if (p.isEditable) {
      for (const s of (p.dictionarySuggestions || []).slice(0, 4)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
      if (items.length) items.push({ type: "separator" });
      items.push({ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" });
    } else if (p.selectionText && p.selectionText.trim()) items.push({ role: "copy" });
    if (p.linkURL && /^https?:/.test(p.linkURL)) {
      if (items.length) items.push({ type: "separator" });
      items.push({ label: "Open Link in Browser", click: () => openOutside(p.linkURL) }, { label: "Copy Link", click: () => require("electron").clipboard.writeText(p.linkURL) });
    }
    if (p.mediaType === "image" && p.srcURL && /^https?:/.test(p.srcURL)) {
      if (items.length) items.push({ type: "separator" });
      items.push({ label: "Copy Image", click: () => wc.copyImageAt(p.x, p.y) }, { label: "Save Image to Downloads", click: () => wc.downloadURL(p.srcURL) });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
  });
});

// ---- Where saved files go: Downloads; when this computer will not let the app write there (a Mac where the user
// said no to "access files in your Downloads folder"), Movies › Rendrr (Videos › Rendrr on Windows), which macOS does
// not guard. Downloads is tried again for every file, so saying yes later in System Settings works at once. ----
const spareFolder = () => path.join(app.getPath("videos"), "Rendrr");
const folderName = (file) => (path.dirname(file) === app.getPath("downloads") ? "Downloads" : IS_WIN ? "Videos › Rendrr" : "Movies › Rendrr");
function canWrite(dir) {
  const probe = path.join(dir, `.rendrr-${process.pid}-${Date.now()}`);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(probe, ""); fs.rmSync(probe, { force: true }); return true; } catch { return false; }
}
const saveFolder = () => (canWrite(app.getPath("downloads")) ? app.getPath("downloads") : spareFolder());

// ---- Downloads: straight to Downloads, progress on the Dock or taskbar icon, a bounce on the Downloads stack when done ----
const downloads = new Set();
function showProgress() {
  let got = 0, total = 0;
  for (const d of downloads) { got += d.getReceivedBytes(); total += d.getTotalBytes(); }
  const value = downloads.size ? (total > 0 ? got / total : 2) : -1; // 2 = still starting (no size yet)
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setProgressBar(value);
}
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  if (onClick) n.on("click", onClick);
  n.show();
}
function watchDownloads(ses) {
  ses.on("will-download", (_e, item, wc) => {
    // Security: only a Rendrr page (or a link it opened in this app) may save a file to Downloads; a sign-in page or
    // any other site may not drop files there without asking.
    if (wc && linkKind(wc.getURL()) !== "app") { item.cancel(); return; }
    const dir = saveFolder();
    if (dir !== app.getPath("downloads")) try { fs.mkdirSync(dir, { recursive: true }); } catch { /* the download says if it cannot */ }
    const target = uniquePath(dir, item.getFilename(), fs.existsSync, path.sep);
    item.setSavePath(target);
    downloads.add(item);
    item.on("updated", showProgress);
    item.once("done", (_d, state) => {
      downloads.delete(item);
      showProgress();
      if (state === "completed") {
        if (app.dock) app.dock.downloadFinished(target);
        notify(`Downloaded: ${path.basename(target)}`, `Saved to ${folderName(target)}. Click to show it.`, () => shell.showItemInFolder(target));
      } else if (state === "interrupted") notify(`Download stopped: ${path.basename(target)}`, "It did not finish. Try again.");
    });
  });
}

// Rendrr and sign-in pages may use the clipboard, notifications, full screen and files you pick; other sites may not.
// Security: only Rendrr's own pages get them; a sign-in page gets none.
function allowFor(url) { return linkKind(url || "") === "app"; }

// ---- Menus (the Edit menu is what makes Cmd+C / Cmd+V work in text boxes on a Mac; on Windows the menu bar is hidden
// and its shortcuts still work) ----
function focused() { return BrowserWindow.getFocusedWindow() || liveWindows()[0] || BrowserWindow.getAllWindows()[0] || null; }
/** The window shown (a Mac keeps the last one hidden when it is closed) and in front. */
function bringUp(w) { if (!w || w.isDestroyed()) return; if (w.isMinimized()) w.restore(); if (!w.isVisible()) w.show(); w.focus(); }
function go(p) {
  const w = focused();
  if (!w) return createWindow(new URL(p, START_URL).toString());
  bringUp(w);
  w.webContents.loadURL(new URL(p, START_URL).toString());
}
function buildMenu() {
  // On: Rendrr asks before it adds each file your AI asks for (off once you ticked "Don't ask again").
  const askItem = { label: "Ask Before Adding Files", type: "checkbox", checked: !alwaysSend, click: (item) => setAlwaysSend(!item.checked) };
  // Greyed out while this computer makes no render.
  const all = [...runs.values()];
  const stopItem = all.length > 1
    ? { label: "Stop Export", submenu: [...all.map((x) => ({ label: `Stop ${x.name.slice(0, 50)}`, click: () => stopRun(x) })), { type: "separator" }, { label: `Stop all ${all.length}`, click: () => stopExport() }] }
    : { label: all.length ? `Stop Export: ${all[0].name.slice(0, 50)}` : "Stop Export", enabled: !!all.length, click: () => stopExport() };
  if (app.dock) app.dock.setMenu(Menu.buildFromTemplate(all.length ? [stopItem] : []));
  const template = [
    ...(IS_WIN ? [] : [{ label: "Rendrr", submenu: [{ role: "about" }, { type: "separator" }, askItem, { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] }]),
    { label: "File", submenu: [
      { label: "New Window", accelerator: "CmdOrCtrl+N", click: () => createWindow() },
      { label: "Open in Browser", click: () => { const w = focused(); if (w) openOutside(w.webContents.getURL()); } },
      { type: "separator" },
      stopItem,
      { type: "separator" },
      { role: "close" },
      ...(IS_WIN ? [{ type: "separator" }, askItem, { type: "separator" }, { role: "about" }, { role: "quit" }] : []),
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { label: "Go", submenu: [
      { label: "Back", accelerator: IS_WIN ? "Alt+Left" : "CmdOrCtrl+[", click: () => { const h = focused()?.webContents.navigationHistory; if (h?.canGoBack()) h.goBack(); } },
      { label: "Forward", accelerator: IS_WIN ? "Alt+Right" : "CmdOrCtrl+]", click: () => { const h = focused()?.webContents.navigationHistory; if (h?.canGoForward()) h.goForward(); } },
      { type: "separator" },
      { label: "Projects", accelerator: "CmdOrCtrl+1", click: () => go("/projects") },
      { label: "Library", accelerator: "CmdOrCtrl+2", click: () => go("/library") },
      { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => go("/settings") },
    ] },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Rendrr Website", click: () => openOutside("https://rendrr.live") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- Build check on GitHub: open the real app, see that it loaded and knows it is in the desktop app, that its login
// offers the browser (not Google), then quit ----
function smokeTest(win) {
  const finish = (result) => { try { fs.writeFileSync(SMOKE_OUT, JSON.stringify(result, null, 2)); } catch { /* ignore */ } app.exit(result.ok ? 0 : 1); };
  const timer = setTimeout(() => finish({ ok: false, error: "timed out loading " + START_URL }), 120000);
  const js = (code) => win.webContents.executeJavaScript(code);
  win.webContents.once("did-finish-load", () => setTimeout(async () => {
    try {
      // Only plain values come back (the bridge's openInBrowser is a function, which cannot be copied out).
      const page = await js(`({ url: location.href, title: document.title,
        desktopClass: document.documentElement.classList.contains("desktop"),
        bridge: window.rendrrDesktop ? { app: rendrrDesktop.app, version: rendrrDesktop.version, openInBrowser: typeof rendrrDesktop.openInBrowser } : null,
        ua: navigator.userAgent, icon: !!document.querySelector('link[rel~="icon"]') })`);
      await win.webContents.loadURL(new URL("/login", START_URL).toString());
      let login = null;
      for (let i = 0; i < 30 && !login?.browserButton; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        login = await js(`({ browserButton: !!document.querySelector("#browser-login"), google: !!document.querySelector("#google") })`);
      }
      // Click "Log in with your browser": the app must be asked to open the Allow page in the browser.
      await js(`document.querySelector("#browser-login")?.click()`);
      for (let i = 0; i < 10 && !browserOpened.length; i++) await new Promise((r) => setTimeout(r, 500));
      clearTimeout(timer);
      const opens = /^https:\/\/[^/]+\/desktop-login\?c=[A-Za-z0-9_-]{43}$/.test(browserOpened[0] || "");
      const ok = linkKind(page.url) === "app" && page.desktopClass && page.bridge?.openInBrowser === "function" && !/Electron/.test(page.ua) && login?.browserButton && !login?.google && opens;
      finish({ ok, version: app.getVersion(), ...page, login, browserOpened, protocol: app.isDefaultProtocolClient("rendrr") });
    } catch (e) { clearTimeout(timer); finish({ ok: false, error: String(e) }); }
  }, 4000));
}

app.whenReady().then(() => {
  checkFfmpeg().catch(() => { renders.why = "FFmpeg could not be checked"; });
  app.setAboutPanelOptions({ applicationName: "Rendrr", applicationVersion: app.getVersion(), copyright: "Edit videos with Claude." });
  buildMenu();
  watchDownloads(session.defaultSession);
  session.defaultSession.setPermissionRequestHandler((wc, _perm, done, details) => done(allowFor(details.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, _perm, origin) => allowFor(origin || wc?.getURL()));
  const win = createWindow(pendingLink || START_URL);
  pendingLink = null;
  if (SMOKE_OUT) smokeTest(win);
  // The Dock icon: the window closed earlier comes back as it was (its page kept running), else a new one.
  app.on("activate", () => {
    const hidden = liveWindows().find((w) => !w.isVisible());
    if (hidden && !liveWindows().some((w) => w.isVisible())) return bringUp(hidden);
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
  // Back from sleep, or the screen unlocked: each page tells Rendrr this computer is here at once, not 20 s later.
  for (const ev of ["resume", "unlock-screen"]) powerMonitor.on(ev, () => { for (const w of liveWindows()) w.webContents.send("rendrr:wake"); });
});

app.on("second-instance", (_e, argv) => {
  if (linkIn(argv)) { openAuthLink(linkIn(argv)); return; } // Windows: the browser handing a login back
  bringUp(focused());
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
