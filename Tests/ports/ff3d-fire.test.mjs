// Fire3D (Flame & Frost real-3D fire) tests with in-file Lens stubs.
// Run from the repo root: node --test Tests/ports/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// ---- Lens stubs ------------------------------------------------------------------------------------------------
class vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class vec4 { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } }
const quat = { angleAxis(a, axis) { return { a, axis: { x: axis.x, y: axis.y, z: axis.z } }; } };
const MeshTopology = { Triangles: 0 };
const MeshIndexType = { UInt16: 1 };
const BlendMode = { Normal: 0, Add: 9 };
const TextureFormat = { RGBA8Unorm: 3 };

const stats = { updateMesh: 0, textures: [] };

class MeshBuilder {
  constructor(layout) { this.stride = layout.reduce((n, l) => n + l.components, 0); this.v = []; this.indices = []; }
  appendVerticesInterleaved(a) { for (const x of a) this.v.push(x); }
  setVertexInterleaved(i, a) {
    assert.ok(i >= 0 && (i + 1) * this.stride <= this.v.length, "vertex index in range");
    assert.equal(a.length, this.stride);
    for (let k = 0; k < this.stride; k++) this.v[i * this.stride + k] = a[k];
  }
  appendIndices(a) { for (const x of a) this.indices.push(x); }
  getIndicesCount() { return this.indices.length; }
  getVerticesCount() { return this.v.length / this.stride; }
  updateMesh() { stats.updateMesh++; }
  getMesh() { return { builder: this }; }
}
const ProceduralTextureProvider = {
  createWithFormat(w, h, fmt) {
    const tex = { w, h, fmt, pixels: null, control: { setPixels(x, y, ww, hh, data) { tex.pixels = data; assert.equal(data.length, ww * hh * 4); } } };
    stats.textures.push(tex);
    return tex;
  },
};

class FakeObject {
  constructor(name) { this.name = name; this.enabled = true; this.children = []; this.parent = null; this.components = []; this.destroyed = false; this.layer = 7; this.t = { pos: new vec3(), scale: new vec3(1, 1, 1), rot: null }; }
  setParent(p) { this.parent = p; p.children.push(this); }
  getTransform() {
    const t = this.t;
    return {
      setLocalPosition: v => { t.pos = new vec3(v.x, v.y, v.z); },
      setLocalScale: v => { t.scale = new vec3(v.x, v.y, v.z); },
      setLocalRotation: q => { t.rot = q; },
      getLocalScale: () => t.scale,
    };
  }
  createComponent(type) {
    assert.equal(type, "Component.RenderMeshVisual");
    const c = { mesh: null, mainMaterial: null, order: null, setRenderOrder(n) { this.order = n; } };
    this.components.push(c);
    return c;
  }
  destroy() { this.destroyed = true; }
}
class FakePass { constructor() { this.baseTex = null; this.baseColor = null; this.blendMode = 0; this.depthWrite = true; this.twoSided = false; } }
class FakeMaterial { constructor() { this.mainPass = new FakePass(); this.clones = 0; } clone() { const m = new FakeMaterial(); m.mainPass.baseColor = new vec4(1, 1, 1, 1); return m; } }

Object.assign(globalThis, { vec3, vec4, quat, MeshTopology, MeshIndexType, BlendMode, TextureFormat, MeshBuilder, ProceduralTextureProvider });
globalThis.global = globalThis;
globalThis.scene = { createSceneObject: name => new FakeObject(name) };

register("./lens-stub-loader.mjs", import.meta.url);
const { Fire3D } = await import("../../Assets/BookPages/Scripts/FlameFrost/Fire3D.ts");

// ---- harness -------------------------------------------------------------------------------------------------------
const CM = 0.5;
const layout = {
  cm: CM, pageWidth: 10, pageHeight: 14,
  toLocal: (u, v, h) => new vec3((u - 0.5) * 20, (v - 0.5) * 14, h),
  anchors: {
    fire: { u: 0.75, v: 0.4 }, ice: { u: 0.25, v: 0.55 }, baluster: { u: 0.5, v0: 0.15, v1: 0.85 },
    frostWoman: { u: 0.25, v: 0.5 }, flameWoman: { u: 0.75, v: 0.5 }, hands: { u: 0.5, v: 0.5 },
  },
};
const FIRE = layout.toLocal(0.75, 0.4, 0);

function make() {
  const parent = new FakeObject("parent");
  const material = new FakeMaterial();
  const fire = new Fire3D({ parent, material, atlas: {}, layout });
  const root = parent.children[0];
  return { fire, parent, root, parts: root.children };
}

const IDLE = { t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 0.2, crack: 0, crackStage: 0, melt: 0, water: 0, icicles: 0, calm: false, icePull: 0, freed: false };

// scripted sequence: [seconds, patch]
const SEQUENCE = [
  ["idle", 2, {}],
  ["valve", 2, { valve: 1, flow: 0.4, heat: 0.4 }],
  ["tilt", 2, { valve: 1, tilt: 0.8, flow: 1, heat: 0.8 }],
  ["melt", 2.5, { tilt: 0.8, flow: 1, heat: 0.8, melt: 0.7, water: 0.8, fire: 0.5, crackStage: 2, crack: 0.5 }],
  ["icicles", 2, { tilt: 0.3, flow: 0.9, heat: 1, melt: 0.5, water: 0.4, fire: 0.4, icicles: 0.8, crackStage: 3 }],
  ["calm", 3, { tilt: 0, flow: 0.2, heat: 0.1, water: 0, fire: 0.15, calm: true, crackStage: 3 }],
  ["freed", 9, { tilt: 0, flow: 0, heat: 0, water: 0, fire: 0.1, calm: true, crackStage: 4, icePull: 1, freed: true }],
];

function meshes(parts) { return parts.map(p => p.components[0].mesh.builder); }

function checkMeshesSane(parts, label) {
  for (const b of meshes(parts)) {
    const n = b.getVerticesCount();
    for (let i = 0; i < b.v.length; i++) assert.ok(Number.isFinite(b.v[i]), `${label}: finite vertex data`);
    for (let i = 0; i < n; i++) {
      const u = b.v[i * 5 + 3], v = b.v[i * 5 + 4];
      assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${label}: uv in 0..1 (${u},${v})`);
    }
  }
}

function run(fire, parts, observe) {
  let t = 0;
  const dt = 1 / 60;
  const s = { ...IDLE };
  for (const [name, secs, patch] of SEQUENCE) {
    Object.assign(s, patch);
    const frames = Math.round(secs * 60);
    for (let f = 0; f < frames; f++) {
      t += dt;
      s.t = t;
      fire.update({ ...s }, dt);
      observe?.(name, f, frames, s, fire.debugInfo());
    }
    checkMeshesSane(parts, name);
  }
}

// ---- tests ---------------------------------------------------------------------------------------------------------
test("constructs five render parts under the parent with cloned materials and procedural textures", () => {
  const { parent, root, parts } = make();
  assert.equal(parent.children.length, 1);
  assert.equal(root.layer, parent.layer);
  assert.equal(parts.length, 5);
  const mats = new Set();
  for (const p of parts) {
    const vis = p.components[0];
    assert.ok(vis.mesh && vis.mainMaterial, "visual has mesh and material");
    assert.ok(vis.mainMaterial.mainPass.baseTex, "baseTex set");
    assert.equal(vis.mainMaterial.mainPass.depthWrite, false);
    assert.equal(vis.mainMaterial.mainPass.twoSided, true);
    mats.add(vis.mainMaterial);
  }
  assert.equal(mats.size, 5, "one cloned material per visual");
  for (const t of stats.textures.slice(-3)) {
    assert.ok(t.pixels && t.pixels.some(v => v > 0), "texture painted");
    assert.ok(t.w <= 128 && t.h <= 64, "small textures");
  }
});

test("triangle budget stays well under 3k and every index is in range", () => {
  const { fire, parts } = make();
  const info = fire.debugInfo();
  assert.ok(info.triangles < 3000, `triangles ${info.triangles}`);
  assert.ok(info.triangles > 600, "a rich enough volume");
  for (const b of meshes(parts)) {
    const n = b.getVerticesCount();
    assert.ok(b.indices.length % 3 === 0 && n < 65535);
    assert.ok(b.indices.every(i => Number.isInteger(i) && i >= 0 && i < n));
  }
});

test("scripted idle -> valve -> tilt -> melt -> icicles -> calm -> freed never throws and stays sane", () => {
  const { fire, parts } = make();
  let maxH = 0;
  run(fire, parts, (name, f, frames, s, info) => {
    maxH = Math.max(maxH, info.flameHeight);
    assert.ok(info.activeTriangles <= info.triangles && info.triangles < 3000);
    assert.ok(Number.isFinite(info.flameHeight) && info.flameHeight > 0.3 && info.flameHeight < 9);
    const mats = parts.map(p => p.components[0].mainMaterial.mainPass.baseColor);
    for (const c of mats) for (const k of [c.x, c.y, c.z, c.w]) assert.ok(Number.isFinite(k) && k >= 0 && k <= 1.001, `colour ${k}`);
  });
  assert.ok(maxH >= 4 && maxH <= 8.5, `flame peaks 4-8 cm (${maxH})`);
});

test("flames: 4..8 cm at full fire, shrink to a gentle glow when calm", () => {
  const { fire } = make();
  const s = { ...IDLE };
  let t = 0;
  for (let i = 0; i < 180; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); }
  const full = fire.debugInfo().flameHeight;
  assert.ok(full > 7 && full <= 8.01, `full ${full}`);
  Object.assign(s, { calm: true, fire: 0.15 });
  for (let i = 0; i < 240; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); }
  const calm = fire.debugInfo().flameHeight;
  assert.ok(calm < full * 0.4 && calm > 0.5, `calm ${calm} vs ${full}`);
});

test("flame mesh sits on the page: all vertices above z=base and inside a plausible radius", () => {
  const { fire, parts } = make();
  run(fire, parts, null);
  const fl = parts[0].components[0].mesh.builder;
  for (let i = 0; i < fl.getVerticesCount(); i++) {
    const x = fl.v[i * 5], y = fl.v[i * 5 + 1], z = fl.v[i * 5 + 2];
    assert.ok(z >= -1e-6, "above paper");
    assert.ok(Math.hypot(x, y) < 6, "local cm radius");
    assert.ok(z < 10, "under 10 cm");
  }
});

test("heat ribbon: hidden without flow, climbs with flow/heat, reaches the baluster and tilts", () => {
  const { fire, parts } = make();
  const ribbon = parts[3];
  const s = { ...IDLE, t: 0 };
  let t = 0;
  const step = n => { for (let i = 0; i < n; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); } };
  step(30);
  assert.equal(ribbon.enabled, false, "no ribbon when flow=0");
  Object.assign(s, { flow: 0.3, heat: 0.5 });
  step(120);
  const low = fire.debugInfo().ribbonHead;
  assert.equal(ribbon.enabled, true);
  Object.assign(s, { flow: 1, heat: 1, tilt: 1 });
  step(180);
  const high = fire.debugInfo().ribbonHead;
  assert.ok(high > low && high > 0.85, `head ${low} -> ${high}`);
  // ribbon vertices reach the 3D column standing on the spine (x=0) and wind up it toward the capital (8.4 cm)
  const rb = ribbon.components[0].mesh.builder;
  let minX = Infinity, maxZ = -Infinity;
  for (let i = 0; i < rb.getVerticesCount(); i++) { minX = Math.min(minX, rb.v[i * 5]); maxZ = Math.max(maxZ, rb.v[i * 5 + 2]); }
  assert.ok(minX < 0.5, `ribbon wraps around the spine column (minX ${minX})`);
  assert.ok(maxZ > 6 * CM, `ribbon climbs the standing column (maxZ ${maxZ / CM} cm)`);
  Object.assign(s, { flow: 0, heat: 0 });
  step(240);
  assert.equal(ribbon.enabled, false, "ribbon retracts when flow stops");
});

test("steam appears only while meltwater reaches the fire, then clears", () => {
  const { fire, parts } = make();
  const steam = parts[2];
  const s = { ...IDLE };
  let t = 0;
  const step = n => { for (let i = 0; i < n; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); } };
  step(60);
  assert.equal(steam.enabled, false);
  assert.equal(fire.debugInfo().steamAlive, 0);
  s.water = 0.8;
  step(90);
  assert.equal(steam.enabled, true);
  assert.ok(fire.debugInfo().steamAlive > 2);
  s.water = 0;
  step(60 * 4);
  assert.equal(steam.enabled, false);
  assert.equal(fire.debugInfo().steamAlive, 0);
});

test("freed: embers swirl in and condense into one glowing orb near the hands that stays (latched)", () => {
  const { fire, parts } = make();
  const orb = parts[4];
  const trace = [];
  run(fire, parts, (name, f, frames, s, info) => {
    if (name !== "freed") {
      assert.equal(info.orbVisible, false, `no orb before freed (${name})`);
      return;
    }
    trace.push(info);
  });
  assert.ok(trace[0].emberAlive >= 0);
  const peakEmbers = Math.max(...trace.map(i => i.emberAlive));
  assert.ok(peakEmbers > 20, `embers stream into the spiral (${peakEmbers})`);
  const finalInfo = trace.at(-1);
  assert.equal(finalInfo.orbVisible, true);
  assert.ok(finalInfo.orbScale > 0.7 && finalInfo.orbScale < 1.6, `orb scale ${finalInfo.orbScale} cm`);
  assert.equal(finalInfo.emberAlive, 0, "all embers absorbed by the end");
  // orb latches: once grown it never collapses while freed
  let max = 0;
  trace.forEach(i => { max = Math.max(max, i.orbScale); if (max > 0.8) assert.ok(i.orbScale > 0.7 * max, "orb does not shrink away " + i.orbScale + " " + max); });
  const hands = layout.toLocal(0.5, 0.5, 2.6 * CM);
  assert.ok(Math.abs(orb.t.pos.x - hands.x) < 1e-6 && Math.abs(orb.t.pos.y - hands.y) < 1e-6, "orb at the hands");
  assert.ok(orb.t.pos.z > FIRE.z, "orb floats above the page");
  // the ember sprites that carry the spiral never leave the neighbourhood of fire/hands
  const sp = parts[1].components[0].mesh.builder;
  for (let i = 0; i < sp.getVerticesCount(); i++) {
    const x = sp.v[i * 5], y = sp.v[i * 5 + 1], z = sp.v[i * 5 + 2];
    assert.ok(Math.abs(x) < 20 && Math.abs(y) < 14 && z > -1e-6 && z < 12, `sprite vertex in bounds ${x} ${y} ${z} (${i})`);
  }
});

test("freed orb vanishes smoothly if the state is ever reset, and nothing is left alive", () => {
  const { fire } = make();
  const s = { ...IDLE, freed: true, calm: true, fire: 0.1 };
  let t = 0;
  for (let i = 0; i < 60 * 6; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); }
  assert.equal(fire.debugInfo().orbVisible, true);
  s.freed = false;
  for (let i = 0; i < 60 * 8; i++) { t += 1 / 60; s.t = t; fire.update({ ...s }, 1 / 60); }
  assert.equal(fire.debugInfo().orbVisible, false);
});

test("mesh rebuilds are quantized: identical frames cost nothing, ~15-20 Hz otherwise", () => {
  const { fire } = make();
  const s = { ...IDLE, flow: 0.5, heat: 0.5, water: 0.5, t: 1 };
  fire.update(s, 1 / 60);
  const before = stats.updateMesh;
  fire.update(s, 0);
  fire.update(s, 0);
  assert.equal(stats.updateMesh, before, "same t, same state => no rebuild");
  const start = stats.updateMesh;
  let t = 1;
  for (let i = 0; i < 60; i++) { t += 1 / 60; fire.update({ ...s, t }, 1 / 60); }
  const used = stats.updateMesh - start;
  // flames 15Hz + sprites 20Hz + steam 20Hz + ribbon 20Hz = at most ~75/s
  assert.ok(used <= 80, `rebuilds per second ${used}`);
  assert.ok(used >= 30, `rebuilds per second ${used}`);
});

test("per-frame hot path does not allocate geometry arrays (scratch is reused)", () => {
  const { fire, parts } = make();
  const b = parts[0].components[0].mesh.builder;
  const lenBefore = b.v.length;
  const idxBefore = b.indices.length;
  run(fire, parts, null);
  assert.equal(b.v.length, lenBefore, "vertex buffer is never regrown");
  assert.equal(b.indices.length, idxBefore, "index buffer is static");
});

test("setVisible toggles the root, update is a no-op while hidden, destroy is idempotent", () => {
  const { fire, root, parts } = make();
  fire.update({ ...IDLE, t: 1 }, 1 / 60);
  fire.setVisible(false);
  assert.equal(root.enabled, false);
  const before = stats.updateMesh;
  fire.update({ ...IDLE, t: 2 }, 1 / 60);
  assert.equal(stats.updateMesh, before);
  fire.setVisible(true);
  assert.equal(root.enabled, true);
  fire.update({ ...IDLE, t: 3 }, 1 / 60);
  assert.ok(stats.updateMesh > before);
  fire.destroy();
  fire.destroy();
  assert.equal(root.destroyed, true);
  fire.update({ ...IDLE, t: 4 }, 1 / 60); // after destroy: harmless
  assert.equal(parts.length, 5);
});

test("crackStage / frost / melt are ignored: fire is independent of ice-latch fields", () => {
  const a = make(), b = make();
  let t = 0;
  for (let i = 0; i < 120; i++) {
    t += 1 / 60;
    a.fire.update({ ...IDLE, t, crackStage: 0, frost: 0, melt: 0 }, 1 / 60);
    b.fire.update({ ...IDLE, t, crackStage: 4, frost: 1, melt: 1, icePull: 1 }, 1 / 60);
  }
  assert.deepEqual(meshes(a.parts)[0].v, meshes(b.parts)[0].v);
});
