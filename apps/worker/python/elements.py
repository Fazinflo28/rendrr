"""The elements of a picture, as a motion designer would split it into layers: texts, images, icons, buttons, cards
and the background, each with its box, colour and what it sits in (a label in its button, a card's contents). Then, on
a video, when each element of a scene comes on and how (fades, slides, pops, wipes), with its length and curve.

Measured, never guessed: text lines from their strokes (reference.py), the rest from edges and flat colour. No model.

  python3 elements.py --image <png> --out <json>                         one picture
  python3 elements.py --video <file> --map <map.json> --out <json>       each scene of a reference video
  python3 elements.py --video <file> --at <seconds> [--start <s>] [--dir <out dir>] --out <json>
      one moment of a video; --start: how each element came on since then; --dir: its layers too
  python3 elements.py --layers --image <png> --elements <json> --dir <out dir>
      the layers: each image, icon and text cut out (WebP with transparency), the background with every element
      painted out (plate.webp), for a graphic that rebuilds the picture layer by layer
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from reference import hexc, text_lines  # noqa: E402

FPS = 10


def r3(x):
    return round(float(x), 3)


def _flat(crop):
    """How even a crop's colour is (0 = one flat colour)."""
    if crop.size == 0:
        return 1e9
    return float(np.mean(np.std(crop.reshape(-1, 3).astype(np.float32), axis=0)))


def _flat_share(px):
    """The share of the pixels within a small distance of their median colour (1 = one flat colour; rounded corners,
    anti-aliasing and a label leave it high)."""
    px = px.reshape(-1, 3).astype(np.float32)
    if not len(px):
        return 0.0
    return float(np.mean(np.linalg.norm(px - np.median(px, axis=0), axis=1) < 22))


def _colours(px):
    """How many colours make up most of the pixels (an icon has a few, a photo many)."""
    q = (px.reshape(-1, 3) // 48).astype(np.int32)
    _, n = np.unique(q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2], return_counts=True)
    n = np.sort(n)[::-1]
    return int(np.searchsorted(np.cumsum(n) / n.sum(), 0.9) + 1)


def _corner_radius(bgr, box, bg, colour=None):
    """A box's corner rounding as a share of its short side: along each corner's diagonal, how far in the box starts
    (a rounded corner of radius r starts r(1 - 1/sqrt 2) in), the median of the four."""
    x, y, w, h = box
    H, W = bgr.shape[:2]
    bg = np.asarray(bg, dtype=np.float32)
    col = np.asarray(colour, dtype=np.float32) if colour is not None else None
    # Inside the box: nearer its own colour than the background's (a flat box), or plainly unlike the background.
    gap = max(4.0, float(np.linalg.norm(col - bg)) / 2) if col is not None else 25.0
    lim = max(1, min(w, h) // 2)
    ds = []
    for cx, cy, sx, sy in ((x, y, 1, 1), (x + w - 1, y, -1, 1), (x, y + h - 1, 1, -1), (x + w - 1, y + h - 1, -1, -1)):
        k = 0
        while k < lim:
            px, py = cx + sx * k, cy + sy * k
            if not (0 <= px < W and 0 <= py < H) or np.linalg.norm(bgr[py, px].astype(np.float32) - bg) > min(25.0, gap):
                break
            k += 1
        ds.append(k)
    r = float(np.median(ds)) * 3.414
    return r3(min(0.5, r / max(1, min(w, h))))


def _radius(mask_crop):
    """A box's corner rounding, as a share of its short side: how much of the corner square is empty."""
    h, w = mask_crop.shape
    s = max(2, int(min(w, h) * 0.25))
    corners = [mask_crop[:s, :s], mask_crop[:s, -s:], mask_crop[-s:, :s], mask_crop[-s:, -s:]]
    empty = np.mean([1 - c.mean() for c in corners])
    return r3(min(0.5, empty * 0.9))


def detect(bgr):
    """Every element of one picture: [{id, type, box [x, y, w, h] as shares, color, radius?, parent?}], with the
    background colour. Types: text, button, image, icon, card, shape."""
    H, W = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    border = np.concatenate([bgr[0], bgr[-1], bgr[:, 0], bgr[:, -1]])
    bg = np.median(border, axis=0)
    out = []
    # 1. Texts: lines of overlaid text, from their strokes.
    texts = [tuple(int(v) for v in b) for b in text_lines(bgr, gray)]
    # 2. Regions: what differs from the colour around it, as closed shapes.
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (3, 3), 0), 12, 40)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8))
    cnts, hier = cv2.findContours(edges, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    cand = []
    for c in cnts:
        x, y, w, h = cv2.boundingRect(c)
        if w < 6 or h < 6 or w * h > 0.92 * W * H:
            continue
        area = cv2.contourArea(c)
        fill = area / max(1, w * h)
        cand.append((x, y, w, h, fill))
    # Keep one box per place (contours come in pairs, inside and outside of an edge).
    cand.sort(key=lambda b: -b[2] * b[3])
    boxes = []
    for b in cand:
        if any(_iou(b[:4], k[:4]) > 0.8 for k in boxes):
            continue
        boxes.append(b)
    def inside(a, b, slack=0.02):
        return a[0] >= b[0] - slack * W and a[1] >= b[1] - slack * H and a[0] + a[2] <= b[0] + b[2] + slack * W and a[1] + a[3] <= b[1] + b[3] + slack * H
    # Text pieces: a region that is mostly one of the text lines is that text.
    regions = [b for b in boxes if not any(_iou(b[:4], t) > 0.5 or (inside(b[:4], t) and b[2] * b[3] < 0.5 * t[2] * t[3] + 50) for t in texts)]
    els = []
    for (x, y, w, h, fill) in regions:
        crop = bgr[y:y + h, x:x + w]
        flat = _flat(crop)
        share = (w * h) / (W * H)
        txt_in = [t for t in texts if inside(t, (x, y, w, h), 0)]
        # A flat box: its colour without the text in it.
        mask = np.ones((h, w), bool)
        for t in txt_in:
            mask[max(0, t[1] - y):t[1] - y + t[3], max(0, t[0] - x):t[0] - x + t[2]] = False
        # The inside, away from rounded corners: its colour and how flat it is.
        ix, iy = int(w * 0.15), int(h * 0.2)
        inner_m = mask.copy()
        inner_m[:iy] = False
        inner_m[h - iy:] = False
        inner_m[:, :ix] = False
        inner_m[:, w - ix:] = False
        rest = crop[inner_m] if inner_m.sum() > 20 else crop[mask] if mask.any() else crop.reshape(-1, 3)
        flat_share = _flat_share(rest)
        colour = np.median(rest, axis=0) if len(rest) else bg
        differs = np.linalg.norm(colour.astype(np.float32) - bg.astype(np.float32)) > 8
        ncol = _colours(crop)
        # Texture: how much of the inside is edges (a photo or a screenshot is busy, a card or a button is not).
        ein = edges[y:y + h, x:x + w][inner_m] if inner_m.sum() > 20 else edges[y:y + h, x:x + w].reshape(-1)
        tex = float(np.mean(ein > 0)) if len(ein) else 0.0
        if share < 0.012 and 0.4 < w / h < 2.5 and not txt_in and ncol <= 4 and tex < 0.5:
            kind = "icon"
        elif share >= 0.004 and tex > 0.06 and fill > 0.3 and len(txt_in) <= 1 and flat_share < 0.85:
            kind = "image"
        elif txt_in and flat_share > 0.85 and h < 0.12 * H and w < 0.6 * W and len(txt_in) <= 2 and differs:
            kind = "button"
        elif flat_share > 0.85 and share > 0.01 and differs:
            kind = "card"
        elif flat_share > 0.85 and differs:
            kind = "shape"
        else:
            continue
        sub = (edges[y:y + h, x:x + w] > 0)
        filled = cv2.morphologyEx(sub.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        ff = filled.copy()
        cv2.floodFill(ff, None, (w // 2, h // 2), 1)
        el = {"type": kind, "px": (x, y, w, h), "color": hexc(colour)}
        if kind in ("button", "card", "shape", "image"):
            rad = _corner_radius(bgr, (x, y, w, h), bg, colour if kind != "image" else None)
            # Under 5% of the short side reads as square corners (the measure is a pixel or two off on sharp ones).
            if rad and rad >= 0.05:
                el["radius"] = round(rad, 2)
        els.append(el)
    # Icons inside an image are part of the picture; small boxes inside icons are the icon.
    # Anything but text inside an image is part of the picture; a smaller image inside another is too.
    els = [e for e in els if not any(o is not e and o["type"] == "image" and o["px"][2] * o["px"][3] > e["px"][2] * e["px"][3] and inside(e["px"], o["px"], 0) for o in els)]
    els = [e for e in els if not (e["type"] == "icon" and any(o is not e and o["type"] == "icon" and inside(e["px"], o["px"], 0) for o in els))]
    for t in texts:
        crop = bgr[t[1]:t[1] + t[3], t[0]:t[0] + t[2]]
        g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        _, th = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        ink = th > 0
        if ink.mean() > 0.5:
            ink = ~ink
        col = np.median(crop[ink], axis=0) if ink.any() else np.array([255, 255, 255])
        els.append({"type": "text", "px": t, "color": hexc(col)})
    # The parent of each: the smallest box it sits in (a label in its button, a button on its card).
    els.sort(key=lambda e: -e["px"][2] * e["px"][3])
    for k, e in enumerate(els):
        e["id"] = f"E{k + 1}"
    for e in els:
        best = None
        for o in els:
            if o is e or o["type"] not in ("button", "card", "shape") or o["px"][2] * o["px"][3] <= e["px"][2] * e["px"][3]:
                continue
            if inside(e["px"], o["px"], 0.005) and (best is None or o["px"][2] * o["px"][3] < best["px"][2] * best["px"][3]):
                best = o
        if best:
            e["parent"] = best["id"]
    res = []
    for e in sorted(els, key=lambda e: (e["px"][1], e["px"][0])):
        x, y, w, h = e.pop("px")
        e["box"] = [r3(x / W), r3(y / H), r3(w / W), r3(h / H)]
        res.append(e)
    return {"size": [W, H], "background": hexc(bg), "elements": res[:150],
            "counts": {k: sum(1 for e in res if e["type"] == k) for k in ("text", "image", "icon", "button", "card", "shape")}}


def _iou(a, b):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[0] + a[2], b[0] + b[2]), min(a[1] + a[3], b[1] + b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    return inter / (a[2] * a[3] + b[2] * b[3] - inter + 1e-9)


# ---------------------------------------------------------------------------------------------
# On a video: when each element of a scene comes on, and how
# ---------------------------------------------------------------------------------------------
def _frame_at(cap, t):
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, f = cap.read()
    return f if ok else None


def entrances(cap, start, settle_t, det):
    """For each element of the settled frame (det, at settle_t): the first moment it is there, how it came (fade,
    slide with its direction, pop, wipe, already there) and how long it took, with its curve."""
    from reference_map import bezier_of_speed, easing_of_speed
    W, H = det["size"]
    times = list(np.arange(start, settle_t + 1e-6, 1 / FPS))[-int(FPS * 4):]  # up to 4 s before it settles
    frames = [(t, _frame_at(cap, t)) for t in times]
    frames = [(t, f) for t, f in frames if f is not None]
    for e in det["elements"]:
        x, y, w, h = [int(round(v)) for v in (e["box"][0] * W, e["box"][1] * H, e["box"][2] * W, e["box"][3] * H)]
        if w < 4 or h < 4 or not frames:
            continue
        last = frames[-1][1]
        tpl = last[y:y + h, x:x + w]
        if tpl.size == 0 or _flat(tpl) < 2:
            continue
        mx, my = int(max(w, W * 0.25)), int(max(h, H * 0.25))
        track = []
        for t, f in frames:
            X0, Y0, X1, Y1 = max(0, x - mx), max(0, y - my), min(W, x + w + mx), min(H, y + h + my)
            win = f[Y0:Y1, X0:X1]
            if win.shape[0] < h or win.shape[1] < w:
                track.append((t, 0.0, 0, 0))
                continue
            r = cv2.matchTemplate(win, tpl, cv2.TM_CCOEFF_NORMED)
            _, sc, _, loc = cv2.minMaxLoc(r)
            # How much of the element shows where it ends up (a fade or a wipe grows this; a slide does not).
            here = f[y:y + h, x:x + w].astype(np.float32)
            track.append((t, float(sc), X0 + loc[0] - x, Y0 + loc[1] - y, float(np.mean(np.abs(here - tpl.astype(np.float32))))))
        track = [k if len(k) == 5 else (k[0], k[1], k[2], k[3], 999.0) for k in track]
        # How much of it is there, where it ends up: 0 = as the first frame, 1 = as it settles (a fade or a wipe grows
        # this; a slide does not until it lands).
        d0 = max(track[0][4], 1e-3)
        track = [(t, sc, dx, dy, (1 - min(1.0, d / d0)) if d0 > 3 else 1.0) for t, sc, dx, dy, d in track]
        settled = [k for k in track if k[4] > 0.97]
        if not settled:
            continue
        t_end = settled[0][0]
        before = [k for k in track if k[0] < t_end]
        if not before or before[0][4] > 0.97:
            e["in"] = {"kind": "there", "t": r3(track[0][0])}
            continue
        seen = [k for k in before if k[1] > 0.6]
        if seen and np.hypot(seen[0][2], seen[0][3]) > 0.03 * max(W, H):
            k0 = seen[0]
            d = "left" if k0[2] > 0 and abs(k0[2]) >= abs(k0[3]) else "right" if abs(k0[2]) >= abs(k0[3]) else "up" if k0[3] > 0 else "down"
            path = [np.hypot(k[2], k[3]) for k in seen] + [0.0]
            sp = np.abs(np.diff(path))
            e["in"] = {"kind": "slide", "dir": d, "t": r3(k0[0]), "ms": int(round((t_end - k0[0]) * 1000)), "px": int(round(np.hypot(k0[2], k0[3]))),
                       "easing": easing_of_speed(sp), "ease": bezier_of_speed(sp)}
        else:
            first = next((k for k in before if k[4] > 0.03), before[-1])
            amt = [k[4] for k in track if first[0] <= k[0] <= t_end]
            sp = np.abs(np.diff(amt)) if len(amt) > 1 else np.array([1.0])
            e["in"] = {"kind": "fade", "t": r3(first[0]), "ms": int(round((t_end - first[0]) * 1000)), "easing": easing_of_speed(sp), "ease": bezier_of_speed(sp)}
    return det


def scenes_of(video, map_path, limit=30):
    m = json.load(open(map_path))
    cap = cv2.VideoCapture(video)
    out = []
    for s in m.get("scenes", [])[:limit]:
        a, b = float(s["start"]), float(s["end"])
        if b - a < 0.4:
            continue
        # The settled frame: just before the scene ends (everything is on), not on the cut itself.
        t = max(a, b - min(0.4, (b - a) * 0.15))
        f = _frame_at(cap, t)
        if f is None:
            continue
        det = detect(f)
        if not det["elements"]:
            continue
        det = entrances(cap, a, t, det)
        out.append({"start": r3(a), "end": r3(b), "at": r3(t), **det})
    cap.release()
    return out


# ---------------------------------------------------------------------------------------------
# Layers: the picture rebuilt as separate pieces
# ---------------------------------------------------------------------------------------------
# The layers go into the graphic's code as data: URLs (base64, a third bigger), and a graphic's code is 1 MB at most:
# every picture together stays under this, lower quality first.
BUDGET = 680_000


def _save_all(out_dir, pics):
    for q in (88, 75, 62, 50, 40, 32):
        bufs = {n: cv2.imencode(".webp", im, [cv2.IMWRITE_WEBP_QUALITY, q])[1].tobytes() for n, im in pics.items()}
        if sum(len(b) for b in bufs.values()) <= BUDGET:
            break
    for n, b in bufs.items():
        with open(os.path.join(out_dir, n), "wb") as fh:
            fh.write(b)
    return q


def layers(bgr, det, out_dir):
    """Each image, icon and text cut out as its own picture with transparency (WebP), and the background plate with every
    element painted out (plate.webp). Buttons, cards and shapes are drawn by the graphic itself (their colour and
    corners), so they stay sharp and can be animated as boxes."""
    os.makedirs(out_dir, exist_ok=True)
    H, W = bgr.shape[:2]
    hole = np.zeros((H, W), np.uint8)
    files, pics = {}, {}
    for e in det["elements"]:
        x, y, w, h = [int(round(v)) for v in (e["box"][0] * W, e["box"][1] * H, e["box"][2] * W, e["box"][3] * H)]
        if w < 2 or h < 2:
            continue
        if e["type"] in ("image", "icon", "text"):
            p = max(1, int(min(w, h) * 0.08)) if e["type"] == "text" else 0
            x0, y0, x1, y1 = max(0, x - p), max(0, y - p), min(W, x + w + p), min(H, y + h + p)
            crop = bgr[y0:y1, x0:x1]
            a = np.full(crop.shape[:2], 255, np.uint8)
            if e["type"] in ("icon", "text"):
                # Its own shape: what differs from the colour around it (a text's letters, an icon's drawing).
                ring = np.concatenate([crop[0], crop[-1], crop[:, 0], crop[:, -1]]).astype(np.float32)
                around = np.median(ring, axis=0)
                d = np.linalg.norm(crop.astype(np.float32) - around, axis=2)
                if e["type"] == "text":
                    ink = np.array([int(e["color"][i:i + 2], 16) for i in (5, 3, 1)], dtype=np.float32)
                    span = max(20.0, float(np.linalg.norm(ink - around)))
                    a = np.clip(d / span * 255 * 1.15, 0, 255).astype(np.uint8)
                else:
                    a = (d > 25).astype(np.uint8) * 255
                    a = cv2.GaussianBlur(a, (3, 3), 0)
            rad = e.get("radius") or 0
            if rad > 0 and e["type"] == "image":
                m = np.zeros(crop.shape[:2], np.uint8)
                hh, ww = m.shape
                rr = int(rad * min(ww, hh))
                cv2.rectangle(m, (rr, 0), (ww - rr, hh), 255, -1)
                cv2.rectangle(m, (0, rr), (ww, hh - rr), 255, -1)
                for cx, cy in ((rr, rr), (ww - rr - 1, rr), (rr, hh - rr - 1), (ww - rr - 1, hh - rr - 1)):
                    cv2.circle(m, (cx, cy), rr, 255, -1)
                a = np.minimum(a, m)
            name = f"{e['id']}.webp"
            pics[name] = np.dstack([crop, a])
            files[e["id"]] = {"file": name, "box": [r3(x0 / W), r3(y0 / H), r3((x1 - x0) / W), r3((y1 - y0) / H)]}
        if not e.get("parent"):
            p = max(1, int(min(w, h) * 0.06))
            hole[max(0, y - p):y + h + p, max(0, x - p):x + w + p] = 255
    plate = bgr.copy()
    if hole.any():
        border = np.concatenate([bgr[0], bgr[-1], bgr[:, 0], bgr[:, -1]])
        if _flat_share(border) > 0.9:
            # A flat background: the holes filled with its colour, the seams smoothed.
            plate[hole > 0] = np.median(border, axis=0)
            seam = cv2.dilate(hole, np.ones((5, 5), np.uint8)) - cv2.erode(hole, np.ones((5, 5), np.uint8))
            plate = cv2.inpaint(plate, seam, 3, cv2.INPAINT_TELEA)
        else:
            plate = cv2.inpaint(bgr, hole, 5, cv2.INPAINT_TELEA)
    pics["plate.webp"] = plate
    q = _save_all(out_dir, pics)
    return {"size": [W, H], "plate": "plate.webp", "files": files, "quality": q}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image")
    ap.add_argument("--video")
    ap.add_argument("--map")
    ap.add_argument("--at", type=float)
    ap.add_argument("--out")
    ap.add_argument("--layers", action="store_true")
    ap.add_argument("--elements")
    ap.add_argument("--dir")
    ap.add_argument("--start", type=float, help="with --video --at: also measure how each element came on since this time")
    o = ap.parse_args()
    if o.layers:
        img = cv2.imread(o.image)
        res = layers(img, json.load(open(o.elements)), o.dir)
    elif o.image:
        img = cv2.imread(o.image)
        res = detect(img)
        if o.dir:
            res["layers"] = layers(img, res, o.dir)
    elif o.video and o.map:
        res = {"v": 1, "scenes": scenes_of(o.video, o.map)}
    elif o.video and o.at is not None:
        cap = cv2.VideoCapture(o.video)
        f = _frame_at(cap, o.at)
        if f is None:
            raise SystemExit(f"no frame at {o.at}s")
        res = detect(f)
        if o.start is not None and o.start < o.at:
            res = entrances(cap, o.start, o.at, res)
        if o.dir:
            res["layers"] = layers(f, res, o.dir)
        cap.release()
    else:
        raise SystemExit("see the usage at the top of this file")
    out = json.dumps(res)
    if o.out:
        open(o.out, "w").write(out)
    else:
        print(out)


if __name__ == "__main__":
    main()
