/* Spread II -> III keepsake payoff. Mirrors Assets/BookPages/Scripts/Btp/BtpShardPayoff.ts exactly. */
(function expose(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BTPShardPayoff = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function payoff() {
  'use strict';
  const SHARD_INITIAL_MELT = 0.12;
  const SHARD_FREEZE_START_BONUS = 0.15;
  const SHARD_HEAT_MULTIPLIER = 1.25;

  function computeShardElementsBonus(hasShard) {
    if (!hasShard) return { initialMelt: 0, freezeStartOffset: 0, heatMultiplier: 1, active: false };
    return {
      initialMelt: SHARD_INITIAL_MELT,
      freezeStartOffset: SHARD_FREEZE_START_BONUS,
      heatMultiplier: SHARD_HEAT_MULTIPLIER,
      active: true,
    };
  }

  function applyShardHeat(rawHeatDelta, hasShard) {
    return rawHeatDelta * computeShardElementsBonus(hasShard).heatMultiplier;
  }

  return { SHARD_INITIAL_MELT, SHARD_FREEZE_START_BONUS, SHARD_HEAT_MULTIPLIER, computeShardElementsBonus, applyShardHeat };
});
