/* ===================== template marketplace ===================== */
// Published videos are templates on Explore. Free ones go into the user's template library in one tap; paid ones
// (Premium) open checkout, which stays closed until a payment provider is connected: until then the app says
// "Premium opens soon" and charges nothing. Creators set any price and keep 85% (Rendrr's 15% covers every fee);
// earnings collect in a Rendrr balance and go to the bank once it passes $50.
//   /my-templates  the user's template library (saved and bought) and the ones they made
//   /earnings      what their templates earned
import { useState, html, Btn, Icon, Modal, EmptyState, Async, useAsync, useToast, useNav, Seg, Field, GridSkeleton, fmtAgo, initials } from "./ui";
import { api } from "./api";
import { MARKET_CREATOR_SHARE, MARKET_PAYOUT_MIN_CENTS, MARKET_PRICE_MAX_CENTS, creatorCut, fmtPrice } from "@rendrr/shared";

export const isPaid = (g) => (g?.priceCents || 0) > 0;
/** May this user use the template now: it is free, theirs, or in their library. */
export const canUse = (g) => !isPaid(g) || g.mine || g.saved;
export const priceLabel = (g) => fmtPrice(g?.priceCents || 0);
const money = (c) => "$" + ((c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: (c || 0) % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** The small price tag on a template card: Free, or the price in lime. */
export function PriceTag({ g }) {
  return html`<span class=${"mk-tag" + (isPaid(g) ? " paid" : "")}>${isPaid(g) ? priceLabel(g) : "Free"}</span>`;
}

/** Shown when someone taps Buy on a Premium template while checkout is closed. Nothing is charged. */
export function PremiumSoonModal({ g, onClose }) {
  return html`<${Modal} title="Premium opens soon" sub="Checkout for paid templates is not open yet. Nothing was charged." onClose=${onClose} footer=${html`<${Btn} onClick=${onClose}>Got it<//>`}>
    <div class="mk-soon">
      <div class="row" style="gap:12px"><span class="ico"><${Icon} name="zap" size="20" /></span><div class="col" style="gap:2px"><b class="t-label">${g?.title || "This template"}</b><span class="t-small muted">${g?.author ? "by " + g.author + " · " : ""}${priceLabel(g)}</span></div></div>
      <p class="t-small muted">When it opens, buying takes one tap: you pay on a secure page and the template goes straight into your library. Free templates work today.</p>
    </div>
  <//>`;
}

/** Free or Premium, and any price, for a creator's template. Used when publishing and on their own template. */
export function PriceField({ cents, onChange, id = "mk-price" }) {
  const paid = cents > 0;
  const [text, setText] = useState(paid ? String(cents / 100) : "");
  const set = (v) => { setText(v); const n = Math.round(parseFloat(v) * 100); onChange(Number.isFinite(n) && n > 0 ? Math.min(n, MARKET_PRICE_MAX_CENTS) : 0); };
  return html`<div class="col mk-pricefield" style="gap:8px">
    <span class="t-small muted" style="padding-left:16px">Price</span>
    <${Seg} value=${paid || text ? "premium" : "free"} options=${[{ value: "free", label: "Free" }, { value: "premium", label: "Premium" }]} onChange=${(v) => (v === "free" ? set("") : set(text || "9"))} />
    ${(paid || text) && html`<${Field} id=${id} hint=${cents > 0 ? `You keep ${money(creatorCut(cents))} of each sale (${Math.round(MARKET_CREATOR_SHARE * 100)}%). Rendrr's 15% covers every fee.` : "Set any price."}>
      <div class="mk-money"><span aria-hidden="true">$</span><input id=${id} class="input" inputmode="decimal" aria-label="Price in dollars" value=${text} onInput=${(e) => set(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="9" /></div>
    <//>`}
  </div>`;
}

/** The price block in the template viewer: what it costs and the one action it takes. */
export function ViewerPrice({ g, onUse, onBuy, onSave, onForget, onPrice, busy }) {
  const [editing, setEditing] = useState(false); const [cents, setCents] = useState(g.priceCents || 0);
  if (g.mine) {
    return html`<div class="mk-vp">
      <div class="row between"><div class="col" style="gap:2px"><span class="t-small muted">Your template</span><b class="mk-vp-price">${priceLabel(g)}</b></div>${!editing && html`<${Btn} kind="secondary" size="sm" id="mk-set-price" onClick=${() => setEditing(true)}>Set price<//>`}</div>
      ${editing && html`<${PriceField} cents=${cents} onChange=${setCents} id="mk-vp-price" /><div class="row" style="gap:8px"><${Btn} size="sm" id="mk-save-price" disabled=${busy} onClick=${async () => { await onPrice(cents); setEditing(false); }}>Save price<//><${Btn} kind="ghost" size="sm" onClick=${() => { setCents(g.priceCents || 0); setEditing(false); }}>Cancel<//></div>`}
    </div>`;
  }
  if (isPaid(g) && !g.saved) {
    return html`<div class="mk-vp">
      <div class="col" style="gap:2px"><span class="t-small muted">Premium template</span><b class="mk-vp-price">${priceLabel(g)}</b></div>
      <${Btn} id="mk-buy" icon="zap" disabled=${!g.allowRecreate} onClick=${(e) => onBuy(e, g)}>Buy now · ${priceLabel(g)}<//>
      <p class="t-small muted">Pay once, keep it in your library.</p>
    </div>`;
  }
  return html`<div class="mk-vp">
    <div class="row between"><div class="col" style="gap:2px"><span class="t-small muted">${isPaid(g) ? "In your library" : "Free template"}</span><b class="mk-vp-price">${isPaid(g) ? "Bought" : "Free"}</b></div>
      ${!isPaid(g) && (g.saved ? html`<${Btn} kind="ghost" size="sm" id="mk-forget" disabled=${busy} onClick=${() => onForget(g)}>In your library ✓<//>` : html`<${Btn} kind="secondary" size="sm" icon="plus" id="mk-save" disabled=${busy || !g.allowRecreate} onClick=${(e) => onSave(e, g)}>Save to library<//>`)}</div>
    <${Btn} id="recreate-open" icon="refresh" disabled=${!g.allowRecreate || busy} onClick=${(e) => onUse(e, g)}>Use this template<//>
  </div>`;
}

/** One template in a list page: its still, name, creator and price. */
function TemplateRow({ g, right, onOpen }) {
  return html`<div class="mk-row" role="button" tabindex="0" onClick=${onOpen} onKeyDown=${(e) => e.key === "Enter" && onOpen?.()}>
    <div class="mk-thumb" style=${{ aspectRatio: { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5", "16:10": "16 / 10" }[g.ori] || "9 / 16" }}>${g.poster ? html`<img src=${g.poster} alt="" />` : g.video ? html`<video src=${g.video + "#t=0.1"} muted playsinline preload="metadata" />` : html`<span class="gava">${initials(g.author)}</span>`}</div>
    <div class="col grow" style="gap:4px;min-width:0"><b class="mk-name">${g.title}</b><span class="t-small muted">${g.mine ? "By you" : "by " + g.author}${g.savedAt ? " · saved " + fmtAgo(g.savedAt) : ""}</span><span><${PriceTag} g=${g} /></span></div>
    ${right}
  </div>`;
}

/** /my-templates: the user's template library, and the templates they made. */
export function MyTemplatesPage() {
  const { go } = useNav(); const toast = useToast();
  const lib = useAsync(() => api.myTemplateLibrary(), []); const all = useAsync(() => api.listGallery(), []);
  const [tab, setTab] = useState("saved"); const [busy, setBusy] = useState(null);
  const open = (g) => go("/explore?side=community&v=" + encodeURIComponent(g.id));
  const use = async (g) => {
    setBusy(g.id);
    try { const p = await api.createProject({ waiting: true, reference: { kind: "recipe", id: g.id, name: g.title }, aspect: g.ori, name: "Recreate: " + g.title }); api.countRecreate(g.id); go("/editor/" + p.id); }
    catch (e) { toast(e.message); setBusy(null); }
  };
  const forget = async (g) => { try { await api.forgetTemplate(g.id); lib.setData((d) => d.filter((x) => x.id !== g.id)); toast("Taken out of your library"); } catch (e) { toast(e.message); } };
  return html`<div class="page">
    <div class="page-head"><div><h1 class="t-title">My templates</h1><p class="muted">Templates you saved or bought, and the ones you made.</p></div><${Btn} kind="secondary" size="sm" icon="globe" onClick=${() => go("/explore?side=community")}>Find templates<//></div>
    <${Seg} value=${tab} options=${[{ value: "saved", label: "Saved" }, { value: "made", label: "Made by you" }]} onChange=${setTab} />
    ${tab === "saved" ? html`<${Async} q=${lib} skeleton=${html`<${GridSkeleton} />`} whenEmpty=${html`<${EmptyState} icon="layers" title="No templates yet" text="Save a free template on Explore and it shows up here." action=${html`<${Btn} onClick=${() => go("/explore?side=community")}>Browse templates<//>`} />`}>${(list) => html`<div class="mk-list" id="mk-saved">
      ${list.map((g) => html`<${TemplateRow} key=${g.id} g=${g} onOpen=${() => open(g)} right=${html`<div class="row" style="gap:8px" onClick=${(e) => e.stopPropagation()}>${!g.paidCents && html`<${Btn} kind="ghost" size="sm" onClick=${() => forget(g)}>Remove<//>`}<${Btn} size="sm" icon="refresh" disabled=${busy === g.id} onClick=${() => use(g)}>${busy === g.id ? "Opening…" : "Use"}<//></div>`} />`)}
    </div>`}<//>`
    : html`<${Async} q=${all} skeleton=${html`<${GridSkeleton} />`}>${(list) => { const mine = list.filter((g) => g.mine); return mine.length ? html`<div class="mk-list" id="mk-made">
      ${mine.map((g) => html`<${TemplateRow} key=${g.id} g=${g} onOpen=${() => open(g)} right=${html`<span class="t-small muted mk-stat">${g.gets || 0} saved · ${g.recreates || 0} used</span>`} />`)}
    </div>` : html`<${EmptyState} icon="layers" title="You have not published a template" text="Publish a finished edit on Explore. Make it free or set a price." action=${html`<${Btn} onClick=${() => go("/explore?side=community")}>Go to Explore<//>`} />`; }}<//>`}
  </div>`;
}

/** /earnings: what a creator's templates earned, their balance and the $50 payout line. */
export function EarningsPage() {
  const { go } = useNav(); const q = useAsync(() => api.myEarnings(), []);
  return html`<div class="page">
    <div class="page-head"><div><h1 class="t-title">Earnings</h1><p class="muted">What your templates earn. You keep ${Math.round(MARKET_CREATOR_SHARE * 100)}% of every sale.</p></div></div>
    <${Async} q=${q} skeleton=${html`<${GridSkeleton} />`}>${(e) => {
      const min = e.payoutMinCents || MARKET_PAYOUT_MIN_CENTS; const pct = Math.min(100, Math.round(((e.balanceCents || 0) / min) * 100));
      return html`<div class="col" style="gap:16px">
        ${!e.paymentsOn && html`<div class="mk-note" id="mk-pay-off"><${Icon} name="clock" size="16" /><span>Paid templates open soon. You can set prices now; sales start the day checkout opens.</span></div>`}
        <div class="mk-cards">
          <div class="mk-card"><span class="t-small muted">Balance</span><b class="mk-big" id="mk-balance">${money(e.balanceCents)}</b>
            <div class="mk-bar" role="progressbar" aria-valuenow=${pct} aria-valuemin="0" aria-valuemax="100" aria-label="Toward your first payout"><i style=${{ width: pct + "%" }} /></div>
            <span class="t-small muted">${(e.balanceCents || 0) >= min ? "Goes to your bank on the next payout." : `${money(min - (e.balanceCents || 0))} more until it goes to your bank (payouts start at ${money(min)}).`}</span></div>
          <div class="mk-card"><span class="t-small muted">Earned so far</span><b class="mk-big">${money(e.earnedCents)}</b><span class="t-small muted">${e.sales || 0} ${e.sales === 1 ? "sale" : "sales"}</span></div>
          <div class="mk-card"><span class="t-small muted">Saved and used</span><b class="mk-big">${(e.gets || 0).toLocaleString()}</b><span class="t-small muted">${(e.uses || 0).toLocaleString()} edits made from your templates</span></div>
        </div>
        <h2 class="t-heading">Your templates</h2>
        ${e.templates?.length ? html`<div class="mk-table" role="table" aria-label="Your templates">
          <div class="mk-tr head" role="row"><span role="columnheader">Template</span><span role="columnheader">Price</span><span role="columnheader">You get</span><span role="columnheader">Sales</span><span role="columnheader">Earned</span></div>
          ${e.templates.map((t) => html`<div class="mk-tr" role="row" key=${t.id}><span role="cell" class="mk-name">${t.title}</span><span role="cell">${t.price}</span><span role="cell">${t.priceCents ? money(t.youGetCents) : "·"}</span><span role="cell">${t.sales}</span><span role="cell">${money(t.earnedCents)}</span></div>`)}
        </div>` : html`<${EmptyState} icon="layers" title="No templates yet" text="Publish an edit on Explore to start." action=${html`<${Btn} onClick=${() => go("/explore?side=community")}>Go to Explore<//>`} />`}
        <p class="t-small muted">Rendrr keeps 15% of each sale, and that covers every fee. Your share collects here and goes to your bank once it passes ${money(min)}.</p>
      </div>`; }}<//>
  </div>`;
}

