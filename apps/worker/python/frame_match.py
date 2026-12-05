"""Frame-exact cuts and a frame-by-frame match score: Rendrr's port of HyperFrames' measuring tools.

Ported from HyperFrames (github.com/heygen-com/hyperframes, Apache License 2.0, Copyright HeyGen):
packages/cli/src/measure/cuts.ts (cuts from the frame-to-frame difference, each told apart from a light flash, a
whip or a fast move) and packages/cli/src/measure/diff.ts (SSIM for the whole frame and each cell of a 4x4 grid,
the worst moments with their worst cell, cells the original fills that the other leaves flat, the sound's offset).
Changed for Rendrr: numpy in place of ffmpeg's ssim filter (luma SSIM on 8x8 windows), streamed pair by pair.

Usage:
  frame_match.py cuts --video <file|url> [--from A --to B] --out <cuts.json>
      Every cut on its frame (the video's own rate), and the changes that are not new shots (flash, fast).
  frame_match.py score --ref <file|url> --clone <file|url> --ref-from A --ref-to B --clone-from C --fps F [--drawn <json>] --out <dir>
      The clone against the reference over the window, frame by frame: writes match.json and worst-N.jpg. --drawn lists
      elements ({id, box: [x, y, w, h] as shares of the frame, window: [a, b] seconds, text?}) scored by themselves.
  frame_match.py events --video <file|url> [--from A --to B] --out <events.json>
      When each part of the frame changes (a 4x4 grid), frame by frame: cuts, flashes, appears, disappears, holds.
  frame_match.py curve --video <file|url> --roi x,y,w,h --from A --to B --out <curve.json>
      Every move of the element in the box: x, y, width, height and ink, each with its start, frames, overshoot and the
      nearest named ease, and its shape as a CSS linear() easing.
  frame_match.py curves --video <file|url> --items <json> --out <json>
      curve for many elements at once: [{id, roi, from, to}] in, {id: moves} out.
  frame_match.py ink --video <file|url> --at T --roi x,y,w,h
      The ink (letters, marks) in the box at one moment: its bounds and its lines, in the video's pixels.

Also ported: measure/curve.ts, measure/events.ts, measure/ink.ts and measure/drawn.ts.
"""
import argparse, json, os, subprocess, sys
import numpy as np

# ---------------------------------------------------------------------------------------------
# Reading frames
# ---------------------------------------------------------------------------------------------
def probe(src):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate:stream_side_data=rotation:format=duration", "-of", "json", src],
                         capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    v = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), {})
    w, h = int(v.get("width") or 0), int(v.get("height") or 0)
    for sd in v.get("side_data_list") or []:
        if abs(int(sd.get("rotation", 0))) % 180 == 90:
            w, h = h, w
    num, _, den = (v.get("r_frame_rate") or "30/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 30.0
    audio = any(s.get("codec_type") == "audio" for s in j.get("streams", []))
    return {"w": w, "h": h, "fps": fps if 1 <= fps <= 240 else 30.0, "seconds": float((j.get("format") or {}).get("duration") or 0), "audio": audio}


def reader(src, start, seconds, vf, w, h, gray=True):
    """A generator of frames (w x h, grey or RGB) of src from start for seconds, after the filters vf."""
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", src, "-t", f"{max(0.04, seconds):.3f}",
           "-an", "-vf", f"{vf},format={'gray' if gray else 'rgb24'}", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    size = w * h * (1 if gray else 3)
    try:
        while True:
            buf = p.stdout.read(size)
            if len(buf) < size:
                break
            a = np.frombuffer(buf, np.uint8)
            yield a.reshape(h, w) if gray else a.reshape(h, w, 3)
    finally:
        p.stdout.close()
        p.wait()


# ---------------------------------------------------------------------------------------------
# Cuts (cuts.ts)
# ---------------------------------------------------------------------------------------------
SIG_W, SIG_H = 64, 36
CUT_LEVEL, CUT_RATIO = 12, 4
SOFT_LEVEL, SOFT_RATIO, SOFT_ALONE = 10, 8, 4
CONFIRM_LEVEL, CONFIRM_SHARE = 6, 0.5
NEIGHBOURS = 12
HELD_CHANGE, MIN_MOVING_BURSTS, HELD_SHARE, HELD_RATIO = 0.5, 4, 0.6, 3
MAX_CUT_FRAMES, FLASH_FRAMES, RETURNED, SAME_TONES, IN_MOTION = 3, 4, 0.4, 0.8, 0.3
EXIT_LOOKBACK, EXIT_PIXEL_CHANGE, EXIT_EDGE_MARGIN, EXIT_SIDE_TOLERANCE = 5, 16, 1, 2


def signatures(src, start, seconds, fps=None):
    """Every frame as SIG_W x SIG_H grey levels (at fps when given, else the video's own rate)."""
    vf = (f"fps={fps}," if fps else "") + f"scale={SIG_W}:{SIG_H}:flags=area"
    return [f.astype(np.int16).ravel() for f in reader(src, start, seconds, vf, SIG_W, SIG_H)]


def mad(a, b):
    return float(np.abs(a.astype(np.int16) - b.astype(np.int16)).mean())


def frame_changes(frames):
    return [0.0] + [mad(frames[i - 1], frames[i]) for i in range(1, len(frames))]


def _median(v):
    s = sorted(v)
    return s[len(s) // 2] if s else 0.0


def _neighbours(d, i, end=None):
    end = i + 1 if end is None else end
    return d[max(1, i - NEIGHBOURS):i] + d[end:end + NEIGHBOURS]


def _moving(around):
    return [x for x in around if x >= HELD_CHANGE]


def _is_held(around):
    """Animation on twos: the picture moves and holds in turn, so the median reads as no motion at all."""
    bursts = [x for k, x in enumerate(around) if x >= HELD_CHANGE and (around[k - 1] if k else 0) < HELD_CHANGE]
    return len(bursts) >= MIN_MOVING_BURSTS and len(_moving(around)) <= HELD_SHARE * len(around)


def _typical(around):
    return max(1.0, _median(_moving(around) if _is_held(around) else around))


def cuts_in(d):
    hits = []
    for i in range(1, len(d)):
        around = _neighbours(d, i)
        ratio = HELD_RATIO if _is_held(around) else CUT_RATIO
        if d[i] >= CUT_LEVEL and d[i] >= ratio * _typical(around):
            hits.append({"frame": i, "change": d[i]})
            continue
        alone = d[i] >= SOFT_ALONE * max([0.0] + around)
        if d[i] >= SOFT_LEVEL and d[i] >= SOFT_RATIO * max(1.0, _median(around)) and alone:
            hits.append({"frame": i, "change": d[i], "soft": True})
    out = []
    for h in hits:
        last = out[-1] if out else None
        if last and h["frame"] == last["frame"] + last["frames"]:
            last["frames"] += 1
            last["change"] = max(last["change"], h["change"])
            if not h.get("soft"):
                last.pop("soft", None)
        else:
            c = {"frame": h["frame"], "frames": 1, "change": h["change"]}
            if h.get("soft"):
                c["soft"] = True
            out.append(c)
    return out


def _tones(f):
    return np.bincount((f >> 4).astype(np.int64), minlength=16)[:16] / len(f)


def _shared_tones(a, b):
    return float(np.minimum(_tones(a), _tones(b)).sum())


_CX, _CY = (SIG_W - 1) / 2, (SIG_H - 1) / 2
_XS, _YS = np.arange(SIG_W), np.arange(SIG_H)


def _moved(f, s, dx, dy):
    sx = np.clip(np.round((_XS - _CX - dx) / s + _CX), 0, SIG_W - 1).astype(int)
    sy = np.clip(np.round((_YS - _CY - dy) / s + _CY), 0, SIG_H - 1).astype(int)
    return f.reshape(SIG_H, SIG_W)[sy][:, sx].ravel()


def _moved_change(before, after):
    least = mad(before, after)
    s = 0.8
    while s <= 1.25 + 1e-9:
        for dx in range(-6, 7):
            for dy in range(-4, 5):
                least = min(least, mad(_moved(before, s, dx, dy), after))
        s += 0.025
    return least


def _is_move(frames, d, c, end):
    """A camera move peaking past a cut's level: the frames on both sides move too, and the frame before, zoomed or
    shifted, nearly gives the one after."""
    in_motion = min(d[c["frame"] - 1] if c["frame"] - 1 < len(d) else 0, d[end] if end < len(d) else 0) >= IN_MOTION * c["change"]
    return in_motion and _moved_change(frames[c["frame"] - 1], frames[end - 1]) < RETURNED * c["change"]


def _margins(frame, settled):
    ys, xs = np.nonzero((np.abs(frame - settled) >= EXIT_PIXEL_CHANGE).reshape(SIG_H, SIG_W))
    if not len(xs):
        return None
    return [int(ys.min()), SIG_W - 1 - int(xs.max()), SIG_H - 1 - int(ys.max()), int(xs.min())]


def _is_edge_exit(frames, d, cut):
    """Something leaving the frame across an edge, not a new shot."""
    end = cut["frame"] + cut["frames"]
    if cut["frame"] < EXIT_LOOKBACK or end + 1 >= len(frames) or (d[end + 2] if end + 2 < len(d) else float("inf")) > HELD_CHANGE:
        return False
    settled = frames[end + 1]
    approach, before, first, nxt = (_margins(frames[k], settled) for k in (cut["frame"] - EXIT_LOOKBACK, cut["frame"] - 1, cut["frame"], cut["frame"] + 1))
    if not (approach and before and first and nxt):
        return False
    for edge in range(4):
        opp = (edge + 2) % 4
        clipped = approach[edge] > EXIT_EDGE_MARGIN and before[edge] <= EXIT_EDGE_MARGIN and first[edge] <= EXIT_EDGE_MARGIN and nxt[edge] <= EXIT_EDGE_MARGIN
        receding = approach[opp] < before[opp] < first[opp] < nxt[opp]
        stable = all(before[s] > EXIT_EDGE_MARGIN and all(abs(r[s] - before[s]) <= EXIT_SIDE_TOLERANCE for r in (approach, first, nxt)) for s in ((edge + 1) % 4, (edge + 3) % 4))
        if clipped and receding and stable:
            return True
    return False


def _kind(frames, d, cut):
    end = cut["frame"] + cut["frames"]
    if cut["frames"] > MAX_CUT_FRAMES:
        before = frames[cut["frame"] - 1]
        keeps = all(_shared_tones(before, f) >= SAME_TONES for f in frames[cut["frame"]:end + 1])
        return "fast" if _is_held(_neighbours(d, cut["frame"], end)) or keeps else None

    def back(a, b):
        return 0 <= a < len(frames) and 0 <= b < len(frames) and mad(frames[a], frames[b]) < RETURNED * cut["change"]
    if any(back(cut["frame"] - 1, end - 1 + k) or back(cut["frame"] - k, end) for k in range(1, FLASH_FRAMES + 1)):
        return "flash"
    return "fast" if end < len(frames) and _is_move(frames, d, cut, end) else None


def classified_cuts(frames):
    """Every change that reads as a cut, each marked a flash or a fast move when it is not a new shot."""
    d = frame_changes(frames)
    out = []
    for cut in cuts_in(d):
        kind = _kind(frames, d, cut)
        if kind:
            out.append({**cut, "kind": kind})
        elif _is_edge_exit(frames, d, cut):
            prev = out[-1] if out else None
            if prev and prev.get("kind") == "fast" and prev["frame"] + prev["frames"] >= cut["frame"] - 1:
                prev["frames"] = cut["frame"] + cut["frames"] - prev["frame"]
                prev["change"] = max(prev["change"], cut["change"])
            else:
                out.append({**cut, "kind": "fast"})
        else:
            out.append(cut)
    return out, d


def confirms_cut(d, cut):
    """A clear change within a frame of the cut, though maybe under a cut's thresholds (a soft cut is near the line)."""
    for i in (cut["frame"] - 1, cut["frame"], cut["frame"] + 1):
        if 1 <= i < len(d) and d[i] >= max(CONFIRM_LEVEL, CONFIRM_SHARE * cut["change"]) and d[i] >= CUT_RATIO * _typical(_neighbours(d, i)):
            return True
    return False


def frame_time(k, fps):
    """A frame's start on the clock, rounded down to the millisecond (frame 83 at 30 fps is 2.766, not 2.767)."""
    return int(k / fps * 1000) / 1000


def cmd_cuts(a):
    info = probe(a.video)
    to = min(a.to, info["seconds"]) if a.to and info["seconds"] else (a.to or info["seconds"])
    fps = info["fps"]
    frames = signatures(a.video, a.frm, max(0.04, to - a.frm))
    found, _ = classified_cuts(frames)
    t = lambda k: round(a.frm + frame_time(k, fps), 3)
    res = {"fps": round(fps, 3), "frames": len(frames), "from": a.frm, "to": round(to, 3),
           "cuts": [{"t": t(c["frame"]), "frame": c["frame"], "frames": c["frames"], "change": round(c["change"], 1), **({"soft": True} if c.get("soft") else {})} for c in found if not c.get("kind")],
           "notCuts": [{"t": t(c["frame"]), "kind": c["kind"], "frames": c["frames"]} for c in found if c.get("kind")]}
    json.dump(res, open(a.out, "w"))


# ---------------------------------------------------------------------------------------------
# The match score (diff.ts)
# ---------------------------------------------------------------------------------------------
GRID = 4
MIN_MEAN, MIN_P05, MIN_CELL = 0.92, 0.85, 0.75
WORST_GAP_S = 0.5
MISSING_DETAIL, MISSING_KEEP, MISSING_FLAT, MISSING_MAX_SHARE = 8, 0.35, 4, 0.02
SCORE_SHORT = 360  # the compared picture's short side
C1, C2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2


def _box(x, k=8):
    """The mean of every k x k window (valid positions), by summed-area table."""
    s = np.pad(x, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    return (s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]) / (k * k)


def ssim_map(a, b):
    a, b = a.astype(np.float64), b.astype(np.float64)  # summed areas need the precision
    ma, mb = _box(a), _box(b)
    va, vb, cov = _box(a * a) - ma * ma, _box(b * b) - mb * mb, _box(a * b) - ma * mb
    return ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2))


def cell_bounds(w, h):
    cw, ch = w // GRID, h // GRID
    return [((c % GRID) * cw, (c // GRID) * ch, cw, ch) for c in range(GRID * GRID)]


def frame_scores(a, b, cells):
    """Whole-frame SSIM and each cell's (row by row), from one SSIM map (each window counted in the cell it starts in)."""
    m = ssim_map(a, b)
    mh, mw = m.shape
    per = [float(m[y:min(mh, y + ch), x:min(mw, x + cw)].mean()) for x, y, cw, ch in cells]
    return float(m.mean()), per


def spreads(f, cells):
    return [float(f[y:y + ch, x:x + cw].std()) for x, y, cw, ch in cells]


def coarse(f, k=8):
    h, w = (f.shape[0] // k) * k, (f.shape[1] // k) * k
    return f[:h, :w].reshape(h // k, k, w // k, k).mean((1, 3))


def onset_curve(src, start):
    """How the sound rises, every 10 ms over 20 s from start: where sounds begin."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", src, "-vn", "-af", "aresample=async=1:first_pts=0",
                          "-t", "20", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True).stdout
    x = np.frombuffer(raw[:len(raw) // 4 * 4], np.float32)
    n = len(x) // 80
    if n < 2:
        return np.zeros(0)
    rms = np.sqrt((x[:n * 80].reshape(n, 80) ** 2).mean(1))
    return np.maximum(0, rms - np.concatenate([[rms[0]], rms[:-1]]))


def pearson(a, b):
    if len(a) < 2 or a.std() == 0 or b.std() == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def sound_offset(ref, ref_from, clone, clone_from, fps):
    a, b = onset_curve(ref, ref_from), onset_curve(clone, clone_from)
    if not len(a) or not len(b):
        return {"offsetMs": None, "pass": True, "note": "one side has no sound to align"}
    best = (-2.0, 0)
    for lag in range(-50, 51):
        n = min(len(a), len(b)) - abs(lag)
        if n < 50:
            continue
        i, j = max(0, -lag), max(0, lag)
        r = pearson(a[i:i + n], b[j:j + n])
        if r is not None and r > best[0]:
            best = (r, lag)
    if best[0] <= 0.3:
        return {"offsetMs": None, "match": round(best[0], 2), "pass": True, "note": "too few distinct sounds to align"}
    off = best[1] * 10
    return {"offsetMs": off, "match": round(best[0], 2), "pass": abs(off) <= 1000 / fps}


def cut_report(ref, ref_from, seconds, clone, clone_from, fps):
    """Both sides' cuts at the reference's frame rate, matched within a frame (diff.ts cutReport)."""
    fa = signatures(ref, ref_from, seconds, fps)
    fb = signatures(clone, clone_from, seconds, fps)
    ca, da = classified_cuts(fa)
    cb, db = classified_cuts(fb)
    a = [c for c in ca if not c.get("kind")]
    b = [c for c in cb if not c.get("kind")]
    used, pairs = set(), []
    t = lambda f: round(ref_from + frame_time(f, fps), 3)
    for cut in a:
        hit = next((g for g in b if g["frame"] not in used and abs(g["frame"] - cut["frame"]) <= 1), None)
        if hit:
            used.add(hit["frame"])
            pairs.append({"ref": t(cut["frame"]), "render": t(hit["frame"]), "frames": hit["frame"] - cut["frame"]})
        elif cut.get("soft") and confirms_cut(db, cut):
            pairs.append({"ref": t(cut["frame"]), "render": t(cut["frame"]), "frames": 0})
        else:
            pairs.append({"ref": t(cut["frame"]), "render": None, "frames": None})
    unmatched = [g for g in b if g["frame"] not in used and not (g.get("soft") and confirms_cut(da, g))]
    # Yours' unmatched cuts that stand out from the original's own motion around them.
    radius = max(1, round(fps / 4))
    at_cut = lambda i: any(c["frame"] - 1 <= i <= c["frame"] + c["frames"] for c in a)
    def motion(f):
        lo = max(1, f - radius)
        return max([0.0] + [x for k, x in enumerate(da[lo:f + radius + 1]) if not at_cut(lo + k)])
    extra_cuts = [c for c in unmatched if c["change"] > 1.5 * motion(c["frame"])]
    # A missing cut with an extra one within half a second: the same cut, early or late by some frames.
    half = max(1, round(fps / 2))
    for pr in pairs:
        if pr["render"] is not None:
            continue
        f = round((pr["ref"] - ref_from) * fps)
        near = min((c for c in extra_cuts if abs(c["frame"] - f) <= half), key=lambda c: abs(c["frame"] - f), default=None)
        if near:
            extra_cuts.remove(near)
            pr.update({"render": t(near["frame"]), "frames": near["frame"] - f, "off": True})
    missing = [pr["ref"] for pr in pairs if pr["render"] is None]
    off = [pr for pr in pairs if pr.get("off")]
    extra = [t(c["frame"]) for c in extra_cuts]
    not_cuts = [{"t": t(c["frame"]), "kind": c["kind"]} for c in ca if c.get("kind")]
    return {"reference": [t(c["frame"]) for c in a], "render": [t(c["frame"]) for c in b], "pairs": pairs,
            "missing": missing, "extra": extra, "notCuts": not_cuts, "pass": not missing and not extra and not off}


def _even(x):
    return max(2, int(round(x / 2)) * 2)


def worst_picture(ref, ref_from, clone, clone_from, i, fps, seconds, cell, ssim, path):
    """The reference's frame and the clone's side by side, the worst cell boxed in red, and that cell of each at
    full size below: frame i of each, read through the same fps filter as the score, so it is the frame scored."""
    from PIL import Image, ImageDraw
    info = probe(ref)
    W, H = info["w"], info["h"]
    def grab(src, start):
        g = reader(src, start, seconds, f"fps={fps},select=eq(n\\,{i}),scale={W}:{H}:flags=bicubic", W, H, gray=False)
        f = next(g, None)
        g.close()
        return f
    A, B = grab(ref, ref_from), grab(clone, clone_from)
    t_ref = round(ref_from + i / fps, 3)
    if A is None or B is None:
        return False
    k = SCORE_SHORT / min(W, H)
    x, y, cw, ch = (int(round(v / k)) for v in cell)
    tw = 480
    th = _even(tw * H / W)
    top = Image.new("RGB", (tw * 2 + 12, th + 8), (24, 24, 24))
    for n, f in enumerate((A, B)):
        im = Image.fromarray(f).resize((tw, th))
        d = ImageDraw.Draw(im)
        s = tw / W
        d.rectangle([x * s, y * s, (x + cw) * s - 1, (y + ch) * s - 1], outline=(255, 40, 40), width=3)
        top.paste(im, (4 + n * (tw + 4), 4))
    zw = tw
    zh = _even(zw * ch / max(1, cw))
    zoom = Image.new("RGB", (tw * 2 + 12, zh + 8), (24, 24, 24))
    for n, f in enumerate((A, B)):
        zoom.paste(Image.fromarray(np.ascontiguousarray(f[y:y + ch, x:x + cw])).resize((zw, zh)), (4 + n * (zw + 4), 4))
    out = Image.new("RGB", (top.width, top.height + zoom.height + 24), (24, 24, 24))
    out.paste(top, (0, 0))
    out.paste(zoom, (0, top.height + 24))
    d = ImageDraw.Draw(out)
    d.text((6, top.height + 4), f"{t_ref:.3f}s reference | render   worst cell {ssim:.3f}", fill=(255, 255, 255))
    out.save(path, quality=85)
    return True


def cmd_score(a):
    ri, ci = probe(a.ref), probe(a.clone)
    fps = a.fps
    seconds = max(0.04, a.ref_to - a.ref_from)
    k = SCORE_SHORT / max(1, min(ri["w"], ri["h"]))
    w, h = _even(ri["w"] * k), _even(ri["h"] * k)
    vf = f"fps={fps},scale={w}:{h}:flags=area"
    cells = cell_bounds(w, h)
    cw8, ch8 = max(1, w // 8), max(1, h // 8)
    cells8 = cell_bounds(cw8, ch8)
    whole, worst_cell, worst_at, cell_rows, struct, texture, gaps = [], [], [], [], [], [], []
    from motion_measure import blur_gap, blur_spans
    for n, (A, B) in enumerate(zip(reader(a.ref, a.ref_from, seconds, vf, w, h), reader(a.clone, a.clone_from, seconds, vf, w, h))):
        s, per = frame_scores(A, B, cells)
        whole.append(s)
        c = int(np.argmin(per))
        worst_cell.append(per[c])
        worst_at.append(c)
        cell_rows.append(per)
        # Cells the reference fills and the clone leaves flat (SSIM scores near-blank patches alike).
        sa, sb = spreads(A, cells), spreads(B, cells)
        empty = [q for q in range(GRID * GRID) if sa[q] >= MISSING_DETAIL and sb[q] < min(MISSING_FLAT, MISSING_KEEP * sa[q])]
        big = spreads(coarse(A), cells8) if empty else []
        struct.append(any(big[q] >= MISSING_DETAIL for q in empty))
        texture.append(bool(empty) and not struct[-1])
        gaps.append(blur_gap(A, B, k))
    n = len(whole)
    # The blur gap, frame by frame: one frame alone is noise (a median over 3 frames), then the runs each way.
    g = np.array(gaps) if gaps else np.zeros((0, 2))
    if len(g) >= 3:
        g = np.stack([np.median(np.stack([np.r_[g[:1, a], g[:-1, a]], g[:, a], np.r_[g[1:, a], g[-1:, a]]]), 0) for a in (0, 1)], 1)
    gv = [[round(float(x), 1), round(float(y), 1)] for x, y in g]
    blur = {"v": gv, "add": blur_spans([[max(0, x), max(0, y)] for x, y in gv], a.ref_from, fps),
            "remove": blur_spans([[max(0, -x), max(0, -y)] for x, y in gv], a.ref_from, fps)}
    t = lambda i: round(a.ref_from + i / fps, 3)

    def pct(v, p):
        s = sorted(v)
        return s[min(len(s) - 1, int(p * len(s)))] if s else 0.0

    def spans(on):
        out = []
        for i, e in enumerate(on):
            if not e:
                continue
            if out and on[i - 1]:
                out[-1][1] = t(i + 1)
            else:
                out.append([t(i), t(i + 1)])
        return sorted(sorted(out, key=lambda s: s[0] - s[1])[:8])

    scores = {"frames": n, "mean": round(float(np.mean(whole)) if n else 0, 4), "p05": round(pct(whole, 0.05), 4),
              "min": round(min(whole) if n else 0, 4), "cellP05": round(pct(worst_cell, 0.05), 4)}
    cell_mean = [round(float(np.mean([r[q] for r in cell_rows])), 4) for q in range(GRID * GRID)] if n else []
    # The worst moments: the lowest worst cell, half a second apart, skipping near-perfect frames.
    order = sorted([i for i in range(n) if worst_cell[i] < 0.98], key=lambda i: worst_cell[i])
    picked = []
    for i in order:
        if len(picked) >= a.worst:
            break
        if all(abs(i - j) / fps >= WORST_GAP_S for j in picked):
            picked.append(i)
    picked.sort()
    worst = []
    for i in picked:
        x, y, cw, ch = cells[worst_at[i]]
        k_full = 1 / k
        roi = [int(round(x * k_full)), int(round(y * k_full)), int(round(cw * k_full)), int(round(ch * k_full))]
        name = f"worst-{len(worst) + 1}.jpg"
        ok = False
        try:
            ok = worst_picture(a.ref, a.ref_from, a.clone, a.clone_from, i, fps, seconds, (x, y, cw, ch), worst_cell[i], os.path.join(a.out, name))
        except Exception as e:  # a picture is a help, not the result
            print(f"worst picture {name}: {e}", file=sys.stderr)
        row, col = divmod(worst_at[i], GRID)
        worst.append({"t": t(i), "ssim": round(whole[i], 4), "cell": {"index": worst_at[i], "row": row, "col": col, "roi": roi, "ssim": round(worst_cell[i], 4)}, **({"file": name} if ok else {})})
    share = sum(struct) / n if n else 0.0
    missing = {"share": round(share, 4), "spans": spans(struct), "pass": share <= MISSING_MAX_SHARE,
               "texture": {"share": round(sum(texture) / n if n else 0, 4), "spans": spans(texture)}}
    cuts = cut_report(a.ref, a.ref_from, seconds, a.clone, a.clone_from, ri["fps"])
    sound = sound_offset(a.ref, a.ref_from, a.clone, a.clone_from, ri["fps"]) if ri["audio"] and ci["audio"] else {"offsetMs": None, "pass": ri["audio"] == ci["audio"], "note": "the reference has sound and the render has none" if ri["audio"] else ("the render has sound and the reference has none" if ci["audio"] else "neither has sound")}
    ref_len, clone_len = round(min(seconds, ri["seconds"] - a.ref_from), 3), round(max(0.0, ci["seconds"] - a.clone_from), 3)
    duration = {"reference": ref_len, "render": clone_len, "pass": abs(ref_len - clone_len) <= 1 / ri["fps"] + 1e-6}
    drawn = score_drawn(a.ref, a.ref_from, a.clone, a.clone_from, fps, (ri["w"], ri["h"]), json.load(open(a.drawn))) if a.drawn else []
    passes = n > 0 and scores["mean"] >= MIN_MEAN and scores["p05"] >= MIN_P05 and scores["cellP05"] >= MIN_CELL
    res = {"fps": fps, "size": [w, h], "refFrom": a.ref_from, "refTo": round(a.ref_from + seconds, 3), "cloneFrom": a.clone_from,
           "thresholds": {"mean": MIN_MEAN, "p05": MIN_P05, "cell": MIN_CELL}, "ssim": scores, "cells": cell_mean,
           "pass": bool(passes and missing["pass"] and cuts["pass"]), "pixelsPass": bool(passes), "worst": worst,
           "missingContent": missing, "cuts": cuts, "sound": sound, "duration": duration, "drawn": drawn,
           "perFrame": [round(v, 4) for v in whole], "blur": blur}
    json.dump(res, open(os.path.join(a.out, "match.json"), "w"))


# ---------------------------------------------------------------------------------------------
# Ink (ink.ts, drawn.ts): the pixels that stand out from their neighbourhood
# ---------------------------------------------------------------------------------------------
INK_CONTRAST, MATCH_COLOUR, ALIGN, MIN_INK = 60, 45, 3, 30
DRAWN_MIN_MEAN, DRAWN_MIN_P05 = 0.8, 0.65


def contrast(px):
    """Each pixel's colour distance from the median colour of the 3x3 blocks around its block."""
    h, w = px.shape[:2]
    bs = max(4, max(8, h // 2) // 2)
    gw, gh = -(-w // bs), -(-h // bs)
    med = np.zeros((gh, gw, 3), np.float32)
    for by in range(gh):
        for bx in range(gw):
            blk = px[max(0, (by - 1) * bs):min(h, (by + 2) * bs), max(0, (bx - 1) * bs):min(w, (bx + 2) * bs)].reshape(-1, 3)
            med[by, bx] = np.median(blk, 0)
    m = med[np.minimum(np.arange(h) // bs, gh - 1)][:, np.minimum(np.arange(w) // bs, gw - 1)]
    return np.sqrt(((px.astype(np.float32) - m) ** 2).sum(2))


def ink_of(px):
    return contrast(px) > INK_CONTRAST


def measure_ink(px, roi, before=None):
    """The ink's bounds and lines; with `before` (the same box before the element came on), only the ink that came
    with it (what was there already, a pixel either way, is left out)."""
    ink = ink_of(px)
    if before is not None:
        # The letters are ink whose colour changed when the element came on.
        ink = ink & (np.abs(px.astype(np.int16) - before.astype(np.int16)).max(2) > 48)
        # Specks that changed too (footage moving, noise) are not letters: keep the pieces of some size.
        import cv2
        n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
        if n > 1:
            area = st[1:, cv2.CC_STAT_AREA]
            keep = np.zeros(n, bool)
            keep[1:] = area >= max(12, 0.02 * area.sum())
            ink = keep[lab]
    ys, xs = np.nonzero(ink)
    if not len(xs):
        return None
    x0, y0 = roi[0], roi[1]
    rows = sorted(set(ys.tolist()))
    lines = []
    for r in rows:
        if lines and lines[-1][1] == r - 1:
            lines[-1][1] = r
        else:
            lines.append([r, r])
    return {"bounds": [x0 + int(xs.min()), y0 + int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)],
            "share": round(float(ink.mean()), 4), "lines": [{"y": y0 + a, "height": b - a + 1} for a, b in lines]}


def _shift(a, dx, dy, fill=0):
    """a moved by dx, dy (out-of-range filled)."""
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = a[ys, xs]
    return out


def _near_colour(p, q):
    """For each pixel of p, whether q has a pixel of its colour within one pixel."""
    pf, qf = p.astype(np.float32), np.pad(q.astype(np.float32), ((1, 1), (1, 1), (0, 0)), mode="edge")
    h, w = p.shape[:2]
    hit = np.zeros((h, w), bool)
    for ry in range(3):
        for rx in range(3):
            hit |= np.sqrt(((pf - qf[ry:ry + h, rx:rx + w]) ** 2).sum(2)) < MATCH_COLOUR
    return hit


def score_drawn_frame(a, b):
    """One element's crop on both sides: aligned within ALIGN pixels by their ink, the share of both sides' ink the
    other matches in colour (F1). Wrong weight, size, fill or a late onset leave ink unmatched."""
    ia, ib = ink_of(a), ink_of(b)
    na, nb = int(ia.sum()), int(ib.sum())
    if na + nb < MIN_INK:
        return {"score": None, "offset": [0, 0], "inkA": na, "inkB": nb}
    best = (-1.0, 0, 0)
    for dy in range(-ALIGN, ALIGN + 1):
        for dx in range(-ALIGN, ALIGN + 1):
            sb = _shift(ib, dx, dy, False)
            either = (ia | sb).sum()
            iou = (ia & sb).sum() / either if either else 0
            if iou > best[0]:
                best = (iou, dx, dy)
    _, dx, dy = best
    b2 = _shift(b, dx, dy)
    ib2 = _shift(ib, dx, dy, False)
    hit_a = (ia & _near_colour(a, b2)).sum()
    hit_b = (ib2 & _near_colour(b2, a)).sum()
    recall = hit_a / ia.sum() if ia.sum() else 0.0
    precision = hit_b / ib2.sum() if ib2.sum() else 0.0
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0.0
    return {"score": float(f1), "offset": [-dx, -dy], "inkA": na, "inkB": nb}


def crops(src, start, seconds, fps, size, box, max_fps=10):
    """The box's crops of src over the window (the video scaled to size first), at most max_fps a second."""
    W, H = size
    x, y, w, h = box
    rate = min(fps, max_fps)
    vf = f"fps={rate},scale={W}:{H}:flags=bicubic,crop={w}:{h}:{x}:{y}"
    return list(reader(src, start, seconds, vf, w, h, gray=False))


def score_drawn(ref, ref_from, clone, clone_from, fps, size, items):
    """Each element scored by itself over its window (drawn.ts), and a text's letters measured on both sides at its
    settled frame (ink.ts): size and place against the reference's."""
    W, H = size
    out = []
    for it in items:
        bx = it["box"]
        x, y = max(0, int(bx[0] * W)), max(0, int(bx[1] * H))
        w, h = max(8, min(W - x, int(round(bx[2] * W)))), max(8, min(H - y, int(round(bx[3] * H))))
        # A little room around the box: the other side may sit a few pixels off.
        pad = max(4, int(0.15 * min(w, h)))
        x0, y0 = max(0, x - pad), max(0, y - pad)
        w0, h0 = min(W - x0, w + 2 * pad) // 2 * 2, min(H - y0, h + 2 * pad) // 2 * 2
        a0, a1 = it["window"]
        a0, a1 = max(ref_from, a0), max(a0 + 0.05, a1)
        A = crops(ref, a0, a1 - a0, fps, size, (x0, y0, w0, h0))
        B = crops(clone, clone_from + (a0 - ref_from), a1 - a0, fps, size, (x0, y0, w0, h0))
        frames = [score_drawn_frame(p, q) for p, q in zip(A, B)]
        scored = [f for f in frames if f["score"] is not None]
        row = {"id": it["id"], "box": [x, y, w, h], "window": [round(a0, 3), round(a1, 3)], "frames": len(frames)}
        if not scored:
            out.append({**row, "pass": None})
            continue
        sc = sorted(f["score"] for f in scored)
        mean = sum(sc) / len(sc)
        p05 = sc[min(len(sc) - 1, int(0.05 * len(sc)))]
        both = [f for f in scored if f["inkA"] >= MIN_INK and f["inkB"] >= MIN_INK]
        row.update({"pass": bool(mean >= DRAWN_MIN_MEAN and p05 >= DRAWN_MIN_P05), "score": round(mean, 3), "p05": round(p05, 3),
                    "offset": [int(np.median([f["offset"][0] for f in scored])), int(np.median([f["offset"][1] for f in scored]))]})
        if both:
            row["ink"] = round(float(np.median([f["inkB"] / f["inkA"] for f in both])), 2)
        # The letters at the settled frame (three quarters into the window): bounds on both sides.
        if it.get("text") and A and B:
            # The letters just after the element settles (0.4 s in, or its middle when shorter), against the box two
            # frames before it came on: the ink that is new is the letters (footage moves little in that time).
            at = a0 + min(0.4, (a1 - a0) / 2)
            pre = a0 - 2 / fps
            box_ = (x0, y0, w0, h0)
            one = lambda src, t0: (crops(src, t0, 0.05, fps, size, box_, 60)[:1] or [None])[0]
            ra, rb = one(ref, at), one(clone, clone_from + (at - ref_from))
            pa = one(ref, pre) if pre >= ref_from else None
            pb = one(clone, clone_from + (pre - ref_from)) if pre >= ref_from else None
            ia = measure_ink(ra, list(box_), pa) if ra is not None else None
            ib = measure_ink(rb, list(box_), pb) if rb is not None else None
            if ia:
                row["letters"] = {"at": round(at, 3), "reference": ia["bounds"], "render": ib["bounds"] if ib else None, "lines": [len(ia["lines"]), len(ib["lines"]) if ib else 0]}
                if ib:
                    (rx, ry, rw, rh), (cx, cy, cw, ch) = ia["bounds"], ib["bounds"]
                    row["letters"].update({"height": round(ch / rh, 3), "width": round(cw / rw, 3), "dx": cx - rx, "dy": cy - ry})
        out.append(row)
    return out


# ---------------------------------------------------------------------------------------------
# Curve (curve.ts): one element's moves as numbers
# ---------------------------------------------------------------------------------------------
def _eases():
    E = [("none", lambda u: u)]
    for k in (1, 2, 3, 4):
        E += [(f"power{k}.in", lambda u, k=k: u ** (k + 1)), (f"power{k}.out", lambda u, k=k: 1 - (1 - u) ** (k + 1)),
              (f"power{k}.inOut", lambda u, k=k: np.where(u < 0.5, 2 ** k * u ** (k + 1), 1 - (-2 * u + 2) ** (k + 1) / 2))]
    E += [("sine.out", lambda u: np.sin(u * np.pi / 2)), ("sine.inOut", lambda u: -(np.cos(np.pi * u) - 1) / 2),
          ("expo.out", lambda u: np.where(u >= 1, 1, 1 - 2.0 ** (-10 * u))), ("circ.out", lambda u: np.sqrt(np.maximum(0, 1 - (u - 1) ** 2)))]
    for i in range(26):
        s = 0.5 + i * 0.1
        E.append((f"back.out({s:.1f})", lambda u, s=s: 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2))
    for p in (0.2, 0.25, 0.3, 0.4, 0.5):
        E.append((f"elastic.out(1,{p})", lambda u, p=p: np.where(u <= 0, 0, np.where(u >= 1, 1, 2.0 ** (-10 * u) * np.sin((u - p / 4) * 2 * np.pi / p) + 1))))
    return E


EASES = _eases()
CURVE_W = 240


def track(src, start, seconds, roi, thr=24):
    """The element's box (centre, size) and ink on every frame of the ROI, against the background the ROI's border
    shows on the first frame."""
    info = probe(src)
    fps = info["fps"]
    x, y, w, h = roi
    width = min(CURVE_W, w)
    k = w / width
    hh = max(2, int(round(h / k / 2)) * 2)
    fs = list(reader(src, start, seconds, f"crop={w}:{h}:{x}:{y},scale={width}:{hh}:flags=area", width, hh, gray=False))
    if not fs:
        raise SystemExit(f"no frames between {start}s and {start + seconds}s")
    first = fs[0].astype(np.int16)
    border = np.concatenate([first[:2].reshape(-1, 3), first[-2:].reshape(-1, 3), first[:, :2].reshape(-1, 3), first[:, -2:].reshape(-1, 3)])
    bg = np.median(border, 0)
    rows = []
    for i, f in enumerate(fs):
        d = np.abs(f.astype(np.int16) - bg).max(2)
        t = round(start + i / fps, 3)
        ink = round(float(d.mean()), 2)
        ys, xs = np.nonzero(d > thr)
        if len(xs) < 4:
            rows.append({"t": t, "x": None, "y": None, "w": 0, "h": 0, "ink": ink})
            continue
        q = lambda v, p: float(np.sort(v)[min(len(v) - 1, int(len(v) * p))])
        x0, x1, y0, y1 = q(xs, 0.01), q(xs, 0.99), q(ys, 0.01), q(ys, 0.99)
        rows.append({"t": t, "x": round(x + (x0 + x1 + 1) / 2 * k, 1), "y": round(y + (y0 + y1 + 1) / 2 * k, 1),
                     "w": round((x1 - x0 + 1) * k, 1), "h": round((y1 - y0 + 1) * k, 1), "ink": ink})
    return fps, [round(float(c)) for c in bg], rows


def _fit(rows, idx, v, prop, fps, a, b):
    v0, v1 = v[a], v[b]
    p = np.array([(x - v0) / (v1 - v0) for x in v[a:b + 1]])
    u = np.linspace(0, 1, len(p)) if len(p) > 1 else np.zeros(1)
    fits = sorted(((name, float(np.sqrt(np.mean((p - f(u)) ** 2)))) for name, f in EASES), key=lambda x: x[1])
    curve = [round(float(p[int(round(i / 20 * (len(p) - 1)))]), 3) for i in range(21)]
    return {"prop": prop, "from": round(v0, 1), "to": round(v1, 1), "start": rows[idx[a]]["t"], "seconds": round((idx[b] - idx[a]) / fps, 3),
            "frames": idx[b] - idx[a], "overshootPct": round(max(0.0, float(p.max()) - 1) * 100, 1), "anticipationPct": round(max(0.0, -float(p.min())) * 100, 1),
            "ease": fits[0][0], "rmse": round(fits[0][1], 3), "next": [f"{n} {round(r, 3)}" for n, r in fits[1:3]],
            "curve": curve, "css": "linear(" + ", ".join(f"{c:g}" for c in curve) + ")"}


def fit_moves(rows, prop, fps, min_change, quant):
    """Every move of one property: stretches of change between holds of 0.15 s or more; one that returns to where it
    began is a pulse (its peak and length, no ease)."""
    idx = [i for i, r in enumerate(rows) if r[prop] is not None]
    v = [rows[i][prop] for i in idx]
    out, i = [], 0
    hold = max(3, round(0.15 * fps))
    while i < len(v) - 1:
        if abs(v[i + 1] - v[i]) <= quant:
            i += 1
            continue
        b, still, j = i + 1, 0, i + 1
        while j < len(v) - 1 and still < hold:
            if abs(v[j + 1] - v[j]) <= quant:
                still += 1
            else:
                still, b = 0, j + 1
            j += 1
        span = v[b] - v[i]
        peak = max(v[i:b + 1], key=lambda x: abs(x - v[i]))
        a = i
        while a < b - 2 and abs(v[a + 1] - v[a]) < 0.03 * abs(span):
            a += 1
        if abs(span) >= min_change:
            out.append(_fit(rows, idx, v, prop, fps, a, b))
        elif abs(peak - v[i]) >= min_change:
            out.append({"prop": prop, "pulse": True, "from": round(v[i], 1), "peak": round(peak, 1), "start": rows[idx[i]]["t"],
                        "seconds": round((idx[b] - idx[i]) / fps, 3), "frames": idx[b] - idx[i]})
        i = b
    return out


def curves(src, start, seconds, roi):
    fps, bg, rows = track(src, start, seconds, roi)
    min_px = 0.02 * max(roi[2], roi[3])
    step = roi[2] / min(CURVE_W, roi[2])
    moves = []
    for k in ("x", "y", "w", "h", "ink"):
        moves += fit_moves(rows, k, fps, 2, 0.5) if k == "ink" else fit_moves(rows, k, fps, min_px, step)
    return {"start": start, "seconds": seconds, "roi": roi, "fps": round(fps, 2), "bg": bg, "moves": sorted(moves, key=lambda m: m["start"])}


# ---------------------------------------------------------------------------------------------
# Events (events.ts): when each part of the frame changes
# ---------------------------------------------------------------------------------------------
EVENT_W, EV_GRID, HOLD_S, STEP_MAX_S, EV_FLASH = 160, 4, 0.3, 0.5, 2


def _region_changes(g, rect):
    x0, y0, x1, y1 = rect
    return [0.0] + [float(np.abs(g[i][y0:y1, x0:x1].astype(np.int16) - g[i - 1][y0:y1, x0:x1]).mean()) for i in range(1, len(g))]


def _rdiff(a, b, rect):
    x0, y0, x1, y1 = rect
    return float(np.abs(a[y0:y1, x0:x1].astype(np.int16) - b[y0:y1, x0:x1]).mean())


def _bursts(d):
    q = sorted(d[1:])
    act = max(2.0, 2 * (q[len(q) // 4] if q else 0))
    out = []
    for i in range(1, len(d)):
        if d[i] <= act:
            continue
        if out and i - out[-1][1] <= 2:
            out[-1][1] = i
        else:
            out.append([i, i])
    return out


def events(src, start, seconds, thr=5):
    info = probe(src)
    fps = info["fps"]
    h = max(EV_GRID * 2, int(round(EVENT_W * info["h"] / max(1, info["w"]) / 2)) * 2)
    g = list(reader(src, start, seconds, f"scale={EVENT_W}:{h}:flags=area", EVENT_W, h))
    if len(g) < 3:
        return {"fps": fps, "frames": len(g), "events": []}
    kx, ky = info["w"] / EVENT_W, info["h"] / h
    cells = [{"name": f"r{r}c{c}", "rc": (r, c), "rect": (c * EVENT_W // EV_GRID, r * h // EV_GRID, (c + 1) * EVENT_W // EV_GRID, (r + 1) * h // EV_GRID)}
             for r in range(EV_GRID) for c in range(EV_GRID)]
    t = lambda i: round(start + frame_time(i, fps), 3)
    # Cuts and flashes on the whole frame: frame_match's cut finder.
    found, _ = classified_cuts(signatures(src, start, seconds))
    covered = [(c["frame"], c["frame"] + c["frames"] - 1) for c in found]
    ev = [{"type": "cut" if not c.get("kind") else ("flash" if c["kind"] == "flash" else "fast"), "t": t(c["frame"]), "frame": c["frame"], "frames": c["frames"]} for c in found]
    settle = round(HOLD_S * fps)
    steps, flashes, moves = [], [], []
    for ci, c in enumerate(cells):
        d = _region_changes(g, c["rect"])
        for a, b in _bursts(d):
            if any(x <= b and a <= y for x, y in covered):
                continue
            net = _rdiff(g[b], g[a - 1], c["rect"])
            peak = max(d[a:b + 1])
            item = {"ci": ci, "a": a, "b": b, "net": net, "peak": peak}
            if b - a + 1 <= EV_FLASH and peak >= 2 * thr and b + 1 < len(g) and _rdiff(g[b + 1], g[a - 1], c["rect"]) < thr:
                flashes.append(item)
                continue
            was = _rdiff(g[a - 1], g[max(0, a - 1 - settle)], c["rect"])
            now = _rdiff(g[b], g[min(len(g) - 1, b + settle)], c["rect"])
            (steps if net >= thr and b - a + 1 <= STEP_MAX_S * fps and max(was, now) <= net / 3 else moves).append(item)

    def group(items, touch):
        groups = []
        for it in sorted(items, key=lambda x: x["a"]):
            gr = next((G for G in groups if any(o["a"] <= it["b"] + 2 and it["a"] <= o["b"] + 2 and (not touch or (abs(cells[o["ci"]]["rc"][0] - cells[it["ci"]]["rc"][0]) <= 1 and abs(cells[o["ci"]]["rc"][1] - cells[it["ci"]]["rc"][1]) <= 1)) for o in G)), None)
            (gr.append(it) if gr is not None else groups.append([it]))
        return groups

    def where(gr):
        rs = [cells[x["ci"]]["rect"] for x in gr]
        x0, y0, x1, y1 = min(r[0] for r in rs), min(r[1] for r in rs), max(r[2] for r in rs), max(r[3] for r in rs)
        return {"cells": sorted({cells[x["ci"]]["name"] for x in gr}), "roi": [round(x0 * kx), round(y0 * ky), round((x1 - x0) * kx), round((y1 - y0) * ky)]}, (x0, y0, x1, y1)

    for gr in group(steps, True):
        a, b = min(x["a"] for x in gr), max(x["b"] for x in gr)
        w_, rect = where(gr)
        x0, y0, x1, y1 = rect
        was, now = g[a - 1][y0:y1, x0:x1], g[b][y0:y1, x0:x1]
        up = now.std() > was.std() if abs(float(now.std()) - float(was.std())) >= 2 else now.mean() > was.mean()
        ev.append({"type": "appear" if up else "disappear", "t": t(a), "frame": a, "frames": b - a + 1, **w_, "magnitude": round(sum(x["net"] for x in gr) / len(gr), 1)})
    for gr in group(flashes, True):
        a, b = min(x["a"] for x in gr), max(x["b"] for x in gr)
        ev.append({"type": "flash", "t": t(a), "frame": a, "frames": b - a + 1, **where(gr)[0], "magnitude": round(max(x["peak"] for x in gr), 1)})
    for gr in group(moves, False):
        a, b = min(x["a"] for x in gr), max(x["b"] for x in gr)
        ev.append({"type": "change", "t": t(a), "frame": a, "frames": b - a + 1, **where(gr)[0], "magnitude": round(max(x["peak"] for x in gr), 1)})
    # Holds: the whole picture still for 0.3 s or more.
    d = _region_changes(g, (0, 0, EVENT_W, h))
    q = sorted(d[1:])
    floor = min(1.5, max(0.5, 2 * (q[len(q) // 10] if q else 0)))
    run = 0
    for i in range(1, len(d) + 1):
        if i < len(d) and d[i] <= floor:
            run += 1
            continue
        if run + 1 >= HOLD_S * fps:
            ev.append({"type": "hold", "t": t(i - run - 1), "frame": i - run - 1, "seconds": round((run + 1) / fps, 2)})
        run = 0
    ev.sort(key=lambda e: e["frame"])
    return {"fps": round(fps, 3), "frames": len(g), "events": ev}


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("cuts")
    c.add_argument("--video", required=True); c.add_argument("--from", dest="frm", type=float, default=0); c.add_argument("--to", type=float, default=0)
    c.add_argument("--out", required=True)
    s = sub.add_parser("score")
    s.add_argument("--ref", required=True); s.add_argument("--clone", required=True)
    s.add_argument("--ref-from", type=float, default=0); s.add_argument("--ref-to", type=float, required=True); s.add_argument("--clone-from", type=float, default=0)
    s.add_argument("--fps", type=float, default=25); s.add_argument("--worst", type=int, default=4); s.add_argument("--drawn"); s.add_argument("--out", required=True)
    e = sub.add_parser("events")
    e.add_argument("--video", required=True); e.add_argument("--from", dest="frm", type=float, default=0); e.add_argument("--to", type=float, default=0); e.add_argument("--out", required=True)
    cv = sub.add_parser("curve")
    cv.add_argument("--video", required=True); cv.add_argument("--roi", required=True); cv.add_argument("--from", dest="frm", type=float, default=0); cv.add_argument("--to", type=float, required=True); cv.add_argument("--out", required=True)
    cs = sub.add_parser("curves")
    cs.add_argument("--video", required=True); cs.add_argument("--items", required=True); cs.add_argument("--out", required=True)
    ik = sub.add_parser("ink")
    ik.add_argument("--video", required=True); ik.add_argument("--at", type=float, default=0); ik.add_argument("--roi", required=True)
    a = p.parse_args()
    if a.cmd == "cuts":
        cmd_cuts(a)
    elif a.cmd == "events":
        info = probe(a.video)
        to = a.to or info["seconds"]
        json.dump(events(a.video, a.frm, max(0.1, to - a.frm)), open(a.out, "w"))
    elif a.cmd == "curve":
        roi = [int(float(v)) for v in a.roi.split(",")]
        json.dump(curves(a.video, a.frm, max(0.1, a.to - a.frm), roi), open(a.out, "w"))
    elif a.cmd == "curves":
        # Many elements at once: [{id, roi: [x, y, w, h] in the video's pixels, from, to}] -> {id: moves}.
        out = {}
        for it in json.load(open(a.items)):
            try:
                out[it["id"]] = [m for m in curves(a.video, it["from"], max(0.1, it["to"] - it["from"]), [int(v) for v in it["roi"]])["moves"]]
            except SystemExit:
                continue
            for m in out[it["id"]]:
                m.pop("curve", None); m.pop("next", None); m.pop("rmse", None)
        json.dump(out, open(a.out, "w"))
    elif a.cmd == "ink":
        info = probe(a.video)
        roi = [int(float(v)) for v in a.roi.split(",")]
        f = next(reader(a.video, a.at, 0.2, f"crop={roi[2]}:{roi[3]}:{roi[0]}:{roi[1]}", roi[2], roi[3], gray=False), None)
        print(json.dumps({"at": a.at, "roi": roi, "ink": measure_ink(f, roi) if f is not None else None}))
    else:
        os.makedirs(a.out, exist_ok=True)
        cmd_score(a)


if __name__ == "__main__":
    main()
