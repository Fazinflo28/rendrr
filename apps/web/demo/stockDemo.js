// Stock & AI in the demo: the services, a few clips per search (pictures from the design's own sample stills), and
// imports and generations that finish after a moment. Nothing leaves the browser.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const META = [
  ["internet_archive", "Internet Archive", "stock", "Public domain and Creative Commons films, archive footage and newsreels. No account needed.", true],
  ["coverr", "Coverr", "stock", "Free stock videos, vertical and horizontal."],
  ["shutterstock", "Shutterstock", "stock", "Search Shutterstock's video library and license clips with your own subscription."],
  ["adobe_stock", "Adobe Stock", "stock", "Search Adobe Stock video. With an access token, importing licenses the clip in full quality."],
  ["storyblocks", "Storyblocks", "stock", "Unlimited-download stock footage with your Storyblocks API keys."],
  ["higgsfield", "Higgsfield", "ai", "Generate video clips (Kling, Seedance) and pictures (Soul) from a prompt, or bring a picture to life."],
  ["artlist", "Artlist", "link", "Artlist has no public API yet. Download a clip in Artlist and paste its download link here, or drop the file."],
  ["envato", "Envato Elements", "link", "Envato Elements has no public API for its library. Download a clip in Elements and paste its download link here, or drop the file."],
];
const FIELDS = { coverr: [["apiKey", "Coverr API key", 1]], shutterstock: [["token", "Access token", 1], ["subscriptionId", "Subscription id", 0, 1]], adobe_stock: [["apiKey", "API key (client id)", 1], ["accessToken", "Access token (to license)", 1, 1]], storyblocks: [["publicKey", "Public key", 1], ["privateKey", "Private key", 1]], higgsfield: [["keyId", "API key id", 1], ["keySecret", "API key secret", 1]] };
const connected = new Set(globalThis.__demoStockConnected || []);
const MODELS = [
  { id: "kling-2.6", name: "Kling 2.6 Pro", out: "video", i2v: "/x", durations: [5, 10], aspects: ["16:9", "9:16", "1:1"] },
  { id: "seedance-2.0", name: "Seedance 2.0", out: "video", i2v: "/x", durations: [5, 10, 15], aspects: ["16:9", "9:16", "1:1", "4:3"] },
  { id: "soul-2", name: "Soul 2 (picture)", out: "image", i2v: null, durations: [], aspects: ["16:9", "9:16", "1:1", "4:3"] },
];
const providers = () => META.map(([id, name, kind, blurb, open]) => ({ id, name, kind, blurb, site: "https://example.com", keyUrl: FIELDS[id] ? "https://example.com/keys" : null,
  terms: open ? "Only clips marked public domain or Creative Commons are searched." : kind === "link" ? "Rendrr cannot sign in for you." : "Your own plan's terms apply.",
  fields: (FIELDS[id] || []).map(([key, label, secret, optional]) => ({ key, label, secret: !!secret, optional: !!optional, placeholder: "" })),
  open: !!open, connected: !!open || kind === "link" || connected.has(id), hint: connected.has(id) ? "…a1b2" : null, canSearch: kind === "stock", canGenerate: kind === "ai" }));
const TITLES = ["Aerial coastline at sunrise", "Barista pouring latte art", "City traffic at night, timelapse", "Hands typing on a laptop", "Runner on a mountain ridge", "Waves crashing on rocks", "Office team meeting", "Neon street in the rain", "Drone over a forest", "Slow motion coffee splash", "Skyline at golden hour", "Close up of a vinyl record"];
const jobs = {};
export function demoStockApi(api) {
  Object.assign(api, {
    stockProviders: async () => { await wait(120); return { providers: providers(), models: MODELS }; },
    connectStock: async (p, f) => { await wait(500); if (Object.values(f).some((v) => /bad/i.test(v))) throw Object.assign(new Error(`${p} refused the key (401). Check it in Settings › Connected apps.`), { code: "stock-auth" }); connected.add(p); return providers().find((x) => x.id === p); },
    disconnectStock: async (p) => { connected.delete(p); return { ok: true }; },
    searchStock: async (p, q, o = {}) => { await wait(450); const page = o.page || 1; const items = TITLES.map((t, i) => ({ id: `${p}-${page}-${i}`, title: q ? `${t}` : t, thumb: null, preview: null, duration: 6 + ((i * 7) % 40), width: o.orientation === "portrait" ? 1080 : 1920, height: o.orientation === "portrait" ? 1920 : 1080, kind: "video", license: p === "internet_archive" ? (i % 3 ? "Public domain" : "CC BY") : "Licensed on your plan when imported" })); return { provider: p, query: q, page, perPage: 24, total: 96, items }; },
    importStock: async (p, item) => { const id = "sj_" + Math.random().toString(36).slice(2, 9); jobs[id] = { id, provider: p, kind: "import", title: item.title, thumb: item.thumb, status: "downloading", videoId: null, error: null, at: Date.now() }; return { ...jobs[id] }; },
    importStockLink: async (p, url, o = {}) => { const id = "sj_" + Math.random().toString(36).slice(2, 9); jobs[id] = { id, provider: p, kind: "import", title: o.title || "Downloaded clip", thumb: null, status: "downloading", videoId: null, error: null, at: Date.now() }; return { ...jobs[id] }; },
    generateClip: async (b) => { await wait(300); const id = "sj_" + Math.random().toString(36).slice(2, 9); jobs[id] = { id, provider: "higgsfield", kind: "generate", title: String(b.prompt).slice(0, 80), thumb: null, status: "generating", videoId: null, error: null, at: Date.now(), prompt: b.prompt }; return { ...jobs[id] }; },
    stockJob: async (id) => { const j = jobs[id]; if (!j) throw new Error("That import is not there any more."); if (Date.now() - j.at > (j.kind === "generate" ? 7000 : 2500)) { j.status = "ready"; j.videoId = "v1"; } return { ...j }; },
    stockJobs: async () => ({ jobs: Object.values(jobs) }),
  });
}
