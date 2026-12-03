// Exports running: every render still waiting or running for this account, wherever it was started (here, by the
// user's AI, on another computer) and wherever it is made (Rendrr's cloud or a computer's Rendrr app), each with Stop,
// and Stop all. A small pill at the bottom left; hidden when nothing runs. A render this window already shows in its
// own card (the editor's RenderPop) is left out, so it is never listed twice.
import { html, Btn, Icon, useState, useEffect, useToast } from "./ui";
import { api } from "./api";

/** Render ids the editor's own card shows right now (it has its own Stop export). */
const shown = new Set();
export function showingRender(id) { if (!id) return () => {}; shown.add(id); window.dispatchEvent(new Event("rendrr:runs")); return () => { shown.delete(id); window.dispatchEvent(new Event("rendrr:runs")); }; }

const whereOf = (r) => (r.on === "mac" ? `on ${r.device || (r.platform === "windows" ? "your PC" : "your Mac")}` : "on Rendrr's cloud");
const kindOf = (r) => (r.kind === "final" ? "Final" : r.kind === "preview" ? "Preview" : "Samples");

export function RunningRenders({ user }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState({}); // id (or "all") -> true while its stop is sent
  const [, redraw] = useState(0);
  const toast = useToast();
  const load = () => api.activeRenders().then((x) => setList(x || [])).catch(() => {});
  useEffect(() => {
    if (!user) { setList([]); return; }
    let on = true;
    const tick = () => { if (on && document.visibilityState === "visible") load(); };
    tick();
    const t = setInterval(tick, 5000);
    const vis = () => tick();
    const again = () => redraw((n) => n + 1);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("rendrr:runs", again);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("rendrr:runs", again); };
  }, [user?.id]);
  const items = list.filter((r) => !shown.has(r.id));
  useEffect(() => { if (!items.length) setOpen(false); }, [items.length]);
  if (!user || !items.length) return null;
  const stop = async (r) => {
    setBusy((b) => ({ ...b, [r.id]: true }));
    try { await api.stopRender(r.id); setList((l) => l.filter((x) => x.id !== r.id)); toast(`Stopped "${r.name}"`, { icon: "x" }); }
    catch (e) { toast(e.message, { icon: "alert" }); }
    setBusy((b) => { const n = { ...b }; delete n[r.id]; return n; });
    load();
  };
  const stopAll = async () => {
    setBusy((b) => ({ ...b, all: true }));
    try { const { stopped } = await api.stopAllRenders(); setList([]); toast(`Stopped ${stopped} ${stopped === 1 ? "export" : "exports"}`, { icon: "x" }); }
    catch (e) { toast(e.message, { icon: "alert" }); }
    setBusy((b) => { const n = { ...b }; delete n.all; return n; });
    load();
  };
  const n = items.length;
  const label = `${n} ${n === 1 ? "export" : "exports"} running`;
  if (!open) return html`<button class="runs-mini" type="button" id="runs-show" aria-label=${`${label}. Show them`} onClick=${() => setOpen(true)}><i class="rpop-dot" />${label}</button>`;
  return html`<div class="runs" id="runs" role="dialog" aria-label="Exports running">
    <div class="runs-h"><b>${label}</b><button class="rpop-x" type="button" aria-label="Hide (they keep going)" title="Hide (they keep going)" onClick=${() => setOpen(false)}><${Icon} name="x" size="14" /></button></div>
    <ul class="runs-l">${items.map((r) => html`<li key=${r.id} class="runs-i">
      <div class="runs-t"><b title=${r.name}>${r.name}</b><small>${kindOf(r)} v${r.version} · ${r.status === "queued" ? "waiting its turn" : r.stepName || "running"} · ${whereOf(r)}${r.by === "user" ? "" : " · by your AI"}</small>
        <div class="rpop-bar runs-bar"><i style=${{ width: (r.status === "queued" ? 0 : r.percent) + "%" }} /></div></div>
      <span class="runs-pct">${r.status === "queued" ? "–" : `${r.percent}%`}</span>
      <${Btn} kind="secondary" size="xs" className="runs-stop" disabled=${!!busy[r.id] || !!busy.all} onClick=${() => stop(r)}>${busy[r.id] ? "Stopping…" : "Stop"}<//>
    </li>`)}</ul>
    ${n > 1 && html`<div class="runs-f"><${Btn} kind="secondary" size="sm" id="runs-stop-all" disabled=${!!busy.all} onClick=${stopAll}>${busy.all ? "Stopping…" : "Stop all"}<//></div>`}
  </div>`;
}
