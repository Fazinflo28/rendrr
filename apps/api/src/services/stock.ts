// Stock footage and AI video services (New drops › "Connect to …"): the user connects a service with their own key
// (kept encrypted, one per service), searches it from Rendrr (Add footage › Stock & AI, the Library, their AI) and
// brings clips into their library, or into an edit; Higgsfield makes new clips from a prompt. A clip comes in in the
// background as a job (a big file takes a while): the page and the AI poll the job until it names the video.
//
// Internet Archive needs no key (only reusable clips are searched: public domain or Creative Commons). Artlist and
// Envato Elements have no public API: Rendrr says so plainly and takes the clip's own download link (or the file).
import { AppError, decrypt, encrypt, redis, signGet } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { createHmac, randomBytes } from "node:crypto";
import { footageFromDownload, footageFromSource } from "./footage";

export const STOCK_PROVIDERS = ["internet_archive", "coverr", "shutterstock", "adobe_stock", "storyblocks", "higgsfield", "artlist", "envato"] as const;
export type StockProvider = (typeof STOCK_PROVIDERS)[number];

export type StockItem = {
  id: string; title: string; thumb: string | null; preview: string | null; duration: number | null;
  width: number | null; height: number | null; kind: "video" | "image"; license?: string | null; note?: string | null;
};
type Creds = Record<string, string>;
type Field = { key: string; label: string; secret?: boolean; optional?: boolean; placeholder?: string };
type Dl = { url: string; headers?: Record<string, string>; name: string };

/** What each service is and needs (shown on the connect form; never the user's values). */
type Meta = {
  id: StockProvider; name: string; kind: "stock" | "ai" | "link"; blurb: string; site: string; keyUrl?: string;
  fields: Field[]; /** true: works with no key. */ open?: boolean; /** what to know before importing */ terms: string;
};
export const PROVIDER_META: Meta[] = [
  { id: "internet_archive", name: "Internet Archive", kind: "stock", open: true, site: "https://archive.org/details/movies", fields: [],
    blurb: "Public domain and Creative Commons films, archive footage and newsreels. No account needed.",
    terms: "Only clips marked public domain or Creative Commons are searched. Each clip shows its licence: some ask you to credit the author." },
  { id: "coverr", name: "Coverr", kind: "stock", site: "https://coverr.co", keyUrl: "https://api.coverr.co/docs/auth/",
    fields: [{ key: "apiKey", label: "Coverr API key", secret: true }],
    blurb: "Free stock videos, vertical and horizontal.",
    terms: "Coverr gives API keys on request (team@coverr.co). Premium clips come watermarked unless your key includes them." },
  { id: "shutterstock", name: "Shutterstock", kind: "stock", site: "https://www.shutterstock.com/video", keyUrl: "https://www.shutterstock.com/account/developers/apps",
    fields: [{ key: "token", label: "Access token", secret: true, placeholder: "v2/…" }, { key: "subscriptionId", label: "Subscription id", optional: true, placeholder: "Found for you if left empty" }],
    blurb: "Search Shutterstock's video library and license clips with your own subscription.",
    terms: "Make an app in your Shutterstock developer account and generate an access token with the licenses.create and purchases.view scopes. Importing a clip licenses it on your subscription (it uses one of your downloads)." },
  { id: "adobe_stock", name: "Adobe Stock", kind: "stock", site: "https://stock.adobe.com/video", keyUrl: "https://developer.adobe.com/stock/docs/getting-started/",
    fields: [{ key: "apiKey", label: "API key (client id)", secret: true }, { key: "accessToken", label: "Access token (to license)", secret: true, optional: true }],
    blurb: "Search Adobe Stock video. With an access token, importing licenses the clip in full quality.",
    terms: "Adobe gives API access to Stock for Enterprise customers and approved partners. Without an access token you can import the watermarked preview (comp) to try a clip in your edit." },
  { id: "storyblocks", name: "Storyblocks", kind: "stock", site: "https://www.storyblocks.com/video", keyUrl: "https://developer.storyblocks.com/register",
    fields: [{ key: "publicKey", label: "Public key", secret: true }, { key: "privateKey", label: "Private key", secret: true }],
    blurb: "Unlimited-download stock footage with your Storyblocks API keys.",
    terms: "Storyblocks gives free test keys at developer.storyblocks.com; full keys come with a Storyblocks API plan." },
  { id: "higgsfield", name: "Higgsfield", kind: "ai", site: "https://higgsfield.ai", keyUrl: "https://console.higgsfield.ai",
    fields: [{ key: "keyId", label: "API key id", secret: true }, { key: "keySecret", label: "API key secret", secret: true }],
    blurb: "Generate video clips (Kling, Seedance) and pictures (Soul) from a prompt, or bring a picture to life.",
    terms: "Generations use credits on your Higgsfield account. Create an API key in the Higgsfield console." },
  { id: "artlist", name: "Artlist", kind: "link", site: "https://artlist.io/stock-footage", fields: [],
    blurb: "Artlist has no public API yet. Download a clip in Artlist and paste its download link here, or drop the file.",
    terms: "Rendrr cannot sign in to Artlist for you. Clips you download with your Artlist plan are yours to use under its licence." },
  { id: "envato", name: "Envato Elements", kind: "link", site: "https://elements.envato.com/stock-video", fields: [],
    blurb: "Envato Elements has no public API for its library. Download a clip in Elements and paste its download link here, or drop the file.",
    terms: "Rendrr cannot sign in to Envato for you. Register each clip to your project in Elements as its licence asks." },
];
export const metaOf = (p: string) => PROVIDER_META.find((m) => m.id === p);

const err = (m: string, status = 400, code = "stock") => new AppError(m, status, code);
const UA = "Rendrr/1.0 (video editor)";
const num = (x: unknown) => (typeof x === "number" && isFinite(x) ? x : typeof x === "string" && x.trim() && isFinite(Number(x)) ? Number(x) : null);

async function getJson(url: string, init: RequestInit & { what: string }): Promise<any> {
  const r = await fetch(url, { ...init, headers: { "user-agent": UA, accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(25_000) }).catch((e) => { throw err(`${init.what} did not answer (${(e as Error).message}). Try again in a moment.`, 502); });
  const text = await r.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (r.status === 401 || r.status === 403) throw err(`${init.what} refused the key (${r.status}). Check it in Settings › Connected apps.${body?.message ? ` It said: ${String(body.message).slice(0, 200)}` : ""}`, 400, "stock-auth");
  if (r.status === 429) throw err(`${init.what} says too many requests right now. Try again in a minute.`, 429);
  if (!r.ok) throw err(`${init.what} answered ${r.status}${body?.message || body?.error ? `: ${String(body.message || body.error?.message || body.error).slice(0, 200)}` : ""}.`, 502);
  return body;
}

// ---------------- Credentials ----------------

export async function credsOf(userId: string, p: StockProvider): Promise<Creds | null> {
  const meta = metaOf(p)!;
  if (meta.open || meta.kind === "link") return {};
  const c = await prisma.stockConnection.findUnique({ where: { userId_provider: { userId, provider: p } } });
  if (!c) return null;
  try { return JSON.parse(decrypt(c.secret)) as Creds; } catch { return null; }
}
async function needCreds(userId: string, p: StockProvider): Promise<Creds> {
  const c = await credsOf(userId, p);
  if (!c) throw err(`Connect ${metaOf(p)!.name} first (Settings › Connected apps, or Add footage › Stock & AI).`, 409, "stock-connect");
  return c;
}

/** The services and which the user has connected (no secrets: the last 4 characters of the key at most). */
export async function listConnections(userId: string) {
  const rows = await prisma.stockConnection.findMany({ where: { userId } });
  const by = new Map(rows.map((r) => [r.provider, r]));
  return PROVIDER_META.map((m) => ({
    id: m.id, name: m.name, kind: m.kind, blurb: m.blurb, site: m.site, keyUrl: m.keyUrl ?? null, terms: m.terms,
    fields: m.fields.map((f) => ({ key: f.key, label: f.label, optional: !!f.optional, secret: !!f.secret, placeholder: f.placeholder ?? "" })),
    open: !!m.open, connected: m.open || m.kind === "link" ? true : by.has(m.id), hint: by.get(m.id)?.label ?? null, connectedAt: by.get(m.id)?.connectedAt ?? null,
    canSearch: m.kind === "stock", canGenerate: m.kind === "ai",
  }));
}

/** Checks the key with the service (a tiny search, or the account), then keeps it encrypted. */
export async function connectProvider(userId: string, p: StockProvider, raw: Record<string, unknown>) {
  const meta = metaOf(p)!;
  if (meta.open || meta.kind === "link") throw err(`${meta.name} needs no key.`);
  const creds: Creds = {};
  for (const f of meta.fields) {
    const v = typeof raw[f.key] === "string" ? (raw[f.key] as string).trim() : "";
    if (!v && !f.optional) throw err(`Enter the ${f.label.toLowerCase()}.`);
    if (v.length > 4000) throw err(`That ${f.label.toLowerCase()} is too long.`);
    if (v) creds[f.key] = v;
  }
  await ADAPTERS[p].verify!(creds);
  const first = creds[meta.fields[0].key] || "";
  const label = first.length > 8 ? `…${first.slice(-4)}` : "";
  const secret = encrypt(JSON.stringify(creds));
  await prisma.stockConnection.upsert({ where: { userId_provider: { userId, provider: p } }, create: { userId, provider: p, secret, label }, update: { secret, label, connectedAt: new Date() } });
  return (await listConnections(userId)).find((x) => x.id === p)!;
}
export async function disconnectProvider(userId: string, p: StockProvider) {
  await prisma.stockConnection.deleteMany({ where: { userId, provider: p } });
}

// ---------------- Adapters ----------------

type SearchOpts = { page: number; perPage: number; orientation?: "landscape" | "portrait" | null };
type Adapter = {
  verify?: (c: Creds) => Promise<void>;
  search?: (c: Creds, q: string, o: SearchOpts) => Promise<{ items: StockItem[]; total: number | null }>;
  download?: (c: Creds, id: string, ctx: { userId: string }) => Promise<Dl>;
};

// Internet Archive: reusable films only (public domain or Creative Commons).
const IA_REUSABLE = "(licenseurl:*creativecommons.org* OR licenseurl:*publicdomain* OR collection:prelinger OR collection:publicdomainfilms OR collection:pdmovies)";
const iaLicense = (u?: string) => !u ? "Public domain (check the item page)" : /publicdomain|\/zero\//.test(u) ? "Public domain" : /creativecommons\.org\/licenses\/([a-z-]+)/.exec(u)?.[1] ? `CC ${/creativecommons\.org\/licenses\/([a-z-]+)/.exec(u)![1].toUpperCase()}` : u;
const IA_ID = /^[A-Za-z0-9._-]{1,120}$/;
const internetArchive: Adapter = {
  async search(_c, q, o) {
    const qs = new URLSearchParams({ q: `(${q || "film"}) AND mediatype:movies AND ${IA_REUSABLE}`, rows: String(o.perPage), page: String(o.page), output: "json", "sort[]": "downloads desc" });
    for (const f of ["identifier", "title", "licenseurl", "runtime"]) qs.append("fl[]", f);
    const d = await getJson(`https://archive.org/advancedsearch.php?${qs}`, { what: "Internet Archive" });
    const docs: any[] = d?.response?.docs ?? [];
    return { total: num(d?.response?.numFound), items: docs.filter((x) => IA_ID.test(x.identifier || "")).map((x) => ({
      id: x.identifier, title: String(Array.isArray(x.title) ? x.title[0] : x.title || x.identifier).slice(0, 200), thumb: `https://archive.org/services/img/${encodeURIComponent(x.identifier)}`,
      preview: null, duration: runtimeSeconds(x.runtime), width: null, height: null, kind: "video" as const, license: iaLicense(x.licenseurl), note: null })) };
  },
  async download(_c, id) {
    if (!IA_ID.test(id)) throw err("That is not an Internet Archive item.");
    const d = await getJson(`https://archive.org/metadata/${encodeURIComponent(id)}`, { what: "Internet Archive" });
    const files: any[] = d?.files ?? [];
    const lic = String(d?.metadata?.licenseurl || "");
    const cols = ([] as string[]).concat(d?.metadata?.collection ?? []);
    if (!lic && !cols.some((c) => /prelinger|publicdomainfilms|pdmovies/.test(c))) throw err("That item is not marked public domain or Creative Commons, so Rendrr does not bring it in.");
    const vids = files.filter((f) => /\.(mp4|m4v|mov|webm)$/i.test(f.name || "") && !/\.thumbs\//.test(f.name) && Number(f.size || 0) > 0 && Number(f.size) < 2 * 1024 ** 3);
    // The best that fits: an h.264 derivative (512 kb/s ones are tiny), else the largest playable file.
    const score = (f: any) => (/h\.264 hd/i.test(f.format) ? 4 : /h\.264|mpeg4/i.test(f.format) ? 3 : /\.mp4$/i.test(f.name) ? 2 : 1) * 1e12 + Number(f.size);
    const best = vids.sort((a, b) => score(b) - score(a))[0];
    if (!best) throw err("That item has no video file Rendrr can use.");
    return { url: `https://archive.org/download/${encodeURIComponent(id)}/${best.name.split("/").map(encodeURIComponent).join("/")}`, name: String(d?.metadata?.title || id).slice(0, 120) };
  },
};
function runtimeSeconds(r: unknown): number | null {
  const s = String(Array.isArray(r) ? r[0] : r ?? "").trim();
  if (!s) return null;
  const hms = /^(\d+):(\d{1,2})(?::(\d{1,2}))?/.exec(s);
  if (hms) return hms[3] != null ? +hms[1] * 3600 + +hms[2] * 60 + +hms[3] : +hms[1] * 60 + +hms[2];
  const min = /([\d.]+)\s*min/i.exec(s);
  return min ? Math.round(Number(min[1]) * 60) : num(s);
}

// Coverr: x-api-key; urls=true gives the files.
const COVERR = "https://api.coverr.co";
const coverrItem = (h: any): StockItem => ({ id: String(h.id), title: String(h.title || "Coverr clip").slice(0, 200), thumb: h.thumbnail || h.poster || null, preview: h.urls?.mp4_preview || null,
  duration: num(h.duration), width: num(h.max_width), height: num(h.max_height), kind: "video", license: "Coverr licence (free to use)", note: h.is_premium ? "Premium" : null });
const coverr: Adapter = {
  async verify(c) { await getJson(`${COVERR}/videos?page_size=1`, { what: "Coverr", headers: { "x-api-key": c.apiKey } }); },
  async search(c, q, o) {
    const qs = new URLSearchParams({ query: q, page: String(o.page - 1), page_size: String(o.perPage), urls: "true" });
    if (o.orientation) qs.set("filter", `is_vertical:${o.orientation === "portrait"}`);
    const d = await getJson(`${COVERR}/videos?${qs}`, { what: "Coverr", headers: { "x-api-key": c.apiKey } });
    return { total: num(d?.total), items: (d?.hits ?? []).map(coverrItem) };
  },
  async download(c, id) {
    const h = await getJson(`${COVERR}/videos/${encodeURIComponent(id)}`, { what: "Coverr", headers: { "x-api-key": c.apiKey } });
    const url = h?.urls?.mp4_download || h?.urls?.mp4;
    if (!url) throw err("Coverr did not give that clip's file.");
    void fetch(`${COVERR}/videos/${encodeURIComponent(id)}/stats/downloads`, { method: "PATCH", headers: { "x-api-key": c.apiKey, "user-agent": UA }, signal: AbortSignal.timeout(10_000) }).catch(() => {});
    return { url, name: String(h.title || "Coverr clip").slice(0, 120) };
  },
};

// Shutterstock: a user access token; importing licenses the clip (HD) on the user's subscription.
const SS = "https://api.shutterstock.com";
const ssHead = (c: Creds) => ({ authorization: `Bearer ${c.token}` });
async function ssSubscription(c: Creds): Promise<string> {
  if (c.subscriptionId) return c.subscriptionId;
  const d = await getJson(`${SS}/v2/user/subscriptions`, { what: "Shutterstock", headers: ssHead(c) });
  const subs: any[] = d?.data ?? [];
  const vid = subs.find((s) => (s.formats || []).some((f: any) => f.media_type === "footage" || f.media_type === "video")) ?? subs[0];
  if (!vid?.id) throw err("Your Shutterstock account has no subscription to license clips with. Add one on Shutterstock, then try again.", 400, "stock-subscription");
  return String(vid.id);
}
const shutterstock: Adapter = {
  async verify(c) { await getJson(`${SS}/v2/user`, { what: "Shutterstock", headers: ssHead(c) }); },
  async search(c, q, o) {
    const qs = new URLSearchParams({ query: q, page: String(o.page), per_page: String(o.perPage), view: "full", sort: "relevance" });
    if (o.orientation) qs.set("aspect_ratio", o.orientation === "portrait" ? "9_16" : "16_9");
    const d = await getJson(`${SS}/v2/videos/search?${qs}`, { what: "Shutterstock", headers: ssHead(c) });
    return { total: num(d?.total_count), items: (d?.data ?? []).map((v: any) => ({ id: String(v.id), title: String(v.description || "Shutterstock clip").slice(0, 200),
      thumb: v.assets?.thumb_jpg?.url || v.assets?.preview_jpg?.url || null, preview: v.assets?.preview_mp4?.url || null, duration: num(v.duration),
      width: num(v.assets?.hd?.width), height: num(v.assets?.hd?.height), kind: "video" as const, license: "Licensed on your subscription when imported", note: null })) };
  },
  async download(c, id) {
    if (!/^\d{1,20}$/.test(id)) throw err("That is not a Shutterstock clip.");
    const subscription_id = await ssSubscription(c);
    const d = await getJson(`${SS}/v2/videos/licenses`, { what: "Shutterstock", method: "POST", headers: { ...ssHead(c), "content-type": "application/json" }, body: JSON.stringify({ videos: [{ video_id: id, subscription_id, size: "hd" }] }) });
    const row = d?.data?.[0];
    if (row?.error) throw err(`Shutterstock could not license that clip: ${String(row.error).slice(0, 200)}`);
    const url = row?.download?.url;
    if (!url) throw err("Shutterstock licensed the clip but gave no download link. Find it in your Shutterstock downloads.");
    return { url, name: `Shutterstock ${id}` };
  },
};

// Adobe Stock: x-api-key search; with the user's access token a clip is licensed and downloaded in full, without it the
// watermarked comp comes in (said on the clip's name).
const AS = "https://stock.adobe.io/Rest";
const asHead = (c: Creds) => ({ "x-api-key": c.apiKey, "x-product": "Rendrr/1.0", ...(c.accessToken ? { authorization: `Bearer ${c.accessToken}` } : {}) });
const AS_COLS = ["id", "title", "thumbnail_url", "video_small_preview_url", "video_preview_url", "comp_url", "duration", "width", "height", "is_licensed"];
async function asSearch(c: Creds, params: Record<string, string>) {
  const qs = new URLSearchParams({ locale: "en_US", "search_parameters[filters][content_type:video]": "1", "search_parameters[filters][premium]": "all", ...params });
  for (const col of AS_COLS) qs.append("result_columns[]", col);
  return getJson(`${AS}/Media/1/Search/Files?${qs}`, { what: "Adobe Stock", headers: asHead(c) });
}
const adobeStock: Adapter = {
  async verify(c) { await asSearch(c, { "search_parameters[words]": "ocean", "search_parameters[limit]": "1" }); },
  async search(c, q, o) {
    const p: Record<string, string> = { "search_parameters[words]": q, "search_parameters[limit]": String(o.perPage), "search_parameters[offset]": String((o.page - 1) * o.perPage) };
    if (o.orientation) p["search_parameters[filters][orientation]"] = o.orientation === "portrait" ? "vertical" : "horizontal";
    const d = await asSearch(c, p);
    return { total: num(d?.nb_results), items: (d?.files ?? []).map((f: any) => ({ id: String(f.id), title: String(f.title || "Adobe Stock clip").slice(0, 200), thumb: f.thumbnail_url || null,
      preview: f.video_small_preview_url || f.video_preview_url || null, duration: num(f.duration) != null ? Math.round(num(f.duration)! / 1000) : null, width: num(f.width), height: num(f.height),
      kind: "video" as const, license: c.accessToken ? (f.is_licensed ? "Already licensed" : "Licensed with your Adobe plan when imported") : "Watermarked preview (add an access token to license)", note: null })) };
  },
  async download(c, id) {
    if (!/^\d{1,20}$/.test(id)) throw err("That is not an Adobe Stock clip.");
    if (!c.accessToken) {
      const d = await asSearch(c, { "search_parameters[media_id]": id, "search_parameters[limit]": "1" });
      const f = d?.files?.[0];
      const url = f?.comp_url || f?.video_preview_url;
      if (!url) throw err("Adobe Stock gave no preview of that clip.");
      return { url, name: `${String(f.title || "Adobe Stock").slice(0, 90)} (watermarked preview)` };
    }
    const d = await getJson(`${AS}/Libraries/1/Content/License?content_id=${id}&license=Video_HD`, { what: "Adobe Stock", headers: asHead(c) });
    const got = d?.contents?.[id]?.purchase_details;
    if (!got?.url) throw err(`Adobe Stock did not license that clip${got?.state ? ` (${got.state})` : ""}. Check your plan's quota on stock.adobe.com.`);
    return { url: got.url, headers: { authorization: `Bearer ${c.accessToken}`, "x-api-key": c.apiKey }, name: `Adobe Stock ${id}` };
  },
};

// Storyblocks: HMAC-SHA256 of the resource path with key privateKey + expires, as url parameters.
const SB = "https://api.storyblocks.com";
function sbUrl(c: Creds, resource: string, params: Record<string, string>) {
  const expires = String(Math.floor(Date.now() / 1000) + 3600);
  const hmac = createHmac("sha256", c.privateKey + expires).update(resource).digest("hex");
  return `${SB}${resource}?${new URLSearchParams({ APIKEY: c.publicKey, EXPIRES: expires, HMAC: hmac, ...params })}`;
}
const sbIds = (userId: string) => ({ user_id: createHmac("sha256", "rendrr-storyblocks").update(userId).digest("hex").slice(0, 24), project_id: "rendrr-library" });
const storyblocks: Adapter = {
  async verify(c) { await getJson(sbUrl(c, "/api/v2/videos/search", { keywords: "ocean", results_per_page: "1", user_id: "verify", project_id: "verify" }), { what: "Storyblocks" }); },
  async search(c, q, o) {
    const p: Record<string, string> = { keywords: q, page: String(o.page), results_per_page: String(o.perPage), ...sbIds("search") };
    if (o.orientation) p.orientation = o.orientation === "portrait" ? "vertical" : "horizontal";
    const d = await getJson(sbUrl(c, "/api/v2/videos/search", p), { what: "Storyblocks" });
    return { total: num(d?.total_results), items: (d?.results ?? []).map((v: any) => ({ id: String(v.id), title: String(v.title || "Storyblocks clip").slice(0, 200), thumb: v.thumbnail_url || null,
      preview: v.preview_urls?._480p || v.preview_urls?._360p || v.preview_urls?._720p || null, duration: num(v.duration), width: null, height: null, kind: "video" as const, license: "Storyblocks licence", note: null })) };
  },
  async download(c, id, ctx) {
    if (!/^\d{1,20}$/.test(id)) throw err("That is not a Storyblocks clip.");
    const d = await getJson(sbUrl(c, `/api/v2/videos/stock-item/download/${id}`, sbIds(ctx.userId)), { what: "Storyblocks" });
    const mp4 = d?.MP4 || {};
    const url = mp4._1080p || mp4._720p || Object.values(mp4)[0] || Object.values(d?.MOV || {})[0];
    if (!url) throw err("Storyblocks gave no file for that clip.");
    return { url: String(url), name: `Storyblocks ${id}` };
  },
};

// Higgsfield: generation only (no search). Submit, poll status_url, take video.url / images[0].url.
const HF = "https://api.higgsfield.ai";
const hfHead = (c: Creds) => ({ authorization: `Key ${c.keyId}:${c.keySecret}` });
export const HF_MODELS = [
  { id: "kling-2.6", name: "Kling 2.6 Pro", out: "video", t2v: "/kling-video/v2.6/pro/text-to-video", i2v: "/kling-video/v2.6/pro/image-to-video", durations: [5, 10], aspects: ["16:9", "9:16", "1:1"] },
  { id: "seedance-2.0", name: "Seedance 2.0", out: "video", t2v: "/bytedance/seedance-2.0/text-to-video", i2v: "/bytedance/seedance-2.0/image-to-video", durations: [5, 10, 15], aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] },
  { id: "soul-2", name: "Soul 2 (picture)", out: "image", t2v: "/higgsfield-ai/soul/v2/standard", i2v: null, durations: [], aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "2:3", "3:2"] },
] as const;
const higgsfield: Adapter = {
  async verify(c) {
    // No account endpoint is documented: an unknown request id answers 404 with a good key, 401/403 with a bad one.
    const r = await fetch(`${HF}/requests/00000000-0000-4000-8000-000000000000/status`, { headers: { ...hfHead(c), "user-agent": UA }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r) throw err("Higgsfield did not answer. Try again in a moment.", 502);
    if (r.status === 401 || r.status === 403) throw err("Higgsfield refused that key. Check the key id and secret in the Higgsfield console.", 400, "stock-auth");
  },
};

export const ADAPTERS: Record<StockProvider, Adapter> = { internet_archive: internetArchive, coverr, shutterstock, adobe_stock: adobeStock, storyblocks, higgsfield, artlist: {}, envato: {} };

export function providerOf(p: string): StockProvider {
  if (!(STOCK_PROVIDERS as readonly string[]).includes(p)) throw err("Rendrr does not know that service.", 404, "not-found");
  return p as StockProvider;
}

export async function searchStock(userId: string, p: StockProvider, q: string, o: Partial<SearchOpts>) {
  const a = ADAPTERS[p];
  if (!a.search) throw err(metaOf(p)!.kind === "ai" ? `${metaOf(p)!.name} makes clips from a prompt: use generate.` : `${metaOf(p)!.name} has no public API to search. Paste a clip's download link instead.`);
  const query = q.trim().slice(0, 200);
  if (!query && p !== "internet_archive") throw err("Type what to look for.");
  const creds = await needCreds(userId, p);
  const page = Math.max(1, Math.min(50, Math.floor(o.page || 1))), perPage = Math.max(1, Math.min(40, Math.floor(o.perPage || 24)));
  const key = `stock:q:${p}:${userId}:${page}:${perPage}:${o.orientation || ""}:${query.toLowerCase()}`;
  const hit = await redis().get(key).catch(() => null);
  if (hit) return JSON.parse(hit);
  const r = await a.search(creds, query, { page, perPage, orientation: o.orientation ?? null });
  const out = { provider: p, query, page, perPage, total: r.total, items: r.items };
  await redis().set(key, JSON.stringify(out), "EX", 600).catch(() => {});
  return out;
}

// ---------------- Jobs: a clip coming in, or being made ----------------

export type StockJob = {
  id: string; userId: string; provider: StockProvider; kind: "import" | "generate"; title: string; thumb: string | null;
  projectId: string | null; libraryFolder: string | null; ai?: "claude" | "chatgpt"; aiName?: string;
  status: "queued" | "generating" | "downloading" | "ready" | "failed"; videoId: string | null; error: string | null; at: number;
  /** Higgsfield: its request and where to ask about it. */
  hf?: { requestId: string; statusUrl: string; out: "video" | "image"; checkedAt?: number; claimed?: boolean };
  itemId?: string; prompt?: string;
};
const jobKey = (id: string) => `stockjob:${id}`;
const listKey = (userId: string) => `stockjobs:${userId}`;
const JOB_TTL = 3 * 24 * 3600;
async function saveJob(j: StockJob) {
  await redis().set(jobKey(j.id), JSON.stringify(j), "EX", JOB_TTL);
  await redis().lpush(listKey(j.userId), j.id);
  await redis().ltrim(listKey(j.userId), 0, 49);
  await redis().expire(listKey(j.userId), JOB_TTL);
}
async function patchJob(id: string, fn: (j: StockJob) => void) {
  const raw = await redis().get(jobKey(id));
  if (!raw) return;
  const j = JSON.parse(raw) as StockJob;
  fn(j);
  await redis().set(jobKey(id), JSON.stringify(j), "EX", JOB_TTL);
}
export async function ownJob(userId: string, id: string): Promise<StockJob> {
  const raw = /^[A-Za-z0-9_-]{8,64}$/.test(id) ? await redis().get(jobKey(id)) : null;
  const j = raw ? (JSON.parse(raw) as StockJob) : null;
  if (!j || j.userId !== userId) throw err("That import is not there any more.", 404, "not-found");
  return j;
}
export const jobOut = (j: StockJob) => ({ id: j.id, provider: j.provider, kind: j.kind, title: j.title, thumb: j.thumb, status: j.status, videoId: j.videoId, error: j.error, projectId: j.projectId, at: j.at, prompt: j.prompt ?? null });
export async function recentJobs(userId: string) {
  const ids = Array.from(new Set(await redis().lrange(listKey(userId), 0, 49)));
  const raws = ids.length ? await redis().mget(...ids.map(jobKey)) : [];
  return raws.filter((x): x is string => !!x).map((x) => JSON.parse(x) as StockJob).map(jobOut);
}

type JobOpts = { projectId?: string | null; libraryFolder?: string | null; ai?: "claude" | "chatgpt"; aiName?: string };
const newJob = (userId: string, p: StockProvider, kind: StockJob["kind"], title: string, thumb: string | null, o: JobOpts): StockJob => ({
  id: randomBytes(12).toString("base64url"), userId, provider: p, kind, title: title.slice(0, 200), thumb, projectId: o.projectId ?? null, libraryFolder: o.libraryFolder ?? null,
  ai: o.ai, aiName: o.aiName, status: "queued", videoId: null, error: null, at: Date.now() });

const footOpts = (j: StockJob, name: string) => ({ name, projectId: j.projectId, libraryFolder: j.libraryFolder, ai: j.ai, aiName: j.aiName, kind: "footage" as const });

/** A clip from a stock service brought into the library (and the edit, when given), in the background. */
export async function importStock(userId: string, p: StockProvider, itemId: string, o: JobOpts & { title?: string | null; thumb?: string | null }) {
  const a = ADAPTERS[p];
  if (!a.download) throw err(`${metaOf(p)!.name} has no API to download from. Paste the clip's download link instead.`);
  if (!itemId || itemId.length > 200) throw err("Choose a clip.");
  const creds = await needCreds(userId, p);
  const j = { ...newJob(userId, p, "import", o.title || `${metaOf(p)!.name} clip`, o.thumb ?? null, o), itemId, status: "downloading" as const };
  await saveJob(j);
  void (async () => {
    try {
      const dl = await a.download!(creds, itemId, { userId });
      const v = await footageFromDownload(userId, { url: dl.url, headers: dl.headers, name: o.title?.trim() || dl.name }, footOpts(j, o.title?.trim() || dl.name));
      await patchJob(j.id, (x) => { x.status = "ready"; x.videoId = v.id; });
    } catch (e) { await patchJob(j.id, (x) => { x.status = "failed"; x.error = (e as Error).message.slice(0, 400); }); }
  })();
  return jobOut(j);
}

/** Artlist / Envato: a download link the user copied from the service (Rendrr cannot sign in there). */
export async function importStockLink(userId: string, p: StockProvider, url: string, o: JobOpts & { title?: string | null }) {
  if (metaOf(p)!.kind !== "link") throw err("Use search and import for this service.");
  let u: URL;
  try { u = new URL(url.trim()); } catch { throw err("Paste the clip's download link (it starts with https://)."); }
  if (u.protocol !== "https:") throw err("Paste the clip's download link (it starts with https://).");
  const name = o.title?.trim() || `${metaOf(p)!.name} clip`;
  const j = { ...newJob(userId, p, "import", name, null, o), status: "downloading" as const };
  await saveJob(j);
  void (async () => {
    try {
      const v = await footageFromSource(userId, { url: u.href, ...footOpts(j, name) });
      await patchJob(j.id, (x) => { x.status = "ready"; x.videoId = v.id; });
    } catch (e) { await patchJob(j.id, (x) => { x.status = "failed"; x.error = (e as Error).message.slice(0, 400); }); }
  })();
  return jobOut(j);
}

/** A public link to a picture for image-to-video: an https link, or a picture in the user's library (a signed link). */
async function imageLink(userId: string, i: { imageUrl?: string | null; imageVideoId?: string | null }): Promise<string | null> {
  if (i.imageVideoId) {
    const v = await prisma.video.findUnique({ where: { id: i.imageVideoId } });
    if (!v || v.userId !== userId || v.deletedAt) throw err("That picture is not in your library.", 404, "not-found");
    const key = v.still ? v.sourceKey || v.thumbKey : v.thumbKey;
    if (!key) throw err("That picture is still being prepared. Try again in a moment.");
    return signGet(key, 6 * 3600);
  }
  if (i.imageUrl) {
    try { if (new URL(i.imageUrl).protocol !== "https:") throw 0; } catch { throw err("The picture link must start with https://."); }
    return i.imageUrl;
  }
  return null;
}

/** A Higgsfield generation: submitted now, polled (here in the background, and by whoever looks at the job). */
export async function generateClip(userId: string, i: JobOpts & { model?: string | null; prompt: string; aspect?: string | null; duration?: number | null; imageUrl?: string | null; imageVideoId?: string | null }) {
  const creds = await needCreds(userId, "higgsfield");
  const prompt = (i.prompt || "").trim().slice(0, 2000);
  if (!prompt) throw err("Describe the clip to make.");
  const m = HF_MODELS.find((x) => x.id === (i.model || "kling-2.6"));
  if (!m) throw err(`Pick a model: ${HF_MODELS.map((x) => x.id).join(", ")}.`);
  const image = await imageLink(userId, i);
  if (image && !m.i2v) throw err(`${m.name} makes pictures from text only. Pick ${HF_MODELS.filter((x) => x.i2v).map((x) => x.id).join(" or ")} to bring a picture to life.`);
  const aspect = i.aspect && (m.aspects as readonly string[]).includes(i.aspect) ? i.aspect : m.aspects[0];
  const body: Record<string, unknown> = { prompt };
  if (m.out === "video") {
    const durs = m.durations as readonly number[];
    body.duration = durs.includes(Number(i.duration)) ? Number(i.duration) : durs[0];
    if (image) body.image_url = image; else body.aspect_ratio = aspect;
    if (m.id === "kling-2.6" && image) body.aspect_ratio = aspect;
  } else { body.aspect_ratio = aspect; body.resolution = "1080p"; }
  const path = image ? m.i2v! : m.t2v;
  const j0 = newJob(userId, "higgsfield", "generate", prompt.slice(0, 80), null, i);
  const d = await getJson(`${HF}${path}`, { what: "Higgsfield", method: "POST", headers: { ...hfHead(creds), "content-type": "application/json", "idempotency-key": j0.id }, body: JSON.stringify(body) });
  if (!d?.request_id) throw err("Higgsfield did not take the request. Try again.", 502);
  const statusUrl = typeof d.status_url === "string" && d.status_url.startsWith(`${HF}/`) ? d.status_url : `${HF}/requests/${encodeURIComponent(d.request_id)}/status`;
  const j: StockJob = { ...j0, status: "generating", prompt, hf: { requestId: String(d.request_id), statusUrl, out: m.out } };
  await saveJob(j);
  void (async () => { // checks for up to 30 minutes; the page and the AI looking at the job check too
    for (let k = 0; k < 120; k++) {
      await new Promise((r) => setTimeout(r, k < 6 ? 5000 : 15000));
      const cur = await checkGeneration(userId, j.id, true).catch(() => null);
      if (!cur || cur.status === "ready" || cur.status === "failed") return;
    }
    await patchJob(j.id, (x) => { if (x.status === "generating") { x.status = "failed"; x.error = "Higgsfield took longer than 30 minutes. Check your Higgsfield account for the result."; } });
  })();
  return jobOut(j);
}

/** Asks Higgsfield about a generation (at most every 4 s), and once done brings the result in (claimed once). */
export async function checkGeneration(userId: string, id: string, force = false) {
  const j = await ownJob(userId, id);
  if (j.kind !== "generate" || j.status !== "generating" || !j.hf) return jobOut(j);
  if (!force && Date.now() - (j.hf.checkedAt ?? 0) < 4000) return jobOut(j);
  await patchJob(id, (x) => { if (x.hf) x.hf.checkedAt = Date.now(); });
  const creds = await credsOf(userId, "higgsfield");
  if (!creds) { await patchJob(id, (x) => { x.status = "failed"; x.error = "Higgsfield was disconnected."; }); return jobOut(await ownJob(userId, id)); }
  const d = await getJson(j.hf.statusUrl, { what: "Higgsfield", headers: hfHead(creds) });
  const st = String(d?.status || "");
  if (["failed", "nsfw", "canceled"].includes(st)) {
    const why = st === "nsfw" ? "Higgsfield's moderation refused the prompt or the result." : st === "canceled" ? "The generation was canceled." : `Higgsfield could not make it${d?.error ? `: ${String(d.error?.message || d.error).slice(0, 200)}` : "."}`;
    await patchJob(id, (x) => { x.status = "failed"; x.error = why; });
  } else if (st === "completed") {
    const url = j.hf.out === "image" ? d?.images?.[0]?.url : d?.video?.url;
    if (!url) await patchJob(id, (x) => { x.status = "failed"; x.error = "Higgsfield finished but gave no file."; });
    else if (await redis().set(`${jobKey(id)}:claim`, "1", "EX", 3600, "NX")) {
      await patchJob(id, (x) => { x.status = "downloading"; x.thumb = j.hf!.out === "image" ? url : x.thumb; });
      try {
        const v = await footageFromDownload(userId, { url, name: `Higgsfield: ${j.title}` }, footOpts(j, `Higgsfield: ${j.title}`));
        await patchJob(id, (x) => { x.status = "ready"; x.videoId = v.id; });
      } catch (e) { await patchJob(id, (x) => { x.status = "failed"; x.error = (e as Error).message.slice(0, 400); }); }
    }
  }
  return jobOut(await ownJob(userId, id));
}

export async function jobView(userId: string, id: string) {
  const j = await ownJob(userId, id);
  return j.kind === "generate" && j.status === "generating" ? checkGeneration(userId, id) : jobOut(j);
}
