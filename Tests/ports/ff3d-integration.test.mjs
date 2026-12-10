// Flame & Frost integration: engine.js rules -> FlameFrost3D -> the four real-3D modules, with in-file Lens stubs.
// Run from the repo root: node --test Tests/ports/*.test.mjs*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createRequire } from "node:module";

register("./lens-stub-loader.mjs", import.meta.url);
const rules = createRequire(import.meta.url)("../../storyboard/engine.js");

class vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class vec4 { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } }
class quat {
  constructor(w = 1, x = 0, y = 0, z = 0) { this.w = w; this.x = x; this.y = y; this.z = z; }
  static angleAxis(a, axis) { const s = Math.sin(a / 2); return new quat(Math.cos(a / 2), axis.x * s, axis.y * s, axis.z * s); }
}
const stats = { builders: 0, textures: 0, objects: [], printed: [] };
class MeshBuilder {
  constructor(layout) { this.stride = layout.reduce((n, l) => n + l.components, 0); this.v = []; this.indices = []; stats.builders++; }
  appendVerticesInterleaved(a) { for (const x of a) this.v.push(x); }
  setVertexInterleaved(i, a) { for (let k = 0; k < this.stride; k++) this.v[i * this.stride + k] = a[k]; }
  appendIndices(a) { for (const x of a) this.indices.push(x); }
  eraseVertices(from, to) { this.v.splice(from * this.stride, (to - from) * this.stride); }
  eraseIndices(from, to) { this.indices.splice(from, to - from); }
  getIndicesCount() { return this.indices.length; }
  getVerticesCount() { return this.v.length / this.stride; }
  updateMesh() {}
  getMesh() { return { builder: this }; }
}
const ProceduralTextureProvider = {
  createWithFormat(w, h) {
    stats.textures++;
    return { w, h, control: { setPixels(x, y, ww, hh, data) { assert.equal(data.length, ww * hh * 4); } } };
  },
};
class Transform {
  constructor() { this.pos = new vec3(); this.rot = new quat(); this.scale = new vec3(1, 1, 1); }
  setLocalPosition(v) { this.pos = new vec3(v.x, v.y, v.z); }
  setLocalRotation(q) { this.rot = q; }
  setLocalScale(v) { this.scale = new vec3(v.x, v.y, v.z); }
}
class SceneObject {
  constructor(name) { this.name = name; this.enabled = true; this.layer = 3; this.parent = null; this.children = []; this.t = new Transform(); this.comps = []; this.destroyed = false; stats.objects.push(this); }
  setParent(p) { this.parent = p; p.children.push(this); }
  getTransform() { return this.t; }
  createComponent(type) {
    assert.equal(type, "Component.RenderMeshVisual");
    const c = { mesh: null, mainMaterial: null, order: 0, setRenderOrder(o) { this.order = o; } };
    this.comps.push(c);
    return c;
  }
  destroy() { this.destroyed = true; this.children.forEach(c => c.destroy()); }
}
class Material {
  constructor() { this.mainPass = { baseTex: null, baseColor: new vec4(1, 1, 1, 1), blendMode: 0, depthWrite: true, twoSided: false }; }
  clone() { return new Material(); }
}
Object.assign(globalThis, {
  vec3, vec4, quat, MeshBuilder, ProceduralTextureProvider,
  MeshTopology: { Triangles: 0 }, MeshIndexType: { UInt16: 1 }, TextureFormat: { RGBA8Unorm: 3 },
  BlendMode: { Normal: 0, Add: 7 }, print: m => stats.printed.push(String(m)),
});
globalThis.global = globalThis;
globalThis.scene = { createSceneObject: name => new SceneObject(name) };

const { FlameFrost3D, makeLayout, mapState, FRAME_W, FRAME_H } = await import("../../Assets/BookPages/Scripts/FlameFrost/FlameFrost3D.ts");

const CROP = [{ x: -12, y: 8 }, { x: 12, y: 8 }, { x: -12, y: -8 }, { x: 12, y: -8 }];
const a = (id, value = 1) => ({ id, value });
const MODULES = 4;

function build(crop = CROP) {
  const pose = new SceneObject("pose");
  const ff = new FlameFrost3D(pose, new Material(), { atlas: true }, crop);
  return { pose, ff, root: pose.children[0] };
}

function finite(obj) {
  for (const b of stats.objects) for (const c of b.comps) {
    const mesh = c.mesh && c.mesh.builder;
    if (!mesh) continue;
    for (const x of mesh.v) assert.ok(Number.isFinite(x), "finite vertex data");
  }
}

test("layout maps Jo's 900 x 600 canvas pixels onto the canonical page frame", () => {
  const L = makeLayout();
  const px = (x, y) => L.toLocal(x / 900, 1 - y / 600, 0);
  assert.deepEqual([px(0, 0).x, px(0, 0).y], [-FRAME_W / 2, FRAME_H / 2]);
  assert.deepEqual([px(900, 600).x, px(900, 600).y], [FRAME_W / 2, -FRAME_H / 2]);
  assert.equal(L.toLocal(0.5, 0.5, 3).z, 3);
  assert.ok(L.anchors.fire.u > 0.5 && L.anchors.ice.u < 0.5 && L.anchors.frostWoman.u < 0.5 && L.anchors.flameWoman.u > 0.5);
  assert.equal(L.anchors.baluster.u, 0.5);
  assert.ok(L.anchors.baluster.v1 > L.anchors.baluster.v0);
});

test("root is fitted to the crop quad (identity for the default crop, scaled/rotated/moved otherwise)", () => {
  const { root, ff } = build();
  assert.equal(root.layer, 3);
  assert.deepEqual([root.t.pos.x, root.t.pos.y], [0, 0]);
  assert.ok(Math.abs(root.t.scale.x - 1) < 1e-9 && Math.abs(root.t.scale.y - 1) < 1e-9);
  ff.setCrop([{ x: 0, y: 10 }, { x: 0, y: -14 }, { x: 16, y: 10 }, { x: 16, y: -14 }]); // rotated a quarter turn, shifted
  assert.ok(Math.abs(root.t.pos.x - 8) < 1e-9 && Math.abs(root.t.pos.y + 2) < 1e-9);
  assert.ok(Math.abs(root.t.scale.x - 1) < 1e-9 && Math.abs(root.t.scale.y - 1) < 1e-9);
  assert.ok(Math.abs(root.t.rot.z - Math.sin(-Math.PI / 4)) < 1e-9);
});

test("a full Flame & Frost solve drives all four modules without errors", () => {
  stats.printed.length = 0;
  const { ff, root } = build();
  assert.ok(ff.active);
  assert.equal(root.children.length, MODULES, "one root object per module");
  let s = rules.initial(2);
  const act = action => { ({ state: s } = rules.reduce(2, s, action)); };
  const seen = { heat: 0, flow: 0, crackStage: 0, calm: false, freed: false };
  let sawFreed = false;
  const tick = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 30); i++) {
      const d = rules.derive(2, s);
      const st = mapState(0, s, d);
      seen.heat = Math.max(seen.heat, st.heat); seen.flow = Math.max(seen.flow, st.flow);
      seen.crackStage = Math.max(seen.crackStage, st.crackStage); seen.calm = seen.calm || st.calm;
      if (st.freed) sawFreed = true;
      ff.update(s, d, 1 / 30);
    }
  };
  tick(1.5);                         // spread opens, women unfold
  act(a("collar"));  tick(1);        // collars open the channel
  act(a("valve", 0.5)); tick(1);     // heat crosses the spine
  act(a("tilt", 0.45)); tick(1.5);   // heat climbs
  act(a("valve", 1)); tick(1.5);     // crack stages
  act({ id: "shard", placed: true }); act(a("aim", 0.8)); tick(1);
  act(a("tilt", 0.4)); tick(2);      // balanced: meltwater calms the flame
  assert.ok(rules.derive(2, s).loose, "casing is loose");
  assert.ok(rules.derive(2, s).calm, "flame is calmed");
  act(a("ice", 0.4)); tick(0.5);     // starts pulling
  act(a("ice", 1)); tick(0.5);
  assert.equal(rules.derive(2, s).solved, true, "the spread is solved");
  tick(8);                           // freed choreography plays out
  finite();
  assert.ok(seen.heat > 0.5 && seen.flow > 0.5 && seen.crackStage === 4 && seen.calm && sawFreed);
  assert.deepEqual(stats.printed.filter(p => /failed/.test(p)), [], "no module reported a failure");
  assert.ok(ff.active, "all modules survived the whole solve");
  ff.destroy();
  assert.equal(root.destroyed, true);
  assert.equal(ff.active, false);
  ff.update(s, rules.derive(2, s), 0.016); // harmless after destroy
});

test("mapState follows the rules and latches the freed win", () => {
  let s = rules.initial(2);
  let st = mapState(1, s, rules.derive(2, s));
  assert.equal(st.freed, false);
  assert.equal(st.valve, 0, "valve hidden behind the flame until the collars open");
  assert.ok(st.fire > 0.9 && st.frost > 0.9);
  for (const act of [a("collar"), a("valve", 0.5), a("tilt", 0.4), { id: "shard", placed: true }, a("valve", 1)]) ({ state: s } = rules.reduce(2, s, act));
  st = mapState(2, s, rules.derive(2, s));
  assert.ok(st.valve > 0.9 && st.tilt === 0.4 && st.heat > 0.5 && st.crackStage === 4);
  ({ state: s } = rules.reduce(2, s, a("ice", 1)));
  st = mapState(3, s, rules.derive(2, s));
  assert.equal(st.freed, true);
  assert.equal(st.icePull, 1);
  assert.equal(st.crackStage, 4);
  assert.ok(st.fire >= 0.05);
});

test("a module that throws is retired and the others keep running", () => {
  stats.printed.length = 0;
  const { ff } = build();
  const slots = ff.slots;
  let calls = 0;
  slots[2].module.update = () => { calls++; throw new Error("boom"); };
  const s = rules.initial(2), d = rules.derive(2, s);
  for (let i = 0; i < 5; i++) ff.update(s, d, 1 / 30);
  assert.equal(calls, 1, "retired after the first failure");
  assert.equal(stats.printed.filter(p => /boom/.test(p)).length, 1, "logged once");
  assert.ok(ff.active);
  ff.destroy();
});

test("a module whose constructor throws leaves the puzzle working", () => {
  stats.printed.length = 0;
  const pose = new SceneObject("pose");
  const bad = { clone() { throw new Error("no clone"); } };
  const ff = new FlameFrost3D(pose, bad, {}, CROP);
  assert.equal(ff.active, false, "nothing built, so the flat art must stay");
  assert.doesNotThrow(() => ff.update(rules.initial(2), rules.derive(2, rules.initial(2)), 0.016));
  assert.doesNotThrow(() => ff.destroy());
});
