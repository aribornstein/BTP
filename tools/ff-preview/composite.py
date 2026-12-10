import json, sys
from PIL import Image, ImageDraw, ImageFont
manifest, outpath = sys.argv[1], sys.argv[2]
title = sys.argv[3] if len(sys.argv) > 3 else ""
items = json.load(open(manifest, encoding="utf-8"))
def font(sz):
    for f in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf"):
        try: return ImageFont.truetype(f, sz)
        except Exception: pass
    return ImageFont.load_default()
CW, CH, HEAD, ROWL, PAD = 700, 470, 96, 34, 10
cols = len(items)
TH = 40 if title else 0
W = PAD + cols * (CW + PAD); H = TH + PAD + HEAD + 2 * (ROWL + CH + PAD)
img = Image.new("RGB", (W, H), (8, 9, 14)); d = ImageDraw.Draw(img)
if title: d.text((PAD, PAD), title, font=font(28), fill=(255, 236, 200))
for c, it in enumerate(items):
    x = PAD + c * (CW + PAD); OY = TH
    d.text((x, OY + PAD), it["name"], font=font(26), fill=(255, 236, 200))
    words = it["tagline"].split(); lines = [""]; f = font(12)
    for w in words:
        t = (lines[-1] + " " + w).strip()
        if d.textlength(t, font=f) > CW - 6 and lines[-1]: lines.append(w)
        else: lines[-1] = t
    for li, ln in enumerate(lines[:2]): d.text((x, OY + PAD + 30 + li * 14), ln, font=f, fill=(170, 190, 215))
    v = it["views"]
    d.text((x, OY + PAD + 62), "trapped %d tris / freed %d tris / max %d (budget 10000) / %d meshes" % (v["trapped"]["triangles"], v["freed"]["triangles"], it["triangles"], it["meshes"]), font=font(15), fill=(255, 190, 110) if it["triangles"] < 10000 else (255, 90, 90))
    for r, key in enumerate(("trapped", "freed")):
        y = OY + PAD + HEAD + r * (ROWL + CH + PAD)
        d.text((x, y + 6), "TRAPPED (locked: women in frost & flame)" if key == "trapped" else "FREED (win: both women freed)", font=font(17), fill=(200, 220, 255))
        im = Image.open(v[key]["png"]).convert("RGB").resize((CW, CH), Image.LANCZOS)
        img.paste(im, (x, y + ROWL))
img.save(outpath)
print("wrote", outpath, img.size)
