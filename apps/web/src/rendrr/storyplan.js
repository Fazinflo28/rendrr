/* ===================== /storyboard ===================== */
// The storyboard planner from the approved mock: plan a video shot by shot (frame, shot type, camera move, visual,
// script, on-screen text and length), against a target length, before anything is edited. Boards save as you type on
// this device. "From your AI" lists the storyboards Claude or ChatGPT made with Rendrr; those open in the editor.
import { useState, useEffect, useRef, html, Icon, Btn, Modal, useNav, useToast, useAsync, Async, EmptyState, GridSkeleton } from "./ui";
import { api } from "./api";

const FMT = {
  reel: { l: "Reel", r: "9:16", w: 9, h: 16, t: 30 },
  yt: { l: "YouTube", r: "16:9", w: 16, h: 9, t: 480 },
  sq: { l: "Square", r: "1:1", w: 1, h: 1, t: 30 },
  pt: { l: "Portrait", r: "4:5", w: 4, h: 5, t: 30 },
};
const SHOT = ["Wide", "Medium", "Close-up", "Extreme close-up", "Over the shoulder", "POV", "B-roll", "Screen record", "Text card"];
const MOVE = ["Static", "Push in", "Pull out", "Pan", "Tilt", "Handheld", "Whip pan", "Zoom"];
const TARGETS = [15, 30, 45, 60, 90, 180, 300, 480, 600, 900];
const LS = "rendrrSB2";
const DAY = 864e5;

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const mmss = (s) => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const ago = (t) => { const d = (Date.now() - t) / 1000; if (d < 60) return "Just now"; if (d < 3600) return Math.floor(d / 60) + "m ago"; if (d < 86400) return Math.floor(d / 3600) + "h ago"; const n = Math.floor(d / 86400); return n === 1 ? "Yesterday" : n + "d ago"; };
const shot = (o) => ({ id: uid(), type: "Medium", move: "Static", dur: 3, vis: "", vo: "", ost: "", img: "", ...o });
const total = (b) => b.shots.reduce((a, s) => a + (+s.dur || 0), 0);

const TPL = {
  blank: { l: "Blank", d: "3 empty shots", s: () => [shot(), shot(), shot()] },
  hook: { l: "Hook, body, CTA", d: "Short form structure", s: () => [shot({ type: "Close-up", move: "Push in", dur: 2, vis: "Pattern interrupt", vo: "Hook line", ost: "Hook text" }), shot({ dur: 5, vis: "Main point", vo: "The value" }), shot({ type: "B-roll", move: "Handheld", dur: 4, vis: "Proof or demo" }), shot({ dur: 3, vis: "Call to action", vo: "Follow for more", ost: "Follow" })] },
  yt: { l: "Intro, chapters, outro", d: "Long form structure", s: () => [shot({ type: "Wide", move: "Push in", dur: 15, vis: "Cold open", vo: "Hook" }), shot({ dur: 10, vis: "Intro and promise", ost: "Title" }), shot({ type: "Screen record", dur: 90, vis: "Chapter 1" }), shot({ type: "B-roll", dur: 90, vis: "Chapter 2" }), shot({ dur: 20, vis: "Outro and end screen", ost: "Subscribe" })] },
};

function load() {
  let boards = [];
  try { const d = JSON.parse(localStorage.getItem(LS) || "null"); if (d && Array.isArray(d.boards)) boards = d.boards; } catch { /* private storage */ }
  return boards.filter((b) => !(b.trash && b.trashedAt && Date.now() - b.trashedAt > 30 * DAY));
}

const script = (b) => { const f = FMT[b.fmt] || FMT.reel; return `${b.name} | ${f.l} ${f.r} | ${mmss(total(b))}\n\n` + b.shots.map((s, i) => `SHOT ${i + 1} (${s.dur}s) ${s.type}, ${s.move}${s.vis ? "\nVisual: " + s.vis : ""}${s.vo ? "\nVO: " + s.vo : ""}${s.ost ? "\nText: " + s.ost : ""}`).join("\n\n"); };

const Ar = ({ f, size = 14 }) => { const m = Math.max(f.w, f.h); return html`<i class="sb-ar" style=${{ width: Math.round((size * f.w) / m) + "px", height: Math.round((size * f.h) / m) + "px" }} />`; };

/* ---------- small menu ---------- */
function Menu({ items, label = "More", className = "" }) {
  const [open, setOpen] = useState(false); const ref = useRef();
  useEffect(() => { if (!open) return; const k = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; const esc = (e) => e.key === "Escape" && setOpen(false); window.addEventListener("mousedown", k); window.addEventListener("keydown", esc); return () => { window.removeEventListener("mousedown", k); window.removeEventListener("keydown", esc); }; }, [open]);
  return html`<div class=${"dd " + className} ref=${ref} onClick=${(e) => e.stopPropagation()}>
    <button type="button" class="sb-ib" aria-label=${label} title=${label} aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen((o) => !o)}><${Icon} name="more" size="16" /></button>
    ${open && html`<div class="menu dd-menu" role="menu">${items.filter(Boolean).map((it) => it === "-" ? html`<hr key=${Math.random()} />` : html`<button key=${it.label} class=${"item" + (it.danger ? " danger" : "")} role="menuitem" onClick=${() => { setOpen(false); it.onClick(); }}><${Icon} name=${it.icon || "chev"} />${it.label}</button>`)}</div>`}
  </div>`;
}

/* ---------- new board ---------- */
function NewBoard({ onClose, onMake }) {
  const [name, setName] = useState(""); const [fmt, setFmt] = useState("reel"); const [tpl, setTpl] = useState("hook");
  const pickFmt = (k) => { setFmt(k); if (k === "yt" && tpl === "hook") setTpl("yt"); else if (k !== "yt" && tpl === "yt") setTpl("hook"); };
  const go = () => onMake({ name: name.trim() || "Untitled storyboard", fmt, tpl });
  return html`<${Modal} title="New storyboard" sub="Plan your video shot by shot. It saves as you type." onClose=${onClose} footer=${html`<${Btn} kind="ghost" size="sm" onClick=${onClose}>Cancel<//><${Btn} size="sm" icon="plus" id="sb-create" onClick=${go}>Create storyboard<//>`}>
    <div class="sb-dlg">
      <label class="lbl" for="sb-nm">Name</label>
      <input class="input" id="sb-nm" placeholder="Morning routine reel" maxlength="80" value=${name} autoFocus onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && go()} />
      <span class="lbl">Format</span>
      <div class="sb-opts f4">${Object.entries(FMT).map(([k, f]) => html`<button key=${k} type="button" data-fmt=${k} class=${fmt === k ? "on" : ""} onClick=${() => pickFmt(k)}><${Ar} f=${f} size=${26} /><b>${f.l}</b><small>${f.r}</small></button>`)}</div>
      <span class="lbl">Start from</span>
      <div class="sb-opts f3">${Object.entries(TPL).map(([k, t]) => html`<button key=${k} type="button" data-tpl=${k} class=${tpl === k ? "on" : ""} onClick=${() => setTpl(k)}><b>${t.l}</b><small>${t.d}</small></button>`)}</div>
    </div>
  <//>`;
}

function Rename({ b, onClose, onSave }) {
  const [v, setV] = useState(b.name);
  return html`<${Modal} title="Rename" sub="Give this storyboard a clear name." onClose=${onClose} footer=${html`<${Btn} kind="ghost" size="sm" onClick=${onClose}>Cancel<//><${Btn} size="sm" onClick=${() => onSave(v.trim() || b.name)}>Save<//>`}>
    <input class="input" maxlength="80" value=${v} autoFocus onInput=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && onSave(v.trim() || b.name)} />
  <//>`;
}

function Confirm({ title, text, ok, onClose, onOk }) {
  return html`<${Modal} title=${title} sub=${text} onClose=${onClose} footer=${html`<${Btn} kind="ghost" size="sm" onClick=${onClose}>Cancel<//><${Btn} size="sm" className="sb-danger" onClick=${onOk}>${ok}<//>`} />`;
}

// A shot's frame: black until a sketch or photo is uploaded (the pictures come later).
function FramePick({ b, s, onClose, onPick }) {
  const f = FMT[b.fmt] || FMT.reel;
  const up = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => { const sc = Math.min(1, 520 / Math.max(im.width, im.height)); const cv = document.createElement("canvas"); cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc); cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); let d; try { d = cv.toDataURL("image/jpeg", 0.72); } catch { d = rd.result; } onPick(d); }; im.src = rd.result; };
    rd.readAsDataURL(file);
  };
  return html`<${Modal} title="Choose a frame" sub="Upload a sketch or photo for this shot." onClose=${onClose} footer=${html`${s.img && html`<${Btn} kind="ghost" size="sm" icon="trash" onClick=${() => onPick("")}>Remove picture<//>`}<${Btn} kind="ghost" size="sm" onClick=${onClose}>Close<//>`}>
    <label class="sb-up" style=${{ aspectRatio: f.w + "/" + f.h }}>${s.img ? html`<img src=${s.img} alt="" />` : html`<span><${Icon} name="upload" size="22" />Upload image</span>`}<input type="file" accept="image/*" hidden onChange=${up} /></label>
  <//>`;
}

/* ---------- one shot card ---------- */
function ShotCard({ s, i, f, n, set, onFrame, menu, drag }) {
  return html`<div class=${"sb-shot" + (drag.over === s.id ? " over" : "") + (drag.id === s.id ? " drag" : "")} draggable=${true} data-sid=${s.id}
    onDragStart=${(e) => { const ae = document.activeElement; if (ae && e.currentTarget.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { e.preventDefault(); return; } drag.start(s.id); try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); } catch { /* old browsers */ } }}
    onDragOver=${(e) => { if (!drag.id) return; e.preventDefault(); drag.hover(s.id); }}
    onDrop=${(e) => { e.preventDefault(); drag.drop(s.id); }} onDragEnd=${drag.end}>
    <div class="sb-sh"><span class="sb-grip" title="Drag to reorder"><${Icon} name="menu" size="15" /></span><span class="sb-no">${String(i + 1).padStart(2, "0")}</span>
      <label class="sb-dur"><input type="number" min="0.5" step="0.5" value=${s.dur} aria-label="Seconds" onInput=${(e) => set({ dur: Math.max(0, parseFloat(e.target.value) || 0) })} />s</label>
      <${Menu} label="Shot options" items=${[
        { label: "Duplicate shot", icon: "copy", onClick: () => menu("dup") },
        { label: "Add shot after", icon: "plus", onClick: () => menu("after") },
        i > 0 && { label: "Move earlier", icon: "back", onClick: () => menu("up") },
        i < n - 1 && { label: "Move later", icon: "chev", onClick: () => menu("down") },
        "-",
        { label: "Delete shot", icon: "trash", danger: true, onClick: () => menu("del") },
      ]} /></div>
    <button type="button" class="sp-frame" style=${{ aspectRatio: f.w + "/" + f.h }} onClick=${onFrame} aria-label="Change frame">${s.img ? html`<img src=${s.img} alt="" />` : null}${s.ost && html`<span class="ost">${s.ost}</span>`}<span class="ov"><${Icon} name="image" size="13" />Change frame</span></button>
    <div class="sb-row"><select class="sb-sel" aria-label="Shot type" value=${s.type} onChange=${(e) => set({ type: e.target.value })}>${SHOT.map((x) => html`<option key=${x}>${x}</option>`)}</select><select class="sb-sel" aria-label="Camera move" value=${s.move} onChange=${(e) => set({ move: e.target.value })}>${MOVE.map((x) => html`<option key=${x}>${x}</option>`)}</select></div>
    <label class="sb-p"><b>Visual</b><textarea placeholder="What we see" value=${s.vis} onInput=${(e) => set({ vis: e.target.value })} /></label>
    <label class="sb-p"><b>Script / VO</b><textarea placeholder="What is said" value=${s.vo} onInput=${(e) => set({ vo: e.target.value })} /></label>
    <input class="input sb-ost" placeholder="On-screen text" aria-label="On-screen text" value=${s.ost} onInput=${(e) => set({ ost: e.target.value })} />
  </div>`;
}

/* ---------- the length bar ---------- */
function LengthBar({ b, onTarget, onSeg }) {
  const t = total(b), max = Math.max(t, b.target) || 1; let acc = 0;
  const T = [...new Set([...TARGETS, b.target])].sort((x, y) => x - y);
  return html`<div class="sp-tl" id="sp-tl">
    <div class="sb-tlh"><span><b>${b.shots.length}</b> shots</span><span>Length <b>${mmss(t)}</b></span>
      <span class="r">Target<select class="sb-sel" id="sb-target" aria-label="Target length" value=${b.target} onChange=${(e) => onTarget(+e.target.value)}>${T.map((x) => html`<option key=${x} value=${x}>${mmss(x)}</option>`)}</select>
        <span class=${"sb-left " + (t > b.target ? "over" : "ok")}>${t > b.target ? mmss(t - b.target) + " over" : mmss(b.target - t) + " left"}</span></span></div>
    <div class="sb-bar2">${b.shots.map((s, i) => { const d = +s.dur || 0, o = acc + d > b.target; acc += d; return html`<button type="button" key=${s.id} class=${"sb-seg2" + (o ? " over" : "")} title=${`Shot ${i + 1} · ${d}s`} style=${{ width: (d / max) * 100 + "%" }} onClick=${() => onSeg(s.id)}>${d / max > 0.035 ? i + 1 : ""}</button>`; })}
      <span class="sb-tgt" style=${{ left: `calc(${(b.target / max) * 100}% - 1px)` }} /></div>
  </div>`;
}

/* ---------- one board ---------- */
function BoardEditor({ b, update, back, star, rename, dup, trash, saved }) {
  const toast = useToast(); const f = FMT[b.fmt] || FMT.reel; const [pick, setPick] = useState(null);
  const [dragId, setDragId] = useState(null); const [over, setOver] = useState(null); const box = useRef();
  const setShot = (id, p) => update((x) => ({ ...x, shots: x.shots.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const move = (from, to) => update((x) => { const a = [...x.shots]; a.splice(to, 0, a.splice(from, 1)[0]); return { ...x, shots: a }; });
  const shotMenu = (i, act) => update((x) => {
    const a = [...x.shots]; const s = a[i];
    if (act === "dup") a.splice(i + 1, 0, { ...s, id: uid() });
    if (act === "after") a.splice(i + 1, 0, shot());
    if (act === "up" && i > 0) a.splice(i - 1, 0, a.splice(i, 1)[0]);
    if (act === "down" && i < a.length - 1) a.splice(i + 1, 0, a.splice(i, 1)[0]);
    if (act === "del") a.splice(i, 1);
    return { ...x, shots: a };
  });
  const focusShot = (id) => { const el = box.current?.querySelector(`[data-sid="${id}"]`); if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); el.querySelector("textarea")?.focus({ preventScroll: true }); };
  const drag = {
    id: dragId, over,
    start: setDragId, hover: (id) => setOver(id !== dragId ? id : null),
    drop: (id) => { const fr = b.shots.findIndex((x) => x.id === dragId), to = b.shots.findIndex((x) => x.id === id); if (fr >= 0 && to >= 0 && fr !== to) move(fr, to); setDragId(null); setOver(null); },
    end: () => { setDragId(null); setOver(null); },
  };
  const copy = async (then) => {
    try { await navigator.clipboard.writeText(script(b)); } catch { const ta = document.createElement("textarea"); ta.value = script(b); ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch { /* nothing more to try */ } ta.remove(); }
    toast(then || "Script copied. Paste it into Claude or your notes.", { icon: "check", tone: "brand" });
  };
  const add = () => { const s = shot(); update((x) => ({ ...x, shots: [...x.shots, s] })); setTimeout(() => focusShot(s.id), 60); };
  return html`<div class="sb-ed" ref=${box}>
    <div class="ax-cr"><button type="button" class="link" onClick=${back}>Storyboards</button><${Icon} name="chev" size="13" /><b>${b.name || "Untitled"}</b></div>
    <div class="sb-eh">
      <button type="button" class="sb-ib" aria-label="Back" onClick=${back}><${Icon} name="back" size="16" /></button>
      <input class="sb-name" id="sb-title" value=${b.name} placeholder="Untitled storyboard" aria-label="Storyboard name" onInput=${(e) => update((x) => ({ ...x, name: e.target.value }))} />
      <span class="sb-saved" aria-live="polite">${saved ? "Saved" : ""}</span>
      <div class="sb-seg" role="tablist" aria-label="Format">${Object.entries(FMT).map(([k, x]) => html`<button key=${k} type="button" role="tab" aria-selected=${k === b.fmt} data-fmt=${k} class=${k === b.fmt ? "on" : ""} title=${x.l} onClick=${() => update((y) => ({ ...y, fmt: k }))}><${Ar} f=${x} />${x.r}</button>`)}</div>
      <button type="button" class=${"sb-ib" + (b.star ? " starred" : "")} aria-label=${b.star ? "Remove star" : "Star"} aria-pressed=${!!b.star} onClick=${star}><${Icon} name="star" size="16" /></button>
      <${Btn} kind="ghost" size="sm" icon="copy" id="sb-copy" onClick=${() => copy()}>Copy script<//>
      <${Btn} size="sm" icon="spark" id="sb-edit" onClick=${() => copy("Script copied. Paste it into Claude or ChatGPT with Rendrr connected and it edits your video to this storyboard.")}>Edit with Rendrr<//>
      <${Menu} label="More" items=${[{ label: "Rename", icon: "type", onClick: rename }, { label: "Duplicate", icon: "copy", onClick: dup }, "-", { label: "Move to Trash", icon: "trash", danger: true, onClick: trash }]} />
    </div>
    <${LengthBar} b=${b} onTarget=${(t) => update((x) => ({ ...x, target: t }))} onSeg=${focusShot} />
    <div class=${"sb-shots " + (f.w > f.h ? "h" : "v")}>
      ${b.shots.map((s, i) => html`<${ShotCard} key=${s.id} s=${s} i=${i} n=${b.shots.length} f=${f} drag=${drag} set=${(p) => setShot(s.id, p)} onFrame=${() => setPick(s.id)} menu=${(act) => shotMenu(i, act)} />`)}
      <button class="sb-add" type="button" id="sb-add" onClick=${add}><span><${Icon} name="plus" size="18" /></span>Add shot</button>
    </div>
    ${pick && b.shots.find((s) => s.id === pick) && html`<${FramePick} b=${b} s=${b.shots.find((s) => s.id === pick)} onClose=${() => setPick(null)} onPick=${(img) => { setShot(pick, { img }); setPick(null); }} />`}
  </div>`;
}

/* ---------- storyboards Claude or ChatGPT made ---------- */
function AiBoards() {
  const { go } = useNav();
  const q = useAsync(async () => {
    const edits = [...(await api.listProjects())].sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 16);
    const lists = await Promise.all(edits.map((e) => api.listStoryboards(e.id).catch(() => [])));
    return lists.flat().filter((b) => b && b.board);
  }, []);
  const open = (b) => go("/editor/" + b.project.id + "?storyboard=" + b.renderId);
  return html`<${Async} q=${q} skeleton=${html`<${GridSkeleton} n=${6} />`} whenEmpty=${html`<${EmptyState} icon="layers" title="No storyboards from your AI yet" text="Ask Claude or ChatGPT with Rendrr to plan a video. Its storyboards show up here." action=${html`<${Btn} icon="link" onClick=${() => go("/connect")}>Connect Rendrr MCP<//>`} />`}>${(list) => html`<div class="pjx-g">${list.map((b) => { const h = (b.width || 9) >= (b.height || 16); return html`<div key=${b.renderId} class="pjc" role="button" tabindex="0" data-board=${b.renderId} onClick=${() => open(b)} onKeyDown=${(e) => e.key === "Enter" && open(b)}>
      <div class="pjc-th"><div class=${"sb-strip" + (h ? " h" : "")}>${[0, 1, 2, 3].slice(0, h ? 4 : 3).map((i) => { const it = b.items[i]; return html`<i key=${i}>${it?.still ? html`<img src=${it.still} alt="" loading="lazy" decoding="async" />` : null}</i>`; })}</div>
        <span class="sb-fmt">${b.board.status === "approved" ? "Approved" : b.status === "done" ? "In review" : "Drawing " + (b.percent || 0) + "%"}</span><span class="pjc-n">${b.board.title || b.project.name}</span></div>
      <div class="pjc-f">${b.items.length} ${b.items.length === 1 ? "panel" : "panels"} · ${b.project.name}<small>v${b.version}</small></div></div>`; })}</div>`}<//>`;
}

/* ---------- the page ---------- */
const NAMES = { mine: "My storyboards", star: "Starred", ai: "From your AI", trash: "Trash" };
const EMPTY = { mine: ["layers", "No storyboards yet", "Plan a video shot by shot. Start one here, or ask Claude or ChatGPT with Rendrr to plan it."], star: ["star", "Nothing starred", "Star a storyboard to keep it here."], trash: ["trash", "Trash is empty", "Deleted storyboards stay here for 30 days."] };

export function StoryboardsPage() {
  const toast = useToast();
  const [boards, setBoards] = useState(load);
  const [view, setView] = useState("mine"); const [q, setQ] = useState(""); const [sort, setSort] = useState("ed");
  const [open, setOpen] = useState(null); const [dlg, setDlg] = useState(null); const [saved, setSaved] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify({ boards })); setSaved(true); setTimeout(() => setSaved(false), 1500); } catch { toast("This device is out of room for storyboards. Remove a few pictures.", { icon: "alert" }); } }, 250);
    return () => clearTimeout(t);
  }, [boards]);
  const put = (id, fn) => setBoards((all) => all.map((b) => (b.id === id ? { ...fn(b), ed: Date.now() } : b)));
  const byId = (id) => boards.find((b) => b.id === id);
  const make = ({ name, fmt, tpl }) => { const shots = TPL[tpl].s(); const b = { id: uid(), name, fmt, star: false, trash: false, ed: Date.now(), target: Math.max(FMT[fmt].t, Math.ceil(shots.reduce((a, s) => a + s.dur, 0) / 15) * 15), shots }; setBoards((all) => [b, ...all]); setDlg(null); setView("mine"); setOpen(b.id); toast("Storyboard created", { icon: "check", tone: "brand" }); };
  const dup = (b) => { const c = { ...JSON.parse(JSON.stringify(b)), id: uid(), name: b.name + " copy", star: false, ed: Date.now() }; c.shots.forEach((s) => { s.id = uid(); }); setBoards((all) => [c, ...all]); toast("Duplicated", { icon: "copy" }); };
  const toTrash = (b) => { put(b.id, (x) => ({ ...x, trash: true, trashedAt: Date.now() })); if (open === b.id) setOpen(null); toast("Moved to Trash. You can restore it for 30 days.", { icon: "trash", action: { label: "Undo", onClick: () => put(b.id, (x) => ({ ...x, trash: false, trashedAt: undefined })) } }); };
  const restore = (b) => { put(b.id, (x) => ({ ...x, trash: false, trashedAt: undefined })); toast("Restored", { icon: "undo" }); };
  const kill = (b) => setDlg({ k: "confirm", title: "Delete forever?", text: `"${b.name || "Untitled"}" will be gone for good. This cannot be undone.`, ok: "Delete forever", onOk: () => { setBoards((all) => all.filter((x) => x.id !== b.id)); setDlg(null); } });
  const emptyTrash = () => setDlg({ k: "confirm", title: "Empty trash?", text: "Every storyboard in Trash will be deleted for good.", ok: "Empty trash", onOk: () => { setBoards((all) => all.filter((x) => !x.trash)); setDlg(null); } });
  const star = (b) => put(b.id, (x) => ({ ...x, star: !x.star }));

  const live = boards.filter((b) => !b.trash);
  const count = { mine: live.length, star: live.filter((b) => b.star).length, trash: boards.length - live.length };
  let list = boards.filter((b) => (view === "trash" ? b.trash : !b.trash && (view !== "star" || b.star)));
  if (q) { const k = q.toLowerCase(); list = list.filter((b) => b.name.toLowerCase().includes(k) || b.shots.some((s) => (s.vo + " " + s.vis + " " + s.ost).toLowerCase().includes(k))); }
  list.sort(sort === "name" ? (a, b) => a.name.localeCompare(b.name) : sort === "len" ? (a, b) => total(b) - total(a) : (a, b) => (b.trash ? b.trashedAt : b.ed) - (a.trash ? a.trashedAt : a.ed));
  const ob = open && byId(open);

  const side = html`<aside class="ax-side">
    <${Btn} size="sm" icon="plus" id="sb-new" onClick=${() => setDlg({ k: "new" })}>New storyboard<//>
    ${[["mine", "layers"], ["star", "star"], ["ai", "spark"], ["trash", "trash"]].map(([v, i]) => html`<button key=${v} type="button" class=${"ax-si" + (!ob && view === v ? " on" : "")} data-sb=${v} onClick=${() => { setView(v); setOpen(null); }}><span class="tile-ic"><${Icon} name=${i} size="16" /></span>${NAMES[v]}<span class="n">${count[v] || ""}</span></button>`)}
    <div class="sb-foot"><i />Autosaved on this device</div></aside>`;

  let mainEl;
  if (ob && !ob.trash) mainEl = html`<${BoardEditor} b=${ob} saved=${saved} update=${(fn) => put(ob.id, fn)} back=${() => setOpen(null)} star=${() => star(ob)} rename=${() => setDlg({ k: "rename", b: ob })} dup=${() => dup(ob)} trash=${() => toTrash(ob)} />`;
  else if (view === "ai") mainEl = html`<div class="ax-cr"><span>Storyboards</span><${Icon} name="chev" size="13" /><b>From your AI</b></div><${AiBoards} />`;
  else {
    const em = q ? ["search", "No matches", "Try another search."] : EMPTY[view];
    mainEl = html`<div class="ax-cr"><span>Storyboards</span><${Icon} name="chev" size="13" /><b>${NAMES[view]}</b><span class="c">${list.length}</span></div>
      <div class="sb-bar"><label class="sb-search"><${Icon} name="search" size="16" /><input id="sb-q" placeholder="Search storyboards and scripts" aria-label="Search storyboards" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
        <span class="sp" /><select class="sb-sel" id="sb-sort" aria-label="Sort" value=${sort} onChange=${(e) => setSort(e.target.value)}><option value="ed">Last edited</option><option value="name">Name</option><option value="len">Longest</option></select>
        ${view === "trash" && list.length ? html`<${Btn} kind="ghost" size="sm" icon="trash" onClick=${emptyTrash}>Empty trash<//>` : null}</div>
      ${view === "trash" && html`<div class="sp-note"><${Icon} name="alert" size="15" />Storyboards in Trash are deleted for good after 30 days.</div>`}
      ${!list.length ? html`<${EmptyState} icon=${em[0]} title=${em[1]} text=${em[2]} action=${view === "mine" && !q ? html`<${Btn} icon="plus" onClick=${() => setDlg({ k: "new" })}>New storyboard<//>` : null} />`
        : html`<div class="pjx-g">${list.map((b) => { const f = FMT[b.fmt] || FMT.reel, h = f.w >= f.h; const openIt = () => (b.trash ? null : setOpen(b.id));
          return html`<div key=${b.id} class="pjc" data-id=${b.id} role="button" tabindex="0" onClick=${openIt} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && openIt()}>
            <div class="pjc-th"><div class=${"sb-strip" + (h ? " h" : "")}>${[0, 1, 2, 3].slice(0, h ? 4 : 3).map((i) => { const s = b.shots[i]; return html`<i key=${i} class=${s ? "" : "ph"}>${s?.img ? html`<img src=${s.img} alt="" />` : null}</i>`; })}</div>
              <span class="sb-fmt"><${Ar} f=${f} size=${12} />${f.r}</span>
              ${!b.trash && html`<button type="button" class=${"sb-fav" + (b.star ? " on" : "")} aria-label=${b.star ? "Remove star" : "Star"} onClick=${(e) => { e.stopPropagation(); star(b); }}><${Icon} name="star" size="15" /></button>`}
              <span class="pjc-n">${b.name || "Untitled"}</span></div>
            <div class="pjc-f">${b.shots.length} shot${b.shots.length === 1 ? "" : "s"} · ${mmss(total(b))}<small>${b.trash ? "Deleted " + ago(b.trashedAt || b.ed).toLowerCase() : ago(b.ed)}</small>
              <${Menu} className="pjc-more" items=${b.trash
                ? [{ label: "Restore", icon: "undo", onClick: () => restore(b) }, "-", { label: "Delete forever", icon: "trash", danger: true, onClick: () => kill(b) }]
                : [{ label: "Open", icon: "edit", onClick: () => setOpen(b.id) }, { label: "Rename", icon: "type", onClick: () => setDlg({ k: "rename", b }) }, { label: "Duplicate", icon: "copy", onClick: () => dup(b) }, { label: b.star ? "Remove star" : "Star", icon: "star", onClick: () => star(b) }, "-", { label: "Move to Trash", icon: "trash", danger: true, onClick: () => toTrash(b) }]} /></div></div>`; })}</div>`}`;
  }

  return html`<div class="page wide sbx-page" id="storyboard-page"><div class="ax sbx">${side}<div class="ax-main">${mainEl}</div></div>
    ${dlg?.k === "new" && html`<${NewBoard} onClose=${() => setDlg(null)} onMake=${make} />`}
    ${dlg?.k === "rename" && html`<${Rename} b=${dlg.b} onClose=${() => setDlg(null)} onSave=${(name) => { put(dlg.b.id, (x) => ({ ...x, name })); setDlg(null); }} />`}
    ${dlg?.k === "confirm" && html`<${Confirm} ...${dlg} onClose=${() => setDlg(null)} />`}
  </div>`;
}
