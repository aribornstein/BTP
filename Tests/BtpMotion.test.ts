// Pure timing curves for the book's animation (Assets/BookPages/Scripts/Btp/BtpMotion.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { CARRY_TILT_FULL_CM_S, CARRY_TILT_MAX_DEG, HOP_S, UNFOLD_DEG, UNFOLD_S, carryTiltDeg, easeOutBack, easeOutCubic, hopPose, unfoldPose } from "../Assets/BookPages/Scripts/Btp/BtpMotion.ts";

test("easings start at 0 and end at 1; easeOutBack overshoots on the way", () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(Math.abs(easeOutBack(0)) < 1e-9);
  assert.ok(Math.abs(easeOutBack(1) - 1) < 1e-9);
  let peak = 0;
  for (let i = 0; i <= 100; i++) peak = Math.max(peak, easeOutBack(i / 100));
  assert.ok(peak > 1.05, "no overshoot");
});

test("a pop-up piece starts flat and hidden, swings past upright, then stands still", () => {
  assert.deepEqual(unfoldPose(-0.2), { foldDeg: UNFOLD_DEG, size: 0 });
  assert.deepEqual(unfoldPose(0), { foldDeg: UNFOLD_DEG, size: 0 });
  assert.deepEqual(unfoldPose(UNFOLD_S), { foldDeg: 0, size: 1 });
  assert.deepEqual(unfoldPose(UNFOLD_S * 3), { foldDeg: 0, size: 1 });
  // It rises: the fold shrinks early on, and it is visible well before it is upright.
  const early = unfoldPose(UNFOLD_S * 0.2);
  assert.ok(early.foldDeg < UNFOLD_DEG && early.foldDeg > 0);
  assert.ok(early.size > 0.5);
  // The spring: somewhere it tips past upright (negative fold), never wildly.
  let least = 0;
  for (let i = 1; i < 100; i++) least = Math.min(least, unfoldPose((UNFOLD_S * i) / 100).foldDeg);
  assert.ok(least < -3 && least > -20, "overshoot " + least);
});

test("a step hop squashes, rises stretched, lands squashed and comes to rest", () => {
  assert.deepEqual(hopPose(0), { lift: 0, stretch: 1 });
  assert.deepEqual(hopPose(HOP_S), { lift: 0, stretch: 1 });
  assert.ok(hopPose(HOP_S * 0.075).stretch < 0.85, "anticipation squash");
  assert.equal(hopPose(HOP_S * 0.075).lift, 0);
  assert.ok(hopPose(HOP_S * 0.3).stretch > 1.1, "stretched on the way up");
  assert.ok(Math.abs(hopPose(HOP_S * 0.45).lift - 1) < 1e-9, "apex");
  assert.ok(hopPose(HOP_S * 0.875).stretch < 0.9, "landing squash");
  assert.equal(hopPose(HOP_S * 0.875).lift, 0);
  // Smooth: no jumps between neighbouring frames.
  for (let i = 0; i < 600; i++) {
    const a = hopPose((HOP_S * i) / 600);
    const b = hopPose((HOP_S * (i + 1)) / 600);
    assert.ok(Math.abs(a.lift - b.lift) < 0.02 && Math.abs(a.stretch - b.stretch) < 0.02, "jump at " + i);
  }
});

test("a carried object leans with its speed, up to a limit", () => {
  assert.equal(carryTiltDeg(0), 0);
  assert.equal(carryTiltDeg(-5), 0);
  assert.ok(carryTiltDeg(CARRY_TILT_FULL_CM_S / 2) > 0 && carryTiltDeg(CARRY_TILT_FULL_CM_S / 2) < CARRY_TILT_MAX_DEG);
  assert.equal(carryTiltDeg(CARRY_TILT_FULL_CM_S * 5), CARRY_TILT_MAX_DEG);
});
