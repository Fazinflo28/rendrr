// Connect Media (header, beside MCP): every place footage, pictures and music can come in from, on one page in the
// design system. Cloud storage (Google Drive, Google Photos, Dropbox), stock libraries and AI video (each with your
// own account, kept encrypted) and services without a public API (paste a clip's link). Every button runs the real
// flow: Drive and Photos ask Google, Dropbox and links open Add footage, a stock or AI service opens its connect form
// on the Stock & AI page. Nothing here is a stand-in.
import { useState, html, useToast, useNav, useAsync, useApp } from "./ui";
import { RI } from "./rendrrIcons";
import { api } from "./api";
import { BrandLogo } from "./brandLogos";
import { StockMark, openStock } from "./stock";

const KINDS = [["all", "All"], ["storage", "Cloud storage"], ["stock", "Stock footage"], ["ai", "AI video"], ["link", "Paste a link"]];
const STEPS = [
  ["link", "Connect once", "Sign in with Google, or paste your own key. Keys are checked, then kept encrypted."],
  ["search", "Search or pick", "Find a clip in the library, generate one with AI, or pick files from your storage."],
  ["vid", "It lands in your edit", "Clips go to your library or straight into the edit you have open. Your AI can use them too."],
];

export function ConnectMediaPage() {
  const toast = useToast(); const { go } = useNav(); const { openAdd, requireUser, user } = useApp();
  const dq = useAsync(() => (user ? api.getDriveStatus().catch(() => null) : Promise.resolve(null)), [user?.id]);
  const sq = useAsync(() => (user ? api.stockProviders().catch(() => null) : Promise.resolve(null)), [user?.id]);
  const [kind, setKind] = useState("all"); const [busy, setBusy] = useState("");
  const d = dq.data || {};
  const run = (id, fn) => requireUser(async () => { setBusy(id); try { await fn(); } catch (e) { toast(e.message); } finally { setBusy(""); } });
  const drive = () => run("drive", async () => { const r = d.connected ? await api.disconnectDrive() : await api.connectDrive(); dq.setData(r); toast(r.connected ? "Google Drive connected" : "Google Drive disconnected", { icon: "drive" }); });
  const photos = () => run("photos", async () => { const r = await api.connectDrive(false, true); dq.setData(r); toast(r.photos ? "Google Photos connected" : "Google did not allow Google Photos. Try again and tick Google Photos.", { icon: "image" }); });

  const storage = [
    { id: "drive", kind: "storage", name: "Google Drive", logo: html`<${BrandLogo} brand="drive" size=${44} />`, blurb: "Pick videos straight from your Drive. Finals can be saved back into your folders.",
      on: !!d.connected, state: d.connected ? "Connected" + (d.email ? " as " + d.email : "") : "Not connected", act: d.connected ? "Disconnect" : "Connect", fn: drive },
    { id: "photos", kind: "storage", name: "Google Photos", logo: html`<${BrandLogo} brand="photos" size=${44} />`, blurb: "Bring in clips and pictures from your phone. Rendrr only sees what you choose.",
      on: !!d.photos, state: d.photos ? "Connected" : "Not connected", act: d.photos ? "Add footage" : "Connect", fn: d.photos ? () => openAdd() : photos },
    { id: "dropbox", kind: "storage", name: "Dropbox", logo: html`<${BrandLogo} brand="dropbox" size=${44} />`, blurb: "Paste a share link when you add footage. No sign-in needed.",
      open: true, state: "No sign-in needed", act: "Add footage", fn: () => requireUser(() => openAdd()) },
  ];
  const services = (sq.data?.providers || []).map((p) => ({
    id: p.id, kind: p.kind, name: p.name, logo: html`<${StockMark} id=${p.id} size=${44} />`, blurb: p.blurb,
    on: !!p.connected, open: !!p.open || p.kind === "link",
    state: p.kind === "link" ? "Paste a clip's link" : p.open ? "No account needed" : p.connected ? "Connected" : "Not connected",
    act: p.kind === "link" || p.open || p.connected ? (p.kind === "ai" ? "Generate" : "Open") : "Connect", fn: () => requireUser(() => openStock(go, p.id)),
  }));
  const all = [...storage, ...services];
  const shown = kind === "all" ? all : all.filter((x) => x.kind === kind);
  const count = (k) => (k === "all" ? all.length : all.filter((x) => x.kind === k).length);
  const linked = all.filter((x) => x.on).length;
  const loading = dq.status === "loading" || sq.status === "loading";

  return html`<div class="page mkp cmd-page" id="connect-media"><div class="mk-page">
    <section class="cmd-hero">
      <span class="kick">Connect Media</span>
      <h1 class="caps">Bring your media in<br /><span class="lime-t">from where it lives</span></h1>
      <p>Your Drive, your phone's photos, stock libraries and AI video, all in one place. Connect once and every clip lands in your library or the edit you have open.</p>
      <div class="cmd-stats"><span><b>${all.length || "–"}</b> sources</span><span><b>${user ? linked : 0}</b> connected</span><span><b>${services.filter((x) => x.kind === "ai").length}</b> AI video models</span></div>
    </section>
    <div class="exp cmd-kinds"><div class="exp-tr" role="tablist" aria-label="Kind of source">${KINDS.map(([k, l]) => html`<button key=${k} type="button" role="tab" aria-selected=${kind === k} class=${kind === k ? "on" : ""} data-kind=${k} onClick=${() => setKind(k)}>${l}<span class="cmd-n">${count(k)}</span></button>`)}</div></div>
    <div class="cmd-grid" id="cmd-grid">${loading && !all.length ? [0, 1, 2, 3, 4, 5].map((i) => html`<div key=${i} class="cmd-card skeleton" style="height:210px" />`)
      : shown.map((x, i) => html`<article key=${x.id} class=${"cmd-card" + (x.on ? " on" : "")} data-source=${x.id} style=${{ animationDelay: i * 40 + "ms" }}>
        <div class="cmd-top">${x.logo}<span class=${"cmd-st" + (x.on ? " ok" : x.open ? " open" : "")}><i />${x.state}</span></div>
        <b class="cmd-name">${x.name}</b>
        <p class="cmd-blurb">${x.blurb}</p>
        <div class="cmd-act"><button type="button" class=${"btn sm " + (x.on || x.open ? "b-quiet" : "b-white")} data-act=${x.id} disabled=${busy === x.id} onClick=${x.fn}>${busy === x.id ? "One moment…" : x.act}${RI({ n: "chev", size: 14 })}</button></div>
      </article>`)}</div>
    ${!user && html`<p class="cmd-note">Log in to connect your accounts. Rendrr never sees your passwords.</p>`}
    <section class="cmd-how"><span class="kick">How it works</span><h2 class="caps">Three steps, then it just works</h2>
      <div class="cmd-steps">${STEPS.map(([ic, t, p], i) => html`<div key=${t} class="cmd-step"><span class="tile-ic ti-dark">${RI({ n: ic, size: 18 })}</span><small>Step ${i + 1}</small><b>${t}</b><p>${p}</p></div>`)}</div>
    </section>
  </div></div>`;
}
