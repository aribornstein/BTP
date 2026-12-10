// Pure-logic tests for the procedural 3D book (geometry, grab strips, easing, double pinch).
// Run from "Jo - Book Template_1": node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lens-stub-loader.mjs", import.meta.url);
const book = await import("../Assets/BetweenTwoPages/Book3D.ts");
const { buildBook, bookSize, rimBoxes, clampLiftScale, ease, DoublePinch, PAGE_GAP, DEFAULT_LIFT_SCALE } = book;

const crop = [{ x: -12, y: 8 }, { x: 12, y: 8 }, { x: -12, y: -8 }, { x: 12, y: -8 }];

function points(group) {
  const out = [];
  for (let i = 0; i < group.positions.length; i += 3) {
    out.push({ x: group.positions[i], y: group.positions[i + 1], z: group.positions[i + 2] });
  }
  return out;
}

test("lift scale defaults to 1.6 and clamps to 1..3", () => {
  assert.equal(DEFAULT_LIFT_SCALE, 1.6);
  assert.equal(clampLiftScale(1.6), 1.6);
  assert.equal(clampLiftScale(0.2), 1);
  assert.equal(clampLiftScale(9), 3);
  assert.equal(clampLiftScale(NaN), 1.6);
});

test("ease is clamped, monotonic and symmetric", () => {
  assert.equal(ease(-1), 0);
  assert.equal(ease(2), 1);
  assert.ok(Math.abs(ease(.5) - .5) < 1e-9);
  let last = 0;
  for (let t = 0; t <= 1.0001; t += .05) { const v = ease(t); assert.ok(v >= last - 1e-12); last = v; }
});

test("book size has hardback proportions for a 24x16 crop", () => {
  const s = bookSize(crop);
  assert.ok(Math.abs(s.width - 24) < 1e-9 && Math.abs(s.height - 16) < 1e-9);
  assert.ok(s.page > .5 && s.page < 2.2);
  assert.ok(s.cover >= .18 && s.cover <= .45);
  assert.ok(s.spineDeep > s.cover);
});

test("every book part is non-empty, indexed in range and sits under the art plane", () => {
  const parts = buildBook(crop);
  for (const [name, g] of Object.entries(parts)) {
    assert.ok(g.indices.length > 0 && g.indices.length % 3 === 0, name);
    const count = g.positions.length / 3;
    assert.ok(count < 65535, name + " fits UInt16");
    assert.ok(g.indices.every(i => Number.isInteger(i) && i >= 0 && i < count), name + " indices");
    assert.ok(points(g).every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && p.z <= -PAGE_GAP + 1e-9),
      name + " stays below the page faces");
  }
});

test("boards overhang the pages and the spine bulges under them", () => {
  const s = bookSize(crop);
  const parts = buildBook(crop, s);
  const cover = points(parts.coverTop);
  const maxX = Math.max(...cover.map(p => p.x)), maxY = Math.max(...cover.map(p => p.y));
  assert.ok(maxX > 12 && maxY > 8, "lip beyond the page");
  const back = Math.min(...points(parts.coverBack).map(p => p.z));
  const spine = points(parts.spine);
  assert.ok(Math.min(...spine.map(p => p.z)) < back, "spine rounds below the boards");
  assert.ok(spine.every(p => Math.abs(p.x) <= s.spineWide + 1e-6), "spine hugs the gutter");
  const edges = points(parts.pageEdge);
  assert.ok(Math.min(...edges.map(p => p.x)) >= -12 - 1e-6 && Math.max(...edges.map(p => p.x)) <= 12 + 1e-6,
    "page block stays inside the crop");
});

test("grab strips surround the cover but leave the page faces free", () => {
  const s = bookSize(crop);
  const boxes = rimBoxes(crop, s);
  assert.equal(boxes.length, 4);
  for (const b of boxes) {
    // Distance from page centre to the inner face of each strip.
    const along = { x: Math.cos(b.angle), y: Math.sin(b.angle) };
    const normalDistance = Math.abs(-along.y * b.centre.x + along.x * b.centre.y);
    const inner = normalDistance - b.size.y / 2;
    const halfExtent = Math.abs(along.x) > .5 ? 8 : 12; // top/bottom vs left/right page half-size
    assert.ok(inner > halfExtent - 1, "strip reaches at most ~0.5cm over the page rim");
    assert.ok(inner + b.size.y > halfExtent + s.overhang, "strip covers the cover lip");
    assert.ok(b.centre.z + b.size.z / 2 <= .31, "strip top stays at the page plane");
  }
});

test("double pinch: two quick taps toggle, slow or held pinches do not", () => {
  const p = new DoublePinch();
  p.press(0); assert.equal(p.release(.1), false);
  p.press(.3); assert.equal(p.release(.4), true);
  // Held pinch is a grab, not a tap.
  p.press(1); assert.equal(p.release(2), false);
  p.press(2.1); assert.equal(p.release(2.2), false);
  // Too slow between taps.
  p.press(5); p.release(5.1); p.press(6); assert.equal(p.release(6.1), false);
  // Cancel (second hand) resets.
  p.press(8); p.release(8.1); p.press(8.2); p.cancel(); assert.equal(p.release(8.3), false);
});
