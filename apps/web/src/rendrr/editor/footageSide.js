// Design system 2.0, the editor's left panel (like Higgsfield's create panel): the edit's style reference on top (its
// picture, its name, Change), the Add footage drop box under it, then the footage and assets already in the edit
// (media.js MediaBin). Change opens the template picker over the player: Rendrr templates, community templates and
// your own, by the header's categories, with search. Picking one attaches it as the edit's reference for the AI
// (PATCH /projects/:id reference, as a new edit's reference is attached); nothing from it is applied to the edit.
import { html, Btn, Icon, Thumb, useEffect, useMemo, useRef, useState } from "../ui";
import { api } from "../api";
import { StyleVideo } from "../screens";

const CATS = () => api.CATEGORIES || [];
/** The header category a style type is filed under (Talking head, Ads...), else nothing. */
export const catLabel = (type) => (type ? (CATS().find((c) => c.types.includes(type)) || {}).label || "" : "");
const sub = (...parts) => parts.filter(Boolean).join(" · ");

/** A gallery video: a still that plays (muted) while the pointer is on it. No play button on top. */
function HoverVideo({ g, id }) {
  const ref = useRef(null);
  const src = g.poster ? g.video : g.video + "#t=0.1";
  const play = () => { const v = ref.current; if (v) { v.muted = true; v.play().catch(() => {}); } };
  const stop = () => { const v = ref.current; if (v) { v.pause(); try { v.currentTime = 0; } catch {} } };
  return html`<video ref=${ref} id=${id} class="ref-vid" src=${src} poster=${g.poster || undefined} muted loop playsinline preload=${g.poster ? "none" : "metadata"} onMouseEnter=${play} onMouseLeave=${stop} />`;
}

/** The picture of a reference or a template: a style's moving preview, a gallery video, or a library video's still. */
function Pic({ it, aspect, vidId }) {
  if (it.style) return html`<${StyleVideo} s=${it.style} ori=${it.style.ori?.includes(aspect) ? aspect : undefined} />`;
  if (it.gallery?.video) return html`<${HoverVideo} g=${it.gallery} id=${vidId} />`;
  if (it.gallery?.style) return html`<${StyleVideo} s=${it.gallery.style} ori=${it.gallery.ori} />`;
  if (it.video) return html`<${Thumb} src=${it.video.thumb} art=${it.video.art} />`;
  return html`<span class="ref-ph"><${Icon} name=${it.kind === "recipe" ? "globe" : "film"} size="24" /></span>`;
}

/** The edit's reference as one item (name, line under it, picture), from what the editor already loaded. */
function refItem(reference, { styles, gallery, library }) {
  if (!reference) return null;
  if (reference.kind === "style") { const s = (styles || []).find((x) => x.id === reference.id); return { kind: "style", id: reference.id, name: s?.name || reference.name, line: s ? sub(catLabel(s.type), s.mine ? "Your style" : "Rendrr") : "Style", style: s || null }; }
  if (reference.kind === "recipe") { const g = (gallery || []).find((x) => x.id === reference.id); return { kind: "recipe", id: reference.id, name: g?.title || reference.name, line: g ? sub(catLabel(g.style?.type), "by " + (g.mine ? "you" : g.author)) : "Community", gallery: g || null }; }
  const v = (library || []).find((x) => x.id === reference.id);
  return { kind: "video", id: reference.id, name: v?.name || reference.name, line: "Reference video", video: v || null };
}

/** The Reference card at the top of the left panel. */
export function ReferenceCard({ reference, styles, library, aspect, onChange, onBreakdown, breakdownOn }) {
  // A gallery video (Recreate): its published video is the picture.
  const [gallery, setGallery] = useState(null);
  useEffect(() => {
    let live = true;
    if (reference?.kind === "recipe") api.listGallery().then((l) => live && setGallery(Array.isArray(l) ? l : [])).catch(() => live && setGallery([]));
    return () => { live = false; };
  }, [reference?.kind, reference?.id]);
  const it = refItem(reference, { styles, gallery, library });
  // A new reference slides in.
  const [swap, setSwap] = useState(0); const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setSwap((n) => n + 1); }, [reference?.kind, reference?.id]);
  if (!it) return html`<div class="refc empty" id="ref-card">
    <span class="ref-ph"><${Icon} name="rReference" size="22" /></span>
    <b>No style reference</b><small>Your AI edits from your footage alone. Pick a template for it to match.</small>
    <${Btn} kind="white" size="xs" id="ref-change" icon="spark" onClick=${onChange}>Pick a reference<//>
  </div>`;
  const recipeNoVideo = it.kind === "recipe" && !it.gallery?.video;
  return html`<div class="refc" id="ref-card" data-ref=${it.kind + ":" + it.id}>
    <div key=${swap} class=${"ref-pic" + (swap ? " swap" : "")} id=${recipeNoVideo ? "reference-recipe" : undefined}><${Pic} it=${it} aspect=${aspect} vidId="reference-video" /></div>
    <div class="ov"><span class="k"><${Icon} name="spark" size="13" />Style reference</span>
      <div class="bt"><div class="grow"><b id="ref-name" title=${it.name}>${it.name}</b><small>${it.line}</small></div>${onBreakdown && html`<${Btn} kind=${breakdownOn ? "white" : "ghost"} size="xs" id="ref-breakdown" className="ref-bd" aria-pressed=${!!breakdownOn} title="The reference as a timeline: every cut, text, camera move and sound" onClick=${onBreakdown}>Breakdown<//>`}<${Btn} kind="white" size="xs" id="ref-change" onClick=${onChange}>Change<//></div></div>
  </div>`;
}

/** Add footage: a click opens the editor's add flow, dropped videos are added to the Library and to this edit's bin. */
export function AddFootageBox({ onOpen, onFiles, busy }) {
  const [over, setOver] = useState(false);
  const key = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };
  return html`<div class=${"addf" + (over ? " over" : "") + (busy ? " busy" : "")} id="bin-add-clips" role="button" tabindex="0" aria-label="Add footage" onClick=${onOpen} onKeyDown=${key}
    onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragEnter=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
    onDrop=${(e) => { e.preventDefault(); setOver(false); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) onFiles(fs); }}>
    <span class="bi">${busy ? html`<span class="spin" />` : html`<${Icon} name="plus" size="20" />`}</span>
    <b>${busy ? "Adding your footage…" : "Add footage"}</b><small>Drop videos here, or bring them in from Drive</small>
  </div>`;
}

/** The template picker over the player: Rendrr templates, community templates and yours, by category, with search. */
export function TemplatePicker({ current, styles, library, aspect, onPick, onClose }) {
  const [src, setSrc] = useState("rendrr"); const [cat, setCat] = useState(""); const [q, setQ] = useState("");
  const [gallery, setGallery] = useState(null); const [busy, setBusy] = useState(null);
  const qRef = useRef(null);
  useEffect(() => { let live = true; api.listGallery().then((l) => live && setGallery(Array.isArray(l) ? l : [])).catch(() => live && setGallery([])); setTimeout(() => qRef.current?.focus(), 60); return () => { live = false; }; }, []);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, []);
  const all = useMemo(() => {
    const st = styles || [];
    if (src === "rendrr") return st.filter((s) => !s.mine).map((s) => ({ kind: "style", id: s.id, name: s.name, line: sub(catLabel(s.type), "Rendrr"), type: s.type, words: s.vibe || "", style: s }));
    // Community: the videos their creators let others recreate (and your own).
    if (src === "community") return (gallery || []).filter((g) => g.allowRecreate || g.mine).map((g) => ({ kind: "recipe", id: g.id, name: g.title, line: sub(catLabel(g.style?.type), "by " + (g.mine ? "you" : g.author)), type: g.style?.type, words: g.author || "", gallery: g }));
    return [...st.filter((s) => s.mine).map((s) => ({ kind: "style", id: s.id, name: s.name, line: sub(catLabel(s.type), "Your style"), type: s.type, words: s.vibe || "", style: s })),
      ...(library || []).filter((v) => v.kind === "reference" && v.status !== "expired").map((v) => ({ kind: "video", id: v.id, name: v.name, line: "Reference video", type: null, words: "", video: v }))];
  }, [src, styles, gallery, library]);
  const types = cat ? (CATS().find((c) => c.slug === cat) || {}).types || [] : null;
  const words = q.trim().toLowerCase();
  const shown = all.filter((it) => (!types || types.includes(it.type)) && (!words || (it.name + " " + it.line + " " + it.words).toLowerCase().includes(words)));
  const pick = async (it) => { if (busy) return; setBusy(it.kind + ":" + it.id); try { await onPick(it); } finally { setBusy(null); } };
  const loading = src === "community" && gallery === null;
  const isOn = (it) => current && current.kind === it.kind && current.id === it.id;
  return html`<div class="tp" id="template-picker" role="dialog" aria-label="Change reference">
    <div class="tp-hd"><h3 class="t-title">Change reference</h3>
      <div class="seg sm tp-src" role="tablist" aria-label="Templates from">${[["rendrr", "Rendrr templates"], ["community", "Community"], ["yours", "Yours"]].map(([k, l]) => html`<button key=${k} role="tab" type="button" id=${"tp-src-" + k} aria-selected=${src === k} class=${src === k ? "on" : ""} onClick=${() => setSrc(k)}>${l}</button>`)}</div>
      <div class="grow" />
      <label class="tp-search"><${Icon} name="search" size="14" /><input ref=${qRef} id="tp-search" placeholder="Search styles" aria-label="Search styles" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
      ${current && html`<${Btn} kind="secondary" size="sm" id="tp-none" disabled=${!!busy} title="Take the reference off: your AI edits from your footage alone" onClick=${() => pick(null)}>Remove reference<//>`}
      <button class="tp-x" type="button" id="tp-close" aria-label="Close" onClick=${onClose}><${Icon} name="x" size="16" /></button></div>
    <div class="tp-cats" id="tp-cats" role="tablist" aria-label="Category">${[{ slug: "", label: "All styles" }, ...CATS()].map((c) => html`<button key=${c.slug} type="button" role="tab" data-cat=${c.slug} aria-selected=${cat === c.slug} class=${cat === c.slug ? "on" : ""} onClick=${() => setCat(c.slug)}>${c.label}</button>`)}</div>
    <div class="tp-grid" id="tp-grid">${loading ? Array.from({ length: 8 }).map((_, i) => html`<div key=${i} class="tpc skeleton" aria-busy="true" />`)
      : shown.length ? shown.map((it) => html`<button key=${it.kind + it.id} type="button" class=${"tpc" + (isOn(it) ? " on" : "")} data-pick=${it.kind + ":" + it.id} aria-pressed=${isOn(it)} disabled=${!!busy} title=${it.name} onClick=${() => pick(it)}>
          <div class="tpc-pic"><${Pic} it=${it} aspect=${aspect} /></div>
          <span class="use">${busy === it.kind + ":" + it.id ? "Setting…" : isOn(it) ? "In use" : "Use"}</span>
          <div class="ov"><b>${it.name}</b><small>${it.line}</small></div></button>`)
      : html`<div class="tp-empty"><span class="bi"><${Icon} name="search" size="20" /></span><b>${words ? "No styles match" : src === "yours" ? "Nothing of yours yet" : "Nothing here yet"}</b><small class="muted">${words ? "Try other words or another category." : src === "yours" ? "Styles you or your AI save, and reference videos you add, show here." : "Try another category."}</small></div>`}</div>
  </div>`;
}
