/* ===================== first sign-up onboarding ===================== */
// Shown once, on the first sign-in of a new account (Google or email), before anything else: four slides, each one
// required. 1. Who they are. 2. Where they heard of Rendrr (a friend: their referral code). 3. Connect Rendrr to
// Claude, ChatGPT or Gemini (Claude and ChatGPT: done once Rendrr sees the AI connected). 4. Download the app.
// Every answer is saved as it is picked, so a reload comes back to the same step.
import { useState, useEffect, html, Icon, Btn, useApp, useNav, useToast } from "./ui";
import { api } from "./api";
import { AppIcon } from "./logo";
import { BrandLogo } from "./brandLogos";
import { AIS } from "./launch";
import { fileLink, thisComputer } from "./download";
import { savedRef, forgetRef } from "./earn";

const ROLES = [
  ["influencer", "Creator or influencer", "I make content for my own channels", "star"],
  ["editor", "Video editor", "I edit videos for clients or a team", "scissors"],
  ["agency", "Agency", "We make videos for many brands", "usersThree"],
  ["business", "Business", "We make videos for our own business", "rocket"],
];
const HEARD = [
  ["instagram", "Instagram", "instagram"],
  ["youtube", "YouTube", "youtube"],
  ["ads", "An ad", "megaphone"],
  ["friend", "A friend", "userPlus"],
  ["other", "Somewhere else", "globe"],
];
const AI_LIST = [["claude", "Claude"], ["chatgpt", "ChatGPT"], ["gemini", "Gemini"]];
const STEPS = ["About you", "How you found us", "Connect your AI", "Get the app"];

export function Onboarding() {
  const { user, setUser } = useApp(); const { go } = useNav(); const toast = useToast();
  const ob = user.onboarding || {};
  const first = !ob.role ? 0 : !ob.heard ? 1 : !(ob.ai && (ob.ai === "gemini" ? ob.aiOpened : false)) ? 2 : 3;
  const [step, setStep] = useState(first);
  // A ?ref= link from a friend: "A friend" and their code are filled in.
  const ref = ob.heard ? "" : savedRef();
  const [a, setA] = useState({ role: ob.role, heard: ob.heard || (ref ? "friend" : undefined), referral: ob.referral || ref || "", ai: ob.ai, aiOpened: ob.aiOpened, app: ob.app });
  const [connected, setConnected] = useState({});
  const [saving, setSaving] = useState(false);
  const desktop = typeof window !== "undefined" && window.rendrrDesktop;

  const save = async (patch) => { try { const u = await api.saveOnboarding(patch); setUser(u); return u; } catch (e) { toast(e.message || "That did not save. Try again.", { icon: "alert" }); throw e; } };
  const pick = (patch) => { setA((x) => ({ ...x, ...patch })); save(patch).catch(() => {}); };

  // Step 3: ask Rendrr every few seconds whether the AI picked is connected.
  useEffect(() => {
    if (step !== 2 || !a.ai || a.ai === "gemini") return;
    let on = true;
    const check = async () => { try { const st = await api.getConnectStatus(); if (on) setConnected({ claude: st.claude === "connected", chatgpt: st.chatgpt === "connected" }); } catch { /* try again next time */ } };
    check(); const t = setInterval(check, 3000);
    return () => { on = false; clearInterval(t); };
  }, [step, a.ai]);
  // Inside the Mac or Windows app already: that step is done.
  useEffect(() => { if (desktop && !a.app) { const os = /Win/i.test(navigator.platform || navigator.userAgent) ? "windows" : "mac"; pick({ app: os }); } }, []);

  const aiDone = a.ai === "gemini" ? !!a.aiOpened : !!(a.ai && connected[a.ai]);
  const ok = [!!a.role, !!a.heard, aiDone, !!a.app][step];
  const openAi = (k) => { const t = AIS[k]; if (!t) return; window.open(t.go, "_blank", "noopener"); if (k === "gemini") pick({ aiOpened: true }); };
  const next = async () => {
    if (!ok || saving) return;
    if (step === 1 && a.heard === "friend") { try { await save({ heard: "friend", referral: a.referral.trim() || null }); forgetRef(); } catch { return; } }
    if (step < 3) { setStep(step + 1); return; }
    setSaving(true);
    try { await save({ done: true }); toast("You are all set. Welcome to Rendrr!", { icon: "check", tone: "brand" }); go("/explore"); } catch { /* the toast said why */ } finally { setSaving(false); }
  };
  const mine = thisComputer();

  const card = (key, on, onClick, icon, title, sub) => html`<button key=${key} type="button" class=${"ob-opt" + (on ? " on" : "")} aria-pressed=${on} data-opt=${key} onClick=${onClick}>
    <span class="ob-ic">${icon}</span><span class="ob-tx"><b>${title}</b>${sub && html`<small>${sub}</small>`}</span><span class="ob-tick"><${Icon} name="check" size="14" /></span></button>`;

  let body;
  if (step === 0) body = html`<h1>Who are you?</h1><p class="ob-sub">So Rendrr fits the way you work.</p>
    <div class="ob-grid">${ROLES.map(([k, t, d, i]) => card(k, a.role === k, () => pick({ role: k }), html`<${Icon} name=${i} size="22" />`, t, d))}</div>`;
  else if (step === 1) body = html`<h1>Where did you hear about Rendrr?</h1><p class="ob-sub">Pick one.</p>
    <div class="ob-grid five">${HEARD.map(([k, t, i]) => card(k, a.heard === k, () => pick({ heard: k }), html`<${Icon} name=${i} size="22" />`, t))}</div>
    ${a.heard === "friend" && html`<div class="ob-ref" id="ob-referral"><label for="ob-code"><${Icon} name="gem" size="16" />Got a code from your friend? Add it and your first month of Editor Pro is free.</label>
      <input class="input" id="ob-code" placeholder="Referral code" maxlength="8" autocomplete="off" value=${a.referral} onInput=${(e) => setA((x) => ({ ...x, referral: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))} onKeyDown=${(e) => e.key === "Enter" && next()} /></div>`}`;
  else if (step === 2) body = html`<h1>Connect Rendrr to your AI</h1><p class="ob-sub">Rendrr edits your videos from a chat. Pick the AI you use and connect it.</p>
    <div class="ob-grid three">${AI_LIST.map(([k, t]) => card(k, a.ai === k, () => pick({ ai: k }), html`<span class="ob-logo" style=${{ background: AIS[k].bg }}><${BrandLogo} brand=${k} size=${30} bare=${k !== "gemini"} /></span>`, t, a.ai === k && (k === "gemini" ? (a.aiOpened ? "Opened" : null) : connected[k] ? "Connected" : null)))}</div>
    ${a.ai && html`<div class="ob-conn" id="ob-connect">
      ${aiDone ? html`<div class="ob-ok"><${Icon} name="check" size="18" />${a.ai === "gemini" ? "Gemini is open. Add Rendrr there, then continue." : `Rendrr is connected to ${AIS[a.ai].n}.`}</div>`
        : html`<ol><li>Open ${AIS[a.ai].n} and add Rendrr${a.ai === "claude" ? " (its name and link are filled in for you)" : " as a connector"}.</li><li>Log in to Rendrr when ${AIS[a.ai].n} asks, and allow it.</li><li>Come back here. ${a.ai === "gemini" ? "" : "This page sees it connected by itself."}</li></ol>`}
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <${Btn} icon="link" id="ob-open-ai" onClick=${() => openAi(a.ai)}>Open ${AIS[a.ai].n}<//>
        <${Btn} kind="ghost" icon="copy" onClick=${async () => { try { await navigator.clipboard.writeText("https://mcp.rendrr.live/mcp"); toast("Rendrr's link copied", { icon: "check" }); } catch { toast("Rendrr's link: https://mcp.rendrr.live/mcp", { ms: 6000 }); } }}>Copy Rendrr's link<//>
        ${a.ai !== "gemini" && !aiDone && html`<span class="ob-wait"><i />Waiting for ${AIS[a.ai].n}…</span>`}
      </div></div>`}`;
  else body = html`<h1>Get the Rendrr app</h1><p class="ob-sub">Edit and render on your own computer. Unlimited, and it uses no cloud minutes.</p>
    ${desktop ? html`<div class="ob-ok"><${Icon} name="check" size="18" />You are in the Rendrr app already.</div>`
      : html`<div class="ob-grid two">${[["mac", "Mac", "apple", "Apple silicon and Intel"], ["windows", "Windows", "windows", "Windows 10 or 11"]].map(([k, t, b, d]) => html`<a key=${k} class=${"ob-opt ob-dl" + (a.app === k ? " on" : "")} data-opt=${k} href=${fileLink(k, k === "mac" ? "apple" : "x64")} download onClick=${() => pick({ app: k })}>
          <span class="ob-ic"><${BrandLogo} brand=${b} size=${26} bare /></span><span class="ob-tx"><b>Download for ${t}</b><small>${d}${mine === k ? " · your computer" : ""}</small></span><span class="ob-tick"><${Icon} name="check" size="14" /></span></a>`)}</div>
        <p class="ob-alt">Intel Mac? <a href=${fileLink("mac", "intel")} download onClick=${() => pick({ app: "mac" })}>Get that version</a> · Windows on Arm? <a href=${fileLink("windows", "arm64")} download onClick=${() => pick({ app: "windows" })}>Get that version</a></p>`}`;

  return html`<div class="ob" role="dialog" aria-modal="true" aria-label="Welcome to Rendrr" id="onboarding" data-step=${step}>
    <header class="ob-top"><${AppIcon} size=${36} lime=${true} /><div class="ob-prog" aria-label=${`Step ${step + 1} of 4`}>${STEPS.map((s, i) => html`<span key=${s} class=${i < step ? "done" : i === step ? "on" : ""}><i />${s}</span>`)}</div></header>
    <main class="ob-main"><div class="ob-k">Step ${step + 1} of 4</div>${body}</main>
    <footer class="ob-foot">
      ${step > 0 ? html`<${Btn} kind="ghost" icon="back" id="ob-back" onClick=${() => setStep(step - 1)}>Back<//>` : html`<span />`}
      <${Btn} id="ob-next" disabled=${!ok || saving} onClick=${next}>${step === 3 ? (saving ? "Finishing…" : "Finish") : "Continue"}<//>
    </footer>
  </div>`;
}
