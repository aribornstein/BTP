// Flame & Frost, spread III — Variant A "Pop-up Theatre".
//
// The open book becomes a Victorian cut-paper pop-up theatre that springs up from the paper. Joy's painted
// spread is the backdrop (drawn below us at z = 0, never covered near the faces); in front of it stand,
// in clearly separated depth planes:
//   h 0.1   frost rime / flame licks laid on the robes (trapped only, Joy's fern + flame sprites, additive)
//   h 0.3+  two arched stage bays: a frost-lace arch (left) and an ember-filigree arch (right), each framing
//           one woman's head with a clean gap; a brass proscenium arch above them; brass rosettes, sun brooch
//   h 0-5   three staggered stage wings per side cut from Joy's painted sky (icy blue left, ember sky right)
//           with feathered rims, luminous cut edges and fern / flame filigree; ground rows + footlights in front
//   centre  the dividing curtain (frost half / ember half) hanging in the gutter between the women
// Freed (s.freed latches): the curtain gathers and is drawn aside along the rod, the bays' inner pillars
// fold away, a grand golden arch pops up over both women, the frost wings unfurl into translucent shimmering
// filigree, the flame wings turn to calm gold, footlights bloom warm with light shafts, gem stars float in.
// Pure function of FF3DState + dt (deterministic freed choreography, no timers, no input).
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc, spawn, ATLAS_RECTS, atlasUV, glowTexture, rimTexture, solidTexture, clamp01, lerp } from "./SkinHelpers";
import type { P2, P3, UVRect, Spawned } from "./SkinHelpers";

// ------------------------------------------------------------------ constants (cm, spread centre origin)

const DEG = Math.PI / 180;
const Y_BASE = -7.45;            // front line where the stage pieces are glued to the page
const BAY_CX = 6.25, BAY_SY = 3.0, BAY_RX = 5.3, BAY_RY = 4.2;   // bay arches (apex y 7.2, clears both heads)
const LACE_GROW_X = 0.5, LACE_GROW_Y = 0.38;
const GRAND_CY = 1.7, GRAND_RX = 11.75, GRAND_RY = 6.9;
const ROD_Y = 7.42;
const END = 6;                   // freed choreography length (s)

const zBrass = (y: number): number => 0.45 + (y - Y_BASE) * 0.16;
const zLace = (y: number): number => 0.22 + (y - Y_BASE) * 0.085;
const zGrand = (y: number): number => 0.9 + (y - Y_BASE) * 0.2;

function smooth(x: number): number { const t = clamp01(x); return t * t * (3 - 2 * t); }
function fin(x: number, d: number): number { return typeof x === "number" && isFinite(x) ? x : d; }
/** Pop-up snap: 0 -> 1 with a small overshoot over `dur` seconds. */
function popEase(t: number, dur: number): number {
  const k = clamp01(t / dur) - 1, c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * k * k * k + c1 * k * k;
}
/** Rect of Joy's base painting (900 x 600 px canvas, y down) as atlas UVs. */
function paintUV(x0: number, y0: number, x1: number, y1: number): UVRect {
  return atlasUV({ x0: 2 + x0, y0: 2 + y0, x1: 2 + x1, y1: 2 + y1 });
}
const FULL: UVRect = { u0: 0.01, v0: 0.01, u1: 0.99, v1: 0.99 };

// ------------------------------------------------------------------ procedural textures (black = transparent)

function makeTex(w: number, h: number, f: (x: number, y: number) => number[]): Texture {
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = f((i + 0.5) / w, (j + 0.5) / h), o = (j * w + i) * 4;
    for (let k = 0; k < 4; k++) data[o + k] = Math.max(0, Math.min(255, Math.round((c[k] === undefined ? 1 : c[k]) * 255)));
  }
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  return t;
}

/** Tiny line canvas used to draw filigree into an intensity field. */
class Ink {
  readonly a: Float32Array;
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.a = new Float32Array(w * h); }
  dot(x: number, y: number, r: number, v: number): void {
    const x0 = Math.max(0, Math.floor(x - r - 1)), x1 = Math.min(this.w - 1, Math.ceil(x + r + 1));
    const y0 = Math.max(0, Math.floor(y - r - 1)), y1 = Math.min(this.h - 1, Math.ceil(y + r + 1));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot(i + 0.5 - x, j + 0.5 - y), k = clamp01(1 - (d - r * 0.5) / (r * 0.5 + 0.8));
      const o = j * this.w + i;
      this.a[o] = Math.max(this.a[o], v * k);
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, v: number): void {
    const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
    for (let i = 0; i <= n; i++) { const t = i / n; this.dot(lerp(x0, x1, t), lerp(y0, y1, t), lerp(r0, r1, t), v); }
  }
  tex(r: number, g: number, b: number, glowR: number, glowG: number, glowB: number, vignette: boolean = false): Texture {
    return makeTex(this.w, this.h, (x, y) => {
      const vig = vignette ? Math.pow(clamp01(1 - Math.hypot(x * 2 - 1, y * 2 - 1) * 0.92), 0.8) : 1;
      const k = vig * this.a[Math.min(this.h - 1, Math.floor(y * this.h)) * this.w + Math.min(this.w - 1, Math.floor(x * this.w))];
      const core = Math.pow(k, 1.6);
      return [glowR * k + (r - glowR) * core, glowG * k + (g - glowG) * core, glowB * k + (b - glowB) * core, 1];
    });
  }
}
function hash(a: number, b: number): number { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); }

/** Frost-fern filigree for the frost wings: stems with alternating fronds and sparkle dots. */
function frostFiligree(vignette: boolean = false): Texture {
  const ink = new Ink(128, 128);
  for (let s = 0; s < 4; s++) {
    const bx = 14 + s * 30 + hash(s, 1) * 8, lean = (hash(s, 2) - 0.5) * 18, top = 10 + hash(s, 3) * 26;
    ink.line(bx, 127, bx + lean, top, 1.3, 0.6, 1);
    for (let k = 0; k < 9; k++) {
      const t = 0.12 + k * 0.095, x = lerp(bx, bx + lean, t), y = lerp(127, top, t), len = 14 * (1 - t * 0.7), side = k % 2 ? 1 : -1;
      ink.line(x, y, x + side * len * 0.75, y - len * 0.65, 0.9, 0.35, 0.8);
      ink.line(x + side * len * 0.4, y - len * 0.35, x + side * len * 0.55, y - len * 0.1, 0.5, 0.3, 0.55);
    }
  }
  for (let i = 0; i < 40; i++) ink.dot(hash(i, 9) * 128, hash(i, 10) * 128, 0.8 + hash(i, 11), 0.9);
  return ink.tex(0.92, 0.98, 1, 0.42, 0.7, 1, vignette);
}
/** Ember filigree for the flame wings: rising flame swirls and spark droplets. */
function emberFiligree(): Texture {
  const ink = new Ink(128, 128);
  for (let s = 0; s < 6; s++) {
    const bx = 10 + s * 21, ph = hash(s, 4) * 6, amp = 5 + hash(s, 5) * 6, top = 8 + hash(s, 6) * 40;
    let px = bx, py = 127;
    for (let y = 126; y >= top; y -= 3) {
      const t = (127 - y) / (127 - top), x = bx + Math.sin(y * 0.09 + ph) * amp * t;
      ink.line(px, py, x, y, lerp(1.6, 0.4, t), lerp(1.6, 0.4, t), 1 - 0.3 * t);
      px = x; py = y;
    }
  }
  for (let i = 0; i < 30; i++) ink.dot(hash(i, 12) * 128, hash(i, 13) * 110, 0.8 + hash(i, 14) * 0.9, 0.85);
  return ink.tex(1, 0.93, 0.7, 1, 0.48, 0.14);
}
/** Lace band (along u = 256 px, across v = 32 px): edge threads + ring medallions + icicle teeth. */
function laceBand(warm: boolean): Texture {
  const ink = new Ink(256, 32), motifs = 18;
  ink.line(0, 5, 256, 5, 0.9, 0.9, 0.9); ink.line(0, 27, 256, 27, 0.9, 0.9, 0.9);
  for (let m = 0; m < motifs; m++) {
    const cx = (m + 0.5) * 256 / motifs;
    for (let a = 0; a < 24; a++) {
      const t0 = a / 24 * Math.PI * 2, t1 = (a + 1) / 24 * Math.PI * 2;
      ink.line(cx + Math.cos(t0) * 5, 16 + Math.sin(t0) * 5, cx + Math.cos(t1) * 5, 16 + Math.sin(t1) * 5, 0.7, 0.7, 0.85);
    }
    ink.dot(cx, 16, 1.4, 1);
    const ex = cx + 128 / motifs;
    if (warm) { ink.line(ex, 27, ex - 2, 12, 1.2, 0.3, 0.8); ink.line(ex, 5, ex + 2, 20, 1.2, 0.3, 0.8); }
    else { ink.line(ex, 5, ex, 15, 1.1, 0.3, 0.8); ink.line(ex, 27, ex, 17, 1.1, 0.3, 0.8); ink.line(ex - 3, 16, ex + 3, 16, 0.4, 0.4, 0.6); }
  }
  return warm ? ink.tex(1, 0.9, 0.6, 1, 0.5, 0.15) : ink.tex(0.92, 0.98, 1, 0.45, 0.72, 1);
}
/** Brass band: bright engraved core with two fine rim lines (symmetric across v). */
function brassBand(): Texture {
  return makeTex(8, 32, (_x, y) => {
    const d = Math.abs(y - 0.5) * 2;
    const k = 0.55 * Math.exp(-d * d * 5) + 0.6 * Math.exp(-Math.pow((d - 0.78) / 0.09, 2)) + 0.45 * Math.exp(-Math.pow(d / 0.12, 2));
    const hot = Math.exp(-Math.pow(d / 0.12, 2));
    return [clamp01(k * lerp(1, 1.1, hot)), clamp01(k * lerp(0.72, 1, hot)), clamp01(k * lerp(0.32, 0.85, hot)), 1];
  });
}
/** Curtain velvet folds (u along the drop, v across), additive. */
function curtainTex(r: number, g: number, b: number): Texture {
  return makeTex(64, 32, (x, y) => {
    const fold = 0.3 + 0.7 * Math.pow(Math.cos(y * Math.PI * 3), 2);
    const edge = Math.exp(-Math.pow(Math.min(y, 1 - y) / 0.06, 2));
    const hem = Math.exp(-Math.pow((x - 0.96) / 0.02, 2));
    const k = clamp01(0.55 * fold + 0.6 * edge + 0.5 * hem) * (1 - 0.25 * x);
    const w = 0.35 * edge + 0.3 * hem;
    return [lerp(r, 1, w) * k, lerp(g, 1, w) * k, lerp(b, 1, w) * k, 1];
  });
}
/** Four-point twinkle star. */
function starTex(): Texture {
  return makeTex(64, 64, (x, y) => {
    const dx = Math.abs(x * 2 - 1), dy = Math.abs(y * 2 - 1);
    const k = Math.max(Math.exp(-dx * 16) * Math.exp(-dy * 2.6), Math.exp(-dy * 16) * Math.exp(-dx * 2.6)) + 0.6 * Math.exp(-(dx * dx + dy * dy) * 18);
    return [clamp01(k), clamp01(k), clamp01(k), 1];
  });
}
/** Symmetric light pillar (bright centre line, fades to both ends and sides). */
function pillarTex(): Texture {
  return makeTex(32, 64, (x, y) => {
    const k = Math.pow(clamp01(1 - Math.abs(x * 2 - 1)), 2.2) * Math.pow(Math.sin(Math.PI * y), 1.4);
    return [k, k, k, 1];
  });
}
function gemTex(): Texture {
  return makeTex(4, 16, (_x, y) => { const k = Math.abs(y * 2 - 1); return [lerp(0.55, 1, k), lerp(0.55, 1, k), lerp(0.55, 1, k), 1]; });
}

// ------------------------------------------------------------------ geometry helpers

function ccwArea(p: P2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
  return a / 2;
}
/** Ear clipping for a simple polygon (any winding); returns index triples into p. */
function earClip(p: P2[]): number[] {
  const idx = p.map((_, i) => i);
  if (ccwArea(p) < 0) idx.reverse();
  const out: number[] = [];
  const inside = (q: P2, a: P2, b: P2, c: P2): boolean => {
    const s = (u: P2, v: P2, w: P2): number => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    return s(a, b, q) > 0 && s(b, c, q) > 0 && s(c, a, q) > 0;
  };
  let guard = p.length * p.length + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = p[i0], b = p[i1], c = p[i2];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-9) continue;
      let blocked = false;
      for (const j of idx) { if (j !== i0 && j !== i1 && j !== i2 && inside(p[j], a, b, c)) { blocked = true; break; } }
      if (blocked) continue;
      out.push(i0, i1, i2); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) { out.push(idx[idx.length - 1], idx[0], idx[1]); idx.splice(0, 1); }
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}
/** Filled polygon, UVs by projecting the bbox into `r`. */
function polyFill(acc: MeshAcc, p: P2[], z: number, r: UVRect): void {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  const base = acc.vertexCount;
  for (const q of p) acc.v(q[0], q[1], z, lerp(r.u0, r.u1, (q[0] - x0) / (x1 - x0 || 1)), lerp(r.v0, r.v1, (q[1] - y0) / (y1 - y0 || 1)));
  const tri = earClip(p);
  for (let i = 0; i < tri.length; i += 3) acc.tri(base + tri[i], base + tri[i + 1], base + tri[i + 2]);
}
/** Feather ring with mitred outward normals (u 0 at the edge -> 1 outside) for rimTexture(). */
function featherPoly(acc: MeshAcc, p: P2[], z: number, width: number): void {
  const sgn = ccwArea(p) >= 0 ? 1 : -1, n = p.length, inner: number[] = [], outer: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    let e1x = b[0] - a[0], e1y = b[1] - a[1], e2x = c[0] - b[0], e2y = c[1] - b[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1; e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    let nx = sgn * (e1y + e2y), ny = -sgn * (e1x + e2x); const ln = Math.hypot(nx, ny) || 1; nx /= ln; ny /= ln;
    const cosHalf = Math.max(0.55, nx * sgn * e1y - ny * sgn * e1x);
    const w = width / cosHalf;
    inner.push(acc.v(b[0], b[1], z, 0.02, 0.5));
    outer.push(acc.v(b[0] + nx * w, b[1] + ny * w, z, 0.98, 0.5));
  }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; acc.tri(inner[i], outer[i], outer[j]); acc.tri(inner[i], outer[j], inner[j]); }
}
function mirrorX(acc: MeshAcc): void { for (let i = 0; i < acc.data.length; i += 5) acc.data[i] = -acc.data[i]; }

/** Leg (outer, up) + half-ellipse arch path from the outer side over the apex to the inner spring. */
function bayPath(side: number, rx: number, ry: number, zf: (y: number) => number, segs: number): P3[] {
  const cx = side * BAY_CX, xo = cx + side * rx, path: P3[] = [];
  const legN = Math.max(2, Math.ceil((BAY_SY - Y_BASE) / 0.6));
  for (let i = 0; i < legN; i++) { const y = lerp(Y_BASE, BAY_SY, i / legN); path.push([xo, y, zf(y)]); }
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI, x = cx + side * rx * Math.cos(a), y = BAY_SY + ry * Math.sin(a);
    path.push([x, y, zf(y)]);
  }
  return path;
}
/** Inner pillar of a bay, relative to its pivot at the inner spring point. */
function innerLegPath(xi: number, zf: (y: number) => number): P3[] {
  const path: P3[] = [], n = Math.ceil((BAY_SY - Y_BASE) / 0.6), z0 = zf(BAY_SY);
  for (let i = 0; i <= n; i++) { const y = lerp(BAY_SY, Y_BASE, i / n); path.push([0, y - BAY_SY, zf(y) - z0]); }
  void xi;
  return path;
}
/** Quad standing on the page: base centre (cx, cy, cz), leaning back `lean` deg from vertical; local y from h0 to h1. */
function standQuad(acc: MeshAcc, cx: number, cy: number, cz: number, w: number, h0: number, h1: number, lean: number, r: UVRect): void {
  const uy = Math.sin(lean * DEG), uz = Math.cos(lean * DEG);
  const P = (x: number, h: number): P3 => [cx + x, cy + uy * h, cz + uz * h];
  acc.quad(P(-w / 2, h1), P(w / 2, h1), P(w / 2, h0), P(-w / 2, h0), r);
}

// Wing outlines in local wing space: x = inward from the outer edge, y = up the flat (counter-clockwise).
function frostWingShape(w: number, h: number): P2[] {
  // A frost-fern frond: full paper body, leaflets sweeping up and inward, a curled crown.
  const p: P2[] = [[0, 0], [w * 0.72, 0]];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const y0 = h * (0.03 + i * 0.135), body = 0.7 - 0.055 * i, tip = 1 - 0.07 * i;
    p.push([w * body, y0 + h * 0.02], [w * (body + (tip - body) * 0.55), y0 + h * 0.06], [w * tip, y0 + h * 0.12], [w * (body - 0.03), y0 + h * 0.1]);
  }
  p.push([w * 0.4, h * 0.88], [w * 0.42, h * 0.97], [w * 0.3, h * 1.04], [w * 0.16, h * 1.02], [w * 0.08, h * 0.95], [0, h * 0.9]);
  return p;
}
function flameWingShape(w: number, h: number): P2[] {
  // Flame flat: licking tongues curling up and inward, a tall tongue crowning it.
  const p: P2[] = [[0, 0], [w * 0.74, 0]];
  for (let i = 0; i < 4; i++) {
    const y0 = h * (0.03 + i * 0.19), body = 0.7 - 0.07 * i, tip = 1 - 0.08 * i;
    p.push([w * body, y0 + h * 0.02], [w * (body + (tip - body) * 0.7), y0 + h * 0.06], [w * tip, y0 + h * 0.17],
      [w * (body + (tip - body) * 0.35), y0 + h * 0.13], [w * (body - 0.06), y0 + h * 0.15]);
  }
  p.push([w * 0.44, h * 0.86], [w * 0.4, h * 0.97], [w * 0.22, h * 1.12], [w * 0.16, h * 1.0], [w * 0.06, h * 0.96], [0, h * 0.88]);
  return p;
}
/** Joy's frost ferns cut along their sawtooth silhouette (drops the faint gradient box around them). */
const FERN_POLY: P2[] = [[906, 546], [925, 420], [937, 352], [948, 440], [982, 402], [995, 470], [1036, 391], [1048, 480],
  [1107, 436], [1115, 490], [1162, 450], [1170, 500], [1220, 487], [1232, 546]];
function fernRow(acc: MeshAcc, cx: number, cy: number, cz: number, w: number, h: number, lean: number, flip: boolean): void {
  const uy = Math.sin(lean * DEG), uz = Math.cos(lean * DEG), base = acc.vertexCount, loc: P2[] = [];
  for (const q of FERN_POLY) {
    const x = ((q[0] - 906) / (1232 - 906) - 0.5) * w * (flip ? -1 : 1), y = (546 - q[1]) / (546 - 352) * h;
    loc.push([x, y]);
    acc.v(cx + x, cy + uy * y, cz + uz * y, q[0] / 2048, 1 - q[1] / 2048);
  }
  const tri = earClip(loc);
  for (let i = 0; i < tri.length; i += 3) acc.tri(base + tri[i], base + tri[i + 1], base + tri[i + 2]);
}

// ------------------------------------------------------------------ module

type Wing = { lean: SceneObject; swing: SceneObject; body: Spawned; rim: Spawned; fili: Spawned; edge: Spawned; side: number; i: number };

class PopupTheatre implements FF3DModule {
  private ctx: FF3DContext;
  private root: SceneObject;
  private cm: number;
  private origin: vec3;
  private v3 = new vec3(0, 0, 0);
  private c4 = new vec4(1, 1, 1, 1);
  private cache = new Map<Material, number[]>();
  private destroyed = false;
  private latched = false;
  private fc = 0;
  private lastT = 0;

  private wings: Wing[] = [];
  private brass: Spawned[] = [];
  private frostLace!: Spawned; private emberLace!: Spawned;
  private innerLegs: { pivot: SceneObject; parts: Spawned[] }[] = [];
  private curtains: { pivot: SceneObject; mesh: Spawned; side: number }[] = [];
  private rod!: Spawned; private brooch!: Spawned; private rosettes!: Spawned;
  private grand!: SceneObject; private grandParts: Spawned[] = [];
  private gems!: SceneObject; private gemBlue!: Spawned; private gemGold!: Spawned; private glints!: Spawned;
  private lampsCold!: Spawned; private lampsWarm!: Spawned; private trough!: Spawned; private shafts!: Spawned;
  private fernRow!: Spawned; private flameRowPivot!: SceneObject; private flameRow!: Spawned;
  private rime!: Spawned; private licks!: Spawned; private iceIntact!: Spawned; private iceCracked!: Spawned;
  private heart!: Spawned; private heartUp!: Spawned; private tabs: Spawned[] = [];

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    const L = ctx.layout;
    this.cm = L.cm > 0 ? L.cm : 1;
    this.origin = L.toLocal(0.5, 0.5, 0);
    this.root = this.node("Popup Theatre", ctx.parent);
    this.root.getTransform().setLocalPosition(this.origin);
    this.setScaleZ(0.02);
    this.build();
    this.update(idle(), 0);
  }

  // ---------------------------------------------------------------- build

  private node(name: string, parent: SceneObject): SceneObject {
    const o = global.scene.createSceneObject(name);
    o.setParent(parent);
    o.layer = parent.layer;
    return o;
  }
  private put(o: SceneObject, x: number, y: number, z: number): void {
    this.v3.x = x; this.v3.y = y; this.v3.z = z; o.getTransform().setLocalPosition(this.v3);
  }
  private scale(o: SceneObject, x: number, y: number, z: number): void {
    this.v3.x = x; this.v3.y = y; this.v3.z = z; o.getTransform().setLocalScale(this.v3);
  }
  private rot(o: SceneObject, angle: number, ax: number, ay: number, az: number): void {
    this.v3.x = ax; this.v3.y = ay; this.v3.z = az;
    o.getTransform().setLocalRotation(quat.angleAxis(angle, this.v3));
  }
  private setScaleZ(k: number): void { this.scale(this.root, this.cm, this.cm, this.cm * k); }
  private mk(parent: SceneObject, name: string, acc: MeshAcc, tex: Texture, add: boolean, order: number): Spawned {
    return spawn(this.ctx, parent, name, acc, tex, add ? BlendMode.Add : BlendMode.Normal, order);
  }

  private build(): void {
    const R = this.root;
    const brassTex = brassBand(), frostBand = laceBand(false), emberBand = laceBand(true);
    const glowGold = glowTexture(64, 1, 0.8, 0.45, 1.8), glowCold = glowTexture(64, 0.55, 0.8, 1, 1.8), glowWarm = glowTexture(64, 1, 0.55, 0.2, 1.8);
    const star = starTex();

    // --- Stage wings: Joy's painted sky cut into frost-fern / flame-tongue flats, three per side, staggered in depth.
    const frostSky = paintUV(300, 30, 445, 96), emberSky = paintUV(705, 26, 875, 96);
    const fFili = frostFiligree(), eFili = emberFiligree();
    const frostRim = rimTexture(0.62, 0.78, 0.97), emberRim = rimTexture(0.96, 0.6, 0.4);
    const tabTex = solidTexture(0.96, 0.86, 0.7, 0.8);
    const specs = [{ y: 5.0, w: 3.3, h: 5.2 }, { y: 0.9, w: 2.8, h: 4.4 }, { y: -3.2, w: 2.3, h: 3.6 }];
    for (const side of [-1, 1]) {
      specs.forEach((sp, i) => {
        const lean = this.node((side < 0 ? "Frost" : "Flame") + " wing " + i, R);
        this.put(lean, side * 11.92, sp.y, 0.06);
        this.rot(lean, 65 * DEG, 1, 0, 0);
        const swing = this.node("swing", lean);
        const shape = side < 0 ? frostWingShape(sp.w, sp.h) : flameWingShape(sp.w, sp.h);
        const body = new MeshAcc(), rim = new MeshAcc(), fili = new MeshAcc(), edge = new MeshAcc();
        polyFill(body, shape, 0, side < 0 ? frostSky : emberSky);
        featherPoly(rim, shape, -0.004, 0.16);
        polyFill(fili, shape, 0.012, FULL);
        const edgePath: P3[] = shape.slice(1).map(q => [q[0], q[1], 0.02] as P3);
        edge.ribbon(edgePath, () => 0.07, { u0: 0.02, u1: 0.98, v0: 0.2, v1: 0.8 });
        if (side > 0) { mirrorX(body); mirrorX(rim); mirrorX(fili); mirrorX(edge); }
        const w: Wing = {
          lean, swing, side, i,
          rim: this.mk(swing, "wing rim", rim, side < 0 ? frostRim : emberRim, false, 2),
          body: this.mk(swing, "wing paper", body, this.ctx.atlas, false, 3),
          fili: this.mk(swing, "wing filigree", fili, side < 0 ? fFili : eFili, true, 24),
          edge: this.mk(swing, "wing cut edge", edge, side < 0 ? frostBand : emberBand, true, 25),
        };
        w.body.material.mainPass.depthWrite = true;
        this.wings.push(w);
        // Paper glue tab where the wing folds onto the page (pop-up mechanics).
        const tab = new MeshAcc(), x0 = side * 11.92, x1 = side * (11.92 - sp.w * 0.62);
        tab.fill([[x0, sp.y + 0.02], [x1, sp.y + 0.02], [x1 + side * 0.22, sp.y - 0.24], [x0, sp.y - 0.24]], 0.05, 0.5, 0.5);
        this.tabs.push(this.mk(R, "wing glue tab", tab, tabTex, false, 4));
      });
    }

    // --- Stage-floor dressing on the robes (trapped): Joy's frost ferns and flame tongues, additive.
    const flameUV = atlasUV(ATLAS_RECTS.flameDrips, 3);
    const flameUp: UVRect = { u0: flameUV.u0, u1: flameUV.u1, v0: flameUV.v1, v1: flameUV.v0 };   // tongues point up
    const rime = new MeshAcc(); rime.plane(-7.4, -4.4, 0.12, 8.2, 5.2, FULL);
    this.rime = this.mk(R, "frost rime", rime, frostFiligree(true), true, 21);
    const licks = new MeshAcc(); licks.plane(8.0, -3.9, 0.14, 7.2, 5.6, flameUp);
    this.licks = this.mk(R, "flame licks", licks, this.ctx.atlas, true, 21);
    const iceI = new MeshAcc(); standQuad(iceI, -1.35, -1.6, 0.35, 1.7, 0, 1.5, 40, atlasUV(ATLAS_RECTS.iceIntact, 2));
    this.iceIntact = this.mk(R, "ice cuff", iceI, this.ctx.atlas, true, 22);
    const iceC = new MeshAcc(); standQuad(iceC, -1.35, -1.6, 0.35, 1.7, 0, 1.5, 40, atlasUV(ATLAS_RECTS.iceCracked, 2));
    this.iceCracked = this.mk(R, "ice cuff cracked", iceC, this.ctx.atlas, true, 22);

    // --- Arched stage bays: frost-lace (left) & ember-filigree (right) inner arches, brass proscenium arches.
    for (const side of [-1, 1]) {
      const lace = new MeshAcc();
      lace.ribbon(bayPath(side, BAY_RX + LACE_GROW_X, BAY_RY + LACE_GROW_Y, zLace, 30), () => 0.46, { u0: 0, u1: 1, v0: 0.02, v1: 0.98 });
      const s = this.mk(R, side < 0 ? "frost lace arch" : "ember lace arch", lace, side < 0 ? frostBand : emberBand, true, 22);
      if (side < 0) this.frostLace = s; else this.emberLace = s;
      const brass = new MeshAcc();
      brass.ribbon(bayPath(side, BAY_RX, BAY_RY, zBrass, 30), () => 0.24, { u0: 0.5, u1: 0.5, v0: 0, v1: 1 });
      this.brass.push(this.mk(R, "brass arch", brass, brassTex, true, 26));
      // Inner pillars (fold away when freed).
      const parts: Spawned[] = [];
      const xiB = side * (BAY_CX - BAY_RX), xiL = side * (BAY_CX - BAY_RX - LACE_GROW_X);
      const pivB = this.node("inner pillar", R); this.put(pivB, xiB, BAY_SY, zBrass(BAY_SY));
      const lb = new MeshAcc(); lb.ribbon(innerLegPath(xiB, zBrass), () => 0.24, { u0: 0.5, u1: 0.5, v0: 0, v1: 1 });
      parts.push(this.mk(pivB, "inner brass pillar", lb, brassTex, true, 26));
      const rz = new MeshAcc(); rz.plane(0, 0, 0.05, 0.5, 0.5, atlasUV(ATLAS_RECTS.valveWheel, 2));
      parts.push(this.mk(pivB, "inner rosette", rz, this.ctx.atlas, true, 29));
      this.innerLegs.push({ pivot: pivB, parts });
      const pivL = this.node("inner lace pillar", R); this.put(pivL, xiL, BAY_SY, zLace(BAY_SY));
      const ll = new MeshAcc(); ll.ribbon(innerLegPath(xiL, zLace), () => 0.46, { u0: 0, u1: 0.45, v0: 0.02, v1: 0.98 });
      this.innerLegs.push({ pivot: pivL, parts: [this.mk(pivL, "inner lace pillar", ll, side < 0 ? frostBand : emberBand, true, 22)] });
    }
    // Curtain rod, brass rosettes at the arch springs, Joy's sun token as the curtain brooch.
    const rod = new MeshAcc(); rod.ribbon([[-11.7, ROD_Y, zBrass(ROD_Y) + 0.12], [11.7, ROD_Y, zBrass(ROD_Y) + 0.12]], () => 0.2, { u0: 0.5, u1: 0.5, v0: 0, v1: 1 });
    this.rod = this.mk(R, "curtain rod", rod, brassTex, true, 28);
    const ros = new MeshAcc(), wheel = atlasUV(ATLAS_RECTS.valveWheel, 2);
    for (const x of [-11.55, 11.55]) ros.plane(x, BAY_SY, zBrass(BAY_SY) + 0.05, 0.62, 0.62, wheel);
    for (const x of [-11.7, 11.7]) ros.plane(x, ROD_Y, zBrass(ROD_Y) + 0.15, 0.7, 0.7, wheel);
    this.rosettes = this.mk(R, "brass rosettes", ros, this.ctx.atlas, true, 29);
    const br = new MeshAcc(); br.plane(0, ROD_Y, zBrass(ROD_Y) + 0.2, 1.1, 1.0, atlasUV(ATLAS_RECTS.sunToken, 2));
    this.brooch = this.mk(R, "sun brooch", br, this.ctx.atlas, true, 29);

    // --- The dividing curtain in the gutter: frost half + ember half, hung from the rod.
    for (const side of [-1, 1]) {
      const piv = this.node(side < 0 ? "frost curtain" : "ember curtain", R);
      const zTop = zBrass(ROD_Y) + 0.08;
      this.put(piv, side * 0.27, ROD_Y, zTop);
      const acc = new MeshAcc(), path: P3[] = [], drop = ROD_Y - Y_BASE;
      for (let i = 0; i <= 14; i++) { const d = drop * i / 14; path.push([0, -d, zBrass(ROD_Y - d) + 0.08 - zTop]); }
      acc.ribbon(path, t => 0.54 + 0.04 * t, FULL);
      const tex = side < 0 ? curtainTex(0.5, 0.78, 1) : curtainTex(1, 0.48, 0.16);
      this.curtains.push({ pivot: piv, mesh: this.mk(piv, "curtain", acc, tex, true, 27), side });
    }

    // --- Ground rows + footlights along the front edge.
    const fern = new MeshAcc(); fernRow(fern, -8.6, -7.1, 0.06, 5.6, 2.3, 32, false); fernRow(fern, -3.6, -7.15, 0.06, 4.6, 1.7, 30, true);
    this.fernRow = this.mk(R, "fern ground row", fern, this.ctx.atlas, true, 23);
    this.flameRowPivot = this.node("flame ground row", R); this.put(this.flameRowPivot, 6.5, -7.1, 0.06);
    const flame = new MeshAcc(); standQuad(flame, 0, 0, 0, 9.8, 0, 2.3, 32, flameUp);
    this.flameRow = this.mk(this.flameRowPivot, "flame ground row", flame, this.ctx.atlas, true, 23);
    const lc = new MeshAcc(), lw = new MeshAcc(), sh = new MeshAcc();
    for (let i = 0; i < 9; i++) {
      const x = -9.6 + i * 2.4;
      standQuad(x < 0 ? lc : lw, x, -7.72, 0.2, 1.3, -0.65, 0.65, 30, FULL);
      standQuad(sh, x, -7.6, 0.25, 1.5, -0.2, 3.4, 18, FULL);
    }
    this.lampsCold = this.mk(R, "footlights frost", lc, glowCold, true, 30);
    this.lampsWarm = this.mk(R, "footlights ember", lw, glowWarm, true, 30);
    this.lampsCold.material.mainPass.baseTex = glowGold; this.lampsWarm.material.mainPass.baseTex = glowGold;
    this.shafts = this.mk(R, "footlight shafts", sh, pillarTex(), true, 31);
    const tr = new MeshAcc(); standQuad(tr, 0, -7.86, 0.05, 21.6, 0, 0.3, 30, atlasUV(ATLAS_RECTS.goldBar, 1));
    this.trough = this.mk(R, "footlight trough", tr, this.ctx.atlas, true, 29);

    // --- Freed: grand golden arch uniting both bays (pops up from the page).
    this.grand = this.node("grand arch", R);
    const ga = new MeshAcc(), gl = new MeshAcc(), gp: P3[] = [], gq: P3[] = [];
    const legN = 10;
    for (let i = 0; i < legN; i++) { const y = lerp(Y_BASE, GRAND_CY, i / legN); gp.push([-GRAND_RX, y, zGrand(y)]); }
    for (let s = 0; s <= 44; s++) { const a = Math.PI - (s / 44) * Math.PI, y = GRAND_CY + GRAND_RY * Math.sin(a); gp.push([GRAND_RX * Math.cos(a), y, zGrand(y)]); }
    for (let i = 1; i <= legN; i++) { const y = lerp(GRAND_CY, Y_BASE, i / legN); gp.push([GRAND_RX, y, zGrand(y)]); }
    for (let s = 0; s <= 44; s++) {
      const a = Math.PI - (s / 44) * Math.PI, y = GRAND_CY + (GRAND_RY + 0.55) * Math.sin(a);
      gq.push([(GRAND_RX + 0.25) * Math.cos(a), y, zGrand(y) - 0.25]);
    }
    ga.ribbon(gp, () => 0.3, { u0: 0.5, u1: 0.5, v0: 0, v1: 1 });
    gl.ribbon(gq, () => 0.5, { u0: 0, u1: 1, v0: 0.02, v1: 0.98 });
    this.grandParts.push(this.mk(this.grand, "grand brass arch", ga, brassTex, true, 32));
    this.grandParts.push(this.mk(this.grand, "grand ember lace", gl, emberBand, true, 32));

    // --- Freed: floating gem stars (above the arches and up the parted gutter) + twinkles.
    this.gems = this.node("gem stars", R);
    const gB = new MeshAcc(), gG = new MeshAcc(), gl2 = new MeshAcc(), gt = gemTex();
    const gemPts: number[][] = [
      [-8.2, 7.6, 3.4], [-5.6, 8.4, 3.8], [-3.0, 8.9, 4.1], [0, 9.3, 4.4], [3.0, 8.9, 4.1], [5.6, 8.4, 3.8], [8.2, 7.6, 3.4],
      [0.15, 6.2, 3.1], [-0.18, 4.7, 2.7], [0.18, 3.2, 2.3], [-0.12, 1.7, 1.9], [0.1, 0.4, 1.5],
    ];
    gemPts.forEach((p, i) => {
      const big = i === 3 ? 1.5 : i < 7 ? 1 : 0.7;
      (i % 2 ? gB : gG).gem(p[0], p[1], p[2], 0.2 * big, 0.2 * big, 0.3 * big, 6, { u0: 0.5, u1: 0.5, v0: 0, v1: 1 });
      standQuad(gl2, p[0], p[1], p[2] - 0.55 * big, 1.1 * big, 0, 1.1 * big, 35, FULL);
    });
    this.gemBlue = this.mk(this.gems, "gem stars frost", gB, gt, true, 33);
    this.gemGold = this.mk(this.gems, "gem stars gold", gG, gt, true, 33);
    this.glints = this.mk(this.gems, "gem twinkles", gl2, star, true, 34);

    // --- Freed: warm light where their hands meet over the baluster.
    const ht = new MeshAcc(); ht.plane(0, -0.7, 0.3, 5.2, 4.6, FULL);
    this.heart = this.mk(R, "union glow", ht, glowGold, true, 35);
    const hu = new MeshAcc(); standQuad(hu, 0, -1.4, 0.3, 3.2, -0.6, 2.6, 40, FULL);
    this.heartUp = this.mk(R, "union glow halo", hu, glowGold, true, 35);
  }

  // ---------------------------------------------------------------- per frame

  update(s: FF3DState, dt: number): void {
    if (this.destroyed) return;
    try { this.tick(s, dt); } catch (e) { print("[popup-theatre] update failed: " + e); }
  }

  private tick(s: FF3DState, dt: number): void {
    const step = Math.min(0.1, Math.max(0, fin(dt, 0)));
    const t = Math.max(0, fin(s.t, 0));
    if (t + 0.5 < this.lastT && !s.freed) { this.latched = false; this.fc = 0; }
    this.lastT = t;
    if (s.freed && !this.latched) { this.latched = true; this.fc = t < 0.25 ? END : 0; }
    if (this.latched) this.fc = Math.min(END + 60, this.fc + step);
    const fc = this.latched ? this.fc : -1;

    // Pop-up: the whole theatre springs up off the page as the spread opens.
    this.setScaleZ(Math.max(0.02, popEase(t, 1.1)));

    const frost = clamp01(fin(s.frost, 0) + 0.3 * fin(s.icicles, 0));
    const fire = clamp01(fin(s.fire, 1));
    const crackStage = Math.max(0, Math.min(4, Math.floor(fin(s.crackStage, 0))));
    const flick = 0.5 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 13.1 + 1.7) + 0.2 * Math.sin(t * 23.7 + 0.4);
    const gather = smooth(fc / 0.9), slide = smooth((fc - 0.5) / 1.1), legs = smooth((fc - 0.2) / 0.9);
    const grand = smooth((fc - 0.6) / 1.4), unfurl = smooth((fc - 0.4) / 1.6), lights = smooth((fc - 0.9) / 1.4);
    const gems = smooth((fc - 1.4) / 1.6);
    const tw = (k: number): number => 0.72 + 0.28 * Math.sin(t * 2.3 + k * 1.7);
    const fl = 1 + 0.12 * flick * (1 - lights);

    // Wings: closing in while trapped; frost unfurls into translucent filigree, flame calms to gold.
    for (const w of this.wings) {
      const beta = lerp(-10, 36 + 4 * w.i, unfurl) * DEG * -w.side;
      this.rot(w.swing, beta, 0, 1, 0);
      const grow = 1 + 0.12 * unfurl;
      this.scale(w.swing, grow, grow, 1);
      // Paper dissolves (never a grey half-alpha state at rest): the freed wing is pure luminous filigree.
      const alpha = 1 - smooth(unfurl * 1.4);
      this.col(w.body.material, 1, 1, 1, alpha);
      w.body.material.mainPass.depthWrite = alpha > 0.6;
      this.col(w.rim.material, 1, 1, 1, alpha);
      w.body.object.enabled = w.rim.object.enabled = alpha > 0.01;
      if (w.side < 0) {
        const k = lerp(0.3 + 0.25 * frost, 1.5 * tw(w.i), unfurl);
        this.add(w.fili.material, 0.75, 0.92, 1, k);
        this.add(w.edge.material, 0.8, 0.95, 1, lerp(0.75, 1.4 * tw(w.i + 3), unfurl));
      } else {
        const k = lerp((0.3 + 0.35 * fire) * fl, 1.1 * tw(w.i), unfurl);
        this.add(w.fili.material, lerp(1, 1, unfurl), lerp(0.62, 0.84, unfurl), lerp(0.3, 0.5, unfurl), k);
        this.add(w.edge.material, 1, lerp(0.7, 0.86, unfurl), lerp(0.4, 0.55, unfurl), lerp(0.8 * fl, 1.1, unfurl));
      }
    }
    const tabA = 1 - smooth(unfurl * 1.4);
    for (const tab of this.tabs) { this.col(tab.material, 1, 1, 1, tabA); tab.object.enabled = tabA > 0.01; }

    // Trapped dressing: frost rime on her robe, flame licks on hers, the ice cuff on the frost woman's hands.
    const rimeK = 0.6 * frost * (1 - unfurl);
    this.add(this.rime.material, 0.75, 0.92, 1.1, rimeK); this.rime.object.enabled = rimeK > 0.01;
    const lickK = fire * 0.55 * fl * (1 - lights) + 0.15 * lights;
    this.add(this.licks.material, 1, lerp(0.75, 0.9, lights), lerp(0.7, 0.6, lights), lickK);
    this.licks.object.enabled = lickK > 0.01;
    const cuff = (1 - gather) * (this.latched ? 1 : 1 - 0.4 * clamp01(fin(s.icePull, 0)));
    this.iceIntact.object.enabled = cuff > 0.01 && crackStage < 2 && !this.latched;
    this.iceCracked.object.enabled = cuff > 0.01 && (crackStage >= 2 || this.latched);
    this.add(this.iceIntact.material, 0.8, 0.95, 1.1, 0.6 * cuff);
    this.add(this.iceCracked.material, 0.8, 0.95, 1.1, 0.6 * cuff);

    // Bays.
    this.add(this.frostLace.material, 0.75, 0.92, 1, lerp(0.55 + 0.3 * frost, 1.0 * tw(1), lights));
    this.add(this.emberLace.material, 1, lerp(0.7, 0.86, lights), lerp(0.45, 0.6, lights), lerp((0.5 + 0.35 * fire) * fl, 0.95 * tw(2), lights));
    for (const b of this.brass) this.add(b.material, 1, 0.92, 0.85, 0.75 + 0.35 * lights);
    this.innerLegs.forEach((l, i) => {
      const k = Math.max(0.001, 1 - legs);
      this.scale(l.pivot, k, k, k);
      l.pivot.enabled = k > 0.01;
      for (const p of l.parts) {
        if (i % 2 === 0) this.add(p.material, 1, 0.88, 0.7, p === l.parts[0] ? 0.75 : 0.5);
        else if (i < 2) this.add(p.material, 0.75, 0.92, 1, 0.55 + 0.3 * frost);
        else this.add(p.material, 1, 0.7, 0.45, (0.5 + 0.35 * fire) * fl);
      }
    });
    this.add(this.rod.material, 1, 0.92, 0.85, 0.8 + 0.3 * lights);
    this.add(this.rosettes.material, 1, 0.85, 0.6, 0.55 + 0.2 * lights);
    this.add(this.brooch.material, 1, 0.95, 0.85, 0.8 + 0.7 * lights * tw(5));

    // Curtain up: both halves part a little and rise into the rod.
    void slide;
    for (const c of this.curtains) {
      this.put(c.pivot, c.side * lerp(0.27, 0.7, gather), ROD_Y, zBrass(ROD_Y) + 0.08);
      const len = Math.max(0.001, 1 - gather);
      this.scale(c.pivot, 1, len, len);
      c.pivot.enabled = len > 0.01;
      this.add(c.mesh.material, 1, 1, 1, 0.95 * (c.side < 0 ? 1 : fl) * (0.4 + 0.6 * len));
    }

    // Ground rows and footlights.
    this.add(this.fernRow.material, 0.8, 0.95, 1.1, lerp(0.7 + 0.3 * frost, 1.1 * tw(7), lights));
    const fh = lerp(1, 0.5, lights) * (1 + 0.06 * flick * (1 - lights));
    this.scale(this.flameRowPivot, 1, fh, fh);
    this.add(this.flameRow.material, 1, lerp(0.85, 0.95, lights), lerp(0.8, 0.7, lights), lerp(0.75 * fire + 0.2, 0.7, lights));
    const lampOn = 0.32 + 0.85 * lights;
    this.add(this.lampsCold.material, lerp(0.55, 1, lights), lerp(0.78, 0.85, lights), lerp(1, 0.6, lights), lampOn);
    this.add(this.lampsWarm.material, 1, lerp(0.62, 0.85, lights), lerp(0.35, 0.6, lights), lampOn * (1 + 0.1 * flick * (1 - lights)));
    this.add(this.trough.material, 1, 1, 1, 0.6 + 0.5 * lights);
    this.shafts.object.enabled = lights > 0.01;
    this.add(this.shafts.material, 1, 0.82, 0.5, 0.6 * lights);

    // Grand arch pops up; gem stars float in; warm union glow at the joined hands.
    this.grand.enabled = grand > 0.002;
    this.scale(this.grand, 1, 1, Math.max(0.02, grand));
    this.add(this.grandParts[0].material, 1, 0.92, 0.82, 1.05 * grand);
    this.add(this.grandParts[1].material, 1, 0.86, 0.6, 0.85 * grand * tw(4));
    this.gems.enabled = gems > 0.002;
    this.put(this.gems, 0, 0, lerp(-1.6, 0, gems) + 0.12 * Math.sin(t * 1.3) * gems);
    this.add(this.gemBlue.material, 0.6, 0.85, 1, 1.1 * gems * tw(6));
    this.add(this.gemGold.material, 1, 0.82, 0.45, 1.1 * gems * tw(8));
    this.add(this.glints.material, 1, 0.95, 0.85, 0.75 * gems * tw(9));
    const heart = lights * (0.85 + 0.15 * Math.sin(t * 2 * Math.PI / 5));
    this.heart.object.enabled = this.heartUp.object.enabled = heart > 0.01;
    this.add(this.heart.material, 1, 0.85, 0.6, 0.55 * heart);
    this.add(this.heartUp.material, 1, 0.85, 0.6, 0.5 * heart);
  }

  /** Additive tint: colour * intensity (alpha 1). */
  private add(m: Material, r: number, g: number, b: number, k: number): void {
    const i = Math.max(0, k);
    this.col(m, r * i, g * i, b * i, 1);
  }
  private col(m: Material, r: number, g: number, b: number, a: number): void {
    const last = this.cache.get(m);
    if (last && Math.abs(last[0] - r) < 0.002 && Math.abs(last[1] - g) < 0.002 && Math.abs(last[2] - b) < 0.002 && Math.abs(last[3] - a) < 0.002) return;
    this.cache.set(m, [r, g, b, a]);
    this.c4.x = r; this.c4.y = g; this.c4.z = b; this.c4.w = a;
    m.mainPass.baseColor = this.c4;
  }

  setVisible(v: boolean): void { if (!this.destroyed) this.root.enabled = v; }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try { this.root.destroy(); } catch (e) { print("[popup-theatre] cleanup skipped: " + e); }
    this.wings = []; this.brass = []; this.innerLegs = []; this.curtains = []; this.tabs = []; this.grandParts = [];
    this.cache.clear();
  }
}

function idle(): FF3DState {
  return { t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0,
    icicles: 0, calm: false, icePull: 0, freed: false };
}

export const popupTheatreSkin: FF3DSkin = {
  id: "popup-theatre",
  name: "Pop-up Theatre",
  tagline: "A Victorian cut-paper theatre springs from the gutter; the curtain rises and both women stand united in footlight gold",
  build(ctx: FF3DContext): FF3DModule[] { return [new PopupTheatre(ctx)]; },
};
export default popupTheatreSkin;
