// Spine (gutter) finding on synthetic open-book images.
// Run from the repo root: node --test Tests/BookSpine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const { findSpine, centerOnSpine, mapQuad } = await import("../Assets/BookPages/Scripts/LocalBookEdges.ts");

/** A seeded random so the "print" is the same on every run. */
function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/**
 * An open book on a darker table, as a luma sampler over image uv. The gutter is a soft
 * shadow along x = gutterAt(y); lines of "text" are short dark dashes in rows.
 */
function bookImage({ gutterAt = () => 0.5, gutterDepth = 45, text = true, decoyX = null, decoyRows = 0 } = {}) {
  const rand = rng(7);
  const dashes = [];
  if (text) {
    for (let row = 0.24; row < 0.78; row += 0.035) {
      for (let x = 0.23; x < 0.77; x += 0.02 + rand() * 0.03) dashes.push({ x, y: row, w: 0.008 + rand() * 0.012 });
    }
  }
  return (x, y) => {
    if (x < 0.2 || x > 0.8 || y < 0.2 || y > 0.8) return 70; // table
    let l = 215;
    const g = x - gutterAt(y);
    l -= gutterDepth * Math.exp(-(g * g) / (2 * 0.008 * 0.008));
    for (const d of dashes) if (Math.abs(y - d.y) < 0.004 && x >= d.x && x <= d.x + d.w) l -= 90;
    if (decoyX !== null && Math.abs(x - decoyX) < 0.004 && y < 0.2 + 0.6 * decoyRows) l -= 80;
    return l;
  };
}

const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }];

test("finds the gutter of a book cropped loosely on the left", () => {
  const crop = rect(0.05, 0.15, 0.85, 0.85);
  const spine = findSpine(bookImage(), crop);
  assert.ok(spine, "spine found");
  const expected = (0.5 - 0.05) / 0.8; // the gutter's position across the crop
  assert.ok(Math.abs(spine.top - expected) < 0.02, `top ${spine.top}`);
  assert.ok(Math.abs(spine.bottom - expected) < 0.02, `bottom ${spine.bottom}`);
});

test("centering on the spine trims the table off the wider side", () => {
  const crop = rect(0.05, 0.15, 0.85, 0.85);
  const spine = findSpine(bookImage(), crop);
  const q = centerOnSpine(crop, spine);
  // Symmetric about the gutter at x = 0.5, at the narrower (right) side's width.
  assert.ok(Math.abs((q[0].x + q[1].x) / 2 - 0.5) < 0.015);
  assert.ok(Math.abs((q[2].x + q[3].x) / 2 - 0.5) < 0.015);
  assert.ok(Math.abs(q[1].x - 0.85) < 0.015 && q[0].x > 0.13, `left edge ${q[0].x}`);
  // Heights are untouched.
  assert.equal(q[0].y, 0.15);
  assert.equal(q[3].y, 0.85);
});

test("follows a tilted gutter", () => {
  const gutterAt = (y) => 0.5 + 0.04 * (y - 0.5) / 0.6; // leans 0.04 across the page height
  const crop = rect(0.15, 0.15, 0.85, 0.85);
  const spine = findSpine(bookImage({ gutterAt }), crop);
  assert.ok(spine);
  const top = mapQuad(crop, spine.top, 0).x, bottom = mapQuad(crop, spine.bottom, 1).x;
  assert.ok(bottom > top, `leans the right way: ${top} -> ${bottom}`);
  assert.ok(Math.abs((top + bottom) / 2 - 0.5) < 0.02);
});

test("no gutter (flat lighting): no spine, and the crop is left alone", () => {
  const crop = rect(0.15, 0.15, 0.85, 0.85);
  assert.equal(findSpine(bookImage({ gutterDepth: 0 }), crop), null);
});

test("a picture's vertical line through part of the page is not taken for the spine", () => {
  const crop = rect(0.15, 0.15, 0.85, 0.85);
  const spine = findSpine(bookImage({ decoyX: 0.42, decoyRows: 0.4 }), crop);
  assert.ok(spine);
  assert.ok(Math.abs(mapQuad(crop, spine.top, 0).x - 0.5) < 0.02, "still the real gutter");
});

test("a spine near the crop's edge is not trusted for trimming", () => {
  const crop = rect(0.15, 0.15, 0.85, 0.85);
  const q = centerOnSpine(crop, { top: 0.25, bottom: 0.25, strength: 1 });
  assert.deepEqual(q, crop);
});
