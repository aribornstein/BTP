/**
 * BtpGuide — the pure parts of the book's guidance (no scene objects), so they can be tested:
 * when a step change earns a hand-off, which end of its travel a slide is cued toward, and the
 * curves the path, the thread and the ghost follow.
 */

/**
 * Decides when the step (the cue key) has really changed. A step is only judged with the hand
 * free: a value passing through another step mid-drag and back (or a drag that is reverted)
 * earns nothing; one that is let go there earns one hand-off.
 */
export class BtpHandoff {
  /** The step as of the last time the hand was free ("" before the spread has a step). */
  private settled = "";

  /** Start of a spread (or a restart): the first step is not a hand-off. */
  reset(): void {
    this.settled = "";
  }

  /**
   * Call every frame with the current step and whether a gesture is live. Returns the step that
   * was left when a hand-off is due (once, on the first free frame after the change), else null.
   */
  observe(key: string, dragging: boolean): string | null {
    if (dragging) return null;
    if (key === this.settled) return null;
    const left = this.settled;
    this.settled = key;
    // Into the first step, or out of the last (solved), there is nothing to hand off to.
    return left !== "" && key !== "" ? left : null;
  }
}

/**
 * The end (0..1) a slide is cued toward. `perUnit` is the world direction a value increase
 * moves it, dotted with the wanted direction (0 when the step names no direction). Detents win
 * when one lies the wanted way; otherwise the end the wanted direction points to.
 */
export function slideEnd(value: number, snaps: { to: number }[] | undefined, perUnit: number): number {
  const ahead = (to: number) => Math.abs(to - value) > 0.03 && (perUnit === 0 || (to - value) * perUnit > 0);
  const snap = snaps ? snaps.find((p) => ahead(p.to)) : undefined;
  if (snap) return snap.to;
  if (perUnit > 0) return 1;
  if (perUnit < 0) return 0;
  return value > 0.9 ? 0 : 1;
}

/** Quadratic Bezier, one axis (the curves are built per component from vec3 in the book). */
export function bezier1(a: number, mid: number, b: number, t: number): number {
  return a * (1 - t) * (1 - t) + 2 * mid * t * (1 - t) + b * t * t;
}

/** Index and blend for a point a fraction t of the way along a polyline of n points. */
export function alongIndex(n: number, t: number): [number, number] {
  if (n < 2) return [0, 0];
  const x = Math.max(0, Math.min(1, t)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  return [i, x - i];
}

/** The ghost's beats over one rehearsal (u 0..1+): how closed its pinch is, how far it has gone. */
export function rehearsalPose(u: number): { visible: boolean; close: number; travel: number } {
  if (u > 1) return { visible: false, close: 0, travel: 1 };
  const t = Math.max(0, Math.min(1, (u - 0.15) / 0.75));
  const travel = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const close = u < 0.15 ? u / 0.15 : u > 0.9 ? 1 - (u - 0.9) / 0.1 : 1;
  return { visible: true, close, travel };
}
