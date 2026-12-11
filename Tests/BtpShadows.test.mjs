// BtpShadows with a minimal Lens API mock: props found, pools/shadows follow, additive colors, cleanup.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { if (s.startsWith("./Btp") && !s.endsWith(".ts")) s += ".ts"; return n(s, c); }`
    )
);

class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class V4 { constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } }
globalThis.vec3 = V3;
globalThis.vec4 = V4;
globalThis.print = () => {};
globalThis.isNull = (o) => !o || o.destroyed === true;
globalThis.MeshTopology = { Triangles: 0 };
globalThis.MeshIndexType = { UInt16: 0 };
globalThis.MeshBuilder = class {
  appendVerticesInterleaved() {} appendIndices() {} updateMesh() {} getMesh() { return {}; }
  getVerticesCount() { return 0; }
};

class Obj {
  constructor(name) {
    this.name = name; this.children = []; this.parent = null; this.enabled = true; this.destroyed = false;
    this.comps = {}; this.pos = new V3(); this.scale = new V3(1, 1, 1);
    const self = this;
    this.tr = {
      getWorldPosition: () => new V3(self.pos.x, self.pos.y, self.pos.z),
      getInvertedWorldTransform: () => ({ multiplyPoint: (p) => new V3(p.x, p.y, p.z) }),
      setLocalPosition: (v) => { self.lpos = new V3(v.x, v.y, v.z); },
      setLocalScale: (v) => { self.lscale = new V3(v.x, v.y, v.z); },
    };
  }
  get isEnabledInHierarchy() { return this.enabled && !this.destroyed; }
  setParent(p) { this.parent = p; p.children.push(this); }
  getChildrenCount() { return this.children.length; }
  getChild(i) { return this.children[i]; }
  getTransform() { return this.tr; }
  getComponent(t) { return this.comps[t] || null; }
  createComponent(t) {
    const c = { mesh: null, mainMaterial: null, order: 0, setRenderOrder(n) { this.order = n; } };
    this.comps[t] = c; return c;
  }
  destroy() { this.destroyed = true; if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
}
globalThis.global = { scene: { createSceneObject: (n) => new Obj(n) } };
const mkMat = () => ({ mainPass: { baseColor: null, depthWrite: true, twoSided: false }, clone() { return mkMat(); } });
const prop = (parent, name, x, y, z) => {
  const o = new Obj(name); o.setParent(parent); o.createComponent("Component.RenderMeshVisual"); o.pos = new V3(x, y, z); return o;
};

const { BtpShadows } = await import("../Assets/BookPages/Scripts/Btp/BtpShadows.ts");

test("discovers props, skips page art/fx, builds additive (non-black) light shapes that follow the prop", () => {
  const root = new Obj("root");
  const sh = new BtpShadows(root, mkMat());
  const cage = prop(root, "cage", 2, 0, 1);
  prop(root, "PageArt", 0, 0, 0);
  prop(root, "SkyPortal", 0, 5, 0);
  sh.attachSpread(root, 0);
  const holder = root.children.find((c) => c.name === "BtpShadows");
  assert.equal(holder.children.length, 2);
  for (let i = 0; i < 60; i++) sh.update(0.016);
  const [pool, hole] = holder.children;
  assert.ok(pool.enabled && hole.enabled);
  assert.ok(Math.abs(pool.lpos.x - 2) < 1e-6 && pool.lpos.y > 0 && pool.lpos.y < 0.2);
  const mat = hole.getComponent("Component.RenderMeshVisual").mainMaterial;
  assert.ok(mat && mat.mainPass.depthWrite === false);
  const c = mat.mainPass.baseColor;
  assert.ok(Math.max(c.x, c.y, c.z) > 0.05, "visible on additive display");
  for (const k of ["x", "y", "z"]) assert.ok(Number.isFinite(hole.lpos[k]));
  cage.pos = new V3(5, 3, 1);
  for (let i = 0; i < 60; i++) sh.update(0.016);
  assert.ok(Math.abs(pool.lpos.x - 5) < 1e-6);
  assert.equal(cage.pos.x, 5, "prop untouched");
  cage.enabled = false;
  for (let i = 0; i < 60; i++) sh.update(0.016);
  assert.equal(pool.enabled, false);
});

test("non-finite dt is harmless; clear and destroy remove everything", () => {
  const root = new Obj("root");
  const sh = new BtpShadows(root, mkMat());
  prop(root, "statue", 0, 0, 0);
  sh.attachSpread(root, 1);
  sh.update(NaN);
  sh.attachSpread(root, 2);
  const holder = root.children.find((c) => c.name === "BtpShadows");
  assert.equal(holder.children.length, 2, "re-attach replaces, no leak");
  sh.destroy();
  assert.equal(holder.destroyed, true);
});

test("late-built props are found by retry; null base material makes no shapes", () => {
  const root = new Obj("root");
  const sh = new BtpShadows(root, mkMat());
  sh.attachSpread(root, 0);
  prop(root, "orb", 1, 0, 1);
  for (let i = 0; i < 40; i++) sh.update(0.05);
  assert.equal(root.children.find((c) => c.name === "BtpShadows").children.length, 2);
  const root2 = new Obj("r2");
  const s2 = new BtpShadows(root2, null);
  prop(root2, "orb", 0, 0, 0);
  s2.attachSpread(root2, 0);
  s2.update(0.016);
  assert.equal(root2.children[0].children.length, 0);
});
