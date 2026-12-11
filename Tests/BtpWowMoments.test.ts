// Run: node --test Tests/BtpWowMoments.test.ts   (Node 22.6+ strips the TypeScript types)
// Minimal Lens API mock: checks the beat spawns visible lit parts, stays finite, and cleans up.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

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

const G = globalThis as any;
G.vec3 ??= class {
  x: number; y: number; z: number;
  constructor(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; }
  add(o: any) { return new G.vec3(this.x + o.x, this.y + o.y, this.z + o.z); }
  get length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { const l = this.length || 1; return new G.vec3(this.x / l, this.y / l, this.z / l); }
};
G.vec4 ??= class { x: number; y: number; z: number; w: number; constructor(x: number, y: number, z: number, w: number) { this.x = x; this.y = y; this.z = z; this.w = w; } };
G.quat ??= { quatIdentity: () => ({}), lookAt: () => ({}) };
G.MeshTopology = { Triangles: 0 };
G.MeshIndexType = { UInt16: 0 };
G.MeshBuilder = class {
  topology = 0; indexType = 0;
  appendVerticesInterleaved() {} appendIndices() {} updateMesh() {} getMesh() { return {}; }
};
let live = 0;
function mkMat(): any { return { mainPass: { baseColor: null, twoSided: false }, clone: () => mkMat() }; }
function mkObj(): any {
  const tr: any = { pos: null, scl: null, setWorldPosition(p: any) { this.pos = { ...p }; }, setWorldScale(s: any) { this.scl = { ...s }; }, setWorldRotation() {} };
  live++;
  return { enabled: true, getTransform: () => tr, setParent() {}, destroy() { live--; }, tr, createComponent: () => ({}) };
}
G.global = G;
G.scene = { createSceneObject: () => mkObj() };
G.print = () => {};

const { BtpWowMoments } = await import("../Assets/BookPages/Scripts/Btp/BtpWowMoments.ts");

const V = G.vec3;
const frame: any = { valid: true, center: new V(0, 0, 0), across: new V(30, 0, 0), down: new V(0, 0, 20), normal: new V(0, 1, 0), propScale: 1 };

for (let level = 0; level < 5; level++) {
  test("wow beat level " + level, () => {
    live = 0;
    const w = new BtpWowMoments(mkObj(), mkMat());
    w.trigger(level, frame);
    assert.ok(live > 1, "spawned parts");
    for (let i = 0; i < 20; i++) w.update(0.1);
    const parts = (w as any).parts;
    assert.ok(parts.some((p: any) => p.obj.enabled), "something visible mid-beat");
    for (const p of parts) {
      if (!p.obj.tr.pos) continue;
      assert.ok(Number.isFinite(p.obj.tr.pos.x + p.obj.tr.pos.y + p.obj.tr.pos.z));
      assert.ok(p.obj.tr.scl.x > 0 && p.obj.tr.scl.y > 0 && p.obj.tr.scl.z > 0);
    }
    for (let i = 0; i < 40; i++) w.update(0.1);
    assert.equal((w as any).parts.length, 0, "cleaned up after the beat");
    assert.equal(live, 1, "all part objects destroyed (only root left)");
  });
}

test("no frame / invalid frame / no material spawns nothing", () => {
  live = 0;
  const w = new BtpWowMoments(mkObj(), mkMat());
  w.trigger(0);
  w.trigger(0, { ...frame, valid: false });
  w.trigger(0, { ...frame, propScale: NaN });
  assert.equal(live, 1);
  const n = new BtpWowMoments(mkObj(), null);
  n.trigger(0, frame);
  assert.equal(live, 2);
});

test("clear() removes a running beat", () => {
  live = 0;
  const w = new BtpWowMoments(mkObj(), mkMat());
  w.trigger(3, frame);
  w.clear();
  assert.equal(live, 1);
});
