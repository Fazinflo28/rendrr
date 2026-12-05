// The community pages: Feed, chat, Creators, Academy and profiles. Logged out they read and ask to log in to act;
// logged in you post, like, reply, chat (mention, react, edit, delete, a file, a DM that answers live), follow, edit
// your profile (a taken handle says so) and, as an admin, add a lesson. No page errors, nothing wider than a phone.
// Runs on the demo build (node demo/build.mjs first).   node demo/community.mjs   (from apps/web; SHOTS=dir for pictures)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "..");
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright-core", { paths: [web, ...(process.env.NODE_PATH || "").split(":").filter(Boolean)] }));
const html = readFileSync(join(here, "dist", "rendrr-preview.html"));
// Two short clips (tall and wide) for the video posts, when ffmpeg is there; otherwise the posts show their stills.
const files = {};
try {
  const dir = mkdtempSync(join(tmpdir(), "community-"));
  for (const [n, size] of [["v", "360x640"], ["h", "640x360"]]) {
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=3`, "-c:v", "libvpx-vp9", "-b:v", "200k", "-deadline", "realtime", join(dir, n + ".webm")]);
    files["/" + n + ".webm"] = readFileSync(join(dir, n + ".webm"));
  }
} catch { /* no ffmpeg */ }
const server = createServer((req, res) => {
  const body = files[req.url.split("?")[0]];
  if (!body) { res.setHeader("content-type", "text/html"); return res.end(html); }
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
  res.setHeader("content-type", "video/webm"); res.setHeader("accept-ranges", "bytes");
  if (range) { const a = +range[1], b = range[2] ? +range[2] : body.length - 1; res.writeHead(206, { "content-range": `bytes ${a}-${b}/${body.length}`, "content-length": b - a + 1 }); return res.end(body.subarray(a, b + 1)); }
  res.end(body);
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const go = (page, p) => page.evaluate((x) => globalThis.__rendrrNav.go(x), p);
// Nothing on the page reaches past the screen's right edge (a row that scrolls sideways on purpose may).
const overflow = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth;
  const clipped = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (getComputedStyle(a).overflowX !== "visible" && a.getBoundingClientRect().right <= W + 1) return true; } return false; };
  const main = document.querySelector(".main");
  const bad = [...document.querySelectorAll(".main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1 && getComputedStyle(e).position !== "fixed" && !clipped(e); });
  return { page: document.documentElement.scrollWidth > W, main: main ? main.scrollWidth > main.clientWidth : false, bad: bad.slice(0, 3).map((e) => e.tagName + "." + e.className) };
});
const noOverflow = async (page, tag, what) => { const o = await overflow(page); check(!o.page && !o.main && o.bad.length === 0, `${tag}: ${what} fits the screen${o.bad.length ? " (" + o.bad.join(", ") + ")" : ""}`); };
async function login(page) {
  await go(page, "/projects"); await sleep(500);
  const email = page.locator('input[type="email"]').first();
  if (await email.count()) { await email.fill("you@example.com"); await page.locator("#submit").click(); await page.locator(".lg-otp input").first().waitFor(); await page.locator(".lg-otp input").first().focus(); await page.keyboard.type("123456"); await sleep(900); }
}
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `community-${name}.png`) }); };

for (const [tag, w, h, mobile] of [["desktop", 1440, 900, false], ["phone", 390, 844, true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(([b, clips]) => { globalThis.__demoAdmin = true; if (clips) globalThis.__demoCommunityVideo = { vertical: b + "/v.webm", horizontal: b + "/h.webm" }; }, [base, Object.keys(files).length === 2]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The preview has no internet (fonts, YouTube pictures): only the app's own errors count.
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await page.goto(base + "/"); await sleep(700);

  // ---- logged out: read everything, acting asks to log in ----
  await go(page, "/feed"); await page.locator("[data-post]").first().waitFor({ timeout: 8000 });
  check(await page.locator("[data-post]").count() >= 3, `${tag}: logged out, the feed shows posts`);
  check(await page.locator("#chat-login").count() > 0 || mobile, `${tag}: logged out, chat asks to log in`);
  await page.locator("[data-like]").first().click(); await sleep(400);
  check(await page.locator('input[type="email"]').count() > 0, `${tag}: logged out, Like opens the login`);
  await page.keyboard.press("Escape"); await sleep(300);
  if (await page.locator('input[type="email"]').count()) await page.locator(".modal [aria-label='Close'], .modal-head button").first().click().catch(() => {});
  await go(page, "/feed/c/general"); await sleep(600);
  check(await page.locator("#chat-gate-login").count() > 0, `${tag}: logged out, a channel asks to log in first`);
  await go(page, "/creators"); await page.locator("[data-creator]").first().waitFor({ timeout: 8000 });
  check(await page.locator("[data-creator]").count() >= 5, `${tag}: logged out, Creators lists creators`);
  await go(page, "/academy"); await page.locator("[data-lesson]").first().waitFor({ timeout: 8000 });
  check(await page.locator("[data-lesson]").count() >= 4 && await page.locator("#academy-add").count() === 0, `${tag}: logged out, Academy shows lessons and no Add video`);
  await go(page, "/u/mira_cuts"); await page.locator("#profile-page").waitFor({ timeout: 8000 });
  check((await page.locator(".cm-pp-l h1").textContent()) === "Mira Cole", `${tag}: logged out, a profile opens`);

  // ---- logged in ----
  await login(page);
  // Feed: post, like, reply, a hashtag filter.
  await go(page, "/feed"); await page.locator("[data-post]").first().waitFor({ timeout: 8000 });
  const text = `Testing the feed from ${tag} #rendrrtest @mira_cuts`;
  await page.locator("#post-input").fill(text);
  await page.locator("#post-send").click(); await sleep(700);
  const first = page.locator("[data-post]").first();
  check(((await first.locator(".cm-post-tx").textContent()) || "").includes("Testing the feed from " + tag), `${tag}: a new post shows at the top of the feed`);
  check(await first.locator(".cm-tag").count() === 1 && await first.locator(".cm-at").count() === 1, `${tag}: the post's #tag and @mention are links`);
  const xss = "<img src=x onerror=alert(1)> plain";
  await page.locator("#post-input").fill(xss); await page.locator("#post-send").click(); await sleep(700);
  check(((await page.locator("[data-post] .cm-post-tx").first().textContent()) || "").includes("<img src=x") && await page.locator("[data-post] .cm-post-tx img").count() === 0, `${tag}: post text is shown as text, never as HTML`);
  const likeBtn = page.locator("[data-post]").nth(2).locator("[data-like]");
  const before = Number((await likeBtn.textContent()).replace(/\D/g, "")) || 0;
  const wasOn = await likeBtn.getAttribute("aria-pressed");
  await likeBtn.click(); await sleep(500);
  const after = Number((await likeBtn.textContent()).replace(/\D/g, "")) || 0;
  check(await likeBtn.getAttribute("aria-pressed") !== wasOn && Math.abs(after - before) === 1, `${tag}: Like toggles and counts (${before} to ${after})`);
  check(await likeBtn.evaluate((b) => b.getAttribute("aria-pressed") !== "true" || getComputedStyle(b).color === "rgb(255, 61, 127)"), `${tag}: a liked heart is pink`);
  await page.locator("[data-post]").nth(2).locator("[data-replies]").click(); await sleep(500);
  await page.locator("[data-post]").nth(2).locator(".cm-reply-in input").fill("Nice one");
  await page.locator("[data-post]").nth(2).locator("[data-send-reply]").click(); await sleep(500);
  check(await page.locator("[data-post]").nth(2).locator(".cm-reply", { hasText: "Nice one" }).count() === 1, `${tag}: a reply shows under its post`);
  await page.locator("[data-post] .cm-tag").first().click(); await sleep(300);
  check(await page.locator(".cm-tagbar").count() === 1 && await page.locator("[data-post]").count() >= 1, `${tag}: a hashtag filters the feed`);
  await page.locator("#clear-tag").click(); await sleep(200);
  await page.locator("[data-delete-post]").first().click(); await page.locator("#post-delete-yes").click(); await sleep(500);
  check(!(((await page.locator("[data-post] .cm-post-tx").first().textContent()) || "").includes("<img src=x")), `${tag}: you can delete your own post`);
  await page.locator(".cm-post video").first().scrollIntoViewIfNeeded().catch(() => {}); await sleep(1200);
  const videos = await page.evaluate(() => [...document.querySelectorAll(".cm-post video")].map((v) => { const r = v.getBoundingClientRect(); const vis = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / (r.height || 1); return { muted: v.muted, controls: v.controls, seen: vis >= 0.6, playing: !v.paused, vis: Math.round(vis * 100) }; }));
  check(videos.every((v) => v.muted && !v.controls), `${tag}: feed videos are muted with no play button (${videos.length})`);
  check(!Object.keys(files).length || videos.some((v) => v.seen && v.playing), `${tag}: a video plays by itself once it is on screen (${JSON.stringify(videos.map((v) => [v.vis, v.playing]))})`);
  await noOverflow(page, tag, "the feed");
  await shot(page, tag + "-feed");

  // Chat: a channel, a mention, a reaction, edit and delete, a file.
  if (mobile) { await page.locator("#open-drawer").click(); await sleep(400); check(await page.locator(".cm-drawer [data-channel]").count() >= 6, `${tag}: on a phone the channels are in a drawer`); await page.locator(".cm-drawer [data-channel='general']").click(); }
  else await page.locator("#channel-list [data-channel='general']").click();
  await page.locator("[data-msg]").first().waitFor({ timeout: 8000 });
  check(await page.locator(".cm-drawer").count() === 0, `${tag}: picking a channel closes the drawer`);
  await page.locator("#chat-input").fill("Hey @dev");
  await page.locator("#chat-input").press("End"); await page.locator("#chat-input").type("o"); await sleep(500);
  check(await page.locator("[data-mention='devon_edits']").count() === 1, `${tag}: typing @ suggests handles`);
  await page.locator("#chat-input").press("Enter"); await sleep(100);
  check(((await page.locator("#chat-input").inputValue()) || "").startsWith("Hey @devon_edits "), `${tag}: Enter picks the suggested handle`);
  await page.locator("#chat-input").type("nice cut <b>bold</b>"); await page.locator("#chat-input").press("Enter"); await sleep(700);
  const mine = page.locator("[data-msg][data-mine='1']").last();
  check(((await mine.textContent()) || "").includes("nice cut <b>bold</b>") && await mine.locator(".cm-at").count() === 1, `${tag}: a chat message sends, escaped, with its @mention as a link`);
  await mine.hover(); await mine.locator("[aria-label='React with fire']").click({ force: true }); await sleep(400);
  check(await mine.locator(".cm-rx button.on", { hasText: "🔥" }).count() === 1, `${tag}: a reaction shows on the message`);
  await mine.locator(".cm-rx button.on").click(); await sleep(400);
  check(await mine.locator(".cm-rx button", { hasText: "🔥" }).count() === 0, `${tag}: tapping your reaction takes it back`);
  await mine.hover(); await mine.locator("[data-edit]").click({ force: true });
  await mine.locator("textarea").fill("edited message"); await mine.locator("#msg-save").click(); await sleep(500);
  check(((await page.locator("[data-msg][data-mine='1']").last().textContent()) || "").includes("edited message(edited)"), `${tag}: you can edit your own message`);
  const lastMine = page.locator("[data-msg][data-mine='1']").last();
  await lastMine.hover(); await lastMine.locator("[data-reply]").click({ force: true });
  check(await page.locator(".cm-rbar").count() === 1, `${tag}: Reply shows who you answer`);
  await page.locator(".cm-rbar button").click();
  const nMine = await page.locator("[data-msg][data-mine='1']").count();
  await lastMine.hover(); await lastMine.locator("[data-del]").click({ force: true }); await page.locator("#msg-delete-yes").click(); await sleep(500);
  check(await page.locator("[data-msg][data-mine='1']").count() === nMine - 1, `${tag}: you can delete your own message`);
  await page.setInputFiles("#chat-file", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("cut at 0:12") }); await sleep(500);
  await page.locator("#chat-send").click(); await sleep(600);
  check(await page.locator("[data-msg]").last().locator(".cm-att.file", { hasText: "notes.txt" }).count() === 1, `${tag}: a file goes with a message`);
  await noOverflow(page, tag, "a channel");
  await shot(page, tag + "-chat");

  // Announcements: only the team writes there (the demo admin can).
  // A DM: "New message" opens one, and the other person answers live.
  if (mobile) { await page.locator(".cm-drawer-btn").click(); await sleep(300); await page.locator(".cm-drawer #new-dm").click(); }
  else await page.locator("#new-dm").click();
  await page.locator("#dm-search").fill("nova"); await sleep(500);
  await page.locator("[data-dm-to='nova_frames']").click();
  await page.locator(".cm-wel", { hasText: "@nova_frames" }).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.locator(".cm-wel", { hasText: "@nova_frames" }).count() === 1, `${tag}: New message opens a DM`);
  await page.locator("#chat-input").fill("Hi Nova"); await page.locator("#chat-input").press("Enter"); await sleep(2200);
  check(await page.locator("[data-msg][data-mine='0']").count() >= 1, `${tag}: the other person's answer arrives live`);
  check(await page.locator("[data-msg]", { hasText: "Hi Nova" }).count() === 1, `${tag}: a live copy of your own message is not shown twice`);
  await noOverflow(page, tag, "a DM");

  // Creators: sort, search, follow.
  await go(page, "/creators"); await page.locator("[data-creator]").first().waitFor({ timeout: 8000 });
  const row = page.locator("[data-creator='nova_frames']");
  const fb = row.locator("[data-follow]");
  const wasF = await fb.getAttribute("aria-pressed");
  await fb.click(); await sleep(400);
  check(await fb.getAttribute("aria-pressed") !== wasF, `${tag}: Follow on Creators toggles`);
  await page.locator("#creator-sort button", { hasText: "New" }).click(); await sleep(500);
  await page.locator("#creator-search").fill("leo"); await sleep(700);
  check(await page.locator("[data-creator]").count() === 1, `${tag}: searching creators narrows the list`);
  await page.locator("#creator-search").fill(""); await sleep(600);
  await noOverflow(page, tag, "Creators");
  await shot(page, tag + "-creators");

  // Academy: open a lesson (a youtube-nocookie embed); the admin adds and removes one.
  await go(page, "/academy"); await page.locator("[data-lesson]").first().waitFor({ timeout: 8000 });
  await page.locator("[data-lesson] .open").first().click(); await sleep(300);
  const src = await page.locator(".cm-yt-frame iframe").getAttribute("src");
  check(/^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(src || ""), `${tag}: a lesson plays from youtube-nocookie.com`);
  await page.keyboard.press("Escape"); await sleep(200);
  const n0 = await page.locator("[data-lesson]").count();
  await page.locator("#academy-add").click();
  await page.locator("#academy-url").fill("https://youtu.be/AbCdEfGhIjK"); await page.locator("#academy-cat").fill("Captions");
  await page.locator("#academy-save").click(); await sleep(600);
  check(await page.locator("[data-lesson]").count() === n0 + 1, `${tag}: an admin adds a lesson from a YouTube link`);
  await page.locator("[data-remove-lesson]").last().click(); await page.locator("#lesson-remove-yes").click();
  await page.waitForFunction((n) => document.querySelectorAll("[data-lesson]").length === n, n0, { timeout: 4000 }).catch(() => {});
  check(await page.locator("[data-lesson]").count() === n0, `${tag}: an admin removes a lesson`);
  await page.locator("[data-cat='Shorts']").click(); await sleep(200);
  check(await page.locator("[data-lesson]").count() === 2, `${tag}: topics filter the lessons`);
  await noOverflow(page, tag, "Academy");
  await shot(page, tag + "-academy");

  // Profiles: mine (Edit profile, a taken handle) and someone else's (Follow, tabs).
  await go(page, "/profile"); await page.locator("#profile-page").waitFor({ timeout: 8000 });
  check(await page.locator("#edit-profile").count() === 1, `${tag}: /profile opens your own page with Edit profile`);
  await page.locator("#edit-profile").click();
  await page.locator("#pf-handle").fill("mira_cuts"); await page.locator("#profile-save").click(); await sleep(500);
  check(((await page.locator("#handle-error").textContent().catch(() => "")) || "").includes("taken"), `${tag}: a taken handle says so`);
  await page.locator("#pf-handle").fill("ronnii_" + tag); await page.locator("#pf-bio").fill("Bio from the check"); await page.locator("#pf-instagram").fill("@rendrr");
  await page.locator("#profile-save").click(); await sleep(900);
  check(await page.locator("#profile-page").getAttribute("data-handle") === "ronnii_" + tag && ((await page.locator(".cm-pp-bio").textContent()) || "").includes("Bio from the check"), `${tag}: saving the profile changes the handle and bio`);
  check(await page.locator(".cm-pp-soc a[href='https://instagram.com/rendrr']").count() === 1, `${tag}: a social @handle becomes a safe link`);
  await noOverflow(page, tag, "your profile");
  await shot(page, tag + "-my-profile");
  await go(page, "/u/devon_edits"); await page.locator("#profile-page[data-handle='devon_edits']").waitFor({ timeout: 8000 });
  await page.locator("#profile-follow").waitFor({ timeout: 5000 });
  const f0 = await page.locator("#profile-follow").getAttribute("aria-pressed");
  const c0 = await page.locator("#pp-followers").getAttribute("title");
  await page.locator("#profile-follow").click(); await sleep(800);
  check(await page.locator("#profile-follow").getAttribute("aria-pressed") !== f0 && (await page.locator("#pp-followers").getAttribute("title")) !== c0, `${tag}: Follow on a profile toggles and counts`);
  for (const t of ["projects", "shorts", "posts", "achievements", "all"]) { await page.locator(`[data-pptab='${t}']`).click(); await sleep(400); }
  check(await page.locator(".cm-pp-feat").count() === 1 && await page.locator(".cm-pp-grid [data-work]").count() >= 1, `${tag}: All works shows a featured work and a grid`);
  await page.locator("[data-pptab='posts']").click(); await sleep(500);
  check(await page.locator(".cm-pp-posts [data-post]").count() >= 1, `${tag}: Posts lists their posts`);
  await page.locator("[data-pptab='all']").click(); await sleep(200);
  await noOverflow(page, tag, "someone's profile");
  await shot(page, tag + "-profile");
  await page.locator("#back-to-feed").click(); await sleep(500);
  check(await page.locator("#community-hub").count() === 1, `${tag}: Back to Feed goes to the feed`);

  // The Community menu links the new pages.
  if (mobile) await page.locator("#community-btn").click(); else await page.locator("#community-btn").hover();
  await sleep(400);
  for (const l of ["Feed", "Creators", "Academy", "Your profile"]) check(await page.locator(`#community-menu [data-cm='${l}']`).count() >= 1, `${tag}: the Community menu has ${l}`);
  await page.locator("#community-menu .cm-tile[data-cm='Creators']").click(); await sleep(600);
  check(await page.locator("#creators-page").count() === 1, `${tag}: the menu opens Creators`);

  check(errors.length === 0, `${tag}: no page errors${errors.length ? ": " + errors.slice(0, 4).join(" | ") : ""}`);
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
process.exit(fails.length ? 1 : 0);
