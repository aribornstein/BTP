// Pure-logic tests for the on-device page edge finder.
// Run from the repo root: node --test Tests/LocalBookEdges.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);
const edges = await import("../Assets/BookPages/Scripts/LocalBookEdges.ts");
const { estimatePageEdges, edgeThreshold, EDGE_SLOPES, validQuad, mapQuad, unmapQuad } = edges;

const W = 144, H = 108;

/** Renders a rotated, filled rectangle (the open book) onto a flat background. */
function scene({ cx = .5, cy = .5, w = .56, h = .5, degrees = 0, page = 200, table = 90,
                 stripe = null, noise = 0 } = {}) {
  const gray = new Float32Array(W * H);
  const t = degrees * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
  // Work in pixels so the rotation is a true rotation on screen.
  const pcx = cx * (W - 1), pcy = cy * (H - 1), hw = w * (W - 1) / 2, hh = h * (H - 1) / 2;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - .5);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - pcx, dy = y - pcy;
      const u = dx * cos + dy * sin, v = -dx * sin + dy * cos;
      let value = Math.abs(u) <= hw && Math.abs(v) <= hh ? page : table;
      if (stripe && Math.abs(u) <= hw * .9 && Math.abs(v - (-hh + stripe.inset * hh * 2)) <= 1) value = stripe.luma;
      gray[y * W + x] = value + noise * rand();
    }
  }
  const corner = (su, sv) => {
    const u = su * hw, v = sv * hh;
    return { x: (pcx + u * cos - v * sin) / (W - 1), y: (pcy + u * sin + v * cos) / (H - 1) };
  };
  return { gray, expected: [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)] };
}

function assertNear(quad, expected, tolerance) {
  assert.ok(quad, "expected a quad");
  quad.forEach((p, i) => {
    const d = Math.hypot(p.x - expected[i].x, p.y - expected[i].y);
    assert.ok(d <= tolerance, `corner ${i} off by ${d.toFixed(3)}: ${JSON.stringify(p)} vs ${JSON.stringify(expected[i])}`);
  });
}

test("slopes cover roughly +/-45 degrees", () => {
  assert.equal(EDGE_SLOPES.length, 13);
  assert.ok(Math.abs(EDGE_SLOPES[0] + 1) < 1e-9 && Math.abs(EDGE_SLOPES[12] - 1) < 1e-9);
});

test("threshold follows frame brightness and is clamped", () => {
  assert.equal(edgeThreshold(0, 0), 14);
  assert.equal(edgeThreshold(255, 100), 65);
  assert.ok(edgeThreshold(220, 2) < 65 && edgeThreshold(220, 2) > 30);
  assert.ok(edgeThreshold(40, 1) < edgeThreshold(200, 1));
});

test("finds an upright book", () => {
  const s = scene();
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .03);
});

test("finds a book tilted 35 degrees (was out of range at +/-27)", () => {
  const s = scene({ degrees: 35, w: .5, h: .44 });
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .04);
});

test("finds a book tilted -40 degrees", () => {
  const s = scene({ degrees: -40, w: .48, h: .42 });
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .04);
});

test("white book on a white table (low contrast) is still found", () => {
  const s = scene({ page: 228, table: 216, noise: 2 });
  // Old fixed cutoff (65) needed a ~16 level step; this one is 12.
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .03);
});

test("dim scene is still found", () => {
  const s = scene({ page: 52, table: 36, noise: 1 });
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .03);
});

test("prefers the outer page edge over a stronger printed line inside", () => {
  // Outer step 40 levels; inner dark print row is ~140 levels on both sides.
  const s = scene({ page: 150, table: 110, stripe: { inset: .12, luma: 10 } });
  assertNear(estimatePageEdges(s.gray, W, H), s.expected, .03);
});

test("flat frame returns null", () => {
  const gray = new Float32Array(W * H).fill(120);
  assert.equal(estimatePageEdges(gray, W, H), null);
});

test("mapQuad / unmapQuad round-trip and validQuad", () => {
  const q = [{ x: .2, y: .3 }, { x: .8, y: .25 }, { x: .25, y: .7 }, { x: .75, y: .75 }];
  const p = mapQuad(q, .3, .6);
  const back = unmapQuad(q, p);
  assert.ok(Math.abs(back.x - .3) < 1e-4 && Math.abs(back.y - .6) < 1e-4);
  assert.ok(validQuad(q, .01));
  assert.ok(!validQuad([q[0], q[1], q[3], q[2]], .01));
});

test("scoped crop search (Jo's crop-first flow) finds edges near the crop perimeter", () => {
  // A manual crop is a strong prior: the book fills most of the region of interest.
  const s = scene({ w: .8, h: .78, stripe: { inset: .3, luma: 60 } });
  assertNear(estimatePageEdges(s.gray, W, H, true), s.expected, .03);
});

test("scoped crop search rejects a small inner rectangle", () => {
  const s = scene({ w: .4, h: .4 });
  assert.equal(estimatePageEdges(s.gray, W, H, true), null);
});
