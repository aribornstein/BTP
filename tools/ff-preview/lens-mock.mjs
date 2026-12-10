// Faithful-enough Lens Studio API mock for the offline Flame & Frost preview. Tracks API calls and emitted geometry.
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export const stats = { calls: {}, errors: [] };
const hit = n => { stats.calls[n] = (stats.calls[n] || 0) + 1; };

export class vec2 { constructor(x, y) { this.x = x; this.y = y; } }
export class vec3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } }
export class vec4 { constructor(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; } }
export class quat {
  constructor(w, x, y, z) { this.w = w; this.x = x; this.y = y; this.z = z; }
  static angleAxis(a, ax) { const s = Math.sin(a / 2), l = Math.hypot(ax.x, ax.y, ax.z) || 1; return new quat(Math.cos(a / 2), ax.x / l * s, ax.y / l * s, ax.z / l * s); }
  static quatIdentity() { return new quat(1, 0, 0, 0); }
  multiply(b) { const a = this; return new quat(a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z, a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y, a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x, a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w); }
}

export function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0, bd = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bd = d[8]; ct = d[9]; if (d[12]) throw new Error("interlaced PNG unsupported"); }
    else if (type === "IDAT") idat.push(d);
    p += 12 + len;
  }
  if (bd !== 8 || (ct !== 6 && ct !== 2)) throw new Error("PNG must be 8-bit RGB/RGBA, got bd=" + bd + " ct=" + ct);
  const ch = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), stride = w * ch, out = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], o = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const x = raw[o + i], a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      cur[i] = v & 255;
    }
    for (let i = 0; i < w; i++) { for (let k = 0; k < ch; k++) out[(y * w + i) * 4 + k] = cur[i * ch + k]; if (ch === 3) out[(y * w + i) * 4 + 3] = 255; }
    prev.set(cur);
  }
  return { w, h, data: out };
}

export class Texture { constructor(w, h, data) { this.w = w; this.h = h; this.data = data; this.control = { setPixels: (x, y, ww, hh, d) => {
  hit("ProceduralTextureProvider.setPixels");
  if (d.length !== ww * hh * 4) throw new Error("setPixels length mismatch");
  for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) for (let k = 0; k < 4; k++) this.data[((y + j) * this.w + x + i) * 4 + k] = d[(j * ww + i) * 4 + k];
} }; } }

export const ProceduralTextureProvider = { createWithFormat(w, h) { hit("ProceduralTextureProvider.createWithFormat"); return new Texture(w, h, new Uint8Array(w * h * 4)); } };

class Pass {
  // Lens copies value types on assignment; modules reuse scratch vec4s, so the mock must copy too.
  get baseColor() { return new vec4(...this._c); }
  set baseColor(c) { this._c = [c.x, c.y, c.z, c.w]; }
  constructor() { this.baseTex = null; this._c = [1, 1, 1, 1]; this.blendMode = 0; this.depthWrite = true; this.depthTest = true; this.twoSided = true; }
}
export class Material {
  constructor() { this.mainPass = new Pass(); }
  clone() { hit("Material.clone"); const m = new Material(); const p = this.mainPass, q = m.mainPass;
    q.baseTex = p.baseTex; q.baseColor = new vec4(p.baseColor.x, p.baseColor.y, p.baseColor.z, p.baseColor.w); q.blendMode = p.blendMode; q.depthWrite = p.depthWrite; q.depthTest = p.depthTest; q.twoSided = p.twoSided; return m; }
}

export class MeshBuilder {
  constructor(layout) {
    hit("MeshBuilder.new");
    this.layout = layout; this.stride = layout.reduce((a, l) => a + l.components, 0); this.verts = []; this.indices = [];
    let o = 0; this.off = {}; for (const l of layout) { this.off[l.name] = o; o += l.components; }
    if (this.off.position !== 0) throw new Error("position must be the first attribute");
    MeshBuilder.all.push(this);
  }
  appendVerticesInterleaved(v) { hit("MeshBuilder.appendVerticesInterleaved"); if (v.length % this.stride) throw new Error("vertex data not multiple of stride"); for (const x of v) this.verts.push(x); }
  appendIndices(i) { hit("MeshBuilder.appendIndices"); for (const x of i) this.indices.push(x); }
  setVertexInterleaved(i, v) { hit("MeshBuilder.setVertexInterleaved"); for (let k = 0; k < this.stride; k++) this.verts[i * this.stride + k] = v[k]; }
  updateMesh() { hit("MeshBuilder.updateMesh"); const n = this.verts.length / this.stride; for (const ix of this.indices) if (ix >= n) throw new Error("index " + ix + " out of range " + n); }
  getMesh() { hit("MeshBuilder.getMesh"); return { builder: this }; }
  getVerticesCount() { return this.verts.length / this.stride; }
  getIndicesCount() { return this.indices.length; }
  eraseVertices(a, b) { this.verts.splice(a * this.stride, (b - a) * this.stride); }
}
MeshBuilder.all = [];

class Transform {
  constructor() { this.p = new vec3(0, 0, 0); this.r = new quat(1, 0, 0, 0); this.s = new vec3(1, 1, 1); }
  setLocalPosition(v) { hit("Transform.setLocalPosition"); this.p = new vec3(v.x, v.y, v.z); }
  setLocalRotation(q) { hit("Transform.setLocalRotation"); this.r = new quat(q.w, q.x, q.y, q.z); }
  setLocalScale(v) { hit("Transform.setLocalScale"); this.s = new vec3(v.x, v.y, v.z); }
  getLocalPosition() { return this.p; } getLocalRotation() { return this.r; } getLocalScale() { return this.s; }
}
export class RenderMeshVisual { constructor(o) { this.owner = o; this.mesh = null; this.mainMaterial = null; this.order = 0; this.enabled = true; }
  setRenderOrder(n) { hit("RenderMeshVisual.setRenderOrder"); this.order = n; } }
export class SceneObject {
  constructor(name) { hit("scene.createSceneObject"); this.name = name; this.enabled = true; this.layer = 1; this.parent = null; this.children = []; this.t = new Transform(); this.components = []; this.destroyed = false; SceneObject.all.push(this); }
  setParent(p) { hit("SceneObject.setParent"); this.parent = p; p.children.push(this); }
  getTransform() { return this.t; }
  createComponent(type) { hit("createComponent:" + type); if (type !== "Component.RenderMeshVisual") throw new Error("unsupported component " + type); const v = new RenderMeshVisual(this); this.components.push(v); return v; }
  destroy() { this.destroyed = true; this.enabled = false; this.children.forEach(c => c.destroy()); }
}
SceneObject.all = [];

export function install() {
  Object.assign(globalThis, {
    vec2, vec3, vec4, quat, MeshBuilder, ProceduralTextureProvider, Material, SceneObject,
    MeshTopology: { Triangles: 0 }, MeshIndexType: { UInt16: 1 }, TextureFormat: { RGBA8Unorm: 3 },
    BlendMode: { Normal: 0, Add: 7, PremultipliedAlpha: 8 }, print: m => { if (/fail|error/i.test(String(m))) stats.errors.push(String(m)); },
  });
  globalThis.global = globalThis;
  globalThis.scene = { createSceneObject: n => new SceneObject(n) };
}

export function loadAtlas() {
  const repoAtlas = fileURLToPath(new URL("../../Assets/BookPages/Textures/FlameFrostAtlas.png", import.meta.url));
  const cands = [process.env.FF_ATLAS, repoAtlas].filter(Boolean);
  for (const c of cands) if (existsSync(c)) { const t = decodePng(readFileSync(c)); const tex = new Texture(t.w, t.h, t.data); tex.name = "FlameFrostAtlas"; return tex; }
  throw new Error("FlameFrostAtlas.png not found; set FF_ATLAS=<path>");
}

// ---- world transforms (column-major-free: affine as 12 numbers) and visible-visual collection
function qToM(q) { const { w, x, y, z } = q, n = Math.hypot(w, x, y, z) || 1, a = w / n, b = x / n, c = y / n, d = z / n;
  return [1-2*(c*c+d*d), 2*(b*c-a*d), 2*(b*d+a*c), 2*(b*c+a*d), 1-2*(b*b+d*d), 2*(c*d-a*b), 2*(b*d-a*c), 2*(c*d+a*b), 1-2*(b*b+c*c)]; }
function mul(A, B) { // A,B: {m:[9], t:[3]}
  const m = new Array(9), a = A.m, b = B.m;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i*3+j] = a[i*3]*b[j] + a[i*3+1]*b[3+j] + a[i*3+2]*b[6+j];
  const t = [0, 1, 2].map(i => a[i*3]*B.t[0] + a[i*3+1]*B.t[1] + a[i*3+2]*B.t[2] + A.t[i]);
  return { m, t };
}
export function collectVisuals(root) {
  const out = []; let seq = 0;
  const walk = (o, parentM) => {
    if (!o.enabled || o.destroyed) return;
    const R = qToM(o.t.r), s = o.t.s, L = { m: [R[0]*s.x, R[1]*s.y, R[2]*s.z, R[3]*s.x, R[4]*s.y, R[5]*s.z, R[6]*s.x, R[7]*s.y, R[8]*s.z], t: [o.t.p.x, o.t.p.y, o.t.p.z] };
    const W = mul(parentM, L);
    for (const v of o.components) if (v.enabled && v.mesh && v.mainMaterial) out.push({ v, W, seq: seq++, name: o.name });
    o.children.forEach(c => walk(c, W));
  };
  walk(root, { m: [1,0,0,0,1,0,0,0,1], t: [0,0,0] });
  return out;
}
