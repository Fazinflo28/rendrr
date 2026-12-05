// Recreate a reference end to end (Rendrr's port of reanimate, MIT, github.com/NiazMorshed2007/reanimate): the
// reference is read into a SPEC, one row per thing that happens (every cut and how it cuts, every text with its entrance
// and exit, every caption chunk, every punch-in and zoom, every sound hit), the edit is built from it, and then checked
// against it: the same rows read from the edit's plan (nothing rendered), matched by time, each with its timing error
// and a verdict. The visual side (the render's frames against the reference's, frame by frame) is the worker's
// (python/recreate.py); this file is the spec and the plan check. Pure functions, no I/O.
import { MATCHING_RULES } from "./matchRules";
import { ANIM_IN, ANIM_OUT } from "./captions";
import type { Key } from "./motion";
import type { RenderPlan } from "./renderPlan";
import { bezierCss, placeOfBox, type Bezier } from "./referenceMap";
import { inWords } from "./elementLayers";
import type { StyleFile, TextMotion } from "./styleFile";

/** timing (default): every row at the same moment (±0.08 s) and in the same way, the footage, words and colours may
 *  differ; pixel: the look too (captions' and texts' place, size, colour), for a recreation with the same footage;
 *  style: the habits only (cuts a minute, shot lengths, texts, zooms, transitions, captions), not moment by moment. */
export type Fidelity = "timing" | "pixel" | "style";
export const FIDELITIES: Fidelity[] = ["timing", "pixel", "style"];
export type SpecKind = "cut" | "text" | "caption" | "zoom" | "hit" | "picture" | "element";
/** A row: what happens, when (seconds), and how. type: a cut's transition (cut, flash, dip-black, whip, dissolve...),
 *  a zoom's (punch, slow, pan), an edit's cut inside its footage ("footage") or a text that comes back ("recurring");
 *  inKind/outKind: a text's entrance and exit (cut = straight on), in ms. spans: each time a recurring text is on.
 *  picture: a shot whose picture has words in it (a website, a dashboard, an end card), texts: how many. */
export type SpecRow = {
  id: string; kind: SpecKind; start: number; end: number | null; what: string;
  type?: string; ms?: number; scale?: number; words?: number;
  inKind?: string; inMs?: number; outKind?: string; outMs?: number; easing?: string | null;
  /** The measured curve (cubic-bezier) and the frame's holds either side of a camera move. */
  ease?: Bezier | null; holdBefore?: number; holdAfter?: number;
  place?: string; color?: string; heightShare?: number; spans?: [number, number][]; texts?: number;
  /** Listed but not copied (the edit's copy choices, or their default): never missing, its hint says why. */
  optional?: boolean; skip?: string;
  /** Where a text or element sits (shares of the frame, x y w h) and the window it is on: the preview scores it there. */
  box?: [number, number, number, number]; until?: number;
};

// ---------------------------------------------------------------------------------------------
// What to copy: the user's choices for one edit (set_reference copy), else a default from the kind of video
// ---------------------------------------------------------------------------------------------
/** What can be copied from a reference. zooms: punch-ins and zooms; camera: pans and other whole-frame moves; framing:
 *  how close the person is; pacing: the cut rhythm (each cut at the same moment). */
export const COPY_KEYS = ["zooms", "camera", "framing", "transitions", "captions", "fonts", "colors", "music", "sfx", "pacing"] as const;
export type CopyKey = (typeof COPY_KEYS)[number];
export type CopyChoices = Partial<Record<CopyKey, boolean>> & { askedAt?: string };
/** One choice, decided: on or off, and why (the user's choice, or the default and its reason). perScene: decided scene by
 *  scene (zooms and camera with no choice made: a talking-head scene does not copy them, a graphic or screen does). */
export type CopyDecision = { on: boolean; why: string; perScene?: boolean };
export type CopyPlan = Record<CopyKey, CopyDecision>;
const CAMERA_KEYS: CopyKey[] = ["zooms", "camera", "framing"];
/** Is t (seconds of the reference) inside a talking-head scene? A style file with no map: its zooms come from the face. */
function talkingAtOf(f: StyleFile) {
  const sc = f.map?.scenes;
  if (!sc?.length) return () => f.map ? f.map.kind === "talking head" : true;
  return (t: number) => sc.some((s) => s.kind === "talking head" && t >= s.start - 1e-6 && t < s.end);
}
/** The edit's copy choices decided. Motion graphics and SaaS (screens, websites, apps) always follow the reference's
 *  camera; a talking head does not copy its zooms, camera moves or framing unless the user said yes (their framing is not
 *  the reference's, and a zoom copied 1:1 crops wrongly); everything else is copied unless the user said no. */
export function copyPlan(f: StyleFile, copy?: CopyChoices | null): CopyPlan {
  const kind = f.map?.kind ?? (f.zooms ? "talking head" : "mixed");
  const out = {} as CopyPlan;
  for (const k of COPY_KEYS) {
    const c = copy?.[k];
    if (typeof c === "boolean") { out[k] = { on: c, why: "the user's choice" }; continue; }
    if (!CAMERA_KEYS.includes(k)) { out[k] = { on: true, why: "copied unless the user says no" }; continue; }
    if (kind === "talking head" && k !== "framing" && f.map?.scenes?.some((s) => s.kind !== "talking head")) out[k] = { on: true, why: "graphic and screen scenes follow the reference's camera; talking-head scenes do not copy it unless the user says yes", perScene: true };
    else if (kind === "talking head") out[k] = { on: false, why: "a talking head: not copied unless the user says yes (their framing differs, zooms copied 1:1 crop wrongly)" };
    else if (kind === "mixed" && k !== "framing") out[k] = { on: true, why: "graphic and screen scenes follow the reference's camera; talking-head scenes do not copy it unless the user says yes", perScene: true };
    else if (k === "framing") out[k] = { on: kind !== "mixed", why: kind === "mixed" ? "a mix: not copied unless the user says yes" : `a ${kind} video: copied` };
    else out[k] = { on: true, why: `${f.map?.saas ? "SaaS motion graphics (a product's screens)" : `a ${kind} video`}: it follows the reference's camera` };
  }
  return out;
}
/** The choices in words: "copy captions, fonts; not zooms, camera". */
export function copyWords(c: CopyChoices): string {
  const on = COPY_KEYS.filter((k) => c[k] === true), off = COPY_KEYS.filter((k) => c[k] === false);
  return [on.length ? `copy ${on.join(", ")}` : "", off.length ? `not ${off.join(", ")}` : ""].filter(Boolean).join("; ") || "nothing chosen";
}
/** Is this row copied? A zoom or camera row by its choice (scene by scene when no choice was made). */
function rowCopied(r: SpecRow, plan: CopyPlan, talkingAt: (t: number) => boolean): string | null {
  const key: CopyKey | null = r.kind === "zoom" ? (r.type === "pan" ? "camera" : "zooms") : r.kind === "hit" ? "sfx" : r.kind === "cut" ? "pacing" : r.kind === "caption" ? "captions" : null;
  if (!key) return null;
  const d = plan[key];
  if (d.perScene) return talkingAt(r.start + 0.01) ? `not copied: a talking-head scene (the user did not ask for ${key})` : null;
  return d.on ? null : `not copied: ${key} off (${d.why})`;
}
export type ReferenceSpec = {
  video: StyleFile["video"];
  /** The map's animations (anything that comes, goes or moves on screen, with its easing): checked in the frames. */
  animations: { start: number; end: number; ms: number; kind: string; place: string; easing: string | null }[];
  /** The part of the reference the spec covers (seconds of the reference); rows keep the reference's times. */
  from: number; to: number;
  rows: SpecRow[];
  captions: StyleFile["captions"];
  /** What the AI's notes say of the captions (analyze_reference notes), for when measuring did not find them. */
  captionNote: string | null;
  /** What a spec row cannot say: the AI reads these from the filmstrip (get_filmstrip) and adds them itself. */
  notMeasured: string[];
  /** The style file was measured before cuts and caption chunks were kept (analyze_reference again true adds them). */
  old: boolean;
  /** What the edit copies of the reference (its choices, or the defaults), and the kind of video they came from. */
  copy: CopyPlan; kind: string; copyAsked: boolean;
  /** The talking-head scenes (seconds of the reference): where zooms decided scene by scene are not copied. */
  talking: [number, number][];
  /** The captions' font: the one the AI confirmed (notes), else the font analyzer's best caption-font guess. */
  captionFont: { family: string; weight: number | null; sure: boolean } | null;
  /** When each part of the frame changes, frame by frame (the map's screen events). */
  events?: import("./referenceMap").ScreenEvent[];
  /** The camera of each part frame by frame (the map's camera tracks). */
  cameraTracks?: import("./referenceMap").CameraTrack[];
};

/** Seconds a row may be off and still pass (two frames at 25 fps, reanimate's limit). */
export const TIMING_LIMIT = 0.08;
/** How far apart two rows may be and still be the same thing, early or late. */
const MATCH_WINDOW = 0.5;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const sgn = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;
const motionWords = (kind?: string, ms?: number, easing?: string | null) => (!kind || kind === "cut" ? "straight" : `${kind} ${ms ?? 0} ms${easing ? ` ${easing}` : ""}`);

// ---------------------------------------------------------------------------------------------
// The reference's spec
// ---------------------------------------------------------------------------------------------
/** The spec of a measured reference (its style file), over the whole of it or from..to (seconds of the reference). */
export function referenceSpec(f: StyleFile, range: { from?: number; to?: number } = {}, copy?: CopyChoices | null): ReferenceSpec {
  const S = f.video.seconds, from = Math.max(0, Math.min(S, range.from ?? 0)), to = Math.max(from, Math.min(S, range.to ?? S));
  const inside = (a: number, b: number | null = null) => (b == null ? a >= from - 1e-6 && a <= to + 1e-6 : b > from + 1e-6 && a < to - 1e-6);
  const rows: SpecRow[] = [];
  const old = !f.cuts;
  // Every cut, with the transition at it (a flash, a dip, a whip; plain otherwise). An older style file kept only the
  // cuts that are not plain.
  const trAt = (t: number) => f.transitions.list.find((x) => Math.abs(x[0] - t) <= 0.12);
  const cuts = f.cuts ?? f.transitions.list.map((x) => x[0]);
  let n = 0;
  for (const c of cuts) {
    if (!inside(c)) continue;
    const tr = trAt(c), type = tr ? tr[1] : "cut";
    rows.push({ id: `C${++n}`, kind: "cut", start: r3(c), end: null, type, ...(tr ? { ms: tr[2] } : {}), what: type === "cut" ? "cut" : `cut with a ${type} (${tr![2]} ms)` });
  }
  // Words in the picture: a scene with no speaker that shows four texts and more (a website, a dashboard, a document,
  // an end card) is a shot whose picture has words in it, not texts laid over it one by one: one row for the shot.
  const ts = f.textGraphics.filter((t) => inside(t.start, t.end));
  const inPicture = new Set<TextG>();
  n = 0;
  for (const sc of f.map?.scenes ?? []) {
    if (sc.kind === "talking head" || !inside(sc.start, sc.end)) continue;
    const mine = ts.filter((t) => Math.max(0, Math.min(t.end, sc.end) - Math.max(t.start, sc.start)) >= (t.end - t.start) * 0.5);
    if (mine.length < 4) continue;
    for (const t of mine) inPicture.add(t);
    const places = [...new Set(mine.map((t) => t.place))];
    rows.push({ id: `P${++n}`, kind: "picture", start: r3(sc.start), end: r3(sc.end), texts: mine.length, place: places[0],
      what: `a shot with words in its picture (${mine.length} texts at the ${places.slice(0, 4).join(", ")}${places.length > 4 ? "..." : ""}; ${sc.kind === "graphic / screen" ? "a screen or a graphic" : "footage"}${sc.says ? ` over "${sc.says.slice(0, 40)}"` : ""})` });
  }
  n = 0;
  for (const g of textGroups(ts.filter((t) => !inPicture.has(t)))) {
    const t = g.first, look = `${Math.round(t.heightShare * 1000) / 10}% tall, ${t.color}${t.boxColor ? ` on a ${t.boxColor} box` : ""}`;
    const what = g.spans
      ? `a text that comes back ${g.spans.length} times in the same place (a logo or a watermark) at the ${t.place}, ${look}, ${t.weight}; on ${g.spans.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(", ")}`
      : g.texts > 1
      ? `${g.texts} texts come on together (${g.places.join(", ")}), the first ${look}; in ${motionText(t.in)}`
      : `${g.flicker ? "a text that stays on (the same box, read again and again: a logo or a title)" : "text"} at the ${t.place}, ${look}${t.stroke ? `, ${t.stroke} outline` : ""}, ${t.weight}; in ${motionText(t.in)}, out ${motionText(g.last.out)}`;
    rows.push({ id: `T${++n}`, kind: "text", start: r3(g.start), end: r3(g.end), place: t.place, color: t.color, heightShare: t.heightShare, box: t.box,
      inKind: t.in.kind, inMs: t.in.ms, outKind: g.last.out.kind, outMs: g.last.out.ms, easing: t.in.easing ?? null, what, ...(g.spans ? { type: "recurring", spans: g.spans } : {}) });
  }
  n = 0;
  // Camera moves: the map's (every zoom and pan with its length and easing, from the picture itself) when the style file
  // has one, else the punch-ins and slow zooms read from the face's size.
  const moves = f.map?.camera?.list ?? [];
  if (moves.length) {
    for (const m of moves) {
      if (!inside(m.start, m.end)) continue;
      const zoomed = Math.abs(m.zoom - 1) >= 0.03, type = !zoomed ? "pan" : m.ms <= 200 ? "punch" : "slow";
      rows.push({ id: `Z${++n}`, kind: "zoom", start: r3(m.start), end: type === "punch" ? null : r3(m.end), type, ...(zoomed ? { scale: r2(m.zoom) } : {}), ms: m.ms, easing: m.easing,
        ...(m.ease ? { ease: m.ease } : {}), ...(m.holdBefore != null ? { holdBefore: m.holdBefore, holdAfter: m.holdAfter } : {}),
        what: `camera ${m.kind}${zoomed ? ` (${r2(m.zoom)}x)` : ""} over ${m.ms} ms, ${m.ease ? bezierCss(m.ease) : m.easing}${m.holdBefore != null ? `; holds ${m.holdBefore.toFixed(2)}s before, ${(m.holdAfter ?? 0).toFixed(2)}s after` : ""}` });
    }
  } else {
    for (const [at, scale] of f.zooms?.list ?? []) if (inside(at)) rows.push({ id: `Z${++n}`, kind: "zoom", start: r3(at), end: null, type: "punch", scale, what: `punch ${scale > 1 ? "in" : "out"} at the cut (face ${scale}x)` });
    for (const z of f.zooms?.slow ?? []) if (inside(z.start, z.end)) rows.push({ id: `Z${++n}`, kind: "zoom", start: r3(z.start), end: r3(z.end), type: "slow", scale: r2(1 + z.change), what: `slow zoom ${z.change > 0 ? "in" : "out"} ${Math.round(Math.abs(z.change) * 100)}% over the shot` });
  }
  n = 0;
  // Sound effects: the map's (every one, its kind) when there is one, else the hits at the cuts.
  const sfx = f.map?.sfx?.list ?? [];
  if (sfx.length) { for (const x of sfx) if (inside(x.t)) rows.push({ id: `H${++n}`, kind: "hit", start: r3(x.t), end: null, type: x.kind, what: `${x.kind} sound effect (${x.db} dB${x.near ? `, on the ${x.near[1]}` : ""})` }); }
  else for (const [at, db] of f.sound?.hits ?? []) if (inside(at)) rows.push({ id: `H${++n}`, kind: "hit", start: r3(at), end: null, what: `sound hit at the cut (${db} dBFS)` });
  n = 0;
  for (const [a, b, w] of f.captionChunks ?? []) if (inside(a, b)) rows.push({ id: `K${++n}`, kind: "caption", start: a, end: b, words: w, what: `caption chunk, ${w} ${w === 1 ? "word" : "words"}` });
  n = 0;
  // Elements of the graphic scenes that come on (fade or slide in), with their measured motion: listed for the AI to
  // build each layer's entrance, not checked one by one (the preview's frames check them).
  for (const sc of f.map?.elements ?? []) for (const e of sc.elements) {
    if (!e.in || e.in.kind === "there" || !inside(e.in.t)) continue;
    const end = e.in.t + (e.in.ms ?? 0) / 1000;
    rows.push({ id: `E${++n}`, kind: "element", start: r3(e.in.t), end: r3(end), type: e.type, ms: e.in.ms, place: placeOfBox(e.box), color: e.color,
      ...(e.in.ease ? { ease: e.in.ease } : {}), easing: e.in.easing ?? null, box: e.box, until: r3(sc.end),
      what: `${e.type} ${e.id} at the ${placeOfBox(e.box)} (${Math.round(e.box[2] * 100)}% wide) ${inWords(e.in)}${e.parent ? `, inside ${e.parent}` : ""}${e.moves?.length ? `; moves (frame by frame): ${movesWords(e.moves)}` : ""}` });
  }
  rows.sort((a, b) => a.start - b.start || order(a.kind) - order(b.kind));
  // The copy choices: what is not copied stays listed, marked, so the AI sees it and leaves it out.
  const cp = copyPlan(f, copy), talkingAt = talkingAtOf(f);
  for (const r of rows) { const why = rowCopied(r, cp, talkingAt); if (why) { r.optional = true; r.skip = why; } }
  // The map times an animation by its first and last moving frame and its length by the frames it moves in (one frame
  // more): the end shown is its start plus that length, so the two agree.
  const animations = (f.map?.animations?.list ?? []).filter((a) => inside(a.start, a.end)).map((a) => ({ start: r3(a.start), end: r3(a.start + a.ms / 1000), ms: a.ms, kind: a.kind, place: placeOfBox(a.box), easing: a.ease ? bezierCss(a.ease) : a.easing }));
  return {
    video: f.video, from: r3(from), to: r3(to), rows, captions: f.captions, old, animations, events: f.map?.events, cameraTracks: f.map?.cameraTracks,
    copy: cp, kind: f.map?.kind ?? (f.zooms ? "talking head" : "mixed"), copyAsked: !!copy && COPY_KEYS.some((k) => typeof copy[k] === "boolean"),
    talking: (f.map?.scenes ?? []).filter((x) => x.kind === "talking head").map((x): [number, number] => [x.start, x.end]),
    captionFont: ((): ReferenceSpec["captionFont"] => {
      const n = f.notes?.fonts?.find((x) => /caption/i.test(x.use));
      if (n) return { family: n.family, weight: Number.parseInt(String(n.weight ?? ""), 10) || null, sure: true };
      const g = f.fonts?.find((x) => x.role === "captions")?.guesses.find((x) => x.caption);
      return g ? { family: g.family, weight: g.weight, sure: false } : null;
    })(),
    captionNote: ((n) => (n ? `${n.family}${n.weight ? ` ${n.weight}` : ""}${n.color ? ` ${n.color}` : ""}, ${n.use}` : null))(f.notes?.fonts?.find((x) => /caption/i.test(x.use))),
    notMeasured: [
      "what each shot shows and how it is framed (wide, close, b-roll and what it is)",
      "the words of each text and the font family",
      "graphics that are not text: icons, stickers, arrows, progress bars, emoji, shapes",
      "motion other than zooms: pans, shakes, spins, a picture-in-picture moving",
      "colour changes inside a shot, light leaks, overlays",
      "what the music is and where it changes; sound effects that are not at a cut",
    ],
  };
}
const order = (k: SpecKind) => ["cut", "picture", "zoom", "element", "hit", "text", "caption"].indexOf(k);
type TextG = StyleFile["textGraphics"][number];
/** Texts as the eye sees them: one that the measuring lost and found again in the same place (the same box, a logo over
 *  a busy picture) is one text that stays on; the same box coming back three times and more, whatever the gap, is one
 *  text with its times (a logo on every talking shot); several that come on at the same moment are one. */
function textGroups(ts: TextG[]): { start: number; end: number; first: TextG; last: TextG; texts: number; places: string[]; flicker: boolean; spans?: [number, number][] }[] {
  const same = (a: TextG, b: TextG) => a.place === b.place && Math.abs(a.box[0] - b.box[0]) < 0.03 && Math.abs(a.box[1] - b.box[1]) < 0.03 && Math.abs(a.box[2] - b.box[2]) < 0.04 && Math.abs(a.heightShare - b.heightShare) <= Math.max(a.heightShare, b.heightShare) * 0.2;
  // 1. The same box again within a second: one text that stays on.
  const runs: { first: TextG; last: TextG; start: number; end: number; n: number }[] = [];
  for (const t of [...ts].sort((a, b) => a.start - b.start)) {
    const r = runs.find((x) => same(x.last, t) && t.start - x.end <= 1);
    if (r) { r.last = t; r.end = Math.max(r.end, t.end); r.n++; } else runs.push({ first: t, last: t, start: t.start, end: t.end, n: 1 });
  }
  // 2. The same box back three times and more: one row with each of its times.
  const out: ReturnType<typeof textGroups> = [];
  const clusters: (typeof runs)[] = [];
  for (const r of runs) { const c = clusters.find((g) => same(g[0].first, r.first)); if (c) c.push(r); else clusters.push([r]); }
  const rest: typeof runs = [];
  for (const c of clusters) {
    if (c.length < 3) { rest.push(...c); continue; }
    out.push({ start: c[0].start, end: Math.max(...c.map((x) => x.end)), first: c[0].first, last: c[c.length - 1].last, texts: 1, places: [c[0].first.place], flicker: false, spans: c.map((x): [number, number] => [r3(x.start), r3(x.end)]) });
  }
  // 3. Coming on within 0.15 s of each other (three or more): one row.
  const sorted = rest.sort((a, b) => a.start - b.start);
  for (let k = 0; k < sorted.length;) {
    let j = k + 1;
    while (j < sorted.length && sorted[j].start - sorted[k].start <= 0.15) j++;
    const grp = sorted.slice(k, j);
    if (grp.length >= 3) out.push({ start: grp[0].start, end: Math.max(...grp.map((x) => x.end)), first: grp[0].first, last: grp[0].last, texts: grp.length, places: [...new Set(grp.map((x) => x.first.place))], flicker: false });
    else for (const x of grp) out.push({ start: x.start, end: x.end, first: x.first, last: x.last, texts: 1, places: [x.first.place], flicker: x.n > 1 });
    k = j;
  }
  return out.sort((a, b) => a.start - b.start);
}
function motionText(m: TextMotion) { return motionWords(m.kind, m.ms, m.easing); }

/** The spec as text for the AI: each row is a check compare_to_reference makes. */
export function specText(id: string, name: string, s: ReferenceSpec): string {
  const L: string[] = [];
  const ranged = s.from > 0 || s.to < s.video.seconds - 0.01;
  L.push(`RECREATE SPEC of "${s.video.name}" (${s.video.seconds}s, ${s.video.shape}) from style file ${id} "${name}"${ranged ? `: ${s.from}-${s.to}s of it, which is edit time 0-${r2(s.to - s.from)}s (edit time = reference time − ${s.from})` : ""}. Times are seconds of the reference. Every row is a check: compare_to_reference matches the edit to it (±${TIMING_LIMIT} s).`);
  const on = COPY_KEYS.filter((k) => s.copy[k].on && !s.copy[k].perScene), off = COPY_KEYS.filter((k) => !s.copy[k].on), per = COPY_KEYS.filter((k) => s.copy[k].perScene);
  L.push(`COPY CHOICES (${s.copyAsked ? "the user's, saved on the edit" : `not asked yet: the defaults for a ${s.kind} video. Before building, ask the user once what to copy (above all the zooms and camera moves of a talking head) and save it with set_reference copy`}): copy ${on.join(", ") || "nothing"}${per.length ? `; scene by scene: ${per.join(", ")} (graphic and screen scenes follow the reference's camera, talking-head scenes do not)` : ""}${off.length ? `; NOT copied: ${off.map((k) => `${k} (${s.copy[k].why})`).join(", ")}` : ""}. Rows marked "not copied" stay listed for you to know; leave them out and the check does not count them.`);
  if (s.old) L.push("(This style file was measured before every cut and caption chunk were kept: only the cuts with a transition are listed. analyze_reference again true measures it again with all of them.)");
  const byKind = (k: SpecKind) => s.rows.filter((r) => r.kind === k);
  const cuts = byKind("cut"), shots = [s.from, ...cuts.map((c) => c.start), s.to].map((t, k, a) => (k ? r2(t - a[k - 1]) : 0)).slice(1);
  L.push(`STRUCTURE: ${cuts.length} ${cuts.length === 1 ? "cut" : "cuts"}, ${shots.length} ${shots.length === 1 ? "shot" : "shots"} (${shots.join(", ")}s)${s.rows.some((r) => r.kind === "cut" && r.type !== "cut") ? `; transitions: ${cuts.filter((c) => c.type !== "cut").map((c) => `${c.id} ${c.type}`).join(", ")}` : ""}.`);
  const timed = s.rows.filter((r) => r.kind !== "caption");
  if (timed.length) {
    L.push("TIMELINE (id | at | until | what | how to make it):");
    for (const r of timed) L.push(`${r.id} | ${r.start.toFixed(2)} | ${r.end != null ? r.end.toFixed(2) : "–"} | ${r.what} | ${r.optional ? r.skip : hint(r)}`);
  } else L.push("TIMELINE: nothing measured but the captions (no cuts, texts, zooms or hits found).");
  if (s.animations.length) L.push(`ANIMATIONS (${s.animations.length}, from the map; the preview's frames check them): ${s.animations.slice(0, 80).map((a) => `${a.start.toFixed(2)}-${a.end.toFixed(2)} ${a.kind} at the ${a.place} ${a.ms} ms${a.easing ? ` ${a.easing}` : ""}`).join("; ")}${s.animations.length > 80 ? " ..." : ""}.`);
  const caps = byKind("caption");
  if (s.captions) {
    const c = s.captions;
    L.push(`CAPTIONS (one look for all): at ${Math.round(c.y * 100)}% down, ${Math.round(c.heightShare * 1000) / 10}% of the short side tall (set_caption_style size about ${c.sizePct}), ${c.color}${c.highlight ? `, active word ${c.highlight}` : ""}${c.stroke ? `, outline ${c.stroke.color}` : ""}${c.box ? `, box ${c.box}` : ""}, ${c.weight}, ${c.wordsAtOnce} ${c.wordsAtOnce === 1 ? "word" : "words"} at once (wordsAtOnce ${c.wordsAtOnce}), ${c.animation}.`);
    if (caps.length) L.push(`CAPTION CHUNKS (${caps.length}, at-until words; they follow the words said, so with other footage the rhythm is what to match): ${caps.slice(0, 200).map((k) => `${k.start.toFixed(2)}-${(k.end ?? k.start).toFixed(2)} ${k.words}w`).join(", ")}${caps.length > 200 ? " ..." : ""}.`);
  } else L.push(s.captionNote
    ? `CAPTIONS: not found by measuring (white or thin captions over a bright picture can be missed), but the notes say: ${s.captionNote}. Read their words, place and rhythm from the filmstrip.`
    : "CAPTIONS: none found.");
  if (s.captionFont) L.push(`CAPTION FONT: ${s.captionFont.family}${s.captionFont.weight ? ` ${s.captionFont.weight}` : ""} (${s.captionFont.sure ? "confirmed in the notes" : "the font analyzer's nearest caption font: confirm it from the frames"}${s.copy.fonts.on ? "; set_caption_style font and weight, checked" : "; fonts are not copied"}).`);
  if (s.events?.length) L.push(...eventsText(s.events, s.from, s.to));
  L.push(...cameraTracksText(s.cameraTracks, s.from, s.to, s.video.size));
  L.push(`NOT IN THE SPEC: read them from the reference's frames (get_filmstrip, every sheet) and write them in yourself before building: ${s.notMeasured.join("; ")}.`);
  L.push("", MATCHING_RULES);
  return L.join("\n");
}
function hint(r: SpecRow): string {
  if (r.kind === "cut") return r.type === "cut" ? "a cut here (split_clip / trim_clip / set_clips)" : `set_transition ${r.type === "dissolve" ? "dissolve" : r.type} duration ${((r.ms ?? 400) / 1000).toFixed(2)} on the clip after the cut`;
  if (r.kind === "picture") return `a shot with these words in its picture over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)}: b-roll (a screen recording, a screenshot, footage) or create_graphic, not add_text one by one`;
  if (r.kind === "text" && r.spans) return `the logo or text on each of its times (add_footage the logo as an element, or add_text, at the ${r.place}); if it should stay on the whole video, one element over all of it`;
  if (r.kind === "text") return `add_text start ${r.start.toFixed(2)} end ${(r.end ?? r.start).toFixed(2)}, anim ${animFor(r.inKind)}, at the ${r.place}`;
  if (r.kind === "zoom" && r.ease) return `set_keyframes ${r.type === "pan" ? "x/y" : "scale"} on the clip: a key at ${r.start.toFixed(2)} (held still before it) and at ${(r.end ?? r.start).toFixed(2)}${r.scale ? ` (scale ${r.scale}x the start)` : ""}, ease [${r.ease.join(",")}] (the measured curve), still after`;
  if (r.kind === "zoom") return r.type === "pan" ? `set_keyframes x/y on the clip over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)}${r.easing ? `, ease ${r.easing}` : ""}` : r.type === "slow" ? `add_zoom over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)} scale ${r.scale}, or set_keyframes scale${r.easing ? ` (ease ${r.easing})` : ""}` : `set_framing scale on the clip after the cut (about ${r.scale}x the clip before), or add_zoom mode punch`;
  if (r.kind === "element") return `this layer's entrance in the scene's graphic (create_graphic layersFrom {videoId, at} rebuilds the scene; codeFrom with edits animates the layer [data-el]) over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)}${r.ease ? `, cubic-bezier(${r.ease.join(",")})` : r.easing ? `, ${r.easing}` : ""}`;
  if (r.kind === "hit") return `a ${r.type && r.type !== "hit" ? r.type + " " : ""}sound effect on a3 here (set_clips track a3 with an sfxId)`;
  return "";
}
const animFor = (k?: string) => (k === "pop" ? "pop" : k === "slide" ? "slide" : k === "wipe" ? "slide (a wipe: the closest)" : "none");

// ---------------------------------------------------------------------------------------------
// The edit's rows, from its plan
// ---------------------------------------------------------------------------------------------
const animKind = (a: string) => (a === "none" ? "cut" : a);
/** The same rows read from the edit's render plan (edit seconds). sceneCuts: each video's own cuts (footage seconds,
 *  measured at upload): footage that is itself edited (a b-roll montage, a finished video) cuts inside a clip too. */
export function planRows(p: RenderPlan, o: { sceneCuts?: Record<string, number[]> } = {}): SpecRow[] {
  const rows: SpecRow[] = [];
  const fps = p.fps || 30;
  const tr = p.transitions ?? [];
  // A cut wherever the picture jumps: another video, or the footage not continuing (a cut out of the middle). Full-frame
  // b-roll laid over cuts to it and back.
  const cutTimes: number[] = [];
  for (let k = 1; k < p.parts.length; k++) {
    const a = p.parts[k - 1], b = p.parts[k];
    if (a.videoId !== b.videoId || Math.abs(b.srcIn - a.srcOut) > 1.5 / fps) cutTimes.push(b.start);
  }
  for (const b of p.broll) if (!b.keys?.length && !b.behind) { if (b.start > 0.02) cutTimes.push(b.start); if (b.end < p.outputSeconds - 0.02) cutTimes.push(b.end); }
  // Cuts inside the footage: a scene cut of a clip's video inside what it plays, where it plays in the edit. The edit
  // did not make them (the footage cuts there itself), so how they cut (a whip baked in?) is for the frames to say.
  const innerTimes: number[] = [];
  const inner = (vid: string | undefined, a: number, b: number, at: (c: number) => number) => {
    for (const c of (vid && o.sceneCuts?.[vid]) || []) if (c > a + 1 / fps && c < b - 1 / fps) innerTimes.push(at(c));
  };
  for (const part of p.parts) { const r = part.rate ?? 1; if (r > 0) inner(part.videoId, part.srcIn, part.srcOut, (c) => part.start + (c - part.srcIn) / r); }
  for (const b of p.broll) if (!b.behind) inner(b.videoId, b.sourceStart, b.sourceStart + (b.end - b.start), (c) => b.start + (c - b.sourceStart));
  const footage = new Set(innerTimes.filter((t) => !cutTimes.some((c) => Math.abs(c - t) <= 1.5 / fps)).map((t) => r3(t)));
  const uniq = [...new Set([...cutTimes, ...innerTimes].map((t) => r3(t)))].sort((a, b) => a - b).filter((t, k, a) => !k || t - a[k - 1] > 0.5 / fps);
  let n = 0;
  for (const t of uniq) {
    const x = tr.find((q) => Math.abs(q.at - t) <= 1.5 / fps);
    const type = x ? x.type : footage.has(t) ? "footage" : "cut";
    rows.push({ id: `c${++n}`, kind: "cut", start: t, end: null, type, ...(x ? { ms: Math.round((x.end - x.start) * 1000) } : {}),
      what: type === "cut" ? "cut" : type === "footage" ? "a cut inside the footage (the clip cuts there itself)" : `cut with a ${type} (${Math.round(((x!.end - x!.start) * 1000))} ms)` });
  }
  n = 0;
  for (const t of p.texts ?? []) {
    // Its animation plays in and out alike; keyframes at its start or end are an entrance or an exit of their own.
    let inKind = animKind(t.anim), outKind = inKind, inMs = Math.round((ANIM_IN[t.anim] ?? 0) * 1000), outMs = Math.round((ANIM_OUT[t.anim] ?? 0) * 1000);
    const ks = [...(t.keys ?? [])].sort((a, b) => a.t - b.t), len = t.end - t.start;
    if (ks.length >= 2) {
      const moveKind = (a: Key, b: Key) => (a.x !== b.x || a.y !== b.y ? "slide" : a.scale !== b.scale ? "pop" : a.opacity !== b.opacity ? "fade" : null);
      const kin = ks[0].t <= 0.05 ? moveKind(ks[0], ks[1]) : null;
      if (kin) { inKind = kin; inMs = Math.round(ks[1].t * 1000); }
      const a = ks[ks.length - 2], b = ks[ks.length - 1], kout = b.t >= len - 0.05 ? moveKind(a, b) : null;
      if (kout) { outKind = kout; outMs = Math.round((b.t - a.t) * 1000); }
      else if (t.anim === "none") outKind = "cut";
    }
    const y = t.style?.y ?? 0.5;
    rows.push({ id: `t${++n}`, kind: "text", start: r3(t.start), end: r3(t.end), inKind, inMs, outKind, outMs, place: y < 0.33 ? "top" : y > 0.66 ? "bottom" : "middle", color: t.style?.color,
      what: `text "${t.lines.join(" ").slice(0, 40)}"; in ${motionWords(inKind, inMs)}, out ${motionWords(outKind, outMs)}` });
  }
  n = 0;
  // Punch-ins at cuts: the framing's scale jumping between the parts either side of a cut.
  for (let k = 1; k < p.parts.length; k++) {
    const a = p.parts[k - 1], b = p.parts[k];
    const sa = a.framing?.scale ?? 1, sb = b.framing?.scale ?? 1, ratio = sb / sa;
    if (uniq.some((t) => Math.abs(t - b.start) <= 1.5 / fps) && (ratio > 1.12 || ratio < 0.89)) rows.push({ id: `z${++n}`, kind: "zoom", start: r3(b.start), end: null, type: "punch", scale: r2(ratio), what: `punch ${ratio > 1 ? "in" : "out"} ${r2(ratio)}x (framing)` });
  }
  for (const z of p.zooms) rows.push({ id: `z${++n}`, kind: "zoom", start: r3(z.start), end: z.mode === "punch" ? null : r3(z.end), type: z.mode === "punch" ? "punch" : "slow", scale: z.scale, what: `${z.mode === "punch" ? "punch" : "zoom"} ${z.scale}x (add_zoom ${z.mode})` });
  for (const [clipId, m] of Object.entries(p.clipMotion ?? {})) {
    const xy = m.keys.filter((k) => k.x != null || k.y != null);
    if (xy.length >= 2) {
      const a = xy[0], b = xy[xy.length - 1];
      if (Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0)) >= 0.03) rows.push({ id: `z${++n}`, kind: "zoom", start: r3(m.start + a.t), end: r3(m.start + b.t), type: "pan", what: `keyframed move on ${clipId}` });
    }
    const ks = m.keys.filter((k) => k.scale != null);
    if (ks.length < 2) continue;
    const s0 = ks[0].scale!, s1 = ks[ks.length - 1].scale!;
    if (Math.abs(s1 / s0 - 1) < 0.05) continue;
    rows.push({ id: `z${++n}`, kind: "zoom", start: r3(m.start + ks[0].t), end: r3(m.start + ks[ks.length - 1].t), type: "slow", scale: r2(s1 / s0), what: `keyframed zoom ${r2(s0)}→${r2(s1)} on ${clipId}` });
  }
  n = 0;
  for (const a of p.audio) if (a.kind === "sfx") rows.push({ id: `h${++n}`, kind: "hit", start: r3(a.start), end: null, what: "sound effect" });
  n = 0;
  for (const c of p.captions) rows.push({ id: `k${++n}`, kind: "caption", start: r3(c.start), end: r3(c.end), words: c.text.trim().split(/\s+/).filter(Boolean).length, what: `caption "${c.text.slice(0, 30)}"` });
  return rows.sort((a, b) => a.start - b.start || order(a.kind) - order(b.kind));
}

// ---------------------------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------------------------
export type RowVerdict = "pass" | "fail" | "missing" | "extra";
/** shown: what the edit has, in words, when no one row of it is the match (its own footage, b-roll over a shot, a logo
 *  on 5 of 5 times); note: a remark that is not a failure (the footage cuts there itself: the frames say how). */
export type RowCheck = { ref: SpecRow | null; edit: SpecRow | null; dStart: number | null; dEnd: number | null; verdict: RowVerdict; why: string[]; fix?: string; shown?: string; note?: string };
export type HabitCheck = { what: string; ref: string; edit: string; pass: boolean };
export type ReferenceCheck = {
  fidelity: Fidelity; from: number; to: number;
  /** Graphics in the edit draw their own text and motion: the plan cannot see inside them (the frames can). */
  graphics: number;
  length: { ref: number; edit: number; pass: boolean };
  rows: RowCheck[];
  habits: HabitCheck[];
  counts: Record<RowVerdict, number>;
  pass: boolean;
  /** Rows the plan could not see (a cut inside the footage, a shot under a graphic) judged again on the preview's frames. */
  frames?: { version: number; changed: number };
};

/** The edit (its plan) checked against the reference's spec. from..to: the part of the reference recreated, which is
 *  edit time 0..to-from. */
export function checkAgainstReference(plan: RenderPlan, spec: ReferenceSpec, fidelity: Fidelity = "timing", o: { sceneCuts?: Record<string, number[]> } = {}): ReferenceCheck {
  const off = spec.from, refLen = r3(spec.to - spec.from), editLen = r3(plan.outputSeconds);
  const ref = spec.rows.map((r) => ({ ...r, start: r3(r.start - off), end: r.end == null ? null : r3(r.end - off), ...(r.spans ? { spans: r.spans.map(([a, b]): Span => [r3(a - off), r3(b - off)]) } : {}) }));
  const edit = planRows(plan, o).filter((r) => r.start < refLen + MATCH_WINDOW);
  const rows: RowCheck[] = [];
  const habits: HabitCheck[] = [];
  const oneToOne: SpecKind[] = fidelity === "style" ? [] : fidelity === "pixel" ? ["picture", "cut", "text", "zoom", "hit", "caption"] : ["picture", "cut", "text", "zoom", "hit"];
  // Where the edit plays the reference's own footage at the same moment (its picture, its sound): what the reference
  // has there is in the edit too, burnt into the picture (a text, a caption, a whip, a camera move) or in the sound.
  const own = ownFootage(plan, spec.video.id, off);
  const isOwn = (r: SpecRow) => r.kind === "hit" ? covers(own.sound, r.start - 0.05, r.start + 0.15)
    : r.kind === "cut" ? covers(own.picture, r.start - 0.1, r.start + 0.1)
    : (r.spans ?? [[r.start, r.end ?? r.start + 0.1] as Span]).every(([a, b]) => covers(own.picture, a + 0.02, Math.max(a + 0.04, b - 0.02)));
  const used = new Set<SpecRow>();
  for (const kind of oneToOne) {
    // A text that comes back (a logo) first: it takes the edit's texts on its times before one-off texts are matched.
    const rs = ref.filter((r) => r.kind === kind).sort((a, b) => (a.spans ? 0 : 1) - (b.spans ? 0 : 1) || a.start - b.start), es = edit.filter((r) => r.kind === kind);
    for (const r of rs) {
      // Not copied (the copy choices): neither missing nor matched; an edit row near it is not extra either.
      if (r.optional) { for (const e of es) if (!used.has(e) && Math.abs(e.start - r.start) <= MATCH_WINDOW) used.add(e); continue; }
      if (isOwn(r)) {
        // The footage's own cut is in the edit's rows too (read from its scene cuts): that one is this.
        if (kind === "cut") { const e = es.find((x) => !used.has(x) && Math.abs(x.start - r.start) <= TIMING_LIMIT); if (e) used.add(e); }
        rows.push({ ref: r, edit: null, dStart: null, dEnd: null, verdict: "pass", why: [], shown: "its own footage", note: "the reference's own footage plays here at the same moment, so this is in the edit's picture or sound" });
        continue;
      }
      if (kind === "picture") { rows.push(pictureCheck(r, plan, edit, used, own.picture)); continue; }
      if (r.spans) { rows.push(recurringCheck(r, plan, es, used)); continue; }
      // The nearest of the same kind; one made the same way (a flash for a flash, a slow zoom for a slow zoom) first.
      const cost = (e: SpecRow) => Math.abs(e.start - r.start) + ((e.type ?? "") === (r.type ?? "") ? 0 : 0.3);
      let best: SpecRow | null = null;
      for (const e of es) if (!used.has(e) && Math.abs(e.start - r.start) <= MATCH_WINDOW && (!best || cost(e) < cost(best))) best = e;
      if (!best) { rows.push({ ref: r, edit: null, dStart: null, dEnd: null, verdict: "missing", why: [`nothing in the edit within ${MATCH_WINDOW} s`], fix: hint(r) }); continue; }
      used.add(best);
      rows.push(judge(spec.copy && !spec.copy.transitions.on && r.kind === "cut" ? { ...r, type: best.type, ms: best.ms } : r, best, fidelity));
    }
    // An edit's own zooms when zooms are not copied are the user's to add: never "too many".
    const zoomFree = (e: SpecRow) => { const d = spec.copy?.[e.type === "pan" ? "camera" : "zooms"]; return !!d && (!d.on || (!!d.perScene && (spec.talking ?? []).some(([a, b]) => e.start + off >= a && e.start + off < b))); };
    const free = (e: SpecRow) => (kind === "zoom" && zoomFree(e)) || (kind === "hit" && !!spec.copy && !spec.copy.sfx.on) || (kind === "cut" && !!spec.copy && !spec.copy.pacing.on);
    for (const e of es) if (!used.has(e) && !free(e)) rows.push({ ref: null, edit: e, dStart: null, dEnd: null, verdict: "extra", why: [`the reference has no ${kind === "hit" ? "sound hit" : kind} near ${e.start.toFixed(2)} s`],
      fix: kind === "cut" ? (e.type === "footage" ? "the clip's own footage cuts here: play a stretch of it without that cut, or another clip" : "join the clips either side (no cut here)") : kind === "text" ? "delete this text or move it" : kind === "zoom" ? "take this zoom off" : kind === "hit" ? "take this sound effect off" : "" });
  }
  rows.sort((a, b) => (a.ref ?? a.edit)!.start - (b.ref ?? b.edit)!.start);

  // Captions: they follow the words said, so with other footage their rhythm is what can match.
  const rc = ref.filter((r) => r.kind === "caption"), ec = edit.filter((r) => r.kind === "caption");
  if (fidelity !== "pixel" && (rc.length || ec.length) && spec.copy?.captions?.on !== false) {
    const len = (xs: SpecRow[]) => median(xs.map((x) => (x.end ?? x.start) - x.start));
    const words = (xs: SpecRow[]) => median(xs.map((x) => x.words ?? 0));
    if (!rc.length || !ec.length) habits.push({ what: "captions", ref: rc.length ? `${rc.length} chunks` : "none", edit: ec.length ? `${ec.length} chunks` : "none", pass: false });
    else {
      const a = len(rc), b = len(ec);
      habits.push({ what: "caption chunk length", ref: `${a.toFixed(2)} s`, edit: `${b.toFixed(2)} s`, pass: Math.abs(b - a) <= Math.max(0.12, a * 0.2) });
      habits.push({ what: "words at once", ref: `${words(rc)}`, edit: `${words(ec)}`, pass: Math.abs(words(rc) - words(ec)) <= 1 });
    }
  }
  if (fidelity === "style") {
    const perMin = (xs: SpecRow[], len: number) => (xs.length / Math.max(1, len)) * 60;
    for (const [what, kind, tol] of [["cuts a minute", "cut", 0.15], ["texts a minute", "text", 0.25], ["zooms a minute", "zoom", 0.25], ["sound hits a minute", "hit", 0.25]] as const) {
      if ((kind === "zoom" && spec.copy && !spec.copy.zooms.on && !spec.copy.zooms.perScene) || (kind === "hit" && spec.copy && !spec.copy.sfx.on) || (kind === "cut" && spec.copy && !spec.copy.pacing.on)) continue;
      const a = perMin(ref.filter((r) => r.kind === kind), refLen), b = perMin(edit.filter((r) => r.kind === kind), editLen);
      habits.push({ what, ref: a.toFixed(1), edit: b.toFixed(1), pass: Math.abs(b - a) <= Math.max(1, a * tol) });
    }
    const shot = (cuts: number[], len: number) => len / (cuts.length + 1);
    const a = shot(ref.filter((r) => r.kind === "cut").map((r) => r.start), refLen), b = shot(edit.filter((r) => r.kind === "cut").map((r) => r.start), editLen);
    habits.push({ what: "average shot", ref: `${a.toFixed(2)} s`, edit: `${b.toFixed(2)} s`, pass: Math.abs(b - a) <= a * 0.15 });
    const nonCut = (xs: SpecRow[]) => xs.filter((r) => r.kind === "cut" && r.type !== "cut" && r.type !== "footage").length;
    habits.push({ what: "transitions that are not plain cuts", ref: `${nonCut(ref)}`, edit: `${nonCut(edit)}`, pass: Math.abs(nonCut(ref) / Math.max(1, refLen) - nonCut(edit) / Math.max(1, editLen)) * 60 <= 1 });
  }
  // The captions' font, when fonts are copied: the family (and weight, within one step) against the reference's.
  if (fidelity !== "style" && spec.captionFont && spec.copy?.fonts?.on !== false && plan.captionStyle?.font) {
    const rf = spec.captionFont, st = plan.captionStyle;
    const same = st.font.toLowerCase() === rf.family.toLowerCase() && (rf.weight == null || st.weight == null || Math.abs(st.weight - rf.weight) <= 100);
    habits.push({ what: `captions' font${rf.sure ? "" : " (the analyzer's guess)"}`, ref: `${rf.family}${rf.weight ? ` ${rf.weight}` : ""}`, edit: `${st.font}${st.weight ? ` ${st.weight}` : ""}`, pass: same });
  }
  // The look (pixel): the captions' place, size and colour against the reference's.
  if (fidelity === "pixel" && spec.captions && plan.captions.length) {
    const c = spec.captions, st = plan.captionStyle;
    if (st?.y != null) habits.push({ what: "captions' place (down)", ref: `${Math.round(c.y * 100)}%`, edit: `${Math.round(st.y * 100)}%`, pass: Math.abs(st.y - c.y) <= 0.05 });
    if (st?.size != null) habits.push({ what: "captions' size", ref: `${c.sizePct}`, edit: `${st.size}`, pass: Math.abs(st.size - c.sizePct) <= c.sizePct * 0.15 });
    if (st?.color) habits.push({ what: "captions' colour", ref: c.color, edit: st.color, pass: near(st.color, c.color) });
  }
  const lengthPass = Math.abs(editLen - refLen) <= 0.1 || fidelity === "style";
  const counts: Record<RowVerdict, number> = { pass: 0, fail: 0, missing: 0, extra: 0 };
  for (const r of rows) counts[r.verdict]++;
  return { fidelity, from: spec.from, to: spec.to, graphics: plan.graphics.filter((g) => g.start < refLen).length, length: { ref: refLen, edit: editLen, pass: lengthPass }, rows, habits, counts, pass: lengthPass && !counts.fail && !counts.missing && !counts.extra && habits.every((h) => h.pass) };
}
function near(a: string, b: string) {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);
  const x = rgb(a), y = rgb(b);
  return x.reduce((d, v, i) => d + Math.abs(v - y[i]), 0) <= 60;
}
function judge(r: SpecRow, e: SpecRow, fidelity: Fidelity): RowCheck {
  const why: string[] = [];
  const dStart = r3(e.start - r.start), dEnd = r.end != null && e.end != null ? r3(e.end - r.end) : null;
  if (Math.abs(dStart) > TIMING_LIMIT) why.push(`starts ${Math.abs(dStart).toFixed(2)} s ${dStart > 0 ? "late" : "early"}`);
  if (dEnd != null && Math.abs(dEnd) > TIMING_LIMIT) why.push(`ends ${Math.abs(dEnd).toFixed(2)} s ${dEnd > 0 ? "late" : "early"}`);
  // A cut inside the footage: the edit did not make it, and how it cuts (a whip baked in?) only the frames can say.
  const inFootage = r.kind === "cut" && e.type === "footage";
  if (inFootage) { /* timing only */ }
  else if (r.kind === "cut" && (r.type ?? "cut") !== (e.type ?? "cut")) why.push(`a ${e.type} where the reference has ${r.type === "cut" ? "a plain cut" : `a ${r.type}`}`);
  else if (r.kind === "cut" && r.ms != null && e.ms != null && Math.abs(r.ms - e.ms) > 80) why.push(`the ${r.type} takes ${e.ms} ms, the reference's ${r.ms} ms`);
  if (r.kind === "text") {
    const ri = r.inKind === "wipe" ? "slide" : r.inKind, ro = r.outKind === "wipe" ? "slide" : r.outKind;
    if ((ri ?? "cut") !== (e.inKind ?? "cut")) why.push(`comes in ${motionWords(e.inKind, e.inMs)}, the reference ${motionWords(r.inKind, r.inMs, r.easing)}`);
    else if (ri !== "cut" && r.inMs != null && e.inMs != null && Math.abs(r.inMs - e.inMs) > 80) why.push(`its entrance takes ${e.inMs} ms, the reference's ${r.inMs} ms`);
    if ((ro ?? "cut") !== (e.outKind ?? "cut")) why.push(`goes out ${motionWords(e.outKind, e.outMs)}, the reference ${motionWords(r.outKind, r.outMs)}`);
    if (fidelity === "pixel" && r.place && e.place && r.place.split("-")[0] !== e.place) why.push(`at the ${e.place}, the reference at the ${r.place}`);
  }
  if (r.kind === "zoom" && r.scale && e.scale && Math.abs(e.scale / r.scale - 1) > 0.1) why.push(`${e.scale}x where the reference has ${r.scale}x`);
  if (r.kind === "zoom" && r.type !== e.type) why.push(`a ${e.type} zoom where the reference has a ${r.type} one`);
  return { ref: r, edit: e, dStart, dEnd, verdict: why.length ? "fail" : "pass", why, ...(why.length ? { fix: fixFor(r, e, dStart, dEnd) } : {}),
    ...(inFootage ? { note: `the clip's footage cuts here itself${r.type && r.type !== "cut" ? `; whether it cuts with a ${r.type} like the reference, the preview's frames say` : ""}` } : {}) };
}
type Span = [number, number];
function mergeSp(xs: Span[]): Span[] {
  return [...xs].filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]).reduce<Span[]>((o, [a, b]) => { const l = o[o.length - 1]; if (l && a <= l[1] + 1e-6) l[1] = Math.max(l[1], b); else o.push([a, b]); return o; }, []);
}
/** Seconds of a..b that the spans cover. */
const coverLen = (xs: Span[], a: number, b: number) => mergeSp(xs).reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
const covers = (xs: Span[], a: number, b: number) => coverLen(xs, a, b) >= b - a - 0.04;
/** Where the edit shows the reference video's picture, and plays its sound, at the reference's own moment (edit seconds;
 *  edit time t is reference time t + off): its V1 parts and full-frame b-roll of it, less other full-frame b-roll and
 *  less every graphic (the plan cannot see what a graphic covers: the Skydo recreation's graphic over the reference's
 *  own footage drew black where its b-roll goes), and its sound less where the dialogue is muted. */
function ownFootage(p: RenderPlan, refId: string | undefined, off: number): { picture: Span[]; sound: Span[] } {
  if (!refId) return { picture: [], sound: [] };
  const lines = (src: number, at: number, rate = 1) => Math.abs(rate - 1) < 0.01 && Math.abs(src - at - off) <= TIMING_LIMIT;
  const full = p.broll.filter((b) => !b.behind && !b.keys?.length);
  const mine = (b: (typeof full)[number]) => b.videoId === refId && lines(b.sourceStart, b.start);
  const parts: Span[] = p.parts.filter((x) => x.videoId === refId && lines(x.srcIn, x.start, x.rate ?? 1)).map((x) => [x.start, x.end]);
  const graphics = mergeSp(p.graphics.map((g): Span => [g.start, g.end]));
  const over = mergeSp([...full.filter((b) => !mine(b)).map((b): Span => [b.start, b.end]), ...graphics]);
  const picture = mergeSp([...minus(parts, over), ...minus(full.filter(mine).map((b): Span => [b.start, b.end]), graphics)]);
  const sound = p.sound.filter((x) => x.videoId === refId && !x.muted && !x.silent && lines(x.srcIn, x.start, x.rate ?? 1)).map((x): Span => [x.start, x.end]);
  return { picture, sound: minus(sound, mergeSp((p.dialogueMutes ?? []).map((m): Span => [m.start, m.end]))) };
}
/** The spans less the cut-outs (both merged and in order). */
function minus(xs: Span[], cut: Span[]): Span[] {
  return mergeSp(xs).flatMap(([a, b]) => {
    const out: Span[] = []; let at = a;
    for (const [x, y] of cut) { if (y <= at || x >= b) continue; if (x > at) out.push([at, x]); at = Math.max(at, y); }
    if (at < b) out.push([at, b]);
    return out;
  });
}
/** A shot whose picture has words in it: the edit puts a picture of its own there (b-roll, a graphic, other footage, or
 *  its own texts inside the shot) for most of it. */
function pictureCheck(r: SpecRow, plan: RenderPlan, edit: SpecRow[], used: Set<SpecRow>, own: Span[]): RowCheck {
  const a = r.start, b = r.end ?? r.start, len = Math.max(0.04, b - a);
  const texts = edit.filter((e) => e.kind === "text" && !used.has(e) && e.start >= a - TIMING_LIMIT && (e.end ?? e.start) <= b + TIMING_LIMIT);
  for (const e of texts) used.add(e);
  const lay: Span[] = [...plan.broll.filter((x) => !x.behind).map((x): Span => [x.start, x.end]), ...plan.graphics.map((x): Span => [x.start, x.end]),
    ...plan.parts.filter((x) => x.videoId !== plan.sources[0]).map((x): Span => [x.start, x.end]), ...texts.map((e): Span => [e.start, e.end ?? e.start]), ...own];
  const share = coverLen(lay, a, b) / len, pct = `${Math.round(share * 100)}%`;
  const what = [plan.broll.some((x) => !x.behind && x.end > a && x.start < b) && "b-roll", plan.graphics.some((x) => x.end > a && x.start < b) && "a graphic", texts.length && `${texts.length} ${texts.length === 1 ? "text" : "texts"}`, coverLen(own, a, b) > 0.04 && "its own footage"].filter(Boolean).join(", ") || "other footage";
  if (share >= 0.7) return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "pass", why: [], shown: `${what} over ${pct}`, note: "the preview's frames check what the picture says" };
  if (share < 0.1) return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "missing", why: ["the edit shows its main footage here, with no picture of its own"], fix: hint(r) };
  return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "fail", why: [`${what} over only ${pct} of the shot`], shown: `${what} over ${pct}`, fix: hint(r) };
}
/** A text that comes back (a logo): the edit has a text in about the same place, or an element, on every one of its
 *  times (on longer is fine: a logo that never leaves covers them all). */
function recurringCheck(r: SpecRow, plan: RenderPlan, es: SpecRow[], used: Set<SpecRow>): RowCheck {
  const spans = r.spans ?? [], band = (pl?: string) => (pl ?? "").split("-")[0];
  const mine = es.filter((e) => !used.has(e) && band(e.place) === band(r.place) && spans.some(([a, b]) => Math.min(b, e.end ?? e.start) > Math.max(a, e.start)));
  for (const e of mine) used.add(e);
  const lay: Span[] = [...mine.map((e): Span => [e.start, e.end ?? e.start]), ...plan.broll.filter((x) => !x.behind && x.keys?.length).map((x): Span => [x.start, x.end])];
  const on = spans.filter(([a, b]) => coverLen(lay, a, b) >= (b - a) * 0.9);
  const off = spans.filter((sp) => !on.includes(sp)).map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`);
  if (on.length === spans.length) return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "pass", why: [], shown: `on ${on.length} of ${spans.length} times` };
  if (!on.length && !mine.length) return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "missing", why: [`nothing at the ${band(r.place)} on any of its ${spans.length} times`], fix: hint(r) };
  return { ref: r, edit: null, dStart: null, dEnd: null, verdict: "fail", why: [`on ${on.length} of its ${spans.length} times; not on ${off.join(", ")}`], shown: `on ${on.length} of ${spans.length} times`, fix: `put it on ${off.join(", ")} too (or keep it on the whole video)` };
}
function fixFor(r: SpecRow, e: SpecRow, dStart: number, dEnd: number | null): string {
  if (r.kind === "cut") return Math.abs(dStart) > TIMING_LIMIT ? `move the cut ${sgn(-dStart)} s (roll_edit by ${r3(-dStart)} on the clip after it, or trim_clip)` : `set_transition ${r.type} duration ${((r.ms ?? 400) / 1000).toFixed(2)}`;
  if (r.kind === "text") {
    const ri = r.inKind === "wipe" ? "slide" : r.inKind ?? "cut", ro = r.outKind === "wipe" ? "slide" : r.outKind ?? "cut";
    // A text's anim plays in and out alike: a different exit takes keyframes (anim none, the entrance as keys).
    if (ri !== ro) return `set_text start ${r.start.toFixed(2)} end ${(r.end ?? r.start).toFixed(2)} anim none, and set_keyframes on it for the entrance (${ri === "slide" ? "x or y from off its place to 0" : ri === "pop" ? "scale 0.6 to 1" : "opacity 0 to 1"} over ${((r.inMs ?? 250) / 1000).toFixed(2)} s from t 0${ro === "cut" ? "; it goes straight off" : `, and the exit over the last ${((r.outMs ?? 250) / 1000).toFixed(2)} s`})`;
    return `set_text start ${r.start.toFixed(2)} end ${(r.end ?? r.start).toFixed(2)} anim ${animFor(r.inKind)}`;
  }
  if (r.kind === "zoom") return `the ${r.type === "slow" ? "zoom" : "punch-in"} at ${r.start.toFixed(2)} s: scale ${r.scale}`;
  if (r.kind === "hit") return `move the sound effect ${sgn(-dStart)} s`;
  return dEnd != null ? `${sgn(-dStart)} s at the start, ${sgn(-dEnd)} s at the end` : `${sgn(-dStart)} s`;
}

/** The plan's check with the preview's frames (when the preview is of this version): what the plan could not see is
 *  judged on them. A cut inside the footage must be in the frames, on time; under pixel fidelity a shot the plan saw
 *  only as covered (a graphic, b-roll) or as the reference's own footage must not differ in most of its pixels. */
export function withFrames(c: ReferenceCheck, r: CompareReport, version: number): ReferenceCheck {
  let changed = 0;
  const pct = (a: number, b: number) => {
    const xs = r.perFrame.slice(Math.max(0, Math.round(a * r.fps)), Math.max(1, Math.round(b * r.fps))).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
  };
  const rows = c.rows.map((row) => {
    if (row.verdict !== "pass" || !row.ref) return row;
    const ref = row.ref, own = row.shown === "its own footage";
    if (ref.kind === "cut" && (row.edit?.type === "footage" || own)) {
      const pair = r.cuts.pairs.find((x) => Math.abs(x.ref - (ref.start + c.from)) < 0.03);
      if (pair && (pair.render == null || Math.abs(pair.errorS ?? 0) > TIMING_LIMIT)) {
        changed++;
        return { ...row, verdict: "fail" as const, why: [pair.render == null ? "the preview's frames show no cut here" : `in the preview's frames it cuts ${Math.abs(pair.errorS!).toFixed(2)} s ${pair.errorS! > 0 ? "late" : "early"}`], note: undefined, fix: "look at the preview's frames here (get_preview_frames): what plays across this cut" };
      }
    }
    if (c.fidelity === "pixel" && ref.kind !== "hit" && ref.kind !== "cut" && (ref.kind === "picture" || own)) {
      const m = pct(ref.start, ref.end ?? ref.start + 0.1);
      if (m != null && m > 0.5) {
        changed++;
        return { ...row, verdict: "fail" as const, why: [`${Math.round(m * 100)}% of the pixels differ in the preview's frames here: what the reference shows is not there`], note: undefined, fix: ref.kind === "picture" ? hint(ref) : "look at the preview's frames here (get_preview_frames)" };
      }
    }
    return row;
  });
  const counts: Record<RowVerdict, number> = { pass: 0, fail: 0, missing: 0, extra: 0 };
  for (const x of rows) counts[x.verdict]++;
  return { ...c, rows, counts, pass: c.pass && !counts.fail, frames: { version, changed } };
}

/** The check as text for the AI: reanimate's verification block. */
export function checkText(name: string, c: ReferenceCheck): string {
  const L: string[] = [];
  const word = c.fidelity === "timing" ? "timing-faithful" : c.fidelity === "pixel" ? "pixel-faithful" : "style-faithful";
  const ranged = c.from > 0;
  L.push(`CHECK AGAINST "${name}" (${word}; ${ranged ? `reference ${c.from}-${c.to}s = edit 0-${r2(c.to - c.from)}s` : `reference 0-${c.to}s`}; these rows are read from the edit's plan, not from a render).`);
  if (c.frames) L.push(`Rows the plan cannot see (a cut inside the footage, a shot under a graphic${c.fidelity === "pixel" ? ", the reference's own footage" : ""}) are judged on preview v${c.frames.version}'s frames: ${c.frames.changed} of them differ there.`);
  L.push(`Length: reference ${c.length.ref.toFixed(2)} s, edit ${c.length.edit.toFixed(2)} s (${sgn(c.length.edit - c.length.ref)}) ${c.length.pass ? "PASS" : "FAIL"}.`);
  if (c.rows.length) {
    L.push("Rows (reference | edit | error start/end | result):");
    for (const r of c.rows.slice(0, 160)) {
      const a = r.ref ? `${r.ref.id} ${r.ref.kind} ${r.ref.start.toFixed(2)}${r.ref.end != null ? `-${r.ref.end.toFixed(2)}` : ""}${r.ref.kind === "cut" && r.ref.type !== "cut" ? ` ${r.ref.type}` : ""}` : "–";
      const b = r.edit ? `${r.edit.kind} ${r.edit.start.toFixed(2)}${r.edit.end != null ? `-${r.edit.end.toFixed(2)}` : ""}${r.edit.kind === "cut" && r.edit.type !== "cut" ? (r.edit.type === "footage" ? " in the footage" : ` ${r.edit.type}`) : ""}` : r.shown ?? "–";
      const err = r.dStart != null ? `${sgn(r.dStart)}${r.dEnd != null ? ` / ${sgn(r.dEnd)}` : ""}` : "";
      L.push(`${a} | ${b} | ${err} | ${r.verdict.toUpperCase()}${r.why.length ? `: ${r.why.join("; ")}` : ""}${r.note ? ` (${r.note})` : ""}${r.fix ? ` → ${r.fix}` : ""}`);
    }
    if (c.rows.length > 160) L.push(`... and ${c.rows.length - 160} more rows.`);
  }
  for (const h of c.habits) L.push(`${h.what}: reference ${h.ref}, edit ${h.edit} ${h.pass ? "PASS" : "FAIL"}`);
  if (c.graphics) L.push(`${c.graphics} ${c.graphics === 1 ? "graphic draws its" : "graphics draw their"} own text and motion: the plan cannot see inside ${c.graphics === 1 ? "it" : "them"} (a text or caption a graphic draws reads as missing here); the preview's frames check ${c.graphics === 1 ? "it" : "them"}.`);
  L.push(`Result: ${c.counts.pass} pass, ${c.counts.fail} fail, ${c.counts.missing} missing, ${c.counts.extra} extra${c.habits.length ? `; ${c.habits.filter((h) => h.pass).length} of ${c.habits.length} habits (the lines above the result)` : ""}: ${c.pass ? "the edit matches the spec." : "fix the biggest difference first (one apply_edits), then check again: this part renders nothing."}`);
  return L.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Where the worker keeps a filmstrip and a comparison (the API looks there first: asked before, kept)
// ---------------------------------------------------------------------------------------------
/** The version of python/recreate.py's output (a change there makes new files, not stale ones). r2: the reference's cuts
 *  as measured, each side's cut on its frame of most change. r3: a filmstrip's frames at or after their times, a cut
 *  timed on the nearest jump. r4: with the match score (python/frame_match.py). */
const KEY_V = "r4";
const ms = (t: number) => Math.round(t * 1000);
/** A filmstrip's files: base is a video's frames folder (ending in /) or a render's file without .mp4 plus "-". */
export const filmstripKey = (base: string, o: { from: number; to: number; fps: number; cols: number; rows: number; tile: number }) =>
  `${base}filmstrip-${KEY_V}-${ms(o.from)}-${ms(o.to)}-${o.fps}-${o.cols}x${o.rows}-${o.tile}`;
/** A comparison's files, next to the render. */
export const compareKey = (renderKey: string, refVideoId: string, o: { refFrom: number; refTo: number; fps: number; offset?: number | null }) =>
  renderKey.replace(/\.mp4$/, "") + `-compare-${KEY_V}-${refVideoId}-${ms(o.refFrom)}-${ms(o.refTo)}-${o.fps}${o.offset != null ? `-o${o.offset}` : ""}`;

/** What python/recreate.py's compare writes (report.json), with its sheets' storage keys. */
export type CompareReport = {
  fps: number; size: [number, number]; refFrom: number; refTo: number; offset: number; offsetS: number; align: "pixels" | "activity" | "fixed";
  pixelThreshold: number; frames: number; compared: number; warnings: string[];
  meanMismatch: number; maxMismatch: number; worst: { t: number; mismatch: number }[]; atRest: number;
  motion: { reference: MotionWindow; render: MotionWindow; timingError: { startS: number; endS: number; peakS: number; durationS: number } };
  cuts: { pairs: { ref: number; render: number | null; errorS: number | null }[]; extra: number[] };
  activity: { reference: number[]; render: number[] };
  perFrame: (number | null)[];
  sheets: { file: string; key?: string; times: number[] }[];
  /** The match score (python/frame_match.py, HyperFrames' diff), when it could be made. */
  match?: MatchScore;
};
/** A render against a reference frame by frame: SSIM of the whole frame and each cell of a 4x4 grid (row by row),
 *  frame-exact cuts, cells the reference fills that the render leaves flat, the sound's offset, the length. */
export type MatchScore = {
  fps: number; size: [number, number]; refFrom: number; refTo: number; cloneFrom: number;
  thresholds: { mean: number; p05: number; cell: number };
  ssim: { frames: number; mean: number; p05: number; min: number; cellP05: number };
  cells: number[];
  pass: boolean; pixelsPass: boolean;
  worst: { t: number; ssim: number; cell: { index: number; row: number; col: number; roi: [number, number, number, number]; ssim: number }; file?: string; key?: string }[];
  missingContent: { share: number; spans: [number, number][]; pass: boolean; texture: { share: number; spans: [number, number][] } };
  cuts: { reference: number[]; render: number[]; pairs: { ref: number; render: number | null; frames: number | null; off?: boolean }[]; missing: number[]; extra: number[]; notCuts: { t: number; kind: "flash" | "fast" }[]; pass: boolean };
  sound: { offsetMs: number | null; match?: number; pass: boolean; note?: string };
  duration: { reference: number; render: number; pass: boolean };
  /** Each text and element of the spec scored by itself in its box over its window: the share of both sides' ink the
   *  other matches in colour (aligned within 3 px), and a text's letters measured on both sides just after it comes on. */
  drawn?: { id: string; box: [number, number, number, number]; window: [number, number]; frames: number; pass: boolean | null; score?: number; p05?: number; offset?: [number, number]; ink?: number;
    letters?: { at: number; reference: [number, number, number, number]; render: [number, number, number, number] | null; lines: [number, number]; height?: number; width?: number; dx?: number; dy?: number } }[];
  perFrame: number[];
  /** Motion blur, frame by frame (python/motion_measure.py blur_gap): [x, y] sigma in the reference's pixels; positive,
   *  the reference is that much more blurred along x / y than the render (add it), negative, the render is (take it
   *  away: too much blur, or drawn soft); with the runs of each. Older scores have none. */
  blur?: { v: [number, number][]; add: BlurSpan[]; remove: BlurSpan[] };
};
export type BlurSpan = { from: number; to: number; x: number; y: number; way: "across" | "down" | "both ways" };
/** The blur to add, as the table a graphic plays (rendrr.frameBlur): one [x, y] a frame from the window's start, only
 *  the positive side (what the reference has more of), trailing zeros dropped. Null when nothing is to add. */
export function blurTable(m: MatchScore): { fps: number; from: number; v: [number, number][] } | null {
  const b = m.blur;
  if (!b?.add.length) return null;
  const v = b.v.map(([x, y]) => [Math.max(0, x), Math.max(0, y)] as [number, number]);
  let n = v.length;
  while (n && !v[n - 1][0] && !v[n - 1][1]) n--;
  return { fps: m.fps, from: m.refFrom, v: v.slice(0, n) };
}
const blurSpanWords = (b: BlurSpan) => `${b.from.toFixed(2)}-${b.to.toFixed(2)}s ${b.way} (x ${b.x}, y ${b.y} px)`;
const ROWS = ["top", "upper middle", "lower middle", "bottom"], COLS = ["left", "centre-left", "centre-right", "right"];
/** An element's moves in one line: each property from, to, on its frames, its ease and overshoot, and the exact shape
 *  as a CSS linear() easing (copy it into the graphic's transition or keyframes). */
export function movesWords(ms: NonNullable<import("./elementLayers").PictureElement["moves"]>): string {
  const name: Record<string, string> = { x: "x", y: "y", w: "width", h: "height", ink: "ink (fade)" };
  return ms.slice(0, 6).map((m) => m.pulse
    ? `${name[m.prop]} pulses ${m.from} → ${m.peak} and back from ${m.start}s over ${m.frames} frames`
    : `${name[m.prop]} ${m.from} → ${m.to} from ${m.start}s over ${m.frames} frames (${m.seconds}s), ${m.ease}${m.overshootPct ? `, overshoot ${m.overshootPct}%` : ""}${m.anticipationPct ? `, anticipation ${m.anticipationPct}%` : ""}${m.css ? `, easing ${m.css}` : ""}`).join("; ");
}

/** The spec's texts and elements the preview scores one by one (python/frame_match.py drawn): its box and window. */
export function specDrawn(s: ReferenceSpec, max = 30): { id: string; box: [number, number, number, number]; window: [number, number]; text?: boolean }[] {
  return s.rows.filter((r) => r.box && (r.kind === "text" || r.kind === "element") && !r.optional && r.type !== "recurring")
    .map((r) => ({ id: r.id, box: r.box!, window: [r.start, Math.min(s.to, r.kind === "element" ? r.until ?? r.end ?? r.start + 1 : r.end ?? r.start + 1)] as [number, number], ...(r.kind === "text" || r.type === "text" ? { text: true } : {}) }))
    .filter((d) => d.window[1] - d.window[0] >= 0.2)
    .sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]).slice(0, max)
    .sort((a, b) => a.window[0] - b.window[0]);
}

/** The camera tracks in lines, for the spec: each part's anchor, zoom range and travel; the numbers themselves come
 *  from get_style {styleId, camera: true} (one [s, cx, cy] a frame, ready to paste). */
export function cameraTracksText(tracks: import("./referenceMap").CameraTrack[] | undefined, from: number, to: number, size?: [number, number]): string[] {
  if (!tracks) return [];
  const inside = tracks.filter((t) => t.to > from && t.from < to);
  if (!inside.length) return ["CAMERA TRACKS: the camera never moves (every part holds still): draw each scene still."];
  const moving = inside.filter((t) => t.moves && t.v.length);
  const L = [`CAMERA TRACKS (the camera measured on every frame, ${moving.length} of ${inside.length} parts move; get_style {styleId, camera: true} gives each as one [scale, cx, cy] a frame, ready for rendrr.camera): the camera moves the WHOLE world (background, texture and every element together), never the elements over a still background.`];
  for (const t of inside) {
    if (!t.moves || !t.v.length) { L.push(`  ${t.from.toFixed(2)}-${t.to.toFixed(2)}s: still.`); continue; }
    const s = t.v.map((v) => v[0]), cx = t.v.map((v) => v[1]), cy = t.v.map((v) => v[2]);
    const span = (xs: number[]) => Math.round(Math.max(...xs) - Math.min(...xs));
    L.push(`  ${t.from.toFixed(2)}-${t.to.toFixed(2)}s: world = the frame at ${t.anchor.toFixed(2)}s (draw this part's layout as that frame shows it), zoom ${Math.min(...s).toFixed(2)}-${Math.max(...s).toFixed(2)}x, travel ${span(cx)} px across, ${span(cy)} px down${t.trusted < 0.9 ? ` (${Math.round(t.trusted * 100)}% of frames locked: check the rest in the frames)` : ""}.`);
  }
  if (inside.length > 1) L.push(`  Between parts the view hands over (a cut, a snap or a move too fast to follow) at ${inside.slice(1).map((t) => `${t.from.toFixed(2)}s`).join(", ")}: match those frames by eye.`);
  void size;
  return L;
}
/** The reference's screen events (python/frame_match.py events) in lines, for the spec: every appear, disappear and
 *  flash on its frame, where in the frame; holds; other motion counted. */
export function eventsText(ev: import("./referenceMap").ScreenEvent[], from: number, to: number): string[] {
  const inside = ev.filter((e) => e.t >= from - 1e-6 && e.t <= to + 1e-6);
  if (!inside.length) return [];
  const where = (e: { cells?: string[] }) => e.cells?.length ? ` (${e.cells.length >= 12 ? "most of the frame" : e.cells.map((c) => cellWords(Number(c[1]), Number(c[3]))).slice(0, 4).join(", ")})` : "";
  const shown = inside.filter((e) => e.type !== "change").slice(0, 160);
  const L = [`SCREEN EVENTS (frame by frame, ${inside.length}; build each on its frame): ` + shown.map((e) => e.type === "hold" ? `${e.t}s hold ${e.seconds}s` : `${e.t}s ${e.type}${e.frames && e.frames > 1 ? ` over ${e.frames} frames` : ""}${where(e)}`).join("; ") + "."];
  const moving = inside.filter((e) => e.type === "change");
  if (moving.length) L.push(`OTHER MOTION (${moving.length} stretches): ${moving.slice(0, 40).map((e) => `${e.t}s for ${e.frames} frames${where(e)}`).join("; ")}.`);
  return L;
}

/** Where a cell of the 4x4 grid is, in words. */
export const cellWords = (row: number, col: number) => `${ROWS[row]} ${COLS[col]}`;

/** The match score as text: the verdict, each part, the worst moments (their pictures are attached first). */
export function matchText(m: MatchScore, fidelity: Fidelity): string[] {
  const L: string[] = [];
  const f = (x: number) => x.toFixed(3);
  const s = m.ssim;
  const pixelWord = fidelity === "pixel" ? (m.pixelsPass ? "PASS" : "FAIL") : "(other footage differs anyway: read the cuts, the cells of drawn things and the worst moments)";
  L.push(`MATCH (frame by frame, SSIM 1.000 = the same picture): ${s.frames} frames at ${m.fps} fps. Whole frame ${f(s.mean)} on average, ${f(s.p05)} at the worst 5%, lowest ${f(s.min)}; worst cell ${f(s.cellP05)} at the worst 5% (passes at ${m.thresholds.mean}, ${m.thresholds.p05} and ${m.thresholds.cell}) → ${pixelWord}.`);
  if (m.cells.length === 16) {
    const weak = m.cells.map((v, i) => ({ v, i })).filter((c) => c.v < m.thresholds.mean).sort((a, b) => a.v - b.v).slice(0, 5);
    L.push(weak.length ? `Weakest parts of the frame on average: ${weak.map((c) => `${cellWords(Math.floor(c.i / 4), c.i % 4)} ${f(c.v)}`).join(", ")}.` : "Every part of the frame matches on average.");
  }
  const c = m.cuts;
  const off = c.pairs.filter((p) => p.off);
  L.push(`Cuts (frame-exact, the reference's own rate): ${c.reference.length} in the reference, ${c.render.length} in the render${c.missing.length ? `; MISSING ${c.missing.map((t) => `${t}s`).join(", ")}` : ""}${off.length ? `; OFF ${off.map((p) => `${p.ref}s by ${p.frames! > 0 ? "+" : ""}${p.frames} frame${Math.abs(p.frames!) === 1 ? "" : "s"}`).join(", ")}` : ""}${c.extra.length ? `; EXTRA ${c.extra.map((t) => `${t}s`).join(", ")}` : ""}${c.notCuts.length ? `; not cuts (keep them as they are: a ${c.notCuts.map((n) => `${n.kind === "flash" ? "flash" : "whip or fast move"} at ${n.t}s`).join(", ")})` : ""} → ${c.pass ? "PASS" : "FAIL"}.`);
  const mc = m.missingContent;
  L.push(`Missing content: ${mc.pass ? "none" : `${(mc.share * 100).toFixed(1)}% of frames have a part the reference fills and the render leaves flat, at ${mc.spans.map(([a, b]) => `${a}-${b}s`).join(", ")}`}${mc.texture.share ? `; fine texture missing at ${(mc.texture.share * 100).toFixed(1)}% of frames (reported, not failed)` : ""} → ${mc.pass ? "PASS" : "FAIL"}.`);
  L.push(`Sound: ${m.sound.offsetMs == null ? m.sound.note ?? "not aligned" : `${m.sound.offsetMs >= 0 ? "+" : ""}${m.sound.offsetMs} ms against the reference (${m.sound.offsetMs > 0 ? "late" : m.sound.offsetMs < 0 ? "early" : "on time"})`} → ${m.sound.pass ? "PASS" : "FAIL"}. Length: reference ${m.duration.reference}s, render ${m.duration.render}s → ${m.duration.pass ? "PASS" : "FAIL"}.`);
  const dr = (m.drawn ?? []).filter((d) => d.pass !== null);
  if (dr.length) {
    const failed = dr.filter((d) => !d.pass);
    L.push(`Elements scored one by one (ink matched in colour within 3 px; passes at 0.80 on average, 0.65 at the worst 5%): ${dr.length - failed.length} of ${dr.length} pass.`);
    for (const d of dr) {
      const lt = d.letters;
      const size = lt ? (lt.render ? `; letters at ${lt.at}s ${Math.round((lt.height ?? 1) * 100)}% of the reference's height, ${Math.round((lt.width ?? 1) * 100)}% of its width, ${lt.dx! >= 0 ? "+" : ""}${lt.dx} px across, ${lt.dy! >= 0 ? "+" : ""}${lt.dy} px down${lt.lines[0] !== lt.lines[1] ? `, ${lt.lines[1]} lines for ${lt.lines[0]}` : ""}` : `; no letters in the render at ${lt.at}s (late or missing)`) : "";
      L.push(`  ${d.id} ${d.window[0]}-${d.window[1]}s at x ${d.box[0]}, y ${d.box[1]} (${d.box[2]}x${d.box[3]}): ${d.score!.toFixed(3)}${d.pass ? " PASS" : " FAIL"}${d.offset && (d.offset[0] || d.offset[1]) ? `, sits ${d.offset[0]},${d.offset[1]} px off` : ""}${d.ink != null && Math.abs(d.ink - 1) >= 0.1 ? `, ${d.ink < 1 ? "lighter or smaller" : "heavier or bigger"} (ink ${d.ink}x)` : ""}${size}.`);
    }
  }
  if (m.blur) {
    const b = m.blur, t = blurTable(m);
    L.push(!b.add.length && !b.remove.length ? "Motion blur: the same as the reference's on every frame → PASS." :
      `Motion blur (each frame against the same frame of the reference, sigma in its pixels) → ${b.add.length || b.remove.length ? "FAIL" : "PASS"}:${b.add.length ? ` the reference is MORE blurred at ${b.add.map(blurSpanWords).join("; ")}` : ""}${b.add.length && b.remove.length ? ";" : ""}${b.remove.length ? ` the render is MORE blurred (too much motion blur, or drawn soft: a picture scaled up, a blur filter) at ${b.remove.map(blurSpanWords).join("; ")}` : ""}.`);
    if (t) L.push(`  BLUR TABLE (what to add, [x, y] sigma a frame at ${t.fps} fps from ${t.from}s; play it with rendrr.frameBlur(TABLE, t) on the scene's root, which blurs the whole frame along each axis by exactly that): ${JSON.stringify(t)}`);
    if (b.remove.length) L.push("  Where the render is more blurred, take away that blur (a guessed shutter blur, a blur filter) or draw that part sharp (vector or full-size pictures, not a small picture scaled up).");
  }
  if (m.worst.length) {
    L.push("Worst moments (pictures attached first: reference | render, the worst cell boxed, then that cell of each at full size):");
    for (const w of m.worst) L.push(`  ${w.t}s: whole frame ${f(w.ssim)}, ${cellWords(w.cell.row, w.cell.col)} ${f(w.cell.ssim)} (x ${w.cell.roi[0]}, y ${w.cell.roi[1]}, ${w.cell.roi[2]}x${w.cell.roi[3]} in the reference's pixels)`);
  }
  L.push(`Verdict: ${m.pass && !dr.some((d) => !d.pass) ? "the render matches the reference" : "not a match yet"}. Fix what the pictures show (a missing cut or element, a wrong time, size, weight or colour) in one apply_edits; check graphics with get_preview_frames at the worst moments (no render), and the next preview shows the rest.`);
  return L;
}
export type MotionWindow = { first: number; last: number; peak: number; durationS: number };
export type FilmstripManifest = { fps: number; from: number; to: number; tile: [number, number]; cols: number; rows: number; frames: number; sheets: { file: string; key?: string; times: number[] }[] };

/** The visual comparison as text: reanimate's report (offset, mismatch, motion windows, timing, cuts, activity bars). */
export function compareText(r: CompareReport, o: { fidelity: Fidelity; renderVersion: number; editVersion: number; refName: string }): string {
  const L: string[] = [];
  const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
  L.push(`FRAMES: preview v${o.renderVersion} against "${o.refName}" ${r.refFrom}-${r.refTo}s, ${r.compared} of ${r.frames} frames at ${r.fps} fps (${r.size[0]}x${r.size[1]}).${o.renderVersion !== o.editVersion ? ` The edit is v${o.editVersion} now: this compares the preview of v${o.renderVersion}.` : ""}`);
  for (const w of r.warnings) L.push(`WARNING: ${w}.`);
  L.push(`Alignment: render frame ${r.offset} matches reference frame 0 (${r.offsetS >= 0 ? "+" : ""}${r.offsetS} s, found by ${r.align}).${Math.abs(r.offsetS) > TIMING_LIMIT ? " The render starts off the reference's moment: fix its start, do not rely on the alignment." : ""}`);
  const pixPass = r.meanMismatch <= 0.02 && r.maxMismatch <= 0.05;
  L.push(`Pixels differ: ${pct(r.meanMismatch)} on average, ${pct(r.atRest)} on still frames, worst ${r.worst.map((w) => `${w.t.toFixed(2)}s ${pct(w.mismatch)}`).join(", ")}${o.fidelity === "pixel" ? ` → ${pixPass ? "PASS" : "FAIL"} (pixel-faithful: 2% on average, no frame over 5%)` : " (with other footage the pixels differ anyway: read the timing)"}.`);
  const t = r.motion.timingError, mw = (w: MotionWindow) => (w.first < 0 ? "nothing moves" : `${(w.first / r.fps + r.refFrom).toFixed(2)}-${(w.last / r.fps + r.refFrom).toFixed(2)}s, peak ${(w.peak / r.fps + r.refFrom).toFixed(2)}s`);
  const tPass = Math.max(Math.abs(t.startS), Math.abs(t.endS), Math.abs(t.durationS)) <= TIMING_LIMIT;
  L.push(`Motion (from the first frame that changes to the last; still frames after it do not count): reference ${mw(r.motion.reference)}; render ${mw(r.motion.render)}; error start ${t.startS}s, end ${t.endS}s, peak ${t.peakS}s → ${tPass ? "PASS" : "FAIL"}.`);
  const pairs = r.cuts.pairs;
  if (pairs.length || r.cuts.extra.length) {
    const ok = pairs.filter((p) => p.errorS != null && Math.abs(p.errorS) <= TIMING_LIMIT).length;
    L.push(`Cuts seen in the frames: ${pairs.map((p) => p.render == null ? `${p.ref.toFixed(2)}s MISSING` : `${p.ref.toFixed(2)}s ${p.errorS! >= 0 ? "+" : ""}${p.errorS!.toFixed(2)}${Math.abs(p.errorS!) <= TIMING_LIMIT ? "" : " FAIL"}`).join(", ") || "none in the reference"}${r.cuts.extra.length ? `; in the render only: ${r.cuts.extra.map((x) => `${x.toFixed(2)}s`).join(", ")}` : ""} (${ok} of ${pairs.length} on time).`);
  }
  // The activity curve: how much changes from one frame to the next, as bars (reanimate's), every few frames.
  const n = r.activity.reference.length, step = Math.max(1, Math.ceil(n / 60));
  const bar = (v: number) => "█".repeat(Math.min(20, Math.round(v * 40))) || "·";
  L.push("Activity (change since the previous frame; same shape = same timing and easing):", "  time   reference            render");
  for (let i = 0; i < n; i += step) {
    const a = Math.max(...r.activity.reference.slice(i, i + step)), b = Math.max(...(r.activity.render.slice(i, i + step).length ? r.activity.render.slice(i, i + step) : [0]));
    L.push(`${(i / r.fps + r.refFrom).toFixed(2).padStart(7)}  ${bar(a).padEnd(20)} ${bar(b)}`);
  }
  L.push(`Sheets (reference | render | difference, red = differs): ${r.sheets.length}, attached. Look at every one: the numbers say something is off, the sheets say what.`);
  if (r.match) L.push("", ...matchText(r.match, o.fidelity));
  return L.join("\n");
}
