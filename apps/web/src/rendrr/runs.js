// Exports running: every render still waiting or running for this account, wherever it was started (here, by the
// user's AI, on another computer) and wherever it is made (Rendrr's cloud or a computer's Rendrr app), each with Stop,
// and Stop all. A small card at the bottom right (the first render; open it for all of them); hidden when nothing runs. A render this window already shows in its
// own card (the editor's RenderPop) is left out, so it is never listed twice.
import { html, Btn, Icon, useState, useEffect, useRef, useToast } from "./ui";
import { api } from "./api";

/** Render ids the editor's own card shows right now (it has its own Stop export). */
const shown = new Set();
export function showingRender(id) { if (!id) return () => {}; shown.add(id); window.dispatchEvent(new Event("rendrr:runs")); return () => { shown.delete(id); window.dispatchEvent(new Event("rendrr:runs")); }; }

const whereOf = (r) => (r.on === "mac" ? `on ${r.device || (r.platform === "windows" ? "your PC" : "your Mac")}` : "on Rendrr's cloud");
const kindOf = (r) => (r.kind === "final" ? "Final export" : r.kind === "preview" ? "Preview" : "Samples");
const pctOf = (r) => (r.status === "queued" ? 0 : Math.max(0, Math.min(100, Math.round(r.percent || 0))));

/** One render: its video, what it is (Final export, Preview), a bar, how far, and Stop. */
const Row = ({ r, busy, onStop }) => html`<li class="runs-i" data-run=${r.id}>
  <div class="runs-t">
    <div class="runs-n"><b title=${r.name}>${r.name}</b><span class=${"runs-k k-" + r.kind}>${kindOf(r)} v${r.version}</span></div>
    <div class="rpop-bar runs-bar"><i style=${{ width: pctOf(r) + "%" }} /></div>
    <small>${r.status === "queued" ? "Waiting its turn" : r.stepName || "Rendering"} · ${whereOf(r)}${r.by === "user" ? "" : " · by your AI"}</small>
  </div>
  <span class="runs-pct">${r.status === "queued" ? "–" : `${pctOf(r)}%`}</span>
  <button type="button" class="runs-stop" aria-label=${`Stop ${kindOf(r)} of ${r.name}`} title="Stop" disabled=${busy} onClick=${onStop}>${busy ? html`<i class="runs-spin" />` : html`<i class="runs-sq" />`}</button>
</li>`;

export function RunningRenders({ user }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState({}); // id (or "all") -> true while its stop is sent
  const [, redraw] = useState(0);
  const toast = useToast();
  const seen = useRef(new Map()); // id -> the render as last listed, to say how it ended once it is gone
  const stoppedHere = useRef(new Set());
  const load = () => api.activeRenders().then((x) => {
    const now = x || [];
    const ids = new Set(now.map((r) => r.id));
    for (const [id, r] of seen.current) {
      if (ids.has(id) || shown.has(id)) continue;
      seen.current.delete(id);
      if (stoppedHere.current.delete(id)) continue;
      // Gone from the list: done or failed. Say which, naming the video and what it was.
      api.renderStatus(id).then((st) => {
        if (st?.status === "done") toast(`${kindOf(r)} ready: ${r.name}`, { icon: "check", tone: "brand", ms: 5000 });
        else if (st?.status === "failed") toast(`${kindOf(r)} failed: ${r.name}${st.error ? `. ${st.error}` : ""}`, { icon: "alert", ms: 7000 });
      }).catch(() => {});
    }
    for (const r of now) seen.current.set(r.id, r);
    setList(now);
  }).catch(() => {});
  useEffect(() => {
    if (!user) { setList([]); seen.current.clear(); return; }
    let on = true;
    const tick = () => { if (on && document.visibilityState === "visible") load(); };
    tick();
    const t = setInterval(tick, 3000);
    const vis = () => tick();
    const again = () => redraw((n) => n + 1);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("rendrr:runs", again);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("rendrr:runs", again); };
  }, [user?.id]);
  const items = list.filter((r) => !shown.has(r.id));
  useEffect(() => { if (items.length < 2) setOpen(false); }, [items.length]);
  if (!user || !items.length) return null;
  const stop = async (r) => {
    setBusy((b) => ({ ...b, [r.id]: true }));
    stoppedHere.current.add(r.id);
    try { await api.stopRender(r.id); setList((l) => l.filter((x) => x.id !== r.id)); toast(`${kindOf(r)} stopped: ${r.name}`, { icon: "x" }); }
    catch (e) { stoppedHere.current.delete(r.id); toast(e.message, { icon: "alert" }); }
    setBusy((b) => { const n = { ...b }; delete n[r.id]; return n; });
    load();
  };
  const stopAll = async () => {
    setBusy((b) => ({ ...b, all: true }));
    for (const r of items) stoppedHere.current.add(r.id);
    try { const { stopped } = await api.stopAllRenders(); setList([]); toast(`Stopped ${stopped} ${stopped === 1 ? "render" : "renders"}`, { icon: "x" }); }
    catch (e) { toast(e.message, { icon: "alert" }); }
    setBusy((b) => { const n = { ...b }; delete n.all; return n; });
    load();
  };
  const n = items.length;
  const finals = items.filter((r) => r.kind === "final").length;
  const label = n === 1 ? `${kindOf(items[0])} running` : `${n} running${finals && finals < n ? ` · ${finals} ${finals === 1 ? "export" : "exports"}, ${n - finals} ${n - finals === 1 ? "preview" : "previews"}` : finals ? " · exports" : " · previews"}`;
  const avg = Math.round(items.reduce((s, r) => s + pctOf(r), 0) / n);
  const shownRows = open ? items : items.slice(0, 1);
  return html`<div class=${"runs" + (open ? " open" : "")} id="runs" role="region" aria-label="Renders running">
    <button type="button" class="runs-h" id="runs-show" aria-expanded=${open} disabled=${n < 2} onClick=${() => setOpen((o) => !o)}>
      <i class="rpop-dot" /><b>${label}</b>${n > 1 && html`<span class="runs-avg">${avg}%</span>`}${n > 1 && html`<span class="runs-chev"><${Icon} name="chev" size="14" /></span>`}
    </button>
    <ul class="runs-l">${shownRows.map((r) => html`<${Row} key=${r.id} r=${r} busy=${!!busy[r.id] || !!busy.all} onStop=${() => stop(r)} />`)}</ul>
    ${open && n > 1 && html`<div class="runs-f"><${Btn} kind="secondary" size="sm" id="runs-stop-all" disabled=${!!busy.all} onClick=${stopAll}>${busy.all ? "Stopping…" : `Stop all ${n}`}<//></div>`}
    ${!open && n > 1 && html`<button type="button" class="runs-more" onClick=${() => setOpen(true)}>+${n - 1} more</button>`}
  </div>`;
}
