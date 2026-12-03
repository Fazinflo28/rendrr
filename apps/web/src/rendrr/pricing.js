/* ===================== /pricing ===================== */
// The plans page, built from the Rendrr mock's pricing page markup for markup (styles in pricing.css, scoped to .mkp):
// the title, a Monthly / Annual switch, four plan cards (Free, then Editor Pro, Agency Pro and Studio lit lime, blue and
// purple with their launch prices), then Your billing (signed in only, from the real billing overview), Need more
// minutes, What uses minutes, Compare plans and Questions. A floating "Calculate which plan you require" card opens the
// plan finder: video type, videos a month and their length give the cloud minutes and the cheapest plan.
// Public: anyone can read it. It takes no payments: paid plans say "Coming soon" until Rendrr turns payments on
// (billing overview's payments.enabled), then their buttons open Usage & billing, where checkout lives.
import { useLayoutEffect } from "react";
import { useState, useEffect, useRef, html, useNav, useApp, useToast } from "./ui";
import { api } from "./api";
import { MI } from "./pricingIcons";

// One short video = 1 minute long, 4 previews and 1 export = 5 cloud minutes.
const PER_VIDEO = 5;

// was: the usual price, struck through. yearly: the monthly price when billed for a year (25% off).
export const PLANS = [
  { id: "free", name: "Free", tag: "7 days of everything, no card", price: 0, minutes: 25, storageGB: 5, storage: "5 GB", extra: null,
    watermark: true, priority: false, fourK: false, trialDays: 7 },
  { id: "editor", name: "Editor Pro", tag: "For editors and creators posting every week", price: 5, was: 19, yearly: 3.75, minutes: 100, storageGB: 10, storage: "10 GB",
    extra: 0.05, watermark: false, priority: false, fourK: false, checkout: true, badge: "Most popular", tone: "p-pro" },
  { id: "agency", name: "Agency Pro", tag: "For agencies and daily posting", price: 24, was: 49, yearly: 18, minutes: 600, storageGB: 100, storage: "100 GB",
    extra: 0.04, watermark: false, priority: true, fourK: true, badge: "Best value", tone: "p-agency2" },
  { id: "studio", name: "Studio", tag: "For studios with a team and many clients", price: 99, was: 247, yearly: 74.25, minutes: 2500, storageGB: 1024, storage: "1 TB",
    extra: 0.03, watermark: false, priority: true, fourK: true, templates: true, badge: "Everything", tone: "p-studio" },
];
PLANS[0].tone = "p-free";
const PAID = PLANS.filter((p) => !p.trialDays);

const num = (n) => Math.round(n).toLocaleString("en-US");
const usd = (x) => { x = Math.round(x * 100) / 100; return "$" + (x % 1 ? x.toFixed(2) : x.toLocaleString("en-US")); };
const money = (c) => "$" + ((c || 0) / 100).toFixed(2);
const day = (t, year) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

function Ck({ ok = true }) {
  return html`<span class=${"ck" + (ok ? "" : " no")}><${MI} n=${ok ? "check" : "x"} /></span>`;
}
function Line({ ok = true, children }) {
  return html`<p class=${ok ? "" : "no"}><${Ck} ok=${ok} />${children}</p>`;
}

// A number whose digits roll to the new value, as the mock does it: each digit is a 0-9 column that slides, one after the
// other (45ms apart). The first draw does not roll.
function rollSet(el, str, anim) {
  const old = el._v || ""; el._v = str;
  const col10 = '<span class="rl-w"><span class="rl-c">' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => "<i>" + n + "</i>").join("") + "</span></span>";
  el.innerHTML = str.split("").map((ch) => (/\d/.test(ch) ? col10 : '<span class="rl-s">' + ch + "</span>")).join("");
  const cols = el.querySelectorAll(".rl-c"); let k = 0;
  str.split("").forEach((ch, i) => {
    if (!/\d/.test(ch)) return;
    const col = cols[k++]; const r = str.length - 1 - i; const oc = old[old.length - 1 - r];
    const from = anim && /\d/.test(oc || "") ? +oc : anim ? 0 : +ch;
    col.style.transition = "none"; col.style.transform = "translateY(-" + from * 10 + "%)"; void col.offsetHeight;
    col.style.transition = ""; col.style.transitionDelay = k * 45 + "ms"; col.style.transform = "translateY(-" + +ch * 10 + "%)";
  });
}
export function Roll({ v, tag = "strong", cls = "rpx" }) {
  const ref = useRef(null); const drawn = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rollSet(el, String(v), drawn.current && !reduce); drawn.current = true;
  }, [v]);
  return tag === "b" ? html`<b class=${cls} ref=${ref} aria-label=${String(v)}></b>` : html`<strong class=${cls} ref=${ref} aria-label=${String(v)}></strong>`;
}

function PlanCard({ p, yearly, action }) {
  const save = p.was ? Math.round((p.price - p.yearly) * 12) : 0;
  const pct = p.was ? Math.round((1 - p.price / p.was) * 100) : 0;
  return html`<div class=${"plan " + p.tone} data-plan=${p.id} id=${"plan-" + p.id}>
    <div class="top-card">
      <h3>${p.name}${p.badge && html` <span class="pop"><${MI} n="spark" />${p.badge}</span>`}</h3>
      <p class="for">${p.tag}</p>
      ${p.trialDays ? html`<div class="price"><strong>$0</strong><span>for ${p.trialDays} days</span></div>`
        : html`<div class="price"><s>${usd(yearly ? p.price : p.was)}</s><${Roll} v=${usd(yearly ? p.yearly : p.price)} /><span>${yearly ? "/mo, yearly" : "/ month"}</span></div>
          <p class="yr">${yearly ? `${usd(p.yearly * 12)} a year · you save ${usd(save)} vs monthly` : `Launch price. Usually ${usd(p.was)} a month`}</p>`}
      <button class="btn md b-white" type="button" id=${"cta-" + p.id} onClick=${action.onClick}>${action.label}${p.was && html`<span class="promo-in">${yearly ? `−25% · Save ${usd(save)}` : `−${pct}%`}</span>`}</button>
    </div>
    <div class="tree">
      <div class="head"><span class="dotc"><${MI} n="bolt" /></span>${num(p.minutes)} cloud minutes <span class="mper">${p.trialDays ? `in your ${p.trialDays} days` : "/ month"}</span></div>
      <ul><li><span>About</span> ${num(p.minutes / PER_VIDEO)} short videos</li><li><span>or</span> ${num(p.minutes * 2)} min <span>of Google Drive footage</span></li></ul>
    </div>
    <div class="incl"><div class="lbl">Free on every plan</div>
      <${Line}>Renders on your own Mac or PC<//><${Line}>Footage from your computer<//><${Line}>AI edits with Claude or ChatGPT<//>
    </div>
    <div class="incl"><div class="lbl">In this plan</div>
      ${p.trialDays && html`<${Line}>Everything open for ${p.trialDays} days, then your account locks until you pick a plan<//>`}
      <${Line}>${p.storage} storage<//>
      <${Line} ok=${!p.watermark}>${p.watermark ? "Rendrr watermark on exports" : "No watermark"}<//>
      <${Line} ok=${p.priority}>Faster cloud renders, front of the line<//>
      <${Line} ok=${p.extra != null}>${p.extra != null ? `Extra minutes ${usd(p.extra)} each` : "No extra minutes"}<//>
      <${Line} ok=${p.fourK}>4K exports<//>
      ${p.templates && html`<${Line}>Every Rendrr template unlocked, free<//>`}
    </div>
  </div>`;
}

/* ---------- Your billing: the signed-in account's plan, minutes, spending limit and invoices ---------- */
const LIMITS = [10, 20, 50, 100, 0];
const ON_PLAN = { trial: "free", starter: "editor", agency: "agency", studio: "studio" };
function YourBilling({ b, onReload, showPlans }) {
  const { go } = useNav(); const toast = useToast();
  const [editing, setEditing] = useState(false);
  const m = b.meters.find((x) => x.metric === "cloud") || b.meters.find((x) => x.metric === "export") || b.meters[0];
  const used = m ? Math.round(m.used ?? 0) : 0, incl = m ? Math.round(m.included ?? m.allowance ?? 0) : 0;
  const limit = b.spendLimitCents || 0, spent = b.usageCents || 0;
  const paid = b.plan !== "trial" && b.plan !== "comp";
  const status = b.locked ? ["", "Locked"] : b.status === "canceled" ? ["", "Canceled"] : b.plan === "trial" ? ["ok", "Trial"] : ["ok", "Active"];
  const setLimit = async (d) => { try { await api.setSpendLimit(d * 100); setEditing(false); toast(d ? `Spending limit set to $${d}` : "No spending limit", { icon: "check" }); onReload(); } catch (e) { toast(e.message, { icon: "alert" }); } };
  return html`<section class="pl-sec pl-new" id="plBill"><h2>Your billing</h2><p>Your plan, invoices and spending limit, all in one place.</p>
    <div class="bl2">
      <div class="bl2-c bl2-plan"><div class="bl2-k"><span>Current plan</span><span class=${"rc-st " + status[0]}>${status[1]}</span></div>
        <div class="bl2-pl"><b>${b.planName}</b><span>${b.trial ? `${b.trial.daysLeft} of ${b.trial.days} days left` : `${usd((b.priceCents || 0) / 100)} a month · renews ${day(b.period.end)}`}</span></div>
        ${m && html`<div class="bl2-use"><div class="r"><span>Cloud minutes this ${b.trial ? "trial" : "month"}</span><b>${num(used)} ${incl ? html`<small>of ${num(incl)}</small>` : null}</b></div>
          <div class="bl2-bar"><i style=${{ width: (incl ? Math.min(100, (used / incl) * 100) : 0) + "%" }} /></div>
          <a href="/billing" onClick=${(e) => { e.preventDefault(); go("/billing"); }}>See usage <${MI} n="chev" /></a></div>`}
        ${b.payments.card && html`<div class="bl2-card"><span class="cc">CARD</span><span>Card on file<small>Managed on Stripe's secure page</small></span><button class="btn xs b-quiet" type="button" onClick=${() => go("/billing")}>Manage card</button></div>`}
        <div class="bl2-acts"><button class="btn sm b-white" type="button" onClick=${showPlans}>Change plan</button>${paid && html`<button class="btn sm b-quiet" type="button" onClick=${() => go("/billing")}>Cancel plan</button>`}</div>
      </div>
      <div class="bl2-c bl2-lim"><div class="bl2-k"><span>Spending limit</span><button class="edit-chip" type="button" aria-expanded=${editing} onClick=${() => setEditing(!editing)}><${MI} n="pen" />Edit</button></div>
        <div class="bl2-big"><b>${limit ? usd(limit / 100) : "No limit"}</b>${limit ? html`<span>a month</span>` : null}</div>
        <p>Extra cloud minutes are ${usd(PLANS.find((p) => p.id === ON_PLAN[b.plan])?.extra ?? 0.05)} each on your plan. We stop at your limit and ask before going past it.</p>
        <div class="bl2-lb"><div class="r"><span>Spent on extra minutes</span><b>${money(spent)}${limit ? " of " + usd(limit / 100) : ""}</b></div><div class="bl2-bar p"><i style=${{ width: (limit ? Math.min(100, Math.max(spent ? 3 : 0, (spent / limit) * 100)) : 0) + "%" }} /></div></div>
        ${editing && html`<div class="bl2-chips">${LIMITS.map((d) => html`<button key=${d} type="button" class=${Math.round(limit / 100) === d ? "on" : ""} onClick=${() => setLimit(d)}>${d ? "$" + d : "No limit"}</button>`)}</div>`}
      </div>
      <div class="bl2-c bl2-inv"><div class="bl2-k"><span>Invoices</span></div>
        ${b.invoices.length ? html`<div class="bl2-t"><div class="hd"><span>Date</span><span>Description</span><span>Amount</span><span>Status</span><span></span></div>
          ${b.invoices.map((i) => html`<div key=${i.id}><span>${day(i.periodStart, true)}</span><span>${b.planName}${i.usageCents ? " + extra minutes" : ", monthly"}</span><b>${money(i.totalCents)}</b><span><i class=${i.status === "paid" ? "paid2" : ""}>${i.status[0].toUpperCase() + i.status.slice(1)}</i></span>
            ${i.pdf || i.url ? html`<a class="ib" href=${i.pdf || i.url} target="_blank" rel="noreferrer" aria-label=${"Download invoice for " + day(i.periodStart, true)}><${MI} n="arrd" /></a>` : html`<span />`}</div>`)}</div>`
          : html`<p class="pl-foot" style="text-align:left;margin:6px 0 0">No invoices yet.</p>`}
      </div>
    </div></section>`;
}

/* ---------- Need more minutes ---------- */
const TU_CHIPS = [100, 250, 500, 1000, 2500];
function TopUp({ payments }) {
  const { go } = useNav(); const toast = useToast();
  const [rate, setRate] = useState(0.05); const [n, setN] = useState(250);
  return html`<section class="pl-sec pl-new" id="topup"><h2>Need more minutes?</h2><p>Add extra cloud minutes any time. Each minute costs what your plan charges.</p>
    <div class="tu"><div class="tu-l">
      <div class="opt"><span>Your plan</span><div class="seg" role="radiogroup" aria-label="Your plan">${PAID.map((p) => html`<button key=${p.id} type="button" role="radio" aria-checked=${rate === p.extra} class=${rate === p.extra ? "on" : ""} onClick=${() => setRate(p.extra)}>${p.name} · ${usd(p.extra)}</button>`)}</div></div>
      <div class="opt"><span>Extra minutes</span><div class="tu-chips">${TU_CHIPS.map((c) => html`<button key=${c} type="button" class=${c === n ? "on" : ""} onClick=${() => setN(c)}>${num(c)}</button>`)}</div>
        <input class="range" type="range" min="50" max="3000" step="50" value=${n} aria-label="Extra minutes" style=${{ "--v": ((n - 50) / 2950) * 100 + "%" }} onInput=${(e) => setN(+e.target.value)} /></div>
    </div><div class="tu-r"><span class="k">You pay</span><${Roll} tag="b" v=${"$" + (n * rate).toFixed(2)} /><small>${num(n)} minutes at $${rate.toFixed(2)} each · about ${num(Math.floor(n / PER_VIDEO))} short videos</small>
      <button class="btn md b-primary" type="button" id="tuGo" onClick=${() => (payments ? go("/billing") : toast("Extra minutes open with paid plans", { icon: "info" }))}>Add ${num(n)} minutes</button>
      <small class="fine2">A one time charge on top of your plan. Free has no extra minutes.</small></div></div></section>`;
}

/* ---------- What uses minutes ---------- */
const USES = [
  ["eye", "1 min", "per minute of video", "Previews", "Each time your AI renders a preview in the cloud, every minute of video in that preview uses 1 cloud minute. Try as many versions as you like; each one counts on its own.", "4 previews of a 1 minute short use 4 minutes"],
  ["arrd", "1 min", "per minute of video", "Exports", "Your final export, rendered in the cloud, uses 1 cloud minute for every minute of finished video, up to 1080p.", "1 export of a 1 minute short uses 1 minute"],
  ["layers", "4 min", "per minute of video", "4K and heavy effects", "4K exports and edits with heavy effects take more work to render, so each finished minute uses 4 cloud minutes. 4K comes with Agency Pro and Studio.", "A 1 minute export in 4K uses 4 minutes"],
  ["b-drive", "1 min", "per 2 minutes brought in", "Google Drive footage", "Footage you bring in from Google Drive is processed in the cloud. Every 2 minutes of Drive footage uses 1 cloud minute, once, when it comes in.", "A 20 minute podcast from Drive uses 10 minutes"],
  ["laptop", "Free", "on every plan", "Renders on your Mac or PC", "With the Rendrr app open on your computer, previews and exports render there and never touch your cloud minutes.", "Render as much as you like while your computer is connected"],
  ["folder", "Free", "on every plan", "Uploads from your computer", "Footage you upload from your computer uses no cloud minutes. It only counts toward your storage.", "A 2 GB file uses 2 GB of storage and 0 minutes"],
];

/* ---------- Compare plans ---------- */
const no = html`<span class="no">-</span>`;
const yes = html`<${MI} n="check" />`;
const GROUPS = [
  ["Price", [
    ["Monthly price", (p) => (p.price ? `$${p.price} / month` : `$0 for ${p.trialDays} days`)],
    ["How long", (p) => (p.trialDays ? `${p.trialDays} days, then locked` : "Every month")],
  ]],
  ["Rendering", [
    ["Renders on your Mac or PC", () => "Free"],
    ["Cloud render minutes", (p) => (p.trialDays ? `${num(p.minutes)} in ${p.trialDays} days` : `${num(p.minutes)} / month`)],
    ["Extra cloud minutes", (p) => (p.extra != null ? `${usd(p.extra)} each` : no)],
    ["Faster cloud renders", (p) => (p.priority ? yes : no)],
    ["4K exports", (p) => (p.fourK ? yes : no)],
    ["4K or heavy effects", () => "1 min = 4 minutes"],
  ]],
  ["Footage", [
    ["Uploads from your computer", () => "Free"],
    ["Footage from Google Drive", () => "2 min = 1 minute"],
    ["Storage", (p) => p.storage],
  ]],
  ["Editing", [
    ["AI edits with Claude or ChatGPT", () => yes],
    ["Auto captions and b-roll", () => yes],
    ["Match a look from a photo", () => yes],
    ["Rendrr templates", (p) => (p.templates ? "All unlocked" : "Free ones")],
    ["No watermark", (p) => (p.watermark ? no : yes)],
  ]],
];

const FAQ = [
  ["What counts as a cloud minute?", "One minute of finished video rendered on Rendrr's cloud, for a preview or an export. A 1 minute short with 4 previews and 1 export uses about 5 minutes. Renders on your own computer never count."],
  ["Do renders on my computer cost anything?", "No. When the Rendrr app is open on your Mac or PC, every render runs there for free, on every plan."],
  ["When does Rendrr use the cloud?", "Only when your computer is not connected, and only after you tap Allow in your AI chat. It never switches on its own."],
  ["How does Free work?", "Everything is open for 7 days with 25 cloud minutes and no card. After 7 days your account locks until you pick a plan."],
  ["What if I use up my minutes?", "Extra minutes are $0.05 each on Editor Pro, $0.04 on Agency Pro and $0.03 on Studio. You set a monthly limit and we ask before going past it. Free has no extra minutes."],
  ["Does the AI cost extra?", "Not from Rendrr. You edit with your own Claude or ChatGPT, so Rendrr adds nothing on top for the AI."],
  ["What counts more?", "4K exports and heavy effects use 4 minutes for every finished minute. Google Drive footage uses 1 minute for every 2 minutes you bring in. Footage from your computer is free."],
  ["Is there a watermark?", "Exports on Free carry a small Rendrr watermark. Editor Pro, Agency Pro and Studio export without one."],
  ["Can I export in 4K?", "4K exports come with Agency Pro and Studio. Free and Editor Pro export up to 1080p. Each minute of 4K uses 4 cloud minutes."],
  ["What does Studio add?", "2,500 cloud minutes a month, 1 TB of storage, the lowest extra minute price at $0.03, and every Rendrr template unlocked for free."],
];

/* ---------- plan finder ---------- */
// p: previews per video; m: 4 when heavy effects count 4 times. v and l: the starting videos a month and length (LEN index).
const F2 = {
  clip: { n: "Clipping", v: 60, l: 2, p: 3, m: 1 }, short: { n: "Short form", v: 30, l: 3, p: 4, m: 1 }, motion: { n: "Motion graphics", v: 12, l: 1, p: 5, m: 4 },
  long: { n: "Long YouTube", label: "Long YouTube videos (10 min+)", v: 4, l: 13, p: 2, m: 1 }, anim: { n: "2D animation", label: "2D animations", v: 8, l: 5, p: 5, m: 4 },
  thg: { n: "Talking head + graphics", v: 12, l: 8, p: 5, m: 1 },
};
const LEN = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 45, 60];
const fmtL = (v) => (v < 1 ? Math.round(v * 60) + " sec" : v % 1 ? Math.floor(v) + " min " + Math.round((v % 1) * 60) + " sec" : v + " min");
const SHARE = { pc: 0.1, mix: 0.5, cloud: 1 };
const HOW = { pc: "We assume about 1 in 10 renders goes to the cloud when your computer is off. The rest are free.", mix: "Half your renders run in the cloud, half free on your computer.", cloud: "Every render runs in the cloud." };

function Finder({ onClose, onChoose }) {
  const [ty, setTy] = useState("short"); const [n, setN] = useState(F2.short.v); const [li, setLi] = useState(F2.short.l); const [w, setW] = useState("pc");
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  const t = F2[ty], L = LEN[li];
  const per = L * (t.p + 1) * t.m, cloud = Math.round(per * n * SHARE[w]), fin = n * L;
  const costs = PAID.map((p) => { const ex = Math.max(0, cloud - p.minutes); return { p, ex, c: p.price + ex * p.extra, y: p.price * 0.75 + ex * p.extra }; });
  const best = costs.reduce((a, c) => (c.c < a.c - 1e-9 ? c : a));
  const pickType = (v) => { setTy(v); setN(F2[v].v); setLi(F2[v].l); };
  return html`<div class="mk-scrim" onClick=${(e) => e.target === e.currentTarget && onClose()}><div class="fnd" role="dialog" aria-modal="true" aria-labelledby="fndT" id="plan-finder">
    <div style="display:flex;align-items:center"><h3 id="fndT">Find your plan</h3><button class="btn ic sm b-ghost" type="button" style="margin-left:auto" aria-label="Close" onClick=${onClose}><${MI} n="x" /></button></div>
    <p class="fsub">Tell us what you make. We work out your cloud minutes and the cheapest plan.</p>
    <div class="q">What kind of videos do you make?</div>
    <div class="sel2 f2s"><select aria-label="Video type" value=${ty} onChange=${(e) => pickType(e.target.value)}>${Object.entries(F2).map(([k, v]) => html`<option key=${k} value=${k}>${v.label || v.n}</option>`)}</select><${MI} n="chevd" /></div>
    <div class="q qrow"><span>Videos a month</span><b>${n}</b></div>
    <input class="range" type="range" min="1" max="300" step="1" value=${n} aria-label="Videos a month" style=${{ "--v": ((n - 1) / 299) * 100 + "%" }} onInput=${(e) => setN(+e.target.value)} />
    <div class="q qrow"><span>Average length of a video</span><b>${fmtL(L)}</b></div>
    <input class="range" type="range" min="0" max="19" step="1" value=${li} aria-label="Average length of a video" style=${{ "--v": (li / 19) * 100 + "%" }} onInput=${(e) => setLi(+e.target.value)} />
    <div class="q">Where will most renders run?</div>
    <div class="seg" role="radiogroup" aria-label="Where will most renders run">${[["pc", "My computer"], ["mix", "Half and half"], ["cloud", "Mostly cloud"]].map(([k, l]) => html`<button key=${k} type="button" role="radio" aria-checked=${w === k} class=${w === k ? "on" : ""} onClick=${() => setW(k)}>${l}</button>`)}</div>
    <div class="frec2" id="finder-rec" data-plan=${best.p.id}>
      <div class="f2-top"><div><span class="k">We suggest</span><h4>${best.p.name}</h4></div><div class="f2-cost"><${Roll} tag="b" v=${usd(best.c)} /><small>a month, or ${usd(best.y)} billed yearly</small></div></div>
      <div class="f2-stats"><div><b>${fin < 60 ? fmtL(fin) : (fin / 60).toFixed(fin % 60 ? 1 : 0) + " hr"}</b><small>finished video a month</small></div><div><b>${Math.round(per * 10) / 10} min</b><small>cloud minutes per video</small></div><div><b>${num(cloud)}</b><small>cloud minutes a month</small></div></div>
      <div class="ub"><i style=${{ width: Math.min(100, (cloud / best.p.minutes) * 100) + "%" }} /></div>
      <div class="um"><span>${num(cloud)} of ${num(best.p.minutes)} included</span><span>${best.ex ? `${num(best.ex)} extra × $${best.p.extra.toFixed(2)} = ${usd(best.ex * best.p.extra)}` : `${num(best.p.minutes - cloud)} minutes to spare`}</span></div>
      <p class="f2-how">Per ${t.n} video of ${fmtL(L)}: ${t.p} previews and 1 export${t.m > 1 ? ", counted 4× for heavy effects" : ""} = ${Math.round(per * 10) / 10} cloud minutes. ${HOW[w]}</p>
      <div class="f2-plans">${costs.map((c) => html`<div key=${c.p.id} class=${c === best ? "best" : ""}><span>${c.p.name}</span>${c === best && html`<span class="tg">Cheapest</span>`}<small>${num(c.p.minutes)} included${c.ex ? " + " + num(c.ex) + " extra" : ""}</small><b>${usd(c.c)}/mo</b></div>`)}</div>
    </div>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn b-primary" type="button" id="finder-go" onClick=${() => onChoose(best.p)}>Choose ${best.p.name}</button></div>
  </div></div>`;
}

// The FAQ opens and closes smoothly, one answer at a time (as the mock).
function accOpen(d) {
  const b = d.querySelector(".acc-b"); const grp = d.closest(".faq2");
  if (grp) grp.querySelectorAll("details.is-open").forEach((x) => x !== d && accClose(x));
  if (d._a) { d._a.onfinish = null; d._a.cancel(); }
  d.open = true; d.classList.add("is-open");
  const h = b.scrollHeight;
  d._a = b.animate([{ height: "0px", opacity: 0, transform: "translateY(-6px)" }, { height: h + "px", opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
  d._a.onfinish = () => { d._a = null; };
}
function accClose(d) {
  const b = d.querySelector(".acc-b");
  if (d._a) { d._a.onfinish = null; d._a.cancel(); }
  d.classList.remove("is-open");
  const h = b.scrollHeight;
  d._a = b.animate([{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 300, easing: "cubic-bezier(.4,0,.2,1)" });
  d._a.onfinish = () => { d.open = false; d._a = null; };
}
function faqClick(e) {
  const s = e.target.closest("summary"); if (!s) return;
  const d = s.parentElement; e.preventDefault();
  if (!d.animate) { d.open = !d.open; return; }
  d.classList.contains("is-open") ? accClose(d) : accOpen(d);
}

export function PricingPage() {
  const { go } = useNav(); const { user, openLogin } = useApp(); const toast = useToast();
  const [b, setB] = useState(null); const [yearly, setYearly] = useState(false); const [finder, setFinder] = useState(false);
  const load = () => api.getBillingOverview().then(setB).catch(() => {});
  useEffect(() => { if (user) load(); else setB(null); }, [user]);
  const payments = !!b?.payments?.enabled;
  // What each plan's button does. The cards and the plan finder both use this, so they always agree.
  const actionFor = (p) => {
    if (p.id === "free") return user ? { label: "Go to my projects", onClick: () => go("/projects") } : { label: "Start free", onClick: () => openLogin(null, "signup") };
    if (!payments) return { label: "Coming soon", onClick: () => toast("Paid plans open soon. Start free today and pick a plan later.", { icon: "info" }) };
    return { label: "Get " + p.name, onClick: () => go("/billing") };
  };
  const showPlans = () => document.getElementById("pricing-plans")?.scrollIntoView({ behavior: "smooth", block: "start" });
  return html`<div class="page mkp" id="pricing-page"><div class="mk-page">
    <div class="pl-h"><h1>All plans</h1><p>Pay only for cloud renders. Your own computer renders free.</p></div>
    <div class="bill-t"><div>
      <span class=${"m" + (yearly ? "" : " on")} onClick=${() => setYearly(false)}>Monthly</span>
      <button class="sw" role="switch" aria-checked=${yearly} type="button" aria-label="Annual billing" id="bill-annual" onClick=${() => setYearly(!yearly)}></button>
      <span class=${"a" + (yearly ? " on" : "")} onClick=${() => setYearly(true)}>Annual</span><span class="sv">Save 25%</span>
    </div></div>
    <div class="plans plans4" id="pricing-plans">${PLANS.map((p) => html`<${PlanCard} key=${p.id} p=${p} yearly=${yearly} action=${actionFor(p)} />`)}</div>
    <p class="pl-foot">A short video here is 1 minute long, with 4 previews and 1 export.${payments ? "" : " Paid plans open soon."}</p>
    ${b && html`<${YourBilling} b=${b} onReload=${load} showPlans=${showPlans} />`}
    <${TopUp} payments=${payments} />
    <section class="pl-sec pl-new" id="what-uses-minutes"><h2>What uses minutes</h2><p>Renders on your own computer use none.</p>
      <div class="uses2">${USES.map(([ic, v, unit, h, text, ex]) => html`<div key=${h} class=${"u2" + (v === "Free" ? " fr" : "")}>
        <div class="u2-h"><span class="tile-ic ti-dark"><${MI} n=${ic} /></span><div class="u2-v"><b>${v}</b><small>${unit}</small></div></div>
        <h4>${h}</h4><p>${text}</p><div class="u2-e"><span>Example</span>${ex}</div></div>`)}</div>
      <div class="u2-sum"><span class="tile-ic ti-lime"><${MI} n="spark" /></span><div><b>A typical 1 minute short</b><p>4 previews and 1 export in the cloud use 5 cloud minutes. Render it on your own computer and it uses none.</p></div>
        <div class="u2-eq"><span>4 + 1 = <b>5 min</b></span><span class="or">or</span><span class="z"><b>0 min</b> on your computer</span></div></div>
    </section>
    <section class="pl-sec pl-new" id="compare-plans"><h2>Compare plans</h2><p>Everything in one table.</p>
      <div class="cmp-wrap"><table class="cmp cmp4 cmp5">
        <thead><tr><th><span class="sr-only">What you get</span></th>${PLANS.map((p) => html`<th key=${p.id} scope="col" class=${p.id === "agency" ? "hl" : ""}>${p.name}<small>${p.trialDays ? `${p.trialDays} day trial` : `$${p.price} a month`}</small></th>`)}</tr></thead>
        <tbody>${GROUPS.map(([group, rows]) => [
          html`<tr key=${group} class="grp"><td colspan=${PLANS.length + 1}>${group}</td></tr>`,
          ...rows.map(([label, f]) => html`<tr key=${label}><td>${label}</td>${PLANS.map((p) => html`<td key=${p.id} class=${p.id === "agency" ? "hl" : ""}>${f(p)}</td>`)}</tr>`),
        ])}</tbody>
      </table></div>
    </section>
    <section class="pl-sec pl-new" id="pricing-faq"><h2>Questions</h2><p>The short answers.</p>
      <div class="faq2" onClick=${faqClick}>${FAQ.map(([q, a]) => html`<details key=${q}><summary>${q}<${MI} n="plus" /></summary><div class="acc-b"><p>${a}</p></div></details>`)}</div>
    </section>
    <p class="pl-notes">Prices are in US dollars, billed monthly. Free needs no card and lasts 7 days. Renders and uploads from your own computer are free on every plan. The cloud is only used after you tap Allow in your AI chat.</p>
    <button class="pf-card" type="button" id="plan-finder-fab" aria-haspopup="dialog" onClick=${() => setFinder(true)}><span class="pc-ic"><${MI} n="chart" /></span><span class="pc-t"><b>Calculate which plan you require</b><small>Pick your video type and volume. See your cost in seconds.</small></span><span class="pc-go"><${MI} n="arr" /></span></button>
    ${finder && html`<${Finder} onClose=${() => setFinder(false)} onChoose=${(p) => { setFinder(false); const a = actionFor(p); requestAnimationFrame(() => document.getElementById("plan-" + p.id)?.scrollIntoView({ behavior: "smooth", block: "center" })); a.onClick?.(); }} />`}
  </div></div>`;
}
