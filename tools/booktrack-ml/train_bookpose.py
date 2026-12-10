#!/usr/bin/env python3
"""Track A: BookPoseNet - a SnapML-safe 6-keypoint open-book detector (PyTorch -> ONNX opset 11).

Reads the YOLO-pose dataset written by synth.py:

    <data>/images/{train,val}/*.jpg   <data>/labels/{train,val}/*.txt
    label line: 0 cx cy w h  x0 y0 v0 ... x5 y5 v5   (normalized; empty file = no book)
    keypoints:  0 TL  1 TR  2 BR  3 BL  4 SPINE_TOP  5 SPINE_BOTTOM   flip_idx = [1, 0, 3, 2, 4, 5]
    v: 0 = outside the frame, 1 = in frame but hand-occluded, 2 = visible

Model (input [1, 3, 256, 256] RGB in 0..1, NCHW, FP32):
    heatmaps [1, 6, 32, 32]  Gaussian keypoint heatmaps (stride 8), channel order as above
    presence [1, 7, 1, 1]    logits: [book present, kp0 in frame, ..., kp5 in frame] (strict 4D; Lens
                             reads it as 7 flat floats, identical in NCHW and NHWC since H = W = 1)

Every op is 4D and Spectacles / SnapML friendly: Conv (BatchNorm folded at export), Relu/Clip
(ReLU6), Add, Resize (bilinear, constant x2 scales), GlobalAveragePool, Concat. No Flatten, no 5D
tensors, no Gather / TopK / NMS / SiLU - enforced after export by ONNX_ALLOWED_OPS. Decoding (argmax + 3x3 sub-pixel refinement) happens in Lens script:
Assets/BookPages/Scripts/SnapMLBookDetector.ts (decodeBookPoseOutput) - mirrored by `decode_np` here.

Usage:
    python train_bookpose.py --data /content/data --epochs 35 --batch 128 --out runs/bookpose --export-onnx
    python train_bookpose.py --smoke --export-onnx        # tiny synth dataset, 1 epoch, CPU ok
"""
from __future__ import annotations

import argparse
import copy
import inspect
import json
import math
import os
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

KP_NAMES = ["TL", "TR", "BR", "BL", "SPINE_TOP", "SPINE_BOTTOM"]
FLIP_IDX = [1, 0, 3, 2, 4, 5]
NUM_KP = 6
INPUT_SIZE = 256
HM_SIZE = 32  # stride 8
HM_SIGMA = 1.0  # Gaussian sigma in heatmap cells
LENS_SCALE = 1.0 / 255.0

# ----------------------------------------------------------------------------- model (4D-only ops)


class ConvBNAct(nn.Module):
    """Conv2d + BatchNorm2d (+ ReLU6). BatchNorm is folded into the conv before ONNX export."""

    def __init__(self, cin, cout, k=3, s=1, groups=1, act=True):
        super().__init__()
        self.conv = nn.Conv2d(cin, cout, k, s, k // 2, groups=groups, bias=False)
        self.bn = nn.BatchNorm2d(cout)
        self.act = nn.ReLU6(inplace=True) if act else nn.Identity()

    def forward(self, x):
        return self.act(self.bn(self.conv(x)))


class InvertedResidual(nn.Module):
    """MobileNetV2 block: 1x1 expand -> 3x3 depthwise -> 1x1 linear project (+ residual Add)."""

    def __init__(self, cin, cout, stride=1, expand=4):
        super().__init__()
        mid = cin * expand
        layers = []
        if expand != 1:
            layers.append(ConvBNAct(cin, mid, 1))
        layers += [ConvBNAct(mid, mid, 3, stride, groups=mid), ConvBNAct(mid, cout, 1, act=False)]
        self.block = nn.Sequential(*layers)
        self.res = stride == 1 and cin == cout

    def forward(self, x):
        y = self.block(x)
        return x + y if self.res else y


class DWSep(nn.Module):
    """Depthwise-separable 3x3 conv (depthwise + pointwise), both with ReLU6."""

    def __init__(self, cin, cout):
        super().__init__()
        self.dw = ConvBNAct(cin, cin, 3, groups=cin)
        self.pw = ConvBNAct(cin, cout, 1)

    def forward(self, x):
        return self.pw(self.dw(x))


class BookPoseNet(nn.Module):
    """MobileNetV2-style encoder (stride 32) + FPN decoder to stride 8 + global presence head."""

    def __init__(self, width=64):
        super().__init__()
        self.stem = nn.Sequential(ConvBNAct(3, 16, 3, 2), InvertedResidual(16, 16, 1, 1))  # 128
        self.s4 = nn.Sequential(InvertedResidual(16, 24, 2), InvertedResidual(24, 24))  # 64
        self.s8 = nn.Sequential(InvertedResidual(24, 32, 2), InvertedResidual(32, 32), InvertedResidual(32, 32))  # 32
        self.s16 = nn.Sequential(InvertedResidual(32, 64, 2), InvertedResidual(64, 64), InvertedResidual(64, 64))  # 16
        self.s32 = nn.Sequential(InvertedResidual(64, 96, 2), InvertedResidual(96, 96), InvertedResidual(96, 96),
                                 DWSep(96, 96))  # 8
        self.lat32 = ConvBNAct(96, width, 1)
        self.lat16 = ConvBNAct(64, width, 1)
        self.lat8 = ConvBNAct(32, width, 1)
        self.up = nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False)
        self.smooth16 = DWSep(width, width)
        self.smooth8 = nn.Sequential(DWSep(width, width), DWSep(width, width))
        self.hm_out = nn.Conv2d(width, NUM_KP, 1)
        self.pool = nn.AdaptiveAvgPool2d(1)
        self.pres_fc1 = nn.Conv2d(96 + width, 64, 1)
        self.pres_act = nn.ReLU(inplace=True)
        self.pres_fc2 = nn.Conv2d(64, 1 + NUM_KP, 1)
        nn.init.constant_(self.hm_out.bias, 0.0)

    def forward(self, x):
        x = self.stem(x)
        x = self.s4(x)
        c8 = self.s8(x)
        c16 = self.s16(c8)
        c32 = self.s32(c16)
        p32 = self.lat32(c32)
        p16 = self.smooth16(self.lat16(c16) + self.up(p32))
        p8 = self.smooth8(self.lat8(c8) + self.up(p16))
        heatmaps = self.hm_out(p8)
        g = torch.cat([self.pool(c32), self.pool(p8)], 1)  # 4D Concat on channels
        presence = self.pres_fc2(self.pres_act(self.pres_fc1(g)))  # [B, 7, 1, 1]: strict 4D, no Flatten
        return heatmaps, presence


@torch.no_grad()
def fold_bn(model: nn.Module) -> nn.Module:
    """Folds every ConvBNAct's BatchNorm into its conv (eval semantics). Returns the model."""
    for m in model.modules():
        if isinstance(m, ConvBNAct) and isinstance(m.bn, nn.BatchNorm2d):
            conv, bn = m.conv, m.bn
            std = torch.sqrt(bn.running_var + bn.eps)
            scale = bn.weight / std
            fused = nn.Conv2d(conv.in_channels, conv.out_channels, conv.kernel_size, conv.stride, conv.padding,
                              groups=conv.groups, bias=True).to(conv.weight.device)
            fused.weight.copy_(conv.weight * scale.reshape(-1, 1, 1, 1))
            b0 = conv.bias if conv.bias is not None else torch.zeros_like(bn.running_mean)
            fused.bias.copy_((b0 - bn.running_mean) * scale + bn.bias)
            m.conv = fused
            m.bn = nn.Identity()
    return model


# ----------------------------------------------------------------------------- data


def parse_label(path: Path):
    """-> (present, kps (6,3) float32 [x, y, v], bbox (4,) x0 y0 x1 y1 normalized)."""
    kps = np.zeros((NUM_KP, 3), np.float32)
    bbox = np.zeros(4, np.float32)
    txt = path.read_text().split() if path.exists() else []
    if len(txt) < 5 + 3 * NUM_KP:
        return 0.0, kps, bbox
    v = np.array(txt[: 5 + 3 * NUM_KP], np.float32)
    cx, cy, w, h = v[1:5]
    bbox[:] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
    kps[:] = v[5:].reshape(NUM_KP, 3)
    return 1.0, kps, bbox


def read_split(root: Path, split: str, limit: int = 0):
    paths = sorted((root / "images" / split).glob("*.jpg"))
    if limit:
        paths = paths[:limit]
    present, kps, bbox = [], [], []
    for p in paths:
        pr, k, b = parse_label(root / "labels" / split / (p.stem + ".txt"))
        present.append(pr)
        kps.append(k)
        bbox.append(b)
    return paths, np.array(present, np.float32), np.array(kps, np.float32).reshape(-1, NUM_KP, 3), np.array(bbox, np.float32).reshape(-1, 4)


def _load_rgb(p, size):
    img = cv2.imread(str(p), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError(f"cannot read {p}")
    if img.shape[0] != size or img.shape[1] != size:
        img = cv2.resize(img, (size, size), interpolation=cv2.INTER_AREA)
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)  # Lens camera / MLComponent input is RGB


def load_images(paths, size, workers=8):
    out = np.empty((len(paths), size, size, 3), np.uint8)
    with ThreadPoolExecutor(max(1, workers)) as ex:
        for i, img in enumerate(ex.map(lambda p: _load_rgb(p, size), paths, chunksize=64)):
            out[i] = img
    return out


def make_negative(img, bbox, rng):
    """No-book crop from a book image: a zoomed square from the table area outside the book bbox,
    or (when the book fills the frame) a shuffled-tile mosaic that keeps textures but no book geometry."""
    S = img.shape[0]
    x0, y0, x1, y1 = (np.clip(bbox, 0, 1) * S).astype(int)
    strips = [(0, 0, x0, S), (x1, 0, S, S), (0, 0, S, y0), (0, y1, S, S)]
    best = max(strips, key=lambda r: min(r[2] - r[0], r[3] - r[1]))
    m = min(best[2] - best[0], best[3] - best[1])
    if m >= 40:
        side = int(rng.integers(40, m + 1))
        ax = best[0] + int(rng.integers(0, best[2] - best[0] - side + 1))
        ay = best[1] + int(rng.integers(0, best[3] - best[1] - side + 1))
        crop = img[ay:ay + side, ax:ax + side]
        return cv2.resize(crop, (S, S), interpolation=cv2.INTER_LINEAR)
    t = S // 8
    tiles = [np.rot90(img[r:r + t, c:c + t], int(rng.integers(4))) for r in range(0, S, t) for c in range(0, S, t)]
    order = rng.permutation(len(tiles))
    rows = [np.concatenate([tiles[order[r * 8 + c]] for c in range(8)], 1) for r in range(8)]
    return cv2.GaussianBlur(np.ascontiguousarray(np.concatenate(rows, 0)), (0, 0), 0.8)


class BookSet:
    """Whole split cached in RAM as uint8 RGB (20k x 256^2 x 3 ~ 3.9 GB) + a no-book negative bank."""

    def __init__(self, root: Path, split: str, size: int, neg_frac: float, seed: int, limit: int = 0, workers: int = 8):
        paths, present, kps, bbox = read_split(root, split, limit)
        if not paths:
            raise SystemExit(f"no images in {root / 'images' / split}")
        t0 = time.time()
        imgs = load_images(paths, size, workers)
        rng = np.random.default_rng(seed)
        pos = np.flatnonzero(present > 0)
        n_neg = int(round(len(paths) * neg_frac)) if len(pos) else 0
        if n_neg:
            src = rng.choice(pos, n_neg, replace=n_neg > len(pos))
            negs = np.stack([make_negative(imgs[i], bbox[i], rng) for i in src])
            imgs = np.concatenate([imgs, negs])
            present = np.concatenate([present, np.zeros(n_neg, np.float32)])
            kps = np.concatenate([kps, np.zeros((n_neg, NUM_KP, 3), np.float32)])
        self.imgs, self.present, self.kps = imgs, present, kps
        self.names = [p.name for p in paths] + [f"neg_{i}" for i in range(n_neg)]
        print(f"[data] {split}: {len(paths)} images ({int((present[:len(paths)] == 0).sum())} synth negatives) "
              f"+ {n_neg} no-book crops, {imgs.nbytes / 1e9:.2f} GB, {time.time() - t0:.1f}s", flush=True)

    def __len__(self):
        return len(self.imgs)


# ----------------------------------------------------------------------------- GPU augmentation + targets


def rot90_kps(kps, k):
    """Keypoints for torch.rot90(img, k, dims=(2, 3)): each quarter turn maps (x, y) -> (y, 1 - x)."""
    out = kps.clone()
    vis = out[..., 2:3] > 0
    for _ in range(k % 4):
        x, y = out[..., 0].clone(), out[..., 1].clone()
        out[..., 0], out[..., 1] = y, 1 - x
    out[..., :2] = torch.where(vis, out[..., :2], torch.zeros_like(out[..., :2]))
    return out


def augment(x, kps, gen: torch.Generator, train=True):
    """x uint8 [B, H, W, 3] (device) -> float [B, 3, H, W] in 0..1, kps [B, 6, 3] transformed consistently."""
    x = x.permute(0, 3, 1, 2).float().div_(255.0)
    if not train:
        return x.contiguous(), kps
    B, dev = x.shape[0], x.device
    r = lambda *s: torch.rand(*s, generator=gen, device="cpu").to(dev)
    kps = kps.clone()
    # horizontal flip: x -> 1 - x and swap TL<->TR, BR<->BL
    m = r(B) < 0.5
    if m.any():
        x[m] = x[m].flip(-1)
        fk = kps[m][:, FLIP_IDX]
        fk[..., 0] = torch.where(fk[..., 2] > 0, 1 - fk[..., 0], fk[..., 0])
        kps[m] = fk
    # quarter turns (labels are in the book frame, so indices never change)
    ks = torch.multinomial(torch.tensor([0.55, 0.15, 0.15, 0.15]), B, replacement=True, generator=gen).to(dev)
    for k in (1, 2, 3):
        s = ks == k
        if s.any():
            x[s] = torch.rot90(x[s], k, dims=(2, 3))
            kps[s] = rot90_kps(kps[s], k)
    # photometric
    x = x * (0.75 + 0.5 * r(B, 1, 1, 1)) * (0.9 + 0.2 * r(B, 3, 1, 1))
    mean = x.mean((1, 2, 3), keepdim=True)
    x = (x - mean) * (0.75 + 0.5 * r(B, 1, 1, 1)) + mean
    g = r(B) < 0.1
    if g.any():
        x[g] = x[g].mean(1, keepdim=True).expand(-1, 3, -1, -1)
    x = x + torch.randn_like(x) * (0.03 * r(B, 1, 1, 1))
    return x.clamp_(0, 1).contiguous(), kps


def make_targets(kps, present, occ_weight, oob_weight, sigma=HM_SIGMA, size=HM_SIZE):
    """Gaussian heatmaps [B, 6, S, S] (cell i centre = uv (i + .5) / S) + per-keypoint loss weights."""
    dev = kps.device
    c = torch.arange(size, device=dev, dtype=torch.float32)
    cx = kps[..., 0] * size - 0.5
    cy = kps[..., 1] * size - 0.5
    gx = torch.exp(-((c[None, None, :] - cx[..., None]) ** 2) / (2 * sigma * sigma))
    gy = torch.exp(-((c[None, None, :] - cy[..., None]) ** 2) / (2 * sigma * sigma))
    vis = kps[..., 2]
    hm = gy[..., :, None] * gx[..., None, :] * (vis > 0).float()[..., None, None]
    w = torch.where(vis >= 2, torch.ones_like(vis), torch.where(vis >= 1, torch.full_like(vis, occ_weight), torch.full_like(vis, oob_weight)))
    w = torch.where(present[:, None] > 0, w, torch.full_like(vis, oob_weight))
    return hm, w


def compute_loss(hm_pred, pres_pred, kps, present, args):
    hm_t, w = make_targets(kps, present, args.occ_weight, args.oob_weight)
    pix = (hm_pred.float() - hm_t) ** 2 * (1 + 4 * hm_t)
    l_hm = (pix.mean((2, 3)) * w).sum() / w.numel()
    pres = pres_pred.float().reshape(pres_pred.shape[0], -1)  # [B, 7, 1, 1] -> [B, 7] (training only)
    l_pres = F.binary_cross_entropy_with_logits(pres[:, 0], present)
    vis_t = (kps[..., 2] > 0).float() * present[:, None]
    l_vis = F.binary_cross_entropy_with_logits(pres[:, 1:], vis_t)
    total = args.hm_weight * l_hm + l_pres + 0.5 * l_vis
    return total, {"hm": float(l_hm.detach()), "pres": float(l_pres.detach()), "vis": float(l_vis.detach())}


# ----------------------------------------------------------------------------- decoding (mirrors SnapMLBookDetector.ts)


def sigmoid(z):
    return 1.0 / (1.0 + np.exp(-z))


def refine_peak(h, px, py):
    """3x3 sub-pixel refinement around integer peak (px, py) of one heatmap channel h [S, S].
    Gaussian log-quadratic fit per axis (exact for Gaussian peaks); falls back to the 3x3
    soft-argmax centroid when the fit is degenerate (flat / negative neighbourhood)."""
    S = h.shape[0]

    def axis(lo, mid, hi):
        if lo is None or hi is None:
            return None
        a, b, c = (math.log(max(v, 1e-6)) for v in (lo, mid, hi))
        den = a - 2 * b + c
        if den >= -1e-6:
            return None
        return max(-0.5, min(0.5, 0.5 * (a - c) / den))

    g = lambda x, y: float(h[y, x]) if 0 <= x < S and 0 <= y < S else None
    peak = float(h[py, px])
    dx = axis(g(px - 1, py), peak, g(px + 1, py)) if peak > 0 else None
    dy = axis(g(px, py - 1), peak, g(px, py + 1)) if peak > 0 else None
    if dx is None or dy is None:
        wsum = sx = sy = 0.0
        for oy in (-1, 0, 1):
            for ox in (-1, 0, 1):
                v = g(px + ox, py + oy)
                if v is None:
                    continue
                wgt = math.exp((v - peak) / 0.1)
                wsum += wgt
                sx += wgt * ox
                sy += wgt * oy
        dx = sx / wsum if dx is None else dx
        dy = sy / wsum if dy is None else dy
    return px + dx, py + dy


def decode_np(hm, pres):
    """hm [6, S, S], pres [7] logits -> (kps uv [6, 2], scores [6], presence prob)."""
    S = hm.shape[-1]
    pres = np.asarray(pres).reshape(-1)  # accepts [7] or [7, 1, 1] (the 4D model output per image)
    pts = np.zeros((NUM_KP, 2), np.float32)
    scores = np.zeros(NUM_KP, np.float32)
    vis = sigmoid(pres[1:])
    for k in range(NUM_KP):
        idx = int(np.argmax(hm[k]))
        py, px = divmod(idx, S)
        fx, fy = refine_peak(hm[k], px, py)
        pts[k] = [(fx + 0.5) / S, (fy + 0.5) / S]
        scores[k] = float(np.clip(hm[k, py, px], 0, 1)) * vis[k]
    return pts, scores, float(sigmoid(pres[0]))


# ----------------------------------------------------------------------------- eval + visualization


@torch.no_grad()
def evaluate(model, ds: BookSet, dev, args, max_images=0):
    model.eval()
    n = len(ds) if not max_images else min(len(ds), max_images)
    errs, errs_occ, diag_errs, pres_ok, loss_sum, nb = [], [], [], [], 0.0, 0
    preds = []
    for i0 in range(0, n, args.batch):
        idx = np.arange(i0, min(n, i0 + args.batch))
        x = torch.from_numpy(ds.imgs[idx]).to(dev)
        kps = torch.from_numpy(ds.kps[idx]).to(dev)
        present = torch.from_numpy(ds.present[idx]).to(dev)
        x, kps = augment(x, kps, None, train=False)
        hm, pr = model(x)
        loss, _ = compute_loss(hm, pr, kps, present, args)
        loss_sum += float(loss)
        nb += 1
        hm_np, pr_np, kp_np = hm.float().cpu().numpy(), pr.float().cpu().numpy(), kps.cpu().numpy()
        for j in range(len(idx)):
            pts, sc, pp = decode_np(hm_np[j], pr_np[j])
            preds.append((pts, sc, pp))
            pos = ds.present[idx[j]] > 0
            pres_ok.append((pp >= 0.5) == pos)
            if not pos:
                continue
            gt = kp_np[j]
            c4 = gt[:4]
            diag = max(np.linalg.norm(c4[0, :2] - c4[2, :2]), np.linalg.norm(c4[1, :2] - c4[3, :2]), 1e-3) if (c4[:, 2] > 0).all() else None
            for k in range(NUM_KP):
                if gt[k, 2] <= 0:
                    continue
                e = float(np.linalg.norm(pts[k] - gt[k, :2]))
                errs.append(e)
                if gt[k, 2] == 1:
                    errs_occ.append(e)
                if diag is not None and k < 4:
                    diag_errs.append(e / diag)
    m = {
        "val_loss": loss_sum / max(1, nb),
        "nme_pct": 100.0 * float(np.mean(errs)) if errs else float("nan"),
        "err_px_256": INPUT_SIZE * float(np.mean(errs)) if errs else float("nan"),
        "err_px_256_median": INPUT_SIZE * float(np.median(errs)) if errs else float("nan"),
        "err_px_256_occluded": INPUT_SIZE * float(np.mean(errs_occ)) if errs_occ else float("nan"),
        "corner_err_pct_of_diag": 100.0 * float(np.mean(diag_errs)) if diag_errs else float("nan"),
        "presence_acc": float(np.mean(pres_ok)) if pres_ok else float("nan"),
        "n_keypoints": len(errs),
    }
    return m, preds


def draw_kps(img, pts, color_quad, color_spine, vis=None, thick=1):
    S = img.shape[0]
    p = [(int(round(x * S)), int(round(y * S))) for x, y in pts]
    ok = [True] * NUM_KP if vis is None else [bool(v) for v in vis]
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
        if ok[a] and ok[b]:
            cv2.line(img, p[a], p[b], color_quad, thick, cv2.LINE_AA)
    if ok[4] and ok[5]:
        cv2.line(img, p[4], p[5], color_spine, thick, cv2.LINE_AA)
    for k in range(NUM_KP):
        if ok[k]:
            cv2.circle(img, p[k], 3, color_quad if k < 4 else color_spine, -1, cv2.LINE_AA)
    if ok[0]:
        cv2.putText(img, "TL", (p[0][0] + 3, p[0][1] - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.35, color_quad, 1, cv2.LINE_AA)


def save_val_predictions(ds: BookSet, preds, path: Path, n=16):
    """Grid: GT (green quad / cyan spine) vs prediction (red quad / yellow spine), BGR png."""
    cells = []
    order = [i for i in range(len(preds)) if ds.present[i] > 0][: n - 2] + [i for i in range(len(preds)) if ds.present[i] == 0][:2]
    for i in order[:n]:
        img = cv2.cvtColor(ds.imgs[i], cv2.COLOR_RGB2BGR).copy()
        gt = ds.kps[i]
        if ds.present[i] > 0:
            draw_kps(img, gt[:, :2], (0, 220, 0), (255, 255, 0), gt[:, 2] > 0)
        pts, sc, pp = preds[i]
        if pp >= 0.5:
            draw_kps(img, pts, (0, 0, 255), (0, 255, 255))
        cv2.putText(img, f"p={pp:.2f}", (4, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
        cells.append(img)
    if not cells:
        return
    cols = 4
    rows = (len(cells) + cols - 1) // cols
    S = cells[0].shape[0]
    grid = np.zeros((rows * S, cols * S, 3), np.uint8)
    for k, c in enumerate(cells):
        grid[(k // cols) * S:(k // cols + 1) * S, (k % cols) * S:(k % cols + 1) * S] = c
    cv2.imwrite(str(path), grid)


# ----------------------------------------------------------------------------- export


LENS_SETTINGS = f"""
================ Lens Studio 5 MLComponent import settings (BookPoseNet) ================
 1. Drag bookpose_256.onnx into Asset Browser -> ML Model import dialog.
 2. Input 'input'  : shape 256 x 256 x 3 (NCHW [1,3,256,256]), RGB, FP32
      Scale = 0.0039215 (1/255) for all 3 channels   Bias = 0, 0, 0
      (camera texture is 0..255, the model was trained on 0..1)
 3. Outputs        : 'heatmaps' [1,6,32,32]  'presence' [1,7,1,1]   (no NMS, no post-processing)
 4. Scene: Add MLComponent -> Model = bookpose_256 -> Input texture = Device Camera Texture,
      Input transformer: Stretch (full frame), no flip/rotation; Auto Build ON, Auto Run OFF.
 5. Script: new SnapMLBookDetector(mlComponent, {{ mode: "bookpose", inputTexture: cameraTex }})
      .start();  tracker = new BookTrackerCore({{ detector: det.asQuadDetector() }})
    Keypoint order TL,TR,BR,BL,SPINE_TOP,SPINE_BOTTOM is remapped in TS to Quad [TL,TR,BL,BR].
==========================================================================================
"""


# Every op the exported BookPoseNet graph may contain. Anything else (Shape, Gather, TopK,
# NonMaxSuppression, Sigmoid/Mul SiLU, Flatten, Reshape, ...) fails the export loudly, with or without onnxsim.
ONNX_ALLOWED_OPS = frozenset({"Conv", "Relu", "Clip", "Add", "Resize", "Upsample", "GlobalAveragePool",
                              "Concat", "Constant"})
ONNX_OUTPUT_SHAPES = {"heatmaps": [1, NUM_KP, HM_SIZE, HM_SIZE], "presence": [1, 1 + NUM_KP, 1, 1]}


def assert_onnx_graph(path: Path):
    """Post-export SnapML gate: op allowlist, opset <= 11, static 4D input/outputs. Raises on violation."""
    try:
        import onnx
    except ImportError:
        print("[export] WARNING: 'onnx' not installed - op allowlist check skipped (pip install onnx)")
        return
    model = onnx.load(str(path))
    g = model.graph
    ops = sorted({n.op_type for n in g.node})
    bad = sorted({f"{n.domain}:{n.op_type}" if n.domain not in ("", "ai.onnx") else n.op_type
                  for n in g.node if n.op_type not in ONNX_ALLOWED_OPS or n.domain not in ("", "ai.onnx")})
    if bad:
        raise RuntimeError(f"[export] ONNX op allowlist violated by {bad}; allowed {sorted(ONNX_ALLOWED_OPS)}")
    opset = max((o.version for o in model.opset_import if o.domain in ("", "ai.onnx")), default=0)
    if opset > 11:
        raise RuntimeError(f"[export] opset {opset} > 11")

    def dims(vi):
        return [d.dim_value if d.HasField("dim_value") else None for d in vi.type.tensor_type.shape.dim]

    inits = {i.name for i in g.initializer}
    ins = [dims(i) for i in g.input if i.name not in inits]
    if ins != [[1, 3, INPUT_SIZE, INPUT_SIZE]]:
        raise RuntimeError(f"[export] input shapes {ins} != [[1, 3, {INPUT_SIZE}, {INPUT_SIZE}]]")
    outs = {o.name: dims(o) for o in g.output}
    if outs != ONNX_OUTPUT_SHAPES:
        raise RuntimeError(f"[export] output shapes {outs} != {ONNX_OUTPUT_SHAPES}")
    print(f"[export] op allowlist ok: {ops}; opset {opset}; outputs {outs}")


def export_onnx(model: nn.Module, path: Path, simplify=True):
    m = fold_bn(copy.deepcopy(model).cpu().float().eval())
    dummy = torch.rand(1, 3, INPUT_SIZE, INPUT_SIZE)
    kw = dict(input_names=["input"], output_names=["heatmaps", "presence"], opset_version=11,
              do_constant_folding=True, dynamic_axes=None, export_params=True)
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        kw["dynamo"] = False  # TorchScript exporter: the only one that emits opset 11
    torch.onnx.export(m, (dummy,), str(path), **kw)
    if simplify:
        try:
            import onnx
            from onnxsim import simplify as onnx_simplify

            sm, ok = onnx_simplify(onnx.load(str(path)))
            if ok:
                onnx.save(sm, str(path))
                print("[export] onnxsim: simplified")
        except ImportError:
            print("[export] onnxsim not installed - skipped (pip install onnxsim)")
        except Exception as e:  # keep the unsimplified model
            print(f"[export] onnxsim failed ({e}) - keeping the raw export")
    assert_onnx_graph(path)
    try:
        import onnxruntime as ort

        sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        o_hm, o_pr = sess.run(None, {"input": dummy.numpy()})
        with torch.no_grad():
            t_hm, t_pr = model.cpu().float().eval()(dummy)
        assert list(o_pr.shape) == ONNX_OUTPUT_SHAPES["presence"], f"presence shape {o_pr.shape}"
        assert list(o_hm.shape) == ONNX_OUTPUT_SHAPES["heatmaps"], f"heatmaps shape {o_hm.shape}"
        d = max(float(np.abs(o_hm - t_hm.numpy()).max()), float(np.abs(o_pr - t_pr.numpy()).max()))
        print(f"[export] onnxruntime parity vs PyTorch (BN unfolded): max |diff| = {d:.2e}  shapes {o_hm.shape} {o_pr.shape}")
    except ImportError:
        print("[export] onnxruntime not installed - parity check skipped")
    print(f"[export] wrote {path} ({path.stat().st_size / 1e6:.2f} MB)")
    print(LENS_SETTINGS)


# ----------------------------------------------------------------------------- self-test (augmentation geometry)


def selftest_augment():
    """A bright dot at each keypoint must still sit under the keypoint after flip / rot90."""
    S = 64
    gen = torch.Generator().manual_seed(0)
    kps = torch.tensor([[[0.2, 0.3, 2], [0.8, 0.25, 2], [0.75, 0.7, 1], [0.15, 0.8, 2], [0.5, 0.3, 2], [0.5, 0.75, 0]]], dtype=torch.float32)
    for trial in range(24):
        img = torch.zeros(1, S, S, 3, dtype=torch.uint8)
        k = 1  # dot for keypoint TR only (an asymmetric index catches flip_idx mistakes)
        img[0, int(kps[0, k, 1] * S), int(kps[0, k, 0] * S)] = 255
        x, ok = augment(img, kps.repeat(1, 1, 1), gen, train=True)
        g = x[0].mean(0)
        idx = int(torch.argmax(g))
        yy, xx = divmod(idx, S)
        # after flip, TR's pixel holds index TL (flip_idx); find which index lands on the dot
        dists = [(abs(ok[0, j, 0] * S - (xx + 0.5)) + abs(ok[0, j, 1] * S - (yy + 0.5)), j) for j in range(4)]
        d, j = min(dists)
        assert d < 1.5, f"augment geometry mismatch: dot at {(xx, yy)} nearest kp {j} dist {d}"
        assert j in (0, 1), f"dot must belong to TR (or TL after a mirror), got {KP_NAMES[j]}"
    print("[selftest] augmentation geometry ok (flip_idx + rot90)")


# ----------------------------------------------------------------------------- main


def make_smoke_data(out: Path):
    here = Path(__file__).resolve().parent
    sys.path.insert(0, str(here))
    import synth  # noqa: E402

    art = here.parent.parent / "storyboard" / "art"
    synth.main(["--out", str(out), "--n", "40", "--size", str(INPUT_SIZE), "--workers", "1", "--preview", "0", "--val-frac", "0.25"]
               + (["--art-dir", str(art)] if art.exists() else []))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default="data", help="synth.py output dir (images/, labels/)")
    ap.add_argument("--epochs", type=int, default=35)
    ap.add_argument("--batch", type=int, default=128)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--out", default="runs/bookpose")
    ap.add_argument("--export-onnx", action="store_true", help="export bookpose_256.onnx (opset 11) after training")
    ap.add_argument("--no-simplify", action="store_true", help="skip onnxsim")
    ap.add_argument("--smoke", action="store_true", help="tiny synthetic dataset, 1 epoch, few steps")
    ap.add_argument("--neg-frac", type=float, default=0.12, help="extra no-book crops (share of split)")
    ap.add_argument("--occ-weight", type=float, default=0.6, help="heatmap loss weight for v=1 (hand-occluded)")
    ap.add_argument("--oob-weight", type=float, default=0.25, help="weight of the all-zero heatmap for v=0 / no book")
    ap.add_argument("--hm-weight", type=float, default=1000.0)
    ap.add_argument("--workers", type=int, default=min(8, os.cpu_count() or 2))
    ap.add_argument("--limit", type=int, default=0, help="use at most N images per split (debug)")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--resume", default="", help="checkpoint .pt to start from")
    ap.add_argument("--export-only", default="", help="checkpoint .pt: skip training, just export")
    args = ap.parse_args(argv)

    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[env] torch {torch.__version__}  device {dev}" + (f" ({torch.cuda.get_device_name(0)})" if dev.type == "cuda" else ""))

    model = BookPoseNet()
    print(f"[model] BookPoseNet params: {sum(p.numel() for p in model.parameters()) / 1e6:.3f} M")
    if args.export_only:
        model.load_state_dict(torch.load(args.export_only, map_location="cpu")["model"])
        export_onnx(model, out / "bookpose_256.onnx", simplify=not args.no_simplify)
        return 0

    tmp = None
    data = Path(args.data)
    if args.smoke:
        selftest_augment()
        tmp = tempfile.mkdtemp(prefix="bookpose_smoke_")
        data = make_smoke_data(Path(tmp) / "data")
        args.epochs, args.batch = 1, 8

    train = BookSet(data, "train", INPUT_SIZE, args.neg_frac, args.seed, args.limit, args.workers)
    val = BookSet(data, "val", INPUT_SIZE, args.neg_frac, args.seed + 1, args.limit, args.workers)

    if args.resume:
        model.load_state_dict(torch.load(args.resume, map_location="cpu")["model"])
    model.to(dev)
    if dev.type == "cuda":
        model = model.to(memory_format=torch.channels_last)
        torch.backends.cudnn.benchmark = True
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    steps_per_epoch = max(1, len(train) // args.batch)
    total = steps_per_epoch * args.epochs
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=total, pct_start=0.1)
    use_amp = dev.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)
    gen = torch.Generator().manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)

    def fetch(idx):
        idx = np.sort(idx)
        x = torch.from_numpy(train.imgs[idx])
        k = torch.from_numpy(train.kps[idx])
        p = torch.from_numpy(train.present[idx])
        if dev.type == "cuda":
            x, k, p = x.pin_memory(), k.pin_memory(), p.pin_memory()
        return x, k, p

    best, history = float("inf"), []
    t_start = time.time()
    with ThreadPoolExecutor(1) as prefetch:
        for ep in range(args.epochs):
            model.train()
            perm = rng.permutation(len(train))
            batches = [perm[i * args.batch:(i + 1) * args.batch] for i in range(steps_per_epoch)]
            if args.smoke:
                batches = batches[:3]
            fut = prefetch.submit(fetch, batches[0])
            t0, run = time.time(), {"loss": 0.0, "hm": 0.0, "pres": 0.0, "vis": 0.0}
            for bi in range(len(batches)):
                xb, kb, pb = fut.result()
                if bi + 1 < len(batches):
                    fut = prefetch.submit(fetch, batches[bi + 1])
                xb, kb, pb = xb.to(dev, non_blocking=True), kb.to(dev, non_blocking=True), pb.to(dev, non_blocking=True)
                x, kps = augment(xb, kb, gen, train=True)
                if dev.type == "cuda":
                    x = x.contiguous(memory_format=torch.channels_last)
                with torch.autocast(device_type=dev.type, dtype=torch.float16, enabled=use_amp):
                    hm, pr = model(x)
                loss, parts = compute_loss(hm, pr, kps, pb, args)
                opt.zero_grad(set_to_none=True)
                scaler.scale(loss).backward()
                scaler.unscale_(opt)
                nn.utils.clip_grad_norm_(model.parameters(), 5.0)
                scaler.step(opt)
                scaler.update()
                if sched.last_epoch + 1 < total:
                    sched.step()
                run["loss"] += float(loss)
                for k_ in parts:
                    run[k_] += parts[k_]
            nbat = max(1, len(batches))
            vm, preds = evaluate(model, val, dev, args)
            rec = {"epoch": ep + 1, **{k_: v / nbat for k_, v in run.items()}, **vm, "lr": opt.param_groups[0]["lr"],
                   "sec": round(time.time() - t0, 1)}
            history.append(rec)
            print(f"[ep {ep + 1:3d}/{args.epochs}] loss {rec['loss']:.4f} (hm {rec['hm']:.5f} pres {rec['pres']:.3f} vis {rec['vis']:.3f}) | "
                  f"val NME {vm['nme_pct']:.2f}% = {vm['err_px_256']:.2f}px@256 (median {vm['err_px_256_median']:.2f}, occluded {vm['err_px_256_occluded']:.2f}) "
                  f"presence acc {vm['presence_acc']:.3f} | {rec['sec']}s", flush=True)
            score = vm["err_px_256"] if not math.isnan(vm["err_px_256"]) else vm["val_loss"]
            sd = {k_: v.detach().cpu() for k_, v in model.state_dict().items()}
            torch.save({"model": sd, "epoch": ep + 1, "metrics": vm}, out / "bookpose_last.pt")
            if score < best:
                best = score
                torch.save({"model": sd, "epoch": ep + 1, "metrics": vm}, out / "bookpose_best.pt")
                save_val_predictions(val, preds, out / "val_predictions.png")

    print(f"[train] done in {(time.time() - t_start) / 60:.1f} min; best val err {best:.2f} px@256")
    (out / "metrics.json").write_text(json.dumps({"best_err_px_256": best, "history": history}, indent=2))
    best_ckpt = torch.load(out / "bookpose_best.pt", map_location="cpu")
    model = BookPoseNet()
    model.load_state_dict(best_ckpt["model"])
    vm, preds = evaluate(model.to(dev), val, dev, args)
    save_val_predictions(val, preds, out / "val_predictions.png")
    print(f"[val] best checkpoint (epoch {best_ckpt['epoch']}): NME {vm['nme_pct']:.2f}% of image | "
          f"{vm['err_px_256']:.2f} px @256 | corners {vm['corner_err_pct_of_diag']:.2f}% of book diagonal | "
          f"presence acc {vm['presence_acc']:.3f}  -> {out / 'val_predictions.png'}")
    if args.export_onnx:
        export_onnx(model, out / "bookpose_256.onnx", simplify=not args.no_simplify)
    if tmp:
        import shutil

        shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
