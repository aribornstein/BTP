// Pure guidance logic: when a hand-off fires, which way a slide is cued, the ghost's beats.
import test from "node:test";
import assert from "node:assert/strict";
import { BtpHandoff, alongIndex, bezier1, carryPull, detentHit, gestureWords, hintWait, rehearsalPose, shouldRehearse, slideEnd } from "../Assets/BookPages/Scripts/Btp/BtpGuide.ts";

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

test("a detent is reached, or jumped past in one frame, but not by leaving it", () => {
  const snaps = [{ to: 1, within: 0.45 }, { to: 0, within: 0.2 }];
  assert.equal(detentHit(0, 0.4, snaps), undefined, "not yet near the open detent");
  assert.equal(detentHit(0, 0.6, snaps)?.to, 1, "within reach of the open detent");
  const apple = [{ to: 0.35, within: 0.08 }];
  assert.equal(detentHit(0, 0.9, apple)?.to, 0.35, "a fast drag that jumps past the stop in one frame still stops there");
  assert.equal(detentHit(0.35, 0.36, apple), undefined, "starting on a detent does not count as arriving");
  assert.equal(detentHit(1, 0.7, snaps), undefined, "leaving the open detent is not arriving at it");
  assert.equal(detentHit(0.5, 0.5, undefined), undefined);
});

test("the gesture words follow the handle and the way its path runs", () => {
  assert.equal(gestureWords("slide", "x", 3, 0), "slide right");
  assert.equal(gestureWords("slide", "x", -3, 0), "slide left");
  assert.equal(gestureWords("slide", "y", 0, 2), "pull toward you");
  assert.equal(gestureWords("slide", "y", 0, -2), "push away");
  assert.equal(gestureWords("slide", "z", 0, 0), "lift up");
  assert.equal(gestureWords("hinge", undefined, 0, 0), "swing open");
  assert.equal(gestureWords("carry", undefined, 0, 0), "carry to the ring");
  assert.equal(gestureWords("dial", undefined, 0, 0), "turn along the arc");
  assert.equal(gestureWords("slide", "x", 3, 0, "push right"), "push right", "a handle's own verb wins (the mirror swings)");
  assert.equal(gestureWords("slide", "x", null, null), "slide", "no path to read: no direction word, never a wrong one");
});

test("a carried object eases into the fingers and stays there", () => {
  assert.equal(carryPull(-1), 1, "before it moves it keeps where it was pinched");
  assert.equal(carryPull(0), 1);
  assert.ok(carryPull(0.06) > 0 && carryPull(0.06) < 1);
  assert.equal(carryPull(0.12), 0);
  assert.equal(carryPull(5), 0);
});

test("a hint repeats only after the long wait, and the step line counts as said", () => {
  assert.equal(hintWait("Slide the nest right", "", 0, 8, 10, 30), 8, "first hint of the spread");
  assert.equal(hintWait("Pull it toward you", "Slide the nest right", 1, 8, 10, 30), 10, "a new step's hint");
  assert.equal(hintWait("Pull it toward you", "Pull it toward you", 0, 8, 10, 30), 30, "the step line was already said: no quick 'Hint:' echo");
});

test("the ghost plays once per step, then only after a stall or a hint", () => {
  const base = { cued: true, firstOfGame: false, hinted: false, idle: 0, idleAfter: 4, time: 10, ghostUntil: -1 };
  assert.equal(shouldRehearse(base), false, "busy player, step under way: no ghost");
  assert.equal(shouldRehearse({ ...base, ghostUntil: 12 }), true, "as the step begins");
  assert.equal(shouldRehearse({ ...base, idle: 4 }), true, "after 4 s idle");
  assert.equal(shouldRehearse({ ...base, hinted: true }), true, "after a hint for this step");
  assert.equal(shouldRehearse({ ...base, firstOfGame: true }), true, "the very first step teaches the ghost");
  assert.equal(shouldRehearse({ ...base, cued: false, firstOfGame: true }), false, "nothing cued, nothing to act out");
});
