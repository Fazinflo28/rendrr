"""The camera of every scene of a reference, frame by frame, and the motion blur of a render against it (Rendrr's own).

Usage:
  motion_measure.py camera --video <file|url> [--cuts <json list of seconds>] [--from A --to B] --out <camera.json>
      Each scene's camera as one sample per frame of the video: [scale, cx, cy], the world point at the centre of the
      frame, in the pixels of the scene's settled frame (the "anchor": the frame the camera rests on longest). A graphic
      that draws its scene at the anchor's layout and places it with frame = s * (world - c) + centre moves exactly
      as the reference's camera did. Pairwise ECC on edge maps, chained and re-locked on a key frame (no drift),
      smoothed with a 5-frame Savitzky-Golay, the frames it could not lock filled in between.
  The blur is measured against a render (frame_match.py score: the blur gap), never from the reference alone: a frame
  that draws in, fades or zooms looks "softer" by itself, and only the same frame drawn sharp says how blurred it is.

Why: a recreated motion graphic moves like its reference only when (1) the camera moves the whole world, background
and every element, along the reference's own path frame by frame, and (2) motion blur is where the reference has it,
as much as it has, and nowhere else (a guessed "realistic" shutter blur smears what the reference keeps sharp).
"""
import argparse, json, subprocess, sys
import numpy as np
import cv2

from frame_match import probe, reader, signatures

HALF = 2                 # tracking works at half size
LOCK_CC = 0.90           # a direct lock on the key frame this good replaces the chained estimate
KEEP_CC = 0.55           # below this a pair is not trusted (filled in afterwards)
SG5 = np.array([-3, 12, 17, 12, -3], np.float64) / 35.0   # Savitzky-Golay, window 5, order 2
MIN_SCENE_S = 0.4
MOVE_SCALE, MOVE_PX = 0.008, 3.0   # a scene whose camera moves less than this (scale share, px) has no track


def edges(g):
    """The edge map the tracker aligns: gradient magnitude, softened (works on UI, drawings and footage alike)."""
    g = g.astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    return cv2.GaussianBlur(cv2.magnitude(gx, gy), (0, 0), 1.5)


def ecc(a, b, init):
    """The affine warp taking a's coordinates to b's, from init; (warp, correlation) or (None, 0)."""
    w = init.astype(np.float32).copy()
    try:
        cc, w = cv2.findTransformECC(a, b, w, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 80, 1e-5), None, 5)
        return w, float(cc)
    except cv2.error:
        return None, 0.0


def to3(w):
    return np.vstack([w, [0, 0, 1]]).astype(np.float64)


def sim(M):
    """Scale and translation of an affine (the part a camera makes)."""
    s = float(np.sqrt(abs(np.linalg.det(M[:2, :2]))))
    return s, float(M[0, 2]), float(M[1, 2])


def scene_spans(video, info, cuts, frm, to):
    pts = [frm] + [c for c in cuts if frm < c < to] + [to]
    return [(a, b) for a, b in zip(pts, pts[1:]) if b - a >= MIN_SCENE_S]


def track_scene(video, info, a, b):
    """Every frame's similarity (s, tx, ty) mapping the scene's first frame (full-size pixels) into it; and trust."""
    W, H, fps = info["w"], info["h"], info["fps"]
    w, h = max(16, W // HALF // 2 * 2), max(16, H // HALF // 2 * 2)
    # half a frame early, so the first frame read is the one shown at a (ffmpeg's seek lands a frame early otherwise)
    frames = list(reader(video, max(0.0, a - 0.5 / fps), b - a, f"fps={fps},scale={w}:{h}:flags=area", w, h))
    if len(frames) < 3:
        return None
    E = [edges(f) for f in frames]
    n = len(E)
    M = [np.eye(3)]                      # frame i = M[i] @ first
    ok = [True]
    breaks = []                          # frames where the picture is no longer the same world (a transition)
    key, keyM = 0, np.eye(3)
    vel = np.eye(3)
    for i in range(1, n):
        if i % 30 == 0:
            print(f"PROGRESS {a + i / fps:.1f}", flush=True)     # alive (the worker stops a silent script)
        guess = vel @ M[-1]
        pair, cc = ecc(E[i - 1], E[i], (vel)[:2])          # previous -> this
        chained = to3(pair) @ M[-1] if pair is not None and cc >= KEEP_CC else guess
        trusted = pair is not None and cc >= KEEP_CC
        if not trusted:
            breaks.append(i)
        # re-lock on the key frame: start from the chained estimate (key -> this)
        rel = chained @ np.linalg.inv(keyM)
        direct, dcc = ecc(E[key], E[i], rel[:2])
        if direct is not None and dcc >= LOCK_CC:
            cur, trusted = to3(direct) @ keyM, True
        else:
            cur = chained
            if direct is None or dcc < KEEP_CC:          # the key no longer overlaps: the previous frame is the new key
                key, keyM = i - 1, M[-1]
        vel = cur @ np.linalg.inv(M[-1])
        M.append(cur)
        ok.append(trusted)
    out = []
    for m in M:
        s, tx, ty = sim(m)
        out.append([s, tx * HALF, ty * HALF])           # translations back in full-size pixels
    return np.array(out), np.array(ok), (W, H, fps), breaks


def smooth(v, ok):
    """Fill the frames not trusted (linear between trusted ones, in log scale) and smooth with SG(5,2)."""
    x = np.arange(len(v))
    v = v.copy()
    v[:, 0] = np.log(np.maximum(1e-4, v[:, 0]))
    if ok.sum() >= 2:
        for k in range(3):
            v[~ok, k] = np.interp(x[~ok], x[ok], v[ok, k])
    if len(v) >= 5:
        p = np.pad(v, ((2, 2), (0, 0)), mode="edge")
        v = np.stack([np.convolve(p[:, k], SG5[::-1], mode="valid") for k in range(3)], 1)
    v[:, 0] = np.exp(v[:, 0])
    return v


def settled(cam):
    """The frame the camera rests on longest (lowest change of view around it), preferring the later of ties."""
    d = np.zeros(len(cam))
    d[1:] = np.abs(np.diff(np.log(cam[:, 0]))) * 400 + np.hypot(np.diff(cam[:, 1]), np.diff(cam[:, 2]))
    k = np.convolve(d, np.ones(7) / 7, mode="same")
    return int(len(k) - 1 - np.argmin(k[::-1]))


def camera(video, cuts=None, frm=0.0, to=0.0):
    info = probe(video)
    to = to or info["seconds"]
    if cuts is None:
        cuts = [c["t"] for c in cuts_in_video(video, frm, to)]
    scenes = []
    for a, b in scene_spans(video, info, cuts, frm, to):
        r = track_scene(video, info, a, b)
        if r is None:
            continue
        raw, ok, (W, H, fps), breaks = r
        # a run of frames the tracker could not follow is a hand-over to another view: each side is its own part
        edges_ = [0] + [k for k in breaks if 0 < k < len(raw)] + [len(raw)]
        for p0, p1 in zip(edges_, edges_[1:]):
            if (p1 - p0) / fps < MIN_SCENE_S:
                continue
            seg = scene_part(raw[p0:p1], ok[p0:p1], W, H, fps, a + p0 / fps, a + p1 / fps)
            scenes.append(seg)
    return {"size": [info["w"], info["h"]], "fps": round(info["fps"], 3), "scenes": scenes}


def scene_part(raw, ok, W, H, fps, a, b):
    """One part's camera in its own world (the part's settled frame), or None when nothing moves in it."""
    rel = np.linalg.inv(np.array([[raw[0][0], 0, raw[0][1]], [0, raw[0][0], raw[0][2]], [0, 0, 1]]))
    loc = []
    for s_, tx, ty in raw:           # relative to the part's first frame
        m = np.array([[s_, 0, tx], [0, s_, ty], [0, 0, 1]]) @ rel
        loc.append([m[0, 0], m[0, 2], m[1, 2]])
    sm = smooth(np.array(loc), ok.copy())
    an = settled(np.stack([sm[:, 0], (W / 2 - sm[:, 1]) / sm[:, 0], (H / 2 - sm[:, 2]) / sm[:, 0]], 1))
    sa, txa, tya = sm[an]
    v = []
    for s_, tx, ty in sm:
        s2 = s_ / sa
        t2x, t2y = tx - s2 * txa, ty - s2 * tya
        v.append([round(s2, 4), round((W / 2 - t2x) / s2, 1), round((H / 2 - t2y) / s2, 1)])
    V = np.array(v)
    moves = (np.max(np.abs(np.log(V[:, 0]))) > MOVE_SCALE) or (np.max(np.hypot(V[:, 1] - W / 2, V[:, 2] - H / 2) * V[:, 0]) > MOVE_PX)
    return {"from": round(a, 3), "to": round(b, 3), "fps": round(fps, 3), "anchor": round(a + an / fps, 3),
            "trusted": round(float(ok.mean()), 2), "moves": bool(moves), "v": v if moves else []}


def cuts_in_video(video, frm, to):
    """The new shots' cuts (frame_match's finder; its flashes and whips are not cuts)."""
    from frame_match import classified_cuts, frame_time
    fps = probe(video)["fps"]
    found, _ = classified_cuts(signatures(video, frm, max(0.04, to - frm)))
    return [{"t": round(frm + frame_time(c["frame"], fps), 3)} for c in found if not c.get("kind")]


# ---------------------------------------------------------------------------------------------
# Motion blur against a render (frame_match.py score uses these): the reference frame and the render's same frame,
# the sharper one blurred along each axis until its edges are as soft as the other's
# ---------------------------------------------------------------------------------------------
SOFTER = 0.75               # one frame this much less sharp than the other along an axis is blurred that way


def sharpness(g, mask=None):
    """The edge peak along x and y (99.5th percentile of the gradient): what blur along that axis lowers."""
    g = g.astype(np.float32)
    ax = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0)), np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1))
    if mask is not None:
        return tuple(float(np.percentile(a[mask], 99.5)) if mask.any() else 0.0 for a in ax)
    return tuple(float(np.percentile(a, 99.5)) for a in ax)


def blur1(g, ax, s):
    return g if s < 0.3 else cv2.GaussianBlur(g, (0, 0), sigmaX=s if ax == 0 else 0.01, sigmaY=s if ax == 1 else 0.01)


def sigma_to(sharp_img, target, ax, mask, hi=24.0):
    """The blur along ax that brings sharp_img's edge peak down to target (binary search)."""
    lo = 0.0
    for _ in range(9):
        m = (lo + hi) / 2
        if sharpness(blur1(sharp_img, ax, m), mask)[ax] > target:
            lo = m
        else:
            hi = m
    return (lo + hi) / 2


def blur_spans(v, frm, fps, min_sigma=0.6):
    """The runs of blurred frames: from, to, the strongest sigma across and down, and which way it smears."""
    spans, cur = [], None
    for i, (sx, sy) in enumerate(v + [[0, 0]]):
        on = max(sx, sy) >= min_sigma
        if on and cur is None:
            cur = {"start": i, "x": sx, "y": sy}
        elif on:
            cur["x"], cur["y"] = max(cur["x"], sx), max(cur["y"], sy)
        elif cur is not None:
            way = "across" if cur["x"] > 1.6 * cur["y"] else "down" if cur["y"] > 1.6 * cur["x"] else "both ways"
            spans.append({"from": round(frm + cur["start"] / fps, 3), "to": round(frm + i / fps, 3), "x": cur["x"], "y": cur["y"], "way": way})
            cur = None
    return spans


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("camera",):
        c = sub.add_parser(name)
        c.add_argument("--video", required=True); c.add_argument("--cuts"); c.add_argument("--from", dest="frm", type=float, default=0)
        c.add_argument("--to", type=float, default=0); c.add_argument("--out", required=True)
    a = p.parse_args()
    cuts = json.loads(a.cuts) if a.cuts else None
    res = camera(a.video, cuts, a.frm, a.to)
    json.dump(res, open(a.out, "w"))


if __name__ == "__main__":
    main()


def blur_gap(A, B, k):
    """[sx, sy] in the reference's pixels: positive, the reference (A) is that much more blurred than the render (B)
    along x / y (add that blur); negative, the render is more blurred (take it away). k: the compared size's scale."""
    A, B = A.astype(np.float32), B.astype(np.float32)
    qa, qb = sharpness(A), sharpness(B)
    out = []
    for ax in (0, 1):
        if qa[ax] < SOFTER * qb[ax]:
            out.append(round(sigma_to(B, qa[ax], ax, None) / k, 1))
        elif qb[ax] < SOFTER * qa[ax]:
            out.append(-round(sigma_to(A, qb[ax], ax, None) / k, 1))
        else:
            out.append(0.0)
    return out
