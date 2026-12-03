/* ===================== /storyboard ===================== */
// Every storyboard of the user's edits in one place, in the mock's Storyboard layout (side list, cards with a strip of
// frames). A storyboard is the frames Rendrr drew of an edit (made by Claude or ChatGPT with create_storyboard, or with
// "Make storyboard"). Opening one shows the same storyboard window as the editor: every frame, big, with a comment box
// on each (write or draw what should change), send the changes to Claude, approve, then render the video.
import { useState, html, Icon, Btn, Modal, useNav, useToast, useAsync, Async, EmptyState, GridSkeleton } from "./ui";
import { api } from "./api";
import { StoryboardWindow } from "./storyboard";

const VIEWS = [["all", "All storyboards", "layers"], ["review", "In review", "comment"], ["approved", "Approved", "check"]];
const ago = (t) => { if (!t) return ""; const d = (Date.now() - t) / 1000; if (d < 60) return "Just now"; if (d < 3600) return Math.floor(d / 60) + "m ago"; if (d < 86400) return Math.floor(d / 3600) + "h ago"; const n = Math.floor(d / 86400); return n === 1 ? "Yesterday" : n + "d ago"; };
const approved = (b) => b.board.status === "approved";
const openCount = (b) => (b.comments || []).filter((c) => !c.resolved).length;
const stateOf = (b) => (approved(b) ? "Approved" : b.status === "done" ? "In review" : b.status === "failed" ? "Did not draw" : "Drawing " + (b.percent || 0) + "%");

// A new storyboard: its shape first, then the edit it is drawn from. An edit of another shape is copied in the shape
// picked and reframed (the first edit is untouched), and the storyboard is drawn from the copy.
export const SB_FORMATS = [
  ["16:10", "Mac screen", "Demos, apps, screen recordings", 16, 10],
  ["16:9", "YouTube", "Long form, widescreen", 16, 9],
  ["9:16", "Vertical", "Reels, TikTok, Shorts", 9, 16],
  ["1:1", "Square", "Feed posts", 1, 1],
];
function NewStoryboard({ edits, onClose, onPick }) {
  const [fmt, setFmt] = useState(null);
  const [busy, setBusy] = useState(null);
  const pickEdit = async (e) => { setBusy(e.id); try { await onPick(e, fmt); } finally { setBusy(null); } };
  const shapeBox = (w, h) => { const m = Math.max(w, h); return html`<i class="sp-ar" style=${{ width: Math.round((30 * w) / m) + "px", height: Math.round((30 * h) / m) + "px" }} />`; };
  if (!fmt) return html`<${Modal} title="New storyboard" sub="Pick the format. Rendrr draws the key frames in it, then anyone can comment on any frame." onClose=${onClose}>
    <div class="sp-fmts" id="sb-formats">${SB_FORMATS.map(([a, l, d, w, h]) => html`<button key=${a} type="button" class="sp-fmt" data-aspect=${a} onClick=${() => setFmt(a)}>${shapeBox(w, h)}<b>${a}</b><span>${l}</span><small>${d}</small></button>`)}</div>
  <//>`;
  return html`<${Modal} title=${"New " + fmt + " storyboard"} sub="Pick the edit to storyboard. An edit in another shape gets a reframed copy in this one; the edit itself stays as it is." onClose=${onClose}>
    <button type="button" class="link sp-back" onClick=${() => setFmt(null)}><${Icon} name="back" size="13" />Change format</button>
    ${edits.length ? html`<div class="sp-edits">${edits.map((e) => { const same = (e.aspect || "16:9") === fmt; return html`<button key=${e.id} type="button" class="sp-edit" data-edit=${e.id} disabled=${!!busy} onClick=${() => pickEdit(e)}><${Icon} name="film" size="16" /><span class="grow">${e.name || "Untitled edit"}</span><small>${busy === e.id ? (same ? "Opening…" : "Making the " + fmt + " copy…") : same ? fmt : (e.aspect || "16:9") + " → " + fmt + " copy"}</small><${Icon} name="chev" size="14" /></button>`; })}</div>`
      : html`<${EmptyState} icon="film" title="No edits yet" text="Start an edit first, then storyboard it here or ask Claude to." />`}
  <//>`;
}

export function StoryboardsPage() {
  const { go } = useNav(); const toast = useToast();
  const [view, setView] = useState("all"); const [q, setQ] = useState(""); const [sort, setSort] = useState("ed");
  const [open, setOpen] = useState(null); // { projectId, id }
  const [pick, setPick] = useState(false);
  const [n, setN] = useState(0); // reload after the window closes (comments, approvals)
  const data = useAsync(async () => {
    const edits = [...(await api.listProjects())].sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const lists = await Promise.all(edits.slice(0, 24).map((e) => api.listStoryboards(e.id).catch(() => [])));
    return { edits, boards: lists.flat().filter((b) => b && b.board) };
  }, [n]);
  const boards = data.data?.boards || [];
  const count = { all: boards.length, review: boards.filter((b) => !approved(b)).length, approved: boards.filter(approved).length };

  const side = html`<aside class="ax-side">
    <${Btn} size="sm" icon="plus" id="sb-new" onClick=${() => setPick(true)}>New storyboard<//>
    ${VIEWS.map(([v, l, i]) => html`<button key=${v} type="button" class=${"ax-si" + (view === v ? " on" : "")} data-sb=${v} onClick=${() => setView(v)}><span class=${"tile-ic " + (v === "all" ? "ti-lime" : "ti-dark")}><${Icon} name=${i} size="16" /></span>${l}<span class="n">${data.data ? count[v] || "" : ""}</span></button>`)}
    <div class="sb-foot"><i />Made by Claude, ChatGPT or in the editor</div></aside>`;

  const grid = (list) => {
    let shown = list.filter((b) => view === "all" || (view === "approved" ? approved(b) : !approved(b)));
    if (q) { const k = q.toLowerCase(); shown = shown.filter((b) => ((b.board.title || "") + " " + b.project.name + " " + b.items.map((x) => [x.title, x.caption, x.onScreen].join(" ")).join(" ")).toLowerCase().includes(k)); }
    shown.sort(sort === "name" ? (a, b) => (a.board.title || a.project.name).localeCompare(b.board.title || b.project.name) : sort === "notes" ? (a, b) => openCount(b) - openCount(a) : (a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!shown.length) return q ? html`<${EmptyState} icon="search" title="No matches" text="Try another search." />` : html`<${EmptyState} icon="layers" title=${view === "approved" ? "Nothing approved yet" : view === "review" ? "Nothing in review" : "No storyboards yet"} text="Ask Claude or ChatGPT with Rendrr to storyboard a video, or start one here from an edit." action=${html`<${Btn} icon="plus" onClick=${() => setPick(true)}>New storyboard<//>`} />`;
    return html`<div class="pjx-g" id="sb-list">${shown.map((b) => {
      const h = (b.width || 16) >= (b.height || 9) * 1.05; const notes = openCount(b); const openIt = () => setOpen({ projectId: b.project.id, id: b.renderId });
      return html`<div key=${b.renderId} class="pjc" role="button" tabindex="0" data-board=${b.renderId} onClick=${openIt} onKeyDown=${(e) => e.key === "Enter" && openIt()}>
        <div class="pjc-th"><div class=${"sp-strip" + (h ? " h" : "")}>${[0, 1, 2, 3].slice(0, h ? 4 : 3).map((i) => { const it = b.items[i]; return html`<i key=${i}>${it?.still ? html`<img src=${it.still} alt="" loading="lazy" decoding="async" />` : null}</i>`; })}</div>
          <span class=${"sb-fmt" + (approved(b) ? " ok" : "")}>${approved(b) ? html`<${Icon} name="check" size="12" />` : null}${stateOf(b)}</span>
          ${notes > 0 && html`<span class="sp-notes" title=${notes + " open comments"}><${Icon} name="comment" size="12" />${notes}</span>`}
          <span class="pjc-n">${b.board.title || b.project.name}</span></div>
        <div class="pjc-f">${b.items.length} ${b.items.length === 1 ? "frame" : "frames"}${b.project.name ? " · " + b.project.name : ""}<small>${b.createdAt ? ago(b.createdAt) : "v" + b.version}</small></div></div>`;
    })}</div>`;
  };

  return html`<div class="page mkp"><div class="mk-page sbx-page" id="storyboard-page"><div class="ax sbx">${side}<div class="ax-main">
      <div class="ax-cr"><span>Storyboards</span><${Icon} name="chev" size="13" /><b>${VIEWS.find((x) => x[0] === view)[1]}</b>${data.data ? html`<span class="c">${count[view]}</span>` : null}</div>
      <div class="sb-bar"><label class="sb-search"><${Icon} name="search" size="16" /><input id="sb-q" placeholder="Search storyboards, titles and lines" aria-label="Search storyboards" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
        <span class="sp" /><select class="sb-sel" id="sb-sort" aria-label="Sort" value=${sort} onChange=${(e) => setSort(e.target.value)}><option value="ed">Newest</option><option value="name">Name</option><option value="notes">Most comments</option></select></div>
      <${Async} q=${data} skeleton=${html`<${GridSkeleton} n=${6} />`}>${(d) => grid(d.boards)}<//>
    </div></div>
    ${pick && html`<${NewStoryboard} edits=${data.data?.edits || []} onClose=${() => setPick(false)} onPick=${async (e, fmt) => { try { const p = (e.aspect || "16:9") === fmt ? e : await api.shapeCopy(e.id, fmt); setPick(false); if (p.id !== e.id) toast(`Made a ${fmt} copy of "${e.name}" for the storyboard`, { icon: "check", tone: "brand" }); setOpen({ projectId: p.id, id: null }); } catch (err) { toast(err.message || "That did not work. Try again.", { icon: "alert" }); } }} />`}
    ${open && html`<${StoryboardWindow} projectId=${open.projectId} initialId=${open.id} toast=${toast}
      onClose=${() => { setOpen(null); setN((x) => x + 1); }}
      onSeek=${(t) => go("/editor/" + open.projectId + "?t=" + Math.round((t || 0) * 1000) / 1000)}
      onRenderVideo=${() => go("/editor/" + open.projectId)} />`}
  </div></div>`;
}
