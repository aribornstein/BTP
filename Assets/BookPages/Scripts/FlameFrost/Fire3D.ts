// Fire3D: a real volumetric flame that rises out of the flame page of spread III (Flame & Frost).
//
// Visual parts (5 draw calls, ~1k triangles total, everything runtime-created, no assets):
//   1. flames   - 8 outer lathe tongues + 4 hot core tongues (4 sides x 6 rings + tip), vertex-noise flicker @15Hz,
//                 spun per frame by a transform, painted by a 64x64 procedural palette (gold -> rose -> smoke).
//   2. sprites  - additive soft sprites in one mesh: fire glow disc + haze, 48 embers (flat + vertical crossed quad),
//                 and the keepsake orb halo. Embers cool gold-white -> orange -> rose while they rise.
//   3. steam    - 14 normal-blend puffs where meltwater hits the fire.
//   4. ribbon   - heat shimmer band that peels off the flame, arcs to the baluster and spirals up the column.
//   5. orb      - small UV sphere: the glowing ember keepsake that forms near the hands when freed.
//
// Contract: FF3DTypes.ts. State drives:
//   fire  -> flame height (4..8 cm), tongue width, ember count, glow size
//   calm  -> flames shrink to a gentle glow, embers thin out
//   flow  -> how far the heat ribbon has climbed (head position) and how far the flames lean toward the column
//   heat  -> ribbon width/brightness and spiral radius
//   tilt  -> ribbon arch height, spiral phase and column lean (flame page lower => heat climbs more)
//   water -> steam puff rate; flames hiss (shorter, more ragged)
//   icicles -> ribbon tint goes frosty blue
//   freed -> embers swirl in a spiral to anchors.hands and condense into one glowing orb; flames settle
// crack / crackStage / frost / melt / icePull belong to the ice module and are intentionally ignored here.
import type { FF3DContext, FF3DModule, FF3DState } from "./FF3DTypes";
import { columnAnchor, COLUMN_TOP_CM } from "./Baluster3D";

/** The keepsake orb floats just above the women's joined hands (Women3D meets at 7 cm). */
export const ORB_HEIGHT_CM = 8.3;

const TAU = Math.PI * 2;

// ---- budgets -------------------------------------------------------------------------------------------------
const OUTER = 8;                 // outer tongues
const CORE = 4;                  // inner hot tongues
const TONGUES = OUTER + CORE;
const SIDES = 4;
const RINGS = 6;
const TONGUE_VERTS = SIDES * RINGS + 1;                  // + tip
const EMBERS = 48;
const PUFFS = 14;
const RIBBON_SEGS = 40;
const ORB_SEG = 10;
const ORB_RINGS = 6;

const FLAME_HZ = 15;
const SPRITE_HZ = 20;

// sprite quad slots
const Q_GLOW = 0;                // flat disc on the page
const Q_HAZE = 1;                // 2 vertical crossed hazes
const Q_ORB = 3;                 // 3 quads: flat + 2 vertical
const Q_EMBER = 6;               // 2 quads per ember
const SPRITE_QUADS = Q_EMBER + EMBERS * 2;
const STEAM_QUADS = PUFFS * 2;

// render orders (Jo's painted sprites use small orders; add-blended light is drawn after them)
const ORDER_FLAME = 120;
const ORDER_SPRITES = 121;
const ORDER_RIBBON = 122;
const ORDER_ORB = 123;
const ORDER_STEAM = 124;

// ---- small math ------------------------------------------------------------------------------------------------
function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function lerp(a: number, b: number, k: number): number { return a + (b - a) * k; }
function smooth(a: number, b: number, x: number): number {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
}
function ease(k: number): number { k = clamp01(k); return k * k * (3 - 2 * k); }
function follow(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

// ---- procedural textures ----------------------------------------------------------------------------------------
type Stop = number[]; // [pos, r, g, b]

function ramp(stops: Stop[], v: number, out: number[]): void {
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
  const a = stops[i], b = stops[i + 1];
  const k = clamp01((v - a[0]) / Math.max(1e-6, b[0] - a[0]));
  out[0] = a[1] + (b[1] - a[1]) * k;
  out[1] = a[2] + (b[2] - a[2]) * k;
  out[2] = a[3] + (b[3] - a[3]) * k;
}

function makeTexture(w: number, h: number, paint: (x: number, y: number, px: number[]) => void): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const data = new Uint8Array(w * h * 4);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      px[0] = 0; px[1] = 0; px[2] = 0; px[3] = 0;
      paint(x, y, px);
      const o = (y * w + x) * 4;
      // colour fades with alpha so additive blends without or with alpha weighting both fall off to black
      const a = clamp01(px[3]);
      const c = Math.sqrt(a);
      data[o] = Math.round(clamp01(px[0] / 255 * c) * 255);
      data[o + 1] = Math.round(clamp01(px[1] / 255 * c) * 255);
      data[o + 2] = Math.round(clamp01(px[2] / 255 * c) * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }
  (tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  return tex;
}

const OUTER_STOPS: Stop[] = [[0, 255, 200, 100], [0.25, 255, 134, 66], [0.6, 238, 78, 86], [1, 150, 42, 104]];
const CORE_STOPS: Stop[] = [[0, 255, 250, 224], [0.4, 255, 216, 136], [0.8, 255, 162, 84], [1, 255, 122, 72]];
const RIBBON_STOPS: Stop[] = [[0, 255, 172, 92], [0.45, 255, 206, 150], [0.75, 236, 226, 232], [1, 190, 226, 255]];

/** 64x64. u<0.5: outer palette (hue rose->amber across u), u>=0.5: hot core. v = 0 base -> 1 tip. */
function flameTexture(): Texture {
  const c = [0, 0, 0];
  return makeTexture(64, 64, (x, y, px) => {
    const v = y / 63, u = x / 63;
    const core = u >= 0.5;
    const hue = core ? (u - 0.5) * 2 : u * 2;
    ramp(core ? CORE_STOPS : OUTER_STOPS, v, c);
    if (!core) { c[1] *= 0.8 + 0.3 * hue; c[2] *= 1.1 - 0.3 * hue; }
    const fade = 0.15 + 0.85 * smooth(0, 0.2, v);
    px[0] = Math.min(255, c[0]); px[1] = Math.min(255, c[1]); px[2] = Math.min(255, c[2]);
    px[3] = (core ? 0.95 : 0.8) * (1 - Math.pow(v, core ? 1.1 : 1.5)) * fade;
  });
}

/** 64x64. x = across the ribbon (soft edges), y = along it (warm at the fire -> pale ice blue at the top). */
function ribbonTexture(): Texture {
  const c = [0, 0, 0];
  return makeTexture(64, 64, (x, y, px) => {
    const u = x / 63, q = y / 63;
    ramp(RIBBON_STOPS, q, c);
    const edge = Math.pow(Math.sin(Math.PI * u), 1.5);
    const shimmer = 0.72 + 0.28 * Math.sin(q * 40);
    const ends = Math.min(1, q / 0.08) * Math.min(1, (1 - q) / 0.1);
    px[0] = c[0]; px[1] = c[1]; px[2] = c[2];
    px[3] = edge * shimmer * ends * 0.9;
  });
}

const CELL_COLORS = [[255, 205, 110], [255, 140, 60], [230, 80, 96], [255, 246, 220]];
const STEAM_ALPHA = [0.55, 0.4, 0.25, 0.12];

/** 128x64, 4x2 cells of 32px soft dots. Row 0 (v 0..0.5): gold, orange, rose, white-hot. Row 1: steam, 4 fade stages. */
function softTexture(): Texture {
  return makeTexture(128, 64, (x, y, px) => {
    const col = Math.floor(x / 32), row = Math.floor(y / 32);
    const dx = ((x % 32) + 0.5 - 16) / 16, dy = ((y % 32) + 0.5 - 16) / 16;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= 1) return;
    if (row === 0) {
      const col3 = CELL_COLORS[col];
      px[0] = col3[0]; px[1] = col3[1]; px[2] = col3[2];
      px[3] = Math.exp(-d * d * 5.5);
    } else {
      const lump = 0.88 + 0.12 * Math.sin(dx * 5.1 + col) * Math.cos(dy * 4.3 + col * 2);
      px[0] = 232; px[1] = 238; px[2] = 248;
      px[3] = STEAM_ALPHA[col] * Math.pow(1 - d, 1.6) * lump;
    }
  });
}

// cell UV rects (inset by half a texel so bilinear filtering never bleeds into the neighbour)
const CU = 1 / 128, CV = 1 / 64;
function cellRect(col: number, row: number, out: number[]): void {
  out[0] = col / 4 + CU; out[1] = row / 2 + CV; out[2] = (col + 1) / 4 - CU; out[3] = (row + 1) / 2 - CV;
}
const CELL_RECTS: number[][] = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const o = [0, 0, 0, 0]; cellRect(c, r, o); CELL_RECTS.push(o); }
// CELL_RECTS[row*4+col]

// ---- mesh helpers ------------------------------------------------------------------------------------------------
class QuadSet {
  readonly builder: MeshBuilder;
  private readonly s = [0, 0, 0, 0, 0];
  readonly count: number;
  constructor(count: number) {
    this.count = count;
    this.builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    this.builder.topology = MeshTopology.Triangles;
    this.builder.indexType = MeshIndexType.UInt16;
    this.builder.appendVerticesInterleaved(new Array(count * 4 * 5).fill(0));
    const idx: number[] = [];
    for (let i = 0; i < count; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3); }
    this.builder.appendIndices(idx);
    this.builder.updateMesh();
  }
  private v(i: number, x: number, y: number, z: number, u: number, w: number): void {
    const s = this.s; s[0] = x; s[1] = y; s[2] = z; s[3] = u; s[4] = w;
    this.builder.setVertexInterleaved(i, s);
  }
  /** Centre c, half-axes a and b, uv rect r = [u0, v0, u1, v1]. */
  quad(q: number, cx: number, cy: number, cz: number, ax: number, ay: number, az: number,
       bx: number, by: number, bz: number, r: number[]): void {
    const i = q * 4;
    this.v(i, cx - ax - bx, cy - ay - by, cz - az - bz, r[0], r[1]);
    this.v(i + 1, cx + ax - bx, cy + ay - by, cz + az - bz, r[2], r[1]);
    this.v(i + 2, cx + ax + bx, cy + ay + by, cz + az + bz, r[2], r[3]);
    this.v(i + 3, cx - ax + bx, cy - ay + by, cz - az + bz, r[0], r[3]);
  }
  collapse(q: number, x: number, y: number, z: number): void {
    this.quad(q, x, y, z, 0, 0, 0, 0, 0, 0, CELL_RECTS[0]);
  }
  commit(): void { this.builder.updateMesh(); }
  get triangles(): number { return this.builder.getIndicesCount() / 3; }
}

type Part = { object: SceneObject; visual: RenderMeshVisual; material: Material };

// ---- Fire3D -------------------------------------------------------------------------------------------------------
export class Fire3D implements FF3DModule {
  private readonly ctx: FF3DContext;
  private readonly root: SceneObject;
  private destroyed = false;
  private visible = true;

  // parts
  private readonly flameObj: Part;
  private readonly spriteObj: Part;
  private readonly steamObj: Part;
  private readonly ribbonObj: Part;
  private readonly orbObj: Part;
  private readonly flameB: MeshBuilder;
  private readonly sprites: QuadSet;
  private readonly steam: QuadSet;
  private readonly ribbonB: MeshBuilder;
  private readonly orbB: MeshBuilder;
  private readonly textures: Texture[];

  // geometry anchors (absolute local units; cm-space offsets are relative to B)
  private readonly cm: number;
  private readonly bx: number; private readonly by: number; private readonly bz: number;
  private readonly balX: number; private readonly balY: number; // unit direction fire -> baluster (page plane)
  private readonly iceX: number; private readonly iceY: number;  // unit direction fire -> ice
  private readonly c0: number[]; private readonly c1: number[]; // 3D column axis bottom/top (absolute local)
  private readonly ax: number[]; private readonly e1: number[]; private readonly e2: number[]; // column axis + radial basis
  private readonly thF: number; // spiral start angle: the column side facing the fire
  private readonly sp = [0, 0, 0, 0, 0, 0]; // spiral scratch: pos xyz, radial xyz
  private readonly handX: number; private readonly handY: number; private readonly handZ: number; // cm rel B

  // static tongue params
  private readonly tAng = new Float32Array(TONGUES);
  private readonly tRad = new Float32Array(TONGUES);
  private readonly tHue = new Float32Array(TONGUES);
  private readonly tHF = new Float32Array(TONGUES);
  private readonly tPh = new Float32Array(TONGUES);

  // smoothed state
  private t = 0;
  private sizeK = 0.5;      // 0..1 flame body
  private calmK = 0;
  private flowK = 0;
  private heatK = 0;
  private tiltK = 0;
  private waterK = 0;
  private iceK = 0;
  private ft = 0;           // seconds since freed (decays when unfreed)
  private flameH = 6;       // current flame height, cm
  private head = 0;         // ribbon head 0..1
  private orbK = 0;
  private orbPulse = 0;
  private emberSpawn = 0;
  private puffSpawn = 0;
  private seed = 0x2f6e2b1;
  private lastFlameStep = -1;
  /** Time of the last flame rebuild (the sprite and ribbon rebuilds wait while it is now). */
  private flamesAt = NaN;
  private lastSpriteStep = -1;
  private lastRibbonStep = -1;

  // ember pool (cm relative to B)
  private readonly ex = new Float32Array(EMBERS); private readonly ey = new Float32Array(EMBERS); private readonly ez = new Float32Array(EMBERS);
  private readonly evx = new Float32Array(EMBERS); private readonly evy = new Float32Array(EMBERS); private readonly evz = new Float32Array(EMBERS);
  private readonly eAge = new Float32Array(EMBERS); private readonly eLife = new Float32Array(EMBERS);
  private readonly eSize = new Float32Array(EMBERS); private readonly ePh = new Float32Array(EMBERS);
  private readonly eAlive = new Uint8Array(EMBERS); private readonly eDrawn = new Uint8Array(EMBERS);
  private readonly eSw = new Uint8Array(EMBERS); private readonly eSp = new Float32Array(EMBERS);
  private readonly eDur = new Float32Array(EMBERS); private readonly eTh = new Float32Array(EMBERS);
  private readonly eX0 = new Float32Array(EMBERS); private readonly eY0 = new Float32Array(EMBERS); private readonly eZ0 = new Float32Array(EMBERS);
  private emberAlive = 0;

  // steam pool
  private readonly px = new Float32Array(PUFFS); private readonly py = new Float32Array(PUFFS); private readonly pz = new Float32Array(PUFFS);
  private readonly pAge = new Float32Array(PUFFS); private readonly pLife = new Float32Array(PUFFS);
  private readonly pSize = new Float32Array(PUFFS); private readonly pPh = new Float32Array(PUFFS);
  private readonly pAlive = new Uint8Array(PUFFS);
  private steamAlive = 0;

  private readonly scratch = [0, 0, 0, 0, 0];
  private readonly colors = new Map<Part, vec4>();
  private readonly v3 = new vec3(0, 0, 0);
  private readonly axisZ = new vec3(0, 0, 1);
  private readonly axisY = new vec3(0, 1, 0);
  private readonly rect = [0, 0, 0, 0];
  private readonly cen = [0, 0, 0];
  private readonly rp = [0, 0, 0, 0, 0, 0]; // ribbon point: px,py,pz, wx,wy,wz

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    const L = ctx.layout;
    this.cm = L.cm;
    const f = L.anchors.fire, bal = L.anchors.baluster, ice = L.anchors.ice, hands = L.anchors.hands;
    const B = L.toLocal(f.u, f.v, 0);
    this.bx = B.x; this.by = B.y; this.bz = B.z;
    const dirTo = (p: vec3): number[] => {
      const x = p.x - B.x, y = p.y - B.y, n = Math.hypot(x, y) || 1;
      return [x / n, y / n];
    };
    const col = columnAnchor(L);
    const db = dirTo(L.toLocal(col.u, col.v, 0));
    this.balX = db[0]; this.balY = db[1];
    const di = dirTo(L.toLocal(ice.u, ice.v, 0));
    this.iceX = di[0]; this.iceY = di[1];
    // The heat ribbon climbs the real 3D column (Baluster3D) that stands out of the spine.
    void bal;
    const a = L.toLocal(col.u, col.v, 0.8 * L.cm), b = L.toLocal(col.u, col.v, (COLUMN_TOP_CM - 0.4) * L.cm);
    this.c0 = [a.x, a.y, a.z]; this.c1 = [b.x, b.y, b.z];
    {
      let x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
      const n = Math.hypot(x, y, z) || 1;
      x /= n; y /= n; z /= n;
      this.ax = [x, y, z];
      // e1: any unit vector perpendicular to the axis (page-across when the axis is the page normal)
      let px = 1 - x * x, py = -x * y, pz = -x * z;
      let pn = Math.hypot(px, py, pz);
      if (pn < 1e-4) { px = -y * x; py = 1 - y * y; pz = -y * z; pn = Math.hypot(px, py, pz) || 1; }
      this.e1 = [px / pn, py / pn, pz / pn];
      const e1 = this.e1;
      this.e2 = [y * e1[2] - z * e1[1], z * e1[0] - x * e1[2], x * e1[1] - y * e1[0]];
      // angle (in the e1/e2 basis) of the fire as seen from the column axis
      const fx = B.x - a.x, fy = B.y - a.y, fz = B.z - a.z;
      this.thF = Math.atan2(fx * this.e2[0] + fy * this.e2[1] + fz * this.e2[2], fx * e1[0] + fy * e1[1] + fz * e1[2]);
    }
    const h = L.toLocal(hands.u, hands.v, ORB_HEIGHT_CM * L.cm);
    this.handX = (h.x - B.x) / L.cm; this.handY = (h.y - B.y) / L.cm; this.handZ = (h.z - B.z) / L.cm;

    // static tongue parameters (deterministic)
    for (let i = 0; i < TONGUES; i++) {
      const core = i >= OUTER;
      this.tAng[i] = core ? (i - OUTER) * TAU / CORE + 0.4 : i * TAU / OUTER + this.rnd() * 0.35;
      this.tRad[i] = core ? 0.1 + this.rnd() * 0.18 : 0.5 + this.rnd() * 0.55;
      this.tHue[i] = this.rnd();
      this.tHF[i] = core ? 0.8 + this.rnd() * 0.2 : 0.68 + this.rnd() * 0.32;
      this.tPh[i] = this.rnd() * TAU;
    }

    this.textures = [flameTexture(), softTexture(), ribbonTexture()];

    this.root = global.scene.createSceneObject("Fire3D");
    this.root.setParent(ctx.parent);
    this.root.layer = ctx.parent.layer;

    // 1. flames
    this.flameB = this.makeFlameMesh();
    this.flameObj = this.makePart("Fire3D_flames", this.flameB.getMesh(), this.textures[0], BlendMode.Add, ORDER_FLAME);
    const ft = this.flameObj.object.getTransform();
    ft.setLocalPosition(new vec3(B.x, B.y, B.z));
    ft.setLocalScale(new vec3(L.cm, L.cm, L.cm));

    // 2. sprites (absolute local coordinates)
    this.sprites = new QuadSet(SPRITE_QUADS);
    this.spriteObj = this.makePart("Fire3D_sprites", this.sprites.builder.getMesh(), this.textures[1], BlendMode.Add, ORDER_SPRITES);

    // 3. steam
    this.steam = new QuadSet(STEAM_QUADS);
    this.steamObj = this.makePart("Fire3D_steam", this.steam.builder.getMesh(), this.textures[1], BlendMode.Normal, ORDER_STEAM);

    // 4. ribbon
    this.ribbonB = this.makeRibbonMesh();
    this.ribbonObj = this.makePart("Fire3D_heatRibbon", this.ribbonB.getMesh(), this.textures[2], BlendMode.Add, ORDER_RIBBON);

    // 5. orb (unit sphere, moved and scaled by transform)
    this.orbB = this.makeOrbMesh();
    this.orbObj = this.makePart("Fire3D_orb", this.orbB.getMesh(), this.textures[0], BlendMode.Add, ORDER_ORB);

    for (let i = 0; i < EMBERS; i++) this.eAlive[i] = 0;
    // park every quad at the fire base so the first mesh bounds are sensible
    for (let q = 0; q < SPRITE_QUADS; q++) this.sprites.collapse(q, B.x, B.y, B.z);
    this.sprites.commit();
    for (let q = 0; q < STEAM_QUADS; q++) this.steam.collapse(q, B.x, B.y, B.z);
    this.steam.commit();
    this.steamObj.object.enabled = false;
    this.ribbonObj.object.enabled = false;
    this.orbObj.object.enabled = false;
    { const z = new vec3(0, 0, 0); this.orbObj.object.getTransform().setLocalScale(z); }
    this.rebuildFlames(0);
    this.setVisible(true);
  }

  // ---- public API -------------------------------------------------------------------------------------------------
  setVisible(v: boolean): void {
    if (this.destroyed) return;
    this.visible = v;
    this.root.enabled = v;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy();
  }

  /** Test/diagnostic info: no allocation in the hot path (only called on demand). */
  debugInfo(): {
    flameHeight: number; emberAlive: number; steamAlive: number; ribbonHead: number; orbScale: number;
    orbVisible: boolean; ribbonVisible: boolean; steamVisible: boolean; triangles: number; activeTriangles: number;
  } {
    const orbS = this.orbObj.object.getTransform().getLocalScale().x / this.cm;
    const flame = this.flameB.getIndicesCount() / 3;
    const spr = this.sprites.triangles, ste = this.steam.triangles;
    const rib = this.ribbonB.getIndicesCount() / 3, orb = this.orbB.getIndicesCount() / 3;
    return {
      flameHeight: this.flameH, emberAlive: this.emberAlive, steamAlive: this.steamAlive, ribbonHead: this.head,
      orbScale: orbS, orbVisible: this.orbObj.object.enabled, ribbonVisible: this.ribbonObj.object.enabled,
      steamVisible: this.steamObj.object.enabled,
      triangles: flame + spr + ste + rib + orb,
      activeTriangles: flame + spr + (this.steamObj.object.enabled ? ste : 0)
        + (this.ribbonObj.object.enabled ? rib : 0) + (this.orbObj.object.enabled ? orb : 0),
    };
  }

  update(s: FF3DState, dt: number): void {
    if (this.destroyed || !this.visible) return;
    dt = dt > 0.1 ? 0.1 : dt < 0 ? 0 : dt;
    this.t = s.t;
    const t = s.t;

    // ---- smoothed state ----
    this.calmK = follow(this.calmK, s.calm ? 1 : 0, 2.5, dt);
    this.flowK = follow(this.flowK, clamp01(s.flow), 3.5, dt);
    this.heatK = follow(this.heatK, clamp01(s.heat), 4, dt);
    this.tiltK = follow(this.tiltK, Math.max(-1, Math.min(1, s.tilt)), 3, dt);
    this.waterK = follow(this.waterK, clamp01(s.water), 6, dt);
    this.iceK = follow(this.iceK, clamp01(s.icicles), 3, dt);
    if (s.freed) this.ft += dt; else this.ft = Math.max(0, this.ft - dt * 1.5);
    const freedK = ease(this.ft / 1.5);
    const quiet = Math.max(this.calmK, 0.75 * freedK);
    const fireT = Math.max(0.05, Math.min(1, s.fire));
    const hTarget = (3.8 + 4.2 * fireT) * (1 - 0.7 * quiet);          // 4..8 cm, ~1.2 cm when calm
    this.flameH = follow(this.flameH, hTarget, 4.5, dt);
    this.sizeK = clamp01(this.flameH / 8);

    this.updateEmbers(s, dt, t, s.freed);
    this.updateSteam(dt, t);

    // ---- rebuilds, quantized so identical frames cost nothing ----
    // The 15 and 20 Hz steps coincide every 0.2 s: on such a frame the sprite and ribbon
    // rebuilds wait one frame, so no single frame pays for all the meshes.
    const fs = Math.floor(t * FLAME_HZ);
    let flamesBuilt = false;
    if (fs !== this.lastFlameStep) {
      this.lastFlameStep = fs;
      this.rebuildFlames(t);
      this.flamesAt = t;
    }
    // Also on a repeat call at the same time: identical frames still cost nothing.
    flamesBuilt = t === this.flamesAt;
    const ss = Math.floor(t * SPRITE_HZ);
    const steamWake = this.steamAlive > 0 && !this.steamObj.object.enabled;
    if (ss !== this.lastSpriteStep && flamesBuilt) {
      if (steamWake) this.rebuildSteam(t);
    } else if (ss !== this.lastSpriteStep) {
      this.lastSpriteStep = ss;
      this.rebuildSprites(t);
      this.rebuildSteam(t);
    } else if (steamWake) {
      this.rebuildSteam(t);
    }

    // ---- ribbon ----
    const ribTarget = this.flowK < 0.02 ? 0 :
      clamp01(0.05 + 0.95 * this.flowK) * clamp01(0.3 + 1.1 * this.heatK) * (0.75 + 0.25 * Math.max(0, this.tiltK) + 0.1 * Math.min(0, this.tiltK));
    this.head = follow(this.head, ribTarget, 3, dt);
    if (ribTarget === 0 && this.head < 0.015) this.head = 0;
    const ribbonOn = this.head > 0;
    this.ribbonObj.object.enabled = ribbonOn;
    if (!ribbonOn) this.lastRibbonStep = -1;
    if (ribbonOn) {
      const rs = Math.floor(t * SPRITE_HZ);
      if (rs !== this.lastRibbonStep && !flamesBuilt) { this.lastRibbonStep = rs; this.rebuildRibbon(t); }
      const a = 0.3 + 0.7 * this.heatK;
      this.setColor(this.ribbonObj, 1 - 0.25 * this.iceK, 1 - 0.08 * this.iceK, 1, a);
    }

    // ---- per-frame transforms (smooth between 15-20 Hz mesh rebuilds) ----
    this.animateTransforms(t, dt);
    this.animateOrb(t, dt);
    this.steamObj.object.enabled = this.steamAlive > 0;
  }

  // ---- internals: materials/parts ---------------------------------------------------------------------------------
  private makePart(name: string, mesh: RenderMesh, tex: Texture, blend: BlendMode, order: number): Part {
    const object = global.scene.createSceneObject(name);
    object.setParent(this.root);
    object.layer = this.root.layer;
    const visual = object.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    visual.mesh = mesh;
    const material = this.ctx.material.clone();
    const pass = material.mainPass;
    pass.baseTex = tex;
    pass.baseColor = new vec4(1, 1, 1, 1);
    pass.blendMode = blend;
    pass.depthWrite = false;
    pass.twoSided = true;
    visual.mainMaterial = material;
    visual.setRenderOrder(order);
    return { object, visual, material };
  }

  private setColor(p: Part, r: number, g: number, b: number, a: number): void {
    let c = this.colors.get(p);
    if (!c) { c = new vec4(1, 1, 1, 1); this.colors.set(p, c); }
    c.x = r; c.y = g; c.z = b; c.w = a;
    p.material.mainPass.baseColor = c;
  }

  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  // ---- flames -------------------------------------------------------------------------------------------------------
  private makeFlameMesh(): MeshBuilder {
    const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    b.appendVerticesInterleaved(new Array(TONGUES * TONGUE_VERTS * 5).fill(0));
    const idx: number[] = [];
    for (let i = 0; i < TONGUES; i++) {
      const base = i * TONGUE_VERTS, tip = base + SIDES * RINGS;
      for (let k = 0; k < RINGS - 1; k++) {
        for (let j = 0; j < SIDES; j++) {
          const a = base + k * SIDES + j, c = base + k * SIDES + (j + 1) % SIDES;
          const a2 = a + SIDES, c2 = c + SIDES;
          idx.push(a, a2, c, c, a2, c2);
        }
      }
      for (let j = 0; j < SIDES; j++) {
        const a = base + (RINGS - 1) * SIDES + j, c = base + (RINGS - 1) * SIDES + (j + 1) % SIDES;
        idx.push(a, tip, c);
      }
    }
    b.appendIndices(idx);
    b.updateMesh();
    return b;
  }

  private static readonly PR = [0.85, 1.0, 0.88, 0.62, 0.36, 0.16];

  /** Fill this.cen with the tongue centre line (cm) at height fraction tt. */
  private centre(i: number, tt: number, hi: number, t: number): void {
    const core = i >= OUTER;
    const ph = this.tPh[i];
    const inward = 1 - 0.55 * tt;
    const cx0 = Math.cos(this.tAng[i]) * this.tRad[i] * inward;
    const cy0 = Math.sin(this.tAng[i]) * this.tRad[i] * inward;
    const sw = hi * (core ? 0.1 : 0.17) * Math.pow(tt, 1.4);
    const lean = this.flowK * 0.4 * hi * tt * tt;
    this.cen[0] = cx0 + sw * Math.sin(t * 5.2 + ph * 1.9 + tt * 2.4) + this.balX * lean;
    this.cen[1] = cy0 + sw * Math.sin(t * 4.1 + ph * 2.3 + tt * 2.0 + 1.0) + this.balY * lean;
    this.cen[2] = tt * hi;
  }

  private rebuildFlames(t: number): void {
    const b = this.flameB, sc = this.scratch, H = this.flameH;
    const wScale = 0.5 + 0.5 * this.sizeK;
    const hiss = 1 - 0.22 * this.waterK;
    const ragged = 1 + 0.5 * this.waterK;
    for (let i = 0; i < TONGUES; i++) {
      const core = i >= OUTER;
      const ph = this.tPh[i];
      const hi = H * this.tHF[i] * (core ? 0.66 : 1) * hiss *
        (1 + 0.12 * ragged * Math.sin(t * (6.5 + i * 1.1) + ph) + 0.07 * Math.sin(t * 13.1 + ph * 2));
      const W = (core ? 0.42 : 0.72) * wScale * (0.85 + 0.15 * this.tHF[i]);
      const u = core ? 0.52 + 0.46 * this.tHue[i] : 0.02 + 0.46 * this.tHue[i];
      const base = i * TONGUE_VERTS;
      for (let k = 0; k < RINGS; k++) {
        const tt = k / RINGS;
        this.centre(i, tt, hi, t);
        const twist = tt * 1.8 + ph;
        const r = Fire3D.PR[k] * W * (1 + 0.1 * Math.sin(t * 9 + k * 1.3 + ph));
        for (let j = 0; j < SIDES; j++) {
          const a = twist + j * (TAU / SIDES);
          sc[0] = this.cen[0] + Math.cos(a) * r;
          sc[1] = this.cen[1] + Math.sin(a) * r;
          sc[2] = this.cen[2];
          sc[3] = u; sc[4] = tt;
          b.setVertexInterleaved(base + k * SIDES + j, sc);
        }
      }
      this.centre(i, 1, hi, t);
      sc[0] = this.cen[0]; sc[1] = this.cen[1]; sc[2] = this.cen[2]; sc[3] = u; sc[4] = 1;
      b.setVertexInterleaved(base + SIDES * RINGS, sc);
    }
    b.updateMesh();
  }

  // ---- embers ---------------------------------------------------------------------------------------------------------
  private spawnEmber(i: number): void {
    const a = this.rnd() * TAU, r = this.rnd() * 1.2 * (0.5 + 0.5 * this.sizeK);
    this.ex[i] = Math.cos(a) * r; this.ey[i] = Math.sin(a) * r; this.ez[i] = 0.3 + this.rnd() * 0.9;
    const up = (3.4 + 4.2 * this.rnd()) * (0.55 + 0.6 * this.sizeK);
    this.evx[i] = (this.rnd() - 0.5) * 1.6 + this.balX * this.flowK * 1.4;
    this.evy[i] = (this.rnd() - 0.5) * 1.6 + this.balY * this.flowK * 1.4;
    this.evz[i] = up;
    this.eAge[i] = 0; this.eLife[i] = 1.2 + this.rnd() * 1.6;
    this.eSize[i] = 0.16 + this.rnd() * 0.2;
    this.ePh[i] = this.rnd() * TAU;
    this.eAlive[i] = 1; this.eSw[i] = 0;
  }

  private updateEmbers(s: FF3DState, dt: number, t: number, freed: boolean): void {
    let active: number;
    if (freed) active = this.ft < 4.2 ? EMBERS : 0;
    else active = Math.round(6 + 42 * this.sizeK);
    // spawn: stagger so we never burst more than a few per frame
    let spawned = 0;
    this.emberSpawn += dt * (20 + 30 * this.sizeK);
    const budget = Math.min(6, Math.floor(this.emberSpawn));
    this.emberSpawn -= budget;
    for (let i = 0; i < active && spawned < budget; i++) {
      if (!this.eAlive[i]) { this.spawnEmber(i); spawned++; }
    }
    // when exactly dt==0 nothing moves (keeps identical frames identical)
    let alive = 0;
    const tx = this.handX, ty = this.handY, tz = this.handZ;
    for (let i = 0; i < EMBERS; i++) {
      if (!this.eAlive[i]) continue;
      if (freed) {
        if (!this.eSw[i]) {
          this.eSw[i] = 1; this.eSp[i] = 0; this.eDur[i] = 1.5 + this.rnd() * 1.2;
          this.eX0[i] = this.ex[i]; this.eY0[i] = this.ey[i]; this.eZ0[i] = this.ez[i];
          this.eTh[i] = Math.atan2(this.ey[i] - ty, this.ex[i] - tx);
        }
        this.eSp[i] += dt / this.eDur[i];
        const p = this.eSp[i];
        if (p >= 1) {
          this.orbPulse = Math.min(0.5, this.orbPulse + 0.06);
          this.eAlive[i] = 0;
          continue;
        }
        const e = ease(p);
        const rad = 3.2 * Math.sin(Math.PI * e) * (0.6 + 0.4 * ((i % 3) / 2));
        const ang = this.eTh[i] + e * TAU * 2.2;
        this.ex[i] = lerp(this.eX0[i], tx, e) + Math.cos(ang) * rad;
        this.ey[i] = lerp(this.eY0[i], ty, e) + Math.sin(ang) * rad * 0.8;
        this.ez[i] = lerp(this.eZ0[i], tz, e) + Math.sin(ang * 1.3) * rad * 0.6;
        this.eAge[i] = Math.min(this.eAge[i] + dt, this.eLife[i] * 0.95);
        alive++;
        continue;
      }
      if (this.eSw[i]) this.eSw[i] = 0; // unfreed: carry on with normal physics from where we are
      this.eAge[i] += dt;
      if (this.eAge[i] >= this.eLife[i]) { this.eAlive[i] = 0; continue; }
      const ph = this.ePh[i];
      this.evx[i] += (Math.sin(t * 2.5 + ph) * 3 + this.balX * 2 * this.flowK) * dt;
      this.evy[i] += (Math.cos(t * 2.1 + ph * 1.3) * 3 + this.balY * 2 * this.flowK) * dt;
      this.evz[i] *= 1 - 0.12 * dt;
      this.ex[i] += this.evx[i] * dt; this.ey[i] += this.evy[i] * dt; this.ez[i] += this.evz[i] * dt;
      alive++;
    }
    this.emberAlive = alive;
    this.orbPulse = Math.max(0, this.orbPulse - dt * 0.5);
  }

  // ---- steam ----------------------------------------------------------------------------------------------------------
  private updateSteam(dt: number, t: number): void {
    if (this.waterK > 0.02) {
      this.puffSpawn += dt * (3 + 11 * this.waterK);
      const budget = Math.min(3, Math.floor(this.puffSpawn));
      this.puffSpawn -= budget;
      let n = 0;
      for (let i = 0; i < PUFFS && n < budget; i++) {
        if (this.pAlive[i]) continue;
        const a = this.rnd() * TAU, r = this.rnd() * 0.9;
        // water arrives from the ice side, so the puffs bloom toward the ice at the upper part of the flame
        this.px[i] = this.iceX * 0.9 + Math.cos(a) * r;
        this.py[i] = this.iceY * 0.9 + Math.sin(a) * r;
        this.pz[i] = 0.35 * this.flameH + this.rnd() * 0.8;
        this.pAge[i] = 0; this.pLife[i] = 1.4 + this.rnd() * 0.9;
        this.pSize[i] = 0.5 + this.rnd() * 0.3; this.pPh[i] = this.rnd() * TAU;
        this.pAlive[i] = 1; n++;
      }
    }
    let alive = 0;
    for (let i = 0; i < PUFFS; i++) {
      if (!this.pAlive[i]) continue;
      this.pAge[i] += dt;
      if (this.pAge[i] >= this.pLife[i]) { this.pAlive[i] = 0; continue; }
      const k = this.pAge[i] / this.pLife[i];
      this.pz[i] += (2.2 + 1.8 * (1 - k)) * dt;
      this.px[i] += Math.sin(t * 1.7 + this.pPh[i]) * 0.9 * dt;
      this.py[i] += Math.cos(t * 1.4 + this.pPh[i]) * 0.9 * dt;
      alive++;
    }
    this.steamAlive = alive;
  }

  // ---- sprite & steam rebuilds ------------------------------------------------------------------------------------------
  private rebuildSprites(t: number): void {
    const q = this.sprites, cm = this.cm, bx = this.bx, by = this.by, bz = this.bz, rect = this.rect;
    const H = this.flameH;
    const flick = 1 + 0.06 * Math.sin(t * 17) + 0.04 * Math.sin(t * 29.3);
    // fire glow disc on the page + two vertical hazes
    const gr = (1.6 + 3.2 * this.sizeK) * flick;
    copyRect(1, rect);
    q.quad(Q_GLOW, bx, by, bz + 0.12 * cm, gr * cm, 0, 0, 0, gr * cm, 0, rect);
    const hr = (1.1 + 1.5 * this.sizeK) * flick;
    copyRect(2, rect);
    q.quad(Q_HAZE, bx, by, bz + H * 0.55 * cm, hr * cm, 0, 0, 0, 0, H * 0.55 * cm, rect);
    q.quad(Q_HAZE + 1, bx, by, bz + H * 0.55 * cm, 0, hr * cm, 0, 0, 0, H * 0.55 * cm, rect);

    // orb halo
    if (this.orbK > 0.01) {
      const ox = bx + this.handX * cm, oy = by + this.handY * cm;
      const oz = bz + (this.handZ + 0.15 * Math.sin(t * 2.2)) * cm;
      const hs = (0.95 + 1.5 * (this.orbK + this.orbPulse)) * (1 + 0.08 * Math.sin(t * 3.1)) * this.orbK * cm;
      copyRect(0, rect);
      q.quad(Q_ORB, ox, oy, oz, hs, 0, 0, 0, hs, 0, rect);
      const vz = Math.max(oz, bz + hs);
      q.quad(Q_ORB + 1, ox, oy, vz, hs, 0, 0, 0, 0, hs, rect);
      q.quad(Q_ORB + 2, ox, oy, vz, 0, hs, 0, 0, 0, hs, rect);
    } else {
      for (let i = 0; i < 3; i++) q.collapse(Q_ORB + i, bx, by, bz);
    }

    // embers
    for (let i = 0; i < EMBERS; i++) {
      const qa = Q_EMBER + i * 2;
      if (!this.eAlive[i]) {
        if (this.eDrawn[i]) { q.collapse(qa, bx, by, bz); q.collapse(qa + 1, bx, by, bz); this.eDrawn[i] = 0; }
        continue;
      }
      this.eDrawn[i] = 1;
      const age = this.eAge[i] / this.eLife[i];
      let size = this.eSize[i] * Math.pow(1 - age, 0.6) * (0.8 + 0.4 * Math.sin(t * 20 + this.ePh[i]));
      if (this.eSw[i]) size = this.eSize[i] * (1.1 + 0.5 * ease(this.eSp[i])) * (1 - smooth(0.85, 1, this.eSp[i]));
      const cell = age < 0.2 ? 3 : age < 0.5 ? 0 : age < 0.8 ? 1 : 2;
      copyRect(this.eSw[i] ? (age < 0.5 ? 3 : 0) : cell, rect);
      const sz = size * cm;
      const x = bx + this.ex[i] * cm, y = by + this.ey[i] * cm, z = bz + this.ez[i] * cm;
      const om = this.ePh[i] + t * 4;
      const co = Math.cos(om) * sz, si = Math.sin(om) * sz;
      q.quad(qa, x, y, z, co, si, 0, -si, co, 0, rect);
      const th = this.ePh[i] * 3;
      q.quad(qa + 1, x, y, Math.max(z, bz + sz * 1.5), Math.cos(th) * sz, Math.sin(th) * sz, 0, 0, 0, sz * 1.5, rect);
    }
    q.commit();
  }

  private rebuildSteam(t: number): void {
    const q = this.steam, cm = this.cm, bx = this.bx, by = this.by, bz = this.bz, rect = this.rect;
    if (this.steamAlive === 0 && !this.steamObj.object.enabled) return;
    for (let i = 0; i < PUFFS; i++) {
      const qa = i * 2;
      if (!this.pAlive[i]) { q.collapse(qa, bx, by, bz); q.collapse(qa + 1, bx, by, bz); continue; }
      const k = this.pAge[i] / this.pLife[i];
      copyRect(4 + Math.min(3, Math.floor(k * 4)), rect);
      const sz = (this.pSize[i] + 1.1 * k) * cm;
      const x = bx + this.px[i] * cm, y = by + this.py[i] * cm, z = bz + this.pz[i] * cm;
      q.quad(qa, x, y, z, sz, 0, 0, 0, sz, 0, rect);
      const th = this.pPh[i] + t * 0.5;
      q.quad(qa + 1, x, y, Math.max(z, bz + sz), Math.cos(th) * sz, Math.sin(th) * sz, 0, 0, 0, sz, rect);
    }
    q.commit();
  }

  // ---- ribbon -----------------------------------------------------------------------------------------------------------
  private makeRibbonMesh(): MeshBuilder {
    const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    b.appendVerticesInterleaved(new Array((RIBBON_SEGS + 1) * 2 * 5).fill(0));
    const idx: number[] = [];
    for (let i = 0; i < RIBBON_SEGS; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    b.appendIndices(idx);
    b.updateMesh();
    return b;
  }

  private static readonly QA = 0.34;
  private static readonly TURNS = 2.6;

  /** Fills this.rp with the ribbon centre (absolute local) and unit width vector at path parameter q (0..1). */
  private ribbonPoint(q: number, t: number): void {
    const cm = this.cm, rp = this.rp;
    const QA = Fire3D.QA;
    const wob = Math.sin(q * 18 + t * 5) * 0.25 * cm * (0.4 + this.heatK);
    if (q < QA) {
      // arc from the flame tips over to the column foot, landing on the column side facing the fire
      const s = q / QA, e = ease(s);
      this.spiralPoint(0, t);
      const sp = this.sp;
      const fx = this.bx, fy = this.by, fz = this.bz + (1.5 + 0.35 * this.flameH) * cm;
      const arch = Math.sin(Math.PI * s) * (1.6 + 1.8 * Math.max(0, this.tiltK)) * cm;
      rp[0] = lerp(fx, sp[0], e);
      rp[1] = lerp(fy, sp[1], e) + wob;
      rp[2] = lerp(fz, sp[2], e) + arch;
      // width: page-normal at the flame (ribbon seen face-on), turning into the spiral's axis direction
      const k = e * e, ax = this.ax;
      const wx = lerp(0, ax[0], k), wy = lerp(0, ax[1], k), wz = lerp(1, ax[2], k);
      const n = Math.hypot(wx, wy, wz) || 1;
      rp[3] = wx / n; rp[4] = wy / n; rp[5] = wz / n;
    } else {
      // helix wound around the standing 3D column
      const s = (q - QA) / (1 - QA);
      this.spiralPoint(s, t);
      const sp = this.sp, ax = this.ax;
      const lean = this.tiltK * 0.4 * cm * (s - 0.5);
      rp[0] = sp[0] + this.e1[0] * lean + sp[3] * wob * 0.3;
      rp[1] = sp[1] + this.e1[1] * lean + sp[4] * wob * 0.3;
      rp[2] = sp[2] + this.e1[2] * lean + sp[5] * wob * 0.3;
      // width runs along the column axis so the band wraps the shaft like a sash
      rp[3] = ax[0]; rp[4] = ax[1]; rp[5] = ax[2];
    }
  }

  /** Helix point around the 3D column at s (0 = foot .. 1 = capital): sp = position xyz, radial unit xyz. */
  private spiralPoint(s: number, t: number): void {
    const cm = this.cm, sp = this.sp, c0 = this.c0, c1 = this.c1, e1 = this.e1, e2 = this.e2;
    const th = this.thF + this.tiltK * 0.6 + Math.sin(t * 1.4) * 0.25 + Fire3D.TURNS * TAU * s;
    // the column is ~1.2 cm in radius at plinth/capital: stay clear of it
    const r = (1.5 + 0.25 * this.heatK) * cm;
    const ce = Math.cos(th), se = Math.sin(th);
    const rx = e1[0] * ce + e2[0] * se, ry = e1[1] * ce + e2[1] * se, rz = e1[2] * ce + e2[2] * se;
    sp[0] = lerp(c0[0], c1[0], s) + rx * r;
    sp[1] = lerp(c0[1], c1[1], s) + ry * r;
    sp[2] = lerp(c0[2], c1[2], s) + rz * r;
    sp[3] = rx; sp[4] = ry; sp[5] = rz;
  }

  private rebuildRibbon(t: number): void {
    const b = this.ribbonB, sc = this.scratch, head = this.head, rp = this.rp;
    const tail = Math.max(0, head - 0.7);
    const wBase = (0.28 + 0.42 * this.heatK) * this.cm;
    for (let i = 0; i <= RIBBON_SEGS; i++) {
      const q = tail + (head - tail) * (i / RIBBON_SEGS);
      this.ribbonPoint(q, t);
      const taper = 0.35 + 0.65 * Math.min(clamp01((head - q) / 0.12), clamp01((q - tail) / 0.12 + (tail === 0 ? 1 : 0)));
      const w = wBase * taper;
      sc[0] = rp[0] - rp[3] * w; sc[1] = rp[1] - rp[4] * w; sc[2] = rp[2] - rp[5] * w; sc[3] = 0.01; sc[4] = q;
      b.setVertexInterleaved(i * 2, sc);
      sc[0] = rp[0] + rp[3] * w; sc[1] = rp[1] + rp[4] * w; sc[2] = rp[2] + rp[5] * w; sc[3] = 0.99; sc[4] = q;
      b.setVertexInterleaved(i * 2 + 1, sc);
    }
    b.updateMesh();
  }

  // ---- orb ---------------------------------------------------------------------------------------------------------------
  private makeOrbMesh(): MeshBuilder {
    const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    const verts: number[] = [];
    for (let r = 0; r <= ORB_RINGS; r++) {
      const lat = -Math.PI / 2 + Math.PI * r / ORB_RINGS;
      for (let s = 0; s <= ORB_SEG; s++) {
        const lon = TAU * s / ORB_SEG;
        // pole axis along y so the swirl of the palette bands reads when the orb spins about y
        const cl = Math.cos(lat);
        verts.push(Math.cos(lon) * cl, Math.sin(lat), Math.sin(lon) * cl,
          0.55 + 0.4 * (0.5 + 0.5 * Math.sin(3 * lon)), 0.08 + 0.5 * (0.5 + 0.5 * Math.sin(lat)));
      }
    }
    b.appendVerticesInterleaved(verts);
    const idx: number[] = [];
    for (let r = 0; r < ORB_RINGS; r++) {
      for (let s = 0; s < ORB_SEG; s++) {
        const a = r * (ORB_SEG + 1) + s, c = a + ORB_SEG + 1;
        idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    b.appendIndices(idx);
    b.updateMesh();
    return b;
  }

  private animateOrb(t: number, dt: number): void {
    const target = this.ft > 0 ? smooth(0.5, 3.8, this.ft) : 0;
    this.orbK = follow(this.orbK, target, 10, dt);
    if (this.orbK < 0.004 && target === 0) this.orbK = 0;
    const on = this.orbK > 0;
    this.orbObj.object.enabled = on;
    if (!on) return;
    const cm = this.cm;
    const tr = this.orbObj.object.getTransform();
    const r = 0.95 * this.orbK * (1 + 0.06 * Math.sin(t * 3.1) + this.orbPulse * 0.5);
    const v = this.v3;
    v.x = this.bx + this.handX * cm; v.y = this.by + this.handY * cm;
    v.z = this.bz + (this.handZ + 0.15 * Math.sin(t * 2.2)) * cm;
    tr.setLocalPosition(v);
    v.x = r * cm; v.y = r * cm; v.z = r * cm;
    tr.setLocalScale(v);
    tr.setLocalRotation(quat.angleAxis(t * 1.6, this.axisY));
    const glow = 0.8 + 0.2 * Math.sin(t * 4.3) + this.orbPulse;
    this.setColor(this.orbObj, 1, 1, 1, Math.min(1, glow));
  }

  private animateTransforms(t: number, dt: number): void {
    const cm = this.cm;
    // flames spin slowly and breathe; mesh noise (15 Hz) rides on top
    const breath = 1 + 0.04 * Math.sin(t * 7.3) + 0.025 * Math.sin(t * 11.9);
    const tr = this.flameObj.object.getTransform();
    tr.setLocalRotation(quat.angleAxis(t * 0.7, this.axisZ));
    const v = this.v3;
    v.x = cm; v.y = cm; v.z = cm * breath;
    tr.setLocalScale(v);
    // overall brightness: calm = gentle glow
    const bright = 0.55 + 0.45 * this.sizeK;
    this.setColor(this.flameObj, 1, 1, 1, bright);
    this.setColor(this.spriteObj, 1, 1, 1, 0.6 + 0.4 * Math.max(this.sizeK, this.orbK));
    this.setColor(this.steamObj, 1, 1, 1, 0.9);
  }
}

function copyRect(idx: number, out: number[]): void {
  const r = CELL_RECTS[idx];
  out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; out[3] = r[3];
}
