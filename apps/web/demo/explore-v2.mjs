// Explore as in the approved round 2 mock: the featured row, Make edits in one click, the EXPLORE title with the
// Rendrr presets / Community switch on its right, cards with their publisher, and Claude with Rendrr at the bottom.
// A category from the header switches the page in place (its name and line, a dense wall of tall cards, nothing
// else), keeps the side that was picked, and Explore returns to the home layout. Phones show every card's details and never
// scroll sideways. Runs on the demo build (node demo/build.mjs first).   node demo/explore-v2.mjs   (from apps/web)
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
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch({ executablePath: "/tmp/chromium" })).catch(() => chromium.launch());
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f().catch(() => false)) return true; await sleep(150); } return false; };
const go = (page, to) => page.evaluate((p) => globalThis.__rendrrNav.go(p), to);

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base + "/"); await sleep(800);
await go(page, "/library"); await sleep(500);
const email = page.locator('input[type="email"]').first();
if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(800); }
await go(page, "/explore");
check(await until(async () => (await page.locator("#ex-featured .xf-card").count()) === 3), "Explore opens with three featured cards");
check(await page.locator("#ex-featured .xf-card").first().locator(".xf-new").count() === 1 && await page.locator("#feat-recreate").isVisible(), "the first one is tagged New and has Recreate this style");
check(await page.locator("#ex-featured .xf-card.small .xf-btn").count() === 0, "the other two have a title and a line only");
check(await page.locator("#oc-title").isVisible(), "then Make edits in one click");
const order = await page.evaluate(() => ["#ex-featured", "#oc-title", "#ex-head", "#style-wall", "#claude-showcase"].map((s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1));
check(order.every((y, i) => y >= 0 && (i === 0 || y > order[i - 1])), `featured, one click, the EXPLORE title, the wall, then Claude with Rendrr (${order.map(Math.round).join(", ")})`);
const head = await page.evaluate(() => { const h = document.querySelector("#ex-head"); const t = h.querySelector("#ex-title").getBoundingClientRect(); const s = h.querySelector("#explore-switch").getBoundingClientRect(); return { title: h.querySelector("#ex-title").textContent, sub: h.querySelector("#ex-sub").textContent, right: s.left > t.right }; });
check(head.title === "Explore" && /Recreate/.test(head.sub) && head.right, "the EXPLORE title has its line and the switch on its right");
const card = page.locator("#style-wall .gcard").first();
check(/Rendrr/.test(await card.locator(".xc-pub").innerText()) && await card.locator(".xc-seal").count() === 1, "a Rendrr preset card shows Rendrr with the verified seal");
check(await card.locator(".vc-ti").count() === 1 && await card.locator(".vc-st").count() === 1 && /Recreate/.test(await card.locator("[data-use-style]").innerText()), "and its title, numbers and a Recreate button");
const box = await card.boundingBox(); check(box && box.width > box.height, "Explore's cards are wide");
check(await card.locator(".gtop").evaluate((e) => getComputedStyle(e).opacity) === "0", "its details wait for the pointer");
await card.hover(); await sleep(500);
check(await card.locator(".gtop").evaluate((e) => getComputedStyle(e).opacity) === "1", "and show on hover");

// Community: the real authors, no seal, Recreate on each free card.
await page.locator("#side-community").click();
check(await until(async () => (await page.locator("#explore-wall .gcard").count()) > 0), "Community shows the published videos");
const g = page.locator("#explore-wall .gcard").first();
const author = (await g.locator(".xc-pub b").textContent()).trim();
check(author.length > 0 && author !== "Rendrr" && await g.locator(".xc-seal").count() === 0, `a community card shows its author (${author})`);
check(await page.locator("#explore-wall [data-recreate]").first().innerText().then((t) => /Recreate/.test(t)), "free videos say Recreate");
check(await page.locator("#price-filter").isVisible() && await page.locator("#publish-video").isVisible(), "sort, Free and Premium, and Publish a video stay");

// A category switches the page in place and keeps the side.
await page.locator('.topnav [data-cat="ads"]').click();
check(await until(async () => (await page.locator("#ex-title").textContent()).trim() === "Ads"), "Ads in the header turns the page into Ads");
check(/Hooks/.test(await page.locator("#ex-sub").innerText()), "with the category's line");
check(await page.locator("#ex-featured").count() === 0 && await page.locator("#oc-title").count() === 0 && await page.locator("#claude-showcase").count() === 0, "the featured row, one click and Claude sections hide");
check(await page.locator("#explore-switch").getAttribute("data-side") === "community", "the side picked stays");
check(await until(async () => (await page.locator("#explore-wall.cat .gcard").count()) > 0), "the wall is the category's dense wall");
const tb = await page.locator("#explore-wall .gcard").first().boundingBox(); check(tb && tb.height > tb.width, "of tall cards");
await page.locator("#side-presets").click();
check(await until(async () => (await page.locator("#style-wall.cat .gcard").count()) > 0), "Rendrr presets show as tall cards too");
// (The demo keeps its route in memory, so the header's Explore stands in for Back; the real app's routes are unchanged.)
await page.locator(".topnav .nav", { hasText: "Explore" }).first().click();
check(await until(async () => (await page.locator("#ex-featured").count()) === 1 && (await page.locator("#ex-title").textContent()).trim() === "Explore"), "Explore in the header returns to the home layout");

// Phone: no sideways scroll, every card shows who made it and Recreate.
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
phone.on("pageerror", (e) => errors.push(e.message));
await phone.goto(base + "/"); await sleep(800);
for (const r of ["/explore", "/create/talking-head"]) {
  await go(phone, r); await until(async () => (await phone.locator("#style-wall .gcard").count()) > 0); await sleep(600);
  const wide = await phone.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("main.main")?.scrollWidth || 0));
  check(wide <= 390, `${r} on a phone does not scroll sideways (${wide}px)`);
  const c = phone.locator("#style-wall .gcard").first();
  check(await c.locator(".gtop").evaluate((e) => getComputedStyle(e).opacity) === "1" && await c.locator("[data-use-style]").isVisible(), `${r} on a phone shows the card's publisher and Recreate`);
}

check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close(); server.close();
if (fails.length) { console.log(`${fails.length} failed`); process.exit(1); }
console.log("all passed");
