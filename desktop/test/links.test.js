// Link rules of the Mac app (links.js): what stays in the window, what is saved, what opens in the browser.
//   npm test   (from desktop/)
const test = require("node:test");
const assert = require("node:assert/strict");
const { linkKind, isDownload, cleanUserAgent, uniquePath, fitBounds, authGrant, browserMayOpen, macName } = require("../links");

test("Rendrr pages stay in the app", () => {
  for (const u of ["https://app.rendrr.live/projects", "https://app.rendrr.live/editor/p1?x=1", "https://api.rendrr.live/drive/callback?code=1", "https://api-production-2428.up.railway.app/drive/callback", "http://localhost:3000/login"])
    assert.equal(linkKind(u), "app", u);
});

test("sign-in pages stay in the app so the login comes back to it", () => {
  for (const u of ["https://accounts.google.com/o/oauth2/v2/auth?client_id=x", "https://accounts.google.com/v3/signin/identifier"])
    assert.equal(linkKind(u), "auth", u);
  // Clerk is gone: its pages are just other websites now.
  assert.equal(linkKind("https://quiet-owl-12.clerk.accounts.dev/v1/client"), "web");
});

test("finals, invoices and other files are saved, not opened", () => {
  const final = "https://t3.storageapi.dev/bucket/renders/r1/final.mp4?X-Amz-Algorithm=AWS4&response-content-disposition=attachment%3B%20filename%3D%22Reel%20v3.mp4%22";
  assert.equal(linkKind(final), "file");
  assert.equal(isDownload("https://files.stripe.com/invoice/in_1/pdf/receipt.pdf"), true);
  assert.equal(isDownload("https://bucket.s3.amazonaws.com/x/captions.srt?sig=1"), true);
  assert.equal(isDownload("https://bucket.s3.amazonaws.com/x/My%20Edit.mov"), true);
  // A picture in a comment opens in the browser to look at; it is not a download.
  assert.equal(linkKind("https://bucket.s3.amazonaws.com/comments/c1.png?X-Amz-Signature=abc"), "web");
  assert.equal(isDownload("https://app.rendrr.live/editor/p1"), false);
});

test("other sites open in the default browser", () => {
  for (const u of ["https://drive.google.com/file/d/abc/view", "https://www.youtube.com/watch?v=1", "https://billing.stripe.com/p/session/x", "mailto:hi@rendrr.live", "https://rendrr.live.evil.com/x", "https://notrendrr.live/"])
    assert.equal(linkKind(u), "web", u);
});

test("odd links do nothing", () => {
  for (const u of ["javascript:alert(1)", "file:///etc/passwd", "not a url", "", "chrome://settings"]) assert.equal(linkKind(u), "none", u);
});

test("a different start address counts as Rendrr too", () => {
  assert.equal(linkKind("https://staging.example.com/projects", "https://staging.example.com"), "app");
  assert.equal(linkKind("https://other.example.com/", "https://staging.example.com"), "web");
});

test("the user agent hides Electron so Google allows sign-in", () => {
  const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Rendrr/0.1.3 Chrome/142.0.7444.59 Electron/44.9.3 Safari/537.36";
  const out = cleanUserAgent(ua);
  assert.equal(out, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.59 Safari/537.36");
  assert.doesNotMatch(out, /Electron|Rendrr/);
});

test("a download never overwrites a file already in Downloads", () => {
  const have = new Set(["/d/Reel v3.mp4", "/d/Reel v3 2.mp4"]);
  assert.equal(uniquePath("/d", "Reel v3.mp4", (p) => have.has(p)), "/d/Reel v3 3.mp4");
  assert.equal(uniquePath("/d", "new.mp4", (p) => have.has(p)), "/d/new.mp4");
  assert.equal(uniquePath("/d", "../../etc/x.mp4", () => false), "/d/_.._etc_x.mp4");
  assert.equal(uniquePath("/d", "", () => false), "/d/download");
});

test("the window opens where it was, unless that screen is gone", () => {
  const screens = [{ x: 0, y: 25, width: 1512, height: 920 }];
  assert.deepEqual(fitBounds({ x: 40, y: 60, width: 1200, height: 800 }, screens), { x: 40, y: 60, width: 1200, height: 800 });
  assert.deepEqual(fitBounds({ x: 2600, y: 60, width: 1200, height: 800 }, screens), { width: 1200, height: 800 });
  assert.equal(fitBounds(null, screens), null);
  assert.equal(fitBounds({ width: 0, height: 10 }, screens), null);
});

test("the browser hands the login back only with a well-formed rendrr://auth link", () => {
  const g = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  assert.equal(authGrant("rendrr://auth?grant=" + g), g);
  assert.equal(authGrant("rendrr://auth/?grant=" + g), g);
  for (const u of ["rendrr://auth?grant=short", "rendrr://other?grant=" + g, "https://auth?grant=" + g, "rendrr://auth?grant=" + g + "x", "rendrr://auth?grant=" + g.slice(0, 31) + "/", "rendrr://auth", "nonsense", ""])
    assert.equal(authGrant(u), null, u);
});

test("the web app may open only Rendrr and sign-in pages in the browser", () => {
  assert.equal(browserMayOpen("https://app.rendrr.live/desktop-login?c=abc"), true);
  assert.equal(browserMayOpen("https://accounts.google.com/o/oauth2/v2/auth?client_id=x"), true);
  for (const u of ["https://evil.example.com/", "file:///etc/hosts", "javascript:alert(1)", "rendrr://auth?grant=x", "smb://server/share"]) assert.equal(browserMayOpen(u), false, u);
});

test("this Mac's name: the Computer Name, else a readable host name", () => {
  assert.equal(macName("Ronnii's MacBook Pro\n", "Ronniis-MacBook-Pro.local"), "Ronnii's MacBook Pro");
  assert.equal(macName("", "Ronniis-MacBook-Pro.local"), "Ronniis MacBook Pro");
  assert.equal(macName(undefined, undefined), "");
  assert.equal(macName("x".repeat(80), "").length, 40);
});

test("the Mac stays awake only while rendering here is on and ready", () => {
  const { shouldKeepAwake } = require("../links");
  assert.equal(shouldKeepAwake({ enabled: true, ready: true }), true);
  assert.equal(shouldKeepAwake({ enabled: false, ready: true }), false);
  assert.equal(shouldKeepAwake({ enabled: true, ready: false }), false);
  assert.equal(shouldKeepAwake(null), false);
});

test("one keep-awake blocker at most, let go when no longer wanted", () => {
  const { awakeKeeper } = require("../links");
  const on = new Set(); let next = 1; const calls = [];
  const blocker = { start: (t) => { calls.push(t); const id = next++; on.add(id); return id; }, stop: (id) => on.delete(id), isStarted: (id) => on.has(id) };
  const k = awakeKeeper(blocker);
  assert.equal(k.sync(true), true);
  assert.equal(k.sync(true), true);
  assert.deepEqual(calls, ["prevent-app-suspension"]); // started once
  assert.equal(on.size, 1);
  assert.equal(k.sync(false), false);
  assert.equal(on.size, 0);
  assert.equal(k.sync(false), false);
  // Someone else stopped it (or the system did): asked again, it starts a new one.
  k.sync(true); on.clear();
  assert.equal(k.held(), false);
  assert.equal(k.sync(true), true);
  assert.equal(calls.length, 3);
});

test("a system with no keep-awake blocker does not break the app", () => {
  const { awakeKeeper } = require("../links");
  const k = awakeKeeper({ start: () => { throw new Error("not here"); }, stop: () => {}, isStarted: () => false });
  assert.equal(k.sync(true), false);
  assert.equal(k.sync(false), false);
});

test("the downloaded app counts only Rendrr's own addresses as Rendrr (security audit, 28 Nov)", () => {
  const fresh = () => { delete require.cache[require.resolve("../links")]; return require("../links"); };
  const l = fresh();
  l.lockToRendrr();
  for (const u of ["https://app.rendrr.live/projects", "https://api-production-2428.up.railway.app/drive/callback", "https://web-production-9ef14.up.railway.app/"]) assert.equal(l.linkKind(u), "app", u);
  for (const u of ["https://evil.up.railway.app/", "http://localhost:3000/login", "http://127.0.0.1:8080/", "http://app.rendrr.live/"]) assert.notEqual(l.linkKind(u), "app", u);
  fresh();
});

