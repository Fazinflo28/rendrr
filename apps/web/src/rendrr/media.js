// The editor's left column, like Premiere's Source monitor over its Project panel: the reference the user (or their
// AI) attached for the AI to copy, playable on top; under it the project bin, the footage this edit uses or keeps to
// use (add_media), with the library one click away. A bin video plays in the monitor (Source) and goes into the edit
// at the playhead or at the end.
import { useState, useEffect, useMemo, useRef, html, Btn, Icon, fmtTime, useAsync, Thumb } from "./ui";
import { api } from "./api";

const byName = (a, b) => a.name.localeCompare(b.name);

/** The monitor: the reference (a reference video or a gallery video plays here; a style is named) or, when one is
 *  picked in the bin, that video (Source), with Insert and Append. The reference is picked with Change on the editor's
 *  Reference card (editor/footageSide.js); the monitor shows here for a reference video (its Breakdown) or a bin video. */
export function SourceMonitor({ projectId, reference, source, onCloseSource, onCloseRef, startTab = "ref", onInsert, onAppend }) {
  const showing = source ? { id: source.id, name: source.name } : reference?.kind === "video" ? { id: reference.id, name: reference.name } : null;
  // Breakdown (recreate, as reanimate does): the reference video's timeline spec, a row per thing that happens; a row
  // jumps the player there; Check my edit holds the edit (and its preview's frames) against it.
  const [tab, setTab] = useState(startTab);
  useEffect(() => { setTab(startTab); }, [startTab]);
  const canBreak = !source && reference?.kind === "video" && !!projectId;
  const vid = useRef(null);
  useEffect(() => { if (!canBreak) setTab("ref"); }, [canBreak]);
  const [url, setUrl] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => {
    let live = true; setUrl(null); setErr(null);
    if (showing) api.getVideo(showing.id).then((v) => { if (live) { setUrl(v.proxyUrl || null); if (!v.proxyUrl) setErr(v.status === "expired" ? "Its preview copy expired." : "Its preview copy is not ready yet."); } }).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [showing?.id]);
  // A gallery video (Recreate): its published video plays here.
  const recipe = !source && reference?.kind === "recipe" ? reference : null;
  const [gal, setGal] = useState(null);
  useEffect(() => {
    let live = true; setGal(null);
    if (recipe) api.listGallery().then((list) => { if (live) setGal((Array.isArray(list) ? list : []).find((g) => g.id === recipe.id) || false); }).catch(() => live && setGal(false));
    return () => { live = false; };
  }, [recipe?.id]);
  return html`<section class="mon" id="source-monitor" aria-label=${source ? "Source monitor" : "Reference monitor"}>
    <header class="mon-head"><div class="mon-tabs" role="tablist">
        <button role="tab" aria-selected=${!source && tab === "ref"} class=${!source && tab === "ref" ? "on" : ""} onClick=${() => { if (source) onCloseSource(); setTab("ref"); }}>Reference</button>
        ${canBreak && html`<button role="tab" id="breakdown-tab" aria-selected=${tab === "breakdown"} class=${tab === "breakdown" ? "on" : ""} title="The reference as a timeline: every cut, text, camera move and sound, to recreate and check against" onClick=${() => setTab("breakdown")}>Breakdown</button>`}
        ${source && html`<button role="tab" aria-selected="true" class="on" title=${source.name}>Source: ${source.name}</button>`}</div>
      ${!source && onCloseRef && html`<button class="tool icon" id="ref-monitor-close" aria-label="Hide the breakdown" title="Hide" onClick=${onCloseRef}><${Icon} name="x" size="14" /></button>`}
      ${source && html`<button class="tool icon" aria-label="Back to the reference" title="Back to the reference" onClick=${onCloseSource}><${Icon} name="x" size="14" /></button>`}</header>
    <div class="mon-screen">${showing
      ? url ? html`<video key=${url} ref=${vid} src=${url} controls playsInline preload="metadata" id=${source ? "source-video" : "reference-video"} />` : html`<div class="mon-empty"><span class="t-small muted">${err || "Loading…"}</span></div>`
      : recipe ? (gal?.video ? html`<video key=${gal.video} src=${gal.video} poster=${gal.poster || undefined} controls playsInline preload="metadata" id="reference-video" />`
        : gal === null ? html`<div class="mon-empty"><span class="t-small muted">Loading…</span></div>`
        : html`<div class="mon-empty" id="reference-recipe"><${Icon} name="globe" size="22" /><b class="t-label">${recipe.name}</b></div>`)
      : reference?.kind === "style" ? html`<div class="mon-empty"><${Icon} name="styles" size="22" /><b class="t-label">Style: ${reference.name}</b></div>`
      : html`<div class="mon-empty" title="A video your AI copies the style of. It is never applied to the edit."><${Icon} name="film" size="22" /><span class="t-small muted">No reference</span></div>`}</div>
    ${source && html`<div class="mon-foot row" style="gap:6px"><${Btn} size="xs" icon="plus" id="source-insert" onClick=${() => onInsert(source)}>Insert at playhead<//><${Btn} kind="quiet" size="xs" id="source-append" onClick=${() => onAppend(source)}>Add at the end<//></div>`}
    ${canBreak && tab === "breakdown" && html`<${Breakdown} projectId=${projectId} onSeek=${(t) => { const v = vid.current; if (v) { v.pause(); v.currentTime = t; } }} />`}
  </section>`;
}

const COPY_WORD = { zooms: "zooms", camera: "camera moves", framing: "framing", transitions: "transitions", captions: "captions", fonts: "fonts", colors: "colours", music: "music", sfx: "sound effects", pacing: "cut timing" };
const copyWord = (k) => COPY_WORD[k] || k;
const KIND_WORD = { cut: "Cut", text: "Text", zoom: "Camera", hit: "Sound", caption: "Caption", picture: "Shot", element: "Element" };
/** The reference's spec, measured on request (analyze_reference), and the edit checked against it (compare_to_reference). */
function Breakdown({ projectId, onSeek }) {
  const [b, setB] = useState(null); const [err, setErr] = useState(null);
  const [check, setCheck] = useState(null); const [checking, setChecking] = useState(false); const [big, setBig] = useState(null);
  const load = () => api.getBreakdown(projectId).then((x) => { setB(x); setErr(null); }).catch((e) => setErr(e.message));
  useEffect(() => { setB(null); setCheck(null); load(); }, [projectId]);
  // While it is measured, a look every 3 s.
  useEffect(() => { if (b?.status !== "measuring") return; const t = setTimeout(load, 3000); return () => clearTimeout(t); }, [b]);
  const start = async (again) => { setErr(null); try { setB(await api.startBreakdown(projectId, again)); } catch (e) { setErr(e.message); } };
  const runCheck = async () => { setChecking(true); setErr(null); try { setCheck(await api.compareReference(projectId, {})); } catch (e) { setErr(e.message); } setChecking(false); };
  if (err && !b) return html`<div class="bd" id="breakdown"><span class="t-small muted">${err}</span></div>`;
  if (!b) return html`<div class="bd" id="breakdown"><span class="t-small muted">Loading…</span></div>`;
  if (b.status === "none" || (b.status === "failed" && !b.spec)) return html`<div class="bd" id="breakdown">
    <p class="t-small muted">${b.status === "failed" ? `Breaking it down failed: ${b.error || "unknown error"}.` : "Break the reference down into a timeline: every cut and how it cuts, every text with its entrance, every camera move and sound, to recreate it and check your edit against it."}</p>
    <${Btn} size="xs" icon="search" id="breakdown-start" onClick=${() => start(b.status === "failed")}>${b.status === "failed" ? "Try again" : "Break it down"}<//></div>`;
  if (!b.spec) return html`<div class="bd" id="breakdown"><span class="t-small">Breaking it down… ${b.progress || 0}%</span><div class="bd-prog"><div style=${{ width: Math.max(4, b.progress || 0) + "%" }} /></div></div>`;
  const rows = b.spec.rows.filter((r) => r.kind !== "caption"), caps = b.spec.rows.filter((r) => r.kind === "caption");
  const count = (k) => rows.filter((r) => r.kind === k).length;
  // The check's verdict on each of the reference's rows, and what is only in the edit.
  const verdicts = new Map(), extra = [];
  for (const r of check?.check?.rows || []) { if (r.ref) verdicts.set(r.ref.id, r); else if (r.edit) extra.push(r); }
  const c = check?.check;
  const chip = (v) => v ? html`<span class=${"bd-v " + v.verdict} title=${[...(v.why || []), v.note || "", v.fix ? "Fix: " + v.fix : ""].filter(Boolean).join(". ")}>${v.verdict === "pass" ? "✓" : v.verdict === "fail" ? "✗ " + (v.dStart != null ? (v.dStart > 0 ? "+" : "") + v.dStart.toFixed(2) + "s" : "") : v.verdict}</span>` : null;
  return html`<div class="bd" id="breakdown">
    <div class="row between" style="gap:6px">
      <span class="t-small muted" id="breakdown-counts">${[count("cut") + " cuts", count("text") + " texts", count("picture") ? count("picture") + " shots with words" : "", count("zoom") + " camera", count("hit") + " sounds", caps.length ? caps.length + " caption chunks" : ""].filter(Boolean).join(" · ")}</span>
      <div class="row" style="gap:4px">${b.status === "measuring" && html`<span class="t-small muted">Measuring again ${b.progress}%</span>`}
        <${Btn} size="xs" kind="quiet" id="breakdown-again" title="Measure the reference again" onClick=${() => start(true)}>Again<//>
        <${Btn} size="xs" icon="check" id="breakdown-check" disabled=${checking} onClick=${runCheck}>${checking ? "Checking…" : "Check my edit"}<//></div></div>
    ${b.spec.copying && html`<div class="bd-copy t-small" id="breakdown-copy" title=${b.spec.asked ? "What you chose to copy" : "Not chosen yet: your AI asks you before it edits"}>
      <span><b>Copying</b> ${b.spec.copying.map(copyWord).join(", ") || "nothing"}</span>${b.spec.notCopying.length > 0 && html`<span class="muted"><b>Not copying</b> ${b.spec.notCopying.map(copyWord).join(", ")}</span>`}${!b.spec.asked && html`<span class="muted">(defaults)</span>`}</div>`}
    ${err && html`<span class="t-small" style="color:#ff6b5e">${err}</span>`}
    ${c && html`<div class="bd-sum" id="breakdown-result"><b>${c.pass ? "Your edit matches the reference" : `${c.counts.pass} match · ${c.counts.fail} off · ${c.counts.missing} missing · ${c.counts.extra} extra`}</b>
      <span class="t-small muted">Length ${c.length.edit.toFixed(1)}s of ${c.length.ref.toFixed(1)}s${c.habits?.length ? " · " + c.habits.map((h) => `${h.what} ${h.pass ? "✓" : "✗"}`).join(" · ") : ""}</span>
      ${check.report && html`<span class="t-small muted" id="breakdown-frames">Preview frames: ${check.report.cuts.pairs.filter((p) => p.errorS != null && Math.abs(p.errorS) <= 0.08).length} of ${check.report.cuts.pairs.length} cuts on time, ${(check.report.meanMismatch * 100).toFixed(1)}% of pixels differ</span>`}
      ${check.sheets?.length > 0 && html`<div class="bd-sheets">${check.sheets.map((u, k) => html`<button key=${u} class="bd-sheet" aria-label=${"Comparison sheet " + (k + 1)} onClick=${() => setBig(u)}><img src=${u} alt="" /></button>`)}</div>`}</div>`}
    <div class="bd-list" role="list">${rows.map((r) => html`<button key=${r.id} role="listitem" class=${"bd-row" + (verdicts.get(r.id) ? " " + verdicts.get(r.id).verdict : "") + (r.copied === false ? " skip" : "")} data-row=${r.id} title=${(r.copied === false ? "Listed, not copied. " : "") + "Go to " + fmtTime(r.start)} onClick=${() => onSeek(r.start)}>
        <span class="bd-t">${fmtTime(r.start)}</span><span class="bd-k">${KIND_WORD[r.kind] || r.kind}</span><span class="bd-w">${r.what}${r.copied === false ? html` <i class="muted">· not copied</i>` : ""}${verdicts.get(r.id)?.shown ? html` <i class="muted">· ${verdicts.get(r.id).shown}</i>` : ""}</span>${chip(verdicts.get(r.id))}</button>`)}
      ${caps.length > 0 && html`<div class="bd-row static" id="breakdown-captions"><span class="bd-t">${fmtTime(caps[0].start)}</span><span class="bd-k">Captions</span><span class="bd-w">${caps.length} chunks, a new one every ${(caps.reduce((a, k) => a + ((k.end ?? k.start) - k.start), 0) / caps.length).toFixed(2)}s</span></div>`}
      ${extra.map((r) => html`<button key=${"x" + r.edit.id} class="bd-row extra" onClick=${() => {}} title=${r.fix || ""}><span class="bd-t">${fmtTime(r.edit.start)}</span><span class="bd-k">${KIND_WORD[r.edit.kind] || r.edit.kind}</span><span class="bd-w">Only in your edit: ${r.edit.what}</span><span class="bd-v extra">extra</span></button>`)}</div>
    ${big && html`<div class="bd-big" role="dialog" aria-label="Comparison sheet" onClick=${() => setBig(null)}><img src=${big} alt="Reference, your preview and the difference" /></div>`}
  </div>`;
}

/** The project bin: every video the edit uses or keeps (add_media), the library to add from, Import for new footage.
 *  Design system 2.0: "In this edit", a list (a still, the name, its length, In edit), then the elements (assets). */
export function MediaBin({ library, used, bin, mainId, onPreview, onAppend, onAddToBin, onRemoveFromBin, onImport, onAddClips, previewing, elements, onAddElement }) {
  const [adding, setAdding] = useState(false); const [q, setQ] = useState("");
  const all = library || [];
  const ids = useMemo(() => Array.from(new Set([mainId, ...used, ...bin])), [mainId, used, bin]);
  const items = ids.map((id) => all.find((v) => v.id === id)).filter(Boolean);
  const rest = all.filter((v) => !ids.includes(v.id) && v.status !== "expired" && (!q || v.name.toLowerCase().includes(q.toLowerCase()))).sort(byName);
  const els = (elements || []).filter((e) => e.status === "ready").slice(0, 24);
  const count = [library != null ? `${items.length} ${items.length === 1 ? "video" : "videos"}` : "", els.length ? `${els.length} ${els.length === 1 ? "asset" : "assets"}` : ""].filter(Boolean).join(" · ");
  return html`<section class="bin" id="media-bin" aria-label="Project media">
    <header class="bin-head"><b>In this edit</b>${count && html`<span class="muted t-small" id="bin-count">${count}</span>`}<div class="grow" />
      <button class="tool icon" id="bin-library" aria-pressed=${adding} title="Add from your library" aria-label="Add from your library" onClick=${() => setAdding((a) => !a)}><${Icon} name="library" size="15" /></button>
      <button class="tool icon" id="bin-import" title="Import footage (computer or Google Drive)" aria-label="Import footage" onClick=${onImport}><${Icon} name="upload" size="15" /></button></header>
    ${adding && html`<div class="bin-add" id="bin-add">
      <input class="input sm" placeholder="Search your library" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search your library" />
      <div class="bin-list">${library == null ? html`<span class="t-small muted">Loading…</span>` : rest.length ? rest.slice(0, 60).map((v) => html`<div key=${v.id} class="bin-row" data-library=${v.id}>
          <div class="bin-thumb sm"><${Thumb} src=${v.thumb} art=${v.art} /></div><div class="grow" style="min-width:0"><b class="t-small ell">${v.name}</b><span class="muted t-small">${fmtTime(v.seconds)}${v.kind === "reference" ? " · reference" : ""}</span></div>
          <button class="tool icon" aria-label=${"Add " + v.name + " to the project"} title="Add to the project" onClick=${() => onAddToBin(v)}><${Icon} name="plus" size="14" /></button></div>`)
        : html`<span class="t-small muted">${q ? "Nothing in your library matches." : "Everything in your library is in this project."}</span>`}</div></div>`}
    <div class="fl" id="bin-files">${library == null ? ids.map((id) => html`<div key=${id} class="fi" aria-busy="true"><div class="fi-thumb skeleton" /><div class="grow"><div class="skeleton sk-line" style="width:70%" /></div></div>`) : items.map((v) => { const inEdit = v.id === mainId || used.includes(v.id); return html`<div key=${v.id} class=${"fi" + (previewing === v.id ? " on" : "")} data-media=${v.id} title=${v.name}>
        <button class="fi-thumb" aria-label=${"Play " + v.name + " in the monitor"} onClick=${() => onPreview(v)}><${Thumb} src=${v.thumb} art=${v.art} /></button>
        <button class="t" tabindex="-1" onClick=${() => onPreview(v)}><b>${v.name}</b><small>${fmtTime(v.seconds)}${v.status && v.status !== "ready" ? " · preparing" : ""}</small></button>
        ${inEdit && html`<span class="ine">In edit</span>`}
        <span class="fi-acts"><button class="tool icon xs" aria-label=${"Add " + v.name + " at the end of the edit"} title="Add at the end of the edit" onClick=${() => onAppend(v)}><${Icon} name="plus" size="13" /></button>
          ${!inEdit && bin.includes(v.id) && html`<button class="tool icon xs" aria-label=${"Take " + v.name + " out of the project"} title="Take out of the project" onClick=${() => onRemoveFromBin(v)}><${Icon} name="x" size="13" /></button>`}</span>
      </div>`; })}</div>
    ${els.length > 0 && html`<div class="bin-els" id="bin-elements"><span class="t-small muted bin-sub">Assets</span>
      <div class="fl">${els.map((e) => html`<button key=${e.id} class="fi fi-el" data-element=${e.id} title=${"Add " + e.name + " (top right, 5 s)"} aria-label=${"Add the element " + e.name + " to the edit"} onClick=${() => onAddElement(e)}>
        <span class="ic2 checker">${e.thumb ? html`<img src=${e.thumb} alt="" />` : html`<${Icon} name="spark" size="16" />`}</span><span class="t"><b>${e.name}</b><small>Element · click to add</small></span><span class="fi-acts"><${Icon} name="plus" size="13" /></span></button>`)}</div></div>`}
    ${onAddClips && html`<div class="bin-foot"><button class="bin-add-clips" id="bin-add-clips" onClick=${onAddClips}><${Icon} name="plus" size="18" />Add clips</button></div>`}
  </section>`;
}

/** The library, once (the bin reads it). */
export function useLibrary(deps = []) {
  const q = useAsync(() => api.listVideos().catch(() => []), deps);
  return { library: q.data || null, reload: q.reload };
}
