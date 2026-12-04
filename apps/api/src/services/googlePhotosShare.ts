// Google Photos share links (an album or a single photo or video someone shared, and photos.app.goo.gl short links). The
// share page is public: it lists the shared files with their own addresses on Google's picture server, which anyone with
// the link may download. A file's address + "=dv" gives a video's own file (a photo answers 404 there); "=d" gives a
// photo at its original size. No sign-in is used: a link that is not shared lands on Google's sign-in page, and the
// user is told to share it or use the Google Photos button instead. The page is read as data (JSON), never run.
import { AppError } from "@rendrr/core";
import { fetchPublic } from "./fetchPublic";

export const SHARE_MAX_ITEMS = 50;
const err = (m: string) => new AppError(m, 400, "bad-footage");
export const PHOTOS_PRIVATE = "That Google Photos link is not shared, so Rendrr cannot open it. In Google Photos, open the album or the video, press Share, then Create link, and send that link. Or use the Google Photos button in Rendrr's Add footage to choose from your own Google Photos.";

/** A Google Photos share link: photos.app.goo.gl/…, goo.gl/photos/…, photos.google.com/(u/N/)share/…, or a single
 *  item's photos.google.com/photo/… (private unless shared: the page then says how to share it). */
export function isPhotosLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.hostname === "photos.app.goo.gl") return true;
    if (u.hostname === "goo.gl" && u.pathname.startsWith("/photos/")) return true;
    return u.hostname === "photos.google.com" && /^\/(u\/\d+\/)?(share|photo|album|lr\/album|lr\/photo)\//.test(u.pathname);
  } catch { return false; }
}

export type SharedItem = { id: string; base: string; width: number; height: number; name: string };

/** The shared files behind a link: every file of an album, or the one file a single-item link points at. */
export async function sharedItems(raw: string): Promise<SharedItem[]> {
  if (!isPhotosLink(raw)) throw err("That is not a Google Photos link.");
  const got = await fetchPublic(raw, { max: 12 * 1024 * 1024, what: "Google Photos page", code: "bad-footage" }).catch((e) => {
    throw err(/answered 40[34]/.test((e as Error).message) ? PHOTOS_PRIVATE : `Google Photos did not open that link (${(e as Error).message}). Try again in a moment.`);
  });
  if (/(^|\.)accounts\.google\.com$/.test(got.url.hostname) || got.url.hostname !== "photos.google.com") throw err(PHOTOS_PRIVATE);
  const html = got.buf.toString("utf8");
  const items = parseItems(html);
  if (!items.length) throw err(/ServiceLogin|accounts\.google\.com\/v3\/signin/.test(html) ? PHOTOS_PRIVATE : "Rendrr found no photos or videos behind that Google Photos link. Check the album still has files, or use the Google Photos button in Add footage.");
  // A single shared photo or video: /share/<album>/photo/<item> (where a short link for one item lands too).
  const one = /\/photo\/([A-Za-z0-9_-]+)/.exec(got.url.pathname)?.[1];
  const pick = one ? items.filter((x) => x.id === one) : [];
  return (pick.length ? pick : items).slice(0, SHARE_MAX_ITEMS);
}

/** The files in a share page's data blocks: an album lists them ([id, [address, width, height, …], …] in data[1]); a
 *  single shared photo or video page has its one file as data[0]. Read with JSON.parse, never run. */
export function parseItems(html: string): SharedItem[] {
  const out: SharedItem[] = [];
  const seen = new Set<string>();
  const add = (e: unknown) => {
    if (!Array.isArray(e) || typeof e[0] !== "string" || !Array.isArray(e[1])) return;
    const [base, width, height] = e[1] as [unknown, unknown, unknown];
    if (typeof base !== "string" || !/^https:\/\/lh3\.googleusercontent\.com\//.test(base) || seen.has(e[0])) return;
    seen.add(e[0]);
    out.push({ id: e[0], base: base.replace(/=[^/]*$/, ""), width: Number(width) || 0, height: Number(height) || 0, name: "" });
  };
  for (const key of ["ds:1", "ds:0"]) {
    const at = html.indexOf(`key: '${key}'`);
    if (at < 0) continue;
    const a = html.indexOf("data:", at), end = html.indexOf("</script>", at);
    if (a < 0 || end < 0 || a > end) continue;
    let seg = html.slice(a + 5, end);
    const cut = seg.lastIndexOf(", sideChannel:");
    seg = cut >= 0 ? seg.slice(0, cut) : seg.replace(/\}\);\s*$/, "");
    let data: unknown;
    try { data = JSON.parse(seg); } catch { continue; }
    if (!Array.isArray(data)) continue;
    add(data[0]);
    if (Array.isArray(data[1])) for (const e of data[1] as unknown[]) add(e);
    if (out.length) break;
  }
  return out.map((x, i) => ({ ...x, name: `Google Photos ${i + 1}` }));
}

/** Where to download one shared file: its video first ("=dv"); a 404 there means it is a photo ("=d"). */
export const videoUrl = (it: SharedItem) => `${it.base}=dv`;
export const photoUrl = (it: SharedItem) => `${it.base}=d`;
export const notAVideo = (e: unknown) => /answered 404\b/.test((e as Error)?.message || "");
