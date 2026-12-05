// The editor laid out like Instagram Edits' desktop app, design system 2.0: no icon rail; Tools in the top bar opens each
// tool in the left panel, under its icon and name, with an X that closes it (the player gets the room); the inspector on the
// right shows the selected clip's settings (a clip: speed, motion and its sound; a text: its style) and "Select a clip"
// with nothing selected; the top bar has the aspect ratio and quality menus and Search tools; the timeline's tools sit
// in one bar above it, with undo and redo; a comment pin opens Comments. Nothing in a panel is wider than the panel,
// on a desktop or a phone. Runs on the demo build (node demo/build.mjs first) in Playwright's Chromium.
//   node demo/panel.mjs   (from apps/web)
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
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RAIL = ["Media", "Audio", "Text", "Captions", "Color", "Multicam", "Transcript"];

async function open(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/`); await sleep(800);
  await page.evaluate(() => globalThis.__rendrrNav.go("/library")); await sleep(500);
  const email = page.locator('input[type="email"]').first();
  if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(800); }
  await page.evaluate(() => globalThis.__rendrrNav.go("/editor/p5")); await page.locator("#timeline").waitFor(); await sleep(1200);
  return { page, errors };
}
// Anything in a panel wider than the panel itself (a row cut off at the right edge).
const overflow = (page, sel) => page.evaluate((sel) => {
  const box = document.querySelector(sel); if (!box) return ["(no " + sel + ")"];
  const p = box.getBoundingClientRect();
  return [...box.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > p.right + 1 && !e.closest("[aria-hidden=true]"); }).map((e) => e.id || e.className || e.tagName).slice(0, 3);
}, sel);

for (const [tag, w, h] of [["desktop", 1440, 900], ["phone", 390, 844]]) {
  const { page, errors } = await open(w, h);
  // Design system 2.0: no icon rail. The left panel opens on the Reference card, Add footage and what is in the edit;
  // every other tool opens in the same panel from Tools in the top bar.
  check(await page.locator("#edit-tools, .ed-rail, .rail-btn").count() === 0, `${tag}: there is no icon rail`);
  check(await page.locator("#side-comments").getAttribute("aria-selected") === "true" && await page.locator("#inspector #comments-panel").count() === 1, `${tag}: the right panel opens on Comments`);
  check(await page.locator("#side-ai").count() === 1, `${tag}: Your AI is a tab of the right panel`);
  check((await page.locator("#tool-head b").innerText()).trim().toLowerCase() === "reference" && await page.locator("#lib-panel #ref-card").count() === 1 && await page.locator("#lib-panel #bin-add-clips").count() === 1 && await page.locator("#lib-panel #media-bin").count() === 1, `${tag}: it opens on the Reference card, Add footage and what is in the edit`);
  await page.locator("#tools-btn").click(); await sleep(200);
  const listed = await page.$$eval("#tools-menu [role=menuitemradio]", (bs) => bs.map((b) => b.getAttribute("aria-label")));
  check(listed.join("|") === RAIL.join("|"), `${tag}: Tools lists every tool (${listed.join(", ")})`);
  await page.locator("#tools-btn").click(); await sleep(150);
  for (const label of RAIL.filter((l) => l !== "Media")) {
    await page.locator("#tools-btn").click(); await sleep(150);
    await page.locator(`#tools-menu [aria-label="${label}"]`).click();
    await sleep(250);
    const headTxt = (await page.locator("#tool-head b").innerText()).trim();
    const wide = await overflow(page, "#lib-panel");
    check(headTxt === label && wide.length === 0 && (await page.locator("#tools-btn").innerText()).trim() === label, `${tag}: ${label} opens in the panel under its name (Tools says ${label}), nothing cut off${wide.length ? " (" + wide.join(", ") + ")" : ""}`);
  }
  await page.locator("#tool-home").click(); await sleep(200);
  check(await page.locator("#lib-panel #ref-card").count() === 1, `${tag}: the back arrow returns to the reference and footage`);
  // The X closes the panel; the player gets its room; the panel button in the top bar opens it again.
  const playerW = async () => page.$eval(".ed-work > .center", (e) => e.getBoundingClientRect().width);
  const w0 = await playerW();
  await page.locator("#tool-back").click(); await sleep(250);
  check(await page.locator("#lib-panel").count() === 0, `${tag}: the X closes the panel`);
  if (tag === "desktop") check(await playerW() > w0 + 120, `${tag}: the player takes the room (${Math.round(w0)} -> ${Math.round(await playerW())} px)`);
  await page.locator("#lib-toggle").click(); await sleep(200);
  check(await page.locator("#lib-panel #ref-card").count() === 1, `${tag}: the panel button opens it again`);
  await page.locator("#tool-back").click(); await sleep(200);
  // Inspector: nothing selected, a clip, a text.
  check(await page.locator("#side-clip").count() === 0, `${tag}: with nothing selected there is no clip tab`);
  check((await overflow(page, "#inspector")).length === 0, `${tag}: the comments fit the right panel`);
  await page.locator(".clip.video").nth(1).click(); await sleep(300);
  check(await page.locator("#side-clip").getAttribute("aria-selected") === "true" && await page.locator("#inspector #clip-panel").count() === 1 && await page.locator("#inspector #audio-inspector").count() === 1, `${tag}: selecting a clip opens its speed, motion and sound in the right panel`);
  const wideI = await overflow(page, "#inspector");
  check(wideI.length === 0, `${tag}: the clip's settings fit the inspector${wideI.length ? " (" + wideI.join(", ") + ")" : ""}`);
  await page.locator("#tools-btn").click().then(() => page.locator("#tab-text").click()); await sleep(200);
  await page.locator("#add-text-title").click(); await sleep(400);
  const textSel = await page.locator("#inspector #text-inspector").count();
  if (!textSel) { const t = page.locator(".clip.title").last(); await t.click(); await sleep(300); }
  check(await page.locator("#inspector #text-inspector #text-content").count() === 1 && await page.locator("#lib-panel #text-content").count() === 0, `${tag}: a text's style is in the inspector, not twice`);
  await page.locator("#inspector-clear").click(); await sleep(200);
  check(await page.locator("#side-comments").getAttribute("aria-selected") === "true" && await page.locator("#side-clip").count() === 0, `${tag}: clearing the selection goes back to Comments`);
  if (tag === "desktop") {
    // Top bar: aspect ratio, quality, search tools.
    await page.locator("#aspect-btn").click(); await sleep(200);
    const shapes = await page.$$eval("#aspect-menu [data-aspect]", (bs) => bs.map((b) => b.dataset.aspect));
    check(shapes.join(",") === "9:16,16:9,4:5,1:1", `${tag}: the aspect menu lists the shapes (${shapes.join(", ")})`);
    const before = (await page.locator("#aspect-btn").innerText()).trim();
    const pick = before === "9:16" ? "16:9" : "9:16";
    await page.locator(`#aspect-menu [data-aspect="${pick}"]`).click(); await sleep(400);
    check((await page.locator("#aspect-btn").innerText()).trim() === pick, `${tag}: picking ${pick} changes the edit's shape (${before} -> ${pick})`);
    check(await page.locator("#undo").isEnabled(), `${tag}: undo is in the timeline's bar`);
    await page.locator("#undo").click(); await sleep(400);
    check((await page.locator("#aspect-btn").innerText()).trim() === before, `${tag}: undo brings the shape back`);
    await page.locator("#quality-btn").click(); await sleep(200);
    await page.locator('#quality-res [data-v="4k"]').click(); await sleep(300);
    check(/^4K/.test((await page.locator("#quality-btn").innerText()).trim()), `${tag}: the quality menu sets 4K (${(await page.locator("#quality-btn").innerText()).trim()})`);
    await page.mouse.click(700, 300); await sleep(100);
    await page.locator("#side-ai").click(); await sleep(150);
    await page.locator("#tool-search").click(); await page.keyboard.type("comm"); await sleep(150);
    check(await page.locator("#tool-search-menu .tb-found").count() >= 1, `${tag}: search tools finds Comments`);
    await page.keyboard.press("Enter"); await sleep(300);
    check(await page.locator("#side-comments").getAttribute("aria-selected") === "true", `${tag}: Enter opens it`);
    // The timeline's tools are in its bar.
    check(await page.locator(".tl-bar #tool-select").count() === 1 && await page.locator(".tl-bar #tool-razor").count() === 1 && await page.locator(".tl-bar #snap").count() === 1, `${tag}: the timeline's tools sit in one bar above it`);
    await page.locator("#side-ai").click(); await sleep(200);
    await page.locator("#timeline .cm").first().click(); await sleep(300);
    check(await page.locator("#side-comments").getAttribute("aria-selected") === "true" && await page.locator("#comment-list .cmt").count() > 0, `${tag}: a comment pin on the timeline opens Comments`);
    check(/1/.test(await page.locator("#side-comments .n").innerText()), `${tag}: the Comments tab counts the open comments`);
  }
  check(errors.length === 0, `${tag}: no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await page.close();
}

await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
