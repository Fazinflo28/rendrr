/* ===================== launch: the mock's header and Explore pieces ===================== */
// From the approved "Rendrr mock design" (round 3: "Final Changes For Rendrr Mock"): the launch strip over the header,
// New drops, the launch banner with its countdown, New on Rendrr, the launch deals, the Claude with Rendrr MCP section,
// the Short form and By creator previews, the footer, the connect consent screen and the Agency Pro offer.
// Everything here is plain markup and CSS (launch.css); videos only load when they come on screen.
import { React, useState, useEffect, useRef, html, Icon, Btn, useNav, useApp } from "./ui";
import { openStock } from "./stock";
import { BrandLogo } from "./brandLogos";
import { AppIcon } from "./logo";

const MCP_URL = "https://mcp.rendrr.live/mcp";
const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const sess = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } };

/* ---------- countdown: ten days from the first visit, kept on this device ---------- */
const CD_KEY = "rendrrLaunch10d";
function cdEnd() {
  let end = 0; try { end = +localStorage.getItem(CD_KEY) || 0; } catch {}
  if (!end || end < Date.now()) { end = Date.now() + 10 * 864e5; try { localStorage.setItem(CD_KEY, String(end)); } catch {} }
  return end;
}
const p2 = (n) => String(n).padStart(2, "0");
// One timer for every countdown on the page; each one writes its own text (no React render 10 times a second).
const cdEls = new Set(); let cdTimer = 0;
function cdTick() {
  let s = Math.max(0, cdEnd() - Date.now()); const cs = Math.floor((s % 1000) / 10); s = Math.floor(s / 1000);
  const t = p2(Math.floor(s / 86400)) + ":" + p2(Math.floor((s % 86400) / 3600)) + ":" + p2(Math.floor((s % 3600) / 60)) + ":" + p2(s % 60);
  for (const el of cdEls) { if (el.dataset.cs) { el.firstChild.nodeValue = t; el.lastChild.textContent = "." + p2(cs); } else el.firstChild.nodeValue = t; }
}
export function Countdown({ cs = false, className = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current; if (!el) return; cdEls.add(el); cdTick();
    if (!cdTimer) cdTimer = setInterval(() => { if (!document.hidden) cdTick(); }, cs && !reduced() ? 100 : 1000);
    return () => { cdEls.delete(el); if (!cdEls.size) { clearInterval(cdTimer); cdTimer = 0; } };
  }, []);
  return html`<div class=${"lo-cd " + className} ref=${ref} data-cs=${cs ? "1" : undefined} role="timer" aria-label="Time left in the launch offer">${"00:00:00:00"}${cs ? html`<small>.00</small>` : null}</div>`;
}

/* ---------- the lime strip over the header ---------- */
export function LaunchStrip() {
  const { go } = useNav(); const [shut, setShut] = useState(() => sess("rendrrStripShut") === "1"); const [gone, setGone] = useState(false);
  if (shut) return null;
  // Closing folds the strip away (the mock's stripOut) before it is removed.
  const close = () => { sess("rendrrStripShut", "1"); setGone(true); setTimeout(() => setShut(true), reduced() ? 0 : 320); };
  return html`<div class=${"pstrip" + (gone ? " gone" : "")} id="pstrip" role="region" aria-label="Launch offer">
    <span class="pstrip-in"><span class="ptag">74% off</span><span class="ptxt">Launch offer: 74% off Editor Pro. Renders on your own computer are always free.</span>
    <button type="button" class="pgo" id="strip-plans" onClick=${() => go("/pricing")}>See plans</button></span>
    <button type="button" class="px" aria-label="Close the offer" onClick=${close}><${Icon} name="x" size="18" /></button>
  </div>`;
}

/* ---------- New drops: what is live and what is in process ---------- */
const DROPS = [["Connect G Drive, G Photos and Dropbox", 1, "/library", ["drive", "photos", "dropbox"]], ["Upload from local system", 1, "/library"], ["Rendrr MCP", 1, "/connect", ["claude"]], ["Connect to Claude, ChatGPT and Gemini", 1, "/connect", ["claude", "chatgpt", "gemini"]], ["Mac and Windows app", 1, "/download", ["apple", "windows"]], ["Render files for free on local", 1, "/download"], ["Recreate templates", 1, "/templates"], ["Recreate style by any link", 1, "/projects"], ["Launch editors community", 1, "/feed"], ["Connect to Internet Archive", 1, "/stock?p=internet_archive"], ["Connect to Artlist", 1, "/stock?p=artlist"], ["Connect to Adobe Stock", 1, "/stock?p=adobe_stock"], ["Connect to Envato Elements", 1, "/stock?p=envato"], ["Connect to Shutterstock", 1, "/stock?p=shutterstock"], ["Connect to Coverr", 1, "/stock?p=coverr"], ["Connect to Storyblocks", 1, "/stock?p=storyblocks"], ["Connect Higgsfield", 1, "/stock?p=higgsfield"], ["Rendrr Edit with AI course", 0, "/academy"], ["Rendrr Cut 2, faster output", 0], ["Rendrr Video Analyst 2.0", 0], ["Rendrr edit contest", 0, "/feed"], ["2027 trend templates", 0, "/templates"]];
const LIVE_N = DROPS.filter((d) => d[1]).length + 2;
export function NewDrops() {
  const { go } = useNav(); const [open, setOpen] = useState(false); const [hot, setHot] = useState(0); const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const out = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", out); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); window.removeEventListener("keydown", esc); };
  }, [open]);
  return html`<div class="nd-wrap" ref=${wrap} onClick=${(e) => e.stopPropagation()}>
    <button type="button" class=${"nd-b" + (open ? " on" : "")} id="drops-btn" aria-expanded=${open} aria-haspopup="true" aria-controls="nd-drop" onClick=${() => setOpen((o) => !o)}><i />New drops<span class="nd-n">${LIVE_N}</span><${Icon} name="down" size="12" /></button>
    <div class=${"nd" + (open ? " on" : "")} id="nd-drop" role="menu" aria-label="New drops" aria-hidden=${!open}>
      <div class="nd-hd">New drops<span><em><i class="ok" />Live</em><em><i class="wip" />In process</em></span></div>
      <div class=${"nd-l" + (open ? " anim" : "")}>${DROPS.map(([t, live, to, logos], i) => html`<button type="button" role="menuitem" key=${t} class=${"nd-i " + (live ? "ok" : "wip") + (hot === i ? " f" : "")} style=${{ animationDelay: i * 35 + "ms" }} onMouseEnter=${() => setHot(i)} onClick=${() => { setOpen(false); const sp = /^\/stock\?p=(\w+)$/.exec(to || ""); if (sp) openStock(go, sp[1]); else go(to || "/explore"); }}><span class="d" /><div><b>${t}${logos ? html`<span class="nd-lg">${logos.map((b) => html`<${BrandLogo} key=${b} brand=${b} size=${18} />`)}</span>` : null}</b><small>${live ? "Live" : "In process"}</small></div><${Icon} name="chev" size="13" /></button>`)}</div>
    </div>
  </div>`;
}

/* ---------- a video that loads only near the screen and plays only on screen ---------- */
// Many cards on a page: none fetches anything until it is within a screen of view, and only the ones on screen play.
const ioCbs = new WeakMap(); let io = null;
const watch = (el, cb) => { if (typeof IntersectionObserver === "undefined") { cb(true); return () => {}; } if (!io) io = new IntersectionObserver((es) => es.forEach((e) => ioCbs.get(e.target)?.(e.isIntersecting)), { rootMargin: "600px 0px" }); ioCbs.set(el, cb); io.observe(el); return () => { io.unobserve(el); ioCbs.delete(el); }; };
// true once the element has come within a screen of view (and from then on).
export function useNear(ref, on = true) {
  const [near, setNear] = useState(false);
  useEffect(() => { if (!on || near || !ref.current) return; let stop = () => {}; stop = watch(ref.current, (v) => { if (v) { setNear(true); stop(); } }); return () => stop(); }, [on, near]);
  return near;
}
export function LazyVideo({ src, poster, className = "", autoPlay = false, style }) {
  const ref = useRef(null); const [near, setNear] = useState(false);
  useEffect(() => watch(ref.current, (on) => { if (on) setNear(true); const v = ref.current; if (v && autoPlay && !reduced()) { if (on) v.play?.().catch(() => {}); else v.pause?.(); } }), [autoPlay]);
  return html`<video ref=${ref} class=${className} src=${near ? (poster ? src : src + "#t=0.1") : undefined} poster=${poster || undefined} muted loop playsinline preload=${near ? "metadata" : "none"} autoplay=${autoPlay && near && !reduced()} style=${style} />`;
}
// Placeholder art that only animates while it is on screen (the CSS art is cheap still, costly moving).
export function OnScreen({ className = "", children, style, as = "div" }) {
  const ref = useRef(null); const [on, setOn] = useState(false);
  useEffect(() => watch(ref.current, setOn), []);
  return html`<${as} ref=${ref} class=${className + (on ? " live" : " idle")} style=${style}>${children}<//>`;
}

/* ---------- the launch banner ---------- */
export function LaunchBanner() {
  const { go } = useNav();
  return html`<a class="lo-ban" id="lo-ban" href="/pricing" aria-label="Launch offer, 74% off Editor Pro" onClick=${(e) => { e.preventDefault(); go("/pricing"); }}>
    <picture><source srcset="/brand/launch-banner-900.webp 900w, /brand/launch-banner-1600.webp 1600w, /brand/launch-banner-2400.webp 2400w" sizes="(max-width: 1500px) 100vw, 1440px" type="image/webp" /><img src="/brand/launch-banner.jpg" width="1600" height="694" alt="" fetchpriority="high" decoding="async" onError=${(e) => e.currentTarget.parentElement.classList.add("gone")} /></picture>
    <div class="lo-art" aria-hidden="true"><span class="lo-k">Launch offer</span><b class="lo-big">74% OFF</b><span class="lo-ic"><${AppIcon} size=${120} /></span><span class="lo-w">RENDRR</span><i class="lo-rays" /></div>
    <div class="lo-bot"><${Countdown} cs /><span class="lo-cta">Get Editor Pro 74% off</span></div>
  </a>`;
}

/* ---------- New on Rendrr: a row of wide cards with arrows ---------- */
export function NewOnRendrr({ items }) {
  const row = useRef(null);
  const by = (d) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.9, behavior: reduced() ? "auto" : "smooth" });
  return html`<section class="mv" id="new-on-rendrr" aria-labelledby="mv-title">
    <div class="r31-h"><h2 id="mv-title">New on Rendrr</h2></div>
    <div class="mv-nav"><button type="button" aria-label="Previous" onClick=${() => by(-1)}><${Icon} name="back" size="16" /></button><button type="button" aria-label="Next" onClick=${() => by(1)}><${Icon} name="chev" size="16" /></button></div>
    <div class="mv-row" ref=${row}>${items.map((c) => html`<a key=${c.key} class="mv-c" href=${c.href || "#"} onClick=${(e) => { e.preventDefault(); c.open(); }}>
      <div class="mv-m">${c.media}${c.isNew && html`<span class="nw">NEW</span>`}<span class="pl"><${Icon} name="play" size="18" /></span></div>
      <b>${c.title}</b>${c.line && html`<p>${c.line}</p>`}</a>`)}</div>
  </section>`;
}

/* ---------- launch deals: the offer card and what Editor Pro gives ---------- */
export function LaunchDeals() {
  const { go } = useNav();
  const to = (p) => (e) => { e.preventDefault(); go(p); };
  return html`<section class="ld" id="launch-deals" aria-label="Launch deals">
    <a class="ld-p" href="/pricing" onClick=${to("/pricing")}><span class="ld-bg" aria-hidden="true" /><span class="gl" /><div><h3>Launch offer<span>74% off Editor Pro</span></h3><${Countdown} /></div><span class="lo-cta">Get with 74% off</span></a>
    <div class="ld-g">
      <div class="ld-gh"><span>Everything in Editor Pro</span><a href="/pricing" onClick=${to("/pricing")}>See the plan</a></div>
      <a class="ld-t st wide" href="/download" onClick=${to("/download")}><span class="ic"><${Icon} name="monitor" size="26" /></span><span class="bd">FREE</span><strong>Unlimited</strong><div class="tx"><b>edit unlimited videos on your computer</b><small>Edit and render as many videos as you want on your own computer. Always free, never uses your minutes</small></div></a>
      <a class="ld-t st" href="/pricing" onClick=${to("/pricing")}><span class="ic"><${Icon} name="clock" size="26" /></span><span class="bd">EDITOR PRO</span><strong>100</strong><b>cloud render minutes</b><small>Every month for when your computer is off. Extra minutes are $0.05 each</small></a>
      <a class="ld-t ai" href="/connect" onClick=${to("/connect")}><span class="bd">NEW</span><div class="ais"><span class="cl"><${BrandLogo} brand="claude" size=${26} bare /></span><span class="gp"><${BrandLogo} brand="chatgpt" size=${26} bare /></span></div><b>Works inside Claude and ChatGPT</b><small>Connect Rendrr MCP and edit videos just by chatting</small></a>
    </div>
  </section>`;
}

/* ---------- a preview wall that fades out into a button ---------- */
export function FadeWall({ id, children, label, onMore, className = "" }) {
  return html`<div class=${"exs-pv " + className}>${children}<div class="exs-fade" /><button type="button" class="exs-btn" id=${id} onClick=${onMore}>${label}<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg></button></div>`;
}

/* ---------- Claude with Rendrr MCP ---------- */
export function ClaudeMcp({ children }) {
  const { go } = useNav(); const connect = useConnect();
  return html`<section class="cw r31cl" id="claude-showcase" aria-labelledby="cw-title">
    <h2 class="cw-t" id="cw-title"><span class="chrome">Claude</span><span class="cw-logo"><${BrandLogo} brand="claude" size=${80} bare /></span><span class="chrome">Rendrr</span></h2>
    <p class="cw-s">With Rendrr MCP</p>
    <div class="row cw-btns"><${Btn} icon="link" id="cw-connect" onClick=${() => connect("claude")}>Connect Rendrr MCP<//><${Btn} kind="secondary" id="cw-cases" onClick=${() => go("/connect")}>Explore use cases<//></div>
    ${children}
  </section>`;
}

/* ---------- connect: the consent screen, then the AI with Rendrr's name and link filled in ---------- */
export const AIS = {
  claude: { n: "Claude", brand: "claude", bg: "#D97757", go: "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Rendrr&connectorUrl=" + encodeURIComponent(MCP_URL) },
  chatgpt: { n: "ChatGPT", brand: "chatgpt", bg: "#000", go: "https://chatgpt.com/#settings/Connectors" },
  gemini: { n: "Gemini", brand: "gemini", bg: "#fff", go: "https://gemini.google.com/app" },
};
let openConnect = () => {};
export const useConnect = () => (k) => openConnect(k);
export function ConnectHost() {
  const [k, setK] = useState(null); const goRef = useRef(null);
  useEffect(() => { openConnect = (key) => setK(AIS[key] ? key : "claude"); return () => { openConnect = () => {}; }; }, []);
  useEffect(() => { if (!k) return; const esc = (e) => e.key === "Escape" && setK(null); window.addEventListener("keydown", esc); setTimeout(() => goRef.current?.focus(), 40); return () => window.removeEventListener("keydown", esc); }, [k]);
  if (!k) return null;
  const a = AIS[k];
  return html`<div class="cn-scr" onClick=${(e) => e.target === e.currentTarget && setK(null)}>
    <div class="cn-d" role="dialog" aria-modal="true" aria-label=${"Connect " + a.n + " to Rendrr MCP"}>
      <div class="cn-lg"><span class="rl"><${AppIcon} size=${72} /></span><i /><span class=${"ai" + (a.brand === "gemini" ? "" : " mono")} style=${{ background: a.bg }}><${BrandLogo} brand=${a.brand} size=${44} bare /></span></div>
      <h3>Connect ${a.n}<br />to Rendrr MCP</h3><p class="sub">Edit videos with Rendrr directly from ${a.n}</p>
      <div class="cn-box"><b>This will allow ${a.n} to:</b><div><${Icon} name="check" size="18" />Verify your identity</div><div><${Icon} name="user" size="18" />Access your email address</div><div><${Icon} name="film" size="18" />Edit and render your videos</div><div><${Icon} name="lock" size="18" />Securely remember your login for later</div></div>
      <div class="cn-url"><${Icon} name="link" size="16" /><span>Rendrr · ${MCP_URL}</span></div>
      <a class="cn-go" ref=${goRef} href=${a.go} target="_blank" rel="noopener" onClick=${() => { navigator.clipboard?.writeText(MCP_URL).catch(() => {}); setTimeout(() => setK(null), 150); }}>Continue</a>
      <button class="cn-cancel" type="button" onClick=${() => setK(null)}>Cancel</button>
      <p class="cn-ft">After you continue, ${a.n} opens in this browser with Rendrr's name and link ${k === "claude" ? "already filled in" : "copied, ready to paste"}.</p>
    </div>
  </div>`;
}

/* ---------- footer ---------- */
const FOOT = [
  [["Edit", [["Cut silences", "/projects"], ["Auto captions", "/projects"], ["B-roll on the words", "/projects"], ["Color match", "/projects"], ["Motion graphics", "/create/motion-graphics"], ["Make shorts", "/short-form"], ["Reframe to 9:16", "/projects"], ["Split screen", "/create/talking-head"], ["Client review", "/projects"]]]],
  [["Short form", [["Clipping", "/create/clipping"], ["Instagram Reels", "/short-form"], ["TikTok", "/short-form"], ["YouTube Shorts", "/short-form"], ["UGC", "/create/ugc"]]], ["Long form", [["YouTube videos", "/long-form"], ["Podcasts", "/create/podcast"], ["SaaS videos", "/create/screen-tutorials"], ["Tutorials", "/create/screen-tutorials"]]]],
  [["Templates", [["Rendrr templates", "/templates"], ["Community templates", "/explore?side=community"], ["By creator", "/by-creator"], ["Style files", "/my-templates"], ["Skills", "/connect"]]], ["Platform", [["Rendrr MCP", "/connect"], ["Claude", "/connect"], ["ChatGPT", "/connect"], ["Gemini", "/connect"], ["Mac and Windows app", "/download"], ["Pricing", "/pricing"]]]],
  [["Resources", [["Academy", "/academy"], ["Getting started", "/academy"], ["Help center", "/academy"], ["Projects", "/projects"], ["Assets", "/assets"]]], ["Community", [["Feed", "/feed"], ["Creators", "/creators"], ["Contests", "/feed"], ["Invite and earn", "/earnings"]]]],
  [["Company", [["About", "/explore"], ["Partner program", "/earnings"], ["Careers", "/explore"], ["Contact", "/explore"], ["Brand kit", "/assets"]]]],
];
const SOCIAL = [["X / Twitter", "https://x.com/"], ["YouTube", "https://youtube.com/"], ["Instagram", "https://instagram.com/"], ["LinkedIn", "https://linkedin.com/"], ["TikTok", "https://tiktok.com/"], ["Discord", "https://discord.com/"]];
export function SiteFooter() {
  const { go } = useNav();
  const L = ([l, to]) => html`<a key=${l} href=${to} onClick=${(e) => { e.preventDefault(); go(to); }}>${l}</a>`;
  return html`<footer class="r31f" id="site-footer"><div class="r31f-in">
    <div class="r31f-top"><div><h3>AI-native<br />video editing</h3></div>
      ${FOOT.map((col, i) => html`<div key=${i}>${col.map(([h, links], j) => html`<h6 key=${h} class=${j ? "s" : ""}>${h}</h6>${links.map(L)}`)}</div>`)}</div>
    <img class="r31f-mark" src="/brand/rendrr-lettermark-white.webp" alt="Rendrr" loading="lazy" decoding="async" width="1888" height="495" onError=${(e) => { e.currentTarget.replaceWith(Object.assign(document.createElement("b"), { className: "r31f-word", textContent: "RENDRR" })); }} />
    <div class="r31f-row"><p class="r31f-amb"><b>Made With Ambition</b><span>By Fazinflo Ventures LLP</span></p><div class="so">${SOCIAL.map(([s, u]) => html`<a key=${s} href=${u} target="_blank" rel="noopener">${s}</a>`)}</div></div>
  </div>
  <div class="r31f-bar"><span>© 2026 Rendrr. All rights reserved.</span><nav>${[["Help center", "/academy"], ["Terms", "/explore"], ["Privacy", "/explore"], ["Cookie settings", "/settings"], ["Affiliate terms", "/earnings"]].map(L)}</nav></div></footer>`;
}

/* ---------- the Agency Pro offer: once a visit, 15 to 35 seconds in, never over a dialog or the editor ---------- */
const OFR_ROWS = [["Price", "$0", "$5/mo", "$18/mo"], ["Cloud render minutes", "25 in 7 days", "100/mo", "600/mo"], ["Extra minutes", "—", "$0.05 each", "$0.04 each"], ["Storage", "5 GB", "10 GB", "100 GB"], ["No watermark", "—", "ok", "ok"], ["Faster cloud renders", "—", "—", "ok"], ["4K exports", "—", "—", "ok"], ["Renders on your computer", "Free", "Free", "Free"]];
const ofrCell = (v) => (v === "ok" ? html`<span class="ofr-ck"><${Icon} name="check" size="17" /></span>` : v === "—" ? html`<span class="ofr-no">—</span>` : v);
export function OfferHost() {
  const { go, route } = useNav(); const [open, setOpen] = useState(false); const [on, setOn] = useState(false); const routeRef = useRef(route);
  routeRef.current = route;
  useEffect(() => {
    if (sess("rendrrOfferSeen") === "1" || (typeof navigator !== "undefined" && navigator.webdriver)) return;
    let t = setTimeout(function tryOpen() {
      const r = routeRef.current || ""; const busy = document.querySelector(".modal, .cn-scr, .nd.on, [role=dialog]");
      if (document.hidden || busy || !/^\/(explore|home|templates|pricing|creators|feed|academy|create|short-form|long-form|download|connect)?/.test(r) || r.startsWith("/editor") || r.startsWith("/review")) { t = setTimeout(tryOpen, 8000); return; }
      sess("rendrrOfferSeen", "1"); setOpen(true);
    }, 15000 + Math.floor(Math.random() * 20000));
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { if (!open) return; const id = requestAnimationFrame(() => setOn(true)); const esc = (e) => e.key === "Escape" && close(); window.addEventListener("keydown", esc); return () => { cancelAnimationFrame(id); window.removeEventListener("keydown", esc); }; }, [open]);
  const close = () => { setOn(false); setTimeout(() => setOpen(false), 300); };
  if (!open) return null;
  return html`<div class=${"ofr-scr" + (on ? " on" : "")} onClick=${(e) => e.target === e.currentTarget && close()}>
    <div class="ofr" role="dialog" aria-modal="true" aria-labelledby="ofr-h"><button class="ofr-x" type="button" aria-label="Close" onClick=${close}><${Icon} name="x" size="15" /></button>
      <div class="ofr-l"><table class="ofr-t"><thead><tr><th>What’s included</th><th>Free</th><th>Editor Pro</th><th class="hl">Agency Pro<small>Best value</small></th></tr></thead>
        <tbody>${OFR_ROWS.map((r) => html`<tr key=${r[0]}><td>${r[0]}</td><td>${ofrCell(r[1])}</td><td>${ofrCell(r[2])}</td><td class="hl">${ofrCell(r[3])}</td></tr>`)}</tbody></table></div>
      <div class="ofr-r"><span class="ofr-k"><${Icon} name="spark" size="14" />We have a better offer for you</span>
        <h2 id="ofr-h"><span class="lm">Agency Pro at $18 a month</span> <span class="ch">with 600 cloud minutes</span></h2>
        <p class="ofr-s">$216 for a full year of Agency Pro. <s>Usually $49 a month.</s> Six times the minutes of Editor Pro.</p>
        <ul class="ofr-f">
          <li><span class="ic lime"><${Icon} name="zap" size="16" /></span>600 cloud minutes every month <small>for 12 months</small></li>
          <li><span class="ic purple"><${Icon} name="quality" size="16" /></span>4K exports <small>and faster cloud renders</small></li>
          <li><span class="ic blue"><${Icon} name="drive" size="16" /></span>100 GB storage <small>for all your clients</small></li>
          <li><span class="c"><${Icon} name="check" size="16" /></span>Extra minutes at $0.04, cheaper than Editor Pro</li>
          <li><span class="c"><${Icon} name="check" size="16" /></span>No watermark, edits with Claude or ChatGPT</li>
          <li><span class="c"><${Icon} name="check" size="16" /></span>Renders on your own computer stay free</li></ul>
        <div class="ofr-why"><span class="dt" /><div><b>How this beats Editor Pro:</b> Editor Pro gives you 100 minutes and stops at 1080p. Agency Pro gives you 600 minutes, 4K, faster renders and 10 times the storage.</div></div>
        <button type="button" class="ofr-go" id="offer-go" onClick=${() => { close(); go("/pricing"); }}>Get Agency Pro for $18/month</button><span class="ofr-tag"><${Icon} name="spark" size="12" />Special offer</span>
        <button class="ofr-skip" type="button" onClick=${close}>Skip the special offer</button>
      </div>
    </div>
  </div>`;
}

/* ---------- a chip row that drifts on its own, as in the mock: pauses under the pointer, drags with the mouse,
   scrolls by touch, and wraps round (the chips are drawn twice). Still for reduced motion. ---------- */
export function Marquee({ className = "", label, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const mq = ref.current; if (!mq) return; const tr = mq.firstElementChild;
    let hover = 0, drag = null, moved = 0, acc = 0, raf = 0, seen = false;
    const half = () => tr.scrollWidth / 2 + (parseFloat(getComputedStyle(tr).columnGap) || 0) / 2;
    const wrap = () => { const h = half(); if (h <= 0) return; if (mq.scrollLeft >= h) mq.scrollLeft -= h; else if (mq.scrollLeft <= 0) mq.scrollLeft += h; };
    const tick = () => { if (!hover && !drag && seen && !document.hidden) { acc += 0.45; const d = Math.floor(acc); if (d) { acc -= d; mq.scrollLeft += d; wrap(); } } raf = requestAnimationFrame(tick); };
    const stopIo = reduced() ? () => {} : watch(mq, (v) => { seen = v; });
    if (!reduced()) raf = requestAnimationFrame(tick);
    const enter = () => { hover = 1; }, leave = () => { hover = 0; };
    const down = (e) => { if (e.pointerType !== "mouse") return; drag = { x: e.clientX, l: mq.scrollLeft }; moved = 0; };
    const move = (e) => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 4) { moved = 1; mq.classList.add("drag"); } mq.scrollLeft = drag.l - dx; wrap(); };
    const up = () => { if (!drag) return; drag = null; mq.classList.remove("drag"); setTimeout(() => { moved = 0; }, 0); };
    const scroll = () => { if (!drag) wrap(); };
    const click = (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } };
    mq.addEventListener("mouseenter", enter); mq.addEventListener("mouseleave", leave); mq.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); mq.addEventListener("scroll", scroll, { passive: true });
    mq.addEventListener("click", click, true); const ds = (e) => e.preventDefault(); mq.addEventListener("dragstart", ds);
    requestAnimationFrame(() => { mq.scrollLeft = 1; });
    return () => { cancelAnimationFrame(raf); stopIo(); mq.removeEventListener("mouseenter", enter); mq.removeEventListener("mouseleave", leave); mq.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); mq.removeEventListener("scroll", scroll); mq.removeEventListener("click", click, true); mq.removeEventListener("dragstart", ds); };
  }, []);
  return html`<div class=${"mq " + className} ref=${ref} role="tablist" aria-label=${label}><div class="mq-tr">${children(false)}${children(true)}</div></div>`;
}

/* ---------- By creator (Explore), as the mock: the creators whose photos we have, by username, then their videos ---------- */
// Pills in the mock's order. Each photo is a small square in /creators (under 2 KB each).
export const CREATORS = ["hormozi", "danmartell", "davinjatho", "garyvee", "imangadzhi", "leilahormozi", "nivedan", "sabrisuby", "steven", "wolfofwallst", "zeeeljain", "_k.elsie", "codiesanchez", "davidsenra", "founded", "j.david007", "johnbucog", "kallawaymarketing", "markbrazil", "metromedia.house", "rajshamani", "robthebank", "sanji.chien", "sharransrivatsaa", "siliconvallegirl", "theakshattongia", "thevarunmayya", "tomnoske", "whysaksham"];
const CR_SET = new Set(CREATORS);
export const creatorPhoto = (h) => { const k = String(h || "").replace(/^@/, "").toLowerCase(); return CR_SET.has(k) ? "/creators/" + k.replace(/\./g, "_") + ".webp" : null; };
// The mock's sample videos for them: [creator, shape, title, views]. They are samples (no video file), so they are black.
export const CR_SAMPLES = [["j.david007","16:9","How to get your first client","840K"],["davinjatho","9:16","The offer nobody can refuse","610K"],["sabrisuby","9:16","Focus beats talent","610K"],["imangadzhi","9:16","How to get your first client","1.2M"],["leilahormozi","9:16","Content that actually sells","1.2M"],["sabrisuby","9:16","Content that actually sells","2.4M"],["kallawaymarketing","1:1","Stop doing this with your money","840K"],["sabrisuby","9:16","The mistake that cost me","1.2M"],["robthebank","16:9","Build in public","840K"],["leilahormozi","9:16","Build in public","980K"],["j.david007","16:9","Why most people quit","2.4M"],["davinjatho","1:1","The one habit that changed everything","2.4M"],["metromedia.house","16:9","Hiring the right people","840K"],["davidsenra","9:16","A story about failure","840K"],["theakshattongia","1:1","Build in public","980K"],["thevarunmayya","1:1","Why most people quit","610K"],["davidsenra","9:16","Why most people quit","1.2M"],["rajshamani","16:9","Three lessons from my first million","2.4M"],["leilahormozi","16:9","How I would start from zero","2.4M"],["_k.elsie","9:16","Read this before you start","1.2M"],["j.david007","1:1","Read this before you start","3.1M"],["sharransrivatsaa","9:16","Build in public","610K"],["metromedia.house","9:16","Negotiation in 60 seconds","1.2M"],["davinjatho","16:9","Three lessons from my first million","3.1M"]];
export function CreatorAv({ h, cls = "" }) {
  const p = creatorPhoto(h); const k = String(h || "").replace(/^@/, "");
  return p ? html`<i class=${"crt-av img " + cls} style=${{ backgroundImage: "url(" + p + ")" }} aria-hidden="true" />` : html`<i class=${"crt-av " + cls} style=${{ background: "linear-gradient(135deg,#5a5c62,#141518)" }} aria-hidden="true">${k.slice(0, 2).toUpperCase()}</i>`;
}
// A real By creator video (measured once by Rendrr): its picture, playing on hover (a click opens it with its breakdown);
// the creator, title and views; Recreate
// (a new edit waiting for your footage, this video as its reference) and Copy video ID (the id you give your AI).
export function CreatorRefCard({ r, onCreator, onOpen, onRecreate, onCopy, busy, admin, onRemove }) {
  const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5" }[r.ori] || "9 / 16"; const vid = useRef(null);
  const play = () => { const v = vid.current; if (v && r.video) { if (!v.src) v.src = r.video; v.play().catch(() => {}); } };
  const stop = () => { const v = vid.current; if (v) { v.pause(); } };
  return html`<div class="crt-v crt-ref" data-ref=${r.id} data-c=${r.handle} data-ori=${r.ori} data-sz=${r.ori === "16:9" ? "s" : r.ori === "1:1" ? "l" : undefined} style=${{ aspectRatio: ar }} role="button" tabindex="0" aria-label=${r.title + " by @" + r.handle} onMouseEnter=${play} onMouseLeave=${stop} onClick=${() => onOpen(r)} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && onOpen(r)}>
    <div class="ph">${r.poster && html`<img src=${r.poster} alt="" loading="lazy" />`}${r.video && html`<video ref=${vid} muted loop playsinline preload="none" poster=${r.poster || undefined} />`}</div>
    <button type="button" class="crx-who" onClick=${(e) => { e.stopPropagation(); onCreator(r.handle); }}><${CreatorAv} h=${r.handle} /><span>@${r.handle}</span></button>
    ${admin && html`<button type="button" class="crt-del" title="Take off the By creator page" aria-label="Take off the By creator page" onClick=${(e) => { e.stopPropagation(); onRemove(r); }}><${Icon} name="x" size="14" /></button>`}
    <div class="crt-vt"><b>${r.title}</b><small>${[r.views && r.views + " views", r.recreates ? r.recreates + " recreated" : null].filter(Boolean).join(" · ") || "Broken down, ready to recreate"}</small></div>
    <button type="button" class="crt-rec" disabled=${busy} onClick=${(e) => { e.stopPropagation(); onRecreate(r); }}>${busy ? "Opening…" : "Recreate"}</button>
    <button type="button" class="crt-id" title=${"Copy video ID (" + r.id + ") to give your AI"} aria-label="Copy video ID" onClick=${(e) => { e.stopPropagation(); onCopy(r); }}><${Icon} name="copy" size="16" /></button>
  </div>`;
}
// One sample video: the creator, then (on hover, as the mock) its title, views and Recreate.
export function CreatorCard({ s, onCreator, onRecreate }) {
  const [h, ori, t, views] = s; const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1" }[ori];
  return html`<div class="crt-v" data-c=${h} data-ori=${ori} data-sz=${ori === "16:9" ? "s" : ori === "1:1" ? "l" : undefined} style=${{ aspectRatio: ar }} role="button" tabindex="0" aria-label=${t + " by @" + h} onClick=${() => onCreator(h)} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && onCreator(h)}>
    <div class="ph" />
    <button type="button" class="crx-who" onClick=${(e) => { e.stopPropagation(); onCreator(h); }}><${CreatorAv} h=${h} /><span>@${h}</span></button>
    <div class="crt-vt"><b>${t}</b><small>${views} views</small></div>
    <button type="button" class="crt-rec" onClick=${(e) => { e.stopPropagation(); onRecreate(s); }}>Recreate</button>
  </div>`;
}
