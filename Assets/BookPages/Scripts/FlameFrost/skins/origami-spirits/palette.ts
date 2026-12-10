// Origami Spirits — washi paper palette. One procedural LUT: u = face shade (0..1), v = band.
// Left (frost): frost-ivory washi + glacier-blue inner folds. Right (ember): cream parchment + vermilion / amber-gold
// inner folds. Dark facets fall to near-black => transparent on additive optics, so crisp creases read as light/shadow.
import { clamp01, lerp } from "../Sculpt3DHelpers";
import type { Light3D } from "../Sculpt3DHelpers";

export const NB = 8;
/** Bands. *_P = outer paper face, *_F = inner fold face, *_GLOW = luminous crease, STAR = white-gold, GOLD = amber leaf. */
export const ICE_P = 0, ICE_F = 1, ICE_GLOW = 2, STAR = 3, FIRE_GLOW = 4, FIRE_F = 5, FIRE_P = 6, GOLD = 7;
export const T = (b: number): number => (b + 0.5) / NB;

type RGB = [number, number, number];
const BANDS: { c0: RGB; c1: RGB; c2: RGB; glow: boolean }[] = [
  { c0: [0.015, 0.025, 0.045], c1: [0.33, 0.44, 0.56], c2: [0.74, 0.82, 0.92], glow: false }, // ICE_P  frost-ivory washi
  { c0: [0.0, 0.02, 0.08], c1: [0.1, 0.4, 0.92], c2: [0.5, 0.83, 1.0], glow: false },        // ICE_F  glacier-blue inner fold
  { c0: [0.2, 0.6, 0.95], c1: [0.45, 0.86, 1.0], c2: [0.86, 1.0, 1.0], glow: true },         // ICE_GLOW crease light
  { c0: [0.72, 0.6, 0.42], c1: [1.0, 0.9, 0.7], c2: [1.0, 1.0, 0.95], glow: true },          // STAR white-gold
  { c0: [0.95, 0.36, 0.08], c1: [1.0, 0.62, 0.2], c2: [1.0, 0.92, 0.62], glow: true },       // FIRE_GLOW crease light
  { c0: [0.07, 0.0, 0.0], c1: [0.9, 0.15, 0.05], c2: [1.0, 0.52, 0.2], glow: false },        // FIRE_F vermilion inner fold
  { c0: [0.045, 0.022, 0.008], c1: [0.6, 0.43, 0.25], c2: [0.94, 0.82, 0.62], glow: false }, // FIRE_P cream parchment
  { c0: [0.07, 0.035, 0.0], c1: [0.92, 0.55, 0.1], c2: [1.0, 0.86, 0.42], glow: false },     // GOLD amber leaf
];
function mixC(a: RGB, b: RGB, t: number): RGB { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function bandColor(b: number, s: number): RGB {
  const B = BANDS[b];
  if (B.glow) { const k = 0.5 + 0.5 * s; const c = s < 0.6 ? mixC(B.c0, B.c1, s / 0.6) : mixC(B.c1, B.c2, (s - 0.6) / 0.4); return [c[0] * k, c[1] * k, c[2] * k]; }
  if (s < 0.5) return mixC(B.c0, B.c1, s / 0.5);
  if (s < 0.86) return mixC(B.c1, B.c2, (s - 0.5) / 0.36);
  return mixC(B.c2, [1, 1, 1], (s - 0.86) / 0.14 * 0.45);  // soft paper sheen on the brightest facets
}
let lutTex: Texture | null = null;
export function origamiLUT(): Texture {
  if (lutTex) return lutTex;
  const w = 64, h = NB * 8, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const v = 1 - (j + 0.5) / h, temp = (v - 0.03) / 0.94, b = Math.max(0, Math.min(NB - 1, Math.floor(temp * NB)));
    for (let i = 0; i < w; i++) {
      const s = clamp01(((i + 0.5) / w - 0.03) / 0.94), c = bandColor(b, s), o = (j * w + i) * 4;
      data[o] = Math.round(clamp01(c[0]) * 255); data[o + 1] = Math.round(clamp01(c[1]) * 255); data[o + 2] = Math.round(clamp01(c[2]) * 255); data[o + 3] = 255;
    }
  }
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  lutTex = t;
  return t;
}
export const LIGHT: Light3D = { dir: [-0.5, -0.62, 0.6], ambient: 0.2, rim: 0.55 };

/** Side palette: outer paper, inner fold, crease glow, accent. */
export type Pal = { p: number; f: number; g: number; a: number };
export const FROST: Pal = { p: ICE_P, f: ICE_F, g: ICE_GLOW, a: STAR };
export const EMBER: Pal = { p: FIRE_P, f: FIRE_F, g: FIRE_GLOW, a: GOLD };
