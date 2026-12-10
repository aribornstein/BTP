// Flame & Frost, spread III: the two women as layered paper-relief pop-up figures.
//
// Each woman is cut from Jo's painted base spread (FlameFrostAtlas "base" rect) along hand-authored
// silhouettes (the atlas has no separate alpha for the women) and rebuilt as 4 parallax layers
// (hair, body, head, reaching arm). Every layer is a bent, extruded slab: the front cap samples the
// painting at the exact pixels it covers, the back cap and side walls use a darker paper tint.
// The figures unfold out of the page when the spread opens, hold the baluster while the puzzle runs
// (frost woman tinted and rimed by s.frost, flame woman flickering by s.fire) and, once s.freed latches,
// play a deterministic ~6 s choreography: rise, turn toward each other, join hands above the spine,
// light bloom + spiralling blue/amber petals, then settle together.
//
// Assumption: layout.toLocal(u, v, h) addresses the same 900x600 canvas Jo's base sprite fills,
// i.e. painting pixel (px, py) == toLocal(px / 900, 1 - py / 600, 0).
import type { FF3DContext, FF3DModule, FF3DState } from "./FF3DTypes";

type V3 = [number, number, number];
type Q = [number, number, number, number]; // w, x, y, z
type Mesh = { verts: number[]; indices: number[] };

const PX_W = 900, PX_H = 600, ATLAS = 2048, BASE_X = 2, BASE_Y = 2;
const UNFOLD_SECONDS = 1.2;
const STAND_DEG = 26;          // pop-up angle off the page while the puzzle runs
const FREED_STAND_DEG = 14;    // extra stand when freed (settles back a little)
const BASE_LIFT_CM = .08;
const LAYER_THICK_CM = .22;
const BEND_CM = .5;
const MIN_SPREAD = .12;        // layer separation kept even when flat (no z-fighting)
const HOLD_H_CM = 1.2;         // height of the hands on the baluster before freedom
const HANDS_H_CM = 7;          // height of the joined hands above the spine
const HANDS_GAP_CM = .3;       // fingertips stop this far either side of the anchor
const RISE_CM = 3;
const SETTLE_CM = .6;
const TURN_DEG = 24;
const PETALS = 18;
const RIME_STEPS = 24;
const TEX = 64;

/** Freed choreography timeline, seconds after the latch. */
export const SEQ = {
  shatter: [0, .7], rise: [.3, 1.8], turn: [.6, 1.8], reach: [1, 1.8], bloom: [2.4, 2], disc: [2.2, 2.6],
  petals: [2.2, 4], settle: [3.8, 1.6], end: 6.4,
};

type LayerSpec = { key: string; z: number; pts: number[] };
type WomanSpec = {
  name: string; side: number; hingeX: number; shoulder: [number, number]; hand: [number, number];
  layers: LayerSpec[]; whole: number[];
};

// Silhouettes in base-painting pixels (900 x 600, y down), traced from FlameFrostAtlas.png.
export const WOMEN: WomanSpec[] = [
  {
    name: "Frost woman", side: -1, hingeX: 220, shoulder: [205, 315], hand: [440, 330],
    layers: [
      { key: "hair", z: .12, pts: [234,68,275,66,315,76,338,92,345,110,318,130,300,170,290,215,270,245,225,262,180,280,140,300,100,320,60,335,30,330,27,280,28,230,30,160,38,114,75,100,111,86,156,91,193,77] },
      { key: "body", z: .5, pts: [220,250,262,265,280,285,292,310,292,370,285,410,293,462,329,475,356,498,375,535,379,560,30,560,28,480,40,400,70,340,120,300,170,265] },
      { key: "head", z: .9, pts: [300,95,338,92,350,115,365,148,370,164,379,182,365,187,361,196,359,212,347,225,330,229,300,244,275,259,262,278,250,268,262,230,285,190,290,150,292,115] },
      { key: "arm", z: 1.3, pts: [180,300,215,298,240,320,240,360,232,400,275,394,329,371,352,362,365,330,397,307,429,305,438,316,440,344,420,357,397,366,374,371,338,389,293,412,250,435,211,440,190,420,175,370,170,330] },
    ],
    whole: [234,68,275,66,315,76,338,92,350,115,365,148,370,164,379,182,365,187,361,196,359,212,347,225,330,229,300,244,275,259,262,278,288,296,292,340,300,368,329,371,352,362,365,330,397,307,429,305,438,316,440,344,420,357,397,366,374,371,338,389,293,412,275,440,293,462,329,475,356,498,375,535,379,560,30,560,28,480,27,280,28,230,30,160,38,114,75,100,111,86,156,91,193,77],
  },
  {
    name: "Flame woman", side: 1, hingeX: 690, shoulder: [740, 305], hand: [457, 318],
    layers: [
      { key: "hair", z: .12, pts: [560,72,600,66,650,77,682,98,727,92,773,112,818,112,866,124,872,200,872,305,818,280,773,245,730,240,695,236,660,242,636,230,632,180,625,130,598,100,570,95] },
      { key: "body", z: .5, pts: [612,262,650,250,700,244,755,252,800,275,840,300,872,320,872,560,522,562,531,516,545,485,590,455,602,400,600,330,600,290] },
      { key: "head", z: .9, pts: [541,90,562,74,600,70,628,88,640,130,640,180,632,220,632,262,612,272,605,255,585,238,556,231,546,220,545,206,540,198,537,191,520,184,522,168,526,150,529,130,533,110] },
      { key: "arm", z: 1.3, pts: [456,315,465,303,485,302,500,318,522,345,560,372,600,392,640,408,680,410,705,380,715,330,728,295,758,295,768,340,760,400,740,440,705,468,660,462,620,450,590,436,545,400,513,372,498,355,470,346,458,336] },
    ],
    whole: [541,90,560,72,600,66,650,77,682,98,727,92,773,112,818,112,866,124,872,200,872,560,522,562,531,516,545,485,590,455,576,422,545,400,513,372,498,355,470,346,458,336,456,315,465,303,485,302,500,318,522,345,560,372,598,390,602,350,600,300,612,268,585,238,556,231,546,220,545,206,540,198,537,191,520,184,522,168,526,150,529,130,533,110],
  },
];
const HINGE_Y = 562;

// ------------------------------------------------------------------ pure helpers (exported for tests)

export function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }

/** Just above the paper (base sprite z = 0) and below Jo's lowest sprite floor (order 1 = .018). */
export const HOLLOW_H_CM = .012;
/** Before Jo's base spread (order 0), after the Book3D shell (order -4). */
export const HOLLOW_ORDER = -1;
const HOLLOW_RGB = [.1, .07, .05];

/** Opaque hollow colour: the painting itself at e = 0, a dark cut-out once the figures have unfolded. */
export function hollowTint(unfold: number): number[] {
  const k = clamp01(unfold);
  return [1 + (HOLLOW_RGB[0] - 1) * k, 1 + (HOLLOW_RGB[1] - 1) * k, 1 + (HOLLOW_RGB[2] - 1) * k, 1];
}
export function smooth(x: number): number { const t = clamp01(x); return t * t * (3 - 2 * t); }
/** Pop-up unfold: eases in with a ~5% overshoot snap, exactly 0 at 0 and 1 from 1 onward. */
export function unfoldEase(t: number): number {
  const k = clamp01(t / UNFOLD_SECONDS) - 1;
  return k <= -1 ? 0 : 1 + 2.2 * k * k * k + 1.2 * k * k;
}
function phase(fc: number, span: number[]): number { return smooth((fc - span[0]) / span[1]); }

export function pairs(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

export function signedArea(p: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i], r = p[(i + 1) % p.length];
    a += q[0] * r[1] - r[0] * q[1];
  }
  return a / 2;
}

function segmentsCross(a: number[], b: number[], c: number[], d: number[]): boolean {
  const o = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function isSimple(p: [number, number][]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** One 4-point subdivision pass (smooth, interpolating); falls back to the input if it would self-cross. */
export function smoothOutline(p: [number, number][]): [number, number][] {
  const n = p.length, out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
    out.push(b);
    out.push([(-a[0] + 9 * b[0] + 9 * c[0] - d[0]) / 16, (-a[1] + 9 * b[1] + 9 * c[1] - d[1]) / 16]);
  }
  return isSimple(out) ? out : p.slice();
}

function inTri(p: number[], a: number[], b: number[], c: number[]): boolean {
  const s = (q: number[], r: number[], t: number[]) => (r[0] - q[0]) * (t[1] - q[1]) - (r[1] - q[1]) * (t[0] - q[0]);
  return s(a, b, p) >= 0 && s(b, c, p) >= 0 && s(c, a, p) >= 0;
}

/** Ear clipping for a simple counter-clockwise polygon. Always returns exactly n - 2 triangles. */
export function triangulate(p: [number, number][]): number[] {
  const idx = p.map((_, i) => i), out: number[] = [];
  let guard = p.length * p.length + 8;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = p[i0], b = p[i1], c = p[i2];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-12) continue;
      let blocked = false;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        const q = p[j];
        if ((q[0] === a[0] && q[1] === a[1]) || (q[0] === b[0] && q[1] === b[1]) || (q[0] === c[0] && q[1] === c[1])) continue;
        if (inTri(q, a, b, c)) { blocked = true; break; }
      }
      if (blocked) continue;
      out.push(i0, i1, i2);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Degenerate remainder (collinear run): clip anyway so the count stays n - 2.
      out.push(idx[idx.length - 1], idx[0], idx[1]);
      idx.splice(0, 1);
    }
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** Points moved `d` units toward the inside of the outline (used to colour the walls from the figure edge). */
export function insetOutline(p: [number, number][], d: number): [number, number][] {
  const sign = signedArea(p) >= 0 ? 1 : -1, n = p.length;
  return p.map((q, i) => {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    return [q[0] - sign * ty / l * d, q[1] + sign * tx / l * d] as [number, number];
  });
}

export function atlasUV(px: number, py: number): [number, number] {
  return [(BASE_X + .5 + px * (PX_W - 1) / PX_W) / ATLAS, 1 - (BASE_Y + .5 + py * (PX_H - 1) / PX_H) / ATLAS];
}

// Quaternion / vector maths on plain arrays so poses are computed (and testable) without Lens objects.
export function qMul(a: Q, b: Q): Q {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
export function qAxis(angle: number, x: number, y: number, z: number): Q {
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), x * s, y * s, z * s];
}
export function qConj(q: Q): Q { return [q[0], -q[1], -q[2], -q[3]]; }
export function qRot(q: Q, v: V3): V3 {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
export function qFromTo(u: V3, v: V3): Q {
  const lu = Math.hypot(u[0], u[1], u[2]) || 1, lv = Math.hypot(v[0], v[1], v[2]) || 1;
  const a: V3 = [u[0] / lu, u[1] / lu, u[2] / lu], b: V3 = [v[0] / lv, v[1] / lv, v[2] / lv];
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d < -.9999) {
    const ax = Math.abs(a[0]) < .9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]);
    const l = Math.hypot(ax[0], ax[1], ax[2]);
    return [0, ax[0] / l, ax[1] / l, ax[2] / l];
  }
  const c = cross(a, b);
  return qNorm([1 + d, c[0], c[1], c[2]]);
}
export function qNorm(q: Q): Q {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export function qSlerp(a: Q, b: Q, t: number): Q {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb: Q = b;
  if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
  if (d > .9995) return qNorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}
/** Rotation whose matrix columns are the orthonormal right-handed basis a, b, n. */
export function qFromBasis(a: V3, b: V3, n: V3): Q {
  const m00 = a[0], m10 = a[1], m20 = a[2], m01 = b[0], m11 = b[1], m21 = b[2], m02 = n[0], m12 = n[1], m22 = n[2];
  const tr = m00 + m11 + m22;
  let q: Q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [(m21 - m12) / s, .25 * s, (m01 + m10) / s, (m02 + m20) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m02 - m20) / s, (m01 + m10) / s, .25 * s, (m12 + m21) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, .25 * s];
  }
  return qNorm(q);
}
function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a: V3, b: V3): V3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale(a: V3, s: number): V3 { return [a[0] * s, a[1] * s, a[2] * s]; }
function len(a: V3): number { return Math.hypot(a[0], a[1], a[2]); }
function norm(a: V3): V3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** Clips triangle (x,y,z per vertex) to y <= limit; returns 0, 1 or 2 triangles as flat xyz triples. */
export function clipBelow(tri: V3[], limit: number): V3[][] {
  const out: V3[] = [];
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3];
    const ain = a[1] <= limit, bin = b[1] <= limit;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (limit - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, limit, a[2] + (b[2] - a[2]) * t]);
    }
  }
  const tris: V3[][] = [];
  for (let i = 1; i + 1 < out.length; i++) tris.push([out[0], out[i], out[i + 1]]);
  return tris;
}

// Deterministic value noise for the procedural textures.
function hash(x: number, y: number, s: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (ix: number, iy: number) => hash(((ix % 8) + 8) % 8, ((iy % 8) + 8) % 8, s); // tiles every 8 cells
  return lerp(lerp(w(xi, yi), w(xi + 1, yi), u), lerp(w(xi, yi + 1), w(xi + 1, yi + 1), u), v);
}

/** Soft radial glow, white with alpha falling to 0 at the rim. */
export function glowPixels(size = TEX): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + .5) / size * 2 - 1, dy = (y + .5) / size * 2 - 1;
      const r = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(1 - smooth(r), 1.6);
      const i = (y * size + x) * 4;
      px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = Math.round(255 * a);
    }
  }
  return px;
}

/** Hoar-frost rime: pale crystalline noise plus `stage` glowing fractures (stages latch, never heal). */
export function rimePixels(stage: number, size = TEX): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = .65 * vnoise(x / 8, y / 8, 1) + .35 * vnoise(x / 4, y / 4, 2);
      const fern = 1 - Math.abs(2 * ((x * .7 + y * .45 + 9 * n) / 6 % 1) - 1);
      const i = (y * size + x) * 4;
      px[i] = Math.round(205 + 50 * n); px[i + 1] = Math.round(225 + 30 * n); px[i + 2] = 255;
      px[i + 3] = Math.round(255 * Math.min(.92, .28 + .42 * n + .22 * fern * fern));
    }
  }
  const lines = Math.min(4, Math.max(0, Math.floor(stage))) * 2;
  for (let k = 0; k < lines; k++) {
    let x = 8 + hash(k, 1, 3) * (size - 16), y = 4 + hash(k, 2, 3) * (size - 8);
    let dir = hash(k, 3, 3) * Math.PI * 2;
    for (let step = 0; step < 34; step++) {
      dir += (hash(k, step, 5) - .5) * 1.1;
      x += Math.cos(dir) * 1.3; y += Math.sin(dir) * 1.3;
      // A bright hairline core with a faint halo (the texture is stretched over the whole robe).
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox !== 0 && oy !== 0) continue;
          const cx = Math.round(x) + ox, cy = Math.round(y) + oy;
          if (cx < 0 || cy < 0 || cx >= size || cy >= size) continue;
          const i = (cy * size + cx) * 4, core = ox === 0 && oy === 0;
          if (core) { px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; }
          px[i + 3] = Math.max(px[i + 3], core ? 245 : 150);
        }
      }
    }
  }
  return px;
}

// ------------------------------------------------------------------ module

type Frame = { o: V3; a: V3; b: V3; n: V3; R: Q; cm: number };
type Layer = { key: string; z: number; object: SceneObject; tris: number };
type Fig = {
  spec: WomanSpec;
  H: V3;
  pivot: SceneObject;
  layers: Layer[];
  arm: Layer;
  shoulder: V3;        // figure-local, z = 0
  tip: V3;             // arm-local hand tip (relative to the shoulder pivot)
  front: Material;
  back: Material;
  aura: SceneObject;
  auraMat: Material;
  auraTris: number;
  shadow: SceneObject;
  shadowTris: number;
  hold: V3;            // hand target on the baluster (root-local)
  meet: V3;            // hand target above the spine when freed
  hand: V3;            // last computed hand tip (root-local)
  pose: { P: V3; R: Q; armQ: Q; armS: number; spread: number };
  tint: number[];
  backTint: number[];
  auraTint: number[];
};
type Rime = {
  object: SceneObject; visual: RenderMeshVisual; material: Material; tex: Texture;
  tris: V3[][]; minY: number; maxY: number; minX: number; maxX: number; z: number;
  cov: number; stage: number; triangles: number;
};

export class Women3D implements FF3DModule {
  private ctx: FF3DContext;
  private root: SceneObject;
  private frame: Frame;
  private figs: Fig[] = [];
  private rime: Rime | null = null;
  private glow: Texture;
  private shadowMat: Material;
  private ring: SceneObject;
  private ringMat: Material;
  private disc: SceneObject;
  private discMat: Material;
  private petals: SceneObject[] = [];
  private petalMats: Material[] = [];
  private staticTris = 0;
  private ringTris = 0;
  private petalTris = 0;
  private visible = true;
  private destroyed = false;
  // Latches and clocks (deterministic: driven only by s.t and dt).
  private freed = false;
  private fc = 0;
  private stageLatch = 0;
  private shiver = 0;
  private calmEase = 0;
  private lastT = 0;
  private colorCache = new Map<Material, number[]>();
  private v3: vec3;
  private q: quat;
  private c4: vec4;

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    this.v3 = new vec3(0, 0, 0);
    this.q = new quat(1, 0, 0, 0);
    this.c4 = new vec4(1, 1, 1, 1);
    this.root = this.child("Women 3D", ctx.parent);
    this.frame = this.makeFrame();
    this.glow = this.texture(glowPixels());
    // The hollow is opaque and writes depth: drawn before Jo's base spread (render order -1, just above the
    // paper) it keeps the flat painted women from showing under the 3D figures. Jo's other sprites sit higher.
    this.shadowMat = this.material(ctx.atlas, true, BlendMode.Normal);
    WOMEN.forEach(spec => this.figs.push(this.buildFigure(spec)));
    this.buildRime(this.figs[0]);
    this.ringMat = this.material(this.glow, false, BlendMode.Add);
    this.discMat = this.material(this.glow, false, BlendMode.Add);
    this.ring = this.child("Freedom bloom ring", this.root);
    this.disc = this.child("Freedom bloom light", this.root);
    this.buildBloom();
    this.update(idleState(), 0);
  }

  // ---------------------------------------------------------------- FF3DModule

  update(s: FF3DState, dt: number): void {
    if (this.destroyed) return;
    const step = isFinite(dt) ? Math.min(.1, Math.max(0, dt)) : 0;
    const t = isFinite(s.t) ? Math.max(0, s.t) : 0;
    // A fresh opening (time ran backwards) of an unsolved spread clears the session latches.
    if (t + .5 < this.lastT && !s.freed) {
      this.freed = false; this.fc = 0; this.stageLatch = 0;
    }
    this.lastT = t;
    if (s.freed && !this.freed) {
      this.freed = true;
      // Re-opening an already solved spread shows the settled ending instead of replaying it.
      this.fc = t < .25 ? SEQ.end : 0;
    }
    if (this.freed) this.fc += step;
    const stage = Math.max(this.stageLatch, Math.min(4, Math.floor(isFinite(s.crackStage) ? s.crackStage : 0)));
    if (stage > this.stageLatch) { this.shiver = .5; this.stageLatch = stage; }
    this.shiver = Math.max(0, this.shiver - step);
    this.calmEase += ((s.calm ? 1 : 0) - this.calmEase) * (1 - Math.exp(-2 * step));

    const e = unfoldEase(t), spread = MIN_SPREAD + (1 - MIN_SPREAD) * Math.max(0, Math.min(1.1, e));
    const fc = this.fc, freed = this.freed;
    const rise = freed ? phase(fc, SEQ.rise) : 0;
    const settle = freed ? phase(fc, SEQ.settle) : 0;
    const turn = freed ? phase(fc, SEQ.turn) : 0;
    const reach = freed ? phase(fc, SEQ.reach) : 0;
    const shatter = freed ? phase(fc, SEQ.shatter) : 0;
    const frost = clamp01((isFinite(s.frost) ? s.frost : 0) + .3 * (s.icicles || 0));
    const fire = clamp01(isFinite(s.fire) ? s.fire : 0);
    const tilt = Math.max(-1, Math.min(1, isFinite(s.tilt) ? s.tilt : 0));
    const flick = .5 * Math.sin(t * 7.3) + .3 * Math.sin(t * 13.1 + 1.7) + .2 * Math.sin(t * 23.7 + .4);
    const flickAmp = fire * (1 - .65 * this.calmEase) * (1 - rise);
    const deg = Math.PI / 180, cm = this.frame.cm;

    this.figs.forEach((f, i) => {
      const frostSide = i === 0;
      // Before freedom each woman breathes on her own clock; once freed they breathe together.
      const period = freed ? 6 : frostSide ? 6.5 : 5.2;
      const breath = Math.sin(2 * Math.PI * t / period + (freed ? 0 : i * 1.3));
      const stiff = frostSide ? (1 - .75 * frost * (1 - shatter)) : 1;
      let roll = (frostSide ? .9 : .7) * stiff * breath * deg - tilt * 3.5 * deg;
      if (!frostSide) roll += .35 * flickAmp * flick * deg;
      if (frostSide && this.shiver > 0) roll += 1.6 * deg * Math.sin(t * 55) * this.shiver / .5;
      if (frostSide) roll -= 2 * deg * clamp01(s.icePull || 0) * (1 - rise);
      const stand = (STAND_DEG * e + FREED_STAND_DEG * rise - 4 * settle) * deg;
      const lift = (BASE_LIFT_CM + RISE_CM * rise - SETTLE_CM * settle + .06 * breath * stiff) * cm;
      const P = add(f.H, scale(this.frame.n, lift));
      let R = qMul(this.frame.R, qAxis(stand, 1, 0, 0));
      R = qMul(R, qAxis(-f.spec.side * TURN_DEG * turn * deg, 0, 1, 0));
      R = qMul(R, qAxis(roll, 0, 0, 1));
      // Hands: on the baluster while held, lifting to the meeting point above the spine when freed.
      const target: V3 = [lerp(f.hold[0], f.meet[0], reach), lerp(f.hold[1], f.meet[1], reach), lerp(f.hold[2], f.meet[2], reach)];
      const armPos: V3 = [f.shoulder[0], f.shoulder[1], f.arm.z * cm * spread];
      const g = sub(qRot(qConj(R), sub(target, P)), armPos);
      const aim = qFromTo(f.tip, g);
      const reachScale = Math.max(.75, Math.min(1.3, len(g) / (len(f.tip) || 1)));
      const w = clamp01(e);
      const armQ = freed ? aim : qSlerp([1, 0, 0, 0], aim, w);
      const armS = freed ? reachScale : lerp(1, reachScale, w);
      f.pose = { P, R, armQ, armS, spread };
      f.hand = add(P, qRot(R, add(armPos, scale(qRot(armQ, f.tip), armS))));

      this.place(f.pivot, P, R, 1);
      f.layers.forEach(layer => {
        if (layer === f.arm) this.place(layer.object, armPos, armQ, armS);
        else this.place(layer.object, [0, 0, layer.z * cm * spread], null, 1);
      });
      this.place(f.aura, [0, 0, -.3 * cm * spread], null, 1);

      // Colour: frost tint (and its rime) melts away on freedom; flame flickers warm until calmed.
      const glowPulse = .5 + .5 * Math.sin(2 * Math.PI * t / 6);
      if (frostSide) {
        const ice = frost * (1 - shatter) * (1 - .3 * clamp01(s.heat || 0));
        const k = .75 * ice;
        f.tint = [lerp(1, .78, k), lerp(1, .9, k), 1, 1];
        f.auraTint = [.55, .75, 1, 0];
        f.auraTint[3] = freed ? (.22 + .12 * glowPulse) * phase(fc, SEQ.disc) : .12 * ice;
      } else {
        const k = (.22 + .45 * fire) * (1 - rise) + .12 * flick * flickAmp;
        f.tint = [1, lerp(1, .82, k), lerp(1, .64, k), 1];
        f.auraTint = [1, .66, .3, 0];
        f.auraTint[3] = freed ? (.22 + .12 * glowPulse) * Math.max(1 - rise, phase(fc, SEQ.disc))
          : (.12 + .5 * fire * (.85 + .15 * flick)) * clamp01(e);
      }
      if (freed) {
        // Bloom flare washes both figures in warm-white light, then fades to a gentle glow.
        const flare = Math.max(0, Math.sin(Math.PI * clamp01((fc - SEQ.bloom[0]) / 1.6))) * .5;
        f.auraTint[3] += flare;
      }
      f.backTint = [f.tint[0] * .62, f.tint[1] * .6, f.tint[2] * .58, 1];
      this.color(f.front, f.tint);
      this.color(f.back, f.backTint);
      const a = f.auraTint[3];
      this.color(f.auraMat, [f.auraTint[0] * a, f.auraTint[1] * a, f.auraTint[2] * a, a]);
      f.aura.enabled = a > .004;
    });
    // The hollow the figures were cut from: as they unfold, the painted women on the page darken into it.
    this.color(this.shadowMat, hollowTint(e));
    this.updateRime(frost, shatter, s, e);
    this.updateBloom(freed, fc, t);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    if (!this.destroyed) this.root.enabled = v;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try { this.root.destroy(); } catch (error) { print("[Women3D] cleanup skipped: " + error); }
    this.figs = [];
    this.petals = [];
    this.rime = null;
  }

  // ---------------------------------------------------------------- debug / tests

  /** Totals for budgets and tests; not part of FF3DModule. */
  stats(): {
    triangles: number; visibleTriangles: number; freed: boolean; sequence: number; crackStage: number;
    rimeCoverage: number; hands: V3[]; holds: V3[]; meets: V3[]; visible: boolean;
  } {
    const ringOn = this.ring && this.ring.enabled, discOn = this.disc && this.disc.enabled;
    const petalsOn = this.petals.filter(p => p.enabled).length;
    const rimeTris = this.rime ? this.rime.triangles : 0;
    let figTris = 0;
    this.figs.forEach(f => {
      f.layers.forEach(l => figTris += l.tris);
      figTris += f.aura.enabled ? f.auraTris : 0;
    });
    const maxRime = this.rime ? this.rime.tris.length * 2 : 0;
    return {
      triangles: this.staticTris + maxRime + this.ringTris + 2 + this.petalTris * PETALS,
      visibleTriangles: figTris + this.shadowTris() + (this.rime && this.rime.object.enabled ? rimeTris : 0) +
        (ringOn ? this.ringTris : 0) + (discOn ? 2 : 0) + petalsOn * this.petalTris,
      freed: this.freed, sequence: this.fc, crackStage: this.stageLatch,
      rimeCoverage: this.rime && this.rime.object.enabled ? this.rime.cov : 0,
      hands: this.figs.map(f => f.hand), holds: this.figs.map(f => f.hold), meets: this.figs.map(f => f.meet),
      visible: this.visible,
    };
  }

  private shadowTris(): number {
    return this.figs.reduce((sum, f) => sum + f.shadowTris, 0);
  }

  // ---------------------------------------------------------------- building

  private makeFrame(): Frame {
    const L = this.ctx.layout;
    const cm = L.cm > 0 ? L.cm : 1;
    const v = (p: vec3): V3 => [p.x, p.y, p.z];
    const o = v(L.toLocal(0, 0, 0));
    const A = sub(v(L.toLocal(1, 0, 0)), o), B = sub(v(L.toLocal(0, 1, 0)), o);
    let N = sub(v(L.toLocal(0, 0, 1)), o);
    if (len(N) < 1e-9) N = cross(A, B);
    const a = norm(A), n = norm(N), b = cross(n, a);
    return { o, a, b, n, R: qFromBasis(a, b, n), cm };
  }

  private pagePoint(px: number, py: number, hCm: number): V3 {
    // toLocal's h is in local units (contract: h = cm means 1 cm off the paper)
    const cm = this.ctx.layout.cm > 0 ? this.ctx.layout.cm : 1;
    const p = this.ctx.layout.toLocal(px / PX_W, 1 - py / PX_H, hCm * cm);
    return [p.x, p.y, p.z];
  }

  /** Page pixel -> figure-local xy (figure lying flat on the page with its origin at the hinge). */
  private figPoint(f: { H: V3 }, px: number, py: number): V3 {
    return qRot(qConj(this.frame.R), sub(this.pagePoint(px, py, 0), f.H));
  }

  private buildFigure(spec: WomanSpec): Fig {
    const cm = this.frame.cm;
    const H = this.pagePoint(spec.hingeX, HINGE_Y, 0);
    const pivot = this.child(spec.name, this.root);
    const front = this.material(this.ctx.atlas, true, BlendMode.Normal);
    const back = this.material(this.ctx.atlas, true, BlendMode.Normal);
    const base = { H };
    const shoulderRaw = this.figPoint(base, spec.shoulder[0], spec.shoulder[1]);
    const shoulder: V3 = [shoulderRaw[0], shoulderRaw[1], 0];
    const layers: Layer[] = [];
    let arm: Layer | null = null, tip: V3 = [1, 0, 0];
    for (const ls of spec.layers) {
      const object = this.child(spec.name + " " + ls.key, pivot);
      const origin: V3 = ls.key === "arm" ? shoulder : [0, 0, 0];
      const built = this.slab(base, pairs(ls.pts), origin, cm);
      this.visual(object, built.front, front, 12);
      const backObject = this.child(spec.name + " " + ls.key + " paper", object);
      this.visual(backObject, built.back, back, 12);
      const tris = (built.front.indices.length + built.back.indices.length) / 3;
      this.staticTris += tris;
      const layer: Layer = { key: ls.key, z: ls.z, object, tris };
      layers.push(layer);
      if (ls.key === "arm") {
        arm = layer;
        const h = this.figPoint(base, spec.hand[0], spec.hand[1]);
        tip = [h[0] - shoulder[0], h[1] - shoulder[1], built.tipZ(h[0])];
      }
    }
    // Warm/cool light glowing through the paper from behind the figure.
    const aura = this.child(spec.name + " aura", pivot);
    const auraMat = this.material(this.glow, false, BlendMode.Add);
    const auraMesh = this.glowShape(base, pairs(spec.whole), 1.06);
    this.visual(aura, auraMesh, auraMat, 11);
    const auraTris = auraMesh.indices.length / 3;
    this.staticTris += auraTris;
    // The hollow on the page where the figure was cut from; it hides the flat painted figure underneath.
    const shadow = this.child(spec.name + " page shadow", this.root);
    const shadowMesh = this.flatShape(pairs(spec.whole), HOLLOW_H_CM);
    this.visual(shadow, shadowMesh, this.shadowMat, HOLLOW_ORDER);
    const shadowTris = shadowMesh.indices.length / 3;
    this.staticTris += shadowTris;

    const hands = this.ctx.layout.anchors.hands;
    const meetBase = this.ctx.layout.toLocal(hands.u, hands.v, HANDS_H_CM * this.frame.cm);
    const meet = add([meetBase.x, meetBase.y, meetBase.z], scale(this.frame.a, spec.side * HANDS_GAP_CM * cm));
    const hold = this.pagePoint(spec.hand[0], spec.hand[1], HOLD_H_CM);
    return {
      spec, H, pivot, layers, arm: arm as Layer, shoulder, tip, front, back, aura, auraMat, auraTris, shadow, shadowTris, hold, meet,
      hand: hold, pose: { P: H, R: this.frame.R, armQ: [1, 0, 0, 0], armS: 1, spread: MIN_SPREAD },
      tint: [1, 1, 1, 1], backTint: [.62, .6, .58, 1], auraTint: [1, 1, 1, 0],
    };
  }

  /** Bent, extruded slab: front cap (painting) + back cap and walls (paper edge, coloured from the rim). */
  private slab(f: { H: V3 }, rawPx: [number, number][], origin: V3, cm: number):
      { front: Mesh; back: Mesh; tipZ: (x: number) => number } {
    let px = smoothOutline(rawPx);
    let inset = insetOutline(px, 4);
    let pts = px.map(p => this.figPoint(f, p[0], p[1]));
    if (signedArea(pts.map(p => [p[0], p[1]] as [number, number])) < 0) {
      px = px.slice().reverse(); inset = inset.slice().reverse(); pts = pts.slice().reverse();
    }
    const tri = triangulate(pts.map(p => [p[0], p[1]] as [number, number]));
    let minX = Infinity, maxX = -Infinity;
    pts.forEach(p => { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); });
    const cx = (minX + maxX) / 2, hw = Math.max(1e-6, (maxX - minX) / 2);
    const bend = (x: number) => BEND_CM * cm * Math.max(0, 1 - Math.pow((x - cx) / hw, 2));
    const thick = LAYER_THICK_CM * cm, n = pts.length;
    const front: Mesh = { verts: [], indices: tri.slice() };
    pts.forEach((p, i) => {
      const uv = atlasUV(px[i][0], px[i][1]);
      front.verts.push(p[0] - origin[0], p[1] - origin[1], bend(p[0]) + thick, uv[0], uv[1]);
    });
    const back: Mesh = { verts: [], indices: [] };
    pts.forEach((p, i) => {
      const uv = atlasUV(inset[i][0], inset[i][1]);
      back.verts.push(p[0] - origin[0], p[1] - origin[1], bend(p[0]) + thick, uv[0], uv[1]);
    });
    pts.forEach((p, i) => {
      const uv = atlasUV(inset[i][0], inset[i][1]);
      back.verts.push(p[0] - origin[0], p[1] - origin[1], bend(p[0]), uv[0], uv[1]);
    });
    for (let i = 0; i < tri.length; i += 3) back.indices.push(n + tri[i], n + tri[i + 2], n + tri[i + 1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      back.indices.push(n + i, n + j, j, n + i, j, i);
    }
    return { front, back, tipZ: (x: number) => bend(x) + thick };
  }

  /** Silhouette scaled about its centre, UVs radial into the glow texture (bright core, dark rim). */
  private glowShape(f: { H: V3 }, rawPx: [number, number][], grow: number): Mesh {
    let pts = rawPx.map(p => this.figPoint(f, p[0], p[1]));
    if (signedArea(pts.map(p => [p[0], p[1]] as [number, number])) < 0) pts = pts.slice().reverse();
    const tri = triangulate(pts.map(p => [p[0], p[1]] as [number, number]));
    let cx = 0, cy = 0;
    pts.forEach(p => { cx += p[0] / pts.length; cy += p[1] / pts.length; });
    let r = 1e-6;
    pts.forEach(p => r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy)));
    const verts: number[] = [];
    pts.forEach(p => {
      const x = cx + (p[0] - cx) * grow, y = cy + (p[1] - cy) * grow;
      verts.push(x, y, 0, .5 + .5 * (x - cx) / (r * grow * 1.02), .5 + .5 * (y - cy) / (r * grow * 1.02));
    });
    return { verts, indices: tri };
  }

  /** Flat silhouette lying on the page in root-local space. */
  private flatShape(rawPx: [number, number][], hCm: number): Mesh {
    const ordered = signedArea(rawPx.map(p => [p[0], -p[1]] as [number, number])) < 0 ? rawPx.slice().reverse() : rawPx;
    const tri = triangulate(ordered.map(p => [p[0], -p[1]] as [number, number]));
    const verts: number[] = [];
    ordered.forEach(p => {
      const q = this.pagePoint(p[0], p[1], hCm), uv = atlasUV(p[0], p[1]);
      verts.push(q[0], q[1], q[2], uv[0], uv[1]);
    });
    return { verts, indices: tri };
  }

  private buildRime(f: Fig): void {
    const spec = f.spec.layers.find(l => l.key === "body");
    const body = f.layers.find(l => l.key === "body");
    if (!spec || !body) return;
    const cm = this.frame.cm;
    let pts = smoothOutline(pairs(spec.pts)).map(p => this.figPoint(f, p[0], p[1]));
    if (signedArea(pts.map(p => [p[0], p[1]] as [number, number])) < 0) pts = pts.slice().reverse();
    const tri = triangulate(pts.map(p => [p[0], p[1]] as [number, number]));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(p => {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    });
    const cx = (minX + maxX) / 2, hw = Math.max(1e-6, (maxX - minX) / 2);
    const z = (x: number) => BEND_CM * cm * Math.max(0, 1 - Math.pow((x - cx) / hw, 2)) + (LAYER_THICK_CM + .06) * cm;
    const tris: V3[][] = [];
    for (let i = 0; i < tri.length; i += 3) {
      tris.push([tri[i], tri[i + 1], tri[i + 2]].map(k => [pts[k][0], pts[k][1], z(pts[k][0])] as V3));
    }
    const object = this.child("Frost woman rime", body.object);
    const material = this.material(this.glow, false, BlendMode.Normal);
    const tex = this.texture(rimePixels(0));
    material.mainPass.baseTex = tex;
    const visual = this.visual(object, { verts: [], indices: [] }, material, 13);
    this.rime = { object, visual, material, tex, tris, minX, maxX, minY, maxY, z: 0, cov: -1, stage: 0, triangles: 0 };
    object.enabled = false;
  }

  private buildBloom(): void {
    this.petalMats = [
      this.material(this.glow, false, BlendMode.Add),
      this.material(this.glow, false, BlendMode.Add),
    ];
    this.color(this.petalMats[0], [.45, .68, 1, 1]);
    this.color(this.petalMats[1], [1, .62, .26, 1]);
    // Unit annulus in the page plane; UVs run across the band through the glow's bright centre.
    const ring: Mesh = { verts: [], indices: [] }, segs = 32;
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      ring.verts.push(c * .8, s * .8, 0, .5, 0, c, s, 0, .5, 1);
      if (i < segs) { const k = i * 2; ring.indices.push(k, k + 1, k + 3, k, k + 3, k + 2); }
    }
    this.visual(this.ring, ring, this.ringMat, 14);
    this.ringTris = ring.indices.length / 3;
    const quad: Mesh = { verts: [-1, -1, 0, 0, 0, 1, -1, 0, 1, 0, 1, 1, 0, 1, 1, -1, 1, 0, 0, 1], indices: [0, 1, 2, 0, 2, 3] };
    this.visual(this.disc, quad, this.discMat, 14);
    // Leaf-shaped petal: a diamond whose corners sit on the glow's transparent rim.
    const leaf: Mesh = { verts: [-1, 0, 0, 0, .5, 0, -.45, 0, .5, 0, 1, 0, 0, 1, .5, 0, .45, 0, .5, 1], indices: [0, 1, 2, 0, 2, 3] };
    this.petalTris = 2;
    let shared: RenderMesh | null = null;
    for (let i = 0; i < PETALS; i++) {
      const object = this.child("Freedom petal " + i, this.root);
      const visual = object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      if (!shared) shared = this.builder(leaf).getMesh();
      visual.mesh = shared;
      visual.mainMaterial = this.petalMats[i % 2];
      visual.setRenderOrder(15);
      object.enabled = false;
      this.petals.push(object);
    }
    this.ring.enabled = false;
    this.disc.enabled = false;
  }

  // ---------------------------------------------------------------- per-frame pieces

  private updateRime(frost: number, shatter: number, s: FF3DState, e: number): void {
    const r = this.rime;
    if (!r) return;
    const cov = Math.round(frost * RIME_STEPS) / RIME_STEPS;
    const alpha = (.62 - .25 * clamp01(s.icePull || 0)) * (1 - shatter) * clamp01(e * 1.5);
    if (cov <= 0 || alpha <= .004) {
      r.object.enabled = false;
      return;
    }
    if (cov !== r.cov) {
      r.cov = cov;
      const limit = r.minY + (r.maxY - r.minY) * (.1 + .7 * cov);
      const verts: number[] = [], indices: number[] = [];
      const w = Math.max(1e-6, r.maxX - r.minX), h = Math.max(1e-6, r.maxY - r.minY);
      r.tris.forEach(t => clipBelow(t, limit).forEach(c => {
        const base = verts.length / 5;
        c.forEach(p => verts.push(p[0], p[1], p[2], (p[0] - r.minX) / w, (p[1] - r.minY) / h));
        indices.push(base, base + 1, base + 2);
      }));
      r.triangles = indices.length / 3;
      r.visual.mesh = this.builder({ verts, indices }).getMesh();
    }
    if (this.stageLatch !== r.stage) {
      r.stage = this.stageLatch;
      try {
        (r.tex.control as ProceduralTextureProvider).setPixels(0, 0, TEX, TEX, rimePixels(r.stage));
      } catch (error) {
        print("[Women3D] rime crack update failed: " + error);
      }
    }
    // The casing bursts outward a touch as it shatters.
    const burst = 1 + .08 * shatter;
    this.place(r.object, [0, 0, 0], null, burst);
    this.color(r.material, [1, 1, 1, alpha]);
    r.object.enabled = r.triangles > 0;
  }

  private updateBloom(freed: boolean, fc: number, t: number): void {
    const cm = this.frame.cm;
    if (!freed) {
      this.ring.enabled = false;
      this.disc.enabled = false;
      this.petals.forEach(p => p.enabled = false);
      return;
    }
    const centre: V3 = [(this.figs[0].meet[0] + this.figs[1].meet[0]) / 2, (this.figs[0].meet[1] + this.figs[1].meet[1]) / 2,
      (this.figs[0].meet[2] + this.figs[1].meet[2]) / 2];
    // Expanding halo ring across the spread.
    const rp = (fc - SEQ.bloom[0]) / SEQ.bloom[1];
    if (rp > 0 && rp < 1) {
      const ease = 1 - Math.pow(1 - rp, 3);
      const radius = (.5 + 11 * ease) * cm, i = Math.pow(1 - rp, 1.5) * Math.min(1, rp * 8) * .9;
      this.place(this.ring, centre, this.frame.R, radius);
      this.color(this.ringMat, [1 * i, .92 * i, .78 * i, i]);
      this.ring.enabled = true;
    } else this.ring.enabled = false;
    // Soft light facing the reader where the hands meet; peaks, then stays as a gentle glow.
    const dp = fc - SEQ.disc[0];
    if (dp > 0) {
      const peak = Math.max(0, Math.sin(Math.PI * clamp01(dp / SEQ.disc[1])));
      const rest = clamp01(dp / SEQ.disc[1]) * (.28 + .07 * Math.sin(2 * Math.PI * t / 6));
      const i = Math.max(peak, rest);
      const size = (1.6 + 2.2 * peak + 1.2 * clamp01(dp / SEQ.disc[1])) * cm;
      this.place(this.disc, centre, qMul(this.frame.R, qAxis(Math.PI / 2, 1, 0, 0)), size);
      this.color(this.discMat, [1 * i, .9 * i, .76 * i, i]);
      this.disc.enabled = true;
    }
    // Petals and ribbons: a blue/amber double helix spiralling out around both women.
    const n = this.frame.n, a = this.frame.a, b = this.frame.b;
    let any = false;
    this.petals.forEach((petal, k) => {
      const p = (fc - SEQ.petals[0] - k * .05) / SEQ.petals[1];
      if (p <= 0 || p >= 1) { petal.enabled = false; return; }
      any = true;
      const out = 1 - Math.pow(1 - p, 2);
      const jitter = hash(k, 7, 11);
      const phi = (k % 2 ? Math.PI : 0) + Math.floor(k / 2) * .7 + out * Math.PI * 3.2;
      const r = (1.2 + 9 * out) * (.8 + .4 * jitter) * cm;
      const h = (-2.5 + 6 * p + 1.2 * Math.sin(p * 9 + k)) * cm;
      const pos = add(add(centre, add(scale(a, Math.cos(phi) * r), scale(b, Math.sin(phi) * r))), scale(n, h));
      const size = (.45 + .25 * jitter) * cm * Math.min(1, p * 10) * Math.min(1, (1 - p) * 4);
      let rot = qMul(this.frame.R, qAxis(phi + Math.PI / 2, 0, 0, 1));
      rot = qMul(rot, qAxis(p * Math.PI * 4 + k, 1, 0, 0));
      this.place(petal, pos, rot, size);
      petal.enabled = size > 1e-6;
    });
    if (!any) this.petals.forEach(p => p.enabled = false);
  }

  // ---------------------------------------------------------------- Lens plumbing

  private child(name: string, parent: SceneObject): SceneObject {
    const object = global.scene.createSceneObject(name);
    object.setParent(parent);
    object.layer = parent.layer;
    return object;
  }

  private material(tex: Texture, solid: boolean, blend: BlendMode): Material {
    const mat = this.ctx.material.clone();
    const pass = mat.mainPass;
    pass.baseTex = tex;
    pass.baseColor = new vec4(1, 1, 1, 1);
    pass.blendMode = blend;
    pass.depthWrite = solid;
    pass.depthTest = true;
    pass.twoSided = true;
    return mat;
  }

  private texture(pixels: Uint8Array): Texture {
    const tex = ProceduralTextureProvider.createWithFormat(TEX, TEX, TextureFormat.RGBA8Unorm);
    (tex.control as ProceduralTextureProvider).setPixels(0, 0, TEX, TEX, pixels);
    return tex;
  }

  private builder(mesh: Mesh): MeshBuilder {
    const builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    builder.topology = MeshTopology.Triangles;
    builder.indexType = MeshIndexType.UInt16;
    if (mesh.verts.length > 0) {
      builder.appendVerticesInterleaved(mesh.verts);
      builder.appendIndices(mesh.indices);
    }
    builder.updateMesh();
    return builder;
  }

  private visual(object: SceneObject, mesh: Mesh, material: Material, order: number): RenderMeshVisual {
    const visual = object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    if (mesh.verts.length > 0) visual.mesh = this.builder(mesh).getMesh();
    visual.mainMaterial = material;
    visual.setRenderOrder(order);
    return visual;
  }

  private place(object: SceneObject, p: V3, r: Q | null, s: number): void {
    const tr = object.getTransform();
    this.v3.x = p[0]; this.v3.y = p[1]; this.v3.z = p[2];
    tr.setLocalPosition(this.v3);
    if (r) {
      this.q.w = r[0]; this.q.x = r[1]; this.q.y = r[2]; this.q.z = r[3];
      tr.setLocalRotation(this.q);
    }
    this.v3.x = s; this.v3.y = s; this.v3.z = s;
    tr.setLocalScale(this.v3);
  }

  /** Sets baseColor only when it visibly changed (no per-frame material churn). */
  private color(mat: Material, c: number[]): void {
    const last = this.colorCache.get(mat);
    if (last && Math.abs(last[0] - c[0]) < .002 && Math.abs(last[1] - c[1]) < .002 &&
        Math.abs(last[2] - c[2]) < .002 && Math.abs(last[3] - c[3]) < .002) return;
    this.colorCache.set(mat, [c[0], c[1], c[2], c[3]]);
    this.c4.x = c[0]; this.c4.y = c[1]; this.c4.z = c[2]; this.c4.w = c[3];
    mat.mainPass.baseColor = this.c4;
  }
}

function idleState(): FF3DState {
  return {
    t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0,
    icicles: 0, calm: false, icePull: 0, freed: false,
  };
}
