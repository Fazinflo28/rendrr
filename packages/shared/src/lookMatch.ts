// match_look: a reference picture's colour grade copied onto footage, as a 3D LUT (.cube) the edit uses like any
// imported LUT (set_grade lut, its amount the strength). Measured from pixels: the footage's frames (as its grade shows
// them, without a LUT) and the reference picture, worked in Oklab. A picture's colours and brightness are mostly
// what was filmed (a night sky is blue and dark with no grade at all), so only what a grade does is copied: the tint
// of the greys in the shadows, midtones and highlights, how colourful it is, the black and white levels, part of the
// contrast and a little of the overall brightness, each held inside limits. Tuned on known looks put on unrelated
// pictures (test/look-match.test.ts): the footage ends up nearer the same look put on it directly.

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toGam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

type V3 = [number, number, number];
/** Display RGB (0-1, sRGB curve) to Oklab. */
export function rgbToOklab(r: number, g: number, b: number): V3 {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** Oklab to linear RGB (not clamped). */
function oklabToLin(L: number, a: number, b: number): V3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
/** Oklab to display RGB; a colour outside RGB loses colourfulness (not brightness) until it fits. */
export function oklabToRgb(L: number, a: number, b: number): V3 {
  L = clamp01(L);
  const fits = (k: number) => { const p = oklabToLin(L, a * k, b * k); return p.every((v) => v >= -1e-4 && v <= 1 + 1e-4); };
  let k = 1;
  if (!fits(1)) { let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; } k = lo; }
  const p = oklabToLin(L, a * k, b * k);
  return [clamp01(toGam(clamp01(p[0]))), clamp01(toGam(clamp01(p[1]))), clamp01(toGam(clamp01(p[2])))];
}

/** Percentiles used for the brightness curve. */
const PCT = [0.005, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.995];
function quantiles(sorted: Float64Array, ps: number[]): number[] {
  const n = sorted.length;
  return ps.map((p) => { const i = Math.min(n - 1, Math.max(0, p * (n - 1))), lo = Math.floor(i), hi = Math.min(n - 1, lo + 1); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); });
}
/** Piecewise-linear through points (xs rising), held flat outside. */
function interp(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return ys[i - 1] + (ys[i] - ys[i - 1]) * t; }
  return ys[ys.length - 1];
}

type Lab = { L: Float64Array; a: Float64Array; b: Float64Array; n: number };
/** Pixels (RGB bytes, 3 per pixel) to Oklab, at most `max` of them, spread evenly. */
function labOf(px: ArrayLike<number>, f?: (r: number, g: number, b: number) => V3, max = 80_000): Lab {
  const all = Math.floor(px.length / 3), step = Math.max(1, Math.floor(all / max)), n = Math.floor(all / step);
  const L = new Float64Array(n), a = new Float64Array(n), b = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const i = k * step * 3;
    let v: V3 = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    if (f) v = f(v[0], v[1], v[2]);
    const o = rgbToOklab(v[0], v[1], v[2]);
    L[k] = o[0]; a[k] = o[1]; b[k] = o[2];
  }
  return { L, a, b, n };
}

/** Shadows, midtones, highlights: smooth weights over a pixel's place in its picture's brightness (0 darkest, 1 brightest). */
const bands = (u: number): V3 => [(1 - u) * (1 - u), 2 * u * (1 - u), u * u];
/** Per band (shadows, midtones, highlights): the tint of the picture's least colourful pixels (its greys) and how
 *  colourful it is (rms distance from that tint). */
type Cast = { cast: [number, number]; rms: number; w: number };
function casts(x: Lab, rank: (L: number) => number): Cast[] {
  const c = new Float64Array(x.n);
  for (let i = 0; i < x.n; i++) c[i] = Math.hypot(x.a[i], x.b[i]);
  const cut = quantiles(Float64Array.from(c).sort(), [LOOK_TUNING.grey])[0] + 1e-6;
  const acc = [0, 1, 2].map(() => ({ gw: 0, ga: 0, gb: 0, w: 0 }));
  const ws: V3[] = new Array(x.n);
  for (let i = 0; i < x.n; i++) {
    ws[i] = bands(rank(x.L[i]));
    for (let k = 0; k < 3; k++) { const w = ws[i][k], s = acc[k]; s.w += w; if (c[i] <= cut) { s.gw += w; s.ga += w * x.a[i]; s.gb += w * x.b[i]; } }
  }
  const cast = acc.map((s) => [s.ga / (s.gw || 1), s.gb / (s.gw || 1)] as [number, number]);
  const sq = [0, 0, 0];
  for (let i = 0; i < x.n; i++) for (let k = 0; k < 3; k++) sq[k] += ws[i][k] * ((x.a[i] - cast[k][0]) ** 2 + (x.b[i] - cast[k][1]) ** 2);
  return acc.map((s, k) => ({ cast: cast[k], rms: Math.sqrt(sq[k] / (s.w || 1)), w: s.w }));
}

/** How much of the reference's look each part copies (1 = all of it). */
export const LOOK_TUNING = { median: 0.15, shape: 0.25, ends: 0.6, tint: 1, colour: 0.7, grey: 0.3 };

/** How far the look may move the footage. */
export const LOOK_LIMITS = { slope: [0.4, 2.5], medianShift: 0.15, tintShift: 0.07, spread: [0.6, 1.5] } as const;

export type LookTransfer = {
  /** Display RGB in, display RGB out (0-1). */
  fn: (r: number, g: number, b: number) => V3;
  /** What it does, in plain words. */
  text: string;
  /** Measured numbers (tests, the result's text). */
  stats: { medianFrom: number; medianTo: number; refMedian: number; colourFrom: number; colourTo: number; refColour: number; mono: boolean };
};

const HUES: [number, string][] = [[20, "pink-red"], [45, "red"], [70, "orange"], [95, "yellow"], [130, "yellow-green"], [165, "green"], [210, "teal"], [250, "blue"], [295, "purple"], [340, "magenta"], [380, "pink-red"]];
const hueName = (a: number, b: number) => { let h = (Math.atan2(b, a) * 180) / Math.PI; if (h < 0) h += 360; if (h < 20) h += 360; return HUES.find(([to]) => h <= to)![1]; };

/**
 * The look of `ref` (a picture's pixels) for footage whose pixels are `target` (as it looks now: `targetLook` is its
 * grade without a LUT). The result maps display RGB to display RGB; buildLookCube writes it as a .cube.
 */
export function lookTransfer(target: ArrayLike<number>, ref: ArrayLike<number>, targetLook?: (r: number, g: number, b: number) => V3): LookTransfer {
  const T = labOf(target, targetLook), R = labOf(ref);
  if (T.n < 50 || R.n < 50) throw new Error("Too few pixels to measure the look.");
  const ts = Float64Array.from(T.L).sort(), rs = Float64Array.from(R.L).sort();
  const tq = quantiles(ts, PCT), rq = quantiles(rs, PCT);
  // Brightness rank in each picture (0 darkest .. 1 brightest), from its percentiles.
  const rankXs = (q: number[]) => { const xs: number[] = [0], ys: number[] = [0]; q.forEach((x, i) => { if (x > xs[xs.length - 1] + 1e-4) { xs.push(x); ys.push(PCT[i]); } }); if (1 > xs[xs.length - 1] + 1e-4) { xs.push(1); ys.push(1); } return (L: number) => interp(xs, ys, L); };
  const tRank = rankXs(tq), rRank = rankXs(rq);

  // ---- brightness curve ----
  // The reference's tone SHAPE round its median (contrast), its black and white levels (a lifted black, rolled-off
  // highlights), and only part of its overall brightness: how bright a picture is is mostly what is in it (a night
  // sky, a white wall), not its grade.
  const K = LOOK_TUNING;
  const [smin, smax] = LOOK_LIMITS.slope;
  const midT = tq[7], midR = rq[7];
  const newMid = midT + Math.max(-LOOK_LIMITS.medianShift, Math.min(LOOK_LIMITS.medianShift, K.median * (midR - midT)));
  const want = PCT.map((_, i) => {
    let y = newMid + (tq[i] - midT) + K.shape * ((rq[i] - midR) - (tq[i] - midT));
    const end = i <= 1 || i >= PCT.length - 2 ? K.ends : 0;
    return y + end * (rq[i] - y);
  });
  const xs: number[] = [], ys: number[] = [];
  PCT.forEach((_, i) => { if (!xs.length || tq[i] > xs[xs.length - 1] + 0.004) { xs.push(tq[i]); ys.push(want[i]); } });
  // Built out from the point nearest the footage's median, each step's slope held inside the limits.
  let mid = 0;
  xs.forEach((x, i) => { if (Math.abs(x - midT) < Math.abs(xs[mid] - midT)) mid = i; });
  const out = new Array(xs.length).fill(0);
  out[mid] = ys[mid];
  const sl = (i: number, j: number) => Math.min(smax, Math.max(smin, (ys[j] - ys[i]) / (xs[j] - xs[i])));
  for (let i = mid + 1; i < xs.length; i++) out[i] = out[i - 1] + sl(i - 1, i) * (xs[i] - xs[i - 1]);
  for (let i = mid - 1; i >= 0; i--) out[i] = out[i + 1] - sl(i, i + 1) * (xs[i + 1] - xs[i]);
  const n = xs.length;
  const endLo = Math.min(1.5, Math.max(smin, n > 1 ? sl(0, 1) : 1)), endHi = Math.min(1.5, Math.max(smin, n > 1 ? sl(n - 2, n - 1) : 1));
  const cx = [0, ...xs, 1], cy = [out[0] - endLo * xs[0], ...out, out[n - 1] + endHi * (1 - xs[n - 1])];
  // Sampled, smoothed (no kinks between the percentiles) and kept rising.
  const N = 128, curve = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) curve[i] = interp(cx, cy, i / N);
  const sm = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) { let s = 0, w = 0; for (let k = -4; k <= 4; k++) { const j = Math.min(N, Math.max(0, i + k)), g = Math.exp(-(k * k) / 8); s += curve[j] * g; w += g; } sm[i] = s / w; }
  for (let i = 0; i <= N; i++) sm[i] = clamp01(i ? Math.max(sm[i], sm[i - 1]) : sm[i]);
  const tone = (L: number) => { const x = clamp01(L) * N, i = Math.min(N - 1, Math.floor(x)); return sm[i] + (sm[i + 1] - sm[i]) * (x - i); };

  // ---- colour ----
  // A grade shows in what it does to the greys: the tint of each picture's least colourful pixels in its shadows,
  // midtones and highlights (teal shadows, warm highlights) is its grade's tint; the colours themselves are mostly
  // what was filmed. So: the footage's grey tint per band onto the reference's, and its colourfulness per band
  // toward the reference's, round its own greys.
  const tc = casts(T, tRank), rc = casts(R, rRank);
  const refAll = rc.reduce((s, x) => s + x.rms * x.w, 0) / (rc.reduce((s, x) => s + x.w, 0) || 1);
  const refTint = Math.max(...rc.map((x) => Math.hypot(x.cast[0], x.cast[1])));
  // A black-and-white (or near) reference: the colour goes, as it should.
  const mono = refAll < 0.012 && refTint < 0.012;
  const [lo, hi] = LOOK_LIMITS.spread;
  const maps = tc.map((t, k) => {
    const r = rc[k];
    const sc = mono ? 0.03 : Math.min(hi, Math.max(lo, Math.pow((r.rms + 1e-4) / (t.rms + 1e-4), K.colour)));
    let d: [number, number] = [K.tint * (r.cast[0] - t.cast[0]), K.tint * (r.cast[1] - t.cast[1])];
    const dn = Math.hypot(d[0], d[1]);
    if (dn > LOOK_LIMITS.tintShift) d = [(d[0] * LOOK_LIMITS.tintShift) / dn, (d[1] * LOOK_LIMITS.tintShift) / dn];
    return { sc, from: t.cast, to: [t.cast[0] + d[0], t.cast[1] + d[1]] as [number, number] };
  });

  const fn = (r: number, g: number, b: number): V3 => {
    const [L, A, B] = rgbToOklab(r, g, b);
    const w = bands(tRank(L));
    let a2 = 0, b2 = 0;
    for (let k = 0; k < 3; k++) {
      const { sc, from, to } = maps[k];
      a2 += w[k] * (sc * (A - from[0]) + to[0]);
      b2 += w[k] * (sc * (B - from[1]) + to[1]);
    }
    return oklabToRgb(tone(L), a2, b2);
  };

  // ---- what it did, measured on the footage itself ----
  const after = new Float64Array(T.n);
  let cFrom = 0, cTo = 0, cRef = 0;
  for (let i = 0; i < T.n; i++) {
    const rgb = oklabToRgb(T.L[i], T.a[i], T.b[i]), o = rgbToOklab(...fn(rgb[0], rgb[1], rgb[2]));
    after[i] = o[0]; cFrom += Math.hypot(T.a[i], T.b[i]); cTo += Math.hypot(o[1], o[2]);
  }
  for (let i = 0; i < R.n; i++) cRef += Math.hypot(R.a[i], R.b[i]);
  cFrom /= T.n; cTo /= T.n; cRef /= R.n;
  const medTo = quantiles(after.sort(), [0.5])[0];
  const said: string[] = [];
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  said.push(`brightness (median) ${pc(tq[7])} → ${pc(medTo)} (reference ${pc(rq[7])})`);
  const span = (q: number[]) => q[13] - q[1];
  if (Math.abs(span(rq) - span(tq)) > 0.03) said.push(`${span(rq) > span(tq) ? "more" : "less"} contrast`);
  if (rq[1] > 0.12 && rq[1] > tq[1] + 0.03) said.push("lifted blacks");
  if (rq[13] < 0.9 && rq[13] < tq[13] - 0.03) said.push("softer highlights");
  if (mono) said.push("black and white");
  else {
    said.push(`colour ${cTo > cFrom * 1.08 ? "richer" : cTo < cFrom * 0.92 ? "softer" : "about as strong"} (${(cTo / (cFrom || 1)).toFixed(2)}x)`);
    const tints = (["shadows", "midtones", "highlights"] as const).map((nm, k) => { const m = rc[k].cast; return Math.hypot(m[0], m[1]) > 0.012 ? `${nm} ${hueName(m[0], m[1])}` : ""; }).filter(Boolean);
    if (tints.length) said.push(`tints: ${tints.join(", ")}`);
  }
  return { fn, text: said.join(", "), stats: { medianFrom: tq[7], medianTo: medTo, refMedian: rq[7], colourFrom: cFrom, colourTo: cTo, refColour: cRef, mono } };
}

/** The look as a .cube file (3D, `size` points a side, red changing fastest). */
export function buildLookCube(fn: (r: number, g: number, b: number) => V3, title: string, size = 33): string {
  const lines = [`TITLE "${title.replace(/["\r\n]/g, "").slice(0, 100)}"`, "# Made by Rendrr match_look from a reference picture", `LUT_3D_SIZE ${size}`, "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 1 1 1"];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const v = fn(r / (size - 1), g / (size - 1), b / (size - 1));
    lines.push(`${v[0].toFixed(5)} ${v[1].toFixed(5)} ${v[2].toFixed(5)}`);
  }
  return lines.join("\n") + "\n";
}
