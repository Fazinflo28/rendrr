// Stock footage and AI video services (New drops › "Connect to …"): connect each with your own key, search it, bring
// clips into the library (or the edit), and make new clips with Higgsfield. Used by the Stock & AI page (/stock), the
// Add footage window's Stock & AI tab and Settings › Connected apps. Clips come in in the background: each import is a
// job this panel polls until it names the video.
import { useState, useEffect, useRef, html, Icon, Btn, Seg, useToast, useNav, useAsync } from "./ui";
import { RI } from "./rendrrIcons";
import { api } from "./api";

const fmtDur = (s) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const MONO = { internet_archive: "IA", coverr: "Co", shutterstock: "Ss", adobe_stock: "St", storyblocks: "Sb", higgsfield: "Hf", artlist: "Al", envato: "Ev" };
/** A plain monogram tile (Rendrr does not draw other companies' logos it was not given). */
export const StockMark = ({ id, size = 32 }) => html`<span class=${"stk-mk m-" + id} style=${{ width: size + "px", height: size + "px", fontSize: Math.round(size * 0.38) + "px" }} aria-hidden="true">${MONO[id] || "?"}</span>`;

/** Jobs (imports and generations) polled until each is in or failed; onArrived once per video. */
function useJobs(onArrived) {
  const [jobs, setJobs] = useState([]); const told = useRef(new Set());
  const add = (j) => setJobs((js) => [j, ...js.filter((x) => x.id !== j.id)]);
  const working = jobs.some((j) => j.status !== "ready" && j.status !== "failed");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => {
      jobs.filter((j) => j.status !== "ready" && j.status !== "failed").forEach((j) => api.stockJob(j.id).then(add).catch(() => {}));
    }, 3000);
    return () => clearInterval(t);
  }, [working, jobs.map((j) => j.id + j.status).join()]);
  useEffect(() => {
    const fresh = jobs.filter((j) => j.status === "ready" && j.videoId && !told.current.has(j.id));
    fresh.forEach((j) => told.current.add(j.id));
    if (fresh.length) { onArrived?.(fresh.map((j) => ({ id: j.videoId, name: j.title }))); window.dispatchEvent(new Event("rendrr:library")); }
  }, [jobs]);
  return { jobs, add };
}

function Jobs({ jobs }) {
  if (!jobs.length) return null;
  const label = { queued: "Waiting", generating: "Generating", downloading: "Bringing in", ready: "In your library", failed: "Did not work" };
  return html`<div class="stk-jobs" id="stk-jobs">${jobs.map((j) => html`<div key=${j.id} class=${"stk-job " + j.status} data-stock-job=${j.id}>
    <span class="stk-jt">${j.thumb ? html`<img src=${j.thumb} alt="" loading="lazy" />` : html`<${StockMark} id=${j.provider} size=${36} />`}</span>
    <span class="stk-jx"><b class="ell">${j.title}</b><small>${j.status === "failed" ? j.error : label[j.status]}${j.status === "generating" ? ". This takes a few minutes; you can close this." : ""}</small></span>
    ${j.status === "ready" ? html`<span class="stk-ok">${RI({ n: "check", size: 14 })}</span>` : j.status === "failed" ? html`<span class="stk-bad">!</span>` : html`<i class="stk-spin" />`}
  </div>`)}</div>`;
}

function ConnectForm({ p, onDone }) {
  const toast = useToast(); const [vals, setVals] = useState({}); const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api.connectStock(p.id, vals); toast(`${p.name} connected`, { icon: "check", tone: "brand" }); onDone(); }
    catch (err) { toast(err.message, { icon: "alert" }); }
    setBusy(false);
  };
  return html`<form class="stk-conn" id="stk-connect" onSubmit=${save}>
    <div class="stk-ch"><${StockMark} id=${p.id} size=${44} /><div><b>Connect ${p.name}</b><p>${p.blurb}</p></div></div>
    ${p.fields.map((f) => html`<label key=${f.key} class="stk-f"><span>${f.label}${f.optional ? html` <em>optional</em>` : ""}</span>
      <input class="input" type=${f.secret ? "password" : "text"} autocomplete="off" spellcheck="false" placeholder=${f.placeholder || ""} data-field=${f.key} value=${vals[f.key] || ""} onInput=${(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} /></label>`)}
    <p class="stk-terms">${p.terms}</p>
    <div class="stk-row">${p.keyUrl ? html`<a class="btn sm b-quiet" href=${p.keyUrl} target="_blank" rel="noopener noreferrer">${RI({ n: "link", size: 14 })}Get a key</a>` : null}<span style="flex:1" /><button class="btn sm b-primary" type="submit" id="stk-save" disabled=${busy || p.fields.some((f) => !f.optional && !(vals[f.key] || "").trim())}>${busy ? "Checking…" : "Connect"}</button></div>
    <p class="stk-fine">Your key is checked with ${p.name}, then kept encrypted. Rendrr never shows it again.</p>
  </form>`;
}

function Preview({ it }) {
  const [hover, setHover] = useState(false);
  return html`<span class="stk-th" onMouseEnter=${() => setHover(true)} onMouseLeave=${() => setHover(false)}>
    ${it.thumb ? html`<img src=${it.thumb} alt="" loading="lazy" />` : html`<span class="stk-noth">${RI({ n: "vid", size: 20 })}</span>`}
    ${hover && it.preview ? html`<video src=${it.preview} muted autoplay loop playsinline preload="none" />` : null}
    ${it.duration ? html`<span class="stk-d">${fmtDur(it.duration)}</span>` : null}
  </span>`;
}

function SearchPane({ p, opts, onJob }) {
  const toast = useToast();
  const [q, setQ] = useState(""); const [ori, setOri] = useState(""); const [page, setPage] = useState(1);
  const [res, setRes] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [taken, setTaken] = useState({});
  const run = async (pg = 1, query = q) => {
    if (!query.trim() && p.id !== "internet_archive") return;
    setBusy(true); setErr(null);
    try { const r = await api.searchStock(p.id, query.trim(), { page: pg, orientation: ori || null }); setRes(r); setPage(pg); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  useEffect(() => { setRes(null); setErr(null); setTaken({}); }, [p.id]);
  useEffect(() => { if (res) run(1); }, [ori]);
  const take = async (it) => {
    setTaken((t) => ({ ...t, [it.id]: 1 }));
    try { onJob(await api.importStock(p.id, { id: it.id, title: it.title, thumb: it.thumb }, opts)); }
    catch (e) { setTaken((t) => ({ ...t, [it.id]: 0 })); toast(e.message, { icon: "alert" }); }
  };
  const pages = res?.total ? Math.ceil(res.total / (res.perPage || 24)) : 1;
  return html`<div class="stk-search" id="stk-search">
    <form class="stk-bar" onSubmit=${(e) => { e.preventDefault(); run(1); }}>
      <label class="fsearch2">${RI({ n: "search" })}<input id="stk-q" placeholder=${`Search ${p.name}`} aria-label=${`Search ${p.name}`} value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
      <${Seg} size="sm" id="stk-ori" value=${ori} options=${[{ value: "", label: "Any" }, { value: "landscape", label: "Wide" }, { value: "portrait", label: "Tall" }]} onChange=${setOri} />
      <button class="btn sm b-primary" type="submit" id="stk-go" disabled=${busy}>${busy ? "Searching…" : "Search"}</button>
    </form>
    ${err ? html`<p class="stk-err" id="stk-err">${err}</p>` : null}
    ${busy && !res ? html`<div class="stk-grid">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => html`<div key=${i} class="stk-it sk"><span class="stk-th skeleton" /></div>`)}</div>` : null}
    ${res && !res.items.length ? html`<p class="stk-empty">Nothing for "${res.query}". Try other words.</p>` : null}
    ${res?.items.length ? html`<div class=${"stk-grid" + (busy ? " dim" : "")} id="stk-results">${res.items.map((it, i) => html`<div key=${it.id} class="stk-it" style=${{ "--d": Math.min(i, 12) * 0.03 + "s" }} data-stock-item=${it.id}>
        <${Preview} it=${it} />
        <div class="stk-ft"><div class="stk-meta"><b class="ell" title=${it.title}>${it.title}</b><small class="ell" title=${it.license || ""}>${[it.width ? `${it.width}×${it.height}` : null, it.license].filter(Boolean).join(" · ")}</small></div>
        <button class="btn sm b-white stk-add" type="button" disabled=${!!taken[it.id]} onClick=${() => take(it)}>${taken[it.id] ? html`${RI({ n: "check", size: 14 })}Adding` : html`${RI({ n: "plus", size: 14 })}Add`}</button></div>
      </div>`)}</div>
      <div class="stk-pg"><span>${res.total != null ? `${res.total.toLocaleString()} results` : ""}</span><span class="stk-row"><button class="btn sm b-quiet" type="button" disabled=${busy || page <= 1} onClick=${() => run(page - 1)}>${RI({ n: "chevl", size: 14 })}Back</button><span class="stk-pn">Page ${page}</span><button class="btn sm b-quiet" type="button" id="stk-next" disabled=${busy || page >= pages} onClick=${() => run(page + 1)}>Next${RI({ n: "chev", size: 14 })}</button></span></div>` : null}
    ${!res && !busy && !err ? html`<div class="stk-hint">${p.id === "internet_archive" ? html`<button class="btn sm b-quiet" type="button" id="stk-browse" onClick=${() => run(1, "")}>Browse popular films</button>` : null}<p>${p.terms}</p></div>` : null}
  </div>`;
}

function GeneratePane({ p, models, opts, onJob }) {
  const toast = useToast();
  const [model, setModel] = useState("kling-2.6"); const [prompt, setPrompt] = useState(""); const [aspect, setAspect] = useState("16:9");
  const [duration, setDuration] = useState(5); const [img, setImg] = useState(""); const [busy, setBusy] = useState(false);
  const m = models.find((x) => x.id === model) || models[0];
  useEffect(() => { if (!m.aspects.includes(aspect)) setAspect(m.aspects[0]); if (m.durations.length && !m.durations.includes(duration)) setDuration(m.durations[0]); }, [model]);
  const go = async (e) => {
    e.preventDefault(); setBusy(true);
    try { onJob(await api.generateClip({ model, prompt: prompt.trim(), aspect, ...(m.out === "video" ? { duration } : {}), ...(img.trim() && m.i2v ? { imageUrl: img.trim() } : {}), ...opts })); setPrompt(""); toast("Higgsfield is making it. It lands in your library when done.", { icon: "check", tone: "brand" }); }
    catch (err) { toast(err.message, { icon: "alert" }); }
    setBusy(false);
  };
  return html`<form class="stk-gen" id="stk-gen" onSubmit=${go}>
    <label class="stk-f"><span>Model</span><${Seg} size="sm" id="stk-model" value=${model} options=${models.map((x) => ({ value: x.id, label: x.name }))} onChange=${setModel} /></label>
    <label class="stk-f"><span>Describe the ${m.out === "image" ? "picture" : "clip"}</span><textarea class="input" id="stk-prompt" rows="4" maxlength="2000" placeholder="A slow dolly shot of a barista pouring latte art, warm morning light, shallow depth of field" value=${prompt} onInput=${(e) => setPrompt(e.target.value)} /></label>
    <div class="stk-row wrap">
      <label class="stk-f"><span>Shape</span><${Seg} size="sm" id="stk-aspect" value=${aspect} options=${m.aspects.slice(0, 4).map((a) => ({ value: a, label: a }))} onChange=${setAspect} /></label>
      ${m.durations.length ? html`<label class="stk-f"><span>Length</span><${Seg} size="sm" id="stk-dur" value=${duration} options=${m.durations.map((d) => ({ value: d, label: d + " s" }))} onChange=${setDuration} /></label>` : null}
    </div>
    ${m.i2v ? html`<label class="stk-f"><span>Start from a picture <em>optional</em></span><input class="input" id="stk-img" type="url" placeholder="https:// link to a picture" value=${img} onInput=${(e) => setImg(e.target.value)} /></label>` : null}
    <div class="stk-row"><p class="stk-fine" style="margin:0;flex:1">Uses credits on your Higgsfield account.</p><button class="btn sm b-primary" type="submit" id="stk-generate" disabled=${busy || !prompt.trim()}>${busy ? "Sending…" : html`${RI({ n: "spark", size: 14 })}Generate`}</button></div>
  </form>`;
}

function LinkPane({ p, opts, onJob }) {
  const toast = useToast(); const [url, setUrl] = useState(""); const [name, setName] = useState(""); const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true);
    try { onJob(await api.importStockLink(p.id, url.trim(), { title: name.trim() || undefined, ...opts })); setUrl(""); setName(""); }
    catch (err) { toast(err.message, { icon: "alert" }); }
    setBusy(false);
  };
  return html`<form class="stk-gen" id="stk-link" onSubmit=${go}>
    <div class="stk-note">${RI({ n: "link", size: 16 })}<p>${p.blurb}</p></div>
    <ol class="stk-steps"><li>Open <a href=${p.site} target="_blank" rel="noopener noreferrer">${p.name}</a> and sign in with your plan.</li><li>Start the clip's download, then copy the download link (right-click the download, Copy link).</li><li>Paste it here. Or drop the file you downloaded in This computer.</li></ol>
    <label class="stk-f"><span>Download link</span><input class="input" id="stk-url" type="url" placeholder="https://…" value=${url} onInput=${(e) => setUrl(e.target.value)} /></label>
    <label class="stk-f"><span>Name <em>optional</em></span><input class="input" id="stk-name" maxlength="120" value=${name} onInput=${(e) => setName(e.target.value)} /></label>
    <p class="stk-terms">${p.terms}</p>
    <div class="stk-row"><span style="flex:1" /><button class="btn sm b-primary" type="submit" id="stk-link-go" disabled=${busy || !/^https:\/\//.test(url.trim())}>${busy ? "Adding…" : "Bring it in"}</button></div>
  </form>`;
}

/** The whole panel: the services, and the chosen one's search, generate, link or connect form. */
export function StockPanel({ initial = null, projectId = null, folderId = null, onArrived, compact = false }) {
  const toast = useToast();
  const q = useAsync(() => api.stockProviders(), []);
  const [sel, setSel] = useState(initial); const [connecting, setConnecting] = useState(false);
  const { jobs, add } = useJobs(onArrived);
  const ps = q.data?.providers || [];
  const p = ps.find((x) => x.id === sel) || ps.find((x) => x.id === initial) || ps[0];
  useEffect(() => { setConnecting(false); }, [sel]);
  const opts = { projectId, libraryFolder: folderId };
  const off = async () => { try { await api.disconnectStock(p.id); toast(`${p.name} disconnected`); q.setData(await api.stockProviders()); } catch (e) { toast(e.message); } };
  const refresh = async () => { q.setData(await api.stockProviders()); setConnecting(false); };
  if (q.error) return html`<p class="stk-err">${q.error.message}</p>`;
  if (!p) return html`<div class="stk-grid">${[0, 1, 2, 3].map((i) => html`<div key=${i} class="stk-it sk"><span class="stk-th skeleton" /></div>`)}</div>`;
  const needs = !p.connected || connecting;
  return html`<div class=${"stk" + (compact ? " compact mkp" : "")} id="stk-panel">
    <div class="stk-ps" role="tablist" aria-label="Stock and AI services">${ps.map((x) => html`<button key=${x.id} type="button" role="tab" aria-selected=${x.id === p.id} class=${"stk-p" + (x.id === p.id ? " on" : "")} data-provider=${x.id} onClick=${() => setSel(x.id)}>
      <${StockMark} id=${x.id} size=${22} /><span>${x.name}</span>${x.kind === "ai" ? html`<em>AI</em>` : null}<i class=${"stk-dot" + (x.connected && !x.open && x.kind !== "link" ? " on" : "")} /></button>`)}</div>
    <div class="stk-body" key=${p.id}>
      ${!needs && !p.open && p.kind !== "link" ? html`<div class="stk-conninfo"><span><i class="stk-dot on" />${p.name} connected${p.hint ? html` <small>(key ${p.hint})</small>` : ""}</span><span class="stk-row"><button class="btn sm b-quiet" type="button" onClick=${() => setConnecting(true)}>Change key</button><button class="btn sm b-quiet" type="button" id="stk-disconnect" onClick=${off}>Disconnect</button></span></div>` : null}
      ${needs ? html`<${ConnectForm} p=${p} onDone=${refresh} />`
        : p.kind === "ai" ? html`<${GeneratePane} p=${p} models=${q.data.models} opts=${opts} onJob=${add} />`
        : p.kind === "link" ? html`<${LinkPane} p=${p} opts=${opts} onJob=${add} />`
        : html`<${SearchPane} p=${p} opts=${opts} onJob=${add} />`}
      <${Jobs} jobs=${jobs} />
    </div>
  </div>`;
}

/** Opens the Stock & AI page on one service (New drops, Settings): the page reads it even when it is open already. */
export function openStock(go, p) {
  globalThis.__stockWant = p || null;
  go(p ? "/stock?p=" + p : "/stock");
  window.dispatchEvent(new CustomEvent("rendrr:stock", { detail: p || null }));
}
/** /stock: the Stock & AI page (New drops link here with ?p=<service>). */
export function StockPage() {
  const [initial, setInitial] = useState(() => (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("p") || globalThis.__stockWant || null : null));
  useEffect(() => { const on = (e) => setInitial(e.detail); window.addEventListener("rendrr:stock", on); return () => window.removeEventListener("rendrr:stock", on); }, []);
  return html`<div class="page mkp stk-page" id="stock-page"><div class="mk-page" style="max-width:1320px">
    <div class="ex-h"><div><h1>Stock & AI</h1><p>Search stock footage and generate clips with your own accounts. What you add lands in your library.</p></div></div>
    <${StockPanel} key=${initial || ""} initial=${initial} />
  </div></div>`;
}

/** Settings › Connected apps: each service, connected or not, opening the Stock & AI page to connect. */
export function StockConnections() {
  const { go } = useNav();
  const q = useAsync(() => api.stockProviders(), []);
  const ps = q.data?.providers || [];
  return html`<div class="srows" id="st-stock" style="margin-top:22px">${ps.map((p) => html`<div key=${p.id} class="srow" data-stock=${p.id}><${StockMark} id=${p.id} size=${36} /><div class="t"><b>${p.name}</b><small>${p.kind === "link" ? "No public API: paste a clip's download link" : p.open ? "No account needed" : p.connected ? `Connected${p.hint ? ` (key ${p.hint})` : ""}` : "Not connected"}</small></div><button class="btn sm b-quiet" type="button" onClick=${() => openStock(go, p.id)}>${p.connected && !p.open && p.kind !== "link" ? "Open" : p.open || p.kind === "link" ? "Open" : "Connect"}</button></div>`)}</div>`;
}
