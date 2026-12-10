// Pure guidance logic: when a hand-off fires, which way a slide is cued, the ghost's beats.
import test from "node:test";
import assert from "node:assert/strict";
import { BtpHandoff, alongIndex, bezier1, rehearsalPose, slideEnd } from "../Assets/BookPages/Scripts/Btp/BtpGuide.ts";

test("the first step of a spread is not a hand-off", () => {
  const h = new BtpHandoff();
  assert.equal(h.observe("nest", false), null);
  assert.equal(h.observe("nest", false), null);
});

test("a committed step hands off once, on the first free frame", () => {
  const h = new BtpHandoff();
  h.observe("nest", false);
  assert.equal(h.observe("catch", true), null, "not while the hand still holds the nest");
  assert.equal(h.observe("catch", false), "nest");
  assert.equal(h.observe("catch", false), null, "only once");
});

test("a value passing through another step mid-drag and back earns nothing", () => {
  const h = new BtpHandoff();
  h.observe("sun", false);
  assert.equal(h.observe("wedge", true), null);
  assert.equal(h.observe("sun", true), null);
  assert.equal(h.observe("sun", false), null, "reverted: no thread from the sun to itself");
});

test("solving (no next step) and restarting are not hand-offs", () => {
  const h = new BtpHandoff();
  h.observe("ember", false);
  assert.equal(h.observe("", false), null);
  h.reset();
  assert.equal(h.observe("sun", false), null);
});

test("a slide is cued toward the detent or end that lies the wanted way", () => {
  const mirror = [{ to: 1 }, { to: 0 }];
  assert.equal(slideEnd(0, mirror, 1), 1, "closed pane, wanted right: open detent");
  assert.equal(slideEnd(1, mirror, 1), 1, "already open: nothing ahead the wanted way, so its end");
  assert.equal(slideEnd(1, mirror, -1), 0, "open pane, wanted back: the closed detent");
  assert.equal(slideEnd(0, [{ to: 0.35 }], 1), 0.35, "the apple stops at the brass stop");
  assert.equal(slideEnd(0.35, undefined, 1), 1, "stop cleared: on to the end");
  assert.equal(slideEnd(1, undefined, -1), 0, "the sun back to day");
  assert.equal(slideEnd(0.95, undefined, 0), 0, "no direction, at the end: back the other way");
});

test("path helpers", () => {
  assert.equal(bezier1(0, 10, 0, 0.5), 5);
  assert.equal(bezier1(2, 7, 4, 0), 2);
  assert.equal(bezier1(2, 7, 4, 1), 4);
  assert.deepEqual(alongIndex(12, 0), [0, 0]);
  assert.deepEqual(alongIndex(12, 1), [10, 1]);
  assert.deepEqual(alongIndex(1, 0.5), [0, 0]);
});

test("the ghost pinches, travels, lets go, then rests", () => {
  assert.equal(rehearsalPose(0).close, 0);
  assert.equal(rehearsalPose(0).travel, 0);
  assert.equal(rehearsalPose(0.5).close, 1);
  assert.ok(rehearsalPose(0.5).travel > 0.3 && rehearsalPose(0.5).travel < 0.7);
  assert.equal(rehearsalPose(0.9).travel, 1);
  assert.ok(Math.abs(rehearsalPose(1).close) < 1e-9);
  assert.equal(rehearsalPose(1.2).visible, false);
});
