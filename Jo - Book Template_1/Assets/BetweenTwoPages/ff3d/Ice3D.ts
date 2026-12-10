// Real-3D ice for spread III "Flame & Frost": a faceted crystal casing that stands out of the page around the
// frost woman's ice block, frost spikes growing out of the frost page, emissive crack ribbons that latch per
// crackStage, a stage-4 loosening, an icePull slide, a seeded shatter -> glittering motes on `freed`, and real
// icicles under the ice block and on the baluster. Plain runtime SceneObjects + MeshBuilder only.
//
// Colour comes from three small procedural textures (no asset files):
//  - ice   64x64: a 4x4 grid of 16x16 "tone tiles". Every triangle samples one tile with corner uvs, so each
//          flat facet has its own tone AND a bright, barycentric edge rim (bright edges, translucent faces).
//  - crack 32x16: a soft white-cyan ribbon (additive).
//  - glint 32x32: a soft four-pointed star (additive) used for motes, drips and ambient twinkles.
// Everything animates from transforms; meshes are rewritten only when a quantized state changes
// (spikes/icicles) or at <=30 Hz for the few active sparkle slots.
import type { FF3DContext, FF3DModule, FF3DState } from "./FF3DTypes";
import { columnAnchor, COLUMN_TOP_CM } from "./Baluster3D";

const TAU = Math.PI * 2;
const TEX = 64;
const TILE = 16;
const STRIDE = 5; // x y z u v

// ------------------------------------------------------------------ small helpers

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function sstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function fin(x: unknown, d: number = 0): number { return typeof x === "number" && isFinite(x) ? x : d; }
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function put(px: Uint8Array, o: number, r: number, g: number, b: number, a: number): void {
  px[o] = Math.max(0, Math.min(255, Math.round(r)));
  px[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
  px[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
  px[o + 3] = Math.max(0, Math.min(255, Math.round(a)));
}

function procTexture(w: number, h: number, fill: (i: number, j: number, px: Uint8Array, o: number) => void): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) fill(i, j, data, (j * w + i) * 4);
  (tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  return tex;
}

/** 16 tone tiles; tone 0 = deep glacial blue, 15 = near white. Edge rim glows where a barycentric coord -> 0. */
function makeIceTexture(): Texture {
  const rand = rng(7);
  return procTexture(TEX, TEX, (i, j, px, o) => {
    const k = (j >> 4) * 4 + (i >> 4);
    const x = (i & 15) / 15, y = (j & 15) / 15;
    const e = Math.min(1 - x - y, x, y); // <= 0 outside the triangle half of the tile
    const f = k / 15;
    const rim = Math.pow(clamp01(1 - Math.max(0, e) / 0.1), 1.6);
    const mid = clamp01(f * 2), top = clamp01(f * 2 - 1);
    // deep (96,150,214) -> frost (178,216,244) -> white (244,251,255)
    const br = lerp(lerp(96, 178, mid), 244, top);
    const bg = lerp(lerp(150, 216, mid), 251, top);
    const bb = lerp(lerp(214, 244, mid), 255, top);
    const grain = (rand() - 0.5) * 7;
    const pocket = sstep(0.05, 0.33, Math.max(0, e)); // faces thin out toward their middle
    const alpha = (0.34 + 0.3 * f) * lerp(1, 0.78, pocket) + 0.6 * rim;
    put(px, o, lerp(br, 255, rim * 0.88) + grain, lerp(bg, 255, rim * 0.9) + grain, lerp(bb, 255, rim * 0.92) + grain, alpha * 255);
  });
}

function makeCrackTexture(): Texture {
  return procTexture(32, 16, (i, j, px, o) => {
    const u = i / 31, v = Math.abs((j / 15) * 2 - 1);
    const core = Math.exp(-(v * v) / 0.07);
    const halo = Math.exp(-(v * v) / 0.55) * 0.34;
    const ends = sstep(0, 0.1, u) * sstep(1, 0.88, u);
    const a = clamp01((core + halo) * ends);
    put(px, o, lerp(150, 235, core), lerp(220, 250, core), 255, a * 255);
  });
}

function makeGlintTexture(): Texture {
  return procTexture(32, 32, (i, j, px, o) => {
    const x = (i + 0.5) / 16 - 1, y = (j + 0.5) / 16 - 1;
    const r2 = x * x + y * y;
    const rayX = Math.exp(-Math.abs(y) * 26) * Math.exp(-Math.abs(x) * 2.4);
    const rayY = Math.exp(-Math.abs(x) * 26) * Math.exp(-Math.abs(y) * 2.4);
    const glow = Math.exp(-r2 * 14);
    const edge = sstep(1, 0.8, Math.sqrt(r2));
    const a = clamp01((glow + 0.85 * Math.max(rayX, rayY)) * edge);
    put(px, o, lerp(170, 235, glow), lerp(214, 245, glow), 255, a * 255);
  });
}

// ------------------------------------------------------------------ mesh wrapper

type MeshCfg = { data: number[]; indices?: number[] };

class Mesh3 {
  readonly builder: MeshBuilder;
  readonly data: number[];
  readonly count: number;
  readonly triangles: number;
  private readonly scratch: number[] = [0, 0, 0, 0, 0];

  constructor(cfg: MeshCfg) {
    this.data = cfg.data;
    this.count = cfg.data.length / STRIDE;
    const indices = cfg.indices || Array.from({ length: this.count }, (_, i) => i);
    this.triangles = indices.length / 3;
    this.builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    this.builder.topology = MeshTopology.Triangles;
    this.builder.indexType = MeshIndexType.UInt16;
    this.builder.appendVerticesInterleaved(cfg.data);
    this.builder.appendIndices(indices);
    this.builder.updateMesh();
  }

  /** Writes vertices [from, to) from `data` into the builder without allocating. */
  flush(from: number = 0, to: number = this.count, update: boolean = true): void {
    const s = this.scratch, d = this.data;
    for (let i = from; i < to; i++) {
      const o = i * STRIDE;
      s[0] = d[o]; s[1] = d[o + 1]; s[2] = d[o + 2]; s[3] = d[o + 3]; s[4] = d[o + 4];
      this.builder.setVertexInterleaved(i, s);
    }
    if (update) this.builder.updateMesh();
  }
}

/** uv of corner 0/1/2 of tone tile `tone` (corner 0 = (0,0), 1 = (1,0), 2 = (0,1) inside the tile). */
function tileU(tone: number, corner: number): number {
  return ((tone % 4) * TILE + 0.5 + (corner === 1 ? TILE - 1 : 0)) / TEX;
}
function tileV(tone: number, corner: number): number {
  return (Math.floor(tone / 4) * TILE + 0.5 + (corner === 2 ? TILE - 1 : 0)) / TEX;
}
function tone15(x: number): number { return Math.max(0, Math.min(15, Math.round(x))); }

// ------------------------------------------------------------------ crystal shards (static geometry)

type ShardGeo = {
  data: number[];
  n: number;
  a: number[][]; b: number[][]; apex: number[]; // ring vertices relative to the centroid (cm)
  centre: number[];                              // centroid in cluster space (cm)
  tipCm: number[];                               // apex in cluster space (cm)
};

const LIGHT = [-0.35, 0.55, 0.75];

function rodrigues(p: number[], ax: number, ay: number, az: number, ang: number): number[] {
  const c = Math.cos(ang), s = Math.sin(ang);
  const dot = ax * p[0] + ay * p[1] + az * p[2];
  const cx = ay * p[2] - az * p[1], cy = az * p[0] - ax * p[2], cz = ax * p[1] - ay * p[0];
  return [p[0] * c + cx * s + ax * dot * (1 - c), p[1] * c + cy * s + ay * dot * (1 - c), p[2] * c + cz * s + az * dot * (1 - c)];
}

function buildShard(rand: () => number, n: number, R: number, phi: number, H: number, r0: number, lean: number): ShardGeo {
  const a: number[][] = [], b: number[][] = [];
  const spin = rand() * TAU;
  for (let k = 0; k < n; k++) {
    const ang = spin + TAU * (k + (rand() - 0.5) * 0.4) / n;
    const r1 = r0 * (0.78 + 0.44 * rand());
    const r2 = r1 * (0.6 + 0.25 * rand());
    a.push([r1 * Math.cos(ang), r1 * Math.sin(ang), 0]);
    b.push([r2 * Math.cos(ang + 0.12), r2 * Math.sin(ang + 0.12), H * (0.62 + 0.14 * rand())]);
  }
  let apex = [(rand() - 0.5) * r0 * 0.5, (rand() - 0.5) * r0 * 0.5, H];
  const ax = -Math.sin(phi), ay = Math.cos(phi);
  const place = (p: number[]): number[] => {
    const q = rodrigues(p, ax, ay, 0, lean);
    return [q[0] + R * Math.cos(phi), q[1] + R * Math.sin(phi), q[2]];
  };
  const A = a.map(place), B = b.map(place);
  apex = place(apex);
  // Centroid of all rim vertices; geometry is stored relative to it so the shard can spin about itself.
  let cx = apex[0], cy = apex[1], cz = apex[2], cnt = 1;
  for (const p of A.concat(B)) { cx += p[0]; cy += p[1]; cz += p[2]; cnt++; }
  cx /= cnt; cy /= cnt; cz /= cnt;
  const rel = (p: number[]): number[] => [p[0] - cx, p[1] - cy, p[2] - cz];
  const ra = A.map(rel), rb = B.map(rel), rt = rel(apex);
  const tris: number[][][] = [];
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    tris.push([ra[k], ra[k2], rb[k2]], [ra[k], rb[k2], rb[k]], [rb[k], rb[k2], rt]);
  }
  const ll = Math.hypot(LIGHT[0], LIGHT[1], LIGHT[2]);
  const data: number[] = [];
  for (const t of tris) {
    const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2];
    const vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1], vz = t[2][2] - t[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const mx = (t[0][0] + t[1][0] + t[2][0]) / 3, my = (t[0][1] + t[1][1] + t[2][1]) / 3, mz = (t[0][2] + t[1][2] + t[2][2]) / 3;
    if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const lit = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / ll);
    let tone = tone15(2 + 12 * lit + (rand() - 0.5) * 3);
    if (rand() < 0.16) tone = tone15(tone + 3); // a few extra-bright facets
    for (let c = 0; c < 3; c++) data.push(t[c][0], t[c][1], t[c][2], tileU(tone, c), tileV(tone, c));
  }
  return { data, n, a: ra, b: rb, apex: rt, centre: [cx, cy, cz], tipCm: apex };
}

/** A zig-zag crack ribbon (plus one branch) lying 0.04 cm off the most viewer-facing side of a shard. */
function buildCrack(geo: ShardGeo, rand: () => number): MeshCfg {
  const { n, a, b, apex } = geo;
  const view = [0, -0.35, 0.9];
  let best = 0, bestDot = -9;
  const normals: number[][] = [];
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    const ux = a[k2][0] - a[k][0], uy = a[k2][1] - a[k][1], uz = a[k2][2] - a[k][2];
    const vx = b[k][0] - a[k][0], vy = b[k][1] - a[k][1], vz = b[k][2] - a[k][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const mx = a[k][0] + a[k2][0], my = a[k][1] + a[k2][1], mz = a[k][2] + a[k2][2];
    if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    normals.push([nx, ny, nz]);
    const d = nx * view[0] + ny * view[1] + nz * view[2];
    if (d > bestDot) { bestDot = d; best = k; }
  }
  const k = best, k2 = (best + 1) % n, nrm = normals[best];
  const surf = (s: number, lat: number): number[] => {
    const e0 = [lerp(a[k][0], a[k2][0], lat), lerp(a[k][1], a[k2][1], lat), lerp(a[k][2], a[k2][2], lat)];
    const e1 = [lerp(b[k][0], b[k2][0], lat), lerp(b[k][1], b[k2][1], lat), lerp(b[k][2], b[k2][2], lat)];
    let p: number[];
    if (s <= 0.62) {
      const t = s / 0.62;
      p = [lerp(e0[0], e1[0], t), lerp(e0[1], e1[1], t), lerp(e0[2], e1[2], t)];
    } else {
      const t = (s - 0.62) / 0.38;
      p = [lerp(e1[0], apex[0], t), lerp(e1[1], apex[1], t), lerp(e1[2], apex[2], t)];
    }
    return [p[0] + nrm[0] * 0.04, p[1] + nrm[1] * 0.04, p[2] + nrm[2] * 0.04];
  };
  const main: number[][] = [];
  const ss = [0.06, 0.22, 0.38, 0.55, 0.72, 0.9];
  let lat = 0.5;
  for (const s of ss) { lat = clamp01(lat + (rand() - 0.5) * 0.5); main.push(surf(s, lerp(0.2, 0.8, lat))); }
  const branch: number[][] = [main[2]];
  const dir = rand() < 0.5 ? -1 : 1;
  const bl = lat;
  for (let j = 1; j <= 3; j++) branch.push(surf(0.38 + j * 0.1, clamp01(0.2 + 0.6 * clamp01(bl + dir * 0.22 * j))));
  const data: number[] = [], indices: number[] = [];
  const ribbon = (pts: number[][], w0: number): void => {
    const base = data.length / STRIDE;
    for (let j = 0; j < pts.length; j++) {
      const p0 = pts[Math.max(0, j - 1)], p1 = pts[Math.min(pts.length - 1, j + 1)];
      const tx = p1[0] - p0[0], ty = p1[1] - p0[1], tz = p1[2] - p0[2];
      let wx = nrm[1] * tz - nrm[2] * ty, wy = nrm[2] * tx - nrm[0] * tz, wz = nrm[0] * ty - nrm[1] * tx;
      const wl = Math.hypot(wx, wy, wz) || 1;
      const w = w0 * (1 - 0.45 * (j / (pts.length - 1)));
      wx = wx / wl * w; wy = wy / wl * w; wz = wz / wl * w;
      const u = j / (pts.length - 1);
      data.push(pts[j][0] - wx, pts[j][1] - wy, pts[j][2] - wz, u, 0, pts[j][0] + wx, pts[j][1] + wy, pts[j][2] + wz, u, 1);
    }
    for (let j = 0; j < pts.length - 1; j++) {
      const q = base + j * 2;
      indices.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
  };
  ribbon(main, 0.05);
  ribbon(branch, 0.035);
  return { data, indices };
}

// ------------------------------------------------------------------ spikes / icicles (dynamic geometry)

const P = new Float64Array(27); // scratch: 4 base-ring + 4 mid-ring + apex, xyz each
const SIDE_LIGHT = [0.95, 0.45, 0.2, 0.65];

/** Two-tier 4-sided spike: 12 flat triangles = 36 vertices written at vertex `first`. */
function writeSpike(data: number[], first: number, bx: number, by: number, bz: number,
                    dx: number, dy: number, dz: number, r: number, len: number, tw: number): void {
  const flat = Math.abs(dy) > 0.7;
  // p1 = normalize(d x ref), p2 = d x p1
  const rx = 0, ry = flat ? 0 : 1, rz = flat ? 1 : 0;
  let p1x = dy * rz - dz * ry, p1y = dz * rx - dx * rz, p1z = dx * ry - dy * rx;
  const l1 = Math.hypot(p1x, p1y, p1z) || 1;
  p1x /= l1; p1y /= l1; p1z /= l1;
  const p2x = dy * p1z - dz * p1y, p2y = dz * p1x - dx * p1z, p2z = dx * p1y - dy * p1x;
  for (let k = 0; k < 4; k++) {
    const ang = tw + k * (TAU / 4);
    const c = Math.cos(ang), s = Math.sin(ang);
    const ox = c * p1x + s * p2x, oy = c * p1y + s * p2y, oz = c * p1z + s * p2z;
    const c2 = Math.cos(ang + 0.45), s2 = Math.sin(ang + 0.45);
    const mx = c2 * p1x + s2 * p2x, my = c2 * p1y + s2 * p2y, mz = c2 * p1z + s2 * p2z;
    P[k * 3] = bx + ox * r; P[k * 3 + 1] = by + oy * r; P[k * 3 + 2] = bz + oz * r;
    P[12 + k * 3] = bx + dx * len * 0.42 + mx * r * 0.62;
    P[12 + k * 3 + 1] = by + dy * len * 0.42 + my * r * 0.62;
    P[12 + k * 3 + 2] = bz + dz * len * 0.42 + mz * r * 0.62;
  }
  P[24] = bx + dx * len; P[25] = by + dy * len; P[26] = bz + dz * len;
  let v = first * STRIDE;
  const emit = (i: number): void => { data[v] = P[i]; data[v + 1] = P[i + 1]; data[v + 2] = P[i + 2]; v += STRIDE; };
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    emit(k * 3); emit(k2 * 3); emit(12 + k2 * 3);
    emit(k * 3); emit(12 + k2 * 3); emit(12 + k * 3);
    emit(12 + k * 3); emit(12 + k2 * 3); emit(24);
  }
}

function spikeData(count: number, rand: () => number, toneBias: number): number[] {
  const data: number[] = [];
  for (let s = 0; s < count; s++) {
    const bias = toneBias + (rand() - 0.5) * 3;
    for (let k = 0; k < 4; k++) {
      const lit = SIDE_LIGHT[k];
      const quadTone = tone15(2 + 11 * lit + bias);
      const tipTone = tone15(quadTone + 2);
      const tones = [quadTone, quadTone, tipTone];
      for (let f = 0; f < 3; f++) for (let c = 0; c < 3; c++) data.push(0, 0, 0, tileU(tones[f], c), tileV(tones[f], c));
    }
  }
  return data;
}

// ------------------------------------------------------------------ sparkles

const SLOT_MOTES = 0;            // 0..19 shatter motes
const SLOT_FLASH = 20;           // 20 shatter flash
const SLOT_DRIP = 21;            // 21..28 drips (4 under the ice, 4 on the baluster)
const SLOT_GLINT_CASING = 29;    // 29..34
const SLOT_GLINT_FROST = 35;     // 35..38
const SLOTS = 39;
const SPARK_VERTS = 12;

function sparkleData(): { data: number[]; indices: number[] } {
  const data: number[] = [], indices: number[] = [];
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let s = 0; s < SLOTS; s++) {
    for (let q = 0; q < 3; q++) {
      const base = (s * 3 + q) * 4;
      for (const c of uv) data.push(0, 0, 0, c[0], c[1]);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return { data, indices };
}

// ------------------------------------------------------------------ configuration records

type Shard = {
  obj: SceneObject; geo: ShardGeo;
  ox: number; oy: number; phase: number; sepGain: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number; az: number; spin: number; scale: number;
};
type Crack = { obj: SceneObject; level: number; shard: number };
type Spike = { bx: number; by: number; bz: number; dx: number; dy: number; dz: number; r: number; h: number; th: number; tw: number };
type Icicle = { bx: number; by: number; bz: number; dx: number; dy: number; dz: number; r: number; len: number; th: number; tw: number };
type Mote = { src: number; b: number; life: number; ox: number; oy: number; oz: number; vx: number; vy: number; vz: number; peak: number; w: number };

const SHARD_COUNT = 12;
const CRACK_SHARDS: number[][] = [[1, 1], [7, 1], [3, 2], [9, 2], [5, 3], [11, 3]];
const SHATTER_GRAVITY = [0, -6.5, -1.3];
const SHATTER_DONE = 3.1; // seconds after `freed` when the last mote has gone out
const SPIKES = 32;
const ICICLES_ICE = 7;
const ICICLES_BAL = 8;
const CAPITAL_R_CM = 1.12;       // Baluster3D abacus radius
const CAPITAL_Z_CM = COLUMN_TOP_CM - 0.34; // just under the abacus
const ICICLES = ICICLES_ICE + ICICLES_BAL;
const MOTES = 20;

export class Ice3D implements FF3DModule {
  private readonly ctx: FF3DContext;
  private readonly K: number;
  private readonly root: SceneObject;
  private readonly casing: SceneObject;
  private readonly iceBase: vec3;
  private readonly shards: Shard[] = [];
  private readonly cracks: Crack[] = [];
  private readonly crackMats: Material[] = [];
  private readonly casingMat: Material;
  private readonly spikeMesh: Mesh3;
  private readonly spikeObj: SceneObject;
  private readonly spikes: Spike[] = [];
  private readonly spikeGrowth: number[] = [];
  private readonly icicleMesh: Mesh3;
  private readonly icicleObj: SceneObject;
  private readonly icicles: Icicle[] = [];
  private readonly icicleGrowth: number[] = [];
  private readonly sparkMesh: Mesh3;
  private readonly sparkObj: SceneObject;
  private readonly motes: Mote[] = [];
  private readonly glintPhase: number[] = [];
  private readonly slotLive: boolean[] = [];
  private readonly slotDirty: boolean[] = [];
  private readonly textures: Texture[] = [];
  private readonly v3 = new vec3(0, 0, 0);
  private readonly q = new quat(1, 0, 0, 0);
  private readonly c4 = new vec4(1, 1, 1, 1);
  private readonly triangleTotal: number;

  // latched / smoothed state
  private first = true;
  private visible = true;
  private destroyed = false;
  private lastT = 0;
  private stage = 0;
  private crackT: number[] = [-99, -99, -99, -99, -99];
  private freed = false;
  private freedT = 0;
  private frostS = 0;
  private iceS = 0;
  private heatS = 0;
  private meltS = 0;
  private loose = 0;
  private pullS = 0;
  private casingGone = false;
  private frostQ = -1;
  private iceQ = -1;
  private crackKey: number[] = [-1, -1, -1];
  private casingKey = -1;
  private lastFlush = -99;
  private forceFlush = true;
  private lastTilt = 0;

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    this.K = ctx.layout.cm;
    const K = this.K;
    const layout = ctx.layout;
    const iceTex = makeIceTexture(), crackTex = makeCrackTexture(), glintTex = makeGlintTexture();
    this.textures.push(iceTex, crackTex, glintTex);

    this.root = this.child("Ice3D", ctx.parent);
    // toLocal's h is in local units (contract: h = cm means 1 cm off the paper)
    this.iceBase = layout.toLocal(layout.anchors.ice.u, layout.anchors.ice.v, 0.35 * K);

    // ---- casing: 12 irregular crystal shards in a crown (inner tall ring + outer leaning ring)
    this.casing = this.child("Ice3D Casing", this.root);
    this.casingMat = this.material(iceTex, BlendMode.Normal);
    const rand = rng(1337);
    const shardMeshes: Mesh3[] = [];
    for (let i = 0; i < SHARD_COUNT; i++) {
      const inner = i < 6;
      const ringI = inner ? i : i - 6;
      const phi = TAU * (ringI + (inner ? 0.15 : 0.5) + (rand() - 0.5) * 0.3) / 6;
      const R = inner ? 1.25 : 2.15;
      const H = inner ? 5.2 + 1.8 * rand() : 2.6 + 1.6 * rand();
      const r0 = inner ? 0.62 + 0.2 * rand() : 0.5 + 0.2 * rand();
      const lean = inner ? 0.07 + 0.1 * rand() : 0.38 + 0.12 * rand();
      const n = 5 + (i % 3);
      const geo = buildShard(rand, n, R, phi, H, r0, lean);
      const mesh = new Mesh3({ data: geo.data });
      shardMeshes.push(mesh);
      const vis = this.visual("Ice3D Shard " + i, this.casing, mesh, this.casingMat, 210);
      const ang = rand() * TAU, el = (rand() - 0.5) * 1.2;
      const ax = Math.cos(ang) * Math.cos(el), ay = Math.sin(ang) * Math.cos(el), az = Math.sin(el);
      const al = Math.hypot(ax, ay, az) || 1;
      const sp = 4 + 5 * rand();
      const out = Math.hypot(geo.centre[0], geo.centre[1]) || 1;
      this.shards.push({
        obj: vis, geo,
        ox: geo.centre[0] / out, oy: geo.centre[1] / out,
        phase: rand() * TAU, sepGain: 0.7 + 0.6 * rand(),
        vx: (geo.centre[0] / out) * (inner ? 3.6 : 6.2) * (0.8 + 0.4 * rand()) - 1.1,
        vy: (geo.centre[1] / out) * (inner ? 3.6 : 6.2) * (0.8 + 0.4 * rand()) + 1.6 + 1.4 * rand(),
        vz: 2.2 + 3.4 * rand(),
        ax: ax / al, ay: ay / al, az: az / al, spin: (rand() < 0.5 ? -1 : 1) * sp, scale: 1,
      });
      const sc = vis.getTransform();
      this.v3.x = K; this.v3.y = K; this.v3.z = K;
      sc.setLocalScale(this.v3);
    }
    // ---- crack ribbons, one object per (shard, level), children of their shard so they follow it
    for (let level = 1; level <= 3; level++) {
      const mat = this.material(crackTex, BlendMode.Add);
      this.crackMats[level] = mat;
    }
    const crackRand = rng(4242);
    for (const [shard, level] of CRACK_SHARDS) {
      const mesh = new Mesh3(buildCrack(this.shards[shard].geo, crackRand));
      shardMeshes.push(mesh);
      const obj = this.visual("Ice3D Crack " + level + "." + shard, this.shards[shard].obj, mesh, this.crackMats[level], 212);
      obj.enabled = false;
      this.cracks.push({ obj, level, shard });
    }

    // ---- frost spikes on the frost page (rebuilt only when the quantized frost changes)
    const sr = rng(99);
    const clusterCentres: number[][] = [];
    const bottom = (): number[] => [0.035 + 0.425 * sr(), 0.02 + 0.11 * sr()];
    const edge = (): number[] => sr() < 0.7 ? [0.02 + 0.05 * sr(), 0.14 + 0.82 * sr()] : [0.03 + 0.4 * sr(), 0.9 + 0.08 * sr()];
    for (let i = 0; i < 9; i++) clusterCentres.push(i < 6 ? bottom() : edge());
    for (let i = 0; i < SPIKES; i++) {
      const centre = clusterCentres[i % clusterCentres.length];
      const lead = i < clusterCentres.length;
      const u = clamp01(centre[0] + (lead ? 0 : (sr() - 0.5) * 0.05));
      const v = clamp01(centre[1] + (lead ? 0 : (sr() - 0.5) * 0.04));
      const pos = layout.toLocal(Math.min(0.47, u), v, 0.05 * K);
      const tilt = (lead ? 0.08 : 0.12) + 0.3 * sr(), ph = sr() * TAU;
      const h = lead ? 2.3 + 1.1 * sr() : 0.9 + 1.3 * sr();
      this.spikes.push({
        bx: pos.x, by: pos.y, bz: pos.z,
        dx: Math.sin(tilt) * Math.cos(ph), dy: Math.sin(tilt) * Math.sin(ph), dz: Math.cos(tilt),
        r: 0.1 + 0.055 * h, h, th: sr() * 0.72, tw: sr() * TAU,
      });
      this.spikeGrowth.push(0);
    }
    this.spikeMesh = new Mesh3({ data: spikeData(SPIKES, sr, 1) });
    const iceMat = this.material(iceTex, BlendMode.Normal);
    this.spikeObj = this.visual("Ice3D Frost Spikes", this.root, this.spikeMesh, iceMat, 205);
    this.spikeObj.enabled = false;

    // ---- icicles under the ice block and on the baluster's upper part
    const ir = rng(555);
    const a = layout.anchors;
    for (let i = 0; i < ICICLES_ICE; i++) {
      const f = (i + 0.5) / ICICLES_ICE;
      const centreBias = 1 - Math.abs(f - 0.5) * 1.1;
      const pos = layout.toLocal(a.ice.u + lerp(-0.052, 0.052, f) + (ir() - 0.5) * 0.008, a.ice.v - 0.085 - ir() * 0.01, 1.4 * K);
      this.icicles.push(this.icicle(pos, (0.9 + 1.9 * ir()) * (0.5 + 0.5 * centreBias), i / ICICLES_ICE * 0.8, ir));
    }
    // ... and from the rim of the real 3D column's capital (Baluster3D stands out of the spine)
    const col = columnAnchor(layout);
    const pw = layout.pageWidth > 0 ? layout.pageWidth : 12 * K, ph = layout.pageHeight > 0 ? layout.pageHeight : 16 * K;
    for (let i = 0; i < ICICLES_BAL; i++) {
      // spread over the lower half of the capital rim (the side that faces down the page)
      const ang = Math.PI * (1.08 + 0.84 * (i + 0.5) / ICICLES_BAL) + (ir() - 0.5) * 0.12;
      const rr = (CAPITAL_R_CM - 0.04 - ir() * 0.05) * K;
      const pos = layout.toLocal(col.u + Math.cos(ang) * rr / (2 * pw), col.v + Math.sin(ang) * rr / ph, (CAPITAL_Z_CM - ir() * 0.08) * K);
      this.icicles.push(this.icicle(pos, 0.8 + 1.2 * ir(), 0.15 + i / ICICLES_BAL * 0.65, ir));
    }
    for (let i = 0; i < ICICLES; i++) this.icicleGrowth.push(0);
    const data = spikeData(ICICLES, ir, 3);
    this.icicleMesh = new Mesh3({ data });
    this.icicleObj = this.visual("Ice3D Icicles", this.root, this.icicleMesh, iceMat, 206);
    this.icicleObj.enabled = false;

    // ---- sparkles: shatter motes, flash, drips, ambient glints
    const spark = sparkleData();
    this.sparkMesh = new Mesh3(spark);
    const glintMat = this.material(glintTex, BlendMode.Add);
    this.sparkObj = this.visual("Ice3D Sparkles", this.root, this.sparkMesh, glintMat, 220);
    const mr = rng(2024);
    for (let i = 0; i < MOTES; i++) {
      this.motes.push({
        src: i % SHARD_COUNT, b: 0.1 + 0.9 * (i / MOTES) + mr() * 0.06, life: 1.3 + 0.6 * mr(),
        ox: (mr() - 0.5) * 1.0, oy: (mr() - 0.5) * 1.0, oz: (mr() - 0.5) * 1.0,
        vx: (mr() - 0.5) * 1.6, vy: 1.1 + 2.4 * mr(), vz: 0.3 + 1.2 * mr(),
        peak: 0.26 + 0.26 * mr(), w: 14 + 14 * mr(),
      });
    }
    for (let i = 0; i < SLOTS; i++) { this.glintPhase.push(mr() * TAU); this.slotLive.push(false); this.slotDirty.push(false); }

    this.triangleTotal = shardMeshes.reduce((n, m) => n + m.triangles, 0) + this.spikeMesh.triangles
      + this.icicleMesh.triangles + this.sparkMesh.triangles;
    this.casing.getTransform().setLocalPosition(this.iceBase);
  }

  // ------------------------------------------------------------------ FF3DModule

  update(s: FF3DState, dt: number): void {
    if (this.destroyed) return;
    const t = fin(s.t), step = Math.max(0, Math.min(0.25, fin(dt, 1 / 60)));
    if (!this.first && t < this.lastT - 1) this.resetSession(); // spread reopened: t restarted
    const wasFirst = this.first;
    this.lastT = t;
    const k = (rate: number): number => 1 - Math.exp(-step * rate);

    // latches: cracks never heal, freed never un-frees
    const stageIn = Math.max(0, Math.min(4, Math.round(fin(s.crackStage))));
    if (stageIn > this.stage) {
      for (let lv = this.stage + 1; lv <= stageIn; lv++) this.crackT[lv] = wasFirst ? t - 10 : t;
      this.stage = stageIn;
    }
    if (s.freed && !this.freed) {
      this.freed = true;
      this.freedT = wasFirst ? t - 99 : t; // already won when the spread opens: no replay of the burst
      this.forceFlush = true;
    }
    // smoothing (snap on the first frame)
    const sn = wasFirst ? 1 : 0;
    this.frostS += (clamp01(fin(s.frost)) - this.frostS) * Math.max(sn, k(3.5));
    this.iceS += (clamp01(fin(s.icicles)) - this.iceS) * Math.max(sn, k(3));
    this.heatS += (clamp01(fin(s.heat)) - this.heatS) * Math.max(sn, k(4));
    this.meltS += (clamp01(fin(s.melt)) - this.meltS) * Math.max(sn, k(4));
    if (!this.freed) this.loose += ((this.stage >= 4 ? 1 : 0) - this.loose) * Math.max(sn, k(2.2));
    if (!this.freed) this.pullS += (clamp01(fin(s.icePull)) - this.pullS) * Math.max(sn, k(9));
    this.lastTilt = Math.max(-1, Math.min(1, fin(s.tilt)));
    this.first = false;

    const ft = this.freed ? t - this.freedT : -1;
    if (this.freed && ft >= SHATTER_DONE) this.casingGone = true;

    if (!this.visible) return;

    this.updateCasing(t, ft);
    this.updateCracks(t, ft);
    this.updateSpikes();
    this.updateIcicles();
    this.updateSparkles(t, ft);
  }

  setVisible(v: boolean): void {
    if (this.destroyed) return;
    this.visible = !!v;
    this.root.enabled = this.visible;
    if (this.visible) { this.frostQ = -1; this.iceQ = -1; this.forceFlush = true; }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy();
  }

  /** Read-only snapshot for tests/debugging. */
  getDebug(): {
    triangles: number; stage: number; freed: boolean; casingGone: boolean; loose: number; pull: number;
    shardsEnabled: number; cracksEnabled: number; spikesEnabled: boolean; iciclesEnabled: boolean; sparklesLive: number;
    spikeGrowth: number; icicleGrowth: number;
  } {
    let live = 0;
    for (const l of this.slotLive) if (l) live++;
    const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / (a.length || 1);
    return {
      triangles: this.triangleTotal, stage: this.stage, freed: this.freed, casingGone: this.casingGone,
      loose: this.loose, pull: this.pullS,
      shardsEnabled: this.shards.filter(s => s.obj.enabled).length,
      cracksEnabled: this.cracks.filter(c => c.obj.enabled).length,
      spikesEnabled: this.spikeObj.enabled, iciclesEnabled: this.icicleObj.enabled, sparklesLive: live,
      spikeGrowth: mean(this.spikeGrowth), icicleGrowth: mean(this.icicleGrowth),
    };
  }

  // ------------------------------------------------------------------ animation

  private resetSession(): void {
    this.stage = 0;
    this.crackT = [-99, -99, -99, -99, -99];
    this.freed = false;
    this.casingGone = false;
    this.loose = 0;
    this.pullS = 0;
    this.first = true;
    this.frostQ = -1; this.iceQ = -1;
    this.crackKey = [-1, -1, -1];
    this.casingKey = -1;
    this.forceFlush = true;
    for (let i = 0; i < SLOTS; i++) { this.slotLive[i] = false; this.slotDirty[i] = true; }
    for (const sh of this.shards) { sh.obj.enabled = true; sh.scale = 2; } // 2 forces a scale rewrite
  }

  /** Shard centre (cm, cluster space) before the shatter: rest position + loosening separation. */
  private restPos(i: number, t: number, out: number[]): void {
    const sh = this.shards[i], g = sh.geo;
    const sep = this.loose * 0.32 * sh.sepGain + this.pullS * 0.2 * this.loose;
    const trem = this.loose * 0.03 * (1 + this.pullS);
    out[0] = g.centre[0] + sh.ox * sep + trem * Math.sin(t * 21 + sh.phase);
    out[1] = g.centre[1] + sh.oy * sep + trem * Math.sin(t * 17 + sh.phase * 1.7);
    out[2] = g.centre[2] + this.loose * 0.18 * sh.sepGain + trem * Math.sin(t * 19 + sh.phase * 2.3);
  }

  private readonly tmp = [0, 0, 0];

  private shatterPos(i: number, tau: number, out: number[]): void {
    const sh = this.shards[i];
    this.restPos(i, 0, out);
    out[0] += sh.vx * tau + 0.5 * SHATTER_GRAVITY[0] * tau * tau;
    out[1] += sh.vy * tau + 0.5 * SHATTER_GRAVITY[1] * tau * tau;
    out[2] += sh.vz * tau + 0.5 * SHATTER_GRAVITY[2] * tau * tau;
  }

  private setEuler(x: number, y: number, z: number): quat {
    const cx = Math.cos(x / 2), sx = Math.sin(x / 2), cy = Math.cos(y / 2), sy = Math.sin(y / 2), cz = Math.cos(z / 2), sz = Math.sin(z / 2);
    const q = this.q;
    q.w = cx * cy * cz + sx * sy * sz;
    q.x = sx * cy * cz - cx * sy * sz;
    q.y = cx * sy * cz + sx * cy * sz;
    q.z = cx * cy * sz - sx * sy * cz;
    return q;
  }

  private casingOffset(t: number, out: number[]): void {
    const p = this.pullS, e = p * p * (3 - 2 * p);
    // slides off to the left (-x) and out of the page, hovering a little when idle
    out[0] = -5.2 * e;
    out[1] = 0.8 * e;
    out[2] = 3.2 * e + 0.06 * Math.sin(t * 1.6);
  }

  private updateCasing(t: number, ft: number): void {
    if (this.casingGone) {
      if (this.casing.enabled) this.casing.enabled = false;
      return;
    }
    const K = this.K, v = this.v3, o = this.tmp;
    this.casingOffset(t, o);
    v.x = this.iceBase.x + o[0] * K; v.y = this.iceBase.y + o[1] * K; v.z = this.iceBase.z + o[2] * K;
    const ct = this.casing.getTransform();
    ct.setLocalPosition(v);
    const p = this.pullS;
    ct.setLocalRotation(this.setEuler(0, p * 0.3, -this.lastTilt * 0.05 - p * 0.3));

    const shattering = ft >= 0;
    // casing material: heat warms the tint; the dissolve fades it out
    const fade = shattering ? 1 - sstep(0.7, 1.9, ft) : 1;
    const key = Math.round(fade * 32) * 1000 + Math.round(this.heatS * 24);
    if (key !== this.casingKey) {
      this.casingKey = key;
      const h = this.heatS;
      this.c4.r = 1; this.c4.g = 1 - 0.05 * h; this.c4.b = 1 - 0.14 * h; this.c4.a = fade;
      this.casingMat.mainPass.baseColor = this.c4;
    }

    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      const tr = sh.obj.getTransform();
      let px: number, py: number, pz: number, scale = 1;
      if (!shattering) {
        const a = this.tmpShard;
        this.restPos(i, t, a);
        px = a[0]; py = a[1]; pz = a[2];
        const amp = 0.035 * this.loose * (1 + p) + 0.012;
        const rot = this.setEuler(amp * Math.sin(t * 17 + sh.phase), amp * Math.sin(t * 13 + sh.phase * 1.7),
          amp * 0.6 * Math.sin(t * 11 + sh.phase * 2.3) + 0.01 * Math.sin(t * 1.1 + sh.phase));
        tr.setLocalRotation(rot);
        if (!sh.obj.enabled) sh.obj.enabled = true;
      } else {
        const a = this.tmpShard;
        this.shatterPos(i, ft, a);
        px = a[0]; py = a[1]; pz = a[2];
        scale = 1 - sstep(0.7, 1.7, ft);
        const q = this.q, h = ft * sh.spin * 0.5, sn = Math.sin(h);
        q.w = Math.cos(h); q.x = sh.ax * sn; q.y = sh.ay * sn; q.z = sh.az * sn;
        tr.setLocalRotation(q);
        const on = scale > 0.01;
        if (sh.obj.enabled !== on) sh.obj.enabled = on;
      }
      v.x = px * K; v.y = py * K; v.z = pz * K;
      tr.setLocalPosition(v);
      if (Math.abs(scale - sh.scale) > 1e-4) {
        sh.scale = scale;
        const sc = K * Math.max(scale, 0.0001);
        v.x = sc; v.y = sc; v.z = sc;
        tr.setLocalScale(v);
      }
    }
  }
  private readonly tmpShard = [0, 0, 0];

  private updateCracks(t: number, ft: number): void {
    const gone = this.casingGone;
    for (const c of this.cracks) {
      const on = !gone && this.stage >= c.level;
      if (c.obj.enabled !== on) c.obj.enabled = on;
    }
    for (let lv = 1; lv <= 3; lv++) {
      if (this.stage < lv) continue;
      const age = t - this.crackT[lv];
      const appear = sstep(0, 0.4, age);
      const pulse = (0.82 + 0.18 * Math.sin(t * 4 + lv * 1.7)) * (this.stage >= 4 ? 1.15 + 0.15 * Math.sin(t * 9 + lv) : 1);
      const dissolve = ft >= 0 ? 1 - sstep(0.1, 0.8, ft) : 1;
      const a = clamp01(appear * pulse * dissolve);
      const key = Math.round(a * 32) * 100 + Math.round(clamp01(this.heatS) * 12);
      if (key === this.crackKey[lv - 1]) continue;
      this.crackKey[lv - 1] = key;
      const h = this.heatS;
      this.c4.r = 1; this.c4.g = 1 - 0.16 * h; this.c4.b = 1 - 0.42 * h; this.c4.a = a;
      this.crackMats[lv].mainPass.baseColor = this.c4;
    }
  }

  private updateSpikes(): void {
    const q = Math.round(this.frostS * 24);
    if (q === this.frostQ) return;
    this.frostQ = q;
    const f = q / 24, K = this.K, d = this.spikeMesh.data;
    for (let i = 0; i < this.spikes.length; i++) {
      const s = this.spikes[i];
      const g = sstep(s.th, s.th + 0.28, f * 1.05);
      this.spikeGrowth[i] = g;
      writeSpike(d, i * 36, s.bx, s.by, s.bz, s.dx, s.dy, s.dz, s.r * K * (0.35 + 0.65 * Math.sqrt(g)), s.h * K * g, s.tw);
    }
    this.spikeMesh.flush();
    if (this.spikeObj.enabled !== q > 0) this.spikeObj.enabled = q > 0;
  }

  private updateIcicles(): void {
    const q = Math.round(this.iceS * 20);
    if (q === this.iceQ) return;
    this.iceQ = q;
    const f = q / 20, K = this.K, d = this.icicleMesh.data;
    for (let i = 0; i < this.icicles.length; i++) {
      const s = this.icicles[i];
      const g = sstep(s.th, s.th + 0.3, f * 1.1);
      this.icicleGrowth[i] = g;
      writeSpike(d, i * 36, s.bx, s.by, s.bz, s.dx, s.dy, s.dz, s.r * K * (0.4 + 0.6 * Math.sqrt(g)), s.len * K * g, s.tw);
    }
    this.icicleMesh.flush();
    if (this.icicleObj.enabled !== q > 0) this.icicleObj.enabled = q > 0;
  }

  // ------------------------------------------------------------------ sparkles

  private writeSlot(slot: number, cx: number, cy: number, cz: number, size: number, ang: number): void {
    if (size <= 0.00001) {
      if (!this.slotLive[slot]) return;
      this.slotLive[slot] = false;
      size = 0;
    } else {
      this.slotLive[slot] = true;
    }
    const d = this.sparkMesh.data, c = Math.cos(ang), s = Math.sin(ang);
    // axes: A = (c, s, 0), B = (-s, c, 0), Z = (0, 0, 1)
    let o = slot * SPARK_VERTS * STRIDE;
    for (let qd = 0; qd < 3; qd++) {
      // plane 0: A,B   plane 1: A,Z   plane 2: B,Z
      const ax = qd === 2 ? -s : c, ay = qd === 2 ? c : s, az = 0;
      const bx = qd === 0 ? -s : 0, by = qd === 0 ? c : 0, bz = qd === 0 ? 0 : 1;
      for (let k = 0; k < 4; k++) {
        const sx = k === 0 || k === 3 ? -1 : 1, sy = k < 2 ? -1 : 1;
        d[o] = cx + size * (sx * ax + sy * bx);
        d[o + 1] = cy + size * (sx * ay + sy * by);
        d[o + 2] = cz + size * (sx * az + sy * bz);
        o += STRIDE;
      }
    }
    this.slotDirty[slot] = true;
  }

  private updateSparkles(t: number, ft: number): void {
    const K = this.K, o = this.tmp, p = this.tmpShard;
    const casing = this.iceBase;
    this.casingOffset(t, o);
    const ox = casing.x + o[0] * K, oy = casing.y + o[1] * K, oz = casing.z + o[2] * K;
    const shattering = ft >= 0;

    // shatter motes + flash
    for (let i = 0; i < MOTES; i++) {
      const m = this.motes[i];
      const age = shattering ? ft - m.b : -1;
      if (age < 0 || age > m.life) { this.writeSlot(SLOT_MOTES + i, 0, 0, 0, 0, 0); continue; }
      this.shatterPos(m.src, m.b, p);
      const k = age / m.life;
      const x = p[0] + m.ox + m.vx * age + 0.25 * Math.sin(age * 5 + i);
      const y = p[1] + m.oy + m.vy * age;
      const z = p[2] + m.oz + m.vz * age;
      const size = m.peak * Math.pow(Math.sin(Math.PI * k), 0.7) * (0.7 + 0.3 * Math.sin(ft * m.w + i * 3));
      this.writeSlot(SLOT_MOTES + i, ox + x * K, oy + y * K, oz + z * K, size * K, ft * 3 + i);
    }
    if (shattering && ft < 0.5) {
      const f = 1 - ft / 0.5;
      this.writeSlot(SLOT_FLASH, ox, oy, oz + 2.4 * K, 4.2 * K * f * f * sstep(0, 0.04, ft), 0.3);
    } else {
      this.writeSlot(SLOT_FLASH, 0, 0, 0, 0, 0);
    }

    // drips: fall from a grown icicle tip while meltwater is flowing
    for (let j = 0; j < 8; j++) {
      const idx = j < 4 ? j * 2 : ICICLES_ICE + (j - 4) * 2;
      const ic = this.icicles[Math.min(idx, ICICLES - 1)];
      const g = this.icicleGrowth[Math.min(idx, ICICLES - 1)];
      const rate = 0.4 + 0.6 * this.meltS;
      if (g < 0.75 || this.iceS < 0.25) { this.writeSlot(SLOT_DRIP + j, 0, 0, 0, 0, 0); continue; }
      const period = (1.5 - 0.7 * rate) + 0.17 * j;
      const ph = ((t + this.glintPhase[j] * 0.3) % period) / period;
      const fall = 0.4 + 7 * ph * ph;
      const size = 0.11 * Math.sin(Math.PI * Math.min(1, ph * 1.15)) * K;
      this.writeSlot(SLOT_DRIP + j, ic.bx + ic.dx * ic.len * K * g, ic.by + ic.dy * ic.len * K * g - fall * K, ic.bz + ic.dz * ic.len * K * g, size, t * 4 + j);
    }

    // ambient twinkles on the crystal tips and on grown frost spikes
    for (let j = 0; j < 6; j++) {
      const slot = SLOT_GLINT_CASING + j;
      if (this.casingGone || shattering) { this.writeSlot(slot, 0, 0, 0, 0, 0); continue; }
      const i = (j * 2 + 1) % SHARD_COUNT;
      const sh = this.shards[i];
      this.restPos(i, t, p);
      const tw = Math.pow(Math.max(0, Math.sin(t * (1.1 + 0.35 * j) + this.glintPhase[slot])), 8);
      // tip = centroid + apex (relative), in cluster cm
      this.writeSlot(slot, ox + (p[0] + sh.geo.apex[0]) * K, oy + (p[1] + sh.geo.apex[1]) * K, oz + (p[2] + sh.geo.apex[2]) * K,
        0.38 * K * tw, t * 1.5 + j);
    }
    for (let j = 0; j < 4; j++) {
      const slot = SLOT_GLINT_FROST + j;
      const i = j * 8 % this.spikes.length;
      const g = this.spikeGrowth[i];
      if (g < 0.6) { this.writeSlot(slot, 0, 0, 0, 0, 0); continue; }
      const s = this.spikes[i];
      const tw = Math.pow(Math.max(0, Math.sin(t * (0.9 + 0.3 * j) + this.glintPhase[slot])), 8);
      this.writeSlot(slot, s.bx + s.dx * s.h * K * g, s.by + s.dy * s.h * K * g, s.bz + s.dz * s.h * K * g, 0.3 * K * tw, t + j);
    }

    // flush dirty slots at <= 30 Hz (always when the shatter is running or a flush was forced)
    if (this.forceFlush || t - this.lastFlush >= 1 / 30 - 1e-6 || t < this.lastFlush) {
      let any = false;
      for (let i = 0; i < SLOTS; i++) {
        if (!this.slotDirty[i]) continue;
        this.sparkMesh.flush(i * SPARK_VERTS, (i + 1) * SPARK_VERTS, false);
        this.slotDirty[i] = false;
        any = true;
      }
      if (any) this.sparkMesh.builder.updateMesh();
      this.lastFlush = t;
      this.forceFlush = false;
    }
    let live = false;
    for (let i = 0; i < SLOTS; i++) if (this.slotLive[i] || this.slotDirty[i]) { live = true; break; }
    if (this.sparkObj.enabled !== live) this.sparkObj.enabled = live;
  }

  // ------------------------------------------------------------------ construction helpers

  private icicle(pos: vec3, len: number, th: number, rand: () => number): Icicle {
    const tx = (rand() - 0.5) * 0.12, tz = (rand() - 0.5) * 0.12;
    const l = Math.hypot(tx, 1, tz);
    return { bx: pos.x, by: pos.y, bz: pos.z, dx: tx / l, dy: -1 / l, dz: tz / l, r: 0.12 + 0.05 * len, len, th, tw: rand() * TAU };
  }

  private child(name: string, parent: SceneObject): SceneObject {
    const object = global.scene.createSceneObject(name);
    object.setParent(parent);
    object.layer = parent.layer;
    return object;
  }

  private material(tex: Texture, blend: BlendMode): Material {
    const m = this.ctx.material.clone();
    const pass = m.mainPass;
    pass.baseTex = tex;
    pass.baseColor = new vec4(1, 1, 1, 1);
    pass.blendMode = blend;
    pass.depthWrite = false;
    pass.depthTest = true;
    pass.twoSided = true;
    return m;
  }

  private visual(name: string, parent: SceneObject, mesh: Mesh3, material: Material, order: number): SceneObject {
    const object = this.child(name, parent);
    const visual = object.createComponent("Component.RenderMeshVisual");
    visual.mainMaterial = material;
    visual.mesh = mesh.builder.getMesh();
    visual.setRenderOrder(order);
    return object;
  }
}
