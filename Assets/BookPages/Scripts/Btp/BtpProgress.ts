/**
 * BtpProgress — what "turn the page" does after a spread is solved. Pure logic, no Lens API,
 * so it is unit-tested (Tests/BtpEngine.test.ts).
 * The storyboard runs I -> II -> III -> IV and the last page turns back to I. A spread whose 3D
 * view is not built yet is skipped honestly: the book says so and replays the current one.
 */

import type { Level } from "./BtpEngine";

export const SPREAD_COUNT = 4;

export type PageTurn =
  | { kind: "next"; level: Level }
  | { kind: "replay"; level: Level; missing: Level };

export function turnPage(level: Level, hasView: (l: Level) => boolean): PageTurn {
  const next = ((level + 1) % SPREAD_COUNT) as Level;
  if (hasView(next)) return { kind: "next", level: next };
  return { kind: "replay", level, missing: next };
}
