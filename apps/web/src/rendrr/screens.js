/* ===================== screens ===================== */
// Ported from ui/rendrr-ui.html (screens script). Only the changes listed in apps/web/README.md.
import {
  React, useState, useEffect, useRef, useMemo, useCallback, html, fmtTime, fmtLen, fmtAgo, initials, Icon, Btn, Toggle, Seg, Chip, Field, StatusChip,
  useToast, Modal, useAsync, Skeleton, GridSkeleton, EmptyState, ErrorState, Async, usePlayback, Player, Art, Thumb, OriIcon, ThemeBtn, copyText,
  Masonry, MasonrySkeleton, MoreMenu, Dropdown, useNav, useApp, Live,
  FavHeart,
} from "./ui";
import { PinLayer, openPin, isPinned } from "./pins";
import { PriceTag, PremiumSoonModal, PriceField, ViewerPrice, isPaid, canUse, priceLabel } from "./market";
import { api } from "./api";
import { BrandLogo } from "./brandLogos";
import { DropboxPanel, GooglePhotosPanel, LinkPanel } from "./cloudSources";
import { StockPanel, StockConnections } from "./stock";
import { AppIcon } from "./logo";
import { Breakdown } from "./breakdown";
import { CREATORS, CR_SAMPLES, CreatorAv, CreatorCard, CreatorRefCard } from "./launch";
import { McpShowcase } from "./mcp";
import { RI } from "./rendrrIcons";
import { useNear, LaunchStrip, NewDrops, ConnectHost, OfferHost, LaunchBanner, NewOnRendrr, LaunchDeals, ClaudeMcp, FadeWall, SiteFooter, OnScreen, useConnect, Marquee } from "./launch";
import { SfIcon } from "./sfIcons";
import { SetUsage } from "./billing";
import { useHeaderMenu } from "./headerMenus";
const IS_PROD = process.env.NODE_ENV === "production";
// Only mock media is black: a sample with no file of its own, or a placeholder picture marked data-mock. Real footage,
// renders and published videos (from Instagram, uploads, the editor) always show their real frames.
const isReal = (u) => typeof u === "string" && u !== "" && !u.includes("data-mock");
// A style pack preview is always a sample (it has no file), so it stays a black frame.
const SAMPLE_BLACK = true;
// The folder picture on folder cards and a folder's title: a plain filled folder, as Google Drive draws it.
const FOLDER_SVG = html`<svg class="lf-svg" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`;
// Where a folder's videos came from (the API counts them, its folders' too), for its card: the most first.
const SRC_NAME = { drive: "Google Drive", computer: "Computer", google_photos: "Google Photos", dropbox: "Dropbox", link: "Link" };
// A video's source, as the API counts it for folders (samples have none).
const videoSource = (v) => (v.sample ? null : v.origin || (v.linkUrl ? "link" : v.source === "drive" ? "drive" : v.source === "local" || v.source === "upload" ? "computer" : null));
const folderSources = (f) => (f.sources || (f.drive ? [{ key: "drive", count: 0 }] : [])).filter((x) => SRC_NAME[x.key]);
const srcMark = (key, size) => key === "drive" ? html`<${BrandLogo} brand="drive" size=${size} bare />` : key === "google_photos" ? html`<${BrandLogo} brand="photos" size=${size} bare />`
  : key === "dropbox" ? html`<${BrandLogo} brand="dropbox" size=${size} bare />` : html`<${Icon} name=${key === "link" ? "link" : "laptop"} size=${size} />`;

/* ---------- login, as in the mock (artifact "#/login"): a box over the blurred page. Left, a tall scene that
   cross-fades every 5 s, with no words on it; right, "Get started with Rendrr": Google (the browser
   login in the desktop app), or an email that gets a 6 digit code. Phones: the form alone. ---------- */
const LOGIN_SLIDES = [["s1"], ["s5"], ["s3"], ["s6"]]; // the scenes only, no words on them
const G_LOGO = html`<svg class="g-logo" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
function LoginPage({ onClose, after }) {
  const { setUser } = useApp();
  const [step, setStep] = useState(1); // 1: Google or email; 2: the 6 digit code
  const [email, setEmail] = useState(""); const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [slide, setSlide] = useState(0); const [left, setLeft] = useState(0);
  const boxes = useRef([]);
  // In the desktop app Google refuses to sign in, so the app logs in through the browser (api.startBrowserLogin).
  const inApp = !!api.desktopApp(); const [bl, setBl] = useState(null); const toast = useToast();
  const browserLogin = async () => { setErr(null); setBl(null); try { setBl({ link: (await api.startBrowserLogin()).link }); } catch (e) { setBl(e.code === "desktop-old" ? { old: true } : { error: e.message }); } };
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose?.(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => { const t = setInterval(() => setSlide((i) => (i + 1) % LOGIN_SLIDES.length), 5000); return () => clearInterval(t); }, []);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [left]);
  // The box sits in the middle of the real screen: the scrim is inside #root's zoom, so it is measured from the
  // visible viewport (the keyboard's room on a phone) into top, height and --vvh, as Modal does.
  const scrim = useRef(null);
  useEffect(() => {
    const vv = window.visualViewport, el = scrim.current;
    if (!vv || !el) return;
    const z = parseFloat(getComputedStyle(el.parentElement || el).zoom) || 1;
    const fit = () => { const hgt = vv.height / z; el.style.top = vv.offsetTop / z + "px"; el.style.height = hgt + "px"; el.style.bottom = "auto"; el.style.setProperty("--vvh", hgt + "px"); };
    fit(); vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  const done = (u) => { setUser(u); if (after) after(u); else onClose?.(); };
  const sendCode = async () => {
    if (!validEmail(email)) return setErr("Enter your email to continue.");
    setBusy(true); setErr(null);
    try { await api.sendEmailCode(email); setStep(2); setOtp(["", "", "", "", "", ""]); setLeft(30); setTimeout(() => boxes.current[0]?.focus(), 50); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const verify = async (digits) => {
    setBusy(true); setErr(null);
    try { done(await api.loginWithCode(digits)); } catch (e) { setErr(e.message); setOtp(["", "", "", "", "", ""]); boxes.current[0]?.focus(); } finally { setBusy(false); }
  };
  const putDigits = (at, text) => {
    const d = text.replace(/\D/g, "").slice(0, 6 - at).split("");
    if (!d.length) { const n = [...otp]; n[at] = ""; setOtp(n); return; }
    const n = [...otp]; d.forEach((c, i) => { n[at + i] = c; }); setOtp(n);
    const next = Math.min(at + d.length, 5); boxes.current[next]?.focus();
    if (n.every((c) => c)) verify(n.join(""));
  };
  return html`<div class="scrim login-scrim" ref=${scrim} onMouseDown=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div class="lg-auth" role="dialog" aria-modal="true" aria-label="Get started with Rendrr">
      <div class="lg-media" aria-hidden="true">
        ${LOGIN_SLIDES.map((x, i) => html`<div class=${"lg-slide" + (i === slide ? " on" : "")} key=${x[0]}><div class=${"lg-ph " + x[0]} /></div>`)}
      </div>
      <div class="lg-form">
        <button type="button" class="lg-x" id="login-close" aria-label="Close" onClick=${onClose}><${Icon} name="x" size="16" /></button>
        <div class=${"lg-in" + (step === 2 ? " is-code" : "")}>
          <h3 class="lg-brand"><img class="lg-icon" src="/brand/rendrr-icon.webp" alt="" width="64" height="64" decoding="async" /><span class="lg-word">Rendrr</span></h3>
          ${step === 1 ? html`<form class="lg-step" novalidate onSubmit=${(e) => { e.preventDefault(); sendCode(); }}>
            ${inApp ? html`<button type="button" class="lg-prov" id="browser-login" disabled=${busy} onClick=${browserLogin}><${Icon} name="globe" size="18" />Log in with your browser</button>
              ${bl?.link && html`<p class="lg-note" id="browser-login-wait">Click <b>Allow</b> in your browser. Rendrr logs in here by itself.<br />Browser did not open? <a href="#" id="browser-login-copy" onClick=${(e) => { e.preventDefault(); copyText(bl.link, toast); }}>Copy the link</a> and paste it into your browser.</p>`}
              ${bl?.old && html`<p class="lg-note bad" role="alert" id="browser-login-old">This Rendrr app is too old to log in with your browser. <a href="https://github.com/Fazinflo28/rendrr/releases/latest" target="_blank" rel="noopener noreferrer">Download the new app</a>, or log in with email below.</p>`}
              ${bl?.error && html`<p class="lg-note bad" role="alert" id="browser-login-error">${bl.error}</p>`}`
            : html`<button type="button" class="lg-prov" id="google" disabled=${busy} onClick=${() => { setErr(null); api.loginWithGoogle().catch((e) => setErr(e.message)); }}>${G_LOGO}Continue with Google</button>`}
            <div class="lg-or">or continue with email</div>
            <div class="lg-email"><svg class="lg-at" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg><input class="lg-inp" id="email" type="email" placeholder="Email" autocomplete="email" value=${email} onInput=${(e) => { setEmail(e.target.value); setErr(null); }} /></div>
            <div class=${"lg-go" + (validEmail(email) ? " show" : "")}><button type="submit" class="lg-btn" id="submit" disabled=${busy || !validEmail(email)}>${busy ? "One moment…" : "Continue"}</button></div>
            ${err && html`<p class="lg-note bad" role="alert">${err}</p>`}
            <div class="lg-free"><${Icon} name="spark" size="15" />7 days free, no card needed</div>
          </form>` : html`<div class="lg-step">
            <p class="lg-sent">We sent a 6 digit code to <b>${email.trim()}</b></p>
            <div class="lg-otp" id="login-code">${otp.map((c, i) => html`<input key=${i} ref=${(el) => { boxes.current[i] = el; }} inputmode="numeric" autocomplete=${i === 0 ? "one-time-code" : "off"} maxlength="6" aria-label=${"Digit " + (i + 1)} value=${c} disabled=${busy}
              onInput=${(e) => putDigits(i, e.target.value)} onPaste=${(e) => { e.preventDefault(); putDigits(0, e.clipboardData.getData("text")); }}
              onKeyDown=${(e) => { if (e.key === "Backspace" && !otp[i] && i > 0) { const n = [...otp]; n[i - 1] = ""; setOtp(n); boxes.current[i - 1]?.focus(); } }} />`)}</div>
            ${err && html`<p class="lg-note bad" role="alert">${err}</p>`}
            ${left > 0 ? html`<span class="lg-resend">Resend code in <b>0:${String(left).padStart(2, "0")}</b></span>`
              : html`<button type="button" class="lg-resend link" id="code-resend" disabled=${busy} onClick=${sendCode}>Resend code</button>`}
            <button type="button" class="lg-ghost" id="back-to-login" onClick=${() => { setStep(1); setErr(null); }}>Use another email</button>
          </div>`}
          <p class="lg-terms">By continuing, you agree to the <a href="#" onClick=${(e) => e.preventDefault()}>Terms of Use</a> and <a href="#" onClick=${(e) => e.preventDefault()}>Privacy Policy</a>.</p>
        </div>
      </div>
    </div>
  </div>`;
}

/* ---------- app shell: one top bar (Higgsfield-style), no side rail ---------- */
// The header holds Explore and the categories only (Higgsfield's layout). Projects and Assets moved to icon buttons
// beside Add footage (and stay in the phone tab bar and the profile menu).
// The header links: path, label, and the menu that opens when it is hovered (headerMenus.js).
const NAV_ITEMS = [["/explore", "Explore"], ["/projects", "Projects", "projects"], ["/storyboard", "Storyboard"], ["/short-form", "Short form", "shortf"], ["/long-form", "Long form", "longf"],
  ["/templates", "Templates", "templates"], ["/connect", "MCP", "mcp"], ["/connect-media", "Connect Media", "media"], ["/feed", "Community", "community"], ["/academy", "Learn", "learn"]];
const TOP = [["/explore", "Explore"], ["/projects", "Projects"], ["/storyboard", "Storyboard"], ["/short-form", "Short form"], ["/long-form", "Long form"], ["/templates", "Templates"], ["/connect", "MCP"], ["/connect-media", "Connect Media"]];
const RIGHT_ICONS = [["/projects", "Projects", "projects"], ["/assets", "Assets", "library"]];
const CAT_ORDER = ["talking-head", "ads", "podcast", "clipping", "motion-graphics", "ugc", "documentary", "screen-tutorials", "brainrot"];
const catRank = (c) => { const i = CAT_ORDER.indexOf(c.slug); return i < 0 ? CAT_ORDER.length : i; };
const MENU = [["/assets", "Assets", "library"], ["/my-templates", "My templates", "layers"], ["/earnings", "Earnings", "gauge"], ["/refer", "Refer & earn", "gem"], ["/creator-program", "Creator program", "megaphone"], ["/usage", "Usage & billing", "usage"], ["/pricing", "Plans", "zap"], ["/download", "Download app", "download"], ["/settings", "Settings", "settings"], ["/connect", "MCP", "connect"]];
// Rendrr's team also sees the admin panel.
const menuFor = (user) => (user?.admin ? [...MENU, ["/admin", "Admin", "key"]] : MENU);
// The account menu, as in the mock: who you are and your plan, the cloud minutes left with the upgrade, then the links.
const AM_ROWS = [["/profile", "View profile", "user"], ["/settings", "Manage account", "settings"], ["/usage", "Plans and billing", "zap"], ["/usage", "Usage", "usage"], ["/academy", "Help center", "help"], ["/refer", "Invite and earn", "gem"]];
const AM_MORE = [["/assets", "Assets", "library"], ["/my-templates", "My templates", "layers"], ["/earnings", "Earnings", "gauge"], ["/creator-program", "Creator program", "megaphone"]];
function AccountMenu({ user, route, go, onLogout, demo }) {
  const [bill, setBill] = useState(null);
  useEffect(() => { let on = true; api.getBillingOverview().then((b) => on && setBill(b)).catch(() => {}); return () => { on = false; }; }, []);
  const m = bill?.meters?.find((x) => x.metric === "cloud" || x.metric === "export");
  const left = m && m.included != null ? Math.max(0, Math.round(m.left ?? m.included - m.used)) : null;
  const frac = m && m.included ? Math.max(0, Math.min(1, (left ?? 0) / m.included)) : 0;
  const top = bill?.plan === "comp";
  const rows = [...AM_ROWS, ...AM_MORE, ...(user?.admin ? [["/admin", "Admin", "key"]] : [])];
  return html`<div class="menu amenu" role="menu" id="account-menu">
    <button type="button" class="am-head" onClick=${() => go("/profile")}><span class="av-btn"><span class="avatar-in">${user?.photo ? html`<img src=${user.photo} alt="" />` : initials(user?.name)}</span></span><span class="t"><b>${user?.name || user?.email}</b><small>${bill?.planName || user?.email}</small></span><${Icon} name="chev" size="16" /></button>
    <div class="am-credits">
      <button type="button" class="am-top" onClick=${() => go("/usage")}><span>Cloud minutes</span><small>${left == null ? "" : left + " left"}<${Icon} name="chev" size="14" /></small></button>
      <div class="dotline" aria-hidden="true">${Array.from({ length: 34 }, (_, i) => html`<i key=${i} class=${i < Math.round(frac * 34) ? "on" : ""} />`)}</div>
      ${!top && html`<div class="am-up"><${Icon} name="spark" size="16" />Go Agency Pro<button type="button" class="btn xs primary" onClick=${() => go("/pricing")}>Upgrade</button></div>`}
    </div>
    ${rows.map(([p, l, i], k) => html`${k === AM_ROWS.length ? html`<hr key="h" />` : null}<button key=${l} type="button" role="menuitem" class=${"am-row" + (route.startsWith(p) && p !== "/usage" ? " on" : "")} data-menu=${l} onClick=${() => go(p)}><${Icon} name=${i} />${l}</button>`)}
    ${demo}
    <hr />
    <button type="button" role="menuitem" class="am-row" id="logout" onClick=${onLogout}><${Icon} name="logout" />Sign out</button>
  </div>`;
}
function Shell({ children }) {
  const { route, go } = useNav();
  const mainRef = useRef();
  const { user, setUser, openAdd, addOpen, closeAdd, openLogin, requireUser, auth, wasIn } = useApp(); const toast = useToast();
  // While the session is checked: nothing where the account buttons go, and the signed-in frame if it was signed in.
  const pending = !user && auth === "checking"; const looksIn = !!user || (pending && wasIn);
  const [menu, setMenu] = useState(false);
  useEffect(() => { const k = () => setMenu(false); window.addEventListener("click", k); return () => window.removeEventListener("click", k); }, []);
  const setDemo = (m) => { api.demo.mode = m; toast(m === "ready" ? "Demo: normal data" : m === "empty" ? "Demo: empty states on" : "Demo: error states on"); go(route, true); };
  const hm = useHeaderMenu({ user, go, requireUser });
  // Header links that do not fit fade out at the edge (never under the search button or Upgrade); the row scrolls sideways.
  const tnRef = useRef(null); const [tnFade, setTnFade] = useState("");
  const tnCheck = useCallback(() => { const el = tnRef.current; if (!el) return; const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2; setTnFade((l ? " tn-l" : "") + (r ? " tn-r" : "")); }, []);
  useEffect(() => { const el = tnRef.current; if (!el || typeof ResizeObserver === "undefined") return; const ro = new ResizeObserver(tnCheck); ro.observe(el); tnCheck(); return () => ro.disconnect(); }, [tnCheck]);
  useEffect(() => { const id = setTimeout(() => { const el = tnRef.current, on = el?.querySelector(".nav.on"); if (!on) return; const e = el.getBoundingClientRect(), r = on.getBoundingClientRect(); const z = el.offsetWidth ? e.width / el.offsetWidth : 1; if (r.left < e.left || r.right > e.right - 40) el.scrollLeft += (r.right - e.right + 64) / z; tnCheck(); }, 60); return () => clearTimeout(id); }, [route]);
  const isOn = (p) => (p === "/connect" ? /^\/connect(\/|\?|$)/.test(route) : p === "/explore" ? route === "/explore" || route === "/home" : p === "/assets" ? route.startsWith("/assets") || route.startsWith("/library") : route.startsWith(p));
  return html`<div class=${"shell" + (looksIn ? " in" : "")}>
    <${LaunchStrip} />
    <header class="top">
      <button class="logo" aria-label="Rendrr home" title="Rendrr" onClick=${() => go("/explore")}><${AppIcon} size=${40} lime /></button>
      <${NewDrops} />
      <div class=${"hn" + (hm.open ? " open" : "") + (hm.searching ? " searching" : "")} onMouseLeave=${hm.leave}>
      <nav class="topnav" aria-label="Main" ref=${hm.bar}>
        ${hm.pillEl}
        <div class=${"tn-links" + tnFade} ref=${tnRef} onScroll=${tnCheck}>
        ${NAV_ITEMS.map(([p, l, k], i) => html`<button key=${p} class=${"nav" + (isOn(p) ? " on" : "") + (hm.key && hm.key === k ? " hov" : "")} data-tip=${l} data-nav=${l} data-m=${k || undefined}
          aria-haspopup=${k ? "true" : undefined} aria-expanded=${k ? hm.key === k : undefined}
          onMouseEnter=${(e) => hm.enter(k, e.currentTarget, i)} onClick=${() => { hm.close(); go(p); }}>${l}</button>`)}
        </div>
        ${hm.sboxEl}
        <div class="search-wrap" onMouseEnter=${(e) => hm.enter(null, e.currentTarget, NAV_ITEMS.length)}>
          <button class=${"nav icon hn-s" + (hm.searching ? " on" : "")} id="search-btn" aria-label=${hm.searching ? "Close search" : "Search"} aria-expanded=${hm.searching} onClick=${(e) => { e.stopPropagation(); hm.toggleSearch(); }}><${Icon} name=${hm.searching ? "x" : "search"} size="18" /></button>
        </div>
      </nav>
      ${hm.dropEl}
      </div>
      <div class="grow" />
      <button class=${"price-link" + (route.startsWith("/pricing") ? " on" : "")} id="pricing-btn" onClick=${() => go("/pricing")}><svg class="pl-bolt" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M13.2 2.3 4.6 13.1a.6.6 0 0 0 .5 1h5.6l-1.2 7.3c-.1.6.6.9 1 .5l8.6-10.8a.6.6 0 0 0-.5-1h-5.6l1.2-7.3c.1-.6-.6-.9-1-.5z" fill="currentColor" /></svg>Upgrade<span class="tag">74% off</span></button>
      <button class=${"dl-link hide-phone" + (route.startsWith("/download") ? " on" : "")} id="download-btn" aria-label="Download the Rendrr app" onClick=${() => go("/download")}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v15m0 0-6-6m6 6 6-6" /></svg><span class="t">Download</span><span class="os"><${BrandLogo} brand="apple" size=${13} bare /><${BrandLogo} brand="windows" size=${13} bare /></span></button>
      ${user ? html`
        <${Btn} size="sm" icon="plus" id="upload" className="start-edit" onClick=${openAdd}>Start an edit<//>
        <div style="position:relative" onClick=${(e) => e.stopPropagation()}>
          <button class="avatar" id="profile" aria-label="Profile menu" onClick=${() => setMenu((m) => !m)}><span class="avatar-in">${user?.photo ? html`<img src=${user.photo} alt="" />` : initials(user?.name)}</span></button>
          ${menu && html`<${AccountMenu} user=${user} route=${route} go=${(p) => { go(p); setMenu(false); }} onLogout=${async () => { await api.logout(); setUser(null); setMenu(false); go("/explore"); toast("Logged out"); }} demo=${!IS_PROD && html`<div class="sep" /><div class="head">Demo states</div>
            ${[["ready", "Normal data"], ["empty", "Empty states"], ["error", "Error states"]].map(([m, l]) => html`<button key=${m} class=${"am-row" + (api.demo.mode === m ? " on" : "")} onClick=${() => { setDemo(m); setMenu(false); }}><${Icon} name=${api.demo.mode === m ? "check" : "more"} />${l}</button>`)}
            <button class="am-row" id="fail-render" onClick=${() => { api.demo.failNextRender = true; toast("The next render will fail"); setMenu(false); }}><${Icon} name="alert" />Fail the next render</button>
            <button class="am-row" id="fail-drive" onClick=${() => { api.demo.failNextDrive = true; toast("The next Drive fetch will fail"); setMenu(false); }}><${Icon} name="drive" />Fail next Drive fetch</button>`} />`}
        </div>`
      : pending ? (wasIn ? html`<span class="avatar skeleton" aria-hidden="true" />` : null)
      : html`<${Btn} kind="secondary" size="sm" id="login-btn" onClick=${() => openLogin()}>Log in<//><${Btn} size="sm" icon="plus" id="signup-btn" className="start-edit" onClick=${() => openLogin(null, "signup")}>Start an edit<//>`}
    </header>
    ${hm.dim}
    <main class="main" ref=${mainRef}>${children}</main>
    ${looksIn && html`<nav class="mnav" aria-label="Main">
      ${[["/explore", "Explore", "home"], ["/projects", "Projects", "projects"], [null, "Add", "plus"], ["/assets", "Assets", "library"], ["/settings", "Account", "user"]].map(([p, l, i]) => p
        ? html`<button key=${l} class=${"mtab" + (isOn(p) || (p === "/settings" && ["/usage", "/billing", "/connect"].some((x) => route.startsWith(x))) ? " on" : "")} data-mtab=${l} onClick=${() => go(p)}><${Icon} name=${i} size="20" /><span>${l}</span></button>`
        : html`<button key=${l} class="mtab add" data-mtab="Add" aria-label="Add footage" onClick=${openAdd}><i><${Icon} name="plus" size="20" /></i></button>`)}
    </nav>`}
    ${addOpen && html`<${AddFootageModal} onClose=${closeAdd} initialKind=${addOpen.kind} folder=${addOpen.folder} />`}
    <${ConnectHost} /><${OfferHost} />
  </div>`;
}

/* ---------- Add footage: Google Drive (recommended) or this computer ---------- */
// Where the raw file is: your Drive, your computer, or kept by Rendrr (brought in from the chat by your AI).
const SOURCE = { drive: ["drive", "Google Drive", "Raw file stays in your Google Drive"], upload: ["spark", "From the chat", "Brought in by your AI from the chat; Rendrr keeps the file"], local: ["laptop", "This computer", "Raw file stays on your computer"] };
const SourceBadge = ({ source, size = "sm" }) => { const [ic, label, title] = SOURCE[source] || SOURCE.local; return html`<span class=${"tag src " + (source === "drive" ? "drive" : "local")} title=${title}><${Icon} name=${ic} size="12" />${label}</span>`; };
// Drive picker, laid out like Google Drive's list view: places on the left (My Drive, Shared with me, Recent, shared
// drives), a path you can click back along, folders first then videos, and a search over the whole Drive.
const DRIVE_HOME = { id: "root", name: "My Drive" };
const DRIVE_PLACES = [{ ...DRIVE_HOME, icon: "drive" }, { view: "shared", name: "Shared with me", icon: "shared" }, { view: "recent", name: "Recent videos", icon: "clock" }];
const placeKey = (p) => p.view || p.id;
// Several folders can be ticked (with videos too, from anywhere in the Drive): one button brings them all in.
function DrivePicker({ onAdd, single, addLabel, onLocal, onImportFolder, onImportFolders, importInto }) {
  const toast = useToast();
  const dq = useAsync(() => api.getDriveStatus(), []);
  const [trail, setTrail] = useState([DRIVE_HOME]); const [sel, setSel] = useState([]); const [busy, setBusy] = useState(false);
  const [text, setText] = useState(""); const [drives, setDrives] = useState([]); const [withSubs, setWithSubs] = useState(true);
  const [selF, setSelF] = useState([]); const multiF = !single && !!onImportFolders;
  const here = trail[trail.length - 1];
  // A real folder is open (not My Drive's top, a view or a search): it can be imported whole.
  const inFolder = !!onImportFolder && !!here.id && here.id !== "root" && !here.view && here.id !== here.driveId;
  const importHere = async () => { setBusy(true); try { await onImportFolder({ id: here.id, name: here.name, driveId: here.driveId }, withSubs); } finally { setBusy(false); } };
  const fq = useAsync(async () => {
    if (!dq.data?.connected) return null;
    const top = here.id === "root" && !here.view;
    const r = await api.listDriveFiles(here.id || "root", { view: here.view, driveId: here.driveId, q: here.q, drives: top });
    if (r?.drives) setDrives(r.drives);
    return r;
  }, [JSON.stringify(here), dq.data?.connected]);
  useEffect(() => {
    const t = text.trim();
    if (!t) { if (here.view === "search") setTrail([DRIVE_HOME]); return; }
    const h = setTimeout(() => setTrail([{ view: "search", q: t, name: `Results for "${t}"` }]), 350);
    return () => clearTimeout(h);
  }, [text]);
  const connect = async () => { setBusy(true); try { const d = await api.connectDrive(); dq.setData(d); toast("Google Drive connected", { icon: "drive", tone: "brand" }); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const toggle = (id) => setSel((x) => (single ? [id] : x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));
  // A ticked folder keeps the folders it was found in, so one ticked inside another ticked one is not brought in twice.
  const fOn = (f) => selF.some((x) => x.id === f.id);
  const pickF = (f) => ({ id: f.id, name: f.name, driveId: f.driveId || here.driveId, path: here.view ? [] : trail.map((c) => c.id).filter(Boolean) });
  const toggleF = (f) => setSelF((x) => (x.some((y) => y.id === f.id) ? x.filter((y) => y.id !== f.id) : [...x, pickF(f)]));
  const addAll = async () => {
    setBusy(true);
    try {
      if (!selF.length) return await onAdd(sel);
      const roots = selF.filter((f) => !(withSubs && f.path.some((id) => selF.some((g) => g.id === id))));
      await onImportFolders(roots.map(({ id, name, driveId }) => ({ id, name, driveId })), withSubs, sel);
    } finally { setBusy(false); }
  };
  const nV = sel.length, nF = selF.length, vids = (n) => `${n} ${n === 1 ? "video" : "videos"}`, flds = (n) => `${n} ${n === 1 ? "folder" : "folders"}`;
  const hereMode = inFolder && nV + nF === 0; // nothing ticked inside a folder: the one button imports that folder
  const go = (place) => { setText(""); setTrail([place]); };
  const open = (f) => setTrail((t) => [...t, { id: f.id, name: f.name, driveId: f.driveId || here.driveId }]);
  if (dq.status === "loading") return html`<${Skeleton} rows=${3} card=${false} />`;
  if (!dq.data?.connected && dq.data?.available === false) return html`<div class="state" id="drive-off" style="padding:32px 16px"><div class="ico"><${Icon} name="drive" /></div><b class="t-heading">Google Drive is not set up yet</b><p>Rendrr needs its Google sign-in keys before it can open your Drive. Add videos from your computer for now.</p>${onLocal && html`<${Btn} icon="laptop" onClick=${onLocal}>Use my computer<//>`}</div>`;
  if (!dq.data?.connected) return html`<div class="state" style="padding:32px 16px"><div class="ico"><${Icon} name="drive" /></div><b class="t-heading">Connect Google Drive</b><p>Pick videos straight from your Drive. We never copy the raw file.</p><${Btn} id="connect-drive" icon="drive" disabled=${busy} onClick=${connect}>${busy ? "Connecting…" : "Connect Google Drive"}<//></div>`;
  const folders = fq.data?.folders || [], files = fq.data?.files || [];
  const placeOn = placeKey(trail[0]);
  const empty = here.view === "search" ? `No videos or folders match "${here.q}".` : here.view === "recent" ? "No videos in your Drive yet." : here.view === "shared" ? "Nothing shared with you holds videos." : "No videos or folders in here.";
  const Place = (p) => html`<button key=${placeKey(p)} class=${"dplace" + (placeOn === placeKey(p) ? " on" : "")} data-place=${placeKey(p)} title=${p.name} onClick=${() => go(p.icon ? { id: p.id, view: p.view, name: p.name } : { id: p.id, driveId: p.id, name: p.name })}><${Icon} name=${p.icon || "layers"} size="16" /><span>${p.name}</span></button>`;
  return html`<div class="col" style="gap:12px">
    <div class="row between dtop"><span class="t-small muted dwho"><${Icon} name="drive" size="13" /> Connected as <b>${dq.data.email}</b></span><label class="dsearch"><${Icon} name="search" size="15" /><input id="drive-search" type="search" placeholder="Search in Drive" value=${text} onInput=${(e) => setText(e.target.value)} aria-label="Search in Drive" /></label></div>
    <div class="dpick">
      <nav class="drail" aria-label="Drive places">${DRIVE_PLACES.map(Place)}${drives.length > 0 && html`<span class="drail-head">Shared drives</span>${drives.map(Place)}`}</nav>
      <div class="dmain">
        <div class="dbar">
          <div class="crumbs" id="drive-crumbs">${trail.map((c, i) => html`${i > 0 && html`<${Icon} name="chev" size="14" />`}<button key=${i} class=${i === trail.length - 1 ? "on" : ""} disabled=${i === trail.length - 1} title=${c.name} onClick=${() => setTrail((t) => t.slice(0, i + 1))}>${c.name}</button>`)}</div>
          ${multiF && fq.status === "ready" && folders.length > 1 && (() => { const all = folders.every(fOn); return html`<button class="dlink" id="drive-select-folders" onClick=${() => setSelF((x) => all ? x.filter((y) => !folders.some((f) => f.id === y.id)) : [...x, ...folders.filter((f) => !fOn(f)).map(pickF)])}>${all ? "Unselect these folders" : "Select all folders"}</button>`; })()}
        </div>
        <div class="dhead" aria-hidden="true"><span class="dname">Name</span><span>Modified</span><span>Size</span><span>Length</span></div>
        <div class="dlist" id="drive-list">${fq.status === "loading" ? html`<div style="padding:12px"><${Skeleton} rows=${4} card=${false} /></div>`
          : fq.status === "error" ? html`<div class="dempty" role="alert"><p>${fq.error?.message || "We could not open this folder."}</p><${Btn} kind="secondary" size="sm" icon="refresh" onClick=${fq.reload}>Try again<//></div>`
          : folders.length + files.length === 0 ? html`<div class="dempty"><p>${empty}</p></div>`
          : html`${folders.map((f) => multiF
            ? html`<div key=${f.id} role="button" tabindex="0" class=${"drow fold" + (fOn(f) ? " on" : "")} data-folder-id=${f.id} title=${"Open " + f.name} onClick=${() => open(f)} onKeyDown=${(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(f); } }}><span class="dname"><label class="dcheck" title=${"Select " + f.name} onClick=${(e) => e.stopPropagation()}><input type="checkbox" checked=${fOn(f)} onChange=${() => toggleF(f)} data-pick-folder=${f.id} aria-label=${"Select the folder " + f.name} /></label><${Icon} name="folder" size="18" /><b>${f.name}</b></span><span>${f.date ? fmtAgo(f.date) : ""}</span><span>—</span><span>—</span></div>`
            : html`<button key=${f.id} class="drow fold" data-folder-id=${f.id} onClick=${() => open(f)}><span class="dname"><span class="dbox" /><${Icon} name="folder" size="18" /><b>${f.name}</b></span><span>${f.date ? fmtAgo(f.date) : ""}</span><span>—</span><span>—</span></button>`)}
            ${files.map((f) => { const off = f.added && !single; return html`<label key=${f.id} class=${"drow" + (sel.includes(f.id) ? " on" : "") + (off ? " dim" : "")} title=${off ? "Already in your library" : f.name}><span class="dname"><input type=${single ? "radio" : "checkbox"} name="dfile" checked=${sel.includes(f.id)} disabled=${off} onChange=${() => toggle(f.id)} data-file-id=${f.id} /><${Icon} name="film" size="18" /><b>${f.name}</b>${off && html`<span class="tag">Added</span>`}</span><span>${fmtAgo(f.date)}</span><span>${f.size}</span><span>${fmtLen(f.seconds)}</span></label>`; })}
            ${fq.data?.truncated && html`<p class="t-small muted" style="padding:10px 12px">Showing the first ${folders.length + files.length}. Search to find a video by name.</p>`}`}</div>
      </div>
    </div>
    ${!inFolder && onImportFolder && !here.view && !nF && html`<p class="t-small muted" id="drive-import-hint">${multiF ? "Tick folders to bring them in whole." : "Open a folder to import it whole."}</p>`}
    ${/* One action bar: what is ticked; with nothing ticked inside a folder, that folder (Import this folder). */ ""}
    <div class="row between dfoot" id=${hereMode ? "drive-import-bar" : "drive-foot"}><span class="t-small muted">${hereMode ? html`<${Icon} name="folder" size="14" /> Bring in all of <b class="dfoot-name">${here.name}</b>${importInto ? html` into <b class="dfoot-name">${importInto.name}</b>` : ""}` : ""}</span><span class="row" style="gap:12px;flex:none">${(nF > 0 || hereMode) && html`<label class="t-small row" style="gap:6px" title="Bring in the folders inside too"><input type="checkbox" id=${hereMode ? "drive-import-subs" : "drive-picked-subs"} checked=${withSubs} onChange=${(e) => setWithSubs(e.target.checked)} />${hereMode ? "With its folders" : "With their folders"}</label>`}${nV + nF > 0 && html`<span class="t-small row" style="gap:8px"><b id="drive-count">${[nF && flds(nF), nV && (nF ? vids(nV) : nV)].filter(Boolean).join(", ")} selected</b>${!single && html`<button class="dlink" onClick=${() => { setSel([]); setSelF([]); }}>Clear</button>`}</span>`}${hereMode ? html`<${Btn} id="drive-import-folder" icon="folder" disabled=${busy} onClick=${importHere}>${busy ? "Importing…" : "Import this folder"}<//>` : html`<${Btn} id="drive-add" icon=${nF ? "folder" : undefined} disabled=${nV + nF === 0 || busy} onClick=${addAll}>${busy && nF ? "Importing…" : nF ? (nV ? `Add ${vids(nV)} and ${flds(nF)}` : `Import ${flds(nF)}`) : addLabel || ("Add " + (nV || "") + (nV === 1 ? " video" : " videos"))}<//>`}</span></div>
  </div>`;
}
function AddFootageModal({ onClose, initialKind = "footage", folder = null }) {
  const { startUpload, addFromDrive, importDriveFolder, importDriveFolders } = useApp(); const toast = useToast();
  const arrivedInLibrary = (vs) => { toast(vs.length === 1 ? `"${vs[0].name}" is in your Library` : `${vs.length} files are in your Library`, { icon: "check", tone: "brand" }); window.dispatchEvent(new Event("rendrr:library")); };
  const [tab, setTab] = useState("drive"); const [over, setOver] = useState(false); const fileRef = useRef(); const dirRef = useRef();
  const [asRef, setAsRef] = useState(initialKind === "reference"); const kind = asRef ? "reference" : undefined;
  useEffect(() => { api.getDriveStatus().then((s) => { if (!s.connected && s.available === false) setTab("local"); }).catch(() => {}); }, []);
  return html`<${Modal} title=${asRef ? "Add a reference" : "Add footage"} onClose=${onClose} wide>
    ${folder && html`<p class="t-small row" id="add-into-folder" style="gap:6px"><${Icon} name="folder" size="14" />They go in the folder <b>${folder.name}</b>.</p>`}
    <div class="row between card flat" id="as-ref-row" style="gap:12px;padding:10px 14px"><div class="asref-t"><b class="t-label" title="A video your AI copies the style of, not one you edit">Add as a reference</b><small>Rendrr copies its style. It is never cut into your video.</small></div><${Toggle} id="as-ref" on=${asRef} onChange=${setAsRef} label="Add as a reference" /></div>
    <div class="srcpick">
      <button class=${"srcopt" + (tab === "drive" ? " on" : "")} id="src-drive" onClick=${() => setTab("drive")}><span class="ic w"><${BrandLogo} brand="drive" size=${22} bare /></span><span><b>Google Drive</b></span></button>
      <button class=${"srcopt" + (tab === "local" ? " on" : "")} id="src-local" onClick=${() => setTab("local")}><span class="ic"><${Icon} name="laptop" size="18" /></span><span><b>This computer</b></span></button>
      <button class=${"srcopt" + (tab === "dropbox" ? " on" : "")} id="src-dropbox" onClick=${() => setTab("dropbox")}><span class="ic w"><${BrandLogo} brand="dropbox" size=${22} bare /></span><span><b>Dropbox</b></span></button>
      <button class=${"srcopt" + (tab === "gphotos" ? " on" : "")} id="src-gphotos" onClick=${() => setTab("gphotos")}><span class="ic w"><${BrandLogo} brand="photos" size=${22} bare /></span><span><b>Google Photos</b></span></button>
      <button class=${"srcopt" + (tab === "link" ? " on" : "")} id="src-link" title="A YouTube, TikTok or Instagram video as a reference" onClick=${() => { setTab("link"); setAsRef(true); }}><span class="ic"><${Icon} name="link" size="18" /></span><span><b>Video link</b></span></button>
      <button class=${"srcopt" + (tab === "stock" ? " on" : "")} id="src-stock" title="Stock footage and AI clips from your own accounts" onClick=${() => { setTab("stock"); setAsRef(false); }}><span class="ic"><${Icon} name="film" size="18" /></span><span><b>Stock & AI</b></span></button>
    </div>
    ${tab === "link" && html`<${LinkPanel} libraryFolderId=${folder?.id} onArrived=${arrivedInLibrary} />`}
    ${tab === "dropbox" && html`<${DropboxPanel} kind=${kind} onArrived=${arrivedInLibrary} />`}
    ${tab === "gphotos" && html`<${GooglePhotosPanel} kind=${kind} onArrived=${arrivedInLibrary} />`}
    ${tab === "stock" && html`<${StockPanel} compact folderId=${folder?.id} onArrived=${arrivedInLibrary} />`}
    ${tab === "dropbox" || tab === "gphotos" || tab === "link" || tab === "stock" ? null : tab === "drive" ? html`<${DrivePicker} onAdd=${(ids) => addFromDrive(ids, kind, folder?.id)} onImportFolder=${(f, subs) => importDriveFolder(f, kind, folder?.id, subs)} onImportFolders=${(fs, subs, ids) => importDriveFolders(fs, kind, folder?.id, subs, ids)} importInto=${folder} onLocal=${() => setTab("local")} />` : html`<div class="col" style="gap:12px">
      <input type="file" accept="video/*" multiple ref=${fileRef} class="hide" onChange=${(e) => { const fs = e.target.files; if (fs?.length) startUpload(Array.from(fs), kind, folder?.id); e.target.value = ""; }} />
      <input type="file" webkitdirectory="" directory="" multiple ref=${dirRef} class="hide" id="local-folder-input" onChange=${(e) => { const fs = e.target.files; if (fs?.length) startUpload(Array.from(fs), kind, folder?.id); e.target.value = ""; }} />
      <div class=${"drop" + (over ? " over" : "")} id="local-drop" style="padding:40px 24px" onClick=${() => fileRef.current.click()} onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)} onDrop=${(e) => { e.preventDefault(); setOver(false); api.captureDrop?.(e.dataTransfer); api.filesFromDrop(e.dataTransfer).then((fs) => { if (fs.length) startUpload(fs, kind, folder?.id); }); }}>
        <div class="ico"><${Icon} name="laptop" /></div><b class="t-heading">Drop videos or a folder here</b>
        <div class="row" style="gap:8px"><${Btn} onClick=${(e) => { e.stopPropagation(); fileRef.current.click(); }}>Choose files<//><${Btn} kind="secondary" icon="folder" id="local-choose-folder" onClick=${(e) => { e.stopPropagation(); dirRef.current.click(); }}>Choose a folder<//></div></div>
    </div>`}
  <//>`;
}

/* ---------- Delete videos (one, or several picked in the Library): asks first; when edits use some, names them and
   asks again for those. A Drive video deleted here stays out even when its Drive folder syncs. ---------- */
function DeleteVideoModal({ video, videos, onClose, onDeleted }) {
  const toast = useToast();
  const list = videos || [video], one = list.length === 1;
  const [busy, setBusy] = useState(false); const [inUse, setInUse] = useState(null); const gone = useRef(0);
  const vids = (n) => `${n} ${n === 1 ? "video" : "videos"}`;
  const finish = () => { if (!gone.current) return onClose(); toast(one ? `Deleted "${list[0].name}"` : `Deleted ${vids(gone.current)}`, { icon: "check", tone: "brand" }); onDeleted(); };
  const go_ = async () => {
    setBusy(true);
    const todo = inUse ? inUse.map((x) => x.v) : list, used = []; let failed = null;
    for (const v of todo) {
      try { await api.removeVideo(v.id, !!inUse); gone.current++; }
      catch (e) { if (e.code === "in-use" && !inUse) used.push({ v, msg: e.message }); else failed = e; }
    }
    if (failed) toast(failed.message);
    if (used.length) { setInUse(used); setBusy(false); return; }
    finish();
  };
  const drive = list.some((v) => v.source === "drive"), local = list.some((v) => v.source !== "drive" && v.source !== "upload");
  const where = drive && local ? "your Google Drive or on your computer" : drive ? "your Google Drive" : "your computer";
  const sub = inUse ? (inUse.length === 1 ? inUse[0].msg : `${inUse.length} of them are used by edits. ${inUse.slice(0, 3).map((x) => x.msg).join(" ")}${inUse.length > 3 ? ` And ${inUse.length - 3} more.` : ""}`)
    : `Rendrr's preview ${one ? "copy, transcript and analysis are" : "copies, transcripts and analysis are"} removed. ${list.every((v) => v.source === "upload") ? "" : `The raw ${one ? "file stays" : "files stay"} in ${where}.`}${drive ? ` ${one ? "It stays" : "They stay"} out of the Library, even when ${one ? "its" : "their"} Drive folder syncs.` : ""}`;
  const title = inUse ? (inUse.length === 1 && one ? "Its edits go too" : "Their edits go too") : one ? `Delete "${list[0].name}"?` : `Delete ${vids(list.length)}?`;
  return html`<${Modal} title=${title} sub=${sub} onClose=${busy ? undefined : finish}
    footer=${html`<${Btn} kind="ghost" onClick=${finish} disabled=${busy}>${inUse && gone.current ? "Keep those" : "Cancel"}<//><${Btn} id="confirm-delete-video" icon="trash" disabled=${busy} onClick=${go_}>${busy ? "Deleting…" : inUse ? (one ? "Delete the video and its edits" : `Delete ${inUse.length === 1 ? "it" : "them"} and the edits`) : one ? "Delete" : `Delete ${vids(list.length)}`}<//>`} />`;
}

/* ---------- /library ---------- */
const BUSY = ["linking", "preview", "previewing", "uploading", "processing"];
const ATTN = ["failed", "missing", "expired", "paused"];
/* ---------- Library folders ---------- */
// Name order as a person sorts it ("Part 2" before "Part 10"); the order a folder's videos go into an edit.
const nameCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const byName = (a, b) => nameCmp(a.name, b.name) || (a.date || 0) - (b.date || 0);
// Folders inside folders: the folder and every folder in it (itself first, then each subfolder in name order, depth first).
const subtreeOf = (folders, f) => [f, ...folders.filter((x) => x.parentId === f.id).sort(byName).flatMap((x) => subtreeOf(folders, x))];
const depthOf = (f) => (f.path || f.name).split(" / ").length;
// Folder tiles: a short length so the line fits (1h 09m, 39m, 45s).
const fmtShort = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${String(m).padStart(2, "0")}m` : m ? `${m}m` : `${s}s`; };
const fcount = (f) => { const n = f.total ?? f.count; const k = f.folders || 0; return `${n} ${n === 1 ? "video" : "videos"}${k ? ` · ${k} ${k === 1 ? "folder" : "folders"}` : ""}`; };
function FolderNameModal({ folder, parent, onClose, onSaved }) {
  const [name, setName] = useState(folder?.name || ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const save = async () => { setBusy(true); setErr(null); try { const f = folder ? await api.renameLibraryFolder(folder.id, name) : await api.createLibraryFolder(name, parent?.id); onSaved(f, !folder); } catch (e) { setErr(e.message); setBusy(false); } };
  return html`<${Modal} title=${folder ? "Rename folder" : parent ? "New folder in " + parent.name : "New folder"} sub=${folder ? "" : parent ? "A folder inside this one. Editing the outer folder takes the videos in its folders too." : "Keep videos of one kind together: a course, a client's interviews, one shoot. Folders can hold folders. You can edit a whole folder as one video."} onClose=${onClose}
    footer=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="folder-save" disabled=${busy || !name.trim()} onClick=${save}>${busy ? "Saving…" : folder ? "Rename" : "Make folder"}<//>`}>
    <${Field} label="Name" id="folder-name-input"><input id="folder-name-input" class="input" value=${name} maxlength="80" autofocus placeholder=${parent ? "Module 1" : "Course"} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && name.trim() && !busy) save(); }} /><//>
    ${err && html`<p role="alert" class="t-small" id="folder-error">${err}</p>`}
  <//>`;
}
function VideoNameModal({ video, onClose, onSaved }) {
  const [name, setName] = useState(video.name || ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const save = async () => { setBusy(true); setErr(null); try { await api.renameAsset(video.still ? "image" : "video", video.id, name); onSaved(name.trim()); } catch (e) { setErr(e.message); setBusy(false); } };
  return html`<${Modal} title=${video.still ? "Rename picture" : "Rename video"} onClose=${onClose}
    footer=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="video-rename-save" disabled=${busy || !name.trim()} onClick=${save}>${busy ? "Saving…" : "Rename"}<//>`}>
    <${Field} label="Name" id="video-name-input"><input id="video-name-input" class="input" value=${name} maxlength="200" autofocus onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && name.trim() && !busy) save(); }} /><//>
    ${err && html`<p role="alert" class="t-small">${err}</p>`}
  <//>`;
}
// Where videos go: every folder as a tree (a folder's folders under it, indented).
const FolderRows = ({ folders, here, disabled, onPick, skip = new Set() }) => {
  const tops = folders.filter((f) => !f.parentId || !folders.some((x) => x.id === f.parentId)).sort(byName);
  return tops.flatMap((t) => subtreeOf(folders, t)).filter((f) => !skip.has(f.id)).map((f) => html`<button key=${f.id} class=${"lfrow" + (here === f.id ? " on" : "")} data-move-to=${f.id} style=${{ paddingLeft: 12 + (depthOf(f) - 1) * 18 + "px" }} disabled=${disabled || here === f.id} onClick=${() => onPick(f)}><${Icon} name="folder" size="16" /><span class="grow">${f.name}</span><span class="t-small muted">${here === f.id ? "Here now" : fcount(f)}</span></button>`);
};
// Videos, and folders picked with them (never into themselves or a folder inside them), into one folder.
function MoveToFolderModal({ videos, folders, onClose, onMoved, into, moving = [] }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [name, setName] = useState("");
  const where = videos.length === 1 && !moving.length ? videos[0].libraryFolderId || null : undefined;
  const skip = new Set(moving.flatMap((f) => subtreeOf(folders, f).map((x) => x.id)));
  const go = async (f) => {
    if (videos.length) await api.moveVideos(videos.map((v) => v.id), f ? f.id : null);
    for (const m of moving) if ((m.parentId || null) !== (f ? f.id : null)) await api.moveLibraryFolder(m.id, f ? f.id : null);
  };
  const move = async (f) => { setBusy(true); try { await go(f); onMoved(f); } catch (e) { toast(e.message); setBusy(false); } };
  // A new folder goes where the user is (inside the open folder), like a file manager.
  const makeAndMove = async () => { setBusy(true); try { const f = await api.createLibraryFolder(name, into?.id); await go(f); onMoved(f); } catch (e) { toast(e.message); setBusy(false); } };
  const n = videos.length + moving.length;
  const title = n === 1 ? "Move " + (videos[0] || moving[0]).name : "Move " + (moving.length ? n + " items" : n + " videos");
  return html`<${Modal} title=${title} sub="Pick the folder they go in." onClose=${onClose}>
    <div class="col" id="move-list" style="gap:6px">
      <${FolderRows} folders=${folders} here=${where} disabled=${busy} onPick=${move} skip=${skip} />
      <button class=${"lfrow" + (where === null ? " on" : "")} id="move-out" disabled=${busy || where === null} onClick=${() => move(null)}><${Icon} name="library" size="16" /><span class="grow">No folder</span><span class="t-small muted">Loose in the Library</span></button>
    </div>
    <div class="row" style="gap:8px;margin-top:12px"><input id="move-new-name" class="input" placeholder=${into ? "New folder in " + into.name : "New folder name"} maxlength="80" value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && name.trim() && !busy) makeAndMove(); }} /><${Btn} id="move-new" icon="plus" disabled=${busy || !name.trim()} onClick=${makeAndMove}>Make and move<//></div>
  <//>`;
}
// A folder into another folder (never into itself or a folder inside it), or to the top of the Library.
function MoveFolderModal({ folder, folders, onClose, onMoved }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const skip = new Set(subtreeOf(folders, folder).map((f) => f.id));
  const move = async (to) => { setBusy(true); try { await api.moveLibraryFolder(folder.id, to ? to.id : null); onMoved(to); } catch (e) { toast(e.message); setBusy(false); } };
  return html`<${Modal} title=${"Move " + folder.name} sub="Pick the folder it goes in. Its videos and folders go with it." onClose=${onClose}>
    <div class="col" id="move-folder-list" style="gap:6px">
      <button class=${"lfrow" + (!folder.parentId ? " on" : "")} id="move-folder-top" disabled=${busy || !folder.parentId} onClick=${() => move(null)}><${Icon} name="library" size="16" /><span class="grow">Top of the Library</span><span class="t-small muted">${!folder.parentId ? "Here now" : ""}</span></button>
      <${FolderRows} folders=${folders} here=${folder.parentId || undefined} disabled=${busy} onPick=${move} skip=${skip} />
    </div>
  <//>`;
}

// The Library while it loads: a row of folder cards over the video cards, the same sizes as the real ones.
const LibrarySkeleton = ({ folders }) => html`<div class="col" style="gap:16px">
  ${folders && html`<div class="col" style="gap:10px"><div class="skeleton sk-line" style="width:70px" />
    <div class="lfgrid">${[0, 1, 2].map((i) => html`<div key=${i} class="skeleton" style="height:62px;border-radius:12px" />`)}</div></div>`}
  <div class="grid">${Array.from({ length: 8 }).map((_, i) => html`<div key=${i} class="vcard sk"><div class="skeleton" style="aspect-ratio:16/9" /><div class="meta"><div class="skeleton sk-line" style="width:70%" /><div class="skeleton sk-line" style="width:35%" /></div></div>`)}</div>
</div>`;
function LibraryPage({ embedded = false, only = null } = {}) {
  const { go } = useNav(); const { startUpload, openAdd } = useApp(); const toast = useToast();
  const q = useAsync(() => api.listVideos(), []);
  // Library folders: videos of one kind kept together. The open folder is remembered for this tab.
  const fq = useAsync(() => api.listLibraryFolders(), []);
  const [openF, setOpenF] = useState(() => { try { return sessionStorage.getItem("rendrr:libfolder") || null; } catch { return null; } });
  const openFolder = (id) => { setOpenF(id); setPick([]); setPickF([]); try { if (id) sessionStorage.setItem("rendrr:libfolder", id); else sessionStorage.removeItem("rendrr:libfolder"); } catch { /* private window */ } };
  const folders = fq.data || []; const cur = openF ? folders.find((f) => f.id === openF) || null : null;
  const folderIds = new Set(folders.map((f) => f.id)); const folderName = (id) => { const f = folders.find((x) => x.id === id); return f && (f.path || f.name); };
  // The folders shown as cards: those inside the open folder, or at the top.
  const childFolders = folders.filter((f) => (openF ? f.parentId === openF : !f.parentId || !folderIds.has(f.parentId))).sort(byName);
  const crumbs = []; for (let f = cur; f && crumbs.length < 10; f = folders.find((x) => x.id === f.parentId)) crumbs.unshift(f);
  const parentOf = (f) => folders.find((x) => x.id === f?.parentId) || null;
  useEffect(() => { if (openF && fq.data && !cur) openFolder(null); }, [fq.data]);
  // A folder imported from Google Drive (or one inside it) stays in step with Drive: opening it takes in the videos put
  // in the Drive folder since (at most every two minutes); "Sync now" does it at once.
  const driveTop = [...crumbs].reverse().find((f) => f.drive?.top) || null;
  const [syncing, setSyncing] = useState(false);
  const syncDrive = async (quiet) => {
    if (!driveTop || syncing) return;
    setSyncing(true);
    try {
      const r = await api.syncLibraryFolder(driveTop.id);
      if (r.added || r.folders) { toast(`${r.added} new ${r.added === 1 ? "video" : "videos"} from Google Drive${r.folders ? ` (${r.folders} new ${r.folders === 1 ? "folder" : "folders"})` : ""}.`, { icon: "drive", tone: "brand" }); reloadAll(); }
      else if (r.error) toast(r.error, { icon: "alert" });
      else if (!quiet) toast(r.skipped === "no-drive" ? "Connect Google Drive in Settings to sync this folder." : "Nothing new in the Google Drive folder.", { icon: "drive" });
      if (!r.added) fq.reload();
    } catch (e) { if (!quiet) toast(e.message); } finally { setSyncing(false); }
  };
  useEffect(() => { if (driveTop && (!driveTop.drive.syncedAt || Date.now() - driveTop.drive.syncedAt > 2 * 60_000)) syncDrive(true); }, [driveTop?.id]);
  // Resync (the folder's header): checks the folder's Google Drive folder for new videos (linking a folder filled from
  // Drive to the Drive folder its videos came from, the first time) and makes its expired previews again.
  const [resyncing, setResyncing] = useState(false);
  const resync = async () => {
    if (!cur || resyncing) return;
    setResyncing(true);
    try {
      const r = await api.resyncLibraryFolder(cur.id);
      const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      const bits = [r.added && n(r.added, "new video", "new videos"), r.folders && n(r.folders, "new folder", "new folders"), r.rebuilding && n(r.rebuilding, "preview being made again", "previews being made again")].filter(Boolean);
      toast(r.error || (r.skipped === "busy" ? "This folder is already syncing. Try again in a minute."
        : (r.linked ? "Linked to its Google Drive folder. " : "") + (bits.length ? bits.join(", ") + "." : "Up to date: nothing new in Google Drive.")), { icon: r.error ? "alert" : "drive", tone: bits.length ? "brand" : undefined });
      reloadAll();
    } catch (e) { toast(e.message); } finally { setResyncing(false); }
  };
  const [nameModal, setNameModal] = useState(null); const [moveOf, setMoveOf] = useState(null); const [delFolder, setDelFolder] = useState(null); const [folderEdit, setFolderEdit] = useState(null); const [moveFolder, setMoveFolder] = useState(null);
  const reloadAll = () => { q.reload(); fq.reload(); };
  // A video card, or another folder's card, dropped on a folder goes in it.
  const dragKinds = (e) => Array.from(e.dataTransfer?.types || []);
  const dropOnFolder = (f) => async (e) => {
    const vid = e.dataTransfer.getData("text/rendrr-video"), fid = e.dataTransfer.getData("text/rendrr-folder");
    if (!vid && !fid) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove("over");
    if (fid === f.id) return;
    try { if (vid) await api.moveVideos([vid], f.id); else await api.moveLibraryFolder(fid, f.id); toast(`Moved to ${f.name}`, { icon: "folder", tone: "brand" }); reloadAll(); } catch (er) { toast(er.message); }
  };
  // Every ready video in the open folder and its folders, as one edit: its own in name order, then each folder inside,
  // the same way (the order can still be changed before creating).
  const editFolder = () => {
    const tree = subtreeOf(folders, cur), vids = q.data || [];
    const mine = tree.flatMap((f) => vids.filter((v) => v.libraryFolderId === f.id).sort(byName));
    const use = mine.filter((v) => v.status === "ready" && v.kind !== "reference"), left = mine.filter((v) => !use.includes(v));
    if (!mine.length) return toast(`"${cur.name}" is empty${tree.length > 1 ? ", its folders too" : ""}. Add videos to it first.`);
    if (!use.length) return toast(`None of the videos in "${cur.name}" are ready to edit yet.`);
    if (use.length > 20) return toast(`"${cur.name}" has ${use.length} videos ready${tree.length > 1 ? " with its folders" : ""}. An edit starts from up to 20: edit one of its folders, or move some out.`);
    setFolderEdit({ ids: use.map((v) => v.id), name: cur.name, sub: left.length ? `Left out (not ready, or a reference): ${left.map((v) => v.name).join(", ")}` : null });
  };
  const [filter, setFilter] = useState("All"); const [search, setSearch] = useState(""); const [over, setOver] = useState(false); const [reconnect, setReconnect] = useState(null); const [remove, setRemove] = useState(null);
  // Selection: the tick on a card (or Cmd/Ctrl-click, Shift-click for a run) selects videos and folders; then a click
  // on any card adds or removes it. The bar moves or deletes them all, or makes one edit of the videos in the order
  // they were picked (the parts of one video).
  const [pick, setPick] = useState([]); const [pickF, setPickF] = useState([]); const [np, setNp] = useState(false);
  const [rename, setRename] = useState(null); const [delMany, setDelMany] = useState(null);
  const shown = useRef({ list: [], folders: [] }); const lastPick = useRef(null);
  const picking = pick.length + pickF.length > 0;
  const togglePick = (v, e) => {
    if (e?.shiftKey && lastPick.current) {
      const l = shown.current.list, a = l.findIndex((x) => x.id === lastPick.current), b = l.findIndex((x) => x.id === v.id);
      if (a >= 0 && b >= 0) { const run = l.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id); setPick((x) => [...x, ...run.filter((i) => !x.includes(i))]); lastPick.current = v.id; return; }
    }
    lastPick.current = v.id;
    setPick((x) => (x.includes(v.id) ? x.filter((i) => i !== v.id) : [...x, v.id]));
  };
  const toggleFolder = (f) => setPickF((x) => (x.includes(f.id) ? x.filter((i) => i !== f.id) : [...x, f.id]));
  const stopPicking = () => { setPick([]); setPickF([]); lastPick.current = null; };
  const pickedVideos = () => pick.map((id) => (q.data || []).find((v) => v.id === id)).filter(Boolean);
  const pickedFolders = () => pickF.map((id) => folders.find((f) => f.id === id)).filter(Boolean);
  const selectAll = () => { setPick(shown.current.list.map((v) => v.id)); setPickF(shown.current.folders.map((f) => f.id)); };
  const editPicked = () => {
    const vs = pickedVideos(), bad = vs.find((v) => v.status !== "ready" || v.kind === "reference");
    if (bad) return toast(bad.kind === "reference" ? `"${bad.name}" is a reference: a style to copy, not footage.` : `"${bad.name}" is not ready yet.`);
    setNp(true);
  };
  const deletePicked = () => { const fs = pickedFolders(); if (fs.length) setDelMany({ videos: pickedVideos(), folders: fs }); else toTrash(pickedVideos()).then(stopPicking); };
  useEffect(() => { if (!picking) return; const k = (e) => { if (e.key === "Escape" && !document.querySelector(".modal")) stopPicking(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [picking]);
  useEffect(() => { const o = (e) => { if (typeof e.detail === "string") { openFolder(e.detail || null); setSearch(""); } fq.reload(); }; window.addEventListener("rendrr:openfolder", o); return () => window.removeEventListener("rendrr:openfolder", o); }, []);
  useEffect(() => { const k = () => { q.reload(); fq.reload(); }; window.addEventListener("rendrr:library", k); return () => window.removeEventListener("rendrr:library", k); }, []);
  // Local previews are made in this tab: if it goes away mid preview, they pause until the user comes back.
  useEffect(() => { const vis = () => { if (document.hidden) { api.pauseLocalPreviews(); } q.reload(); }; document.addEventListener("visibilitychange", vis); window.addEventListener("pagehide", api.pauseLocalPreviews); return () => { document.removeEventListener("visibilitychange", vis); window.removeEventListener("pagehide", api.pauseLocalPreviews); }; }, []);
  // Poll while anything is in progress so cards move on their own.
  // While a video is being prepared, the list is asked for again every 3 s (its step and progress); thumbnails keep
  // their links (api.keepThumb), so nothing already shown is fetched again.
  useEffect(() => { const busy = q.data?.some((v) => BUSY.includes(v.status)); if (!busy) return; const t = setTimeout(q.reload, 3000); return () => clearTimeout(t); }, [q.data]);
  const onDrop = (e) => { e.preventDefault(); setOver(false); if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return; api.captureDrop?.(e.dataTransfer); api.filesFromDrop(e.dataTransfer).then((fs) => { if (fs.length) startUpload(fs, undefined, openF || undefined); }); };
  const dropProps = { onDragOver: (e) => { e.preventDefault(); if (Array.from(e.dataTransfer?.types || []).includes("Files")) setOver(true); }, onDragLeave: () => setOver(false), onDrop };
  const act = async (e, fn, msg) => { e.stopPropagation(); try { await fn(); if (msg) toast(msg); q.reload(); } catch (er) { toast(er.message); } };
  // Assets page: delete moves to the Trash (Undo, or restore it from Assets > Trash); the heart marks a favorite.
  const toTrash = async (vs) => {
    try {
      for (const v of vs) await api.trashAsset(v.still ? "image" : "video", v.id);
      const ids = new Set(vs.map((v) => v.id)); q.setData((x) => (x || []).filter((v) => !ids.has(v.id))); setPick((p) => p.filter((id) => !ids.has(id)));
      window.dispatchEvent(new Event("rendrr:assets"));
      toast(vs.length === 1 ? `"${vs[0].name}" moved to the Trash` : `${vs.length} videos moved to the Trash`, { icon: "trash", ms: 6000, action: { label: "Undo", onClick: async () => { try { for (const v of vs) await api.restoreTrashed(v.still ? "image" : "video", v.id); reloadAll(); window.dispatchEvent(new Event("rendrr:assets")); } catch (er) { toast(er.message); } } } });
    } catch (er) { toast(er.message); reloadAll(); }
  };
  const toggleFav = async (e, v) => { e.stopPropagation(); q.setData((x) => (x || []).map((y) => (y.id === v.id ? { ...y, favorite: !v.favorite } : y))); try { await api.favoriteAsset(v.still ? "image" : "video", v.id, !v.favorite); window.dispatchEvent(new Event("rendrr:assets")); } catch (er) { toast(er.message); q.reload(); } };
  const folderMore = cur && html`<${MoreMenu} id="folder-more" label="Folder actions" items=${[
    { id: "folder-rename", label: "Rename", icon: "edit", onClick: () => setNameModal({ folder: cur }) },
    { id: "folder-move", label: "Move", icon: "folder", onClick: () => setMoveFolder(cur) },
    { id: "folder-delete", label: "Delete folder", icon: "trash", danger: true, onClick: () => setDelFolder(cur) },
  ]} />`;
  const filt = (v) => filter === "All" || (filter === "Ready" && v.status === "ready") || (filter === "In progress" && BUSY.includes(v.status)) || (filter === "Needs attention" && ATTN.includes(v.status)) || (filter === "References" && v.kind === "reference");
  return html`<div class=${embedded ? "as-pane lib" : "page wide"} ...${dropProps}>
    ${embedded ? html`${cur && html`<div class="row wrap lib-crumbs" id="folder-crumbs" style="gap:6px"><button class="dlink t-small" id="folder-back" onClick=${() => openFolder(null)}>Videos</button>${crumbs.slice(0, -1).map((f) => html`<span class="t-small muted">/</span><button class="dlink t-small" data-crumb=${f.id} onClick=${() => openFolder(f.id)}>${f.name}</button>`)}<span class="t-small muted">/</span></div>`}
    <div class="ax-h as-head lib-head">
      ${cur ? html`<h2 id="folder-title"><span class="lfico lib-fico">${FOLDER_SVG}</span><span class="lib-name">${cur.name}</span><span id="folder-meta">${fcount(cur)}${(cur.totalSeconds ?? cur.seconds) ? " · " + fmtLen(cur.totalSeconds ?? cur.seconds) : ""}</span></h2>`
        : openF && fq.status === "loading" ? html`<div class="skeleton sk-pill" style="width:220px;height:34px;margin-right:auto" />`
        : html`<h2 id="assets-title">Videos <span id="assets-sub">${q.data ? `${(q.data || []).filter((v) => !v.still).length}${childFolders.length ? ` · ${childFolders.length} ${childFolders.length === 1 ? "folder" : "folders"}` : ""}` : ""}</span></h2>`}
      <div class="ax-tools">
        <label class="fsearch2"><${Icon} name="search" size="16" /><input placeholder="Search videos" value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Find footage" /></label>
        ${cur && html`<button class="btn sm b-quiet lt" type="button" id="folder-resync" disabled=${resyncing} title="Check its Google Drive folder for new videos, and make expired previews again" onClick=${resync}><span class=${"lt-ic" + (resyncing ? " lt-spin" : "")}><${Icon} name="refresh" size="15" /></span>${resyncing ? "Resyncing…" : "Resync"}</button>`}
        <button class="btn sm b-quiet lt" type="button" id="new-folder" onClick=${() => setNameModal({ parent: cur })}><${Icon} name="folder" size="15" />New folder</button>
        ${cur ? html`<button class="btn sm b-quiet lt" type="button" id="folder-add" onClick=${() => openAdd("footage", cur)}><${Icon} name="plus" size="15" />Add videos</button>${folderMore}`
          : html`<${Btn} size="sm" icon="plus" id="lib-add" onClick=${() => openAdd()}>Add videos<//>`}
      </div>
    </div>
    ${cur ? null
      : html`<p class="ax-sub">Your footage. Open a folder to edit it as one video, or drag videos onto a folder to file them.</p>`}
    ` : html`<div class="page-head"><div>${cur ? html`<div class="row wrap" id="folder-crumbs" style="gap:6px"><button class="dlink t-small" id="folder-back" onClick=${() => openFolder(null)}>${embedded ? "Videos" : "Library"}</button>${crumbs.slice(0, -1).map((f) => html`<span class="t-small muted">/</span><button class="dlink t-small" data-crumb=${f.id} onClick=${() => openFolder(f.id)}>${f.name}</button>`)}<span class="t-small muted">/</span></div><h1 class="t-title row" style="gap:10px" id="folder-title"><span class="lfico" style="width:44px;height:44px"><${Icon} name="folder" size="24" /></span>${cur.name}</h1><p class="muted" id="folder-meta">${fcount(cur)} · ${fmtLen(cur.totalSeconds ?? cur.seconds)}</p>${driveTop && html`<p class="t-small muted row wrap" id="folder-drive" style="gap:8px;margin-top:4px"><${Icon} name="drive" size="14" /><span>Synced with Google Drive</span><button class="dlink t-small" id="folder-sync" disabled=${syncing} onClick=${() => syncDrive(false)}>${syncing ? "Syncing…" : "Sync now"}</button></p>`}` : openF && fq.status === "loading" ? html`<div class="skeleton sk-pill" style="width:220px;height:34px" />` : html`<h1 class="t-title">${embedded ? "Videos" : "Library"}</h1>`}</div>
      <div class="row"><div class="search" style="width:240px"><${Icon} name="search" /><input class="input sm" placeholder="Find footage" value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Find footage" /></div>
      ${cur && html`<${Btn} kind="ghost" size="sm" icon="refresh" id="folder-resync" disabled=${resyncing} onClick=${resync}>${resyncing ? "Resyncing…" : "Resync"}<//>`}
      <${Btn} kind="ghost" size="sm" icon="folder" id="new-folder" onClick=${() => setNameModal({ parent: cur })}>New folder<//>
      ${cur && html`<${Btn} kind="ghost" size="sm" icon="plus" id="folder-add" onClick=${() => openAdd("footage", cur)}>Add videos<//>${folderMore}`}</div></div>`}
    ${picking && html`<div class="bulk pickbar selbar" id="pick-bar" role="region" aria-label="Selected items">
      <button class="selx" type="button" id="pick-clear" aria-label="Clear selection" title="Clear (Esc)" onClick=${stopPicking}><${Icon} name="x" size="16" /></button>
      <b id="pick-count" class="t-small">${[pickF.length && `${pickF.length} ${pickF.length === 1 ? "folder" : "folders"}`, pick.length && `${pick.length} ${pick.length === 1 ? "video" : "videos"}`].filter(Boolean).join(", ")} selected</b>
      ${pick.length > 0 && html`<span class="t-small muted selsum">${fmtLen(pickedVideos().reduce((a, v) => a + (v.seconds || 0), 0))}</span>`}
      <button class="dlink t-small" type="button" id="pick-all" onClick=${selectAll}>Select all</button>
      <span class="grow" />
      <button class="btn sm b-quiet lt" type="button" id="pick-move" onClick=${() => setMoveOf({ videos: pickedVideos(), folders: pickedFolders() })}><${Icon} name="folder" size="15" />Move</button>
      <button class="btn sm b-quiet lt" type="button" id="pick-delete" onClick=${deletePicked}><${Icon} name="trash" size="15" />Delete</button>
      ${pick.length > 0 && !pickF.length && html`<button class="btn sm primary lt" type="button" id="pick-make" title="The videos play in the order you picked them" onClick=${editPicked}><${Icon} name="scissors" size="15" />${pick.length > 1 ? "Make one edit" : "Make an edit"}</button>`}
    </div>`}
    <${Async} q=${fq.status === "loading" && q.status !== "error" ? { ...q, status: "loading" } : q} skeleton=${html`<${LibrarySkeleton} folders=${!!fq.data && childFolders.length > 0} />`} whenEmpty=${html`<div class=${"drop" + (over ? " over" : "")} id="drop" onClick=${openAdd}><div class="ico"><${Icon} name="plus" /></div><h2 class="t-heading">Add your first footage</h2><p class="muted">From Google Drive or your computer.</p><div class="row"><${Btn} onClick=${(e) => { e.stopPropagation(); openAdd(); }}>Add footage<//></div></div>`}>
      ${(videos) => {
        // In a folder: its videos in name order. At the top: the videos in no folder (a search looks in every folder).
        const here = (v) => (openF ? v.libraryFolderId === openF : !!search || !v.libraryFolderId || !folderIds.has(v.libraryFolderId));
        const list = videos.filter((v) => (only !== "videos" || !v.still) && here(v) && filt(v) && v.name.toLowerCase().includes(search.toLowerCase()));
        if (openF) list.sort(byName);
        shown.current = { list, folders: search ? [] : childFolders };
        return html`<div class="col" style="gap:16px">
          ${!search && childFolders.length > 0 && html`<div class="col" id="lib-folders" style="gap:10px">
              <b class=${embedded ? "ax-lbl" : "t-label"}>Folders</b>
              ${childFolders.length > 0 && html`<div class="lfgrid">${childFolders.map((f) => { const on = pickF.includes(f.id); return html`<button key=${f.id} class=${"lfcard" + (on ? " picked" : "") + (picking ? " picking" : "")} data-folder=${f.id} draggable=${!picking} aria-pressed=${picking ? on : undefined} onClick=${(e) => (picking || e.metaKey || e.ctrlKey ? toggleFolder(f) : openFolder(f.id))} aria-label=${"Open folder " + f.name}
                  onDragStart=${(e) => { e.dataTransfer.setData("text/rendrr-folder", f.id); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver=${(e) => { const k = dragKinds(e); if (k.includes("text/rendrr-video") || k.includes("text/rendrr-folder")) { e.preventDefault(); e.currentTarget.classList.add("over"); } }} onDragLeave=${(e) => e.currentTarget.classList.remove("over")} onDrop=${dropOnFolder(f)}>
                <span role="checkbox" tabindex="0" class=${"selchk lfchk" + (on ? " on" : "")} data-select-folder=${f.id} aria-checked=${on} aria-label=${"Select " + f.name} onClick=${(e) => { e.stopPropagation(); toggleFolder(f); }} onKeyDown=${(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); toggleFolder(f); } }}>${on && html`<${Icon} name="check" size="12" />`}</span><span class="lfico">${FOLDER_SVG}${folderSources(f).slice(0, 1).map((x) => html`<span class="lfsrc" data-src=${x.key} title=${SRC_NAME[x.key]}>${srcMark(x.key, 12)}</span>`)}</span><span class="col" style="gap:2px;min-width:0"><b class="t-label lfname" title=${f.name}>${f.name}</b><span class="lfmeta muted" title=${fcount(f) + ((f.totalSeconds ?? f.seconds) ? " · " + fmtLen(f.totalSeconds ?? f.seconds) : "") + (folderSources(f).length ? " · " + folderSources(f).map((x) => SRC_NAME[x.key]).join(", ") : "")}>${fcount(f)}${(f.totalSeconds ?? f.seconds) ? " · " + fmtShort(f.totalSeconds ?? f.seconds) : ""}</span>${folderSources(f).length > 0 && html`<span class="lfsrcs" data-sources=${folderSources(f).map((x) => x.key).join(",")}>${folderSources(f).slice(0, 3).map((x) => html`<span class="lfs">${srcMark(x.key, 11)}${SRC_NAME[x.key]}</span>`)}${folderSources(f).length > 3 ? html`<span class="lfs">+${folderSources(f).length - 3}</span>` : null}</span>`}</span>${!picking && html`<span class="lfmore" onClick=${(e) => e.stopPropagation()}><${MoreMenu} id=${"folder-more-" + f.id} size="xs" label=${"Actions for " + f.name} items=${[
                  { id: "fm-rename", label: "Rename", icon: "edit", onClick: () => setNameModal({ folder: f }) },
                  { id: "fm-move", label: "Move", icon: "folder", onClick: () => setMoveFolder(f) },
                  { id: "fm-select", label: "Select", icon: "check", onClick: () => toggleFolder(f) },
                  { id: "fm-delete", label: "Delete folder", icon: "trash", danger: true, onClick: () => setDelFolder(f) },
                ]} /></span>`}</button>`; })}</div>`}
            </div>`}
          ${over && html`<div class="drop over"><div class="ico"><${Icon} name="laptop" /></div><h2 class="t-heading">Drop to add from your computer</h2><p class="muted t-small">Videos, or a whole folder${cur ? ` (it goes inside ${cur.name})` : ""}.</p></div>`}
          ${list.length === 0 && cur && filter === "All" && !search ? (childFolders.length ? html`<p class="t-small muted" id="folder-no-videos">No videos here yet.</p>` : html`<${EmptyState} icon="folder" title="This folder is empty" action=${html`<${Btn} size="sm" icon="plus" id="folder-empty-add" onClick=${() => openAdd("footage", cur)}>Add videos<//>`} />`)
            : list.length === 0 ? (filter === "References" && !search ? html`<${EmptyState} icon="spark" title="No references yet" text="A video whose style your AI copies." action=${html`<${Btn} size="sm" icon="plus" id="add-reference" onClick=${() => openAdd("reference")}>Add a reference<//>`} />`
            : html`<${EmptyState} icon="search" title="No footage matches" action=${html`<${Btn} kind="secondary" size="sm" onClick=${() => { setFilter("All"); setSearch(""); }}>Clear filters<//>`} />`) : html`<div class="grid">
            ${list.map((v) => { const n = pick.indexOf(v.id), on = n >= 0;
              const fix = v.status === "failed" ? { icon: "refresh", label: "Try again", run: (e) => act(e, () => api.retryVideo(v.id), "Trying again") }
                : v.status === "paused" ? { icon: "play", label: "Resume", run: (e) => act(e, () => api.resumeLocalPreview(v.id), "Resumed") }
                : v.status === "missing" ? { icon: "drive", label: "Reconnect file", run: (e) => { e.stopPropagation(); setReconnect(v); } }
                : v.status === "expired" ? { icon: "refresh", label: "Make the preview again", run: (e) => act(e, () => api.rebuildPreview(v.id), "Making the preview again") } : null;
              const items = [
                fix && { id: "vm-fix", label: fix.label, icon: fix.icon, onClick: () => fix.run({ stopPropagation() {} }) },
                { id: "vm-rename", label: "Rename", icon: "edit", onClick: () => setRename(v) },
                { id: "vm-move", label: "Move to folder", icon: "folder", onClick: () => setMoveOf({ videos: [v], folders: [] }) },
                { id: "vm-select", label: "Select", icon: "check", onClick: () => togglePick(v) },
                { id: "vm-delete", label: "Move to Trash", icon: "trash", danger: true, onClick: () => toTrash([v]) },
              ];
              return html`<button key=${v.id} class=${"vcard" + (v.status !== "ready" ? " busy" : "") + (picking ? " picking" : "") + (on ? " picked" : "")} data-id=${v.id} draggable=${!picking} onDragStart=${(e) => { e.dataTransfer.setData("text/rendrr-video", v.id); e.dataTransfer.effectAllowed = "move"; }} data-status=${v.status} aria-pressed=${picking ? on : undefined} onClick=${(e) => (picking || e.metaKey || e.ctrlKey || e.shiftKey ? togglePick(v, e) : v.status === "ready" && go("/library/" + v.id))} aria-label=${v.name}>
              <div class="thumb"><${Thumb} src=${v.thumb} art=${v.art} />
                <span role="checkbox" tabindex="0" class=${"selchk" + (on ? " on" : "")} data-select=${v.id} aria-checked=${on} aria-label=${"Select " + v.name} onClick=${(e) => { e.stopPropagation(); togglePick(v, e); }} onKeyDown=${(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); togglePick(v, e); } }}>${on ? (pick.length > 1 ? n + 1 : html`<${Icon} name="check" size="12" />`) : ""}</span>
                ${!picking && html`<span role="button" tabindex="0" class=${"as-act vfav" + (v.favorite ? " on" : "")} data-fav=${v.id} aria-pressed=${!!v.favorite} aria-label=${v.favorite ? "Remove " + v.name + " from favorites" : "Add " + v.name + " to favorites"} title=${v.favorite ? "Favorite" : "Add to favorites"} onClick=${(e) => toggleFav(e, v)} onKeyDown=${(e) => (e.key === "Enter" || e.key === " ") && toggleFav(e, v)}><${FavHeart} on=${!!v.favorite} size=${14} /></span>`}<div class="len"><${Chip} tone="neutral" size="sm" style="background:rgba(0,0,0,.5);color:#fff">${fmtLen(v.seconds)}<//></div>${!openF && videoSource(v) && SRC_NAME[videoSource(v)] && html`<span class="vsrc" data-src=${videoSource(v)} title=${"From " + SRC_NAME[videoSource(v)]}>${srcMark(videoSource(v), 11)}${SRC_NAME[videoSource(v)]}</span>`}
                ${BUSY.includes(v.status) && html`<div class="veil"><span class="dot brand pulse" /><b class="t-small">${v.stepName}${v.progress != null && (v.status === "previewing" || v.status === "uploading") ? " " + v.progress + "%" : ""}</b>${(v.status === "previewing" || v.status === "uploading") && html`<div class="bar"><i style=${{ width: v.progress + "%" }} /></div>`}</div>`}
                ${v.status === "paused" && html`<div class="veil"><${Icon} name="clock" size="22" /><b class="t-small">Paused</b><span class="t-small vsub">Open this tab to continue</span></div>`}
                ${v.status === "failed" && html`<div class="veil"><${Icon} name="alert" size="22" /><b class="t-small">Couldn't prepare this video</b></div>`}
                ${v.status === "missing" && html`<div class="veil"><${Icon} name="drive" size="22" /><b class="t-small">Source missing</b><span class="t-small vsub">Moved or deleted in Drive</span></div>`}
                ${v.status === "expired" && html`<div class="veil"><${Icon} name="clock" size="22" /><b class="t-small">Preview expired</b><span class="t-small vsub">30 days passed</span></div>`}
              </div>
              <div class="meta vmeta">
                <div class="vline"><b class="t-label vname" title=${v.name}>${v.name}</b>
                  ${fix && !picking && html`<button type="button" class="vfix" data-fix=${v.id} data-reconnect=${v.status === "missing" ? v.id : undefined} data-rebuild=${v.status === "expired" ? v.id : undefined} data-resume=${v.status === "paused" ? v.id : undefined} aria-label=${fix.label} title=${fix.label} onClick=${fix.run}><${Icon} name=${fix.icon} size="15" /></button>`}
                  ${!picking && html`<span class="vmore" onClick=${(e) => e.stopPropagation()}><${MoreMenu} id=${"video-more-" + v.id} size="xs" label=${"Actions for " + v.name} items=${items} /></span>`}</div>
                <div class="vline sub">${v.kind === "reference" && html`<span class="tag accent" data-ref=${v.id}>Reference</span>`}<span class="t-small muted vwhen">${fmtAgo(v.date)}${v.size ? " · " + v.size : ""}</span></div>
              </div>
            </button>`; })}
          </div>`}
        </div>`;
      }}
    <//>
    ${remove && html`<${DeleteVideoModal} videos=${remove} onClose=${() => setRemove(null)} onDeleted=${() => { const many = remove.length > 1; setRemove(null); if (many) stopPicking(); else setPick((p) => p.filter((id) => id !== remove[0].id)); reloadAll(); }} />`}
    ${nameModal && html`<${FolderNameModal} folder=${nameModal.folder} parent=${nameModal.parent} onClose=${() => setNameModal(null)} onSaved=${(f, made) => { setNameModal(null); toast(made ? `Folder "${f.name}" made` : "Renamed", { icon: "folder", tone: "brand" }); fq.reload(); if (made && nameModal.then) nameModal.then(f); }} />`}
    ${moveOf && html`<${MoveToFolderModal} videos=${moveOf.videos} moving=${moveOf.folders} folders=${folders} into=${cur} onClose=${() => setMoveOf(null)} onMoved=${(f) => { setMoveOf(null); stopPicking(); toast(f ? `Moved to ${f.name}` : "Moved to the top", { icon: "folder", tone: "brand" }); reloadAll(); }} />`}
    ${rename && html`<${VideoNameModal} video=${rename} onClose=${() => setRename(null)} onSaved=${(name) => { const id = rename.id; setRename(null); q.setData((x) => (x || []).map((y) => (y.id === id ? { ...y, name } : y))); toast("Renamed", { icon: "edit", tone: "brand" }); }} />`}
    ${delMany && html`<${Modal} title=${`Delete ${[delMany.folders.length && `${delMany.folders.length} ${delMany.folders.length === 1 ? "folder" : "folders"}`, delMany.videos.length && `${delMany.videos.length} ${delMany.videos.length === 1 ? "video" : "videos"}`].filter(Boolean).join(" and ")}?`} sub=${`${delMany.videos.length ? "The videos go to the Trash (you can restore them). " : ""}The folders go; what is inside them moves up a level, nothing in them is deleted.`} onClose=${() => setDelMany(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setDelMany(null)}>Cancel<//><${Btn} id="pick-delete-ok" onClick=${async () => { const d = delMany; setDelMany(null); try { for (const f of d.folders) await api.deleteLibraryFolder(f.id); if (d.videos.length) await toTrash(d.videos); else toast(d.folders.length === 1 ? "Folder deleted" : `${d.folders.length} folders deleted`, { icon: "folder" }); } catch (e) { toast(e.message); } stopPicking(); reloadAll(); }}>Delete<//>`} />`}
    ${delFolder && html`<${Modal} title=${"Delete " + delFolder.name + "?"} sub=${`The folder goes. Its videos${delFolder.folders ? " and folders" : ""} move up into ${parentOf(delFolder) ? `"${parentOf(delFolder).name}"` : "the Library"}; nothing is deleted.`} onClose=${() => setDelFolder(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setDelFolder(null)}>Cancel<//><${Btn} id="folder-delete-ok" onClick=${async () => { const up = parentOf(delFolder); try { await api.deleteLibraryFolder(delFolder.id); toast(`Folder deleted. What was in it is in ${up ? up.name : "the Library"}.`, { icon: "folder" }); setDelFolder(null); openFolder(up ? up.id : null); reloadAll(); } catch (e) { toast(e.message); } }}>Delete folder<//>`} />`}
    ${moveFolder && html`<${MoveFolderModal} folder=${moveFolder} folders=${folders} onClose=${() => setMoveFolder(null)} onMoved=${(to) => { setMoveFolder(null); toast(to ? `Moved into ${to.name}` : "Moved to the top of the Library", { icon: "folder", tone: "brand" }); fq.reload(); }} />`}
    ${folderEdit && html`<${NewProjectModal} videoIds=${folderEdit.ids} defaultName=${folderEdit.name} title=${"Edit " + folderEdit.name} sub=${folderEdit.sub} onClose=${() => setFolderEdit(null)} onCreated=${(p) => { setFolderEdit(null); toast("Edit created from the folder. Opening the editor.", { icon: "check", tone: "brand" }); go("/editor/" + p.id); }} />`}
    ${np && html`<${NewProjectModal} videoIds=${pick} title=${pick.length > 1 ? "One edit from " + pick.length + " videos" : "New edit"} onClose=${() => setNp(false)} onCreated=${(p) => { setNp(false); stopPicking(); toast("Edit created. Opening the editor.", { icon: "check", tone: "brand" }); go("/editor/" + p.id); }} />`}
    ${reconnect && html`<${Modal} title="Reconnect file" sub=${"Pick '" + reconnect.name + "' again in your Drive. The raw file was moved or deleted."} onClose=${() => setReconnect(null)} wide><${DrivePicker} single addLabel="Reconnect" onAdd=${async (ids) => { try { await api.reconnectDriveFile(reconnect.id, ids[0]); toast("Reconnected. Linking again.", { icon: "drive", tone: "brand" }); setReconnect(null); q.reload(); } catch (e) { toast(e.message); } }} /><//>`}
  </div>`;
}


/* ---------- /library/:id (footage) ---------- */
function FootagePage({ id }) {
  const { go } = useNav(); const toast = useToast();
  const q = useAsync(() => api.getVideo(id), [id]);
  const v = q.data; const dur = v ? Math.max(0.1, v.seconds) : 60;
  // The breakdown is made right after the footage is ready: look again (quietly, for up to 5 minutes) until it is there.
  const polls = useRef(0);
  useEffect(() => { if (!v || (v.breakdown && v.status === "ready") || ["failed", "missing", "expired"].includes(v.status) || polls.current > 75) return; const t = setTimeout(() => { polls.current++; api.getVideo(id).then((x) => q.setData(x)).catch(() => {}); }, 4000); return () => clearTimeout(t); }, [v]);
  const pb = usePlayback(dur);
  const [busy, setBusy] = useState(false); const [remove, setRemove] = useState(false);
  const start = async () => { setBusy(true); try { const p = await api.createProject({ videoId: id }); toast("Project created", { icon: "check", tone: "brand" }); go("/editor/" + p.id); } catch (e) { toast(e.message); setBusy(false); } };
  const refresh = () => api.getVideo(id).then((x) => q.setData(x)).catch(() => {});
  const flipKind = async (v) => { const isRef = v.kind === "reference"; try { await api.updateVideo(v.id, { kind: isRef ? "footage" : "reference" }); toast(isRef ? "Now footage you can edit" : "Marked as a reference", { icon: "check", tone: "brand" }); refresh(); } catch (e) { toast(e.message); } };
  const fixVideo = async (fn, msg) => { try { await fn(); toast(msg); polls.current = 0; refresh(); } catch (e) { toast(e.message); } };
  const current = v?.transcript.flatMap((l) => l.words).filter((w) => w.t <= pb.time).pop();
  const line = v?.transcript.find((l) => l.words.includes(current));
  // Loom-style: drag over words, then start an edit with those words already removed.
  const words = v ? v.transcript.flatMap((l) => l.words) : [];
  const [wsel, setWsel] = useState(null); const dragRef = useRef(null);
  const onWordDown = (i) => (e) => { e.preventDefault(); dragRef.current = { a: i, moved: false }; setWsel({ a: i, b: i }); };
  const onWordEnter = (i) => () => { if (dragRef.current) { dragRef.current.moved = dragRef.current.moved || i !== dragRef.current.a; setWsel({ a: dragRef.current.a, b: i }); } };
  useEffect(() => { const up = () => { if (!dragRef.current) return; const d = dragRef.current; dragRef.current = null; if (!d.moved) { pb.seek(words[d.a].t); setWsel(null); } }; window.addEventListener("pointerup", up); return () => window.removeEventListener("pointerup", up); }, [words]);
  const selIds = wsel ? words.slice(Math.min(wsel.a, wsel.b), Math.max(wsel.a, wsel.b) + 1).map((w) => w.id) : [];
  const inWsel = (i) => wsel && i >= Math.min(wsel.a, wsel.b) && i <= Math.max(wsel.a, wsel.b);
  const startWithout = async () => { setBusy(true); try { const p = await api.createProject({ videoId: id, cut: selIds }); toast(selIds.length + " words removed. Opening the editor.", { icon: "scissors", tone: "brand" }); go("/editor/" + p.id); } catch (e) { toast(e.message); setBusy(false); } };
  return html`<div class="page">
    <div class="row"><${Btn} kind="quiet" size="sm" icon="back" onClick=${() => go("/assets/videos")}>Videos<//></div>
    <${Async} q=${q} errorBack=${{ label: "Library", onClick: () => go("/library") }} skeleton=${html`<div class="col" style="gap:16px"><div class="page-head" style="padding-top:0"><div class="col" style="gap:8px"><div class="skeleton sk-pill" style="width:260px;height:32px" /><div class="skeleton sk-line" style="width:120px" /></div></div><div class="two" style="grid-template-columns:1.4fr 1fr;align-items:start"><div class="skeleton" style="aspect-ratio:16/9;border-radius:20px" /><div class="skeleton" style="height:420px;border-radius:20px" /></div></div>`}>${(v) => html`
      <div class="page-head" style="padding-top:0"><div><h1 class="t-title">${v.name}</h1><p class="muted row" style="gap:8px;flex-wrap:wrap">${v.kind === "reference" && html`<span class="tag accent">Reference</span>`}${fmtLen(v.seconds)} · ${v.size}</p></div>
        <div class="row" style="gap:8px"><${MoreMenu} id="video-more" label="More" items=${[
          { id: "flip-kind", label: v.kind === "reference" ? "Use as footage" : "Mark as reference", icon: "spark", onClick: () => flipKind(v) },
          v.source === "drive" && { id: "open-drive", label: "Open in Drive", icon: "drive", onClick: () => (v.driveFile?.webViewLink ? window.open(v.driveFile.webViewLink, "_blank", "noopener") : toast("We could not find this file in Google Drive.", { icon: "drive" })) },
          { id: "delete-video", label: "Move to Trash", icon: "trash", danger: true, onClick: async () => { try { await api.trashAsset(v.still ? "image" : "video", v.id); toast(`"${v.name}" moved to the Trash`, { icon: "trash", ms: 6000, action: { label: "Undo", onClick: () => api.restoreTrashed(v.still ? "image" : "video", v.id).then(() => go("/library/" + v.id)).catch((e) => toast(e.message)) } }); go("/assets/videos"); } catch (e) { toast(e.message); } } },
        ]} /><${Btn} id="start-edit" icon="spark" disabled=${busy || v.status !== "ready"} onClick=${start}>${busy ? "Creating…" : "Start an edit"}<//></div>
        ${remove && html`<${DeleteVideoModal} video=${v} onClose=${() => setRemove(false)} onDeleted=${() => go("/library")} />`}</div>
      ${BUSY.includes(v.status) || v.status === "paused" ? html`<div class="card flat row" id="video-state"><span class="dot brand pulse" />Getting it ready: ${v.stepName || v.status}</div>`
        : v.status === "failed" ? html`<div class="card flat row between" id="video-state" style="gap:12px;flex-wrap:wrap"><span class="row" style="gap:8px"><${Icon} name="alert" size="16" />${v.error || "Making the preview failed."}</span><${Btn} size="sm" icon="refresh" id="video-retry" onClick=${() => fixVideo(() => api.retryVideo(v.id), "Trying again")}>Try again<//></div>`
        : v.status === "missing" ? html`<div class="card flat row between" id="video-state" style="gap:12px;flex-wrap:wrap"><span class="row" style="gap:8px"><${Icon} name="drive" size="16" />The raw file was moved or deleted in Drive.</span><${Btn} size="sm" kind="secondary" onClick=${() => go("/library")}>Reconnect it in the Library<//></div>`
        : v.status === "expired" ? html`<div class="card flat row between" id="video-state" style="gap:12px;flex-wrap:wrap"><span class="row" style="gap:8px"><${Icon} name="clock" size="16" />The preview was deleted after 30 days.</span><${Btn} size="sm" icon="refresh" id="video-rebuild" onClick=${() => fixVideo(() => api.rebuildPreview(v.id), "Rebuilding the preview")}>Rebuild preview<//></div>` : null}
      <p class="t-small muted row" id="storage-box" style="gap:6px"><${Icon} name=${(SOURCE[v.source] || SOURCE.local)[0]} size="14" />${v.source === "drive" ? "Raw file in Google Drive" : v.source === "upload" ? "Kept by Rendrr" : "Raw file on this computer"}${v.previewDays != null ? ` · preview deletes in ${v.previewDays} days` : ""}</p>
      <div class="two" style="grid-template-columns: 1.4fr 1fr; align-items:start">
        <div class="col" style="gap:16px">
          <${Player} pb=${pb} duration=${dur} src=${v.proxyUrl || undefined} aspect=${v.orientation === "Portrait" ? "9:16" : v.orientation === "Square" ? "1:1" : "16:9"} caption=${line ? line.words.map((w) => w.text).join(" ") : null} captionLook="clean" />
          <div><div class="row between" style="padding:0 4px 10px"><b class="t-label">Key frames</b></div><div class="frames">${v.keyFrames.map((f) => html`<div key=${f.t} class="thumb" role="button" tabindex="0" aria-label=${"Jump to " + fmtTime(f.t)} onClick=${() => pb.seek(f.t)}><${Thumb} src=${f.url} art=${f.art} /><div class="len"><${Chip} tone="neutral" size="sm" style="background:rgba(0,0,0,.5);color:#fff">${fmtTime(f.t)}<//></div></div>`)}</div></div>
        </div>
        <div class="panel" style="max-height:calc(100vh - 200px)"><div class="ph"><b class="t-heading">Transcript</b></div>
          <div class="pb words" id="footage-words" title="Click a word to jump; drag over words to cut them">${v.transcript.map((l) => html`<p key=${l.id}>${l.gapBefore ? html`<span class="gap" title="Silence">${l.gapBefore}s silence</span>` : null}<span class="ts">${fmtTime(l.start)}</span>${l.words.map((w) => { const i = words.indexOf(w); return html`<span key=${w.id} data-w=${w.id} class=${"w" + (w.filler ? " filler" : "") + (w === current ? " now" : "") + (inWsel(i) ? " sel" : "")} onPointerDown=${onWordDown(i)} onPointerEnter=${onWordEnter(i)}>${w.text}</span>${" "}`; })}</p>`)}
            ${selIds.length > 0 && html`<div class="selpop" id="footage-selpop"><span class="t-small">${selIds.length} ${selIds.length === 1 ? "word" : "words"} selected</span><${Btn} size="xs" icon="scissors" id="start-without" disabled=${busy} onClick=${startWithout}>Remove and start an edit<//><${Btn} kind="quiet" size="xs" icon="x" aria-label="Clear selection" onClick=${() => setWsel(null)} /></div>`}
          </div></div>
      </div>`}<//>
  </div>`;
}

/* ---------- /projects ---------- */
/* A reference for an edit: a style or a reference video (or the gallery recipe it already has). The AI reads it;
   nothing from it is applied. */
function ReferencePicker({ id, value, onChange, disabled }) {
  const sq = useAsync(() => api.listStyles(), []); const vq = useAsync(() => api.listVideos(), []);
  const styles = sq.data || []; const refs = (vq.data || []).filter((v) => v.kind === "reference");
  const key = value ? value.kind + ":" + value.id : "";
  const known = !value || (value.kind === "style" ? styles.some((s) => s.id === value.id) : value.kind === "video" && refs.some((v) => v.id === value.id));
  const pick = (k) => {
    if (!k) return onChange(null);
    const [kind, rid] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)];
    if (kind === "style") { const s = styles.find((x) => x.id === rid); return onChange({ kind, id: rid, name: s?.name || rid }); }
    if (kind === "video") { const v = refs.find((x) => x.id === rid); return onChange({ kind, id: rid, name: v?.name || rid }); }
    onChange(value);
  };
  return html`<select id=${id} class="input" value=${key} disabled=${disabled} onChange=${(e) => pick(e.target.value)}>
    <option value="">None: raw footage only</option>
    ${!known && html`<option value=${key}>${value.kind === "recipe" ? "Gallery video" : "Reference"}: ${value.name}</option>`}
    ${styles.length > 0 && html`<optgroup label="Styles">${styles.map((s) => html`<option key=${s.id} value=${"style:" + s.id}>${s.name}</option>`)}</optgroup>`}
    ${refs.length > 0 && html`<optgroup label="Reference videos">${refs.map((v) => html`<option key=${v.id} value=${"video:" + v.id}>${v.name}</option>`)}</optgroup>`}
  </select>`;
}

/* ---------- Footage for a new edit: one video, or several in order (a video filmed in parts) ---------- */
function VideoOrderPicker({ videos, value, onChange, id = "np-videos" }) {
  const byId = (vid) => videos.find((v) => v.id === vid);
  const toggle = (vid) => onChange(value.includes(vid) ? value.filter((x) => x !== vid) : [...value, vid]);
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= value.length) return; const n = [...value]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
  const total = value.reduce((a, vid) => a + (byId(vid)?.seconds || 0), 0);
  return html`<div class="col" style="gap:8px">
    <div class="plist" id=${id}>${videos.length === 0 ? html`<p class="t-small muted" style="padding:8px 10px">No footage yet.</p>`
      : videos.map((v) => { const n = value.indexOf(v.id); return html`<label key=${v.id} class=${"prow" + (n >= 0 ? " on" : "")} data-video=${v.id}><input type="checkbox" checked=${n >= 0} onChange=${() => toggle(v.id)} /><span class=${"vnum" + (n >= 0 ? " on" : "")} aria-hidden="true">${n >= 0 ? n + 1 : ""}</span><span class="grow vname">${v.name}</span><span class="t-small muted">${v.status && v.status !== "ready" ? "Preparing…" : fmtLen(v.seconds || 0)}</span></label>`; })}</div>
    ${value.length > 1 && html`<div class="vorder" id=${id + "-order"}>
      <div class="row between"><span class="t-label">Order in the edit</span><span class="t-small muted">${value.length} videos · ${fmtLen(total)}</span></div>
      ${value.map((vid, i) => html`<div key=${vid} class="vorow" data-order=${vid}><span class="vnum on">${i + 1}</span><span class="grow vname">${byId(vid)?.name || vid}</span>
        <${Btn} kind="quiet" size="xs" icon="down" className="up" aria-label=${"Move " + (byId(vid)?.name || "") + " up"} disabled=${i === 0} onClick=${() => move(i, -1)} />
        <${Btn} kind="quiet" size="xs" icon="down" aria-label=${"Move " + (byId(vid)?.name || "") + " down"} disabled=${i === value.length - 1} onClick=${() => move(i, 1)} />
        <${Btn} kind="quiet" size="xs" icon="x" aria-label=${"Leave out " + (byId(vid)?.name || "")} onClick=${() => toggle(vid)} /></div>`)}
      <p class="t-small muted">They play one after another, each whole. Your AI cuts and joins them.</p></div>`}
  </div>`;
}

function NewProjectModal({ onClose, onCreated, styleId, folderId, videoIds: initialIds = [], defaultName = "", title = "New edit", sub, reference: initialRef = null }) {
  const toast = useToast();
  const vq = useAsync(() => api.listVideos(), []); const fq = useAsync(() => api.listFoldersLite(), []);
  const [videoIds, setVideoIds] = useState(initialIds); const [reference, setReference] = useState(initialRef || (styleId ? { kind: "style", id: styleId, name: "" } : null)); const [name, setName] = useState(defaultName); const [folder, setFolder] = useState(folderId || ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  // New footage added from this window (Drive or this computer): picked at once, used once it is prepared.
  const [adding, setAdding] = useState(""); const [added, setAdded] = useState([]); const [wait, setWait] = useState(null); const fileRef = useRef();
  const alive = useRef(true); useEffect(() => () => { alive.current = false; }, []);
  const ready = (vq.data || []).filter((v) => v.status === "ready" && v.kind !== "reference");
  const shown = [...ready, ...added.filter((x) => !ready.some((v) => v.id === x.id))];
  const picked = (vs) => { setAdded((a) => [...a, ...vs]); setVideoIds((ids) => [...ids, ...vs.map((v) => v.id).filter((id) => !ids.includes(id))]); setAdding(""); window.dispatchEvent(new Event("rendrr:library")); };
  const fromDrive = async (ids) => { try { picked(await api.addFromDrive(ids.slice(0, 1))); } catch (e) { toast(e.message, { icon: "alert" }); } };
  const fromFiles = async (files) => { if (!files?.length) return; setBusy(true); try { picked(await api.addFromComputer([files[0]])); } catch (e) { toast(e.message, { icon: "alert" }); } finally { setBusy(false); } };
  // An edit needs its footage prepared (transcript, silences): wait here for new footage, then create.
  const whenReady = async (ids) => {
    for (const vid of ids) {
      if (ready.some((v) => v.id === vid)) continue;
      for (;;) {
        const v = await api.getVideo(vid);
        if (v.status === "ready") break;
        if (["failed", "missing", "expired"].includes(v.status)) throw new Error(v.error || '"' + v.name + '" could not be prepared. Pick another video.');
        if (!alive.current) throw new Error("stopped");
        setWait(v.stepName || "Preparing your footage");
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    setWait(null);
  };
  // From scratch: no footage, a blank canvas (a solid colour) to build on with graphics, text and music, like a
  // composition in After Effects.
  const [mode, setMode] = useState("footage"); const [secs, setSecs] = useState(30); const [shape, setShape] = useState("16:9"); const [color, setColor] = useState("#0B0B10");
  const scratch = mode === "scratch";
  const create = async () => {
    setBusy(true); setErr(null);
    try {
      if (!scratch) await whenReady(videoIds);
      const p = await api.createProject(scratch ? { blank: { seconds: Math.max(1, Math.min(3600, Number(secs) || 30)), color }, aspect: shape, reference, name, folderId: folder || fq.data?.[0]?.id } : { videoIds, reference, name, folderId: folder || fq.data?.[0]?.id });
      onCreated(p);
    } catch (e) { if (alive.current) { setErr(e.message === "stopped" ? null : e.message); setBusy(false); setWait(null); } }
  };
  const addRow = adding ? html`<div class="col" id="np-add" style="gap:10px">
      <div class="row between"><b class="t-label">Add footage</b><${Btn} kind="ghost" size="xs" onClick=${() => setAdding("")}>Cancel<//></div>
      <div class="srcpick">
        <button class=${"srcopt" + (adding === "drive" ? " on" : "")} id="np-add-drive" onClick=${() => setAdding("drive")}><${Icon} name="drive" size="20" /><span><b>Google Drive</b></span></button>
        <button class=${"srcopt" + (adding === "local" ? " on" : "")} id="np-add-local" onClick=${() => setAdding("local")}><${Icon} name="laptop" size="20" /><span><b>This computer</b></span></button>
      </div>
      ${adding === "drive" ? html`<${DrivePicker} single addLabel="Use this video" onAdd=${fromDrive} onLocal=${() => setAdding("local")} />` : html`
        <input type="file" accept="video/*" ref=${fileRef} class="hide" onChange=${(e) => { const fs = e.target.files; if (fs?.length) fromFiles(Array.from(fs)); e.target.value = ""; }} />
        <div class="drop" id="np-drop" style="padding:28px 20px" onClick=${() => fileRef.current.click()} onDragOver=${(e) => e.preventDefault()} onDrop=${(e) => { e.preventDefault(); const fs = e.dataTransfer.files; if (fs?.length) fromFiles(Array.from(fs)); }}>
          <div class="ico"><${Icon} name="laptop" /></div><b class="t-heading">Drop a video here</b>
          <div class="row"><${Btn} disabled=${busy} onClick=${(e) => { e.stopPropagation(); fileRef.current.click(); }}>${busy ? "Preparing…" : "Choose a file"}<//></div></div>`}
    </div>` : html`<${Btn} kind="secondary" size="sm" icon="plus" id="np-add-footage" onClick=${() => setAdding("drive")}>Add footage<//>`;
  const label = busy ? (wait ? "Waiting for footage…" : "Creating…") : scratch ? "Create blank edit" : videoIds.length > 1 ? "Create edit from " + videoIds.length + " videos" : "Create edit";
  return html`<${Modal} title=${title} sub=${scratch ? null : sub} onClose=${onClose} wide=${!!adding} footer=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="create-project" disabled=${busy || (!scratch && !videoIds.length)} onClick=${create}>${label}<//>`}>
    <div class="row" style="gap:8px"><${Seg} size="sm" id="np-mode" value=${mode} options=${[{ value: "footage", label: "From footage" }, { value: "scratch", label: "From scratch" }]} onChange=${setMode} /></div>
    ${scratch ? html`<p class="t-small muted" id="np-scratch-note">A blank canvas your AI builds the video on.</p>
      <div class="row wrap" style="gap:12px">
        <${Field} label="Length (seconds)" id="np-seconds"><input id="np-seconds" class="input" type="number" min="1" max="3600" step="1" value=${secs} onInput=${(e) => setSecs(e.target.value)} style="width:120px" /><//>
        <${Field} label="Shape" id="np-shape"><${Seg} size="sm" id="np-shape" value=${shape} options=${["16:9", "16:10", "9:16", "1:1", "4:5"].map((v) => ({ value: v, label: v }))} onChange=${setShape} /><//>
        <${Field} label="Background" id="np-color"><input id="np-color" type="color" value=${color} onInput=${(e) => setColor(e.target.value.toUpperCase())} aria-label="Background colour" style="width:48px;height:36px;padding:0;border:none;background:none" /><//>
      </div>` : html`<${Field} label="Footage" id="np-videos"><div class="col" style="gap:10px"><${Async} q=${vq} skeleton=${html`<${Skeleton} rows=${3} card=${false} />`}>${() => html`<${VideoOrderPicker} videos=${shown} value=${videoIds} onChange=${setVideoIds} />`}<//>${addRow}
        ${wait && html`<p class="t-small muted" id="np-wait">${wait}. The editor opens when it is ready.</p>`}</div><//>`}
    <${Field} label="Reference (optional)" id="np-reference"><${ReferencePicker} id="np-reference" value=${reference} onChange=${setReference} /><//>
    <${Field} label="Project folder" id="np-folder"><select id="np-folder" class="input" value=${folder || fq.data?.[0]?.id || ""} onChange=${(e) => setFolder(e.target.value)}>${(fq.data || []).map((f) => html`<option key=${f.id} value=${f.id}>${f.name}</option>`)}</select><//>
    <${Field} label="Name (optional)" id="np-name"><input id="np-name" class="input" value=${name} onInput=${(e) => setName(e.target.value)} placeholder=${scratch ? "SaaS launch video" : "Podcast highlights"} /><//>
    ${err && html`<p role="alert" class="t-small">${err}</p>`}
  <//>`;
}
// The Projects grid while it loads: the same square covers and footer line as the real cards.
const ProjectsSkeleton = ({ n = 6 }) => html`<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${Array.from({ length: n }).map((_, i) => html`<div key=${i} class="fcard sk"><div class="skeleton" style="aspect-ratio:1/1;border-radius:var(--r-lg) var(--r-lg) 0 0" /><div style="padding:12px"><div class="skeleton sk-line" style="width:40%" /></div></div>`)}</div>`;
// When a project was last edited, in the words the mock uses: "2 hours ago", "Today", "Yesterday", "Last week".
function fmtWhen(t) {
  const now = new Date(), d = new Date(t), min = Math.max(0, now - d) / 60000;
  if (min < 1) return "Just now";
  if (min < 60) return Math.round(min) + " min ago";
  if (min < 6 * 60) { const h = Math.round(min / 60); return h + (h === 1 ? " hour ago" : " hours ago"); }
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return days + " days ago";
  if (days < 14) return "Last week";
  if (days < 60) return Math.floor(days / 7) + " weeks ago";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function ProjectsPage() {
  const { go } = useNav(); const toast = useToast(); const q = useAsync(() => api.listFolders(), []);
  const [modal, setModal] = useState(false); const [name, setName] = useState(""); const [busy, setBusy] = useState(false); const [menu, setMenu] = useState(null); const [share, setShare] = useState(null); const [rename, setRename] = useState(null); const [confirmDel, setConfirmDel] = useState(null);
  const [pq, setPq] = useState(""); const [sort, setSort] = useState("edited"); const [sortOpen, setSortOpen] = useState(false);
  useEffect(() => { const k = () => { setMenu(null); setSortOpen(false); }; window.addEventListener("click", k); return () => window.removeEventListener("click", k); }, []);
  const create = async () => { setBusy(true); try { const f = await api.createFolder(name); setModal(false); setName(""); toast("Project created", { icon: "check", tone: "brand" }); go("/projects/" + f.id); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  // Deleting a project deletes its edits and their exports for good: asked first, with how many edits go.
  const del = async (f) => { setBusy(true); try { await api.deleteFolder(f.id); q.setData((d) => d.filter((x) => x.id !== f.id)); setConfirmDel(null); toast("Project deleted"); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const doRename = async () => { try { const f = await api.renameFolder(rename.id, rename.name); q.setData((d) => d.map((x) => (x.id === f.id ? { ...x, ...f } : x))); setRename(null); toast("Renamed", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } };
  const SORTS = [["edited", "Last edited"], ["name", "Name"], ["edits", "Most edits"]];
  const sorted = (list) => {
    const t = pq.trim().toLowerCase(); const l = list.filter((f) => !t || f.name.toLowerCase().includes(t));
    return l.sort(sort === "name" ? (a, b) => a.name.localeCompare(b.name) : sort === "edits" ? (a, b) => (b.count || 0) - (a.count || 0) : (a, b) => b.updated - a.updated);
  };
  return html`<div class="page mkp"><div class="mk-page pjx">
    <div class="pjx-h"><h1 class="caps">Projects ${q.data && html`<span id="pjxN">${q.data.length}</span>`}</h1>
      <div class="pjx-t">
        <label class="fsearch2"><${Icon} name="search" /><input id="pjxQ" placeholder="Search projects" aria-label="Search projects" value=${pq} onInput=${(e) => setPq(e.target.value)} /></label>
        <div style="position:relative" onClick=${(e) => e.stopPropagation()}>
          <button class="cdd-b pjx-sort" type="button" id="pjxSort" aria-haspopup="listbox" aria-expanded=${sortOpen} onClick=${() => setSortOpen(!sortOpen)}><span>${SORTS.find((x) => x[0] === sort)[1]}</span></button>
          ${sortOpen && html`<div class="menu" role="listbox" style="top:46px;min-width:180px">${SORTS.map(([k, l]) => html`<button key=${k} class=${"item" + (k === sort ? " on" : "")} role="option" aria-selected=${k === sort} onClick=${() => { setSort(k); setSortOpen(false); }}>${l}</button>`)}</div>`}
        </div>
        <${Btn} id="new-project" icon="plus" size="sm" onClick=${() => setModal(true)}>New project<//>
      </div></div>
    <${Async} q=${q} skeleton=${html`<${ProjectsSkeleton} />`} whenEmpty=${html`<${EmptyState} icon="projects" title="No projects yet" text="One project per client." action=${html`<${Btn} onClick=${() => setModal(true)}>New project<//>`} />`}>${(list) => html`
      ${pq.trim() && !sorted([...list]).length ? html`<${EmptyState} icon="search" title="No project matches" text=${"Nothing called \u201c" + pq.trim() + "\u201d."} />` : null}
      <div class="pjx-g" id="pjxG">
        ${sorted([...list]).map((f, k) => html`<div key=${f.id} class="pjc fcard" data-k=${k} role="button" tabindex="0" data-folder=${f.id} onClick=${() => go("/projects/" + f.id)} onKeyDown=${(e) => e.key === "Enter" && go("/projects/" + f.id)}>
          <div class="pjc-th"><div class="m4" aria-hidden="true">${[0, 1, 2, 3].map((i) => (f.thumbs?.[i] ? (isReal(f.thumbs[i]) ? html`<i key=${i} class="ph"><img src=${f.thumbs[i]} alt="" loading="lazy" /></i>` : html`<i key=${i} class="ph" />`) : html`<i key=${i} class="e" />`))}</div><b class="pjc-n">${f.name}</b></div>
          <div class="pjc-f"><span>${f.count} ${f.count === 1 ? "edit" : "edits"}</span><small>${f.updated ? fmtWhen(f.updated) : ""}</small>
            <div style="position:relative" onClick=${(e) => e.stopPropagation()}><button class="pjc-more" type="button" aria-label=${"More for " + f.name} aria-haspopup="menu" onClick=${() => setMenu(menu === f.id ? null : f.id)}><${Icon} name="more" /></button>
              ${menu === f.id && html`<div class="menu" style="top:40px"><button class="item" onClick=${() => { setShare(f); setMenu(null); }}><${Icon} name="link" />Share folder</button><button class="item" onClick=${() => { setRename({ id: f.id, name: f.name }); setMenu(null); }}><${Icon} name="edit" />Rename</button><button class="item" data-delete-project=${f.id} onClick=${() => { setConfirmDel(f); setMenu(null); }}><${Icon} name="trash" />Delete</button></div>`}</div></div>
        </div>`)}
      </div>`}<//>
    ${modal && html`<${Modal} title="New project" onClose=${() => setModal(false)} footer=${html`<${Btn} kind="ghost" onClick=${() => setModal(false)}>Cancel<//><${Btn} id="create-folder" disabled=${busy || !name.trim()} onClick=${create}>${busy ? "Creating…" : "Create project"}<//>`}><${Field} label="Project name" id="fname"><input id="fname" class="input" autoFocus value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && name.trim() && create()} placeholder="BFS Health & Performance" /><//><//>`}
    ${rename && html`<${Modal} title="Rename project" onClose=${() => setRename(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setRename(null)}>Cancel<//><${Btn} onClick=${doRename}>Save<//>`}><input class="input" autoFocus value=${rename.name} onInput=${(e) => setRename({ ...rename, name: e.target.value })} aria-label="Project name" /><//>`}
    ${confirmDel && html`<${Modal} title=${"Delete " + confirmDel.name + "?"} sub=${confirmDel.count ? `Its ${confirmDel.count === 1 ? "edit" : confirmDel.count + " edits"} and ${confirmDel.count === 1 ? "its exports go" : "their exports go"} too. This cannot be undone.` : "This cannot be undone."} onClose=${() => setConfirmDel(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setConfirmDel(null)}>Cancel<//><${Btn} id="delete-project-ok" disabled=${busy} onClick=${() => del(confirmDel)}>${busy ? "Deleting…" : "Delete project"}<//>`} />`}
    ${share && html`<${CreateLinkModal} folder=${share} onClose=${() => { setShare(null); q.reload(); }} />`}
  </div></div>`;
}

/* ---------- /projects/:id (a project: its edits) ---------- */
// The project page while it loads: the header row and full-width edit cards, as the real page lays them out.
const FolderSkeleton = () => html`<div class="folder"><div class="fmain"><div class="row" style="gap:12px;padding:0 0 12px"><div class="skeleton" style="width:36px;height:36px;border-radius:10px" /><div class="skeleton sk-line" style="width:220px" /></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${Array.from({ length: 4 }).map((_, i) => html`<div key=${i} class="acard sk"><div class="skeleton" style="aspect-ratio:4/5;border-radius:var(--r-lg) var(--r-lg) 0 0" /><div class="col" style="padding:12px 14px 14px;gap:8px"><div class="skeleton sk-line" style="width:65%" /><div class="skeleton sk-line" style="width:30%" /></div></div>`)}</div></div></div>`;
// Edits into another project: every project but this one, or a new one made on the spot.
function MoveToProjectModal({ edits, from, onClose, onMoved }) {
  const toast = useToast(); const fq = useAsync(() => api.listFoldersLite(), []); const [busy, setBusy] = useState(false); const [name, setName] = useState("");
  const ids = edits.map((e) => e.id);
  const move = async (folder) => {
    setBusy(true);
    try { const r = await api.moveEdits(ids, folder.id); onMoved(r.folder || folder, (r.moved || []).map((m) => m.id)); }
    catch (e) { toast(e.message); setBusy(false); }
  };
  const makeAndMove = async () => { setBusy(true); try { const f = await api.createFolder(name); await move(f); } catch (e) { toast(e.message); setBusy(false); } };
  const others = (fq.data || []).filter((f) => f.id !== from.id).sort((a, b) => a.name.localeCompare(b.name));
  return html`<${Modal} title=${edits.length === 1 ? "Move " + edits[0].name : "Move " + edits.length + " videos"} sub="Pick the project they go in." onClose=${onClose}>
    <div class="col" id="move-project-list" style="gap:6px">
      <button class="lfrow on" disabled><${Icon} name="folder" size="16" /><span class="grow">${from.name}</span><span class="t-small muted">Here now</span></button>
      ${fq.loading && !fq.data ? html`<div class="skeleton" style="height:40px;border-radius:10px" />` : others.map((f) => html`<button key=${f.id} class="lfrow" data-move-project=${f.id} disabled=${busy} onClick=${() => move(f)}><${Icon} name="folder" size="16" /><span class="grow">${f.name}</span></button>`)}
    </div>
    <div class="row" style="gap:8px;margin-top:12px"><input id="move-project-name" class="input" placeholder="New project name" maxlength="80" value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && name.trim() && !busy) makeAndMove(); }} /><${Btn} id="move-project-new" icon="plus" disabled=${busy || !name.trim()} onClick=${makeAndMove}>Make and move<//></div>
  <//>`;
}
function FolderPage({ id }) {
  const { go } = useNav(); const toast = useToast(); const q = useAsync(() => api.getFolder(id), [id]);
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState([]); const [share, setShare] = useState(null); const [np, setNp] = useState(false); const [menu, setMenu] = useState(null); const [moveOf, setMoveOf] = useState(null);
  useEffect(() => { const k = () => setMenu(null); window.addEventListener("click", k); return () => window.removeEventListener("click", k); }, []);
  // Moved edits leave this project at once; Undo brings them back here.
  const moved = (to, ids) => {
    setMoveOf(null); setSel([]);
    if (!ids.length) { toast("Nothing was moved"); q.reload(); return; }
    q.setData((d) => ({ ...d, assets: d.assets.filter((a) => !ids.includes(a.id)) }));
    toast(ids.length === 1 ? `Moved to ${to.name}` : `${ids.length} videos moved to ${to.name}`, { icon: "folder", tone: "brand", ms: 6000, action: { label: "Undo", onClick: async () => { try { await api.moveEdits(ids, id); q.reload(); } catch (e) { toast(e.message); } } } });
  };
  const toggleSel = (e, pid) => { e.stopPropagation(); setSel((x) => (x.includes(pid) ? x.filter((i) => i !== pid) : [...x, pid])); };
  // A deleted edit can be brought back from the toast (the server keeps it for 30 days).
  const del = async (p) => {
    try {
      await api.deleteAsset(p.id); q.setData((d) => ({ ...d, assets: d.assets.filter((a) => a.id !== p.id) }));
      toast(`"${p.name}" deleted`, { icon: "trash", ms: 6000, action: { label: "Undo", onClick: async () => { try { await api.restoreAsset(p.id); toast("Restored", { icon: "check", tone: "brand" }); q.reload(); } catch (e) { toast(e.message); } } } });
    } catch (e) { toast(e.message); }
  };
  return html`<${Async} q=${q} skeleton=${html`<${FolderSkeleton} />`} errorBack=${{ label: "All projects", onClick: () => go("/projects") }}>${(f) => { const list = f.assets.filter((a) => a.name.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.updated - a.updated); return html`
    <div class="folder">
      <div class="fmain">
        <div class="row" style="gap:12px;padding:0 0 12px"><div class=${"mini cover " + (isReal(f.thumbs?.[0]) ? "c" + f.cover : "is-black")} style="width:36px;height:36px;border-radius:10px" /><button class="crumb" onClick=${() => go("/projects")}>All projects</button><span class="muted">/</span><b class="t-label fname">${f.name}</b><div class="grow" />
          ${f.assets.length > 3 && html`<div class="search" style="width:220px"><${Icon} name="search" /><input class="input sm" placeholder="Search this project" value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Search this project" /></div>`}
          <${Btn} kind="secondary" size="sm" icon="plus" id="new-edit" onClick=${() => setNp(true)}>New edit<//>
          <${Btn} size="sm" icon="link" id="share-folder" onClick=${() => setShare({ folder: f })}>Share<//></div>
        <div class="col" style="gap:16px">
          ${sel.length > 0 && html`<div class="bulk"><span class="t-label">${sel.length} selected</span><${Btn} size="xs" icon="link" id="share-selected" onClick=${() => setShare({ folder: f, projectId: sel[0], many: sel.length })}>Share ${sel.length === 1 ? "video" : sel.length + " videos"}<//><${Btn} kind="ghost" size="xs" icon="folder" id="move-selected" onClick=${() => setMoveOf(f.assets.filter((a) => sel.includes(a.id)))}>Move<//><${Btn} kind="ghost" size="xs" onClick=${() => setSel([])}>Clear<//></div>`}
          ${list.length === 0 ? html`<${EmptyState} icon="scissors" title=${search ? "Nothing matches" : "No edits yet"} action=${!search && html`<${Btn} onClick=${() => setNp(true)}>New edit<//>`} />` : html`<div class=${"grid" + (sel.length ? " selecting" : "")} style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">
            ${list.map((p) => html`<div key=${p.id} class=${"acard" + (sel.includes(p.id) ? " sel" : "")} data-asset=${p.id} role="button" tabindex="0" onClick=${() => go("/editor/" + p.id)} onKeyDown=${(e) => e.key === "Enter" && go("/editor/" + p.id)}>
              <div class="athumb"><div class=${"athumb-img" + (isReal(p.thumb) ? "" : " is-black")}>${isReal(p.thumb) ? html`<img src=${p.thumb} alt="" loading="lazy" />` : null}</div><button class=${"acheck" + (sel.includes(p.id) ? " on" : "")} aria-label="Select" aria-pressed=${sel.includes(p.id)} onClick=${(e) => toggleSel(e, p.id)}>${sel.includes(p.id) && html`<${Icon} name="check" size="12" />`}</button>
                <div class="ainfo"><span>${p.comments > 0 && html`<${Icon} name="comment" size="12" />${p.comments}`}</span><span class="mono">${p.seconds ? fmtTime(p.seconds) : ""}</span></div></div>
              <div style="padding:12px 14px 14px" class="col"><div class="row between"><b class="t-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${p.name}</b><div style="position:relative" onClick=${(e) => e.stopPropagation()}><${Btn} kind="quiet" size="xs" icon="more" aria-label="More" onClick=${() => setMenu(menu === p.id ? null : p.id)} />
                ${menu === p.id && html`<div class="menu" style="top:30px"><button class="item" onClick=${() => { setShare({ folder: f, projectId: p.id }); setMenu(null); }}><${Icon} name="link" />Share this video</button><button class="item" data-move-edit=${p.id} onClick=${() => { setMoveOf([p]); setMenu(null); }}><${Icon} name="folder" />Move to project</button><button class="item" data-delete-edit=${p.id} onClick=${() => { del(p); setMenu(null); }}><${Icon} name="trash" />Delete</button></div>`}</div></div>
                <div class="row between" style="gap:8px"><span class="t-small muted">${fmtAgo(p.updated)}</span><${StatusChip} status=${p.status} /></div></div>
            </div>`)}
          </div>`}
        </div>
      </div>
    </div>
    ${np && html`<${NewProjectModal} folderId=${f.id} onClose=${() => setNp(false)} onCreated=${(p) => { setNp(false); go("/editor/" + p.id); }} />`}
    ${share && html`<${CreateLinkModal} folder=${share.projectId ? null : share.folder} projectId=${share.projectId} onClose=${() => { setShare(null); setSel([]); q.reload(); }} />`}
    ${moveOf && html`<${MoveToProjectModal} edits=${moveOf} from=${f} onClose=${() => setMoveOf(null)} onMoved=${moved} />`}`; }}<//>`;
}

/* ---------- /styles ---------- */
// A looping "video" preview for a style pack: pure CSS animation, no media files.
const RAW_LOOK = { ori: ["16:9", "9:16", "1:1"], type: "raw", captionLook: "clean" }; // an edit with no style: the footage
function StyleVideo({ s: given, ori, className = "", style }) {
  const s = given || RAW_LOOK;
  const o = ori && s.ori.includes(ori) ? ori : (ori === "All" || !ori ? s.ori[0] : ori);
  const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5", "16:10": "16 / 10" }[o];
  // For now every sample video is a plain black frame (the real videos and pictures go in later): nothing to load or animate.
  if (SAMPLE_BLACK) return html`<div class=${"sv sv-black " + className} style=${{ ...(className.includes("fill") ? { aspectRatio: ar } : {}), ...style }} aria-hidden="true"><div class="sv-fr" style=${{ aspectRatio: ar }} /></div>`;
  const person = (extra = "") => html`<div class=${"sv-person " + extra}><i class="sv-head" /><i class="sv-body" /></div>`;
  const cap = (words, look = s.captionLook) => html`<div class=${"sv-cap " + look}>${words.map((w, i) => html`<span key=${i} style=${{ animationDelay: (i * 1) + "s" }}>${w}</span>`)}</div>`;
  const scene = {
    "raw": () => html`<div class="sv-scene">${person()}</div>`,
    "talking-head": () => html`<div class="sv-scene sv-punch">${person()}</div>${cap(["Nobody", "tells you", "this part"])}`,
    "podcast-clip": () => html`<div class="sv-two"><div class="sv-scene sv-spk a">${person("sm")}</div><div class="sv-scene sv-spk b">${person("sm")}</div></div><div class="sv-lower"><b>Ronnii K</b><span>Founder, Fazinflo</span></div>${cap(["The first", "ten clients", "are the hardest"], "clean")}`,
    "clipping": () => html`<div class="sv-scene sv-cutA">${person()}</div><div class="sv-scene sv-cutB">${person("left")}</div><div class="sv-rec">REC</div>`,
    "motion-graphics": () => html`<div class="sv-scene mg"><i class="sv-blob" /><div class="sv-kin"><b class="l1">COLD</b><b class="l2">OUTREACH</b><b class="l3">WORKS</b></div></div>`,
    "tier-ranking": () => html`<div class="sv-scene flat"><div class="sv-tier">${["S", "A", "B", "C"].map((t, i) => html`<div key=${t} class="row"><b class=${"t" + i}>${t}</b><div class="items">${[0, 1, 2].map((k) => html`<i key=${k} style=${{ animationDelay: (i * .7 + k * .25) + "s" }} />`)}</div></div>`)}</div></div>`,
    "listicle": () => html`<div class="sv-scene sv-punch">${person("left")}</div><div class="sv-count">${[5, 4, 3, 2, 1].map((n, i) => html`<b key=${n} style=${{ animationDelay: i + "s" }}>#${n}</b>`)}</div>${cap(["Stop", "chasing", "clients"])}`,
    "ugc-ad": () => html`<div class="sv-scene sv-wobble sv-punch">${person()}</div>${cap(["Wait", "for it", "insane"], "bold")}<div class="sv-hook">POV: you tried it</div>`,
    "cinematic": () => html`<div class="sv-scene sv-slow">${person("far")}</div><i class="sv-bar top" /><i class="sv-bar bot" />${cap(["quiet", "luxury", "only"], "outline")}`,
    "documentary": () => html`<div class="sv-scene sv-kenA" /><div class="sv-scene sv-kenB">${person("far")}</div>${cap(["in 2019", "we had", "two clients"], "outline")}`,
    "tutorial": () => html`<div class="sv-scene flat"><div class="sv-win"><div class="bar"><i /><i /><i /></div><div class="side" /><div class="main"><i /><i /><i /><b class="btn" /></div><div class="sv-cursor"><i /></div><div class="sv-step">Step 2 · Click Export</div></div></div>`,
    "split-screen": () => html`<div class="sv-half top"><div class="sv-scene sv-punch">${person("sm")}</div></div><div class="sv-half bot"><div class="sv-bars"><i /><i /><i /><i /><i /><i /></div></div>${cap(["this", "is how", "we scaled"], "bold")}`,
    "greenscreen": () => html`<div class="sv-scene flat"><div class="sv-gs-vis"><i class="v1" /><i class="v2" /><i class="v3" /></div><div class="sv-gs-person">${person("sm")}</div></div>${cap(["look at", "this chart", "right here"], "clean")}`,
    "before-after": () => html`<div class="sv-scene before">${person("sm")}<b class="sv-label">BEFORE</b></div><div class="sv-scene after sv-wipe">${person("sm")}<b class="sv-label">AFTER</b></div>`,
    "text-story": () => html`<div class="sv-scene flat"><div class="sv-chat"><i class="me" /><i class="them" /><i class="me" /><i class="them" /></div></div>`,
    "slideshow": () => html`<div class="sv-scene flat"><div class="sv-slides"><i class="p1" /><i class="p2" /><i class="p3" /></div></div>${cap(["day one", "day thirty", "day ninety"], "outline")}`,
    "news": () => html`<div class="sv-scene">${person("left")}</div><div class="sv-third"><b>Ronnii K</b><span>Fazinflo Ventures</span></div><div class="sv-ticker"><span>BREAKING: cold outreach still works in 2026 · 14 clients in 90 days · follow up five times ·</span></div>`,
    "brainrot": () => html`<div class="sv-half top"><div class="sv-scene sv-flick">${person("sm")}</div></div><div class="sv-half bot"><div class="sv-bars fast"><i /><i /><i /><i /><i /><i /></div></div><div class="sv-cap brain"><span>NO</span><span>DEAD</span><span>AIR</span></div>`,
  };
  return html`<div class=${"sv " + className} style=${{ ...(className.includes("fill") ? { aspectRatio: ar } : {}), ...style }} aria-hidden="true"><div class=${"sv-fr " + s.type} style=${{ aspectRatio: ar }}>${(scene[s.type] || scene["talking-head"])()}</div></div>`;
}
const StyleArt = ({ s }) => html`<div class="style-art"><${StyleVideo} s=${s} /></div>`;
const ORI_LABEL = { "9:16": "Vertical", "16:9": "Horizontal", "1:1": "Square", "4:5": "Portrait", "16:10": "Mac screen" };
function StylesPage() { return html`<${CreatePage} cat="clipping" />`; }
/* ---------- /create/:cat: a full-width wall of community videos in that category (like, recreate) ---------- */
function CreatePage({ cat }) {
  const cq = useAsync(() => api.getCategories(), []); const c = (cq.data || api.CATEGORIES).find((x) => x.slug === cat) || api.CATEGORIES[0];
  return html`<${ExploreFeed} key=${c.slug} types=${c.types} title=${c.label} sub=${c.blurb} />`;
}
// Short form and Long form (header), as the mock: the formats as big icon pills on top, then a wall of the published
// videos of that shape. Each pill filters by what a video is (style type) or where it is for (platform).
const typeIs = (...t) => (g) => t.includes(g.style?.type);
const LF_CHIPS = [
  ["saas", "SaaS videos", typeIs("motion-graphics", "slideshow", "tutorial")],
  ["youtube", "YouTube videos", (g) => (g.platforms || []).includes("youtube")],
  ["cinematic", "Cinematic", typeIs("cinematic", "documentary", "news")],
  ["podcast", "Podcast", typeIs("podcast-clip")],
  ["screen", "Screen share", typeIs("tutorial")],
  ["animation", "2D animation", typeIs("motion-graphics", "slideshow")],
  ["tutorials", "Tutorials", typeIs("tutorial")],
];
// The header menus still link with ?cat=<category>: the pill that matches it.
const CAT_PILL = { "talking-head": "talking-head", ads: "ads", ugc: "ugc", brainrot: "brainrot", clipping: "clipping", podcast: "podcast", documentary: "cinematic", "screen-tutorials": "tutorials", "motion-graphics": "animation" };
function FormPage({ form }) {
  const long = form === "long"; const chips = long ? LF_CHIPS : SF_CHIPS;
  const fromUrl = () => { if (typeof window === "undefined") return "all"; const q = new URLSearchParams(window.location.search); const want = q.get("f") || CAT_PILL[q.get("cat")] || q.get("cat"); return chips.some(([id]) => id === want) ? want : "all"; };
  const [f, setF] = useState(fromUrl);
  useEffect(() => { setF(fromUrl()); }, [typeof window !== "undefined" ? window.location.search : ""]);
  const pick = (id) => { setF(id); const u = new URL(window.location.href); u.searchParams.delete("cat"); if (id === "all") u.searchParams.delete("f"); else u.searchParams.set("f", id); window.history.replaceState(null, "", u); };
  const chip = chips.find(([id]) => id === f);
  const shapeOk = (g) => (long ? g.ori === "16:9" : g.ori !== "16:9");
  const match = (g) => shapeOk(g) && (!chip || chip[2](g));
  return html`<div class="page wide ex-page sfp-page" data-form=${form}>
    <h1 class="sr-only">${long ? "Long form" : "Short form"}</h1>
    <${Marquee} className="exp-mq" label=${long ? "Long form" : "Short form"}>${(dup) => html`<button key=${"all" + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${f === "all"} class=${f === "all" ? "on" : ""} data-f="all" onClick=${() => pick("all")}><${Icon} name="grid" size="22" />All</button>${chips.map(([id, l]) => html`<button key=${id + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${f === id} class=${f === id ? "on" : ""} data-f=${id} onClick=${() => pick(id)}><${SfIcon} name=${l} />${l}</button>`)}`}<//>
    <${ExploreFeed} key=${form} bare long=${long} match=${match} title=${long ? "Long form" : "Short form"} />
    <p class="pl-cred">Icons by <a href="https://www.streamlinehq.com" target="_blank" rel="noopener">Streamline</a> (CC BY 4.0) and Simple Icons</p>
  </div>`;
}
// Storyboard (header): every storyboard on your recent edits, newest first. Claude makes them (create_storyboard), or
// "Make storyboard" in the editor; a card opens the edit on that board.
function StylePacks({ fixedTypes, hideFilters, onPick, cols = 4, wall, rendrrOnly, shape = "16:9", counts }) {
  const { go } = useNav(); const { requireUser } = useApp(); const toast = useToast(); const q = useAsync(() => api.listStyles(), []); const fq = useAsync(() => api.getStyleFilters(), []);
  const [open, setOpen] = useState(null); const [np, setNp] = useState(null);
  const [ori, setOri] = useState("All"); const [plat, setPlat] = useState("all"); const [types, setTypes] = useState([]); const [search, setSearch] = useState(""); const [mOri, setMOri] = useState(null);
  const types_ = fq.data?.types || []; const plats = fq.data?.platforms || [];
  const toggleType = (t) => setTypes((x) => (x.includes(t) ? x.filter((i) => i !== t) : [...x, t]));
  const active = ori !== "All" || plat !== "all" || types.length > 0 || search;
  const clear = () => { setOri("All"); setPlat("all"); setTypes([]); setSearch(""); };
  const label = (t) => (types_.find(([k]) => k === t) || [])[1] || t;
  return html`<div class="col" style="gap:24px">
    ${!hideFilters && html`<div class="filters">
      <div class="row wrap" style="gap:16px">
        <div class="search" style="width:240px"><${Icon} name="search" /><input id="style-search" class="input sm" placeholder="Find a style" value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Find a style" /></div>
        <div class="row" style="gap:8px"><span class="t-small muted">Shape</span><${Seg} size="sm" value=${ori} options=${[{ value: "All", label: "All" }, { value: "9:16", label: "Vertical" }, { value: "16:9", label: "Horizontal" }, { value: "1:1", label: "Square" }]} onChange=${setOri} /></div>
        <div class="row" style="gap:8px"><span class="t-small muted">Platform</span><${Seg} size="sm" value=${plat} options=${[{ value: "all", label: "All" }, ...plats.map(([v, l]) => ({ value: v, label: l }))]} onChange=${setPlat} /></div>
        ${active && html`<${Btn} kind="ghost" size="xs" icon="x" id="clear-filters" onClick=${clear}>Clear<//>`}
      </div>
      <div class="chiprow" id="type-filters">
        <button class=${"chip sm " + (types.length === 0 ? "ink" : "neutral")} onClick=${() => setTypes([])}>All styles</button>
        ${types_.map(([k, l]) => html`<button key=${k} data-type=${k} class=${"chip sm " + (types.includes(k) ? "brand" : "neutral")} aria-pressed=${types.includes(k)} onClick=${() => toggleType(k)}>${types.includes(k) && html`<${Icon} name="check" />`}${l}</button>`)}
      </div>
    </div>`}
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${6} />`} whenEmpty=${html`<${EmptyState} icon="styles" title=${rendrrOnly ? "No Rendrr presets yet" : "No styles yet"} text=${rendrrOnly ? "Rendrr's own presets will show up here once they are added." : "Style packs will show up here once your team adds them."} />`}>${(all) => {
      // Rendrr presets: the built-in styles only (a style a user or their AI saved is theirs, not Rendrr's).
      const list = rendrrOnly ? all.filter((s) => !s.mine) : all;
      if (!list.length) return html`<${EmptyState} icon="styles" title="No Rendrr presets yet" text="Rendrr's own presets will show up here once they are added." />`;
      const shown = list.filter((s) => (!fixedTypes || fixedTypes.includes(s.type)) && (ori === "All" || s.ori.includes(ori)) && (plat === "all" || s.platforms.includes(plat)) && (types.length === 0 || types.includes(s.type)) && (s.name + " " + s.vibe + " " + label(s.type)).toLowerCase().includes(search.toLowerCase()));
      return html`<div class="col" style="gap:16px">
        ${!fixedTypes && !rendrrOnly && html`<span class="t-small muted" id="style-count">${shown.length} of ${list.length} styles</span>`}
        ${shown.length === 0 && rendrrOnly ? html`<${EmptyState} icon="styles" title="No Rendrr presets here yet" text="Try Community presets, or another category." />` : shown.length === 0 ? html`<${EmptyState} icon="search" title="No style matches those filters" text="Try another shape or platform, or clear the filters." action=${html`<${Btn} kind="secondary" size="sm" onClick=${clear}>Clear filters<//>`} />` : rendrrOnly ? html`<div class=${"ex-wall rp-wall " + (shape === "9:16" ? "cat" : "home")} id="style-wall">${shown.map((s) => { const o = shape; const n = counts?.[s.id] || 0; const pick = () => { setMOri(s.ori.includes(o) ? o : s.ori[0]); setOpen(s); }; return html`<div key=${s.id} class="gcard vc xc" role="button" tabindex="0" data-id=${s.id} data-type=${s.type} data-ori=${o} aria-label=${s.name} onClick=${pick} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && pick()}><${StyleVideo} s=${s} ori=${o} className="fill" /><i class="vc-sh" aria-hidden="true" />
            <div class="gtop"><${ExPub} rendrr /></div>
            <div class="gbot vc-bot"><b class="vc-ti">${s.name}</b>
              <div class="vc-st"><span class="vc-views" title=${n ? "Community videos made with this preset" : "Style"}>${n ? html`<${Icon} name="film" size="16" />${fmtK(n)} ${n === 1 ? "video" : "videos"}` : html`<${Icon} name="styles" size="16" />${label(s.type)}`}</span><span class="mk-tag">Free</span></div>
              <div class="vc-row"><button type="button" class="grec vc-rec" data-use-style=${s.id} onClick=${(e) => { e.stopPropagation(); requireUser(() => setNp(s.id)); }}><${Icon} name="spark" size="16" />Recreate</button></div></div></div>`; })}</div>` : wall ? html`<div class="masonry wall" id="style-wall">
          ${shown.flatMap((s) => s.ori.map((o) => ({ s, o }))).sort((a, b) => (a.o === b.o ? 0 : a.o === "9:16" ? -1 : 1) * ((a.s.id + b.s.id).length % 2 ? 1 : -1)).map(({ s, o }) => html`<div key=${s.id + o} class="gcard" role="button" tabindex="0" data-id=${s.id} data-type=${s.type} data-ori=${o} aria-label=${s.name} onClick=${() => { setMOri(o); setOpen(s); }} onKeyDown=${(e) => e.key === "Enter" && setOpen(s)}><${StyleVideo} s=${s} ori=${o} className="fill" /><span class="wname">${s.name} · ${ORI_LABEL[o]}</span></div>`)}
        </div>` : html`<div class="grid" style=${{ gridTemplateColumns: "repeat(" + cols + ",1fr)" }}>
          ${shown.map((s) => html`<div key=${s.id} class="card tight click" role="button" tabindex="0" data-id=${s.id} data-type=${s.type} onClick=${() => { setMOri(null); setOpen(s); }} onKeyDown=${(e) => e.key === "Enter" && setOpen(s)}>
            <${StyleVideo} s=${s} ori=${ori} className="card-sv" />
            <div style="padding:12px 8px 4px"><div class="row between"><b class="t-heading">${s.name}</b><${Chip} tone="neutral" size="sm">${label(s.type)}<//></div><p class="t-small muted" style="margin-top:2px">${s.vibe}</p>
              <div class="row wrap" style="gap:6px;margin-top:10px">${s.ori.map((o) => html`<span key=${o} class="tag">${ORI_LABEL[o]}</span>`)}<span class="tag-sep" />${s.platforms.map((pl) => html`<span key=${pl} class="tag brand">${(plats.find(([k]) => k === pl) || [])[1] || pl}</span>`)}</div></div>
          </div>`)}
        </div>`}
      </div>`; }}<//>
    ${open && html`<${Modal} title=${open.name} sub=${open.vibe} onClose=${() => setOpen(null)} wide footer=${html`${open.mine && html`<${Btn} kind="ghost" id="delete-style" onClick=${async () => { try { await api.deleteStyle(open.id); setOpen(null); q.reload(); toast("Style deleted"); } catch (e) { toast(e.message); } }}>Delete style<//>`}<${Btn} kind="ghost" onClick=${() => setOpen(null)}>Close<//><${Btn} id="use-style" icon="spark" onClick=${() => { const id = open.id; setOpen(null); if (onPick) onPick(id); else requireUser(() => setNp(id)); }}>${onPick ? "Use this style" : "Use in a project"}<//>`}>
      <div class="row between"><${Chip} tone="neutral" size="sm">${label(open.type)}<//><${Seg} size="sm" value=${mOri || open.ori[0]} options=${open.ori.map((o) => ({ value: o, label: ORI_LABEL[o] }))} onChange=${setMOri} /></div>
      <${StyleVideo} s=${open} ori=${mOri || open.ori[0]} className="modal-sv" />
      <div class="rules"><div class="r"><b>Cut pace</b>${open.cutPace}</div><div class="r"><b>Caption look</b>${open.captionRule}</div><div class="r"><b>Zoom rules</b>${open.zoomRules}</div><div class="r"><b>Music vibe</b>${open.musicVibe}</div></div>
      <div class="row wrap" style="gap:6px"><span class="t-small muted">Best on</span>${open.platforms.map((pl) => html`<span key=${pl} class="tag brand">${(plats.find(([k]) => k === pl) || [])[1] || pl}</span>`)}<span class="t-small muted" style="margin-left:8px">Shapes</span>${open.ori.map((o) => html`<span key=${o} class="tag">${ORI_LABEL[o]}</span>`)}</div>
    <//>`}
    ${np && html`<${NewProjectModal} styleId=${np} onClose=${() => setNp(null)} onCreated=${(p) => { setNp(null); go("/editor/" + p.id); }} />`}
  </div>`;
}


/* ---------- /home: community gallery ---------- */
const fmtK = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
// A published video: its real export. In the gallery the tile shows a still and plays (muted) while the pointer is
// on it; the window plays it with sound and controls. One whose export is still being made shows the style's preview.
function GalleryVideo({ g, big }) {
  const ref = useRef(null); const near = useNear(ref, !big && !!g.video);
  const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5", "16:10": "16 / 10" }[g.ori] || "9 / 16";
  if (!g.video) return html`<${StyleVideo} s=${g.style} ori=${g.ori} className=${big ? "modal-sv" : "fill"} />`;
  // Without a still, the first frame (#t=0.1) stands in for it.
  const src = g.poster ? g.video : g.video + "#t=0.1";
  // The window starts playing with sound; where the browser refuses sound without a tap, it plays muted instead.
  const start = (v) => { if (!v || v.dataset.started) return; v.dataset.started = "1"; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); };
  // No play button on any video in Rendrr: it plays on its own and a tap pauses it.
  if (big) return html`<video class="gvid big" ref=${start} src=${src} poster=${g.poster || undefined} playsinline loop onClick=${(e) => { const v = e.currentTarget; if (v.paused) v.play().catch(() => {}); else v.pause(); }} style=${{ aspectRatio: ar }} />`;
  const play = () => { const v = ref.current; if (v) { v.muted = true; v.play().catch(() => {}); } };
  const stop = () => { const v = ref.current; if (v) { v.pause(); v.currentTime = 0; } };
  if (!isReal(g.video)) return html`<div class="gvid gvid-black" style=${{ aspectRatio: ar }} aria-hidden="true" />`;
  // A wall can hold hundreds of these: nothing is fetched until the card is near the screen (useNear).
  return html`<video ref=${ref} class="gvid" src=${near ? src : undefined} poster=${g.poster || undefined} muted loop playsinline preload=${g.poster || !near ? "none" : "metadata"} style=${{ aspectRatio: ar }} onMouseEnter=${play} onMouseLeave=${stop} />`;
}
// Numbers that roll: each digit is a strip of 0 to 9 that slides to its value, on first show and on every change.
const ROLL_DIGITS = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9";
function Roll({ n }) {
  const s = fmtK(n || 0);
  const [shown, setShown] = useState(() => s.replace(/\d/g, "0"));
  useEffect(() => { const r = requestAnimationFrame(() => setShown(s)); return () => cancelAnimationFrame(r); }, [s]);
  const t = shown.length === s.length ? shown : s;
  return html`<span class="roll"><span class="roll-sr">${s}</span>${[...t].map((c, i) => (/\d/.test(c)
    ? html`<span class="roll-d" key=${"d" + (t.length - i)} aria-hidden="true"><span class="roll-s" style=${{ "--d": c, transitionDelay: (t.length - 1 - i) * 40 + "ms" }}>${ROLL_DIGITS}</span></span>`
    : html`<span class="roll-c" key=${"c" + (t.length - i)} aria-hidden="true">${c}</span>`))}</span>`;
}
// The viewer's own player: tap the video to play or pause, a slim bar with a lime scrubber, time, sound and full screen.
const GV_PATHS = { vol: "M4 9.5h3.2L12 5.5v13l-4.8-4H4z M15.5 9a4 4 0 0 1 0 6 M18 6.5a7.5 7.5 0 0 1 0 11", mute: "M4 9.5h3.2L12 5.5v13l-4.8-4H4z M16 9.5l5 5 M21 9.5l-5 5", full: "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5" };
const GvIcon = ({ d }) => html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d=${d} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
function ViewerPlayer({ g }) {
  const wrap = useRef(null), vid = useRef(null), clock = useRef(null), scrub = useRef(null);
  const [paused, setPaused] = useState(false), [muted, setMuted] = useState(false), [pop, setPop] = useState(null);
  const ar = { "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1, "4:5": 4 / 5, "16:10": 16 / 10 }[g.ori] || 9 / 16;
  const src = g.poster ? g.video : g.video + "#t=0.1";
  const paint = () => {
    const v = vid.current, w = wrap.current; if (!v || !w) return;
    const d = v.duration || 0, p = d ? v.currentTime / d : 0, b = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
    w.style.setProperty("--p", p); w.style.setProperty("--b", d ? Math.min(1, b / d) : 0);
    if (clock.current) clock.current.textContent = fmtTime(v.currentTime) + " / " + fmtTime(d);
    scrub.current?.setAttribute("aria-valuenow", String(Math.round(p * 100)));
  };
  // It starts with sound; where the browser wants a tap first, it plays muted.
  useEffect(() => {
    const v = vid.current; if (!v) return;
    v.play().catch(() => { v.muted = true; v.play().catch(() => setPaused(true)); });
    let raf; const tick = () => { paint(); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const toggle = () => { const v = vid.current; if (!v) return; setPop((o) => ({ n: (o?.n || 0) + 1, icon: v.paused ? "play" : "pause" })); if (v.paused) v.play().catch(() => {}); else v.pause(); };
  const full = () => { const w = wrap.current; if (!w) return; if (document.fullscreenElement) document.exitFullscreen?.(); else w.requestFullscreen?.().catch(() => {}); };
  const seekTo = (f) => { const v = vid.current; if (!v || !v.duration) return; v.currentTime = Math.min(1, Math.max(0, f)) * v.duration; paint(); };
  const seekAt = (e) => { const r = e.currentTarget.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width); };
  useEffect(() => {
    const k = (e) => {
      if (e.target?.closest?.("input, textarea, select, button, [contenteditable]")) return;
      if (e.key === " ") { e.preventDefault(); toggle(); } else if (e.key === "m" || e.key === "M") { const v = vid.current; if (v) v.muted = !v.muted; } else if (e.key === "f" || e.key === "F") full();
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  return html`<div ref=${wrap} class=${"gv-player" + (paused ? " paused" : "")} style=${{ "--ar": ar }}>
    <video ref=${vid} class="gvid big" src=${src} poster=${g.poster || undefined} playsinline loop onClick=${toggle} onPlay=${() => setPaused(false)} onPause=${() => setPaused(true)} onVolumeChange=${(e) => setMuted(e.currentTarget.muted)} />
    <div class="gv-bar" onClick=${(e) => e.stopPropagation()}>
      <div ref=${scrub} class="gv-scrub" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"
        onPointerDown=${(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); seekAt(e); }} onPointerMove=${(e) => (e.buttons & 1) && seekAt(e)}
        onKeyDown=${(e) => { const v = vid.current; if (!v?.duration || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return; e.preventDefault(); e.stopPropagation(); seekTo((v.currentTime + (e.key === "ArrowRight" ? 5 : -5)) / v.duration); }}><i class="gv-buf" /><i class="gv-fill" /><i class="gv-knob" /></div>
      <span class="gv-time" ref=${clock}>00:00 / 00:00</span>
      <button class="gv-b" aria-label=${muted ? "Turn sound on" : "Mute"} onClick=${() => { const v = vid.current; if (v) v.muted = !v.muted; }}><${GvIcon} d=${muted ? GV_PATHS.mute : GV_PATHS.vol} /></button>
      <button class="gv-b" aria-label="Full screen" onClick=${full}><${GvIcon} d=${GV_PATHS.full} /></button>
    </div>
  </div>`;
}
// Grow from the card: the card that was clicked (it keeps focus) or the video's card in the grid, when on screen.
const gvMotionOk = () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const gvCardBox = (id) => {
  const a = document.activeElement, el = a?.dataset?.g === id ? a : document.querySelector(`.gcard[data-g="${CSS.escape(id)}"]`);
  if (!el) return null; const r = el.getBoundingClientRect();
  return r.width && r.height && r.bottom > 0 && r.top < window.innerHeight ? r : null;
};
// Keyframes that take the video from the card's box to its own place, cropped like the card was.
const gvFlip = (el, from) => {
  const to = el.getBoundingClientRect(); if (!to.width || !to.height) return null;
  const s = Math.max(from.width / to.width, from.height / to.height);
  const ix = Math.max(0, (to.width - from.width / s) / 2), iy = Math.max(0, (to.height - from.height / s) / 2);
  const dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2);
  return [{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${12 / s}px)` }, { transform: "none", clipPath: "inset(0px 0px round 0px)" }];
};
// Full-screen viewer for a gallery video: the video big over a blurred copy of itself, details on a glass panel,
// the arrow keys for the next or last one, Esc or Back to close. The address carries ?v=<id>, so a link opens it.
// Opened from a card, the video grows out of that card, and shrinks back into it on close.
/** A By creator video opened: it plays on the left; the right panel has its details, Recreate and Copy video ID, then
 *  the full breakdown and its frames (the filmstrip's contact sheets and the key frames). The recreate code is never
 *  shown: only the AI reads it, through MCP. */
function CreatorRefViewer({ r, onClose, onRecreate, onCopy, busy }) {
  const q = useAsync(() => api.creatorRef(r.id), [r.id]);
  const d = q.data ? { ...r, ...q.data } : r;
  const [tab, setTab] = useState("breakdown");
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  const tabs = [["breakdown", "Breakdown"], ["frames", "Frames"]];
  return html`<div class="gv crv" role="dialog" aria-modal="true" aria-label=${d.title} id="creator-ref-viewer" data-ref=${d.id}>
    <div class="gv-bg" aria-hidden="true">${d.poster && html`<img src=${d.poster} alt="" />`}</div>
    <div class="gv-stage" onClick=${(e) => e.target === e.currentTarget && onClose()}>
      <div class="gv-media">${d.video ? html`<${ViewerPlayer} g=${d} />` : html`<div class="mon-empty"><span class="t-small muted">The video is not ready yet.</span></div>`}</div>
    </div>
    <aside class="gv-side">
      <div class="gv-head"><${CreatorAv} h=${d.handle} /><div class="gv-who"><b>@${d.handle}</b><span>${fmtLen(d.seconds || 0)} · ${d.ori}${d.width ? ` · ${d.width}×${d.height}` : ""}</span></div><button class="gv-x" aria-label="Close" onClick=${onClose}><${Icon} name="x" size="18" /></button></div>
      <h2 class="gv-title">${d.title}</h2>
      <div class="gv-stats">${d.views && html`<span><${Icon} name="eye" size="14" />${d.views} views</span>`}<span><${Icon} name="refresh" size="14" />${d.recreates || 0} recreates</span></div>
      <div class="gv-actions">
        <${Btn} kind="lime" icon="spark" id="crv-recreate" disabled=${busy} onClick=${() => onRecreate(d)}>${busy ? "Opening…" : "Recreate"}<//>
        <button type="button" class="crv-id" id="crv-copy-id" title="Give this ID to your AI: it starts the edit with this video as the reference" onClick=${() => onCopy(d)}><span>Video ID</span><code>${d.id}</code><${Icon} name="copy" size="15" /></button>
      </div>
      <div class="crv-tabs" role="tablist">${tabs.map(([k, l]) => html`<button key=${k} type="button" role="tab" aria-selected=${tab === k} class=${tab === k ? "on" : ""} data-tab=${k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
      ${q.status === "loading" ? html`<${Skeleton} rows=${5} card=${false} />`
        : q.status === "error" ? html`<p class="t-small muted">${q.error?.message || "The details did not load."}</p>`
        : tab === "breakdown" ? (d.breakdown ? html`<${Breakdown} g=${{ id: d.id }} data=${{ status: "ready", breakdown: d.breakdown }} />` : html`<p class="t-small muted">Rendrr is still breaking this video down.</p>`)
        : html`<div class="crv-frames" id="crv-frames">
            ${d.sheets?.length > 0 && html`<p class="t-small muted">The whole video frame by frame, each frame labelled with its time.</p>${d.sheets.map((x, i) => html`<figure key=${i} class="crv-sheet"><img src=${x.url} alt=${`Frames ${x.from.toFixed(1)} to ${x.to.toFixed(1)} s`} loading="lazy" /><figcaption>${x.from.toFixed(1)}s to ${x.to.toFixed(1)}s</figcaption></figure>`)}`}
            ${d.frames?.length > 0 && html`<p class="t-small muted">Key frames</p><div class="crv-kf">${d.frames.map((f) => html`<figure key=${f.t}><img src=${f.url} alt=${`Frame at ${f.t} s`} loading="lazy" /><figcaption>${f.t.toFixed(1)}s</figcaption></figure>`)}</div>`}
            ${!d.sheets?.length && !d.frames?.length && html`<p class="t-small muted">No frames yet.</p>`}</div>`}
    </aside>
  </div>`;
}

function GalleryViewer({ g, list, onPick, onClose, like, recreate, unpublish, recreating, buy, save, forget, setPrice, saving }) {
  const i = list.findIndex((x) => x.id === g.id);
  const step = (d) => { if (i < 0 || list.length < 2) return; onPick(list[(i + d + list.length) % list.length]); };
  const root = useRef(null), media = useRef(null), closing = useRef(false), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const [grow] = useState(() => (gvMotionOk() ? { id: g.id, box: gvCardBox(g.id) } : null));
  const growing = !!(grow?.box && grow.id === g.id);
  React.useLayoutEffect(() => {
    const el = media.current?.firstElementChild; if (!growing || !el?.animate) return;
    const k = gvFlip(el, grow.box); if (k) el.animate(k, { duration: 480, easing: "cubic-bezier(.22,1,.36,1)" });
  }, []);
  const exit = () => {
    if (closing.current) return; closing.current = true;
    const el = media.current?.firstElementChild, box = gvMotionOk() && el?.animate ? gvCardBox(g.id) : null, k = box && gvFlip(el, box);
    if (!k) return onClose();
    const done = () => { if (alive.current) onClose(); };
    root.current?.classList.add("out");
    el.animate([k[1], k[0]], { duration: 340, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).finished.then(done, done);
  };
  useEffect(() => {
    const k = (e) => { if (e.target?.closest?.("input, textarea, select, [contenteditable]")) return; if (e.key === "Escape") exit(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  return html`<div ref=${root} class=${"gv" + (growing ? " grow" : "")} role="dialog" aria-modal="true" aria-label=${g.title}>
    <div class="gv-bg" aria-hidden="true">${g.poster ? html`<img key=${g.id} src=${g.poster} alt="" />` : g.video ? html`<video key=${g.id} src=${g.video} muted loop autoplay playsinline />` : null}</div>
    <div class="gv-stage" onClick=${(e) => e.target === e.currentTarget && exit()}>
      <div class="gv-media" key=${g.id} ref=${media}>${g.video ? html`<${ViewerPlayer} g=${g} />` : html`<${GalleryVideo} g=${g} big />`}</div>
      ${list.length > 1 && html`<button class="gv-nav prev" aria-label="Previous video" onClick=${() => step(-1)}><${Icon} name="chev" size="20" /></button><button class="gv-nav next" aria-label="Next video" onClick=${() => step(1)}><${Icon} name="chev" size="20" /></button>`}
    </div>
    <aside class="gv-side" key=${"s" + g.id}>
      <div class="gv-head"><span class="gava">${initials(g.author)}</span><div class="gv-who"><b>${g.author}</b><span>${fmtAgo(g.at)}</span></div><button class="gv-x" aria-label="Close" onClick=${exit}><${Icon} name="x" size="18" /></button></div>
      <h2 class="gv-title">${g.title}</h2>
      <div class="gv-stats"><span><${Icon} name="heart" size="14" /><${Roll} n=${g.likes} /> likes</span><span><${Icon} name="refresh" size="14" /><${Roll} n=${g.recreates || 0} /> recreates</span></div>
      ${!g.allowRecreate && html`<p class="t-small muted">The creator turned off using this one as a template.</p>`}
      <div class="gv-actions">
        <${ViewerPrice} key=${"p" + g.id} g=${g} busy=${recreating || saving} onUse=${recreate} onBuy=${buy} onSave=${save} onForget=${forget} onPrice=${(c) => setPrice(g, c)} />
        <div class="row" style="gap:8px"><${Btn} kind="secondary" icon="heart" className="grow" aria-pressed=${!!g.liked} onClick=${(e) => like(e, g)}>${g.liked ? "Liked" : "Like"} · <${Roll} n=${g.likes} /><//>${g.mine && html`<${Btn} kind="ghost" onClick=${() => unpublish(g)}>Remove from gallery<//>`}</div>
      </div>
      <${Breakdown} key=${"b" + g.id} g=${g} />
      ${list.length > 1 && html`<p class="gv-hint">Use ← and → to browse${g.video ? ", Space to pause" : ""}</p>`}
    </aside>
  </div>`;
}
// Explore cards: who published it (Rendrr's own presets carry Rendrr's seal), then on hover the title, views and likes
// and a full width Recreate button. Community authors show no seal: Rendrr does not verify them yet.
const SEAL_D = "M225.86,102.82c-3.77-3.94-7.67-8-9.14-11.57-1.36-3.27-1.44-8.69-1.52-13.94-.15-9.76-.31-20.82-8-28.51s-18.75-7.85-28.51-8c-5.25-.08-10.67-.16-13.94-1.52-3.56-1.47-7.63-5.37-11.57-9.14C146.28,23.51,138.44,16,128,16s-18.27,7.51-25.18,14.14c-3.94,3.77-8,7.67-11.57,9.14C88,40.64,82.56,40.72,77.31,40.8c-9.76.15-20.82.31-28.51,8S41,67.55,40.8,77.31c-.08,5.25-.16,10.67-1.52,13.94-1.47,3.56-5.37,7.63-9.14,11.57C23.51,109.72,16,117.56,16,128s7.51,18.27,14.14,25.18c3.77,3.94,7.67,8,9.14,11.57,1.36,3.27,1.44,8.69,1.52,13.94.15,9.76.31,20.82,8,28.51s18.75,7.85,28.51,8c5.25.08,10.67.16,13.94,1.52,3.56,1.47,7.63,5.37,11.57,9.14C109.72,232.49,117.56,240,128,240s18.27-7.51,25.18-14.14c3.94-3.77,8-7.67,11.57-9.14,3.27-1.36,8.69-1.44,13.94-1.52,9.76-.15,20.82-.31,28.51-8s7.85-18.75,8-28.51c.08-5.25.16-10.67,1.52-13.94,1.47-3.56,5.37-7.63,9.14-11.57C232.49,146.28,240,138.44,240,128S232.49,109.73,225.86,102.82Zm-52.2,6.84-56,56a8,8,0,0,1-11.32,0l-24-24a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32Z";
const Seal = () => html`<svg class="xc-seal" viewBox="0 0 256 256" width="15" height="15" fill="currentColor" role="img" aria-label="Verified"><path d=${SEAL_D} /></svg>`;
const XC_AV = ["var(--g-purple-card)", "var(--blue)", "var(--teal)", "var(--g-lime-card)"];
const avBg = (n) => { let h = 0; for (const ch of String(n || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % XC_AV.length; };
function ExPub({ rendrr, name }) {
  if (rendrr) return html`<span class="gauthor xc-pub xc-rendrr" data-pub="Rendrr"><${AppIcon} size=${26} /><b>Rendrr</b><${Seal} /></span>`;
  const i = avBg(name);
  return html`<span class="gauthor xc-pub" data-pub=${name} title=${name}><span class=${"gava xc-av" + (i >= 2 ? " dark" : "")} style=${{ background: XC_AV[i] }}>${initials(name)}</span><b>${name}</b></span>`;
}
// Explore's featured row: three big cards at the top. The first is the newest community video (tagged New, with a
// Recreate button), then the most liked one, then the Rendrr preset most videos were made with.
function ExFeatMedia({ f, live }) {
  if (!isReal(f.g?.video)) return html`<div class="xf-vid gvid-black" aria-hidden="true" />`;
  if (f.g?.video) return live ? html`<video class="xf-vid" src=${f.g.video} poster=${f.g.poster || undefined} muted loop autoplay playsinline />`
    : f.g.poster ? html`<img class="xf-vid" src=${f.g.poster} alt="" />` : html`<video class="xf-vid" src=${f.g.video + "#t=0.1"} muted playsinline preload="metadata" />`;
  return html`<${StyleVideo} s=${f.g ? f.g.style : f.s} ori="16:9" className="fill" />`;
}
function ExFeatured({ items }) {
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return html`<section class="xf" id="ex-featured" aria-label="Featured">${items.map((f, i) => html`<div key=${f.key} class=${"xf-card" + (i ? " small" : "")} data-feat=${f.key} role="button" tabindex="0" aria-label=${f.title} onClick=${f.open} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && f.open()}>
    <${ExFeatMedia} f=${f} live=${i === 0 && !still} />
    <div class="xf-ov">${f.isNew && html`<span class="xf-new">New</span>`}<h3>${f.title}</h3>${f.line && html`<p>${f.line}</p>`}
      ${i === 0 && html`<button type="button" class="xf-btn" id="feat-recreate" onClick=${(e) => { e.stopPropagation(); f.recreate(e); }}><${Icon} name=${f.buy ? "zap" : "spark"} size="16" />${f.buy || "Recreate this style"}</button>`}</div>
  </div>`)}</section>`;
}
const ExFeaturedSkeleton = () => html`<div class="xf" aria-hidden="true">${[0, 1, 2].map((i) => html`<div key=${i} class="skeleton xf-card" />`)}</div>`;
function HomePage() { return html`<${ExploreFeed} />`; }
// Explore's two sides, as one sliding switch: Rendrr presets (Rendrr's own styles, free for everyone to use) and
// Community (videos people published, ready to recreate). It sits on the right of the page title.
const EXPLORE_SIDES = [
  { value: "presets", label: "Rendrr presets", sub: "Made by Rendrr. Anyone can use them." },
  { value: "community", label: "Community", sub: "Templates people published. Most are free; Premium ones are the creators' best." },
];
function ExploreSwitch({ value, onChange }) {
  const at = Math.max(0, EXPLORE_SIDES.findIndex((o) => o.value === value));
  const key = (e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const n = EXPLORE_SIDES[e.key === "ArrowRight" ? 1 : 0]; onChange(n.value); e.currentTarget.parentElement.querySelectorAll("button")[e.key === "ArrowRight" ? 1 : 0]?.focus(); } };
  return html`<div class="ex-switch" role="tablist" aria-label="Which presets" id="explore-switch" data-side=${value}>
    <span class="ex-thumb" aria-hidden="true" style=${{ transform: "translateX(" + at * 100 + "%)" }} />
    ${EXPLORE_SIDES.map((o, i) => html`<button key=${o.value} type="button" role="tab" id=${"side-" + o.value} title=${o.sub} aria-selected=${i === at} tabindex=${i === at ? 0 : -1} class=${i === at ? "on" : ""} onClick=${() => onChange(o.value)} onKeyDown=${key}>${o.label}</button>`)}
  </div>`;
}
// The side picked last, kept while moving between Explore and its categories (a menu link that asks for a side sets it too).
let exSide = null;
if (typeof window !== "undefined") window.addEventListener("rendrr:explore-side", (e) => { if (e.detail === "community" || e.detail === "presets") exSide = e.detail; });
// Explore: "Make edits in one click", three animated steps. Add footage opens the same flow as the header button.
function OneClick() {
  const { openAdd } = useApp();
  const toWall = () => document.querySelector("#style-wall, #explore-wall")?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  const step = (id, art, t, p, onClick) => html`<button type="button" class="oc-c" id=${id} onClick=${onClick}>${art}<h3>${t}</h3><p>${p}</p></button>`;
  return html`<section class="oc" aria-labelledby="oc-title"><h2 class="t-title" id="oc-title">Make edits in one click</h2><p>Hundreds of styles from Rendrr and the community. Or tell your AI exactly what you want.</p>
    <div class="oc-3">
      ${step("oc-add", html`<div class="oc-art a1" aria-hidden="true"><div class="dz"><${Icon} name="upload" size="26" /><b>ADD FOOTAGE</b><small>from Drive or your computer</small></div><i class="fly" /></div>`, "Add footage", "Upload it, or bring it in from Google Drive.", () => openAdd())}
      ${step("oc-style", html`<div class="oc-art a2" aria-hidden="true"><i class="c1" /><i class="c2 mid" /><i class="c3" /><span class="cur"><${Icon} name="hand" size="30" /></span></div>`, "Choose a style", "Pick a reference or a template from Explore.", toWall)}
      ${step("oc-get", html`<div class="oc-art a3" aria-hidden="true"><div class="ocf"><${StyleVideo} s=${OC_LOOK} ori="16:9" className="fill" /><div class="capline"><span>GET</span> <span>THE</span> <span>EDIT</span></div></div></div>`, "Get the edit", "Your AI edits it. Rendrr renders it on your computer.", toWall)}
    </div></section>`;
}
const OC_LOOK = { ori: ["16:9"], type: "raw", captionLook: "clean" };
// Explore: what people ask their AI to do with Rendrr (examples, not anyone's data). Every card leads to the MCP page.
const CW_CARDS = [["Cut a 40 minute podcast into 10 shorts", "clipping", ["Shorts", "monitor"], ["Podcast", "mic"]], ["Add captions that pop on every word", "talking-head", ["Captions", "cc"], ["Talking head", "user"]], ["B-roll on the exact words, no flashes", "documentary", ["B-roll", "film"], ["Ads", "zap"]], ["Match the look of a photo you love", "cinematic", ["Color", "spark"], ["Any video", "image"]], ["Remove every um and long pause", "listicle", ["Editing", "scissors"], ["Talking head", "user"]], ["Recreate a reference ad with my footage", "ugc-ad", ["Reference", "copy"], ["Ads", "zap"]], ["Motion graphics titles for a SaaS demo", "motion-graphics", ["Graphics", "layers"], ["Motion", "layers"]], ["Reframe a wide video to 9:16", "split-screen", ["Reframe", "monitor"], ["Shorts", "monitor"]]];
function ClaudeShowcase() {
  const { go } = useNav();
  return html`<section class="cw" id="claude-showcase" aria-labelledby="cw-title">
    <h2 class="cw-t" id="cw-title"><span>Claude</span><span class="cw-logo"><${BrandLogo} brand="claude" size=${64} bare /></span><span>Rendrr</span></h2>
    <p class="cw-s">Edit with your AI, render on your computer</p>
    <div class="row cw-btns"><${Btn} icon="link" id="cw-connect" onClick=${() => go("/connect")}>Connect Rendrr<//><${Btn} kind="secondary" id="cw-cases" onClick=${() => go("/connect")}>Explore use cases<//></div>
    <div class="cw-grid">${CW_CARDS.map(([t, type, a, b]) => html`<button type="button" key=${t} class="cw-c" onClick=${() => go("/connect")}><${StyleVideo} s=${{ ori: ["16:9"], type, captionLook: "bold" }} ori="16:9" className="fill" /><div class="t"><b>${t}</b><span class="tg"><span><${Icon} name=${a[1]} size="13" />${a[0]}</span><span><${Icon} name=${b[1]} size="13" />${b[0]}</span></span></div></button>`)}</div>
    <${Btn} kind="secondary" size="sm" className="cw-all" id="cw-all" onClick=${() => go("/connect")}>See all<${Icon} name="chev" size="14" /><//>
  </section>`;
}
// The whole card plays its video while the pointer is on it (the details sit over the video and would block its own hover).
const xcPlay = (e) => { const v = e.currentTarget.querySelector("video.gvid"); if (v) { v.muted = true; v.play().catch(() => {}); } };
const xcStop = (e) => { const v = e.currentTarget.querySelector("video.gvid"); if (v) { v.pause(); v.currentTime = 0; } };
const MV_EXTRA = [["Captions that pop", "Two words at a time, the spoken word lights up.", "talking-head", "/projects"], ["B-roll on the words", "Every clip starts on its word and keeps moving.", "documentary", "/projects"], ["Match a look", "Grade every clip from one photo you like.", "cinematic", "/projects"]];
const EX_SUB = "Hover a video to see who made it. Tap Recreate to use its style on your footage.";
// Explore (no category): featured row, Make edits in one click, then the EXPLORE wall (a grid of wide cards) and Claude
// with Rendrr. A category from the header (Talking head, Ads...) is the same page in place: its name and line on top
// and a dense wall of tall cards, nothing else. The switch on the right picks Rendrr presets or Community on both.
// Explore's Short form chips, as in the mock. Each one filters the published videos by what they are (style type) or
// where they are for (platform); Viral edits shows the most watched first.
const SF_CHIPS = [
  ["clipping", "Clipping", (g) => ["clipping", "listicle", "tier-ranking"].includes(g.style?.type)],
  ["instagram", "Instagram Reel", (g) => (g.platforms || []).includes("instagram")],
  ["tiktok", "TikTok", (g) => (g.platforms || []).includes("tiktok")],
  ["youtube", "YouTube Shorts", (g) => (g.platforms || []).includes("youtube") && g.ori === "9:16"],
  ["ads", "Short-form ads", (g) => ["cinematic", "before-after", "ugc-ad"].includes(g.style?.type)],
  ["brainrot", "Brainrot", (g) => g.style?.type === "brainrot"],
  ["talking-head", "Talking heads", (g) => ["talking-head", "greenscreen"].includes(g.style?.type)],
  ["podcast", "Podcasts", (g) => g.style?.type === "podcast-clip"],
  ["ugc", "UGC", (g) => ["ugc-ad", "text-story"].includes(g.style?.type)],
  ["split-screen", "Split screen", (g) => g.style?.type === "split-screen"],
  ["animation", "2D animation", (g) => ["motion-graphics", "slideshow"].includes(g.style?.type)],
  ["viral", "Viral edits", () => true],
];
/** Admins: a reference video from their library onto the By creator page. Rendrr breaks it down once (frames, style
 *  file); everyone who presses Recreate, or gives its id to their AI, gets a copy as their reference. */
function AddCreatorRefModal({ onClose, onAdded }) {
  const toast = useToast();
  const vq = useAsync(() => api.listVideos().then((l) => (l || []).filter((v) => v.kind === "reference" && v.status === "ready" && !v.deletedAt)), []);
  const [videoId, setVideoId] = useState(""); const [h, setH] = useState(CREATORS[0]); const [title, setTitle] = useState(""); const [views, setViews] = useState(""); const [busy, setBusy] = useState(false);
  const vids = vq.data || [];
  useEffect(() => { if (!videoId && vids[0]) { setVideoId(vids[0].id); if (!title) setTitle(vids[0].name.replace(/^[^:]{1,40}:\s*/, "")); } }, [vids.length]);
  const go_ = async () => { if (!videoId || !h.trim() || !title.trim()) return; setBusy(true); try { const r = await api.adminAddCreatorRef({ videoId, handle: h.trim(), title: title.trim(), views: views.trim() || undefined }); toast("On the By creator page. Rendrr is breaking it down.", { icon: "check", tone: "brand" }); onAdded(r); } catch (e) { toast(e.message); setBusy(false); } };
  return html`<${Modal} title="Add a creator video" onClose=${onClose} footer=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="acr-go" disabled=${busy || !videoId || !title.trim()} onClick=${go_}>${busy ? "Adding…" : "Add to By creator"}<//>`}>
    <div class="col" style="gap:12px">
      <p class="t-small muted">Upload the video to your library as a reference first. It is broken down once into frames and a style file; people who press Recreate, or give its ID to their AI, get a copy as their reference.</p>
      <${Field} id="acr-video" label="Reference video">${vq.status === "loading" ? html`<${Skeleton} h=${36} />` : vids.length ? html`<select id="acr-video" class="input" value=${videoId} onChange=${(e) => setVideoId(e.target.value)}>${vids.map((v) => html`<option key=${v.id} value=${v.id}>${v.name}</option>`)}</select>` : html`<p class="t-small muted">No ready reference videos in your library yet.</p>`}<//>
      <${Field} id="acr-handle" label="Creator"><input id="acr-handle" class="input" list="acr-creators" value=${h} onInput=${(e) => setH(e.target.value)} /><datalist id="acr-creators">${CREATORS.map((c) => html`<option key=${c} value=${c} />`)}</datalist><//>
      <${Field} id="acr-title" label="Title"><input id="acr-title" class="input" maxlength="200" value=${title} onInput=${(e) => setTitle(e.target.value)} /><//>
      <${Field} id="acr-views" label="Views (optional)"><input id="acr-views" class="input" maxlength="20" placeholder="1.2M" value=${views} onInput=${(e) => setViews(e.target.value)} /><//>
    </div><//>`;
}

function ExploreFeed({ types, embedded, title = "Explore", sub, bare, match, long, byCreator }) {
  const { go } = useNav(); const toast = useToast(); const { requireUser, user, openAdd } = useApp();
  // Rendrr presets is the default; a link to a published video (?v=) or ?side=community opens the community side.
  const hasSwitch = !embedded && !bare && !byCreator;
  const home = !embedded && !bare && !byCreator && !types; // Explore itself, not a category page
  const shape = home ? "16:9" : "9:16"; // the wall's card shape: wide on Explore, tall on a category
  const [side, setSide] = useState(() => { if (!hasSwitch || typeof window === "undefined") return "community"; const p = new URL(window.location.href).searchParams; return p.get("v") || p.get("side") === "community" ? "community" : exSide || "presets"; });
  useEffect(() => { if (!hasSwitch) return; const on = (e) => (e.detail === "community" || e.detail === "presets") && setSide(e.detail); window.addEventListener("rendrr:explore-side", on); return () => window.removeEventListener("rendrr:explore-side", on); }, [hasSwitch]);
  useEffect(() => { if (!hasSwitch) return; exSide = side; const u = new URL(window.location.href); const want = side === "community" ? "community" : null; if (u.searchParams.get("side") === want) return; if (want) u.searchParams.set("side", want); else u.searchParams.delete("side"); window.history.replaceState(null, "", u); }, [side]);
  const onCommunity = !hasSwitch || side === "community";
  const q = useAsync(() => api.listGallery(), []); const fq = useAsync(() => api.getStyleFilters(), []);
  const sq = useAsync(() => (home ? api.listStyles() : Promise.resolve([])), [home]);
  // By creator videos Rendrr broke down (Recreate opens an edit with one as its reference; its id is for your AI).
  const rq = useAsync(() => (home || byCreator ? api.listCreatorRefs().catch(() => []) : Promise.resolve([])), [home, byCreator]);
  const [addRef, setAddRef] = useState(false); const [openRef, setOpenRef] = useState(null);
  const recreateRef = (r) => requireUser(async () => {
    if (recreate) return; setRecreate(r.id);
    try { const p = await api.recreateCreatorRef(r.id); go("/editor/" + p.id); }
    catch (err) { toast(err.message); setRecreate(null); }
  });
  const copyRef = (r) => { copyText(r.id); toast(`Video ID copied: ${r.id}. Give it to Claude: "Use ${r.id} as my reference and start the edit."`, { icon: "check", tone: "brand" }); };
  const removeRef = async (r) => { if (!window.confirm(`Take "${r.title}" off the By creator page?`)) return; try { await api.adminRemoveCreatorRef(r.id); rq.setData((d) => (d || []).filter((x) => x.id !== r.id)); } catch (er) { toast(er.message); } };
  const [ori, setOri] = useState("All"); const [plat, setPlat] = useState("all"); const [sort, setSort] = useState("trending"); const [mine, setMine] = useState(false);
  const [open, setOpen] = useState(null); const [publish, setPublish] = useState(false); const [recreate, setRecreate] = useState(null); const [limit, setLimit] = useState(60);
  const [exPlat, setExPlat] = useState("all"); const [exAuthor, setExAuthor] = useState(null); const connect = useConnect();
  const [price, setPrice] = useState("all"); const [soon, setSoon] = useState(null); const [saving, setSaving] = useState(null); const [npStyle, setNpStyle] = useState(null);
  // The open video lives in the address (?v=<id>): Back closes it and a shared link opens it. shownRef = the videos on screen, for the arrow keys.
  const shownRef = useRef([]); const pushed = useRef(false);
  useEffect(() => { const u = new URL(window.location.href); const cur = u.searchParams.get("v"); const want = open?.id || null; if (cur === want) return; if (want) u.searchParams.set("v", want); else u.searchParams.delete("v"); if (want && !cur) { window.history.pushState(null, "", u); pushed.current = true; } else window.history.replaceState(null, "", u); }, [open?.id]);
  useEffect(() => { const onPop = () => { const id = new URL(window.location.href).searchParams.get("v"); pushed.current = false; setOpen(id ? (shownRef.current.find((x) => x.id === id) || (q.data || []).find((x) => x.id === id) || null) : null); }; window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop); }, [q.data]);
  useEffect(() => { const id = new URL(window.location.href).searchParams.get("v"); if (id && q.data && !open) { const g = q.data.find((x) => x.id === id); if (g) setOpen(g); } }, [q.data]);
  const closeOpen = () => { if (pushed.current) { pushed.current = false; window.history.back(); } else setOpen(null); };
  useEffect(() => { setLimit(60); }, [sort, mine, types, price]);
  const plats = fq.data?.platforms || [];
  const like = (e, g) => { e.stopPropagation(); requireUser(async () => { try { const u = await api.likeGalleryItem(g.id); q.setData((d) => d.map((i) => (i.id === g.id ? { ...i, ...u } : i))); if (open?.id === g.id) setOpen((o) => ({ ...o, ...u })); } catch (er) { toast(er.message); } }); };
  // Recreate: straight into the editor on an edit that waits for your footage, this video attached as its reference.
  const startRecreate = (e, g) => {
    e?.stopPropagation(); if (!g.allowRecreate) { toast("The creator turned off using this one as a template."); return; }
    if (!canUse(g)) { buy(e, g); return; }
    requireUser(async () => {
      if (recreate) return; setRecreate(g.id); setOpen(null);
      // A free template goes into the library as it is used, so it is there next time.
      if (!g.mine && !g.saved) api.getMarketTemplate(g.id).then((r) => r?.item && patchItem(r.item)).catch(() => {});
      try { const p = await api.createProject({ waiting: true, reference: { kind: "recipe", id: g.id, name: g.title }, aspect: g.ori, name: "Recreate: " + g.title }); api.countRecreate(g.id); go("/editor/" + p.id); }
      catch (err) { toast(err.message); setRecreate(null); }
    });
  };
  const patchItem = (u) => { q.setData((d) => (d || []).map((i) => (i.id === u.id ? { ...i, ...u } : i))); setOpen((o) => (o?.id === u.id ? { ...o, ...u } : o)); };
  // Buy: checkout opens once a payment provider is connected; until then the server says premium-soon and nothing is charged.
  const buy = (e, g) => { e?.stopPropagation(); requireUser(async () => { try { const r = await api.getMarketTemplate(g.id); if (r?.item) patchItem(r.item); toast("In your library", { icon: "check", tone: "brand" }); } catch (er) { if (er.code === "premium-soon" || er.status === 402) setSoon(g); else toast(er.message); } }); };
  const save = (e, g) => { e?.stopPropagation(); requireUser(async () => { setSaving(g.id); try { const r = await api.getMarketTemplate(g.id); if (r?.item) patchItem(r.item); toast("Saved to your templates", { icon: "check", tone: "brand" }); } catch (er) { if (er.code === "premium-soon" || er.status === 402) setSoon(g); else toast(er.message); } finally { setSaving(null); } }); };
  const forget = async (g) => { setSaving(g.id); try { await api.forgetTemplate(g.id); patchItem({ id: g.id, saved: false, gets: Math.max(0, (g.gets || 1) - 1) }); toast("Taken out of your templates"); } catch (er) { toast(er.message); } finally { setSaving(null); } };
  const setItemPrice = async (g, cents) => { setSaving(g.id); try { const u = await api.setTemplatePrice(g.id, cents); patchItem(u); toast(cents ? "Price set to " + priceLabel(u) : "It is free now", { icon: "check", tone: "brand" }); } catch (er) { toast(er.message); } finally { setSaving(null); } };
  const unpublish = async (g) => { try { await api.unpublishFromGallery(g.id); q.setData((d) => d.filter((i) => i.id !== g.id)); setOpen(null); toast("Removed from the gallery"); } catch (er) { toast(er.message); } };
  // How many community videos were made with each Rendrr preset (shown on the preset's card).
  const counts = useMemo(() => { const m = {}; for (const g of q.data || []) if (g.styleId) m[g.styleId] = (m[g.styleId] || 0) + 1; return m; }, [q.data]);
  // The featured row, from real data: newest community video, most liked one, and the preset most videos use.
  const feat = (() => {
    if (!home || q.status === "loading" || sq.status === "loading") return null; // both answered (an error or empty list counts)
    const list = q.data || []; const score = (g) => g.likes * 3 + g.views / 100;
    const pickFrom = (arr) => { const v = arr.filter((g) => g.video); return v.length ? v : arr; };
    const newest = [...pickFrom(list)].sort((a, b) => b.at - a.at)[0];
    const top = [...pickFrom(list.filter((g) => g !== newest))].sort((a, b) => score(b) - score(a))[0];
    const presets = (sq.data || []).filter((s) => !s.mine).map((s, i) => ({ s, i })).sort((a, b) => (counts[b.s.id] || 0) - (counts[a.s.id] || 0) || a.i - b.i).map((x) => x.s);
    const fromG = (g, isNew) => ({ key: "g" + g.id, g, title: g.title, line: g.style?.vibe || "By " + (g.mine && user ? "you" : g.author), isNew, buy: canUse(g) ? null : "Buy · " + priceLabel(g), open: () => setOpen(g), recreate: (e) => startRecreate(e, g) });
    const fromS = (s) => ({ key: "s" + s.id, s, title: s.name, line: s.vibe, open: () => requireUser(() => setNpStyle(s.id)), recreate: () => requireUser(() => setNpStyle(s.id)) });
    const out = [newest && fromG(newest, true), top && fromG(top, false)].filter(Boolean);
    for (const s of presets) { if (out.length >= 3) break; out.push(fromS(s)); }
    return out.slice(0, 3);
  })();
  const actions = html`<${Btn} kind=${mine ? "primary" : "secondary"} size="sm" icon="user" id="gallery-mine" aria-pressed=${mine} onClick=${() => requireUser(() => setMine((m) => !m))}>My videos<//><${Btn} size="sm" icon="globe" id="publish-video" onClick=${() => requireUser(() => setPublish(true))}>Publish a video<//>`;
  const sortSeg = html`<${Dropdown} id="sort-dd" left value=${sort} options=${[{ value: "trending", label: "Trending" }, { value: "newest", label: "Newest" }, { value: "recreated", label: "Most recreated" }]} onChange=${setSort} />`;
  const gCard = (g, shp = shape) => html`<div key=${g.id} class="gcard vc xc" role="button" tabindex="0" data-g=${g.id} data-ori=${shp} data-shape=${g.ori} aria-label=${g.title} onClick=${() => setOpen(g)} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && setOpen(g)} onMouseEnter=${xcPlay} onMouseLeave=${xcStop}>
    <${OnScreen} className="vc-m"><${GalleryVideo} g=${g.video ? g : { ...g, ori: shp }} /><//><i class="vc-sh" aria-hidden="true" />${isPaid(g) && html`<span class="vc-price"><${PriceTag} g=${g} /></span>`}
    <div class="gtop"><${ExPub} name=${g.mine && user ? "You" : g.author} /></div>
    <div class="gbot vc-bot"><b class="vc-ti">${g.title}</b>
      <div class="vc-st"><span class="vc-views" title="Views"><${Icon} name="eye" size="16" />${fmtK(g.views || 0)}</span><button class=${"glike vc-lk" + (g.liked ? " on" : "")} aria-pressed=${!!g.liked} aria-label="Like" onClick=${(e) => like(e, g)}><${Icon} name=${g.liked ? "heartFill" : "heart"} size="16" /><${Roll} n=${g.likes} /></button></div>
      <div class="vc-row">${canUse(g) ? html`<button type="button" class="grec vc-rec" data-recreate=${g.id} disabled=${recreate === g.id} onClick=${(e) => startRecreate(e, g)}><${Icon} name="spark" size="16" />${recreate === g.id ? "Opening…" : "Recreate"}</button>` : html`<button type="button" class="grec vc-rec buy" data-buy=${g.id} onClick=${(e) => buy(e, g)}><${Icon} name="zap" size="16" />Buy · ${priceLabel(g)}</button>`}</div></div>
  </div>`;
  const modals = html`${openRef && html`<${CreatorRefViewer} r=${openRef} onClose=${() => setOpenRef(null)} onRecreate=${recreateRef} onCopy=${copyRef} busy=${recreate === openRef.id} />`}${open && html`<${GalleryViewer} g=${open} list=${shownRef.current} onPick=${setOpen} onClose=${closeOpen} like=${like} recreate=${startRecreate} unpublish=${unpublish} recreating=${recreate === open.id} buy=${buy} save=${save} forget=${forget} setPrice=${setItemPrice} saving=${saving === open.id} />`}
    ${soon && html`<${PremiumSoonModal} g=${soon} onClose=${() => setSoon(null)} />`}
    ${npStyle && html`<${NewProjectModal} styleId=${npStyle} onClose=${() => setNpStyle(null)} onCreated=${(p) => { setNpStyle(null); go("/editor/" + p.id); }} />`}
    ${publish && html`<${PublishModal} plats=${plats} onClose=${() => setPublish(false)} onPublished=${(g) => { q.setData((d) => [g, ...(d || [])]); setPublish(false); setMine(true); }} />`}`;
  // Explore itself, as in the approved mock: the launch banner, New on Rendrr, the launch deals, Claude with Rendrr MCP,
  // Short form and By creator (each a wall that fades into its "View all"), then the footer.
  if (home || byCreator) {
    const list = q.data || []; shownRef.current = list;
    const presets = (sq.data || []).filter((s) => !s.mine);
    const mv = [...(feat || []).map((f) => ({ key: f.key, title: f.title, line: f.line, isNew: f.isNew, open: f.open, media: html`<${OnScreen} className="mv-ph"><${ExFeatMedia} f=${f} live=${false} /><//>` })),
      ...MV_EXTRA.map(([t, p, type, to]) => ({ key: t, title: t, line: p, open: () => go(to), media: html`<${OnScreen} className="mv-ph"><${StyleVideo} s=${{ ori: ["16:9"], type, captionLook: "bold" }} ori="16:9" className="fill" /><//>` }))];
    const pCard = (st) => html`<div key=${"p" + st.id} class="gcard vc xc pcard" role="button" tabindex="0" data-ori=${st.ori?.[0] || "9:16"} aria-label=${st.name} onClick=${() => requireUser(() => setNpStyle(st.id))} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && requireUser(() => setNpStyle(st.id))}>
      <${OnScreen} className="vc-m"><${StyleVideo} s=${st} ori=${st.ori?.[0]} className="fill" /><//><i class="vc-sh" aria-hidden="true" />
      <div class="gtop"><${ExPub} rendrr /></div>
      <div class="gbot vc-bot"><b class="vc-ti">${st.name}</b><div class="vc-st"><span class="vc-views">${counts[st.id] ? fmtK(counts[st.id]) + " videos" : st.vibe || "Rendrr preset"}</span></div>
        <div class="vc-row"><button type="button" class="grec vc-rec" onClick=${(e) => { e.stopPropagation(); requireUser(() => setNpStyle(st.id)); }}><${Icon} name="spark" size="16" />Recreate</button></div></div>
    </div>`;
    const wallOf = (items, render, n = 24, cols = 6) => html`<${Masonry} items=${items.slice(0, n)} oriOf=${(x) => (Array.isArray(x.ori) ? x.ori[0] : x.ori) || "9:16"} colWidth=${150} gap=${12} cols=${cols} render=${render} />`;
    const chip = SF_CHIPS.find(([id]) => id === exPlat);
    const sfList = exPlat === "viral" ? [...list].sort((a, b) => (b.views || 0) - (a.views || 0)) : list.filter((g) => !chip || chip[2](g));
    // By creator, as the mock: every creator we have a photo of (by username), then anyone else who published. Real
    // published videos come first with their real frames; the mock's sample videos follow, black (they have no file).
    const handle = (a) => String(a || "").replace(/^@/, "");
    const refs = rq.data || [];
    const authors = [...new Set([...CREATORS, ...refs.map((r) => r.handle), ...list.filter((g) => g.author && !g.mine).map((g) => handle(g.author))])];
    const crItems = [...refs.filter((r) => !exAuthor || r.handle === exAuthor).map((r) => ({ r, ori: r.ori })), ...list.filter((g) => g.author && (!exAuthor || handle(g.author) === exAuthor)).map((g) => ({ g, ori: g.ori })),
      ...CR_SAMPLES.filter((x) => !exAuthor || x[0] === exAuthor).map((x) => ({ s: x, ori: x[1] }))];
    const pickCreator = (h) => setExAuthor((cur) => (cur === h ? null : h));
    const loading = q.status === "loading" || rq.status === "loading";
    // By creator (its own page, from Templates): the creators as pills, then everything they published.
    if (byCreator) return html`<div class="col bycr" style="gap:0;width:100%">
      <${Marquee} className="crx-mq" label="Creator">${(dup) => html`<button key=${"all" + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${!exAuthor} class=${"crt-p crx-all" + (!exAuthor ? " on" : "")} onClick=${() => setExAuthor(null)}><i class="crt-av all"><${Icon} name="usersThree" size="15" /></i><span>All creators</span></button>${authors.map((a) => html`<button key=${a + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${exAuthor === a} class=${"crt-p" + (exAuthor === a ? " on" : "")} data-xcr=${a} onClick=${() => setExAuthor(a)}><${CreatorAv} h=${a} /><span>@${a}</span></button>`)}`}<//>
      ${loading ? html`<${MasonrySkeleton} n=${15} />` : crItems.length ? html`<div class="crx-g">${wallOf(crItems, (x) => (x.r ? html`<${CreatorRefCard} key=${"r" + x.r.id} r=${x.r} onCreator=${pickCreator} onOpen=${setOpenRef} onRecreate=${recreateRef} onCopy=${copyRef} busy=${recreate === x.r.id} admin=${!!user?.admin} onRemove=${removeRef} />` : x.g ? gCard(x.g, x.g.ori) : html`<${CreatorCard} key=${"s" + CR_SAMPLES.indexOf(x.s)} s=${x.s} onCreator=${pickCreator} onRecreate=${() => requireUser(() => openAdd())} />`), 90, 5)}</div>` : html`<${EmptyState} icon="usersThree" title="Nothing from this creator yet" text="Pick another creator, or see them all." />`}
      ${user?.admin && html`<div class="row" style="justify-content:flex-end;margin:4px 0 12px"><${Btn} size="sm" kind="secondary" icon="plus" id="add-creator-ref" onClick=${() => setAddRef(true)}>Add a creator video<//></div>`}
      ${modals}
      ${addRef && html`<${AddCreatorRefModal} onClose=${() => setAddRef(false)} onAdded=${(r) => { rq.setData((d) => [r, ...(d || [])]); setAddRef(false); setExAuthor(r.handle); }} />`}
    </div>`;
    return html`<div class="page wide ex-page ex-home" data-ex="home">
      <${LaunchBanner} />
      <${NewOnRendrr} items=${mv} />
      <${LaunchDeals} />
      <${ClaudeMcp}><${FadeWall} id="cl-more" className="cl-pv" label="Connect Rendrr MCP" onMore=${() => connect("claude")}>${presets.length ? wallOf(presets, pCard, 20, 5) : html`<${MasonrySkeleton} n=${10} />`}<//><//>
      <section class="exs" id="ex-short" aria-labelledby="exs-sf"><div class="r31-h"><h2 id="exs-sf">Short form</h2></div>
        <${Marquee} className="exp-mq" label="Short form">${(dup) => html`<button key=${"all" + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${exPlat === "all"} class=${exPlat === "all" ? "on" : ""} onClick=${() => setExPlat("all")}><${Icon} name="grid" size="22" />All</button>${SF_CHIPS.map(([id, l]) => html`<button key=${id + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${exPlat === id} class=${exPlat === id ? "on" : ""} onClick=${() => setExPlat(id)}><${SfIcon} name=${l} />${l}</button>`)}`}<//>
        <${FadeWall} id="sf-more" label="View all short form" onMore=${() => go("/short-form")}>${loading ? html`<${MasonrySkeleton} n=${10} />` : sfList.length ? html`<div class="sf-even">${sfList.slice(0, 18).map((g) => gCard(g, "9:16"))}</div>` : presets.length ? html`<div class="sf-even">${presets.slice(0, 18).map(pCard)}</div>` : html`<${EmptyState} icon="globe" title="Nothing here yet" text="Publish a finished edit and it shows up here." />`}<//></section>
      <section class="exs" id="ex-creators" aria-labelledby="exs-cr"><div class="r31-h"><h2 id="exs-cr">By creator</h2></div>
        <${Marquee} className="crx-mq" label="Creator">${(dup) => html`<button key=${"all" + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${!exAuthor} class=${"crt-p crx-all" + (!exAuthor ? " on" : "")} onClick=${() => setExAuthor(null)}><i class="crt-av all"><${Icon} name="usersThree" size="15" /></i><span>All creators</span></button>${authors.map((a) => html`<button key=${a + dup} type="button" role="tab" tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${exAuthor === a} class=${"crt-p" + (exAuthor === a ? " on" : "")} data-xcr=${a} onClick=${() => setExAuthor(a)}><${CreatorAv} h=${a} /><span>@${a}</span></button>`)}`}<//>
        <${FadeWall} id="cr-more" label="View all creators" onMore=${() => go("/creators")}>${loading ? html`<${MasonrySkeleton} n=${10} />` : crItems.length ? html`<div class="crx-g">${wallOf(crItems, (x) => (x.r ? html`<${CreatorRefCard} key=${"r" + x.r.id} r=${x.r} onCreator=${pickCreator} onOpen=${setOpenRef} onRecreate=${recreateRef} onCopy=${copyRef} busy=${recreate === x.r.id} admin=${!!user?.admin} onRemove=${removeRef} />` : x.g ? gCard(x.g, x.g.ori) : html`<${CreatorCard} key=${"s" + CR_SAMPLES.indexOf(x.s)} s=${x.s} onCreator=${pickCreator} onRecreate=${() => requireUser(() => openAdd())} />`), 24, 5)}</div>` : html`<${EmptyState} icon="usersThree" title="Nothing from this creator yet" text="Pick another creator, or see them all." />`}<//></section>
      <${SiteFooter} />
      ${modals}
    </div>`;
  }
  return html`<div class=${embedded || bare ? "col" : "page wide ex-page"} style=${embedded || bare ? "gap:16px;width:100%" : ""} data-ex=${home ? "home" : "cat"}>
    ${home && html`${feat ? (feat.length ? html`<${ExFeatured} items=${feat} />` : null) : html`<${ExFeaturedSkeleton} />`}<${OneClick} />`}
    ${bare ? null : embedded ? html`<div class="row between">${sortSeg}<div class="row">${actions}</div></div>` : html`<div class="ex-head" id="ex-head">
      <div class="ex-hl"><h1 class="t-title" id="ex-title">${title}</h1><p class="ex-sl" id="ex-sub">${sub || EX_SUB}</p></div>
      ${hasSwitch && html`<${ExploreSwitch} value=${side} onChange=${setSide} />`}
    </div>
    ${onCommunity && html`<div class="ex-tools"><div class="row wrap" style="gap:8px">${sortSeg}<div id="price-filter"><${Seg} size="sm" value=${price} options=${[{ value: "all", label: "All" }, { value: "free", label: "Free" }, { value: "premium", label: "Premium" }]} onChange=${setPrice} /></div></div><div class="row wrap" style="gap:8px">${actions}</div></div>`}`}
    ${!onCommunity && html`<div id="rendrr-presets"><${StylePacks} rendrrOnly hideFilters fixedTypes=${types} shape=${shape} counts=${counts} /></div>`}
    ${onCommunity && html`<${Async} q=${q} skeleton=${html`<div class=${"ex-wall " + (home ? "home" : "cat")}>${Array.from({ length: home ? 6 : 10 }).map((_, i) => html`<div key=${i} class="skeleton xc-sk" style=${{ aspectRatio: home ? "16 / 9" : "9 / 16" }} />`)}</div>`} whenEmpty=${html`<${EmptyState} icon="globe" title="The gallery is empty" text="Be the first. Publish a finished project and others can recreate it." action=${html`<${Btn} onClick=${() => setPublish(true)}>Publish a video<//>`} />`}>${(list) => {
      let shown = list.filter((g) => (match ? match(g) : !types || types.includes(g.style?.type)) && (ori === "All" || g.ori === ori) && (plat === "all" || g.platforms.includes(plat)) && (!mine || g.mine) && (price === "all" || (price === "premium") === isPaid(g)));
      shown = [...shown].sort((a, b) => sort === "newest" ? b.at - a.at : sort === "recreated" ? b.recreates - a.recreates : (b.likes * 3 + b.views / 100) - (a.likes * 3 + a.views / 100));
      const all = shown; shown = shown.slice(0, limit); shownRef.current = all;
      return html`<div class="col" style="gap:12px">
        ${shown.length === 0 ? html`<${EmptyState} icon="search" title="Nothing here yet" text=${mine ? "You have not published a video yet." : "Try another category, or the other side."} action=${mine ? html`<${Btn} size="sm" onClick=${() => setPublish(true)}>Publish a video<//>` : null} />` : bare ? html`<div id="explore-wall" class=${"sfp-g " + (long ? "long" : "short")}><${Masonry} items=${shown} oriOf=${(g) => (long ? "16:9" : g.ori || "9:16")} colWidth=${long ? 300 : 160} gap=${12} cols=${long ? 4 : 6} render=${(g) => gCard(g, long ? "16:9" : g.ori)} /></div>` : html`<div id="explore-wall" class=${"ex-wall " + (home ? "home" : "cat")}>${shown.map(gCard)}</div>`}
        ${all.length > shown.length && html`<div class="row" style="justify-content:center;padding:8px 0"><${Btn} kind="secondary" id="show-more" onClick=${() => setLimit((l) => l + 60)}>Show more (${all.length - shown.length} left)<//></div>`}
      </div>`; }}<//>`}
    ${home && html`<${ClaudeShowcase} />`}
    ${open && html`<${GalleryViewer} g=${open} list=${shownRef.current} onPick=${setOpen} onClose=${closeOpen} like=${like} recreate=${startRecreate} unpublish=${unpublish} recreating=${recreate === open.id} buy=${buy} save=${save} forget=${forget} setPrice=${setItemPrice} saving=${saving === open.id} />`}
    ${soon && html`<${PremiumSoonModal} g=${soon} onClose=${() => setSoon(null)} />`}
    ${npStyle && html`<${NewProjectModal} styleId=${npStyle} onClose=${() => setNpStyle(null)} onCreated=${(p) => { setNpStyle(null); go("/editor/" + p.id); }} />`}
    ${publish && html`<${PublishModal} plats=${plats} onClose=${() => setPublish(false)} onPublished=${(g) => { q.setData((d) => [g, ...(d || [])]); setPublish(false); setMine(true); }} />`}
  </div>`;
}
function PublishModal({ plats, onClose, onPublished }) {
  const toast = useToast(); const pq = useAsync(() => api.listProjects(), []);
  const [projectId, setProjectId] = useState(""); const [title, setTitle] = useState(""); const [chosen, setChosen] = useState(["instagram"]); const [allow, setAllow] = useState(true); const [busy, setBusy] = useState(false); const [err, setErr] = useState(null); const [cents, setCents] = useState(0);
  const proj = (pq.data || []).find((p) => p.id === projectId);
  const toggle = (k) => setChosen((x) => (x.includes(k) ? x.filter((i) => i !== k) : [...x, k]));
  const go_ = async () => { setBusy(true); setErr(null); try { const g = await api.publishToGallery({ projectId, title: title || proj?.name, platforms: chosen, allowRecreate: allow, priceCents: allow ? cents : 0 }); toast("Published to the gallery", { icon: "check", tone: "brand" }); onPublished(g); } catch (e) { setErr(e.message); setBusy(false); } };
  return html`<${Modal} title="Publish a video" sub="Share a project as a template. Others can like it and use the style with their own footage. Make it free, or set a price." onClose=${onClose} footer=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="publish-go" icon="globe" disabled=${busy || !projectId} onClick=${go_}>${busy ? "Publishing…" : "Publish"}<//>`}>
    <${Field} label="Project" id="pb-project"><select id="pb-project" class="input" value=${projectId} onChange=${(e) => { setProjectId(e.target.value); const p = (pq.data || []).find((x) => x.id === e.target.value); if (p && !title) setTitle(p.name); }}><option value="">Choose a project…</option>${(pq.data || []).map((p) => html`<option key=${p.id} value=${p.id}>${p.name} · ${p.status}</option>`)}</select><//>
    ${proj && html`<div class="row" style="gap:12px"><div style="width:160px"><${StyleVideo} s=${proj.style} ori=${proj.aspect} className="fill" /></div><div class="col" style="gap:4px"><b class="t-label">${proj.style?.name || "No style"}</b><span class="t-small muted">${ORI_LABEL[proj.aspect]} · v${proj.version}</span></div></div>`}
    <${Field} label="Title" id="pb-title"><input id="pb-title" class="input" value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="Give it a catchy title" /><//>
    <div class="col" style="gap:8px"><span class="t-small muted" style="padding-left:16px">Made for</span><div class="row wrap" style="gap:8px">${plats.map(([k, l]) => html`<button key=${k} type="button" class=${"chip sm " + (chosen.includes(k) ? "ink" : "neutral")} aria-pressed=${chosen.includes(k)} onClick=${() => toggle(k)}>${l}</button>`)}</div></div>
    <div class="row between"><div><b class="t-label">Let others recreate it</b><p class="t-small muted">They get the style, not your footage.</p></div><${Toggle} id="pb-allow" on=${allow} onChange=${setAllow} label="Allow recreate" /></div>
    ${allow && html`<${PriceField} cents=${cents} onChange=${setCents} id="pb-price" />`}
    ${err && html`<p role="alert" class="t-small">${err}</p>`}
  <//>`;
}

/* ---------- /reviews ---------- */
function CreateLinkModal({ projectId, folder, onClose, onCreated }) {
  const pq = useAsync(() => api.listProjects(), []); const toast = useToast();
  // version 0 = the latest one (the API shares its newest saved version). V1 is the raw footage, so it is never the default.
  const [form, setForm] = useState({ projectId: projectId || "", version: 0, password: false, pw: "", expires: "", allowDownload: false, showLogo: true });
  const [busy, setBusy] = useState(false); const [made, setMade] = useState(null); const [err, setErr] = useState(null);
  const f = (k) => (v) => setForm((x) => ({ ...x, [k]: v }));
  const link = made ? window.location.origin + "/review/" + made.token : null;
  const create = async () => { setBusy(true); setErr(null); try { const r = await api.createReviewLink({ projectId: folder ? null : form.projectId, folderId: folder?.id || null, version: +form.version || undefined, password: form.password ? form.pw || "rendrr" : null, expires: form.expires, allowDownload: form.allowDownload, showLogo: form.showLogo }); setMade(r); onCreated?.(r); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const proj = (pq.data || []).find((p) => p.id === form.projectId);
  return html`<${Modal} title=${made ? "Your link is ready" : folder ? "Share the whole folder" : "Create review link"} sub=${made ? "Send it to your client. They do not need an account." : folder ? "Your client sees every video in " + folder.name + " on one page." : "Your client gets a page to watch, comment and approve."} onClose=${onClose}
    footer=${made ? html`<${Btn} kind="ghost" onClick=${onClose}>Done<//>` : html`<${Btn} kind="ghost" onClick=${onClose}>Cancel<//><${Btn} id="make-link" disabled=${busy || (!folder && !form.projectId)} onClick=${create}>${busy ? "Creating…" : "Create link"}<//>`}>
    ${made ? html`<div class="copybox" id="made-link"><code>${link}</code><${Btn} size="sm" icon="copy" onClick=${() => copyText(link, toast)}>Copy link<//></div>
      <div class="row"><${Chip} tone="neutral" size="sm">${made.password ? "Password on" : "No password"}<//><${Chip} tone="neutral" size="sm">Expires ${made.expires}<//><${Chip} tone="neutral" size="sm">${made.allowDownload ? "Download on" : "No download"}<//></div>
      ${made.password && html`<p class="t-small muted">Password: <b>${made.password}</b>. Share it separately.</p>`}` : html`
      ${folder ? html`<div class="row" style="gap:12px"><div class=${"mini cover c" + folder.cover} style="width:56px;height:40px" /><div><b class="t-label">${folder.name}</b><p class="t-small muted">${(folder.assets || []).length} videos, one link</p></div></div>` : html`<${Field} label="Video" id="rl-project"><select id="rl-project" class="input" value=${form.projectId} onChange=${(e) => setForm((x) => ({ ...x, projectId: e.target.value, version: 0 }))}><option value="">Choose a video…</option>${(pq.data || []).map((p) => html`<option key=${p.id} value=${p.id}>${p.folder?.name} / ${p.name}</option>`)}</select><//>`}
      ${!folder && html`<${Field} label="Version" id="rl-version"><select id="rl-version" class="input" value=${+form.version || proj?.version || 1} onChange=${(e) => f("version")(e.target.value)}>${Array.from({ length: proj?.version || 1 }).map((_, i) => html`<option key=${i} value=${i + 1}>v${i + 1}${i + 1 === (proj?.version || 1) ? " (latest)" : ""}</option>`)}</select><//>`}
      <div class="row between"><div><b class="t-label">Password</b><p class="t-small muted">Client types it before watching</p></div><${Toggle} id="rl-pw" on=${form.password} onChange=${f("password")} label="Password" /></div>
      ${form.password && html`<input class="input" placeholder="Password (default: rendrr)" value=${form.pw} onInput=${(e) => f("pw")(e.target.value)} aria-label="Password" />`}
      <${Field} label="Expiry date" id="rl-exp" hint="Leave empty for no expiry"><input id="rl-exp" class="input" type="date" value=${form.expires} onInput=${(e) => f("expires")(e.target.value)} /><//>
      <div class="row between"><div><b class="t-label">Allow download</b><p class="t-small muted">Client can save the video</p></div><${Toggle} id="rl-dl" on=${form.allowDownload} onChange=${f("allowDownload")} label="Allow download" /></div>
      <div class="row between"><div><b class="t-label">Show my logo</b><p class="t-small muted">From Settings › Brand</p></div><${Toggle} id="rl-logo" on=${form.showLogo} onChange=${f("showLogo")} label="Show my logo" /></div>
      ${err && html`<p role="alert" class="t-small">${err}</p>`}`}
  <//>`;
}
/* ---------- /review/:token (client view, no login) ---------- */
function ClientReviewPage({ token }) {
  const { go } = useNav(); const toast = useToast(); const { user } = useApp();
  const q = useAsync(() => api.getReview(token), [token]);
  const r = q.data;
  const backBtn = user ? html`<${Btn} kind="quiet" size="sm" icon="x" id="rv-back" onClick=${() => go("/projects")}>Back to app<//>` : null;
  const [unlocked, setUnlocked] = useState(false); const [pw, setPw] = useState(""); const [pwErr, setPwErr] = useState(null); const [pwBusy, setPwBusy] = useState(false);
  const [ver, setVer] = useState(null); const [compose, setCompose] = useState(null); const [pick, setPick] = useState(null); const [text, setText] = useState(""); const [busy, setBusy] = useState(""); const [changes, setChanges] = useState(false); const [note, setNote] = useState("");
  // Who is commenting: one link can go to several people, so each one types their full name once, before their first
  // comment; it is kept on this device for this link (and offered on their next link). A signed-in user is not asked.
  const nameKey = "rendrr:review-name:" + token;
  // Layout (Frame.io style): the panel's tab and filter, the comment picked from the seek bar, sound and full screen.
  const [tab, setTab] = useState("c"); const [filter, setFilter] = useState("all"); const [hl, setHl] = useState(null);
  const [vol, setVol] = useState(1); const [mute, setMute] = useState(false); const [full, setFull] = useState(false);
  const stageRef = useRef(null); const listRef = useRef(null);
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ""; localStorage.setItem(k, v); } catch { /* private mode */ } return ""; };
  const [who, setWho] = useState(() => store(nameKey) || (user?.name || "").trim());
  const [nameEdit, setNameEdit] = useState(false); const [nameDraft, setNameDraft] = useState(() => store(nameKey) || store("rendrr:reviewer-name"));
  const askName = !who || nameEdit;
  const nameNow = () => (askName ? nameDraft : who).replace(/\s+/g, " ").trim();
  const nameRef = useRef(null);
  const needName = () => { if (nameNow().length >= 2) return false; toast("Add your full name first, so the editor knows who wrote it."); setTimeout(() => nameRef.current?.focus(), 0); return true; };
  const keepName = (n) => { store(nameKey, n); store("rendrr:reviewer-name", n); setWho(n); setNameDraft(n); setNameEdit(false); };
  const nameField = (id) => html`<input id=${id} ref=${nameRef} class="input sm" autocomplete="name" maxlength="80" placeholder="Your full name" aria-label="Your full name" value=${nameDraft} onInput=${(e) => setNameDraft(e.target.value)} onKeyDown=${(e) => { if (e.key !== "Enter" || nameNow().length < 2) return; e.preventDefault(); if (who && nameEdit) keepName(nameNow()); else if (id === "rv-name") boxRef.current?.focus(); }} />`;
  useEffect(() => { if (!who && user?.name?.trim()) setWho(user.name.trim()); }, [user?.name]);
  const version = ver || r?.version;
  // The rendered file for what is on screen: this version of the edit, or the picked video of a shared folder.
  const itemId = r ? (r.folder ? (pick || r.items?.[0]?.id) : r.project?.id) : null;
  const media = r?.media?.[itemId];
  const clip = media ? (r.folder ? media.latest : media.versions?.[version] || (version === r.version ? media.latest : null)) : null;
  const dur = clip?.seconds || 30;
  const pb = usePlayback(dur);
  // Video links last 10 minutes: fetch fresh ones when the browser says one stopped working.
  const refreshMedia = async () => { try { const m = await api.getReviewMedia(token); q.setData((d) => (d ? { ...d, media: m } : d)); } catch { /* keep the old one */ } };
  // Nothing to play yet (a version never rendered, or a render still going): ask for it, then look again every 5 s.
  useEffect(() => {
    if (!r || r.locked || clip || !itemId) return;
    let on = true, n = 0;
    const tick = async () => { try { const m = await api.getReviewMedia(token, r.folder ? undefined : version); if (on) q.setData((d) => (d ? { ...d, media: m } : d)); } catch { /* try again */ } };
    tick();
    const t = setInterval(() => { if (++n > 60) clearInterval(t); else tick(); }, 5000);
    return () => { on = false; clearInterval(t); };
  }, [r?.token, r?.locked, itemId, version, !!clip]);
  // Sound: the review's <video> (inside the Player) takes the volume; muted goes through the Player too.
  useEffect(() => { const el = stageRef.current?.querySelector("video"); if (el) { el.volume = vol; el.muted = mute || vol === 0; } }, [vol, mute, clip?.url, itemId, version]);
  useEffect(() => { const on = () => setFull(!!(document.fullscreenElement || document.webkitFullscreenElement)); document.addEventListener("fullscreenchange", on); document.addEventListener("webkitfullscreenchange", on); return () => { document.removeEventListener("fullscreenchange", on); document.removeEventListener("webkitfullscreenchange", on); }; }, []);
  const toggleFull = () => {
    const el = stageRef.current; if (!el) return;
    if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); return; }
    const go = el.requestFullscreen || el.webkitRequestFullscreen;
    if (go) { Promise.resolve(go.call(el)).catch(() => {}); return; }
    el.querySelector("video")?.webkitEnterFullscreen?.(); // iPhone: only the video itself goes full screen
  };
  // A comment from the list or the seek bar: go to its moment, show it in the list, open its pin on the picture.
  const showComment = (c, fromBar) => {
    pb.setPlaying(false); pb.seek(c.time); setHl(c.id);
    if (isPinned(c)) openPin(c);
    if (fromBar) {
      setTab("c"); if (filter !== "all" && (filter === "done") !== !!c.resolved) setFilter("all");
      setTimeout(() => listRef.current?.querySelector(`[data-c="${c.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
    }
  };
  const unlock = async (e) => { e.preventDefault(); setPwBusy(true); setPwErr(null); try { await api.checkReviewPassword(token, pw); setUnlocked(true); q.reload(); } catch (er) { setPwErr(er.message); } finally { setPwBusy(false); } };
  // The comment box is always there under the comments (as Frame.io's): it takes the moment the video is paused at.
  // Clicking the video drops a pin on that spot instead (pins.js), with its own box over the picture.
  const boxRef = useRef(null);
  const at = compose ?? pb.time;
  const send = async () => { if (!text.trim() || needName()) return; setTab("c"); const t = at, name = nameNow(); setBusy("comment"); try { const c = await api.addReviewComment(token, { time: t, text, name, projectId: r?.folder ? itemId : undefined }); keepName(name); q.setData((d) => ({ ...d, comments: [...d.comments, c] })); setCompose(null); setText(""); toast("Comment added at " + fmtTime(t), { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } finally { setBusy(""); } };
  // Pins (pins.js): a click on the picture opens a box at that spot; the comment keeps the moment and the spot.
  const addPin = async ({ time, x, y, text: words }) => {
    const name = nameNow();
    if (name.length < 2) { setTimeout(() => nameRef.current?.focus(), 0); throw new Error("Add your full name first, so the editor knows who wrote it."); }
    const c = await api.addReviewComment(token, { time, x, y, text: words, name, projectId: r?.folder ? itemId : undefined });
    keepName(name); q.setData((d) => ({ ...d, comments: [...d.comments, c] }));
  };
  const approve = async () => { setBusy("approve"); try { const d = await api.approveReview(token); q.setData(d); toast("Approved. Nice work.", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } finally { setBusy(""); } };
  const request = async () => { if (needName()) return; const name = nameNow(); setBusy("changes"); try { const d = await api.requestChanges(token, note, name); keepName(name); q.setData(d); setChanges(false); setNote(""); toast("Sent. The editor will see your note.", { icon: "check" }); } catch (e) { toast(e.message); } finally { setBusy(""); } };
  const aspectOf = (r) => (r.folder ? (r.items.find((it) => it.id === pick) || r.items[0])?.aspect : r.project.aspect) || "16:9";
  const ratio = (a) => { const [w, h] = String(a).split(":").map(Number); return w > 0 && h > 0 ? w / h : 16 / 9; };
  const here = (r) => r.comments.filter((c) => !r.folder || !c.projectId || c.projectId === itemId); // this video's comments
  return html`<div class="rv rv2">
    <${Async} q=${q} errorBack=${user ? { label: "Back to app", onClick: () => go("/projects") } : null} skeleton=${html`<div class="rv2-skel"><div class="rv-top rv2-top"><div class="skeleton sk-pill" style="width:220px;height:32px" /></div><div class="rv2-body"><div class="rv2-stage"><div class="skeleton" style="flex:1;border-radius:14px" /></div><div class="rv2-side"><div class="skeleton" style="flex:1;margin:16px;border-radius:14px" /></div></div></div>`}>${(r) => r.locked && !unlocked ? html`<div class="rv-pw" style="position:relative">${backBtn && html`<div class="rv-pw-back">${backBtn}</div>`}<form class="card lg col" style="width:100%;max-width:420px;gap:16px" onSubmit=${unlock}>
        <div class="state" style="padding:0;box-shadow:none;background:none"><div class="ico"><${Icon} name="lock" /></div><h2 class="t-title">This review is locked</h2><p>Enter the password ${r.brand} sent you.</p></div>
        <input id="rv-pw" class="input" type="password" placeholder="Password" value=${pw} onInput=${(e) => setPw(e.target.value)} aria-label="Password" />
        ${pwErr && html`<p role="alert" class="t-small" style="padding-left:16px">${pwErr}</p>`}
        <${Btn} type="submit" disabled=${pwBusy}>${pwBusy ? "Checking…" : "Watch the video"}<//>
      </form></div>` : (() => {
        const cur = r.folder ? r.items.find((it) => it.id === (pick || r.items[0]?.id)) : null;
        const title = r.folder ? cur?.name || r.folder.name : r.project.name;
        const marks = here(r).filter((c) => c.time > 0 && !c.resolved);
        const counts = { all: r.comments.length, open: r.comments.filter((c) => !c.resolved).length, done: r.comments.filter((c) => c.resolved).length };
        const shown = r.comments.filter((c) => filter === "all" || (filter === "done" ? c.resolved : !c.resolved));
        const versionPicker = r.folder || r.version < 2 ? null : html`<label class="rv2-ver" title="Version"><select id="rv-version" aria-label="Version" value=${version} onChange=${(e) => { setVer(Number(e.target.value)); pb.seek(0); }}>${Array.from({ length: r.version }, (_, i) => r.version - i).map((v) => html`<option key=${v} value=${v}>${"V" + v + (v === r.version ? " (latest)" : "")}</option>`)}</select><${Icon} name="down" size="12" /></label>`;
        const download = () => (clip?.download ? window.open(clip.download, "_blank", "noopener") : toast("This version is still rendering. Try again in a minute."));
        return html`
      <div class="rv-top rv2-top">
        <div class="rv2-brand">${r.showLogo && r.logo ? html`<img src=${r.logo} alt="Logo" class="rv2-logo" />` : html`<div class="logo" style="padding:0;margin:0"><${AppIcon} size=${30} /><span class="rv2-bn">${r.showLogo ? r.brand : "Review"}</span></div>`}</div>
        <div class="rv2-crumb">${r.showLogo && r.logo && r.brand ? html`<span class="hs">${r.brand}</span><${Icon} name="chev" size="12" />` : null}<span class="muted">${r.folder ? r.folder.name + " · " + r.items.length + (r.items.length === 1 ? " video" : " videos") : r.project.name}</span>${r.folder && cur ? html`<${Icon} name="chev" size="12" /><b>${cur.name}</b>` : null}</div>
        ${versionPicker}
        <span class="rv2-sp" />
        ${r.brand && html`<span class="rv2-by hide-s">Shared by ${r.brand}</span>`}
        ${r.allowDownload && html`<${Btn} kind="secondary" size="sm" icon="download" id="rv-download" onClick=${download}>Download<//>`}
        ${backBtn}
        <div class="rv-decide rv-acts rv2-acts">${r.approved ? html`<span class="rv2-appr done" id="rv-approved"><${Icon} name="check" size="14" />Approved v${r.version}</span>` : html`<${Btn} kind="secondary" size="sm" id="rv-changes" onClick=${() => setChanges(true)}>Request changes<//><${Btn} size="sm" id="rv-approve" icon="check" disabled=${busy === "approve"} onClick=${approve}>${busy === "approve" ? "Saving…" : "Approve"}<//>`}</div>
      </div>
      <div class="rv-body rv2-body">
        <div class="rv-stage rv2-stage" ref=${stageRef}>
          ${r.folder && html`<div class="rv-items" id="rv-items">${r.items.length ? r.items.map((it) => { const m = r.media?.[it.id]; const lt = m?.latest; const on = (pick || r.items[0].id) === it.id; const [aw, ah] = String(it.aspect || "16:9").split(":"); return html`<button key=${it.id} class=${"rv-item" + (on ? " on" : "")} data-item=${it.id} aria-pressed=${on} aria-label=${"Watch " + it.name} onClick=${() => { setPick(it.id); pb.seek(0); }}><span class="rv-thumb" style=${{ aspectRatio: aw + " / " + ah }}>${lt?.poster ? html`<img src=${lt.poster} alt="" loading="lazy" decoding="async" onError=${(e) => e.target.remove()} />` : html`<span class="rv-wait">${m?.rendering || !lt ? "Rendering…" : ""}</span>`}${lt?.seconds ? html`<span class="rv-dur mono">${fmtTime(lt.seconds)}</span>` : null}</span><span class="rv-name">${it.name}</span></button>`; }) : html`<p class="muted">No videos in this project yet.</p>`}</div>`}
          <div class="rv2-vid" style=${{ "--rv-ar": ratio(aspectOf(r)) }}>${!clip ? html`<div class="state rv2-wait"><div class="ico"><${Icon} name="clock" /></div><h3 class="t-heading">Rendering the preview…</h3><p>It plays here as soon as it is ready.</p></div>` : html`<${Player} key=${itemId + ":" + version} pb=${pb} duration=${dur} src=${clip.url} onVideoError=${refreshMedia} aspect=${aspectOf(r)} showControls=${false} muted=${mute || vol === 0}>
            <${PinLayer} comments=${here(r)} pb=${pb} me=${nameNow() || "You"} onAdd=${addPin} label="Comment on this spot" placeholder="Comment on this spot…" />
          <//>`}</div>
          <${Live} pb=${pb}>${(t) => { const pct = dur ? Math.min(100, Math.max(0, (t / dur) * 100)) : 0; return html`<div class="rv2-ctrl" id="rv-ctrl">
            <button type="button" class="rv2-ppb" id="rv-play" aria-label=${pb.playing ? "Pause" : "Play"} disabled=${!clip} onClick=${pb.toggle}><${Icon} name=${pb.playing ? "pause" : "play"} size="15" /></button>
            <span class="mono rv2-t">${fmtTime(t)}</span>
            <div class="rv2-scr" role="slider" aria-label="Seek" aria-valuenow=${Math.round(t)} aria-valuemin="0" aria-valuemax=${Math.round(dur)} tabindex="0"
              onKeyDown=${(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); pb.seek(t + (e.key === "ArrowRight" ? 5 : -5)); } }}
              onPointerDown=${(e) => { if (e.target.closest(".rv2-mk")) return; const bar = e.currentTarget; const at = (ev) => { const b = bar.getBoundingClientRect(); pb.seek(((ev.clientX - b.left) / b.width) * dur); }; at(e); const up = () => { window.removeEventListener("pointermove", at); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); }; window.addEventListener("pointermove", at); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up); }}>
              <i class="rv2-fill" style=${{ width: pct + "%" }} /><span class="rv2-knob" style=${{ left: pct + "%" }} />
              ${marks.map((c) => html`<button key=${c.id} type="button" class=${"rv2-mk" + (hl === c.id ? " on" : "")} data-mark=${c.id} style=${{ left: Math.min(100, (c.time / dur) * 100) + "%", "--av": avColor(c.author) }} title=${(c.author ? c.author + ": " : "") + c.text} aria-label=${"Comment by " + (c.author || "someone") + " at " + fmtTime(c.time)} onClick=${(e) => { e.stopPropagation(); showComment(c, true); }} />`)}
            </div>
            <span class="mono rv2-t muted">${fmtTime(dur)}</span>
            <span class="rv2-vol"><button type="button" class="rv2-ib" id="rv-mute" aria-label=${mute || vol === 0 ? "Sound on" : "Mute"} onClick=${() => { if (vol === 0) { setVol(1); setMute(false); } else setMute((m) => !m); }}>${RvIcon(mute || vol === 0 ? "mute" : "vol")}</button><input type="range" class="rv2-volr" min="0" max="1" step="0.05" aria-label="Volume" value=${mute ? 0 : vol} onInput=${(e) => { const v = Number(e.target.value); setVol(v); setMute(v === 0); }} /></span>
            <button type="button" class="rv2-ib" id="rv-full" aria-label=${full ? "Exit full screen" : "Full screen"} onClick=${toggleFull}>${RvIcon(full ? "fullExit" : "full")}</button>
          </div>`; }}<//>
        </div>
        <aside class="panel rv2-side" aria-label="Comments">
          <div class="rv2-tabs" role="tablist"><button type="button" role="tab" id="rv-tab-c" aria-selected=${tab === "c"} class=${tab === "c" ? "on" : ""} onClick=${() => setTab("c")}>Comments <span class="rv2-n">${r.comments.length}</span></button><button type="button" role="tab" id="rv-tab-d" aria-selected=${tab === "d"} class=${tab === "d" ? "on" : ""} onClick=${() => setTab("d")}>Details</button></div>
          ${tab === "d" ? html`<div class="rv2-det" id="rv-details">
            <div class="rv2-kv"><span>${r.folder ? "Video" : "Edit"}</span><b>${title}</b></div>
            ${r.folder && html`<div class="rv2-kv"><span>Project</span><b>${r.folder.name}</b></div>`}
            <div class="rv2-kv"><span>Length</span><b class="mono">${clip?.seconds ? fmtTime(clip.seconds) : "Rendering…"}</b></div>
            <div class="rv2-kv"><span>Format</span><b>${aspectOf(r)}</b></div>
            ${!r.folder && html`<div class="rv2-kv"><span>Version</span><b>V${version}${version === r.version ? " (latest)" : ""}</b></div>`}
            ${r.brand && html`<div class="rv2-kv"><span>Shared by</span><b>${r.brand}</b></div>`}
            <div class="rv2-kv"><span>Status</span><b>${r.approved ? "Approved. The editor will send the final file." : "Waiting for your review"}</b></div>
            ${r.allowDownload && html`<${Btn} kind="secondary" size="sm" icon="download" onClick=${download}>Download<//>`}
          </div>` : html`
          <div class="rv2-fh" role="group" aria-label="Show">${[["all", "All"], ["open", "Open"], ["done", "Resolved"]].map(([k, l]) => html`<button key=${k} type="button" data-filter=${k} class=${filter === k ? "on" : ""} aria-pressed=${filter === k} onClick=${() => setFilter(k)}>${l}<span>${counts[k]}</span></button>`)}</div>
          <div class="pb list rv2-list" ref=${listRef}>${shown.length === 0 ? html`<div class="rv2-empty"><span class="ico"><${Icon} name="bubble" size="20" /></span><b>${r.comments.length ? "Nothing here" : "No comments yet"}</b><p class="t-small muted">${r.comments.length ? "Try another filter." : "Click the video to pin one on the picture, or write below."}</p></div>` : shown.map((c) => html`<div key=${c.id} data-c=${c.id} class=${"li click rv2-c" + (c.resolved ? " done" : "") + (hl === c.id ? " hl" : "")} role="button" tabindex="0" onClick=${() => showComment(c)} onKeyDown=${(e) => { if (e.key === "Enter") showComment(c); }}>
            <div class="rv2-ch"><span class="rv2-av" style=${{ "--av": avColor(c.author) }}>${initials(nameLetters(c.author))}</span><b>${c.author || "Someone"}</b><small>${fmtAgo(c.at)}</small><span class="rv2-no mono">#${r.comments.indexOf(c) + 1}</span>${c.resolved ? html`<span class="rv2-rs"><${Icon} name="check" size="12" />Resolved</span>` : null}</div>
            <p class="t">${c.time > 0 ? html`<span class="rv2-tc mono">${isPinned(c) ? html`<${Icon} name="flag" size="11" />` : html`<${Icon} name="clock" size="11" />`}${fmtTime(c.time)}</span>` : null}${c.text}</p>
          </div>`)}</div>
          <div class="rv-compose rv2-in" id="rv-compose">
            ${askName ? html`<div class="col" style="gap:4px" id="rv-name-ask">${!changes && nameField("rv-name")}<span class="t-small muted">${changes ? "Add your full name in the Request changes box" : "Your full name, so the editor knows who wrote each comment"}${who && nameEdit ? html` · <button class="dlink t-small" onClick=${() => { setNameDraft(who); setNameEdit(false); }}>Cancel</button>` : null}</span></div>`
              : html`<div class="t-small muted" id="rv-as">Commenting as <b style="color:var(--ink)">${who}</b> · <button class="dlink t-small" id="rv-name-change" onClick=${() => { setNameDraft(who); setNameEdit(true); setTimeout(() => nameRef.current?.focus(), 0); }}>Change</button></div>`}
            <div class="rv2-box">
              <textarea id="rv-comment" ref=${boxRef} rows="2" placeholder="Leave your comment…" value=${text} onFocus=${() => { if (compose === null) { pb.setPlaying(false); setCompose(pb.time); } }} onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} aria-label="Your comment" />
              <div class="rv2-row"><span class="rv2-tc mono" id="rv-at"><${Icon} name="clock" size="11" />${fmtTime(at)}</span>${compose !== null && html`<button class="dlink t-small" title="Use where the video is now" onClick=${() => setCompose(null)}>Now</button>`}<span class="rv2-hint t-small muted">Click the video to pin a spot</span><button type="button" class="rv2-snd" id="rv-send" aria-label=${busy === "comment" ? "Adding…" : "Add comment"} title="Add comment (Enter)" disabled=${busy === "comment" || !text.trim()} onClick=${send}><${Icon} name="send" size="15" /></button></div>
            </div>
          </div>`}
        </aside>
      </div>
      ${changes && html`<${Modal} title="What should change?" sub="Tell the editor in a few lines. They see it with your comments." onClose=${() => setChanges(false)} footer=${html`<${Btn} kind="ghost" onClick=${() => setChanges(false)}>Cancel<//><${Btn} id="rv-send-changes" disabled=${busy === "changes" || !note.trim()} onClick=${request}>${busy === "changes" ? "Sending…" : "Send"}<//>`}>
        <div class="col" style="gap:12px">${askName && nameField("rv-note-name")}<textarea id="rv-note" class="input" rows="4" placeholder="Tell the editor in a few lines" value=${note} onInput=${(e) => setNote(e.target.value)} /></div>
      <//>`}`; })()}<//>
  </div>`;
}

// Review page: a colour per person for their avatar and their seek bar marker (never the like pink).
const AV_COLORS = ["var(--purple)", "var(--blue)", "var(--teal)", "var(--accent)"];
const nameLetters = (n) => String(n || "").replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim() || "?"; // "Maya (client)": MC
const avColor = (n) => { let h = 0; for (const ch of String(n || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AV_COLORS[h % AV_COLORS.length]; };
// The player's sound and full screen icons (Phosphor Bold), kept here so the shared icon file is not regenerated.
const RV_ICONS = {
  vol: "M157.27,21.22a12,12,0,0,0-12.64,1.31L75.88,76H32A20,20,0,0,0,12,96v64a20,20,0,0,0,20,20H75.88l68.75,53.47A12,12,0,0,0,164,224V32A12,12,0,0,0,157.27,21.22ZM36,100H68v56H36Zm104,99.46L92,162.13V93.87l48-37.33ZM212,128a44,44,0,0,1-11,29.11,12,12,0,1,1-18-15.88,20,20,0,0,0,0-26.43,12,12,0,0,1,18-15.86A43.94,43.94,0,0,1,212,128Zm40,0a83.87,83.87,0,0,1-21.39,56,12,12,0,0,1-17.89-16,60,60,0,0,0,0-80,12,12,0,1,1,17.88-16A83.87,83.87,0,0,1,252,128Z",
  mute: "M56.88,31.93A12,12,0,1,0,39.12,48.07L64.51,76H32A20,20,0,0,0,12,96v64a20,20,0,0,0,20,20H75.88l68.75,53.47A12,12,0,0,0,164,224V185.44l35.12,38.63a12,12,0,0,0,17.76-16.14ZM36,100H68v56H36Zm104,99.46L92,162.13V106.24L140,159Zm-31-134a12,12,0,0,1,2.11-16.84l33.51-26.07A12,12,0,0,1,164,32V94.94a12,12,0,0,1-24,0V56.54l-14.15,11A12,12,0,0,1,109,65.44Zm74,49.35a12,12,0,0,1,18-15.85,44,44,0,0,1,5.55,50.21,12,12,0,0,1-21-11.55A19.67,19.67,0,0,0,188,128,20,20,0,0,0,183,114.79ZM252,128a84.18,84.18,0,0,1-19.11,53.35,12,12,0,1,1-18.53-15.25A60,60,0,0,0,212.73,88a12,12,0,1,1,17.88-16A83.87,83.87,0,0,1,252,128Z",
  full: "M220,48V88a12,12,0,0,1-24,0V60H168a12,12,0,0,1,0-24h40A12,12,0,0,1,220,48ZM88,196H60V168a12,12,0,0,0-24,0v40a12,12,0,0,0,12,12H88a12,12,0,0,0,0-24Zm120-40a12,12,0,0,0-12,12v28H168a12,12,0,0,0,0,24h40a12,12,0,0,0,12-12V168A12,12,0,0,0,208,156ZM88,36H48A12,12,0,0,0,36,48V88a12,12,0,0,0,24,0V60H88a12,12,0,0,0,0-24Z",
  fullExit: "M148,96V48a12,12,0,0,1,24,0V84h36a12,12,0,0,1,0,24H160A12,12,0,0,1,148,96ZM96,148H48a12,12,0,0,0,0,24H84v36a12,12,0,0,0,24,0V160A12,12,0,0,0,96,148Zm112,0H160a12,12,0,0,0-12,12v48a12,12,0,0,0,24,0V172h36a12,12,0,0,0,0-24ZM96,36A12,12,0,0,0,84,48V84H48a12,12,0,0,0,0,24H96a12,12,0,0,0,12-12V48A12,12,0,0,0,96,36Z",
};
const RvIcon = (n) => html`<svg viewBox="0 0 256 256" width="17" height="17" aria-hidden="true" fill="currentColor"><path d=${RV_ICONS[n]} /></svg>`;

/* ---------- /connect ---------- */
// The AI apps that edit through Rendrr's connector, each with its real logo. Gemini cannot add a custom connector yet.
const AI_APPS = [{ id: "claude", name: "Claude" }, { id: "chatgpt", name: "ChatGPT" }, { id: "gemini", name: "Gemini", soon: true }];
function ConnectPage() {
  const q = useAsync(() => api.getConnectStatus(), []);
  const [ag, setAg] = useState("claude");
  return html`<div class="page mkp cn-page"><div class="mk-page">
    <${McpShowcase} ag=${ag} setAg=${setAg} url=${q.data?.url} />
  </div></div>`;
}

/**
 * Where renders run and where finals go. With the Rendrr app open on the user's Mac or Windows PC (and able), renders
 * are made on that computer and its finals saved to Downloads; otherwise on Rendrr's cloud server, and the AI's finals
 * go to Google Drive. Inside the app, a switch turns rendering on this computer on or off.
 */
function ExportsCard() {
  const mq = useAsync(() => api.macStatus(), []);
  const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
  const [here, setHere] = useState(null); // this Mac app's own render state (null outside the app)
  useEffect(() => {
    if (!d?.render) return;
    d.render.info().then(setHere, () => {});
    return d.render.onState ? d.render.onState(setHere) : undefined;
  }, []);
  const flip = async () => { const v = await d.render.setEnabled(!(here?.enabled)); setHere(v); setTimeout(mq.reload, 600); };
  // Several computers can render: which one renders ("" = your AI asks each time), or Rendrr's cloud server.
  const choose = async (v) => { try { mq.setData(await api.setRenderChoice(v)); } catch { mq.reload(); } };
  return html`<div class="card col" style="gap:12px" id="exports-card">
    <div class="row between"><b class="t-heading">Where renders run</b><${Btn} kind="quiet" size="xs" icon="refresh" aria-label="Refresh" onClick=${mq.reload} /></div>
    <${Async} q=${mq} skeleton=${html`<${Skeleton} card=${false} rows=${2} />`}>${(m) => {
      const onMac = !!(m.online && m.renders);
      // "Mac" or "PC": the computer the app runs on (its ping says; inside the app, the app itself). Closed and in a
      // browser, either.
      const plat = m.online ? (m.platform || "mac") : d ? (d.app === "windows" ? "windows" : "mac") : null;
      const M = plat === "windows" ? "PC" : "Mac", APP = plat === "windows" ? "Windows app" : plat ? "Mac app" : "app";
      const openIt = plat ? `Open the Rendrr ${APP}` : "Open the Rendrr app on your Mac or PC";
      // The account open on several computers: every one online, and which renders.
      const all = m.devices || [], able = all.filter((x) => x.renders), many = able.length > 1;
      const picked = many ? (m.choice === "cloud" ? "cloud" : able.find((x) => x.id === m.choice) || null) : null;
      const word = (x) => (x.platform === "windows" ? "PC" : "Mac");
      return html`
      <div class="list">
        <div class="li"><${Chip} tone=${onMac ? "brand" : "neutral"} size="sm" id="render-place"><i class="dot on" />${many ? `${able.length} computers` : onMac ? M : "Cloud"}<//><div class="grow"><div class="t" id="render-place-text">${many ? (picked === "cloud" ? "Renders run on Rendrr's cloud server" : picked ? `Renders run on ${picked.name || `your ${word(picked)}`}` : "Your AI asks which computer renders") : onMac ? `Renders run on ${m.device || `your ${M}`}` : "Renders run on Rendrr's cloud server"}</div><div class="sub">${many ? `${able.map((x) => x.name || word(x)).join(" and ")} can render now` : onMac ? `Previews and finals, while the Rendrr ${APP} is open` : m.online && m.why ? `The ${APP} is open, but ${m.why}` : `${openIt} to render on ${plat ? `your ${M}` : "your computer"}`}</div></div>${many && html`<select class="input sm" id="render-choice" aria-label="Which computer renders" value=${picked === "cloud" ? "cloud" : picked ? picked.id : ""} onChange=${(e) => choose(e.target.value)}><option value="">Ask each time</option>${able.map((x) => html`<option key=${x.id} value=${x.id}>${x.name || word(x)}</option>`)}<option value="cloud">Rendrr's cloud server</option></select>`}</div>
        ${all.length > 1 && html`<div id="devices" class="col" style="gap:4px">${all.map((x) => html`<div key=${x.id} class="li" data-device=${x.id}><${Chip} tone=${x.renders ? "brand" : "neutral"} size="sm"><i class=${"dot " + (x.renders ? "on" : "")} />${word(x)}<//><div class="grow"><div class="t">${x.name || `This ${word(x)}`}</div><div class="sub">${x.busy ? "Rendering now" : x.renders ? "Ready to render" : x.why || "Connected"}</div></div></div>`)}</div>`}
        <div class="li"><${Chip} tone=${m.online ? "brand" : "neutral"} size="sm" id="mac-status"><i class=${"dot " + (m.online ? "on" : "")} />${m.online ? `${M} connected` : plat ? `${APP[0].toUpperCase() + APP.slice(1)} closed` : "App closed"}<//><div class="grow"><div class="t" id="exports-to">${m.online ? "Finals go to " + (m.device ? m.device : `your ${M}`) : "Finals from your AI go to Google Drive"}</div><div class="sub">${m.online ? "Saved to Downloads" : `${openIt} to get them in Downloads`}</div></div></div>
        ${here && html`<div class="li" id="render-here"><div class="grow"><div class="t">Render on this ${d.app === "windows" ? "PC" : "Mac"}</div><div class="sub" id="render-here-sub">${!here.ready ? (here.why || "Getting ready") : here.busy ? `Rendering now${here.label ? `: ${here.label}` : ""}` : here.enabled ? `On · FFmpeg ${here.ffmpeg || ""}`.trim() : "Off: renders run on Rendrr's cloud server"}</div></div><${Toggle} id="render-here-toggle" on=${!!here.enabled} onChange=${flip} label=${`Render on this ${d.app === "windows" ? "PC" : "Mac"}`} /></div>`}
      </div>`;
    }}<//>
  </div>`;
}

/** Logins that open this account, and a code to link another one (an AI that logged in with a different Google account). */
function LoginsCard() {
  const toast = useToast(); const lq = useAsync(() => api.getLogins(), []);
  const [code, setCode] = useState(null); const [busy, setBusy] = useState(false);
  const getCode = async () => { setBusy(true); try { setCode(await api.createLinkCode()); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const unlink = async (l) => { try { lq.setData(await api.unlinkLogin(l.id)); toast("That login no longer opens this account"); } catch (e) { toast(e.message); } };
  const ask = code && `Link my Rendrr account with code ${code.code}`;
  return html`<div class="card col" style="gap:12px" id="logins-card">
    <b class="t-heading">Link another login</b>
    <p class="t-small muted">Your AI sees an empty library? It used another login. Link it with a code.</p>
    <${Async} q=${lq} skeleton=${html`<${Skeleton} card=${false} rows=${2} />`}>${(d) => html`<div class="list">${d.logins.map((l) => html`<div key=${l.id} class="li" data-login=${l.id}><div class="grow"><div class="t">${l.email || "Login without an email"}</div><div class="sub">${l.main ? "Main login" : "Linked login"}${l.id === d.current ? " · this browser" : ""}</div></div>${!l.main && html`<${Btn} kind="quiet" size="xs" onClick=${() => unlink(l)}>Remove<//>`}</div>`)}</div>`}<//>
    ${code ? html`<div class="copybox" id="link-code"><code>${ask}</code><${Btn} size="sm" icon="copy" onClick=${() => copyText(ask, toast)}>Copy<//></div><p class="t-small muted">Paste it to your AI. The code works once, for ${code.expiresInMinutes} minutes.</p>`
      : html`<div class="row"><${Btn} size="sm" kind="secondary" id="get-link-code" disabled=${busy} onClick=${getCode}>${busy ? "Making a code…" : "Get a link code"}<//></div>`}
  </div>`;
}

/* ---------- /settings ---------- */
// Fonts added once and used by name in graphics. The weight and style are guessed from the file's name
// ("BrandSans-BoldItalic.ttf": Brand Sans, 700, italic) and can be changed before saving.
const WEIGHTS = [[100, "Thin"], [200, "Extra light"], [300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Semibold"], [700, "Bold"], [800, "Extra bold"], [900, "Black"]];
function guessFont(fileName) {
  const base = fileName.replace(/\.(ttf|otf|woff2?)$/i, ""), [fam0, rest = ""] = base.split(/[-_](?=[^-_]*$)/);
  const tag = (rest || "").toLowerCase().replace(/[^a-z]/g, "");
  const weight = /thin|hairline/.test(tag) ? 100 : /extralight|ultralight/.test(tag) ? 200 : /light/.test(tag) ? 300 : /medium/.test(tag) ? 500 : /semibold|demibold/.test(tag) ? 600 : /extrabold|ultrabold/.test(tag) ? 800 : /black|heavy/.test(tag) ? 900 : /bold/.test(tag) ? 700 : 400;
  const family = (rest && /thin|light|regular|medium|bold|black|heavy|italic|book|normal/.test(tag) ? fam0 : base).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_]+/g, " ").replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 60);
  return { family: family || "My font", weight, style: /italic|oblique/.test(tag) ? "italic" : "normal" };
}
function FontsCard() {
  const toast = useToast(); const q = useAsync(() => api.listFonts(), []); const fileRef = useRef();
  const [pending, setPending] = useState(null); const [busy, setBusy] = useState(false);
  const pick = (f) => { if (!f) return; if (f.size > 2 * 1024 * 1024) { toast("Font files are 2 MB at most."); return; } const r = new FileReader(); r.onload = () => setPending({ ...guessFont(f.name), name: f.name, data: String(r.result) }); r.readAsDataURL(f); };
  const save = async () => { setBusy(true); try { await api.uploadFont({ family: pending.family.trim(), weight: +pending.weight, style: pending.style, data: pending.data }); toast(`${pending.family} added`, { icon: "check", tone: "brand" }); setPending(null); q.setData(await api.listFonts()); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const remove = async (f) => { try { await api.deleteFont(f.id); q.setData((q.data || []).filter((x) => x.id !== f.id)); toast(`${f.family} ${f.weight} removed`, { icon: "trash" }); } catch (e) { toast(e.message); } };
  const label = (w) => WEIGHTS.find(([n]) => n === w)?.[1] || w;
  return html`<div class="card col" style="gap:16px" id="st-fonts"><b class="t-heading">Fonts</b>
    <${Async} q=${q} skeleton=${html`<${Skeleton} card=${false} rows=${1} />`}>${(fs) => fs.length ? html`<div class="col" style="gap:8px">${fs.map((f) => html`<div key=${f.id} class="row between" data-font=${f.family}><div><b class="t-label">${f.family}</b><p class="t-small muted">${label(f.weight)}${f.style === "italic" ? " italic" : ""} · ${f.format.toUpperCase()} · ${Math.max(1, Math.round(f.size / 1024))} KB</p></div><${Btn} kind="ghost" size="sm" onClick=${() => remove(f)}>Remove<//></div>`)}</div>` : html`<p class="t-small muted">No fonts added yet.</p>`}<//>
    <input type="file" accept=".ttf,.otf,.woff,.woff2,font/*" class="hide" ref=${fileRef} onChange=${(e) => { const f = e.target.files[0]; e.target.value = ""; pick(f); }} />
    ${pending ? html`<div class="col" style="gap:12px" id="font-form">
        <p class="t-small muted">${pending.name}</p>
        <${Field} label="Family name (what graphics call it)" id="font-family"><input id="font-family" class="input" value=${pending.family} maxlength="60" onInput=${(e) => setPending({ ...pending, family: e.target.value })} /><//>
        <div class="row" style="gap:12px">
          <${Field} label="Weight" id="font-weight"><select id="font-weight" class="input" value=${pending.weight} onChange=${(e) => setPending({ ...pending, weight: +e.target.value })}>${WEIGHTS.map(([n, l]) => html`<option key=${n} value=${n}>${n} ${l}</option>`)}</select><//>
          <${Field} label="Style" id="font-style"><select id="font-style" class="input" value=${pending.style} onChange=${(e) => setPending({ ...pending, style: e.target.value })}><option value="normal">Normal</option><option value="italic">Italic</option></select><//>
        </div>
        <div class="row" style="gap:8px;justify-content:flex-end"><${Btn} kind="ghost" size="sm" onClick=${() => setPending(null)}>Cancel<//><${Btn} size="sm" id="font-save" disabled=${busy || !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(pending.family.trim())} onClick=${save}>${busy ? "Adding…" : "Add font"}<//></div>
      </div>` : html`<div class="row"><${Btn} kind="secondary" size="sm" icon="plus" id="add-font" onClick=${() => fileRef.current.click()}>Add a font<//></div>`}
  </div>`;
}

// /settings, as in the mock: one panel with side tabs. Every tab is real: the profile, the plan's cloud minutes and the
// last two weeks of renders, logins, the friend code, the brand (logo and fonts) and the connected apps. Plan and Usage
// open the Usage & billing page.
const SET_TABS = [
  ["pro", "Personal profile", "user", "ti-lime"], ["ses", "All sessions", "monitor", "ti-blue"], ["gift", "Gifts", "gift", "ti-purple"],
  ["plan", "Plan", "crown", "ti-teal", "/billing"], ["use", "Usage", "chart", "ti-silver"],
  ["brand", "Brand", "pen", "ti-dark"], ["apps", "Connected apps", "link", "ti-dark"], ["promo", "Promo code", "price", "ti-dark"],
];
const sDay = (iso) => new Date(iso + (iso.length === 10 ? "T00:00:00Z" : "")).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function SettingsPage({ initialTab }) {
  const toast = useToast(); const { go } = useNav(); const { user, setUser, openAdd } = useApp();
  const [tab, setTab] = useState(() => { if (initialTab) return initialTab; let t = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("p") : null; if (t === "usage") t = "use"; return SET_TABS.some((x) => x[0] === t && !x[4]) ? t : "pro"; });
  const pick = (t) => { if (t[4]) { go(t[4]); return; } setTab(t[0]); try { history.replaceState(history.state, "", "/settings" + (t[0] === "pro" ? "" : "?p=" + t[0])); } catch {} };
  return html`<div class="page mkp"><div class="mk-page"><div class="set" id="settings">
    <div class="set-nav" role="tablist" aria-label="Settings">
      <div class="ws">Workspace<b>${user?.name || user?.email || "You"}</b></div>
      ${SET_TABS.map((t) => html`<button key=${t[0]} class="sn" type="button" role="tab" data-p=${t[0]} aria-current=${tab === t[0] ? "true" : undefined} aria-selected=${tab === t[0]} onClick=${() => pick(t)}><span class=${"tile-ic " + t[3]}><${RI} n=${t[2]} /></span>${t[1]}</button>`)}
    </div>
    <div class="set-main">
      <div class="set-pane on" key=${tab}>
        ${tab === "pro" ? html`<${SetProfile} /> ` : tab === "ses" ? html`<div class="sp-head"><div style="flex:1"><h3>All sessions</h3><p>Every browser, app and AI signed in to your Rendrr account.</p></div></div><${LoginsCard} />`
        : tab === "gift" ? html`<${SetGifts} />` : tab === "promo" ? html`<${SetPromo} />`
        : tab === "use" ? html`<${SetUsage} />` : tab === "brand" ? html`<${SetBrand} />` : html`<${SetApps} />`}
      </div>
      <a class="helpfab" href="/learn" aria-label="Help" onClick=${(e) => { e.preventDefault(); go("/learn"); }}>?</a>
    </div>
  </div></div></div>`;
}

function SetProfile() {
  const toast = useToast(); const { go } = useNav(); const { user, setUser } = useApp();
  const bq = useAsync(() => api.getBillingOverview(), []);
  const [edit, setEdit] = useState(false); const [name, setName] = useState(user?.name || ""); const [email, setEmail] = useState(user?.email || ""); const [busy, setBusy] = useState(false);
  const [confirmFinals, setConfirmFinals] = useState(false); const photoRef = useRef();
  const save = async () => { setBusy(true); try { const u = await api.updateProfile({ name, email }); setUser({ ...u }); setEdit(false); toast("Saved", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const photo = (f) => { const r = new FileReader(); r.onload = async () => { try { const u = await api.updateProfile({ photo: r.result }); setUser({ ...u }); toast("Photo updated", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } }; r.readAsDataURL(f); };
  const reset = async () => { try { await api.sendReset(user.email); toast("We sent a link to " + user.email + " to set a new password", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } };
  const delFinals = async () => { setBusy(true); try { const r = await api.deleteAllFinals(); setConfirmFinals(false); toast(r.deleted + (r.deleted === 1 ? " final deleted" : " finals deleted"), { icon: "trash" }); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  return html`
    <div class="sp-head">
      <button class="av-btn" type="button" aria-label="Change photo" onClick=${() => photoRef.current.click()}><span class="av-in">${user?.photo ? html`<img src=${user.photo} alt="" />` : initials(user?.name)}</span></button>
      <input type="file" accept="image/*" class="hide" ref=${photoRef} onChange=${(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) photo(f); }} />
      <div><h3>${user?.name || "Your name"} <button class="edit-chip" type="button" id="st-edit" onClick=${() => setEdit(!edit)}><${RI} n="pen" />${edit ? "Close" : "Edit"}</button></h3><p>${user?.email}</p></div>
    </div>
    ${edit && html`<div class="srows sp-edit">
      <div class="srow"><label class="t" for="st-name"><b>Name</b></label><input id="st-name" class="input" value=${name} onInput=${(e) => setName(e.target.value)} /></div>
      <div class="srow"><label class="t" for="st-email"><b>Email</b><small>We send a link to the new address first</small></label><input id="st-email" class="input" type="email" value=${email} onInput=${(e) => setEmail(e.target.value)} /></div>
      <div class="srow" style="justify-content:flex-end"><button class="btn sm b-quiet" type="button" onClick=${() => setEdit(false)}>Cancel</button><button class="btn sm b-white" type="button" id="save-profile" disabled=${busy} onClick=${save}>${busy ? "Saving…" : "Save"}</button></div>
    </div>`}
    <${Async} q=${bq} skeleton=${html`<div class="set-cards"><div class="mcard"><div class="skeleton" style="height:120px" /></div><div class="mcard"><div class="skeleton" style="height:120px" /></div></div>`}>${(b) => {
      const m = b.meters.find((x) => x.metric === "cloud") || b.meters.find((x) => x.metric === "export") || b.meters.find((x) => x.included != null);
      const left = m && m.included != null ? Math.max(0, Math.round(m.included - m.used)) : null;
      const days = (b.days || []).slice(-14).map((d) => ({ date: d.date, min: (d.export || 0) + (d.preview || 0) + (d.footage || 0) }));
      const max = Math.max(1, ...days.map((d) => d.min)); const top = days.reduce((k, d, i) => (d.min > days[k].min ? i : k), 0);
      return html`<div class="set-cards">
        <div class="mcard" id="st-minutes"><div class="lbl"><span>Cloud minutes</span><button class="edit-chip" type="button" onClick=${() => go("/pricing")}>Learn more</button></div>
          ${left == null ? html`<div class="big">${Math.round(m?.used || 0)}<small>minutes used</small></div>` : html`<div class="big">${left}<small>of ${Math.round(m.included)} left</small></div><div class="bar-p"><i style=${{ width: Math.min(100, (left / (m.included || 1)) * 100) + "%" }} /></div>`}
          <div class="row"><button class="btn sm b-white" type="button" onClick=${() => go("/billing")}><${RI} n="plus" />${b.plan === "trial" ? "Get Editor Pro" : "Plan and billing"}</button><span class="mc-sub">Resets ${sDay(b.period.end)}</span></div></div>
        <div class="mcard" id="st-history"><div class="lbl"><span>Usage history</span><a class="edit-chip" href="/usage" onClick=${(e) => { e.preventDefault(); go("/usage"); }}>See all</a></div>
          <div class="ubars grow">${days.map((d, k) => html`<i key=${d.date} class=${k === top && d.min > 0 ? "hi" : ""} style=${{ "--h": Math.max(3, (d.min / max) * 100) + "%", "--k": k }} title=${Math.round(d.min * 10) / 10 + " min · " + sDay(d.date)} />`)}</div>
          ${days.length > 0 && html`<div class="udates"><span>${sDay(days[0].date)}</span><span>${sDay(days[Math.floor(days.length / 2)].date)}</span><span>${sDay(days[days.length - 1].date)}</span></div>`}</div>
      </div>`; }}<//>
    <div class="srows">
      <div class="srow"><div class="t"><b>Password</b><small>We email you a link to set a new one</small></div><button class="btn sm b-white" type="button" id="st-password" onClick=${reset}>Change</button></div>
      <div class="srow"><div class="t"><b>Final exports</b><small>Kept until you delete them</small></div><button class="btn sm b-danger" type="button" id="delete-finals" onClick=${() => setConfirmFinals(true)}>Delete all finals</button></div>
      <div class="srow"><div class="t"><b>Log out</b><small>On this browser</small></div><button class="btn sm b-quiet" type="button" id="st-logout" onClick=${async () => { await api.logout(); setUser(null); go("/login"); }}><${RI} n="out" />Log out</button></div>
    </div>
    ${confirmFinals && html`<${Modal} title="Delete all finals?" sub="Every exported final is removed from our servers. Your previews and edits stay, so you can render again." onClose=${() => setConfirmFinals(false)} footer=${html`<${Btn} kind="secondary" onClick=${() => setConfirmFinals(false)}>Keep them<//><${Btn} id="confirm-delete-finals" disabled=${busy} onClick=${delFinals}>${busy ? "Deleting…" : "Delete all finals"}<//>`} />`}`;
}

function SetGifts() {
  const toast = useToast(); const { go } = useNav(); const q = useAsync(() => api.getReferrals(), []);
  return html`<div class="sp-head"><div style="flex:1"><h3>Gifts</h3><p>Give a friend a free month of Editor Pro. You get $5 when they pay for the $5 plan.</p></div><button class="btn sm b-quiet" type="button" onClick=${() => go("/refer")}>Refer and earn</button></div>
    <${Async} q=${q} skeleton=${html`<div class="srows"><div class="srow"><div class="skeleton sk-line" style="width:60%" /></div></div>`}>${(d) => { const link = (typeof window !== "undefined" ? window.location.origin : "https://app.rendrr.live") + "/?ref=" + d.code; return html`<div class="srows">
      <div class="srow"><div class="t"><b>Your link</b><small>${link.replace(/^https?:\/\//, "")}</small></div><button class="btn sm b-white" type="button" id="st-ref-copy" onClick=${() => copyText(link, toast)}><${RI} n="copy" />Copy link</button></div>
      <div class="srow"><div class="t"><b>Your code</b><small>Friends can type it when they sign up</small></div><button class="selbox" type="button" onClick=${() => copyText(d.code, toast)}>${d.code}<${RI} n="copy" /></button></div>
      <div class="srow"><div class="t"><b>Friends</b><small>${d.counts.signedUp} signed up · ${d.counts.paid} paid for Editor Pro</small></div><span class="mc-sub">$${((d.counts.paid * (d.rewardCents || 500)) / 100).toFixed(0)} earned</span></div>
    </div>`; }}<//>`;
}

function SetPromo() {
  const toast = useToast(); const q = useAsync(() => api.getReferrals(), []); const [code, setCode] = useState(""); const [busy, setBusy] = useState(false);
  const claim = async (e) => { e.preventDefault(); setBusy(true); try { q.setData(await api.claimReferral(code.trim().toUpperCase())); toast("Code added. Your first month of Editor Pro is free.", { icon: "check", tone: "brand" }); } catch (err) { toast(err.message, { icon: "alert" }); } finally { setBusy(false); } };
  return html`<div class="sp-head"><div style="flex:1"><h3>Promo code</h3><p>Got a friend's code? Add it for a free month of Editor Pro.</p></div></div>
    <${Async} q=${q} skeleton=${html`<div class="srows"><div class="srow"><div class="skeleton sk-line" style="width:60%" /></div></div>`}>${(d) => d.referredBy ? html`<div class="srows"><div class="srow"><div class="t"><b>Code added</b><small>You joined with ${d.referredBy.name}'s code.</small></div><span class="tag t-lime"><span>Free month</span></span></div></div>`
      : d.canClaim === false ? html`<div class="srows"><div class="srow"><div class="t"><b>No code to add</b><small>A friend's code can only be added in your first days.</small></div></div></div>`
      : html`<form class="srows" onSubmit=${claim} id="st-promo"><div class="srow"><label class="t" for="st-code"><b>Code</b><small>8 letters and numbers</small></label><input id="st-code" class="input" maxlength="8" placeholder="K7QM4ZPA" value=${code} onInput=${(e) => setCode(e.target.value.toUpperCase())} /><button class="btn sm b-white" type="submit" disabled=${busy || code.trim().length !== 8}>${busy ? "Adding…" : "Add"}</button></div></form>`}<//>`;
}

function SetBrand() {
  const toast = useToast(); const { user, setUser } = useApp(); const logoRef = useRef();
  const setLogo = async (data) => { try { const u = await api.uploadLogo(data); setUser({ ...u }); toast(data ? "Logo saved" : "Logo removed", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } };
  return html`<div class="sp-head"><div style="flex:1"><h3>Brand</h3><p>Your logo on review pages, and fonts your graphics can use.</p></div></div>
    <div class="srows" style="margin-bottom:22px"><div class="srow"><div class="logo-prev">${user?.logo ? html`<img src=${user.logo} alt="Your logo" />` : html`<span class="t-small muted">No logo</span>`}</div><div class="t"><b>Logo on review pages</b><small>Clients see it when you send a review link</small></div>
      <input type="file" accept="image/*" class="hide" ref=${logoRef} onChange=${(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) { const r = new FileReader(); r.onload = () => setLogo(r.result); r.readAsDataURL(f); } }} />
      ${user?.logo && html`<button class="btn sm b-quiet" type="button" onClick=${() => setLogo(null)}>Remove</button>`}<button class="btn sm b-white" type="button" id="upload-logo" onClick=${() => logoRef.current.click()}>Upload logo</button></div></div>
    <${FontsCard} />`;
}

function SetApps() {
  const toast = useToast(); const { go } = useNav(); const { openAdd } = useApp();
  const dq = useAsync(() => api.getDriveStatus(), []); const [dbusy, setDbusy] = useState(false);
  const toggleDrive = async () => { setDbusy(true); try { const d = dq.data?.connected ? await api.disconnectDrive() : await api.connectDrive(); dq.setData(d); toast(d.connected ? "Google Drive connected" : "Google Drive disconnected", { icon: "drive" }); } catch (e) { toast(e.message); } finally { setDbusy(false); } };
  const allowWrite = async () => { setDbusy(true); try { const d = await api.connectDrive(true); dq.setData(d); toast(d.saveAnywhere ? "Finals can now be saved into your folders" : "Google did not allow saving into your folders", { icon: "drive" }); } catch (e) { toast(e.message); } finally { setDbusy(false); } };
  const connectPhotos = async () => { setDbusy(true); try { const d = await api.connectDrive(false, true); dq.setData(d); toast(d.photos ? "Google Photos connected" : "Google did not allow Google Photos. Try again and tick Google Photos.", { icon: "image" }); } catch (e) { toast(e.message); } finally { setDbusy(false); } };
  return html`<div class="sp-head"><div style="flex:1"><h3>Connected apps</h3><p>The AI apps that edit for you and where your footage and finals live.</p></div><button class="btn sm b-quiet" type="button" id="st-manage-ai" onClick=${() => go("/connect")}>Manage AI apps</button></div>
    <div class="srows" id="st-ai" style="margin-bottom:22px">${AI_APPS.map((a) => html`<div key=${a.id} class="srow" data-ai-row=${a.id}><${BrandLogo} brand=${a.id} size=${36} /><div class="t"><b>${a.name}</b><small>${a.soon ? "Coming soon" : "Edits your videos through your Rendrr connector"}</small></div></div>`)}</div>
    <div style="margin-bottom:22px"><${ExportsCard} /></div>
    <${Async} q=${dq} skeleton=${html`<${Skeleton} card=${false} rows=${3} />`}>${(d) => html`<div class="srows" id="st-storage">
      <div class="srow" data-storage="drive"><${BrandLogo} brand="drive" size=${36} /><div class="t"><b>Google Drive</b><small>${d.connected ? "Connected as " + d.email : "Not connected"}</small></div><button class="btn sm b-quiet" type="button" id="drive-toggle" disabled=${dbusy} onClick=${toggleDrive}>${d.connected ? "Disconnect" : "Connect"}</button></div>
      ${d.connected && !d.saveAnywhere ? html`<div class="srow" id="drive-write-row"><div class="t"><b>Save finals into your folders</b><small>Lets Rendrr put finals in any Drive folder you pick</small></div><button class="btn sm b-white" type="button" id="drive-write" disabled=${dbusy} onClick=${allowWrite}>Allow</button></div>` : null}
      <div class="srow" data-storage="photos"><${BrandLogo} brand="photos" size=${36} /><div class="t"><b>Google Photos</b><small>${d.photos ? "Allowed. Rendrr only sees what you choose." : "Not connected"}</small></div>${d.photos ? html`<span class="mc-sub"><i class="dot on" /> Ready</span>` : html`<button class="btn sm b-quiet" type="button" id="photos-connect" disabled=${dbusy} onClick=${connectPhotos}>Connect</button>`}</div>
      <div class="srow" data-storage="dropbox"><${BrandLogo} brand="dropbox" size=${36} /><div class="t"><b>Dropbox</b><small>Paste a share link when you add footage. No sign-in needed.</small></div><button class="btn sm b-quiet" type="button" id="dropbox-add" onClick=${() => openAdd()}>Add footage</button></div>
    </div>`}<//>
    <div class="sp-head" style="margin-top:28px"><div style="flex:1"><h3>Stock footage and AI</h3><p>Search stock libraries and generate clips with your own accounts. Keys are kept encrypted.</p></div><button class="btn sm b-quiet" type="button" id="st-open-stock" onClick=${() => go("/stock")}>Open Stock & AI</button></div>
    <${StockConnections} />`;
}

export {
  LoginPage, Shell, SourceBadge, DrivePicker, AddFootageModal, LibraryPage, DeleteVideoModal, FootagePage, NewProjectModal, VideoOrderPicker, ProjectsPage, FolderPage,
  StyleVideo, StyleArt, ReferencePicker, StylesPage, StylePacks, HomePage, CreatePage, FormPage, ExploreFeed, PublishModal, CreateLinkModal, ClientReviewPage, ConnectPage,
  SettingsPage,
};
