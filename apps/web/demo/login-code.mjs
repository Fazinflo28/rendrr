// The login box, as in the mock: "Get started with Rendrr", Google, or an email that gets a 6 digit code. Continue
// shows only for a real email; the code boxes take typing and a paste; a wrong code is said and the boxes clear;
// "Resend code" waits 30 s; "Use another email" goes back; the right code logs in. Desktop shows the square scenes,
// phones the form alone. Runs on the demo build (node demo/build.mjs first).   node demo/login-code.mjs   (from apps/web)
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
const shots = process.env.SHOTS || "";
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (p, sel) => p.locator(sel).first().textContent().then((t) => (t || "").replace(/\s+/g, " ").trim()).catch(() => "");
const alertText = (p) => p.locator('.lg-in [role="alert"]').first().innerText().catch(() => "");

for (const [tag, w, h, mobile] of [["desktop", 1440, 900, false], ["phone", 390, 844, true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/login"); await page.locator("#email").waitFor(); await sleep(900);
  check((await text(page, ".lg-in h3")) === "Rendrr" && (await page.locator(".lg-icon").count()) === 1, `${tag}: the heading is the Rendrr icon and word, as on the Download page`);
  check(await page.locator("#google").isVisible() && /or continue with email/.test(await text(page, ".lg-or")) && /7 days free, no card needed/.test(await text(page, ".lg-free")), `${tag}: Google, the email divider and the free line show`);
  check((await page.locator(".lg-media").isVisible()) === !mobile, `${tag}: the square scenes ${mobile ? "are hidden" : "show"}`);
  check((await page.locator("#password").count()) === 0, `${tag}: no password field`);
  if (shots) await page.screenshot({ path: `${shots}/login-${tag}.png` });

  // Continue only for a real email.
  check(!(await page.locator(".lg-go").evaluate((e) => e.classList.contains("show"))), `${tag}: no Continue before an email`);
  await page.locator("#email").fill("you@example"); await sleep(100);
  check(!(await page.locator(".lg-go").evaluate((e) => e.classList.contains("show"))), `${tag}: no Continue for a half email`);
  await page.locator("#email").fill("you@example.com"); await sleep(450);
  check(await page.locator("#submit").isVisible(), `${tag}: Continue shows for a real email`);
  if (shots) await page.screenshot({ path: `${shots}/login-${tag}-email.png` });
  await page.locator("#submit").click();
  await page.locator(".lg-otp input").first().waitFor({ timeout: 4000 }).catch(() => {});
  check((await page.locator(".lg-otp input").count()) === 6 && /We sent a 6 digit code to you@example\.com/.test(await text(page, ".lg-sent")), `${tag}: the 6 code boxes and the email show`);
  check(/Resend code in 0:(30|29)/.test(await text(page, ".lg-resend")), `${tag}: resend waits 30 s (${await text(page, ".lg-resend")})`);
  if (shots) await page.screenshot({ path: `${shots}/login-${tag}-code.png` });

  // A wrong code typed in: said, boxes cleared.
  await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("000000"); await sleep(700);
  check(/expired or is not right/.test(await alertText(page)) && (await page.locator(".lg-otp input").first().inputValue()) === "", `${tag}: a wrong code is said and the boxes clear (${await alertText(page)})`);

  // Use another email, and back.
  await page.locator("#back-to-login").click(); await sleep(200);
  check(await page.locator("#email").isVisible() && (await page.locator("#email").inputValue()) === "you@example.com", `${tag}: Use another email goes back with the email kept`);
  await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor({ timeout: 4000 }).catch(() => {});

  // The right code pasted logs in.
  await page.locator(".lg-otp input").first().evaluate((el) => { const dt = new DataTransfer(); dt.setData("text", "123 456"); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await sleep(1500);
  check((await page.locator(".lg-auth").count()) === 0 && (await page.locator("#profile").count()) === 1, `${tag}: the right code, pasted, logs in`);

  await page.locator("#profile").click(); await page.locator("#logout").click(); await sleep(400);
  await page.evaluate(() => globalThis.__rendrrNav.go("/login")); await page.locator("#email").waitFor();
  const wide = await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll(".lg-auth *")].filter((e) => e.getBoundingClientRect().right > W + 1).length; });
  check(wide === 0, `${tag}: the login box fits the screen`);
  await page.locator("#login-close").click(); await sleep(300);
  check((await page.locator(".lg-auth").count()) === 0, `${tag}: the close button closes it`);
  check(errors.length === 0, `${tag}: no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await ctx.close();
}
await browser.close(); server.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log("\nall passed");
