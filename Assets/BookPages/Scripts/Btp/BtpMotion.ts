/**
 * BtpMotion — the pure timing curves behind the book's animation (no Lens API), so they can be
 * tested: easings, and the pop-up unfold every piece makes when a spread opens.
 */

/** Pop-up: how long a piece takes to unfold from the page (s), and how flat it starts (deg). */
export const UNFOLD_S = 0.75;
export const UNFOLD_DEG = 88;

/** 0 -> 1 with a small overshoot past 1 before settling. */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.min(1, Math.max(0, t));
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/** 0 -> 1, fast then gentle. */
export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

/**
 * A pop-up piece unfolding, t seconds after it starts: how far it still lies toward the page
 * (deg; negative is the springy overshoot past upright) and its size (0..1). Settled by UNFOLD_S.
 */
export function unfoldPose(t: number): { foldDeg: number; size: number } {
  if (t <= 0) return { foldDeg: UNFOLD_DEG, size: 0 };
  const u = t / UNFOLD_S;
  if (u >= 1) return { foldDeg: 0, size: 1 };
  // Swings up, past upright, and back: a damped spring on the hinge.
  return { foldDeg: (1 - easeOutBack(u)) * UNFOLD_DEG, size: easeOutCubic(u * 2.2) };
}

/** Step bounce: how long a hop lasts (s). */
export const HOP_S = 0.6;

/**
 * A prop hopping for joy when it completes a step, t seconds in: `lift` (0..1 of the hop height)
 * and `stretch` along its up axis (squash < 1 < stretch; the sides take 1/sqrt(stretch) so the
 * volume holds). Anticipation squash, a stretched rise, the fall, a landing squash, rest.
 */
export function hopPose(t: number): { lift: number; stretch: number } {
  const u = t / HOP_S;
  if (u <= 0 || u >= 1) return { lift: 0, stretch: 1 };
  const lift = u > 0.15 && u < 0.75 ? Math.sin((Math.PI * (u - 0.15)) / 0.6) : 0;
  let stretch = 1;
  if (u < 0.15) stretch = 1 - 0.2 * Math.sin((Math.PI * u) / 0.15);
  else if (u < 0.45) stretch = 1 + 0.15 * Math.sin((Math.PI * (u - 0.15)) / 0.3);
  else if (u >= 0.75) stretch = 1 - 0.15 * Math.sin((Math.PI * (u - 0.75)) / 0.25);
  return { lift, stretch };
}

/** Carry feel: the most a carried object leans into its motion (deg), and the speed that does it (cm/s). */
export const CARRY_TILT_MAX_DEG = 22;
export const CARRY_TILT_FULL_CM_S = 40;

/** How far a carried object leans (deg) moving at `speed` cm/s: in proportion, up to the max. */
export function carryTiltDeg(speed: number): number {
  return CARRY_TILT_MAX_DEG * Math.min(1, Math.max(0, speed) / CARRY_TILT_FULL_CM_S);
}
