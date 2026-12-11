// Run: node --test Tests/BtpSpread2Flow.test.ts
// Regression for "we can't pass Spread II": plays The Treachery of Reflection to solved the way a
// hand does (continuous drags that overshoot, one fail-rule strike per gesture as BtpBook counts
// it), then asserts the page turns to III and III arrives with the mirror-shard keepsake.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as E from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import type { BtpAction, Level, SpreadState } from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import { evaluateFail, initialFailState } from "../Assets/BookPages/Scripts/Btp/BtpFailRules.ts";
import { turnPage } from "../Assets/BookPages/Scripts/Btp/BtpProgress.ts";

const require = createRequire(import.meta.url);
const SB = require("../storyboard/engine.js");
const SBF = require("../storyboard/fail-rules.js");

/** A drag: the values a hand sweeps through from `from` to `to` (inclusive), one apply per frame. */
const sweep = (id: string, from: number, to: number, frames = 24): BtpAction[] =>
  Array.from({ length: frames + 1 }, (_, i) => ({ id, value: from + ((to - from) * i) / frames }) as BtpAction);

/** Gestures for Spread II: apple to (past) the stop, mirror to the bird, mirror back to the stop, apple home. */
function gestures(engine: { mirrorAt(s: string): number; APPLE_STOP: number }): BtpAction[][] {
  const GUTTER = engine.mirrorAt("gutter");
  const STOP = engine.mirrorAt("stop");
  return [
    sweep("apple", 0, 0.5), // overshoots the brass stop; the engine holds the apple at it
    sweep("mirror", 0, GUTTER), // finds the bird at the spine
    sweep("mirror", GUTTER, STOP), // the bird lands on the reflected stop
    sweep("apple", engine.APPLE_STOP, 1), // the face is revealed
  ];
}

function playSpread2(engine: any, fails: any) {
  const level = 1 as Level;
  let s: SpreadState = engine.initial(level);
  let fail = fails.initialFailState();
  for (const gesture of gestures(engine)) {
    let struck = false; // BtpBook / game.js: one strike per gesture
    for (const action of gesture) {
      const before = s;
      s = engine.reduce(level, s, action).state;
      const d = engine.derive(level, s);
      if (d.solved) break;
      const ev = fails.evaluateFail(level, before, s, d, action, fail);
      if (ev.fail.strikes > fail.strikes) {
        if (struck) continue;
        struck = true;
      }
      fail = ev.fail;
      assert.equal(fail.failed, false, "Spread II must not break on the intended solution: " + JSON.stringify(action));
    }
  }
  return { s, d: engine.derive(level, s), fail };
}

for (const [name, engine, fails] of [
  ["Lens BtpEngine", E, { evaluateFail, initialFailState }],
  ["storyboard engine.js", SB, SBF],
] as const) {
  test(`${name}: Spread II plays to solved by hand and the page turns to III with the shard`, () => {
    const { s, d, fail } = playSpread2(engine, fails);
    assert.equal(d.solved, true, "Spread II solved: " + JSON.stringify(s));
    assert.deepEqual(d.beats, [true, true, true, true]);
    assert.equal(fail.failed, false);

    // The book is unlocked past II and the turn goes to III (every view is built).
    const states: SpreadState[] = [0, 1, 2, 3, 4].map((l) => engine.initial(l));
    states[0] = engine.reduce(0, engine.reduce(0, engine.reduce(0, engine.reduce(0, states[0], { id: "nest", value: 1 }).state, { id: "catch", value: 1 }).state, { id: "door", value: 1 }).state, { id: "bird", placed: true }).state;
    states[1] = s;
    assert.equal(engine.unlocked(states, 2), true, "III opens once II is solved");
    assert.deepEqual(turnPage(1, () => true), { kind: "next", level: 2 });

    // III arrives with II's mirror shard, unsolved and playable.
    const iii = engine.withKeepsake(states, 2);
    assert.equal(iii.shardCarried, true);
    assert.equal(engine.derive(2, iii).solved, false);
    assert.equal(engine.derive(2, iii).shardBonus, true);

    // A solved spread takes no further action (no rewind can un-solve it).
    const after = engine.reduce(1, s, { id: "apple", value: 0 }).state;
    assert.equal(engine.derive(1, after).solved, true);
  });
}
