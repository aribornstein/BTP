const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('./engine.js');
const F = require('./fail-rules.js');

const a = (id, value = 1, extra = {}) => ({ id, value, ...extra });

/** Run actions through the engine and the fail sidecar. */
function run(level, actions, options) {
  let s = E.initial(level);
  let fail = F.initialFailState();
  let last = null;
  const trail = [];
  for (const action of actions) {
    const r = E.reduce(level, s, action);
    last = F.evaluateFail(level, s, r.state, E.derive(level, r.state), action, fail, options);
    fail = last.fail;
    trail.push(last);
    s = r.state;
  }
  return { s, fail, last, trail };
}
const times = (n, x) => Array.from({ length: n }, () => x);

test('initial state and meta for all five reasons', () => {
  assert.deepEqual(F.initialFailState(), { danger: 0, strikes: 0, failed: false, failReason: null });
  assert.deepEqual(F.REASONS, ['egg_shattered', 'mirror_shattered', 'thermal_shatter', 'smoke_extinguished', 'paradox_collapse']);
  for (const r of F.REASONS) {
    const m = F.failMeta(r);
    assert.equal(m.reason, r);
    assert.ok(m.message && m.telegraph && m.title && m.retryLabel);
  }
  assert.match(F.failMeta('egg_shattered').message, /Ceci n’est pas un œuf/);
  assert.equal(F.failMeta('nope'), null);
});

test('I: slamming the locked door three times breaks the egg', () => {
  const r = run(0, times(3, a('door', .5)));
  assert.deepEqual(r.trail.map(t => t.fail.danger), [.35, .7, 1]);
  assert.equal(r.trail[0].warning, '');
  assert.equal(r.trail[1].warning, F.failMeta('egg_shattered').telegraph);
  assert.equal(r.trail[2].justFailed, true);
  assert.equal(r.fail.failReason, 'egg_shattered');
  assert.equal(r.last.failMessage, F.failMeta('egg_shattered').message);
});

test('I: door forced while the nest strands the doorway also strikes', () => {
  assert.equal(run(0, [a('nest', .5), a('catch'), a('door', .3)]).fail.strikes, 0);
  const r = run(0, [a('nest', 1), a('catch'), a('nest', 1)]);
  assert.equal(r.fail.strikes, 0);
});

test('II: forcing the glass or slamming the uncleared stop shatters the mirror', () => {
  const glass = [a('apple', .4), a('mirror', E.mirrorAt('stop'))];
  const r = run(1, [...glass, ...times(3, a('latch'))]);
  assert.equal(r.fail.failReason, 'mirror_shattered');
  assert.equal(r.trail.at(-1).justFailed, true);
  const slam = run(1, times(3, a('apple', .9)));
  assert.equal(slam.fail.failed, true);
  assert.equal(run(1, [a('apple', .4)]).fail.strikes, 0);
});

test('III: forcing frozen ice three times is thermal shock', () => {
  const r = run(2, times(3, a('ice', .6)));
  assert.equal(r.fail.failReason, 'thermal_shatter');
  const beam = run(2, [a('shard', 0, { placed: true }), ...times(3, a('aim', .8))]);
  assert.equal(beam.fail.failed, true);
  assert.equal(run(2, times(2, a('ice', .6))).fail.danger, .7);
});

test('IV: two cold-ash drops or two ceiling slams extinguish the ember', () => {
  const drop = { id: 'bird', placed: true };
  const r = run(3, [drop]);
  assert.equal(r.fail.danger, .5);
  assert.equal(r.last.warning, F.failMeta('smoke_extinguished').telegraph);
  const dead = run(3, [drop, drop]);
  assert.equal(dead.fail.failReason, 'smoke_extinguished');
  const s = run(3, [a('twist', .5), a('twist', 1), a('twist', .5), a('twist', 1)]);
  assert.equal(s.fail.failed, true);
  assert.equal(s.fail.strikes, 2);
});

test('V: forcing the bolted day gate or a daylight wedge collapses the paradox', () => {
  const r = run(4, [a('time', 0), a('time', .5), a('time', 0), a('time', .5), a('time', 0)]);
  assert.equal(r.fail.failReason, 'paradox_collapse');
  assert.equal(run(4, [a('time', 0), a('time', .05), a('time', 0)]).fail.strikes, 1, 'one slide is one strike');
  const wedge = run(4, [a('time'), a('wedge'), a('time', .5), ...times(3, a('wedge', 1, { placed: true }))]);
  assert.equal(wedge.fail.failed, true);
});

test('canonical walkthroughs never fail, with zero danger', () => {
  const walks = [
    [a('nest'), a('catch'), a('door'), { id: 'bird', placed: true }],
    [a('apple', .4), a('mirror', E.mirrorAt('gutter')), a('mirror', E.mirrorAt('stop')), a('apple')],
    [a('collar'), a('valve'), { id: 'shard', placed: true }, a('aim', .8), a('ice')],
    [a('mirror'), a('train', E.TRAIN_ALIGN), a('hatch'), a('mirror'), a('mirror'), { id: 'bird', placed: true }],
    [a('time'), a('wedge'), { id: 'wedge', placed: true }, a('time', 0), { id: 'ember', placed: true }]
  ];
  walks.forEach((w, level) => {
    const r = run(level, w);
    assert.equal(r.fail.danger, 0, 'level ' + level);
    assert.equal(r.fail.failed, false);
  });
});

test('failed is sticky; allowFail false disables; bad level is inert', () => {
  const dead = run(0, times(3, a('door', .5)));
  const again = F.evaluateFail(0, E.initial(0), E.initial(0), E.derive(0, E.initial(0)), a('door', .1), dead.fail);
  assert.equal(again.fail.failed, true);
  assert.equal(again.justFailed, false);
  assert.ok(again.failMessage);
  const off = run(0, times(5, a('door', .5)), { allowFail: false });
  assert.equal(off.fail.danger, 0);
  const s = E.initial(0);
  assert.equal(F.evaluateFail(9, s, s, E.derive(0, s), a('door'), F.initialFailState()).fail.danger, 0);
});
