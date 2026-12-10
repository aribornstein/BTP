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

test('I. Elective Affinities: the doors need the nest and the catch', () => {
  assert.equal(play(0, [a('door')]).s.door, 0);
  assert.equal(play(0, [a('catch'), a('door')]).s.door, 0);
  const open = play(0, [a('nest'), a('catch'), a('door')]);
  assert.equal(open.d.birdFree, true);
  assert.equal(open.d.solved, false, 'opening the doors is no longer the end');
});

test('I. Elective Affinities: the bird must be carried across the spine', () => {
  assert.equal(play(0, [place('bird')]).s.bird, 'caged');
  assert.equal(play(0, [a('nest'), a('catch'), a('door'), { id: 'bird', dropped: true }]).s.bird, 'caged');
  const done = play(0, [a('nest'), a('catch'), a('door'), place('bird')]);
  assert.equal(done.s.bird, 'perched');
  assert.equal(done.d.solved, true);
  assert.deepEqual(done.d.beats, [true, true, true, true]);
});

test('II. Reflection: the stop holds and the hand cannot reach into the glass', () => {
  assert.equal(play(1, [a('apple')]).s.apple, .35);
  const glass = play(1, [a('apple'), a('mirror'), a('latch')]);
  assert.equal(glass.s.stop, false);
  assert.match(glass.message, /glass/);
});

test('II. Reflection: the bird reaches the reflected stop', () => {
  assert.equal(play(1, [place('bird')]).s.bird, 'gutter', 'mirror closed');
  assert.equal(play(1, [a('mirror'), place('bird')]).s.bird, 'gutter', 'apple not at the stop');
  const freed = play(1, [a('apple'), a('mirror'), place('bird')]);
  assert.equal(freed.s.stop, true);
  assert.equal(freed.s.bird, 'mirror');
  assert.equal(freed.d.solved, false);
  assert.equal(play(1, [a('apple'), a('mirror'), place('bird'), a('mirror', 0), a('apple')]).d.solved, true, 'the stop stays clear');
});

test('III. Flame and Frost: the baluster alone cannot free the ice', () => {
  assert.equal(play(2, [a('valve'), a('ice')]).d.solved, false);
  const pipe = play(2, [a('collar'), a('valve')]);
  assert(pipe.d.crack > 0 && pipe.d.crack < 1);
  assert.equal(pipe.d.loose, false);
  assert.equal(play(2, [a('collar'), a('valve'), a('ice')]).d.solved, false);
});

const tilt = value => ({ id: 'tilt', value });
const open = [a('collar'), a('valve')];
const balanced = [...open, tilt(.4)];

test('III. Flame and Frost: the valve alone cracks the ice, but it holds', () => {
  const held = play(2, open);
  assert.equal(held.d.loose, false);
  assert.equal(held.d.crackStage, 2);
  assert.equal(held.d.needsTilt, true, 'the open valve asks for the book to be tipped');
  assert.match(held.message, /cracked, but it holds\. Heat rises/);
  const pulled = play(2, [...open, a('ice')]);
  assert.equal(pulled.d.solved, false);
  assert.equal(pulled.s.icePull, 0);
});

test('III. Flame and Frost: tilting the book lets heat climb the baluster to the ice', () => {
  assert.equal(play(2, [tilt(.4)]).d.flow, 0, 'tilting without an open valve moves no heat');
  assert.equal(play(2, [...open, tilt(.3)]).d.loose, false, 'a shallow tilt is not enough');
  const tipped = play(2, balanced);
  assert.equal(tipped.d.loose, true);
  assert.equal(tipped.d.uphill, true);
  assert(tipped.d.flow > play(2, open).d.flow, 'heat flows faster uphill');
  assert.equal(play(2, [tilt(.4), ...open]).d.loose, true, 'tilt first, valve second works too');
  assert.equal(play(2, [a('collar'), a('valve', .6), tilt(.5)]).d.loose, false, 'a half-open valve cannot split the ice');
});

test('III. Flame and Frost: too much heat refreezes the drips before they reach the fire', () => {
  const steep = play(2, [...open, tilt(1)]);
  assert.equal(steep.d.loose, true);
  assert(steep.d.refreeze >= .99);
  assert.equal(steep.d.water, 0);
  assert.equal(steep.d.calm, false);
  assert(steep.d.icicles > .9, 'the drips freeze into icicles on the baluster');
  assert(steep.d.frost > play(2, balanced).d.frost, 'frost creeps back');
  assert(steep.d.fire > play(2, balanced).d.fire, 'the fire is not calmed');
  assert.equal(steep.d.crackStage, 4, 'refreezing never undoes a latched crack');
  const pulled = play(2, [...open, tilt(1), a('ice')]);
  assert.equal(pulled.d.solved, false);
  assert.match(pulled.message, /meltwater/);
  assert.equal(play(2, [...open, tilt(1), tilt(.45), a('ice')]).d.solved, true, 'easing the tilt lets the water through');
  assert.equal(play(2, [...open, tilt(1), a('valve', .8), a('ice')]).d.solved, false, 'still too steep');
});

test('III. Flame and Frost: balanced heat and meltwater free both figures together', () => {
  const ready = play(2, balanced);
  assert.equal(ready.d.calm, true);
  assert(ready.d.water >= .6);
  assert(ready.d.fire < .3, 'meltwater calms the flame');
  const done = play(2, [...balanced, a('ice')]);
  assert.equal(done.d.solved, true);
  assert.deepEqual(done.d.beats, [true, true, true, true]);
  const pulled = play(2, [...balanced, a('ice', .3)]);
  assert.equal(pulled.s.icePull, .3);
  // Loose is latched: lowering the tilt keeps the casing loose, and the cooler water still calms the fire.
  const cooled = play(2, [...balanced, tilt(.3), a('ice')]);
  assert.equal(cooled.d.crackStage, 4);
  assert.equal(cooled.d.solved, true);
});

test('III. Flame and Frost: tilting the wrong way does nothing harmful', () => {
  const wrong = play(2, [...open, tilt(-1)]);
  assert.equal(wrong.d.rise, 0);
  assert.equal(wrong.d.loose, false);
  assert.equal(wrong.d.water, 0, 'water cannot run uphill to the fire');
  assert.equal(wrong.s.valve, 1, 'the valve is untouched');
  const latched = play(2, [...balanced, tilt(-1), a('valve', 0)]);
  assert.equal(latched.d.loose, true, 'latched stages survive');
  assert.equal(latched.s.crack, 4);
  assert.equal(play(2, [...balanced, tilt(-1), tilt(.4), a('ice')]).d.solved, true);
  assert.equal(E.reduce(2, E.initial(2), tilt(-5)).state.tilt, -1, 'tilt is clamped to -1..1');
});

test('III. Flame and Frost: latched crack stages never heal', () => {
  let stage = 0;
  let s = play(2, [a('collar')]).s;
  for (const action of [a('valve', .3), a('valve', .7), a('valve'), tilt(.4), a('valve', 0), tilt(0), a('collar', 0)]) {
    s = E.reduce(2, s, action).state;
    const d = E.derive(2, s);
    assert(d.crackStage >= stage, 'cracks never heal');
    stage = d.crackStage;
  }
  assert.equal(stage, 4);
});

test('III. Flame and Frost: no softlock from any reachable state', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const moves = [
    () => a('collar', random()), () => a('valve', random()), () => tilt(random() * 2 - 1),
    () => place('shard'), () => ({ id: 'shard', dropped: true }), () => a('aim', random()), () => a('ice', random()),
  ];
  for (let run = 0; run < 300; run++) {
    let s = E.initial(2);
    for (let step = 0; step < 12; step++) s = E.reduce(2, s, moves[Math.floor(random() * moves.length)]()).state;
    const before = E.derive(2, s).crackStage;
    for (const action of [...balanced, a('ice')]) s = E.reduce(2, s, action).state;
    assert.equal(E.derive(2, s).solved, true, 'the balanced path always finishes the spread');
    assert(E.derive(2, s).crackStage >= before);
  }
});

test('III. Flame and Frost: the optional shard adds firelight but cannot replace the rising heat', () => {
  assert.equal(play(2, [a('aim', .8)]).s.aim, .3, 'cannot aim an unplaced shard');
  const shard = play(2, [...open, place('shard'), a('aim', .8)]);
  assert.equal(shard.d.loose, false);
  assert(shard.d.heat > play(2, open).d.heat);
  assert.equal(play(2, [...open, place('shard'), a('aim', .8), tilt(.32)]).d.loose, true, 'firelight helps a shallower tilt');
});

test('III. Flame and Frost: heat flow and crack stages follow the one heat resource', () => {
  const start = play(2, []).d;
  assert.equal(start.flow, 0);
  assert.equal(start.crackStage, 0);
  assert.equal(play(2, [a('valve')]).d.flow, 0, 'no flow until the collars open the channel');
  for (let v = 0; v <= 1.0001; v += .05) {
    const flat = play(2, [a('collar'), a('valve', v)]).d;
    const tipped = play(2, [a('collar'), tilt(.47), a('valve', v)]).d;
    assert(Math.abs(flat.flow - .55 * Math.min(1, v)) < 1e-9, 'a flat book only conducts');
    assert(Math.abs(tipped.flow - Math.min(1, v)) < 1e-9, 'a tipped book carries the full channel');
  }
  assert.equal(play(2, [...balanced, a('ice')]).d.flow > 0, true, 'freed state keeps a defined flow');
});

test('Blocked moves explain themselves', () => {
  const blocked = [
    [0, [a('door')]], [0, [a('catch')]], [0, [place('bird')]],
    [1, [a('apple'), a('mirror'), a('latch')]], [1, [place('bird')]],
    [2, [a('valve')]], [2, [a('ice')]], [2, [a('collar'), a('valve'), a('ice')]],
    [3, [a('time', 0)]], [3, [a('time'), a('wedge'), a('time', .5), place('wedge')]],
  ];
  for (const [level, actions] of blocked) {
    const before = play(level, actions.slice(0, -1)).s;
    const { s, message } = play(level, actions);
    assert.notEqual(message, '', `level ${level} ${JSON.stringify(actions.at(-1))} needs a reason`);
    if (level !== 3) assert.deepEqual(s, before, `level ${level} blocked move changes nothing`);
  }
});

test('IV. Empire of Time: gates, wedge and the lamp', () => {
  assert.equal(play(3, [a('time', 0)]).d.solved, false);
  const held = play(3, [a('time'), a('wedge'), a('time', 0)]);
  assert.equal(held.s.wedge, 'held');
  const gates = play(3, [a('time'), a('wedge'), place('wedge'), a('time', 0)]);
  assert.equal(gates.d.gatesOpen, true);
  assert.equal(gates.d.solved, false, 'open gates alone no longer finish the book');
  assert.match(gates.message, /own hour/);
  const book = play(3, [a('time'), a('wedge'), place('wedge'), a('time', 0), place('ember')]);
  assert.equal(book.d.empire, true);
  assert.equal(book.d.solved, true);
  const lampFirst = play(3, [place('ember'), a('time'), a('wedge'), place('wedge'), a('time', 0)]);
  assert.equal(lampFirst.d.solved, true, 'the lamp can be lit in either order');
});

test('Book: spreads unlock in order and carry the last keepsake', () => {
  const states = E.meta.map((_, i) => E.initial(i));
  assert.equal(E.unlocked(states, 0), true);
  assert.equal(E.unlocked(states, 1), false);
  states[0] = play(0, [a('nest'), a('catch'), a('door'), place('bird')]).s;
  assert.equal(E.unlocked(states, 1), true);
  assert.equal(E.unlocked(states, 2), false);
  assert.deepEqual([0, 1, 2, 3].map(E.carried), [null, 'bird', 'shard', 'ember']);
});

test('Solved spreads ignore further input', () => {
  const done = play(0, [a('nest'), a('catch'), a('door'), place('bird')]).s;
  assert.deepEqual(E.reduce(0, done, a('door', 0)).state, done);
});
