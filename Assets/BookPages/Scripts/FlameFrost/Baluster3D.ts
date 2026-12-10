// Flame & Frost - real 3D baluster column standing up out of the spine.
//  * lathed carved-marble baluster (vase profile) with a baked, lit, vein-marbled procedural texture
//  * brass collar + hand valve wheel (rotation follows state.valve)
//  * additive heat shell that fills bottom -> top with state.flow (+ glowing front ring, spiral ribbons)
//  * meltwater: pooled teardrops that arc from the ice, spiral down the column and run to the fire;
//    wrong-way tilt stalls them, high icicles freeze them mid-run into ice beads
//  * rippling 3D water pool at the fire base that grows as water accumulates
// Plain runtime SceneObjects + MeshBuilder meshes + ProceduralTextures. No scene/asset edits.
import type { FF3DContext, FF3DModule, FF3DState } from "./FF3DTypes";

const TAU = Math.PI * 2;
const ORDER = 50;            // render order base for the transparent parts (after Jo's flat art sprites)
// Opaque, depth-writing parts draw BEFORE Jo's sprites so the painted page and the floating sprites are
// depth-tested against the solid column (correct occlusion instead of the column painting over everything).
const SOLID_ORDER = -19;
const SEGS = 16;             // radial segments of the column
const SHELL_SEGS = 12;
const SHELL_RINGS = 12;
const FILL_STEPS = 32;       // heat shell is rebuilt only when the quantised fill changes
const POOL = 40;             // droplet pool size
const DROP_SEGS = 5;
const RING_SEGS = 12;
const DISC_SEGS = 12;
const COLUMN_TEX_W = 64;
const COLUMN_TEX_H = 128;

// Column dimensions in centimetres.
const Z_TOP = 8.4;           // top of the abacus
const Z_DROP_TOP = 8.3;      // where droplets land on the cap and start running down
const Z_DROP_BOT = 0.5;
const COLLAR_Z = 5.45;
const SHELL_Z0 = 0.55;
const SHELL_Z1 = 8.2;
const ICE_DRIP_H = 3.2;      // height of the drip point above the page at the ice anchor
const P1 = 0.28;             // path phase boundaries (arc to the cap | spiral down | run along page)
const P2 = 0.8;
const DROP_R = 0.15;         // droplet bulb radius (cm)
const DR = 0.06;             // droplet offset from the column surface (cm)

type Pt = [number, number];  // (radius, z) profile point
type Ring = { r: number; z: number; v: number };

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
function c01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function num(x: number): number { return typeof x === "number" && isFinite(x) ? x : 0; }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function smooth(a: number, b: number, x: number): number {
  const t = c01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function easeOutBack(t: number): number {
  const c1 = 1.70158, c3 = c1 + 1, u = c01(t) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}
function ihash(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  let acc = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    const w = (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz);
    acc += w * ihash(xi + dx, yi + dy, zi + dz);
  }
  return acc;
}
function fbm3(x: number, y: number, z: number): number {
  return noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.15;
}

/** Column height above the page in cm (top of the abacus). Shared with Fire3D / Ice3D. */
export const COLUMN_TOP_CM = Z_TOP;

/** Page point (u, v) where the 3D column stands: on the spine, a quarter up the painted baluster.
 *  Fire3D (heat ribbon) and Ice3D (capital icicles) attach to the same column through this helper. */
export function columnAnchor(layout: { anchors: { baluster: { u: number; v0: number; v1: number } } }): { u: number; v: number } {
  const b = layout.anchors.baluster;
  return { u: b.u, v: b.v0 + (b.v1 - b.v0) * 0.25 };
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers (exported for tests; pure)
// ---------------------------------------------------------------------------------------------

/** Interleaved position(3)+uv(2) triangle soup builder. */
export class Geo {
  pos: number[] = [];
  idx: number[] = [];
  get verts(): number { return this.pos.length / 5; }
  get tris(): number { return this.idx.length / 3; }
  vert(x: number, y: number, z: number, u: number, v: number): number {
    this.pos.push(x, y, z, u, v);
    return this.pos.length / 5 - 1;
  }
  tri(a: number, b: number, c: number): void { this.idx.push(a, b, c); }
}

function catmull(pts: Pt[], splits: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < splits; k++) {
      const t = k / splits, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([Math.max(0, f(p0[0], p1[0], p2[0], p3[0])), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** The carved baluster silhouette as (radius, z) points in cm, bottom to top. */
export function columnProfile(): Pt[] {
  const plinth: Pt[] = [[1.2, 0], [1.2, 0.34], [1.04, 0.34], [1.04, 0.48], [1.15, 0.62], [1.1, 0.78], [0.86, 0.92], [0.72, 1.05]];
  const vase = catmull([[0.72, 1.05], [0.94, 1.6], [1.04, 2.4], [0.98, 3.2], [0.7, 3.95], [0.46, 4.6], [0.4, 5.1], [0.4, 5.8]], 2);
  const cup: Pt[] = [[0.4, 5.8], [0.46, 6.15], [0.66, 6.75], [0.9, 7.45], [1.0, 8.0]];
  const top: Pt[] = [[1.0, 8.0], [1.12, 8.08], [1.12, Z_TOP], [0, Z_TOP]];
  const out: Pt[] = [];
  for (const sec of [plinth, vase, cup, top]) {
    for (const p of sec) {
      const last = out[out.length - 1];
      if (!last || Math.abs(last[0] - p[0]) > 1e-9 || Math.abs(last[1] - p[1]) > 1e-9) out.push(p);
    }
  }
  return out;
}

/** Split a polyline wherever it turns sharply so carved edges stay crisp (each strip gets own texture rows). */
export function splitSharp(pts: Pt[], cosLimit = 0.5): Pt[][] {
  const strips: Pt[][] = [];
  let cur: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    cur.push(pts[i]);
    if (i < pts.length - 1) {
      const ax = pts[i][0] - pts[i - 1][0], az = pts[i][1] - pts[i - 1][1];
      const bx = pts[i + 1][0] - pts[i][0], bz = pts[i + 1][1] - pts[i][1];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la > 0 && lb > 0 && (ax * bx + az * bz) / (la * lb) < cosLimit) { strips.push(cur); cur = [pts[i]]; }
    }
  }
  strips.push(cur);
  return strips;
}

type StripInfo = {
  pts: Pt[]; len: number; cum: number[]; normals: Pt[]; // (nr, nz) per vertex
  row0: number; rows: number;
};

/** Assign texture rows to strips and compute smooth per-vertex normals. */
export function columnStrips(rowsTotal: number): StripInfo[] {
  const strips = splitSharp(columnProfile());
  const infos: StripInfo[] = strips.map(pts => {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const seg: Pt[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const dr = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1];
      const l = Math.hypot(dr, dz) || 1;
      seg.push([dz / l, -dr / l]);
    }
    const normals: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
      const nr = a[0] + b[0], nz = a[1] + b[1], l = Math.hypot(nr, nz) || 1;
      normals.push([nr / l, nz / l]);
    }
    return { pts, len: cum[cum.length - 1], cum, normals, row0: 0, rows: 2 };
  });
  const total = infos.reduce((a, s) => a + s.len, 0) || 1;
  const usable = rowsTotal - infos.length * 2;
  let cursor = 0;
  for (const s of infos) {
    s.rows = Math.max(2, Math.round(s.len / total * usable));
    s.row0 = cursor;
    cursor += s.rows + 1;
  }
  return infos;
}

function latheRings(geo: Geo, strips: Ring[][], segs: number, unit: number, u0: number, u1: number,
                    map?: (x: number, y: number, z: number) => Pt3): void {
  for (const strip of strips) {
    const base = geo.verts;
    for (const q of strip) {
      for (let j = 0; j <= segs; j++) {
        const th = TAU * j / segs;
        let x = q.r * Math.cos(th) * unit, y = q.r * Math.sin(th) * unit, z = q.z * unit;
        if (map) { const m = map(x, y, z); x = m[0]; y = m[1]; z = m[2]; }
        geo.vert(x, y, z, lerp(u0, u1, j / segs), q.v);
      }
    }
    for (let k = 0; k < strip.length - 1; k++) {
      const a = base + k * (segs + 1), b = a + segs + 1;
      const ra = strip[k].r, rb = strip[k + 1].r;
      for (let j = 0; j < segs; j++) {
        const a0 = a + j, a1 = a0 + 1, b0 = b + j, b1 = b0 + 1;
        if (ra > 1e-6) geo.tri(a0, a1, b1);
        if (rb > 1e-6) geo.tri(a0, b1, b0);
      }
    }
  }
}
type Pt3 = [number, number, number];

function simpleRings(pts: Pt[]): Ring[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1] || 1;
  return pts.map((p, i) => ({ r: p[0], z: p[1], v: cum[i] / L }));
}

function addBox(geo: Geo, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, rotZ: number, unit: number): void {
  const c = Math.cos(rotZ), s = Math.sin(rotZ);
  const base = geo.verts;
  for (let i = 0; i < 8; i++) {
    const sx = (i & 1) ? 1 : -1, sy = (i & 2) ? 1 : -1, sz = (i & 4) ? 1 : -1;
    const lx = sx * hx, ly = sy * hy;
    geo.vert((cx + lx * c - ly * s) * unit, (cy + lx * s + ly * c) * unit, (cz + sz * hz) * unit,
      0.25 + (sx + 1) * 0.25, 0.25 + (sy + 1) * 0.25);
  }
  const quads = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];
  for (const q of quads) { geo.tri(base + q[0], base + q[1], base + q[2]); geo.tri(base + q[0], base + q[2], base + q[3]); }
}

function circlePts(R: number, r: number, zc: number, n: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + TAU * i / n;
    pts.push([R + r * Math.cos(a), zc + r * Math.sin(a)]);
  }
  return pts;
}

/** Teardrop (round bottom, pointed top) of bulb radius 1 along +Z, uv inside [u0,u1]. */
export function teardropGeo(unit: number, u0: number, u1: number): Geo {
  const g = new Geo();
  const pts: Pt[] = [[0, -1], [0.77, -0.64], [0.97, 0.26], [0.42, 1.5], [0, 2.4]];
  latheRings(g, [simpleRings(pts)], DROP_SEGS, unit * DROP_R, u0, u1);
  return g;
}
/** Faceted ice bead (small crystal) of radius 1. */
export function beadGeo(unit: number, u0: number, u1: number): Geo {
  const g = new Geo();
  const pts: Pt[] = [[0, -1], [0.82, -0.5], [1, 0.12], [0.7, 0.62], [0, 1.1]];
  latheRings(g, [simpleRings(pts)], DROP_SEGS, unit * DROP_R * 1.15, u0, u1);
  return g;
}
/** Flat annulus in the XY plane (unit cm), uv.u = 0 inner .. 1 outer. */
export function annulusGeo(unit: number, inner: number, outer: number): Geo {
  const g = new Geo();
  for (let j = 0; j <= RING_SEGS; j++) {
    const th = TAU * j / RING_SEGS, c = Math.cos(th), s = Math.sin(th);
    g.vert(c * inner * unit, s * inner * unit, 0, 0, 0.5);
    g.vert(c * outer * unit, s * outer * unit, 0, 1, 0.5);
  }
  for (let j = 0; j < RING_SEGS; j++) { const a = j * 2; g.tri(a, a + 2, a + 3); g.tri(a, a + 3, a + 1); }
  return g;
}
/** Flat disc: centre + two rings, uv.u = radial fraction. */
export function discGeo(unit: number): Geo {
  const g = new Geo();
  g.vert(0, 0, 0, 0.02, 0.5);
  const radii = [0.55, 1];
  for (const r of radii) for (let j = 0; j < DISC_SEGS; j++) {
    const th = TAU * j / DISC_SEGS;
    g.vert(Math.cos(th) * r * unit, Math.sin(th) * r * unit, 0, r * 0.98, 0.5);
  }
  for (let j = 0; j < DISC_SEGS; j++) {
    const j1 = (j + 1) % DISC_SEGS;
    g.tri(0, 1 + j, 1 + j1);
    const a = 1 + j, a1 = 1 + j1, b = 1 + DISC_SEGS + j, b1 = 1 + DISC_SEGS + j1;
    g.tri(a, b, b1); g.tri(a, b1, a1);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// Procedural textures (pure -> Uint8Array RGBA)
// ---------------------------------------------------------------------------------------------

function b8(x: number): number { return Math.round(clamp(x, 0, 1) * 255); }
function put(d: Uint8Array, i: number, r: number, g: number, b: number, a: number): void {
  d[i] = b8(r); d[i + 1] = b8(g); d[i + 2] = b8(b); d[i + 3] = b8(a);
}

/** Lit, vein-marbled column texture: u = angle, v = profile strip rows. Light from upper left-front;
 *  cool frost tint on the -X (frost page) side, warm fire bounce on the +X side. */
export function bakeColumnTexture(strips: StripInfo[], W: number, H: number): Uint8Array {
  const data = new Uint8Array(W * H * 4);
  const filled = new Uint8Array(H);
  const L = [-0.45, -0.4, 0.8];
  const ll = Math.hypot(L[0], L[1], L[2]);
  L[0] /= ll; L[1] /= ll; L[2] /= ll;
  for (const s of strips) {
    for (let j = 0; j < s.rows; j++) {
      const row = s.row0 + j;
      if (row >= H) break;
      const arc = (j / (s.rows - 1)) * s.len;
      let k = 0;
      while (k < s.pts.length - 2 && s.cum[k + 1] < arc) k++;
      const seg = s.cum[k + 1] - s.cum[k] || 1, f = c01((arc - s.cum[k]) / seg);
      let nr = lerp(s.normals[k][0], s.normals[k + 1][0], f), nz = lerp(s.normals[k][1], s.normals[k + 1][1], f);
      const nl = Math.hypot(nr, nz) || 1; nr /= nl; nz /= nl;
      const z = lerp(s.pts[k][1], s.pts[k + 1][1], f);
      for (let x = 0; x < W; x++) {
        const th = TAU * x / (W - 1), c = Math.cos(th), sn = Math.sin(th);
        const nx = nr * c, ny = nr * sn;
        const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const diff = 0.42 + 0.58 * lam;
        const ao = 0.72 + 0.28 * smooth(0, 1.3, z);
        // marble veins (3D noise sampled on the cylinder => seamless around the column)
        const n = fbm3(c * 1.3 + 7, sn * 1.3 + 3, z * 0.55);
        const vein = Math.pow(1 - Math.abs(Math.sin((z * 0.85 + n * 4.2 + c * 0.9) * 2.6)), 7) * 0.5;
        const speck = (ihash(x % (W - 1), row, 5) - 0.5) * 0.04;
        let r = lerp(0.95, 0.66, vein) + speck, g = lerp(0.89, 0.58, vein) + speck, b = lerp(0.79, 0.53, vein) + speck;
        const cool = Math.max(0, -nx) * 0.24, warm = Math.max(0, nx);
        r = lerp(r, 0.78, cool); g = lerp(g, 0.89, cool); b = lerp(b, 1.0, cool);
        r = r * diff * ao + warm * 0.2; g = g * diff * ao + warm * 0.07; b = b * diff * ao + warm * 0.005;
        put(data, (row * W + x) * 4, r, g, b, 1);
      }
      filled[row] = 1;
    }
  }
  for (let row = 0; row < H; row++) {
    if (filled[row]) continue;
    const src = row > 0 ? row - 1 : 1;
    for (let i = 0; i < W * 4; i++) data[row * W * 4 + i] = data[src * W * 4 + i];
  }
  return data;
}

function bakeBrass(W: number, H: number): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1), v = y / (H - 1);
    const band = 0.5 + 0.5 * Math.cos(TAU * u * 2 - 0.9);
    const hl = Math.pow(0.5 + 0.5 * Math.cos(TAU * (u - 0.18)), 6);
    const k = 0.5 + 0.28 * band + 0.3 * hl + (ihash(x, y, 9) - 0.5) * 0.05 - 0.1 * Math.abs(v - 0.5);
    put(d, (y * W + x) * 4, 0.9 * k + 0.1 * hl, 0.66 * k + 0.1 * hl, 0.28 * k + 0.07 * hl, 1);
  }
  return d;
}

function bakeHeat(W: number, H: number): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1), v = y / (H - 1);
    const s = (((u * 3 - v * 2.2) % 1) + 1) % 1;
    const rib = Math.exp(-Math.pow((s - 0.5) / 0.15, 2));
    const base = 0.2 + 0.2 * (1 - v) + 0.12 * noise3(u * 6, v * 8, 1);
    const inten = base + rib * 0.8;
    const t = c01(rib * 1.1);
    put(d, (y * W + x) * 4, inten * lerp(1, 1, t), inten * lerp(0.5, 0.82, t), inten * lerp(0.14, 0.62, t), 1);
  }
  return d;
}

function bakeDroplet(W: number, H: number): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  const half = W / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / (H - 1);
    if (x < half) {
      const u = x / (half - 1);
      const k = c01(0.55 + 0.45 * Math.cos(TAU * u - 2.2) + 0.25 * smooth(0.55, 1, v));
      put(d, (y * W + x) * 4, lerp(0.22, 0.78, k), lerp(0.5, 0.93, k), lerp(0.82, 1, k), 0.88);
    } else {
      const u = (x - half) / (half - 1);
      const facet = Math.floor(Math.min(0.999, u) * DROP_SEGS);
      const k = 0.72 + 0.28 * ihash(facet, 3, 11) + 0.12 * smooth(0.4, 1, v);
      put(d, (y * W + x) * 4, 0.82 * k, 0.93 * k, 1.0 * Math.min(1, k + 0.05), 1);
    }
  }
  return d;
}

function bakePool(W: number, H: number): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1);
    const rim = smooth(0.78, 0.93, u) * (1 - smooth(0.93, 1, u) * 0.7);
    const k = 0.5 + 0.5 * noise3(u * 9, y * 0.7, 2);
    const r = lerp(lerp(0.16, 0.3, u), 0.9, rim) * (0.85 + 0.15 * k);
    const g = lerp(lerp(0.42, 0.6, u), 0.96, rim) * (0.85 + 0.15 * k);
    const b = lerp(lerp(0.58, 0.78, u), 1, rim);
    put(d, (y * W + x) * 4, r, g, b, lerp(lerp(0.55, 0.72, u), 0.95, rim) * (1 - smooth(0.97, 1, u) * 0.6));
  }
  return d;
}

function bakeRing(W: number, H: number): Uint8Array {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1);
    const p = Math.pow(Math.sin(Math.PI * u), 1.6);
    put(d, (y * W + x) * 4, p, p, p, p);
  }
  return d;
}

// ---------------------------------------------------------------------------------------------

export class Baluster3D implements FF3DModule {
  private readonly U: number;
  private root!: SceneObject;
  private rootT!: Transform;
  private visible = true;
  private dead = false;
  private appear = 0;
  private clock = 0;

  // geometry / tables
  private rTable: number[] = [];
  private static readonly R_STEP = 0.05;
  private colTris = 0;
  private hwTris = 0;
  private wheelTris = 0;
  private shellMaxTris = 0;
  private dropTris = 0;
  private poolTris = 0;
  private ringTris = 0;

  // parts
  private shellObj!: SceneObject;
  private shellT!: Transform;
  private shellBuilder!: MeshBuilder;
  private shellScratch: number[] = [];
  private shellVert: number[] = [0, 0, 0, 0, 0];
  private shellMat!: Material;
  private frontObj!: SceneObject;
  private frontT!: Transform;
  private frontMat!: Material;
  private wheelPivot!: SceneObject;
  private wheelObj!: SceneObject;
  private wheelT!: Transform;
  private poolObj!: SceneObject;
  private poolT!: Transform;
  private rippleObjs: SceneObject[] = [];
  private rippleTs: Transform[] = [];
  private rippleMats: Material[] = [];

  // droplets
  private dObj: SceneObject[] = [];
  private dT: Transform[] = [];
  private dVis: RenderMeshVisual[] = [];
  private waterMesh!: RenderMesh;
  private iceMesh!: RenderMesh;
  private dState = new Int8Array(POOL);   // 0 free, 1 run, 2 frozen, 3 fading
  private dIce = new Uint8Array(POOL);
  private dP = new Float32Array(POOL);
  private dSpd = new Float32Array(POOL);
  private dAge = new Float32Array(POOL);
  private dSize = new Float32Array(POOL);
  private dThr = new Float32Array(POOL);
  private dFz = new Float32Array(POOL);
  private dFt = new Float32Array(POOL);
  private dTurn = new Float32Array(POOL);
  private dA0 = new Float32Array(POOL);
  private dFade = new Float32Array(POOL);
  private dFadeRate = new Float32Array(POOL);
  private dFlat = new Float32Array(POOL);

  // anchors (cm, root-local)
  private sx = 0; private sy = 0; private sz = ICE_DRIP_H;
  private fx = 0; private fy = 0; private fz = 0.2;
  private a0 = 0;
  private px = 0; private py = 0; private pz = 0;    // place() result (cm)

  // smoothed / latched state
  private fillS = 0;
  private fillQ = -1;
  private wheelAngle = 0;
  private wheelTarget = 0;
  private glory = 0;
  private poolLevel = 0;
  private kick = 0;
  private spawnAcc = 0;
  private seed = 1234567;
  private crackLatch = 0;
  private freedLatch = false;
  private arrivals = 0;
  private maxP = 0;
  private activeCount = 0;
  private frozenCount = 0;
  private curTris = 0;

  // scratch (no per-frame allocation of vectors)
  private v3 = new vec3(0, 0, 0);
  private v3b = new vec3(0, 0, 0);
  private col = new vec4(1, 1, 1, 1);
  private axisZ = new vec3(0, 0, 1);
  private axisX = new vec3(1, 0, 0);

  private readonly ctx: FF3DContext;

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    const U = ctx.layout.cm;
    this.U = U;
    const L = ctx.layout;
    const a = L.anchors;

    // ---- profile radius lookup
    const prof = columnProfile();
    const n = Math.ceil(Z_TOP / Baluster3D.R_STEP) + 2;
    this.rTable = new Array(n).fill(0);
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, z0] = prof[i], [r1, z1] = prof[i + 1];
      const k0 = Math.floor(Math.min(z0, z1) / Baluster3D.R_STEP + 1e-9), k1 = Math.ceil(Math.max(z0, z1) / Baluster3D.R_STEP - 1e-9);
      for (let k = k0; k <= k1; k++) {
        const z = k * Baluster3D.R_STEP;
        let r: number;
        if (Math.abs(z1 - z0) < 1e-9) r = Math.max(r0, r1);
        else { const t = (z - z0) / (z1 - z0); if (t < -1e-9 || t > 1 + 1e-9) continue; r = lerp(r0, r1, c01(t)); }
        if (r > this.rTable[k]) this.rTable[k] = r;
      }
    }

    // ---- placement
    const anchor = columnAnchor(L);
    const base = L.toLocal(anchor.u, anchor.v, 0);
    this.root = global.scene.createSceneObject("Baluster3D");
    this.root.setParent(ctx.parent);
    this.root.layer = ctx.parent.layer;
    this.rootT = this.root.getTransform();
    this.rootT.setLocalPosition(new vec3(base.x, base.y, base.z));
    const iceP = L.toLocal(a.ice.u, a.ice.v, ICE_DRIP_H * U);
    const fireP = L.toLocal(a.fire.u, a.fire.v, this.fz * U);
    this.sx = (iceP.x - base.x) / U; this.sy = (iceP.y - base.y) / U; this.sz = (iceP.z - base.z) / U;
    this.fx = (fireP.x - base.x) / U; this.fy = (fireP.y - base.y) / U; this.fz = (fireP.z - base.z) / U;
    this.a0 = Math.atan2(this.sy, this.sx);

    // ---- textures + materials
    const colStrips = columnStrips(COLUMN_TEX_H);
    const marbleTex = this.tex(COLUMN_TEX_W, COLUMN_TEX_H, bakeColumnTexture(colStrips, COLUMN_TEX_W, COLUMN_TEX_H));
    const brassTex = this.tex(32, 32, bakeBrass(32, 32));
    const heatTex = this.tex(32, 64, bakeHeat(32, 64));
    const dropTex = this.tex(64, 32, bakeDroplet(64, 32));
    const poolTex = this.tex(64, 4, bakePool(64, 4));
    const ringTex = this.tex(16, 4, bakeRing(16, 4));
    const marbleMat = this.mat(marbleTex, BlendMode.Normal, true);
    const brassMat = this.mat(brassTex, BlendMode.Normal, true);
    this.shellMat = this.mat(heatTex, BlendMode.Add, false);
    this.frontMat = this.mat(ringTex, BlendMode.Add, false);
    const dropMat = this.mat(dropTex, BlendMode.Normal, false);
    const poolMat = this.mat(poolTex, BlendMode.Normal, false);

    // ---- column
    {
      const g = new Geo();
      const strips: Ring[][] = colStrips.map(s => s.pts.map((p, i) => ({
        r: p[0], z: p[1],
        v: (s.row0 + (s.cum[i] / (s.len || 1)) * (s.rows - 1) + 0.5) / COLUMN_TEX_H,
      })));
      // texture u maps 0..1 across the baked columns (centres at 0.5/W .. 1-0.5/W)
      latheRings(g, strips, SEGS, U, 0.5 / COLUMN_TEX_W, 1 - 0.5 / COLUMN_TEX_W);
      this.colTris = g.tris;
      this.part("Column", this.root, g, marbleMat, SOLID_ORDER);
    }

    // ---- brass collar + stem
    {
      const g = new Geo();
      latheRings(g, [simpleRings(circlePts(0.54, 0.16, COLLAR_Z, 6))], 12, U, 0, 1);
      latheRings(g, [simpleRings([[0, 0.3], [0.13, 0.3], [0.13, 1.25], [0, 1.25]])], 8, U, 0, 1,
        (x, y, z): Pt3 => [x, -z, y]);
      this.hwTris = g.tris;
      // lift the stem vertices (everything after the torus) to the collar height
      const torusVerts = (6 + 1) * (12 + 1);
      for (let i = torusVerts; i < g.verts; i++) g.pos[i * 5 + 2] += COLLAR_Z * U;
      this.part("Collar", this.root, g, brassMat, SOLID_ORDER + 1);
    }

    // ---- valve wheel (pivot rotated so the wheel's Z spin axis points along the stem)
    {
      this.wheelPivot = this.child("ValvePivot", this.root);
      const pt = this.wheelPivot.getTransform();
      pt.setLocalPosition(new vec3(0, -1.3 * U, COLLAR_Z * U));
      pt.setLocalRotation(quat.angleAxis(-Math.PI / 2, this.axisX));
      this.wheelObj = this.child("ValveWheel", this.wheelPivot);
      this.wheelT = this.wheelObj.getTransform();
      const g = new Geo();
      latheRings(g, [simpleRings(circlePts(0.85, 0.09, 0, 5))], 12, U, 0, 1);
      latheRings(g, [simpleRings([[0, -0.15], [0.2, -0.15], [0.2, 0.15], [0, 0.15]])], 8, U, 0, 1);
      for (let i = 0; i < 3; i++) addBox(g, 0, 0, 0, 0.85, 0.045, 0.045, i * Math.PI / 3, U);
      this.wheelTris = g.tris;
      this.attach(this.wheelObj, g, brassMat, SOLID_ORDER + 2);
    }

    // ---- heat shell (rebuilt on quantised fill) + front ring
    {
      this.shellObj = this.child("HeatShell", this.root);
      this.shellT = this.shellObj.getTransform();
      const g = new Geo();
      for (let i = 0; i <= SHELL_RINGS; i++) for (let j = 0; j <= SHELL_SEGS; j++) g.vert(0, 0, 0, j / SHELL_SEGS, i / SHELL_RINGS);
      for (let i = 0; i < SHELL_RINGS; i++) for (let j = 0; j < SHELL_SEGS; j++) {
        const a0 = i * (SHELL_SEGS + 1) + j, a1 = a0 + 1, b0 = a0 + SHELL_SEGS + 1, b1 = b0 + 1;
        g.tri(a0, a1, b1); g.tri(a0, b1, b0);
      }
      this.shellMaxTris = g.tris;
      this.shellBuilder = this.attach(this.shellObj, g, this.shellMat, ORDER + 3);
      this.shellScratch = g.pos.slice();
      this.shellObj.enabled = false;

      this.frontObj = this.child("HeatFront", this.root);
      this.frontT = this.frontObj.getTransform();
      const rg = annulusGeo(U, 0.72, 1);
      this.ringTris = rg.tris;
      this.attach(this.frontObj, rg, this.frontMat, ORDER + 4);
      this.frontObj.enabled = false;
    }

    // ---- pool + ripples at the fire base
    {
      this.poolObj = this.child("Pool", this.root);
      this.poolT = this.poolObj.getTransform();
      this.poolT.setLocalPosition(new vec3(this.fx * U, this.fy * U, this.fz * U));
      const dg = discGeo(U);
      this.poolTris = dg.tris;
      this.attach(this.poolObj, dg, poolMat, ORDER - 2);
      this.poolObj.enabled = false;
      const rg = annulusGeo(U, 0.72, 1);
      for (let i = 0; i < 3; i++) {
        const o = this.child("Ripple" + i, this.root);
        o.getTransform().setLocalPosition(new vec3(this.fx * U, this.fy * U, (this.fz + 0.03) * U));
        const m = this.mat(ringTex, BlendMode.Normal, false);
        this.attach(o, rg, m, ORDER - 1);
        o.enabled = false;
        this.rippleObjs.push(o); this.rippleTs.push(o.getTransform()); this.rippleMats.push(m);
      }
    }

    // ---- droplet pool (two shared static meshes: water teardrop / ice bead)
    {
      const wg = teardropGeo(U, 0.02, 0.48), ig = beadGeo(U, 0.52, 0.98);
      this.dropTris = Math.max(wg.tris, ig.tris);
      const wb = this.builder(wg), ib = this.builder(ig);
      this.waterMesh = wb.getMesh(); this.iceMesh = ib.getMesh();
      for (let i = 0; i < POOL; i++) {
        const o = this.child("Drop" + i, this.root);
        const v = o.createComponent("Component.RenderMeshVisual");
        v.mesh = this.waterMesh; v.mainMaterial = dropMat; v.setRenderOrder(ORDER + 5);
        o.enabled = false;
        this.dObj.push(o); this.dT.push(o.getTransform()); this.dVis.push(v);
      }
    }

    this.root.enabled = this.visible;
    this.writeShell(0);
  }

  // -------------------------------------------------------------------------------------------
  // construction helpers
  // -------------------------------------------------------------------------------------------
  private child(name: string, parent: SceneObject): SceneObject {
    const o = global.scene.createSceneObject(name);
    o.setParent(parent);
    o.layer = parent.layer;
    return o;
  }
  private tex(w: number, h: number, data: Uint8Array): Texture {
    const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
    (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
    return t;
  }
  private mat(tex: Texture, mode: BlendMode, depthWrite: boolean): Material {
    const m = this.ctx.material.clone();
    const p = m.mainPass;
    p.baseTex = tex;
    p.baseColor = new vec4(1, 1, 1, 1);
    p.blendMode = mode;
    p.depthTest = true;
    p.depthWrite = depthWrite;
    p.twoSided = true;
    return m;
  }
  private builder(g: Geo): MeshBuilder {
    const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    b.appendVerticesInterleaved(g.pos);
    b.appendIndices(g.idx);
    b.updateMesh();
    return b;
  }
  private attach(o: SceneObject, g: Geo, m: Material, order: number): MeshBuilder {
    const b = this.builder(g);
    const v = o.createComponent("Component.RenderMeshVisual");
    v.mesh = b.getMesh();
    v.mainMaterial = m;
    v.setRenderOrder(order);
    return b;
  }
  private part(name: string, parent: SceneObject, g: Geo, m: Material, order: number): SceneObject {
    const o = this.child(name, parent);
    this.attach(o, g, m, order);
    return o;
  }

  // -------------------------------------------------------------------------------------------
  // lookups / paths
  // -------------------------------------------------------------------------------------------
  private rAt(z: number): number {
    const t = this.rTable;
    const f = clamp(z, 0, Z_TOP) / Baluster3D.R_STEP, i = Math.floor(f);
    const a = t[i], b = t[Math.min(t.length - 1, i + 1)];
    return a + (b - a) * (f - i);
  }
  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Droplet path in root-local cm. Writes this.px/py/pz. */
  private place(i: number, p: number): void {
    const a0 = this.dA0[i], turn = this.dTurn[i];
    const dx = Math.cos(a0), dy = Math.sin(a0);
    if (p < P1) {
      const q = p / P1, e = q * q * (3 - 2 * q);
      const rT = this.rAt(Z_DROP_TOP) + DR;
      const tx = dx * rT, ty = dy * rT, tz = Z_DROP_TOP;
      const cx = (this.sx + tx) * 0.5, cy = (this.sy + ty) * 0.5, cz = Math.max(this.sz, tz) + 2.4;
      const w0 = (1 - e) * (1 - e), w1 = 2 * (1 - e) * e, w2 = e * e;
      this.px = w0 * this.sx + w1 * cx + w2 * tx;
      this.py = w0 * this.sy + w1 * cy + w2 * ty;
      this.pz = w0 * this.sz + w1 * cz + w2 * tz;
    } else if (p < P2) {
      const q = (p - P1) / (P2 - P1);
      const z = Z_DROP_TOP - (Z_DROP_TOP - Z_DROP_BOT) * Math.pow(q, 1.1);
      const ang = a0 + turn * TAU * q;
      const r = this.rAt(z) + DR;
      this.px = Math.cos(ang) * r; this.py = Math.sin(ang) * r; this.pz = z;
    } else {
      const q = (p - P2) / (1 - P2), e = 1 - (1 - q) * (1 - q);
      const th = a0 + turn * TAU, rb = this.rAt(Z_DROP_BOT) + DR;
      const bx = Math.cos(th) * rb, by = Math.sin(th) * rb;
      const vx = this.fx - bx, vy = this.fy - by, vl = Math.hypot(vx, vy) || 1;
      const wig = 0.28 * Math.sin(q * TAU * 1.5) * (1 - q);
      this.px = bx + vx * e - (vy / vl) * wig;
      this.py = by + vy * e + (vx / vl) * wig;
      this.pz = lerp(Z_DROP_BOT, this.fz, Math.min(1, q * 3));
    }
  }

  // -------------------------------------------------------------------------------------------
  // shell rebuild (quantised)
  // -------------------------------------------------------------------------------------------
  private writeShell(q: number): void {
    const zF = SHELL_Z0 + (SHELL_Z1 - SHELL_Z0) * q;
    const d = this.shellScratch, U = this.U;
    let w = 0;
    for (let i = 0; i <= SHELL_RINGS; i++) {
      const z = SHELL_Z0 + (zF - SHELL_Z0) * (i / SHELL_RINGS);
      const r = this.rAt(z) + 0.06;
      const vtex = (z - SHELL_Z0) / (SHELL_Z1 - SHELL_Z0);
      for (let j = 0; j <= SHELL_SEGS; j++) {
        const th = TAU * j / SHELL_SEGS;
        d[w] = Math.cos(th) * r * U; d[w + 1] = Math.sin(th) * r * U; d[w + 2] = z * U;
        d[w + 3] = j / SHELL_SEGS; d[w + 4] = vtex;
        w += 5;
      }
    }
    // Rewrite the fixed-size vertex block in place (index list never changes; no erase/append churn).
    const b = this.shellBuilder, v = this.shellVert, n = d.length / 5;
    for (let i = 0; i < n; i++) {
      const o = i * 5;
      v[0] = d[o]; v[1] = d[o + 1]; v[2] = d[o + 2]; v[3] = d[o + 3]; v[4] = d[o + 4];
      b.setVertexInterleaved(i, v);
    }
    b.updateMesh();
  }

  // -------------------------------------------------------------------------------------------
  // FF3DModule
  // -------------------------------------------------------------------------------------------
  setVisible(v: boolean): void {
    if (this.dead) return;
    if (v && !this.visible) this.appear = 0; // replay the burst out of the book
    this.visible = v;
    this.root.enabled = v;
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.root.destroy();
  }

  update(s: FF3DState, dtIn: number): void {
    if (this.dead) return;
    const dt = Math.min(0.1, Math.max(0, num(dtIn)));
    // latches first so they hold even while hidden
    const stage = Math.round(clamp(num(s.crackStage), 0, 4));
    if (stage > this.crackLatch) this.crackLatch = stage;
    if (s.freed) this.freedLatch = true;
    if (!this.visible) return;

    this.clock += dt;
    const valve = c01(num(s.valve)), flow = c01(num(s.flow)), heat = c01(num(s.heat));
    const fire = c01(num(s.fire)), water = c01(num(s.water)), melt = c01(num(s.melt));
    const icicles = c01(num(s.icicles));
    const tilt = clamp(num(s.tilt), -1, 1);
    const freed = this.freedLatch;
    const kdt = Math.min(1, dt * 5);

    // ---- burst out of the book
    this.appear = Math.min(1, this.appear + dt / 1.15);
    const e = easeOutBack(this.appear);
    this.glory += ((freed ? 1 : 0) - this.glory) * Math.min(1, dt * 1.5);
    const breathe = 1 + this.glory * 0.012 * Math.sin(this.clock * 2.4);
    this.v3.x = (0.55 + 0.45 * e) * breathe; this.v3.y = (0.55 + 0.45 * e) * breathe; this.v3.z = Math.max(0.001, e) * breathe;
    this.rootT.setLocalScale(this.v3);

    // ---- valve wheel
    this.wheelTarget = -valve * TAU * 2.6;
    this.wheelAngle += (this.wheelTarget - this.wheelAngle) * Math.min(1, dt * 9);
    this.wheelT.setLocalRotation(quat.angleAxis(this.wheelAngle, this.axisZ));

    // ---- heat shell
    const target = freed ? 1 : flow;
    this.fillS += (target - this.fillS) * kdt;
    if (Math.abs(target - this.fillS) < 0.002) this.fillS = target;
    const q = Math.round(this.fillS * FILL_STEPS) / FILL_STEPS;
    if (q !== this.fillQ) {
      this.fillQ = q;
      if (q > 0) this.writeShell(q);
      this.shellObj.enabled = q > 0;
    }
    const heatAmp = Math.max(heat, fire * 0.6, valve * 0.5);
    const inten = (0.45 + 0.55 * heatAmp) * (0.85 + 0.15 * Math.sin(this.clock * 5)) * (0.6 + 0.4 * (0.4 + fire)) + this.glory * 0.25;
    const I = Math.min(1.25, inten);
    if (q > 0) {
      this.col.x = I; this.col.y = I * (0.82 + 0.12 * this.glory); this.col.z = I * (0.56 + 0.3 * this.glory); this.col.w = 1;
      this.shellMat.mainPass.baseColor = this.col;
      this.shellT.setLocalRotation(quat.angleAxis(this.clock * (0.5 + 0.9 * flow), this.axisZ));
    }
    const front = this.fillS > 0.03 && this.fillS < 0.992;
    this.frontObj.enabled = front;
    if (front) {
      const zf = SHELL_Z0 + (SHELL_Z1 - SHELL_Z0) * this.fillS;
      const sc = this.rAt(zf) + 0.3;
      this.v3.x = sc; this.v3.y = sc; this.v3.z = 1;
      this.frontT.setLocalScale(this.v3);
      this.v3b.x = 0; this.v3b.y = 0; this.v3b.z = zf * this.U;
      this.frontT.setLocalPosition(this.v3b);
      this.col.x = I; this.col.y = I * 0.7; this.col.z = I * 0.35; this.col.w = 1;
      this.frontMat.mainPass.baseColor = this.col;
    }

    this.updateDroplets(dt, tilt, water, melt, icicles, freed);
    this.updatePool(dt, water, freed);

    // ---- stats
    let tris = this.colTris + this.hwTris + this.wheelTris + this.activeTris();
    if (this.shellObj.enabled) tris += this.shellMaxTris;
    if (this.frontObj.enabled) tris += this.ringTris;
    if (this.poolObj.enabled) tris += this.poolTris + 3 * this.ringTris;
    this.curTris = tris;
  }

  private activeTris(): number { return this.activeCount * this.dropTris; }

  private updateDroplets(dt: number, tilt: number, water: number, melt: number, icicles: number, freed: boolean): void {
    const U = this.U;
    const act = freed ? 0 : Math.max(water, melt * 0.7);
    // reach limit: wrong-way tilt / no water => droplets stall before reaching the fire
    const tiltReach = 0.3 + 0.7 * smooth(-0.1, 0.3, tilt);
    const waterReach = 0.4 + 0.6 * smooth(0, 0.12, water);
    const reach = Math.min(tiltReach, waterReach);
    const slope = 0.65 + 0.35 * smooth(-0.2, 0.4, tilt);
    const crackGrow = 1 + 0.06 * this.crackLatch;

    // spawn
    if (act > 0.01) {
      this.spawnAcc += (2 + 9 * act) * dt;
      while (this.spawnAcc >= 1) {
        this.spawnAcc -= 1;
        let i = -1;
        for (let k = 0; k < POOL; k++) if (this.dState[k] === 0) { i = k; break; }
        if (i < 0) { this.spawnAcc = 0; break; }
        this.dState[i] = 1; this.dIce[i] = 0; this.dP[i] = 0; this.dAge[i] = 0; this.dFade[i] = 1; this.dFt[i] = 0;
        this.dSpd[i] = (0.2 + 0.14 * act) * (0.8 + 0.45 * this.rnd());
        this.dSize[i] = 0.85 + 0.5 * this.rnd();
        this.dThr[i] = 0.2 + 0.65 * this.rnd();
        this.dFz[i] = 0.3 + 0.35 * this.rnd();
        this.dTurn[i] = 1.0 + 0.6 * this.rnd();
        this.dA0[i] = this.a0 + (this.rnd() - 0.5) * 0.9;
        this.dFlat[i] = 0;
        this.dVis[i].mesh = this.waterMesh;
        this.dObj[i].enabled = true;
      }
    } else this.spawnAcc = 0;

    let active = 0, frozen = 0;
    for (let i = 0; i < POOL; i++) {
      const st = this.dState[i];
      if (st === 0) continue;
      this.dAge[i] += dt;
      if (st === 1) {
        this.dP[i] += dt * this.dSpd[i] * slope * (this.dP[i] < P1 ? 1 : 1.1);
        const p = this.dP[i];
        if (p > this.maxP) this.maxP = Math.min(1, p);
        if (freed) { this.fade(i, 1.5); }
        else if (p >= 1) { this.dP[i] = 1; this.arrivals++; this.kick = Math.min(1, this.kick + 0.25); this.fade(i, 7); }
        else if (p >= reach && reach < 0.985) { this.fade(i, 2.5); }
        else if (icicles > this.dThr[i] && p > this.dFz[i] && p < 0.78) {
          this.dState[i] = 2; this.dIce[i] = 1; this.dFt[i] = 0; this.dVis[i].mesh = this.iceMesh;
        }
      } else if (st === 2) {
        this.dFt[i] += dt;
        if (freed) this.fade(i, 1.5);
        else if (icicles < this.dThr[i] - 0.25) { this.dState[i] = 1; this.dIce[i] = 0; this.dVis[i].mesh = this.waterMesh; }
        else if (this.dFt[i] > 8) this.fade(i, 1.2);
      } else {
        this.dFade[i] -= dt * this.dFadeRate[i];
        if (this.dFade[i] <= 0) {
          this.dState[i] = 0; this.dFade[i] = 0; this.dObj[i].enabled = false;
          continue;
        }
      }
      // transform
      const p = this.dP[i];
      this.place(i, p);
      const grow = Math.min(1, this.dAge[i] * 5);
      const base = this.dSize[i] * grow * Math.max(0, this.dFade[i]) * crackGrow;
      let sxy: number, sz: number;
      if (this.dIce[i]) { sxy = base * 1.05; sz = base * 1.05; }
      else {
        const pg = smooth(0.74, 0.88, p);
        sxy = base * (1 + 0.25 * pg); sz = base * (1.2 - 0.65 * pg);
      }
      this.v3.x = this.px * U; this.v3.y = this.py * U; this.v3.z = this.pz * U;
      this.dT[i].setLocalPosition(this.v3);
      this.v3b.x = sxy; this.v3b.y = sxy; this.v3b.z = sz;
      this.dT[i].setLocalScale(this.v3b);
      active++;
      if (this.dState[i] === 2) frozen++;
    }
    this.activeCount = active;
    this.frozenCount = frozen;
  }

  private fade(i: number, rate: number): void {
    this.dState[i] = 3;
    this.dFadeRate[i] = rate;
  }

  private updatePool(dt: number, water: number, freed: boolean): void {
    this.kick = Math.max(0, this.kick - dt * 2.5);
    this.poolLevel = Math.min(1, this.poolLevel + water * 0.22 * dt);
    if (water < 0.03) this.poolLevel = Math.max(freed ? 0.5 : 0, this.poolLevel - 0.01 * dt);
    const lv = this.poolLevel;
    const on = lv > 0.03;
    this.poolObj.enabled = on;
    for (let i = 0; i < 3; i++) this.rippleObjs[i].enabled = on;
    if (!on) return;
    const R = 0.35 + 1.7 * Math.sqrt(lv) + this.kick * 0.12;
    this.v3.x = R * (1 + 0.03 * Math.sin(this.clock * 3)); this.v3.y = R * 0.82 * (1 + 0.03 * Math.cos(this.clock * 2.6)); this.v3.z = 1;
    this.poolT.setLocalScale(this.v3);
    const speed = 0.35 + 0.5 * water + this.kick;
    for (let i = 0; i < 3; i++) {
      const ph = ((this.clock * speed + i / 3) % 1 + 1) % 1;
      const rr = R * (0.35 + 0.8 * ph);
      this.v3.x = rr; this.v3.y = rr * 0.82; this.v3.z = 1;
      this.rippleTs[i].setLocalScale(this.v3);
      this.col.x = 0.85; this.col.y = 0.95; this.col.z = 1; this.col.w = (1 - ph) * 0.75 * smooth(0.03, 0.2, lv);
      this.rippleMats[i].mainPass.baseColor = this.col;
    }
  }

  /** Test/diagnostic hook (not part of the FF3D contract). */
  debug(): {
    active: number; frozen: number; arrivals: number; maxProgress: number; poolLevel: number; fill: number;
    fillQuantised: number; wheelAngle: number; crackLatch: number; freed: boolean; triangles: number;
    staticTriangles: number; maxTriangles: number; poolVisible: boolean;
  } {
    const stat = this.colTris + this.hwTris + this.wheelTris;
    return {
      active: this.activeCount, frozen: this.frozenCount, arrivals: this.arrivals, maxProgress: this.maxP,
      poolLevel: this.poolLevel, fill: this.fillS, fillQuantised: this.fillQ, wheelAngle: this.wheelAngle,
      crackLatch: this.crackLatch, freed: this.freedLatch, triangles: this.curTris, staticTriangles: stat,
      maxTriangles: stat + this.shellMaxTris + this.ringTris + this.poolTris + 3 * this.ringTris + POOL * this.dropTris,
      poolVisible: this.poolObj.enabled,
    };
  }
}
