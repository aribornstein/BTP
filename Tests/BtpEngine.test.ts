// Run: node --test Tests/BtpEngine.test.ts   (Node 22.6+ strips the TypeScript types)
// 1) The storyboard's own engine tests, against the Lens Studio port.
// 2) A parity test: thousands of random action sequences through the original engine.js
//    (Tests/reference/engine.cjs, copied from the storyboard repo) and the port must agree.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as E from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import { turnPage } from "../Assets/BookPages/Scripts/Btp/BtpProgress.ts";

const require = createRequire(import.meta.url);
const R = require("./reference/engine.cjs");

type Act = E.BtpAction;
function play(level: E.Level, actions: Act[]) {
  let s = E.initial(level);
  let message = "";
  for (const action of actions) ({ state: s, message } = E.reduce(level, s, action));
  return { s: s as any, d: E.derive(level, s) as any, message };
}
const a = (id: string, value = 1): Act => ({ id, value });
const place = (id: string): Act => ({ id, placed: true });

test("I. Elective Affinities: the doors need the nest and the catch", () => {
  assert.equal(play(0, [a("door")]).s.door, 0);
  assert.equal(play(0, [a("catch"), a("door")]).s.door, 0);
  const open = play(0, [a("nest"), a("catch"), a("door")]);
  assert.equal(open.d.birdFree, true);
  assert.equal(open.d.solved, false, "opening the doors is no longer the end");
});

test("I. Elective Affinities: the bird must be carried across the spine", () => {
  assert.equal(play(0, [place("bird")]).s.bird, "caged");
  assert.equal(play(0, [a("nest"), a("catch"), a("door"), { id: "bird", dropped: true }]).s.bird, "caged");
  const done = play(0, [a("nest"), a("catch"), a("door"), place("bird")]);
  assert.equal(done.s.bird, "perched");
  assert.equal(done.d.solved, true);
  assert.deepEqual(done.d.beats, [true, true, true, true]);
});

test("I. Elective Affinities: a short catch pull is refused out loud", () => {
  const r = play(0, [a("nest"), a("catch", 0.4)]);
  assert.equal(r.s.unlocked, false);
  assert.match(r.message, /all the way toward you/);
  assert.equal(E.blocked(0, r.s, E.derive(0, r.s), a("catch", 0.4)), true);
  assert.equal(E.blocked(0, r.s, E.derive(0, r.s), a("catch", 0.9)), false);
});

test("I. Elective Affinities: the door pins the nest; the nest caps the door", () => {
  const pinned = play(0, [a("nest"), a("catch"), a("door", 0.5), a("nest", 0.2)]);
  assert.equal(pinned.s.nest, 1);
  assert.match(pinned.message, /door holds the nest/);
  const capped = play(0, [a("nest", 0.5), a("catch"), a("door")]);
  assert.equal(capped.s.door, 0, "the catch stays hidden until the nest is inside");
});

const GUTTER = E.mirrorAt("gutter");
const STOP = E.mirrorAt("stop");

test("II. Reflection: the stop holds and the hand cannot reach into the glass", () => {
  assert.equal(play(1, [a("apple")]).s.apple, 0.35);
  const glass = play(1, [a("apple"), a("mirror", STOP), a("latch")]);
  assert.equal(glass.d.latchVisible, true);
  assert.equal(glass.s.stop, false);
  assert.match(glass.message, /glass/);
});

test("II. Reflection: the mirror shows what it points at", () => {
  assert.equal(play(1, [a("mirror", E.mirrorAt("bowler"))]).d.aim, "bowler");
  assert.equal(play(1, [a("mirror", STOP)]).d.aim, "stop");
  assert.equal(play(1, [a("mirror", 0.45)]).d.aim, null);
  assert.equal(play(1, [a("mirror", STOP)]).d.latchVisible, false, "the catch hides behind the rail until the apple strikes the stop");
  assert.equal(play(1, [a("apple"), a("mirror", 1)]).d.latchVisible, false, "aimed past the stop");
});

test("II. Reflection: the bird goes where the mirror looks", () => {
  assert.equal(play(1, [place("bird")]).s.bird, "gutter", "a hand cannot carry it in");
  const found = play(1, [a("mirror", GUTTER)]);
  assert.equal(found.s.bird, "mirror");
  assert.match(found.message, /flies in/);
  // Turned back to the stop before the apple has reached it: nothing to land on.
  const early = play(1, [a("mirror", GUTTER), a("mirror", STOP)]);
  assert.equal(early.s.stop, false);
  assert.match(early.message, /nothing to land on/);
  // Then the apple strikes the stop while the mirror still shows it: the bird lands.
  assert.equal(play(1, [a("mirror", GUTTER), a("mirror", STOP), a("apple")]).s.stop, true);
  const freed = play(1, [a("apple"), a("mirror", GUTTER), a("mirror", STOP)]);
  assert.equal(freed.s.stop, true);
  assert.equal(freed.d.solved, false);
  assert.equal(play(1, [a("apple"), a("mirror", GUTTER), a("mirror", STOP), a("mirror", 0), a("apple")]).d.solved, true, "the stop stays clear");
});

test("II. Reflection: the cue follows the bird", () => {
  const cue = (acts: E.BtpAction[]) => { const r = play(1, acts); return E.nextCue(1, r.s, r.d); };
  assert.deepEqual(cue([]), ["left-apple", "left"]);
  assert.deepEqual(cue([a("apple")]), ["mirror", "right"]);
  assert.deepEqual(cue([a("apple"), a("mirror", GUTTER)]), ["mirror", "left"]);
  assert.deepEqual(cue([a("apple"), a("mirror", GUTTER), a("mirror", STOP)]), ["left-apple", "left"]);
});

test("III. Flame and Frost: the baluster alone cannot free the ice", () => {
  assert.equal(play(2, [a("valve"), a("ice")]).d.solved, false);
  const pipe = play(2, [a("collar"), a("valve")]);
  assert(pipe.d.crack > 0 && pipe.d.crack < 1);
  assert.equal(pipe.d.loose, false);
  assert.equal(play(2, [a("collar"), a("valve"), a("ice")]).d.solved, false);
});

test("III. Flame and Frost: the shard must be aimed at the ice", () => {
  assert.equal(play(2, [a("aim", 0.8)]).s.aim, 0.3, "cannot aim an unplaced shard");
  const off = play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.3)]);
  assert.equal(off.d.loose, false);
  const on = play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.8)]);
  assert.equal(on.d.loose, true);
  assert.equal(play(2, [place("shard"), a("aim", 0.8)]).d.loose, false, "the beam alone is not enough");
  const pulled = play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.8), a("ice", 0.3)]);
  assert.equal(pulled.s.icePull, 0.3);
  assert.equal(play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.8), a("ice", 0.3), a("aim", 0.2)]).s.icePull, 0);
  assert.equal(play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.8), a("ice")]).d.solved, true);
});

test("V. Empire of Time: gates, wedge and the lamp", () => {
  assert.equal(play(4, [a("time", 0)]).d.solved, false);
  const held = play(4, [a("time"), a("wedge"), a("time", 0)]);
  assert.equal(held.s.wedge, "held");
  const gates = play(4, [a("time"), a("wedge"), place("wedge"), a("time", 0)]);
  assert.equal(gates.d.gatesOpen, true);
  assert.equal(gates.d.solved, false, "open gates alone no longer finish the book");
  assert.match(gates.message, /own hour/);
  const book = play(4, [a("time"), a("wedge"), place("wedge"), a("time", 0), place("ember")]);
  assert.equal(book.d.empire, true);
  assert.equal(book.d.solved, true);
  // The ember cannot light the lamp before both gates stand open.
  const lampFirst = play(4, [place("ember"), a("time"), a("wedge"), place("wedge"), a("time", 0)]);
  assert.equal(lampFirst.s.lamp, false);
  assert.equal(lampFirst.d.solved, false, "the lamp waits for both gates");
  assert.match(play(4, [place("ember")]).message, /Both gates must stand open/);
});

const tap = (id: string): Act => ({ id, value: 1 });

test("IV. The Weight of Smoke: the walkthrough, step by step", () => {
  // Tap the mirror once: weightless, the train floats.
  const float = play(3, [tap("mirror")]);
  assert.equal(float.s.gravity, 0.5);
  assert.match(float.message, /^Weightless in both rooms\./);
  assert.equal(float.d.trainFree, true);
  // Line up the hatch: drag the train right until it sits under the stovepipe.
  const near = play(3, [tap("mirror"), a("train", 0.3)]);
  assert.equal(near.d.aligned, false);
  const lined = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN)]);
  assert.equal(lined.d.aligned, true);
  assert.match(lined.message, /under the stovepipe/);
  // Tap the coal wagon: the hatch opens; nothing pours yet.
  const open = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch")]);
  assert.equal(open.s.hatch, true);
  assert.equal(open.s.coal, "wagon");
  assert.match(open.message, /Nothing pours/);
  // Tap the mirror twice. Reversed here is normal across the wall: the coal stays in the wagon.
  const up = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror")]);
  assert.equal(up.s.gravity, 1);
  assert.equal(up.s.coal, "wagon");
  assert.match(up.message, /stays in the open wagon/);
  // Back to normal here, reversed across the wall: up the stovepipe, over the spine, into the grate.
  const down = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror")]);
  assert.equal(down.s.gravity, 0);
  assert.equal(down.s.coal, "grate");
  assert.match(down.message, /^Gravity normal\. Across the wall it is reversed: the coal falls up into the stovepipe/);
  assert.equal(down.d.solved, false);
  // Drag the dove onto the grate: lit, solved.
  const done = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")]);
  assert.equal(done.d.solved, true);
  assert.deepEqual(done.d.beats, [true, true, true, true]);
});

test("IV. The Weight of Smoke: what the mechanism refuses", () => {
  assert.equal(play(3, [a("train", 0.5)]).s.trainX, 0, "the train is too heavy with gravity on");
  assert.equal(play(3, [tap("mirror"), tap("hatch")]).s.hatch, false, "the hatch must be under the stovepipe");
  assert.equal(play(3, [tap("hatch")]).s.hatch, false);
  assert.equal(play(3, [place("bird")]).s.lit, false, "an empty grate cannot be lit");
  assert.match(play(3, [place("bird")]).message, /grate is empty/);
  // With the hatch shut no gravity moves the coal; the train lands where it was pushed.
  const shut = play(3, [tap("mirror"), a("train", 0.4), tap("mirror"), tap("mirror")]);
  assert.equal(shut.s.coal, "wagon");
  assert.equal(shut.s.gravity, 0);
  assert.equal(shut.s.trainX, 0.4);
  // Lined up under the stovepipe, the train stays there whatever the gravity.
  const under = play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("mirror"), tap("mirror")]);
  assert.equal(under.s.gravity, 0);
  assert.equal(under.s.trainX, E.TRAIN_ALIGN);
  assert.equal(play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror")]).s.trainX, E.TRAIN_ALIGN);
  // Once the hatch is open the train stays put under the pipe.
  assert.equal(play(3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), a("train", 0.9)]).s.trainX, E.TRAIN_ALIGN);
  // With the coal in the grate the mirror holds.
  const lockedSteps = [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), tap("mirror")];
  assert.equal(play(3, lockedSteps).s.gravity, 0);
  assert.match(play(3, lockedSteps).message, /will not turn/);
  const s0 = E.initial(3);
  const d0 = E.derive(3, s0);
  assert.equal(E.blocked(3, s0, d0, tap("hatch")), true);
  assert.equal(E.blocked(3, s0, d0, a("train", 0.5)), true);
  assert.equal(E.blocked(3, s0, d0, tap("mirror")), false);
  assert.deepEqual(E.nextCue(3, s0, d0), ["mirror", "left"]);
});

test("IV. The Weight of Smoke: the two rooms always have opposite gravity", () => {
  assert.equal(E.otherSide(E.GRAVITY_NORMAL), E.GRAVITY_REVERSED);
  assert.equal(E.otherSide(E.GRAVITY_REVERSED), E.GRAVITY_NORMAL);
  assert.equal(E.otherSide(E.GRAVITY_WEIGHTLESS), E.GRAVITY_WEIGHTLESS);
  // Straight from weightless back to normal (a twist) also sends the coal across: same chain.
  const twistDown = play(3, [a("twist", 0.5), a("train", E.TRAIN_ALIGN), tap("hatch"), a("twist", 0)]);
  assert.equal(twistDown.s.coal, "grate");
});

test("IV. The Weight of Smoke: a twisted mirror settles on the nearest stop", () => {
  assert.equal(play(3, [a("twist", 0.2)]).s.gravity, 0, "not far enough: it springs back");
  const side = play(3, [a("twist", 0.6)]);
  assert.equal(side.s.gravity, 0.5);
  assert.match(side.message, /^Weightless in both rooms\./);
  assert.equal(play(3, [a("twist", 0.9)]).s.gravity, 1);
  // Twisting runs the same chain as tapping: weightless, line up, hatch, reversed, normal, dove.
  const done = play(3, [a("twist", 0.5), a("train", E.TRAIN_ALIGN), tap("hatch"), a("twist", 1), a("twist", 0), place("bird")]);
  assert.equal(done.s.coal, "grate");
  assert.equal(done.d.solved, true);
  // Twisting straight from normal to reversed with the hatch shut moves no coal.
  assert.equal(play(3, [a("twist", 1)]).s.coal, "wagon");
});

test("Book: spreads unlock in order and carry the last keepsake", () => {
  const states = E.meta.map((_, i) => E.initial(i as E.Level));
  assert.equal(E.unlocked(states, 0), true);
  assert.equal(E.unlocked(states, 1), false);
  states[0] = play(0, [a("nest"), a("catch"), a("door"), place("bird")]).s;
  assert.equal(E.unlocked(states, 1), true);
  assert.equal(E.unlocked(states, 2), false);
  assert.deepEqual(([0, 1, 2, 3, 4] as E.Level[]).map(E.carried), [null, "bird", "shard", "ember", "ember"]);
});

test("Solved spreads ignore further input", () => {
  const done = play(0, [a("nest"), a("catch"), a("door"), place("bird")]).s;
  assert.deepEqual(E.reduce(0, done, a("door", 0)).state, done);
});

/** The storyboard engine now has all five spreads, so levels map one to one. */
const PARITY_LEVELS: E.Level[] = [0, 1, 2, 3, 4];

test("Parity: the port matches the storyboard engine on random play (L0-L4)", () => {
  const ids: Record<number, string[]> = {
    0: ["nest", "catch", "door", "bird"],
    1: ["apple", "mirror", "latch", "bird"],
    2: ["collar", "valve", "shard", "aim", "ice"],
    3: ["mirror", "twist", "train", "hatch", "bird"],
    4: ["time", "wedge", "ember"],
  };
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const values = [0, 0.1, 0.2, 0.3, 0.32, 0.35, 0.5, 0.52, 0.55, 0.6, 0.65, 0.7, 0.78, 0.8, 0.82, 0.9, 0.92, 0.95, 1, 1.3, -0.2];
  for (const level of PARITY_LEVELS) {
    for (let run = 0; run < 2000; run++) {
      let mine: any = E.initial(level);
      let theirs: any = R.initial(level);
      for (let step = 0; step < 14; step++) {
        const id = ids[level][Math.floor(rnd() * ids[level].length)];
        const action: any = { id, value: values[Math.floor(rnd() * values.length)] };
        const roll = rnd();
        if (roll < 0.25) action.placed = true;
        else if (roll < 0.4) action.dropped = true;
        const m = E.reduce(level, mine, action);
        const t = R.reduce(level, theirs, action);
        assert.deepEqual(m.state, t.state, `state differs at level ${level}, run ${run}, step ${step}`);
        assert.equal(m.message, t.message, `message differs at level ${level}, run ${run}, step ${step}`);
        assert.deepEqual(E.derive(level, m.state), R.derive(level, t.state));
        assert.deepEqual(E.nextCue(level, m.state, E.derive(level, m.state)), R.nextCue(level, t.state, R.derive(level, t.state)));
        assert.equal(E.stepHint(level, m.state, E.derive(level, m.state)), R.stepHint(level, t.state, R.derive(level, t.state)));
        mine = m.state;
        theirs = t.state;
      }
    }
  }
});

test("meta, progression and keepsakes match the storyboard exactly (all five spreads)", () => {
  assert.deepEqual(E.meta, R.meta);
  assert.equal(R.meta.length, 5);
  const theirs = PARITY_LEVELS.map((l) => R.initial(l));
  const mine = PARITY_LEVELS.map((l) => E.initial(l));
  assert.deepEqual(mine, theirs);
  for (const l of PARITY_LEVELS) {
    assert.equal(E.unlocked(mine, l), R.unlocked(theirs, l));
    assert.deepEqual(E.carried(l), R.carried(l));
  }
  const smoke = E.meta[3];
  assert.equal(smoke.title, "The Weight of Smoke");
  assert.equal(smoke.hint.length, 3);
  assert.equal(E.carried(3), "ember");
  for (const step of [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")]) {
    mine[3] = E.reduce(3, mine[3], step).state;
  }
  assert.equal(E.unlocked(mine, 4), true);
  for (const k of ["TRAIN_ALIGN", "ALIGN_HALF", "APPLE_STOP", "MIRROR_WITHIN"]) assert.equal((E as any)[k], R[k]);
  assert.deepEqual(R.TRAIN_SNAPS, [{ to: E.TRAIN_ALIGN, within: E.ALIGN_HALF }]);
});

test("feedback rules follow game.js", () => {
  const s0 = E.initial(0);
  const d0 = E.derive(0, s0);
  assert.equal(E.blocked(0, s0, d0, a("door", 0.5)), true);
  assert.equal(E.blocked(0, s0, d0, a("nest", 0.5)), false);
  assert.deepEqual(E.nextCue(0, s0, d0), ["nest", "right"]);
  const s1 = E.reduce(0, s0, a("nest", 1)).state;
  const d1 = E.derive(0, s1);
  assert.equal(E.soundFor(s0, s1, d0, d1), "click");
  assert.deepEqual(E.nextCue(0, s1, d1), ["catch", "down"]);
  const s2 = E.reduce(0, s1, a("catch", 1)).state;
  assert.equal(E.blocked(0, s2, E.derive(0, s2), a("door", 0.5)), false);
});

test("turning the page goes I -> II -> III -> IV -> V -> I, and replays when the next spread has no view", () => {
  const all = () => true;
  assert.deepEqual(turnPage(0, all), { kind: "next", level: 1 });
  assert.deepEqual(turnPage(3, all), { kind: "next", level: 4 });
  assert.deepEqual(turnPage(4, all), { kind: "next", level: 0 });
  const onlyI = (l: number) => l === 0;
  assert.deepEqual(turnPage(0, onlyI), { kind: "replay", level: 0, missing: 1 });
  // From the last spread the book wraps to I, which exists.
  assert.deepEqual(turnPage(4, onlyI), { kind: "next", level: 0 });
});

test("every step of every spread has one hint, and the aim cue is a sideways slide", () => {
  // Walk each spread along its solution; at every step the hint and the cue agree.
  const walk: [E.Level, E.BtpAction[]][] = [
    [0, [a("nest", 1), a("catch", 1), a("door", 1), { id: "bird", placed: true } as E.BtpAction]],
    [1, [a("apple", 0.4), a("mirror", E.mirrorAt("gutter")), a("mirror", E.mirrorAt("stop")), a("apple", 1)]],
    [2, [a("collar", 1), a("valve", 1), { id: "shard", placed: true } as E.BtpAction, a("aim", 0.8), a("ice", 1)]],
    [3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")]],
    [4, [a("time", 1), { id: "wedge" } as E.BtpAction, { id: "wedge", placed: true } as E.BtpAction, a("time", 0), { id: "ember", placed: true } as E.BtpAction]],
  ];
  for (const [level, actions] of walk) {
    let s = E.initial(level);
    const seen = new Set<string>();
    for (const act of actions) {
      const d = E.derive(level, s);
      if (!d.solved) {
        const hint = E.stepHint(level, s, d);
        assert.ok(hint.length > 0, "no hint at level " + level + " " + JSON.stringify(s));
        seen.add(hint);
        const cue = E.nextCue(level, s, d)!;
        if (cue[0] === "shard-aim") assert.equal(cue[1], "sideways");
      }
      s = E.reduce(level, s, act).state;
    }
    assert.equal(E.derive(level, s).solved, true, "walk does not solve level " + level);
    assert.equal(E.stepHint(level, s, E.derive(level, s)), "");
    assert.ok(seen.size >= 3, "hints do not change with the step at level " + level);
  }
});

test("each step's hint names the gesture its cue asks for", () => {
  // The words a hint must use for the cue's direction (the path and ghost follow the same cue).
  const words: { [dir: string]: RegExp } = {
    right: /right/i, left: /left/i, up: /lift|up/i, down: /toward you/i, sideways: /sideways/i,
    place: /carry/i, clockwise: /turn/i, tap: /tap/i,
  };
  const walk: [E.Level, E.BtpAction[]][] = [
    [0, [a("nest", 1), a("catch", 1), a("door", 1), { id: "bird", placed: true } as E.BtpAction]],
    [1, [a("apple", E.APPLE_STOP), a("mirror", E.mirrorAt("gutter")), a("mirror", E.mirrorAt("stop")), a("apple", 1)]],
    [2, [a("collar", 1), a("valve", 1), { id: "shard", placed: true } as E.BtpAction, a("aim", 0.8), a("ice", 1)]],
    [3, [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")]],
    [4, [a("time", 1), { id: "wedge" } as E.BtpAction, { id: "wedge", placed: true } as E.BtpAction, a("time", 0), { id: "ember", placed: true } as E.BtpAction]],
  ];
  for (const [level, actions] of walk) {
    let s = E.initial(level);
    for (const act of actions) {
      const d = E.derive(level, s);
      const cue = E.nextCue(level, s, d);
      if (cue) {
        const hint = E.stepHint(level, s, d);
        // Doors and carried things are cued by their storyboard side, but the gesture is a
        // swing or a carry.
        const carried = ["bird", "shard", "wedge", "ember"].includes(cue[0]);
        const want = cue[0].endsWith("door") ? /swing/i : carried ? /carry/i : words[cue[1]];
        assert.match(hint, want, `level ${level} step ${cue[0]} (${cue[1]}): "${hint}"`);
      }
      s = E.reduce(level, s, act).state;
    }
  }
});

test("the wedge's seat is at the night gate, and a daylight drop is not taken", () => {
  const night = E.reduce(4, E.initial(4), a("time", 1)).state;
  const held = E.reduce(4, night, { id: "wedge" } as E.BtpAction).state;
  assert.match(E.stepHint(4, held, E.derive(4, held)), /night gate/);
  const day = E.reduce(4, held, a("time", 0)).state;
  const dropped = E.reduce(4, day, { id: "wedge", placed: true } as E.BtpAction).state as any;
  assert.notEqual(dropped.wedge, "placed", "the book must show this drop as refused (coral), not taken");
});

test("a drop is accepted exactly when it earns a beat, for each carry", () => {
  // Spread I: the bird into the ring by the egg once a door is open.
  let s0 = E.initial(0);
  assert.equal(E.dropAccepted(0, s0, "bird"), false, "caged bird");
  for (const act of [a("nest", 1), a("catch", 1), a("door", 1)]) s0 = E.reduce(0, s0, act).state;
  assert.equal(E.dropAccepted(0, s0, "bird"), true);
  // Spread II: no carry any more. The bird goes where the mirror looks, so a drop never takes.
  let s1 = E.initial(1);
  for (const act of [a("apple", E.APPLE_STOP), a("mirror", E.mirrorAt("stop"))]) s1 = E.reduce(1, s1, act).state;
  assert.equal(E.dropAccepted(1, s1, "bird"), false);
  // Spread III: the shard onto the baluster once the valve is open.
  let s2 = E.initial(2);
  // (The engine takes the shard any time; the view only offers it once the valve is open.)
  for (const act of [a("collar", 1), a("valve", 1)]) s2 = E.reduce(2, s2, act).state;
  assert.equal(E.dropAccepted(2, s2, "shard"), true);
  // Spread V: the wedge only at night, the ember only with both gates open.
  let s3 = E.reduce(4, E.initial(4), a("time", 1)).state;
  s3 = E.reduce(4, s3, { id: "wedge" } as E.BtpAction).state;
  assert.equal(E.dropAccepted(4, s3, "wedge"), true, "night: the wedge holds the gate");
  const day = E.reduce(4, s3, a("time", 0)).state;
  assert.equal(E.dropAccepted(4, day, "wedge"), false, "daylight: the wedge falls back (coral, not brass)");
  // (Like the shard, the ember is only offered by the view once both gates are open.)
  let s4 = E.reduce(4, s3, { id: "wedge", placed: true } as E.BtpAction).state;
  s4 = E.reduce(4, s4, a("time", 0)).state;
  assert.equal(E.dropAccepted(4, s4, "ember"), true);
});

test("a probe is a working tap only when the engine takes it", () => {
  assert.equal(E.actionTakes(3, E.initial(3), { id: "mirror", value: 1 }), true, "spread IV: the mirror turns a quarter (success, not a refusal)");
  assert.equal(E.actionTakes(0, E.initial(0), { id: "door", value: 0.5 }), false, "spread I: the locked door is a 'not yet'");
  assert.equal(E.actionTakes(1, E.initial(1), { id: "latch", value: 0.5 }), false, "spread II: the hidden latch is a 'not yet'");
  assert.equal(E.actionTakes(2, E.initial(2), { id: "ice", value: 0.5 }), false, "spread III: the frozen casing is a 'not yet'");
  assert.equal(E.actionTakes(2, E.initial(2), { id: "valve", value: 0.5 }), false, "spread III: the valve under the fire is a 'not yet'");
});

test("spread IV's hatch and mirror taps: working only when the engine takes them", () => {
  const w = { ...(E.initial(3) as E.SmokeState), gravity: E.GRAVITY_WEIGHTLESS };
  const hatch = { id: "hatch" as const, value: 1 };
  assert.equal(E.actionTakes(3, { ...w, trainX: 0.05 }, hatch), false, "the hatch is not under the stovepipe yet: 'not yet'");
  assert.equal(E.actionTakes(3, { ...w, trainX: E.TRAIN_ALIGN }, hatch), true, "lined up: the hatch opens");
  assert.equal(E.actionTakes(3, { ...w, trainX: E.TRAIN_ALIGN, hatch: true }, hatch), false, "already open: nothing to do (the view offers no tap then)");
  const lit = { ...w, trainX: E.TRAIN_ALIGN, hatch: true, coal: "grate" as const };
  assert.equal(E.actionTakes(3, lit, { id: "mirror", value: 1 }), false, "the coal is in the grate: the mirror is locked");
});

test("IV. The Weight of Smoke: a train pushed past the stovepipe is cued back left", () => {
  const past = play(3, [tap("mirror"), a("train", 0.94)]);
  assert.deepEqual(E.nextCue(3, past.s, past.d), ["train", "left"]);
  assert.match(E.stepHint(3, past.s, past.d), /back left/);
  const short = play(3, [tap("mirror"), a("train", 0.2)]);
  assert.deepEqual(E.nextCue(3, short.s, short.d), ["train", "right"]);
});

const W0 = [a("nest"), a("catch"), a("door"), place("bird")];
const W1 = [a("apple", 0.4), a("mirror", E.mirrorAt("gutter")), a("mirror", E.mirrorAt("stop")), a("apple")];
const W2 = [a("collar"), a("valve"), place("shard"), a("aim", 0.8), a("ice")];
const W3 = [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")];

test("III -> IV: the page turns only once Flame and Frost is solved, and stays turnable", () => {
  const states = E.meta.map((_, i) => E.initial(i as E.Level));
  states[0] = play(0, W0).s;
  states[1] = play(1, W1).s;
  states[2] = play(2, W2.slice(0, -1)).s;
  assert.equal(E.unlocked(states, 3), false, "cracked but unsolved: IV stays locked");
  states[2] = play(2, W2).s;
  assert.equal(E.unlocked(states, 3), true);
  for (const act of [a("collar", 0), a("valve", 0), a("aim", 0), a("ice", 0)]) {
    states[2] = E.reduce(2, states[2], act).state as any;
    assert.equal(E.unlocked(states, 3), true, "no refreeze or relock after solving");
  }
});

test("IV: a premature dove grab changes nothing; the dove lights the grate only once the coal is there", () => {
  for (const early of [[], [tap("mirror")], [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch")]]) {
    const r = play(3, [...early, place("bird")]);
    assert.equal(r.s.lit, false);
    assert.equal(r.d.solved, false);
  }
  assert.equal(play(3, [a("bird")]).s.lit, false);
  const done = play(3, W3);
  assert.equal(done.s.lit, true);
  const states = E.meta.map((_, i) => E.initial(i as E.Level));
  states[2] = play(2, W2).s;
  states[3] = done.s;
  assert.equal(E.unlocked(states, 4), true);
  states[3] = play(3, W3.slice(0, -1)).s;
  assert.equal(E.unlocked(states, 4), false);
});

test("II -> III: the carried mirror shard measurably boosts Flame and Frost's heat (vs II skipped)", () => {
  const steps = [a("collar"), a("valve", 0.5), place("shard"), a("aim", 0.8)];
  const run = (hasShard: boolean) => {
    let s = E.initial(2, hasShard);
    for (const act of steps) s = E.reduce(2, s, act).state;
    return { s: s as any, d: E.derive(2, s) as any };
  };
  const skipped = run(false);
  const carried = run(true);
  assert.equal(skipped.d.shardBonus, false);
  assert.equal(carried.d.shardBonus, true);
  assert.ok(carried.d.heat > skipped.d.heat, "carrying the shard raises the heat");
  assert.ok(carried.d.frost < skipped.d.frost, "and melts more frost");
  assert.equal(skipped.d.loose, false, "half a valve is not enough without the keepsake");
  assert.equal(carried.d.loose, true, "with the keepsake the ice lets go at half a valve");
  // The pipe alone never frees the ice, keepsake or not: the shard must still be placed and aimed.
  let pipeOnly = E.initial(2, true);
  for (const act of [a("collar"), a("valve")]) pipeOnly = E.reduce(2, pipeOnly, act).state;
  assert.equal((E.derive(2, pipeOnly) as any).loose, false);
  // Progression wires it: the shard is carried only once spread II is solved, and parity holds.
  const states = E.meta.map((_, i) => E.initial(i as E.Level));
  assert.equal((E.withKeepsake(states, 2) as any).shardCarried, false);
  states[1] = play(1, W1).s;
  const arrived = E.withKeepsake(states, 2) as any;
  assert.equal(arrived.shardCarried, true);
  assert.deepEqual(arrived, R.withKeepsake(states, 2));
  assert.deepEqual(E.derive(2, carried.s), R.derive(2, carried.s));
  assert.equal(E.withKeepsake(states, 0), states[0]);
});

test("I-V keepsake carry-through: pipeWarmth, emberBonus and doveBonus match the reference engine", () => {
  for (const engine of [E, R] as any[]) {
    const warm = (has: boolean) => {
      let s = engine.initial(2, has);
      for (const act of [a("collar"), a("valve")]) s = engine.reduce(2, s, act).state;
      return engine.derive(2, s);
    };
    assert.equal(warm(false).pipeWarmth, 0);
    assert.ok(warm(true).pipeWarmth > 0);
    assert.ok(warm(true).heat > warm(false).heat);
    assert.equal(warm(true).loose, false, "pipe alone still cannot solve III");
    assert.equal(engine.derive(3, engine.initial(3, true)).emberBonus, true);
    assert.equal(engine.derive(3, engine.initial(3)).emberBonus, false);
    const dove = engine.derive(4, engine.initial(4, true));
    assert.equal(dove.doveBonus, true);
    assert.ok(dove.zenithHalf > engine.derive(4, engine.initial(4)).zenithHalf);
  }
  for (const l of [2, 3, 4] as E.Level[]) {
    for (const has of [false, true]) assert.deepEqual(E.initial(l, has), R.initial(l, has));
  }
  for (const k of ["ZENITH_AT", "ZENITH_HALF", "DOVE_ZENITH_BONUS"]) assert.equal((E as any)[k], R[k]);
  const mine = E.meta.map((_, i) => E.initial(i as E.Level));
  const theirs = E.meta.map((_, i) => R.initial(i));
  mine[2] = theirs[2] = play(2, [a("collar"), a("valve"), place("shard"), a("aim", 0.8), a("ice")]).s;
  assert.equal((E.withKeepsake(mine, 3) as any).emberCarried, true);
  assert.deepEqual(E.withKeepsake(mine, 3), R.withKeepsake(theirs, 3));
  const smoke = [tap("mirror"), a("train", E.TRAIN_ALIGN), tap("hatch"), tap("mirror"), tap("mirror"), place("bird")];
  mine[3] = theirs[3] = play(3, smoke).s;
  assert.equal((E.withKeepsake(mine, 4) as any).doveCarried, true);
  assert.deepEqual(E.withKeepsake(mine, 4), R.withKeepsake(theirs, 4));
});
