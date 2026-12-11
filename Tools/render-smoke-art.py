#!/usr/bin/env python3
"""Procedural oil-glaze renderer: Magritte 'Time Transfixed' diptych (Spread IV).
Outputs Assets/BookPages/Textures/BtpSmokeArt.png (1536x1024) and storyboard/art/spread4.png (900x600).
Requires pillow + numpy. No text, no borders."""
import os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1536, 1024
SEAM = 768
rng = np.random.default_rng(1943)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def blur(a, r):
    im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255

def noise(h, w, scales=((64, 1), (24, .5), (8, .25))):
    out = np.zeros((h, w), np.float32)
    for s, a in scales:
        g = rng.random((h // s + 2, w // s + 2)).astype(np.float32)
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((w + s, h + s), Image.BICUBIC)
        out += a * np.asarray(im, np.float32)[:h, :w] / 255
    return out / sum(a for _, a in scales)

def mix(a, b, t):
    return a * (1 - t[..., None]) + b * t[..., None]

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
img = np.zeros((H, W, 3), np.float32)

# ---------- LEFT: Magritte sky ----------
t = np.clip(yy / H, 0, 1)
top = np.array([.20, .36, .55]); mid = np.array([.38, .58, .76]); low = np.array([.62, .74, .80])
sky = mix(np.broadcast_to(top, (H, W, 3)), np.broadcast_to(mid, (H, W, 3)), np.clip(t * 1.6, 0, 1))
sky = mix(sky, np.broadcast_to(low, (H, W, 3)), np.clip((t - .55) * 2.2, 0, 1) ** 1.5)
sky = sky * (0.92 + 0.16 * noise(H, W, ((128, 1), (32, .4))))[..., None]
# golden light from the far left
glow = np.exp(-(((xx + 150) / 700) ** 2 + ((yy - 380) / 650) ** 2))
sky += glow[..., None] * np.array([.30, .20, .04])

# cumulus: metaball height field
def clouds(specs):
    f = np.zeros((H, W), np.float32)
    for cx, cy, r, sy in specs:
        n = int(r / 9) + 6
        for _ in range(n):
            a = rng.uniform(0, 2 * math.pi); d = rng.uniform(0, 1) ** .6 * r
            bx = cx + math.cos(a) * d * 1.3
            by = cy + math.sin(a) * d * sy - (r * .25 if math.sin(a) < 0 else 0) * .0
            br = rng.uniform(.25, .5) * r * (1 - .4 * d / r)
            m = ((xx - bx) ** 2 + ((yy - by) / sy) ** 2) < br * br
            f = np.maximum(f, 0)  # keep
            d2 = np.sqrt(np.maximum(br * br - (xx - bx) ** 2 - ((yy - by) / sy) ** 2, 0))
            f = np.maximum(f, d2 * m)
    return f
specs = [(560, 470, 190, .7), (150, 560, 200, .7), (420, 760, 170, .6), (120, 870, 150, .55), (690, 720, 110, .7), (700, 330, 90, .7), (60, 150, 120, .7)]
hf = clouds(specs)
hf = blur(hf / max(hf.max(), 1), 7) * 1.0
hf += (noise(H, W, ((20, 1), (6, .5))) - .5) * .05 * (hf > 0.02)
alpha = np.clip(hf * 9, 0, 1)
alpha = blur(alpha, 1.5)
gy, gx = np.gradient(blur(hf, 9))
lit = np.clip(.6 - gx * 260 - gy * 120, 0, 1)   # light from left/top
lit = np.clip(lit + hf * .5, 0, 1); lit = blur(lit, 3)
shadow = np.array([.52, .58, .70]); light = np.array([1.0, .94, .78]); hi = np.array([1., .98, .90])
cc = mix(np.broadcast_to(shadow, (H, W, 3)), np.broadcast_to(light, (H, W, 3)), lit)
cc = mix(cc, np.broadcast_to(hi, (H, W, 3)), np.clip((lit - .85) * 5, 0, 1) * .6)
sky = mix(sky, cc, alpha * .97)
img[:, :SEAM] = sky[:, :SEAM]

# ---------- RIGHT: marble mantel, hearth ----------
R = np.zeros((H, W, 3), np.float32)
wall = np.array([.16, .17, .19])
R[:] = wall * (0.8 + .4 * noise(H, W, ((96, 1), (24, .4))))[..., None]
R += (np.clip(1 - np.abs(xx - SEAM) / 260, 0, 1) ** 2)[..., None] * np.array([.12, .08, .03])  # spill of golden light

def marble(x0, y0, x1, y1):
    h, w = y1 - y0, x1 - x0
    base = np.array([.84, .81, .75]); grey = np.array([.62, .62, .62])
    n = noise(h, w, ((160, 1), (60, .5), (20, .2)))
    m = mix(np.broadcast_to(base, (h, w, 3)).copy(), np.broadcast_to(grey, (h, w, 3)).copy(), np.clip((n - .45) * 3, 0, 1))
    wv = noise(h, w, ((200, 1), (80, .5)))
    v = np.exp(-(((wv * 9) % 1) - .5) ** 2 * 180) * .5
    v2 = np.exp(-(((noise(h, w, ((140, 1), (50, .6))) * 7 + .3) % 1) - .5) ** 2 * 500)
    m *= (1 - .12 * blur(v, 1.5)[..., None] - .22 * blur(v2, 1.2)[..., None] * np.array([1, 1, .8]))
    return m
MX0, MX1 = 900, 1500  # surround
sx0, sx1, sy0, sy1 = 880, 1536, 470, 1024
R[sy0:sy1, sx0:sx1] = marble(sx0, sy0, sx1, sy1)
# hearth opening
hx0, hx1, hy0, hy1 = 960, 1420, 610, 1024
hz = np.zeros((hy1 - hy0, hx1 - hx0, 3), np.float32) + np.array([.03, .025, .025])
yh = np.linspace(0, 1, hy1 - hy0)[:, None]
hz += (yh * .03)[..., None]
R[hy0:hy1, hx0:hx1] = hz
# mantel shelf (thick slab) with top highlight
R[430:470, 840:1536] = marble(840, 430, 1536, 470) * 1.04
R[430:438, 840:1536] = np.array([.95, .92, .85])
R[462:470, 840:1536] *= .65
# soft shadow under the shelf onto marble
sh = np.clip(1 - (yy - 470) / 40, 0, 1) * ((xx > 880) & (yy > 470))
R *= (1 - .35 * sh)[..., None]
# left light falloff on marble
R[:, SEAM:] *= (1.12 - .35 * np.clip((xx[:, SEAM:] - SEAM) / 768, 0, 1))[..., None] * (1 if True else 0)
# inner hearth edge bevel
R[hy0 - 8:hy0, hx0 - 8:hx1 + 8] *= .55
R[hy0:hy1, hx0 - 8:hx0] *= .6
R[hy0:hy1, hx1:hx1 + 8] *= .5

img[:, SEAM:] = R[:, SEAM:]
pil = Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8))

# ---------- vector-ish elements on supersampled layers ----------
SS = 2
def layer():
    return Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
def S(*v): return [int(x * SS) for x in v]

# clock (gilt, 12:43)
lay = layer(); d = ImageDraw.Draw(lay)
cx, cy, cr = 1160, 335, 88
d.rectangle(S(cx - 105, 400, cx + 105, 432), fill=(150, 104, 38, 255))
d.rectangle(S(cx - 105, 400, cx + 105, 406), fill=(226, 184, 92, 255))
d.ellipse(S(cx - cr - 16, cy - cr - 16, cx + cr + 16, cy + cr + 16), fill=(120, 80, 24, 255))
d.ellipse(S(cx - cr - 11, cy - cr - 11, cx + cr + 11, cy + cr + 11), fill=(214, 166, 70, 255))
d.ellipse(S(cx - cr - 3, cy - cr - 3, cx + cr + 3, cy + cr + 3), fill=(142, 98, 32, 255))
d.ellipse(S(cx - cr, cy - cr, cx + cr, cy + cr), fill=(232, 226, 208, 255))
for i in range(12):
    a = i * math.pi / 6
    d.line(S(cx + math.sin(a) * (cr - 16), cy - math.cos(a) * (cr - 16), cx + math.sin(a) * (cr - 5), cy - math.cos(a) * (cr - 5)),
           fill=(40, 30, 24, 255), width=3 * SS if i % 3 == 0 else 2 * SS)
mn = 43 * 6; hr = (12 % 12 + 43 / 60) * 30
for ang, ln, wd in ((hr, cr * .5, 6), (mn, cr * .78, 4)):
    a = math.radians(ang)
    d.line(S(cx, cy, cx + math.sin(a) * ln, cy - math.cos(a) * ln), fill=(24, 18, 16, 255), width=wd * SS)
d.ellipse(S(cx - 6, cy - 6, cx + 6, cy + 6), fill=(24, 18, 16, 255))
# clock shadow/glint
clock = lay

# locomotive (dark iron, facing left, emerging from hearth, front rising out into the air)
lay2 = layer(); d = ImageDraw.Draw(lay2)
iron = (28, 28, 32, 255); iron2 = (52, 52, 58, 255); brass = (176, 130, 52, 255)
bx, by = 1000, 780   # front of boiler
# boiler
d.rounded_rectangle(S(bx, by - 120, bx + 330, by), radius=60 * SS, fill=iron)
d.rectangle(S(bx + 40, by - 112, bx + 310, by - 104), fill=iron2)  # highlight
d.rectangle(S(bx + 40, by - 60, bx + 330, by - 54), fill=(70, 70, 76, 255))
# smokebox front
d.ellipse(S(bx - 8, by - 124, bx + 52, by + 4), fill=(38, 38, 44, 255))
d.ellipse(S(bx + 2, by - 100, bx + 40, by - 24), fill=(14, 14, 16, 255))
# chimney
d.polygon(S(bx + 70, by - 112, bx + 70, by - 170, bx + 52, by - 190, bx + 118, by - 190, bx + 100, by - 170, bx + 100, by - 112), fill=iron)
d.rectangle(S(bx + 48, by - 194, bx + 122, by - 184), fill=iron2)
# dome & sandbox
d.pieslice(S(bx + 150, by - 160, bx + 210, by - 100), 180, 360, fill=iron)
d.rectangle(S(bx + 154, by - 130, bx + 206, by - 118), fill=brass)
# cab
d.rectangle(S(bx + 250, by - 190, bx + 345, by), fill=iron)
d.rectangle(S(bx + 240, by - 200, bx + 355, by - 186), fill=iron2)
d.rectangle(S(bx + 270, by - 165, bx + 322, by - 115), fill=(12, 12, 14, 255))
d.rectangle(S(bx + 270, by - 165, bx + 322, by - 160), fill=brass)
# running board & wheels
d.rectangle(S(bx - 6, by, bx + 350, by + 14), fill=iron2)
for wx, wr in ((bx + 70, 36), (bx + 175, 46), (bx + 275, 46)):
    wy = by + 14 + wr - 8
    d.ellipse(S(wx - wr, wy - wr, wx + wr, wy + wr), fill=iron)
    d.ellipse(S(wx - wr + 7, wy - wr + 7, wx + wr - 7, wy + wr - 7), outline=(70, 70, 78, 255), width=3 * SS)
    d.ellipse(S(wx - 8, wy - 8, wx + 8, wy + 8), fill=brass)
    for k in range(6):
        a = k * math.pi / 3 + .4
        d.line(S(wx, wy, wx + math.cos(a) * (wr - 8), wy + math.sin(a) * (wr - 8)), fill=(60, 60, 66, 255), width=3 * SS)
d.line(S(bx + 70, by + 52, bx + 275, by + 52), fill=(90, 90, 98, 255), width=7 * SS)
d.polygon(S(bx - 28, by + 14, bx + 2, by - 10, bx + 20, by + 14), fill=iron2)  # cowcatcher
loco = lay2

def comp(base, lay, blur_r=0.0):
    lay = lay.resize((W, H), Image.LANCZOS)
    if blur_r: lay = lay.filter(ImageFilter.GaussianBlur(blur_r))
    base = base.convert("RGBA"); base.alpha_composite(lay); return base.convert("RGB")

# shadows
sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
sd.ellipse([1180, 395, 1330, 440], fill=(0, 0, 0, 110))
sd.rectangle([1000, 880, 1420, 1000], fill=(0, 0, 0, 0))
pil = comp(pil, sh.resize((W * SS, H * SS)), 6)
pil = comp(pil, clock)
pil = comp(pil, loco)

# gentle metal rim light on locomotive from left: draw thin warm edge
arr = np.asarray(pil, np.float32) / 255

# ---------- smoke arching left into the sky ----------
cx0, cy0 = 1000 + 85, 780 - 190
pts = []
for i in range(0, 101):
    u = i / 100
    x = cx0 - u * 1000 + 0 * u
    y = cy0 - 520 * math.sin(math.pi * min(u * 1.0, 1) * .75) * (1 - .0) + 330 * u * u * .5
    pts.append((x, y, 22 + 120 * u ** .8))
sm = np.zeros((H, W), np.float32)
for x, y, r in pts:
    for _ in range(4):
        a = rng.uniform(0, 6.28); d_ = rng.random() ** .5 * r * .6
        px, py = x + math.cos(a) * d_, y + math.sin(a) * d_
        rr = r * rng.uniform(.45, .8)
        x0, x1, y0, y1 = int(max(px - rr, 0)), int(min(px + rr, W)), int(max(py - rr, 0)), int(min(py + rr, H))
        if x1 <= x0 or y1 <= y0: continue
        gy_, gx_ = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        d2 = np.sqrt(np.maximum(rr * rr - (gx_ - px) ** 2 - (gy_ - py) ** 2, 0))
        sm[y0:y1, x0:x1] = np.maximum(sm[y0:y1, x0:x1], d2)
sm = blur(sm / sm.max(), 5)
sa = blur(np.clip(sm * 12, 0, 1), 1.2)
gy2, gx2 = np.gradient(blur(sm, 10))
lit = blur(np.clip(.55 - gx2 * 500 - gy2 * 200 + sm * .5, 0, 1), 2)
sc = mix(np.broadcast_to(np.array([.55, .58, .68], np.float32), (H, W, 3)).copy(),
         np.broadcast_to(np.array([1., .96, .84], np.float32), (H, W, 3)).copy(), lit)
sc = mix(sc, np.broadcast_to(np.array([1, 1, .93], np.float32), (H, W, 3)).copy(), np.clip((lit - .8) * 4, 0, 1) * .6)
# fade smoke into iron chimney opening only slightly
arr = mix(arr, sc, sa * .96)

# ---------- oil glaze, canvas weave, grain, vignette ----------
weave = (np.sin(xx * 1.9) * np.sin(yy * 1.9)) * .5 + .5
grain = noise(H, W, ((3, 1), (2, .6)))
brush = blur(noise(H, W, ((40, 1), (14, .6))), 2)
tone = 1 + .035 * (weave - .5) + .05 * (grain - .5) + .06 * (brush - .5)
arr *= tone[..., None]
# warm glaze on left, cool glaze on right
arr[:, :SEAM] = arr[:, :SEAM] * np.array([1.04, 1.0, .93]) + np.array([.015, .008, 0])
arr[:, SEAM:] = arr[:, SEAM:] * np.array([.97, .99, 1.03])
v = 1 - .28 * (((xx - W / 2) / (W / 2)) ** 2 * .5 + ((yy - H / 2) / (H / 2)) ** 2 * .6)
arr *= v[..., None]
arr = np.clip(arr, 0, 1) ** 0.97
out = Image.fromarray((arr * 255).astype(np.uint8))
out = out.filter(ImageFilter.UnsharpMask(1.5, 40, 2))
assert out.size == (W, H)
out.save(os.path.join(ROOT, "Assets/BookPages/Textures/BtpSmokeArt.png"))
out.resize((900, 600), Image.LANCZOS).save(os.path.join(ROOT, "storyboard/art/spread4.png"))
print("ok")
