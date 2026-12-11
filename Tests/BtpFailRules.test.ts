import { test } from "node:test";
import assert from "node:assert/strict";
import { derive, initial } from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import type { BtpAction, Level, SpreadState } from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import { evaluateFail, failMeta, initialFailState } from "../Assets/BookPages/Scripts/Btp/BtpFailRules.ts";
import type { SpreadFailState } from "../Assets/BookPages/Scripts/Btp/BtpFailRules.ts";

function run(level: Level, before: SpreadState, after: SpreadState, a: BtpAction, f: SpreadFailState, o?: { allowFail?: boolean }) {
  return evaluateFail(level, before, after, derive(level, after), a, f, o);
}
function repeat(level: Level, before: SpreadState, after: SpreadState, a: BtpAction, n: number) {
  let f = initialFailState();
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = run(level, before, after, a, f);
    out.push(r);
    f = r.fail;
  }
  return out;
}

test("I: slamming locked door warns then fails on third strike", () => {
  const b = initial(0);
  const [r1, r2, r3] = repeat(0, b, b, { id: "door", value: 0.5 }, 3);
  assert.equal(r1.fail.danger, 0.35);
  assert.equal(r1.warning, null);
  assert.equal(r2.fail.danger, 0.7);
  assert.ok(r2.warning);
  assert.equal(r3.fail.danger, 1);
  assert.ok(r3.justFailed);
  assert.equal(r3.fail.failReason, "egg_shattered");
  assert.ok(r3.failMessage);
});

test("II: latch poke strikes; apple slam strikes", () => {
  const b = { apple: 0.4, mirror: 0.6, stop: false, bird: "gutter" } as SpreadState;
  const rs = repeat(1, b, b, { id: "latch" }, 3);
  assert.equal(rs[1].fail.danger, 0.7);
  assert.equal(rs[2].fail.failReason, "mirror_shattered");
  const a = initial(1);
  assert.equal(run(1, a, { ...(a as object), apple: 0.35 } as SpreadState, { id: "apple", value: 0.8 }, initialFailState()).fail.strikes, 1);
});

test("III: forcing frozen ice strikes thrice", () => {
  const b = initial(2);
  const rs = repeat(2, b, b, { id: "ice", value: 0.6 }, 3);
  assert.equal(rs[1].fail.danger, 0.7);
  assert.equal(rs[2].fail.failReason, "thermal_shatter");
});

test("IV: empty-grate dove drop warns at 0.5, fails at 1.0", () => {
  const b = initial(3);
  const [r1, r2] = repeat(3, b, b, { id: "bird", placed: true }, 2);
  assert.equal(r1.fail.danger, 0.5);
  assert.ok(r1.warning);
  assert.equal(r2.fail.danger, 1);
  assert.equal(r2.fail.failReason, "smoke_extinguished");
  const w = { ...(b as object), gravity: 0.5 } as SpreadState;
  const g = { ...(b as object), gravity: 1 } as SpreadState;
  const [g1, g2] = repeat(3, w, g, { id: "twist", value: 1 }, 2);
  assert.equal(g1.fail.danger, 0.5);
  assert.ok(g2.justFailed);
});

test("V: forcing day gate fails on third; lampFirst is safe", () => {
  const b = initial(4);
  const after = { ...(b as object), time: 0.1 } as SpreadState;
  const rs = repeat(4, b, after, { id: "time", value: 0.1 }, 3);
  assert.equal(rs[2].fail.failReason, "paradox_collapse");
  const safe = repeat(4, b, b, { id: "time", value: 0.5 }, 5);
  for (const r of safe) assert.deepEqual(r.fail, initialFailState());
  const early = repeat(4, b, { ...(b as object), wedge: "placed" } as SpreadState, { id: "wedge", placed: true }, 1);
  assert.equal(early[0].fail.strikes, 1);
});

test("valid progress decays danger slightly; strikes stay", () => {
  const b = initial(0);
  const r1 = run(0, b, b, { id: "door", value: 0.5 }, initialFailState());
  const moved = { ...(b as object), nest: 0.4 } as SpreadState;
  const r2 = run(0, b, moved, { id: "nest", value: 0.4 }, r1.fail);
  assert.ok(r2.fail.danger < r1.fail.danger && r2.fail.danger > 0.3);
  assert.equal(r2.fail.strikes, 1);
});

test("solved, allowFail=false, and already-failed are safe", () => {
  const solved = { nest: 1, unlocked: true, door: 1, bird: "perched" } as SpreadState;
  assert.equal(run(0, solved, solved, { id: "door", value: 0.5 }, initialFailState()).fail.strikes, 0);
  const b = initial(0);
  const r = run(0, b, b, { id: "door", value: 0.5 }, initialFailState(), { allowFail: false });
  assert.deepEqual(r.fail, initialFailState());
  const failed = repeat(0, b, b, { id: "door", value: 0.5 }, 3)[2].fail;
  const again = run(0, b, b, { id: "door", value: 0.5 }, failed);
  assert.equal(again.justFailed, false);
  assert.equal(again.fail.failed, true);
  assert.ok(again.failMessage);
});

test("reset returns clean state; meta complete", () => {
  assert.deepEqual(initialFailState(), { danger: 0, strikes: 0, failed: false, failReason: null });
  const m = failMeta("egg_shattered");
  assert.ok(m.title && m.message && m.telegraph && m.retryLabel);
});
