// Recreate (reanimate's port) in the editor: the Reference monitor of an edit with a reference video has a Breakdown tab;
// Break it down measures the reference (its progress, then its timeline: cuts with their whips, the text with its
// entrance, the sound hit, the captions in one line); Check my edit marks each row (a cut 0.2 s late, a sound missing),
// lists what is only in the edit, and says how the preview's frames compare. Runs on the demo build (node demo/build.mjs
// first) in Playwright's Chromium.   node demo/recreate-breakdown.mjs   (from apps/web)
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
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base + "/"); await sleep(600);
await page.evaluate(() => globalThis.__rendrrNav.go("/projects")); await sleep(500);
const email = page.locator('input[type="email"]').first();
if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(900); }
// An edit with a reference video attached (as set_reference or the editor keeps it).
const pid = await page.evaluate(async () => {
  const ps = await globalThis.__demoApi.listProjects(); const p = (Array.isArray(ps) ? ps : ps.projects || [])[0];
  const vs = await globalThis.__demoApi.listVideos(); const ref = vs.find((v) => v.id !== p.videoId) || vs[0];
  await globalThis.__demoApi.updateProject(p.id, { reference: { kind: "video", id: ref.id, name: "Skydo ad" } });
  return p.id;
});
await page.evaluate((id) => globalThis.__rendrrNav.go("/editor/" + id), pid); await sleep(1500);

check(await page.locator("#breakdown-tab").count() === 1, "the Reference monitor has a Breakdown tab for a reference video");
await page.locator("#breakdown-tab").click(); await sleep(400);
check(/Break the reference down into a timeline/.test(await page.locator("#breakdown").innerText()) && await page.locator("#breakdown-start").count() === 1, "not broken down yet: it says what it does, and Break it down");
await page.locator("#breakdown-start").click(); await sleep(300);
check(/Breaking it down… \d+%/.test(await page.locator("#breakdown").innerText()), "while it measures: its progress");
await page.locator("#breakdown-counts").waitFor({ timeout: 8000 });
check((await page.locator("#breakdown-counts").innerText()) === "3 cuts · 1 texts · 0 camera · 1 sounds · 3 caption chunks", `then its timeline, counted (${await page.locator("#breakdown-counts").innerText()})`);
const rows = page.locator("#breakdown .bd-row[data-row]");
check(await rows.count() === 5, `a row per cut, text and sound (${await rows.count()})`);
check(/cut with a whip \(120 ms\)/.test(await rows.nth(0).innerText()) && /0?0:02/.test(await rows.nth(0).innerText()), `a cut with its whip, at its time (${(await rows.nth(0).innerText()).replace(/\s+/g, " ")})`);
check(/text at the middle.*in slide 300 ms ease-out/.test((await page.locator('#breakdown .bd-row[data-row="T1"]').innerText()).replace(/\s+/g, " ")), "the text with its entrance and easing");
check(/3 chunks, a new one every 0\.5\ds/.test(await page.locator("#breakdown-captions").innerText()), "the captions in one line");
await rows.nth(1).click(); await sleep(200);
check(errors.length === 0, "a row jumps the player there (no error)");

await page.locator("#breakdown-check").click();
await page.locator("#breakdown-result").waitFor({ timeout: 5000 });
const sum = (await page.locator("#breakdown-result").innerText()).replace(/\s+/g, " ");
check(/^3 match · 1 off · 1 missing · 1 extra/.test(sum), `Check my edit: how it stands (${sum.slice(0, 80)})`);
check(/Preview frames: 1 of 2 cuts on time, 42\.0% of pixels differ/.test(sum), "and the preview's frames");
check(/✗ \+0\.20s/.test(await page.locator("#breakdown .bd-row.fail").first().innerText()), "a row that is off says by how much");
check(await page.locator("#breakdown .bd-row.missing").count() === 1, "a missing one is marked");
check(/Only in your edit: cut/.test(await page.locator("#breakdown .bd-row.extra").innerText()), "what is only in the edit is listed");
check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "nothing wider than the window");
await page.screenshot({ path: join(web, "demo", "dist", "recreate-breakdown.png") });
check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
