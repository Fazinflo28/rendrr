// Stock & AI services (Settings › Connected apps, /stock): each adapter's requests and how it reads the answers, with the
// services stood in for (fetch is replaced; nothing goes out). Needs nothing else.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, describe, it } from "node:test";
import { ADAPTERS, HF_MODELS, PROVIDER_META, STOCK_PROVIDERS } from "../src/services/stock";

const realFetch = globalThis.fetch;
type Seen = { url: string; init: RequestInit };
function stub(answer: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const seen: Seen[] = [];
  globalThis.fetch = (async (u: string | URL, init: RequestInit = {}) => {
    const url = String(u); seen.push({ url, init });
    const a = answer(url, init);
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return seen;
}
const hdr = (s: Seen, k: string) => new Headers(s.init.headers as HeadersInit).get(k);

describe("stock and AI services", () => {
  after(() => { globalThis.fetch = realFetch; });

  it("every provider is described; only keyed services ask for fields", () => {
    assert.deepEqual(PROVIDER_META.map((m) => m.id).sort(), [...STOCK_PROVIDERS].sort());
    for (const m of PROVIDER_META) assert.equal(m.fields.length > 0, !m.open && m.kind !== "link", m.id);
    assert.ok(HF_MODELS.every((m) => m.t2v.startsWith("/")));
  });

  it("Coverr: x-api-key, urls=true, 0-based pages, the mp4_download file", async () => {
    const seen = stub((url) => url.includes("/videos/7") ? { body: { id: 7, title: "Waves", urls: { mp4: "https://cdn/x.mp4", mp4_download: "https://cdn/x-dl.mp4" } } }
      : { body: { total: 1, hits: [{ id: 7, title: "Waves", thumbnail: "https://cdn/t.jpg", duration: 12.5, max_width: 1920, max_height: 1080, urls: { mp4_preview: "https://cdn/p.mp4" } }] } });
    const r = await ADAPTERS.coverr.search!({ apiKey: "k1" }, "ocean", { page: 2, perPage: 10, orientation: "portrait" });
    const u = new URL(seen[0].url);
    assert.equal(hdr(seen[0], "x-api-key"), "k1");
    assert.equal(u.searchParams.get("urls"), "true"); assert.equal(u.searchParams.get("page"), "1"); assert.equal(u.searchParams.get("filter"), "is_vertical:true");
    assert.deepEqual([r.items[0].width, r.items[0].height, r.items[0].preview, r.items[0].duration], [1920, 1080, "https://cdn/p.mp4", 12.5]);
    const d = await ADAPTERS.coverr.download!({ apiKey: "k1" }, "7", { userId: "u" });
    assert.equal(d.url, "https://cdn/x-dl.mp4");
  });

  it("a refused key says so plainly", async () => {
    stub(() => ({ status: 401, body: { message: "Invalid API_KEY" } }));
    await assert.rejects(ADAPTERS.coverr.verify!({ apiKey: "bad" }), /refused the key \(401\).*Invalid API_KEY/);
  });

  it("Shutterstock: finds the subscription, licenses the clip in HD, takes its download link", async () => {
    const seen = stub((url, init) => url.endsWith("/v2/user/subscriptions") ? { body: { data: [{ id: "s123", formats: [{ media_type: "footage" }] }] } }
      : init.method === "POST" ? { body: { data: [{ video_id: "42", download: { url: "https://dl/42.mp4" } }] } } : { body: {} });
    const d = await ADAPTERS.shutterstock.download!({ token: "v2/tok" }, "42", { userId: "u" });
    assert.equal(d.url, "https://dl/42.mp4");
    const lic = seen.find((s) => s.init.method === "POST")!;
    assert.equal(hdr(lic, "authorization"), "Bearer v2/tok");
    assert.deepEqual(JSON.parse(String(lic.init.body)), { videos: [{ video_id: "42", subscription_id: "s123", size: "hd" }] });
  });

  it("Storyblocks: HMAC of the resource with privateKey + expires; the 1080p MP4", async () => {
    const seen = stub(() => ({ body: { MP4: { _720p: "https://sb/720.mp4", _1080p: "https://sb/1080.mp4" } } }));
    const d = await ADAPTERS.storyblocks.download!({ publicKey: "pub", privateKey: "priv" }, "11851", { userId: "user-1" });
    assert.equal(d.url, "https://sb/1080.mp4");
    const u = new URL(seen[0].url);
    assert.equal(u.pathname, "/api/v2/videos/stock-item/download/11851");
    const want = createHmac("sha256", "priv" + u.searchParams.get("EXPIRES")).update(u.pathname).digest("hex");
    assert.equal(u.searchParams.get("HMAC"), want); assert.equal(u.searchParams.get("APIKEY"), "pub");
    assert.ok(u.searchParams.get("user_id") && !u.searchParams.get("user_id")!.includes("user-1"), "the user id is not sent as is");
  });

  it("Adobe Stock without a token brings the watermarked comp, and says so", async () => {
    stub(() => ({ body: { nb_results: 1, files: [{ id: 5, title: "Skyline", comp_url: "https://as/comp.mp4" }] } }));
    const d = await ADAPTERS.adobe_stock.download!({ apiKey: "k" }, "5", { userId: "u" });
    assert.equal(d.url, "https://as/comp.mp4"); assert.match(d.name, /watermarked/);
  });

  it("Internet Archive: only reusable films, the best playable file", async () => {
    const seen = stub((url) => url.includes("/metadata/") ? { body: { metadata: { title: "Old film", licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/" }, files: [
      { name: "film.mpg", format: "MPEG2", size: "900000000" }, { name: "film.mp4", format: "h.264", size: "90000000" }, { name: "film_512kb.mp4", format: "512Kb MPEG4", size: "20000000" }] } }
      : { body: { response: { numFound: 1, docs: [{ identifier: "film", title: "Old film", runtime: "12:30", licenseurl: "http://creativecommons.org/licenses/by/4.0/" }] } } });
    const r = await ADAPTERS.internet_archive.search!({}, "train", { page: 1, perPage: 5 });
    assert.match(new URL(seen[0].url).searchParams.get("q")!, /mediatype:movies AND \(licenseurl/);
    assert.deepEqual([r.items[0].duration, r.items[0].license], [750, "CC BY"]);
    const d = await ADAPTERS.internet_archive.download!({}, "film", { userId: "u" });
    assert.equal(d.url, "https://archive.org/download/film/film.mp4");
    stub(() => ({ body: { metadata: { title: "News" }, files: [{ name: "n.mp4", format: "h.264", size: "100" }] } }));
    await assert.rejects(ADAPTERS.internet_archive.download!({}, "news", { userId: "u" }), /not marked public domain/);
  });

  it("Higgsfield: a good key is not refused; a bad one is", async () => {
    stub(() => ({ status: 404, body: { detail: "not found" } }));
    await ADAPTERS.higgsfield.verify!({ keyId: "a", keySecret: "b" });
    const seen = stub(() => ({ status: 401, body: {} }));
    await assert.rejects(ADAPTERS.higgsfield.verify!({ keyId: "a", keySecret: "b" }), /refused/);
    assert.equal(hdr(seen[0], "authorization"), "Key a:b");
  });
});
