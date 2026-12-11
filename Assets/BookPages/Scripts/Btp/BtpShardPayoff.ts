/** Spread II -> III keepsake payoff: the carried mirror shard throws warm sunlight onto Spread III's frost.
 *  Pure and deterministic; storyboard/shard-payoff.js mirrors it exactly. */
export const SHARD_INITIAL_MELT = 0.12;
export const SHARD_FREEZE_START_BONUS = 0.15;
export const SHARD_HEAT_MULTIPLIER = 1.25;

export interface ShardElementsBonus {
  initialMelt: number;
  freezeStartOffset: number;
  heatMultiplier: number;
  active: boolean;
}

export function computeShardElementsBonus(hasShard: boolean): ShardElementsBonus {
  if (!hasShard) return { initialMelt: 0, freezeStartOffset: 0, heatMultiplier: 1, active: false };
  return {
    initialMelt: SHARD_INITIAL_MELT,
    freezeStartOffset: SHARD_FREEZE_START_BONUS,
    heatMultiplier: SHARD_HEAT_MULTIPLIER,
    active: true,
  };
}

export function applyShardHeat(rawHeatDelta: number, hasShard: boolean): number {
  return rawHeatDelta * computeShardElementsBonus(hasShard).heatMultiplier;
}
