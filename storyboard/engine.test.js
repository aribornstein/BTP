const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('./engine.js');

function play(level, actions) {
  let s = E.initial(level);
  let message = '';
  for (const action of actions) ({ state: s, message } = E.reduce(level, s, action));
  return { s, d: E.derive(level, s), message };
}
const a = (id, value = 1) => ({ id, value });
const place = id => ({ id, placed: true });
const tap = id => ({ id, value: 1 });
const GUTTER = E.mirrorAt('gutter');
const STOP = E.mirrorAt('stop');
const smoke = [tap('mirror'), a('train', E.TRAIN_ALIGN), tap('hatch'), tap('mirror'), tap('mirror'), place('bird')];
const walks = [
  [a('nest'), a('catch'), a('door'), place('bird')],
  [a('apple', .4), a('mirror', GUTTER), a('mirror', STOP), a('apple')],
  [a('collar'), a('valve'), place('shard'), a('aim', .8), a('ice')],
  smoke,
  [a('time'), a('wedge'), place('wedge'), a('time', 0), place('ember')]
];

test('five spreads with the right titles and keepsakes', () => {
  assert.deepEqual(E.meta.map(m => m.title), [
    'Elective Affinities', 'The Treachery of Reflection', 'Flame and Frost', 'The Weight of Smoke', 'The Empire of Time']);
  assert.deepEqual(E.meta.map(m => m.keepsake), ['bird', 'shard', 'ember', 'ember', null]);
  assert.deepEqual([0, 1, 2, 3, 4].map(E.carried), [null, 'bird', 'shard', 'ember', 'ember']);
});

test('every spread solves along its walkthrough, and not before the last step', () => {
  walks.forEach((walk, level) => {
    assert.equal(play(level, walk).d.solved, true, 'level ' + level);
    assert.equal(play(level, walk.slice(0, -1)).d.solved, false, 'level ' + level + ' early');
  });
});

test('spreads unlock in order along the full chain', () => {
  const states = E.meta.map((_, i) => E.initial(i));
  assert.equal(E.unlocked(states, 0), true);
  for (let l = 1; l < 5; l++) {
    assert.equal(E.unlocked(states, l), false);
    states[l - 1] = play(l - 1, walks[l - 1]).s;
    assert.equal(E.unlocked(states, l), true);
  }
  assert.deepEqual(E.solvedAll(states).slice(0, 4), [true, true, true, true]);
});

test('I. the doors need the nest and the catch; the bird must be carried', () => {
  assert.equal(play(0, [a('door')]).s.door, 0);
  assert.equal(play(0, [a('catch'), a('door')]).s.door, 0);
  const open = play(0, [a('nest'), a('catch'), a('door')]);
  assert.equal(open.d.birdFree, true);
  assert.equal(open.d.solved, false);
  assert.equal(play(0, [place('bird')]).s.bird, 'caged');
  assert.deepEqual(play(0, walks[0]).d.beats, [true, true, true, true]);
});

test('I. a short catch pull is refused out loud, not silently', () => {
  const r = play(0, [a('nest'), a('catch', .4)]);
  assert.equal(r.s.unlocked, false);
  assert.match(r.message, /all the way toward you/);
  const s = r.s;
  assert.equal(E.blocked(0, s, E.derive(0, s), a('catch', .4)), true);
  assert.equal(E.blocked(0, s, E.derive(0, s), a('catch', .9)), false);
  assert.equal(play(0, [a('nest'), a('catch')]).s.unlocked, true);
});

test('II. the stop holds; the mirror shows what it points at; the hand cannot enter', () => {
  assert.equal(play(1, [a('apple')]).s.apple, E.APPLE_STOP);
  assert.equal(play(1, [a('mirror', E.mirrorAt('bowler'))]).d.aim, 'bowler');
  assert.equal(play(1, [a('mirror', .45)]).d.aim, null);
  const glass = play(1, [a('apple'), a('mirror', STOP), a('latch')]);
  assert.equal(glass.d.latchVisible, true);
  assert.equal(glass.s.stop, false);
  assert.match(glass.message, /glass/);
  assert.equal(play(1, [place('bird')]).s.bird, 'gutter');
});

test('II. the mirror cannot clear the stop or solve without the apple at the stop', () => {
  const found = play(1, [a('mirror', GUTTER)]);
  assert.equal(found.s.bird, 'mirror');
  const early = play(1, [a('mirror', GUTTER), a('mirror', STOP)]);
  assert.equal(early.s.stop, false);
  assert.match(early.message, /nothing to land on/);
  assert.equal(play(1, [a('mirror', GUTTER), a('mirror', STOP), a('apple', .2)]).s.stop, false);
  assert.equal(play(1, [a('mirror', GUTTER), a('mirror', STOP), a('apple', 1)]).d.solved, false);
  assert.equal(play(1, [a('mirror', GUTTER), a('mirror', STOP), a('apple')]).s.stop, true);
  assert.equal(play(1, [a('apple', 1), a('mirror', 1)]).d.solved, false);
});

test('II -> III. the shard keepsake is carried and needed for the beam', () => {
  assert.equal(E.carried(2), 'shard');
  assert.equal(play(2, [a('collar'), a('valve'), a('ice')]).d.solved, false, 'valve alone cannot free the ice');
  const open = [a('collar'), a('valve')];
  assert.equal(play(2, [...open, place('shard'), a('aim', .3)]).d.loose, false);
  assert.equal(play(2, [...open, place('shard'), a('aim', .8)]).d.loose, true);
  assert.equal(play(2, [place('shard'), a('aim', .8)]).d.loose, false);
  assert.equal(play(2, [a('aim', .8)]).s.aim, .3);
  const pipe = play(2, open);
  assert.deepEqual(E.nextCue(2, pipe.s, pipe.d), ['shard', 'up']);
  assert.match(E.stepHint(2, pipe.s, pipe.d), /shard/);
});

test('IV. The Weight of Smoke: walkthrough step by step', () => {
  const float = play(3, [tap('mirror')]);
  assert.equal(float.s.gravity, .5);
  assert.equal(float.d.trainFree, true);
  assert.equal(play(3, [tap('mirror'), a('train', .3)]).d.aligned, false);
  assert.equal(play(3, [tap('mirror'), a('train', E.TRAIN_ALIGN)]).d.aligned, true);
  const open = play(3, [tap('mirror'), a('train', E.TRAIN_ALIGN), tap('hatch')]);
  assert.equal(open.s.hatch, true);
  assert.equal(open.s.coal, 'wagon');
  const up = play(3, smoke.slice(0, 4));
  assert.equal(up.s.gravity, 1);
  assert.equal(up.s.coal, 'wagon');
  const down = play(3, smoke.slice(0, 5));
  assert.equal(down.s.coal, 'grate');
  assert.equal(down.d.solved, false);
  assert.equal(play(3, smoke).d.solved, true);
  assert.deepEqual(play(3, smoke).d.beats, [true, true, true, true]);
});

test('IV. refusals, detent and overshoot cue', () => {
  assert.equal(play(3, [a('train', .5)]).s.trainX, 0);
  assert.equal(play(3, [tap('mirror'), tap('hatch')]).s.hatch, false);
  assert.match(play(3, [place('bird')]).message, /grate is empty/);
  const locked = play(3, [...smoke.slice(0, 5), tap('mirror')]);
  assert.equal(locked.s.gravity, 0);
  assert.match(locked.message, /will not turn/);
  assert.deepEqual(E.TRAIN_SNAPS, [{ to: E.TRAIN_ALIGN, within: E.ALIGN_HALF }]);
  const past = play(3, [tap('mirror'), a('train', .94)]);
  assert.deepEqual(E.nextCue(3, past.s, past.d), ['train', 'left']);
  assert.equal(play(3, [a('twist', .6)]).s.gravity, .5);
  assert.equal(E.otherSide(0), 1);
  assert.equal(E.otherSide(.5), .5);
});

test('V. Empire of Time: gates, wedge and the lamp', () => {
  assert.equal(play(4, [a('time', 0)]).d.solved, false);
  assert.equal(play(4, [a('time'), a('wedge'), a('time', 0)]).s.wedge, 'held');
  const gates = play(4, [a('time'), a('wedge'), place('wedge'), a('time', 0)]);
  assert.equal(gates.d.gatesOpen, true);
  assert.equal(gates.d.solved, false);
  assert.match(gates.message, /own hour/);
  const book = play(4, walks[4]);
  assert.equal(book.d.empire, true);
  assert.equal(book.d.solved, true);
});

test('V. the ember cannot light the lamp before both gates are open', () => {
  const early = play(4, [place('ember')]);
  assert.equal(early.s.lamp, false);
  assert.match(early.message, /Both gates must stand open/);
  const lampFirst = play(4, [place('ember'), a('time'), a('wedge'), place('wedge'), a('time', 0)]);
  assert.equal(lampFirst.s.lamp, false);
  assert.equal(lampFirst.d.solved, false);
  const oneGate = play(4, [a('time'), place('ember')]);
  assert.equal(oneGate.s.lamp, false);
  assert.equal(E.dropAccepted(4, E.initial(4), 'ember'), false);
});

test('every step of every spread has a hint and a cue until solved', () => {
  walks.forEach((walk, level) => {
    let s = E.initial(level);
    for (const act of walk) {
      const d = E.derive(level, s);
      assert.ok(E.stepHint(level, s, d).length > 0, 'hint at level ' + level);
      assert.ok(E.nextCue(level, s, d), 'cue at level ' + level);
      s = E.reduce(level, s, act).state;
    }
    assert.equal(E.nextCue(level, s, E.derive(level, s)), null);
  });
});

test('blocked moves explain themselves and change nothing', () => {
  const cases = [
    [0, [a('door')]], [0, [a('catch')]], [0, [place('bird')]],
    [1, [a('apple'), a('mirror', STOP), a('latch')]], [1, [place('bird')]],
    [2, [a('valve')]], [2, [a('ice')]], [2, [a('collar'), a('valve'), a('ice')]],
    [3, [a('train', .5)]], [3, [tap('hatch')]],
    [4, [a('time', 0)]], [4, [place('ember')]]
  ];
  for (const [level, actions] of cases) {
    const before = play(level, actions.slice(0, -1)).s;
    const { s, message } = play(level, actions);
    assert.notEqual(message, '', `level ${level} ${JSON.stringify(actions.at(-1))}`);
    if (level !== 4 || actions.length > 1) assert.deepEqual(s, before);
  }
});

test('solved spreads ignore further input', () => {
  const done = play(0, walks[0]).s;
  assert.deepEqual(E.reduce(0, done, a('door', 0)).state, done);
});
