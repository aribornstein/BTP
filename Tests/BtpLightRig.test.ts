// Smoke test for BtpLightRig with a minimal Lens API mock. Run: node --test Tests/BtpLightRig.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("../tools/ff-preview/ts-loader.mjs", import.meta.url);

class V {
  x: number; y: number; z: number;
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  add(o: V) { return new V(this.x + o.x, this.y + o.y, this.z + o.z); }
  uniformScale(k: number) { return new V(this.x * k, this.y * k, this.z * k); }
  static one() { return new V(1, 1, 1); }
}
class V4 {
  x: number; y: number; z: number; w: number;
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
}
const G: any = globalThis;
G.vec3 = V; G.vec4 = V4; G.print = () => {};
let anyNaN = false;
const chk = (...n: number[]) => { if (n.some((v) => !Number.isFinite(v))) anyNaN = true; };
const mkTr = () => ({ setWorldPosition: (v: V) => chk(v.x, v.y, v.z), setWorldRotation() {}, setWorldScale: (v: V) => chk(v.x, v.y, v.z), setLocalPosition() {}, setLocalScale() {} });
const mkObj = (): any => { const tr = mkTr(); return { enabled: true, setParent() {}, getTransform: () => tr, createComponent: () => ({}), destroy() {} }; };
G.global = G;
G.scene = { createSceneObject: mkObj };
class Mat { mainPass: any = { baseColor: null }; clone() { return new Mat(); } }
G.MeshBuilder = class { topology: any; indexType: any; appendVerticesInterleaved() {} appendIndices() {} updateMesh() {} getMesh() { return {}; } };
G.MeshTopology = { Triangles: 0 }; G.MeshIndexType = { UInt16: 0 };

const { BtpLightRig } = await import("../Assets/BookPages/Scripts/Btp/BtpLightRig.ts");

const frame: any = { valid: true, flatRot: {}, cmPerUnitX: 0.03, cmPerUnitY: 0.03, propScale: 1, toWorld: (x: number, y: number, h: number) => new V(x, y, h) };

test("light rig updates, fades levels, hides on invalid frame, survives bad input", () => {
  const parent = mkObj();
  const rig = new BtpLightRig(parent, new Mat() as any);
  rig.setLevel(2);
  for (let i = 0; i < 100; i++) rig.update(0.016, frame, 0.3, i * 0.016);
  rig.setLevel(99 as any);
  rig.update(NaN, frame, NaN, NaN);
  rig.update(0.016, { ...frame, valid: false }, 0, 1);
  rig.update(0.016, frame, 0, 2);
  const shadow = rig.createNegativeShadow(parent, "s", 5, 1);
  assert.ok(shadow);
  rig.destroy();
  assert.equal(anyNaN, false);
});
