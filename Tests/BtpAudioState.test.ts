// Run: node --test Tests/BtpAudioState.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../Assets/BookPages/Scripts/Btp/BtpAudioState.ts";
import * as E from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";

const snap = (o: Partial<A.AudioSnapshot> = {}): A.AudioSnapshot => ({
  spread: 1, progress: 0.5, solved: false, danger: 0, carriedKeepsake: null, muted: false, active: true, ...o,
});

test("clamp01 / zeroMix", () => {
  assert.equal(A.clamp01(-1), 0);
  assert.equal(A.clamp01(2), 1);
  assert.equal(A.clamp01(NaN), 0);
  assert.deepEqual(A.zeroMix(), { base: 0, spreadStems: [0, 0, 0, 0, 0], tension: 0 });
});

test("target mix: inactive/muted zero; base ducks; stem blooms; tension curve", () => {
  assert.deepEqual(A.computeTargetMix(snap({ active: false })), A.zeroMix());
  assert.deepEqual(A.computeTargetMix(snap({ muted: true })), A.zeroMix());
  const calm = A.computeTargetMix(snap());
  assert.ok(Math.abs(calm.base - 0.62) < 1e-9);
  assert.ok(Math.abs(calm.spreadStems[1] - (0.12 + 0.365)) < 1e-9);
  assert.equal(calm.tension, 0);
  assert.equal(A.computeTargetMix(snap({ danger: 0.05 })).tension, 0);
  const hot = A.computeTargetMix(snap({ danger: 1 }));
  assert.ok(Math.abs(hot.base - 0.42) < 1e-9);
  assert.ok(Math.abs(hot.tension - 0.85) < 1e-9);
  assert.equal(A.computeTargetMix(snap({ solved: true })).spreadStems[1], 0.95);
});

test("stepMix converges and never overshoots", () => {
  const t = A.computeTargetMix(snap());
  let m = A.zeroMix();
  for (let i = 0; i < 200; i++) m = A.stepMix(m, t, 0.05);
  assert.ok(Math.abs(m.base - t.base) < 1e-3);
  const one = A.stepMix(A.zeroMix(), t, 0.1);
  assert.ok(one.base > 0 && one.base < t.base);
  assert.deepEqual(A.stepMix(A.zeroMix(), t, 0), A.zeroMix());
});

test("deriveSpreadProgress across all 5 engine spreads", () => {
  for (const l of [0, 1, 2, 3, 4] as E.Level[]) {
    const p = A.deriveSpreadProgress(l, E.derive(l, E.initial(l)), E.initial(l));
    assert.ok(p >= 0 && p <= 1);
    assert.equal(A.deriveSpreadProgress(l, { solved: true, beats: [] }), 1);
  }
  assert.equal(A.deriveSpreadProgress(0, { solved: false, beats: [true, false, false, false] }), 0.25);
  assert.equal(A.deriveSpreadProgress(0, null), 0);
  assert.equal(A.deriveSpreadProgress(0, {}), 0);
});

test("motifCueFor", () => {
  assert.equal(A.motifCueFor("bird"), "motif_bird");
  assert.equal(A.motifCueFor("ember", true), "motif_ember_echo");
});

test("director: cues from sync", () => {
  const d = new A.BtpAudioDirectorState(0);
  assert.deepEqual(d.syncFromEngine(0, 0.2, false, null), []);
  assert.deepEqual(d.syncFromEngine(0, 0.5, false, "bird"), ["motif_bird"]);
  assert.deepEqual(d.syncFromEngine(0, 0.6, false, "bird"), []);
  assert.deepEqual(d.syncFromEngine(1, 0, false, "bird"), ["page_turn", "motif_bird_echo"]);
  assert.deepEqual(d.syncFromEngine(2, 0, false, null), ["page_turn"]);
  assert.deepEqual(d.syncFromEngine(2, 1, true, null), ["solve"]);
  assert.deepEqual(d.syncFromEngine(2, 1, true, null), []);
  assert.equal(d.getSnapshot().spread, 2);
});

test("triggerPageTurn then sync does not double-emit", () => {
  const d = new A.BtpAudioDirectorState(0);
  assert.deepEqual(d.triggerPageTurn(0, 1, "bird"), ["page_turn", "motif_bird_echo"]);
  assert.deepEqual(d.syncFromEngine(1, 0, false, "bird"), []);
});

test("triggerSolve then sync does not double-emit", () => {
  const d = new A.BtpAudioDirectorState(0);
  assert.equal(d.triggerSolve(0), "solve");
  assert.deepEqual(d.syncFromEngine(0, 1, true, null), []);
});

test("triggerKeepsakeMotif then sync does not double-emit", () => {
  const d = new A.BtpAudioDirectorState(2);
  assert.equal(d.triggerKeepsakeMotif("ember", false), "motif_ember");
  assert.deepEqual(d.syncFromEngine(2, 0.5, false, "ember"), []);
  const e = new A.BtpAudioDirectorState(0);
  e.triggerKeepsakeMotif("ember", false);
  assert.ok(!e.syncFromEngine(2, 0.5, false, "ember").includes("motif_ember"));
});

test("director: triggers, mute/active, update", () => {
  const d = new A.BtpAudioDirectorState(3);
  assert.deepEqual(d.triggerPageTurn(0, 1, "shard"), ["page_turn", "motif_shard_echo"]);
  assert.deepEqual(d.triggerPageTurn(0, 1), ["page_turn"]);
  assert.equal(d.triggerKeepsakeMotif("shard"), "motif_shard");
  assert.equal(d.triggerSolve(3), "solve");
  assert.equal(d.triggerFailReset(), "fail_reset");
  d.setDanger(1);
  assert.ok(Math.abs(d.getTargetMix().tension - 0.85) < 1e-9);
  const m = d.update(0.1);
  assert.ok(m.base > 0);
  d.setMuted(true);
  assert.deepEqual(d.getTargetMix(), A.zeroMix());
  d.setMuted(false);
  d.setActive(false);
  assert.deepEqual(d.getTargetMix(), A.zeroMix());
});

test("syncFromEngine without danger preserves setDanger; explicit danger overrides", () => {
  const d = new A.BtpAudioDirectorState(0);
  d.setDanger(0.8);
  for (let i = 0; i < 5; i++) d.syncFromEngine(0, 0.1 * i, false, null);
  assert.equal(d.getSnapshot().danger, 0.8);
  assert.ok(d.getTargetMix().tension > 0);
  d.syncFromEngine(0, 0.5, false, null, 0.2);
  assert.equal(d.getSnapshot().danger, 0.2);
});

test("first sync at a non-zero spread emits no cues (baseline only)", () => {
  const d = new A.BtpAudioDirectorState(0);
  assert.deepEqual(d.syncFromEngine(3, 0.4, false, "ember"), []);
  assert.equal(d.getSnapshot().spread, 3);
  assert.deepEqual(d.syncFromEngine(3, 1, true, "ember"), ["solve"]);
});

test("triggerPageTurn into an already-solved spread then sync emits no false solve", () => {
  const d = new A.BtpAudioDirectorState(0);
  d.syncFromEngine(1, 0, false, null);
  d.syncFromEngine(1, 1, true, null); // solve spread 1
  d.triggerPageTurn(1, 2);
  d.syncFromEngine(2, 0, false, null);
  d.triggerPageTurn(2, 1); // back to solved spread 1
  assert.equal(d.getSnapshot().solved, true);
  assert.deepEqual(d.syncFromEngine(1, 1, true, null), []);
});

test("syncFromEngine jump to a solved spread emits page_turn only, not solve", () => {
  const d = new A.BtpAudioDirectorState(0);
  d.syncFromEngine(0, 0, false, null);
  assert.deepEqual(d.syncFromEngine(2, 1, true, null), ["page_turn"]);
});

test("getCurrentMix returns a copy", () => {
  const d = new A.BtpAudioDirectorState(0);
  d.update(0.1);
  const m = d.getCurrentMix();
  m.base = 99;
  m.spreadStems[0] = 99;
  assert.notEqual(d.getCurrentMix().base, 99);
  assert.notEqual(d.getCurrentMix().spreadStems[0], 99);
});

const run = (d: A.BtpAudioDirectorState, sec: number, step = 0.01) => { for (let t = 0; t < sec - 1e-9; t += step) d.update(step); };

test("master volume: default, clamp, snapshot", () => {
  const d = new A.BtpAudioDirector(0);
  assert.equal(A.MASTER_VOLUME, 0.72);
  assert.equal(d.getMasterVolume(), A.MASTER_VOLUME);
  d.setMasterVolume(5); assert.equal(d.getMasterVolume(), 1);
  d.setMasterVolume(-1); assert.equal(d.getMasterVolume(), 0);
  d.setMasterVolume(0.6);
  const s = d.getSnapshot();
  assert.equal(s.masterVolume, 0.6);
  assert.equal(s.duckGain, 1);
});

test("worst-case stem headroom stays below 1.0 after gains and master", () => {
  const M = A.AUDIO_MIX_DEFAULTS;
  for (const danger of [0, 0.5, 1]) {
    const t = A.computeTargetMix(snap({ solved: true, danger }));
    const sum = (t.base * M.base + Math.max(...t.spreadStems) * M.stems + t.tension * M.tension) * M.masterVolume;
    assert.ok(sum < 1, `danger ${danger} sum ${sum}`);
  }
  assert.ok(M.stings * M.masterVolume <= 1);
});

test("sting cues automatically duck; stings are not ducked by gain", () => {
  const d = new A.BtpAudioDirector(0);
  assert.equal(d.getDuckGain(), 1);
  d.triggerSolve(0);
  d.update(0.2);
  assert.equal(d.getDuckGain(), A.AUDIO_MIX_DEFAULTS.duckGain);
  const e = new A.BtpAudioDirector(0);
  e.triggerFailReset(); e.update(0.1);
  assert.equal(e.getDuckGain(), A.AUDIO_MIX_DEFAULTS.duckGain);
  const f = new A.BtpAudioDirector(0);
  f.triggerPageTurn(0, 1); f.update(0.1);
  assert.ok(f.getDuckGain() < 1);
  const g = new A.BtpAudioDirector(0);
  g.triggerKeepsakeMotif("bird"); g.update(0.1);
  assert.ok(g.getDuckGain() < 1);
});

test("duck envelope: attack, hold, release, recovers to exactly 1", () => {
  const M = A.AUDIO_MIX_DEFAULTS;
  const d = new A.BtpAudioDirector(0);
  d.duck();
  d.update(M.duckAttackSec / 2);
  const mid = d.getDuckGain();
  assert.ok(mid < 1 && mid > M.duckGain);
  d.update(M.duckAttackSec);
  assert.equal(d.getDuckGain(), M.duckGain);
  run(d, M.duckHoldSec * 0.8);
  assert.equal(d.getDuckGain(), M.duckGain); // still holding
  run(d, M.duckHoldSec * 0.2 + M.duckReleaseSec / 2);
  const rel = d.getDuckGain();
  assert.ok(rel > M.duckGain && rel < 1);
  run(d, M.duckReleaseSec);
  assert.equal(d.getDuckGain(), 1);
  d.update(1);
  assert.equal(d.getDuckGain(), 1);
});

test("shallow duck depth and custom hold", () => {
  const d = new A.BtpAudioDirector(0);
  d.duck(0.5, 1);
  run(d, 0.2);
  assert.ok(Math.abs(d.getDuckGain() - (1 - (1 - A.AUDIO_MIX_DEFAULTS.duckGain) * 0.5)) < 1e-9);
  run(d, 0.7);
  assert.ok(d.getDuckGain() < 0.8); // still held at 0.9s < 1.05s
  run(d, 2);
  assert.equal(d.getDuckGain(), 1);
});

test("shallow duck during release of a deep duck takes the shallow floor", () => {
  const M = A.AUDIO_MIX_DEFAULTS;
  const d = new A.BtpAudioDirectorState();
  d.duck();
  run(d, M.duckAttackSec + M.duckHoldSec + M.duckReleaseSec * 0.3);
  const before = d.getDuckGain();
  assert.ok(before > M.duckGain && before < 1);
  d.duck(0.25, 0);
  const shallow = 1 - (1 - M.duckGain) * 0.25;
  d.update(0.001);
  assert.ok(d.getDuckGain() >= before - 1e-9 || d.getDuckGain() >= shallow);
  run(d, 0.05);
  assert.ok(d.getDuckGain() > M.duckGain + 0.05);
});

test("duck holdSec NaN/Infinity is clamped and always recovers", () => {
  for (const h of [Infinity, NaN, -5, 1e9]) {
    const d = new A.BtpAudioDirectorState();
    d.duck(1, h);
    run(d, 15);
    assert.equal(d.getDuckGain(), 1);
  }
});
