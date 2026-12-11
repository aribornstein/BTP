/**
 * BtpSkyArc — the live arc that ties spread V's sun to its crescent (pure maths, no Lens API).
 *
 * A quadratic curve in book coordinates (x, y in storyboard units, h in cm off the page) from the
 * sun to the moon wherever they are: it bows toward the top of the page by a share of the span
 * (a wide sweep at dawn, a short bridge over the spine at dusk) and lifts a little off the page
 * in the middle, so its top is always above both bodies.
 */

export type SkyBody = { x: number; y: number; h: number };

/** The arc's top sits this share of the sun-moon span above their line (book units). */
export const SKY_ARC_BOW = 0.18;
/** ...and this much further off the page (cm, before the prop scale) than the bodies. */
export const SKY_ARC_LIFT_CM = 3;

/** The point a share s (0 at the sun, 1 at the moon) along the arc. */
export function skyArcPoint(sun: SkyBody, moon: SkyBody, s: number): SkyBody {
  const u = 1 - s;
  const span = Math.abs(moon.x - sun.x);
  // Control point: twice the bow, so the curve's own top (s = 0.5) is one bow above the line.
  const cx = (sun.x + moon.x) / 2;
  const cy = (sun.y + moon.y) / 2 - 2 * SKY_ARC_BOW * span;
  return {
    x: u * u * sun.x + 2 * u * s * cx + s * s * moon.x,
    y: u * u * sun.y + 2 * u * s * cy + s * s * moon.y,
    h: u * sun.h + s * moon.h + SKY_ARC_LIFT_CM * Math.sin(Math.PI * s),
  };
}

/**
 * Brightness of bead i of n: a dim steady glow, a pulse running sun-to-moon while time is being
 * dragged (`pulse` 0..1 is its position), and full glow once the spread is solved.
 */
export function skyArcGlow(s: number, pulse: number | null, solved: number): number {
  const base = 0.3 + 0.5 * solved;
  if (pulse === null) return base;
  const d = s - pulse;
  return base + 0.7 * Math.exp(-(d * d) / 0.006);
}
