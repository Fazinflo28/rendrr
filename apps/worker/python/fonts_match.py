"""The font a text is set in: the shape of its letters measured from the picture (no OCR, no model), matched against
the fonts Rendrr has installed.

Measured on a text's ink (the letters as a mask, tall enough to read: a crop of the video at its own size):
  weight      stroke thickness against the letters' body height (light ... black)
  contrast    thick strokes against thin ones (high in a serif or a display face, low in a geometric sans)
  slant       the shear that makes the strokes most upright (italics lean)
  width       a letter's width against the body height (condensed ... wide)
  gap         the space between letters against the body height (tight ... tracked out)
  caps        the body against the whole line's height (an all-caps line is near 1)
  round       the share of curved edges (a geometric sans is round, a grotesque or a slab less)
  serif       horizontal edges at the top and the bottom of the body (serifs and slabs)

The table of the installed fonts is made at image build: every family and weight renders the same words and is
measured the same way (python3 fonts_match.py --build <out.json> <font dirs...>). A text is matched to the nearest
rows; the score is 0 to 1.
"""
import json
import os
import re
import sys

import cv2
import numpy as np

SAMPLE = "Hamburgefonstiv Quick Brown 2048"
SAMPLE_CAPS = "HAMBURGEFONSTIV DRAW LINES"
KEYS = ["weight", "contrast", "slant", "width", "gap", "caps", "round", "serif"]
# How much each feature counts when two texts are compared (weight and slant are the surest; width and gap depend on
# the words, so they count less).
WEIGHTS = np.array([3.0, 1.5, 2.0, 1.2, 0.6, 1.0, 0.6, 0.5])
TABLE = os.environ.get("RENDRR_FONT_TABLE", "/opt/models/fonts/table.json")


def _shear(mask, s):
    h, w = mask.shape
    m = np.float32([[1, s, -s * h / 2], [0, 1, 0]])
    return cv2.warpAffine(mask, m, (w, h), flags=cv2.INTER_NEAREST)


def features(ink):
    """The shape of the letters in a mask (True = ink), as a dict of KEYS, or None when there is too little."""
    ink = np.asarray(ink, dtype=bool)
    if ink.sum() < 60:
        return None
    ys, xs = np.nonzero(ink)
    ink = ink[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    H = ink.shape[0]
    # The body: the height of a typical letter (the x-height of a lower-case line, the cap height of a capitals line):
    # a low percentile of the letters' heights, so ascenders and descenders do not count.
    def body_of(m):
        n, _, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), 8)
        hs = [st[k][3] for k in range(1, n) if st[k][3] > 0.25 * m.shape[0] and st[k][4] > 4]
        return max(4, int(np.percentile(hs, 30))) if hs else max(4, m.shape[0])
    body = body_of(ink)
    scale = 64.0 / body
    if abs(scale - 1) > 0.05:
        ink = cv2.resize(ink.astype(np.uint8) * 255, (max(4, int(ink.shape[1] * scale)), max(4, int(H * scale))), interpolation=cv2.INTER_CUBIC) > 127
        body = body_of(ink)
    ys = np.nonzero(ink.any(axis=1))[0]
    # The body's top and bottom line: where the typical letters sit (their median top and bottom).
    n_, _, st_, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), 8)
    tb = [(st_[k][1], st_[k][1] + st_[k][3]) for k in range(1, n_) if abs(st_[k][3] - body) <= 0.2 * body]
    top, bot = (int(np.median([a for a, _ in tb])), int(np.median([b for _, b in tb]))) if tb else (int(ys.min()), int(ys.max()))
    H = ink.shape[0]
    m8 = ink.astype(np.uint8)
    # Stroke thickness: twice the distance to the edge along the strokes' middles.
    dt = cv2.distanceTransform(m8, cv2.DIST_L2, 3)
    ridge = dt[(dt > 0.5) & (dt >= cv2.dilate(dt, np.ones((3, 3), np.uint8)))]
    if len(ridge) < 10:
        return None
    weight = float(np.median(ridge) * 2 / body)
    contrast = float(np.percentile(ridge, 85) / max(0.5, np.percentile(ridge, 20)))
    # Slant: the shear that gives the sharpest column profile (upright strokes stack up).
    best, sl = -1.0, 0.0
    for s in np.linspace(-0.35, 0.35, 15):
        prof = _shear(m8, s).sum(axis=0).astype(np.float32)
        v = float(np.var(prof))
        if v > best:
            best, sl = v, float(s)
    up = _shear(m8, sl)
    # Letters: the pieces of ink across the line (dots and accents left out), their widths and the gaps between.
    n, lab, st, _ = cv2.connectedComponentsWithStats(up, 8)
    comps = [st[k] for k in range(1, n) if st[k][3] > 0.4 * body]
    if not comps:
        return None
    comps.sort(key=lambda c: c[0])
    widths = [c[2] for c in comps]
    gaps = [b[0] - (a[0] + a[2]) for a, b in zip(comps, comps[1:]) if 0 <= b[0] - (a[0] + a[2]) < 0.6 * body]
    width = float(np.median(widths) / body)
    gap = float(np.median(gaps) / body) if gaps else 0.1
    caps = float(body / H)
    # Edges: curved against straight (gradient directions), and horizontal edges at the body's top and bottom.
    gx = cv2.Sobel(m8.astype(np.float32), cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(m8.astype(np.float32), cv2.CV_32F, 0, 1, ksize=3)
    mag = np.hypot(gx, gy)
    e = mag > 0.5
    ang = np.degrees(np.arctan2(np.abs(gy[e]), np.abs(gx[e])))  # 0 = vertical edge, 90 = horizontal edge
    straight = np.mean((ang < 12) | (ang > 78)) if len(ang) else 1.0
    rnd = float(1 - straight)
    band = max(2, int(body * 0.12))
    hz = (np.degrees(np.arctan2(np.abs(gy), np.abs(gx))) > 75) & e
    at_lines = hz[max(0, top - band):top + band].sum() + hz[max(0, bot - band):bot + band].sum()
    serif = float(at_lines / max(1, e.sum()))
    return {"weight": round(weight, 4), "contrast": round(contrast, 3), "slant": round(sl, 3), "width": round(width, 3), "gap": round(gap, 3),
            "caps": round(caps, 3), "round": round(rnd, 3), "serif": round(serif, 3)}


def vec(f):
    return np.array([f[k] for k in KEYS], dtype=np.float64)


# ---------------------------------------------------------------------------------------------
# The table of installed fonts (made at image build)
# ---------------------------------------------------------------------------------------------
def _render(font, text):
    from PIL import Image, ImageDraw
    l, t, r, b = font.getbbox(text)
    im = Image.new("L", (r - l + 40, b - t + 40), 0)
    ImageDraw.Draw(im).text((20 - l, 20 - t), text, font=font, fill=255)
    return np.array(im) > 127


def _weight_of(name):
    for w, words in ((100, ["thin", "hairline"]), (200, ["extralight", "ultralight"]), (300, ["light"]), (500, ["medium"]), (600, ["semibold", "demibold"]),
                     (800, ["extrabold", "ultrabold"]), (900, ["black", "heavy"]), (700, ["bold"])):
        if any(x in name for x in words):
            return w
    return 400


GLYPHS = "ABCDEFGHIJKLMNOPRSTUVWXYZabcdefghkmnoprstuvwxyz23456789"
GW, GH = 28, 32  # a glyph's cell: 1.4 cap heights wide (x from the left edge), from 1.3 above to 0.3 below the baseline


def cell(mask, left, base, cap):
    """A letter's mask in the cell: scaled so a cap height is GH/1.6 px, its left edge and baseline at fixed places."""
    u = (GH / 1.6) / cap
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    out = np.zeros((GH, GW), np.uint8)
    xs2 = np.clip(((xs - left) * u).astype(int), 0, GW - 1)
    ys2 = np.clip(((ys - base) * u + 1.3 * GH / 1.6).astype(int), 0, GH - 1)
    out[ys2, xs2] = 1
    out = cv2.dilate(out, np.ones((2, 2), np.uint8))
    return out.astype(bool)


def glyph_cells(font):
    """Every glyph of GLYPHS in its cell (rendered big, then placed by the font's cap height)."""
    from PIL import Image, ImageDraw
    l, t, r, b = font.getbbox("H")
    cap = b - t
    _, top_h, _, _ = font.getbbox("H")
    cells = []
    for ch in GLYPHS:
        im = Image.new("L", (300, 300), 0)
        ImageDraw.Draw(im).text((50, 50), ch, font=font, fill=255)
        m = np.array(im) > 127
        # the baseline: where H's bottom sits
        base = 50 + b
        xs = np.nonzero(m.any(axis=0))[0]
        if not len(xs):
            cells.append(np.zeros((GH, GW), bool))
            continue
        cells.append(cell(m, xs.min(), base, cap))
    return np.array(cells)


def build(out, dirs):
    from PIL import ImageFont
    rows, glyphs = [], []
    files = sorted(os.path.join(d, f) for d in dirs if os.path.isdir(d) for f in os.listdir(d) if f.lower().endswith((".ttf", ".otf")))
    for path in files:
        try:
            base = ImageFont.truetype(path, 96)
        except Exception:
            continue
        family, style = base.getname()
        # The caption files carry their own names ("RC Montserrat 800"): the family is the name without them.
        family = re.sub(r"\s+\d{3}$", "", re.sub(r"^RC\s+", "", family or "")).strip()
        caption = "rendrr-captions" in path or "/public/fonts/" in path
        italic = "italic" in (style or "").lower() or "Italic" in os.path.basename(path)
        weights = []
        try:
            axes = base.get_variation_axes()
        except Exception:
            axes = []
        wax = next((a for a in axes if str(a.get("name", "")).lower() in ("weight", b"weight") or a.get("name") in ("Weight", b"Weight")), None)
        if axes and wax is not None:
            lo, hi = int(wax["minimum"]), int(wax["maximum"])
            weights = [w for w in (300, 400, 500, 600, 700, 800, 900) if lo <= w <= hi]
        if not weights:
            m = re.search(r"-(\d{3})\.ttf$", path)
            weights = [None]
            fixed = int(m.group(1)) if m else _weight_of((style or "").lower().replace(" ", ""))
        for w in weights:
            f = ImageFont.truetype(path, 96)
            if w is not None:
                try:
                    f.set_variation_by_axes([w if a is wax else a["default"] for a in axes])
                except Exception:
                    continue
            weight = w if w is not None else fixed
            gl = glyph_cells(f)
            for caps, text in ((False, SAMPLE), (True, SAMPLE_CAPS)):
                ft = features(_render(f, text))
                if ft:
                    rows.append({"family": family, "weight": weight, "italic": italic, "caps": caps, "caption": caption, "f": ft, "g": len(glyphs)})
            glyphs.append(gl)
    # Each feature's spread, to compare them on one scale.
    V = np.array([vec(r["f"]) for r in rows])
    # A robust spread (the middle half, as a standard deviation): one odd display face does not flatten a feature.
    spread = (np.percentile(V, 75, axis=0) - np.percentile(V, 25, axis=0)) / 1.35
    table = {"keys": KEYS, "std": [round(float(x), 4) for x in np.maximum(spread, 1e-3)], "fonts": rows}
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    json.dump(table, open(out, "w"))
    np.savez_compressed(out.rsplit(".", 1)[0] + "-glyphs.npz", g=np.packbits(np.array(glyphs, dtype=bool), axis=-1))
    print(f"font table: {len(rows)} rows from {len(files)} files -> {out}")


# ---------------------------------------------------------------------------------------------
# Matching
# ---------------------------------------------------------------------------------------------
_T = None


def table():
    global _T
    if _T is None:
        _T = json.load(open(TABLE)) if os.path.exists(TABLE) else {"fonts": []}
    return _T


_G = None


def glyph_table():
    global _G
    if _G is None:
        p = TABLE.rsplit(".", 1)[0] + "-glyphs.npz"
        _G = np.unpackbits(np.load(p)["g"], axis=-1)[..., :GW].astype(bool) if os.path.exists(p) else np.zeros((0,))
    return _G


def letters_of(ink):
    """The letters of a line in cells: each piece of ink (dots and accents joined to the letter below) placed by the
    line's cap height and baseline."""
    m8 = ink.astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m8, 8)
    comps = [k for k in range(1, n) if st[k][4] > 6]
    if len(comps) < 2:
        return []
    hs = np.array([st[k][3] for k in comps])
    tall = hs > 0.35 * hs.max()
    cap = float(np.percentile(hs[tall], 80))
    bottoms = np.array([st[k][1] + st[k][3] for k in comps])
    base = float(np.median(bottoms[tall]))
    cells = []
    for k in comps:
        if st[k][3] < 0.35 * hs.max():
            continue
        x, y, w, h = st[k][:4]
        c = cell(lab[y:y + h, x:x + w] == k, 0, base - y, cap)
        if c is not None:
            cells.append(c)
    return cells[:40]


def glyph_scores(cells, rows):
    """How well the letters fit each font: for each letter its best glyph (overlap of the two cells), averaged."""
    G = glyph_table()
    if not len(cells) or G.ndim < 4:
        return None
    C = np.array(cells).reshape(len(cells), -1).astype(np.float32)
    out = []
    for r in rows:
        g = G[r["g"]].reshape(len(GLYPHS), -1).astype(np.float32)
        inter = C @ g.T
        union = C.sum(1)[:, None] + g.sum(1)[None, :] - inter
        out.append(float(np.mean(np.max(inter / np.maximum(union, 1), axis=1))))
    return np.array(out)


def match(f, top=5, caps=None, ink=None):
    """The nearest installed fonts to the features f: [{family, weight, italic, caption, score}], best first, one row a
    family and weight. caps: the line is all capitals (matched against the capitals sample), None = either."""
    T = table()
    if not f or not T["fonts"]:
        return []
    std = np.array(T["std"])
    x = vec(f)
    scored = []
    for r in T["fonts"]:
        if caps is not None and r["caps"] != caps:
            continue
        d = float(np.sqrt(np.sum(WEIGHTS * ((vec(r["f"]) - x) / std) ** 2) / WEIGHTS.sum()))
        scored.append((d, r))
    scored.sort(key=lambda z: z[0])
    # The letters themselves, when the ink is given: the 80 nearest by shape are scored glyph by glyph.
    if ink is not None and "g" in (T["fonts"][0] if T["fonts"] else {}):
        short = scored[:150]
        gs = glyph_scores(letters_of(ink), [r for _, r in short])
        if gs is not None:
            scored = sorted(((1 / max(1e-3, g) - 1 + 0.15 * d, r) for (d, r), g in zip(short, gs)), key=lambda z: z[0])
    out, seen = [], set()
    for d, r in scored:
        k = (r["family"], r["weight"], r["italic"])
        if k in seen:
            continue
        seen.add(k)
        out.append({"family": r["family"], "weight": r["weight"], "italic": r["italic"], "caption": r["caption"], "score": round(1 / (1 + d), 3)})
        if len(out) >= top:
            break
    return out


def ink_in(bgr, box, color_hex):
    """The letters of a text in a crop of the picture: the pixels nearer the text's colour than the background's."""
    x, y, w, h = [int(round(v)) for v in box]
    H, W = bgr.shape[:2]
    pad = max(2, int(h * 0.15))
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
    crop = bgr[y0:y1, x0:x1].astype(np.float32)
    if crop.size == 0:
        return None
    ink_c = np.array([int(color_hex[i:i + 2], 16) for i in (5, 3, 1)], dtype=np.float32)
    border = np.concatenate([crop[0], crop[-1], crop[:, 0], crop[:, -1]])
    bg_c = np.median(border, axis=0)
    di, db = np.linalg.norm(crop - ink_c, axis=2), np.linalg.norm(crop - bg_c, axis=2)
    if np.linalg.norm(ink_c - bg_c) < 40:
        return None
    m = (di < db).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    return m > 0


def guess_fonts(video, texts, limit=40):
    """For each text (reference.py's tracks: start, end, box as shares, color): the nearest fonts, read from the
    video's own frame in the middle of the text at its full size. Sets text["fontGuess"] and text["fontShape"]."""
    if not table()["fonts"]:
        return texts
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        return texts
    VW, VH = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    # The tallest texts first (the surest), then the rest, up to the limit.
    order = sorted(range(len(texts)), key=lambda k: -texts[k]["box"][3])[:limit]
    for k in order:
        t = texts[k]
        cap.set(cv2.CAP_PROP_POS_MSEC, 1000 * (t["start"] + t["end"]) / 2)
        ok, frame = cap.read()
        if not ok:
            continue
        bx, by, bw, bh = t["box"]
        ink = ink_in(frame, (bx * VW, by * VH, bw * VW, bh * VH), t["color"])
        if ink is None:
            continue
        f = features(ink)
        if not f:
            continue
        g = match(f, caps=True if f["caps"] > 0.9 else None, ink=ink)
        if g:
            t["fontShape"] = f
            t["fontGuess"] = g
    cap.release()
    return texts


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--build":
        build(sys.argv[2], sys.argv[3:])
    else:
        print("usage: python3 fonts_match.py --build <out.json> <font dirs...>")
