// Style files from the user's own edits (save_style fromProjectId; apply_edits apply_style styleId; Assets > Style files).
//
// An edit is read into a recipe: what can be set the same way on any video (format, captions, sound, grade, the
// background, the export, one transition everywhere, one music bed) and what has to be done again on the new video's
// own words (cut pace, zooms, b-roll, graphics, text, sound effects), measured as rates and lengths. The style file's
// code is a skill file: markdown with the fixed settings as apply_edits ops (applied as they are) and a checklist
// with the numbers for the AI to carry out on the next video, plus the AI's own notes on how the edit was made.
import { EditOpSchema, type EditOp } from "./ops";
import type { Timeline } from "./timeline";

export type EditRecipe = {
  v: 1;
  source: { project: string; aspect: string; seconds: number };
  format: { aspect: string; framing?: unknown; rotate?: number; background?: unknown; export?: unknown };
  captions: { on: boolean; look: string; style?: Record<string, unknown> };
  audio?: Record<string, unknown>;
  grade?: Record<string, unknown>;
  pacing: { clips: number; avgShot: number; medianShot: number; cutsPerMin: number; speedChanges: number };
  zooms: { count: number; perMin: number; minScale: number; maxScale: number; avgLen: number };
  transitions: { type: string; count: number; duration: number }[];
  broll: { count: number; perMin: number; avgLen: number; share: number; firstAt: number | null };
  graphics: { graphicId: string; name: string; count: number; avgLen: number; firstAt: number }[];
  text: { sample: string; anim?: string; style?: unknown; count: number; avgLen: number }[];
  music: { trackId?: string; soundId?: string; assetKey?: string; gainDb?: number; share: number }[];
  sfx: { count: number; perMin: number; ids: string[] };
  motionBlur: number;
  /** The AI's own words on how the edit was made: the judgements numbers cannot hold. */
  notes: string[];
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const len = (c: { start: number; end: number }) => Math.max(0, c.end - c.start);
const isEmpty = (o: unknown) => o == null || (typeof o === "object" && !Array.isArray(o) && !Object.keys(o as object).length);

/** Reads an edit's timeline into a recipe. graphicNames: the names of the graphics it places, by id. */
export function editRecipe(tl: Timeline, ctx: { project: string; aspect: string; graphicNames?: Record<string, string>; notes?: string[] }): EditRecipe {
  const { v1, v2, v3, a2, a3 } = tl.tracks;
  // The edit's length: V1 clips at their speed (model B), else the footage less what is cut.
  const shot = (c: (typeof v1)[number]) => (c.freeze ? c.freeze : len(c) / ((c as { speed?: number }).speed || 1));
  const shots = v1.map(shot).filter((x) => x > 0);
  const seconds = shots.length ? shots.reduce((a, b) => a + b, 0) : tl.duration;
  const mins = Math.max(seconds / 60, 1 / 60);
  const zooms = v2.filter((c) => c.kind === "zoom" || (!c.kind && c.zoom));
  const broll = v2.filter((c) => c.kind === "broll" || (!c.kind && (c.videoId || c.assetKey) && !c.zoom));
  const trans = new Map<string, { count: number; dur: number[] }>();
  for (const c of v1) { const t = (c as { transition?: { type: string; duration: number } }).transition; if (!t || t.type === "cut") continue; const e = trans.get(t.type) ?? { count: 0, dur: [] }; e.count++; e.dur.push(t.duration); trans.set(t.type, e); }
  const graphics = new Map<string, { n: number; lens: number[]; first: number }>();
  const texts = new Map<string, { sample: string; anim?: string; style?: unknown; lens: number[] }>();
  for (const c of v3) {
    if (c.kind === "graphic" && c.graphicId) { const g = graphics.get(c.graphicId) ?? { n: 0, lens: [], first: c.start }; g.n++; g.lens.push(len(c)); g.first = Math.min(g.first, c.start); graphics.set(c.graphicId, g); }
    if (c.kind === "text" && c.text) { const k = JSON.stringify([c.style ?? null, c.anim ?? null]); const e = texts.get(k) ?? { sample: c.text.slice(0, 60), anim: c.anim, style: c.style, lens: [] }; e.lens.push(len(c)); texts.set(k, e); }
  }
  const music = new Map<string, { trackId?: string; soundId?: string; assetKey?: string; gainDb?: number; s: number }>();
  for (const c of a2) { const k = c.trackId || c.soundId || c.assetKey || c.id; const e = music.get(k) ?? { trackId: c.trackId, soundId: c.soundId, assetKey: c.assetKey, gainDb: c.gainDb, s: 0 }; e.s += len(c); music.set(k, e); }
  // The grade most V1 clips share (the look of the edit).
  const grades = new Map<string, number>();
  for (const c of v1) { const g = (c as { grade?: unknown }).grade; if (!isEmpty(g)) { const k = JSON.stringify(g); grades.set(k, (grades.get(k) ?? 0) + 1); } }
  const topGrade = [...grades.entries()].sort((a, b) => b[1] - a[1])[0];
  const blur = [...v1, ...v2, ...v3].map((c) => (c as { motionBlur?: number }).motionBlur).filter((x): x is number => typeof x === "number");
  return {
    v: 1,
    source: { project: ctx.project, aspect: ctx.aspect, seconds: r2(seconds) },
    format: { aspect: ctx.aspect, ...(tl.framing ? { framing: tl.framing } : {}), ...(tl.rotate ? { rotate: tl.rotate } : {}), ...(tl.background ? { background: tl.background } : {}), ...(isEmpty(tl.export) ? {} : { export: tl.export }) },
    captions: { on: tl.captionsOn, look: tl.captionLook, ...(isEmpty(tl.captionStyle) ? {} : { style: tl.captionStyle as Record<string, unknown> }) },
    ...(isEmpty(tl.audio) ? {} : { audio: tl.audio as Record<string, unknown> }),
    ...(topGrade && topGrade[1] >= Math.max(1, v1.length / 2) ? { grade: JSON.parse(topGrade[0]) } : {}),
    pacing: { clips: v1.length, avgShot: r2(avg(shots)), medianShot: r2(median(shots)), cutsPerMin: r2(Math.max(0, v1.length - 1) / mins), speedChanges: v1.filter((c) => ((c as { speed?: number }).speed ?? 1) !== 1 || (c as { ramp?: unknown[] }).ramp?.length).length },
    zooms: { count: zooms.length, perMin: r2(zooms.length / mins), minScale: zooms.length ? Math.min(...zooms.map((z) => z.zoom ?? 1)) : 0, maxScale: zooms.length ? Math.max(...zooms.map((z) => z.zoom ?? 1)) : 0, avgLen: r2(avg(zooms.map(len))) },
    transitions: [...trans.entries()].map(([type, e]) => ({ type, count: e.count, duration: r2(avg(e.dur)) })).sort((a, b) => b.count - a.count),
    broll: { count: broll.length, perMin: r2(broll.length / mins), avgLen: r2(avg(broll.map(len))), share: r2(Math.min(1, broll.reduce((a, c) => a + len(c), 0) / Math.max(seconds, 0.01))), firstAt: broll.length ? r2(Math.min(...broll.map((c) => c.start))) : null },
    graphics: [...graphics.entries()].map(([graphicId, g]) => ({ graphicId, name: ctx.graphicNames?.[graphicId] ?? graphicId, count: g.n, avgLen: r2(avg(g.lens)), firstAt: r2(g.first) })),
    text: [...texts.values()].map((e) => ({ sample: e.sample, ...(e.anim ? { anim: e.anim } : {}), ...(e.style ? { style: e.style } : {}), count: e.lens.length, avgLen: r2(avg(e.lens)) })),
    music: [...music.values()].map((e) => ({ ...(e.trackId ? { trackId: e.trackId } : {}), ...(e.soundId ? { soundId: e.soundId } : {}), ...(e.assetKey && !e.trackId && !e.soundId ? { assetKey: e.assetKey } : {}), ...(e.gainDb != null ? { gainDb: e.gainDb } : {}), share: r2(Math.min(1, e.s / Math.max(seconds, 0.01))) })),
    sfx: { count: a3.length, perMin: r2(a3.length / mins), ids: [...new Set(a3.map((c) => c.sfxId || c.assetKey).filter((x): x is string => !!x))].slice(0, 20) },
    motionBlur: blur.length ? Math.round(avg(blur)) : 0,
    notes: (ctx.notes ?? []).map((n) => n.trim()).filter(Boolean),
  };
}

/** An op from stored values: kept whole when it is valid, else only the fields that are valid alone. */
function opFrom(op: string, fields: Record<string, unknown>): EditOp | null {
  const whole = EditOpSchema.safeParse({ op, ...fields });
  if (whole.success) return whole.data;
  const ok: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (EditOpSchema.safeParse({ op, [k]: v }).success) ok[k] = v;
  if (!Object.keys(ok).length) return null;
  const part = EditOpSchema.safeParse({ op, ...ok });
  return part.success ? part.data : null;
}

/** The fixed settings: apply_edits ops that set them on any edit as they are. */
export function editStyleOps(r: EditRecipe): EditOp[] {
  const ops: (EditOp | null)[] = [];
  ops.push(opFrom("set_captions", { on: r.captions.on, look: r.captions.look }));
  if (r.captions.style) ops.push(opFrom("set_caption_style", r.captions.style));
  if (r.audio) ops.push(opFrom("set_audio", r.audio));
  if (r.grade) ops.push(opFrom("set_grade", { all: true, ...r.grade }));
  if (r.format.framing) { const f = r.format.framing as Record<string, unknown>; ops.push(opFrom("set_framing", { scale: f.scale, x: f.x, y: f.y })); }
  if (r.format.background) ops.push(opFrom("set_background", r.format.background as Record<string, unknown>));
  if (r.format.export) ops.push(opFrom("set_export", r.format.export as Record<string, unknown>));
  // One transition on most cuts: the same on every cut of the new edit.
  const t = r.transitions[0];
  if (t && t.count >= Math.max(2, (r.pacing.clips - 1) * 0.6)) ops.push(opFrom("set_transition", { all: true, type: t.type, duration: t.duration }));
  // One music bed under the whole edit (a library track or the user's own file).
  const bed = r.music.find((m) => m.share >= 0.6 && (m.trackId || m.soundId));
  if (bed) ops.push(opFrom("add_music", { ...(bed.trackId ? { trackId: bed.trackId } : { soundId: bed.soundId }), ...(bed.gainDb != null ? { gainDb: bed.gainDb } : {}) }));
  return ops.filter((o): o is EditOp => !!o);
}

/** What the AI does again on the new video's own words: the checklist, with the numbers. */
export function editStyleChecklist(r: EditRecipe): string[] {
  const out: string[] = [];
  const p = r.pacing;
  if (p.clips > 1) out.push(`Cut pace: about ${p.cutsPerMin} cuts a minute, shots ${p.medianShot}s (median), ${p.avgShot}s on average. Tight cuts on the new video's own words: fillers, pauses and false starts out, never a word cut.`);
  if (p.speedChanges) out.push(`Speed: ${p.speedChanges} of ${p.clips} shots had their speed changed or ramped; do the same where the new video has the same kind of moment.`);
  if (r.zooms.count) out.push(`Zooms: about ${r.zooms.perMin} a minute (${r.zooms.count} in ${r.source.seconds}s), ${r.zooms.minScale === r.zooms.maxScale ? `${r.zooms.minScale}x` : `${r.zooms.minScale}-${r.zooms.maxScale}x`}, ${r.zooms.avgLen}s each: on the new video's key words and punchlines.`);
  else out.push("Zooms: none. Add none.");
  const extra = r.transitions.slice(editStyleOps(r).some((o) => o.op === "set_transition") ? 1 : 0);
  if (extra.length) out.push(`Transitions: ${extra.map((t) => `${t.type} ${t.duration}s on ${t.count} cut${t.count > 1 ? "s" : ""}`).join(", ")}: on the same kind of cut (a new section, a change of place).`);
  if (r.broll.count) out.push(`B-roll: about ${r.broll.perMin} clips a minute, ${r.broll.avgLen}s each, ${Math.round(r.broll.share * 100)}% of the edit covered${r.broll.firstAt != null ? `, the first at ${r.broll.firstAt}s` : ""}: chosen for the new video's own words, starting on them, never repeated.`);
  for (const g of r.graphics) out.push(`Graphic "${g.name}" (${g.graphicId}): ${g.count}x, ${g.avgLen}s each${g.count === 1 ? `, at ${g.firstAt}s` : ""}. Place it again with add_graphic graphicId ${g.graphicId} (new words in its params) where the new video calls for it.`);
  for (const t of r.text) out.push(`Text layers like "${t.sample}"${t.anim ? `, animation ${t.anim}` : ""}: ${t.count}x, ${t.avgLen}s each. add_text with the same style${t.style ? ` ${JSON.stringify(t.style)}` : ""}, on the new video's own words.`);
  const bedSet = editStyleOps(r).some((o) => o.op === "add_music");
  const others = r.music.filter((m) => !(bedSet && m.share >= 0.6 && (m.trackId || m.soundId)));
  if (others.length) out.push(`Music: ${others.map((m) => `${m.trackId || m.soundId || m.assetKey}${m.gainDb != null ? ` at ${m.gainDb} dB` : ""} under ${Math.round(m.share * 100)}%`).join("; ")}.`);
  if (r.sfx.count) out.push(`Sound effects: about ${r.sfx.perMin} a minute (${r.sfx.ids.slice(0, 6).join(", ")}), on cuts, zooms and graphics as before.`);
  if (r.motionBlur) out.push(`Motion blur ${r.motionBlur} on keyframed moves.`);
  if (r.format.rotate) out.push(`The footage was turned ${r.format.rotate}°: only if the new footage is filmed the same way.`);
  out.push(`Shape: this edit was ${r.format.aspect}. If the new edit is another shape, keep the caption position and framing by eye.`);
  return out;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "style";

/** The style file's code: a skill file the AI follows to give the next video the same edit. */
export function editStyleCode(name: string, r: EditRecipe, id?: string): string {
  const ops = editStyleOps(r), list = editStyleChecklist(r);
  return [
    "---",
    `name: ${slug(name)}`,
    `description: Rendrr edit style "${name}", saved from the edit "${r.source.project}" (${r.format.aspect}, ${r.source.seconds}s). Use it to give a new video the same edit.`,
    "---",
    "",
    `# ${name}`,
    "",
    editStyleSummary(r),
    "",
    "## How to apply",
    "",
    `1. apply_edits [{"op": "apply_style", "styleId": "${id ?? "<this style file's id>"}"}] sets the fixed settings below on the new edit (or send them yourself) and returns the checklist.`,
    "2. Read the new video whole, then carry out the checklist on its own words: the numbers are what this edit did, not a script.",
    "3. check_edit, fix, then render_preview once.",
    "",
    "## Fixed settings (apply_edits)",
    "",
    "```json",
    JSON.stringify(ops, null, 2),
    "```",
    "",
    "## Checklist",
    "",
    ...list.map((l) => `- ${l}`),
    ...(r.notes.length ? ["", "## How this edit was made", "", ...r.notes.map((n) => `- ${n}`)] : []),
    "",
    "## Recipe (measured from the edit)",
    "",
    "```json",
    JSON.stringify(r, null, 2),
    "```",
    "",
  ].join("\n");
}

/** One line for the Assets card and list_styles. */
export function editStyleSummary(r: EditRecipe): string {
  const bits = [
    r.captions.on ? `${r.captions.look} captions` : "no captions",
    r.pacing.clips > 1 ? `${r.pacing.cutsPerMin} cuts/min` : null,
    r.zooms.count ? `${r.zooms.perMin} zooms/min` : null,
    r.broll.count ? `b-roll ${Math.round(r.broll.share * 100)}%` : null,
    r.graphics.length ? `${r.graphics.length} graphic${r.graphics.length > 1 ? "s" : ""}` : null,
    r.music.length ? "music" : null,
    r.sfx.count ? `${r.sfx.count} sfx` : null,
    r.grade ? "graded" : null,
  ].filter(Boolean);
  return `${r.format.aspect}: ${bits.join(", ")}.`;
}
