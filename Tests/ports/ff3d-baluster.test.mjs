// Baluster3D (Flame & Frost 3D column) - runs the real TS module against in-file Lens stubs.
// Run from the repo root: node --test Tests/ports/*.test.mjs*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lens-stub-loader.mjs", import.meta.url);

// ------------------------------------------------------------------ Lens stubs (local to this test)
class vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class vec4 { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } }
class quat { static angleAxis(angle, axis) { const q = new quat(); q.angle = angle; q.axis = axis; return q; } }
const MeshTopology = { Triangles: 0 };
const MeshIndexType = { UInt16: 0 };
const BlendMode = { Normal: 0, Add: 7 };
const TextureFormat = { RGBA8Unorm: 3 };

let meshCreated = 0, texCreated = 0, matCreated = 0;
class MeshBuilder {
  constructor(layout) {
    assert.deepEqual(layout.map(l => l.components), [3, 2]);
    this.stride = 5; this.verts = []; this.indices = []; this.topology = undefined; this.indexType = undefined;
    this.asset = { builder: this }; meshCreated++;
  }
  appendVerticesInterleaved(a) { assert.equal(a.length % 5, 0); this.verts.push(...a); }
  appendIndices(a) { this.indices.push(...a); }
  eraseVertices(from, to) { this.verts.splice(from * 5, (to - from) * 5); }
  setVertexInterleaved(i, v) {
    assert.equal(v.length, 5); assert.ok(i >= 0 && i < this.verts.length / 5, "vertex index in range");
    for (let k = 0; k < 5; k++) this.verts[i * 5 + k] = v[k];
  }
  eraseIndices(from, to) { this.indices.splice(from, to - from); }
  getVerticesCount() { return this.verts.length / 5; }
  getIndicesCount() { return this.indices.length; }
  getMesh() { return this.asset; }
  updateMesh() {
    const n = this.verts.length / 5;
    assert.ok(Number.isInteger(n) && n < 65535);
    assert.equal(this.indices.length % 3, 0);
    for (const i of this.indices) assert.ok(i >= 0 && i < n, "index in range " + i + "/" + n);
    for (let i = 0; i < this.verts.length; i += 5) {
      assert.ok(Number.isFinite(this.verts[i]) && Number.isFinite(this.verts[i + 1]) && Number.isFinite(this.verts[i + 2]), "finite position");
      assert.ok(this.verts[i + 3] >= -1e-6 && this.verts[i + 3] <= 1 + 1e-6 && this.verts[i + 4] >= -1e-6 && this.verts[i + 4] <= 1 + 1e-6,
        "uv in 0..1: " + this.verts[i + 3] + "," + this.verts[i + 4]);
    }
  }
}
const ProceduralTextureProvider = {
  createWithFormat(w, h, fmt) {
    assert.equal(fmt, TextureFormat.RGBA8Unorm);
    texCreated++;
    return { w, h, control: { setPixels(x, y, ww, hh, data) { assert.ok(data instanceof Uint8Array); assert.equal(data.length, ww * hh * 4); assert.equal(ww, w); assert.equal(hh, h); } } };
  },
};
class Transform {
  constructor() { this.pos = new vec3(); this.scale = new vec3(1, 1, 1); this.rot = null; }
  setLocalPosition(v) { assert.ok(Number.isFinite(v.x + v.y + v.z), "finite pos"); this.pos = new vec3(v.x, v.y, v.z); }
  setLocalScale(v) { assert.ok(Number.isFinite(v.x + v.y + v.z), "finite scale"); this.scale = new vec3(v.x, v.y, v.z); }
  setLocalRotation(q) { this.rot = q; }
}
const allObjects = [];
class SceneObject {
  constructor(name) { this.name = name; this.enabled = true; this.layer = 0; this.parent = null; this.children = []; this.t = new Transform(); this.visual = null; this.destroyed = false; allObjects.push(this); }
  setParent(p) { this.parent = p; p.children.push(this); }
  getTransform() { return this.t; }
  createComponent(type) {
    assert.equal(type, "Component.RenderMeshVisual");
    const self = this;
    this.visual = { mesh: null, mainMaterial: null, order: 0, setRenderOrder(o) { this.order = o; }, get object() { return self; } };
    return this.visual;
  }
  destroy() { this.destroyed = true; this.enabled = false; }
  get activeInHierarchy() { return this.enabled && (!this.parent || this.parent.activeInHierarchy); }
}
globalThis.global = globalThis;
Object.assign(globalThis, { vec3, vec4, quat, MeshTopology, MeshIndexType, BlendMode, TextureFormat, MeshBuilder, ProceduralTextureProvider });
globalThis.scene = { createSceneObject: name => new SceneObject(name) };

function makeMaterial() {
  const m = { mainPass: { baseTex: null, baseColor: new vec4(1, 1, 1, 1), blendMode: 0, depthWrite: false, depthTest: true, twoSided: false }, clone() { matCreated++; return makeMaterial(); } };
  return m;
}

const { Baluster3D, columnProfile, columnStrips, bakeColumnTexture, teardropGeo, beadGeo } = await import("../../Assets/BookPages/Scripts/FlameFrost/Baluster3D.ts");

function makeCtx(cm = 1) {
  const parent = new SceneObject("pose");
  const layout = {
    cm, pageWidth: 12 * cm, pageHeight: 16 * cm,
    toLocal: (u, v, h) => new vec3((u - 0.5) * 24 * cm, (v - 0.5) * 16 * cm, h),
    anchors: {
      fire: { u: 0.78, v: 0.35 }, ice: { u: 0.22, v: 0.5 },
      baluster: { u: 0.5, v0: 0.2, v1: 0.8 },
      frostWoman: { u: 0.25, v: 0.5 }, flameWoman: { u: 0.75, v: 0.5 }, hands: { u: 0.5, v: 0.55 },
    },
  };
  return { parent, layout, material: makeMaterial(), atlas: {} };
}

const base = {
  t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 0.6, frost: 0.2, crack: 0, crackStage: 0, melt: 0, water: 0,
  icicles: 0, calm: false, icePull: 0, freed: false,
};
const S = (o = {}) => ({ ...base, ...o });

/** Visible triangle count measured from the stub scene (independent of the module's own bookkeeping). */
function visibleTriangles(parent) {
  let tris = 0;
  for (const o of allObjects) {
    if (!o.visual || !o.visual.mesh || !o.activeInHierarchy) continue;
    let p = o, under = false;
    while (p) { if (p === parent) { under = true; break; } p = p.parent; }
    if (under) tris += o.visual.mesh.builder.indices.length / 3;
  }
  return tris;
}
function run(mod, state, seconds, dt = 1 / 30, onFrame) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) { state.t = (state.t || 0) + dt; mod.update({ ...state }, dt); if (onFrame) onFrame(i); }
}
function find(name) { return allObjects.filter(o => o.name === name); }

// ------------------------------------------------------------------ geometry
test("column profile is a vase: base, bulb, neck, cap; 16 radial segments; strips fit the texture", () => {
  const prof = columnProfile();
  const maxZ = Math.max(...prof.map(p => p[1]));
  assert.ok(maxZ >= 8 && maxZ <= 10, "height 8-10 cm");
  const rAt = z => Math.max(...prof.filter(p => Math.abs(p[1] - z) < 0.2).map(p => p[0]));
  assert.ok(rAt(2.4) > 0.95, "bulb");
  assert.ok(rAt(5.3) < 0.5, "neck");
  assert.ok(rAt(8.2) > rAt(5.3) * 2, "cap flares");
  const strips = columnStrips(128);
  const last = strips[strips.length - 1];
  assert.ok(last.row0 + last.rows <= 128, "texture rows fit: " + (last.row0 + last.rows));
  const tex = bakeColumnTexture(strips, 64, 128);
  assert.equal(tex.length, 64 * 128 * 4);
  // seamless around the column: first and last columns identical
  for (let row = 0; row < 128; row += 7) for (let c = 0; c < 4; c++) assert.equal(tex[(row * 64) * 4 + c], tex[(row * 64 + 63) * 4 + c]);
  assert.ok(teardropGeo(1, 0, 1).tris <= 40 && beadGeo(1, 0, 1).tris <= 40);
});

// ------------------------------------------------------------------ module behaviour
test("constructs under the pose, clones the material per visual, and stays inside the triangle budget", () => {
  allObjects.length = 0; matCreated = 0;
  const ctx = makeCtx(1);
  const m = new Baluster3D(ctx);
  assert.ok(matCreated >= 6, "materials cloned");
  assert.equal(ctx.material.mainPass.baseTex, null, "base material untouched");
  const d = m.debug();
  console.log("triangles static/max:", d.staticTriangles, d.maxTriangles);
  assert.ok(d.maxTriangles < 3000, "worst-case triangles " + d.maxTriangles);
  assert.ok(d.staticTriangles > 900 && d.staticTriangles < 1700, "static tris " + d.staticTriangles);
  const root = find("Baluster3D")[0];
  assert.equal(root.parent, ctx.parent);
  // all visuals have mesh + material, and material was cloned (baseTex set)
  for (const o of allObjects) if (o.visual) { assert.ok(o.visual.mesh && o.visual.mainMaterial); assert.ok(o.visual.mainMaterial.mainPass.baseTex); assert.notEqual(o.visual.mainMaterial, ctx.material); }
  m.update(S(), 1 / 30);
  assert.ok(visibleTriangles(ctx.parent) <= d.maxTriangles);
  m.destroy();
});

test("scripted sequence idle -> valve -> tilt -> melt -> icicles -> calm -> freed never throws and respects invariants", () => {
  allObjects.length = 0;
  const ctx = makeCtx(1);
  const m = new Baluster3D(ctx);
  const maxTris = m.debug().maxTriangles;
  const checkBudget = () => { const v = visibleTriangles(ctx.parent); assert.ok(v <= maxTris && v < 3000, "tris " + v); assert.equal(v, m.debug().triangles, "bookkeeping matches scene"); };
  const st = S();

  // idle: only column + hardware visible
  run(m, st, 1.5, 1 / 30, checkBudget);
  let d = m.debug();
  assert.equal(d.active, 0);
  assert.equal(d.poolVisible, false);
  assert.equal(d.fillQuantised <= 0, true);
  assert.equal(find("HeatShell")[0].enabled, false);
  assert.equal(find("Drop0")[0].enabled, false);

  // valve opens: wheel rotates monotonically (negative = opening), heat shell climbs with flow
  const angles = [];
  for (let v = 0; v <= 1.0001; v += 0.25) { st.valve = v; st.flow = v * 0.9; st.heat = v * 0.6; run(m, st, 0.6, 1 / 30, checkBudget); angles.push(m.debug().wheelAngle); }
  for (let i = 1; i < angles.length; i++) assert.ok(angles[i] < angles[i - 1], "wheel follows valve " + angles);
  const wheel = find("ValveWheel")[0];
  assert.ok(Math.abs(wheel.t.rot.angle - m.debug().wheelAngle) < 1e-9);
  d = m.debug();
  assert.ok(d.fill > 0.5 && find("HeatShell")[0].enabled, "shell filled");
  assert.ok(find("HeatFront")[0].enabled || d.fill > 0.992);

  // tilt right way + meltwater reaching the fire
  st.tilt = 0.6; st.melt = 0.8; st.water = 0.8; st.heat = 0.8;
  run(m, st, 12, 1 / 30, checkBudget);
  d = m.debug();
  assert.ok(d.arrivals > 3, "droplets reach the fire: " + d.arrivals);
  assert.ok(d.active > 5 && d.active <= 40);
  assert.ok(d.poolLevel > 0.3 && d.poolVisible, "pool accumulates");
  const poolBefore = d.poolLevel;

  // icicles: droplets freeze mid-run into ice beads
  st.icicles = 0.95;
  let frozenSeen = 0;
  run(m, st, 8, 1 / 30, () => { frozenSeen = Math.max(frozenSeen, m.debug().frozen); checkBudget(); });
  assert.ok(frozenSeen > 0, "beads froze");
  const iceMesh = find("Drop0").concat(find("Drop1"), find("Drop2"), find("Drop3"), find("Drop4"), find("Drop5"), find("Drop6"), find("Drop7"))
    .filter(o => o.enabled).map(o => o.visual.mesh);
  assert.ok(new Set(allObjects.filter(o => o.visual && o.name.startsWith("Drop")).map(o => o.visual.mesh)).size <= 2, "two shared droplet meshes");
  void iceMesh;
  // thaw again when the icicle pressure drops
  st.icicles = 0; run(m, st, 6, 1 / 30, checkBudget);
  assert.equal(m.debug().frozen, 0, "beads thaw when icicles stop");

  // crackStage latches up and never heals
  st.crackStage = 3; run(m, st, 0.3);
  st.crackStage = 1; run(m, st, 0.3);
  assert.equal(m.debug().crackLatch, 3);
  st.crackStage = 4; run(m, st, 0.1);
  st.crackStage = 0; run(m, st, 0.1);
  assert.equal(m.debug().crackLatch, 4);

  // calm: pool stays (never drains below the calm floor immediately)
  st.calm = true; st.fire = 0.2; st.water = 0.9; st.tilt = 0.5;
  run(m, st, 4, 1 / 30, checkBudget);
  assert.ok(m.debug().poolLevel >= poolBefore - 1e-6, "pool keeps filling");

  // freed latches; droplets wind down; shell completes; pool persists
  st.freed = true; run(m, st, 0.2);
  st.freed = false; st.water = 0; st.melt = 0; st.flow = 0;
  run(m, st, 6, 1 / 30, checkBudget);
  d = m.debug();
  assert.equal(d.freed, true, "freed latch holds even if the state flips back");
  assert.equal(d.active, 0, "droplets gone after freed");
  assert.ok(d.fill > 0.99, "channel stays full once freed");
  assert.ok(d.poolVisible, "pool persists once freed");
  assert.equal(d.crackLatch, 4);
  m.destroy();
  assert.equal(find("Baluster3D")[0].destroyed, true);
  m.update(S(), 1 / 30); // no throw after destroy
});

test("wrong-way tilt: droplets never reach the fire; right-way tilt: they do", () => {
  allObjects.length = 0;
  const wrong = new Baluster3D(makeCtx(1));
  run(wrong, S({ tilt: -0.8, melt: 0.9, water: 0.9 }), 15);
  assert.equal(wrong.debug().arrivals, 0);
  assert.ok(wrong.debug().maxProgress < 0.35, "stalls near the top: " + wrong.debug().maxProgress);
  assert.ok(wrong.debug().active > 0, "but they still drip");
  assert.equal(wrong.debug().poolLevel > 0.05, true, "state.water still fills the pool (engine decides)");
  const right = new Baluster3D(makeCtx(1));
  run(right, S({ tilt: 0.7, melt: 0.9, water: 0.9 }), 15);
  assert.ok(right.debug().arrivals > 5);
  // middling tilt: partial reach
  const mid = new Baluster3D(makeCtx(1));
  run(mid, S({ tilt: 0.05, melt: 0.9, water: 0.9 }), 15);
  assert.ok(mid.debug().maxProgress > 0.3 && mid.debug().maxProgress <= 1, "partial reach " + mid.debug().maxProgress);
});

test("no water, no tilt: nothing drips; hidden module is inert but latches", () => {
  allObjects.length = 0;
  const m = new Baluster3D(makeCtx(1));
  run(m, S({ tilt: 0.5 }), 3);
  assert.equal(m.debug().active, 0);
  m.setVisible(false);
  assert.equal(find("Baluster3D")[0].enabled, false);
  run(m, S({ tilt: 0.5, melt: 1, water: 1, crackStage: 2, freed: true }), 1);
  assert.equal(m.debug().active, 0, "hidden => nothing simulated");
  assert.equal(m.debug().crackLatch, 2);
  assert.equal(m.debug().freed, true);
  m.setVisible(true);
  assert.equal(find("Baluster3D")[0].enabled, true);
  run(m, S(), 0.2);
  // burst-out: root grows from the page (z scale starts near 0 then reaches 1)
  const root = find("Baluster3D")[0];
  assert.ok(root.t.scale.z > 0.05);
  run(m, S(), 2);
  assert.ok(Math.abs(root.t.scale.z - 1) < 0.02, "settles at full height " + root.t.scale.z);
});

test("robust to NaN / out-of-range input, odd dt, and a different cm scale; droplets stay near the column", () => {
  allObjects.length = 0;
  const cm = 0.1;
  const m = new Baluster3D(makeCtx(cm));
  const bad = { t: NaN, valve: NaN, tilt: 9, heat: -3, flow: 7, fire: NaN, frost: 2, crack: -1, crackStage: 99, melt: Infinity, water: 5, icicles: NaN, calm: true, icePull: 2, freed: false };
  assert.doesNotThrow(() => { for (let i = 0; i < 60; i++) m.update(bad, i % 7 === 0 ? 0 : i % 5 === 0 ? 5 : 1 / 60); });
  assert.equal(m.debug().crackLatch, 4);
  run(m, S({ tilt: 0.6, melt: 0.8, water: 0.8, valve: 1, flow: 1 }), 6);
  // droplets along the path never exceed the column height (8.4 cm + arc apex) in local units
  const maxZ = Math.max(...allObjects.filter(o => o.name.startsWith("Drop") && o.enabled).map(o => o.t.pos.z));
  assert.ok(maxZ <= 11.5 * cm, "droplet height ok " + maxZ / cm + " cm");
  assert.ok(m.debug().triangles < 3000);
  // column stands ~8.4cm tall in local units
  const col = find("Column")[0].visual.mesh.builder.verts;
  let zmax = 0; for (let i = 2; i < col.length; i += 5) zmax = Math.max(zmax, col[i]);
  assert.ok(Math.abs(zmax - 8.4 * cm) < 1e-6, "column height " + zmax / cm);
});

test("steady state allocates no new meshes/textures/materials per frame, and shell rebuilds only on quantised change", () => {
  allObjects.length = 0;
  const m = new Baluster3D(makeCtx(1));
  const st = S({ valve: 1, flow: 1, heat: 1, tilt: 0.6, melt: 0.8, water: 0.8 });
  run(m, st, 6);
  const before = { mesh: meshCreated, tex: texCreated, mat: matCreated, objs: allObjects.length };
  const shell = find("HeatShell")[0].visual.mesh.builder;
  const snapshot = shell.verts.slice();
  run(m, st, 6);
  assert.deepEqual({ mesh: meshCreated, tex: texCreated, mat: matCreated, objs: allObjects.length }, before);
  assert.deepEqual(shell.verts, snapshot, "full, steady shell is not rebuilt");
});
