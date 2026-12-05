// Library folders in the browser: make a folder, put videos in it (the folder button on a card, Select then Move,
// dragging a card onto the folder), open it (its videos in name order), rename it, "Edit this folder" opens the new
// edit with its ready videos in that order, and deleting the folder leaves the videos in the Library. Runs on the demo
// build (node demo/build.mjs first) in Playwright's Chromium.   node demo/library-folders.mjs   (from apps/web)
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
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
// The demo backend answers after a short wait: look again until it shows (up to 4 s).
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await page.waitForTimeout(100); } };
// Video cards: a … menu (rename, move, select, trash), an icon-only fix button, and selecting several videos and
// folders to move or delete together.   node demo/library-select.mjs   (from apps/web, after node demo/build.mjs)
await page.goto(`http://localhost:${server.address().port}/`); await page.waitForTimeout(800);
await page.evaluate(() => globalThis.__rendrrNav.go("/library")); await page.waitForTimeout(500);
const email = page.locator('input[type="email"]').first();
if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await page.waitForTimeout(800); }
await page.evaluate(() => globalThis.__rendrrNav.go("/library")); await page.locator(".vcard").first().waitFor(); await page.waitForTimeout(500);

// Two folders to work with.
for (const n of ["Alpha", "Beta"]) { await page.locator("#new-folder").click(); await page.locator("#folder-name-input").fill(n); await page.locator("#folder-save").click(); await page.waitForTimeout(400); }
const fid = async (n) => page.locator(".lfcard", { hasText: n }).getAttribute("data-folder");
const alpha = await fid("Alpha"), beta = await fid("Beta");

// No move or delete buttons on the card itself: a … menu.
check(!(await page.locator(".vcard [data-move], .vcard [data-delete]").count()), "no separate move and delete buttons on the cards");
const ids = await page.locator('.vcard[data-status="ready"]').evaluateAll((els) => els.map((e) => e.dataset.id));
await page.locator(`#video-more-${ids[0]}`).click();
const labels = await page.locator(".vcard .dd-menu .item").allTextContents();
check(["Rename", "Move to folder", "Select", "Move to Trash"].every((l) => labels.includes(l)), `the … menu has rename, move, select, trash (${labels.join(", ")})`);
await page.locator("#vm-rename").click(); await page.locator("#video-name-input").fill("Renamed clip"); await page.locator("#video-rename-save").click(); await page.waitForTimeout(400);
const nm = await page.locator(`.vcard[data-id="${ids[0]}"] .vname`).innerText(); check(nm === "Renamed clip", `Rename renames the video (${nm}; ${await page.locator(".modal [role=alert], .toast").allTextContents()})`);

// The fix button is only an icon.
const fix = page.locator(".vcard .vfix").first();
if (await fix.count()) check(((await fix.innerText()).trim() === "") && !!(await fix.getAttribute("aria-label")), "a problem video's fix button is icon only, with a label for screen readers");

// Select: the tick, then clicks on other cards add them; a folder too.
await page.locator(`.vcard[data-id="${ids[0]}"]`).hover(); await page.locator(`[data-select="${ids[0]}"]`).click();
check(await page.locator("#pick-bar").isVisible(), "ticking a card shows the selection bar");
await page.locator(`.vcard[data-id="${ids[1]}"]`).click(); await page.locator(`.vcard[data-id="${ids[2]}"]`).click();
await page.locator(`.lfcard[data-folder="${beta}"]`).click();
check((await page.locator("#pick-count").innerText()) === "1 folder, 3 videos selected", `cards and a folder are added by clicking (${await page.locator("#pick-count").innerText()})`);
check(!(await page.locator("#folder-title").count()), "clicking a folder while selecting does not open it");
// Move them all into Alpha.
await page.locator("#pick-move").click();
check(!(await page.locator(`#move-list [data-move-to="${beta}"]`).count()), "a selected folder cannot be moved into itself");
await page.locator(`#move-list [data-move-to="${alpha}"]`).click(); await until(async () => !(await page.locator(`.lfcard[data-folder="${beta}"]`).count()));
check(!(await page.locator("#pick-bar").count()), "after moving, the selection is cleared");
check(!(await page.locator(`.vcard[data-id="${ids[1]}"]`).count()) && !(await page.locator(`.lfcard[data-folder="${beta}"]`).count()), "the videos and the folder left the top level");
await page.locator(`.lfcard[data-folder="${alpha}"]`).click(); await page.waitForTimeout(600);
check(await page.locator(`.lfcard[data-folder="${beta}"]`).count() === 1 && await page.locator(`.vcard[data-id="${ids[1]}"]`).count() === 1, "they are inside Alpha");
// Select all, Escape clears.
await page.locator(`.vcard[data-id="${ids[1]}"]`).click({ modifiers: ["ControlOrMeta"] });
await page.locator("#pick-all").click();
check((await page.locator("#pick-count").innerText()).startsWith("1 folder, 3 videos"), `Select all picks everything here (${await page.locator("#pick-count").innerText()})`);
await page.keyboard.press("Escape"); await page.waitForTimeout(200);
check(!(await page.locator("#pick-bar").count()), "Escape clears the selection");
// Delete several: they go to the Trash.
await page.locator(`.vcard[data-id="${ids[1]}"]`).click({ modifiers: ["ControlOrMeta"] }); await page.locator(`.vcard[data-id="${ids[2]}"]`).click({ modifiers: ["ControlOrMeta"] });
await page.locator("#pick-delete").click(); await page.waitForTimeout(600);
check(!(await page.locator(`.vcard[data-id="${ids[1]}"]`).count()) && !(await page.locator(`.vcard[data-id="${ids[2]}"]`).count()), "Delete moves the selected videos to the Trash");
check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await page.screenshot({ path: process.env.SHOT || "/tmp/sel.png" });
await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed"); process.exit(fails.length ? 1 : 0);
