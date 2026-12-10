/**
 * BtpSpreads — the one registry of built spread views (I-V). The controller and the page
 * turn ask only this table.
 */

import { BtpAffinities } from "./BtpAffinities";
import { BtpElements } from "./BtpElements";
import { BtpEmpire } from "./BtpEmpire";
import { BtpReflection } from "./BtpReflection";
import { BtpSmoke } from "./BtpSmoke";
import type { Level } from "./BtpEngine";
import type { BtpSpreadViewFactory } from "./BtpSpreadTypes";

const SPREAD_VIEWS: { [level: number]: BtpSpreadViewFactory } = {
  0: (parent, glowBase) => new BtpAffinities(parent, glowBase),
  1: (parent, glowBase) => new BtpReflection(parent, glowBase),
  2: (parent, glowBase) => new BtpElements(parent, glowBase),
  3: (parent, glowBase) => new BtpEmpire(parent, glowBase),
  4: (parent, glowBase) => new BtpSmoke(parent, glowBase),
};

export function spreadView(level: Level): BtpSpreadViewFactory | null {
  return SPREAD_VIEWS[level] || null;
}

export function hasSpreadView(level: Level): boolean {
  return !!SPREAD_VIEWS[level];
}
