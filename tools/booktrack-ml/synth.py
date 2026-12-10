#!/usr/bin/env python3
"""Synthetic open-book keypoint dataset (YOLO-pose format) for the BookTrack backup detector.

Each image shows ONE open book (two pages + spine) in a random pose on/above a cluttered,
procedurally generated table, sometimes held by fake hands. Labels = 1 class ("book") + 6 keypoints:

    0 TL  outer top-left page corner      3 BL  outer bottom-left page corner
    1 TR  outer top-right page corner     4 ST  spine top end    (where the gutter meets the top edge)
    2 BR  outer bottom-right page corner  5 SB  spine bottom end (where the gutter meets the bottom edge)

"Left/right/top/bottom" are in the BOOK's frame (they rotate with the book), so a book seen
upside-down has TL at the bottom-right of the image. Horizontal flip swaps TL<->TR, BL<->BR
(flip_idx = [1, 0, 3, 2, 4, 5]).

Content: procedural greeked/Hershey-font text pages, chapter pages, figure pages built from the
repo's own storyboard/art/*.webp (+ procedural plasma art), full-spread plates, page-stack edges,
hard/soft cover borders, spine/gutter shadow, curl (edge sag / corner lift / gutter compression),
random 3D pose -> perspective homography, drop shadows, hands/sleeves occluders, clutter and
distractors (documents, closed books, phones, cups, pens), blur, noise, exposure, JPEG.
No downloads and nothing copyrighted: only generated pixels + the project's own art.

Usage:
    python synth.py --out ./data --n 20000 --size 256 --workers 8
    python synth.py --out ./smoke --n 50 --size 256 --workers 1       # smoke test

Output: <out>/images/{train,val}/*.jpg, <out>/labels/{train,val}/*.txt, <out>/data.yaml,
        <out>/preview.png (grid with keypoints drawn), <out>/stats.json
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)

SS = 2  # internal supersampling; final image = size x size
KP_NAMES = ["TL", "TR", "BR", "BL", "SPINE_TOP", "SPINE_BOTTOM"]
FLIP_IDX = [1, 0, 3, 2, 4, 5]
KP_COLORS = [(0, 0, 255), (0, 165, 255), (0, 255, 0), (255, 255, 0), (255, 0, 255), (255, 0, 0)]
# art held out of the TRAIN split so val measures generalisation to unseen page art
HOLDOUT_ART = {"nest", "reflection"}

# ----------------------------------------------------------------------------- helpers


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def fnoise(rng, h, w, base=3, octaves=4, persist=0.55):
    """Fractal value noise in [0,1], float32 (h, w)."""
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        g = base * (2 ** o)
        gh, gw = g + 1, max(2, int(g * w / h) + 1)
        small = rng.random((gh, gw)).astype(np.float32)
        out += amp * cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)
        tot += amp
        amp *= persist
    out /= tot
    lo, hi = float(out.min()), float(out.max())
    return (out - lo) / (hi - lo + 1e-6)


def hsv_color(rng, h=(0, 179), s=(0, 255), v=(0, 255)):
    c = np.uint8([[[rng.integers(h[0], h[1] + 1), rng.integers(s[0], s[1] + 1), rng.integers(v[0], v[1] + 1)]]])
    return tuple(float(x) for x in cv2.cvtColor(c, cv2.COLOR_HSV2BGR)[0, 0])


def lerp_img(c1, c2, t):
    c1 = np.array(c1, np.float32)
    c2 = np.array(c2, np.float32)
    return c1[None, None] * (1 - t[..., None]) + c2[None, None] * t[..., None]


def unit(v):
    n = math.hypot(v[0], v[1])
    return (v[0] / n, v[1] / n) if n > 1e-9 else (1.0, 0.0)


def pool_get(pool, rng, factory, size, refresh):
    """Cheap diversity: keep a per-process pool of expensive assets; each call may replace one entry."""
    if len(pool) < size:
        pool.append(factory())
        return pool[-1]
    if rng.random() < refresh:
        pool[int(rng.integers(size))] = factory()
    return pool[int(rng.integers(size))]


_POOLS = {"pages": [], "tables": []}

# ----------------------------------------------------------------------------- art / pages

_WORD_SYL = ["ta", "ri", "mo", "ven", "al", "the", "or", "is", "ka", "lu", "en", "sha", "de", "ing", "po", "re", "und", "wi", "ber", "on"]
_FONTS = [cv2.FONT_HERSHEY_SIMPLEX, cv2.FONT_HERSHEY_DUPLEX, cv2.FONT_HERSHEY_COMPLEX, cv2.FONT_HERSHEY_TRIPLEX, cv2.FONT_HERSHEY_PLAIN]


def load_art(art_dir: Path, split: str):
    """Returns list of BGR uint8 images. Train excludes HOLDOUT_ART, val uses only HOLDOUT_ART (+ procedural)."""
    arts = []
    for p in sorted(art_dir.glob("*.webp")) if art_dir and art_dir.exists() else []:
        held = p.stem in HOLDOUT_ART
        if (split == "train" and held) or (split == "val" and not held):
            continue
        img = cv2.imread(str(p), cv2.IMREAD_COLOR)
        if img is None:  # old OpenCV without webp: fall back to PIL
            try:
                from PIL import Image
                img = cv2.cvtColor(np.array(Image.open(p).convert("RGB")), cv2.COLOR_RGB2BGR)
            except Exception:
                continue
        arts.append(img)
    return arts


def plasma_art(rng, w, h):
    """Procedural illustration: blended fractal gradients + a few shapes."""
    a, b, c = (hsv_color(rng, s=(60, 255), v=(80, 255)) for _ in range(3))
    t1 = fnoise(rng, h, w, 2, 4)
    t2 = fnoise(rng, h, w, 3, 3)
    img = lerp_img(a, b, t1) * 0.6 + lerp_img(b, c, t2) * 0.4
    for _ in range(rng.integers(2, 7)):
        col = hsv_color(rng, s=(40, 255), v=(40, 255))
        cx, cy = int(rng.integers(0, w)), int(rng.integers(0, h))
        if rng.random() < 0.5:
            cv2.circle(img, (cx, cy), int(rng.integers(h // 12 + 1, h // 3 + 2)), col, -1, cv2.LINE_AA)
        else:
            cv2.rectangle(img, (cx, cy), (cx + int(rng.integers(8, w // 2 + 9)), cy + int(rng.integers(8, h // 2 + 9))), col, -1, cv2.LINE_AA)
    return np.clip(img, 0, 255).astype(np.uint8)


def art_crop(rng, arts, w, h):
    if arts and rng.random() < 0.8:
        src = arts[int(rng.integers(len(arts)))]
        sh, sw = src.shape[:2]
        tgt = w / h
        cw = sw if sw / sh <= tgt else int(sh * tgt)
        ch = int(cw / tgt)
        z = rng.uniform(0.6, 1.0)
        cw, ch = max(8, int(cw * z)), max(8, int(ch * z))
        x0 = int(rng.integers(0, max(1, sw - cw + 1)))
        y0 = int(rng.integers(0, max(1, sh - ch + 1)))
        img = cv2.resize(src[y0:y0 + ch, x0:x0 + cw], (w, h), interpolation=cv2.INTER_AREA)
    else:
        img = plasma_art(rng, w, h)
    if rng.random() < 0.3:  # print styles
        g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        if rng.random() < 0.5:
            img = cv2.cvtColor(g, cv2.COLOR_GRAY2BGR)
        else:
            sep = np.array([0.6, 0.78, 1.0], np.float32)
            img = np.clip(g[..., None].astype(np.float32) * sep, 0, 255).astype(np.uint8)
    return img


def rand_word(rng):
    return "".join(rng.choice(_WORD_SYL) for _ in range(int(rng.integers(1, 4))))


def greek_block(img, rng, x0, y0, x1, y1, lh, ink, font_mode):
    """Fill a rectangle with lines of paragraph-like text (grey word blocks or Hershey-font words)."""
    y = float(y0)
    para_left, first = 0, False
    font = _FONTS[int(rng.integers(len(_FONTS)))]
    while y + lh <= y1:
        if para_left <= 0:
            para_left, first = int(rng.integers(3, 10)), True
        x = x0 + (lh * rng.uniform(1.0, 2.5) if first else 0.0)
        end = x1 if para_left > 1 else x0 + (x1 - x0) * rng.uniform(0.25, 0.9)
        first = False
        while x < end - 3:
            wlen = int(rng.integers(int(0.8 * lh), int(3.4 * lh)))
            wlen = int(min(wlen, end - x))
            col = tuple(float(clamp(c + rng.integers(-12, 13), 0, 255)) for c in ink)
            if font_mode and wlen > lh:
                fs = lh * 0.034
                cv2.putText(img, rand_word(rng), (int(x), int(y + lh * 0.75)), font, fs, col, 1, cv2.LINE_AA)
            else:
                cv2.rectangle(img, (int(x), int(y + lh * 0.28)), (int(x + wlen), int(y + lh * 0.68)), col, -1)
            x += wlen + lh * 0.4
        y += lh * 1.5
        para_left -= 1
        if para_left == 0:
            y += lh * 0.7


def make_page(rng, pw, ph, arts, paper, kind=None, side=0):
    """One book page, BGR uint8 (ph, pw, 3)."""
    n = fnoise(rng, ph, pw, 6, 3)
    page = (np.array(paper, np.float32)[None, None] * (0.95 + 0.07 * n[..., None])).copy()
    if rng.random() < 0.25:  # stains / yellowing
        st = fnoise(rng, ph, pw, 2, 2)
        page *= (1 - 0.10 * np.clip(st - 0.55, 0, 1) * 3)[..., None] * np.array([0.9, 0.95, 1.0], np.float32)
    page = np.clip(page, 0, 255).astype(np.uint8)
    kinds = ["text", "text", "text", "art", "art", "chapter", "columns", "blank", "fullart"]
    kind = kind or kinds[int(rng.integers(len(kinds)))]
    ink_v = int(rng.integers(15, 90))
    ink = (ink_v, ink_v, ink_v + int(rng.integers(0, 12)))
    lh = int(rng.integers(9, 15))
    mx = int(pw * rng.uniform(0.09, 0.15))
    mt = int(ph * rng.uniform(0.07, 0.12))
    mb = int(ph * rng.uniform(0.08, 0.14))
    fm = rng.random() < 0.4
    x0, x1, y0, y1 = mx, pw - mx, mt, ph - mb
    if kind == "text":
        greek_block(page, rng, x0, y0, x1, y1, lh, ink, fm)
    elif kind == "columns":
        gap = int(pw * 0.05)
        mid = (x0 + x1) // 2
        greek_block(page, rng, x0, y0, mid - gap // 2, y1, max(8, lh - 2), ink, fm)
        greek_block(page, rng, mid + gap // 2, y0, x1, y1, max(8, lh - 2), ink, fm)
    elif kind == "chapter":
        ty = int(ph * rng.uniform(0.12, 0.3))
        cv2.putText(page, rand_word(rng).upper(), (x0, ty), _FONTS[int(rng.integers(len(_FONTS) - 1))], rng.uniform(0.9, 1.6), ink, int(rng.integers(1, 3)), cv2.LINE_AA)
        cv2.line(page, (x0, ty + 10), (x0 + int((x1 - x0) * rng.uniform(0.3, 0.8)), ty + 10), ink, 1, cv2.LINE_AA)
        greek_block(page, rng, x0, ty + int(ph * 0.1), x1, y1, lh, ink, fm)
    elif kind == "art":
        aw = int((x1 - x0) * rng.uniform(0.7, 1.0))
        ah = int(aw * rng.uniform(0.55, 1.0))
        ah = min(ah, int((y1 - y0) * 0.7))
        ax = x0 + int(rng.integers(0, max(1, (x1 - x0) - aw + 1)))
        ay = y0 if rng.random() < 0.6 else y1 - ah
        a = art_crop(rng, arts, max(8, aw), max(8, ah))
        page[ay:ay + a.shape[0], ax:ax + a.shape[1]] = a
        if rng.random() < 0.5:
            cv2.rectangle(page, (ax, ay), (ax + a.shape[1], ay + a.shape[0]), ink, 1)
        ty0, ty1 = (ay + ah + 8, y1) if ay == y0 else (y0, ay - 8)
        if ty1 - ty0 > 2 * lh:
            greek_block(page, rng, x0, ty0, x1, ty1, lh, ink, fm)
    elif kind == "fullart":
        page[:] = art_crop(rng, arts, pw, ph)
    # running header + page number
    if kind in ("text", "columns", "chapter", "art") and rng.random() < 0.8:
        pn_x = x0 if side == 0 else x1 - 20
        cv2.putText(page, str(int(rng.integers(1, 400))), (pn_x, ph - mb // 3), cv2.FONT_HERSHEY_SIMPLEX, 0.35, ink, 1, cv2.LINE_AA)
        if rng.random() < 0.5:
            cv2.rectangle(page, (x0 + int(pw * 0.2), mt // 3), (x1 - int(pw * 0.2), mt // 3 + 4), ink, -1)
    return cv2.GaussianBlur(page, (0, 0), rng.uniform(0.3, 0.8))


# ----------------------------------------------------------------------------- the book


def make_book(rng, arts, pw):
    """Returns (canvas BGR uint8, alpha uint8, keypoints (6,2) in canvas px)."""
    ratio = clamp(rng.normal(1.33, 0.12), 1.15, 1.6)
    ph = int(pw * ratio)
    paper = hsv_color(rng, h=(10, 30), s=(0, 70), v=(170, 250)) if rng.random() < 0.85 else hsv_color(rng, s=(0, 40), v=(200, 255))
    full_spread = rng.random() < 0.12
    if full_spread:
        spread = art_crop(rng, arts, 2 * pw, ph)
        spread = cv2.addWeighted(spread, 0.9, np.full_like(spread, np.array(paper, np.uint8)), 0.1, 0)
    else:
        def _pg(side):
            return pool_get(_POOLS["pages"], rng, lambda: make_page(rng, 300, int(300 * rng.uniform(1.15, 1.6)), arts, paper, side=int(rng.integers(2))), 64, 0.5)
        left = cv2.resize(_pg(0), (pw, ph), interpolation=cv2.INTER_AREA)
        right = cv2.resize(_pg(1), (pw, ph), interpolation=cv2.INTER_AREA)
        gain = np.clip(left.reshape(-1, 3).mean(0) / (right.reshape(-1, 3).mean(0) + 1e-3), 0.88, 1.12)
        right = np.clip(right.astype(np.float32) * gain, 0, 255).astype(np.uint8)
        spread = np.concatenate([left, right], axis=1)
    # page-stack edge lines near the outer vertical edges (page thickness)
    for k in range(int(rng.integers(0, 5))):
        f = rng.uniform(0.8, 1.0) if rng.random() < 0.6 else rng.uniform(0.6, 0.8)
        spread[:, k + 1] = (spread[:, k + 1] * f).astype(np.uint8)
        spread[:, 2 * pw - 2 - k] = (spread[:, 2 * pw - 2 - k] * f).astype(np.uint8)
    # cover border
    hard = rng.random() < 0.55
    m = int(rng.integers(5, 16)) if hard else int(rng.integers(0, 3))
    cover = hsv_color(rng, s=(30, 255), v=(30, 230)) if hard else paper
    src = np.empty((ph + 2 * m, 2 * pw + 2 * m, 3), np.uint8)
    cn = fnoise(rng, src.shape[0], src.shape[1], 8, 3)
    src[:] = np.clip(np.array(cover, np.float32)[None, None] * (0.9 + 0.2 * cn[..., None]), 0, 255).astype(np.uint8)
    src[m:m + ph, m:m + 2 * pw] = spread
    if hard:
        cv2.rectangle(src, (0, 0), (src.shape[1] - 1, src.shape[0] - 1), tuple(float(c) * 0.6 for c in cover), 1)
    sw, sh = src.shape[1], src.shape[0]
    alpha_src = np.full((sh, sw), 255, np.uint8)

    # --- warp parameters (curl / fold) --- u in [-1,1] across the spread; a=|u|
    X, Y = 18, int(0.14 * ph) + 2
    wc, hc = 2 * pw + 2 * (m + X), ph + 2 * (m + Y)
    cx = wc / 2.0
    p_side = {-1: rng.uniform(1.0, 1.28), 1: rng.uniform(1.0, 1.28)}
    mixv = rng.uniform(0.0, 1.0)  # V-shaped (cusp at the spine) vs smooth bowl
    sag_t = rng.normal(0, 0.03) * ph
    sag_b = sag_t * rng.uniform(-0.4, 1.2) + rng.normal(0, 0.02) * ph
    side_mul = {-1: rng.uniform(0.5, 1.5), 1: rng.uniform(0.5, 1.5)}
    lift = {s: rng.normal(0, 0.025) * ph for s in (-1, 1)}
    tilt = rng.normal(0, 0.025) * ph
    y_top0 = Y + m
    xs_plane = np.arange(wc, dtype=np.float32)
    u = (xs_plane - cx) / pw
    a = np.abs(u)
    sgn = np.sign(u)
    sgn[sgn == 0] = 1

    def curves(uu):
        aa = np.abs(uu)
        ss = np.where(uu < 0, -1, 1)
        sm = np.where(ss < 0, side_mul[-1], side_mul[1])
        lf = np.where(ss < 0, lift[-1], lift[1])
        f = mixv * aa + (1 - mixv) * aa ** 2
        yt = y_top0 + sag_t * f * sm + lf * aa ** 4 + tilt * uu
        yb = y_top0 + ph + sag_b * f * sm - 0.8 * lf * aa ** 4 + tilt * uu
        return yt, yb

    yt, yb = curves(u)
    pexp = np.where(u < 0, 1.0 / p_side[-1], 1.0 / p_side[1])
    s = a ** pexp
    xs = ((sgn * s + 1.0) * pw + m).astype(np.float32)  # source x (px)
    gy = np.arange(hc, dtype=np.float32)[:, None]
    ys = ((gy - yt[None]) / (yb - yt)[None] * ph + m).astype(np.float32)
    map_x = np.broadcast_to(xs[None], (hc, wc)).copy()
    canvas = cv2.remap(src, map_x, ys, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    alpha = cv2.remap(alpha_src, map_x, ys, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

    # --- shading ---
    gd, gw = rng.uniform(0.12, 0.55), rng.uniform(0.07, 0.22)
    shade = 1.0 - gd * np.exp(-(a / gw) ** 1.6)
    shade = shade * np.where(u < 0, rng.uniform(0.9, 1.08), rng.uniform(0.9, 1.08))
    shade = shade * (1 + rng.uniform(-0.08, 0.08) * u)
    shade2 = shade[None, :] * (0.93 + 0.12 * fnoise(rng, hc, wc, 2, 3))
    # curved-page highlight band
    if rng.random() < 0.5:
        c0, w0 = rng.uniform(0.15, 0.8) * rng.choice([-1, 1]), rng.uniform(0.1, 0.3)
        shade2 = shade2 * (1 + 0.1 * np.exp(-((u - c0) / w0) ** 2))[None, :]
    canvas = np.clip(canvas.astype(np.float32) * shade2[..., None], 0, 255).astype(np.uint8)

    ytl, ytr = float(curves(np.array([-1.0], np.float32))[0][0]), float(curves(np.array([1.0], np.float32))[0][0])
    ybl, ybr = float(curves(np.array([-1.0], np.float32))[1][0]), float(curves(np.array([1.0], np.float32))[1][0])
    yt0, yb0 = float(curves(np.array([0.0], np.float32))[0][0]), float(curves(np.array([0.0], np.float32))[1][0])
    kp = np.array([
        [cx - pw, ytl], [cx + pw, ytr], [cx + pw, ybr], [cx - pw, ybl],
        [cx, yt0], [cx, yb0],
    ], np.float32)
    return canvas, alpha, kp


# ----------------------------------------------------------------------------- projection


def random_pose(rng, canvas_wh, S):
    """Homography canvas->image (size S square) from a random 3D pose. Returns (H3x3, partial_flag)."""
    wc, hc = canvas_wh
    pitch = math.radians(clamp(abs(rng.normal(30, 22)), 0, 68))
    yaw = math.radians(rng.normal(0, 22) if rng.random() < 0.75 else rng.uniform(-55, 55))
    roll_mode = rng.random()
    if roll_mode < 0.55:
        roll = math.radians(rng.normal(0, 18))
    elif roll_mode < 0.85:
        roll = math.radians(rng.uniform(-90, 90))
    else:
        roll = math.radians(rng.uniform(-180, 180))
    ry = np.array([[math.cos(yaw), 0, math.sin(yaw)], [0, 1, 0], [-math.sin(yaw), 0, math.cos(yaw)]])
    rx = np.array([[1, 0, 0], [0, math.cos(pitch), -math.sin(pitch)], [0, math.sin(pitch), math.cos(pitch)]])
    rz = np.array([[math.cos(roll), -math.sin(roll), 0], [math.sin(roll), math.cos(roll), 0], [0, 0, 1]])
    R = rz @ rx @ ry
    diag = math.hypot(wc, hc)
    sc = 1.0 / diag
    D = rng.uniform(1.1, 4.0)  # camera distance in units of canvas diagonal (small = strong perspective)
    fov = math.radians(rng.uniform(55, 95))
    f = S / 2 / math.tan(fov / 2)
    corners = np.array([[0, 0], [wc, 0], [wc, hc], [0, hc]], np.float32)
    P = np.stack([(corners[:, 0] - wc / 2) * sc, (corners[:, 1] - hc / 2) * sc, np.zeros(4)], 1)
    Q = P @ R.T + np.array([0, 0, D])
    img = np.stack([f * Q[:, 0] / Q[:, 2], f * Q[:, 1] / Q[:, 2]], 1)
    lo, hi = img.min(0), img.max(0)
    bw, bh = hi - lo
    fr = rng.uniform(0.35, 0.95)
    k = fr * S / max(bw, bh, 1e-6)
    partial = rng.random() < 0.18
    nbw, nbh = bw * k, bh * k
    if partial:
        ccx, ccy = rng.uniform(0.05, 0.95) * S, rng.uniform(0.05, 0.95) * S
    else:
        pad = 0.02 * S
        ccx = rng.uniform(min(nbw / 2 + pad, S / 2), max(S - nbw / 2 - pad, S / 2))
        ccy = rng.uniform(min(nbh / 2 + pad, S / 2), max(S - nbh / 2 - pad, S / 2))
    c0 = (lo + hi) / 2
    dst = ((img - c0) * k + np.array([ccx, ccy])).astype(np.float32)
    H = cv2.getPerspectiveTransform(corners, dst)
    return H, partial


def project(H, pts):
    p = np.concatenate([pts, np.ones((len(pts), 1), np.float32)], 1) @ H.T
    return (p[:, :2] / p[:, 2:3]).astype(np.float32)


# ----------------------------------------------------------------------------- backgrounds


def make_table(rng, n):
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    kind = rng.choice(["wood", "marble", "cloth", "tiles", "carpet", "solid", "mat", "wood"])
    c1 = hsv_color(rng, s=(20, 220), v=(40, 230))
    c2 = hsv_color(rng, s=(20, 220), v=(40, 230))
    if kind == "wood":
        c1 = hsv_color(rng, h=(5, 22), s=(80, 200), v=(60, 200))
        c2 = tuple(min(255.0, c * rng.uniform(0.55, 0.85)) for c in c1)
        warp = fnoise(rng, n, n, 2, 3) * rng.uniform(20, 80)
        t = 0.5 + 0.5 * np.sin((yy + warp) * rng.uniform(0.05, 0.25))
        streak = cv2.resize(rng.random((n // 2, max(2, n // 40))).astype(np.float32), (n, n), interpolation=cv2.INTER_CUBIC)
        t = np.clip(0.55 * t + 0.45 * streak, 0, 1)
        img = lerp_img(c1, c2, t)
        if rng.random() < 0.6:  # planks
            pl = int(rng.integers(n // 8, n // 3))
            idx = (xx // pl).astype(np.int32)
            jit = rng.uniform(0.8, 1.15, size=int(n // pl + 2)).astype(np.float32)
            img *= jit[idx][..., None]
            img[(xx % pl) < 2] *= 0.45
    elif kind == "marble":
        t = 0.5 + 0.5 * np.sin((xx / n * rng.uniform(2, 8) + fnoise(rng, n, n, 2, 5) * rng.uniform(3, 9)) * math.pi)
        img = lerp_img(c1, c2, t)
    elif kind == "cloth":
        f = rng.uniform(0.5, 1.2)
        t = 0.5 + 0.25 * np.sin(xx * f) + 0.25 * np.sin(yy * f)
        t = t * 0.6 + 0.4 * fnoise(rng, n, n, 8, 3)
        img = lerp_img(c1, c2, np.clip(t, 0, 1))
    elif kind == "tiles":
        T = int(rng.integers(n // 10, n // 3))
        cells = rng.random((n // T + 2, n // T + 2)).astype(np.float32)
        t = cells[(yy // T).astype(int), (xx // T).astype(int)]
        img = lerp_img(c1, c2, t * 0.5 + 0.2 * fnoise(rng, n, n, 6, 2))
        img[((xx % T) < 2) | ((yy % T) < 2)] = np.array(hsv_color(rng, s=(0, 40), v=(30, 200)), np.float32)
    elif kind == "carpet":
        t = np.clip(rng.random((n, n)).astype(np.float32) * 0.5 + fnoise(rng, n, n, 3, 3) * 0.6, 0, 1)
        img = lerp_img(c1, c2, t)
    elif kind == "mat":  # dark desk mat / near-black or near-white surface
        base = hsv_color(rng, s=(0, 60), v=(10, 70) if rng.random() < 0.5 else (190, 250))
        img = np.array(base, np.float32)[None, None] * (0.93 + 0.1 * fnoise(rng, n, n, 6, 3)[..., None])
    else:
        g = (xx / n) * rng.uniform(-1, 1) + (yy / n) * rng.uniform(-1, 1)
        img = lerp_img(c1, c2, np.clip(0.5 + 0.5 * g, 0, 1)) * (0.95 + 0.1 * fnoise(rng, n, n, 5, 3)[..., None])
    return np.clip(img, 0, 255).astype(np.float32)


def soft_shadow(canvas, poly, off, strength, sigma):
    h, w = canvas.shape[:2]
    p = np.round(poly + np.array(off)).astype(np.int32)
    pad = int(3 * sigma) + 2
    x0, y0 = max(0, p[:, 0].min() - pad), max(0, p[:, 1].min() - pad)
    x1, y1 = min(w, p[:, 0].max() + pad), min(h, p[:, 1].max() + pad)
    if x1 <= x0 or y1 <= y0:
        return
    lay = np.zeros((y1 - y0, x1 - x0), np.float32)
    cv2.fillPoly(lay, [p - np.array([x0, y0], np.int32)], 1.0, cv2.LINE_AA)
    lay = cv2.GaussianBlur(lay, (0, 0), sigma)
    canvas[y0:y1, x0:x1] *= (1 - strength * lay)[..., None]


def rot_rect(cx, cy, w, h, ang):
    c, s = math.cos(ang), math.sin(ang)
    pts = np.array([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], np.float32)
    return pts @ np.array([[c, s], [-s, c]], np.float32) + np.array([cx, cy], np.float32)


def paste_quad(canvas, img, quad):
    h, w = img.shape[:2]
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    M = cv2.getPerspectiveTransform(src, quad.astype(np.float32))
    cv2.warpPerspective(img, M, (canvas.shape[1], canvas.shape[0]), dst=canvas, borderMode=cv2.BORDER_TRANSPARENT)


def add_clutter(rng, canvas, arts):
    n = canvas.shape[0]
    for _ in range(int(rng.choice([0, 1, 2, 3, 4, 5, 6, 8, 10]))):
        kind = rng.choice(["doc", "closedbook", "cup", "pen", "phone", "blob", "cable", "doc", "closedbook"])
        cx, cy = rng.uniform(0.05, 0.95) * n, rng.uniform(0.05, 0.95) * n
        ang = rng.uniform(0, math.pi)
        sz = n * rng.uniform(0.1, 0.35)
        if kind in ("doc", "closedbook"):
            w, h = sz * rng.uniform(0.7, 1.1), sz * rng.uniform(1.0, 1.5)
            quad = rot_rect(cx, cy, w, h, ang)
            soft_shadow(canvas, quad, (6, 8), 0.45, 5)
            if kind == "doc":
                pg = make_page(rng, 160, int(160 * h / w), arts, hsv_color(rng, s=(0, 40), v=(190, 255)))
            else:
                pg = np.empty((int(200 * h / w), 200, 3), np.uint8)
                pg[:] = np.array(hsv_color(rng, s=(40, 255), v=(30, 230)), np.uint8)
                cv2.rectangle(pg, (20, 25), (180, 25 + int(rng.integers(8, 40))), hsv_color(rng, s=(0, 80), v=(180, 255)), -1)
                if rng.random() < 0.5:
                    cv2.rectangle(pg, (0, 0), (14, pg.shape[0]), tuple(c * 0.55 for c in pg[0, 0].astype(float)), -1)
            paste_quad(canvas, pg.astype(canvas.dtype) if canvas.dtype != np.uint8 else pg, quad)
        elif kind == "cup":
            r = int(sz * 0.25)
            soft_shadow(canvas, np.array([[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]], np.float32), (10, 12), 0.4, 6)
            col = hsv_color(rng, s=(0, 255), v=(60, 255))
            cv2.circle(canvas, (int(cx), int(cy)), r, col, -1, cv2.LINE_AA)
            cv2.circle(canvas, (int(cx), int(cy)), int(r * 0.78), tuple(c * 0.6 for c in col), -1, cv2.LINE_AA)
        elif kind == "pen":
            L = sz * 0.9
            p0 = np.array([cx, cy]) + L / 2 * np.array([math.cos(ang), math.sin(ang)])
            p1 = np.array([cx, cy]) - L / 2 * np.array([math.cos(ang), math.sin(ang)])
            cv2.line(canvas, tuple(np.int32(p0 + 6)), tuple(np.int32(p1 + 6)), (20, 20, 20), 5, cv2.LINE_AA)
            cv2.line(canvas, tuple(np.int32(p0)), tuple(np.int32(p1)), hsv_color(rng, s=(0, 255), v=(40, 255)), 5, cv2.LINE_AA)
        elif kind == "phone":
            quad = rot_rect(cx, cy, sz * 0.4, sz * 0.8, ang)
            soft_shadow(canvas, quad, (5, 7), 0.5, 4)
            cv2.fillPoly(canvas, [np.int32(quad)], (25, 25, 25), cv2.LINE_AA)
            cv2.fillPoly(canvas, [np.int32(rot_rect(cx, cy, sz * 0.36, sz * 0.74, ang))], hsv_color(rng, s=(0, 255), v=(20, 200)), cv2.LINE_AA)
        elif kind == "blob":
            k = int(rng.integers(5, 9))
            th = np.sort(rng.uniform(0, 2 * math.pi, k))
            rr = sz * rng.uniform(0.2, 0.5, k)
            poly = np.stack([cx + rr * np.cos(th), cy + rr * np.sin(th)], 1).astype(np.float32)
            soft_shadow(canvas, poly, (6, 8), 0.35, 5)
            cv2.fillPoly(canvas, [np.int32(poly)], hsv_color(rng, s=(0, 255), v=(30, 255)), cv2.LINE_AA)
        else:  # cable
            pts = np.array([[cx + t * sz * 2 - sz, cy + math.sin(t * rng.uniform(3, 9)) * sz * 0.3] for t in np.linspace(0, 1, 16)], np.int32)
            cv2.polylines(canvas, [pts], False, hsv_color(rng, s=(0, 60), v=(10, 240)), 3, cv2.LINE_AA)


def make_background(rng, S, arts):
    n = int(S * 1.5)
    tbl = pool_get(_POOLS["tables"], rng, lambda: make_table(rng, n).astype(np.uint8), 40, 0.3).astype(np.float32)
    if rng.random() < 0.5:
        tbl = np.ascontiguousarray(tbl[:, ::-1])
    tbl *= rng.uniform(0.85, 1.15, 3).astype(np.float32)[None, None]
    add_clutter(rng, tbl, arts)
    # mild planar homography (table seen at an angle) + random 90 rotation
    k = int(rng.integers(0, 4))
    tbl = np.ascontiguousarray(np.rot90(tbl, k))
    zoom = rng.uniform(0.45, 0.9)
    src = np.float32([[0, 0], [n, 0], [n, n], [0, n]])
    c = n / 2.0
    half = c * zoom
    jit = lambda: rng.uniform(-0.12, 0.12) * n * zoom
    ox, oy = rng.uniform(-1, 1) * (c - half), rng.uniform(-1, 1) * (c - half)
    box = np.float32([[c - half + ox + jit(), c - half + oy + jit()], [c + half + ox + jit(), c - half + oy + jit()],
                      [c + half + ox + jit(), c + half + oy + jit()], [c - half + ox + jit(), c + half + oy + jit()]])
    dst = np.float32([[0, 0], [S, 0], [S, S], [0, S]])
    M = cv2.getPerspectiveTransform(box, dst)
    bg = cv2.warpPerspective(tbl, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    if rng.random() < 0.3:  # out-of-focus / held-in-air background
        bg = cv2.GaussianBlur(bg, (0, 0), rng.uniform(2, 8) * SS / 2)
    return bg


# ----------------------------------------------------------------------------- hands


def _capsule(layer, mask, p0, p1, th, col, outline):
    p0i, p1i = tuple(int(round(v)) for v in p0), tuple(int(round(v)) for v in p1)
    t = max(1, int(th))
    cv2.line(layer, p0i, p1i, outline, t + 3, cv2.LINE_AA)
    cv2.circle(layer, p1i, t // 2 + 2, outline, -1, cv2.LINE_AA)
    cv2.line(layer, p0i, p1i, col, t, cv2.LINE_AA)
    cv2.circle(layer, p1i, t // 2, col, -1, cv2.LINE_AA)
    cv2.line(mask, p0i, p1i, 255, t + 3, cv2.LINE_AA)
    cv2.circle(mask, p1i, t // 2 + 2, 255, -1, cv2.LINE_AA)


def draw_hand(rng, layer, mask, base, d, s):
    d = unit(d)
    nrm = (-d[1], d[0])
    side = rng.choice([-1, 1])
    skin = hsv_color(rng, h=(3, 20), s=(40, 160), v=(90, 250))
    outline = tuple(c * 0.6 for c in skin)
    sleeve = hsv_color(rng, s=(0, 255), v=(20, 230))
    b = np.array(base, np.float32)
    dv, nv = np.array(d, np.float32), np.array(nrm, np.float32)
    # sleeve + wrist
    cuff = b - dv * 0.9 * s
    far = b - dv * 3.5 * s
    poly = np.array([cuff + nv * 0.7 * s, cuff - nv * 0.7 * s, far - nv * 1.3 * s, far + nv * 1.3 * s], np.float32)
    cv2.fillPoly(layer, [np.int32(poly)], sleeve, cv2.LINE_AA)
    cv2.fillPoly(mask, [np.int32(poly)], 255, cv2.LINE_AA)
    _capsule(layer, mask, cuff, b, 0.9 * s, skin, outline)
    ang = math.degrees(math.atan2(d[1], d[0]))
    cv2.ellipse(layer, (int(b[0]), int(b[1])), (int(0.55 * s), int(0.62 * s)), ang, 0, 360, outline, -1, cv2.LINE_AA)
    cv2.ellipse(layer, (int(b[0]), int(b[1])), (int(0.5 * s), int(0.58 * s)), ang, 0, 360, skin, -1, cv2.LINE_AA)
    cv2.ellipse(mask, (int(b[0]), int(b[1])), (int(0.55 * s), int(0.62 * s)), ang, 0, 360, 255, -1, cv2.LINE_AA)
    lens = [0.8, 1.05, 1.1, 0.95]
    curl = rng.uniform(0.6, 1.0)
    for i in range(4):
        off = (i - 1.5) * 0.34 * s * side
        p0 = b + dv * 0.35 * s + nv * off
        sp = rng.uniform(-0.15, 0.15)
        dd = np.array([d[0] * math.cos(sp) - d[1] * math.sin(sp), d[0] * math.sin(sp) + d[1] * math.cos(sp)], np.float32)
        p1 = p0 + dd * s * lens[i] * rng.uniform(0.9, 1.15) * curl
        _capsule(layer, mask, p0, p1, 0.28 * s, tuple(c * rng.uniform(0.93, 1.05) for c in skin), outline)
        if rng.random() < 0.6:
            cv2.circle(layer, tuple(int(v) for v in p1), max(1, int(0.07 * s)), tuple(min(255.0, c * 1.15 + 15) for c in skin), -1, cv2.LINE_AA)
    pt0 = b + nv * 0.45 * s * side - dv * 0.1 * s
    pt1 = pt0 + (dv * 0.45 + nv * 0.65 * side) * s * rng.uniform(0.8, 1.1)
    _capsule(layer, mask, pt0, pt1, 0.32 * s, skin, outline)


def add_hands(rng, img, kp_img, S):
    """Draws 0-2 fake hands near the book. Returns (img, occlusion mask uint8)."""
    mask_all = np.zeros((S, S), np.uint8)
    nh = int(rng.choice([0, 0, 0, 1, 1, 2]))
    if nh == 0:
        return img, mask_all
    c4 = kp_img[:4]
    cen = c4.mean(0)
    for _ in range(nh):
        layer = img.copy()
        mask = np.zeros((S, S), np.uint8)
        s = S * rng.uniform(0.09, 0.17)
        if rng.random() < 0.4:
            e = c4[int(rng.integers(4))]
        else:
            i = int(rng.integers(4))
            t = rng.uniform(0.05, 0.95)
            e = c4[i] * (1 - t) + c4[(i + 1) % 4] * t
        d = unit(cen - e)
        a = rng.uniform(-0.6, 0.6)
        d = (d[0] * math.cos(a) - d[1] * math.sin(a), d[0] * math.sin(a) + d[1] * math.cos(a))
        shift = rng.uniform(-0.2, 0.6) * s
        base = e - np.array(d) * shift - np.array(d) * 0.3 * s
        draw_hand(rng, layer, mask, base, d, s)
        # shadow of hand on the book/table, then composite
        sh = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (0, 0), 6)
        sh = np.roll(sh, (int(0.08 * S), int(0.06 * S)), (0, 1))
        img = img * (1 - 0.35 * sh)[..., None]
        m = cv2.GaussianBlur(mask, (0, 0), 1.0).astype(np.float32)[..., None] / 255.0
        img = img * (1 - m) + layer.astype(np.float32) * m
        mask_all = np.maximum(mask_all, mask)
    return img, mask_all


# ----------------------------------------------------------------------------- photographic degradations


def motion_blur(img, rng):
    k = int(rng.integers(3, 10))
    ker = np.zeros((k, k), np.float32)
    ker[k // 2, :] = 1.0
    M = cv2.getRotationMatrix2D((k / 2 - 0.5, k / 2 - 0.5), rng.uniform(0, 180), 1.0)
    ker = cv2.warpAffine(ker, M, (k, k))
    ker /= ker.sum() + 1e-6
    return cv2.filter2D(img, -1, ker)


def degrade(rng, img):
    """img float32 BGR 0..255 at final res -> uint8."""
    S = img.shape[0]
    # lighting shadow polygons
    for _ in range(int(rng.choice([0, 0, 1, 2]))):
        k = int(rng.integers(3, 6))
        poly = rng.uniform(-0.2, 1.2, (k, 2)).astype(np.float32) * S
        lay = np.zeros((S, S), np.float32)
        cv2.fillPoly(lay, [np.int32(poly)], 1.0, cv2.LINE_AA)
        lay = cv2.GaussianBlur(lay, (0, 0), rng.uniform(3, 20))
        img = img * (1 - rng.uniform(0.1, 0.5) * lay)[..., None]
    # directional light gradient
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    ang = rng.uniform(0, 2 * math.pi)
    g = (xx - 0.5) * math.cos(ang) + (yy - 0.5) * math.sin(ang)
    img = img * (1 + rng.uniform(-0.3, 0.3) * g)[..., None]
    # specular glare blob
    if rng.random() < 0.12:
        cx, cy = rng.uniform(0, S, 2)
        r2 = ((xx * S - cx) ** 2 + (yy * S - cy) ** 2) / (rng.uniform(0.1, 0.35) * S) ** 2
        img = img + rng.uniform(40, 140) * np.exp(-r2)[..., None]
    # exposure / white balance / contrast
    gain = rng.uniform(0.55, 1.3)
    wb = rng.uniform(0.85, 1.15, 3)
    img = img * gain * wb[None, None]
    gamma = rng.uniform(0.7, 1.4)
    img = 255.0 * np.power(np.clip(img, 0, 255) / 255.0, gamma)
    mean = img.mean()
    img = (img - mean) * rng.uniform(0.7, 1.25) + mean
    if rng.random() < 0.5:  # vignette
        r = np.sqrt(((xx - 0.5) ** 2 + (yy - 0.5) ** 2))
        img = img * (1 - rng.uniform(0.1, 0.5) * r ** 2 * 2)[..., None]
    img = np.clip(img, 0, 255).astype(np.uint8)
    # blur
    if rng.random() < 0.5:
        img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.4, 1.4))
    if rng.random() < 0.25:
        img = motion_blur(img, rng)
    # sensor noise
    f = img.astype(np.float32)
    sig = rng.uniform(0, 9)
    if sig > 0.5:
        f = f + rng.normal(0, 1, f.shape).astype(np.float32) * sig * (0.4 + 0.6 * f / 255.0)
        if rng.random() < 0.4:
            f += rng.normal(0, 1, (S, S, 1)).astype(np.float32) * sig * 0.6
    return np.clip(f, 0, 255).astype(np.uint8)


# ----------------------------------------------------------------------------- one sample


def render_sample(rng, arts, S):
    """Returns (img uint8 SxS BGR, keypoints list [(x,y,v)*6] normalized or None for negatives, bbox or None, meta)."""
    SSZ = S * SS
    bg = make_background(rng, SSZ, arts)
    if rng.random() < 0.03:  # negative sample: clutter only
        return degrade(rng, cv2.resize(bg, (S, S), interpolation=cv2.INTER_AREA)), None, None, {"negative": True}

    pw = int(rng.integers(230, 330))
    canvas, alpha, kp = make_book(rng, arts, pw)
    H, partial = random_pose(rng, (canvas.shape[1], canvas.shape[0]), SSZ)
    warped = cv2.warpPerspective(canvas, H, (SSZ, SSZ), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    a = cv2.warpPerspective(alpha, H, (SSZ, SSZ), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    kp_img = project(H, kp)

    # contact shadow
    af = a.astype(np.float32) / 255.0
    sh = cv2.GaussianBlur(af, (0, 0), rng.uniform(3, 9) * SS / 2)
    off = (int(rng.integers(-12, 13) * SS / 2), int(rng.integers(4, 18) * SS / 2))
    sh = np.roll(sh, off, (0, 1))
    bgf = bg * (1 - rng.uniform(0.2, 0.55) * sh * (1 - af))[..., None]
    img = bgf * (1 - af[..., None]) + warped.astype(np.float32) * af[..., None]

    img, hand_mask = add_hands(rng, img, kp_img, SSZ)

    # keypoint visibility
    kps = []
    nv = 0
    for (x, y) in kp_img:
        inside = 0.0 <= x < SSZ and 0.0 <= y < SSZ
        if not inside:
            kps.append((0.0, 0.0, 0))
            continue
        occ = hand_mask[int(y), int(x)] > 128
        kps.append((x / SSZ, y / SSZ, 1 if occ else 2))
        nv += 1
    ys, xs = np.where(a > 40)
    if len(xs) == 0 or nv < 3:
        raise ValueError("book not visible enough")
    x0, x1 = max(0, xs.min()), min(SSZ - 1, xs.max())
    y0, y1 = max(0, ys.min()), min(SSZ - 1, ys.max())
    if (x1 - x0) * (y1 - y0) < 0.03 * SSZ * SSZ:
        raise ValueError("book too small")
    bbox = (x0 / SSZ, y0 / SSZ, x1 / SSZ, y1 / SSZ)
    out = cv2.resize(np.clip(img, 0, 255).astype(np.uint8), (S, S), interpolation=cv2.INTER_AREA)
    out = degrade(rng, out.astype(np.float32))
    return out, kps, bbox, {"partial": partial, "hands": int(hand_mask.any()), "nvis": nv}


def format_label(kps, bbox):
    x0, y0, x1, y1 = bbox
    parts = ["0", f"{(x0 + x1) / 2:.6f}", f"{(y0 + y1) / 2:.6f}", f"{x1 - x0:.6f}", f"{y1 - y0:.6f}"]
    for x, y, v in kps:
        parts += [f"{x:.6f}", f"{y:.6f}", str(v)]
    return " ".join(parts)


def draw_overlay(img, kps):
    S = img.shape[0]
    out = img.copy()
    if kps is None:
        return out
    pts = [(int(x * S), int(y * S), v) for x, y, v in kps]
    order = [0, 1, 2, 3, 0]
    for a_, b_ in zip(order[:-1], order[1:]):
        if pts[a_][2] and pts[b_][2]:
            cv2.line(out, pts[a_][:2], pts[b_][:2], (0, 255, 255), 1, cv2.LINE_AA)
    if pts[4][2] and pts[5][2]:
        cv2.line(out, pts[4][:2], pts[5][:2], (255, 0, 255), 1, cv2.LINE_AA)
    for i, (x, y, v) in enumerate(pts):
        if v:
            cv2.circle(out, (x, y), 3, KP_COLORS[i], -1 if v == 2 else 1, cv2.LINE_AA)
    return out


# ----------------------------------------------------------------------------- driver

_W = {}


def _init(art_dir, size):
    _W["size"] = size
    _W["art"] = {s: load_art(Path(art_dir), s) for s in ("train", "val")}


def _job(args):
    idx, split, seed, out_dir = args
    S = _W["size"]
    arts = _W["art"][split]
    for attempt in range(20):
        rng = np.random.default_rng([seed, idx, attempt])
        try:
            img, kps, bbox, meta = render_sample(rng, arts, S)
            break
        except ValueError:
            continue
    else:
        return None
    name = f"bk_{idx:06d}"
    q = int(rng.integers(60, 96))
    cv2.imwrite(str(Path(out_dir) / "images" / split / f"{name}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, q])
    lbl = "" if kps is None else format_label(kps, bbox) + "\n"
    (Path(out_dir) / "labels" / split / f"{name}.txt").write_text(lbl)
    if kps is not None:
        meta["bbox_w"] = bbox[2] - bbox[0]
        meta["bbox_h"] = bbox[3] - bbox[1]
        meta["occluded"] = sum(1 for k in kps if k[2] == 1)
        meta["oob"] = sum(1 for k in kps if k[2] == 0)
    meta.update(idx=idx, split=split, name=name)
    return meta


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="data")
    ap.add_argument("--n", type=int, default=20000)
    ap.add_argument("--size", type=int, default=256)
    ap.add_argument("--val-frac", type=float, default=0.08)
    ap.add_argument("--seed", type=int, default=1234)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    ap.add_argument("--art-dir", default=None, help="storyboard/art dir (default: <repo>/storyboard/art)")
    ap.add_argument("--preview", type=int, default=24, help="images in preview grid")
    a = ap.parse_args(argv)

    here = Path(__file__).resolve().parent
    art_dir = Path(a.art_dir) if a.art_dir else here.parent.parent / "storyboard" / "art"
    out = Path(a.out)
    for sp in ("train", "val"):
        (out / "images" / sp).mkdir(parents=True, exist_ok=True)
        (out / "labels" / sp).mkdir(parents=True, exist_ok=True)

    n_val = max(1, int(round(a.n * a.val_frac)))
    jobs = [(i, "val" if i < n_val else "train", a.seed, str(out)) for i in range(a.n)]
    t0 = time.time()
    metas = []
    if a.workers <= 1:
        _init(art_dir, a.size)
        for k, j in enumerate(jobs):
            metas.append(_job(j))
            if (k + 1) % 500 == 0:
                print(f"{k + 1}/{a.n}  {time.time() - t0:.0f}s", flush=True)
    else:
        with Pool(a.workers, initializer=_init, initargs=(str(art_dir), a.size)) as pool:
            for k, m in enumerate(pool.imap_unordered(_job, jobs, chunksize=16)):
                metas.append(m)
                if (k + 1) % 500 == 0:
                    print(f"{k + 1}/{a.n}  {time.time() - t0:.0f}s", flush=True)
    metas = [m for m in metas if m]
    metas.sort(key=lambda m: m["idx"])

    (out / "data.yaml").write_text(
        f"path: {out.resolve().as_posix()}\ntrain: images/train\nval: images/val\n"
        f"names:\n  0: book\nkpt_shape: [6, 3]\nflip_idx: {FLIP_IDX}\n"
    )

    # preview grid (val images first = unseen art), keypoints overlaid
    cells = []
    for m in metas[: a.preview]:
        img = cv2.imread(str(out / "images" / m["split"] / f"{m['name']}.jpg"))
        txt = (out / "labels" / m["split"] / f"{m['name']}.txt").read_text().split()
        kps = None
        if txt:
            v = list(map(float, txt[5:]))
            kps = [(v[i], v[i + 1], int(v[i + 2])) for i in range(0, 18, 3)]
        cells.append(draw_overlay(img, kps))
    if cells:
        cols = 6
        rows = (len(cells) + cols - 1) // cols
        S = cells[0].shape[0]
        grid = np.zeros((rows * S, cols * S, 3), np.uint8)
        for i, c in enumerate(cells):
            grid[(i // cols) * S:(i // cols + 1) * S, (i % cols) * S:(i % cols + 1) * S] = c
        cv2.imwrite(str(out / "preview.png"), grid)

    pos = [m for m in metas if not m.get("negative")]
    stats = {
        "images": len(metas),
        "train": sum(1 for m in metas if m["split"] == "train"),
        "val": sum(1 for m in metas if m["split"] == "val"),
        "negatives": len(metas) - len(pos),
        "partially_out_of_frame": sum(1 for m in pos if m.get("oob", 0) > 0),
        "with_hand_occluder": sum(1 for m in pos if m.get("hands")),
        "keypoints_occluded_total": int(sum(m.get("occluded", 0) for m in pos)),
        "mean_visible_keypoints": float(np.mean([m["nvis"] for m in pos])) if pos else 0,
        "bbox_w_mean": float(np.mean([m["bbox_w"] for m in pos])) if pos else 0,
        "bbox_h_mean": float(np.mean([m["bbox_h"] for m in pos])) if pos else 0,
        "bbox_w_min": float(np.min([m["bbox_w"] for m in pos])) if pos else 0,
        "size": a.size,
        "seconds": round(time.time() - t0, 1),
    }
    (out / "stats.json").write_text(json.dumps(stats, indent=2))
    print(json.dumps(stats, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
