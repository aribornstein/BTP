/**
 * BtpSpreads — the one registry of built spread views. Spreads II, III and V are added here as their
 * views land; the controller and the page turn ask only this table.
 */

import { BtpAffinities } from "./BtpAffinities";
import { BtpSmoke } from "./BtpSmoke";
import type { Level } from "./BtpEngine";
import type { BtpSpreadViewFactory } from "./BtpSpreadTypes";

const SPREAD_VIEWS: { [level: number]: BtpSpreadViewFactory } = {
  0: (parent, glowBase) => new BtpAffinities(parent, glowBase),
  3: (parent, glowBase) => new BtpSmoke(parent, glowBase),
};

export function spreadView(level: Level): BtpSpreadViewFactory | null {
  return SPREAD_VIEWS[level] || null;
}

export function hasSpreadView(level: Level): boolean {
  return !!SPREAD_VIEWS[level];
}
