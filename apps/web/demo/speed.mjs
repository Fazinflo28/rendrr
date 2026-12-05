// The editor's speed on a long edit: time to the first frame, seek time, and playback (frames a second, slow frames,
// how much of the video really played). Makes a 3 minute 720p test video like the preview copies (ffmpeg), serves it
// with byte ranges at about 20 Mbps, opens a 2:41 edit with 68 clips and 25 comments (BIG=1, the default) and plays
// 8 s. Runs on the demo build (node demo/build.mjs first) in Playwright's Chromium.
//   node demo/speed.mjs [demo.html] [label]     (from apps/web; CPU=4 slows the page 4x like a busy laptop)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import http from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "..");
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright-core", { paths: [web, ...(process.env.NODE_PATH || "").split(":").filter(Boolean)] }));
const fs = { readFileSync };
const html = readFileSync(process.argv[2] || join(here, "dist", "rendrr-preview.html")); const label = process.argv[3] || "";
const media = "/tmp/rendrr-speed-proxy.mp4";
if (!existsSync(media)) execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=48000", "-t", "180",
  "-c:v", "libx264", "-preset", "veryfast", "-b:v", "2M", "-maxrate", "2500k", "-bufsize", "4M", "-g", "15", "-keyint_min", "15", "-sc_threshold", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", media]);
const vid = readFileSync(media);
if (process.env.BIG === undefined) process.env.BIG = "1";
let bytes = 0, reqs = 0, open = 0, maxOpen = 0;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/proxy.mp4')) {
    reqs++; open++; maxOpen = Math.max(maxOpen, open); res.on('close', () => open--);
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : vid.length - 1;
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(m ? { 'content-range': `bytes ${a}-${b}/${vid.length}` } : {}) });
    // paced like a 20 Mbps link with 40 ms latency
    let pos = a; const step = 64 * 1024, perMs = 20e6 / 8 / 1000;
    const send = () => { if (res.destroyed) return; if (pos > b) return res.end(); const n = Math.min(step, b - pos + 1); res.write(vid.subarray(pos, pos + n)); bytes += n; pos += n; setTimeout(send, n / perMs); };
    setTimeout(send, 40); return;
  }
  res.setHeader('content-type', 'text/html'); res.end(html);
}).listen(0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await (async () => {
  const args = ['--autoplay-policy=no-user-gesture-required', ...(process.env.XARGS ? process.env.XARGS.split(' ') : [])];
  const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args }).catch(() => chromium.launch({ args }));
  const page = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const port = server.address().port;
  await page.goto(`http://localhost:${port}/`); await sleep(800);
  await page.evaluate(() => globalThis.__rendrrNav.go('/library')); await sleep(500);
  const email = page.locator('input[type="email"]').first();
  if (await email.count()) { await email.fill('you@example.com'); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(800); }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: (20e6) / 8, uploadThroughput: 5e6 / 8 });
  await page.evaluate((u) => { globalThis.__rendrrDemoMedia = u; }, `http://localhost:${port}/proxy.mp4`);
  if (process.env.BIG) await page.evaluate(() => {
    globalThis.__rendrrDemoProjectHook = (p) => {
      const D = 170, words = p.transcript.flatMap((l) => l.words).filter((w) => w.t < D);
      const v1 = [], a1 = []; for (let t = 0, i = 0; t < D; t += 2.5, i++) { const e = Math.min(D, t + 2.5); v1.push({ id: "vc" + i, start: t, end: e, label: "Clip " + (i + 1) }); a1.push({ id: "d" + i, start: t, end: e, label: "Dialogue" }); }
      const v3 = p.transcript.filter((l) => l.start < D).map((l, i) => ({ id: "cap" + i, lineId: l.id, kind: "caption", start: l.start, end: +(l.start + 4.2).toFixed(2), label: l.words.slice(0, 3).map((w) => w.text).join(" ") }));
      const cut = words.filter((_, i) => i % 7 === 3).map((w) => w.id);
      const comments = Array.from({ length: 25 }, (_, i) => ({ id: "c" + i, time: 3 + i * 6, text: "Note " + i, author: "You", at: Date.now() - 1e6, resolved: false }));
      return { ...p, comments, timeline: { ...p.timeline, duration: D, cut, tracks: { ...p.timeline.tracks, v1, a1, v3, a2: [{ ...p.timeline.tracks.a2[0], start: 0, end: D }] } } };
    };
  });
  if (process.env.CPU) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU });
  await page.evaluate(() => { window.__lt = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ entryTypes: ['longtask'] }); });
  bytes = 0; reqs = 0; maxOpen = 0;
  const t0 = Date.now();
  await page.evaluate(() => globalThis.__rendrrNav.go('/editor/p5'));
  await page.waitForFunction(() => { const v = document.querySelector("video[data-on='1']"); return v && v.readyState >= 2; }, null, { timeout: 60000, polling: 10 });
  const firstFrame = Date.now() - t0;
  const bytesAtFirst = bytes;
  await sleep(4000);
  const bytes4s = bytes, reqs4s = reqs;
  // seeks (paused)
  const seeks = [];
  for (const t of [40, 95, 12, 150, 70, 130]) {
    const ms = await page.evaluate(async (t) => {
      const el = document.querySelector("video[data-on='1']");
      const s = performance.now(); const got = new Promise((r) => { el.addEventListener('seeked', () => r(), { once: true }); setTimeout(r, 10000); });
      window.__rendrrSeek(t); await got;
      return performance.now() - s;
    }, t);
    seeks.push(Math.round(ms));
  }
  // playback 8 s from 20 s
  if (process.env.CSS) await page.addStyleTag({ content: process.env.CSS });
  await page.evaluate(() => window.__rendrrSeek(20)); await sleep(1500);
  if (process.env.TRACE) { await page.context().browser().startTracing(page, { path: '/tmp/rendrr-speed-trace.json', categories: ['disabled-by-default-devtools.timeline.invalidationTracking','devtools.timeline','disabled-by-default-devtools.timeline','blink','cc','gpu','viz'] }); }
  const painted = {}; if (process.env.LAYERS) { await cdp.send('LayerTree.enable'); cdp.on('LayerTree.layerPainted', (e) => { const k = e.layerId + ' ' + e.clip.width + 'x' + e.clip.height + '@' + e.clip.x + ',' + e.clip.y; painted[k] = (painted[k] || 0) + 1; }); }
  const play = await page.evaluate(async () => {
    const v = document.querySelector("video[data-on='1']");
    const q0 = v.getVideoPlaybackQuality(); window.__lt = 0; window.__js = performance.now();
    document.querySelector('.tl-bar button[aria-label="Play"]').click();
    const gaps = []; let last = performance.now(); const end = last + 8000;
    await new Promise((r) => { const f = (n) => { gaps.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
    const q1 = v.getVideoPlaybackQuality();
    const head = window.__rendrrPlayhead(); const parts = document.querySelectorAll('.track.v1 .clip').length; const dur = document.querySelector('.tc-ro')?.textContent;
    document.querySelector('.tl-bar button[aria-label="Pause"]')?.click();
    gaps.sort((a, b) => a - b);
    return { frames: gaps.length, fps: +(gaps.length / 8).toFixed(1), slow: gaps.filter((g) => g > 34).length, p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), max: +gaps[gaps.length - 1].toFixed(1), dropped: q1.droppedVideoFrames - q0.droppedVideoFrames, decoded: q1.totalVideoFrames - q0.totalVideoFrames, longTaskMs: Math.round(window.__lt), playhead: +head.toFixed(2), parts, dur };
  });
  if (process.env.TRACE) await page.context().browser().stopTracing();
  if (process.env.LAYERS) console.log(Object.entries(painted).sort((a, b) => b[1] - a[1]).slice(0, 15));
  console.log(JSON.stringify({ label, firstFrameMs: firstFrame, mbBeforeFirstFrame: +(bytesAtFirst / 1e6).toFixed(1), mbFirst4s: +(bytes4s / 1e6).toFixed(1), videoRequests4s: reqs4s, maxParallel: maxOpen, seeksMs: seeks, seekAvg: Math.round(seeks.reduce((a, x) => a + x, 0) / seeks.length), play, errors: errors.slice(0, 3) }));
  await b.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
