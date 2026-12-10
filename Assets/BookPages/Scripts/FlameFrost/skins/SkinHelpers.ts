// Lens-safe procedural helpers for Flame & Frost skins. Only vec3/vec4, MeshBuilder, ProceduralTextureProvider,
// RenderMeshVisual and SceneObject are used. Vertex stride is always 5 (x, y, z, u, v) like the baseline modules.
import type { FF3DContext } from "../FF3DTypes";

// ------------------------------------------------------------------ Joy atlas (FlameFrostAtlas.png, 2048 x 2048)

export const ATLAS_SIZE = 2048;
/** Pixel boxes (x0, y0 top-left, x1, y1 exclusive; y down) measured from the real PNG by alpha > 8 connected components. */
export type PxRect = { x0: number; y0: number; x1: number; y1: number };
export const ATLAS_RECTS: { [k: string]: PxRect } = {
  base:        { x0: 2,    y0: 2,   x1: 902,  y1: 602 },  // painted open spread 900 x 600 (what Women3D samples)
  frostPanel:  { x0: 906,  y0: 9,   x1: 1332, y1: 565 },  // blue gradient + frost ferns (bottom-left of that rect)
  flameDrips:  { x0: 1344, y0: 8,   x1: 1638, y1: 217 },  // orange flame tongues hanging from the top
  iceIntact:   { x0: 1652, y0: 11,  x1: 1757, y1: 103 },  // intact faceted ice casing
  arrow:       { x0: 1777, y0: 40,  x1: 1812, y1: 58 },
  iceCracked:  { x0: 1821, y0: 10,  x1: 1926, y1: 103 },  // cracked ice casing
  sunToken:    { x0: 1941, y0: 7,   x1: 2035, y1: 93 },   // round gold token with ice glyph
  valveWheel:  { x0: 15,   y0: 609, x1: 77,   y1: 680 },
  blueBand:    { x0: 105,  y0: 613, x1: 183,  y1: 650 },
  goldBand:    { x0: 206,  y0: 613, x1: 284,  y1: 650 },
  goldBar:     { x0: 296,  y0: 609, x1: 564,  y1: 617 },
};

export type UVRect = { u0: number; v0: number; u1: number; v1: number }; // v up: v0 = bottom, v1 = top
export function atlasUV(r: PxRect, insetPx: number = 0): UVRect {
  return {
    u0: (r.x0 + insetPx) / ATLAS_SIZE, u1: (r.x1 - insetPx) / ATLAS_SIZE,
    v0: 1 - (r.y1 - insetPx) / ATLAS_SIZE, v1: 1 - (r.y0 + insetPx) / ATLAS_SIZE,
  };
}
/** u/v of a point inside a rect (fx, fy in 0..1, fy down like the picture). */
export function rectPoint(r: UVRect, fx: number, fy: number): [number, number] {
  return [r.u0 + (r.u1 - r.u0) * fx, r.v1 - (r.v1 - r.v0) * fy];
}

// ------------------------------------------------------------------ colours (optical see-through: black = transparent)

export function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
/** Additive tint: scale rgb by intensity; alpha stays 1 (Add blend ignores dark pixels). */
export function additive(r: number, g: number, b: number, intensity: number = 1): vec4 {
  return new vec4(r * intensity, g * intensity, b * intensity, 1);
}
export const COLD = { r: 0.55, g: 0.82, b: 1.0 };
export const HOT = { r: 1.0, g: 0.52, b: 0.16 };
export const PALE = { r: 1.0, g: 0.93, b: 0.8 };

// ------------------------------------------------------------------ geometry accumulator

export type P3 = [number, number, number];
export type P2 = [number, number];

export class MeshAcc {
  readonly data: number[] = [];
  readonly indices: number[] = [];
  get vertexCount(): number { return this.data.length / 5; }
  get triangles(): number { return this.indices.length / 3; }

  v(x: number, y: number, z: number, u: number, vv: number): number {
    this.data.push(x, y, z, u, vv);
    return this.data.length / 5 - 1;
  }
  tri(a: number, b: number, c: number): void { this.indices.push(a, b, c); }

  /** Flat quad p0..p3 in order around the rim; uv corners map to the given rect (p0 TL, p1 TR, p2 BR, p3 BL of the picture). */
  quad(p0: P3, p1: P3, p2: P3, p3: P3, r: UVRect): void {
    const a = this.v(p0[0], p0[1], p0[2], r.u0, r.v1), b = this.v(p1[0], p1[1], p1[2], r.u1, r.v1);
    const c = this.v(p2[0], p2[1], p2[2], r.u1, r.v0), d = this.v(p3[0], p3[1], p3[2], r.u0, r.v0);
    this.tri(a, d, c); this.tri(a, c, b);
  }
  /** Axis-aligned plane centred at (cx, cy, z), w x h, facing +Z. */
  plane(cx: number, cy: number, z: number, w: number, h: number, r: UVRect): void {
    this.quad([cx - w / 2, cy + h / 2, z], [cx + w / 2, cy + h / 2, z], [cx + w / 2, cy - h / 2, z], [cx - w / 2, cy - h / 2, z], r);
  }
  /**
   * Alpha-feathered cutout: polygon (clockwise or ccw, local xy) textured from `r` by projecting the polygon bbox.
   * UVs are inset so the dark painted outline of the sprite is cropped away (no jagged dark edges). Returns the polygon
   * so a feather ring can be added with featherRing().
   */
  cutout(poly: P2[], z: number, r: UVRect): void {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, cx = 0, cy = 0;
    for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); cx += p[0]; cy += p[1]; }
    cx /= poly.length; cy /= poly.length;
    const uvOf = (x: number, y: number): P2 => rectPoint(r, (x - x0) / (x1 - x0 || 1), 1 - (y - y0) / (y1 - y0 || 1));
    const c = uvOf(cx, cy), ci = this.v(cx, cy, z, c[0], c[1]);
    const ids = poly.map(p => { const t = uvOf(p[0], p[1]); return this.v(p[0], p[1], z, t[0], t[1]); });
    for (let i = 0; i < ids.length; i++) this.tri(ci, ids[i], ids[(i + 1) % ids.length]);
  }
  /**
   * Feather ring around a polygon: u=0 at the polygon edge, u=1 at `width` outside. Use with rimTexture() so the
   * edge fades smoothly to transparent instead of a hard (grey/dark) cut. 2 tris per polygon edge.
   */
  featherRing(poly: P2[], z: number, width: number): void {
    let cx = 0, cy = 0;
    for (const p of poly) { cx += p[0]; cy += p[1]; }
    cx /= poly.length; cy /= poly.length;
    const inner: number[] = [], outer: number[] = [];
    for (const p of poly) {
      let dx = p[0] - cx, dy = p[1] - cy; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      inner.push(this.v(p[0], p[1], z, 0.02, 0.5));
      outer.push(this.v(p[0] + dx * width, p[1] + dy * width, z, 0.98, 0.5));
    }
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      this.tri(inner[i], outer[i], outer[j]); this.tri(inner[i], outer[j], inner[j]);
    }
  }
  /** Convex polygon fan with a single uv point (solid-colour fills sample one texel). */
  fill(poly: P2[], z: number, u: number, vv: number): void {
    const ids = poly.map(p => this.v(p[0], p[1], z, u, vv));
    for (let i = 1; i + 1 < ids.length; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }
  /** Faceted prism: n-gon base ring radius rx/ry at z0 tapering to `topScale` at z1; flat-shaded side faces + top cap. */
  prism(cx: number, cy: number, z0: number, z1: number, rx: number, ry: number, sides: number, topScale: number, r: UVRect, rot: number = 0): void {
    const ring = (s: number, z: number, k: number): P3 => {
      const a = rot + (s / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k, z];
    };
    const topC = this.v(cx, cy, z1, (r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2);
    for (let s = 0; s < sides; s++) {
      const a = ring(s, z0, 1), b = ring(s + 1, z0, 1), c = ring(s + 1, z1, topScale), d = ring(s, z1, topScale);
      this.quad(d, c, b, a, r);
      const t0 = this.v(d[0], d[1], d[2], r.u0, r.v1), t1 = this.v(c[0], c[1], c[2], r.u1, r.v1);
      this.tri(topC, t0, t1);
    }
  }
  /** Bipyramid gem, 2 * sides triangles. */
  gem(cx: number, cy: number, cz: number, rx: number, ry: number, half: number, sides: number, r: UVRect): void {
    const top = this.v(cx, cy, cz + half, (r.u0 + r.u1) / 2, r.v1), bot = this.v(cx, cy, cz - half, (r.u0 + r.u1) / 2, r.v0);
    const rim: number[] = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      rim.push(this.v(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, cz, lerp(r.u0, r.u1, s / sides), (r.v0 + r.v1) / 2));
    }
    for (let s = 0; s < sides; s++) { const n = (s + 1) % sides; this.tri(top, rim[s], rim[n]); this.tri(bot, rim[n], rim[s]); }
  }
  /** Arch band (half ellipse, bottom open) from angle 0..PI with thickness, `segs` segments, 2 tris each. */
  arch(cx: number, cy: number, z: number, rx: number, ry: number, thick: number, segs: number, r: UVRect): void {
    const o: number[] = [], i2: number[] = [];
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI, c = Math.cos(a), sn = Math.sin(a), u = lerp(r.u0, r.u1, s / segs);
      o.push(this.v(cx + c * rx, cy + sn * ry, z, u, r.v1));
      i2.push(this.v(cx + c * (rx - thick), cy + sn * (ry - thick), z, u, r.v0));
    }
    for (let s = 0; s < segs; s++) { this.tri(o[s], i2[s], i2[s + 1]); this.tri(o[s], i2[s + 1], o[s + 1]); }
  }
  /** Ribbon following a polyline (width varies via `widthAt(t)`), facing +Z. 2 tris per segment. */
  ribbon(path: P3[], widthAt: (t: number) => number, r: UVRect): void {
    const n = path.length, left: number[] = [], right: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const w = widthAt(i / (n - 1)) / 2, u = lerp(r.u0, r.u1, i / (n - 1));
      left.push(this.v(path[i][0] - ty * w, path[i][1] + tx * w, path[i][2], u, r.v1));
      right.push(this.v(path[i][0] + ty * w, path[i][1] - tx * w, path[i][2], u, r.v0));
    }
    for (let i = 0; i + 1 < n; i++) { this.tri(left[i], right[i], right[i + 1]); this.tri(left[i], right[i + 1], left[i + 1]); }
  }
  /** Diamond particle (2 tris) in the XY plane, `size` across, rotated by `rot`. */
  particle(cx: number, cy: number, cz: number, size: number, rot: number, r: UVRect): void {
    const h = size / 2, c = Math.cos(rot), s = Math.sin(rot);
    const pt = (x: number, y: number): P3 => [cx + x * c - y * s, cy + x * s + y * c, cz];
    this.quad(pt(-h, h), pt(h, h), pt(h, -h), pt(-h, -h), r);
  }
}

// ------------------------------------------------------------------ textures

function tex(w: number, h: number, fill: (i: number, j: number, px: Uint8Array, o: number) => void): Texture {
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) fill(i, j, data, (j * w + i) * 4);
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data);
  return t;
}
function b8(x: number): number { return Math.max(0, Math.min(255, Math.round(x * 255))); }

/** Soft radial glow for Add blend: colour * falloff, black outside (= transparent on optics). */
export function glowTexture(size: number, r: number, g: number, b: number, power: number = 2): Texture {
  return tex(size, size, (i, j, px, o) => {
    const d = Math.hypot((i + .5) / size * 2 - 1, (j + .5) / size * 2 - 1), k = Math.pow(clamp01(1 - d), power);
    px[o] = b8(r * k); px[o + 1] = b8(g * k); px[o + 2] = b8(b * k); px[o + 3] = 255;
  });
}
/** Vertical streak glow (flame lick / light shaft) for Add blend. */
export function streakTexture(w: number, h: number, r: number, g: number, b: number): Texture {
  return tex(w, h, (i, j, px, o) => {
    const x = Math.abs((i + .5) / w * 2 - 1), y = (j + .5) / h, k = Math.pow(clamp01(1 - x), 2) * Math.pow(clamp01(1 - y), 1.3);
    px[o] = b8(r * k); px[o + 1] = b8(g * k); px[o + 2] = b8(b * k); px[o + 3] = 255;
  });
}
/** Solid colour texel block (u,v anywhere); alpha = a. */
export function solidTexture(r: number, g: number, b: number, a: number = 1): Texture {
  return tex(4, 4, (i, j, px, o) => { px[o] = b8(r); px[o + 1] = b8(g); px[o + 2] = b8(b); px[o + 3] = b8(a); });
}
/** Feather-ring ramp for MeshAcc.featherRing: u 0 -> alpha `a0`, u 1 -> 0, in a single colour (Normal blend). */
export function rimTexture(r: number, g: number, b: number, a0: number = 1): Texture {
  return tex(32, 4, (i, j, px, o) => {
    const k = clamp01(1 - (i + .5) / 32), s = k * k * (3 - 2 * k);
    px[o] = b8(r); px[o + 1] = b8(g); px[o + 2] = b8(b); px[o + 3] = b8(a0 * s);
  });
}
/** Faceted tone ramp: rows of 16 tones from deep to bright, sample with v = tone/16 to shade flat facets without lighting. */
export function toneRampTexture(deep: P3, bright: P3, alpha: number = 1): Texture {
  return tex(16, 16, (i, j, px, o) => {
    const k = j / 15;
    px[o] = b8(lerp(deep[0], bright[0], k)); px[o + 1] = b8(lerp(deep[1], bright[1], k)); px[o + 2] = b8(lerp(deep[2], bright[2], k)); px[o + 3] = b8(alpha);
  });
}

// ------------------------------------------------------------------ scene plumbing

export type Spawned = { object: SceneObject; material: Material; visual: RenderMeshVisual; builder: MeshBuilder; triangles: number };

export function commitMesh(acc: MeshAcc): MeshBuilder {
  if (acc.vertexCount > 65000) throw new Error("mesh too large for UInt16 indices: " + acc.vertexCount);
  const b = new MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
  b.topology = MeshTopology.Triangles;
  b.indexType = MeshIndexType.UInt16;
  b.appendVerticesInterleaved(acc.data);
  b.appendIndices(acc.indices);
  b.updateMesh();
  return b;
}

/** Creates a SceneObject + RenderMeshVisual under `parent` with a cloned material (depth test on, no depth write, two-sided). */
export function spawn(ctx: FF3DContext, parent: SceneObject, name: string, acc: MeshAcc, texture: Texture, blend: BlendMode, order: number, color?: vec4): Spawned {
  const object = global.scene.createSceneObject(name);
  object.setParent(parent);
  object.layer = parent.layer;
  const material = ctx.material.clone();
  const pass = material.mainPass;
  pass.baseTex = texture;
  pass.baseColor = color || new vec4(1, 1, 1, 1);
  pass.blendMode = blend;
  pass.depthWrite = false;
  pass.depthTest = true;
  pass.twoSided = true;
  const builder = commitMesh(acc);
  const visual = object.createComponent("Component.RenderMeshVisual");
  visual.mainMaterial = material;
  visual.mesh = builder.getMesh();
  visual.setRenderOrder(order);
  return { object, material, visual, builder, triangles: acc.triangles };
}

/** Normal-blend atlas cutout with a feathered rim: returns both spawned objects (main, rim). */
export function spawnFeatheredCutout(ctx: FF3DContext, parent: SceneObject, name: string, poly: P2[], z: number, rect: PxRect,
  insetPx: number, featherCm: number, rimRgb: P3, order: number): Spawned[] {
  const main = new MeshAcc(), ring = new MeshAcc();
  main.cutout(poly, z, atlasUV(rect, insetPx));
  ring.featherRing(poly, z - 0.002, featherCm);
  return [
    spawn(ctx, parent, name, main, ctx.atlas, BlendMode.Normal, order),
    spawn(ctx, parent, name + " feather", ring, rimTexture(rimRgb[0], rimRgb[1], rimRgb[2]), BlendMode.Normal, order - 1),
  ];
}

export function setScale(o: SceneObject, x: number, y: number, z: number): void { o.getTransform().setLocalScale(new vec3(x, y, z)); }
export function setPos(o: SceneObject, x: number, y: number, z: number): void { o.getTransform().setLocalPosition(new vec3(x, y, z)); }
