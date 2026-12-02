// Reference videos from a link: a YouTube, TikTok or Instagram video the user (or their AI) gives as a reference is
// downloaded by Rendrr's server (yt-dlp, on the worker) and kept as a reference only: private to that user, never
// footage for an edit, and deleted for good LINK_KEEP_DAYS after it came in. Only these sites' own addresses are taken
// (no other host is ever fetched this way), and every download has a time limit and a size and length cap.

/** The sites a reference can come from by link. */
export type LinkSite = "youtube" | "tiktok" | "instagram";
export const LINK_SITE_NAMES: Record<LinkSite, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" };

/** How long a reference from a link is kept (then it and its files are deleted for good). */
export const LINK_KEEP_DAYS = 30;
/** The longest video taken this way (a reference is an ad, a reel, a short; a long one is mostly not needed). */
export const LINK_MAX_SECONDS = 15 * 60;
/** The biggest file taken this way (yt-dlp stops past it). */
export const LINK_MAX_BYTES = 500 * 1024 * 1024;
/** The tallest picture fetched (1080p is plenty to copy a style from). */
export const LINK_MAX_HEIGHT = 1080;
/** Time limits: reading the video's details, the download itself, and the worker job around both. */
export const LINK_INFO_TIMEOUT_MS = 90_000;
export const LINK_DOWNLOAD_TIMEOUT_MS = 6 * 60_000;
export const LINK_JOB_TIMEOUT_MS = LINK_INFO_TIMEOUT_MS + LINK_DOWNLOAD_TIMEOUT_MS + 90_000;

const HOSTS: [RegExp, LinkSite][] = [
  [/^(www\.|m\.|music\.)?youtube\.com$/, "youtube"],
  [/^youtu\.be$/, "youtube"],
  [/^(www\.|m\.)?tiktok\.com$/, "tiktok"],
  [/^(vm|vt)\.tiktok\.com$/, "tiktok"],
  [/^(www\.)?instagram\.com$/, "instagram"],
];
/** Paths that are one video (not a channel, a profile or a playlist page). */
const VIDEO_PATH: Record<LinkSite, RegExp> = {
  youtube: /^\/(watch|shorts\/[\w-]{6,}|live\/[\w-]{6,}|embed\/[\w-]{6,}|v\/[\w-]{6,})\/?$|^\/[\w-]{6,}\/?$/,
  tiktok: /^\/@[^/]+\/(video|photo)\/\d+\/?$|^\/[\w-]{5,}\/?$|^\/t\/[\w-]{5,}\/?$/,
  instagram: /^\/(([\w.]+\/)?(reel|reels|p|tv)\/[\w-]{5,})\/?$/,
};

/** The site and the clean address of one video on YouTube, TikTok or Instagram; null for any other link. */
export function socialLink(raw: string | null | undefined): { site: LinkSite; url: string } | null {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || (u.port && u.port !== "443" && u.port !== "80")) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const site = HOSTS.find(([re]) => re.test(host))?.[1];
  if (!site) return null;
  const path = u.pathname.replace(/\/{2,}/g, "/");
  // youtu.be/<id> and youtube.com/watch?v=<id> are the same video; a youtube.com/<word> page is a channel, not a video.
  if (site === "youtube") {
    if (host === "youtu.be") { if (!/^\/[\w-]{6,}\/?$/.test(path)) return null; }
    else if (path === "/watch" || path === "/watch/") { if (!/^[\w-]{6,}$/.test(u.searchParams.get("v") || "")) return null; }
    else if (!/^\/(shorts|live|embed|v)\//.test(path)) return null;
  }
  if (!VIDEO_PATH[site].test(path)) return null;
  // Only what names the video is kept (a share link's tracking and a playlist are dropped).
  const keep = new URL(`https://${host === "youtu.be" ? "youtu.be" : host.replace(/^(m|music)\./, "www.")}${path}`);
  if (site === "youtube" && u.searchParams.get("v")) keep.searchParams.set("v", u.searchParams.get("v")!);
  if (site === "youtube" && /^\d+s?$/.test(u.searchParams.get("t") || "")) keep.searchParams.set("t", u.searchParams.get("t")!);
  return { site, url: keep.href };
}

/** The date a reference from a link is deleted, counted from when it came in. */
export const linkExpiry = (from = Date.now()) => new Date(from + LINK_KEEP_DAYS * 86_400_000);

/**
 * What yt-dlp said, as a message the user can act on: the site refused the server (a bot check, a sign-in), the video
 * is private, removed, too long or too big, or something else went wrong. Never the raw log.
 */
export function linkErrorText(site: LinkSite, log: string): string {
  const name = LINK_SITE_NAMES[site];
  const s = log.toLowerCase();
  const self = `Download it yourself and add it to Rendrr as a reference (drop the file in the Library, or upload: true from the chat).`;
  if (/confirm you.?re not a bot|sign in to confirm|429|too many requests|rate.?limit|blocked|forbidden|http error 403|captcha|unusual traffic|empty media response/.test(s))
    return `${name} blocked Rendrr's server from downloading this video (sites often stop downloads from servers). ${self}`;
  if (/private video|this video is private|private account|is private/.test(s)) return `This ${name} video is private, so it cannot be downloaded. ${self}`;
  if (/login required|log in|sign in|cookies|authentication|requested content is not available/.test(s))
    return `${name} only shows this video to signed-in people, so Rendrr's server cannot download it. ${self}`;
  if (/age.?restricted|confirm your age|inappropriate/.test(s)) return `${name} only shows this video after an age check, so Rendrr's server cannot download it. ${self}`;
  if (/not available in your country|geo.?restrict|not made this video available/.test(s)) return `${name} does not show this video where Rendrr's server is. ${self}`;
  if (/video unavailable|has been removed|no longer available|does not exist|not found|http error 404|deleted/.test(s)) return `That ${name} video is not there any more (removed, or the link is wrong).`;
  if (/is live|live event|premieres in|is_live|upcoming/.test(s)) return `That ${name} link is a live stream or not out yet: send it once it is a normal video.`;
  if (/file is larger than max-filesize|larger than/.test(s)) return `That ${name} video is over ${Math.round(LINK_MAX_BYTES / 1024 / 1024)} MB at 1080p, the most taken from a link. ${self}`;
  if (/unsupported url|no video formats|no video could be found|there is no video in this post/.test(s)) return `Rendrr found no video at that ${name} link (a photo post, or not a video page). Send the link of the video itself.`;
  if (/timed out|timeout|time limit/.test(s)) return `${name} was too slow to send this video, so Rendrr stopped. Try again in a few minutes, or ${self.charAt(0).toLowerCase()}${self.slice(1)}`;
  return `Rendrr's server could not download this ${name} video. Try again in a few minutes. If it fails again: ${self}`;
}
