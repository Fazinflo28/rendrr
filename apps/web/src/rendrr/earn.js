/* ===================== /refer and /creator-program ===================== */
// Refer and earn: your 8-character code and link; a friend who signs up with it gets their first month of Editor Pro
// free, and you earn $5 when they pay for their plan (no cap). The friends you brought, where each one is, and money.
// Creator program: post videos about Rendrr; every 5 videos is a set paid $25 ($5 a video) once every video in it has
// 10,000 views or more and fully promotes Rendrr. Add links to the open set, send it, see each set's review.
import { useState, html, Icon, Btn, useToast, useAsync, Async, EmptyState, GridSkeleton } from "./ui";
import { api } from "./api";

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

const STATE = { signed_up: ["Signed up", "Not on a plan yet", ""], free_month: ["Free month", "On Editor Pro, first month free", "mid"], paid: ["Paid", "Bought their plan: you earned", "ok"] };

export function ReferPage() {
  const toast = useToast(); const q = useAsync(() => api.getReferrals(), []);
  const [code, setCode] = useState(savedRef()); const [busy, setBusy] = useState(false);
  const claim = async (ev) => { ev.preventDefault(); setBusy(true); try { q.setData(await api.claimReferral(code)); forgetRef(); toast("Code added. Your first month of Editor Pro is free.", { icon: "check", tone: "brand" }); } catch (e) { toast(e.message, { icon: "alert" }); } finally { setBusy(false); } };
  return html`<div class="page er-page" id="refer-page">
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${3} />`}>${(d) => {
      const link = (typeof window !== "undefined" ? window.location.origin : "https://app.rendrr.live") + "/?ref=" + d.code;
      const share = () => navigator.share ? navigator.share({ title: "Rendrr", text: `Edit videos by chatting with Claude or ChatGPT. Sign up with my code ${d.code} and get your first month of Editor Pro free.`, url: link }).catch(() => {}) : copy(link, toast, "Link");
      return html`<div class="col" style="gap:18px">
        <section class="er-hero">
          <div class="er-k"><${Icon} name="gem" size="14" />Refer and earn</div>
          <h1>Give a free month.<br /><span>Get ${money(d.rewardCents)}.</span></h1>
          <p>Your friend gets their first month of Editor Pro free. You get ${money(d.rewardCents)} for every friend who buys a plan. No limit.</p>
          <div class="er-code"><span class="er-code-k">Your code</span><b id="er-code">${d.code}</b>
            <${Btn} kind="secondary" size="sm" icon="copy" id="er-copy-code" onClick=${() => copy(d.code, toast, "Code")}>Copy code<//></div>
          <div class="er-link"><input class="input" readonly value=${link} aria-label="Your referral link" id="er-link" onFocus=${(e) => e.target.select()} />
            <${Btn} icon="link" id="er-copy-link" onClick=${() => copy(link, toast, "Link")}>Copy link<//><${Btn} kind="secondary" icon="share" onClick=${share}>Share<//></div>
        </section>
        <div class="er-steps">${[["share", "Share your code", "Send your code or link to friends who make videos."], ["userPlus", "They sign up free", `They add your code and get ${d.freeDays} days of Editor Pro free.`], ["gem", `You get ${money(d.rewardCents)}`, "When their plan is paid for, it lands here. Every friend, no cap."]].map(([i, t, s], n) => html`<div key=${t} class="er-step"><span class="er-n">${n + 1}</span><${Icon} name=${i} size="20" /><b>${t}</b><p>${s}</p></div>`)}</div>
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
  </div>`;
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
  return html`<div class="page er-page" id="creator-program-page">
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${3} />`}>${(d) => {
      const r = d.rules; const vids = d.open?.videos || []; const full = vids.length >= r.batchSize;
      const add = async (ev) => { ev.preventDefault(); if (!url.trim() || full) return; if (await run(() => api.addCreatorVideo(url.trim()), "Video added")) setUrl(""); };
      return html`<div class="col" style="gap:18px">
        <section class="er-hero">
          <div class="er-k"><${Icon} name="megaphone" size="14" />Creator program</div>
          <h1>Post about Rendrr.<br /><span>Get ${money(r.batchCents)} every ${r.batchSize} videos.</span></h1>
          <p>Make any kind of video that shows and promotes Rendrr. Your follower count does not matter, only your views. Every set of ${r.batchSize} videos pays ${money(r.perVideoCents)} a video.</p>
        </section>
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
  </div>`;
}
