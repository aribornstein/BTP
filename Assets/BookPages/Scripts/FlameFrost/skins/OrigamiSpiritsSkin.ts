// Variant F — "Origami Spirits: Frost Swan & Fire Phoenix". 100% volumetric 3D, zero atlas / zero 2D cards.
// The trigger is a paper book, so Level 3 becomes illuminated folded-paper sculpture: razor faceted polygons with
// luminous fold creases. Trapped: an Ice Woman coiled by a crystalline origami Ice Serpent (left), a Fire Woman caged
// by a winged origami Ember Wyrm (right), a zig-zag pleated wall on the spine. Freed (s.freed latches): serpent and
// wyrm uncoil and unfold into a Frost Swan and a Fire Phoenix whose inner wingtips meet in a crystalline starburst;
// the pleated wall fans flat into a stepped origami bridge and both women ascend above it with unfolded capes.
// Lens Studio runtime APIs only. Pure function of FF3DState + dt. Local space = cm, +Z up, figures face -Y.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc3D, addSculptedWoman3D, addTube, addFacetedCrystal, addOrigamiFacet, revolveRings, spawn3D, clamp01, lerp } from "./Sculpt3DHelpers";
import type { P3, Light3D, ArmPose, WomanPose } from "./Sculpt3DHelpers";
import type { Spawned } from "./SkinHelpers";

// ------------------------------------------------------------------ palette: one custom LUT, 7 temperature bands
// u = face shade (0..1), v = band. Dark facets fall to near-black => transparent on additive optics.
const NB = 7;
const ICE = 0, ICE_X = 1, ICE_GLOW = 2, STAR = 3, FIRE_GLOW = 4, FIRE_X = 5, FIRE = 6;
const T = (b: number): number => (b + 0.5) / NB;
type RGB = [number, number, number];
const BANDS: { c0: RGB; c1: RGB; c2: RGB; glow: boolean }[] = [
  { c0: [0.015, 0.05, 0.08], c1: [0.26, 0.64, 0.8], c2: [0.78, 0.96, 1.0], glow: false },   // ICE paper: porcelain cyan
  { c0: [0.0, 0.03, 0.12], c1: [0.1, 0.42, 0.98], c2: [0.55, 0.9, 1.0], glow: false },      // ICE crystal: deep glacier blue
  { c0: [0.2, 0.62, 0.95], c1: [0.45, 0.88, 1.0], c2: [0.85, 1.0, 1.0], glow: true },       // ICE glow crease
  { c0: [0.75, 0.62, 0.42], c1: [1.0, 0.9, 0.7], c2: [1.0, 1.0, 0.95], glow: true },        // STAR white-gold
  { c0: [0.95, 0.36, 0.08], c1: [1.0, 0.62, 0.2], c2: [1.0, 0.92, 0.62], glow: true },      // FIRE glow crease
  { c0: [0.09, 0.0, 0.01], c1: [0.9, 0.13, 0.06], c2: [1.0, 0.6, 0.14], glow: false },      // FIRE crystal: crimson-orange
  { c0: [0.09, 0.025, 0.005], c1: [0.96, 0.44, 0.13], c2: [1.0, 0.82, 0.5], glow: false },  // FIRE paper: amber
];
function mixC(a: RGB, b: RGB, t: number): RGB { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function bandColor(b: number, s: number): RGB {
  const B = BANDS[b];
  if (B.glow) { const k = 0.5 + 0.5 * s; const c = s < 0.6 ? mixC(B.c0, B.c1, s / 0.6) : mixC(B.c1, B.c2, (s - 0.6) / 0.4); return [c[0] * k, c[1] * k, c[2] * k]; }
  if (s < 0.5) return mixC(B.c0, B.c1, s / 0.5);
  if (s < 0.86) return mixC(B.c1, B.c2, (s - 0.5) / 0.36);
  return mixC(B.c2, [1, 1, 1], (s - 0.86) / 0.14 * 0.75);   // specular spike on the brightest facets
}
let lutTex: Texture | null = null;
function origamiLUT(): Texture {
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
const LIGHT: Light3D = { dir: [-0.5, -0.62, 0.6], ambient: 0.2, rim: 0.55 };

// ------------------------------------------------------------------ small vector kit
const v3add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const v3sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const v3mul = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
const v3dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const v3cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function v3norm(a: P3): P3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function v3lerp(a: P3, b: P3, t: number): P3 { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const backOut = (t: number): number => { const c = 1.6, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

// ------------------------------------------------------------------ origami primitives
/** Octahedral folded vertebra along tangent t (8 tris). */
function diamond(acc: MeshAcc3D, c: P3, t: P3, L: number, rw: number, rh: number): void {
  let up: P3 = [0, 0, 1];
  if (Math.abs(v3dot(t, up)) > 0.92) up = [0, -1, 0];
  const s = v3norm(v3cross(t, up)), u = v3cross(s, t);
  const f = v3add(c, v3mul(t, L / 2)), b = v3add(c, v3mul(t, -L / 2));
  const e: P3[] = [v3add(c, v3mul(u, rh)), v3add(c, v3mul(s, rw)), v3add(c, v3mul(u, -rh * 0.6)), v3add(c, v3mul(s, -rw))];
  for (let k = 0; k < 4; k++) { acc.tri3(f, e[k], e[(k + 1) % 4], c); acc.tri3(b, e[(k + 1) % 4], e[k], c); }
}
/** Glowing crease beam between two points (3-sided, 12 tris). */
function crease(acc: MeshAcc3D, a: P3, b: P3, r: number, band: number): void {
  acc.with(null, () => addTube(acc, [a, b], r, 3), undefined, T(band));
}
function crystal(acc: MeshAcc3D, base: P3, tip: P3, r: number, sides: number, band: number): void {
  acc.with(null, () => addFacetedCrystal(acc, base, tip, r, sides), undefined, T(band));
}
function facet(acc: MeshAcc3D, p0: P3, p1: P3, p2: P3, p3: P3, fold: number, band: number): void {
  acc.with(null, () => addOrigamiFacet(acc, p0, p1, p2, p3, fold), undefined, T(band));
}
/** Coil path around the local Z axis. phaseTop = angle at the top end; dir = winding sense. */
function coilPath(n: number, turns: number, phaseTop: number, dir: number, r0: number, r1: number, z0: number, z1: number, pow: number, squash: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), th = phaseTop + dir * Math.PI * 2 * turns * (t - 1), r = lerp(r0, r1, t);
    out.push([Math.cos(th) * r, Math.sin(th) * r * squash, z0 + (z1 - z0) * Math.pow(t, pow)]);
  }
  return out;
}
function tangentAt(p: P3[], i: number): P3 { return v3norm(v3sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])); }

/**
 * Folded feather wing: leading edge root -> root+span (arched), trailing feathers along `droop`. Main panels + covert
 * row + primary crystal tips + luminous leading crease. ~130-170 tris.
 */
function featherWing(acc: MeshAcc3D, root: P3, span: P3, droop: P3, chord: number, K: number, band: number, coverBand: number, glowBand: number, arch: number): void {
  const sd = v3norm(span), dz = v3norm(droop);
  let up = v3sub([0, 0, 1], v3mul(sd, sd[2])); up = v3norm(up);
  const lead = (k: number): P3 => v3add(v3add(root, v3mul(span, k / K)), v3mul(up, Math.sin(Math.PI * k / K) * arch));
  const ch = (k: number): number => chord * (1 - 0.6 * k / K) * (k % 2 ? 0.86 : 1);
  const trail = (k: number): P3 => v3add(v3add(lead(k), v3mul(dz, ch(k))), v3mul(sd, 0.12 * chord * k / K));
  const mid = (k: number): P3 => v3add(lead(k), v3mul(dz, ch(k) * 0.42));
  const toward: P3 = [0, -0.16, 0.05];
  const lp: P3[] = [];
  for (let k = 0; k < K; k++) {
    facet(acc, lead(k), lead(k + 1), trail(k + 1), trail(k), (k % 2 ? -1 : 1) * chord * 0.12, band);
    facet(acc, v3add(lead(k), toward), v3add(lead(k + 1), toward), v3add(mid(k + 1), toward), v3add(mid(k), toward), (k % 2 ? 1 : -1) * chord * 0.06, coverBand);
    const tp = trail(k + 1);
    crystal(acc, v3sub(tp, v3mul(dz, 0.25)), v3add(v3add(tp, v3mul(dz, ch(k + 1) * 0.45)), v3mul(sd, 0.3)), 0.13, 3, k % 2 ? glowBand : band);
  }
  for (let k = 0; k <= K; k++) lp.push(lead(k));
  acc.with(null, () => addTube(acc, lp, 0.075, 3), undefined, T(glowBand));
}

/** Pleated origami over-skirt: n folded kite panels flaring from the waist (4 tris each). Unit-figure space. */
function foldedOverskirt(acc: MeshAcc3D, n: number, waistZ: number, hemR: number, band: number, glowBand: number): void {
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2 + Math.PI / n, da = Math.PI / n * 0.95, rt = 0.07, ry = 0.85;
    const tl: P3 = [Math.cos(a - da) * rt, Math.sin(a - da) * rt * ry, waistZ], tr: P3 = [Math.cos(a + da) * rt, Math.sin(a + da) * rt * ry, waistZ];
    const br: P3 = [Math.cos(a + da) * hemR, Math.sin(a + da) * hemR * ry, 0.03], bl: P3 = [Math.cos(a - da) * hemR, Math.sin(a - da) * hemR * ry, 0.03];
    const tipR = hemR * 1.12, tip: P3 = [Math.cos(a) * tipR, Math.sin(a) * tipR * ry, 0.0];
    // kite: upper fold panel + a pointed hem tip
    acc.with(null, () => addOrigamiFacet(acc, tl, tr, br, bl, (k % 2 ? 0.035 : -0.015)), undefined, T(band));
    acc.tri3(bl, br, tip, [0, 0, 0.15], T(k % 2 ? glowBand : band));
  }
}

type WomanBuild = { pose: WomanPose; H: number; hair: "long" | "crown" | "updo"; lean: number; head: number; arms: { left: Partial<ArmPose>; right: Partial<ArmPose> }; band: number; accent: number; glow: number; flare: number; fire: boolean };
/** Heroic origami woman at local origin (feet), facing -Y: helper body + folded lily over-skirt, crown spires, collar. */
function buildWoman(acc: MeshAcc3D, w: WomanBuild): void {
  acc.temp = T(w.band);
  addSculptedWoman3D(acc, { base: [0, 0, 0], height: w.H, pose: w.pose, hair: w.hair, lean: w.lean, headTilt: w.head, flare: w.flare, pleats: 6, arms: w.arms, light: LIGHT });
  const wz = 0.4, leanR = w.lean * Math.PI / 180;
  acc.with({ scale: w.H }, () => {
    foldedOverskirt(acc, 8, wz - 0.03, 0.2 * w.flare * 1.18, w.accent, w.glow);
    acc.with({ pos: [0, 0, wz], rotX: leanR }, () => {
      const hz = 0.455;
      if (w.fire) { // angular flame crown: 5 swept faceted spikes
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI / 2 + (k - 2) * 0.5, r0 = 0.045, r1 = 0.07 + (k % 2) * 0.01;
          crystal(acc, [Math.cos(a) * r0, Math.sin(a) * r0 * 0.9, hz + 0.06], [Math.cos(a) * r1, Math.sin(a) * r1 + 0.02, hz + 0.17 + (k === 2 ? 0.07 : k % 2 ? 0.02 : 0.045)], 0.014, 3, k === 2 ? FIRE_GLOW : FIRE_X);
        }
      } else { // ice tiara: three tall crystal spires over the helper crown
        for (let k = -1; k <= 1; k++) crystal(acc, [k * 0.03, -0.035, hz + 0.07], [k * 0.05, -0.04, hz + 0.2 + (k === 0 ? 0.08 : 0)], 0.012, 3, k === 0 ? ICE_GLOW : ICE_X);
      }
      // folded origami collar: two creased lapels at the neckline
      for (const s of [-1, 1]) facet(acc, [s * 0.01, -0.045, 0.29], [s * 0.1, -0.02, 0.3], [s * 0.075, -0.05, 0.2], [s * 0.02, -0.055, 0.22], 0.008, w.accent);
    });
  }, LIGHT);
}
/** Unfolded origami cape (two folded wing panels from the shoulders, behind the body). Origin = shoulder centre. */
function buildCape(acc: MeshAcc3D, H: number, lean: number, band: number, glow: number): P3 {
  const leanR = lean * Math.PI / 180, wz = 0.4, sh: P3 = [0, 0.03, 0.27];
  const S: P3 = [0, (sh[1] * Math.cos(leanR) - sh[2] * Math.sin(leanR)) * H, (wz + sh[1] * Math.sin(leanR) + sh[2] * Math.cos(leanR)) * H];
  // cm-space (not scaled) so crease beams / feather tips keep their real thickness
  acc.with({ pos: [-S[0], -S[1], -S[2]] }, () => acc.with({ pos: [0, 0, wz * H], rotX: leanR }, () => {
    for (const s of [-1, 1]) {
      const root: P3 = [s * 0.05 * H, 0.06 * H, 0.27 * H];
      featherWing(acc, root, [s * 0.2 * H, 0.16 * H, -0.06 * H], [s * 0.12, 0.3, -1], 0.36 * H, 4, band, band, glow, 0.12);
    }
  }), LIGHT);
  return S;
}

/** Folded lotus float under a freed woman: two rings of creased kite petals (8 + 8, 4 tris each) + glowing rim. */
function buildLotus(acc: MeshAcc3D, outer: number, inner: number, glow: number): void {
  acc.light = LIGHT;
  for (let ring = 0; ring < 2; ring++) {
    const n = 8, r0 = 0.25, r1 = ring ? 1.15 : 1.75, lift = ring ? 0.55 : 0.3, ph = ring ? Math.PI / 8 : 0;
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + ph, da = Math.PI / n * 0.9, at = (b: number, r: number, z: number): P3 => [Math.cos(b) * r, Math.sin(b) * r, z];
      facet(acc, at(a - da * 0.5, r0, 0), at(a - da, r1 * 0.62, lift * 0.45), at(a, r1, lift), at(a + da, r1 * 0.62, lift * 0.45), ring ? 0.07 : -0.09, ring ? inner : outer);
    }
  }
  const rim: P3[] = [];
  for (let k = 0; k <= 16; k++) { const a = k / 16 * Math.PI * 2, r = k % 2 ? 1.2 : 1.55; rim.push([Math.cos(a) * r, Math.sin(a) * r, 0.18]); }
  acc.with(null, () => addTube(acc, rim, 0.04, 3), undefined, T(glow));
}

// ------------------------------------------------------------------ prisons (trapped)
/** Ice serpent coiled around the local Z axis (centre of the ice woman). */
function buildSerpent(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  const n = 44, path = coilPath(n, 1.5, Math.PI / 2, 1, 3.7, 2.5, 0.45, 9.0, 1.7, 0.86);
  // rearing neck: from the top coil (behind her) up and out to the outer side, head facing the viewer
  const neck: P3[] = [[-0.9, 1.6, 9.6], [-1.8, 0.9, 10.1], [-2.3, 0.1, 10.25]];
  const all = path.concat(neck);
  for (let i = 0; i < all.length; i++) {
    const t = i / (all.length - 1), r = 0.2 + 0.52 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.25 + 0.05)), 0.55);
    const tg = tangentAt(all, i), seg = i < all.length - 1 ? Math.hypot(...v3sub(all[i + 1], all[i])) : 0.8;
    acc.with(null, () => diamond(acc, all[i], tg, seg * 1.45, r * 1.05, r * 1.15), undefined, T(ICE_X));
    if (i % 2 === 0 && i > 1 && i < all.length - 1) { // crystalline dorsal fins, swept back
      const base = v3add(all[i], [0, 0, r * 0.7]);
      crystal(acc, base, v3add(v3add(base, [0, 0, 0.55 + r * 1.2]), v3mul(tg, -0.45)), r * 0.32, 3, i % 4 ? ICE_X : ICE_GLOW);
    }
  }
  // crystal head: wedge skull + open jaw + swept horns, facing -Y and slightly inward
  const hb: P3 = [-2.3, 0.1, 10.25], f = v3norm([0.35, -1, -0.25]), side = v3norm(v3cross(f, [0, 0, 1])), up = v3cross(side, f);
  crystal(acc, hb, v3add(hb, v3mul(f, 1.6)), 0.55, 4, ICE_X);
  crystal(acc, v3sub(hb, v3mul(up, 0.2)), v3add(v3add(hb, v3mul(f, 1.25)), v3mul(up, -0.75)), 0.28, 3, ICE);
  for (const s of [-1, 1]) crystal(acc, v3add(v3add(hb, v3mul(side, s * 0.3)), v3mul(up, 0.3)), v3add(v3add(v3add(hb, v3mul(f, -1.2)), v3mul(up, 1.0)), v3mul(side, s * 0.6)), 0.13, 3, ICE_GLOW);
  for (const s of [-1, 1]) crystal(acc, v3add(v3add(hb, v3mul(f, 0.7)), v3add(v3mul(side, s * 0.28), v3mul(up, 0.2))), v3add(v3add(hb, v3mul(f, 0.95)), v3add(v3mul(side, s * 0.42), v3mul(up, 0.3))), 0.07, 3, STAR); // eyes
}
/** Ember wyrm: coil + flame fins + two swept origami wings curving around the fire woman + hawk head. */
function buildWyrm(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  const n = 38, path = coilPath(n, 1.25, Math.PI / 2, -1, 3.4, 2.5, 0.45, 8.2, 1.5, 0.86);
  const neck: P3[] = [[1.0, 1.7, 8.9], [1.9, 1.0, 9.6], [2.3, 0.2, 9.9]];
  const all = path.concat(neck);
  for (let i = 0; i < all.length; i++) {
    const t = i / (all.length - 1), r = 0.2 + 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.05)), 0.55);
    const tg = tangentAt(all, i), seg = i < all.length - 1 ? Math.hypot(...v3sub(all[i + 1], all[i])) : 0.8;
    acc.with(null, () => diamond(acc, all[i], tg, seg * 1.45, r * 1.1, r * 1.0), undefined, T(FIRE_X));
    if (i % 2 === 1 && i < all.length - 2) { // flame fins: tall, curling backward
      const base = v3add(all[i], [0, 0, r * 0.6]);
      crystal(acc, base, v3add(v3add(base, [0, 0, 0.8 + r * 1.4]), v3mul(tg, -0.7)), r * 0.36, 4, i % 4 === 1 ? FIRE_GLOW : FIRE_X);
    }
  }
  // two sheltering wings from the upper coil behind her, sweeping round to the front sides
  for (const s of [-1, 1]) {
    const K = 7, lead: P3[] = [], trail: P3[] = [];
    for (let k = 0; k <= K; k++) {
      const u = k / K, th = Math.PI / 2 + s * 2.25 * u, r = lerp(2.2, 3.9, Math.pow(u, 0.7)), z = lerp(8.3, 6.6, u) + Math.sin(Math.PI * u) * 1.1;
      lead.push([Math.cos(th) * r, Math.sin(th) * r * 0.86, z]);
      const ch = lerp(2.4, 1.3, u) * (k % 2 ? 0.82 : 1);
      trail.push([Math.cos(th) * (r + 0.5), Math.sin(th) * (r + 0.5) * 0.86, z - ch]);
    }
    for (let k = 0; k < K; k++) {
      facet(acc, lead[k], lead[k + 1], trail[k + 1], trail[k], (k % 2 ? -0.28 : 0.28), k % 2 ? FIRE_X : FIRE);
      crystal(acc, v3add(trail[k + 1], [0, 0, 0.3]), v3add(trail[k + 1], [0, 0, -0.95]), 0.14, 3, k % 2 ? FIRE_GLOW : FIRE_X);
    }
    acc.with(null, () => addTube(acc, lead, 0.08, 3), undefined, T(FIRE_GLOW));
  }
  // hawk head: short skull, hooked beak, flame crest
  const hb: P3 = [2.3, 0.2, 9.9], f = v3norm([-0.35, -1, -0.15]), side = v3norm(v3cross(f, [0, 0, 1])), up = v3cross(side, f);
  crystal(acc, v3sub(hb, v3mul(f, 0.3)), v3add(hb, v3mul(f, 0.9)), 0.55, 5, FIRE);
  crystal(acc, v3add(hb, v3mul(f, 0.6)), v3add(v3add(hb, v3mul(f, 1.55)), v3mul(up, -0.5)), 0.24, 3, FIRE_GLOW);
  for (let k = 0; k < 3; k++) crystal(acc, v3add(hb, v3mul(up, 0.35)), v3add(v3add(v3add(hb, v3mul(f, -1.0 - k * 0.3)), v3mul(up, 1.0 + k * 0.35)), v3mul(side, (k - 1) * 0.5)), 0.13, 3, k === 1 ? FIRE_GLOW : FIRE_X);
  for (const s of [-1, 1]) crystal(acc, v3add(v3add(hb, v3mul(f, 0.4)), v3add(v3mul(side, s * 0.4), v3mul(up, 0.18))), v3add(v3add(hb, v3mul(f, 0.62)), v3add(v3mul(side, s * 0.5), v3mul(up, 0.26))), 0.07, 3, STAR);
}
/**
 * Miura-style zig-zag pleated wall on the spine: an accordion (x alternates per column) whose middle crease row is
 * shifted in y, so every cell breaks into two triangles - alternating frost-cyan / molten-orange - with a serrated
 * crest of folded peaks and luminous creases on every fold line.
 */
function buildWall(acc: MeshAcc3D, glow: MeshAcc3D): void {
  acc.light = LIGHT; glow.light = LIGHT;
  const NF = 14, Y = 5.6, A = 0.95;
  const P = (k: number, r: number): P3 => {
    const yk = lerp(-Y, Y, k / NF), f = 1 - 0.3 * Math.pow(Math.abs(yk) / Y, 2);
    const z = r === 0 ? 0.08 : r === 1 ? 1.5 * f : (k % 2 ? 4.4 : 2.5) * f;          // serrated crest: fold tips alternate high / low
    return [(k % 2 ? A : -A) * (r === 1 ? 0.5 : 1), yk + (r === 1 ? 0.36 : 0), z];
  };
  for (let k = 0; k < NF; k++) {
    for (let r = 0; r < 2; r++) {
      // hue by k % 4 so the strips facing any one viewpoint (every other strip) still alternate frost / molten
      const a = P(k, r), b = P(k + 1, r), c = P(k + 1, r + 1), d = P(k, r + 1), hot = (k % 4) >= 2;
      acc.tri3(a, b, c, undefined, T(hot ? (r ? FIRE : FIRE_X) : (r ? ICE : ICE_X)));
      acc.tri3(a, c, d, undefined, T(hot ? (r ? FIRE_X : FIRE) : (r ? ICE_X : ICE)));
    }
    const gb = k % 2 ? FIRE_GLOW : ICE_GLOW;
    crease(glow, P(k, 2), P(k + 1, 2), 0.05, gb);
    crease(glow, P(k, 1), P(k + 1, 1), 0.035, STAR);
  }
  for (let k = 0; k <= NF; k++) {
    const gb = k % 2 ? FIRE_GLOW : ICE_GLOW;
    crease(glow, P(k, 0), P(k, 1), 0.045, gb); crease(glow, P(k, 1), P(k, 2), 0.045, gb);
  }
}

// ------------------------------------------------------------------ freed forms
/** Stepped origami bridge across the spine (x -7.7..7.7). Returns the top height function. */
function bridgeTop(x: number): number { return 0.5 + 2.6 * Math.pow(Math.cos(Math.PI / 2 * Math.min(1, Math.abs(x) / 8.2)), 1.3); }
function buildBridge(acc: MeshAcc3D, glow: MeshAcc3D): void {
  acc.light = LIGHT; glow.light = LIGHT;
  const N = 11, X0 = -7.7, W = 15.4 / N, ya = -2.1, yb = 1.3;
  for (let i = 0; i < N; i++) {
    const xa = X0 + i * W, xb = xa + W, xc = (xa + xb) / 2, h = bridgeTop(xc), z0 = 0.08;
    const band = xc < -0.8 ? (i % 2 ? ICE_X : ICE) : xc > 0.8 ? (i % 2 ? FIRE_X : FIRE) : STAR;
    const gb = xc < -0.8 ? ICE_GLOW : xc > 0.8 ? FIRE_GLOW : STAR;
    const ins: P3 = [xc, (ya + yb) / 2, h / 2];
    // folded top + folded front riser; plain back; side walls only where the step stands proud of its neighbour
    facet(acc, [xa, ya, h], [xb, ya, h], [xb, yb, h], [xa, yb, h], 0.16, band);
    const riser = xc < -0.8 ? ICE_X : xc > 0.8 ? FIRE_X : FIRE_GLOW; // saturated risers under pale treads = crisp step read
    facet(acc, [xa, ya, z0], [xb, ya, z0], [xb, ya, h], [xa, ya, h], -0.14, riser);
    const hl = i > 0 ? bridgeTop(xc - W) : z0, hr = i < N - 1 ? bridgeTop(xc + W) : z0;
    acc.with(null, () => {
      acc.quad3([xa, yb, z0], [xb, yb, z0], [xb, yb, h], [xa, yb, h], ins);
      if (hl < h - 1e-3) acc.quad3([xa, ya, hl], [xa, yb, hl], [xa, yb, h], [xa, ya, h], ins);
      if (hr < h - 1e-3) acc.quad3([xb, ya, hr], [xb, yb, hr], [xb, yb, h], [xb, ya, h], ins);
    }, undefined, T(band));
    crease(glow, [xa, ya, h], [xb, ya, h], 0.055, gb);
    crease(glow, [xa, ya, z0], [xa, ya, h], 0.04, gb);
    crease(glow, [xa, ya, h], [xb, yb, h], 0.03, gb); // diagonal fold across the tread
  }
}
/** Origami bird (swan or phoenix) body at local origin, facing -Y. Wings are separate. */
function buildBirdBody(acc: MeshAcc3D, fire: boolean): void {
  acc.light = LIGHT;
  const body = fire ? FIRE : ICE, deep = fire ? FIRE_X : ICE_X, glow = fire ? FIRE_GLOW : ICE_GLOW;
  acc.with({ rotX: Math.PI / 2 }, () => revolveRings(acc, [
    { z: -1.9, rx: 0.08, ry: 0.08 }, { z: -1.1, rx: 0.6, ry: 0.55 }, { z: -0.1, rx: 1.0, ry: 0.85 }, { z: 0.9, rx: 0.85, ry: 0.75 }, { z: 1.7, rx: 0.3, ry: 0.32 },
  ], 7, (a, i) => 1 + (i === 2 ? Math.cos(a * 3.5) * 0.08 : 0), Math.PI / 7, true), undefined, T(body));
  // keel fold under the breast
  facet(acc, [-0.5, -1.2, -0.4], [0.5, -1.2, -0.4], [0.3, 0.4, -0.7], [-0.3, 0.4, -0.7], -0.35, deep);
  if (!fire) { // swan: tall S neck, folded head, amber beak
    const neck: P3[] = [[0, -1.5, 0.3], [0, -2.0, 1.4], [0, -1.6, 2.6], [0, -1.75, 3.5], [0, -2.25, 3.85]];
    acc.with(null, () => addTube(acc, neck, [0.42, 0.34, 0.27, 0.23, 0.2], 5), undefined, T(ICE));
    crystal(acc, [0, -1.95, 3.85], [0, -2.9, 3.6], 0.3, 4, ICE_X);
    crystal(acc, [0, -2.7, 3.7], [0, -3.45, 3.35], 0.12, 3, FIRE);
    crystal(acc, [0, -1.95, 3.95], [0, -1.4, 4.6], 0.14, 3, ICE_GLOW);   // folded crest
    for (const s of [-1, 1]) crystal(acc, [s * 0.35, 1.3, 0.2], [s * 0.8, 2.4, 1.2], 0.3, 3, deep);
    crystal(acc, [0, 1.4, 0.3], [0, 2.8, 1.5], 0.32, 3, glow);
  } else { // phoenix: upright neck, hooked beak, flame crest, long streamer tail
    const neck: P3[] = [[0, -1.4, 0.3], [0, -1.8, 1.3], [0, -1.9, 2.3]];
    acc.with(null, () => addTube(acc, neck, [0.45, 0.33, 0.28], 5), undefined, T(FIRE));
    crystal(acc, [0, -1.6, 2.3], [0, -2.7, 2.45], 0.38, 5, FIRE_X);
    crystal(acc, [0, -2.45, 2.45], [0, -3.2, 2.0], 0.15, 3, FIRE_GLOW);
    for (let k = 0; k < 5; k++) crystal(acc, [0, -1.7, 2.6], [(k - 2) * 0.45, -0.7 + Math.abs(k - 2) * 0.2, 3.9 - Math.abs(k - 2) * 0.35], 0.12, 3, k % 2 ? FIRE_X : FIRE_GLOW);
    for (let k = 0; k < 3; k++) {
      const s = k - 1, pts: P3[] = [[s * 0.2, 1.3, 0], [s * 0.5, 2.4, -0.9], [s * 1.1, 3.0, -2.4], [s * 1.8, 3.1, -3.9]];
      acc.with(null, () => addTube(acc, pts, [0.32, 0.24, 0.16, 0.08], 4), undefined, T(k === 1 ? FIRE_X : FIRE));
      crystal(acc, pts[3], v3add(pts[3], [s * 0.5, 0.1, -1.4]), 0.18, 3, FIRE_GLOW);
    }
  }
  for (const s of [-1, 1]) crystal(acc, fire ? [s * 0.2, -2.25, 2.6] : [s * 0.14, -2.35, 3.95], fire ? [s * 0.3, -2.45, 2.7] : [s * 0.2, -2.55, 4.0], 0.06, 3, STAR); // eyes
}
function buildStarburst(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  const dirs: P3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1], [1, 1, -1], [-1, 1, -1], [1, -1, -1], [-1, -1, -1]];
  dirs.forEach((d, i) => { const n = v3norm(d), L = i < 6 ? 2.1 : 1.3; crystal(acc, v3mul(n, 0.2), v3mul(n, L), i < 6 ? 0.2 : 0.15, 4, i % 2 ? FIRE_GLOW : ICE_GLOW); });
  acc.with({ rotZ: 0.4 }, () => diamond(acc, [0, 0, 0], [0, 0, 1], 1.4, 0.55, 0.55), undefined, T(STAR));
}
function buildSparks(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  acc.tempAt = p => T(p[0] < 0 ? ICE_GLOW : FIRE_GLOW);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + 0.2, r = 9.2 + (i % 3) * 0.7, z = 2.2 + ((i * 7) % 9) * 1.05;
    const c: P3 = [Math.cos(a) * r, Math.sin(a) * r * 0.55 + 1.2, z];
    diamond(acc, c, v3norm([Math.sin(i), Math.cos(i * 1.7), 0.8]), 0.55, 0.16, 0.2);
  }
}

// ------------------------------------------------------------------ transforms
function quatEuler(x: number, y: number, z: number): quat { // R = Rz * Ry * Rx
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2), cy = Math.cos(y / 2), sy = Math.sin(y / 2), cz = Math.cos(z / 2), sz = Math.sin(z / 2);
  return new quat(cz * cy * cx + sz * sy * sx, cz * cy * sx - sz * sy * cx, cz * sy * cx + sz * cy * sx, sz * cy * cx - cz * sy * sx);
}
function place(o: SceneObject, p: P3, rot?: P3, sc?: number | P3): void {
  const tr = o.getTransform();
  tr.setLocalPosition(new vec3(p[0], p[1], p[2]));
  if (rot) tr.setLocalRotation(quatEuler(rot[0], rot[1], rot[2]));
  if (sc !== undefined) { const s: P3 = typeof sc === "number" ? [sc, sc, sc] : sc; tr.setLocalScale(new vec3(Math.max(1e-4, s[0]), Math.max(1e-4, s[1]), Math.max(1e-4, s[2]))); }
}
function pivot(name: string, parent: SceneObject): SceneObject {
  const o = global.scene.createSceneObject(name); o.setParent(parent); o.layer = parent.layer; return o;
}

// ------------------------------------------------------------------ layout constants
const ICE_TRAP: P3 = [-6.0, 0.3, 0.1], FIRE_TRAP: P3 = [6.0, 0.3, 0.1];
const W_FREE_X = 2.95, W_FREE_Y = -0.9, W_FREE_LIFT = 1.0;
const ICE_FREE: P3 = [-W_FREE_X, W_FREE_Y, bridgeTop(W_FREE_X) + W_FREE_LIFT], FIRE_FREE: P3 = [W_FREE_X, W_FREE_Y, bridgeTop(W_FREE_X) + W_FREE_LIFT];
const SWAN_POS: P3 = [-6.8, 2.8, 7.6], PHX_POS: P3 = [9.4, 2.0, 7.9], STAR_POS: P3 = [0.4, 2.4, 10.9];
const TRANSFORM_SECONDS = 3.8;

function build(ctx: FF3DContext): FF3DModule[] {
  const root = pivot("origami spirits", ctx.parent);
  const tex = origamiLUT();
  const spawned: Spawned[] = [];
  const sp = (name: string, parent: SceneObject, acc: MeshAcc3D, order: number, tint?: number): Spawned => {
    const s = spawn3D(ctx, parent, name, acc, "paper", { texture: tex, order, tint }); spawned.push(s); return s;
  };

  // ---- women (order 5: drawn first so their faces win the depth test against anything behind them)
  const H_TRAP = 8.4, H_FREE = 6.9;
  const mkWoman = (fire: boolean, freed: boolean, parent: SceneObject): Spawned => {
    const a = new MeshAcc3D(); a.light = LIGHT;
    const band = fire ? FIRE : ICE, accent = fire ? FIRE_X : ICE_X, glow = fire ? FIRE_GLOW : ICE_GLOW;
    const outer: Partial<ArmPose> = { elevation: 150, azimuth: 12, elbow: 14 }, inner: Partial<ArmPose> = { elevation: 102, azimuth: 22, elbow: 12 };
    const w: WomanBuild = freed
      ? { pose: "triumphant", H: H_FREE, hair: fire ? "long" : "crown", lean: -7, head: fire ? 8 : -8, arms: fire ? { left: inner, right: outer } : { left: outer, right: inner }, band, accent, glow, flare: 1.0, fire }
      : fire
        ? { pose: "reaching", H: H_TRAP, hair: "long", lean: -3, head: -6, arms: { left: { elevation: 120, azimuth: 40, elbow: 30 }, right: { elevation: 70, azimuth: 55, elbow: 40 } }, band, accent, glow, flare: 1.05, fire }
        : { pose: "bound", H: H_TRAP, hair: "crown", lean: 7, head: 8, arms: { left: { elevation: 52, azimuth: 122, elbow: 70 }, right: { elevation: 46, azimuth: 128, elbow: 80 } }, band, accent, glow, flare: 1.0, fire };
    buildWoman(a, w);
    return sp((fire ? "fire" : "ice") + " woman " + (freed ? "freed" : "trapped"), parent, a, 5);
  };
  const iceP = pivot("ice woman", root), fireP = pivot("fire woman", root);
  const iceTrap = mkWoman(false, false, iceP), iceFree = mkWoman(false, true, iceP);
  const fireTrap = mkWoman(true, false, fireP), fireFree = mkWoman(true, true, fireP);
  const capeIceP = pivot("ice cape", iceP), capeFireP = pivot("fire cape", fireP);
  const ca = new MeshAcc3D(), cb = new MeshAcc3D();
  const capeIceS = buildCape(ca, H_FREE, -7, ICE_X, ICE_GLOW), capeFireS = buildCape(cb, H_FREE, -7, FIRE_X, FIRE_GLOW);
  sp("ice cape mesh", capeIceP, ca, 6); sp("fire cape mesh", capeFireP, cb, 6);
  const lotusIceP = pivot("ice lotus", iceP), lotusFireP = pivot("fire lotus", fireP);
  const la = new MeshAcc3D(), lb = new MeshAcc3D(); buildLotus(la, ICE_X, ICE, ICE_GLOW); buildLotus(lb, FIRE_X, FIRE, FIRE_GLOW);
  sp("ice lotus mesh", lotusIceP, la, 7); sp("fire lotus mesh", lotusFireP, lb, 7);

  // ---- prisons
  const serpentP = pivot("ice serpent", root), wyrmP = pivot("ember wyrm", root);
  const sa = new MeshAcc3D(); buildSerpent(sa); sp("ice serpent mesh", serpentP, sa, 12);
  const wa = new MeshAcc3D(); buildWyrm(wa); sp("ember wyrm mesh", wyrmP, wa, 12);
  const wallP = pivot("pleat wall", root);
  const wl = new MeshAcc3D(), wg = new MeshAcc3D(); buildWall(wl, wg);
  sp("pleat wall mesh", wallP, wl, 11); const wallGlow = sp("pleat wall creases", wallP, wg, 13);

  // ---- freed forms
  const bridgeP = pivot("origami bridge", root);
  const bl = new MeshAcc3D(), bg = new MeshAcc3D(); buildBridge(bl, bg);
  sp("bridge mesh", bridgeP, bl, 11); const bridgeGlow = sp("bridge creases", bridgeP, bg, 13);
  const mkBird = (fire: boolean) => {
    const p = pivot(fire ? "fire phoenix" : "frost swan", root);
    const body = new MeshAcc3D(); buildBirdBody(body, fire); sp((fire ? "phoenix" : "swan") + " body", p, body, 12);
    const s = fire ? 1 : -1, band = fire ? FIRE : ICE, deep = fire ? FIRE_X : ICE_X, glow = fire ? FIRE_GLOW : ICE_GLOW;
    const shIn: P3 = [-s * 0.75, -0.3, 0.55], shOut: P3 = [s * 0.75, -0.3, 0.55];
    const pos = fire ? PHX_POS : SWAN_POS;
    const inSpan: P3 = v3sub(v3sub(STAR_POS, pos), shIn), outSpan: P3 = fire ? [3.8, 0.8, 3.4] : [-3.8, 0.8, 3.4];
    const mkWing = (name: string, sh: P3, span: P3, droop: P3, chord: number) => {
      const wp = pivot(name, p); place(wp, sh);
      const a = new MeshAcc3D(); a.light = LIGHT;
      featherWing(a, [0, 0, 0], span, droop, chord, 6, band, deep, glow, 0.9);
      sp(name + " mesh", wp, a, 12);
      return wp;
    };
    const wIn = mkWing((fire ? "phoenix" : "swan") + " inner wing", shIn, v3mul(inSpan, 1.0), v3norm([s * 0.25, 0.35, -1]), 1.7);
    const wOut = mkWing((fire ? "phoenix" : "swan") + " outer wing", shOut, outSpan, v3norm([-s * 0.2, 0.25, -1]), 2.6);
    return { p, wIn, wOut, s };
  };
  const swan = mkBird(false), phoenix = mkBird(true);
  const starP = pivot("starburst", root);
  const st = new MeshAcc3D(); buildStarburst(st); sp("starburst mesh", starP, st, 14);
  const sparksP = pivot("origami sparks", root);
  const sk = new MeshAcc3D(); buildSparks(sk); sp("sparks mesh", sparksP, sk, 14, 0.85);

  // ---- state
  let p = 0, sawTrapped = false, lastT = 0;
  const trapIds = [serpentP, wyrmP, wallP], freeIds = [bridgeP, swan.p, phoenix.p, starP, sparksP, capeIceP, capeFireP, lotusIceP, lotusFireP];
  const apply = (t: number): void => {
    const a = smooth(0, 0.45, p), bridgeK = smooth(0.18, 0.6, p), walk = smooth(0.12, 0.72, p), birdK = smooth(0.3, 0.72, p);
    const wingK = smooth(0.45, 0.95, p), starK = clamp01((p - 0.78) / 0.22), capeK = smooth(0.55, 0.92, p), settled = smooth(0.85, 1, p);
    // prisons uncoil: spin, stretch upward, shrink away
    const trapOn = a < 0.999, freeOn = p > 0.001;
    for (const o of trapIds) o.enabled = trapOn;
    for (const o of freeIds) o.enabled = freeOn;
    const breathe = 1 + 0.015 * Math.sin(t * 1.3);
    place(serpentP, [ICE_TRAP[0] + a * 0.0, ICE_TRAP[1], a * 2.5], [0, 0, a * 2.6], [lerp(breathe, 0.08, a), lerp(breathe, 0.08, a), lerp(1, 1.5, a)]);
    place(wyrmP, [FIRE_TRAP[0], FIRE_TRAP[1], a * 2.5], [0, 0, -a * 2.6], [lerp(breathe, 0.08, a), lerp(breathe, 0.08, a), lerp(1, 1.5, a)]);
    place(wallP, [0, 0, 0], [0, 0, 0], [lerp(1, 3.2, a), lerp(1, 0.6, a), lerp(1, 0.03, a)]);
    place(bridgeP, [0, 0, 0], [0, 0, 0], [lerp(0.06, 1, bridgeK), 1, lerp(0.03, 1, bridgeK)]);
    // women ascend: trapped figure carries the motion, then the freed sculpture takes over mid-flight
    const bob = settled * 0.18;
    const iceTo: P3 = [ICE_FREE[0], ICE_FREE[1], ICE_FREE[2] + Math.sin(t * 1.4) * bob], fireTo: P3 = [FIRE_FREE[0], FIRE_FREE[1], FIRE_FREE[2] + Math.sin(t * 1.4 + 1.7) * bob];
    const arc = Math.sin(Math.PI * walk) * 1.6;
    const ip = v3lerp(ICE_TRAP, iceTo, walk), fp = v3lerp(FIRE_TRAP, fireTo, walk);
    place(iceP, [ip[0], ip[1], ip[2] + arc], [0, 0, lerp(-0.28, 0.2, walk)]);
    place(fireP, [fp[0], fp[1], fp[2] + arc], [0, 0, lerp(-0.1, -0.32, walk)]);
    const swap = walk > 0.42;
    iceTrap.object.enabled = !swap; fireTrap.object.enabled = !swap; iceFree.object.enabled = swap; fireFree.object.enabled = swap;
    const sc = swap ? 1 : lerp(1, H_FREE / H_TRAP, walk / 0.42);
    iceTrap.object.getTransform().setLocalScale(new vec3(sc, sc, sc)); fireTrap.object.getTransform().setLocalScale(new vec3(sc, sc, sc));
    place(capeIceP, capeIceS, [0, 0, 0], [capeK, lerp(0.3, 1, capeK), capeK]);
    place(capeFireP, capeFireS, [0, 0, 0], [capeK, lerp(0.3, 1, capeK), capeK]);
    const lotusK = smooth(0.4, 0.85, p);
    place(lotusIceP, [0, 0, -0.45], [0, 0, t * 0.35], lerp(0.05, 1, lotusK));
    place(lotusFireP, [0, 0, -0.45], [0, 0, -t * 0.35], lerp(0.05, 1, lotusK));
    // serpent -> swan, wyrm -> phoenix: bodies rise out of the coils, wings unfold from folded to spread
    const flap = settled * Math.sin(t * 1.6) * 0.07, hover = settled * Math.sin(t * 1.1) * 0.22;
    for (const b of [swan, phoenix]) {
      const from: P3 = b.s < 0 ? [ICE_TRAP[0], ICE_TRAP[1] + 1.5, 9.5] : [FIRE_TRAP[0], FIRE_TRAP[1] + 1.5, 8.6];
      const to = b.s < 0 ? SWAN_POS : PHX_POS, bp = v3lerp(from, to, birdK);
      place(b.p, [bp[0], bp[1], bp[2] + hover], [0, 0, b.s * (1 - birdK) * 1.2], lerp(0.15, 1, birdK));
      // folded = wings swung down against the body and compressed; spread = identity (+ gentle flap)
      place(b.wOut, [b.s * 0.75, -0.3, 0.55], [0, b.s * -(1 - wingK) * 1.9 + b.s * flap, 0], lerp(0.25, 1, wingK));
      place(b.wIn, [-b.s * 0.75, -0.3, 0.55], [0, b.s * (1 - wingK) * 1.9 - b.s * flap, 0], lerp(0.25, 1, wingK));
    }
    place(starP, STAR_POS, [0.3 * Math.sin(t * 0.5), 0, t * 0.45], starK <= 0 ? 0.0001 : backOut(starK));
    place(sparksP, [0, 0, 0], [0, 0, t * 0.05], lerp(0.4, 1, smooth(0.4, 1, p)));
    // luminous creases breathe gently
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.1);
    wallGlow.material.mainPass.baseColor = new vec4(pulse, pulse, pulse, 1);
    bridgeGlow.material.mainPass.baseColor = new vec4(pulse, pulse, pulse, 1);
  };
  apply(0);

  return [{
    update(s: FF3DState, dt: number): void {
      try {
        const t = s && typeof s.t === "number" ? s.t : lastT + (dt || 0);
        lastT = t;
        const freed = !!(s && s.freed);
        if (!freed) { sawTrapped = true; p = 0; }
        else if (!sawTrapped) p = 1;                              // opened already solved: show the settled finale
        else p = Math.min(1, p + Math.max(0, Math.min(0.1, dt || 0)) / TRANSFORM_SECONDS);
        apply(t);
      } catch (e) { /* never throw in update */ }
    },
    setVisible(v: boolean): void { root.enabled = v; },
    destroy(): void { root.destroy(); },
  }];
}

export const origamiSpiritsSkin: FF3DSkin = {
  id: "origami-spirits",
  name: "Origami Spirits — Frost Swan & Fire Phoenix",
  tagline: "Illuminated folded-paper sculpture: a crystal serpent and an ember wyrm unfold into a swan and a phoenix whose wingtips meet over a stepped paper bridge.",
  pure3d: true,
  build,
};
export default origamiSpiritsSkin;
