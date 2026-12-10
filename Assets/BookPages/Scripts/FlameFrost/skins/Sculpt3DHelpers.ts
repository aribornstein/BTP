// Pure-3D sculpting helpers for Flame & Frost Level 3 skins. Lens Studio runtime APIs ONLY (vec3/vec4, MeshBuilder,
// ProceduralTextureProvider, RenderMeshVisual, SceneObject). No atlas sprites, no billboards, no DOM/Node/timers.
//
// HOW FACETS GET SHADED (identical in Lens Studio and tools/ff-preview/raster.mjs):
//   Every triangle owns its 3 vertices (flat shading). CPU-side we compute the triangle's face normal, light it
//   (key light + ambient + Fresnel-ish rim) -> faceShade in 0..1, and write uv = (faceShade, temperature).
//   A small procedural LUT texture (shadeLUT) maps u = faceShade, v = temperature (0 frost-blue .. 1 flame-orange)
//   to colour for a material style (crystal | marble | brass | obsidian | paper | plasma). The unlit material just
//   samples the LUT, so each facet is a crisp flat tone. Vertex stride stays 5 (x,y,z,u,v): position + texture0.
//   (commitMesh3D({normals:true}) can also emit a `normal` attribute, stride 8; unlit materials ignore it.)
// Coordinates: +Z = up out of the page toward the viewer, figures face -Y (the viewer). Local units == cm.
import { MeshAcc, commitMesh, setPos, clamp01, lerp, COLD, HOT } from "./SkinHelpers";
import type { Spawned, P3, P2 } from "./SkinHelpers";
import type { FF3DContext } from "../FF3DTypes";

export type { P3, P2 };
export type Style = "crystal" | "marble" | "brass" | "obsidian" | "paper" | "plasma";
/** Light direction = direction light TRAVELS FROM the light toward the surface is NOT used; `dir` points TO the light. */
export type Light3D = { dir: P3; ambient?: number; rim?: number };
export const DEFAULT_LIGHT: Light3D = { dir: [-0.45, -0.55, 0.7], ambient: 0.16, rim: 0.4 };
const VIEW: P3 = norm([-0.3, -0.75, 0.55]); // rough eye direction (toward the viewer) for the rim term

// ------------------------------------------------------------------ vector utils
function sub(a: P3, b: P3): P3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a: P3, b: P3): P3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function mulS(a: P3, k: number): P3 { return [a[0] * k, a[1] * k, a[2] * k]; }
function dot(a: P3, b: P3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a: P3, b: P3): P3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function len(a: P3): number { return Math.hypot(a[0], a[1], a[2]); }
function norm(a: P3): P3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function mix3(a: P3, b: P3, t: number): P3 { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function centroid(ps: P3[]): P3 { let x = 0, y = 0, z = 0; for (const p of ps) { x += p[0]; y += p[1]; z += p[2]; } return [x / ps.length, y / ps.length, z / ps.length]; }
const rad = (d: number): number => d * Math.PI / 180;
function rotAxis(p: P3, axis: P3, a: number): P3 { // Rodrigues
  const k = norm(axis), c = Math.cos(a), s = Math.sin(a), kd = dot(k, p), kc = cross(k, p);
  return [p[0] * c + kc[0] * s + k[0] * kd * (1 - c), p[1] * c + kc[1] * s + k[1] * kd * (1 - c), p[2] * c + kc[2] * s + k[2] * kd * (1 - c)];
}

// ------------------------------------------------------------------ transform
/** Applied in order: scale, rotX, rotY, rotZ (radians), then translate `pos`. */
export type Xform = { pos?: P3; rotX?: number; rotY?: number; rotZ?: number; scale?: number | P3 };
export function xformFn(t?: Xform): (p: P3) => P3 {
  if (!t) return p => p;
  const sc: P3 = t.scale === undefined ? [1, 1, 1] : typeof t.scale === "number" ? [t.scale, t.scale, t.scale] : t.scale;
  const rx = t.rotX || 0, ry = t.rotY || 0, rz = t.rotZ || 0, pos = t.pos || [0, 0, 0];
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  return p => {
    let x = p[0] * sc[0], y = p[1] * sc[1], z = p[2] * sc[2], t1: number;
    t1 = y * cx - z * sx; z = y * sx + z * cx; y = t1;      // X
    t1 = x * cy + z * sy; z = -x * sy + z * cy; x = t1;     // Y
    t1 = x * cz - y * sz; y = x * sz + y * cz; x = t1;      // Z
    return [x + pos[0], y + pos[1], z + pos[2]];
  };
}

// ------------------------------------------------------------------ accumulator
/**
 * Flat-shaded 3D mesh accumulator. Extends MeshAcc (so commitMesh / SkinHelpers textures still work) but every
 * triangle gets its own 3 vertices whose uv = (faceShade, temperature). Hard triangle cap + UInt16 vertex cap.
 */
export class MeshAcc3D extends MeshAcc {
  readonly normals: number[] = [];      // 3 floats per vertex (parallel to data), for tests / optional normal attribute
  light: Light3D = DEFAULT_LIGHT;
  /** Current temperature (0 frost .. 1 flame) written into uv.v. Override per height with tempAt. */
  temp = 0.5;
  tempAt: ((p: P3) => number) | null = null;
  private xf: (p: P3) => P3 = p => p;
  readonly maxTris: number;
  constructor(maxTris: number = 9000) { super(); this.maxTris = maxTris; }

  /** Run `fn` with a transform (and optional light / temperature) applied to every point emitted inside. Nestable. */
  with(t: Xform | null, fn: () => void, light?: P3 | Light3D, temp?: number): void {
    const prev = this.xf, pl = this.light, pt = this.temp;
    const f = xformFn(t || undefined);
    this.xf = p => prev(f(p));
    if (light) this.light = (light as Light3D).dir ? light as Light3D : { dir: light as P3, ambient: pl.ambient, rim: pl.rim };
    if (temp !== undefined) this.temp = temp;
    try { fn(); } finally { this.xf = prev; this.light = pl; this.temp = pt; }
  }
  mapPoint(p: P3): P3 { return this.xf(p); }

  /** faceShade 0..1 for a unit normal: ambient + key diffuse + rim. */
  shade(n: P3): number {
    const L = norm(this.light.dir), amb = this.light.ambient === undefined ? 0.16 : this.light.ambient, rimK = this.light.rim === undefined ? 0.4 : this.light.rim;
    const diff = Math.max(0, dot(n, L)), ndv = Math.abs(dot(n, VIEW)), rim = Math.pow(1 - ndv, 2.2);
    return clamp01(amb + diff * (1 - amb) * 0.78 + rim * rimK);
  }

  /**
   * One lit triangle. `outward` (local space, optional) is a point inside the solid: the triangle is wound so its
   * normal points away from it (CCW seen from outside -> back-face culling safe). Without it the triangle is wound
   * toward the viewer. Degenerate triangles are skipped. Throws when over budget.
   */
  tri3(a: P3, b: P3, c: P3, inside?: P3, temp?: number): void {
    let A = this.xf(a), B = this.xf(b), C = this.xf(c);
    let n = cross(sub(B, A), sub(C, A));
    const l = len(n);
    if (l < 1e-9) return;
    n = mulS(n, 1 / l);
    const ref = inside ? this.xf(inside) : null;
    const flip = ref ? dot(n, sub(centroid([A, B, C]), ref)) < 0 : dot(n, VIEW) < 0;
    if (flip) { const t = B; B = C; C = t; n = mulS(n, -1); }
    if (this.triangles + 1 > this.maxTris) throw new Error("Sculpt3D triangle budget exceeded: " + this.maxTris);
    if (this.vertexCount + 3 > 65000) throw new Error("Sculpt3D mesh too large for UInt16 indices");
    const cen = centroid([A, B, C]);
    const tv = clamp01(temp !== undefined ? temp : this.tempAt ? this.tempAt(cen) : this.temp);
    const u = 0.03 + 0.94 * this.shade(n), v = 0.03 + 0.94 * tv;
    const i0 = this.v(A[0], A[1], A[2], u, v), i1 = this.v(B[0], B[1], B[2], u, v), i2 = this.v(C[0], C[1], C[2], u, v);
    for (let k = 0; k < 3; k++) this.normals.push(n[0], n[1], n[2]);
    this.tri(i0, i1, i2);
  }
  /** Quad p0..p3 around the rim as two triangles. */
  quad3(p0: P3, p1: P3, p2: P3, p3: P3, inside?: P3, temp?: number): void {
    this.tri3(p0, p1, p2, inside, temp); this.tri3(p0, p2, p3, inside, temp);
  }
}

/** Commit to a MeshBuilder. Default layout position + texture0 (stride 5). `normals:true` -> position, normal, texture0 (stride 8). */
export function commitMesh3D(acc: MeshAcc3D, opts?: { normals?: boolean }): MeshBuilder {
  if (!opts || !opts.normals) return commitMesh(acc);
  if (acc.vertexCount > 65000) throw new Error("mesh too large for UInt16 indices: " + acc.vertexCount);
  const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "normal", components: 3 }, { name: "texture0", components: 2 }]);
  b.topology = MeshTopology.Triangles;
  b.indexType = MeshIndexType.UInt16;
  const out: number[] = [];
  for (let i = 0; i < acc.vertexCount; i++) out.push(acc.data[i * 5], acc.data[i * 5 + 1], acc.data[i * 5 + 2], acc.normals[i * 3], acc.normals[i * 3 + 1], acc.normals[i * 3 + 2], acc.data[i * 5 + 3], acc.data[i * 5 + 4]);
  b.appendVerticesInterleaved(out);
  b.appendIndices(acc.indices);
  b.updateMesh();
  return b;
}

// ------------------------------------------------------------------ shade LUT texture
function b8(x: number): number { return Math.max(0, Math.min(255, Math.round(x * 255))); }
const lutCache: { [k: string]: Texture } = {};

/** Colour of a style for faceShade s (0..1) and temperature t (0 frost .. 1 flame). Output is additive-optics safe. */
export function styleColor(style: Style, s: number, t: number): P3 {
  const tint: P3 = [lerp(COLD.r, HOT.r, t), lerp(COLD.g, HOT.g, t), lerp(COLD.b, HOT.b, t)];
  const W: P3 = [1, 1, 1], spec = (a: number, k: number) => Math.pow(clamp01((s - a) / (1 - a)), k);
  switch (style) {
    case "crystal": return mix3(mulS(tint, 0.1 + 0.9 * Math.pow(s, 1.25)), W, spec(0.72, 2) * 0.85);
    case "marble": return mix3(mulS(mix3([0.95, 0.93, 0.88], tint, 0.16), 0.08 + 0.92 * s), W, spec(0.85, 2) * 0.3);
    case "brass": return mix3(mulS(mix3([1.0, 0.72, 0.28], tint, 0.18), 0.06 + 0.94 * Math.pow(s, 1.4)), [1, 0.95, 0.75], spec(0.78, 3) * 0.9);
    case "obsidian": return mix3(mulS(tint, 0.015 + 0.14 * s), mix3(W, tint, 0.3), spec(0.8, 3) * 0.95);
    case "paper": return mulS(mix3([1.0, 0.95, 0.85], tint, 0.25), 0.2 + 0.8 * s);
    default: /* plasma */ return mix3(mulS(tint, 0.3 + 0.9 * s), W, spec(0.7, 3) * 0.8);
  }
}
/** 64 x 32 LUT: u = faceShade, v = temperature (v up). Cached per style. alpha 255, dark = transparent under Add blend. */
export function shadeLUT(style: Style): Texture {
  if (lutCache[style]) return lutCache[style];
  const w = 64, h = 32, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = styleColor(style, (i + 0.5) / w, 1 - (j + 0.5) / h), o = (j * w + i) * 4; // row 0 = top = v 1
    data[o] = b8(c[0]); data[o + 1] = b8(c[1]); data[o + 2] = b8(c[2]); data[o + 3] = 255;
  }
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  lutCache[style] = t;
  return t;
}

/** Spawn a 3D mesh. Default Add blend (dark = transparent), depthTest + depthWrite on so solids occlude themselves. */
export function spawn3D(ctx: FF3DContext, parent: SceneObject, name: string, acc: MeshAcc3D, style: Style,
  opts?: { blend?: "add" | "normal"; order?: number; tint?: number; cull?: boolean; depthWrite?: boolean; texture?: Texture }): Spawned {
  const o = opts || {};
  const object = global.scene.createSceneObject(name);
  object.setParent(parent);
  object.layer = parent.layer;
  const material = ctx.material.clone(), pass = material.mainPass;
  pass.baseTex = o.texture || shadeLUT(style);
  const k = o.tint === undefined ? 1 : o.tint;
  pass.baseColor = new vec4(k, k, k, 1);
  pass.blendMode = o.blend === "normal" ? BlendMode.Normal : BlendMode.Add;
  pass.depthWrite = o.depthWrite === undefined ? true : o.depthWrite;
  pass.depthTest = true;
  pass.twoSided = !o.cull;
  const builder = commitMesh(acc);
  const visual = object.createComponent("Component.RenderMeshVisual");
  visual.mainMaterial = material;
  visual.mesh = builder.getMesh();
  visual.setRenderOrder(o.order === undefined ? 10 : o.order);
  return { object, material, visual, builder, triangles: acc.triangles };
}
export { setPos };

// ------------------------------------------------------------------ generic surface grid
/** grid[i][j]: i along the sweep, j around the ring. centers[i] = inside point for that ring (outward winding hint). */
function gridSurface(acc: MeshAcc3D, grid: P3[][], centers: (P3 | undefined)[], wrapRing: boolean, wrapSweep: boolean): void {
  const R = grid.length;
  for (let i = 0; i < (wrapSweep ? R : R - 1); i++) {
    const a = grid[i], b = grid[(i + 1) % R], n = a.length;
    const ca = centers[i], cb = centers[(i + 1) % R], ins = ca && cb ? mulS(add(ca, cb), 0.5) : ca || cb;
    for (let j = 0; j < (wrapRing ? n : n - 1); j++) {
      const k = (j + 1) % n;
      acc.quad3(a[j], a[k], b[k], b[j], ins);
    }
  }
}
function capFan(acc: MeshAcc3D, ring: P3[], center: P3, tip?: P3): void {
  const c = tip || centroid(ring);
  for (let j = 0; j < ring.length; j++) acc.tri3(c, ring[j], ring[(j + 1) % ring.length], center);
}

// ------------------------------------------------------------------ lathe / loft / tube / torus
export type EllipseRing = { z: number; rx: number; ry?: number; cx?: number; cy?: number };
/** Revolve elliptical rings around +Z. `mod(angle, ringIndex)` scales a ring's radius (pleats, scallops). */
export function revolveRings(acc: MeshAcc3D, rings: EllipseRing[], segments: number, mod?: (a: number, i: number) => number, phase: number = 0, capEnds: boolean = false): void {
  const grid: P3[][] = [], centers: P3[] = [];
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i], row: P3[] = [];
    for (let s = 0; s < segments; s++) {
      const a = phase + s / segments * Math.PI * 2, m = mod ? mod(a, i) : 1;
      row.push([(r.cx || 0) + Math.cos(a) * r.rx * m, (r.cy || 0) + Math.sin(a) * (r.ry === undefined ? r.rx : r.ry) * m, r.z]);
    }
    grid.push(row); centers.push([r.cx || 0, r.cy || 0, r.z]);
  }
  gridSurface(acc, grid, centers, true, false);
  if (capEnds && rings.length > 1) {
    const f = rings[0], l = rings[rings.length - 1];
    if (f.rx > 1e-6) capFan(acc, grid[0], [f.cx || 0, f.cy || 0, (f.z + l.z) / 2]);
    if (l.rx > 1e-6) capFan(acc, grid[grid.length - 1], [l.cx || 0, l.cy || 0, (f.z + l.z) / 2]);
  }
}
/** Revolved form: profile = [radius, height] pairs bottom->top (height along +Z). 2 tris per segment per band. */
export function addLathe(acc: MeshAcc3D, profile: P2[], segments: number, transform?: Xform, shadeDir?: P3 | Light3D): void {
  acc.with(transform || null, () => revolveRings(acc, profile.map(p => ({ z: p[1], rx: p[0] })), Math.max(3, segments | 0)), shadeDir);
}
/** Loft through cross-section rings (all rings the same point count). closed = each ring is a loop (tube-like, with end caps). */
export function addLoft(acc: MeshAcc3D, rings: P3[][], closed: boolean, shadeDir?: P3 | Light3D, transform?: Xform): void {
  acc.with(transform || null, () => {
    const centers = rings.map(r => centroid(r));
    gridSurface(acc, rings, centers, closed, false);
    if (closed && rings.length > 1) { capFan(acc, rings[0], centers[0]); capFan(acc, rings[rings.length - 1], centers[centers.length - 1]); }
  }, shadeDir);
}
/** Parallel-transport circular rings along a polyline. radii: number or per-point array. */
export function tubeRings(points: P3[], radii: number | number[], radialSegs: number): P3[][] {
  const n = points.length, rings: P3[][] = [];
  const tan = (i: number): P3 => norm(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]));
  let t0 = tan(0), nrm: P3 = Math.abs(t0[2]) < 0.9 ? norm(cross(t0, [0, 0, 1])) : norm(cross(t0, [1, 0, 0]));
  for (let i = 0; i < n; i++) {
    const t = tan(i);
    nrm = sub(nrm, mulS(t, dot(nrm, t))); nrm = norm(nrm);
    const bn = cross(t, nrm), r = typeof radii === "number" ? radii : radii[Math.min(radii.length - 1, i)], row: P3[] = [];
    for (let s = 0; s < radialSegs; s++) {
      const a = s / radialSegs * Math.PI * 2;
      row.push(add(points[i], add(mulS(nrm, Math.cos(a) * r), mulS(bn, Math.sin(a) * r))));
    }
    rings.push(row);
  }
  return rings;
}
/** Swept tube along a 3D curve. closed = the curve loops back (helical chains, orbital tracks); open tubes get end caps. */
export function addTube(acc: MeshAcc3D, points: P3[], radii: number | number[], radialSegs: number, closed: boolean = false, shadeDir?: P3 | Light3D, transform?: Xform): void {
  acc.with(transform || null, () => {
    const rings = tubeRings(points, radii, Math.max(3, radialSegs | 0));
    gridSurface(acc, rings, points, true, closed);
    if (!closed && rings.length > 1) { capFan(acc, rings[0], points[0]); capFan(acc, rings[rings.length - 1], points[points.length - 1]); }
  }, shadeDir);
}
/** True 3D torus in the XY plane (axis +Z), centred at origin; rotate/move with transform. majorSegs*minorSegs*2 tris. */
export function addTorusRing(acc: MeshAcc3D, radius: number, tubeRadius: number, majorSegs: number, minorSegs: number, transform?: Xform, shadeDir?: P3 | Light3D): void {
  acc.with(transform || null, () => {
    const M = Math.max(3, majorSegs | 0), m = Math.max(3, minorSegs | 0), grid: P3[][] = [], centers: P3[] = [];
    for (let i = 0; i < M; i++) {
      const a = i / M * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), row: P3[] = [];
      for (let j = 0; j < m; j++) {
        const b = j / m * Math.PI * 2 + Math.PI / m, rr = radius + Math.cos(b) * tubeRadius;
        row.push([ca * rr, sa * rr, Math.sin(b) * tubeRadius]);
      }
      grid.push(row); centers.push([ca * radius, sa * radius, 0]);
    }
    gridSurface(acc, grid, centers, true, true);
  }, shadeDir);
}

// ------------------------------------------------------------------ crystals, columns
function basisFor(axis: P3): { u: P3; v: P3 } {
  const a = norm(axis), h: P3 = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = norm(cross(a, h)), v = cross(a, u);
  return { u, v };
}
/** Sharp glacier spire: base ring -> shoulder ring (twisted) -> tip. 3 * sides tris. */
export function addFacetedCrystal(acc: MeshAcc3D, baseCenter: P3, tipPoint: P3, radius: number, sides: number = 6, shadeDir?: P3 | Light3D): void {
  acc.with(null, () => {
    const axis = sub(tipPoint, baseCenter), { u, v } = basisFor(axis), S = Math.max(3, sides | 0);
    const ring = (f: number, r: number, tw: number): P3[] => {
      const c = add(baseCenter, mulS(axis, f)), row: P3[] = [];
      for (let s = 0; s < S; s++) { const a = s / S * Math.PI * 2 + tw; row.push(add(c, add(mulS(u, Math.cos(a) * r), mulS(v, Math.sin(a) * r)))); }
      return row;
    };
    const g0 = ring(0, radius, 0), g1 = ring(0.7, radius * 0.92, Math.PI / S * 0.6);
    gridSurface(acc, [g0, g1], [baseCenter, add(baseCenter, mulS(axis, 0.7))], true, false);
    const c1 = add(baseCenter, mulS(axis, 0.7));
    for (let s = 0; s < S; s++) acc.tri3(g1[s], g1[(s + 1) % S], tipPoint, c1);
  }, shadeDir);
}
/** Basalt column: hexagonal prism with a slanted cap. tilt = radians about X (or [rotX, rotY]). 18 tris. */
export function addHexColumn(acc: MeshAcc3D, baseCenter: P3, height: number, radius: number, tilt: number | P2 = 0, shadeDir?: P3 | Light3D): void {
  const tx = typeof tilt === "number" ? tilt : tilt[0], ty = typeof tilt === "number" ? 0 : tilt[1];
  acc.with({ pos: baseCenter, rotX: tx, rotY: ty }, () => {
    const bot: P3[] = [], top: P3[] = [];
    for (let s = 0; s < 6; s++) {
      const a = s / 6 * Math.PI * 2 + Math.PI / 6, x = Math.cos(a) * radius, y = Math.sin(a) * radius;
      bot.push([x, y, 0]); top.push([x, y, height + (x * 0.18 + y * 0.12)]); // slanted cap like fractured basalt
    }
    const c: P3 = [0, 0, height / 2];
    gridSurface(acc, [bot, top], [[0, 0, 0], [0, 0, height]], true, false);
    capFan(acc, top, c);
  }, shadeDir);
}

// ------------------------------------------------------------------ origami
/** Folded quad p0..p3: ridge point lifted by foldOffset along the face normal -> 4 crisp triangles. */
export function addOrigamiFacet(acc: MeshAcc3D, p0: P3, p1: P3, p2: P3, p3: P3, foldOffset: number = 0.3, shadeDir?: P3 | Light3D): void {
  acc.with(null, () => {
    const n = norm(cross(sub(p1, p0), sub(p3, p0))), m = add(centroid([p0, p1, p2, p3]), mulS(n, foldOffset));
    acc.tri3(p0, p1, m); acc.tri3(p1, p2, m); acc.tri3(p2, p3, m); acc.tri3(p3, p0, m);
  }, shadeDir);
}
/** Articulated polygonal wing: root -> root+span (vector). `folds` panels (4 tris each) alternating up/down creases. */
export function addOrigamiWing(acc: MeshAcc3D, root: P3, span: P3, chord: number, folds: number = 4, shadeDir?: P3 | Light3D): void {
  const F = Math.max(1, folds | 0), sd = norm(span);
  let cd = cross(sd, [0, 0, 1]); if (len(cd) < 1e-4) cd = [0, -1, 0]; cd = norm(cd);
  if (cd[1] > 0) cd = mulS(cd, -1);
  const up = norm(cross(cd, sd));
  const lead = (i: number): P3 => { const t = i / F; return add(add(root, mulS(span, t)), mulS(up, Math.sin(t * Math.PI) * chord * 0.25)); };
  const trail = (i: number): P3 => { const t = i / F, k = (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15 + 0.1) * Math.PI * 0.5)) * (1 - 0.6 * t) * (i % 2 ? 0.8 : 1);
    return add(add(add(root, mulS(span, t * 0.92)), mulS(cd, chord * k)), mulS(up, -0.15 * chord * t)); };
  for (let i = 0; i < F; i++) addOrigamiFacet(acc, lead(i), lead(i + 1), trail(i + 1), trail(i), (i % 2 ? -1 : 1) * chord * 0.08, shadeDir);
}

// ------------------------------------------------------------------ sculpted woman
export type ArmPose = { elevation: number; azimuth: number; elbow: number }; // degrees; elevation 0 = hanging, 90 = sideways, 180 = straight up
export type WomanPose = "bound" | "kneeling" | "reaching" | "triumphant" | "floating";
export type WomanOpts = {
  base?: P3;                 // feet / hem centre on the page (default origin)
  height?: number;           // total figure height in cm (default 10)
  yaw?: number;              // radians about +Z; 0 faces the viewer (-Y)
  pose?: WomanPose;
  arms?: { left?: Partial<ArmPose>; right?: Partial<ArmPose> };   // explicit joint angles override the preset
  hair?: "long" | "crown" | "updo";
  flare?: number;            // skirt hem radius multiplier (default 1)
  pleats?: number;           // pleat count (default 6), 0 = smooth
  lean?: number;             // degrees, + = forward
  headTilt?: number;         // degrees about the viewer axis
  lift?: number;             // extra cm of float (cm, absolute)
  light?: P3 | Light3D;
};
type PoseDef = { drop: number; lean: number; head: number; hem: number; left: ArmPose; right: ArmPose };
const POSES: { [k: string]: PoseDef } = {
  bound:      { drop: 0,    lean: 6,   head: 14,  hem: 0.9,  left: { elevation: 24, azimuth: 70, elbow: 55 },  right: { elevation: 24, azimuth: 70, elbow: 55 } },
  kneeling:   { drop: 0.2,  lean: 16,  head: 22,  hem: 1.25, left: { elevation: 28, azimuth: 55, elbow: 75 },  right: { elevation: 28, azimuth: 55, elbow: 75 } },
  reaching:   { drop: 0,    lean: -4,  head: -12, hem: 1.0,  left: { elevation: 135, azimuth: 28, elbow: 14 }, right: { elevation: 150, azimuth: 18, elbow: 10 } },
  triumphant: { drop: 0,    lean: -9,  head: -16, hem: 1.1,  left: { elevation: 152, azimuth: 0, elbow: 8 },   right: { elevation: 152, azimuth: 0, elbow: 8 } },
  floating:   { drop: -0.1, lean: 3,   head: 6,   hem: 0.8,  left: { elevation: 68, azimuth: 22, elbow: 30 },  right: { elevation: 82, azimuth: 14, elbow: 24 } },
};
/** Full-3D sculpted woman (~220-360 tris): faceted head + hair, neck, bodice, pleated gown, two 2-bone arms. */
export function addSculptedWoman3D(acc: MeshAcc3D, opts?: WomanOpts): void {
  const o = opts || {}, P = POSES[o.pose || "bound"] || POSES.bound;
  const H = o.height === undefined ? 10 : o.height, flare = (o.flare === undefined ? 1 : o.flare) * P.hem, pleatN = o.pleats === undefined ? 6 : o.pleats;
  const lift = (o.lift || 0) / H, drop = P.drop;
  const leanR = rad(o.lean === undefined ? P.lean : o.lean);
  const wz = 0.4 - drop + lift;                         // waist height (unit figure)
  const L = (a: Partial<ArmPose> | undefined, d: ArmPose): ArmPose => ({ elevation: a && a.elevation !== undefined ? a.elevation : d.elevation, azimuth: a && a.azimuth !== undefined ? a.azimuth : d.azimuth, elbow: a && a.elbow !== undefined ? a.elbow : d.elbow });
  const armL = L(o.arms && o.arms.left, P.left), armR = L(o.arms && o.arms.right, P.right);
  acc.with({ pos: o.base || [0, 0, 0], rotZ: o.yaw || 0, scale: H }, () => {
    // ---- gown: pleated flared skirt, 4 rings x 12 segs (waist -> hem), hem wavy
    const hemR = 0.2 * flare, bot = Math.max(0, lift + (drop > 0.1 ? 0 : 0));
    const skirt: EllipseRing[] = [
      { z: bot, rx: hemR, ry: hemR * 0.92 }, { z: bot + (wz - bot) * 0.35, rx: hemR * 0.62, ry: hemR * 0.58 },
      { z: bot + (wz - bot) * 0.75, rx: 0.095, ry: 0.082 }, { z: wz, rx: 0.062, ry: 0.05 },
    ];
    revolveRings(acc, skirt, 12, (a, i) => (1 + (pleatN > 0 ? Math.cos(a * pleatN) * 0.1 * (i === 0 ? 1.3 : i === 1 ? 1 : 0.4) : 0)) * (i === 0 ? 1 + Math.sin(a * 3 + 1) * 0.06 : 1));
    // ---- upper body, pivoted at the waist by lean
    const pv: P3 = [0, 0, wz];
    acc.with({ pos: pv, rotX: leanR }, () => {
      const up = (z: number): number => z - wz;           // local height above the waist
      const torso: EllipseRing[] = [
        { z: up(wz), rx: 0.062, ry: 0.05 }, { z: up(wz + 0.19), rx: 0.075, ry: 0.052, cy: -0.004 },
        { z: up(wz + 0.28), rx: 0.095, ry: 0.052 }, { z: up(wz + 0.31), rx: 0.04, ry: 0.036 },
      ];
      revolveRings(acc, torso, 10, undefined, Math.PI / 10);
      const neckZ = up(wz + 0.31), headZ = neckZ + 0.145;
      revolveRings(acc, [{ z: neckZ, rx: 0.03 }, { z: neckZ + 0.075, rx: 0.025 }], 6);
      // ---- head (faceted, tilted), faces -Y
      acc.with({ pos: [0, 0, headZ], rotY: rad(o.headTilt || 0), rotX: rad(P.head) * 0.5 }, () => {
        revolveRings(acc, [
          { z: -0.082, rx: 0.016, ry: 0.016, cy: -0.012 }, { z: -0.055, rx: 0.036, ry: 0.038 }, { z: -0.015, rx: 0.052, ry: 0.058 },
          { z: 0.035, rx: 0.054, ry: 0.06 }, { z: 0.075, rx: 0.036, ry: 0.04 }, { z: 0.092, rx: 0.0, ry: 0.0 },
        ], 8, undefined, Math.PI / 8);
        // nose + brow wedge (2 + 2 tris)
        acc.tri3([0, -0.06, 0.0], [-0.012, -0.05, -0.022], [0.012, -0.05, -0.022], [0, 0, 0]);
        acc.tri3([0, -0.068, -0.006], [0.012, -0.052, -0.02], [-0.012, -0.052, -0.02], [0, 0, 0]);
        acc.tri3([-0.04, -0.052, 0.03], [0.04, -0.052, 0.03], [0, -0.062, 0.018], [0, 0, 0.02]);
        // ---- hair
        const hair = o.hair || (o.pose === "floating" || o.pose === "reaching" ? "long" : o.pose === "kneeling" ? "updo" : "crown");
        if (hair === "crown") {
          for (let s = 0; s < 8; s++) { const a = s / 8 * Math.PI * 2, b = (s + 1) / 8 * Math.PI * 2, r = 0.058, tip: P3 = [Math.cos((a + b) / 2) * r * 0.9, Math.sin((a + b) / 2) * r * 0.9, 0.17 + (s % 2) * 0.04];
            acc.tri3([Math.cos(a) * r, Math.sin(a) * r, 0.062], [Math.cos(b) * r, Math.sin(b) * r, 0.062], tip, [0, 0, 0.06]); }
          revolveRings(acc, [{ z: 0.045, rx: 0.062, ry: 0.066, cy: 0.004 }, { z: 0.085, rx: 0.044, ry: 0.048, cy: 0.004 }, { z: 0.1, rx: 0.0 }], 8, undefined, Math.PI / 8);
        } else if (hair === "updo") {
          revolveRings(acc, [{ z: 0.03, rx: 0.062, ry: 0.066, cy: 0.004 }, { z: 0.085, rx: 0.046, ry: 0.05, cy: 0.004 }, { z: 0.105, rx: 0.0, cy: 0.004 }], 8, undefined, Math.PI / 8);
          revolveRings(acc, [{ z: 0.07, rx: 0.0, cy: 0.07 }, { z: 0.095, rx: 0.03, cy: 0.07 }, { z: 0.125, rx: 0.026, cy: 0.07 }, { z: 0.14, rx: 0.0, cy: 0.07 }], 6);
        } else { // long: skull cap + a sweeping back sheet
          revolveRings(acc, [{ z: 0.0, rx: 0.062, ry: 0.066, cy: 0.004 }, { z: 0.06, rx: 0.056, ry: 0.058, cy: 0.004 }, { z: 0.098, rx: 0.0, cy: 0.004 }], 8, undefined, Math.PI / 8);
          const rings: P3[][] = [];
          for (let i = 0; i < 4; i++) { const t = i / 3, z = 0.03 - t * 0.5, sway = Math.sin(t * 3) * 0.05, w = 0.06 + 0.05 * t, row: P3[] = [];
            for (let j = 0; j < 5; j++) { const a = Math.PI * (0.15 + 0.7 * j / 4), r = 0.068 + 0.05 * t; row.push([Math.cos(a) * w * 1.2 * (j % 2 ? 0.9 : 1) + sway, 0.05 + Math.sin(a) * r * 0.9 + t * 0.07, z]); }
            rings.push(row); }
          gridSurface(acc, rings, rings.map(() => [0, -0.05, 0] as P3), false, false);
        }
      });
      // ---- arms (two bones each: 5-sided tapered tubes) from the shoulders
      const arm = (side: number, a: ArmPose): void => {
        const sh: P3 = [side * 0.098, 0, up(wz + 0.275)], el = rad(a.elevation), az = rad(a.azimuth);
        const dir = norm([side * Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), -Math.cos(el)]);
        const fwd: P3 = [0, -1, 0], bend = norm(sub(fwd, mulS(dir, dot(fwd, dir))));
        const eb = rad(a.elbow), fdir = norm(add(mulS(dir, Math.cos(eb)), mulS(bend, Math.sin(eb))));
        const elbow = add(sh, mulS(dir, 0.15)), wrist = add(elbow, mulS(fdir, 0.14)), hand = add(wrist, mulS(fdir, 0.045));
        addTube(acc, [sh, elbow, add(elbow, mulS(fdir, 0.07)), wrist, hand], [0.026, 0.02, 0.017, 0.012, 0.004], 4);
      };
      arm(-1, armL); arm(1, armR);
    });
  }, o.light);
}

// ------------------------------------------------------------------ book base
export type BookLayoutLike = { pageWidth?: number; pageHeight?: number };
/**
 * Optional subtle 3D book base, 100% geometry. style "wire" (default): thin luminous beams tracing the two page blocks,
 * the spine and the page-edge stack. style "plinth": dark-glass slab (box) under the figures. Keep tint low (<= 0.35).
 */
export function addBookBase3D(acc: MeshAcc3D, layout?: BookLayoutLike, style: "wire" | "plinth" = "wire", z: number = 0.06): void {
  const pw = layout && layout.pageWidth ? layout.pageWidth : 12, ph = layout && layout.pageHeight ? layout.pageHeight : 16;
  acc.with(null, () => {
    if (style === "plinth") {
      const x0 = -pw, x1 = pw, y0 = -ph / 2, y1 = ph / 2, zb = z - 0.5, zt = z;
      const c = (x: number, y: number, zz: number): P3 => [x, y, zz], mid: P3 = [0, 0, (zb + zt) / 2];
      acc.quad3(c(x0, y0, zt), c(x1, y0, zt), c(x1, y1, zt), c(x0, y1, zt), mid);
      acc.quad3(c(x0, y0, zb), c(x0, y0, zt), c(x0, y1, zt), c(x0, y1, zb), mid); acc.quad3(c(x1, y0, zt), c(x1, y0, zb), c(x1, y1, zb), c(x1, y1, zt), mid);
      acc.quad3(c(x0, y0, zb), c(x1, y0, zb), c(x1, y0, zt), c(x0, y0, zt), mid); acc.quad3(c(x1, y1, zb), c(x0, y1, zb), c(x0, y1, zt), c(x1, y1, zt), mid);
      return;
    }
    const beam = (a: P3, b: P3): void => addTube(acc, [a, b], 0.035, 4);
    for (const s of [-1, 1]) {
      const xo = s * pw, xi = 0, zo = z + 0.25;
      beam([xi, -ph / 2, z], [xo, -ph / 2, zo]); beam([xo, -ph / 2, zo], [xo, ph / 2, zo]); beam([xo, ph / 2, zo], [xi, ph / 2, z]);
      for (let k = 1; k <= 3; k++) { const f = k / 4; beam([s * pw * f, -ph / 2, z + 0.25 * f], [s * pw * f, ph / 2, z + 0.25 * f]); }
    }
    beam([0, -ph / 2, z], [0, ph / 2, z]);
  }, undefined, 0.15);
}
export { clamp01, lerp };
