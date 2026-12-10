// Women3D (Flame & Frost pop-up women): builds with Lens stubs, runs a scripted puzzle and checks invariants.
// Run from the repo root: node --test Tests/ports/*.test.mjs*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lens-stub-loader.mjs", import.meta.url);

// ------------------------------------------------------------------ minimal Lens runtime stubs
class vec3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } }
class vec4 { constructor(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; } }
class quat { constructor(w, x, y, z) { this.w = w; this.x = x; this.y = y; this.z = z; } }
const created = [];
class Transform {
  constructor() { this.pos = [0, 0, 0]; this.rot = [1, 0, 0, 0]; this.scl = [1, 1, 1]; }
  // Lens copies value types on set; the module reuses scratch objects, so the stub must copy too.
  setLocalPosition(v) { this.pos = [v.x, v.y, v.z]; }
  setLocalRotation(q) { this.rot = [q.w, q.x, q.y, q.z]; }
  setLocalScale(v) { this.scl = [v.x, v.y, v.z]; }
}
class Pass {
  constructor() { this._color = [1, 1, 1, 1]; }
  set baseColor(c) { this._color = [c.x, c.y, c.z, c.w]; }
  get baseColor() { return new vec4(...this._color); }
}
class Material { constructor() { this.mainPass = new Pass(); } clone() { const m = new Material(); m.cloned = true; return m; } }
class Visual {
  constructor(owner) { this.owner = owner; this.mesh = null; this.mainMaterial = null; this.order = 0; }
  setRenderOrder(o) { this.order = o; }
}
class SceneObject {
  constructor(name) {
    this.name = name; this.enabled = true; this.layer = 1; this.parent = null; this.children = [];
    this.transform = new Transform(); this.components = []; this.destroyed = false; created.push(this);
  }
  setParent(p) { this.parent = p; p.children.push(this); }
  getTransform() { return this.transform; }
  createComponent(type) {
    assert.equal(type, "Component.RenderMeshVisual");
    const v = new Visual(this); this.components.push(v); return v;
  }
  destroy() { this.destroyed = true; this.children.forEach(c => c.destroy()); }
}
class MeshBuilder {
  constructor(layout) { this.layout = layout; this.verts = []; this.indices = []; this.updated = 0; }
  appendVerticesInterleaved(v) { this.verts.push(...v); }
  appendIndices(i) { this.indices.push(...i); }
  updateMesh() { this.updated++; }
  getMesh() { return { builder: this }; }
  getVerticesCount() { return this.verts.length / 5; }
  getIndicesCount() { return this.indices.length; }
}
const textures = [];
const ProceduralTextureProvider = {
  createWithFormat(w, h, format) {
    const writes = [];
    const tex = { w, h, format, writes, control: { setPixels(x, y, ww, hh, data) {
      assert.equal(data.length, ww * hh * 4); writes.push(data);
    } } };
    textures.push(tex);
    return tex;
  },
};
Object.assign(globalThis, {
  vec3, vec4, quat, MeshBuilder, ProceduralTextureProvider,
  MeshTopology: { Triangles: 0 }, MeshIndexType: { UInt16: 1 }, TextureFormat: { RGBA8Unorm: 3 },
  BlendMode: { Normal: 0, Add: 7 }, print: () => {},
});
globalThis.global = globalThis;
globalThis.scene = { createSceneObject: name => new SceneObject(name) };

const W = await import("../../Assets/BookPages/Scripts/FlameFrost/Women3D.ts");
const { Women3D, WOMEN, SEQ, pairs, smoothOutline, triangulate, signedArea, isSimple, unfoldEase, clipBelow, rimePixels,
  glowPixels, qRot, qAxis, qMul } = W;

// Jo's default 24 x 16 cm crop, 1 local unit = 1 cm, u/v across the whole spread.
function context() {
  const parent = new SceneObject("Art pose");
  return {
    parent, material: new Material(), atlas: { name: "FlameFrostAtlas" },
    layout: {
      toLocal: (u, v, h) => new vec3((u - .5) * 24, (v - .5) * 16, h),
      cm: 1, pageWidth: 12, pageHeight: 16,
      anchors: {
        fire: { u: .75, v: .9 }, ice: { u: .45, v: .42 }, baluster: { u: .5, v0: .05, v1: .72 },
        frostWoman: { u: .25, v: .5 }, flameWoman: { u: .75, v: .5 }, hands: { u: .5, v: .55 },
      },
    },
  };
}

function state(over) {
  return { t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0,
    icicles: 0, calm: false, icePull: 0, freed: false, ...over };
}

/** idle -> valve -> tilt -> melt -> icicles -> calm -> freed, 30 fps. Yields [state, dt]. */
function* script() {
  const dt = 1 / 30;
  let t = 0;
  const run = function* (seconds, f) {
    for (let k = 0; k < Math.round(seconds * 30); k++) { t += dt; yield [state({ t, ...f(k / (seconds * 30)) }), dt]; }
  };
  yield* run(2, () => ({ fire: 1, frost: 1 }));                                                   // idle
  yield* run(2, p => ({ valve: p, heat: .4 * p, flow: .5 * p, crack: .3 * p, crackStage: p > .5 ? 1 : 0, fire: .9 }));
  yield* run(2, p => ({ valve: 1, tilt: .6 * p, heat: .4 + .3 * p, flow: .8, crackStage: p > .6 ? 3 : 2, frost: 1 - .4 * p, fire: .85 }));
  yield* run(2, p => ({ valve: 1, tilt: .6, heat: .8, melt: .6, water: .5 * p, crackStage: p > .3 ? 4 : 3, frost: .5, fire: .8 - .4 * p, icePull: .5 * p }));
  yield* run(1, () => ({ valve: 1, tilt: .6, heat: .5, melt: .5, icicles: .5, crackStage: 2, frost: .55, fire: .5 })); // heat dropped: stage must not heal
  yield* run(1, () => ({ valve: 1, tilt: .2, heat: .5, melt: .5, water: .6, calm: true, crackStage: 4, frost: .45, fire: .3, icePull: 1 }));
  yield* run(8, () => ({ freed: true, calm: true, crackStage: 4, frost: 0, fire: .2, icePull: 1 }));
  yield* run(.5, () => ({ freed: false, crackStage: 0, frost: 0, fire: .2 }));                      // latch must hold
}

function compose(obj, p) {
  let v = p;
  for (let o = obj; o && o.name !== "Art pose"; o = o.parent) {
    const t = o.transform;
    v = qRot(t.rot, [v[0] * t.scl[0], v[1] * t.scl[1], v[2] * t.scl[2]]);
    v = [v[0] + t.pos[0], v[1] + t.pos[1], v[2] + t.pos[2]];
  }
  return v;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const find = (root, name) => {
  const out = [];
  const walk = o => { if (o.name === name) out.push(o); o.children.forEach(walk); };
  walk(root);
  return out[0];
};

// ------------------------------------------------------------------ pure geometry

test("every authored outline smooths to a simple polygon and ear-clips into n-2 area-preserving triangles", () => {
  for (const woman of WOMEN) {
    for (const outline of [...woman.layers.map(l => l.pts), woman.whole]) {
      const raw = pairs(outline);
      assert.ok(isSimple(raw), woman.name + " raw outline is simple");
      let p = smoothOutline(raw);
      assert.ok(isSimple(p));
      if (signedArea(p) < 0) p = p.slice().reverse();
      const tri = triangulate(p);
      assert.equal(tri.length, (p.length - 2) * 3);
      let area = 0;
      for (let i = 0; i < tri.length; i += 3) area += Math.abs(signedArea([p[tri[i]], p[tri[i + 1]], p[tri[i + 2]]]));
      assert.ok(Math.abs(area - signedArea(p)) / signedArea(p) < 1e-6, woman.name + " triangulation covers the outline exactly");
      assert.ok(raw.every(([x, y]) => x >= 0 && x <= 900 && y >= 0 && y <= 600));
    }
  }
});

test("unfold ease starts flat, snaps past 1 and rests at 1", () => {
  assert.equal(unfoldEase(0), 0);
  assert.equal(unfoldEase(1.2), 1);
  assert.equal(unfoldEase(9), 1);
  let peak = 0;
  for (let t = 0; t <= 1.2; t += .01) peak = Math.max(peak, unfoldEase(t));
  assert.ok(peak > 1.02 && peak < 1.1, "small pop-up overshoot");
});

test("triangle clipping and procedural textures", () => {
  const tri = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];
  assert.equal(clipBelow(tri, 3).length, 1);
  assert.equal(clipBelow(tri, -1).length, 0);
  const half = clipBelow(tri, 1);
  assert.ok(half.length >= 1 && half.every(t => t.every(p => p[1] <= 1 + 1e-9)));
  assert.equal(glowPixels().length, 64 * 64 * 4);
  const a = rimePixels(0), b = rimePixels(4);
  let bright = 0;
  for (let i = 3; i < a.length; i += 4) if (b[i] > a[i]) bright++;
  assert.ok(bright > 40, "crack stages draw fractures into the rime");
});

// ------------------------------------------------------------------ module behaviour

test("Women3D runs the full puzzle script with latching, choreography and budget", () => {
  const ctx = context();
  const women = new Women3D(ctx);
  const root = ctx.parent.children[0];
  assert.ok(root && root.name === "Women 3D");
  assert.equal(ctx.material.mainPass.baseTex, undefined, "base material is cloned, never mutated");
  assert.deepEqual(ctx.material.mainPass._color, [1, 1, 1, 1]);

  // Every mesh is valid; total under the Spectacles budget.
  let triangles = 0;
  created.filter(o => !o.destroyed).forEach(o => o.components.forEach(v => {
    if (!v.mesh) return;
    const b = v.mesh.builder;
    assert.equal(b.verts.length % 5, 0);
    assert.equal(b.indices.length % 3, 0);
    const n = b.verts.length / 5;
    assert.ok(n < 65535 && b.indices.every(i => Number.isInteger(i) && i >= 0 && i < n), o.name);
    for (let i = 0; i < b.verts.length; i += 5) {
      assert.ok([0, 1, 2].every(k => Number.isFinite(b.verts[i + k])), o.name + " finite");
      assert.ok(b.verts[i + 3] >= -1e-9 && b.verts[i + 3] <= 1 + 1e-9 && b.verts[i + 4] >= -1e-9 && b.verts[i + 4] <= 1 + 1e-9, o.name + " uv");
    }
    triangles += b.indices.length / 3;
  }));
  const stats0 = women.stats();
  assert.ok(stats0.triangles < 3000, "budget " + stats0.triangles);
  assert.ok(triangles < 3000);

  const frostFront = find(root, "Frost woman hair").components[0].mainMaterial;
  const flameFront = find(root, "Flame woman hair").components[0].mainMaterial;
  const frostPivot = find(root, "Frost woman");
  const rimeObj = find(root, "Frost woman rime");
  const ring = find(root, "Freedom bloom ring");
  const rimeTex = textures[textures.length - 1];
  const tips = women.stats().hands.length;
  assert.equal(tips, 2);

  let maxStage = 0, maxSeq = 0, sawRing = false, sawPetals = 0, sawRime = false, freedAt = -1, frame = 0;
  let holdErr = 0, flatChecked = false;
  const rimeWritesBefore = rimeTex.writes.length;
  for (const [s, dt] of script()) {
    women.update(s, dt);
    frame++;
    const st = women.stats();
    // crackStage latches.
    assert.ok(st.crackStage >= maxStage, "crack stage never heals");
    maxStage = st.crackStage;
    // Every transform stays finite.
    if (frame % 15 === 0) created.forEach(o => {
      const t = o.transform;
      assert.ok([...t.pos, ...t.rot, ...t.scl].every(Number.isFinite), o.name + " finite transform");
    });
    if (!flatChecked && s.t < .05) {
      // Pop-up starts essentially flat on the page.
      const r = frostPivot.transform.rot;
      assert.ok(Math.abs(r[0]) > .999, "flat at open");
      flatChecked = true;
    }
    if (!st.freed && s.t > 1.5) {
      holdErr = Math.max(holdErr, ...st.hands.map((h, i) => dist(h, st.holds[i])));
      assert.ok(frostFront.mainPass._color[2] >= frostFront.mainPass._color[0], "frost tint is cool");
    }
    if (st.rimeCoverage > 0 && rimeObj.enabled) sawRime = true;
    if (st.freed && freedAt < 0) freedAt = s.t;
    if (freedAt >= 0) {
      assert.ok(st.freed, "freed stays latched (even when the state later reports false)");
      assert.ok(st.sequence >= maxSeq);
      maxSeq = st.sequence;
      if (ring.enabled) sawRing = true;
      sawPetals = Math.max(sawPetals, root.children.filter(c => c.name.startsWith("Freedom petal") && c.enabled).length);
      assert.ok(st.visibleTriangles < 3000);
    }
  }
  assert.equal(maxStage, 4);
  assert.ok(holdErr < .35, "hands hold the baluster before freedom (" + holdErr.toFixed(3) + " cm)");
  assert.ok(sawRime, "rime encases the frost woman while frozen");
  assert.ok(rimeTex.writes.length > rimeWritesBefore, "crack stages written into the rime texture");
  assert.ok(freedAt > 0 && maxSeq > SEQ.end, "choreography ran to the end");
  assert.ok(sawRing, "bloom ring expanded");
  assert.ok(sawPetals >= 8, "petals spiralled (" + sawPetals + ")");

  const end = women.stats();
  // Settled ending: hands joined above the spine, effects retired, frost tint gone, both figures lifted.
  end.hands.forEach((h, i) => assert.ok(dist(h, end.meets[i]) < .35, "hand " + i + " reached " + dist(h, end.meets[i]).toFixed(3)));
  assert.ok(dist(end.hands[0], end.hands[1]) < 1.2, "hands meet");
  assert.equal(ring.enabled, false);
  assert.equal(root.children.filter(c => c.name.startsWith("Freedom petal") && c.enabled).length, 0);
  assert.equal(rimeObj.enabled, false, "rime shattered");
  assert.ok(Math.abs(frostFront.mainPass._color[0] - 1) < .01, "frost tint melted");
  assert.ok(flameFront.mainPass._color[2] > .95, "flame flicker settled");
  assert.ok(frostPivot.transform.pos[2] > 2, "risen ~3 cm then settled");

  // Independent check through the stub transform hierarchy: the arm's hand tip lands where stats() says.
  WOMEN.forEach((w, i) => {
    const arm = find(root, w.name + " arm");
    const front = arm.components[0].mesh.builder.verts;
    // Hand tip = arm vertex closest to the painted hand pixel, composed through pivot/arm transforms.
    let best = null;
    for (let k = 0; k < front.length; k += 5) {
      const p = compose(arm, [front[k], front[k + 1], front[k + 2]]);
      const d = dist(p, end.hands[i]);
      if (!best || d < best) best = d;
    }
    assert.ok(best < .6, w.name + " arm geometry reaches the reported hand (" + best.toFixed(3) + ")");
  });

  // Visibility + destroy.
  women.setVisible(false);
  assert.equal(root.enabled, false);
  women.setVisible(true);
  assert.equal(root.enabled, true);
  women.destroy();
  assert.ok(root.destroyed && root.children.every(c => c.destroyed));
  women.update(state({ t: 30, freed: true }), 1 / 30); // no-op, no throw
  women.destroy();
});

test("Women3D is deterministic and re-opening a solved spread shows the settled ending", () => {
  const run = () => {
    const w = new Women3D(context());
    for (const [s, dt] of script()) w.update(s, dt);
    return w.stats().hands.flat();
  };
  assert.deepEqual(run(), run());
  const w = new Women3D(context());
  w.update(state({ t: .02, freed: true, frost: 0 }), 1 / 30);
  assert.ok(w.stats().freed && w.stats().sequence >= SEQ.end);
  // A fresh unsolved opening (time runs backwards) clears latches.
  const v = new Women3D(context());
  v.update(state({ t: 5, crackStage: 3 }), 1 / 30);
  assert.equal(v.stats().crackStage, 3);
  v.update(state({ t: 0, crackStage: 0 }), 1 / 30);
  assert.equal(v.stats().crackStage, 0);
});

test("frost woman stands up out of the left page and the flame woman out of the right", () => {
  const ctx = context();
  const w = new Women3D(ctx);
  for (let t = 0; t <= 2; t += 1 / 30) w.update(state({ t }), 1 / 30);
  const root = ctx.parent.children[0];
  const frostHead = find(root, "Frost woman head"), flameHead = find(root, "Flame woman head");
  const top = (obj) => {
    const v = obj.components[0].mesh.builder.verts;
    let maxZ = -Infinity, sx = 0, n = 0;
    for (let k = 0; k < v.length; k += 5) { const p = compose(obj, [v[k], v[k + 1], v[k + 2]]); maxZ = Math.max(maxZ, p[2]); sx += p[0]; n++; }
    return { z: maxZ, x: sx / n };
  };
  const f = top(frostHead), g = top(flameHead);
  assert.ok(f.x < 0 && g.x > 0, "on their own pages");
  assert.ok(f.z > 3 && g.z > 3, "heads stand several cm off the page (" + f.z.toFixed(2) + ", " + g.z.toFixed(2) + ")");
  // Rotations are unit quaternions.
  const r = find(root, "Frost woman").transform.rot;
  assert.ok(Math.abs(Math.hypot(...r) - 1) < 1e-9);
  void qAxis; void qMul;
});

test("the page hollow hides Jo's flat painted women under the 3D figures (spread III only)", () => {
  const { hollowTint, HOLLOW_H_CM, HOLLOW_ORDER } = W;
  // Seamless at the start (the painting itself), a dark opaque cut-out once unfolded.
  assert.deepEqual(hollowTint(0), [1, 1, 1, 1]);
  const done = hollowTint(1);
  assert.equal(done[3], 1);
  assert.ok(done.slice(0, 3).every(c => c <= .12), "dark hollow " + done);
  // Above the base spread (z = 0), below Jo's lowest sprite floor (order 1 -> .018); before the base in draw order.
  assert.ok(HOLLOW_H_CM > 0 && HOLLOW_H_CM < .018);
  assert.ok(HOLLOW_ORDER < 0);
  const ctx = context();
  const w = new Women3D(ctx);
  for (let t = 0; t <= 2; t += 1 / 30) w.update(state({ t }), 1 / 30);
  const root = ctx.parent.children[0];
  for (const name of ["Frost woman page shadow", "Flame woman page shadow"]) {
    const visual = find(root, name).components[0];
    assert.equal(visual.order, HOLLOW_ORDER, name + " draws before the base spread");
    assert.equal(visual.mainMaterial.mainPass.depthWrite, true, name + " writes depth so the base cannot draw over it");
    const c = visual.mainMaterial.mainPass.baseColor;
    assert.equal(c.w, 1, name + " is opaque");
    assert.ok(c.x < .15 && c.y < .15 && c.z < .15, name + " is dark once unfolded");
    const v = visual.mesh.builder.verts;
    for (let k = 2; k < v.length; k += 5) assert.ok(Math.abs(v[k] - HOLLOW_H_CM) < 1e-9);
  }
});
