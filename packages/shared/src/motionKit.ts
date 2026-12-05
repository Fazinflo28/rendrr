// rendrr: the motion kit every custom graphic has (window.rendrr), for recreating a reference frame by frame: keys
// with eases, the reference's camera played on a whole world, directional motion blur (from a move, or the measured
// table compare_to_reference gives), draw-on strokes and scrambled letters. Pure functions of t, so a graphic that
// uses them can say window.renderFramePure = true. Injected with the clock, before the page's own scripts.
//
// Learned from recreating references: (1) a camera move moves the WHOLE world, background and texture included,
// never elements over a still background; (2) motion blur only where the reference has it and as much as it has
// (most references keep camera moves sharp; a "realistic" shutter blur on every move smears them); (3) a cursor
// that clicks lands its tip on the thing it clicks, and what the click sets off starts from that point.
export const GRAPHIC_MOTION_KIT = `(() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const bezier = (x1, y1, x2, y2) => (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bx = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const by = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 26; i++) { const v = bx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return by(t);
  };
  const ease = {
    linear: (x) => x,
    in: (x) => x * x * x,
    out: (x) => 1 - Math.pow(1 - x, 3),
    inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    expo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
    travel: bezier(0.45, 0, 0.15, 1), settle: bezier(0.16, 1, 0.3, 1), fade: bezier(0.4, 0, 0.2, 1),
    bezier,
  };
  const easeOf = (e) => (typeof e === "function" ? e : Array.isArray(e) ? bezier(e[0], e[1], e[2], e[3]) : ease[e] || ease.linear);
  // keys: [[t, v1, v2, ..., ease?], ...]; each segment eases with the ease on its END key (a name, [x1,y1,x2,y2] or a function)
  const kf = (t, keys) => {
    const vals = (k) => k.slice(1).filter((v) => typeof v === "number");
    if (t <= keys[0][0]) return vals(keys[0]);
    for (let i = 1; i < keys.length; i++) {
      const b = keys[i];
      if (t <= b[0]) {
        const a = keys[i - 1], last = b[b.length - 1], e = typeof last === "number" ? ease.linear : easeOf(last);
        const p = e((t - a[0]) / (b[0] - a[0] || 1)), A = vals(a), B = vals(b);
        return B.map((v, j) => A[j] + (v - A[j]) * p);
      }
    }
    return vals(keys[keys.length - 1]);
  };
  const ramp = (t, a, b, e) => easeOf(e)(clamp((t - a) / (b - a || 1), 0, 1));
  // trim-path draw-on of a path with pathLength="1": k dashes growing together (the reference's multi-stroke draw)
  const dash = (p, k = 1) => { if (p <= 0) return "0 1"; if (p >= 1) return "none"; const d = (p / k).toFixed(4), g = ((1 - p) / k).toFixed(4); return Array(k).fill(d + " " + g).join(" "); };

  // ---- the reference's camera (get_style {styleId, camera: true}): track = {from, fps, v: [[s, cx, cy], ...]} ----
  const camAt = (track, t) => {
    const v = track.v; if (!v || !v.length) return [1, (window.innerWidth || 0) / 2, (window.innerHeight || 0) / 2];
    const x = (t - (track.from || 0)) * (track.fps || 30), i = clamp(Math.floor(x), 0, v.length - 1), j = Math.min(v.length - 1, i + 1), f = clamp(x - i, 0, 1);
    const a = v[i], b = v[j];
    return [a[0] * Math.pow(b[0] / a[0], f), a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
  // frame = s * (world - c) + centre, on a world element (transform-origin 0 0) that holds the background too
  const place = (el, s, cx, cy, w, h) => {
    el.style.transformOrigin = "0 0";
    el.style.transform = "translate(" + (w / 2 - s * cx).toFixed(2) + "px," + (h / 2 - s * cy).toFixed(2) + "px) scale(" + s.toFixed(5) + ")";
  };
  // ---- directional blur: an SVG Gaussian per element, sigma along x and y in the element's own pixels ----
  let defs = null, ids = new WeakMap(), next = 0;
  const filterFor = (el) => {
    if (!defs) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.style.position = "absolute";
      defs = document.createElementNS("http://www.w3.org/2000/svg", "defs"); svg.appendChild(defs); document.body.appendChild(svg);
    }
    let id = ids.get(el);
    if (!id) {
      id = "rendrr-mb-" + ++next; ids.set(el, id);
      const f = document.createElementNS("http://www.w3.org/2000/svg", "filter"), g = document.createElementNS("http://www.w3.org/2000/svg", "feGaussianBlur");
      f.setAttribute("id", id); f.setAttribute("x", "-50%"); f.setAttribute("y", "-50%"); f.setAttribute("width", "200%"); f.setAttribute("height", "200%");
      f.setAttribute("color-interpolation-filters", "sRGB"); g.setAttribute("edgeMode", "duplicate"); f.appendChild(g); defs.appendChild(f);
    }
    return id;
  };
  // blur(el, sx, sy, keep): keep = other filters to chain before it (e.g. "url(#warp)")
  const blur = (el, sx, sy, keep) => {
    sx = Math.abs(sx || 0); sy = Math.abs(sy || 0);
    if (sx < 0.3 && sy < 0.3) { el.style.filter = keep || ""; return; }
    const id = filterFor(el);
    document.getElementById(id).firstChild.setAttribute("stdDeviation", sx.toFixed(2) + " " + sy.toFixed(2));
    el.style.filter = (keep ? keep + " " : "") + "url(#" + id + ")";
  };
  // camera(el, track, t, {w, h, blur: shutter share (0 = none, the default), keep}): plays the track on a world element
  const camera = (el, track, t, o = {}) => {
    const w = o.w || window.innerWidth, h = o.h || window.innerHeight, c = camAt(track, t);
    place(el, c[0], c[1], c[2], w, h);
    if (o.blur) {
      const p = camAt(track, t - o.blur / (track.fps || 30)), dx = p[0] * (p[1] - c[1]), dy = p[0] * (p[2] - c[2]), z = Math.abs(1 - p[0] / c[0]) * Math.min(w, h) * 0.25;
      blur(el, (Math.abs(dx) * 0.5 + z) / c[0], (Math.abs(dy) * 0.5 + z) / c[0], o.keep);
    }
    return c;
  };
  // moveBlur(el, pos, t, {shutter: 0.5, fps: 30, scale: 1, keep}): blur along a move; pos(t) -> [x, y] in the element's
  // parent pixels; scale: the element's own scale (the blur is set in its pixels)
  const moveBlur = (el, pos, t, o = {}) => {
    const sh = o.shutter == null ? 0.5 : o.shutter, a = pos(t), b = pos(t - sh / (o.fps || 30)), k = (o.scale || 1);
    blur(el, ((a[0] - b[0]) * 0.5) / k, ((a[1] - b[1]) * 0.5) / k, o.keep);
    return a;
  };
  // frameBlur(el, table, t): the measured blur (compare_to_reference's BLUR TABLE {fps, from, v: [[x, y], ...]}) on
  // the scene's root, so the whole frame is exactly as blurred as the reference's along each axis
  const frameBlur = (el, table, t, keep) => {
    const v = table.v || [], x = (t - (table.from || 0)) * (table.fps || 30), i = Math.floor(x), f = x - i;
    const at = (k) => (k >= 0 && k < v.length ? v[k] : [0, 0]);
    const a = at(i), b = at(i + 1);
    blur(el, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, keep);
  };
  // scramble(text, t, a, b, seed): letters are random until each settles, left to right, from a to b (the "decode" look)
  const GLYPHS = "ABCDEFGHKMNPRSTUVWXYZ0123456789";
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const scramble = (text, t, a, b, seed = 1, fps = 24) => {
    const n = text.length, frame = Math.floor(t * fps);
    let out = "";
    for (let i = 0; i < n; i++) {
      const c = text[i], settle = a + ((b - a) * (i + 1)) / n, start = a + ((b - a) * i) / n - (b - a) / n;
      out += c === " " || t >= settle ? c : t < start ? " " : GLYPHS[Math.floor(hash(frame + seed, i) * GLYPHS.length)];
    }
    return out;
  };
  window.rendrr = Object.freeze({ ease, kf, ramp, dash, camAt, camera, place, blur, moveBlur, frameBlur, scramble, clamp });
})();`;
