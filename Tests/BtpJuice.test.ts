// Run: node --test Tests/BtpJuice.test.ts   (minimal Lens API mock; BtpPrims is stubbed)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

class V3 {
  x: number; y: number; z: number;
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  distance(o: V3) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); }
}
class Tr {
  p = new V3(); s = new V3(1, 1, 1);
  getWorldPosition() { return this.p; } setWorldPosition(v: V3) { this.p = v; }
  getLocalScale() { return this.s; } setLocalScale(v: V3) { this.s = v; } setWorldScale(v: V3) { this.s = v; }
}
class Obj {
  enabled = true; kids: Obj[] = []; destroyed = false; tr = new Tr(); rmv = true; name: string;
  constructor(name: string) { this.name = name; }
  getTransform() { return this.tr; } getChildrenCount() { return this.kids.length; } getChild(i: number) { return this.kids[i]; }
  getComponent() { return this.rmv ? {} : null; } destroy() { this.destroyed = true; }
}
const g: any = globalThis;
g.vec3 = V3;
g.vec4 = class { x: number; y: number; z: number; w: number; constructor(x = 0, y = 0, z = 0, w = 0) { this.x = x; this.y = y; this.z = z; this.w = w; } };
g.isNull = (o: any) => !o || o.destroyed;

const src = stripTypeScriptTypes(readFileSync(new URL("../Assets/BookPages/Scripts/Btp/BtpJuice.ts", import.meta.url), "utf8"))
  .replace(/import \{[^}]*\} from "\.\/BtpPrims";/, "")
  .replace("export class", "class");
const rings: Obj[] = [];
const meshObject = (n: string, parent: Obj) => { const o = new Obj(n); parent.kids.push(o); rings.push(o); return o; };
const { BtpJuice } = new Function("glowMaterial", "meshObject", "overlay", "setGlowK", "unitRing", src + "\nreturn { BtpJuice };")(
  () => ({}), meshObject, () => {}, () => {}, () => ({}));

function scene() {
  const root = new Obj("root"); const a = new Obj("egg"); const page = new Obj("PageLeft"); const mir = new Obj("mirrorFrame");
  root.kids.push(a, page, mir); root.rmv = false;
  return { root, a };
}

test("pick ignores page / mirror, finds the egg", () => {
  const { root, a } = scene();
  const j = new BtpJuice(root as any, {} as any);
  assert.equal(j.pick(root as any, new V3(0, 0, 0.2), 5), a);
});

test("release exactly undoes update; idle leaves the transform untouched", () => {
  const { root, a } = scene();
  a.tr.p = new V3(1, 2, 3); a.tr.s = new V3(2, 2, 2);
  const j = new BtpJuice(root as any, {} as any);
  j.setHovered(a as any);
  for (let i = 0; i < 20; i++) { j.release(); j.update(1 / 60); }
  assert.ok(a.tr.p.y > 2.3 && a.tr.s.x > 2.05);
  j.setHovered(null);
  j.release();
  assert.ok(Math.abs(a.tr.p.y - 2) < 1e-9 && Math.abs(a.tr.s.x - 2) < 1e-9);
  assert.ok(a.tr.p.x === 1 && a.tr.p.z === 3);
});

test("snap: ring spawned, pulse peaks near 1.12, cleans up; NaN safe", () => {
  const { root, a } = scene();
  const j = new BtpJuice(root as any, {} as any);
  let ticks = 0;
  j.triggerSnap(a as any, () => ticks++);
  assert.equal(ticks, 1); assert.equal(rings.length, 1);
  let peak = 0;
  for (let i = 0; i < 60; i++) { j.release(); j.update(1 / 60); peak = Math.max(peak, a.tr.s.x); }
  assert.ok(peak > 1.1 && peak < 1.14, "peak " + peak);
  j.release();
  assert.ok(Math.abs(a.tr.s.x - 1) < 1e-9); assert.ok(rings[0].destroyed);
  j.triggerBlocked(a as any, NaN, NaN); j.update(NaN); j.release();
  assert.ok(Number.isFinite(a.tr.p.x));
  j.clear();
});
