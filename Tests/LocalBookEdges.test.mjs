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

// ---------------------------------------------------------------- allocation-free rewrite == HEAD
const HEAD = await import("./reference/edgesnap-head/LocalBookEdges.ts");

test("scratch-buffer estimatePageEdges / pageSignature / findSpine / imageGrid give HEAD's exact outputs", () => {
  let seed = 11;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let found = 0;
  // Mixed sizes in a shuffled order, so a grown scratch buffer is reused by smaller frames.
  for (let t = 0; t < 60; t++) {
    const w = 40 + Math.floor(r() * 120), h = 40 + Math.floor(r() * 104);
    const s = { cx: .35 + r() * .3, cy: .35 + r() * .3, wd: .3 + r() * .5, ht: .3 + r() * .5, th: (r() - .5) * 1.4 };
    const gray = new Float32Array(w * h);
    const c = Math.cos(s.th), sn = Math.sin(s.th);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x / w - s.cx, dy = y / h - s.cy, u = dx * c + dy * sn, v = -dx * sn + dy * c;
      gray[y * w + x] = (Math.abs(u) < s.wd / 2 && Math.abs(v) < s.ht / 2 ? 205 - 55 * Math.exp(-u * u / .0003) : 85) +
        (r() - .5) * 16 + ((x * 7 + y * 13) % 11 < 2 ? -40 : 0);
    }
    for (const scoped of [false, true]) {
      const a = edges.estimatePageEdges(gray, w, h, scoped), b = HEAD.estimatePageEdges(gray, w, h, scoped);
      assert.deepEqual(a, b, `frame ${t} (${w}x${h}, scoped ${scoped})`);
      if (a) found++;
    }
    const sample = (u, v) => gray[Math.min(h - 1, Math.max(0, Math.round(v * (h - 1)))) * w + Math.min(w - 1, Math.max(0, Math.round(u * (w - 1))))];
    const q = [{ x: s.cx - s.wd / 2, y: s.cy - s.ht / 2 }, { x: s.cx + s.wd / 2, y: s.cy - s.ht / 2 },
      { x: s.cx - s.wd / 2, y: s.cy + s.ht / 2 }, { x: s.cx + s.wd / 2, y: s.cy + s.ht / 2 }];
    assert.deepEqual(Array.from(edges.pageSignature(sample, q)), Array.from(HEAD.pageSignature(sample, q)));
    assert.deepEqual(edges.findSpine(sample, q), HEAD.findSpine(sample, q));
    const reuse = new Float32Array(144 * 144).fill(-1);
    assert.deepEqual(Array.from(edges.imageGrid(w * 3, h * 3, sample, reuse).gray), Array.from(HEAD.imageGrid(w * 3, h * 3, sample).gray));
    for (const [u, v] of [[0, 0], [.3, .7], [1, 1]]) {
      const m = edges.mapQuad(q, u, v);
      assert.equal(edges.mapQuadX(q, u, v), m.x);
      assert.equal(edges.mapQuadY(q, u, v), m.y);
    }
  }
  assert.ok(found > 40, `the frames exercise real detections (${found})`);
});

test("findSpine's early exits (share out of reach / cannot beat the best) give HEAD's exact answers, spines included", () => {
  let seed = 21;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let spines = 0, none = 0;
  for (let t = 0; t < 120; t++) {
    const g0 = .35 + r() * .3, tilt = (r() - .5) * .12, depth = r() < .2 ? 0 : 5 + r() * 60, width = .004 + r() * .012;
    const dashes = [];
    if (r() < .7) for (let row = .24; row < .78; row += .03 + r() * .02) for (let x = .23; x < .77; x += .02 + r() * .03) dashes.push({ x, y: row, w: .006 + r() * .014 });
    const decoyX = r() < .3 ? .3 + r() * .4 : null, decoyRows = r();
    const table = 50 + r() * 60, paper = 180 + r() * 60, noiseAmp = r() * 12;
    const sample = (x, y) => {
      if (x < .2 || x > .8 || y < .2 || y > .8) return table;
      let l = paper;
      const g = x - (g0 + tilt * (y - .5));
      l -= depth * Math.exp(-(g * g) / (2 * width * width));
      for (const d of dashes) if (Math.abs(y - d.y) < .004 && x >= d.x && x <= d.x + d.w) l -= 90;
      if (decoyX !== null && Math.abs(x - decoyX) < .004 && y < .2 + .6 * decoyRows) l -= 80;
      return l + noiseAmp * Math.sin(x * 977 + y * 613);
    };
    const pad = r() * .12;
    const crop = [{ x: .2 - pad, y: .2 - pad * .5 }, { x: .8 + pad * r(), y: .2 - pad * .5 }, { x: .2 - pad, y: .8 + pad * .3 }, { x: .8 + pad * r(), y: .8 + pad * .3 }];
    const a = edges.findSpine(sample, crop), b = HEAD.findSpine(sample, crop);
    assert.deepEqual(a, b, `image ${t}`);
    if (a) spines++; else none++;
  }
  assert.ok(spines >= 40 && none >= 10, `both outcomes covered (${spines} spines, ${none} without)`);
});
