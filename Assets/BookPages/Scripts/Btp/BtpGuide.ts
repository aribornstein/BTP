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

/**
 * The detent a slide drag has reached, or jumped past in one frame, given where the drag
 * started (a detent the drag started on does not count: leaving it is not arriving).
 */
export function detentHit<T extends { to: number; within: number }>(start: number, value: number, snaps: T[] | undefined): T | undefined {
  if (!snaps) return undefined;
  return snaps.find((p) => Math.abs(start - p.to) > p.within && (Math.abs(value - p.to) <= p.within || (start - p.to) * (value - p.to) < 0));
}

/**
 * The gesture as two or three words. `right` and `toward` are how far the cued path runs along
 * the page's right and toward the reader; `verb` is a handle's own word, which wins.
 */
export function gestureWords(kind: "slide" | "hinge" | "carry" | "dial", axis: "x" | "y" | "z" | undefined, right: number | null, toward: number | null, verb?: string): string {
  if (verb) return verb;
  switch (kind) {
    case "carry":
      return "carry to the ring";
    case "hinge":
      return "swing open";
    case "dial":
      return "turn along the arc";
    case "slide":
      if (axis === "z") return "lift up";
      // No path to read a direction from (already at its cued end): no direction word.
      if (right === null || toward === null) return "slide";
      if (axis === "y") return toward >= 0 ? "pull toward you" : "push away";
      return right >= 0 ? "slide right" : "slide left";
  }
}

/** Eases a carried object's offset from the fingers to nothing once it moves, so it sits in the hand. */
export function carryPull(sinceMoveS: number, settleS = 0.12): number {
  if (sinceMoveS <= 0) return 1;
  const k = Math.min(1, sinceMoveS / settleS);
  return 1 - k * k * (3 - 2 * k);
}

/**
 * How long the player must be idle before a text hint (s). The same text again waits longest
 * (the step's line, said at the hand-off, counts as given); otherwise the very first hint of a
 * spread comes sooner than later ones.
 */
export function hintWait(text: string, lastHint: string, hintsGiven: number, first: number, later: number, repeat: number): number {
  if (text === lastHint) return repeat;
  return hintsGiven === 0 ? first : later;
}

/**
 * Whether the ghost acts the cued move out: always on the game's very first step (it teaches
 * the ghost), once as each step begins (until `ghostUntil`), and again after a stall or a hint.
 */
export function shouldRehearse(o: { cued: boolean; firstOfGame: boolean; hinted: boolean; idle: number; idleAfter: number; time: number; ghostUntil: number }): boolean {
  if (!o.cued) return false;
  return o.firstOfGame || o.hinted || o.idle >= o.idleAfter || o.time < o.ghostUntil;
}
