// The Download page (/download): two cards in the middle, Mac and Windows, each with its logo, version and a download
// button that points at the API's newest installer for that computer; the card for this computer is lit up; a small
// link gets the other chip; the top bar (logged out) and the profile menu (logged in) lead there; inside the Rendrr
// app a download opens in the computer's browser. Desktop and phone width, screenshots in demo/dist.
// Runs on the demo build (node demo/build.mjs first).   node demo/download-page.mjs   (from apps/web)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "..");
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright-core", { paths: [web, ...(process.env.NODE_PATH || "").split(":").filter(Boolean)] }));
const html = readFileSync(join(here, "dist", "rendrr-preview.html"));
const server = createServer((_req, res) => { res.setHeader("content-type", "text/html"); res.end(html); }).listen(0);
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function open({ ua = MAC, w = 1280, h = 860, desktop = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, userAgent: ua });
  await ctx.addInitScript((desktop) => {
    globalThis.__opened = [];
    if (desktop) window.rendrrDesktop = Object.freeze({ app: "mac", version: "9.9.9", openInBrowser: (u) => globalThis.__opened.push(u) });
  }, desktop);
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/download"); await sleep(1200);
  return { ctx, page, errors };
}

try {
  // A Mac browser on the page.
  const { ctx, page, errors } = await open();
  check(await page.locator("#download-page").count() === 1, "the Download page opens at /download");
  check(await page.locator(".dl-card").count() === 2, "two cards: Mac and Windows");
  check(await page.locator('#dl-mac [role="img"][aria-label="Apple"] svg').count() === 1, "the Mac card has the Apple logo");
  check(await page.locator('#dl-windows [role="img"][aria-label="Windows"] svg').count() === 1, "the Windows card has the Windows logo");
  check((await page.locator("#dl-mac-btn").textContent()).includes("Download for Mac"), "Mac button says Download for Mac");
  check((await page.locator("#dl-windows-btn").textContent()).includes("Download for Windows"), "Windows button says Download for Windows");
  const href = (sel) => page.locator(sel).getAttribute("href");
  check((await href("#dl-mac-btn")).endsWith("/download/mac/apple"), "Mac button gets the Apple chip installer");
  check((await href("#dl-mac-alt")).endsWith("/download/mac/intel"), "Intel link gets the Intel installer");
  check((await href("#dl-windows-btn")).endsWith("/download/windows/x64"), "Windows button gets the x64 installer");
  check((await href("#dl-windows-alt")).endsWith("/download/windows/arm64"), "Arm link gets the Arm installer");
  check(/Version \d/.test(await page.locator("#dl-mac .dl-ver").textContent()), "Mac card shows the newest version");
  check(/Version \d/.test(await page.locator("#dl-windows .dl-ver").textContent()), "Windows card shows the newest version");
  check(await page.locator("#dl-mac.mine").count() === 1 && await page.locator("#dl-windows.mine").count() === 0, "a Mac lights up the Mac card");
  const boxes = await page.locator(".dl-card").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width })));
  check(Math.abs(boxes[0].y - boxes[1].y) < 2, "the cards sit side by side");
  const mid = (boxes[0].x + boxes[1].x + boxes[1].w) / 2;
  check(Math.abs(mid - 1280 / 2) < 24, "the cards are centred on the screen");
  await page.locator("#dl-mac .dl-steps summary").click(); await sleep(200);
  check(await page.locator("#dl-mac .dl-steps ol li").count() === 4, "Mac install steps open");
  await page.screenshot({ path: join(here, "dist", "download-mac.png") });
  check(errors.length === 0, "no page errors (" + errors.join("; ") + ")");
  // Logged out: the top bar has Download. (Reload at /explore: the demo keeps the address it was opened at.)
  await page.goto(base + "/explore"); await sleep(1200);
  check(await page.locator("#download-btn").count() === 1, "logged out, the top bar has Download");
  await page.locator("#download-btn").click(); await sleep(500);
  check(await page.locator("#download-page").count() === 1, "the top bar Download opens the page");
  await page.screenshot({ path: join(here, "dist", "download-loggedout.png") });
  // Logged in: the profile menu leads there.
  await page.evaluate(() => globalThis.__rendrrNav.go("/projects")); await sleep(500);
  const email = page.locator('input[type="email"]').first();
  if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(900); }
  await page.locator("#profile").click(); await sleep(200);
  check(await page.locator('[data-menu="Download app"]').count() === 1, "logged in, the profile menu has Download app");
  await page.locator('[data-menu="Download app"]').click(); await sleep(500);
  check(await page.locator("#download-page").count() === 1, "Download app opens the page");
  await ctx.close();

  // A Windows browser lights up the Windows card.
  const w = await open({ ua: WIN });
  check(await w.page.locator("#dl-windows.mine").count() === 1 && await w.page.locator("#dl-mac.mine").count() === 0, "a Windows PC lights up the Windows card");
  await w.page.screenshot({ path: join(here, "dist", "download-windows.png") });
  await w.ctx.close();

  // Phone width: the cards stack, no sideways scroll.
  const p = await open({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", w: 390, h: 844 });
  const pb = await p.page.locator(".dl-card").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().y));
  check(pb[1] > pb[0] + 100, "on a phone the cards stack");
  check(await p.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "on a phone nothing scrolls sideways");
  check(await p.page.locator(".dl-card.mine").count() === 0, "a phone lights up no card");
  await p.page.screenshot({ path: join(here, "dist", "download-phone.png"), fullPage: true });
  await p.ctx.close();

  // Inside the Rendrr app: a download opens in the computer's browser.
  const d = await open({ desktop: true });
  await d.page.locator("#dl-windows-btn").click(); await sleep(300);
  const opened = await d.page.evaluate(() => globalThis.__opened);
  check(opened.length === 1 && opened[0].endsWith("/download/windows/x64"), "inside the app the download opens in the browser");
  await d.ctx.close();
} finally {
  await browser.close(); server.close();
}
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
