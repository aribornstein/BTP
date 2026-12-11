/**
 * BtpEnvironment — plain TS helper (not a @component).
 *
 * Owns: the surround around the open book, one environment per spread (see docs/ENVIRONMENTS.md).
 * Each spread's look lives in its own spec file under ./env/ (Env1Affinities.ts ... Env5Empire.ts);
 * this file only knows how to build a spec and how to cross-fade between two of them on a page turn.
 *
 * Seamless by construction: every wall segment is ONE continuous curved strip (a slice of a cylinder
 * around the book) whose UVs sample the panorama at that strip's own angle and height. Two segments at
 * different angles show different parts of the same image; nothing is tiled or repeated per wall.
 *
 * Units: all EnvSpec distances are multiples of the measured spread width (frame.across.length), measured
 * from the spine centre on the page surface, so the surround scales with the book.
 * Angles: degrees about the page normal, 0 = straight behind the book (away from the reader),
 * +90 = the reader's right, -90 = the reader's left.
 * Must not: read input or touch UI.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { BOOK_H, BOOK_W } from "./BtpBookFrame";
import type { Level } from "./BtpEngine";
import { forgetGlow, glowMaterial, meshObject, setGlow, unitQuad } from "./BtpPrims";
import { env1Affinities } from "./env/Env1Affinities";
import { env2Reflection } from "./env/Env2Reflection";
import { env3FlameFrost } from "./env/Env3FlameFrost";
import { env4Smoke } from "./env/Env4Smoke";
import { env5Empire } from "./env/Env5Empire";

// ---------------------------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------------------------

/** Silhouette family of a spread's architecture. Drives defaults/intent; geometry comes from segments. */
export type WallKind = "room" | "arcade" | "open-sky" | "corridor" | "cliff" | "custom";

/** One continuous curved strip of wall around the book. */
export interface WallSegment {
  /** Start/end angle (deg). Strips never wrap: keep -180 < fromDeg < toDeg < 180. */
  fromDeg: number;
  toDeg: number;
  /** Distance from the spine (x spread width). Default 0.9. */
  radius?: number;
  /** Strip height (x spread width). Default 0.55. */
  height?: number;
  /** Bottom edge height above the page surface (x spread width). Default -0.055. */
  lift?: number;
  /** "panorama": sample the spec's panorama (continuous). "tint": flat palette colour. Default "panorama". */
  source?: "panorama" | "tint";
  /** Multiplies the strip colour (texture or flat tint). Default palette.wall. */
  tint?: vec4;
  /** 0..1 extra gain on this strip. Default 1. */
  brightness?: number;
  /** Arcade: number of round-headed openings cut along the strip (showing what is behind). Default 0. */
  arches?: number;
  /** Arch spring line as a fraction of strip height (openings run from the bottom to here, plus the round head). Default 0.6. */
  archSpring?: number;
  /** Cliff: 0..1 jaggedness of the top edge (deterministic noise). Default 0. */
  ridge?: number;
  /** Corridor: 0..1 how much the top edge falls toward the strip's ends. Default 0. */
  taper?: number;
}

export interface EnvWallLayout {
  kind: WallKind;
  segments: WallSegment[];
}

export interface EnvPalette {
  /** Default multiplier for panorama strips (additive: this is effectively brightness per channel). */
  wall: vec4;
  /** Flat strips ("tint" source), trims, cornices. */
  trim: vec4;
  /** Magritte sky colour: sky windows, open-sky props. */
  sky: vec4;
}

export interface EnvFog {
  /** Colour distant strips fade toward. */
  color: vec4;
  /** 0..1 strength at radius >= start + 1 spread width. 0 = no fog. */
  density: number;
  /** Radius (x spread width) where fog starts. Default 0.8. */
  start?: number;
}

export interface EnvLightMood {
  /** Daylight inside the object: warm key colour. */
  sun: vec4;
  /** Night outside: cool fill colour. */
  moon: vec4;
  /** 0..1 mix between moon (0) and sun (1) for the mood tint. */
  sunWeight: number;
  /** 0..1 how strongly the mood tint multiplies the walls. 0 = walls keep palette colours. */
  strength: number;
  /** Overall gain (keep 0.3..0.7 on Specs). */
  brightness: number;
  /** 0..1 slow breathing of the light (quiet uncanny). Default 0. */
  breathe?: number;
}

/** A single upright plane in the surround (sky window, painted moon, cut-out cloud, column...). */
export interface EnvProp {
  name: string;
  kind: "sky-window" | "sun" | "moon" | "cloud" | "column" | "custom";
  angleDeg: number;
  /** x spread width. Defaults: radius 0.85, width 0.12, height 0.12, lift 0.2. */
  radius?: number;
  width?: number;
  height?: number;
  lift?: number;
  tint?: vec4;
  brightness?: number;
  /** Optional texture. requireAsset needs a literal path, so pass a closure from the spec file. */
  loadTex?: () => Asset | null;
}

export interface EnvSpec {
  /** Stable id, e.g. "env1-affinities". Must match the browser spec id. */
  id: string;
  /** Asset-relative path of the seamless panorama (documentation + parity with the browser spec). */
  panoramaTex?: string;
  /** Loader for panoramaTex. requireAsset paths must be literals, so each spec file supplies its own. */
  loadPanorama?: () => Asset | null;
  /** "equirect" 2:1 (360 x 180 deg) or "cylinder" 4:1 (360 deg x panoramaVFovDeg). Default "equirect". */
  panoramaMapping?: "equirect" | "cylinder";
  /** Vertical field covered by a cylinder panorama (deg). Default 90. */
  panoramaVFovDeg?: number;
  /** Rotates the panorama around the book (deg); 0 puts the image centre behind the book. */
  panoramaYawDeg?: number;
  /** Eye height used for the projection (x spread width above the page). Default 0.22. */
  horizon?: number;
  wallLayout: EnvWallLayout;
  palette: EnvPalette;
  fog: EnvFog;
  lightMood: EnvLightMood;
  props?: EnvProp[];
}

/** Everything buildEnvironment needs from the scene besides the spec. */
export interface EnvBuildContext {
  parent: SceneObject;
  glowBase: Material | null;
}

// ---------------------------------------------------------------------------------------------
// Registry: one spec file per spread.
// ---------------------------------------------------------------------------------------------

export const ENV_SPECS: Record<Level, () => EnvSpec> = {
  0: env1Affinities,
  1: env2Reflection,
  2: env3FlameFrost,
  3: env4Smoke,
  4: env5Empire,
};

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------

const DEF_RADIUS = 0.9;
const DEF_HEIGHT = 0.55;
const DEF_LIFT = -0.055;
const DEF_HORIZON = 0.22;
const DEG = Math.PI / 180;
const FADE_S = 1.2;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mul = (a: vec4, b: vec4): vec4 => new vec4(a.x * b.x, a.y * b.y, a.z * b.z, 1);
const mix = (a: vec4, b: vec4, t: number): vec4 => new vec4(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t), 1);
const scale = (a: vec4, k: number): vec4 => new vec4(a.x * k, a.y * k, a.z * k, 1);
/** Deterministic 0..1 noise for ridge lines (same spec -> same silhouette every run). */
const hash = (i: number, seed: number): number => {
  const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function texturedMaterial(load: (() => Asset | null) | undefined): Material | null {
  if (!load) return null;
  try {
    const base = requireAsset("../../Materials/BtpPageArt.mat") as Material;
    const m = base.clone();
    const t = load();
    if (!t) return null;
    m.mainPass.baseTex = t as Texture;
    try {
      m.mainPass.twoSided = true;
    } catch (e) {
      // optional
    }
    return m;
  } catch (e) {
    return null;
  }
}

/** Panorama UV for a point on the surround (angle rad, height above page, radius; spread-width units). */
function panoUV(spec: EnvSpec, ang: number, y: number, r: number): [number, number] {
  const yaw = (spec.panoramaYawDeg || 0) * DEG;
  const u = 0.5 + (ang + yaw) / (2 * Math.PI);
  const dy = y - (spec.horizon === undefined ? DEF_HORIZON : spec.horizon);
  let v: number;
  if (spec.panoramaMapping === "cylinder") {
    const half = Math.tan(((spec.panoramaVFovDeg || 90) * DEG) / 2);
    v = 0.5 + (0.5 * (dy / Math.max(1e-3, r))) / half;
  } else {
    v = 0.5 + Math.atan2(dy, r) / Math.PI;
  }
  // Lens texture v = 1 is the top of the image.
  return [u, clamp01(v)];
}

/** Top-edge height fraction of a segment at parameter t (0..1 along the strip). */
function topAt(seg: WallSegment, t: number, col: number, seed: number): number {
  let k = 1;
  const taper = seg.taper || 0;
  if (taper > 0) k *= 1 - taper * Math.abs(t - 0.5) * 2;
  const ridge = seg.ridge || 0;
  if (ridge > 0) k *= 1 - ridge * 0.5 * (0.6 * hash(col, seed) + 0.4 * hash(Math.floor(col / 3), seed + 7));
  return Math.max(0.05, k);
}

/** True when the cell (column centre t, row band y0..y1 as height fractions) is cut out by an arch. */
function inArch(seg: WallSegment, t: number, y1: number): boolean {
  const n = seg.arches || 0;
  if (n <= 0) return false;
  const cell = t * n;
  const local = cell - Math.floor(cell); // 0..1 inside one bay
  const open = 0.62; // opening width as a fraction of the bay
  const d = Math.abs(local - 0.5) / (open / 2); // 0 centre .. 1 at the jamb
  if (d >= 1) return false;
  const spring = seg.archSpring === undefined ? 0.6 : seg.archSpring;
  const head = spring + (1 - spring) * 0.55 * Math.sqrt(Math.max(0, 1 - d * d));
  return y1 <= head;
}

/** One continuous curved strip mesh (local space = spread-width units, Y up, +Z toward the reader). */
function segmentMesh(spec: EnvSpec, seg: WallSegment, seed: number): RenderMesh | null {
  try {
    const r = seg.radius === undefined ? DEF_RADIUS : seg.radius;
    const h = seg.height === undefined ? DEF_HEIGHT : seg.height;
    const lift = seg.lift === undefined ? DEF_LIFT : seg.lift;
    const a0 = seg.fromDeg * DEG;
    const a1 = seg.toDeg * DEG;
    const cols = Math.max(4, Math.ceil(Math.abs(seg.toDeg - seg.fromDeg) / 3));
    const rows = seg.arches ? 12 : 6;
    const b = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "normal", components: 3, normalized: true },
      { name: "texture0", components: 2 },
    ]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    const verts: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const t = c / cols;
      const ang = lerp(a0, a1, t);
      const sx = Math.sin(ang);
      const cz = Math.cos(ang);
      const top = topAt(seg, t, c, seed);
      for (let rr = 0; rr <= rows; rr++) {
        const y = lift + h * top * (rr / rows);
        const uv = panoUV(spec, ang, y, r);
        // Position on the arc; normal faces the book (inward).
        verts.push(sx * r, y, -cz * r, -sx, 0, cz, uv[0], uv[1]);
      }
    }
    b.appendVerticesInterleaved(verts);
    const idx: number[] = [];
    const stride = rows + 1;
    for (let c = 0; c < cols; c++) {
      const tm = (c + 0.5) / cols;
      for (let rr = 0; rr < rows; rr++) {
        if (inArch(seg, tm, (rr + 1) / rows)) continue;
        const i0 = c * stride + rr;
        const i1 = (c + 1) * stride + rr;
        idx.push(i0, i1, i1 + 1, i0, i1 + 1, i0 + 1);
      }
    }
    if (idx.length === 0) return null;
    b.appendIndices(idx);
    b.updateMesh();
    return b.getMesh();
  } catch (e) {
    return null;
  }
}

interface Part {
  mat: Material | null;
  /** Colour at full fade-in (before breathing). */
  color: vec4;
  textured: boolean;
}

/** A built environment: one root object posed on the book each frame, fading as a unit. */
export class BuiltEnvironment {
  readonly spread: Level;
  readonly spec: EnvSpec;
  private root: SceneObject;
  private parts: Part[] = [];
  private fade = 0;
  private time = 0;

  constructor(spread: Level, spec: EnvSpec, ctx: EnvBuildContext) {
    this.spread = spread;
    this.spec = spec;
    // "Salon" keeps BtpShadows / BtpSkyPortal from treating the surround as a prop.
    this.root = global.scene.createSceneObject("BtpSalonEnv_" + spec.id);
    this.root.setParent(ctx.parent);
    const mood = spec.lightMood;
    const moodTint = mix(new vec4(1, 1, 1, 1), mix(mood.moon, mood.sun, clamp01(mood.sunWeight)), clamp01(mood.strength));
    let sharedPano: Material | null | undefined = undefined;
    spec.wallLayout.segments.forEach((seg, i) => {
      const mesh = segmentMesh(spec, seg, i + 1);
      if (!mesh) return;
      const wantsPano = (seg.source || "panorama") === "panorama";
      let mat: Material | null = null;
      let textured = false;
      if (wantsPano) {
        // Each strip gets its own clone (own tint), but all sample the same continuous image.
        if (sharedPano === undefined) sharedPano = texturedMaterial(spec.loadPanorama);
        if (sharedPano) {
          mat = sharedPano.clone();
          textured = true;
        }
      }
      const baseTint = seg.tint ? seg.tint : wantsPano && textured ? spec.palette.wall : spec.palette.trim;
      if (!mat) mat = glowMaterial(ctx.glowBase, baseTint);
      const r = seg.radius === undefined ? DEF_RADIUS : seg.radius;
      const fogK = clamp01((r - (spec.fog.start === undefined ? 0.8 : spec.fog.start)) / 1) * clamp01(spec.fog.density);
      let color = mul(baseTint, moodTint);
      color = mix(color, spec.fog.color, fogK);
      color = scale(color, mood.brightness * (seg.brightness === undefined ? 1 : seg.brightness));
      this.parts.push({ mat: mat, color: color, textured: textured });
      meshObject("SalonEnvWall" + i, this.root, mesh, mat);
    });
    for (const p of spec.props || []) this.addProp(p, ctx, moodTint);
    this.setFade(0);
  }

  private addProp(p: EnvProp, ctx: EnvBuildContext, moodTint: vec4): void {
    const tex = texturedMaterial(p.loadTex);
    const tint = p.tint ? p.tint : p.kind === "sky-window" || p.kind === "cloud" ? this.spec.palette.sky : this.spec.palette.trim;
    const mat = tex ? tex : glowMaterial(ctx.glowBase, tint);
    const obj = meshObject("SalonEnvProp_" + p.name, this.root, unitQuad(), mat);
    const r = p.radius === undefined ? 0.85 : p.radius;
    const w = p.width === undefined ? 0.12 : p.width;
    const h = p.height === undefined ? 0.12 : p.height;
    const lift = p.lift === undefined ? 0.2 : p.lift;
    const ang = p.angleDeg * DEG;
    const tr = obj.getTransform();
    tr.setLocalPosition(new vec3(Math.sin(ang) * r, lift + h / 2, -Math.cos(ang) * r));
    // unitQuad lies in XZ (normal +Y, top at -Z): stand it up facing +Z, then turn it to face the book.
    tr.setLocalRotation(quat.angleAxis(-ang, vec3.up()).multiply(quat.angleAxis(Math.PI / 2, vec3.right())));
    tr.setLocalScale(new vec3(w, 1, h));
    const k = this.spec.lightMood.brightness * (p.brightness === undefined ? 1 : p.brightness);
    this.parts.push({ mat: mat, color: scale(tex ? moodTint : mul(tint, moodTint), k), textured: !!tex });
  }

  /** 0..1 cross-fade weight (additive display: dimmer == more transparent). */
  setFade(k: number): void {
    this.fade = clamp01(k);
    this.root.enabled = this.fade > 0.001;
    this.applyColors();
  }

  private applyColors(): void {
    const br = this.spec.lightMood.breathe || 0;
    const breath = br > 0 ? 1 - br * 0.25 * (0.5 + 0.5 * Math.sin(this.time * 0.45)) : 1;
    const k = this.fade * breath;
    for (const p of this.parts) setGlow(p.mat, scale(p.color, k));
  }

  /** Pose the whole surround on the book. Local space: spread-width units, Y = page normal, +Z = toward reader. */
  update(frame: BtpBookFrame, dt: number): void {
    this.time += dt;
    if (!this.root.enabled) return;
    const s = frame.across.length;
    const tr = this.root.getTransform();
    tr.setWorldPosition(frame.toWorld(BOOK_W / 2, BOOK_H / 2, 0));
    const rot = frame.flatRot;
    tr.setWorldRotation(rot);
    // flatRot maps local +X to normal x towardReader; mirror if the frame's right is the other way.
    const mirror = frame.right.dot(rot.multiplyVec3(vec3.right())) < 0 ? -1 : 1;
    tr.setWorldScale(new vec3(s * mirror, s, s));
    if (this.spec.lightMood.breathe) this.applyColors();
  }

  setEnabled(on: boolean): void {
    this.root.enabled = on && this.fade > 0.001;
  }

  destroy(): void {
    for (const p of this.parts) forgetGlow(p.mat);
    this.parts.length = 0;
    try {
      this.root.destroy();
    } catch (e) {
      // already gone
    }
  }
}

/** Build one spread's surround from its spec (starts fully faded out; call setFade). */
export function buildEnvironment(spread: Level, spec: EnvSpec, ctx: EnvBuildContext): BuiltEnvironment {
  return new BuiltEnvironment(spread, spec, ctx);
}

/**
 * The surround around the book across the whole reading: builds the current spread's environment and
 * cross-fades from the previous one when the level changes (page turn). Replaces BlueSalonEnclosure.
 */
export class BtpEnvironment {
  private ctx: EnvBuildContext;
  private root: SceneObject;
  private cur: BuiltEnvironment | null = null;
  private prev: BuiltEnvironment | null = null;
  private t = 1;
  private visible = true;

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.root = global.scene.createSceneObject("BtpSalonEnvironment");
    this.root.setParent(parent);
    this.ctx = { parent: this.root, glowBase: glowBase };
  }

  /** Switch to `level`'s environment, cross-fading from the current one. */
  setLevel(level: Level): void {
    if (this.cur && this.cur.spread === level) return;
    if (this.prev) this.prev.destroy();
    this.prev = this.cur;
    let spec: EnvSpec;
    try {
      spec = ENV_SPECS[level]();
    } catch (e) {
      spec = ENV_SPECS[0]();
    }
    this.cur = buildEnvironment(level, spec, this.ctx);
    this.t = this.prev ? 0 : 1;
    this.cur.setFade(this.t);
  }

  update(frame: BtpBookFrame | null, level: Level, dt: number): void {
    if (!this.cur || this.cur.spread !== level) this.setLevel(level);
    if (!frame || !frame.valid || !this.visible || !this.cur) return;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / FADE_S);
      const e = this.t * this.t * (3 - 2 * this.t);
      this.cur.setFade(e);
      if (this.prev) this.prev.setFade(1 - e);
      if (this.t >= 1 && this.prev) {
        this.prev.destroy();
        this.prev = null;
      }
    }
    this.cur.update(frame, dt);
    if (this.prev) this.prev.update(frame, dt);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.enabled = v;
  }

  destroy(): void {
    if (this.prev) this.prev.destroy();
    if (this.cur) this.cur.destroy();
    this.prev = null;
    this.cur = null;
    try {
      this.root.destroy();
    } catch (e) {
      // already gone
    }
  }
}
