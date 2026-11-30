// Recreate a reference end to end (Rendrr's port of reanimate, MIT, github.com/NiazMorshed2007/reanimate): the
// reference is read into a SPEC, one row per thing that happens (every cut and how it cuts, every text with its entrance
// and exit, every caption chunk, every punch-in and zoom, every sound hit), the edit is built from it, and then checked
// against it: the same rows read from the edit's plan (nothing rendered), matched by time, each with its timing error
// and a verdict. The visual side (the render's frames against the reference's, frame by frame) is the worker's
// (python/recreate.py); this file is the spec and the plan check. Pure functions, no I/O.
import { ANIM_IN, ANIM_OUT } from "./captions";
import type { Key } from "./motion";
import type { RenderPlan } from "./renderPlan";
import { placeOfBox } from "./referenceMap";
import type { StyleFile, TextMotion } from "./styleFile";

/** timing (default): every row at the same moment (±0.08 s) and in the same way, the footage, words and colours may
 *  differ; pixel: the look too (captions' and texts' place, size, colour), for a recreation with the same footage;
 *  style: the habits only (cuts a minute, shot lengths, texts, zooms, transitions, captions), not moment by moment. */
export type Fidelity = "timing" | "pixel" | "style";
export const FIDELITIES: Fidelity[] = ["timing", "pixel", "style"];
export type SpecKind = "cut" | "text" | "caption" | "zoom" | "hit";
/** A row: what happens, when (seconds), and how. type: a cut's transition (cut, flash, dip-black, whip, dissolve...) or
 *  a zoom's (punch, slow); inKind/outKind: a text's entrance and exit (cut = straight on), in ms. */
export type SpecRow = {
  id: string; kind: SpecKind; start: number; end: number | null; what: string;
  type?: string; ms?: number; scale?: number; words?: number;
  inKind?: string; inMs?: number; outKind?: string; outMs?: number; easing?: string | null;
  place?: string; color?: string; heightShare?: number;
};
export type ReferenceSpec = {
  video: StyleFile["video"];
  /** The map's animations (anything that comes, goes or moves on screen, with its easing): checked in the frames. */
  animations: { start: number; end: number; ms: number; kind: string; place: string; easing: string | null }[];
  /** The part of the reference the spec covers (seconds of the reference); rows keep the reference's times. */
  from: number; to: number;
  rows: SpecRow[];
  captions: StyleFile["captions"];
  /** What a spec row cannot say: the AI reads these from the filmstrip (get_filmstrip) and adds them itself. */
  notMeasured: string[];
  /** The style file was measured before cuts and caption chunks were kept (analyze_reference again true adds them). */
  old: boolean;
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
export function referenceSpec(f: StyleFile, range: { from?: number; to?: number } = {}): ReferenceSpec {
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
  n = 0;
  for (const g of textGroups(f.textGraphics.filter((t) => inside(t.start, t.end)))) {
    const t = g.first;
    const what = g.texts > 1
      ? `${g.texts} texts come on together (${g.places.join(", ")}), the first ${Math.round(t.heightShare * 1000) / 10}% tall, ${t.color}${t.boxColor ? ` on a ${t.boxColor} box` : ""}; in ${motionText(t.in)}`
      : `${g.flicker ? "a text that stays on (the same box, read again and again: a logo or a title)" : "text"} at the ${t.place}, ${Math.round(t.heightShare * 1000) / 10}% tall, ${t.color}${t.boxColor ? ` on a ${t.boxColor} box` : ""}${t.stroke ? `, ${t.stroke} outline` : ""}, ${t.weight}; in ${motionText(t.in)}, out ${motionText(g.last.out)}`;
    rows.push({ id: `T${++n}`, kind: "text", start: r3(g.start), end: r3(g.end), place: t.place, color: t.color, heightShare: t.heightShare,
      inKind: t.in.kind, inMs: t.in.ms, outKind: g.last.out.kind, outMs: g.last.out.ms, easing: t.in.easing ?? null, what });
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
        what: `camera ${m.kind}${zoomed ? ` (${r2(m.zoom)}x)` : ""} over ${m.ms} ms, ${m.easing}` });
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
  rows.sort((a, b) => a.start - b.start || order(a.kind) - order(b.kind));
  const animations = (f.map?.animations?.list ?? []).filter((a) => inside(a.start, a.end)).map((a) => ({ start: r3(a.start), end: r3(a.end), ms: a.ms, kind: a.kind, place: placeOfBox(a.box), easing: a.easing }));
  return {
    video: f.video, from: r3(from), to: r3(to), rows, captions: f.captions, old, animations,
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
const order = (k: SpecKind) => ["cut", "zoom", "hit", "text", "caption"].indexOf(k);
type TextG = StyleFile["textGraphics"][number];
/** Texts as the eye sees them: one that the measuring lost and found again in the same place (the same box, a logo over
 *  a busy picture) is one text that stays on; several that come on at the same moment (an end card's lines) are one. */
function textGroups(ts: TextG[]): { start: number; end: number; first: TextG; last: TextG; texts: number; places: string[]; flicker: boolean }[] {
  const same = (a: TextG, b: TextG) => a.place === b.place && Math.abs(a.box[0] - b.box[0]) < 0.03 && Math.abs(a.box[1] - b.box[1]) < 0.03 && Math.abs(a.box[2] - b.box[2]) < 0.04 && Math.abs(a.heightShare - b.heightShare) <= Math.max(a.heightShare, b.heightShare) * 0.2;
  // 1. The same box again within a second: one text that stays on.
  const runs: { first: TextG; last: TextG; start: number; end: number; n: number }[] = [];
  for (const t of [...ts].sort((a, b) => a.start - b.start)) {
    const r = runs.find((x) => same(x.last, t) && t.start - x.end <= 1);
    if (r) { r.last = t; r.end = Math.max(r.end, t.end); r.n++; } else runs.push({ first: t, last: t, start: t.start, end: t.end, n: 1 });
  }
  // 2. Coming on within 0.15 s of each other (three or more): one row.
  const out: ReturnType<typeof textGroups> = [];
  const sorted = runs.sort((a, b) => a.start - b.start);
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
  if (s.old) L.push("(This style file was measured before every cut and caption chunk were kept: only the cuts with a transition are listed. analyze_reference again true measures it again with all of them.)");
  const byKind = (k: SpecKind) => s.rows.filter((r) => r.kind === k);
  const cuts = byKind("cut"), shots = [s.from, ...cuts.map((c) => c.start), s.to].map((t, k, a) => (k ? r2(t - a[k - 1]) : 0)).slice(1);
  L.push(`STRUCTURE: ${cuts.length} cuts, ${shots.length} shots (${shots.join(", ")}s)${s.rows.some((r) => r.kind === "cut" && r.type !== "cut") ? `; transitions: ${cuts.filter((c) => c.type !== "cut").map((c) => `${c.id} ${c.type}`).join(", ")}` : ""}.`);
  const timed = s.rows.filter((r) => r.kind !== "caption");
  if (timed.length) {
    L.push("TIMELINE (id | at | until | what | how to make it):");
    for (const r of timed) L.push(`${r.id} | ${r.start.toFixed(2)} | ${r.end != null ? r.end.toFixed(2) : "–"} | ${r.what} | ${hint(r)}`);
  } else L.push("TIMELINE: nothing measured but the captions (no cuts, texts, zooms or hits found).");
  if (s.animations.length) L.push(`ANIMATIONS (${s.animations.length}, from the map; the preview's frames check them): ${s.animations.slice(0, 80).map((a) => `${a.start.toFixed(2)}-${a.end.toFixed(2)} ${a.kind} at the ${a.place} ${a.ms} ms${a.easing ? ` ${a.easing}` : ""}`).join("; ")}${s.animations.length > 80 ? " ..." : ""}.`);
  const caps = byKind("caption");
  if (s.captions) {
    const c = s.captions;
    L.push(`CAPTIONS (one look for all): at ${Math.round(c.y * 100)}% down, ${Math.round(c.heightShare * 1000) / 10}% of the short side tall (set_caption_style size about ${c.sizePct}), ${c.color}${c.highlight ? `, active word ${c.highlight}` : ""}${c.stroke ? `, outline ${c.stroke.color}` : ""}${c.box ? `, box ${c.box}` : ""}, ${c.weight}, ${c.wordsAtOnce} words at once (wordsAtOnce ${c.wordsAtOnce}), ${c.animation}.`);
    if (caps.length) L.push(`CAPTION CHUNKS (${caps.length}, at-until words; they follow the words said, so with other footage the rhythm is what to match): ${caps.slice(0, 200).map((k) => `${k.start.toFixed(2)}-${(k.end ?? k.start).toFixed(2)} ${k.words}w`).join(", ")}${caps.length > 200 ? " ..." : ""}.`);
  } else L.push("CAPTIONS: none found.");
  L.push(`NOT IN THE SPEC: read them from the reference's frames (get_filmstrip, every sheet) and write them in yourself before building: ${s.notMeasured.join("; ")}.`);
  return L.join("\n");
}
function hint(r: SpecRow): string {
  if (r.kind === "cut") return r.type === "cut" ? "a cut here (split_clip / trim_clip / set_clips)" : `set_transition ${r.type === "dissolve" ? "dissolve" : r.type} duration ${((r.ms ?? 400) / 1000).toFixed(2)} on the clip after the cut`;
  if (r.kind === "text") return `add_text start ${r.start.toFixed(2)} end ${(r.end ?? r.start).toFixed(2)}, anim ${animFor(r.inKind)}${r.inKind === "slide" ? "" : ""}, at the ${r.place}`;
  if (r.kind === "zoom") return r.type === "pan" ? `set_keyframes x/y on the clip over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)}${r.easing ? `, ease ${r.easing}` : ""}` : r.type === "slow" ? `add_zoom over ${r.start.toFixed(2)}-${(r.end ?? r.start).toFixed(2)} scale ${r.scale}, or set_keyframes scale${r.easing ? ` (ease ${r.easing})` : ""}` : `set_framing scale on the clip after the cut (about ${r.scale}x the clip before), or add_zoom mode punch`;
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
  // Cuts inside the footage: a scene cut of a clip's video inside what it plays, where it plays in the edit.
  const inner = (vid: string | undefined, a: number, b: number, at: (c: number) => number) => {
    for (const c of (vid && o.sceneCuts?.[vid]) || []) if (c > a + 1 / fps && c < b - 1 / fps) cutTimes.push(at(c));
  };
  for (const part of p.parts) { const r = part.rate ?? 1; if (r > 0) inner(part.videoId, part.srcIn, part.srcOut, (c) => part.start + (c - part.srcIn) / r); }
  for (const b of p.broll) if (!b.behind) inner(b.videoId, b.sourceStart, b.sourceStart + (b.end - b.start), (c) => b.start + (c - b.sourceStart));
  const uniq = [...new Set(cutTimes.map((t) => r3(t)))].sort((a, b) => a - b).filter((t, k, a) => !k || t - a[k - 1] > 0.5 / fps);
  let n = 0;
  for (const t of uniq) {
    const x = tr.find((q) => Math.abs(q.at - t) <= 1.5 / fps);
    const type = x ? x.type : "cut";
    rows.push({ id: `c${++n}`, kind: "cut", start: t, end: null, type, ...(x ? { ms: Math.round((x.end - x.start) * 1000) } : {}), what: type === "cut" ? "cut" : `cut with a ${type} (${Math.round(((x!.end - x!.start) * 1000))} ms)` });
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
export type RowCheck = { ref: SpecRow | null; edit: SpecRow | null; dStart: number | null; dEnd: number | null; verdict: RowVerdict; why: string[]; fix?: string };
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
};

/** The edit (its plan) checked against the reference's spec. from..to: the part of the reference recreated, which is
 *  edit time 0..to-from. */
export function checkAgainstReference(plan: RenderPlan, spec: ReferenceSpec, fidelity: Fidelity = "timing", o: { sceneCuts?: Record<string, number[]> } = {}): ReferenceCheck {
  const off = spec.from, refLen = r3(spec.to - spec.from), editLen = r3(plan.outputSeconds);
  const ref = spec.rows.map((r) => ({ ...r, start: r3(r.start - off), end: r.end == null ? null : r3(r.end - off) }));
  const edit = planRows(plan, o).filter((r) => r.start < refLen + MATCH_WINDOW);
  const rows: RowCheck[] = [];
  const habits: HabitCheck[] = [];
  const oneToOne: SpecKind[] = fidelity === "style" ? [] : fidelity === "pixel" ? ["cut", "text", "zoom", "hit", "caption"] : ["cut", "text", "zoom", "hit"];
  for (const kind of oneToOne) {
    const rs = ref.filter((r) => r.kind === kind), es = edit.filter((r) => r.kind === kind);
    const used = new Set<SpecRow>();
    for (const r of rs) {
      // The nearest of the same kind; one made the same way (a flash for a flash, a slow zoom for a slow zoom) first.
      const cost = (e: SpecRow) => Math.abs(e.start - r.start) + ((e.type ?? "") === (r.type ?? "") ? 0 : 0.3);
      let best: SpecRow | null = null;
      for (const e of es) if (!used.has(e) && Math.abs(e.start - r.start) <= MATCH_WINDOW && (!best || cost(e) < cost(best))) best = e;
      if (!best) { rows.push({ ref: r, edit: null, dStart: null, dEnd: null, verdict: "missing", why: [`nothing in the edit within ${MATCH_WINDOW} s`], fix: hint(r) }); continue; }
      used.add(best);
      rows.push(judge(r, best, fidelity));
    }
    for (const e of es) if (!used.has(e)) rows.push({ ref: null, edit: e, dStart: null, dEnd: null, verdict: "extra", why: [`the reference has no ${kind === "hit" ? "sound hit" : kind} near ${e.start.toFixed(2)} s`], fix: kind === "cut" ? "join the clips either side (no cut here)" : kind === "text" ? "delete this text or move it" : kind === "zoom" ? "take this zoom off" : kind === "hit" ? "take this sound effect off" : "" });
  }
  rows.sort((a, b) => (a.ref ?? a.edit)!.start - (b.ref ?? b.edit)!.start);

  // Captions: they follow the words said, so with other footage their rhythm is what can match.
  const rc = ref.filter((r) => r.kind === "caption"), ec = edit.filter((r) => r.kind === "caption");
  if (fidelity !== "pixel" && (rc.length || ec.length)) {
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
      const a = perMin(ref.filter((r) => r.kind === kind), refLen), b = perMin(edit.filter((r) => r.kind === kind), editLen);
      habits.push({ what, ref: a.toFixed(1), edit: b.toFixed(1), pass: Math.abs(b - a) <= Math.max(1, a * tol) });
    }
    const shot = (cuts: number[], len: number) => len / (cuts.length + 1);
    const a = shot(ref.filter((r) => r.kind === "cut").map((r) => r.start), refLen), b = shot(edit.filter((r) => r.kind === "cut").map((r) => r.start), editLen);
    habits.push({ what: "average shot", ref: `${a.toFixed(2)} s`, edit: `${b.toFixed(2)} s`, pass: Math.abs(b - a) <= a * 0.15 });
    const nonCut = (xs: SpecRow[]) => xs.filter((r) => r.kind === "cut" && r.type !== "cut").length;
    habits.push({ what: "transitions that are not plain cuts", ref: `${nonCut(ref)}`, edit: `${nonCut(edit)}`, pass: Math.abs(nonCut(ref) / Math.max(1, refLen) - nonCut(edit) / Math.max(1, editLen)) * 60 <= 1 });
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
  if (r.kind === "cut" && (r.type ?? "cut") !== (e.type ?? "cut")) why.push(`a ${e.type} where the reference has ${r.type === "cut" ? "a plain cut" : `a ${r.type}`}`);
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
  return { ref: r, edit: e, dStart, dEnd, verdict: why.length ? "fail" : "pass", why, ...(why.length ? { fix: fixFor(r, e, dStart, dEnd) } : {}) };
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

/** The check as text for the AI: reanimate's verification block. */
export function checkText(name: string, c: ReferenceCheck): string {
  const L: string[] = [];
  const word = c.fidelity === "timing" ? "timing-faithful" : c.fidelity === "pixel" ? "pixel-faithful" : "style-faithful";
  const ranged = c.from > 0;
  L.push(`CHECK AGAINST "${name}" (${word}; ${ranged ? `reference ${c.from}-${c.to}s = edit 0-${r2(c.to - c.from)}s` : `reference 0-${c.to}s`}; read from the edit's plan, nothing rendered).`);
  L.push(`Length: reference ${c.length.ref.toFixed(2)} s, edit ${c.length.edit.toFixed(2)} s (${sgn(c.length.edit - c.length.ref)}) ${c.length.pass ? "PASS" : "FAIL"}.`);
  if (c.rows.length) {
    L.push("Rows (reference | edit | error start/end | result):");
    for (const r of c.rows.slice(0, 160)) {
      const a = r.ref ? `${r.ref.id} ${r.ref.kind} ${r.ref.start.toFixed(2)}${r.ref.end != null ? `-${r.ref.end.toFixed(2)}` : ""}${r.ref.kind === "cut" && r.ref.type !== "cut" ? ` ${r.ref.type}` : ""}` : "–";
      const b = r.edit ? `${r.edit.kind} ${r.edit.start.toFixed(2)}${r.edit.end != null ? `-${r.edit.end.toFixed(2)}` : ""}${r.edit.kind === "cut" && r.edit.type !== "cut" ? ` ${r.edit.type}` : ""}` : "–";
      const err = r.dStart != null ? `${sgn(r.dStart)}${r.dEnd != null ? ` / ${sgn(r.dEnd)}` : ""}` : "";
      L.push(`${a} | ${b} | ${err} | ${r.verdict.toUpperCase()}${r.why.length ? `: ${r.why.join("; ")}` : ""}${r.fix ? ` → ${r.fix}` : ""}`);
    }
    if (c.rows.length > 160) L.push(`... and ${c.rows.length - 160} more rows.`);
  }
  for (const h of c.habits) L.push(`${h.what}: reference ${h.ref}, edit ${h.edit} ${h.pass ? "PASS" : "FAIL"}`);
  if (c.graphics) L.push(`${c.graphics} ${c.graphics === 1 ? "graphic draws" : "graphics draw"} its own text and motion: the plan cannot see inside ${c.graphics === 1 ? "it" : "them"} (a text or caption a graphic draws reads as missing here); the preview's frames check ${c.graphics === 1 ? "it" : "them"}.`);
  L.push(`Result: ${c.counts.pass} pass, ${c.counts.fail} fail, ${c.counts.missing} missing, ${c.counts.extra} extra${c.habits.length ? `; ${c.habits.filter((h) => h.pass).length} of ${c.habits.length} habits` : ""}: ${c.pass ? "the edit matches the spec." : "fix the biggest difference first (one apply_edits), then check again: this part renders nothing."}`);
  return L.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Where the worker keeps a filmstrip and a comparison (the API looks there first: asked before, kept)
// ---------------------------------------------------------------------------------------------
/** r1: the version of python/recreate.py's output (a change there makes new files, not stale ones). */
const KEY_V = "r1";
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
};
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
  L.push(`Motion: reference ${mw(r.motion.reference)}; render ${mw(r.motion.render)}; error start ${t.startS}s, end ${t.endS}s, peak ${t.peakS}s → ${tPass ? "PASS" : "FAIL"}.`);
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
  return L.join("\n");
}
