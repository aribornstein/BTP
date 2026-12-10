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

test('III. Flame and Frost: the shard must be aimed at the ice', () => {
  assert.equal(play(2, [a('aim', .8)]).s.aim, .3, 'cannot aim an unplaced shard');
  const off = play(2, [a('collar'), a('valve'), place('shard'), a('aim', .3)]);
  assert.equal(off.d.loose, false);
  const on = play(2, [a('collar'), a('valve'), place('shard'), a('aim', .8)]);
  assert.equal(on.d.loose, true);
  assert.equal(play(2, [place('shard'), a('aim', .8)]).d.loose, false, 'the beam alone is not enough');
  const pulled = play(2, [a('collar'), a('valve'), place('shard'), a('aim', .8), a('ice', .3)]);
  assert.equal(pulled.s.icePull, .3);
  assert.equal(play(2, [a('collar'), a('valve'), place('shard'), a('aim', .8), a('ice', .3), a('aim', .2)]).s.icePull, 0);
  assert.equal(play(2, [a('collar'), a('valve'), place('shard'), a('aim', .8), a('ice')]).d.solved, true);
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
