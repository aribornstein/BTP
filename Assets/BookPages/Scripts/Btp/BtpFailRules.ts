/**
 * BtpFailRules — Magritte losing conditions (pure TypeScript, no Lens API).
 * A sidecar to BtpEngine: SpreadState is untouched. Never timer-based, always telegraphed.
 */
import type { BtpAction, Derived, Level, SpreadState } from "./BtpEngine";

export type SpreadFailReason =
  | "egg_shattered"
  | "mirror_shattered"
  | "thermal_shatter"
  | "smoke_extinguished"
  | "paradox_collapse";

export interface SpreadFailState {
  danger: number;
  strikes: number;
  failed: boolean;
  failReason: SpreadFailReason | null;
}

export interface FailMeta {
  reason: SpreadFailReason;
  title: string;
  message: string;
  telegraph: string;
  retryLabel: string;
}

export interface FailEvalResult {
  fail: SpreadFailState;
  justFailed: boolean;
  warning: string | null;
  failMessage: string | null;
}

const REASONS: SpreadFailReason[] = [
  "egg_shattered",
  "mirror_shattered",
  "thermal_shatter",
  "smoke_extinguished",
  "paradox_collapse",
];

const METAS: Record<SpreadFailReason, FailMeta> = {
  egg_shattered: {
    reason: "egg_shattered",
    title: "Ceci n’est pas un œuf",
    message: "Ceci n’est pas un œuf. The cage closed before the nest was safe.",
    telegraph: "The closing door presses against the shell...",
    retryLabel: "Begin Spread Again",
  },
  mirror_shattered: {
    reason: "mirror_shattered",
    title: "The Treachery of Reflection",
    message: "The mirror breaks into seven empty skies. Without a reflection, the stop stays real.",
    telegraph: "The glass spiderwebs beneath your fingers. Reflections refuse force.",
    retryLabel: "Begin Spread Again",
  },
  thermal_shatter: {
    reason: "thermal_shatter",
    title: "Flame and Frost, Refused",
    message: "Fire and ice refused to share the ivory. The baluster snaps in two.",
    telegraph: "Thermal shock splits the ivory baluster...",
    retryLabel: "Begin Spread Again",
  },
  smoke_extinguished: {
    reason: "smoke_extinguished",
    title: "The Weight of Ash",
    message: "The ember drowned in cold ash, and the clock froze at 12:43.",
    telegraph: "Cold ash threatens the last ember...",
    retryLabel: "Begin Spread Again",
  },
  paradox_collapse: {
    reason: "paradox_collapse",
    title: "The Empire Undone",
    message: "Midnight swallowed the noon sky. Only one hour survived.",
    telegraph: "The bolted hour resists: night and noon are tearing apart...",
    retryLabel: "Begin Spread Again",
  },
};

export function initialFailState(): SpreadFailState {
  return { danger: 0, strikes: 0, failed: false, failReason: null };
}

export function failMeta(reason: SpreadFailReason): FailMeta {
  return { ...METAS[reason] };
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Does this action, in this spread, commit a reckless strike? */
function isStrike(level: Level, before: SpreadState, after: SpreadState, d: Derived, a: BtpAction): boolean {
  const v = typeof a.value === "number" ? a.value : 0;
  const dd = d as Record<string, unknown>;
  switch (level) {
    case 0: {
      const b = before as { unlocked: boolean };
      const s = after as { unlocked: boolean };
      if (a.id !== "door") return false;
      if (b.unlocked && !dd.catchVisible && v > 0.35) return true;
      return !s.unlocked && v >= 0.35;
    }
    case 1: {
      if (a.id === "latch" && dd.latchVisible) return true;
      return a.id === "apple" && v > 0.55 && !(after as { stop: boolean }).stop;
    }
    case 2: {
      if (a.id === "ice" && v >= 0.45 && !dd.loose) return true;
      return (a.id === "aim" || a.id === "shard") && (dd.beam as number) >= 0.85 && !dd.exposed;
    }
    case 3: {
      return false; // Spread IV uses danger steps, see below.
    }
    default: {
      const s = after as { time: number };
      if (a.id === "time" && v <= 0.15 && !dd.dayOpen) return true;
      return a.id === "wedge" && !!a.placed && s.time < 0.8;
    }
  }
}

function isSmokeStrike(before: SpreadState, after: SpreadState, d: Derived, a: BtpAction): boolean {
  const b = before as { gravity: number };
  const s = after as { gravity: number; coal: string; hatch: boolean };
  const dd = d as Record<string, unknown>;
  if (a.id === "bird" && a.placed && s.coal !== "grate") return true;
  return b.gravity === 0.5 && s.gravity === 1 && !s.hatch && !dd.aligned;
}

export function evaluateFail(
  level: Level,
  before: SpreadState,
  after: SpreadState,
  derivedAfter: Derived,
  action: BtpAction,
  prevFail: SpreadFailState,
  options?: { allowFail?: boolean }
): FailEvalResult {
  const prev: SpreadFailState = { ...prevFail };
  if (prev.failed) {
    const m = prev.failReason ? METAS[prev.failReason].message : null;
    return { fail: prev, justFailed: false, warning: null, failMessage: m };
  }
  if (options?.allowFail === false || derivedAfter.solved) {
    return { fail: prev, justFailed: false, warning: null, failMessage: null };
  }
  const reason = REASONS[level];
  const strike =
    level === 3 ? isSmokeStrike(before, after, derivedAfter, action) : isStrike(level, before, after, derivedAfter, action);

  let next: SpreadFailState;
  if (strike) {
    const strikes = prev.strikes + 1;
    const limit = level === 3 ? 2 : 3;
    const danger = strikes >= limit ? 1 : level === 3 ? 0.5 : [0, 0.35, 0.7][strikes];
    next = {
      danger,
      strikes,
      failed: danger >= 1,
      failReason: danger >= 1 ? reason : null,
    };
  } else {
    const progressed = JSON.stringify(before) !== JSON.stringify(after);
    next = { ...prev, danger: progressed ? clamp01(prev.danger - 0.03) : prev.danger };
  }

  if (next.failed) {
    return { fail: next, justFailed: true, warning: null, failMessage: METAS[reason].message };
  }
  return {
    fail: next,
    justFailed: false,
    warning: next.danger >= 0.5 ? METAS[reason].telegraph : null,
    failMessage: null,
  };
}
