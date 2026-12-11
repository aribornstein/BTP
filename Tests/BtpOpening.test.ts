// BtpOpening with a minimal Lens API mock: run with node --test Tests/
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Lens resolves extensionless imports; Node does not. Retry with .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return nextResolve(specifier + ".ts", context);
      throw e;
    }
  },
});

class V3 {
  x: number; y: number; z: number;
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  sub(o: V3) { return new V3(this.x - o.x, this.y - o.y, this.z - o.z); }
  add(o: V3) { return new V3(this.x + o.x, this.y + o.y, this.z + o.z); }
  get length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { const l = this.length || 1; return new V3(this.x / l, this.y / l, this.z / l); }
  uniformScale(s: number) { return new V3(this.x * s, this.y * s, this.z * s); }
  cross(o: V3) { return new V3(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x); }
  static up() { return new V3(0, 1, 0); }
  static right() { return new V3(1, 0, 0); }
  static forward() { return new V3(0, 0, 1); }
}
class V4 { x: number; y: number; z: number; w: number; constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } get r() { return this.x; } get g() { return this.y; } get b() { return this.z; } get a() { return this.w; } }
class V2 { x: number; y: number; constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
const Q = { angleAxis: (a: number, v: V3) => ({ a, v }), lookAt: (f: V3, u: V3) => ({ f, u }) };
let objs: any[] = [];
const mats: any[] = [];
function mkMat() { const m: any = { mainPass: { baseColor: new V4(), twoSided: false } }; m.clone = () => { const c = mkMat(); mats.push(c); return c; }; return m; }
function mkObj(name: string): any {
  const tr: any = { pos: new V3(), rot: null, scl: new V3(1, 1, 1) };
  const o: any = { name, enabled: true, parent: null, children: [], comps: [], destroyed: false };
  o.setParent = (p: any) => { o.parent = p; p.children.push(o); };
  o.getTransform = () => ({
    setLocalPosition: (v: V3) => { for (const k of ["x", "y", "z"]) assert.ok(Number.isFinite((v as any)[k]), name + " pos NaN"); tr.pos = v; },
    setLocalRotation: (q: any) => { tr.rot = q; },
    setLocalScale: (v: V3) => { for (const k of ["x", "y", "z"]) assert.ok(Number.isFinite((v as any)[k]), name + " scale NaN"); tr.scl = v; },
    setWorldPosition() {}, setWorldRotation() {}, setWorldScale() {},
  });
  o.tr = tr;
  o.createComponent = () => { const c: any = {}; o.comps.push(c); return c; };
  o.getComponent = () => o.comps[0];
  o.destroy = () => { o.destroyed = true; };
  objs.push(o);
  return o;
}
class MB { topology: any; indexType: any; updateMesh() {} getMesh() { return {}; } appendVerticesInterleaved() {} appendIndices() {} }
Object.assign(globalThis, { vec3: V3, vec4: V4, vec2: V2, quat: Q, print: () => {}, MeshBuilder: MB, MeshTopology: { Triangles: 0 }, MeshIndexType: { UInt16: 0 }, global: { scene: { createSceneObject: mkObj } } });
const { BtpOpening } = await import("../Assets/BookPages/Scripts/Btp/BtpOpening.ts");

const frame: any = { toWorld: (x: number, y: number, h: number) => new V3(x * 0.03, h, y * 0.03) };

test("opening runs 10 s, shows parts, and ends hidden", () => {
  objs = [];
  const root = mkObj("root");
  const o = new BtpOpening(root, mkMat());
  o.place(frame);
  o.start();
  assert.equal(o.isActive(), true);
  let sawCurtain = false, sawHat = false, sawBird = false;
  for (let i = 0; i < 700; i++) {
    o.update(1 / 60);
    const on = (n: string) => objs.find((x) => x.name === n).enabled;
    sawCurtain ||= on("CurtainL");
    sawHat ||= on("Bowler");
    sawBird ||= on("SkyBird");
  }
  assert.ok(sawCurtain && sawHat && sawBird);
  assert.equal(o.isActive(), false);
  assert.equal(objs.find((x) => x.name === "BtpOpening").enabled, false);
});

test("curtains face the viewer (not a 1-unit sliver) and bird stays finite with NaN dt", () => {
  objs = [];
  const o = new BtpOpening(mkObj("root"), mkMat());
  o.start();
  o.update(NaN);
  for (let i = 0; i < 150; i++) o.update(1 / 30);
  const c = objs.find((x) => x.name === "CurtainL");
  assert.ok(c.tr.rot && c.tr.scl.z === 600);
});

test("dismiss fades out within ~0.3 s and works without a material", () => {
  objs = [];
  const o = new BtpOpening(mkObj("root"), null);
  o.setTarget(600, 200);
  o.start();
  o.update(0.5);
  o.dismiss();
  o.update(0.1);
  assert.equal(o.isActive(), true);
  o.update(0.1);
  o.update(0.1);
  assert.equal(o.isActive(), false);
  o.destroy();
});
