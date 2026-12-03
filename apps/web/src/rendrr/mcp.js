/**
 * The top of /connect, as in the mock: Claude / ChatGPT / Gemini tabs, the "Edit videos in Claude with Rendrr" hero
 * over a sweeping code grid, the 3D prompt carousel and the "One tap features" list. Every button does something real:
 * "Add Rendrr to …" copies the user's own connector URL and opens that app's connector settings, "Try in …" opens the
 * app with the prompt, "Copy prompt" copies it. Video spots are samples, so they stay black.
 */
import { useState, useEffect, useMemo, useRef, html, copyText, useToast } from "./ui";
import { RI } from "./rendrrIcons";

export const AGENTS = {
  claude: { n: "Claude", ic: "ag-claude", bg: "#d97757", fg: "#fff", add: "https://claude.ai/settings/connectors", try: (p) => "https://claude.ai/new?q=" + encodeURIComponent(p),
    how: (u) => [html`Open Claude settings, then Connectors.`, html`Choose <b>Add custom connector</b> and paste <code>${u}</code>.`, html`Sign in to Rendrr when asked. Done.`] },
  chatgpt: { n: "ChatGPT", ic: "ag-gpt", bg: "#fff", fg: "#000", add: "https://chatgpt.com/#settings/Connectors", try: (p) => "https://chatgpt.com/?q=" + encodeURIComponent(p),
    how: (u) => [html`Open ChatGPT settings, then Apps. Turn on Developer mode under Advanced if you do not see Create.`, html`Choose <b>Create</b>, name it Rendrr and paste <code>${u}</code>.`, html`Sign in to Rendrr when asked. Done.`] },
  gemini: { n: "Gemini", ic: "ag-gem", bg: "#1b1d22", fg: "#8ab4f8", soon: true, try: () => "https://gemini.google.com/app",
    how: () => [html`Gemini cannot add a custom connector yet.`, html`Use Claude or ChatGPT for now. We will turn Gemini on here the day it can.`] },
};
const AG_KEYS = ["claude", "chatgpt", "gemini"];

// The carousel: name, icon, prompt, tags.
const FLOW = [
  ["Cut silences", "cut", "cut every pause, um and false start from my talking head. Keep breaths, never cut mid word, and show me the cuts before you render.", ["Talking head", "Podcast"]],
  ["Auto captions", "cc", "add big pop captions to this video. Two words at a time, centred about 65% down, the spoken word lights up in lime.", ["Captions", "Shorts"]],
  ["B-roll on the words", "film", "add b-roll from my Drive folder. Start each clip on the exact word, keep it moving, never repeat a clip and no flashes back to my face between clips.", ["B-roll", "Ads"]],
  ["Make shorts", "phone", "cut this 40 minute podcast into 10 shorts. Find the strongest hooks, reframe to 9:16 on whoever is talking and add captions.", ["Shorts", "9:16"]],
  ["Match a look", "wand", "grade every clip to match this photo. Warm shadows, soft highlights, keep skin tones natural.", ["Color", "Any video"]],
  ["Motion graphics", "spark", "add kinetic titles on the key phrases, a lower third on my name and a logo sting at the end in my brand colours.", ["Graphics", "SaaS"]],
];
// The round tabs above the carousel and the card each one opens.
const DEMOS = [["Cut silences", 1, 0], ["Captions", 1, 1], ["Make shorts", 1, 3], ["B-roll", 0, 2], ["Match a reference", 0, 4]];

const CATS = [["all", "Popular", "bolt"], ["edit", "Editing", "cut"], ["cap", "Captions", "cc"], ["short", "Shorts", "phone"], ["broll", "B-roll", "film"], ["gfx", "Graphics", "wand"], "hr", ["review", "Review", "users"], ["export", "Export", "upload"], "hr", ["slash", "Slash commands", "dots"]];
// name, category, slash command, new, description, caption words (the middle one lights up), prompt
const FEATS = [
  ["Cut silences", "edit", "cut-silences", 1, "Remove long pauses and dead air. Keeps your breaths so it never sounds chopped.", ["NO", "DEAD", "AIR"], "cut the silences from my latest video and keep the breaths."],
  ["Remove fillers", "edit", "fillers", 1, "Find every um, uh and false start, and cut them on the word, never mid word.", ["UM", "GONE"], "remove every um, uh and false start from my latest video."],
  ["Captions", "cap", "captions", 0, "Big centred captions in one style, with the spoken word lit up in lime.", ["READ", "ALONG"], "add big centred captions to my latest video, the spoken word in lime."],
  ["Make shorts", "short", "shorts", 1, "Pick the best moments from a long video and turn each into a captioned 9:16 short.", ["BEST", "MOMENTS"], "turn my latest long video into captioned 9:16 shorts."],
  ["Reframe", "short", "reframe", 0, "Turn a wide video into 9:16 or 1:1 and keep the speaker centred.", ["STAY IN", "FRAME"], "reframe my latest video to 9:16 and keep me centred."],
  ["B-roll", "broll", "broll", 0, "Find stock clips for what you say and drop them in on the right words.", ["SHOW", "IT"], "add b-roll to my latest video on the right words."],
  ["Motion graphics", "gfx", "graphics", 1, "Titles, lower thirds and animated callouts made for your video.", ["TITLE", "CARDS"], "add titles and a lower third to my latest video."],
  ["Match a reference", "edit", "reference", 0, "Copy the pace, cuts and caption look of a video you like.", ["SAME", "FEEL"], "match the pace, cuts and captions of this reference video with my footage."],
  ["Review comments", "review", "comments", 0, "Read your client's comments, fix each one, then send a new preview.", ["NOTES", "DONE"], "read my client's comments on my latest project and fix each one."],
  ["Export to Drive", "export", "export", 0, "Render the final video and save it straight to a Google Drive folder.", ["READY TO", "POST"], "render the final of my latest project and save it to Google Drive."],
];

// The hero's background: rows of 0 1 + / . in repeating patterns, a few rows scrambled, as in the mock.
function gridText() {
  const pats = [" 01+/", " 0+ 1", ".0 1 ", "/0  .", "0+.1/", " +0/1", "......", "/.  0", "1.+ /", "0./+1", "  01+", ". 1 0", "+  ./", " 1/0+", " 1 +0", ".10  "];
  let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  return Array.from({ length: 26 }, (_, r) => {
    const p = pats[r % pats.length]; let row = p.repeat(Math.ceil(240 / p.length)).slice(0, 240);
    if (r % 3 === 0) row = row.split("").map((ch) => (ch !== " " && rnd() < 0.25 ? "01+/."[Math.floor(rnd() * 5)] : ch)).join("");
    return row;
  }).join("\n");
}

const Cap = ({ w }) => html`<div class="capline">${w.map((x, i) => html`<span key=${i} class=${i === 1 ? "on" : ""}>${x}</span>`)}</div>`;

function Flow({ ag, i, setI }) {
  const toast = useToast(); const A = AGENTS[ag]; const n = FLOW.length; const sx = useRef(null);
  const go = (k) => setI(((k % n) + n) % n);
  const pos = (k) => { let d = k - i; if (d > n / 2) d -= n; if (d < -n / 2) d += n; return d; };
  const st = (d) => {
    const a = Math.abs(d), s = Math.sign(d);
    if (d === 0) return { zIndex: 10, transform: "translateX(0) translateZ(0) rotateY(0)", opacity: 1, filter: "none" };
    return { zIndex: 10 - a, transform: `translateX(${d * 78}%) translateZ(${-260 * a}px) rotateY(${-38 * s}deg) scale(${a === 1 ? 0.92 : 0.8})`, opacity: a === 1 ? 0.55 : 0, filter: "brightness(.55) saturate(.8)", pointerEvents: a === 1 ? undefined : "none" };
  };
  return html`<section class="mf inhero" id="mcpFlow">
    <div class="mf-ft" role="tablist" aria-label="What to try">${FLOW.map((f, k) => html`<button key=${k} type="button" role="tab" aria-selected=${k === i} class=${k === i ? "on" : ""} onClick=${() => go(k)}><${RI} n=${f[1]} />${f[0]}</button>`)}</div>
    <div class="mf-st" onPointerDown=${(e) => { sx.current = e.clientX; }} onPointerUp=${(e) => { if (sx.current == null) return; const d = e.clientX - sx.current; sx.current = null; if (Math.abs(d) > 50) go(i + (d < 0 ? 1 : -1)); }}>
      <button class="mf-ar p" type="button" aria-label="Previous" onClick=${() => go(i - 1)}><${RI} n="chevl" /></button>
      <button class="mf-ar n" type="button" aria-label="Next" onClick=${() => go(i + 1)}><${RI} n="chev" /></button>
      ${FLOW.map((f, k) => { const d = pos(k); const p = "@Rendrr " + f[2]; return html`<div key=${k} class=${"mf-c" + (d === 0 ? " on" : "")} style=${st(d)} aria-hidden=${d !== 0} onClick=${() => d !== 0 && go(k)}>
        <div class="ph"></div><span class="mf-gl"></span>
        <div class="mf-in"><h3>${f[0]}</h3><p><b>@Rendrr</b> ${f[2]}</p>
          <div class="bt"><a class="mf-try" href=${A.try(p)} target="_blank" rel="noopener" tabindex=${d === 0 ? undefined : -1}><${RI} n=${A.ic} /><span>Try in ${A.n}</span></a><button class="mf-cp" type="button" tabindex=${d === 0 ? undefined : -1} onClick=${(e) => { e.stopPropagation(); copyText(p, toast); }}><${RI} n="copy" />Copy prompt</button></div>
          <div class="mf-tg">${f[3].map((t) => html`<span key=${t}>${t}</span>`)}</div></div></div>`; })}
    </div></section>`;
}

function Features({ ag }) {
  const toast = useToast(); const A = AGENTS[ag];
  const [c, setC] = useState("all"); const [q, setQ] = useState("");
  const list = useMemo(() => { const s = q.trim().toLowerCase(); return FEATS.filter((f) => (c === "all" || c === "slash" || f[1] === c) && (!s || (f[0] + " " + f[2] + " " + f[4]).toLowerCase().includes(s))); }, [c, q]);
  const cat = (k) => CATS.find((x) => x !== "hr" && x[0] === k) || [k, "", "bolt"];
  return html`<div class="feat-wrap">
    <div class="feat-head"><h3>One tap features for ${A.n}</h3><span class="n">${list.length}</span></div>
    <aside class="fside">
      <label class="fsearch"><${RI} n="search" /><input type="search" placeholder="Search features" aria-label="Search features" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
      <div class="fcats">${CATS.map((x, k) => x === "hr" ? html`<hr key=${k} />` : html`<button key=${x[0]} class="fcat" type="button" aria-pressed=${c === x[0]} onClick=${() => setC(x[0])}><span class="tile-ic ti-dark"><${RI} n=${x[2]} /></span>${x[1]}</button>`)}</div>
    </aside>
    <div class="flist" key=${c + "|" + q}>${list.length ? list.map((f, k) => { const p = "@Rendrr " + f[6]; return html`<div key=${f[2]} class="frow" style=${{ animationDelay: k * 50 + "ms" }}>
      <div class="med"><div class="ph"></div><${Cap} w=${f[5]} /></div>
      <div class="tx"><h4>${f[0]}${f[3] ? html`<span class="tag t-lime"><span>New</span></span>` : null}</h4><p>${f[4]}</p>
        <div class="tagrow"><button type="button" class="chip2" title="Copy the slash command" onClick=${() => copyText("/" + f[2], toast)}><span class="sl">/</span>${f[2]}</button><span class="chip2"><${RI} n=${cat(f[1])[2]} />${cat(f[1])[1]}</span></div>
        <div class="acts"><a class="btn sm b-white" href=${A.try(p)} target="_blank" rel="noopener"><${RI} n=${A.ic} />Try in ${A.n}</a><button class="btn sm b-quiet" type="button" onClick=${() => copyText(p, toast)}><${RI} n="copy" />Copy prompt</button></div></div></div>`; }) : html`<p class="fnone">Nothing matches “${q}”.</p>`}</div>
  </div>`;
}

/** ag / setAg: the AI picked in the tabs (shared with the connector card below). url: the user's connector URL. */
export function McpShowcase({ ag, setAg, url }) {
  const toast = useToast(); const A = AGENTS[ag];
  const [how, setHow] = useState(false); const [fi, setFi] = useState(0);
  const grid = useMemo(gridText, []);
  const tabs = useRef(null); const [ind, setInd] = useState(null);
  useEffect(() => { const b = tabs.current?.querySelector(`[data-ag="${ag}"]`); if (b) setInd({ width: b.offsetWidth + "px", translate: b.offsetLeft + "px" }); }, [ag]);
  useEffect(() => { const f = () => { const b = tabs.current?.querySelector(`[data-ag="${ag}"]`); if (b) setInd({ width: b.offsetWidth + "px", translate: b.offsetLeft + "px" }); }; addEventListener("resize", f); return () => removeEventListener("resize", f); }, [ag]);
  const u = url || "https://mcp.rendrr.live";
  const add = () => {
    if (A.soon) { setHow(true); return; }
    copyText(u, toast); window.open(A.add, "_blank", "noopener"); setHow(true);
  };
  const demoOn = DEMOS.findIndex((d) => d[2] === fi);
  return html`<div class="cn-stage" style=${{ "--agbg": A.bg, "--agfg": A.fg }}>
    <div class="cn-tabs" role="tablist" aria-label="AI app" ref=${tabs}>${ind && html`<span class="ind" style=${ind} />`}${AG_KEYS.map((k) => html`<button key=${k} class="cn-tab" role="tab" type="button" data-ag=${k} aria-selected=${ag === k} onClick=${() => setAg(k)}><${RI} n=${AGENTS[k].ic} />${AGENTS[k].n}</button>`)}</div>
    <div class="cn-hero">
      <div class="cgrid" aria-hidden="true">${grid}</div>
      <h1 class="caps"><span class="lime-t">Edit videos</span><br />in <span class="glyph"><${RI} n=${A.ic} /></span>${A.n} with Rendrr</h1>
      <div class="row"><button class="btn lg b-white" type="button" id="cn-add" onClick=${add}><${RI} n=${A.ic} /><span>${A.soon ? `${A.n} is coming soon` : `Add Rendrr to ${A.n}`}</span></button><button class="btn lg b-quiet" type="button" aria-expanded=${how} onClick=${() => setHow(!how)}>How to connect?</button></div>
      <div class=${"howto" + (how ? " open" : "")}><div><ol>${A.how(u).map((x, k) => html`<li key=${k}>${x}</li>`)}</ol></div></div>
    </div>
    <div class="cn-demo">
      <div class="demo-tabs" role="tablist" aria-label="Examples">${DEMOS.map((d, k) => html`<button key=${k} class="dtab" role="tab" type="button" aria-selected=${k === demoOn} onClick=${() => setFi(d[2])}><span class="ph"></span>${d[0]}${d[1] ? html`<span class="tag t-lime"><span>New</span></span>` : null}</button>`)}</div>
      <${Flow} ag=${ag} i=${fi} setI=${setFi} />
    </div>
    <${Features} ag=${ag} />
  </div>`;
}
