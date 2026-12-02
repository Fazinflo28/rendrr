/* ===================== /pricing ===================== */
// The plans page, laid out like Higgsfield's: three plan cards side by side (the middle-priced one lit up as the pick),
// a big price, one button, the minutes with what they buy under them, then what each plan includes. Above them a
// "7 days free" banner; under them what uses minutes, a grouped comparison, short answers and footnotes. A floating
// "Pick your plan in 30 seconds" button opens a small finder that suggests a plan and runs that plan card's own button.
// Public: anyone can read it. It takes no payments: paid plans say "Coming soon" until Rendrr turns payments on
// (billing overview's payments.enabled), then their button opens Usage & billing, where checkout already lives.
// The numbers are the plan Ronnii set on Nov 27 (Claude Doc "Rendrr pricing"). Keep them in step with the billing code
// when the new minutes plan goes live there.
import { useState, useEffect, html, Icon, Btn, Seg, Modal, useNav, useApp } from "./ui";
import { api } from "./api";
import { BrandLogo } from "./brandLogos";

// One short video = 1 minute long, 4 previews and 1 export = 5 render minutes (the doc's example).
const PER_VIDEO = 5;

export const PLANS = [
  {
    id: "free", name: "Free", tag: "7 days of everything, no card", price: 0, minutes: 25, storageGB: 5, extra: null,
    watermark: true, priority: false, tone: "free", trialDays: 7,
  },
  {
    id: "editor", name: "Editor Pro", tag: "For editors and creators posting every week", price: 5, minutes: 100, storageGB: 10, extra: 0.05,
    watermark: false, priority: false, tone: "starter", checkout: true,
  },
  {
    id: "agency", name: "Agency Pro", tag: "For agencies and daily posting", price: 24, minutes: 600, storageGB: 100, extra: 0.04,
    watermark: false, priority: true, tone: "pro", badge: "Best value",
  },
];

const money = (n) => (n < 1 ? "$" + n.toFixed(2) : "$" + (Number.isInteger(n) ? n : n.toFixed(2)));
const num = (n) => n.toLocaleString("en-US");

/** What a month of `minutes` cloud minutes costs on a plan (extra minutes added; null when the plan cannot cover it).
 *  Free lasts 7 days, so it never covers a month. */
function costOf(p, minutes) {
  if (p.trialDays) return null;
  if (minutes <= p.minutes) return p.price;
  return p.extra == null ? null : p.price + (minutes - p.minutes) * p.extra;
}

function Line({ ok = true, children }) {
  return html`<li class=${"pr-line" + (ok ? "" : " off")}><${Icon} name=${ok ? "check" : "x"} size="16" /><span>${children}</span></li>`;
}

function PlanCard({ p, cta, picked }) {
  return html`<article class=${"pr-card " + p.tone + (picked ? " picked" : "")} data-plan=${p.id} id=${"plan-" + p.id}>
    <div class="pr-top">
      <div class="row" style="gap:10px"><h2 class="pr-name">${p.name}</h2>${p.badge && html`<span class="pr-badge"><${Icon} name="spark" size="12" />${p.badge}</span>`}</div>
      <p class="pr-tag">${p.tag}</p>
      <div class="pr-price"><b>${p.price === 0 ? "$0" : "$" + p.price}</b><span>${p.trialDays ? `for ${p.trialDays} days` : "/month"}</span></div>
      ${cta}
    </div>
    <div class="pr-mins">
      <p class="pr-big"><${Icon} name="zap" size="16" /><b>${num(p.minutes)} cloud minutes</b><span class="muted">${p.trialDays ? ` in your ${p.trialDays} days` : " / month"}</span></p>
      <p class="pr-tree"><span>About <b>${num(Math.floor(p.minutes / PER_VIDEO))} short videos</b></span><span>or <b>${num(p.minutes * 2)} min</b> of Google Drive footage</span></p>
    </div>
    <div class="pr-group">
      <p class="pr-glabel">Free on every plan</p>
      <ul class="pr-list">
        <${Line}>Renders on your own Mac or PC<//>
        <${Line}>Footage from your computer<//>
        <${Line}>AI edits with Claude or ChatGPT<//>
      </ul>
    </div>
    <div class="pr-group">
      <p class="pr-glabel">In this plan</p>
      <ul class="pr-list">
        ${p.trialDays && html`<${Line}>Everything open for ${p.trialDays} days, then your account locks until you pick a plan<//>`}
        <${Line}>${p.storageGB} GB storage<//>
        <${Line} ok=${!p.watermark}>${p.watermark ? "Rendrr watermark on exports" : "No watermark"}<//>
        <${Line} ok=${p.priority}>Faster cloud renders, front of the line<//>
        <${Line} ok=${p.extra != null}>${p.extra != null ? `Extra minutes ${money(p.extra)} each` : "No extra minutes"}<//>
      </ul>
    </div>
  </article>`;
}

const USES = [
  ["1 minute of preview", "1 minute", "eye"],
  ["1 minute of export", "1 minute", "download"],
  ["1 minute in 4K or heavy effects", "4 minutes", "layers"],
  ["2 minutes of Google Drive footage", "1 minute", "drive"],
  ["Anything rendered on your Mac or PC", "Free", "laptop"],
  ["Footage uploaded from your computer", "Free", "folder"],
];

const yes = html`<${Icon} name="check" size="16" />`;
const no = html`<span class="pr-no">-</span>`;
// The full comparison, in groups. Every cell comes from PLANS above or from facts the page already states.
const GROUPS = [
  ["Price", [
    ["Monthly price", (p) => (p.price ? `$${p.price} / month` : `$0 for ${p.trialDays} days`)],
    ["How long", (p) => (p.trialDays ? `${p.trialDays} days, then locked` : "Every month")],
  ]],
  ["Rendering", [
    ["Renders on your Mac or PC", () => "Free"],
    ["Cloud render minutes", (p) => (p.trialDays ? `${num(p.minutes)} in ${p.trialDays} days` : `${num(p.minutes)} / month`)],
    ["Extra cloud minutes", (p) => (p.extra != null ? `${money(p.extra)} each` : no)],
    ["Faster cloud renders", (p) => (p.priority ? yes : no)],
    ["4K or heavy effects", () => "1 min = 4 minutes"],
  ]],
  ["Footage", [
    ["Uploads from your computer", () => "Free"],
    ["Footage from Google Drive", () => "2 min = 1 minute"],
    ["Storage", (p) => `${p.storageGB} GB`],
  ]],
  ["Editing", [
    ["AI edits with Claude or ChatGPT", () => "Free"],
    ["No watermark", (p) => (p.watermark ? no : yes)],
  ]],
];

const FAQ = [
  ["What counts as a cloud minute?", "One minute of video that Rendrr's cloud makes for you. A preview counts, and so does an export. Renders on your own computer never count."],
  ["Do renders on my computer cost anything?", "No. Keep the Rendrr app open on your Mac or PC and renders run there for free, on every plan."],
  ["When does Rendrr use the cloud?", "Only after you tap Allow in your AI chat. Until then, nothing runs on our cloud."],
  ["How does Free work?", "You get 7 days of everything, no card needed. Edit and render as much as you like on your own Mac or PC, connect Claude, ChatGPT and Google Drive, and use up to 25 minutes on our cloud. After 7 days your account locks until you pick a plan. Your edits and videos are kept."],
  ["What if I use up my minutes?", "Extra minutes are $0.05 each on Editor Pro and $0.04 each on Agency Pro, added to the same monthly bill. On Free, keep rendering on your own computer for the rest of your 7 days, or pick a plan."],
  ["Does the AI cost extra?", "No. Your own Claude or ChatGPT does the thinking, so Rendrr charges nothing for AI edits."],
  ["What counts more?", "4K and heavy effects (slow motion, stabilizing, cutting out a person) count 4 times. Footage from Google Drive or other cloud storage counts half: 2 minutes of footage is 1 render minute."],
  ["Is there a watermark?", "Free exports carry a small Rendrr mark. Editor Pro and Agency Pro have none."],
];

/* ---------- plan finder: the floating "Pick your plan" button opens three questions and one suggestion ---------- */
const KINDS = ["Talking head", "Podcasts", "Ads", "Shorts", "Client work"];
const WHERE = [{ value: "pc", label: "My computer" }, { value: "mix", label: "Half and half" }, { value: "cloud", label: "Mostly cloud" }];
const CLOUD_SHARE = { pc: 0.05, mix: 0.5, cloud: 0.95 };
const cents = (n) => Math.round(n * 100) / 100;

/** The cheapest monthly plan for the cloud minutes (Free is a 7 day trial, so it is never the monthly pick).
 *  Client work leans to the plan with faster cloud renders. */
function recommend(kind, minutes, where) {
  const cloud = Math.round(minutes * CLOUD_SHARE[where]);
  const ranked = PLANS.filter((p) => !p.trialDays).map((p) => ({ p, cost: cents(costOf(p, cloud)) })).sort((a, b) => a.cost - b.cost || b.p.minutes - a.p.minutes);
  let best = ranked[0];
  const fast = ranked.find((x) => x.p.priority);
  const forClients = kind === "Client work" && fast && !best.p.priority;
  if (forClients) best = fast;
  const extra = Math.max(0, cloud - best.p.minutes);
  const why = `About ${num(cloud)} cloud minutes a month. ` + (forClients ? `Faster cloud renders and ${best.p.storageGB} GB storage for client work.`
    : where === "pc" ? "Most renders run free on your computer." : extra ? `You would pay for ${num(extra)} extra minutes.` : "Fits inside the plan.");
  return { ...best, cloud, extra, why };
}

function Finder({ onClose, actionFor, onShow }) {
  const [kind, setKind] = useState(KINDS[0]); const [minutes, setMinutes] = useState(60); const [where, setWhere] = useState("pc");
  const r = recommend(kind, minutes, where);
  const a = actionFor(r.p);
  const footer = html`${a.disabled && html`<${Btn} kind="secondary" id="finder-see" onClick=${() => { onShow(r.p.id); onClose(); }}>See the plan<//>`}
    <${Btn} kind="primary" id="finder-go" disabled=${a.disabled} onClick=${() => { onShow(r.p.id, true); onClose(); a.onClick?.(); }}>${a.label}<//>`;
  return html`<${Modal} title="Find your plan" sub="Three quick questions." onClose=${onClose} footer=${footer}>
    <div class="pf-body" id="plan-finder">
      <div class="pf-q"><p class="pf-label">What do you edit most?</p>
        <div class="pf-chips" role="group" aria-label="What do you edit most">${KINDS.map((k) => html`<button key=${k} type="button" class=${k === kind ? "on" : ""} aria-pressed=${k === kind} onClick=${() => setKind(k)}>${k}</button>`)}</div></div>
      <div class="pf-q"><p class="pf-label">Finished minutes of video a month: <b id="finder-minutes">${num(minutes)}</b></p>
        <input type="range" min="10" max="900" step="10" value=${minutes} aria-label="Finished minutes of video a month" id="finder-range" onInput=${(e) => setMinutes(+e.target.value)} /></div>
      <div class="pf-q"><p class="pf-label">Where will most renders run?</p><${Seg} value=${where} options=${WHERE} onChange=${setWhere} /></div>
      <div class="pf-rec" id="finder-rec" data-plan=${r.p.id}>
        <span class="pf-k">We suggest</span>
        <h3 class="pf-plan">${r.p.name}</h3>
        <p class="pf-why">${r.why}</p>
        <div class="pf-bar" role="img" aria-label=${`${num(r.cloud)} of ${num(r.p.minutes)} cloud minutes`}><i style=${{ width: Math.min(100, (r.cloud / r.p.minutes) * 100) + "%" }} /></div>
        <div class="pf-meta"><span>${num(r.cloud)} of ${num(r.p.minutes)} minutes</span><b>${money(r.cost)} a month</b></div>
      </div>
    </div>
  <//>`;
}

export function PricingPage() {
  const { go } = useNav(); const { user, openLogin } = useApp();
  const [payments, setPayments] = useState(false); const [picked, setPicked] = useState(null); const [finder, setFinder] = useState(false);
  useEffect(() => { if (!user) return; let on = true; api.getBillingOverview().then((b) => on && setPayments(!!b?.payments?.enabled)).catch(() => {}); return () => { on = false; }; }, [user]);
  // What each plan's button does. The cards, the banner and the plan finder all use this, so they always agree.
  const actionFor = (p) => {
    if (p.id === "free") return user ? { label: "Go to my projects", onClick: () => go("/projects") } : { label: "Start free", onClick: () => openLogin(null, "signup") };
    if (!payments) return { label: "Coming soon", disabled: true };
    return { label: "Get " + p.name, onClick: () => go("/billing") };
  };
  const ctaFor = (p) => { const a = actionFor(p); return html`<${Btn} kind="white" className="pr-cta" id=${"cta-" + p.id} disabled=${!!a.disabled} onClick=${a.onClick}>${a.label}<//>`; };
  const showPlan = (id, quiet) => { setPicked(id); if (!quiet) requestAnimationFrame(() => document.getElementById("plan-" + id)?.scrollIntoView({ behavior: "smooth", block: "center" })); };
  const free = actionFor(PLANS[0]);
  return html`<div class="page pricing" id="pricing-page">
    <div class="pr-ban" id="pricing-banner">
      <span class="pr-ban-tag">7 days free</span>
      <span class="pr-ban-text"><b>Try every Rendrr tool free for a week.</b> Renders on your own computer are always free.</span>
      <${Btn} kind="secondary" size="sm" className="pr-ban-btn" id="ban-start" onClick=${free.onClick}>${user ? free.label : "Start free"}<//>
    </div>
    <header class="pr-head">
      <h1 class="t-display">All plans</h1>
      <p class="pr-sub">Pay only for cloud renders. <b>Your own computer renders free.</b></p>
      <div class="pr-works"><span class="muted t-small">Edit with</span><${BrandLogo} brand="claude" size=${28} /><${BrandLogo} brand="chatgpt" size=${28} /><span class="muted t-small" style="margin-left:8px">Bring footage from</span><${BrandLogo} brand="drive" size=${28} /><${BrandLogo} brand="photos" size=${28} /><${BrandLogo} brand="dropbox" size=${28} /></div>
    </header>
    <div class="pr-cards">${PLANS.map((p) => html`<${PlanCard} key=${p.id} p=${p} cta=${ctaFor(p)} picked=${picked === p.id} />`)}</div>
    <p class="t-small muted pr-note">A short video here is 1 minute long, with 4 previews and 1 export. ${!payments && "Paid plans open soon."}</p>
    <section class="pr-section" id="what-uses-minutes">
      <div class="pr-sec-head"><h2 class="t-title">What uses minutes</h2><p>Renders on your own computer use none.</p></div>
      <div class="pr-uses">${USES.map(([what, counts, ic]) => html`<div key=${what} class=${"pr-use" + (counts === "Free" ? " free" : "")}><span class="ico sm"><${Icon} name=${ic} size="18" /></span><span class="grow">${what}</span><b>${counts}</b></div>`)}</div>
    </section>
    <section class="pr-section" id="compare-plans">
      <div class="pr-sec-head"><h2 class="t-title">Compare plans</h2><p>Everything in one table.</p></div>
      <div class="pr-table-wrap"><table class="pr-table">
        <thead><tr><th scope="col"><span class="sr-only">What you get</span></th>${PLANS.map((p) => html`<th key=${p.id} scope="col" class=${p.tone}>${p.name}<small>${p.trialDays ? `${p.trialDays} day trial` : `$${p.price} a month`}</small></th>`)}</tr></thead>
        ${GROUPS.map(([group, rows]) => html`<tbody key=${group}>
          <tr class="pr-grp"><th scope="colgroup" colspan=${PLANS.length + 1}>${group}</th></tr>
          ${rows.map(([label, f]) => html`<tr key=${label}><th scope="row">${label}</th>${PLANS.map((p) => html`<td key=${p.id} class=${p.tone}>${f(p)}</td>`)}</tr>`)}
        </tbody>`)}
      </table></div>
    </section>
    <section class="pr-section" id="pricing-faq">
      <div class="pr-sec-head"><h2 class="t-title">Questions</h2><p>The short answers.</p></div>
      <div class="pr-faq">${FAQ.map(([q, a]) => html`<details key=${q} class="pr-q"><summary>${q}<${Icon} name="plus" size="16" /></summary><p>${a}</p></details>`)}</div>
    </section>
    <p class="pr-notes" id="pricing-notes">Prices are in US dollars, billed monthly. Free needs no card and lasts 7 days. Renders and uploads from your own computer are free on every plan. The cloud is only used after you tap Allow in your AI chat.</p>
    <${Btn} kind="primary" icon="spark" className="pr-fab" id="plan-finder-fab" aria-haspopup="dialog" onClick=${() => setFinder(true)}>Pick your plan in 30 seconds<//>
    ${finder && html`<${Finder} onClose=${() => setFinder(false)} actionFor=${actionFor} onShow=${showPlan} />`}
  </div>`;
}
