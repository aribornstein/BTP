// Magritte Sculpture skin: flat-shaded procedural sculpture helpers (Lens-safe: MeshAcc + ProceduralTextureProvider only).
// Everything here works in "stage" space: 1 unit = 1 cm, x right across the spread, y up the page, z out of the page.
//
// Texture orientation note: Lens and the offline preview may disagree on which procedural texture row is v = 1. Every
// directional gradient here is therefore stored along U (columns), and V is only ever used for symmetric profiles,
// so nothing can render upside down on device.
import { clamp01, lerp } from "../SkinHelpers";
import type { MeshAcc } from "../SkinHelpers";

export type V3 = [number, number, number];

export function add(a: V3, b: V3): V3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
export function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function mul(a: V3, s: number): V3 { return [a[0] * s, a[1] * s, a[2] * s]; }
export function dot(a: V3, b: V3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
export function norm(a: V3): V3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
export function mix3(a: V3, b: V3, t: number): V3 { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
export function smooth(x: number): number { const t = clamp01(x); return t * t * (3 - 2 * t); }

/** Key light from upper-left, slightly toward the reader; the reader looks down at ~50 degrees. */
export const LIGHT: V3 = norm([-0.45, -0.5, 0.74]);
export const VIEW: V3 = norm([0, -0.56, 0.83]);

// ------------------------------------------------------------------ quaternions as [w, x, y, z]

export type Q = [number, number, number, number];
export function qAxis(angle: number, x: number, y: number, z: number): Q {
  const s = Math.sin(angle / 2); return [Math.cos(angle / 2), x * s, y * s, z * s];
}
export function qMul(a: Q, b: Q): Q {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
/** Shortest rotation taking +Z onto `d`. */
export function qFromZ(d: V3): Q {
  const n = norm(d), c = n[2];
  if (c < -0.9999) return [0, 1, 0, 0];
  const w = 1 + c, x = -n[1], y = n[0], l = Math.hypot(w, x, y) || 1;
  return [w / l, x / l, y / l, 0];
}
/** Rotation whose matrix columns are the right-handed orthonormal basis a, b, n. */
export function qFromBasis(a: V3, b: V3, n: V3): Q {
  const m00 = a[0], m10 = a[1], m20 = a[2], m01 = b[0], m11 = b[1], m21 = b[2], m02 = n[0], m12 = n[1], m22 = n[2];
  const tr = m00 + m11 + m22;
  let q: Q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s]; }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

// ------------------------------------------------------------------ deterministic noise

export function hash(x: number, y: number, s: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h);
}
function vnoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash(xi, yi, s), hash(xi + 1, yi, s), u), lerp(hash(xi, yi + 1, s), hash(xi + 1, yi + 1, s), u), v);
}
function fbm(x: number, y: number, s: number): number {
  return 0.55 * vnoise(x, y, s) + 0.28 * vnoise(x * 2.1, y * 2.1, s + 3) + 0.17 * vnoise(x * 4.3, y * 4.3, s + 7);
}

// ------------------------------------------------------------------ textures (gradients along U only)

function b8(x: number): number { return Math.max(0, Math.min(255, Math.round(x * 255))); }
function tex(w: number, h: number, fill: (i: number, j: number) => [number, number, number, number]): Texture {
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = fill(i, j), o = (j * w + i) * 4;
    data[o] = b8(c[0]); data[o + 1] = b8(c[1]); data[o + 2] = b8(c[2]); data[o + 3] = b8(c[3]);
  }
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  return t;
}

/** 16 tones from `deep` (u = 0) to `bright` (u = 1); sample with toneU(k), any v. */
export function toneTexture(deep: V3, bright: V3, alpha: number = 1): Texture {
  return tex(16, 2, i => { const k = i / 15; return [lerp(deep[0], bright[0], k), lerp(deep[1], bright[1], k), lerp(deep[2], bright[2], k), alpha]; });
}
export function toneU(k: number): number { return (Math.round(clamp01(k) * 15) + 0.5) / 16; }

/**
 * Magritte sky, transposed: U = altitude (0 horizon .. 1 zenith), V = horizontal. Puffy cumulus in the "day" sky,
 * a luminous blue-hour (L'Empire des lumieres) with faint pale clouds and a few stars in the "dusk" sky.
 */
export function skyTexture(day: boolean): Texture {
  const W = 96, H = 128;
  return tex(W, H, (i, j) => {
    const alt = i / (W - 1), hor = j / (H - 1);
    const lo: V3 = day ? [0.80, 0.90, 1.0] : [0.50, 0.62, 0.86];
    const hi: V3 = day ? [0.22, 0.50, 0.95] : [0.12, 0.26, 0.62];
    const g = mix3(lo, hi, Math.pow(alt, 0.8));
    // cumulus: noise thresholded softly, flatter bottoms (Magritte clouds), denser low in the sky
    const n = fbm(hor * 5.5, alt * 3.2, day ? 11 : 23);
    const band = 0.95 - 0.35 * alt;
    const cloud = smooth((n - (day ? 0.5 : 0.56)) / 0.16) * band;
    const shade = 0.82 + 0.18 * smooth((fbm(hor * 5.5, alt * 3.2 + 0.18, day ? 11 : 23) - 0.45) / 0.3);
    const cc: V3 = day ? [shade, shade, Math.min(1, shade + 0.04)] : [0.62 * shade, 0.72 * shade, 0.9 * shade];
    let c = mix3(g, cc, cloud * (day ? 0.95 : 0.55));
    if (!day && alt > 0.45 && hash(i, j, 5) > 0.985) c = [0.95, 0.95, 1.0];
    return [c[0], c[1], c[2], 1];
  });
}

/** White ramp for Add halos: u = 0 full, u = 1 black (smooth). Tint with baseColor. */
export function rampTexture(power: number = 2): Texture {
  return tex(32, 2, i => { const k = Math.pow(1 - smooth(i / 31), power); return [k, k, k, 1]; });
}
/** Soft radial glow, white, black at the rim. */
export function glowTex(size: number = 64): Texture {
  return tex(size, size, (i, j) => {
    const d = Math.hypot((i + 0.5) / size * 2 - 1, (j + 0.5) / size * 2 - 1), k = Math.pow(clamp01(1 - d), 2.2);
    return [k, k, k, 1];
  });
}
/** Flame ribbon: U along the ribbon (tips fade, red at the root, gold, white-hot core), V across (symmetric). */
export function flameRibbonTexture(): Texture {
  return tex(64, 16, (i, j) => {
    const u = i / 63, x = Math.abs((j + 0.5) / 16 * 2 - 1);
    const ends = smooth(u / 0.12) * smooth((1 - u) / 0.28);
    const core = Math.pow(clamp01(1 - x), 1.6), hot = Math.pow(clamp01(1 - x * 1.6), 3);
    const r = (1.0 * core + 0.2 * hot) * ends, g = (lerp(0.30, 0.62, u) * core + 0.45 * hot) * ends, b = (0.06 * core + 0.32 * hot) * ends;
    return [r, g, b, 1];
  });
}
/** Ice band: like the flame ribbon but cold. */
export function iceRibbonTexture(): Texture {
  return tex(64, 16, (i, j) => {
    const u = i / 63, x = Math.abs((j + 0.5) / 16 * 2 - 1);
    const ends = smooth(u / 0.08) * smooth((1 - u) / 0.08);
    const core = Math.pow(clamp01(1 - x), 1.4), hot = Math.pow(clamp01(1 - x * 1.8), 3);
    return [(0.28 * core + 0.6 * hot) * ends, (0.62 * core + 0.38 * hot) * ends, (1.0 * core) * ends, 1];
  });
}
/** Glass glint: U along (fades at both ends), V across (thin gaussian). White, Add. */
export function glintTexture(): Texture {
  return tex(32, 16, (i, j) => {
    const u = i / 31, x = Math.abs((j + 0.5) / 16 * 2 - 1);
    const k = Math.sin(Math.PI * u) * Math.exp(-x * x * 9);
    return [k, k, k, 1];
  });
}

// ------------------------------------------------------------------ flat-shaded geometry

export type Shade = (n: V3) => number;
/** Pale limestone: lambert + sky fill, never below a luminous floor (no murky greys on optics). */
export const stoneShade: Shade = n => 0.34 + 0.58 * Math.max(0, dot(n, LIGHT)) + 0.14 * Math.max(0, n[2]);
/** Ice/crystal: dark body (transparent under Add), bright key facets and fresnel rims. */
export const iceShade: Shade = n => 0.05 + 0.78 * Math.pow(Math.max(0, dot(n, LIGHT)), 2.2) + 0.42 * Math.pow(1 - Math.abs(dot(n, VIEW)), 3);
export const goldShade: Shade = n => 0.15 + 0.75 * Math.pow(Math.max(0, dot(n, LIGHT)), 1.6) + 0.3 * Math.pow(1 - Math.abs(dot(n, VIEW)), 2.5);

function faceNormal(pts: V3[], centre: V3): V3 {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  let c: V3 = [0, 0, 0];
  for (const p of pts) c = add(c, mul(p, 1 / pts.length));
  if (dot(n, sub(c, centre)) < 0) n = mul(n, -1);
  return n;
}
/** One flat facet (3 or 4 points), its tone picked from the outward normal relative to `centre`. */
export function facet(acc: MeshAcc, pts: V3[], centre: V3, shade: Shade): void {
  const u = toneU(shade(faceNormal(pts, centre)));
  const ids = pts.map(p => acc.v(p[0], p[1], p[2], u, 0.5));
  for (let i = 1; i + 1 < ids.length; i++) acc.tri(ids[0], ids[i], ids[i + 1]);
}

/** Turned baluster (Magritte's bilboquet) along +z from `base`: profile [z, r] bottom..top, `sides` facets. */
export function lathe(acc: MeshAcc, base: V3, profile: [number, number][], sides: number, shade: Shade, rot: number = 0): void {
  const ring = (k: number, s: number): V3 => {
    const a = rot + s / sides * Math.PI * 2, z = profile[k][0], r = profile[k][1];
    return [base[0] + Math.cos(a) * r, base[1] + Math.sin(a) * r, base[2] + z];
  };
  for (let k = 0; k + 1 < profile.length; k++) {
    const cz = (profile[k][0] + profile[k + 1][0]) / 2, centre: V3 = [base[0], base[1], base[2] + cz];
    for (let s = 0; s < sides; s++) {
      const a = ring(k, s), b = ring(k, s + 1), c = ring(k + 1, s + 1), d = ring(k + 1, s);
      if (profile[k][1] < 1e-4) facet(acc, [a, c, d], centre, shade);
      else if (profile[k + 1][1] < 1e-4) facet(acc, [a, b, c], centre, shade);
      else facet(acc, [a, b, c, d], centre, shade);
    }
  }
}

/** Axis-aligned box, 12 tris. */
export function box(acc: MeshAcc, c: V3, hx: number, hy: number, hz: number, shade: Shade): void {
  const p = (sx: number, sy: number, sz: number): V3 => [c[0] + sx * hx, c[1] + sy * hy, c[2] + sz * hz];
  const faces: V3[][] = [
    [p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], [p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), p(1, -1, -1)],
    [p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)], [p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)],
    [p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)], [p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)],
  ];
  for (const f of faces) facet(acc, f, c, shade);
}

/** Razor crystal along +z centred on the origin: pointed both ends, `sides` facets, 4 * sides tris. */
export function crystal(acc: MeshAcc, len: number, rad: number, sides: number, shade: Shade, seed: number = 0): void {
  const z0 = -len / 2, z1 = -len / 2 + 0.2 * len, z2 = len / 2 - 0.32 * len, z3 = len / 2;
  const ring = (z: number, r: number, s: number): V3 => {
    const a = s / sides * Math.PI * 2 + seed;
    const wob = 1 + 0.18 * (hash(s, seed * 10, 3) - 0.5);
    return [Math.cos(a) * r * wob, Math.sin(a) * r * wob, z];
  };
  const bot: V3 = [0, 0, z0], top: V3 = [0, 0, z3], c: V3 = [0, 0, 0];
  for (let s = 0; s < sides; s++) {
    const a1 = ring(z1, rad, s), b1 = ring(z1, rad, s + 1), a2 = ring(z2, rad * 0.92, s), b2 = ring(z2, rad * 0.92, s + 1);
    facet(acc, [bot, b1, a1], c, shade);
    facet(acc, [a1, b1, b2, a2], c, shade);
    facet(acc, [a2, b2, top], c, shade);
  }
}

/** Faceted orb (bipyramid) centred on the origin, 2 * sides tris. */
export function orb(acc: MeshAcc, r: number, sides: number, shade: Shade): void {
  const top: V3 = [0, 0, r], bot: V3 = [0, 0, -r], c: V3 = [0, 0, 0];
  for (let s = 0; s < sides; s++) {
    const a = s / sides * Math.PI * 2, b = (s + 1) / sides * Math.PI * 2;
    const pa: V3 = [Math.cos(a) * r, Math.sin(a) * r, 0], pb: V3 = [Math.cos(b) * r, Math.sin(b) * r, 0];
    facet(acc, [top, pa, pb], c, shade);
    facet(acc, [bot, pb, pa], c, shade);
  }
}

/** Ribbon through 3D points with an explicit width direction per point; U along, V across (0..1). */
export function band(acc: MeshAcc, path: V3[], side: V3[], widthAt: (t: number) => number): void {
  const n = path.length, l: number[] = [], r: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), w = widthAt(t) / 2, s = side[i];
    l.push(acc.v(path[i][0] + s[0] * w, path[i][1] + s[1] * w, path[i][2] + s[2] * w, t, 1));
    r.push(acc.v(path[i][0] - s[0] * w, path[i][1] - s[1] * w, path[i][2] - s[2] * w, t, 0));
  }
  for (let i = 0; i + 1 < n; i++) { acc.tri(l[i], r[i], r[i + 1]); acc.tri(l[i], r[i + 1], l[i + 1]); }
}
/** Width direction that keeps a ribbon facing the reader: perpendicular to the tangent and the view ray. */
export function facingSides(path: V3[]): V3[] {
  return path.map((_, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const s = cross(norm(sub(b, a)), VIEW);
    return Math.hypot(s[0], s[1], s[2]) < 1e-4 ? [1, 0, 0] as V3 : norm(s);
  });
}
/** Catmull-Rom resample of control points into `n` points. */
export function spline(ctrl: V3[], n: number): V3[] {
  const out: V3[] = [], m = ctrl.length - 1;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) * m, k = Math.min(m - 1, Math.floor(f)), t = f - k;
    const p0 = ctrl[Math.max(0, k - 1)], p1 = ctrl[k], p2 = ctrl[k + 1], p3 = ctrl[Math.min(m, k + 2)];
    const c = (a: number, b: number, cc: number, d: number) =>
      0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t);
    out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1]), c(p0[2], p1[2], p2[2], p3[2])]);
  }
  return out;
}

/** Bevelled rectangular frame (x0..x1, y0..y1) floating at height z: outer bevel, flat face, inner bevel; 24 tris. */
export function bevelFrame(acc: MeshAcc, x0: number, y0: number, x1: number, y1: number, z: number, bar: number, shade: Shade): void {
  const loops: [number, number][] = [[bar / 2, z - 0.06], [bar * 0.22, z + 0.05], [-bar * 0.22, z + 0.05], [-bar / 2, z - 0.06]];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const rect = (o: number, zz: number): V3[] => [[x0 - o, y0 - o, zz], [x1 + o, y0 - o, zz], [x1 + o, y1 + o, zz], [x0 - o, y1 + o, zz]];
  for (let k = 0; k + 1 < loops.length; k++) {
    const a = rect(loops[k][0], loops[k][1]), b = rect(loops[k + 1][0], loops[k + 1][1]);
    for (let s = 0; s < 4; s++) {
      const n = (s + 1) % 4;
      // bar centre (for outward normals) sits at the frame line below the bevel
      const mid: V3 = [(a[s][0] + a[n][0] + b[s][0] + b[n][0]) / 4, (a[s][1] + a[n][1] + b[s][1] + b[n][1]) / 4, z - 0.4];
      const toward = norm([mid[0] - cx, mid[1] - cy, 0]);
      const centre: V3 = k === 1 ? [mid[0], mid[1], z - 1] : k === 0 ? sub(mid, mul(toward, 0.5)) : add(mid, mul(toward, 0.5));
      facet(acc, [a[s], a[n], b[n], b[s]], centre, shade);
    }
  }
}
