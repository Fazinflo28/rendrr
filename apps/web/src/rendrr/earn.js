/* ===================== /refer and /creator-program ===================== */
// Refer and earn: your 8-character code and link; a friend who signs up with it gets their first month of Editor Pro
// free, and you earn $5 when they pay for their plan (no cap). The friends you brought, where each one is, and money.
// Creator program: post videos about Rendrr; every 5 videos is a set paid $25 ($5 a video) once every video in it has
// 10,000 views or more and fully promotes Rendrr. Add links to the open set, send it, see each set's review.
import { useState, useMemo, html, Icon, Btn, useToast, useAsync, Async, EmptyState, GridSkeleton } from "./ui";
import { api } from "./api";
import { RI } from "./rendrrIcons";

const money = (c) => "$" + ((c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: (c || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });
const day = (t) => (t ? new Date(t).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" }) : "");
const REF_KEY = "rendrr.ref";
/** A friend's code from a ?ref= link, kept until it is used. */
export const savedRef = () => { try { return localStorage.getItem(REF_KEY) || ""; } catch { return ""; } };
export const forgetRef = () => { try { localStorage.removeItem(REF_KEY); } catch { /* private mode */ } };
export function keepRefFromAddress() {
  try { const r = new URLSearchParams(window.location.search).get("ref"); if (r && /^[A-Za-z0-9]{8}$/.test(r)) localStorage.setItem(REF_KEY, r.toUpperCase()); } catch { /* private mode */ }
}
const copy = async (text, toast, what) => { try { await navigator.clipboard.writeText(text); toast(what + " copied", { icon: "check", tone: "brand" }); } catch { toast(text, { ms: 6000 }); } };

function Money({ e, extra }) {
  return html`<div class="er-stats">
    <div class="er-stat hi"><span>Ready to pay out</span><b id="er-balance">${money(e.balanceCents)}</b><small>${e.paidCents ? money(e.paidCents) + " paid so far" : "Sent to you by Rendrr's team"}</small></div>
    <div class="er-stat"><span>Earned so far</span><b>${money(e.earnedCents)}</b><small>${money(e.referralCents)} referrals · ${money(e.creatorCents)} creator program</small></div>
    ${extra}
  </div>`;
}

/** Where Rendrr sends the money: one line the user writes (PayPal email, bank or UPI details). */
function PayoutTo({ value }) {
  const toast = useToast(); const [v, setV] = useState(value || ""); const [saved, setSaved] = useState(value || ""); const [busy, setBusy] = useState(false);
  const save = async (ev) => { ev.preventDefault(); setBusy(true); try { await api.setPayoutTo(v.trim()); setSaved(v.trim()); toast("Saved. Payouts go there.", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  return html`<form class="er-card er-pay" onSubmit=${save} id="er-payout-to">
    <div class="er-h"><${Icon} name="send" size="18" /><b>Where to send your money</b></div>
    <p class="muted t-small">Your PayPal email, or your bank or UPI details. Rendrr's team sends what you earn there.</p>
    <div class="row" style="gap:8px"><input class="input grow" id="er-payout-input" maxlength="200" placeholder="PayPal email, bank or UPI" aria-label="Where to send your money" value=${v} onInput=${(e) => setV(e.target.value)} />
      <${Btn} type="submit" kind="secondary" disabled=${busy || v.trim() === saved}>${busy ? "Saving…" : "Save"}<//></div>
  </form>`;
}


/* ---------- The mock's marketing layout, with Rendrr's own rules ---------- */
// Refer and earn: $5 once per friend who pays for the $5 plan, and the friend's first month is free.
// Creator program: $25 for every set of 5 videos, each with 10,000 views or more.
const ERN = {
  refer: {
    t1: "Refer and earn", t2: "Give a month, get $5", p: "Your friend gets their first month of Editor Pro free. You get $5 for every friend who pays for the $5 plan. No limit.", cta: "Get your link", to: "er-tools",
    steps: [["share", "Share your link", "Send your code or link to friends who make videos."], ["user", "They get a free month", "They sign up with your code and get their first month of Editor Pro free."], ["dollar", "You get $5", "When they pay for the $5 plan, $5 is yours. Paid in cash."]],
    s1: ["Friends who sign up per month", 1, 100, 1, 10, "friends", "/ month"], s2: ["Of them, how many pay for the $5 plan", 10, 100, 5, 40, "%", ""],
    month: (a, b) => Math.floor((a * b) / 100) * 5,
    feats: [["dollar", "Paid in cash", "Real money to PayPal, your bank or UPI, not credits."], ["gift", "A gift worth sharing", "Every friend gets their first month of Editor Pro free."], ["chart", "Clear tracking", "See every friend who joined and the day they paid."], ["infinity", "No limit", "Bring in as many friends as you like. Each one pays $5."]],
    stats: [["$5", "for every friend who pays"], ["1", "free month for your friend"], ["0", "limit on friends"]],
    faq: [["Who can join?", "Anyone with a Rendrr account. Your code and link are ready the minute you sign up."], ["When do I get my $5?", "Once your friend pays their first bill for the $5 plan. A free month alone does not pay out."], ["What does my friend get?", "Their first month of Editor Pro free when they sign up with your code."], ["Can I use my own code?", "No. A code works on new accounts in their first 30 days, not on your own account."]],
  },
  creator: {
    t1: "Rendrr creator program", t2: "Post and get paid", p: "Make videos that show and promote Rendrr. Every set of 5 videos with 10,000 views or more pays $25. Followers do not matter.", cta: "Add your first video", to: "er-tools",
    steps: [["vid", "Make a video", "Any kind, on any platform. Say what Rendrr is and show it."], ["link", "Add the link", "Add 5 videos to a set. Send it when every one has 10,000 views."], ["dollar", "Get $25", "Rendrr's team checks the views and pays $25 for the set."]],
    s1: ["Videos you post per month", 5, 60, 5, 10, "videos", "/ month"], s2: ["Of them, how many reach 10,000 views", 10, 100, 10, 60, "%", ""],
    month: (a, b) => Math.floor((a * b) / 100 / 5) * 25,
    feats: [["dollar", "Paid in cash", "Real money to PayPal, your bank or UPI, not credits."], ["users", "Any audience", "Followers do not count. Only views do."], ["chart", "Clear tracking", "See every set you sent, its review and what it paid."], ["globe", "Any platform", "YouTube, Instagram, TikTok, X, LinkedIn and more."]],
    stats: [["$25", "for every set of 5 videos"], ["$5", "a video"], ["10K", "views on each video"]],
    faq: [["Who can join?", "Anyone with a Rendrr account. Add your first video link below."], ["What counts as promoting Rendrr?", "Say what Rendrr is and show it in the video. A quick tag does not count."], ["What if one video is under 10,000 views?", "The set is not paid. Wait until every video in it has 10,000 views, then send it."], ["Can a video count twice?", "No. Each video counts once."]],
  },
};
const fmt$ = (n) => "$" + n.toLocaleString("en-US");
function Rng({ s, v, set, purple }) {
  const p = (v - s[1]) / (s[2] - s[1]);
  return html`<div class="sl-row"><div class="q">${s[0]}</div><div class="v">${s[5] === "%" ? v + "%" : html`${v} ${s[5]}`} <small>${s[6]}</small></div>
    <div class=${"rng" + (purple ? " purple" : "")} style=${{ "--p": p }}><span class="fill"></span><span class="knob"><${RI} n="chevl" /><${RI} n="chev" /></span><input type="range" min=${s[1]} max=${s[2]} step=${s[3]} value=${v} aria-label=${s[0]} onInput=${(e) => set(+e.target.value)} /></div></div>`;
}
function ErnShow({ kind }) {
  const E = ERN[kind]; const [a, setA] = useState(E.s1[4]); const [b, setB] = useState(E.s2[4]); const [open, setOpen] = useState(0);
  const bars = useMemo(() => Array.from({ length: 12 }, (_, i) => E.month(a, b) * (i + 1)), [a, b]);
  const max = Math.max(1, bars[11]);
  const toTools = () => document.getElementById(E.to)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const Ec = ([ic, h, p]) => html`<div class="ec" key=${h}><span class="chrome-dot"><${RI} n=${ic} /></span><h4>${h}</h4><p>${p}</p></div>`;
  return html`<div class="earn">
    <div class="ern-hero"><div class="ph"></div><div><h1 class="caps">${E.t1}<br /><span class="lime-t">${E.t2}</span></h1><p>${E.p}</p><button class="btn lg b-white" type="button" onClick=${toTools}>${E.cta}</button></div></div>
    <div class="ern-sec"><span class="kick">How it works</span><h2 class="caps">3 steps<br />to start earning</h2><p>Your link works from the minute you sign up.</p><div class="ern-3">${E.steps.map(Ec)}</div></div>
    <div class="ern-sec"><span class="kick">What you get</span><h2 class="caps">Earnings calculator</h2><p>Each month adds to what you already made. Move the sliders.</p>
      <div class="calc"><div class="calc-l"><div class="sl-card"><${Rng} s=${E.s1} v=${a} set=${setA} /><${Rng} s=${E.s2} v=${b} set=${setB} purple /></div>
        <div class="tot"><div><p>Total you could earn in 12 months</p><b>${fmt$(bars[11])}</b></div><button class="btn b-white" type="button" onClick=${toTools}>${E.cta}</button></div></div>
        <div class="chart-c"><div class="cbars">${bars.map((x, i) => html`<i key=${i} style=${{ "--h": (x / max) * 100 + "%", "--h-n": x / max }}><span>${fmt$(x)}</span></i>`)}</div><div class="cmonths">${bars.map((_, i) => html`<span key=${i}>${i + 1}</span>`)}</div></div></div>
      <div class="fine">Estimate only. What you earn depends on who pays and which videos reach the views.</div></div>
    <div class="ern-sec"><span class="kick">More than the cash</span><h2 class="caps">Built to make<br />sharing easy</h2><p>Something real to give your audience and money you can spend anywhere.</p><div class="ern-4">${E.feats.map(Ec)}</div></div>
    <div class="ern-sec"><span class="kick">How it pays</span><h2 class="caps">What you get<br />for sharing</h2><div class="bigstats">${E.stats.map(([n, t]) => html`<div key=${t}><b>${n}</b><p>${t}</p></div>`)}</div>
      <button class="btn lg b-primary sweep" type="button" style="margin-top:20px" onClick=${toTools}>${E.cta}</button></div>
    <div class="ern-sec" style="padding-bottom:30px"><h2 class="caps" style="font-size:clamp(24px,3vw,36px)">Questions</h2><p>The ones people ask most.</p>
      <div class="faq">${E.faq.map(([q, t], i) => html`<details key=${q} open=${open === i} class=${open === i ? "is-open" : ""}><summary onClick=${(e) => { e.preventDefault(); setOpen(open === i ? -1 : i); }}>${q}<span class="pl"><${RI} n="plus" /></span></summary><div class="acc-b"><div class="in">${t}</div></div></details>`)}</div></div>
  </div>`;
}

const STATE = { signed_up: ["Signed up", "Not on a plan yet", ""], free_month: ["Free month", "On Editor Pro, first month free", "mid"], paid: ["Paid", "Bought their plan: you earned", "ok"] };

export function ReferPage() {
  const toast = useToast(); const q = useAsync(() => api.getReferrals(), []);
  const [code, setCode] = useState(savedRef()); const [busy, setBusy] = useState(false);
  const claim = async (ev) => { ev.preventDefault(); setBusy(true); try { q.setData(await api.claimReferral(code)); forgetRef(); toast("Code added. Your first month of Editor Pro is free.", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message, { icon: "alert" }); } finally { setBusy(false); } };
  return html`<div class="page mkp er-page" id="refer-page"><div class="mk-page"><${ErnShow} kind="refer" /><div class="er-tools" id="er-tools">
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${3} />`}>${(d) => {
      const link = (typeof window !== "undefined" ? window.location.origin : "https://app.rendrr.live") + "/?ref=" + d.code;
      const share = () => navigator.share ? navigator.share({ title: "Rendrr", text: `Edit videos by chatting with Claude or ChatGPT. Sign up with my code ${d.code} and get your first month of Editor Pro free.`, url: link }).catch(() => {}) : copy(link, toast, "Link");
      return html`<div class="col" style="gap:18px">
        <section class="er-hero">
          <div class="er-k"><${Icon} name="gem" size="14" />Your link</div>
          <h2 class="er-th">Share it with friends who make videos</h2>
          <div class="er-code"><span class="er-code-k">Your code</span><b id="er-code">${d.code}</b>
            <${Btn} kind="secondary" size="sm" icon="copy" id="er-copy-code" onClick=${() => copy(d.code, toast, "Code")}>Copy code<//></div>
          <div class="er-link"><input class="input" readonly value=${link} aria-label="Your referral link" id="er-link" onFocus=${(e) => e.target.select()} />
            <${Btn} icon="link" id="er-copy-link" onClick=${() => copy(link, toast, "Link")}>Copy link<//><${Btn} kind="secondary" icon="share" onClick=${share}>Share<//></div>
        </section>
        <${Money} e=${d} extra=${html`<div class="er-stat"><span>Friends</span><b id="er-friends-n">${d.counts.signedUp}</b><small>${d.counts.onPlan} on Editor Pro · ${d.counts.paid} paid</small></div>`} />
        <section class="er-card"><div class="er-h"><${Icon} name="usersThree" size="18" /><b>Your friends</b></div>
          ${d.friends.length ? html`<div class="er-list" id="er-friend-list">${d.friends.map((f) => { const [t, s, tone] = STATE[f.state]; return html`<div key=${f.id} class="er-row" data-state=${f.state}>
              <span class="er-av">${(f.name || "?")[0].toUpperCase()}</span><span class="grow"><b>${f.name}</b><small>Joined ${day(f.joinedAt)}</small></span>
              <span class="er-sub muted t-small">${s}${f.state === "paid" ? " " + money(f.rewardCents) : ""}</span><span class=${"er-pill " + tone}>${f.state === "paid" && f.paidOut ? "Paid out" : t}</span></div>`; })}</div>`
            : html`<${EmptyState} icon="userPlus" title="No friends yet" text="Share your link. Friends who sign up with it show here, and you see the day they buy their plan." />`}
        </section>
        ${d.referredBy ? html`<p class="er-note"><${Icon} name="check" size="16" />You joined with ${d.referredBy.name}'s code. ${d.referredBy.freeMonthAt ? "Your free month of Editor Pro started " + day(d.referredBy.freeMonthAt) + "." : "Start Editor Pro and your first month is free."}</p>`
          : d.canClaim ? html`<form class="er-card er-claim" onSubmit=${claim} id="er-claim"><div class="er-h"><${Icon} name="gem" size="18" /><b>Got a friend's code?</b></div>
              <p class="muted t-small">Add it and your first month of Editor Pro is free.</p>
              <div class="row" style="gap:8px"><input class="input grow" id="er-claim-code" maxlength="12" placeholder="8 letters and numbers" aria-label="Friend's code" value=${code} onInput=${(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
              <${Btn} type="submit" disabled=${busy || code.length !== 8}>${busy ? "Adding…" : "Add code"}<//></div></form>` : null}
        <${PayoutTo} value=${d.payoutTo} />
        ${d.payouts.length ? html`<section class="er-card"><div class="er-h"><${Icon} name="clock" size="18" /><b>Payouts</b></div>${d.payouts.map((p) => html`<div key=${p.id} class="er-row"><span class="grow">${day(p.createdAt)}${p.method ? " · " + p.method : ""}</span><b>${money(p.amountCents)}</b></div>`)}</section>` : null}
        <p class="t-small muted">You earn ${money(d.rewardCents)} once per friend, after their first paid bill. A code works on new accounts in their first 30 days, not on your own account.</p>
      </div>`;
    }}<//>
  </div></div></div>`;
}

const PLATFORM = { youtube: ["YouTube", "youtube"], instagram: ["Instagram", "instagram"], tiktok: ["TikTok", "tiktok"], x: ["X", "xLogo"], facebook: ["Facebook", "globe"], linkedin: ["LinkedIn", "globe"], other: ["Video", "film"] };
const SET_STATE = { review: ["In review", "mid"], approved: ["Approved", "ok"], paid: ["Paid out", "ok"], rejected: ["Not paid", "bad"] };
const fmtViews = (n) => (n == null ? "Not counted yet" : n.toLocaleString("en") + " views");

function VideoRow({ v, minViews, onRemove }) {
  const [label, icon] = PLATFORM[v.platform] || PLATFORM.other;
  return html`<div class="er-row er-vid" data-video=${v.id}>
    <span class="er-av"><${Icon} name=${icon} size="16" /></span>
    <span class="grow" style="min-width:0"><a href=${v.url} target="_blank" rel="noopener noreferrer" class="er-url">${v.url.replace(/^https:\/\//, "")}</a><small>${label}</small></span>
    ${v.views != null || v.promotes != null ? html`<span class=${"er-pill " + (v.ok === true ? "ok" : v.ok === false ? "bad" : "")} title=${v.promotes === false ? "Does not promote Rendrr fully" : ""}>${v.ok === false && v.promotes === false ? "Does not promote Rendrr" : v.ok === false && v.views < minViews ? fmtViews(v.views) + " (under " + minViews.toLocaleString("en") + ")" : fmtViews(v.views)}</span>` : null}
    ${onRemove && html`<button type="button" class="iconbtn" aria-label="Remove video" onClick=${() => onRemove(v)}><${Icon} name="x" size="16" /></button>`}
  </div>`;
}

export function CreatorProgramPage() {
  const toast = useToast(); const q = useAsync(() => api.getCreatorProgram(), []);
  const [url, setUrl] = useState(""); const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => { setBusy(true); try { q.setData(await fn()); if (ok) toast(ok, { icon: "check", tone: "brand" }); return true; } catch (e) { toast(e.message, { icon: "alert" }); return false; } finally { setBusy(false); } };
  return html`<div class="page mkp er-page" id="creator-program-page"><div class="mk-page"><${ErnShow} kind="creator" /><div class="er-tools" id="er-tools">
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${3} />`}>${(d) => {
      const r = d.rules; const vids = d.open?.videos || []; const full = vids.length >= r.batchSize;
      const add = async (ev) => { ev.preventDefault(); if (!url.trim() || full) return; if (await run(() => api.addCreatorVideo(url.trim()), "Video added")) setUrl(""); };
      return html`<div class="col" style="gap:18px">
        <section class="er-card er-rules" id="cp-rules"><div class="er-h"><${Icon} name="check" size="18" /><b>The rules</b></div>
          <ul>
            <li><b>${r.batchSize} videos a set.</b> ${money(r.perVideoCents)} a video, ${money(r.batchCents)} a set.</li>
            <li><b>${r.minViews.toLocaleString("en")} views or more on every video.</b> If any video in the set is under, the set is not paid.</li>
            <li><b>Mention and promote Rendrr fully</b> in each video: say what it is and show it. A quick tag does not count.</li>
            <li><b>Any kind of video, on any platform.</b> Followers do not matter.</li>
            <li>Each video counts once. Rendrr's team checks the views and the video, then pays what you earn to you.</li>
          </ul></section>
        <section class="er-card" id="cp-open"><div class="er-h"><${Icon} name="film" size="18" /><b>Your set</b><span class="grow" /><span class="er-count" id="cp-count">${vids.length} / ${r.batchSize}</span></div>
          <div class="er-slots" aria-hidden="true">${Array.from({ length: r.batchSize }, (_, i) => html`<i key=${i} class=${i < vids.length ? "on" : ""} />`)}</div>
          ${d.open?.note ? html`<p class="er-note warn"><${Icon} name="alert" size="16" />Rendrr's team sent this set back: ${d.open.note}</p>` : null}
          ${vids.length ? html`<div class="er-list">${vids.map((v) => html`<${VideoRow} key=${v.id} v=${v} minViews=${r.minViews} onRemove=${(x) => run(() => api.removeCreatorVideo(x.id), "Video removed")} />`)}</div>` : null}
          ${full ? html`<div class="er-send"><span class="grow">Your set has ${r.batchSize} videos. Send it when every video has ${r.minViews.toLocaleString("en")} views or more.</span><${Btn} id="cp-send" disabled=${busy} onClick=${() => run(() => api.sendCreatorSet(), "Sent. Rendrr's team will check your set.")}>Send for review<//></div>`
            : html`<form class="row er-add" style="gap:8px" onSubmit=${add}><input class="input grow" id="cp-url" placeholder="Paste a link to your video (YouTube, Instagram, TikTok, X…)" aria-label="Video link" value=${url} onInput=${(e) => setUrl(e.target.value)} />
                <${Btn} type="submit" icon="plus" id="cp-add" disabled=${busy || !url.trim()}>Add video<//></form>`}
        </section>
        <${Money} e=${d} extra=${html`<div class="er-stat"><span>Sets</span><b>${d.sets.length}</b><small>${d.sets.filter((s) => s.status === "approved" || s.status === "paid").length} approved · ${d.sets.filter((s) => s.status === "review").length} in review</small></div>`} />
        ${d.sets.length ? html`<section class="er-card" id="cp-sets"><div class="er-h"><${Icon} name="layers" size="18" /><b>Sets you sent</b></div>
          ${d.sets.map((s) => { const [t, tone] = SET_STATE[s.status] || [s.status, ""]; return html`<div key=${s.id} class="er-set" data-set=${s.status}>
            <div class="row" style="gap:10px"><b class="grow">Sent ${day(s.sentAt)}</b>${s.amountCents ? html`<b>${money(s.amountCents)}</b>` : null}<span class=${"er-pill " + tone}>${t}</span></div>
            ${s.note ? html`<p class="muted t-small">${s.note}</p>` : null}
            <div class="er-list">${s.videos.map((v) => html`<${VideoRow} key=${v.id} v=${v} minViews=${r.minViews} />`)}</div></div>`; })}
        </section>` : null}
        <${PayoutTo} value=${d.payoutTo} />
      </div>`;
    }}<//>
  </div></div></div>`;
}
