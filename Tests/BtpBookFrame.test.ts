// Unit tests for BtpBookFrame (book space <-> world), run with: node --test Tests/
// The Lens runtime's vec3 is replaced by a small shim with the members the frame uses.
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
  static right() { return new V(1, 0, 0); }
  static zero() { return new V(0, 0, 0); }
}
(globalThis as any).vec3 = V;

const { BtpBookFrame, ROOM, TEXT_SCALE } = await import("../Assets/BookPages/Scripts/Btp/BtpBookFrame.ts");

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);

// A 30 x 20 cm spread lying on a level table, the reader at +z looking toward -z and down.
// Reader-correct corner order: far-left, far-right, near-right, near-left.
const FL = new V(-15, 0, -10);
const FR = new V(15, 0, -10);
const NR = new V(15, 0, 10);
const NL = new V(-15, 0, 10);
// The camera's screen axes for a reader at +z looking down at the table.
const tableView = { right: new V(1, 0, 0), up: new V(0, 0.7071, -0.7071) };

function checkReaderFrame(f: any) {
  // Book (0,0) is far-left, (900,600) near-right, whatever order the corners came in.
  const farLeft = f.toWorld(0, 0);
  const nearRight = f.toWorld(900, 600);
  near(farLeft.x, -15);
  near(farLeft.z, -10);
  near(nearRight.x, 15);
  near(nearRight.z, 10);
  near(f.towardReader.z, 1);
  near(f.right.x, 1);
}

test("every corner order (4 rotations x 2 mirrors) gives the same reader frame", () => {
  const ring = [FL, FR, NR, NL];
  for (let r = 0; r < 4; r++) {
    for (const mirror of [false, true]) {
      let c = [0, 1, 2, 3].map((i) => ring[(i + r) % 4]);
      if (mirror) c = [c[1], c[0], c[3], c[2]];
      const f = new BtpBookFrame({ corners: c, normal: V.up(), hitCount: 4 }, tableView, 0.5, 2.0, 1, 1);
      assert.ok(f.valid, "rotation " + r + " mirror " + mirror);
      checkReaderFrame(f);
    }
  }
});

test("seen straight down, the screen's up still names the far edge", () => {
  const down = { right: new V(1, 0, 0), up: new V(0, 0, -1) };
  const f = new BtpBookFrame({ corners: [NR, NL, FL, FR], normal: V.up(), hitCount: 4 }, down, 0.5, 2.0, 1, 1);
  checkReaderFrame(f);
});

test("a page facing the viewer (the projector's fallback) stands upright, far edge on top", () => {
  // Vertical plane at z = -45 facing +z; the projector returns the viewer-facing normal.
  const c = [new V(15, -10, -45), new V(-15, -10, -45), new V(-15, 10, -45), new V(15, 10, -45)];
  const f = new BtpBookFrame({ corners: c, normal: new V(0, 0, 1), hitCount: 0 }, { right: new V(1, 0, 0), up: new V(0, 1, 0) }, 0.5, 2.0, 1, 1);
  assert.ok(f.valid);
  near(f.normal.z, 1);
  near(f.toWorld(0, 0).y, 10); // far edge = top
  near(f.toWorld(0, 0).x, -15); // left = viewer's left
  near(f.tiltDeg, 90);
});

test("toBook inverts toWorld, heights included", () => {
  const f = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 }, tableView);
  for (const [x, y, h] of [[0, 0, 0], [450, 300, 2], [811, 77, 5.5]]) {
    const b = f.toBook(f.toWorld(x, y, h));
    near(b.x, x);
    near(b.y, y);
    near(b.z, h);
  }
});

test("small tilts snap to level, steep ones are kept", () => {
  const tilt = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    return new V(0, Math.cos(r), Math.sin(r));
  };
  near(new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: tilt(20), hitCount: 4 }).normal.y, 1);
  const steep = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: tilt(60), hitCount: 4 });
  near(steep.normal.y, Math.cos(Math.PI / 3));
});

test("degenerate, tiny and lopsided quads are refused with a reason", () => {
  const collinear = new BtpBookFrame({ corners: [FL, FR, new V(30, 0, -10), new V(0, 0, -10)], normal: V.up(), hitCount: 4 });
  assert.equal(collinear.valid, false);
  const tiny = new BtpBookFrame({ corners: [new V(-3, 0, -2), new V(3, 0, -2), new V(3, 0, 2), new V(-3, 0, 2)], normal: V.up(), hitCount: 4 });
  assert.equal(tiny.invalidReason, "small");
  const sliver = new BtpBookFrame({ corners: [new V(-40, 0, -3), new V(40, 0, -3), new V(40, 0, 3), new V(-40, 0, 3)], normal: V.up(), hitCount: 4 });
  assert.equal(sliver.invalidReason, "shape");
  const ok = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 });
  assert.equal(ok.invalidReason, "");
});

test("pop-up: props grow by popUp, the stage (and every gap) by popUp x ROOM, from the near edge", () => {
  const paper = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 }, tableView, 0.5, 2.0, 1, 1);
  const stage = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 }, tableView, 0.5, 2.0, 1.6);
  const room = 1.6 * ROOM;
  // The stage page, and every gap between two book points, grows popUp x ROOM...
  near(stage.pageWidthCm, room * paper.pageWidthCm);
  near(stage.distanceCm(100, 300, 800, 300), room * paper.distanceCm(100, 300, 800, 300));
  // ...while the props grow popUp only: more space between them than before.
  near(stage.propScale, 1.6 * paper.propScale);
  near(stage.paperPageCm, paper.pageWidthCm);
  assert.ok(room > 1.6);
  // The near edge's middle stays put; the far edge moves away from the reader.
  const nearMid = (f: BtpBookFrame) => f.toWorld(450, 600);
  near(stage.toWorld(450, 600).distance(nearMid(paper)), 0);
  assert.ok(stage.toWorld(450, 0).sub(paper.toWorld(450, 0)).dot(paper.towardReader) < -1);
  // A paper too small to be a book is refused, however large its stage would be.
  const tiny = [new V(-3, 0, -2), new V(3, 0, -2), new V(3, 0, 2), new V(-3, 0, 2)];
  assert.equal(new BtpBookFrame({ corners: tiny, normal: V.up(), hitCount: 4 }, null, 0.5, 2.0, 3).valid, false);
});

test("text: the book's words grow TEXT_SCALE (1.4), on their own smaller stage, from the near edge", () => {
  const paper = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 }, tableView, 0.5, 2.0, 1, 1, 1);
  const stage = new BtpBookFrame({ corners: [FL, FR, NR, NL], normal: V.up(), hitCount: 4 }, tableView);
  assert.equal(TEXT_SCALE, 1.4);
  // Sized like the props but at 1.4, and following the paper like everything else.
  near(stage.textScale, TEXT_SCALE * paper.textScale);
  assert.ok(stage.textScale < stage.propScale);
  // Its stage spans 1.4 papers (the props' spans 2.0), near edge kept.
  near(stage.toTextWorld(0, 300).distance(stage.toTextWorld(900, 300)), TEXT_SCALE * 30);
  near(stage.toTextWorld(450, 600).distance(paper.toWorld(450, 600)), 0);
  // So the far edge's words sit nearer the reader than the props' far edge.
  assert.ok(stage.toTextWorld(450, 0).sub(stage.toWorld(450, 0)).dot(stage.towardReader) > 1);
  // A bigger book gets bigger words.
  const big = [FL, FR, NR, NL].map((p) => p.uniformScale(1.5));
  const bigger = new BtpBookFrame({ corners: big, normal: V.up(), hitCount: 4 }, tableView);
  near(bigger.textScale, 1.5 * stage.textScale);
});

test("scalar toWorld/toBook/distanceCm match the vector formulas on tilted, skewed frames", () => {
  // The vector formulas these replaced (kept here as the reference).
  const BW = 900, BH = 600;
  const refWorld = (f: any, x: number, y: number, h: number) =>
    f.center.add(f.across.uniformScale(x / BW - 0.5)).add(f.down.uniformScale(y / BH - 0.5)).add(f.normal.uniformScale(h));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let checked = 0;
  for (let k = 0; k < 40; k++) {
    const tilt = new V(rnd() * 0.3, 1, rnd() * 0.3).normalize();
    const sk = rnd() * 3;
    const quad = {
      corners: [new V(-15 + sk, rnd(), -10), new V(15 + sk, rnd(), -10), new V(15, rnd(), 10), new V(-15, rnd(), 10)],
      normal: tilt,
    };
    const f = new BtpBookFrame(quad as any, tableView as any);
    for (let j = 0; j < 10; j++) {
      const x = (rnd() * 0.5 + 0.5) * BW, y = (rnd() * 0.5 + 0.5) * BH, h = rnd() * 5;
      const w = f.toWorld(x, y, h);
      const r = refWorld(f, x, y, h);
      near(w.x, r.x, 1e-6); near(w.y, r.y, 1e-6); near(w.z, r.z, 1e-6);
      const b = f.toBook(w);
      near(b.x, x, 1e-6); near(b.y, y, 1e-6); near(b.z, h, 1e-6);
      const x2 = (rnd() * 0.5 + 0.5) * BW, y2 = (rnd() * 0.5 + 0.5) * BH;
      near(f.distanceCm(x, y, x2, y2), refWorld(f, x, y, 0).distance(refWorld(f, x2, y2, 0)), 1e-6);
      checked++;
    }
  }
  assert.equal(checked, 400);
});
