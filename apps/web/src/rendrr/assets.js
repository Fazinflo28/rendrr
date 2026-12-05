// The Assets page (once "Library"), like Higgsfield's: a side bar with All assets, Favorites, Trash and the types
// (Videos, Images, Elements, Audio). Videos is the library as it was (folders, Drive sync, references); Images are
// pictures; Elements are logos and overlays kept transparent (placed in edits like graphics); Audio is the user's own
// music and voice files. Deleting moves to the Trash: restored from there, gone for good TRASH_DAYS later.
import { useState, useEffect, useRef, useMemo, html, fmtLen, fmtAgo, Icon, Btn, useToast, Modal, useAsync, useNav, useApp, Thumb, EmptyState, Async, FavHeart } from "./ui";
import { api } from "./api";
import { ASSET_SECTIONS, ELEMENT_ACCEPT, TRASH_DAYS, fmtBytes } from "@rendrr/shared";
import { LibraryPage, DeleteVideoModal } from "./screens";

// Only mock media is black (no file, or a placeholder data: picture); real uploads show their real frames.
const isReal = (u) => typeof u === "string" && u !== "" && !u.includes("data-mock");
// The side bar's coloured tiles, as the mock.
const TILE = { all: ["layers", "ti-lime"], videos: ["vid", "ti-blue"], images: ["img", "ti-purple"], audio: ["music", "ti-dark"], elements: ["wand", "ti-dark"], styles: ["term", "ti-dark"], favorites: ["star", "ti-dark"], trash: ["trash", "ti-dark"] };
import { RENDRR_ICONS } from "./rendrrIcons";
const DI = ({ n }) => { const d = RENDRR_ICONS[n]; return d ? html`<svg class="i" viewBox=${d[0]} aria-hidden="true" dangerouslySetInnerHTML=${{ __html: d[1] }} />` : null; };

const SEC = Object.fromEntries(ASSET_SECTIONS.map((s) => [s.id, s]));
const TYPE_LABEL = { video: "Video", image: "Image", element: "Element", audio: "Audio" };
const TYPE_ICON = { video: "film", image: "image", element: "spark", audio: "wave" };
const BUSY = ["linking", "preview", "previewing", "uploading", "processing", "rendering", "queued"];
const ACCEPT = { images: "image/png,image/jpeg,image/webp,image/gif", elements: ELEMENT_ACCEPT, audio: "audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg" };
const UPLOAD_AS = { images: "image", elements: "element", audio: "audio" };
const pathOf = (id) => (id === "all" ? "/assets" : "/assets/" + id);

/** Videos, pictures, elements and audio as one shape for the grids. */
const fromVideo = (v) => ({ type: v.still ? "image" : "video", id: v.id, name: v.name, thumb: v.thumb, art: v.art, at: v.date, favorite: !!v.favorite, status: v.status, seconds: v.seconds, size: v.size, daysLeft: v.daysLeft, deletedAt: v.deletedAt, raw: v });
const fromElement = (g) => ({ type: "element", id: g.id, name: g.name, thumb: g.thumb, at: g.at, favorite: !!g.favorite, status: g.status, error: g.error, width: g.width, height: g.height, size: g.sizeBytes ? fmtBytes(g.sizeBytes) : "", daysLeft: g.daysLeft, deletedAt: g.deletedAt, raw: g });
const fromSound = (s) => ({ type: "audio", id: s.id, name: s.name, url: s.url, at: s.at, favorite: !!s.favorite, status: s.status, error: s.error, seconds: s.seconds, size: s.sizeBytes ? fmtBytes(s.sizeBytes) : "", daysLeft: s.daysLeft, deletedAt: s.deletedAt, raw: s });
const fromAny = (x) => (x.type === "element" ? fromElement(x) : x.type === "audio" ? fromSound(x) : fromVideo(x));

/** Which kind of upload a file is, from its type and name. */
const kindOfFile = (f) => (/^audio\//.test(f.type) || /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(f.name) ? "audio" : /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name) ? "image" : /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name) ? "video" : null);

// Where footage can come from, shown with each service's real logo at the foot of the side bar (each opens Add footage).

export function AssetsPage({ section = "all" }) {
  const { go } = useNav();
  const bq = useAsync(() => api.getBillingOverview().catch(() => null), []);
  const gb = bq.data?.storage?.totalGB;
  const limit = bq.data ? (bq.data.meters || []).find((m) => m.metric === "storage")?.included ?? null : null;
  const sq = useAsync(() => api.assetsSummary(), []);
  const n = sq.data || {};
  useEffect(() => { const k = () => sq.reload(); window.addEventListener("rendrr:library", k); window.addEventListener("rendrr:assets", k); return () => { window.removeEventListener("rendrr:library", k); window.removeEventListener("rendrr:assets", k); }; }, []);
  const fq = useAsync(() => api.listLibraryFolders().catch(() => []), []);
  const tops = (fq.data || []).filter((f) => !f.parentId);
  const [newF, setNewF] = useState(null);
  const openFolder = (id) => { try { sessionStorage.setItem("rendrr:libfolder", id); } catch { /* private window */ } go("/assets/videos"); setTimeout(() => window.dispatchEvent(new CustomEvent("rendrr:openfolder", { detail: id })), 0); };
  const makeFolder = async () => { const name = (newF || "").trim(); if (!name) return; try { const f = await api.createLibraryFolder(name); setNewF(null); fq.reload(); if (f?.id) openFolder(f.id); } catch (e) { setNewF(null); } };
  const item = (id) => { const s = SEC[id]; const t = TILE[id] || ["layers", "ti-dark"]; return html`<button key=${id} type="button" class=${"ax-si as-nav" + (section === id ? " on" : "")} data-section=${id} aria-current=${section === id ? "page" : undefined} onClick=${() => go(pathOf(id))}>
      <span class=${"tile-ic " + t[1]}><${DI} n=${t[0]} /></span>${id === "favorites" ? "Favourites" : s.label}${n[id] != null && html`<span class="n as-count" data-count=${id}>${n[id] > 999 ? "999+" : n[id]}</span>`}</button>`; };
  return html`<div class="page mkp"><div class="mk-page ax-page"><div class="ax assets" id="assets-page">
    <aside class="ax-side as-side" aria-label="Assets">
      ${["all", "videos", "images", "audio", "elements", "styles"].map(item)}
      <div class="ax-hr" />
      ${["favorites", "trash"].map(item)}
      <div class="ax-foot" id="assets-foot">
        ${gb != null && html`<${StorageBar} gb=${gb} limit=${limit} onPlans=${() => go("/pricing")} />`}
      </div>
    </aside>
    <section class="ax-main as-main">${section === "videos"
      ? html`<${LibraryPage} embedded only="videos" />`
      : section === "styles" ? html`<${StyleFilesPane} onChange=${() => sq.reload()} />`
      : html`<${AssetGrid} key=${section} section=${section} folders=${section === "all" ? tops : []} onFolder=${openFolder} onNewFolder=${() => setNewF("")} onChange=${() => sq.reload()} />`}</section>
    ${newF != null && html`<${Modal} title="New folder" onClose=${() => setNewF(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setNewF(null)}>Cancel<//><${Btn} id="assets-create-folder" disabled=${!newF.trim()} onClick=${makeFolder}>Create folder<//>`}><input class="input" autoFocus id="assets-folder-name" value=${newF} placeholder="B-roll" onInput=${(e) => setNewF(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && makeFolder()} aria-label="Folder name" /><//>`}
  </div></div></div>`;
}

function AssetGrid({ section, onChange, folders = [], onFolder, onNewFolder }) {
  const { go } = useNav(); const toast = useToast(); const { startUpload } = useApp();
  const q = useAsync(async () => {
    if (section === "trash") return (await api.listTrash()).map(fromAny);
    const want = (k) => section === "all" || section === "favorites" || section === k;
    const [vs, es, ss] = await Promise.all([
      want("images") || want("videos") ? api.listVideos() : [],
      want("elements") ? api.listElements() : [],
      want("audio") ? api.listSounds() : [],
    ]);
    let items = [...(vs || []).map(fromVideo), ...(es || []).map(fromElement), ...(ss || []).map(fromSound)];
    if (section === "images") items = items.filter((x) => x.type === "image");
    if (section === "favorites") items = items.filter((x) => x.favorite);
    return items.sort((a, b) => (b.at || 0) - (a.at || 0));
  }, [section]);
  const [view, setView] = useState("grid");
  const [search, setSearch] = useState(""); const [over, setOver] = useState(false); const [uploading, setUploading] = useState(0);
  const [open, setOpen] = useState(null); const [forever, setForever] = useState(null); const [emptyAsk, setEmptyAsk] = useState(false);
  const file = useRef(null);
  const items = (q.data || []).filter((x) => x.name.toLowerCase().includes(search.trim().toLowerCase()));
  const refresh = () => { q.reload(); onChange?.(); };
  // Pictures and elements being prepared: asked for again every 2.5 s until they are ready.
  useEffect(() => { if (!(q.data || []).some((x) => BUSY.includes(x.status))) return; const t = setTimeout(q.reload, 2500); return () => clearTimeout(t); }, [q.data]);
  const setItem = (id, f) => q.setData((xs) => (xs || []).map((x) => (x.id === id ? f(x) : x)));

  const upload = async (files) => {
    const list = Array.from(files || []); if (!list.length) return;
    const videos = [];
    setUploading((u) => u + list.length);
    let ok = 0;
    for (const f of list) {
      const k = kindOfFile(f);
      const as = UPLOAD_AS[section] || (k === "audio" ? "audio" : k === "image" ? "image" : null);
      try {
        if (!as && k === "video") { videos.push(f); continue; }
        if (!as) throw new Error(`"${f.name}" is not a picture, a video or a sound file.`);
        if (as === "audio" && k !== "audio") throw new Error(`"${f.name}" is not a sound file.`);
        if ((as === "image" || as === "element") && k !== "image") throw new Error(`"${f.name}" is not a picture.`);
        await api.uploadAsset(f, as); ok++;
      } catch (e) { toast(e.message, { icon: "alert" }); }
      finally { setUploading((u) => u - 1); }
    }
    if (videos.length) { setUploading((u) => Math.max(0, u - videos.length)); startUpload(videos); }
    if (ok) { toast(`${ok} ${ok === 1 ? "file" : "files"} added`, { icon: "check", tone: "brand" }); refresh(); }
  };
  const dropProps = section === "trash" ? {} : {
    onDragOver: (e) => { if (Array.from(e.dataTransfer?.types || []).includes("Files")) { e.preventDefault(); setOver(true); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => { if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return; e.preventDefault(); setOver(false); upload(e.dataTransfer.files); },
  };

  const fav = async (x) => { setItem(x.id, (y) => ({ ...y, favorite: !x.favorite })); try { await api.favoriteAsset(x.type, x.id, !x.favorite); onChange?.(); if (section === "favorites" && x.favorite) q.setData((xs) => xs.filter((y) => y.id !== x.id)); } catch (e) { setItem(x.id, (y) => ({ ...y, favorite: x.favorite })); toast(e.message); } };
  const trash = async (x) => {
    try {
      await api.trashAsset(x.type, x.id);
      q.setData((xs) => (xs || []).filter((y) => y.id !== x.id)); setOpen(null); onChange?.();
      toast(`"${x.name}" moved to the Trash`, { icon: "trash", ms: 6000, action: { label: "Undo", onClick: async () => { try { await api.restoreTrashed(x.type, x.id); refresh(); } catch (e) { toast(e.message); } } } });
    } catch (e) { toast(e.message); }
  };
  const restore = async (x) => { try { await api.restoreTrashed(x.type, x.id); q.setData((xs) => xs.filter((y) => y.id !== x.id)); onChange?.(); toast(`"${x.name}" restored`, { icon: "check", tone: "brand" }); } catch (e) { toast(e.message); } };
  const deleteForever = async (x, keep = false) => {
    if (x.type === "video" || x.type === "image") { setForever(x); return; }
    try { await api.deleteAssetForever(x.type, x.id, keep); q.setData((xs) => xs.filter((y) => y.id !== x.id)); onChange?.(); toast(`"${x.name}" deleted for good`, { icon: "trash" }); setForever(null); }
    catch (e) { if (e.code === "in-use" && !keep) setForever({ ...x, inUse: e.message }); else toast(e.message); }
  };
  const emptyTrash = async () => {
    try { const r = await api.emptyTrash(); setEmptyAsk(false); refresh(); toast(r.kept?.length ? `${r.deleted} deleted for good. ${r.kept.length} kept: ${r.kept.length === 1 ? "an edit still uses it" : "edits still use them"}.` : `${r.deleted} deleted for good`, { icon: "trash", ms: r.kept?.length ? 6000 : 2600 }); }
    catch (e) { toast(e.message); }
  };
  const openItem = (x) => { if (section === "trash") return; if (x.type === "video") { if (x.status === "ready") go("/library/" + x.id); return; } if (x.type === "audio") { if (x.url) playSound(x); else toast(BUSY.includes(x.status) ? "Still getting this sound ready" : "This sound cannot be played"); return; } setOpen(x); };

  const s = SEC[section];
  const canUpload = section !== "trash" && section !== "favorites";
  const uploadLabel = section === "images" ? "Upload images" : section === "elements" ? "Upload elements" : section === "audio" ? "Upload audio" : "Upload";
  const empty = {
    all: ["layers", "No assets yet", "Videos, pictures, logos and music you add show up here."],
    images: ["image", "No images yet", "Photos, screenshots and product shots for b-roll."],
    elements: ["spark", "No elements yet", "Logos, stickers and overlays. A PNG keeps its transparency."],
    audio: ["wave", "No audio yet", "Your music, voice-overs and sound effects."],
    favorites: ["heart", "No favorites yet", "Press the heart on anything to keep it here."],
    trash: ["trash", "The Trash is empty", `Deleted assets wait here ${TRASH_DAYS} days, then go for good.`],
  }[section];
  return html`<div class=${"as-pane" + (over ? " over" : "")} id=${"assets-" + section} ...${dropProps}>
    <div class="ax-h as-head">
      <h2 id="assets-title">${section === "favorites" ? "Favourites" : s.label} <span id="assets-sub">${q.data ? `${q.data.length}${folders.length ? ` · ${folders.length} ${folders.length === 1 ? "folder" : "folders"}` : ` ${q.data.length === 1 ? "item" : "items"}`}` : ""}</span></h2>
      <div class="ax-tools">
        <label class="fsearch2"><${DI} n="search" /><input id="assets-search" placeholder=${section === "all" ? "Search all assets" : "Search " + s.label.toLowerCase()} value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Search assets" /></label>
        ${section !== "trash" && section !== "audio" && html`<div class="ax-vt" role="group" aria-label="View"><button type="button" class=${view === "grid" ? "on" : ""} aria-label="Grid" aria-pressed=${view === "grid"} onClick=${() => setView("grid")}><${DI} n="grid" /></button><button type="button" class=${view === "list" ? "on" : ""} aria-label="List" aria-pressed=${view === "list"} onClick=${() => setView("list")}><${DI} n="list" /></button></div>`}
        ${section === "all" && html`<button class="btn sm b-quiet" type="button" id="assets-new-folder-top" onClick=${onNewFolder}><${DI} n="folder" />New folder</button>`}
        ${section === "trash" && (q.data || []).length > 0 && html`<${Btn} kind="ghost" size="sm" icon="trash" id="empty-trash" onClick=${() => setEmptyAsk(true)}>Empty trash<//>`}
        ${canUpload && html`<${Btn} size="sm" icon=${uploading ? undefined : "upload"} id="assets-upload" disabled=${uploading > 0} onClick=${() => file.current?.click()}>${uploading ? html`<span class="spin" /> Uploading ${uploading}…` : uploadLabel}<//>
          <input ref=${file} type="file" multiple id="assets-file" accept=${ACCEPT[section] || "image/*,audio/*,video/*"} style="display:none" onChange=${(e) => { upload(e.target.files); e.target.value = ""; }} />`}
      </div>
    </div>
    <p class="ax-sub">${section === "trash" ? `Deleted assets go for good after ${TRASH_DAYS} days.` : section === "elements" ? "Logos and overlays for your edits. Your AI can place them too." : section === "all" ? "Everything you have uploaded or rendered. Drag files onto a folder to file them." : section === "favorites" ? "Everything you pressed the heart on." : section === "audio" ? "Your music, voice-overs and sound effects." : "Photos, screenshots and product shots."}</p>
    ${folders.length > 0 && !search.trim() && html`<div class="ax-lbl">Folders</div><div class="axf-g" id="assets-folders">${folders.map((f) => html`<button key=${f.id} type="button" class="axf" data-fid=${f.id} onClick=${() => onFolder(f.id)}><span class="fi"><${DI} n="folder" /></span><span class="t"><b>${f.name}</b><small>${f.total ?? f.count ?? 0} ${(f.total ?? f.count) === 1 ? "item" : "items"} · Video</small></span></button>`)}</div>`}
    ${folders.length > 0 && !search.trim() && html`<div class="ax-lbl">Files</div>`}
    ${over && html`<div class="as-drop" id="assets-drop"><${Icon} name="upload" size="22" /><b>Drop to add ${section === "elements" ? "elements" : section === "audio" ? "audio" : section === "images" ? "images" : "files"}</b></div>`}
    <${Async} q=${q} skeleton=${html`<div class="axa-g">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => html`<div key=${i} class="skeleton" style="aspect-ratio:16/10;border-radius:8px" />`)}</div>`}
      whenEmpty=${html`<${EmptyState} icon=${empty[0]} title=${empty[1]} text=${empty[2]} action=${canUpload ? html`<${Btn} size="sm" icon="upload" onClick=${() => file.current?.click()}>${uploadLabel}<//>` : null} />`}>
      ${() => items.length === 0 ? html`<${EmptyState} icon="search" title="Nothing matches" action=${html`<${Btn} kind="secondary" size="sm" onClick=${() => setSearch("")}>Clear search<//>`} />`
        : section === "trash" ? html`<div class="col as-trash" id="trash-list">${items.map((x) => html`<${TrashRow} key=${x.id} x=${x} onRestore=${() => restore(x)} onDelete=${() => deleteForever(x)} />`)}</div>`
        : section === "audio" ? html`<div class="col as-audio" id="audio-list">${items.map((x) => html`<${AudioRow} key=${x.id} x=${x} onFav=${() => fav(x)} onTrash=${() => trash(x)} onRename=${(name) => api.renameAsset("audio", x.id, name).then(() => setItem(x.id, (y) => ({ ...y, name }))).catch((e) => toast(e.message))} />`)}</div>`
        : html`<div class=${"axa-g as-grid" + (view === "list" ? " list" : "")} id="assets-grid">${items.map((x) => html`<${AssetCard} key=${x.type + x.id} x=${x} onOpen=${() => openItem(x)} onFav=${() => fav(x)} onTrash=${() => trash(x)} />`)}</div>`}
    <//>
    ${open && html`<${AssetViewer} x=${(q.data || []).find((y) => y.id === open.id) || open} onClose=${() => setOpen(null)} onFav=${fav} onTrash=${trash} onRename=${async (name) => { try { await api.renameAsset(open.type, open.id, name); setItem(open.id, (y) => ({ ...y, name })); } catch (e) { toast(e.message); } }} />`}
    ${forever && (forever.type === "video" || forever.type === "image") && html`<${DeleteVideoModal} video=${forever.raw} onClose=${() => setForever(null)} onDeleted=${() => { setForever(null); refresh(); }} />`}
    ${forever && forever.inUse && html`<${Modal} title=${`Delete "${forever.name}" for good?`} sub=${forever.inUse} onClose=${() => setForever(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setForever(null)}>Keep it<//><${Btn} icon="trash" id="confirm-forever" onClick=${() => deleteForever(forever, true)}>Delete for good<//>`} />`}
    ${emptyAsk && html`<${Modal} title="Empty the Trash?" sub=${`Everything in the Trash goes for good. Anything an edit still uses stays.`} onClose=${() => setEmptyAsk(false)} footer=${html`<${Btn} kind="ghost" onClick=${() => setEmptyAsk(false)}>Cancel<//><${Btn} icon="trash" id="confirm-empty-trash" onClick=${emptyTrash}>Empty trash<//>`} />`}
  </div>`;
}

/** Storage used, as a bar (like Google Drive): "6.4 GB of 10 GB used". No limit: just what is used. */
function StorageBar({ gb, limit, onPlans }) {
  const fmt = (n) => (n < 10 ? (Math.round(n * 10) / 10).toString() : Math.round(n).toString()) + " GB";
  const pct = limit ? Math.min(100, (gb / limit) * 100) : 0;
  const tone = !limit ? "" : pct >= 100 ? " full" : pct >= 80 ? " near" : "";
  return html`<div class=${"as-store" + tone} id="assets-storage">
    ${limit != null && html`<div class="st-bar" role="progressbar" aria-label="Storage used" aria-valuemin="0" aria-valuemax=${limit} aria-valuenow=${gb}><i style=${{ width: Math.max(pct, gb > 0 ? 2 : 0) + "%" }} /></div>`}
    <span class="st-txt">${limit != null ? html`<b>${fmt(gb)}</b> of ${fmt(limit)} used` : html`<b>${fmt(gb)}</b> stored with Rendrr`}</span>
    ${limit != null && gb > limit && html`<span class="st-over">Over by ${fmt(gb - limit)}</span>`}
    <button type="button" class="st-more" onClick=${onPlans}>Get more storage</button>
  </div>`;
}

/** The picture of an asset, as the mock: a video's or picture's frame (black until real media), an element on a
 *  see-through checkerboard, a sound as a play button and its wave. */
const WAVE = Array.from({ length: 28 }, (_, i) => 18 + Math.round(Math.abs(Math.sin(i * 1.7) * 70)));
/** A sound's tile: press it to play it right here (press again to pause). */
function AudioThumb({ x }) {
  const on = usePlaying() === x.id;
  return html`<div class=${"ax-au" + (on ? " on" : "")}><span class="pl">${on ? html`<${Icon} name="pause" size="16" />` : html`<${DI} n="play" />`}</span><div class="wv">${WAVE.map((h, i) => html`<i key=${i} style=${{ height: h + "%" }} />`)}</div></div>`;
}
function AssetThumb({ x }) {
  if (x.type === "audio") return html`<${AudioThumb} x=${x} />`;
  if (x.type === "element") return html`<div class="ax-el">${isReal(x.thumb) ? html`<img src=${x.thumb} alt="" loading="lazy" />` : html`<div class="ph" />`}</div>`;
  return isReal(x.thumb) ? html`<img src=${x.thumb} alt="" loading="lazy" />` : html`<div class="ph" />`;
}

// Style files: what the user's AI saved from an edit when asked ("make a style file of this video"). Each is a skill
// file with code: the fixed settings as edits and a checklist, so the next video gets the same edit. Read, copy,
// download (.md), rename, heart, delete; the AI applies one with apply_edits apply_style.
function StyleFilesPane({ onChange }) {
  const toast = useToast();
  const q = useAsync(() => api.listStyleFiles(), []);
  const [search, setSearch] = useState(""); const [open, setOpen] = useState(null); const [ask, setAsk] = useState(null);
  const items = (q.data || []).filter((x) => (x.name + " " + x.summary).toLowerCase().includes(search.trim().toLowerCase()));
  const setItem = (id, f) => q.setData((xs) => (xs || []).map((x) => (x.id === id ? f(x) : x)));
  const fav = async (x) => { setItem(x.id, (y) => ({ ...y, favorite: !x.favorite })); try { await api.updateStyleFile(x.id, { favorite: !x.favorite }); } catch (e) { setItem(x.id, (y) => ({ ...y, favorite: x.favorite })); toast(e.message); } };
  const remove = async (x) => { try { await api.deleteStyleFile(x.id); q.setData((xs) => xs.filter((y) => y.id !== x.id)); setAsk(null); setOpen(null); onChange?.(); toast(`"${x.name}" deleted`, { icon: "trash" }); } catch (e) { toast(e.message); } };
  const rename = async (x, name) => { try { await api.updateStyleFile(x.id, { name }); setItem(x.id, (y) => ({ ...y, name })); } catch (e) { toast(e.message); } };
  return html`<div class="as-pane" id="assets-styles">
    <div class="ax-h as-head">
      <h2 id="assets-title">Style files <span id="assets-sub">${q.data ? `${q.data.length} ${q.data.length === 1 ? "file" : "files"}` : ""}</span></h2>
      <div class="ax-tools"><label class="fsearch2"><${DI} n="search" /><input id="assets-search" placeholder="Search style files" value=${search} onInput=${(e) => setSearch(e.target.value)} aria-label="Search style files" /></label></div>
    </div>
    <p class="ax-sub">Ask your AI to "make a style file of this video": it saves the edit as code, and gives your next video the same edit.</p>
    <${Async} q=${q} skeleton=${html`<div class="axa-g">${[0, 1, 2, 3].map((i) => html`<div key=${i} class="skeleton" style="aspect-ratio:16/10;border-radius:8px" />`)}</div>`}
      whenEmpty=${html`<${EmptyState} icon="text" title="No style files yet" text='When an edit is just right, tell your AI "make a style file of this video". It shows up here, ready for the next video.' />`}>
      ${() => items.length === 0 ? html`<${EmptyState} icon="search" title="Nothing matches" action=${html`<${Btn} kind="secondary" size="sm" onClick=${() => setSearch("")}>Clear search<//>`} />`
        : html`<div class="axa-g as-grid sf-grid" id="style-files">${items.map((x) => html`<div key=${x.id} class="axa as-card sf-card" data-style-file=${x.id} role="button" tabindex="0" aria-label=${x.name} onClick=${() => setOpen(x)} onKeyDown=${(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(x))}>
            <div class="axa-th sf-th"><pre class="sf-peek" aria-hidden="true">${x.code.split("\n").filter((l) => l && l !== "---").slice(0, 9).join("\n")}</pre>
              <button class=${"axa-fav" + (x.favorite ? " on" : "")} type="button" aria-pressed=${x.favorite} aria-label=${x.favorite ? "Remove from favourites" : "Add to favourites"} onClick=${(e) => { e.stopPropagation(); fav(x); }}><${FavHeart} on=${x.favorite} size=${15} /></button></div>
            <div class="axa-m"><b>${x.name}</b><small>${x.summary || "Style file"} · ${fmtAgo(new Date(x.createdAt).getTime())}</small></div>
          </div>`)}</div>`}
    <//>
    ${open && html`<${StyleFileViewer} x=${(q.data || []).find((y) => y.id === open.id) || open} onClose=${() => setOpen(null)} onDelete=${(x) => setAsk(x)} onRename=${rename} />`}
    ${ask && html`<${Modal} title=${`Delete "${ask.name}"?`} sub="The style file goes for good. Edits made with it stay as they are." onClose=${() => setAsk(null)} footer=${html`<${Btn} kind="ghost" onClick=${() => setAsk(null)}>Keep it<//><${Btn} icon="trash" id="style-file-delete-yes" onClick=${() => remove(ask)}>Delete<//>`} />`}
  </div>`;
}

function StyleFileViewer({ x, onClose, onDelete, onRename }) {
  const toast = useToast();
  const [name, setName] = useState(x.name);
  const file = (x.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "style") + ".md";
  const copy = async () => { try { await navigator.clipboard.writeText(x.code); toast("Code copied", { icon: "check", tone: "brand" }); } catch { toast("Could not copy"); } };
  const download = () => { const u = URL.createObjectURL(new Blob([x.code], { type: "text/markdown" })); const a = document.createElement("a"); a.href = u; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  const save = () => { const n = name.trim(); if (n && n !== x.name) onRename(x, n); };
  return html`<${Modal} wide title=${html`<input class="sf-name" id="style-file-name" value=${name} aria-label="Name" onInput=${(e) => setName(e.target.value)} onBlur=${save} onKeyDown=${(e) => e.key === "Enter" && e.target.blur()} />`} sub=${x.summary} onClose=${onClose}
    footer=${html`<${Btn} kind="ghost" icon="trash" id="style-file-delete" onClick=${() => onDelete(x)}>Delete<//><span style="flex:1" /><${Btn} kind="secondary" icon="copy" id="style-file-copy" onClick=${copy}>Copy code<//><${Btn} icon="upload" id="style-file-download" onClick=${download}>Download ${file}<//>`}>
    <p class="sf-how">To use it, tell your AI: <b>"apply my style file ${x.name} to this edit"</b>.</p>
    <pre class="sf-code" id="style-file-code">${x.code}</pre>
  <//>`;
}

function AssetCard({ x, onOpen, onFav, onTrash }) {
  const busy = BUSY.includes(x.status), failed = x.status === "failed";
  const len = (x.type === "video" || x.type === "audio") && x.seconds ? fmtLen(x.seconds) : null;
  return html`<div class=${"axa as-card t-" + x.type + (busy ? " busy" : "") + (failed ? " failed" : "")} data-asset=${x.id} data-type=${x.type} role="button" tabindex="0" aria-label=${x.name} onClick=${onOpen} onKeyDown=${(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}>
    <div class="axa-th"><${AssetThumb} x=${x} />
      <button class=${"axa-fav" + (x.favorite ? " on" : "")} type="button" data-fav=${x.id} aria-pressed=${x.favorite} aria-label=${x.favorite ? "Remove from favourites" : "Add to favourites"} onClick=${(e) => { e.stopPropagation(); onFav(); }}><${FavHeart} on=${x.favorite} size=${15} /></button>
      ${len && html`<span class="dur">${len}</span>`}</div>
    <div class="axa-m"><b>${x.name}</b><small>${TYPE_LABEL[x.type]}${x.size ? " · " + x.size : ""}</small></div>
  </div>`;
}

// One audio player for the Audio tab: the row that plays shows Pause; the others follow along (listeners).
let player = null;
const listeners = new Set();

function playSound(x) {
  if (!x.url) return;
  if (player && player.dataset.id === x.id && !player.paused) { player.pause(); listeners.forEach((f) => f()); return; }
  if (!player) { player = new Audio(); ["play", "pause", "ended"].forEach((ev) => player.addEventListener(ev, () => listeners.forEach((f) => f()))); }
  player.dataset.id = x.id; player.src = x.url; player.play().catch(() => {}); listeners.forEach((f) => f());
}
/** The sound playing now (its id), or null. */
const playing = () => (player && !player.paused && !player.ended ? player.dataset.id || null : null);
function usePlaying() { const [, set] = useState(0); useEffect(() => { const f = () => set((n) => n + 1); listeners.add(f); return () => listeners.delete(f); }, []); return playing(); }

function AudioRow({ x, onFav, onTrash, onRename }) {
  const now = usePlaying(); const on = now === x.id; const busy = BUSY.includes(x.status);
  const [edit, setEdit] = useState(null);
  return html`<div class=${"as-row" + (on ? " on" : "")} data-asset=${x.id} data-type="audio">
    <button class="as-play" data-play=${x.id} aria-label=${on ? "Pause " + x.name : "Play " + x.name} disabled=${!x.url} onClick=${() => playSound(x)}>${busy ? html`<span class="spin" />` : html`<${Icon} name=${on ? "pause" : "play"} size="16" />`}</button>
    <div class="grow col" style="gap:2px;min-width:0">${edit != null
      ? html`<form onSubmit=${(e) => { e.preventDefault(); onRename(edit); setEdit(null); }}><input class="input sm" value=${edit} aria-label="Name" autoFocus onInput=${(e) => setEdit(e.target.value)} onBlur=${() => setEdit(null)} onKeyDown=${(e) => e.key === "Escape" && setEdit(null)} /></form>`
      : html`<b class="ell" onDblClick=${() => setEdit(x.name)} title="Double-click to rename">${x.name}</b>`}
      <span class="t-small muted">${x.status === "failed" ? x.error || "Could not be read" : busy ? "Preparing…" : `${fmtLen(x.seconds || 0)} · ${fmtAgo(x.at)}${x.size ? " · " + x.size : ""}`}</span></div>
    <button class=${"as-act" + (x.favorite ? " on" : "")} data-fav=${x.id} aria-pressed=${x.favorite} aria-label=${x.favorite ? "Remove from favorites" : "Add to favorites"} onClick=${onFav}><${FavHeart} on=${x.favorite} size=${14} /></button>
    <button class="as-act" data-trash=${x.id} aria-label=${"Delete " + x.name} title="Move to the Trash" onClick=${onTrash}><${Icon} name="trash" size="14" /></button>
  </div>`;
}

function TrashRow({ x, onRestore, onDelete }) {
  return html`<div class="as-row trash" data-asset=${x.id} data-type=${x.type}>
    <div class="as-mini"><${AssetThumb} x=${x} /></div>
    <div class="grow col" style="gap:2px;min-width:0"><b class="ell">${x.name}</b>
      <span class="t-small muted"><span class="as-tag">${TYPE_LABEL[x.type]}</span> ${x.daysLeft != null ? (x.daysLeft <= 1 ? "Goes for good today" : `${x.daysLeft} days left`) : ""}</span></div>
    <${Btn} kind="ghost" size="sm" icon="undo" data-restore=${x.id} onClick=${onRestore}>Restore<//>
    <${Btn} kind="quiet" size="sm" icon="trash" data-forever=${x.id} aria-label=${"Delete " + x.name + " for good"} title="Delete for good" onClick=${onDelete} />
  </div>`;
}

/** A picture or element, big: rename, favorite, delete. */
function AssetViewer({ x, onClose, onFav, onTrash, onRename }) {
  const [name, setName] = useState(x.name);
  useEffect(() => setName(x.name), [x.name]);
  const save = () => { if (name.trim() && name.trim() !== x.name) onRename(name.trim()); };
  return html`<${Modal} title=${TYPE_LABEL[x.type]} onClose=${onClose} wide footer=${html`
      <${Btn} kind="ghost" icon="trash" id="viewer-trash" onClick=${() => onTrash(x)}>Delete<//>
      <div class="grow" />
      <${Btn} kind=${x.favorite ? "secondary" : "ghost"} id="viewer-fav" onClick=${() => onFav(x)}><${FavHeart} on=${x.favorite} />${x.favorite ? "Favorite" : "Add to favorites"}<//>`}>
    <div class="col" style="gap:12px">
      <div class=${"as-view" + (x.type === "element" ? " checker" : "")} id="asset-view">${x.thumb ? html`<img src=${x.type === "element" ? x.thumb : x.thumb} alt=${x.name} />` : html`<${Icon} name=${TYPE_ICON[x.type]} size="40" />`}</div>
      <form class="row" style="gap:8px" onSubmit=${(e) => { e.preventDefault(); save(); }}><input class="input grow" id="asset-name" aria-label="Name" value=${name} onInput=${(e) => setName(e.target.value)} onBlur=${save} /></form>
      <p class="t-small muted" id="asset-info">${[x.width && x.height ? `${x.width} x ${x.height}` : "", x.size, fmtAgo(x.at)].filter(Boolean).join(" · ")}</p>
      ${x.type === "element" && html`<p class="t-small muted">Add it in the editor's Media panel, or ask your AI: "put my ${x.name} logo in the corner".</p>`}
    </div>
  <//>`;
}
