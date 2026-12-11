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

test('III -> IV: the page turns only once Flame and Frost is solved, and stays turnable', () => {
  const states = E.meta.map((_, i) => E.initial(i));
  states[0] = play(0, walks[0]).s;
  states[1] = play(1, walks[1]).s;
  const almost = play(2, walks[2].slice(0, -1));
  states[2] = almost.s;
  assert.equal(E.unlocked(states, 3), false, 'cracked but unsolved: IV stays locked');
  states[2] = play(2, walks[2]).s;
  assert.equal(E.unlocked(states, 3), true);
  // Further input (cooling, re-aiming, closing the valve) cannot refreeze or relock it.
  for (const act of [a('collar', 0), a('valve', 0), a('aim', 0), a('ice', 0)]) {
    states[2] = E.reduce(2, states[2], act).state;
    assert.equal(E.unlocked(states, 3), true);
  }
});

test('IV: a premature dove grab changes nothing; the dove lights the grate only once the coal is there', () => {
  for (const early of [[], [tap('mirror')], [tap('mirror'), a('train', E.TRAIN_ALIGN), tap('hatch')]]) {
    const r = play(3, [...early, place('bird')]);
    assert.equal(r.s.lit, false);
    assert.equal(r.d.solved, false);
  }
  assert.equal(play(3, [a('bird')]).s.lit, false);
  const done = play(3, smoke);
  assert.equal(done.s.lit, true);
  const states = E.meta.map((_, i) => E.initial(i));
  states[2] = play(2, walks[2]).s;
  states[3] = done.s;
  assert.equal(E.unlocked(states, 4), true);
  states[3] = play(3, smoke.slice(0, -1)).s;
  assert.equal(E.unlocked(states, 4), false);
});

test('II -> III: the carried mirror shard measurably boosts Flame and Frost\'s heat (vs II skipped)', () => {
  const steps = [a('collar'), a('valve', .5), place('shard'), a('aim', .8)];
  const run = hasShard => {
    let s = E.initial(2, hasShard);
    for (const act of steps) s = E.reduce(2, s, act).state;
    return { s, d: E.derive(2, s) };
  };
  const skipped = run(false);
  const carried = run(true);
  assert.equal(skipped.d.shardBonus, false);
  assert.equal(carried.d.shardBonus, true);
  assert.ok(carried.d.heat > skipped.d.heat);
  assert.ok(carried.d.frost < skipped.d.frost);
  assert.equal(skipped.d.loose, false);
  assert.equal(carried.d.loose, true);
  let pipeOnly = E.initial(2, true);
  for (const act of [a('collar'), a('valve')]) pipeOnly = E.reduce(2, pipeOnly, act).state;
  assert.equal(E.derive(2, pipeOnly).loose, false, 'the pipe alone never frees the ice');
  const states = E.meta.map((_, i) => E.initial(i));
  assert.equal(E.withKeepsake(states, 2).shardCarried, false);
  states[1] = play(1, walks[1]).s;
  assert.equal(E.withKeepsake(states, 2).shardCarried, true);
});

test('I-V keepsakes: shard pipeWarmth, ember emberBonus (IV), dove doveBonus widening V zenith harmony', () => {
  const warm = (has) => {
    let s = E.initial(2, has);
    for (const act of [a('collar'), a('valve')]) s = E.reduce(2, s, act).state;
    return E.derive(2, s);
  };
  assert.equal(warm(false).pipeWarmth, 0);
  assert.ok(warm(true).pipeWarmth > 0 && warm(true).pipeWarmth <= 0.05);
  assert.ok(warm(true).heat > warm(false).heat);
  assert.equal(warm(true).loose, false, 'pipe + warmth alone still cannot solve III');
  assert.equal(warm(true).solved, false);

  assert.equal(E.derive(3, E.initial(3)).emberBonus, false);
  assert.equal(E.derive(3, E.initial(3, true)).emberBonus, true);
  const plain = E.derive(4, E.initial(4));
  const dove = E.derive(4, E.initial(4, true));
  assert.equal(plain.doveBonus, false);
  assert.equal(dove.doveBonus, true);
  assert.ok(dove.zenithHalf > plain.zenithHalf && dove.zenithHalf - plain.zenithHalf < 0.1);
  const edge = E.ZENITH_AT + E.ZENITH_HALF + E.DOVE_ZENITH_BONUS / 2;
  assert.equal(E.derive(4, { ...E.initial(4), time: edge }).zenithHarmony, false);
  assert.equal(E.derive(4, { ...E.initial(4, true), time: edge }).zenithHarmony, true);

  const states = E.meta.map((_, i) => E.initial(i));
  assert.equal(E.withKeepsake(states, 3).emberCarried, false);
  assert.equal(E.withKeepsake(states, 4).doveCarried, false);
  states[2] = play(2, walks[2]).s;
  assert.equal(E.withKeepsake(states, 3).emberCarried, true);
  states[3] = play(3, smoke).s;
  assert.equal(E.withKeepsake(states, 4).doveCarried, true);
  assert.equal(E.withKeepsake(states, 1), states[1]);
});
