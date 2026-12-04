// Google Photos share links: which links count, and how a share page's data block is read (album and single item).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPhotosLink, parseItems, videoUrl, photoUrl, notAVideo } from "../src/services/googlePhotosShare";

const item = (id: string, n: number) => `["${id}",["https://lh3.googleusercontent.com/pw/BASE${n}",1920,1080,null,[null,null,1]],1317552314000,"x",0,1564229558506]`;
const page = (key: string, data: string) => `<script>AF_initDataCallback({key: '${key}', hash: '1', data:${data}, sideChannel: {}});</script>`;

test("Google Photos share links are recognised; other links are not", () => {
  for (const u of ["https://photos.app.goo.gl/oJEMCo5g5eUptS2fA", "https://photos.google.com/share/AF1Qip?key=k", "https://photos.google.com/u/1/share/AF1Qip/photo/AF1Qq?key=k", "https://goo.gl/photos/abc"]) assert.equal(isPhotosLink(u), true, u);
  for (const u of ["https://photos.google.com/", "https://www.dropbox.com/s/a/b.mp4", "https://drive.google.com/file/d/x/view", "not a url"]) assert.equal(isPhotosLink(u), false, u);
});

test("an album page lists every file once", () => {
  const html = page("ds:0", "[7],errorHasStatus: true,") + page("ds:1", `[null,[${item("A1", 1)},${item("A2", 2)},${item("A1", 1)}],null]`);
  const xs = parseItems(html);
  assert.deepEqual(xs.map((x) => x.id), ["A1", "A2"]);
  assert.equal(xs[0].width, 1920);
  assert.equal(videoUrl(xs[0]), "https://lh3.googleusercontent.com/pw/BASE1=dv");
  assert.equal(photoUrl(xs[1]), "https://lh3.googleusercontent.com/pw/BASE2=d");
});

test("a single shared item's page has its one file first", () => {
  assert.deepEqual(parseItems(page("ds:1", `[${item("ONE", 9)},null]`)).map((x) => x.id), ["ONE"]);
});

test("a page with no files, or other addresses, gives none", () => {
  assert.deepEqual(parseItems("<html>sign in</html>"), []);
  assert.deepEqual(parseItems(page("ds:1", `[null,[["X",["https://evil.example/x",1,1]]]]`)), []);
});

test("a 404 on the video address means the file is a photo", () => {
  assert.equal(notAVideo(new Error("The footage url answered 404.")), true);
  assert.equal(notAVideo(new Error("The footage url answered 500.")), false);
});
