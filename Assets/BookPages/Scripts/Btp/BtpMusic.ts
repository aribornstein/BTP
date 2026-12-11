/**
 * BtpMusic — plain TS helper (not a @component): which music plays, and how loud each layer is.
 *
 * Owns: the music brief's track IDs per spread, and the mix: a target volume (0..1) for each of
 *   the spread's loops, read from the puzzle state. Each spread's loops are the same length and
 *   play in sync from the start of the spread; the controller only fades them toward these
 *   targets. A completed step plays the spread's sting, a solve its solve phrase.
 *   Files: Assets/BookPages/Music/btp_<spread>_<letter>_<name>.mp3, made by tools/music/compose.py.
 * Must not: touch Lens objects, read input, or change engine state.
 */

import type {
  CagesDerived, CagesState, Derived, ElementsDerived, ElementsState, Level, ReflectionDerived, ReflectionState,
  SmokeState, SpreadState, TimeDerived, TimeState,
} from "./BtpEngine";

/** Each spread's looping layers (all started together, same length). */
export const MUSIC_LOOPS: readonly (readonly string[])[] = [
  ["I-a", "I-b", "I-c", "I-d"],
  ["II-a", "II-b", "II-c", "II-d", "II-e"],
  ["III-a", "III-b", "III-c", "III-d"],
  ["IV-a", "IV-b", "IV-c", "IV-d"],
  ["V-a", "V-b", "V-c"],
];
/** The short sting played when a step is completed. */
export const MUSIC_STEP: readonly string[] = ["I-s", "II-s", "III-s", "IV-s", "V-s"];
/** The phrase played when the spread is solved (V's is the book's ending). */
export const MUSIC_SOLVE: readonly string[] = ["I-z", "II-z", "III-z", "IV-z", "V-d"];

/** The engine's gravity stops and mirror angles (BtpEngine; a test keeps these in step). Copied, not
 *  imported, so this stays a types-only importer that node can test on its own. */
export const GRAVITY_WEIGHTLESS = 0.5;
export const GRAVITY_REVERSED = 1;
export const MIRROR_AT = { bowler: 0.3, stop: 0.6, gutter: 0.92 } as const;

/** Music sits under the sound effects (about 7 dB). */
export const MUSIC_LEVEL = 0.45;
/** How fast a layer glides to its target (per second): a step changes the music in about a second. */
export const MUSIC_GLIDE = 2.5;
/** While the solve phrase plays, the loops dip to this and come back over SOLVE_DUCK_S. */
export const SOLVE_DUCK = 0.35;
export const SOLVE_DUCK_S = 6;
/** The other room's music, under the mirror's own room (spread IV). */
export const OTHER_ROOM = 0.45;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** 1 at `at`, fading to 0 by `width` either side. */
const near = (v: number, at: number, width = 0.15): number => clamp01(1 - Math.abs(v - at) / width);

/** Target volume per loop ID for this state (IDs of other spreads are absent). */
export function musicMix(level: Level, state: SpreadState, derived: Derived): { [id: string]: number } {
  switch (level) {
    case 0: {
      // Linked opposites: the nest slides into the egg's cage as the perch slides out of the other.
      const s = state as CagesState;
      const d = derived as CagesDerived;
      const both = d.solved;
      return {
        "I-a": 1,
        "I-b": both ? 1 : 0.15 + 0.85 * clamp01(s.nest),
        "I-c": both ? 1 : 1 - 0.85 * clamp01(s.nest),
        "I-d": d.birdFree || d.perched ? 0.8 : 0,
      };
    }
    case 1: {
      // The mirror's angle tunes in what it shows; the bird sounds backwards inside the glass.
      const s = state as ReflectionState;
      const d = derived as ReflectionDerived;
      const m = s.mirror;
      const inGlass = s.bird === "mirror";
      return {
        "II-a": 1,
        "II-b": d.solved ? 0 : 0.9 * near(m, MIRROR_AT.bowler),
        "II-c": d.solved ? 0 : 0.9 * near(m, MIRROR_AT.stop),
        "II-d": d.solved ? 0 : inGlass ? 0.9 : 0.7 * near(m, MIRROR_AT.gutter),
        "II-e": d.solved ? 0.9 : 0,
      };
    }
    case 2: {
      // Fire rises with the valve; the frozen chord thaws as the beam reaches the ice.
      const s = state as ElementsState;
      const d = derived as ElementsDerived;
      const thaw = d.solved || s.ice ? 1 : clamp01(d.beam);
      return {
        "III-a": 1,
        "III-b": 0.15 + 0.75 * clamp01(Math.max(s.valve, d.heat)),
        "III-c": 1 - thaw,
        "III-d": thaw,
      };
    }
    case 3: {
      // The mirror's room plays its gravity; the other room (the opposite) sounds under it.
      const s = state as SmokeState;
      const g = s.gravity;
      const weightless = g === GRAVITY_WEIGHTLESS;
      const reversed = g === GRAVITY_REVERSED;
      return {
        "IV-a": weightless ? 0 : reversed ? OTHER_ROOM : 1,
        "IV-b": weightless ? 1 : 0,
        "IV-c": weightless ? 0 : reversed ? 1 : OTHER_ROOM,
        // Magritte's clock is stopped until the solve restarts it.
        "IV-d": derived.solved || s.lit ? 0.9 : 0,
      };
    }
    default: {
      // The hour crossfades day and night; at the end (the lamp lit) both play together.
      const s = state as TimeState;
      const d = derived as TimeDerived;
      const both = d.solved || s.lamp || d.empire;
      const day = clamp01((0.8 - s.time) / 0.6);
      return {
        "V-a": both ? 1 : day,
        "V-b": both ? 1 : 1 - day,
        "V-c": d.nightOpen ? 0.8 : 0,
      };
    }
  }
}

/** One glide step of a layer's volume toward its target (frame-rate independent). */
export function glide(current: number, target: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-MUSIC_GLIDE * Math.max(0, dt)));
}

/** The loops' overall dip after a solve (`since` = seconds since it): SOLVE_DUCK, back to 1. */
export function solveDuck(since: number): number {
  if (since < 0 || since >= SOLVE_DUCK_S) return 1;
  const back = Math.max(0, since - (SOLVE_DUCK_S - 2)) / 2;
  return SOLVE_DUCK + (1 - SOLVE_DUCK) * back;
}
