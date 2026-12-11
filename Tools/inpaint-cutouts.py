#!/usr/bin/env python3
"""Deterministic prop-cutout inpainting: Btp<Name>Art.png -> Cutouts/Btp<Name>Clean.png.

Masks are prop bounding boxes in book coordinates (900x600, matching addCutoutMask
centres/size fractions in the Btp*.ts scripts). Fill is cv2 Telea diffusion inpainting
from the surrounding oil-paint pixels. Output is downscaled to <=1024px wide.
Run: python3 Tools/inpaint-cutouts.py   (needs opencv-python + numpy)
"""
import os
import cv2
import numpy as np

BOOK_W, BOOK_H = 900.0, 600.0
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
TEX = os.path.join(ROOT, "Assets", "BookPages", "Textures")
OUT = os.path.join(TEX, "Cutouts")
MAX_W = 1024

# name -> [(centreX, centreY, widthFrac, heightFrac)] in book space
PROPS = {
    "Affinities": [(239, 360, 0.2, 0.42), (661, 360, 0.2, 0.42)],
    "Reflection": [(239, 279, 0.14, 0.2), (809, 279, 0.14, 0.2), (849, 329, 0.2, 0.08)],
    "FlameFrost": [(285, 330, 0.2, 0.62), (640, 330, 0.2, 0.62)],
    "Empire": [(450, 330, 0.2, 0.5)],
    "Smoke": [(450, 330, 0.2, 0.5)],
}


def build_mask(shape, boxes):
    h, w = shape[:2]
    m = np.zeros((h, w), np.uint8)
    for cx, cy, wf, hf in boxes:
        bw, bh = wf * w, hf * h
        x = cx / BOOK_W * w
        y = cy / BOOK_H * h
        x0, x1 = int(max(0, round(x - bw / 2))), int(min(w, round(x + bw / 2)))
        y0, y1 = int(max(0, round(y - bh / 2))), int(min(h, round(y + bh / 2)))
        m[y0:y1, x0:x1] = 255
    return cv2.dilate(m, np.ones((5, 5), np.uint8))


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, boxes in PROPS.items():
        src = cv2.imread(os.path.join(TEX, "Btp%sArt.png" % name), cv2.IMREAD_COLOR)
        if src is None:
            raise SystemExit("missing Btp%sArt.png" % name)
        if src.shape[1] > MAX_W:
            nh = int(round(src.shape[0] * MAX_W / src.shape[1]))
            src = cv2.resize(src, (MAX_W, nh), interpolation=cv2.INTER_AREA)
        mask = build_mask(src.shape, boxes)
        # Coarse-to-fine: inpaint a 1/4 copy, then refine at full size, for large masks.
        small = cv2.resize(src, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        sm = cv2.resize(mask, (small.shape[1], small.shape[0]), interpolation=cv2.INTER_NEAREST)
        base = cv2.inpaint(small, sm, 5, cv2.INPAINT_TELEA)
        base = cv2.resize(base, (src.shape[1], src.shape[0]), interpolation=cv2.INTER_CUBIC)
        out = cv2.inpaint(np.where(mask[..., None] > 0, base, src).astype(np.uint8), mask, 3, cv2.INPAINT_TELEA)
        # feather the seam
        soft = cv2.GaussianBlur(mask, (0, 0), 3).astype(np.float32)[..., None] / 255.0
        out = (src * (1 - soft) + out * soft).round().astype(np.uint8)
        dst = os.path.join(OUT, "Btp%sClean.png" % name)
        cv2.imwrite(dst, out)
        print(dst, out.shape[1], "x", out.shape[0])


if __name__ == "__main__":
    main()
