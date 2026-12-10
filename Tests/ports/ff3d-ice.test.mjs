// Ice3D (Flame & Frost real-3D ice) behaviour tests with self-contained Lens stubs.
// Run from the repo root: node --test Tests/ports/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lens-stub-loader.mjs", import.meta.url);

// ---------------------------------------------------------------- Lens stubs (only what Ice3D touches)
class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class Vec4 { constructor(x = 0, y = 0, z = 0, w = 0) { this.r = x; this.g = y; this.b = z; this.a = w; } }
class Quat { constructor(w = 1, x = 0, y = 0, z = 0) { this.w = w; this.x = x; this.y = y; this.z = z; } }
const builders = [];
class MeshBuilder {
  constructor(layout) {
    this.layout = layout; this.stride = layout.reduce((n, l) => n + l.components, 0);
    this.verts = []; this.indices = []; this.updates = 0; builders.push(this);
  }
  appendVerticesInterleaved(a) { for (const x of a) this.verts.push(x); }
  setVertexInterleaved(i, a) {
    assert.ok(i >= 0 && i < this.verts.length / this.stride, "vertex index in range");
    assert.equal(a.length, this.stride);
    for (let k = 0; k < this.stride; k++) this.verts[i * this.stride + k] = a[k];
  }
  appendIndices(a) { for (const x of a) this.indices.push(x); }
  getIndicesCount() { return this.indices.length; }
  getVerticesCount() { return this.verts.length / this.stride; }
  updateMesh() { this.updates++; }
  getMesh() { return { builder: this }; }
}
const textures = [];
globalThis.MeshBuilder = MeshBuilder;
globalThis.MeshTopology = { Triangles: 0 };
globalThis.MeshIndexType = { UInt16: 1 };
globalThis.BlendMode = { Normal: 0, Add: 7 };
globalThis.TextureFormat = { RGBA8Unorm: 3 };
globalThis.vec3 = Vec3; globalThis.vec4 = Vec4; globalThis.quat = Quat;
globalThis.ProceduralTextureProvider = {
  createWithFormat(w, h, fmt) {
    const tex = { w, h, fmt, pixels: null, control: { setPixels(x, y, pw, ph, data) {
      assert.equal(data.length, pw * ph * 4); assert.ok(data instanceof Uint8Array); tex.pixels = data;
    } } };
    textures.push(tex);
    return tex;
  },
};
class Transform {
  constructor() { this.p = new Vec3(); this.r = new Quat(); this.s = new Vec3(1, 1, 1); }
  setLocalPosition(v) { this.p = new Vec3(v.x, v.y, v.z); }
  setLocalRotation(q) { this.r = new Quat(q.w, q.x, q.y, q.z); }
  setLocalScale(v) { this.s = new Vec3(v.x, v.y, v.z); }
}
class SceneObject {
  constructor(name) { this.name = name; this.enabled = true; this.parent = null; this.children = []; this.layer = 1; this.t = new Transform(); this.comps = []; this.destroyed = false; }
  setParent(p) { this.parent = p; p.children.push(this); }
  getTransform() { return this.t; }
  createComponent(type) {
    assert.equal(type, "Component.RenderMeshVisual");
    const c = { type, mainMaterial: null, mesh: null, order: 0, setRenderOrder(o) { this.order = o; } };
    this.comps.push(c); return c;
  }
  destroy() { this.destroyed = true; }
  get effective() { return this.enabled && (!this.parent || this.parent.effective); }
}
globalThis.global = globalThis;
globalThis.scene = { createSceneObject: name => new SceneObject(name) };

const { Ice3D } = await import("../../Assets/BookPages/Scripts/FlameFrost/Ice3D.ts");

// ---------------------------------------------------------------- harness
const CM = 1.2;
function makeCtx() {
  const parent = new SceneObject("pose");
  const material = { clones: 0, mainPass: {}, clone() { const m = { mainPass: {}, clone: this.clone }; return m; } };
  const layout = {
    cm: CM, pageWidth: 12 * CM, pageHeight: 15 * CM,
    toLocal: (u, v, h) => new Vec3((u - 0.5) * 24 * CM, (v - 0.5) * 15 * CM, h), // contract: h already in local units
    anchors: {
      fire: { u: 0.7, v: 0.3 }, ice: { u: 0.45, v: 0.62 }, baluster: { u: 0.5, v0: 0.2, v1: 0.9 },
      frostWoman: { u: 0.3, v: 0.5 }, flameWoman: { u: 0.7, v: 0.5 }, hands: { u: 0.5, v: 0.55 },
    },
  };
  return { parent, material, layout, atlas: {} };
}
const base = () => ({
  t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0,
  melt: 0, water: 0, icicles: 0, calm: false, icePull: 0, freed: false,
});
function all(o, out = []) { out.push(o); o.children.forEach(c => all(c, out)); return out; }
const named = (ctx, n) => all(ctx.parent).find(o => o.name === n);
const shardObj = (ctx, i) => named(ctx, "Ice3D Shard " + i);
function allFinite(ctx) {
  for (const b of builders) for (const x of b.verts) if (!Number.isFinite(x)) return false;
  return true;
}
function run(m, frames, mk, t0 = 0, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) {
    const t = t0 + i * dt;
    m.update(mk(t), dt);
  }
  return t0 + frames * dt;
}

// scripted session: idle -> valve -> tilt -> melt -> icicles -> calm -> freed
function session(m, onStage) {
  let t = 0;
  const step = (secs, patch) => { t = run(m, Math.round(secs * 60), tt => ({ ...base(), ...patch(tt), t: tt }), t); onStage && onStage(t); };
  step(1, () => ({}));                                                                                   // idle
  step(1, () => ({ valve: 0.8, heat: 0.3, flow: 0.4, crackStage: 1, crack: 0.25 }));                      // valve
  step(1, () => ({ valve: 1, tilt: 0.7, heat: 0.6, flow: 0.8, crackStage: 2, crack: 0.5, frost: 0.55 }));  // tilt
  step(1, () => ({ valve: 1, tilt: 0.7, heat: 0.8, crackStage: 3, crack: 0.75, melt: 0.7, frost: 0.4 })); // melt
  step(1.5, () => ({ valve: 1, tilt: 0.9, heat: 0.9, crackStage: 4, crack: 1, melt: 1, icicles: 0.9, frost: 0.45 })); // icicles + loose
  step(1.5, () => ({ valve: 1, tilt: 0.1, heat: 0.9, crackStage: 4, crack: 1, melt: 1, water: 0.7, calm: true, icePull: 1, frost: 0.3, icicles: 0.4 })); // calm + pull
  return t;
}

// ---------------------------------------------------------------- tests
test("builds under the triangle budget with real, finite, in-range meshes", () => {
  builders.length = 0;
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  const tris = builders.reduce((n, b) => n + b.indices.length / 3, 0);
  assert.ok(tris > 400 && tris < 3000, "triangle estimate " + tris);
  assert.equal(m.getDebug().triangles, tris);
  for (const b of builders) {
    const count = b.verts.length / b.stride;
    assert.ok(count < 65535);
    assert.ok(b.indices.length % 3 === 0 && b.indices.every(i => Number.isInteger(i) && i >= 0 && i < count));
    for (let i = 0; i < count; i++) {
      const u = b.verts[i * 5 + 3], v = b.verts[i * 5 + 4];
      assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, "uv in 0..1");
    }
  }
  assert.ok(textures.length >= 3 && textures.every(t => t.pixels && t.w <= 64 && t.h <= 64), "small procedural textures filled");
  const shards = all(ctx.parent).filter(o => /^Ice3D Shard \d+$/.test(o.name));
  assert.ok(shards.length >= 6 && shards.length <= 12, "6-12 shards");
  // shards stand 5-7 cm out of the page: tallest shard extends toward 5-7 cm above the casing base
  const tallest = builders.slice(0, shards.length).map(b => Math.max(...b.verts.filter((_, i) => i % 5 === 2))
    - Math.min(...b.verts.filter((_, i) => i % 5 === 2)));
  assert.ok(Math.max(...tallest) > 4.5 && Math.max(...tallest) < 7.6, "tallest shard " + Math.max(...tallest));
  const mat = all(ctx.parent).flatMap(o => o.comps).map(c => c.mainMaterial);
  assert.ok(mat.every(x => x && x.mainPass.baseTex), "every visual has a cloned material with baseTex");
  assert.ok(new Set(mat).size >= 4, "separate materials per look");
});

test("scripted session runs without throwing and respects latching, loosening, pull and icicles", () => {
  builders.length = 0;
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  const seen = [];
  session(m, t => seen.push({ t, ...m.getDebug() }));
  assert.ok(allFinite(ctx));
  assert.deepEqual(seen.map(d => d.stage), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual(seen.map(d => d.cracksEnabled), [0, 2, 4, 6, 6, 6], "two cracks latch per stage");
  assert.ok(seen[0].spikesEnabled && seen[0].spikeGrowth > 0.9, "frost spikes at full frost");
  assert.ok(seen[2].spikeGrowth < seen[0].spikeGrowth && seen[3].spikeGrowth < seen[2].spikeGrowth, "spikes scale with frost");
  assert.ok(!seen[0].iciclesEnabled && seen[4].iciclesEnabled && seen[4].icicleGrowth > 0.5, "icicles grow with s.icicles");
  assert.ok(seen[3].loose < 0.3 && seen[4].loose > 0.95, "stage 4 loosens the casing");
  assert.ok(seen[5].pull > 0.95, "icePull slides the casing off");
  const casing = named(ctx, "Ice3D Casing").t.p;
  const home = ctx.layout.toLocal(0.45, 0.62, 0.35 * CM);
  assert.ok(home.x - casing.x > 4 * CM, "casing slid to the left, out of the page: " + (home.x - casing.x));
  assert.ok(casing.z - home.z > 2 * CM);
  assert.equal(seen[5].shardsEnabled, 12);
  // moving mesh data really changed: icicle vertices differ from the flat 0-length rest state
  const ic = builders.find(b => b.verts.length / 5 === 15 * 36);
  assert.ok(ic, "icicle mesh found");
  const span = Math.max(...ic.verts.filter((_, i) => i % 5 === 1)) - Math.min(...ic.verts.filter((_, i) => i % 5 === 1));
  assert.ok(span > 1 * CM, "icicles hang a real length: " + span);
});

test("cracks never heal: crackStage dropping, freed dropping and pull dropping do not undo anything", () => {
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  let t = run(m, 60, tt => ({ ...base(), t: tt, crackStage: 3 }));
  assert.equal(m.getDebug().cracksEnabled, 6);
  t = run(m, 60, tt => ({ ...base(), t: tt, crackStage: 0, crack: 0 }), t);
  assert.equal(m.getDebug().stage, 3);
  assert.equal(m.getDebug().cracksEnabled, 6, "cracks stay after the stage reads 0");
  t = run(m, 120, tt => ({ ...base(), t: tt, crackStage: 4 }), t);
  assert.ok(m.getDebug().loose > 0.9);
  t = run(m, 120, tt => ({ ...base(), t: tt, crackStage: 1 }), t);
  assert.equal(m.getDebug().stage, 4);
  assert.ok(m.getDebug().loose > 0.9, "loosened casing stays loose");
  // freed latches
  t = run(m, 10, tt => ({ ...base(), t: tt, crackStage: 4, freed: true }), t);
  assert.ok(m.getDebug().freed);
  t = run(m, 30, tt => ({ ...base(), t: tt, crackStage: 4, freed: false }), t);
  assert.ok(m.getDebug().freed, "freed does not un-free");
  t = run(m, 300, tt => ({ ...base(), t: tt, crackStage: 4, freed: false }), t);
  assert.ok(m.getDebug().casingGone, "the shatter plays through even though the input latch dropped");
  assert.equal(m.getDebug().cracksEnabled, 0, "cracks leave with the shards");
});

test("freed: the casing shatters outward with spin, dissolves into drifting motes in 2-3 s", () => {
  builders.length = 0;
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  let t = run(m, 90, tt => ({ ...base(), t: tt, crackStage: 4, icePull: 0.7, calm: true }));
  const casingBefore = named(ctx, "Ice3D Casing").t.p;
  const before = [0, 1, 7, 11].map(i => ({ ...shardObj(ctx, i).t.p }));
  const rotBefore = { ...shardObj(ctx, 1).t.r };
  const f0 = t;
  const frames = [];
  const moteY = [];
  const sp = builders.find(b => b.verts.length / 5 === 39 * 12);
  assert.ok(sp, "sparkle mesh found");
  const slotCentre = slot => {
    let y = 0;
    for (let v = 0; v < 12; v++) y += sp.verts[(slot * 12 + v) * 5 + 1];
    return { y: y / 12 };
  };
  for (let k = 0; k < 220; k++) {
    const tt = f0 + k / 60;
    m.update({ ...base(), t: tt, frost: 0, crackStage: 4, icePull: 1, calm: true, freed: true }, 1 / 60);
    const ft = tt - f0;
    if (k === 72 || k === 102) moteY.push(slotCentre(10).y);
    if (k === 6 || k === 30 || k === 60 || k === 100 || k === 150 || k === 190 || k === 219) {
      frames.push({ ft, dbg: m.getDebug(), pos: [0, 1, 7, 11].map(i => ({ ...shardObj(ctx, i).t.p })),
        rot: { ...shardObj(ctx, 1).t.r }, scale: shardObj(ctx, 1).t.s.x });
    }
  }
  assert.ok(allFinite(ctx));
  const at = ft => frames.find(f => Math.abs(f.ft - ft) < 1 / 60 + 1e-9) || frames.reduce((a, b) => Math.abs(b.ft - ft) < Math.abs(a.ft - ft) ? b : a);
  const mid = at(0.5);
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  for (let i = 0; i < 4; i++) assert.ok(dist(mid.pos[i], before[i]) > 1.5 * CM, "shard " + i + " flew out: " + dist(mid.pos[i], before[i]));
  assert.ok(dist(mid.rot, rotBefore) > 0.2, "shards spin");
  assert.ok(casingBefore.x === named(ctx, "Ice3D Casing").t.p.x, "casing root frozen during the burst");
  assert.ok(at(0.1).dbg.sparklesLive >= 1, "flash on impact");
  assert.ok(at(1.0).dbg.sparklesLive >= 4 && at(1.5).dbg.sparklesLive >= 4, "motes glitter after the burst " + JSON.stringify(frames.map(f => [f.ft, f.dbg.sparklesLive])));
  assert.ok(at(1.0).scale <= 1.0001);
  assert.ok(at(2.5).dbg.sparklesLive >= 1, "motes still drifting up around 2.5 s");
  const last = frames[frames.length - 1];
  assert.ok(last.ft > 3.4 && last.dbg.casingGone && last.dbg.shardsEnabled === 0 && last.dbg.sparklesLive === 0, "all gone after ~3 s");
  assert.ok(!named(ctx, "Ice3D Casing").enabled);
  // motes drift up: mote 10 (alive from ~0.6 s to >1.9 s) is higher half a second later
  assert.ok(moteY[1] - moteY[0] > 0.5 * CM, "mote rises: " + moteY.join(" -> "));
});

test("deterministic: identical state sequences give identical meshes and transforms", () => {
  const snap = () => {
    builders.length = 0;
    const ctx = makeCtx();
    const m = new Ice3D(ctx);
    let t = session(m);
    const f0 = t;
    for (let k = 0; k < 150; k++) m.update({ ...base(), t: f0 + k / 60, crackStage: 4, icePull: 1, calm: true, freed: k > 20 }, 1 / 60);
    return JSON.stringify({
      b: builders.map(b => b.verts.map(x => +x.toFixed(6))),
      o: all(ctx.parent).map(o => [o.name, o.enabled, o.t.p, o.t.r, o.t.s]),
    });
  };
  assert.equal(snap(), snap());
});

test("setVisible hides everything, latches keep advancing while hidden, redraw on show", () => {
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  run(m, 30, tt => ({ ...base(), t: tt }));
  m.setVisible(false);
  assert.ok(!named(ctx, "Ice3D").effective);
  assert.ok(all(ctx.parent).filter(o => o.name !== "pose").every(o => !o.effective), "nothing renders while hidden");
  let t = run(m, 30, tt => ({ ...base(), t: tt, crackStage: 2, frost: 0.2 }), 0.5);
  assert.equal(m.getDebug().stage, 2, "latch advanced while hidden");
  m.setVisible(true);
  assert.ok(named(ctx, "Ice3D").effective);
  run(m, 5, tt => ({ ...base(), t: tt, crackStage: 2, frost: 0.2 }), t);
  assert.equal(m.getDebug().cracksEnabled, 4);
  assert.ok(m.getDebug().spikesEnabled);
  assert.ok(m.getDebug().spikeGrowth < 0.5, "spike mesh rebuilt for the new frost level");
});

test("opening already freed skips the burst; t rewinding starts a fresh session; junk input is safe", () => {
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  m.update({ ...base(), t: 0, crackStage: 4, freed: true }, 1 / 60);
  m.update({ ...base(), t: 0.02, crackStage: 4, freed: true }, 1 / 60);
  assert.ok(m.getDebug().casingGone, "no replay of the shatter after the spread was already won");
  m.update({ ...base(), t: 20 }, 1 / 60);
  m.update({ ...base(), t: 0 }, 1 / 60); // spread reopened
  assert.ok(!m.getDebug().casingGone && !m.getDebug().freed && m.getDebug().stage === 0);
  assert.equal(m.getDebug().shardsEnabled, 12);
  assert.doesNotThrow(() => m.update({ t: NaN, valve: NaN, tilt: Infinity, heat: -4, flow: 9, fire: NaN, frost: NaN, crack: NaN,
    crackStage: NaN, melt: 7, water: 0, icicles: NaN, calm: false, icePull: NaN, freed: false }, NaN));
  assert.ok(allFinite(ctx));
  m.destroy();
  assert.ok(named(ctx, "Ice3D").destroyed);
  assert.doesNotThrow(() => m.update(base(), 1 / 60));
});

test("steady state does not rewrite meshes every frame", () => {
  builders.length = 0;
  const ctx = makeCtx();
  const m = new Ice3D(ctx);
  let t = run(m, 60, tt => ({ ...base(), t: tt, icicles: 0.5, frost: 0.6 }));
  const before = builders.map(b => b.updates);
  run(m, 120, tt => ({ ...base(), t: tt, icicles: 0.5, frost: 0.6 }), t);
  const after = builders.map(b => b.updates);
  const rewritten = after.filter((n, i) => n !== before[i]).length;
  assert.ok(rewritten <= 1, "only the ambient sparkle slots may update in steady state, rewrote " + rewritten);
});
