// Exports running: every render still going (started here, by the AI, on another computer), each with Stop, and Stop
// all; hidden when nothing runs. Runs on the demo build (node demo/build.mjs first).   node demo/runs.mjs   (from apps/web)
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
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f().catch(() => false)) return true; await sleep(150); } return false; };

for (const vp of [{ width: 1440, height: 900, name: "desktop" }, { width: 390, height: 844, name: "phone" }]) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    globalThis.__demoActive = [
      { id: "a1", projectId: "p1", name: "Video 6", kind: "final", version: 4, by: "claude", status: "running", percent: 69, stepName: "Captions", on: "cloud", device: null, platform: null },
      { id: "a2", projectId: "p2", name: "Video 5", kind: "final", version: 2, by: "claude", status: "queued", percent: 0, stepName: null, on: "cloud", device: null, platform: null },
      { id: "a3", projectId: "p3", name: "Video 7", kind: "preview", version: 3, by: "user", status: "running", percent: 22, stepName: "Rendering", on: "mac", device: "Ronnii's MacBook", platform: "mac" },
    ];
  });
  await page.goto(`http://localhost:${server.address().port}/`); await sleep(800);
  check(await page.locator("#runs-show").count() === 0, `${vp.name}: logged out, nothing shows`);
  await page.evaluate(() => globalThis.__rendrrNav.go("/projects")); await sleep(500);
  await page.locator('input[type="email"]').first().fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456");
  check(await until(() => page.locator("#runs-show").isVisible()), `${vp.name}: "3 exports running" pill shows`);
  check((await page.locator("#runs-show").textContent()).includes("3 running"), `${vp.name}: says how many`);
  await page.locator("#runs-show").click();
  check(await until(() => page.locator("#runs").isVisible()), `${vp.name}: the list opens`);
  check(await page.locator(".runs-i").count() === 3, `${vp.name}: one row each`);
  const box = await page.locator("#runs").boundingBox();
  check(box.x >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height, `${vp.name}: fits on screen`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${vp.name}: no sideways scroll`);
  await page.screenshot({ path: `/tmp/claude-0/-home-user/230f0c93-7870-544b-bf1d-21af02db1462/scratchpad/runs-${vp.name}.png` });
  await page.locator(".runs-i").first().locator(".runs-stop").click();
  check(await until(async () => (await page.locator(".runs-i").count()) === 2), `${vp.name}: Stop takes it off the list`);
  check(await page.evaluate(() => (globalThis.__demoStopped || []).includes("a1")), `${vp.name}: that render was stopped`);
  await page.locator("#runs-stop-all").click();
  check(await until(async () => (await page.locator("#runs, #runs-show").count()) === 0), `${vp.name}: Stop all stops the rest and the list goes`);
  check(!errors.length, `${vp.name}: no page errors ${errors.join(" | ")}`);
  await page.close();
}
await browser.close(); server.close();
if (fails.length) { console.log(`${fails.length} failed`); process.exit(1); }
