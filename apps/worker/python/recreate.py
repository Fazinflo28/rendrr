"""Recreate a reference end to end (Rendrr's port of reanimate, MIT, github.com/NiazMorshed2007/reanimate): the frames.

filmstrip: a video's frames from..to at a frame rate, laid out as labelled contact sheets (each frame with its time), so
  an AI can read the reference frame by frame (reanimate's sheet.ts filmstrip).
compare: a render's frames against a reference's, frame by frame (reanimate's compare.ts): both read at the same frame
  rate and size, aligned (the offset that best matches their starts, by pixels when the footage is the same, else by
  the shape of their change over time), then per frame the share of pixels that differ (pixelmatch's YIQ distance),
  the change between consecutive frames of each (the activity curve: timing and easing whatever the colours or words),
  each one's motion window (first, last, peak change) and the timing error between them, the cuts of each (spikes of
  change) matched with their timing error, and sheets of reference | render | difference rows with their times.

Usage:
  recreate.py filmstrip --video <file|url> --from A --to B --fps F --cols C --rows R --tile T --out <dir> [--label edit|footage]
  recreate.py compare --ref <file|url> --clone <file|url> --ref-from A --ref-to B [--clone-from 0] --fps F --short S
                      [--pixel-threshold 0.15] [--max-shift 15] [--offset K] --out <dir>
Writes sheet-N.jpg / compare-N.jpg and manifest.json (filmstrip) or report.json (compare) into --out.
"""
import argparse, json, math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT_PATHS = ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]


def font(size):
    for p in FONT_PATHS:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def probe(src):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation:format=duration", "-of", "json", src], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    st = (j.get("streams") or [{}])[0]
    w, h = int(st.get("width") or 0), int(st.get("height") or 0)
    rot = 0
    for sd in st.get("side_data_list") or []:
        if "rotation" in sd:
            rot = int(sd["rotation"])
    if abs(rot) % 180 == 90:
        w, h = h, w
    return w, h, float((j.get("format") or {}).get("duration") or 0)


def frames(src, start, end, fps, w, h):
    """The frames of src from start to end at fps, each w x h RGB (uint8)."""
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", src, "-t", f"{max(0.01, end - start):.3f}",
           "-vf", f"fps={fps},scale={w}:{h}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-an", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    size = w * h * 3
    out = []
    while True:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        out.append(np.frombuffer(buf, np.uint8).reshape(h, w, 3))
    p.wait()
    if p.returncode != 0 and not out:
        raise SystemExit(f"could not read {src}: {p.stderr.read().decode()[-300:]}")
    return out


def frames_at(src, start, end, step, w, h):
    """A frame every step seconds from start to end: the first frame at or after each start + k * step (not the nearest
    one, which the fps filter picks and can be half a step late at a slow rate), with its own time (seconds)."""
    vf = f"select='gte(t,selected_n*{step:.6f})',scale={w}:{h}:flags=area,showinfo"
    cmd = ["ffmpeg", "-v", "info", "-nostats", "-ss", f"{max(0.0, start):.3f}", "-i", src, "-t", f"{max(0.01, end - start):.3f}",
           "-vf", vf, "-vsync", "vfr", "-f", "rawvideo", "-pix_fmt", "rgb24", "-an", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    size = w * h * 3
    out = []
    err = []
    import threading
    t = threading.Thread(target=lambda: err.extend(p.stderr.read().decode(errors="replace").splitlines()))
    t.start()
    while True:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        out.append(np.frombuffer(buf, np.uint8).reshape(h, w, 3))
    p.wait()
    t.join()
    if p.returncode != 0 and not out:
        raise SystemExit(f"could not read {src}: {chr(10).join(err)[-300:]}")
    times = [float(m) for line in err if "Parsed_showinfo" in line and " n:" in line for m in [line.split("pts_time:")[1].split()[0]] if "pts_time:" in line]
    if len(times) != len(out):
        times = [k * step for k in range(len(out))]
    return out, [round(start + x, 3) for x in times]


def even(x):
    return max(2, int(round(x / 2)) * 2)


def fit(w, h, short):
    k = short / max(1, min(w, h))
    return even(w * k), even(h * k)


def label(img, text, size=14):
    d = ImageDraw.Draw(img)
    f = font(size)
    x0, y0, x1, y1 = d.textbbox((0, 0), text, font=f)
    d.rectangle([0, 0, x1 - x0 + 10, y1 - y0 + 8], fill=(0, 0, 0))
    d.text((5, 4 - y0), text, font=f, fill=(255, 255, 255))


def fmt(t):
    return f"{int(t // 60)}:{t % 60:05.2f}"


# ---------------------------------------------------------------------------------------------
# filmstrip
# ---------------------------------------------------------------------------------------------
def filmstrip(a):
    W0, H0, dur = probe(a.video)
    to = min(a.to, dur) if dur else a.to
    tw, th = even(a.tile), even(a.tile * H0 / max(1, W0))
    fs, at = frames_at(a.video, a.frm, to, 1 / a.fps, tw, th)
    per = a.cols * a.rows
    sheets = []
    for s in range(0, len(fs), per):
        chunk = fs[s:s + per]
        rows = math.ceil(len(chunk) / a.cols)
        sheet = Image.new("RGB", (a.cols * tw + (a.cols + 1) * 4, rows * th + (rows + 1) * 4), (24, 24, 24))
        times = []
        for k, fr in enumerate(chunk):
            t = at[s + k]
            times.append(t)
            im = Image.fromarray(fr)
            label(im, f"{'edit ' if a.label == 'edit' else ''}{fmt(t)}  #{s + k + 1}", max(11, tw // 18))
            sheet.paste(im, (4 + (k % a.cols) * (tw + 4), 4 + (k // a.cols) * (th + 4)))
        name = f"sheet-{len(sheets) + 1}.jpg"
        sheet.save(os.path.join(a.out, name), quality=82)
        sheets.append({"file": name, "times": times})
    json.dump({"fps": a.fps, "from": a.frm, "to": to, "tile": [tw, th], "cols": a.cols, "rows": a.rows, "frames": len(fs), "sheets": sheets}, open(os.path.join(a.out, "manifest.json"), "w"))


# ---------------------------------------------------------------------------------------------
# compare
# ---------------------------------------------------------------------------------------------
def yiq(f):
    f = f.astype(np.float32)
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    return (0.29889531 * r + 0.58662247 * g + 0.11448223 * b, 0.59597799 * r - 0.27417610 * g - 0.32180189 * b, 0.21147017 * r - 0.52261711 * g + 0.31114694 * b)


class Mismatch:
    """pixelmatch's colour distance (YIQ), a pixel differing past threshold² of the largest distance."""
    def __init__(self, threshold):
        self.limit = 35215.0 * threshold * threshold

    def mask(self, a, b):
        ya, ia, qa = yiq(a)
        yb, ib, qb = yiq(b)
        d = 0.5053 * (ya - yb) ** 2 + 0.299 * (ia - ib) ** 2 + 0.1957 * (qa - qb) ** 2
        return d > self.limit

    def __call__(self, a, b):
        return float(self.mask(a, b).mean())


def activity(fs, mm):
    return [0.0] + [mm(fs[i - 1], fs[i]) for i in range(1, len(fs))]


def window(act, fps, floor=0.002):
    idx = [i for i, v in enumerate(act) if v > floor]
    if not idx:
        return {"first": -1, "last": -1, "peak": -1, "durationS": 0}
    return {"first": idx[0], "last": idx[-1], "peak": int(np.argmax(act)), "durationS": round((idx[-1] - idx[0] + 1) / fps, 3)}


def cuts(act, fps):
    """Frames where nearly the whole picture changes at once, well above the change around them."""
    out = []
    for i in range(1, len(act)):
        around = act[max(1, i - 6):i] + act[i + 1:i + 7]
        base = float(np.median(around)) if around else 0.0
        if act[i] >= 0.35 and act[i] >= 3 * base + 0.08 and act[i] == max(act[max(1, i - 2):i + 3]):
            out.append(i)
    return out


def peak_near(act, i, reach):
    """The cut nearest frame i within reach frames: the nearest frame whose change stands out as a cut's does (a peak
    of its own, well above the change around it), or None when nothing there does. The nearest, not the biggest: a
    render with a second jump close by (a graphic popping on) is timed on the jump that is the cut."""
    lo, hi = max(1, i - reach), min(len(act) - 1, i + reach)
    if lo > hi:
        return None
    def cut_like(k):
        if act[k] < 0.2 or act[k] < max(act[max(1, k - 2):k + 3]):
            return False
        around = act[max(1, k - 8):max(1, k - 2)] + act[k + 3:k + 9]
        base = float(np.median(around)) if around else 0.0
        return act[k] >= 2 * base + 0.05
    near = [k for k in range(lo, hi + 1) if cut_like(k)]
    return min(near, key=lambda k: (abs(k - i), -act[k])) if near else None


def compare(a):
    RW, RH, rdur = probe(a.ref)
    CW, CH, cdur = probe(a.clone)
    w, h = fit(RW, RH, a.short)
    ref_to = min(a.ref_to, rdur) if rdur else a.ref_to
    length = max(0.1, ref_to - a.ref_from)
    fps = a.fps if length * a.fps <= 1800 else max(4, 1800 / length)
    warnings = []
    if RW and CW and abs(RW / RH - CW / CH) > 0.02:
        warnings.append(f"the render is {CW}x{CH} and the reference {RW}x{RH}: different shapes, so the pictures are compared stretched to the reference's")
    shift_s = a.max_shift / fps
    R = frames(a.ref, a.ref_from, ref_to, fps, w, h)
    C = frames(a.clone, max(0.0, a.clone_from), a.clone_from + length + shift_s, fps, w, h)
    if not R or not C:
        raise SystemExit("no frames to compare")
    mm = Mismatch(a.pixel_threshold)
    ra, ca = activity(R, mm), activity(C, mm)
    # Alignment: the clone frame matched to reference frame 0. The same footage: by pixels over the first ten frames;
    # other footage: by the shape of the change over the whole length (cuts land on cuts).
    method, offset = "fixed", a.offset
    if a.offset is None:
        n0 = min(10, len(R))
        pix = {}
        for k in range(-a.max_shift, a.max_shift + 1):
            ps = [mm(R[i], C[i + k]) for i in range(n0) if 0 <= i + k < len(C)]
            if len(ps) >= min(5, n0):
                pix[k] = sum(ps) / len(ps)
        best_k = min(pix, key=pix.get) if pix else 0
        if pix and pix[best_k] < 0.35:
            method, offset = "pixels", best_k
        else:
            act = {}
            for k in range(-a.max_shift, a.max_shift + 1):
                ds = [abs(ra[i] - ca[i + k]) for i in range(1, len(ra)) if 0 < i + k < len(ca)]
                if len(ds) >= len(ra) // 2:
                    act[k] = sum(ds) / len(ds)
            method, offset = "activity", (min(act, key=act.get) if act else 0)
    per = []
    for i in range(len(R)):
        j = i + offset
        per.append(None if j < 0 or j >= len(C) else round(mm(R[i], C[j]), 4))
    compared = [(i, m) for i, m in enumerate(per) if m is not None]
    mean = sum(m for _, m in compared) / max(1, len(compared))
    worst = sorted(compared, key=lambda x: -x[1])[:5]
    rw = window(ra, fps)
    cw = window(ca[max(0, offset):max(0, offset) + len(R)], fps)
    terr = {"startS": round((cw["first"] - rw["first"]) / fps, 3), "endS": round((cw["last"] - rw["last"]) / fps, 3), "peakS": round((cw["peak"] - rw["peak"]) / fps, 3), "durationS": round(cw["durationS"] - rw["durationS"], 3)}
    # Cuts: the reference's as measured (its style file's, so the frames list the same cuts as the spec) or, without
    # them, found in its frames; each placed on its frame of most change (a whip spreads it over a few), and the
    # render's cut is its frame of most change within 0.5 s, read the same way, so both sides are timed alike.
    cc = [j - offset for j in cuts(ca, fps) if 0 <= j - offset < len(R) + a.max_shift]
    half = max(1, int(round(0.5 * fps)))
    seeded = [t for t in (a.ref_cuts or []) if a.ref_from < t < ref_to]
    rc = [(t, int(round((t - a.ref_from) * fps))) for t in seeded] if a.ref_cuts is not None else [(i / fps + a.ref_from, i) for i in cuts(ra, fps)]
    ca_ref = [0.0] * len(R)
    for i in range(len(R)):
        if 0 <= i + offset < len(ca):
            ca_ref[i] = ca[i + offset]
    used, pairs = set(), []
    for t, i in rc:
        ri = peak_near(ra, i, max(1, int(round(0.15 * fps)))) if a.ref_cuts is not None else i
        ri = i if ri is None else ri
        best = peak_near(ca_ref, ri, half)
        if best is not None:
            used.update(j for j in cc if abs(j - best) <= 2)
        pairs.append({"ref": round(t, 3), "render": None if best is None else round(best / fps + a.clone_from, 3), "errorS": None if best is None else round((best - ri) / fps, 3)})
    near_ref = lambda j: any(abs(j - i) <= half for _, i in rc)
    extra = [round(j / fps + a.clone_from, 3) for j in cc if j not in used and not near_ref(j)]
    # Sheets: reference | render | difference, rows spread over the length (and the worst frames), 8 rows a sheet.
    want = sorted(set([i for i, _ in compared][::max(1, math.ceil(len(compared) / 24))] + [i for i, _ in worst]))[:32]
    tw, th = fit(w, h, min(160, a.short * 1.2))
    lab = 76
    rows_per = 8
    sheets = []
    f_small = font(12)
    for s in range(0, len(want), rows_per):
        chunk = want[s:s + rows_per]
        sheet = Image.new("RGB", (lab + 3 * tw + 4 * 4, 22 + len(chunk) * (th + 4) + 4), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        for x, title in [(lab + 4, "reference"), (lab + 8 + tw, "render"), (lab + 12 + 2 * tw, "difference")]:
            d.text((x, 4), title, font=f_small, fill=(200, 200, 200))
        for r, i in enumerate(chunk):
            j = i + offset
            y = 22 + r * (th + 4)
            m = per[i]
            d.text((6, y + 4), fmt(i / fps + a.ref_from), font=f_small, fill=(255, 255, 255))
            d.text((6, y + 22), "—" if m is None else f"{m * 100:.1f}%", font=f_small, fill=(255, 120, 110) if m is not None and m > 0.05 else (170, 230, 120))
            ref_im = Image.fromarray(R[i]).resize((tw, th))
            sheet.paste(ref_im, (lab + 4, y))
            if 0 <= j < len(C):
                sheet.paste(Image.fromarray(C[j]).resize((tw, th)), (lab + 8 + tw, y))
                gray = (np.asarray(Image.fromarray(R[i]).convert("L"), np.float32) * 0.25 + 191).clip(0, 255).astype(np.uint8)
                diff = np.stack([gray, gray, gray], -1)
                diff[mm.mask(R[i], C[j])] = (255, 40, 40)
                sheet.paste(Image.fromarray(diff).resize((tw, th)), (lab + 12 + 2 * tw, y))
        name = f"compare-{len(sheets) + 1}.jpg"
        sheet.save(os.path.join(a.out, name), quality=82)
        sheets.append({"file": name, "times": [round(i / fps + a.ref_from, 3) for i in chunk]})
    report = {
        "fps": round(fps, 3), "size": [w, h], "refFrom": a.ref_from, "refTo": round(ref_to, 3), "offset": offset, "offsetS": round(offset / fps, 3), "align": method,
        "pixelThreshold": a.pixel_threshold, "frames": len(R), "compared": len(compared), "warnings": warnings,
        "meanMismatch": round(mean, 4), "maxMismatch": worst[0][1] if worst else 0, "worst": [{"t": round(i / fps + a.ref_from, 3), "mismatch": m} for i, m in worst],
        "atRest": round(sum(m for i, m in compared if ra[i] < 0.01) / max(1, sum(1 for i, _ in compared if ra[i] < 0.01)), 4),
        "motion": {"reference": rw, "render": cw, "timingError": terr},
        "cuts": {"pairs": pairs, "extra": extra},
        "activity": {"reference": [round(v, 4) for v in ra], "render": [round(v, 4) for v in ca[max(0, offset):max(0, offset) + len(R)]]},
        "perFrame": per, "sheets": sheets,
    }
    json.dump(report, open(os.path.join(a.out, "report.json"), "w"))


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("filmstrip")
    f.add_argument("--video", required=True); f.add_argument("--from", dest="frm", type=float, default=0); f.add_argument("--to", type=float, required=True)
    f.add_argument("--fps", type=float, default=4); f.add_argument("--cols", type=int, default=4); f.add_argument("--rows", type=int, default=3)
    f.add_argument("--tile", type=int, default=240); f.add_argument("--label", default="footage"); f.add_argument("--out", required=True)
    c = sub.add_parser("compare")
    c.add_argument("--ref", required=True); c.add_argument("--clone", required=True)
    c.add_argument("--ref-from", type=float, default=0); c.add_argument("--ref-to", type=float, required=True); c.add_argument("--clone-from", type=float, default=0)
    c.add_argument("--fps", type=float, default=25); c.add_argument("--short", type=int, default=128)
    c.add_argument("--pixel-threshold", type=float, default=0.15); c.add_argument("--max-shift", type=int, default=15); c.add_argument("--offset", type=int, default=None)
    c.add_argument("--ref-cuts", type=lambda v: [float(x) for x in v.split(",") if x], default=None)
    c.add_argument("--out", required=True)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    (filmstrip if a.cmd == "filmstrip" else compare)(a)


if __name__ == "__main__":
    main()
