/* ===================== Admin: creator program, referrals and payouts ===================== */
// Creator program: the sets sent for review. Count each video's views and tick whether it fully promotes Rendrr; a set
// can be approved only when all of its videos pass (the API checks too), else rejected (not paid) or sent back (the
// creator can swap a video and send again). Payouts: everyone with money waiting (referral rewards and approved sets),
// where they asked for it, and "Mark paid" once it is sent; plus the referral totals and top referrers.
import { useState, html, Btn, Seg, Icon, useToast, useAsync, Async, Skeleton, EmptyState } from "./ui";
import { api } from "./api";

const money = (c) => "$" + ((c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: (c || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });
const day = (t) => (t ? new Date(t).toLocaleDateString("en", { month: "short", day: "numeric" }) : "");

function VideoCheck({ v, minViews, editable, onChange }) {
  const toast = useToast(); const [views, setViews] = useState(v.views ?? ""); const [busy, setBusy] = useState(false);
  const save = async (change) => { setBusy(true); try { onChange(await api.adminReviewCreatorVideo(v.id, change)); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const n = views === "" ? null : Number(views);
  return html`<div class="er-row er-vid" data-video=${v.id}>
    <span class="grow" style="min-width:0"><a class="er-url" href=${v.url} target="_blank" rel="noopener noreferrer">${v.url.replace(/^https:\/\//, "")}</a><small>${v.platform}</small></span>
    ${editable ? html`<input class="input sm" style="width:120px" type="number" min="0" placeholder="Views" aria-label="Views" value=${views} disabled=${busy}
        onInput=${(e) => setViews(e.target.value)} onBlur=${() => n !== v.views && (n == null || Number.isFinite(n)) && save({ views: n == null ? null : Math.round(n) })} />
      <label class="row t-small" style="gap:6px;white-space:nowrap"><input type="checkbox" checked=${v.promotes === true} disabled=${busy} onChange=${(e) => save({ promotes: e.target.checked })} />Promotes Rendrr</label>` : null}
    <span class=${"er-pill " + (v.ok === true ? "ok" : v.ok === false ? "bad" : "")}>${v.ok === true ? "Passes" : v.ok === false ? (v.promotes === false ? "No promotion" : "Under " + minViews.toLocaleString("en")) : "To check"}</span>
  </div>`;
}

export function AdminCreators() {
  const toast = useToast(); const [status, setStatus] = useState("review");
  const q = useAsync(() => api.adminCreatorProgram(status), [status]);
  const [notes, setNotes] = useState({});
  const setVideo = (setId, v) => q.setData((d) => ({ ...d, sets: d.sets.map((s) => (s.id === setId ? { ...s, videos: s.videos.map((x) => (x.id === v.id ? v : x)) } : s)) }));
  const decide = async (s, decision) => {
    try { await api.adminDecideCreatorSet(s.id, decision, notes[s.id]); toast(decision === "approve" ? "Approved: " + money(s.videos.length * 500) + " added to their balance" : decision === "reject" ? "Rejected: not paid" : "Sent back to the creator", { icon: "check" }); q.reload(); }
    catch (e) { toast(e.message, { icon: "alert" }); }
  };
  return html`<div class="col" style="gap:12px" id="adm-creators">
    <${Seg} size="sm" value=${status} onChange=${setStatus} options=${[["review", "To review"], ["approved", "Approved"], ["rejected", "Rejected"], ["all", "All"]].map(([value, label]) => ({ value, label: label + (q.data?.counts?.[value] ? ` (${q.data.counts[value]})` : "") }))} />
    <${Async} q=${q} skeleton=${html`<${Skeleton} rows=${4} />`}>${(d) => !d.sets.length ? html`<${EmptyState} icon="megaphone" title=${status === "review" ? "Nothing to review" : "No sets here"} text="Sets creators send show here." />`
      : d.sets.map((s) => { const pass = s.videos.length >= d.batchSize && s.videos.every((v) => v.ok === true); return html`<div key=${s.id} class="er-card" data-set=${s.id}>
        <div class="row" style="gap:10px;flex-wrap:wrap"><b class="grow">${s.user.name || s.user.email}<span class="muted t-small"> · ${s.user.email} · sent ${day(s.sentAt)}</span></b><span class="er-pill">${s.status}</span></div>
        <div class="er-list">${s.videos.map((v) => html`<${VideoCheck} key=${v.id} v=${v} minViews=${d.minViews} editable=${s.status === "review"} onChange=${(nv) => setVideo(s.id, nv)} />`)}</div>
        ${s.status === "review" ? html`<div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input sm grow" placeholder="Note to the creator (why not paid, what to change)" aria-label="Note" value=${notes[s.id] || ""} onInput=${(e) => setNotes((m) => ({ ...m, [s.id]: e.target.value }))} />
          <${Btn} size="sm" disabled=${!pass} title=${pass ? "" : `Every video needs ${d.minViews.toLocaleString("en")}+ views and to promote Rendrr`} onClick=${() => decide(s, "approve")}>Approve ${money(2500)}<//>
          <${Btn} size="sm" kind="secondary" onClick=${() => decide(s, "return")}>Send back<//>
          <${Btn} size="sm" kind="ghost" onClick=${() => decide(s, "reject")}>Reject<//></div>` : s.note ? html`<p class="t-small muted">${s.note}</p>` : null}
      </div>`; })}<//>
  </div>`;
}

export function AdminPayouts() {
  const toast = useToast(); const q = useAsync(() => api.adminPayouts(), []);
  const pay = async (w) => {
    if (!window.confirm(`Mark ${money(w.balanceCents)} as sent to ${w.user.name || w.user.email}${w.payoutTo ? " (" + w.payoutTo + ")" : ""}?`)) return;
    try { await api.adminMarkPaid(w.user.id, { method: w.payoutTo }); toast("Marked paid", { icon: "check" }); q.reload(); } catch (e) { toast(e.message, { icon: "alert" }); }
  };
  return html`<${Async} q=${q} skeleton=${html`<${Skeleton} rows=${4} />`}>${(d) => html`<div class="col" style="gap:14px" id="adm-payouts">
    <div class="er-stats">
      <div class="er-stat"><span>Friends referred</span><b>${d.totals.referrals}</b><small>${d.totals.onPlan} started Editor Pro</small></div>
      <div class="er-stat"><span>Paid friends</span><b>${d.totals.paid}</b><small>${money(d.totals.paid * 500)} earned by referrers</small></div>
      <div class="er-stat hi"><span>Waiting to be sent</span><b>${money(d.waiting.reduce((n, w) => n + w.balanceCents, 0))}</b><small>${d.waiting.length} ${d.waiting.length === 1 ? "person" : "people"}</small></div>
    </div>
    <section class="er-card"><div class="er-h"><${Icon} name="send" size="18" /><b>Money waiting</b></div>
      ${d.waiting.length ? html`<div class="er-list">${d.waiting.map((w) => html`<div key=${w.user.id} class="er-row">
        <span class="grow"><b>${w.user.name || w.user.email}</b><small>${w.user.email} · ${money(w.referralCents)} referrals · ${money(w.creatorCents)} creator${w.paidCents ? " · " + money(w.paidCents) + " sent before" : ""}</small></span>
        <span class="t-small" style="max-width:220px;overflow-wrap:anywhere">${w.payoutTo || html`<span class="muted">No payout details yet</span>`}</span>
        <b>${money(w.balanceCents)}</b><${Btn} size="sm" onClick=${() => pay(w)}>Mark paid<//></div>`)}</div>` : html`<p class="muted t-small">Nothing waiting.</p>`}
    </section>
    <section class="er-card"><div class="er-h"><${Icon} name="gem" size="18" /><b>Top referrers</b></div>
      ${d.topReferrers.length ? html`<div class="er-list">${d.topReferrers.map((t) => html`<div key=${t.user.id} class="er-row"><span class="grow"><b>${t.user.name || t.user.email}</b><small>${t.user.email} · code ${t.code}</small></span><b>${t.friends}</b><span class="muted t-small">friends</span></div>`)}</div>` : html`<p class="muted t-small">No referrals yet.</p>`}
    </section>
  </div>`}<//>`;
}
