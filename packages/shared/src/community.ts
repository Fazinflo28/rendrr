// The Rendrr community: profiles with handles, a feed of posts, chat channels and DMs, the Creators list and the
// Academy (YouTube lessons). The routes and shapes are in the shared contract; these are the limits and the inputs.
import { z } from "zod";

export const POST_MAX = 1000;
export const CHAT_MAX = 2000;
export const BIO_MAX = 280;
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 24;
export const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
/** Per user, per minute. */
export const COMMUNITY_RATE = { posts: 10, chat: 30, follows: 60 } as const;
export const POST_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const POST_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export const CHAT_ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;
export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const COVER_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const CHAT_ATTACHMENT_TYPES = [
  "image/png", "image/jpeg", "image/webp", "image/gif",
  "video/mp4", "video/quicktime", "video/webm",
  "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav",
  "application/pdf", "application/zip", "text/plain",
] as const;

/** Words nobody can take as a handle: pages of the site, the team's names and words that read as official. */
export const RESERVED_HANDLES = new Set([
  "admin", "admins", "administrator", "rendrr", "rendrr_team", "rendrrteam", "team", "staff", "official", "support", "help",
  "api", "app", "www", "feed", "settings", "profile", "me", "u", "user", "users", "login", "logout", "signin", "signup",
  "register", "account", "billing", "pricing", "explore", "create", "creators", "academy", "community", "channels",
  "channel", "dm", "dms", "messages", "message", "posts", "post", "chat", "live", "trending", "search", "new", "edit",
  "about", "terms", "privacy", "legal", "security", "root", "system", "moderator", "mod", "mods", "null", "undefined",
  "everyone", "here", "announcements", "general", "showcase", "feedback", "templates", "library", "projects", "earnings",
  "my_templates", "admin_panel", "status", "docs", "blog", "jobs", "careers", "contact",
]);

/** The 6 channels every community starts with (seeded in the migration too). */
export const DEFAULT_CHANNELS = [
  { slug: "announcements", name: "announcements", topic: "News from the Rendrr team", kind: "announce" },
  { slug: "general", name: "general", topic: "Say hi and talk shop", kind: "text" },
  { slug: "showcase", name: "showcase", topic: "Post your best edits", kind: "text" },
  { slug: "feedback", name: "feedback", topic: "Ask for notes on a cut", kind: "text" },
  { slug: "templates", name: "templates", topic: "Share and find templates", kind: "text" },
  { slug: "help", name: "help", topic: "Questions about Rendrr", kind: "text" },
] as const;

/** A display name made into a handle: lowercase letters, digits and _ (accents dropped), at most 20 characters so a
 *  few digits still fit when it is taken. "" when nothing usable is left. */
export function slugHandle(name: string): string {
  return (name || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20)
    .replace(/_+$/g, "");
}

export const handleProblem = (h: string): string | null => {
  if (!HANDLE_RE.test(h)) return "A handle is 3 to 24 characters: lowercase letters, numbers and _.";
  if (RESERVED_HANDLES.has(h)) return "That handle is reserved. Try another one.";
  return null;
};

/** #hashtags in a text, lowercased and unique, in the order they appear. "a#b" and "&#39;" are not tags. */
export function parseHashtags(text: string): string[] {
  const out: string[] = [];
  for (const m of (text || "").matchAll(/(?<![\p{L}\p{N}_&/#])#([\p{L}\p{N}_]{1,50})/gu)) {
    const t = m[1].toLowerCase();
    if (/^\d+$/.test(t)) continue; // "#1" is a number, not a tag
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, 20);
}

/** @mentions in a text, lowercased and unique. An email address (a@b.com) is not a mention. */
export function parseMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of (text || "").matchAll(/(?<![\w@./])@([a-zA-Z0-9_]{3,24})(?![a-zA-Z0-9_])/g)) {
    const h = m[1].toLowerCase();
    if (!out.includes(h)) out.push(h);
  }
  return out.slice(0, 20);
}

/** The id of a YouTube video from a watch, youtu.be, shorts, embed or live link (null when it is not one). */
export function youtubeId(url: string): string | null {
  let u: URL;
  try { u = new URL((url || "").trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  const ok = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null);
  if (host === "youtu.be") return ok(u.pathname.split("/")[1]);
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
    const m = /^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
    if (m) return ok(m[2]);
  }
  return null;
}

const text = (max: number, what: string) => z.string().max(max, `${what} can be ${max} characters at most.`);
const linkField = z.string().trim().max(200, "Links can be 200 characters at most.");

export const CommunityProfilePatch = z.object({
  handle: z.string().trim().toLowerCase().optional(),
  name: z.string().trim().min(1, "Enter a name.").max(80, "Names can be 80 characters at most.").optional(),
  bio: text(BIO_MAX, "A bio").optional(),
  links: z.object({ instagram: linkField.optional(), youtube: linkField.optional(), x: linkField.optional(), tiktok: linkField.optional(), website: linkField.optional() }).optional(),
  coverKey: z.string().max(300).nullable().optional(),
});

export const UploadRequest = z.object({
  contentType: z.string().trim().toLowerCase().min(1).max(100),
  bytes: z.number({ invalid_type_error: "Send the file size in bytes." }).int().min(1, "That file is empty."),
  name: z.string().trim().max(200).optional(),
});

export const PostInput = z.object({
  text: text(POST_MAX, "A post").default(""),
  videoKey: z.string().max(300).optional().nullable(),
  ori: z.enum(["vertical", "horizontal"]).optional().nullable(),
  galleryItemId: z.string().max(60).optional().nullable(),
  parentId: z.string().max(60).optional().nullable(),
});

export const ChatInput = z.object({
  text: text(CHAT_MAX, "A message").default(""),
  replyToId: z.string().max(60).optional().nullable(),
  attachmentKey: z.string().max(300).optional().nullable(),
  attachmentName: z.string().trim().max(200).optional().nullable(),
});

export const ChatEdit = z.object({ text: text(CHAT_MAX, "A message").refine((t) => t.trim().length > 0, "Write something first.") });
export const ReactInput = z.object({ emoji: z.string().trim().min(1, "Pick an emoji.").max(16).refine((e) => !/[\s<>]/.test(e) && !/^[\w]+$/.test(e), "Pick an emoji.") });
export const DmOpen = z.object({ handle: z.string().trim().min(1, "Pick someone to message.").max(HANDLE_MAX + 1) });
export const AcademyAdd = z.object({
  url: z.string().trim().min(1, "Paste a YouTube link.").max(500),
  category: z.string().trim().min(1, "Pick a category.").max(60),
  title: z.string().trim().max(200).optional(),
  minutes: z.number().int().min(0).max(100_000).optional().nullable(),
});
