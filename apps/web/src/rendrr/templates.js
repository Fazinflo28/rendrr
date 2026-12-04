/* ===================== motion templates ===================== */
// A motion-graphic video kept as a template: its design (colours, type, cards), its motion (word timing, easings,
// morphs) and its camera, with a slot for every word, picture and colour. /templates lists Rendrr's and yours;
// /templates/:id shows how it is built and Recreate makes an edit from it with your words, pictures and colours.
// A whole new video in the same design and motion is made by your AI (the prompt to send is on the page).
import { useState, useEffect, useRef, html, Icon, Btn, Field, useToast, useAsync, Async, EmptyState, Skeleton, MasonrySkeleton, Masonry, copyText, useNav, useApp } from "./ui";
import { api } from "./api";
import { NewProjectModal, ExploreFeed } from "./screens";
import { Marquee } from "./launch";
import { SfIcon } from "./sfIcons";
import { AppIcon } from "./logo";

const IMG_MAX_W = 1280;
// A picture the user picks, made small enough for the template (about 1280 px wide JPEG; PNG kept for a logo).
function readPicture(file, keepAlpha) {
  return new Promise((ok, fail) => {
    if (!/^image\//.test(file.type)) { fail(new Error("Pick a picture (PNG, JPEG or WebP).")); return; }
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => {
      const s = Math.min(1, IMG_MAX_W / im.naturalWidth); const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * s)); c.height = Math.max(1, Math.round(im.naturalHeight * s));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      ok(keepAlpha ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.8));
    };
    im.onerror = () => { URL.revokeObjectURL(url); fail(new Error("That picture could not be read.")); };
    im.src = url;
  });
}

const swatches = (spec) => {
  const d = spec.design || {}; const acc = Array.isArray(d.accent) ? d.accent : [];
  return [d.bg, d.ink, d.muted, ...acc, d.brand].filter((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c));
};

function TemplateCard({ t, onOpen }) {
  const sw = swatches(t.spec);
  return html`<button class="mt-card" data-template=${t.id} onClick=${() => onOpen(t)}>
    <div class="mt-art" style=${{ background: `linear-gradient(135deg, ${sw[3] || "#EE4F8C"}, ${sw[4] || "#B13FD9"})` }}>
      <span class="mt-len">${Math.round(t.seconds)}s</span>
      <span class="mt-name-big">${t.name}</span>
    </div>
    <div class="mt-meta"><b>${t.name}</b><span class="t-small muted">${t.builtin ? "Rendrr" : "Yours"} · ${t.spec.scenes?.length || 0} scenes · ${t.spec.slots.length} things to swap</span></div>
  </button>`;
}

/** The strip on Explore's Rendrr presets side. */
export function MotionTemplatesStrip() {
  const { go } = useNav();
  const q = useAsync(() => api.listTemplates(), []);
  if (!q.data?.length) return null;
  return html`<section class="mt-strip" id="motion-templates">
    <div class="row between"><div><h2 class="t-h3">Motion templates</h2><p class="t-small muted">Swap the words, pictures and colours, or make a new video with the same animations.</p></div>
      <${Btn} size="sm" kind="secondary" onClick=${() => go("/templates")}>See all<//></div>
    <div class="mt-row">${q.data.slice(0, 6).map((t) => html`<${TemplateCard} key=${t.id} t=${t} onOpen=${() => go("/templates/" + t.id)} />`)}</div>
  </section>`;
}

/* ---------- /templates, as the mock: Rendrr templates or Community templates, a row of kinds, then a wall of cards
 * (Rendrr chip, Free, and on hover the name, kind and "Use template"). Rendrr's side is its presets and motion
 * templates; the community side is the published gallery with its own recreate, buy and viewer. ---------- */
const TPL_CATS = [
  ["all", "All", null, null],
  ["talking-head", "Talking head", "Talking heads", ["talking-head", "greenscreen"]],
  ["ads", "Ads", "Short-form ads", ["ugc-ad", "cinematic", "before-after"]],
  ["podcast", "Podcast", "Podcasts", ["podcast-clip"]],
  ["clipping", "Clipping", "Clipping", ["clipping", "listicle", "tier-ranking"]],
  ["motion", "Motion graphics", "2D animation", ["motion-graphics", "slideshow"]],
  ["ugc", "UGC", "UGC", ["ugc-ad", "text-story"]],
  ["documentary", "Documentary", "Documentary", ["documentary", "news"]],
  ["tutorials", "Screen tutorials", "Screen tutorials", ["tutorial"]],
  ["brainrot", "Brainrot", "Brainrot", ["brainrot", "split-screen"]],
];
const catOf = (type) => TPL_CATS.find((c) => c[3]?.includes(type))?.[1] || "Template";
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(n || 0));
const TG_SRC = [["r", "Rendrr templates"], ["c", "Community templates"]];

function TplToggle({ value, onChange }) {
  const ref = useRef(null); const [ind, setInd] = useState(null);
  useEffect(() => { const b = ref.current?.querySelector("button.on"); if (b) setInd({ x: b.offsetLeft, w: b.offsetWidth }); }, [value]);
  return html`<div class="tpl-tg" id="tplTg" role="tablist" aria-label="Template source" ref=${ref}>
    <span class="ind" style=${ind ? { width: ind.w + "px", translate: ind.x + "px", opacity: 1 } : { opacity: 0 }} />
    ${TG_SRC.map(([k, l]) => html`<button key=${k} type="button" role="tab" data-s=${k} aria-selected=${value === k} class=${value === k ? "on" : ""} onClick=${() => onChange(k)}>${k === "r" ? html`<${AppIcon} size=${20} lime />` : html`<${Icon} name="usersThree" size="16" />`}${l}</button>`)}
  </div>`;
}

// One Rendrr template: a black frame (a sample, no video file yet), the Rendrr chip, Free, then name, kind and the button.
function TplCard({ x, onUse }) {
  const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5" }[x.ori] || "9 / 16";
  return html`<div class="crt-v tpx" data-tpl=${x.id} data-ori=${x.ori} data-sz=${x.ori === "16:9" ? "s" : x.ori === "1:1" ? "l" : undefined} style=${{ aspectRatio: ar }} role="button" tabindex="0" aria-label=${x.name} onClick=${onUse} onKeyDown=${(e) => e.target === e.currentTarget && e.key === "Enter" && onUse()}>
    <div class="ph" />
    <span class="crx-who"><i class="crt-av rl"><${AppIcon} size=${26} lime /></i><span>Rendrr</span></span>
    <span class="tpx-pr free">Free</span>
    <div class="crt-vt"><b>${x.name}</b><small>${x.kind}${x.uses ? " · " + fmtN(x.uses) + " videos" : ""}</small></div>
    <button type="button" class="crt-rec" onClick=${(e) => { e.stopPropagation(); onUse(); }}>Use template</button>
  </div>`;
}

export function TemplatesPage({ creators }) {
  const { go } = useNav(); const { requireUser } = useApp();
  const [src, setSrc] = useState(() => (creators ? "cr" : typeof window !== "undefined" && new URL(window.location.href).searchParams.get("src") === "community" ? "c" : "r"));
  const [cat, setCat] = useState("all"); const [style, setStyle] = useState(null);
  const sq = useAsync(() => api.listStyles().catch(() => []), []);
  const mq = useAsync(() => api.listTemplates().catch(() => []), []);
  // How many published videos used each preset (as Explore counts them).
  const cq = useAsync(() => api.listGallery().then((l) => { const m = {}; for (const g of l || []) if (g.styleId) m[g.styleId] = (m[g.styleId] || 0) + 1; return m; }).catch(() => ({})), []);
  useEffect(() => { if (src === "cr") return; if (creators) { go(src === "c" ? "/templates?src=community" : "/templates"); return; } const u = new URL(window.location.href); if (src === "c") u.searchParams.set("src", "community"); else u.searchParams.delete("src"); window.history.replaceState(null, "", u); }, [src]);
  const counts = cq.data || {};
  const items = [
    ...(sq.data || []).filter((s) => !s.mine).map((s) => ({ id: "s:" + s.id, kind: catOf(s.type), type: s.type, name: s.name, ori: s.ori?.[0] || "9:16", uses: counts[s.id], use: () => requireUser(() => setStyle(s.id)) })),
    ...(mq.data || []).map((t) => ({ id: "t:" + t.id, kind: "Motion graphics", type: "motion-graphics", name: t.name, ori: t.spec?.aspect || "16:9", use: () => go("/templates/" + t.id) })),
  ];
  const c = TPL_CATS.find((k) => k[0] === cat); const shown = cat === "all" ? items : items.filter((x) => c[3].includes(x.type));
  const loading = sq.status === "loading" || mq.status === "loading";
  return html`<div class="page wide tpl-page" id="templates-page">
    ${creators ? html`<h1 class="sr-only">By creator</h1>` : html`<div class="ex-h tpl-h"><h1 class="sr-only">Templates</h1><${TplToggle} value=${src} onChange=${setSrc} /></div>`}
    ${src === "r" ? html`
      <div class="exp" id="tpPills"><${Marquee} className="exp-mq" label="Kinds of template">${(dup) => TPL_CATS.map(([k, l, ic]) => html`<button key=${k + dup} type="button" role="tab" data-k=${k} tabindex=${dup ? -1 : undefined} aria-hidden=${dup || undefined} aria-selected=${cat === k} class=${cat === k ? "on" : ""} onClick=${() => setCat(k)}>${ic ? html`<${SfIcon} name=${ic} />` : html`<${Icon} name="grid" size="22" />`}${l}</button>`)}<//></div>
      ${loading ? html`<${MasonrySkeleton} n=${15} />` : shown.length ? html`<div class="crx-g tpx-g" id="tpxG"><${Masonry} items=${shown} oriOf=${(x) => x.ori} colWidth=${200} gap=${12} cols=${5} render=${(x) => html`<${TplCard} key=${x.id} x=${x} onUse=${x.use} />`} /></div>`
        : html`<${EmptyState} icon="sparkles" title="No templates of this kind yet" text="Pick another kind, or see the community's." action=${html`<${Btn} kind="secondary" onClick=${() => setSrc("c")}>Community templates<//>`} />`}`
      : src === "cr" ? html`<div class="tpl-comm" id="by-creator"><${ExploreFeed} byCreator title="By creator" /></div>`
      : html`<div class="tpl-comm"><${ExploreFeed} embedded title="Community templates" /></div>`}
    ${style && html`<${NewProjectModal} styleId=${style} onClose=${() => setStyle(null)} onCreated=${(p) => { setStyle(null); go("/editor/" + p.id); }} />`}
  </div>`;
}

function SlotInput({ s, value, onChange }) {
  const toast = useToast();
  const id = "slot-" + s.id;
  if (s.type === "color") return html`<${Field} id=${id} label=${s.label}><div class="row" style="gap:8px"><input id=${id} type="color" class="mt-color" value=${value || s.default || "#000000"} onInput=${(e) => onChange(e.target.value.toUpperCase())} /><span class="t-small muted">${(value || s.default || "").toUpperCase()}</span></div><//>`;
  if (s.type === "image") {
    const pick = async (e) => { const f = e.target.files?.[0]; if (!f) return; try { onChange(await readPicture(f, s.id === "logo")); } catch (er) { toast(er.message); } };
    const shown = value && value.startsWith("data:image/") ? value : null;
    return html`<${Field} id=${id} label=${s.label} hint=${s.video ? "A picture, or the id of a video in your library (it plays full screen)." : "A picture from your computer, a link to one, or a library picture's id."}>
      <div class="mt-pic">${shown ? html`<img src=${shown} alt="" />` : html`<span class="mt-pic-empty"><${Icon} name="image" size="18" /></span>`}
        <div class="col" style="gap:6px;flex:1"><input id=${id} class="input sm" placeholder="https://… or a library id" value=${shown ? "" : value || ""} onInput=${(e) => onChange(e.target.value.trim())} />
          <div class="row" style="gap:8px"><label class="btn sm secondary mt-file">Upload<input type="file" accept="image/*" onChange=${pick} hidden /></label>${value ? html`<button class="btn sm ghost" onClick=${() => onChange("")}>Clear</button>` : null}</div></div></div><//>`;
  }
  const long = (s.maxChars || 0) > 44;
  return html`<${Field} id=${id} label=${s.label} hint=${s.maxChars ? `${(value ?? s.default ?? "").length}/${s.maxChars}` : null}>
    ${long ? html`<textarea id=${id} class="input" rows="2" maxlength=${s.maxChars} placeholder=${s.default || ""} value=${value ?? ""} onInput=${(e) => onChange(e.target.value)} />`
      : html`<input id=${id} class="input" maxlength=${s.maxChars} placeholder=${s.default || ""} value=${value ?? ""} onInput=${(e) => onChange(e.target.value)} />`}<//>`;
}

export function TemplatePage({ id }) {
  const { go } = useNav(); const toast = useToast(); const { requireUser } = useApp();
  const q = useAsync(() => api.getTemplate(id), [id]);
  const [vals, setVals] = useState({}); const [busy, setBusy] = useState(false); const [about, setAbout] = useState("");
  useEffect(() => { setVals({}); }, [id]);
  const set = (k, v) => setVals((o) => ({ ...o, [k]: v }));
  const recreate = () => requireUser(async () => {
    if (busy) return; setBusy(true);
    try {
      const slots = Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== "" && v != null));
      const r = await api.recreateTemplate(id, { slots });
      toast("Made your edit. Render it to see the video."); go("/editor/" + r.projectId);
    } catch (e) { toast(e.message); setBusy(false); }
  });
  const prompt = (t) => `Make a new motion-graphic video with the Rendrr template ${t.id} ("${t.name}"): keep its design, animations and camera moves (create_graphic with template and templateFrom "${t.id}"), then recreate it (create_project templateId). The video is about: ${about || "<what it is about>"}.`;
  return html`<div class="page wide">
    <${Async} q=${q} skeleton=${html`<${Skeleton} h=${300} />`}>${(t) => {
      const groups = { text: t.spec.slots.filter((s) => s.type === "text"), image: t.spec.slots.filter((s) => s.type === "image"), color: t.spec.slots.filter((s) => s.type === "color") };
      const sw = swatches(t.spec);
      return html`<div class="col" style="gap:20px">
        <div class="page-head"><div><button class="btn ghost sm" onClick=${() => go("/templates")}><${Icon} name="arrow-left" size="14" />Templates</button>
          <h1 class="t-title">${t.name}</h1><p class="muted">${t.description}</p></div>
          <${Btn} kind="primary" id="template-recreate" disabled=${busy} onClick=${recreate}>${busy ? "Making your edit…" : "Recreate"}<//></div>
        <div class="mt-detail">
          <div class="col" style="gap:16px">
            <section class="card mt-sec"><h2 class="t-h3">Design</h2>
              <div class="row" style="gap:8px;flex-wrap:wrap">${sw.map((c) => html`<span class="mt-sw" title=${c} style=${{ background: c }} />`)}</div>
              <p class="t-small muted">${t.text.split("\n").find((l) => l.startsWith("DESIGN:"))?.slice(8) || ""}</p></section>
            <section class="card mt-sec"><h2 class="t-h3">Motion and camera</h2>
              <ul class="mt-list">${t.text.split("\n").filter((l) => /^(WORDS|MOTION|CAMERA|SOUND):/.test(l)).map((l) => html`<li>${l.replace(/^(\w+):\s*/, "")}</li>`)}</ul></section>
            <section class="card mt-sec"><h2 class="t-h3">Scenes</h2>
              <ol class="mt-scenes">${(t.spec.scenes || []).map((s) => html`<li><span class="mt-at">${s.start.toFixed(1)}s</span><span>${s.what}</span></li>`)}</ol></section>
            ${t.spec.elements?.length ? html`<section class="card mt-sec"><h2 class="t-h3">Elements</h2>
              <ul class="mt-list">${t.spec.elements.map((l) => html`<li>${l}</li>`)}</ul></section>` : null}
            <section class="card mt-sec" id="template-code"><div class="row between"><h2 class="t-h3">Code</h2>
              <${Btn} size="sm" kind="secondary" icon="copy" onClick=${() => { copyText(JSON.stringify(t.spec, null, 2)); toast("Code copied"); }}>Copy the code<//></div>
              <p class="t-small muted">Every element, keyframe, ease, colour and timing of this video as code. Anyone can read and copy it, and any AI can recreate the video from it.${t.source === "reference" ? " Broken down from a reference video." : ""}</p>
              <details><summary class="t-small">Show the code</summary><pre class="mt-code">${JSON.stringify(t.spec, null, 2)}</pre></details></section>
            <section class="card mt-sec"><h2 class="t-h3">A new video in this style</h2>
              <p class="t-small muted">Your AI writes new scenes that keep this template's design, animations and camera. Say what the video is about, then send the prompt to Claude or ChatGPT with Rendrr connected.</p>
              <textarea class="input" rows="2" id="template-about" placeholder="What the new video is about" value=${about} onInput=${(e) => setAbout(e.target.value)} />
              <div class="row"><${Btn} size="sm" kind="secondary" icon="copy" onClick=${() => { copyText(prompt(t)); toast("Prompt copied"); }}>Copy the prompt<//></div></section>
          </div>
          <section class="card mt-sec mt-form"><h2 class="t-h3">Swap the assets</h2><p class="t-small muted">Leave a field empty to keep the template's.</p>
            ${groups.text.length ? html`<h3 class="t-small mt-group">Words</h3>${groups.text.map((s) => html`<${SlotInput} key=${s.id} s=${s} value=${vals[s.id]} onChange=${(v) => set(s.id, v)} />`)}` : null}
            ${groups.image.length ? html`<h3 class="t-small mt-group">Pictures and videos</h3>${groups.image.map((s) => html`<${SlotInput} key=${s.id} s=${s} value=${vals[s.id]} onChange=${(v) => set(s.id, v)} />`)}` : null}
            ${groups.color.length ? html`<h3 class="t-small mt-group">Colours</h3>${groups.color.map((s) => html`<${SlotInput} key=${s.id} s=${s} value=${vals[s.id]} onChange=${(v) => set(s.id, v)} />`)}` : null}
            <${Btn} kind="primary" disabled=${busy} onClick=${recreate}>${busy ? "Making your edit…" : "Recreate"}<//>
          </section>
        </div>
      </div>`; }}<//>
  </div>`;
}
