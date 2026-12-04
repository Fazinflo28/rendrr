/* ===================== app: routes + root ===================== */
// Ported from ui/rendrr-ui-v2.html (app script). The route is the real URL (Next.js); `go` pushes it.
// Screen paths:
//   /explore (public)  /create/:cat (public, actions gated)  /styles (public)  /library  /library/:id  /projects  /projects/:id
//   /my-templates (templates saved, bought or made)  /earnings (what templates earned)
//   Community (public to read): /feed, /feed/c/:slug (a channel), /feed/dm/:id (a direct message), /creators, /academy,
//   /u/:handle (a profile); /profile opens your own (asks to log in).
//   /pricing (public: the plans)  /download (public: the Mac and Windows apps)  /editor/:id  /review/:token  /connect  /usage (Usage & billing)  /billing (its Billing tab)  /admin (team)  /settings
//   Login is a modal over Explore (Higgsfield-style): browse free, act after logging in. /login opens that modal.
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, useCallback, html, ToastHost, useToast, readTheme, applyTheme, NavCtx, AppCtx, EmptyState, Btn, Icon, useNav, useApp, forgetPages } from "./ui";
import { AppIcon, Mark } from "./logo";
import { BrandLogo } from "./brandLogos";
import { appLink, isChallenge } from "./desktopLogin";
import { AssetsPage } from "./assets";
import { AddPickPage } from "./addPick";
import { LoginPage, HomePage, CreatePage, FormPage, LibraryPage, FootagePage, ProjectsPage, FolderPage, StylesPage, ClientReviewPage, ConnectPage, SettingsPage, Shell } from "./screens";
import { UsageBillingPage, LimitDialog, LockedPage } from "./billing";
import { ConnectMediaPage } from "./connectMedia";
import { AdminPage } from "./admin";
import { PricingPage } from "./pricing";
import { DownloadPage } from "./download";
import { Onboarding } from "./onboarding";
import { ReferPage, CreatorProgramPage, keepRefFromAddress } from "./earn";
import { StoryboardsPage } from "./storyplan";
import { TemplatesPage, TemplatePage } from "./templates";
import { MyTemplatesPage, EarningsPage } from "./market";
import { EditorPage } from "./editor";
import { FeedPage, CreatorsPage, AcademyPage } from "./community";
import { ProfilePage, MyProfilePage, PortfolioPage } from "./profile";
import { api } from "./api";
import { StockPage } from "./stock";
import { RunningRenders } from "./runs";
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } }; // a bad %-escape in a link stays as typed
// /upload: Add footage, open over your projects (the same window the Add footage buttons open).
function UploadRoute() {
  const { openAdd } = useApp(); const { go } = useNav();
  useEffect(() => { go("/projects"); openAdd(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return html`<${ProjectsPage} />`;
}
const ROUTES = [
  [/^\/(explore|home)?$/, () => html`<${HomePage} />`, { pub: true }],
  [/^\/create\/([^/]+)$/, (m) => html`<${CreatePage} cat=${m[1]} />`, { pub: true }],
  [/^\/(short|long)-form$/, (m) => html`<${FormPage} key=${m[1]} form=${m[1]} />`, { pub: true }],
  [/^\/storyboard$/, () => html`<${StoryboardsPage} />`],
  [/^\/styles$/, () => html`<${StylesPage} />`, { pub: true }],
  [/^\/templates$/, () => html`<${TemplatesPage} />`, { pub: true }],
  [/^\/connect-media$/, () => html`<${ConnectMediaPage} />`, { pub: true }],
  [/^\/by-creator$/, () => html`<${TemplatesPage} key="cr" creators />`, { pub: true }],
  [/^\/templates\/([^/]+)$/, (m) => html`<${TemplatePage} key=${m[1]} id=${m[1]} />`, { pub: true }],
  [/^\/pricing$/, () => html`<${PricingPage} />`, { pub: true }],
  [/^\/download$/, () => html`<${DownloadPage} />`, { pub: true }],
  [/^\/my-templates$/, () => html`<${MyTemplatesPage} />`],
  [/^\/earnings$/, () => html`<${EarningsPage} />`],
  [/^\/refer$/, () => html`<${ReferPage} />`],
  [/^\/creator-program$/, () => html`<${CreatorProgramPage} />`],
  [/^\/feed$/, () => html`<${FeedPage} />`, { pub: true }],
  [/^\/feed\/c\/([^/]+)$/, (m) => html`<${FeedPage} channel=${dec(m[1])} />`, { pub: true }],
  [/^\/feed\/dm\/([^/]+)$/, (m) => html`<${FeedPage} dm=${dec(m[1])} />`, { pub: true }],
  [/^\/creators$/, () => html`<${CreatorsPage} />`, { pub: true }],
  [/^\/academy$/, () => html`<${AcademyPage} />`, { pub: true }],
  [/^\/u\/([^/]+)$/, (m) => html`<${ProfilePage} key=${m[1]} handle=${dec(m[1])} />`, { pub: true }],
  [/^\/p\/([^/]+)$/, (m) => html`<${PortfolioPage} key=${m[1]} handle=${dec(m[1])} />`, { bare: true, pub: true }],
  [/^\/profile$/, () => html`<${MyProfilePage} />`],
  [/^\/library$/, () => html`<${AssetsPage} section="videos" />`],
  [/^\/assets$/, () => html`<${AssetsPage} section="all" />`],
  [/^\/assets\/(videos|images|elements|audio|favorites|trash)$/, (m) => html`<${AssetsPage} key=${m[1]} section=${m[1]} />`],
  [/^\/library\/([^/]+)$/, (m) => html`<${FootagePage} id=${m[1]} />`],
  [/^\/projects$/, () => html`<${ProjectsPage} />`],
  [/^\/upload$/, () => html`<${UploadRoute} />`],
  [/^\/projects\/([^/]+)$/, (m) => html`<${FolderPage} id=${m[1]} />`],
  [/^\/editor\/([^/]+)$/, (m) => html`<${EditorPage} id=${m[1]} />`, { full: true }],
  [/^\/review\/([^/]+)$/, (m) => html`<${ClientReviewPage} token=${m[1]} />`, { bare: true }],
  [/^\/add\/([^/]+)$/, (m) => html`<${AddPickPage} id=${m[1]} />`],
  [/^\/connect$/, () => html`<${ConnectPage} />`],
  [/^\/stock$/, () => html`<${StockPage} />`],
  [/^\/usage$/, () => html`<${SettingsPage} key="use" initialTab="use" />`],
  [/^\/usage\/details$/, () => html`<${UsageBillingPage} key="usage" />`],
  [/^\/billing$/, () => html`<${PricingPage} key="billing" focus="billing" />`],
  [/^\/admin$/, () => html`<${AdminPage} />`],
  [/^\/settings$/, () => html`<${SettingsPage} />`],
  [/^\/sso-callback$/, () => null, { bare: true }], // Clerk's old Google return address: sends you to /login (src/app/sso-callback)
  [/^\/drive-done$/, () => html`<${DriveDone} />`, { bare: true }],
  [/^\/desktop-login$/, () => html`<${DesktopLogin} />`, { bare: true }],
  // Supabase Auth: Google (and confirm-email links) come back here; the reset link; the AI connector's consent.
  [/^\/auth\/callback$/, () => html`<${AuthCallback} />`, { bare: true }],
  [/^\/reset-password$/, () => html`<${ResetPassword} />`, { bare: true }],
  [/^\/oauth\/consent$/, () => html`<${OAuthConsent} />`, { bare: true }],
];

// Any other address: say so instead of quietly showing Explore.
function NotFound() {
  const { go } = useNav();
  return html`<div class="page"><${EmptyState} icon="search" title="That page does not exist" text="The link may be old or mistyped." action=${html`<${Btn} onClick=${() => go("/explore")}>Go to Explore<//>`} /></div>`;
}
const NOT_FOUND = [/^/, () => html`<${NotFound} />`, { pub: true }];

// Log the Mac app in through the browser (api.startBrowserLogin). Two halves on one page:
//  ?c=<challenge>  in the browser: the logged-in person allows it, and the page hands a grant to the app (rendrr://).
//  ?grant=<grant>  in the app (it opens this page with the grant): trade it for a login, then go to Projects.
// While a login or a connection finishes: only a spinner in the middle of the screen, no card.
const Waiting = ({ label }) => html`<div class="dl-wrap" role="status" aria-live="polite"><span class="dl-spin" aria-hidden="true" /><span class="sr-only">${label}</span></div>`;

// The connect card (approved design "A · Linked"): Rendrr's icon linked to the app asking (the Mac/PC app, Claude…),
// the account it will use, what it can do, then Cancel / Allow. busy: the link runs while it finishes; done: it locks in.
const initialOf = (u) => ((u?.name || u?.email || "?").trim()[0] || "?").toUpperCase();
function ConnectCard({ id, other, title, sub, user, onSwitch, perks = [], allowId, allowLabel = "Allow", onAllow, cancelId, cancelLabel = "Cancel", onCancel, busy, done, foot, extra }) {
  const st = done ? " is-done" : busy ? " is-busy" : "";
  return html`<div class="dl-wrap"><div class=${"cc" + st} id=${id}>
    <div class="cc-pair" aria-hidden="true"><span class="cc-ic cc-l"><${AppIcon} size=${56} /></span><span class="cc-link"><span class="cc-node">${done ? html`<${Icon} name="check" size="12" />` : ""}</span></span><span class="cc-ic cc-r">${other}</span></div>
    <h1 class="cc-in" style="--d:1">${title}</h1>
    <p class="cc-sub cc-in" style="--d:2">${sub}</p>
    ${user && html`<div class="cc-acct cc-in" style="--d:3"><span class="cc-av">${initialOf(user)}</span><span class="cc-who">${user.name && user.name !== user.email ? html`<b>${user.name}</b>` : ""}<small>${user.email || ""}</small></span>${onSwitch && !done && html`<button type="button" class="cc-switch" id=${id + "-switch"} onClick=${onSwitch}>Not you?</button>`}</div>`}
    ${perks.length > 0 && html`<ul class="cc-perks">${perks.map((t, i) => html`<li class="cc-in" style=${"--d:" + (4 + i)}><${Icon} name="check" size="16" /><span>${t}</span></li>`)}</ul>`}
    ${extra}
    ${onAllow && html`<div class="cc-row cc-in" style=${"--d:" + (4 + perks.length)}>${onCancel && html`<${Btn} kind="secondary" id=${cancelId} disabled=${busy} onClick=${onCancel}>${cancelLabel}<//>`}<${Btn} id=${allowId} disabled=${busy} onClick=${onAllow}>${busy ? html`<span class="cc-spin" aria-hidden="true" />One moment…` : allowLabel}<//></div>`}
    ${foot && html`<div class="cc-foot cc-in" style=${"--d:" + (5 + perks.length)}><${Icon} name="lock" size="13" /><span>${foot}</span></div>`}
  </div></div>`;
}
const DeviceTile = () => html`<span class="cc-tile"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="11.5" rx="2" /><path d="M1.5 19.5h21" /></svg></span>`;
const aiBrand = (name) => /claude|anthropic/i.test(name) ? "claude" : /chatgpt|openai/i.test(name) ? "chatgpt" : /gemini/i.test(name) ? "gemini" : "";

function DesktopLogin() {
  const { user, setUser, auth, openLogin } = useApp(); const { go } = useNav();
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const c = q.get("c") || "", grant = q.get("grant") || "";
  const [state, setState] = useState(grant ? "finishing" : "ask"); // ask | allowing | done | cancelled | error | finishing
  const [msg, setMsg] = useState(""); const [openLink, setOpenLink] = useState("");
  useEffect(() => {
    if (!grant) return;
    (async () => {
      try { const u = await api.finishDesktopLogin(grant); setUser(u); go("/projects"); }
      catch (e) { setState("error"); setMsg(e.message); }
    })();
  }, []);
  const allow = async () => {
    setState("allowing");
    try {
      const r = await api.approveDesktopLogin(c);
      const link = appLink(r.grant);
      setOpenLink(link); setState("done");
      window.location.href = link;
    } catch (e) { setState("error"); setMsg(e.message); }
  };
  const card = (body) => html`<div class="dl-wrap"><div class="dl-card" id="desktop-login"><${AppIcon} size=${56} />${body}</div></div>`;
  if (grant) return state === "error"
    ? card(html`<h1>Not logged in</h1><p>${msg}</p><div class="dl-row"><${Btn} id="dl-again" onClick=${() => go("/login")}>Try again<//></div>`)
    : html`<${Waiting} label="Logging you in" />`;
  if (!isChallenge(c)) return card(html`<h1>This link is not right</h1><p>Open the Rendrr app and click <b>Log in with your browser</b> again.</p>`);
  if (!user) return auth === "checking" ? html`<${Waiting} label="One moment" />`
    : card(html`<h1>Log in to the Rendrr app</h1><p>First log in to Rendrr in this browser. Then you can allow the app.</p><div class="dl-row"><${Btn} id="dl-login" onClick=${() => openLogin()}>Log in<//></div>`);
  const switchUser = async () => { await api.logout(); setUser(null); openLogin(); };
  if (state === "done") return html`<${ConnectCard} id="desktop-login" other=${html`<${DeviceTile} />`} done title="You're logged in" sub="Go back to the Rendrr app. You can close this tab." user=${user}
    extra=${html`<div class="cc-row one cc-in" style="--d:4"><a class="btn" id="dl-open" href=${openLink}>Open Rendrr</a></div>`} />`;
  if (state === "cancelled") return card(html`<h1>Cancelled</h1><p>The app was not logged in. You can close this tab.</p>`);
  if (state === "error") return card(html`<h1>That did not work</h1><p>${msg}</p><p class="dl-note">Open the Rendrr app and click <b>Log in with your browser</b> again.</p>`);
  return html`<${ConnectCard} id="desktop-login" other=${html`<${DeviceTile} />`} busy=${state === "allowing"}
    title="Log in to the Rendrr app" sub="The app on this computer will use the account below." user=${user} onSwitch=${switchUser}
    perks=${["Open your projects and footage", "Render and export on this computer", "Stay logged in until you log out"]}
    cancelId="dl-cancel" onCancel=${() => setState("cancelled")} allowId="dl-allow" onAllow=${allow}
    foot=${html`Only allow if you just clicked <b>Log in with your browser</b>`} />`;
}

// Supabase Auth sends the browser back here after Google (or a confirm-email link): the code in the URL becomes this
// browser's session (supabase-js trades it), then on to where the person was going.
function AuthCallback() {
  const { setUser } = useApp(); const { go } = useNav();
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const next = q.get("next") || "/explore";
    // Security: only a page on this site (a "/\\evil.com" or "/%09/evil.com" trick resolves to another site and is refused).
    let safe = "/explore";
    try { const to = new URL(next, window.location.origin); if (to.origin === window.location.origin) safe = to.pathname + to.search + to.hash; } catch {}
    (async () => {
      try {
        if (q.get("error_description")) throw new Error(q.get("error_description"));
        for (let i = 0; i < 40 && !(await api.hasSession()); i++) await new Promise((r) => setTimeout(r, 150));
        if (!(await api.hasSession())) throw new Error("We could not log you in. Try again.");
        const u = await api.getProfile(); setUser(u);
        window.location.replace(safe);
      } catch (e) { setMsg(e.message || "We could not log you in. Try again."); }
    })();
  }, []);
  if (!msg) return html`<${Waiting} label="Logging you in" />`;
  return html`<div class="dl-wrap"><div class="dl-card" id="auth-callback"><${AppIcon} size=${56} /><h1>Not logged in</h1><p>${msg}</p><div class="dl-row"><${Btn} onClick=${() => go("/login")}>Try again<//></div></div></div>`;
}

// The reset link from the email lands here (it logs this browser in for the change): pick a new password.
function ResetPassword() {
  const { setUser } = useApp();
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [ready, setReady] = useState(null);
  useEffect(() => { (async () => { for (let i = 0; i < 40 && !(await api.hasSession()); i++) await new Promise((r) => setTimeout(r, 150)); setReady(await api.hasSession()); })(); }, []);
  const save = async (e) => { e.preventDefault(); setBusy(true); setMsg(""); try { const u = await api.completeReset("", pw); setUser(u); window.location.replace("/explore"); } catch (er) { setMsg(er.message); setBusy(false); } };
  return html`<div class="dl-wrap"><div class="dl-card" id="reset-password"><${AppIcon} size=${56} />${ready === false
    ? html`<h1>This link has expired</h1><p>Ask for a new reset email from the login window (Forgot password).</p>`
    : html`<h1>Set a new password</h1><form class="col" style="gap:10px;width:100%" onSubmit=${save}><input class="input" id="new-password" type="password" autocomplete="new-password" placeholder="New password (8+ characters)" value=${pw} onInput=${(e) => setPw(e.target.value)} />
        ${msg && html`<p role="alert" class="t-small">${msg}</p>`}<div class="dl-row"><${Btn} id="save-password" type="submit" disabled=${busy || ready == null || pw.length < 8}>${busy ? "Saving…" : "Save and log in"}<//></div></form>`}</div></div>`;
}

// The AI connector logging in (Supabase's OAuth server sends Claude or ChatGPT here): log in if needed, then allow it.
// Security: the OAuth server's answer is only followed to a web address or an app's own link, never a javascript: or
// data: one; and the consent card says where the connection goes, so a look-alike app named "Claude" stands out.
const okRedirect = (u) => { try { return !/^(javascript|data|vbscript|file|blob):$/i.test(new URL(u).protocol); } catch { return false; } };
const goRedirect = (u) => { if (!okRedirect(u)) throw new Error("That app's return address is not safe, so Rendrr did not open it."); window.location.replace(u); };
const KNOWN_AI_HOSTS = /(^|\.)(claude\.ai|anthropic\.com|chatgpt\.com|openai\.com)$/i;
const redirectHost = (u) => { try { const x = new URL(u); return x.protocol === "http:" || x.protocol === "https:" ? x.hostname : x.protocol.replace(/:$/, ""); } catch { return ""; } };

function OAuthConsent() {
  const { user, setUser, auth, openLogin } = useApp();
  const id = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("authorization_id") || "" : "";
  const [d, setD] = useState(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user || !id) return;
    api.oauthDetails(id).then((x) => { if (x?.redirect_url && !x.authorization_id) goRedirect(x.redirect_url); else setD(x); }).catch((e) => setErr(e.message));
  }, [user, id]);
  const [done, setDone] = useState(false);
  // Allow: the link locks in for a moment (the success animation), then back to the app.
  const decide = async (allow) => { setBusy(true); try { const r = await api.oauthDecide(id, allow); if (!okRedirect(r.redirect_url)) throw new Error("That app's return address is not safe, so Rendrr did not open it."); if (allow) { setDone(true); setTimeout(() => goRedirect(r.redirect_url), 700); } else goRedirect(r.redirect_url); } catch (e) { setErr(e.message); setBusy(false); } };
  const card = (body) => html`<div class="dl-wrap"><div class="dl-card" id="oauth-consent"><${AppIcon} size=${56} />${body}</div></div>`;
  if (!id) return card(html`<h1>This link is not right</h1><p>Start again from Claude or ChatGPT: add the Rendrr connector, then Connect.</p>`);
  if (!user) return auth === "checking" ? html`<${Waiting} label="One moment" />` : card( html`<h1>Log in to connect</h1><p>Log in to Rendrr, then allow the connection.</p><div class="dl-row"><${Btn} id="oauth-login" onClick=${() => openLogin()}>Log in<//></div>`);
  if (err) return card(html`<h1>That did not work</h1><p>${err}</p>`);
  if (!d) return html`<${Waiting} label="One moment" />`;
  const app = d.client?.client_name || d.client?.name || "This app";
  const host = redirectHost(d.redirect_uri || d.redirect_url || "");
  const known = !!host && (KNOWN_AI_HOSTS.test(host) || host === "localhost" || host === "127.0.0.1");
  const brand = aiBrand(app);
  return html`<${ConnectCard} id="oauth-consent" busy=${busy && !done} done=${done}
    other=${brand ? html`<${BrandLogo} brand=${brand} size=${56} className="cc-brand" />` : html`<span class="cc-tile"><${Icon} name="spark" size="28" /></span>`}
    title=${done ? `${app} is connected` : `Connect ${app} to Rendrr`} sub=${done ? `Taking you back to ${host || app}…` : `${app} will be able to edit with you, in your account.`}
    user=${{ ...user, email: d.user?.email || user.email }} onSwitch=${async () => { await api.logout(); setUser(null); openLogin(); }}
    perks=${done ? [] : ["See your footage and edits", "Make cuts, captions and renders", "Turn it off any time in Rendrr › MCP"]}
    extra=${host && !known && !done && html`<p role="alert" id="oauth-warn" class="cc-warn cc-in" style="--d:7"><b>Careful:</b> this is not Claude or ChatGPT. Only click Connect if you set up this app yourself.</p>`}
    cancelId="oauth-deny" cancelLabel="Deny" onCancel=${done ? null : () => decide(false)} allowId="oauth-allow" allowLabel="Connect" onAllow=${done ? null : () => decide(true)}
    foot=${host && !done && html`<span id="oauth-where">Sends you back to <b>${host}</b></span>`} />`;
}

// Google Drive consent without a popup comes back here; finish it with this browser's own login.
function DriveDone() {
  // Google sends the user back here after they allowed Drive (and maybe Google Photos): Rendrr finishes the link with
  // their own login, then says what is now connected and where to go next.
  const [st, setSt] = useState({ state: "busy" }); // busy | ok | err
  const [left, setLeft] = useState(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    (async () => {
      try {
        if (!(await api.hasSession())) throw new Error("Log in to Rendrr first, then connect Google Drive again.");
        const r = await api.completeDrive(q.get("code") || "", q.get("state") || "");
        window.history.replaceState(null, "", "/drive-done"); // the one-time code leaves the address bar
        setSt({ state: "ok", email: r?.email || "", photos: !!r?.photos, write: !!r?.saveAnywhere });
        if (window.opener && !window.opener.closed) setTimeout(() => window.close(), 1600);
        else setLeft(5);
      } catch (e) { setSt({ state: "err", msg: e.message || "Google Drive was not connected. Try again." }); }
    })();
  }, []);
  useEffect(() => {
    if (left == null) return;
    if (left <= 0) { window.location.replace("/library"); return; }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  // Same card as connecting Claude or ChatGPT (OAuthConsent): one look for every connection.
  const card = (body) => html`<div class="dl-wrap"><div class="dl-card" id="drive-done" role="status" aria-live="polite"><${AppIcon} size=${56} />${body}</div></div>`;
  const what = st.photos ? "Google Drive and Google Photos" : "Google Drive";
  if (st.state === "err") return card(html`<h1>That did not work</h1><p>${st.msg}</p>
    <div class="dl-row"><${Btn} id="dd-again" onClick=${() => window.location.assign("/connect-media")}>Try again<//><${Btn} kind="secondary" onClick=${() => window.location.assign("/explore")}>Back to Rendrr<//></div>
    <p class="dl-note">Use the same Google account your footage is in.</p>`);
  if (st.state !== "ok") return html`<${Waiting} label="Connecting Google Drive" />`;
  return card(html`<h1>${what} connected to Rendrr</h1>
    <p>Rendrr can now pick videos${st.photos ? " and pictures" : ""} from <b>${st.email || "your Google account"}</b> and save finals ${st.write ? "into any Drive folder" : "to a Rendrr folder in your Drive"}.</p>
    <div class="dl-row"><${Btn} id="dd-open" onClick=${() => window.location.assign("/library")}>Open your library<//><${Btn} kind="secondary" onClick=${() => window.location.assign("/connect-media")}>Connect more<//></div>
    <p class="dl-note">${window.opener ? "This window closes by itself. " : left != null ? `Taking you to your library in ${left}s. ` : ""}You can turn it off any time in Rendrr › Settings › Connected apps.</p>`);
}

function App() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const route = pathname === "/" || pathname === "/login" ? "/explore" : pathname;
  // Login modal: `after` runs once the user is in (the action they tried, or the page they wanted).
  const [login, setLogin] = useState(null); // null | { after, mode }
  const openLogin = useCallback((after, mode) => setLogin({ after: after || null, mode: mode || "login" }), []);
  const closeLogin = useCallback(() => setLogin(null), []);
  const [nonce, setNonce] = useState(0);
  // A friend's ?ref= link: keep the code for the sign up (onboarding fills it in), and open sign up for a visitor.
  const [refLink] = useState(() => { if (typeof window === "undefined") return false; keepRefFromAddress(); return /[?&]ref=[A-Za-z0-9]{8}\b/.test(window.location.search); });
  const [user, setUser0] = useState(null);
  // A different account (or none): the pages remembered for the last one are forgotten before anything renders.
  const setUser = useCallback((u) => setUser0((prev) => { const next = typeof u === "function" ? u(prev) : u; if ((prev?.id || null) !== (next?.id || null)) forgetPages(); return next; }), []);
  const [auth, setAuth] = useState("checking"); // checking | in | out
  // Signed in last time on this browser: while the session is checked the page is drawn as signed in (tab bar, no
  // Log in buttons), so a refresh does not flash the logged-out header.
  const [wasIn] = useState(() => { try { return localStorage.getItem("rendrr:in") === "1"; } catch { return false; } });
  useEffect(() => { if (refLink && auth === "out") openLogin(null, "signup"); }, [auth]);
  useEffect(() => { try { if (auth === "in") localStorage.setItem("rendrr:in", "1"); else if (auth === "out") localStorage.removeItem("rendrr:in"); } catch { /* private window */ } }, [auth]);
  const [usage, setUsage] = useState(null);
  const [uploads, setUploads] = useState([]);
  const [theme, setThemeState] = useState(readTheme);
  useEffect(() => { applyTheme(theme); }, []);
  const toast = useToast();
  useMacExports(user, toast);
  useMacRenders(user, toast);
  useMacFiles(user, toast);
  const update = useDesktopUpdate();
  useClientErrors(user);
  // A plan limit reached anywhere (a render, an upload): one dialog says what ran out and where to top up.
  const [limit, setLimit] = useState(null);
  // The 7-day Free plan over (402 billing_trial_ended): the account is locked, so the lock page shows instead of a dialog.
  useEffect(() => {
    const on = (e) => {
      if (e.detail?.code === "billing_trial_ended") { setUser((u) => (u && !u.access?.locked ? { ...u, access: { ...(u.access || {}), locked: true } } : u)); return; }
      setLimit(e.detail?.message || "Your plan's allowance is used up.");
    };
    window.addEventListener("rendrr:billing", on); return () => window.removeEventListener("rendrr:billing", on);
  }, []);
  const go = useCallback((path, force) => { if (path !== window.location.pathname) router.push(path); if (force) setNonce((n) => n + 1); document.querySelector(".main")?.scrollTo?.(0, 0); }, [router]);
  const refreshUsage = useCallback(() => api.getUsage().then(setUsage).catch(() => {}), []);
  useEffect(() => { if (user) refreshUsage(); }, [user]);
  // Signed in already (or just back from Google)? Load the profile instead of showing /login.
  useEffect(() => {
    if (user) { setAuth("in"); return; }
    let on = true;
    // Known to be logged out: stays so while it is checked again (no Log in buttons blinking on every page change).
    setAuth((a) => (a === "out" ? "out" : "checking"));
    (async () => {
      for (let k = 0; on; k++) {
        try {
          if (!(await api.hasSession())) break;
          const u = await api.getProfile();
          if (on) { setUser(u); setAuth("in"); }
          return;
        } catch (e) {
          // Rendrr out of reach for a moment (a restart, the network): the session is kept and asked again (1 s, 2 s, 4 s
          // ... up to 30 s apart), not taken as logged out. Before, one failed look at start left the page logged out
          // for good, and the Mac or Windows app never told Rendrr it was open (renders went to the cloud).
          if (e?.code !== "network" && !((e?.status ?? 0) >= 500)) break;
          await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** Math.min(k, 5))));
        }
      }
      if (on) setAuth("out");
    })();
    return () => { on = false; };
  }, [pathname, !!user]);
  useEffect(() => { if (pathname === "/login" && user) router.replace("/explore"); }, [pathname, user]);
  const setTheme = (t) => { setThemeState(t); applyTheme(t); };
  // Upload from the top bar or the library: always lands in /library and finishes on its own.
  const [addOpen, setAddOpen] = useState(false);
  const ping = () => window.dispatchEvent(new Event("rendrr:library"));
  // From your computer: the file stays on the machine, we make a light preview in the browser.
  const startUpload = useCallback(async (files, kind, libraryFolderId) => {
    go("/library"); setAddOpen(false); const list = files ? (files.length != null ? Array.from(files) : [files]) : null;
    if (!list?.length) return;
    // A folder picked or dropped whole: the Library makes the same folders and opens the top one.
    const top = list.map((f) => f.rendrrFolder ?? (f.webkitRelativePath && f.webkitRelativePath.includes("/") ? f.webkitRelativePath.split("/")[0] : "")).find(Boolean)?.split("/")[0];
    toast("Preparing " + (top ? `the folder "${top}"` : list.length === 1 ? list[0].name : list.length + " files") + (kind === "reference" ? " as a reference" : ""), { icon: "laptop" });
    const job = api.addFromComputer(list, undefined, kind, libraryFolderId); setTimeout(ping, 50);
    try {
      const made = await job;
      let f = null;
      if (top) {
        // The folder this upload made (a new one each time, "B-roll (2)" when the name is taken): up from a video's
        // folder to the level the upload went into.
        const fs = await api.listLibraryFolders().catch(() => []);
        const byId = new Map(fs.map((x) => [x.id, x]));
        const into = libraryFolderId || null;
        for (let x = byId.get(made.find((v) => v.libraryFolderId && v.libraryFolderId !== into)?.libraryFolderId); x; x = byId.get(x.parentId)) if ((x.parentId || null) === into) { f = x; break; }
        if (f) { try { sessionStorage.setItem("rendrr:libfolder", f.id); } catch { /* private window */ } window.dispatchEvent(new CustomEvent("rendrr:openfolder", { detail: f.id })); }
      }
      toast(`${top ? `${made.length} ${made.length === 1 ? "video" : "videos"} from "${f?.name || top}". ` : ""}Keep this tab open while we prepare your preview${made.length > 1 ? "s, two at a time" : ""}.`, { icon: "clock", ms: 4000 });
    }
    catch (e) { toast(e.message, { icon: "alert", ms: 4000 }); }
    ping();
  }, [go]);
  // A whole Drive folder: the Library opens on the folder it made.
  // Several Drive folders picked at once (and any videos picked with them): each folder is imported in turn; one that
  // fails (no videos in it) does not stop the others. One folder alone: the Library opens on it; several: on the
  // folder they went into (or the Library's top).
  const importDriveFolders = useCallback(async (list, kind, libraryFolderId, subfolders, fileIds = []) => {
    const done = [], failed = [];
    // The videos first: one of them in a folder picked too is then moved into that folder, not linked twice.
    let files = 0;
    if (fileIds.length) { try { files = (await api.addFromDrive(fileIds, kind, libraryFolderId)).length; } catch (e) { failed.push(e); } }
    for (const f of list) {
      try { done.push(await api.importDriveFolder(f, { kind, libraryFolderId, subfolders })); }
      catch (e) { failed.push(e); if (e?.code === "server-old") break; }
    }
    if (!done.length && !files) { toast(failed[0]?.message || "Nothing came in.", { icon: "alert" }); return; }
    setAddOpen(false);
    const openId = done.length === 1 && !files ? done[0].folder.id : libraryFolderId || "";
    try { if (openId) sessionStorage.setItem("rendrr:libfolder", openId); else sessionStorage.removeItem("rendrr:libfolder"); } catch { /* private window */ }
    go("/library"); window.dispatchEvent(new CustomEvent("rendrr:openfolder", { detail: openId }));
    const vids = (n) => `${n} ${n === 1 ? "video" : "videos"}`;
    const added = done.reduce((s, r) => s + r.added, 0), moved = done.reduce((s, r) => s + r.moved, 0), made = done.reduce((s, r) => s + r.folders, 0), back = done.reduce((s, r) => s + (r.restored || 0), 0);
    const parts = [added && `${vids(added)} linked`, back && `${vids(back)} back from the Trash`, moved && `${moved} already in your library moved in`, made > done.length && `${made} folders made`, files && `${vids(files)} added`].filter(Boolean);
    const what = done.length === 1 ? `"${done[0].folder.name}"` : done.length ? `${done.length} folders` : vids(files);
    const cut = done.some((r) => r.truncated) ? " Only the first 200 videos of a folder came in." : "";
    const why = failed.length ? ` ${failed.length === 1 ? "One" : failed.length} did not: ${failed.map((e) => e.message).join(" ")}` : "";
    toast(`Imported ${what}: ${parts.join(", ") || "nothing new"}.${cut}${why}`, { icon: failed.length ? "alert" : "drive", tone: failed.length ? undefined : "brand", ms: failed.length ? 7000 : 4500 });
    ping();
  }, [go]);
  const importDriveFolder = useCallback((f, kind, libraryFolderId, subfolders) => importDriveFolders([f], kind, libraryFolderId, subfolders), [importDriveFolders]);
  const addFromDrive = useCallback(async (ids, kind, libraryFolderId) => { try { const out = await api.addFromDrive(ids, kind, libraryFolderId); setAddOpen(false); go("/library"); toast(out.length + (out.length === 1 ? " video" : " videos") + " linked from Drive" + (kind === "reference" ? " as references" : ""), { icon: "drive", tone: "brand" }); ping(); } catch (e) { toast(e.message, { icon: "alert" }); } }, [go]);

  const match = ROUTES.find(([re]) => re.test(route)) || NOT_FOUND;
  const m = route.match(match[0]) || []; const opts = match[2] || {};
  // Logged out on a private page: show Explore underneath and ask to log in; after login, the page they wanted appears.
  const guarded = !user && !opts.bare && !opts.pub;
  useEffect(() => { if (guarded && auth === "out") setLogin({ after: null, mode: "login", leave: true }); }, [guarded, auth]);
  useEffect(() => { if (pathname === "/login" && auth === "out") setLogin({ after: null, mode: "login" }); }, [pathname, auth]);
  const requireUser = useCallback((fn) => { if (user) fn(); else setLogin({ after: () => setTimeout(fn, 0), mode: "login" }); }, [user]);
  // A private page while the session is checked: the app's frame with a quiet placeholder, never a blank screen.
  // A locked account (the Free plan's 7 days over, no plan started): only the plans, Usage & billing and Settings open.
  // A new account's first sign-in: the onboarding slides before anything else (not on sign-in and callback pages).
  const onboarding = !!user?.onboarding?.needed && !opts.bare;
  const locked = !!user?.access?.locked && !/^\/(usage|billing|pricing|download|settings|admin)$/.test(route);
  const page = locked ? html`<${LockedPage} />` : guarded ? (auth === "checking" ? html`<div class="page" aria-busy="true"><div class="sk-wrap"><div class="skeleton sk-pill" style="width:180px;height:28px" /><div class="grid" style="margin-top:24px">${[0, 1, 2].map((i) => html`<div key=${i} class="skeleton" style="aspect-ratio:16/10;border-radius:16px" />`)}</div></div></div>` : html`<${HomePage} />`) : match[1](m);
  const ctx = { user, setUser, usage, refreshUsage, uploads, startUpload, addFromDrive, importDriveFolder, importDriveFolders, theme, setTheme, addOpen, openAdd: (kind, folder) => requireUser(() => setAddOpen({ kind: typeof kind === "string" ? kind : "footage", folder: folder && folder.id ? folder : null })), closeAdd: () => setAddOpen(false), openLogin, closeLogin, requireUser, auth, wasIn };
  // Closing the login on a private page goes back to Explore.
  const onCloseLogin = () => { const leave = login?.leave; setLogin(null); if (leave || pathname === "/login") go("/explore"); };
  return html`<${NavCtx.Provider} value=${{ route, go }}><${AppCtx.Provider} value=${ctx}>
    ${onboarding ? html`<${Onboarding} />` : !page ? null : !guarded && (opts.bare || opts.full) ? page : html`<${Shell} key=${nonce}>${page}<//>`}
    ${user && !locked && !onboarding && html`<${RunningRenders} user=${user} />`}
    ${update && html`<${UpdateBar} u=${update} />`}
    ${limit && html`<${LimitDialog} message=${limit} onClose=${() => setLimit(null)} />`}
    ${login && !user && html`<${LoginPage} key=${login.mode} initialMode=${login.mode} onClose=${onCloseLogin} after=${(u) => { const f = login.after; setLogin(null); if (pathname === "/login") go("/explore"); if (f) f(u); }} />`}
  <//><//>`;
}

// Inside an older Mac or Windows app: a bar offers the new one. An app with no render engine (before rendering on the
// computer came) cannot make exports there at all, so the bar says that; a newer version only says it is out. The app
// loads this web app live, so even the oldest app shows it. Hidden for that version once closed.
const newer = (a, b) => { const x = String(a || "").split(".").map(Number), y = String(b || "").split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
function useDesktopUpdate() {
  const [u, setU] = useState(null);
  useEffect(() => {
    const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
    if (!d) return;
    const platform = d.app === "windows" ? "windows" : "mac";
    let on = true;
    api.latestDesktop().then((all) => {
      const latest = all?.[platform];
      const noEngine = !d.render, out = !!latest?.version && newer(latest.version, d.version);
      if (!on || (!noEngine && !out)) return;
      const key = `rendrr:update-closed:${latest?.version || d.version || "old"}`;
      try { if (localStorage.getItem(key)) return; } catch { /* private storage */ }
      setU({ platform, version: latest?.version || null, link: latest?.link || `${window.location.origin}/download`, noEngine, key, close: () => { try { localStorage.setItem(key, "1"); } catch { /* private storage */ } setU(null); } });
    }).catch(() => {});
    return () => { on = false; };
  }, []);
  return u;
}
function UpdateBar({ u }) {
  const M = u.platform === "windows" ? "PC" : "Mac", appName = u.platform === "windows" ? "Rendrr Windows app" : "Rendrr Mac app";
  const open = () => { const d = window.rendrrDesktop; if (d?.openInBrowser) d.openInBrowser(u.link); else window.open(u.link, "_blank", "noopener"); };
  const text = u.noEngine ? `Update the ${appName} to render exports on this ${M}. This version sends them to Rendrr's cloud.` : `A new ${appName}${u.version ? ` (${u.version})` : ""} is out.`;
  return html`<div class="update-bar" id="update-bar" role="status"><${Icon} name="download" size="16" /><span class="grow">${text}</span><${Btn} size="sm" id="update-get" onClick=${open}>Get the new app<//><${Btn} kind="quiet" size="sm" icon="x" id="update-close" aria-label="Close" onClick=${u.close} /></div>`;
}

// This computer's own id (from the desktop app; an older app is known by its name). One account can be open on several
// computers: Rendrr tells them apart by it, and hands each render, and each final to save, to the one it is for.
const deviceIdOf = (d) => d.deviceId || `name:${d.device || "this computer"}`;

// In the Mac or Windows app: tell Rendrr the app is open (so your AI exports finals to this computer), and save each final your AI
// exported here to Downloads as soon as it is done (the app saves file links straight to Downloads, with the Dock's
// progress). One window takes each final, so two windows do not save it twice.
function useMacExports(user, toast) {
  useEffect(() => {
    const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
    if (!d || !user) return;
    let live = true, fails = 0;
    const M = d.app === "windows" ? "PC" : "Mac";
    const tick = async () => {
      try {
        try {
          await api.macPing(d.version || "", d.device || "", d.render ? await d.render.info().catch(() => null) : null, d.app === "windows" ? "windows" : "mac", deviceIdOf(d), !!d.files);
        } catch (e) {
          // Online, yet Rendrr cannot be reached for a minute (a network or firewall blocking it): say so once, as
          // Rendrr and your AI then count this computer as closed and render in the cloud.
          if (e?.code === "network" && ++fails === 3 && navigator.onLine !== false) toast(`This ${M} can't reach Rendrr right now, so your AI's renders go to the cloud. Rendrr keeps trying.`, { icon: "alert" });
          throw e;
        }
        if (fails >= 3) toast(`This ${M} is connected to Rendrr again`, { icon: "check", tone: "brand" });
        fails = 0;
        for (const x of await api.macExports(deviceIdOf(d))) {
          if (!live || (!x.url && !x.failed)) continue;
          const { claimed } = await api.macClaim(x.renderId, deviceIdOf(d));
          if (!claimed) continue;
          if (x.url) { window.open(x.url, "_blank"); toast(`Your AI's export "${x.fileName}" is saving to Downloads`, { icon: "download", tone: "brand" }); }
          else toast(`Your AI's export "${x.fileName}" did not finish: ${x.failed}`, { icon: "alert" });
        }
      } catch { /* offline or signed out: the next tick tries again */ }
    };
    tick();
    const t = setInterval(tick, 20_000);
    // Back from sleep, the connection back, or the window shown again: Rendrr hears from this computer at once.
    const now = () => { if (live) tick(); };
    const vis = () => { if (document.visibilityState === "visible") now(); };
    const offWake = d.onWake ? d.onWake(now) : null;
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", vis);
    // The Mac starting or finishing a render (or rendering turned on or off) is told to Rendrr at once.
    const off = d.render?.onState ? d.render.onState((info) => { api.macPing(d.version || "", d.device || "", info || null, d.app === "windows" ? "windows" : "mac", deviceIdOf(d), !!d.files).catch(() => {}); }) : null;
    return () => { live = false; clearInterval(t); if (off) off(); if (offWake) offWake(); window.removeEventListener("online", now); document.removeEventListener("visibilitychange", vis); };
  }, [user?.id]);
}

// In the Mac or Windows app: renders are made on this computer. Every few seconds, while it can render and is free, this takes the
// next render Rendrr is holding for it (the cloud prepared it) and hands it to the app, which fetches the files, runs
// FFmpeg, uploads the result and reports to Rendrr itself. One window takes each (the claim); one at a time.
function useMacRenders(user, toast) {
  useEffect(() => {
    const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
    if (!d?.render || !user) return;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const info = await d.render.info();
        if (!info || !info.ready || !info.enabled || info.busy) return;
        const next = (await api.macTasks(deviceIdOf(d)))[0];
        if (!next) return;
        const { task } = await api.macClaimTask(next.id, d.device || "", d.app === "windows" ? "windows" : "mac", deviceIdOf(d));
        if (!task) return;
        const r = await d.render.run(task);
        if (r?.started) toast(`Making ${next.label} on this ${d.app === "windows" ? "PC" : "Mac"}`, { icon: "laptop", tone: "brand" });
      } catch { /* offline or signed out: the next tick tries again */ }
      finally { busy = false; }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, [user?.id]);
}

// In the Mac or Windows app: a file on this computer the user's AI asked Rendrr to bring in (add_audio / add_footage
// fromComputer; the AI's own network could not reach Rendrr). Every few seconds this takes the next one and hands it
// to the app, which checks the folder, asks the user and sends the file itself; then tells Rendrr how it ended. Only
// in an app that can (window.rendrrDesktop.files); one at a time.
function useMacFiles(user, toast) {
  useEffect(() => {
    const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
    if (!d?.files?.send || !user) return;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const next = (await api.macFileTasks(deviceIdOf(d)))[0];
        if (!next) return;
        const { task } = await api.macClaimFile(next.id);
        if (!task) return;
        const r = await d.files.send(task).catch((e) => ({ ok: false, error: String(e?.message || e) }));
        if (r?.ok) { await api.macFileDone(task.id, r.result); toast(`Added ${String(task.path).split(/[\\/]/).pop()} to Rendrr`, { icon: "laptop", tone: "brand" }); }
        else await api.macFileFailed(task.id, r?.error || "The file could not be sent.");
      } catch { /* offline or signed out: the next tick tries again */ }
      finally { busy = false; }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => clearInterval(t);
  }, [user?.id]);
}

// Errors in this browser go to Rendrr's admin panel (grouped there), a few per page load at most, never in the demo.
function useClientErrors(user) {
  useEffect(() => {
    if (typeof window === "undefined" || process.env.NODE_ENV !== "production") return;
    let sent = 0;
    const report = (message, stack) => {
      if (!message || sent >= 5 || /ResizeObserver loop|Script error\.?$|NetworkError|Failed to fetch|Load failed|AbortError/i.test(message)) return;
      sent++;
      api.reportClientError({ message: String(message).slice(0, 1000), stack: stack ? String(stack).slice(0, 4000) : undefined, url: window.location.href, userId: user?.id || null });
    };
    const onErr = (e) => report(e.message, e.error?.stack);
    const onRej = (e) => { const r = e.reason; if (r && r.friendly) return; report(r?.message || String(r || ""), r?.stack); };
    window.addEventListener("error", onErr); window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, [user?.id]);
}

// No internet: the whole window says so, as the Mac app's offline page does (the Rendrr icon and "You're offline"),
// and goes away by itself when the connection is back. What is open stays as it was underneath.
function OfflineScreen() {
  const [off, setOff] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOff(false), gone = () => setOff(true);
    window.addEventListener("online", on); window.addEventListener("offline", gone);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", gone); };
  }, []);
  if (!off) return null;
  return html`<div class="offline" id="offline" role="alert" aria-live="assertive">
    <div class="offline-tile"><${Mark} size=${78} color="#0b0c0e" /></div>
    <p class="offline-say"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 18H17a4 4 0 0 0 1.2-7.8" /><path d="M15.6 7.1A6 6 0 0 0 5.2 10.4 4 4 0 0 0 6 18" /><path d="M3 3l18 18" /></svg>You're offline</p>
  </div>`;
}

// Desktop (1024px and wider) renders the 1280px design at 80%. Narrower screens get the phone layout (styles.css, "Phone and tablet").
export function Root() {
  return html`<div id="root"><${ToastHost}><${App} /><//><${OfflineScreen} /></div>`;
}
