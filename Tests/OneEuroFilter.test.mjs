// Run from the repo root: node --test Tests/OneEuroFilter.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);
const m = await import("../Assets/BookPages/Scripts/OneEuroFilter.ts");
const { OneEuroScalarFilter, OneEuroQuadFilter, OneEuroVec3Filter, dampFollow, dampFollowQuad } = m;

const P = { minCutoff: 1, beta: 0.02, dCutoff: 1 };
const DT = 1 / 60;
function rng(seed = 3) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5) * 2; }
const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

test("attenuates stationary jitter", () => {
  const r = rng(), f = new OneEuroScalarFilter(P);
  const raw = [], out = [];
  for (let i = 0; i < 600; i++) { const v = 0.5 * r(); raw.push(v); out.push(f.filter(v, DT)); }
  assert.ok(rms(out.slice(100)) < rms(raw.slice(100)) * 0.5);
});

test("low lag on fast ramp vs static low-cutoff filter", () => {
  const adaptive = new OneEuroScalarFilter({ minCutoff: 1, beta: 5, dCutoff: 1 });
  const stat = new OneEuroScalarFilter({ minCutoff: 1, beta: 0, dCutoff: 1 });
  let a = 0, s = 0, t = 0;
  for (let i = 0; i < 60; i++) { t = i * 2; a = adaptive.filter(t, DT); s = stat.filter(t, DT); }
  assert.ok(t - a < (t - s) * 0.5, `adaptive lag ${t - a} vs static ${t - s}`);
});

test("step converges faster with beta", () => {
  const adaptive = new OneEuroScalarFilter({ minCutoff: 1, beta: 5, dCutoff: 1 });
  const stat = new OneEuroScalarFilter({ minCutoff: 1, beta: 0, dCutoff: 1 });
  for (let i = 0; i < 30; i++) { adaptive.filter(0, DT); stat.filter(0, DT); }
  let a = 0, s = 0;
  for (let i = 0; i < 10; i++) { a = adaptive.filter(100, DT); s = stat.filter(100, DT); }
  assert.ok(a > s);
});

test("bad dt and NaN never corrupt state", () => {
  const f = new OneEuroScalarFilter(P);
  f.filter(1, DT);
  for (const dt of [0, -1, NaN, Infinity, 1e9]) {
    const v = f.filter(2, dt);
    assert.ok(Number.isFinite(v) && Number.isFinite(f.lastValue));
  }
  const before = f.lastValue;
  assert.equal(f.filter(NaN, DT), before);
  assert.equal(f.filter(Infinity, DT), before);
  assert.equal(f.lastValue, before);
  assert.ok(Number.isFinite(f.filter(3, DT)));
  // NaN first sample leaves it uninitialised
  const g = new OneEuroScalarFilter(P);
  g.filter(NaN, DT);
  assert.equal(g.lastValue, null);
  assert.equal(g.filter(5, DT), 5);
});

test("huge dt is clamped (no jump past target)", () => {
  const f = new OneEuroScalarFilter(P);
  f.filter(0, DT);
  const v = f.filter(10, 1e6);
  assert.ok(v > 0 && v <= 10);
});

test("reset snaps without stale velocity", () => {
  const f = new OneEuroScalarFilter({ minCutoff: 1, beta: 5, dCutoff: 1 });
  for (let i = 0; i < 30; i++) f.filter(i * 10, DT);
  f.reset(500);
  assert.equal(f.lastValue, 500);
  assert.equal(f.filter(500, DT), 500);
  assert.equal(f.filter(500, DT), 500);
  f.reset();
  assert.equal(f.lastValue, null);
  assert.equal(f.filter(7, DT), 7);
});

const Q = (o = 0) => [{ x: .2 + o, y: .2 }, { x: .8 + o, y: .2 }, { x: .2 + o, y: .8 }, { x: .8 + o, y: .8 }];

test("quad filter smooths all corners, preserves order, reset snaps", () => {
  const f = new OneEuroQuadFilter(P);
  assert.equal(f.current(), null);
  assert.deepEqual(f.filter(Q(), DT), Q());
  const out = f.filter(Q(0.1), DT);
  out.forEach((p, i) => { assert.ok(p.x > Q()[i].x && p.x < Q(0.1)[i].x); assert.equal(p.y, Q()[i].y); });
  const bad = Q(0.1); bad[2].x = NaN;
  const cur = f.current();
  assert.deepEqual(f.filter(bad, DT), cur);
  assert.deepEqual(f.current(), cur);
  f.reset(Q(0.5));
  assert.deepEqual(f.current(), Q(0.5));
  assert.deepEqual(f.filter(Q(0.5), DT), Q(0.5));
  f.reset();
  assert.equal(f.current(), null);
});

test("vec3 filter works and ignores NaN", () => {
  const f = new OneEuroVec3Filter(P);
  assert.equal(f.current(), null);
  assert.deepEqual(f.filter({ x: 1, y: 2, z: 3 }, DT), { x: 1, y: 2, z: 3 });
  const o = f.filter({ x: 2, y: 2, z: 3 }, DT);
  assert.ok(o.x > 1 && o.x < 2 && o.y === 2 && o.z === 3);
  const c = f.current();
  assert.deepEqual(f.filter({ x: NaN, y: 0, z: 0 }, DT), c);
  f.reset({ x: 9, y: 9, z: 9 });
  assert.deepEqual(f.current(), { x: 9, y: 9, z: 9 });
});

test("dampFollow is frame-rate independent", () => {
  const lambda = 12;
  const one = dampFollow(0, 1, lambda, 0.06);
  let four = 0;
  for (let i = 0; i < 4; i++) four = dampFollow(four, 1, lambda, 0.015);
  assert.ok(Math.abs(one - four) < 1e-12);
  assert.equal(dampFollow(3, 9, lambda, 0), 3);
  assert.equal(dampFollow(3, 9, lambda, NaN), 3);
  assert.equal(dampFollow(3, NaN, lambda, DT), 3);
  assert.ok(dampFollow(0, 1, lambda, 100) <= 1);
});

test("dampFollowQuad follows all corners", () => {
  const one = dampFollowQuad(Q(), Q(1), 10, 0.06);
  let four = Q();
  for (let i = 0; i < 4; i++) four = dampFollowQuad(four, Q(1), 10, 0.015);
  one.forEach((p, i) => { assert.ok(Math.abs(p.x - four[i].x) < 1e-12); assert.equal(p.y, Q()[i].y); });
});
