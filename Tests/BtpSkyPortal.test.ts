// BtpSkyPortal against a minimal Lens API mock: builds, animates without allocating, cleans up.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent("export async function resolve(s,c,n){try{return await n(s,c)}catch(e){if(s.startsWith(\".\"))return n(s+\".ts\",c);throw e}}"));

class V3 { x: number; y: number; z: number; constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } static right() { return new V3(1, 0, 0); } }
class V4 { x: number; y: number; z: number; w: number; constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } get r() { return this.x; } get g() { return this.y; } get b() { return this.z; } }
class Obj {
  children: Obj[] = []; parent: Obj | null = null; enabled = true; destroyed = false;
  pos = new V3(); scl = new V3(1, 1, 1); comps: any[] = [];
  name: string; constructor(name: string) { this.name = name; }
  setParent(p: Obj) { this.parent = p; p.children.push(this); }
  getChildrenCount() { return this.children.length; }
  getChild(i: number) { return this.children[i]; }
  getTransform() { const o = this; return { setLocalPosition(v: V3) { o.pos = v; }, setLocalRotation() {}, setLocalScale(v: V3) { o.scl = v; }, getWorldScale() { return new V3(2, 2, 2); } }; }
  createComponent() { const c: any = {}; this.comps.push(c); return c; }
  destroy() { this.destroyed = true; }
}
const g: any = globalThis;
g.vec3 = V3; g.vec4 = V4; g.quat = { angleAxis: () => ({}) };
g.isNull = (o: Obj) => !o || o.destroyed;
g.print = () => {};
g.global = g; g.scene = { createSceneObject: (n: string) => new Obj(n) };
g.MeshBuilder = class { appendVerticesInterleaved() {} appendIndices() {} updateMesh() {} getMesh() { return {}; } };
g.MeshTopology = { Triangles: 0 }; g.MeshIndexType = { UInt16: 0 };

const mat: any = { mainPass: {}, clone() { return { mainPass: {}, clone: this.clone }; } };

test("portal builds under props, animates, and clears", async () => {
  const { BtpSkyPortal } = await import("../Assets/BookPages/Scripts/Btp/BtpSkyPortal.ts");
  const root = new Obj("BtpBook");
  const egg = new Obj("Egg"); egg.setParent(root);
  const page = new Obj("PageRing"); page.setParent(root);
  const sp = new BtpSkyPortal(root as any, mat);
  sp.attachToSpread(root as any, 0);
  const portals = egg.children.filter((c) => c.name === "SkyPortal");
  assert.equal(portals.length, 1);
  assert.equal(page.children.length, 0);
  assert.equal(portals[0].scl.x, 0.5, "target world scale is cancelled");
  assert.equal(portals[0].children.length, 5, "frame, sky, 3 clouds");
  sp.update(0.016); sp.update(NaN); sp.update(5);
  const cloud = portals[0].children[2];
  assert.ok(Number.isFinite(cloud.pos.x) && cloud.scl.y > 0);
  sp.clear();
  assert.ok(portals[0].destroyed);
});

test("no matching props falls back to two insets on the root", async () => {
  const { BtpSkyPortal } = await import("../Assets/BookPages/Scripts/Btp/BtpSkyPortal.ts");
  const root = new Obj("BtpBook");
  const sp = new BtpSkyPortal(root as any, mat);
  sp.attachToSpread(root as any, 2);
  assert.equal(root.children.length, 2);
});
