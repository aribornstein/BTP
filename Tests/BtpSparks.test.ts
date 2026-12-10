// The book's particle effects (Assets/BookPages/Scripts/Btp/BtpSparks.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { SparkField, sparkFade } from "../Assets/BookPages/Scripts/Btp/BtpSparks.ts";

/** A repeatable random sequence. */
function seeded(seed = 7): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const origin = { x: 0, y: 0, z: 0 };

test("a mote flares in, then fades and shrinks to nothing", () => {
  assert.equal(sparkFade(0).glow, 0);
  assert.ok(sparkFade(0.08).glow > 0.99);
  assert.ok(sparkFade(0.5).glow > 0 && sparkFade(0.5).glow < 1);
  assert.deepEqual(sparkFade(1), { glow: 0, size: 0 });
  assert.ok(sparkFade(0.9).size < sparkFade(0.1).size);
});

test("a burst flies out, mostly up off the page, then falls and dies", () => {
  const field = new SparkField(32, seeded());
  field.burst(origin, 16, 1);
  assert.equal(field.liveCount, 16);
  // Leaning up: the average launch is along the page normal (y here).
  const upward = field.parts.filter((s) => s.alive).reduce((a, s) => a + s.vel.y, 0) / 16;
  assert.ok(upward > 5, "average up speed " + upward);
  for (let i = 0; i < 10; i++) field.step(0.03);
  const spread = Math.max(...field.parts.filter((s) => s.alive).map((s) => Math.hypot(s.pos.x, s.pos.z)));
  assert.ok(spread > 1, "it spreads out");
  for (let i = 0; i < 100; i++) field.step(0.03);
  assert.equal(field.liveCount, 0, "all gone after their life");
});

test("a fountain rises well above the page before falling back", () => {
  const field = new SparkField(8, seeded(3));
  field.fountain(origin, 1);
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    field.step(1 / 60);
    if (field.parts[0].alive) peak = Math.max(peak, field.parts[0].pos.y);
  }
  assert.ok(peak > 8, "peak " + peak);
});

test("a trail mote stays near where it was left", () => {
  const field = new SparkField(4, seeded(5));
  field.trail({ x: 10, y: 2, z: -3 }, 1);
  for (let i = 0; i < 20; i++) field.step(0.02);
  const s = field.parts.find((p) => p.alive)!;
  assert.ok(Math.hypot(s.pos.x - 10, s.pos.y - 2, s.pos.z + 3) < 1.5);
});

test("a full pool recycles its oldest mote instead of dropping new ones", () => {
  const field = new SparkField(4, seeded(9));
  field.burst(origin, 4, 1);
  field.step(0.2);
  field.trail({ x: 50, y: 0, z: 0 }, 1);
  assert.equal(field.liveCount, 4);
  assert.ok(field.parts.some((s) => s.alive && s.pos.x === 50 && s.age === 0), "the new mote is there");
  field.clear();
  assert.equal(field.liveCount, 0);
});
