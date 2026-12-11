import { test } from "node:test";
import assert from "node:assert/strict";
import { skyArcGlow, skyArcPoint, SKY_ARC_LIFT_CM } from "../Assets/BookPages/Scripts/Btp/BtpSkyArc.ts";

const near = (p: any, q: any) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9 && Math.abs(p.h - q.h) < 1e-9;
// Spread V's sun and crescent (BtpEmpire.sunBook / moonBook) at time t.
const sun = (t: number) => ({ x: 98 + 287 * t, y: 200, h: 1.5 + 5 * Math.sin(Math.PI * t) });
const moon = (t: number) => ({ x: 803 - 287 * t, y: 200, h: 1.5 + 5 * Math.sin(Math.PI * t) });

test("sky arc: runs from the sun to the crescent at every hour", () => {
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const a = skyArcPoint(sun(t), moon(t), 0);
    const b = skyArcPoint(sun(t), moon(t), 1);
    assert.ok(near(a, sun(t)), "starts on the sun at t=" + t);
    assert.ok(near(b, moon(t)), "ends on the crescent at t=" + t);
  }
});

test("sky arc: its top is over the spine, above both bodies, and shrinks as they close in", () => {
  let lastBow = Infinity;
  for (const t of [0, 0.5, 1]) {
    const top = skyArcPoint(sun(t), moon(t), 0.5);
    assert.ok(Math.abs(top.x - 450.5) < 1e-9, "centred between them (the spine)");
    assert.ok(top.y < 200, "bowed toward the top of the page");
    assert.ok(Math.abs(top.h - (sun(t).h + SKY_ARC_LIFT_CM)) < 1e-9, "lifted off the page above both");
    const bow = 200 - top.y;
    assert.ok(bow < lastBow, "a shorter span bows less");
    lastBow = bow;
  }
  // Every point between the ends stays on the upper side of the bodies' line.
  for (let s = 0.05; s < 1; s += 0.05) assert.ok(skyArcPoint(sun(0.3), moon(0.3), s).y < 200);
});

test("sky arc glow: dim at rest, a travelling pulse while dragged, bright once solved", () => {
  assert.ok(Math.abs(skyArcGlow(0.5, null, 0) - 0.3) < 1e-9);
  assert.ok(skyArcGlow(0.4, 0.4, 0) > 0.95, "bright under the pulse");
  assert.ok(skyArcGlow(0.9, 0.4, 0) < 0.31, "dim away from it");
  assert.ok(skyArcGlow(0.5, null, 1) > 0.75, "glows once solved");
});
