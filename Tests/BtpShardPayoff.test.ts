// Run: node --test Tests/BtpShardPayoff.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as T from "../Assets/BookPages/Scripts/Btp/BtpShardPayoff.ts";

const J = createRequire(import.meta.url)("../storyboard/shard-payoff.js");

test("with shard: exact bonus", () => {
  assert.deepEqual(T.computeShardElementsBonus(true), { initialMelt: 0.12, freezeStartOffset: 0.15, heatMultiplier: 1.25, active: true });
  assert.equal(T.applyShardHeat(0.4, true), 0.5);
});

test("without shard: neutral", () => {
  assert.deepEqual(T.computeShardElementsBonus(false), { initialMelt: 0, freezeStartOffset: 0, heatMultiplier: 1, active: false });
  assert.equal(T.applyShardHeat(0.4, false), 0.4);
});

test("TS and JS parity", () => {
  for (const k of ["SHARD_INITIAL_MELT", "SHARD_FREEZE_START_BONUS", "SHARD_HEAT_MULTIPLIER"] as const) assert.equal(J[k], T[k]);
  for (const h of [true, false]) {
    assert.deepEqual(J.computeShardElementsBonus(h), T.computeShardElementsBonus(h));
    for (const v of [0, 0.1, 0.37, 1, -0.2]) assert.equal(J.applyShardHeat(v, h), T.applyShardHeat(v, h));
  }
});

test("both engines apply the payoff: Spread III beam heat == applyShardHeat, frost pre-melted by SHARD_INITIAL_MELT", async () => {
  const E = await import("../Assets/BookPages/Scripts/Btp/BtpEngine.ts");
  const JE = createRequire(import.meta.url)("../storyboard/engine.js");
  for (const hasShard of [false, true]) {
    for (const engine of [E, JE] as any[]) {
      let s = engine.initial(2, hasShard);
      for (const act of [{ id: "shard", placed: true }, { id: "aim", value: 0.8 }]) s = engine.reduce(2, s, act).state;
      const d = engine.derive(2, s);
      assert.equal(d.shardBonus, hasShard);
      assert.equal(d.heat, T.applyShardHeat(0.45 * d.beam, hasShard));
      const melt = T.computeShardElementsBonus(hasShard).initialMelt;
      assert.equal(d.frost, Math.max(0, 1 - 0.73 * d.heat - melt));
    }
  }
});
