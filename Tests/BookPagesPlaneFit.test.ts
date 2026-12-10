// Unit tests for BookPagesPlaneFit (the page plane from depth hits), run with:
//   node --experimental-strip-types --test Tests/BookPagesPlaneFit.test.ts
import test from "node:test";
import assert from "node:assert/strict";

class V {
  x: number;
  y: number;
  z: number;
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  add(o: V) { return new V(this.x + o.x, this.y + o.y, this.z + o.z); }
  sub(o: V) { return new V(this.x - o.x, this.y - o.y, this.z - o.z); }
  uniformScale(k: number) { return new V(this.x * k, this.y * k, this.z * k); }
  dot(o: V) { return this.x * o.x + this.y * o.y + this.z * o.z; }
  cross(o: V) { return new V(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x); }
  get length() { return Math.sqrt(this.dot(this)); }
  normalize() { const l = this.length || 1; return this.uniformScale(1 / l); }
  distance(o: V) { return this.sub(o).length; }
  static up() { return new V(0, 1, 0); }
  static zero() { return new V(0, 0, 0); }
}
(globalThis as any).vec3 = V;

const { fitPagePlane } = await import("../Assets/BookPages/Scripts/BookPagesPlaneFit.ts");

const SNAP = 35;
const near = (a: number, b: number, eps: number, what = "") => assert.ok(Math.abs(a - b) <= eps, what + " " + a + " vs " + b);

/** A deterministic wobble in [-amp, amp] (no Math.random: tests must repeat). */
const wobble = (i: number, amp: number) => amp * Math.sin(i * 12.9898 + 4.1414);

/** A 4 x 3 grid over a 20 x 14 cm page centred at (0, y, -40), twice, with depth noise. */
function pageGrid(y: number, noise: number, slopeX = 0): V[] {
  const out: V[] = [];
  let i = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const x = -10 + (20 * c) / 3;
        const z = -47 + 7 * r;
        out.push(new V(x, y + slopeX * x + wobble(i++, noise), z));
      }
    }
  }
  return out;
}

test("no hits: no plane (the caller falls back to an assumed table)", () => {
  assert.equal(fitPagePlane([], SNAP), null);
});

test("a level page read with depth noise is level, at the page's height", () => {
  const p = fitPagePlane(pageGrid(-30, 0.4), SNAP)!;
  assert.equal(p.levelled, true);
  near(p.normal.y, 1, 1e-9, "normal");
  near(p.point.y, -30, 0.3, "height");
  assert.equal(p.used, 24);
});

test("hits on the table beside the book are dropped, not averaged into the page", () => {
  // A 3 cm thick book: a third of the samples land on the table below it, on one side.
  const hits = pageGrid(-30, 0.3).map((h, i) => (h.x > 4 ? new V(h.x, -33 + wobble(i, 0.3), h.z) : h));
  const p = fitPagePlane(hits, SNAP)!;
  assert.equal(p.levelled, true);
  near(p.point.y, -30, 0.4, "page height, not the table's");
  assert.equal(p.used, 18, "the 6 table hits dropped");
});

test("a few wild hits (a hand, the book's side) do not tilt the page", () => {
  const hits = pageGrid(-30, 0.3);
  hits[2] = new V(hits[2].x, -22, hits[2].z);
  hits[9] = new V(hits[9].x, -36, hits[9].z);
  hits[17] = new V(hits[17].x, -26, hits[17].z);
  const p = fitPagePlane(hits, SNAP)!;
  near(p.point.y, -30, 0.3, "height");
  assert.ok(p.tiltDeg < 3, "tilt " + p.tiltDeg);
  assert.equal(p.used, 21);
});

test("a gently sloped table reads level (the page and props stand flat), at its middle height", () => {
  const p = fitPagePlane(pageGrid(-30, 0.2, Math.tan((6 * Math.PI) / 180)), SNAP)!;
  assert.equal(p.levelled, true);
  near(p.tiltDeg, 6, 0.6, "measured tilt");
  near(p.point.y, -30, 0.5, "middle height");
});

test("a book held up at 50 degrees keeps its real tilt", () => {
  const p = fitPagePlane(pageGrid(-30, 0.2, Math.tan((50 * Math.PI) / 180)), SNAP)!;
  assert.equal(p.levelled, false);
  near(p.tiltDeg, 50, 1, "tilt");
  // Every page hit sits on the plane.
  for (const h of pageGrid(-30, 0, Math.tan((50 * Math.PI) / 180))) near(h.sub(p.point).dot(p.normal), 0, 0.5, "on plane");
});

test("one or two hits, or hits on a line: level at their median height", () => {
  near(fitPagePlane([new V(1, -28, -40)], SNAP)!.point.y, -28, 1e-9);
  const two = fitPagePlane([new V(1, -28, -40), new V(5, -29, -42)], SNAP)!;
  assert.equal(two.levelled, true);
  near(two.point.y, -28.5, 1e-9);
  const line = fitPagePlane([new V(0, -30, -40), new V(5, -30, -40), new V(10, -30, -40), new V(15, -30.2, -40)], SNAP)!;
  assert.equal(line.levelled, true);
  near(line.normal.y, 1, 1e-9);
});

test("with device-like depth noise and table hits, the page height still holds", () => {
  const hits = pageGrid(-30, 0.8).map((h, i) => (h.x > 4 ? new V(h.x, -33.5 + wobble(i, 0.8), h.z) : h));
  const p = fitPagePlane(hits, SNAP)!;
  assert.equal(p.levelled, true);
  near(p.point.y, -30, 0.6, "page height");
});

test("a real 20 degree slope (within the snap) stands level at the page's middle height", () => {
  const p = fitPagePlane(pageGrid(-30, 0.3, Math.tan((20 * Math.PI) / 180)), SNAP)!;
  assert.equal(p.levelled, true);
  near(p.tiltDeg, 20, 1, "measured tilt");
  near(p.point.y, -30, 0.6, "middle height");
});
