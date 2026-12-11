/**
 * BookTrackerCore — pure, Lens-safe "anchor-and-correct" continuous book tracker.
 *
 * No Node/DOM/Lens imports. Quads are LocalBookEdges' (TL, TR, BL, BR) in image uv, where
 * uv (0,0) is pixel (0,0) and uv (1,1) is pixel (width-1, height-1), the same convention
 * estimatePageEdges uses for its output.
 *
 * Flow per camera frame (step):
 *  - IDLE: optional auto-lock: full-frame search; `relockStreakFrames` consistent detections
 *    in a row lock the book (or call lockInitial with a known quad, e.g. from BookPagesEdgeSnap).
 *  - LOCKED / TRACKING: predict the next quad from damped corner velocity, search only an
 *    axis-aligned ROI around it (resampled into a reused scratch buffer), fall back to a
 *    full-frame search when the ROI yields nothing usable. Every candidate goes through
 *    validQuad, a confidence floor, area/aspect drift gates (per frame and vs the locked
 *    reference), a max corner jump gate vs the prediction and a pageSignature gate vs the
 *    locked reference signature. Accepted frames may be trimmed onto a strong spine.
 *  - A rejected / missing frame holds the last clean quad (no correction) for
 *    `occlusionHoldSec`, then the tracker is LOST (still holding the anchor, full-frame search).
 *    A signature-matching detection starts RECOVERING; `relockStreakFrames` consistent frames
 *    return to TRACKING. LOST for longer than `lostTimeoutSec` gives up to IDLE.
 *
 * The reference signature adapts slowly (EMA) only on clean, high-confidence, unoccluded
 * TRACKING frames, so lighting drift is learned but hands/occluders never are.
 */
import {
  centerOnSpine,
  estimatePageEdges,
  findSpine,
  pageSignature,
  signatureDistance,
  validQuad,
} from "./LocalBookEdges";
import type {
  GrayFrame,
  Point2,
  Quad,
  QuadDetectorFn,
  Spine,
  TrackerConfig,
  TrackerState,
  TrackerStepResult,
  TrackerTelemetry,
} from "./BookTrackerTypes";
import { DEFAULT_TRACKER_CONFIG } from "./BookTrackerTypes";

// ---------------------------------------------------------------- public seams

/** Output smoother seam. Stage 3 plugs OneEuroQuadFilter in here; it needs no import from us. */
export interface QuadSmoother {
  filter(q: Quad, dtSec: number): Quad;
  reset(q?: Quad): void;
}

/** Why the last candidate was not accepted ("none" when it was). */
export type TrackerRejectReason =
  | "none"
  | "miss"
  | "lowConfidence"
  | "invalidQuad"
  | "shape"
  | "jump"
  | "signature"
  | "size";

/** Gates that are not part of the frozen TrackerConfig. All ratios are compared in log space. */
export type TrackerGates = {
  /** Max |ln(area / previous area)| per accepted frame. */
  maxFrameAreaLogRatio: number;
  /** Max |ln(aspect / previous aspect)| per accepted frame. */
  maxFrameAspectLogRatio: number;
  /** Max |ln(area / locked area)| (book approached / receded, but did not collapse). */
  maxRefAreaLogRatio: number;
  /** Max |ln(aspect / locked aspect)| (rejects one page, a table edge, a hand). */
  maxRefAspectLogRatio: number;
  /** Spine must be at least this strong before the quad is trimmed onto it. */
  spineMinStrength: number;
  /** The spine trim may move a corner at most this share of the diagonal. */
  spineMaxShift: number;
  /** EMA rate for the reference signature on clean frames (0 disables adaptation). */
  signatureAdaptRate: number;
  /** Minimum detection confidence before a frame may teach the signature. */
  signatureAdaptMinConfidence: number;
  /** Share of the measured corner velocity used for the prediction. */
  velocityDamping: number;
};

export const DEFAULT_TRACKER_GATES: TrackerGates = {
  maxFrameAreaLogRatio: Math.log(1.35),
  maxFrameAspectLogRatio: 0.25,
  maxRefAreaLogRatio: Math.log(2.5),
  maxRefAspectLogRatio: 0.4,
  spineMinStrength: 0.8,
  spineMaxShift: 0.06,
  signatureAdaptRate: 0.03,
  signatureAdaptMinConfidence: 0.8,
  velocityDamping: 0.8,
};

export type BookTrackerCoreOptions = {
  config?: Partial<TrackerConfig>;
  gates?: Partial<TrackerGates>;
  /** Defaults to createLocalEdgesDetector() (LocalBookEdges + edge-contrast confidence). */
  detector?: QuadDetectorFn;
  /** Defaults to DefaultQuadSmoother(config.oneEuro). */
  smoother?: QuadSmoother;
  /** Lock automatically from IDLE after relockStreakFrames consistent detections. Default true. */
  autoLock?: boolean;
  /** Trim accepted quads onto a strong spine (findSpine + centerOnSpine). Default true. */
  spineRefine?: boolean;
  /**
   * Search a turned book in a region turned with it (orientedRoiForQuad), so its edges stay
   * near the detector's axes at any in-plane angle; a missed region is retried grown before the
   * whole frame. Default false (axis-aligned ROI, then the whole frame).
   */
  orientedRoi?: boolean;
  /**
   * Relabel each detected quad's corners (a cyclic turn) to best match the prediction / hint, so
   * TL stays the book's TL as the book turns past 45 degrees. Default false.
   */
  alignCorners?: boolean;
  /**
   * Compare candidates against the locked reference's image area / aspect (maxRef* gates).
   * Default true. Turn off when `validate` checks the book's real size instead: image size
   * changes whenever the book moves nearer, further or turns.
   */
  refShapeGates?: boolean;
  /** Extra candidate check (e.g. world size); false rejects with reason "size". */
  validate?: (q: Quad) => boolean;
  /**
   * While LOST / RECOVERING, search outward from the hint passed to step() (the last book seen,
   * as it would appear now) in growing regions before the whole frame, and let consecutive
   * candidates agree by elapsed time. Default false (whole frame only).
   */
  lostSearch?: boolean;
  /**
   * The first LOOSE_LOCK_FRAMES accepted frames after lockInitial skip the per-frame shape, jump
   * and signature gates: the placed quad can be a loose crop box, and
   * the real book seen near it replaces it (its look becomes the reference signature).
   * `validate` still applies. Default false.
   */
  looseLock?: boolean;
};

// ---------------------------------------------------------------- geometry helpers

export type QuadDelta = {
  /** Centroid translation in uv. */
  dx: number;
  dy: number;
  /** Uniform scale ratio next/prev (RMS corner radius about the centroid). */
  scale: number;
  /** In-plane rotation (radians, image space, +y down so positive is clockwise on screen). */
  dTheta: number;
  /** Largest single-corner displacement, in uv. */
  maxCornerShift: number;
  /** Largest corner misfit after the best similarity transform, relative to the RMS radius. */
  rigidResidual: number;
};

/**
 * 2D similarity (Procrustes) delta between two quads. `aspect` = frame width / height so the
 * rotation is measured in square pixels; dx/dy/maxCornerShift stay in uv.
 */
export function computeQuadDelta(prev: Quad, next: Quad, aspect = 1): QuadDelta {
  let pcx = 0, pcy = 0, ncx = 0, ncy = 0;
  for (let i = 0; i < 4; i++) {
    pcx += prev[i].x * aspect; pcy += prev[i].y;
    ncx += next[i].x * aspect; ncy += next[i].y;
  }
  pcx *= 0.25; pcy *= 0.25; ncx *= 0.25; ncy *= 0.25;
  let dot = 0, crs = 0, aa = 0, bb = 0, maxShift = 0;
  for (let i = 0; i < 4; i++) {
    const ax = prev[i].x * aspect - pcx, ay = prev[i].y - pcy;
    const bx = next[i].x * aspect - ncx, by = next[i].y - ncy;
    dot += ax * bx + ay * by;
    crs += ax * by - ay * bx;
    aa += ax * ax + ay * ay;
    bb += bx * bx + by * by;
    const shift = Math.hypot(next[i].x - prev[i].x, next[i].y - prev[i].y);
    if (shift > maxShift) maxShift = shift;
  }
  const degenerate = aa < 1e-12;
  const dTheta = degenerate ? 0 : Math.atan2(crs, dot);
  const scale = degenerate ? 1 : Math.sqrt(bb / aa);
  let residual = 0;
  if (!degenerate) {
    const c = Math.cos(dTheta) * scale, s = Math.sin(dTheta) * scale;
    const rms = Math.sqrt(aa / 4);
    for (let i = 0; i < 4; i++) {
      const ax = prev[i].x * aspect - pcx, ay = prev[i].y - pcy;
      const bx = next[i].x * aspect - ncx, by = next[i].y - ncy;
      const r = Math.hypot(bx - (c * ax - s * ay), by - (s * ax + c * ay)) / rms;
      if (r > residual) residual = r;
    }
  }
  return {
    dx: (ncx - pcx) / aspect,
    dy: ncy - pcy,
    scale,
    dTheta,
    maxCornerShift: maxShift,
    rigidResidual: residual,
  };
}

export function quadArea(q: Quad): number {
  const ring = [q[0], q[1], q[3], q[2]];
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = ring[i], n = ring[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) * 0.5;
}

/** Mean width / mean height (uv). */
export function quadAspect(q: Quad): number {
  const w = (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) + Math.hypot(q[3].x - q[2].x, q[3].y - q[2].y)) * 0.5;
  const h = (Math.hypot(q[2].x - q[0].x, q[2].y - q[0].y) + Math.hypot(q[3].x - q[1].x, q[3].y - q[1].y)) * 0.5;
  return w / Math.max(1e-9, h);
}

export function quadDiagonal(q: Quad): number {
  return (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) + Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) * 0.5;
}

export function maxCornerDistance(a: Quad, b: Quad): number {
  let m = 0;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
    if (d > m) m = d;
  }
  return m;
}

export function copyQuad(q: Quad): Quad {
  return [{ x: q[0].x, y: q[0].y }, { x: q[1].x, y: q[1].y }, { x: q[2].x, y: q[2].y }, { x: q[3].x, y: q[3].y }];
}

/** Axis-aligned bounds of `q` grown about its centre by `growth`, clamped to [0,1]. TL, TR, BL, BR. */
export function roiForQuad(q: Quad, growth: number): Quad {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of q) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
  const hw = (x1 - x0) * 0.5 * growth, hh = (y1 - y0) * 0.5 * growth;
  const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const l = clamp(cx - hw), r = clamp(cx + hw), t = clamp(cy - hh), b = clamp(cy + hh);
  return [{ x: l, y: t }, { x: r, y: t }, { x: l, y: b }, { x: r, y: b }];
}

/**
 * Region around `q` turned with it: centre and axes from the quad's mean top/side edges, grown
 * by `growth`. TL, TR, BL, BR in uv (may reach past the frame; sampling clamps at the border).
 */
export function orientedRoiForQuad(q: Quad, growth: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) * 0.25, cy = (q[0].y + q[1].y + q[2].y + q[3].y) * 0.25;
  const ux = ((q[1].x - q[0].x) + (q[3].x - q[2].x)) * 0.25 * growth, uy = ((q[1].y - q[0].y) + (q[3].y - q[2].y)) * 0.25 * growth;
  const vx = ((q[2].x - q[0].x) + (q[3].x - q[1].x)) * 0.25 * growth, vy = ((q[2].y - q[0].y) + (q[3].y - q[1].y)) * 0.25 * growth;
  return [
    { x: cx - ux - vx, y: cy - uy - vy }, { x: cx + ux - vx, y: cy + uy - vy },
    { x: cx - ux + vx, y: cy - uy + vy }, { x: cx + ux + vx, y: cy + uy + vy },
  ];
}

/** Degrees (0..45) the quad's top edge is turned from the nearest image axis, in pixels. */
export function quadAxisTurnDeg(q: Quad, width: number, height: number): number {
  const ex = ((q[1].x - q[0].x) + (q[3].x - q[2].x)) * (width - 1), ey = ((q[1].y - q[0].y) + (q[3].y - q[2].y)) * (height - 1);
  const a = Math.abs(Math.atan2(ey, ex) * 180 / Math.PI) % 90;
  return a > 45 ? 90 - a : a;
}

/** True when `r` (TL, TR, BL, BR) is an axis-aligned box. */
export function isAxisAligned(r: Quad): boolean {
  return r[0].y === r[1].y && r[2].y === r[3].y && r[0].x === r[2].x && r[1].x === r[3].x;
}

/** Bilinear point of region `r` (TL, TR, BL, BR) at (s, t) in [0,1]^2. */
function regionPoint(r: Quad, s: number, t: number): Point2 {
  const a = (1 - s) * (1 - t), b = s * (1 - t), c = (1 - s) * t, d = s * t;
  return { x: a * r[0].x + b * r[1].x + c * r[2].x + d * r[3].x, y: a * r[0].y + b * r[1].y + c * r[2].y + d * r[3].y };
}

/**
 * `q` with its corners relabelled by the cyclic turn (0..3 quarter turns around the ring
 * TL TR BR BL) that lies closest to `ref`. The same quad object when no turn is better.
 */
export function alignCornersTo(q: Quad, ref: Quad): Quad {
  const ring = [q[0], q[1], q[3], q[2]], rr = [ref[0], ref[1], ref[3], ref[2]];
  let best = 0, bestCost = Infinity;
  for (let r = 0; r < 4; r++) {
    let cost = 0;
    for (let i = 0; i < 4; i++) {
      const p = ring[(i + r) % 4];
      cost += Math.hypot(p.x - rr[i].x, p.y - rr[i].y);
    }
    if (cost < bestCost - 1e-12) { bestCost = cost; best = r; }
  }
  if (best === 0) return q;
  const o = (i: number) => ring[(i + best) % 4];
  return [{ x: o(0).x, y: o(0).y }, { x: o(1).x, y: o(1).y }, { x: o(3).x, y: o(3).y }, { x: o(2).x, y: o(2).y }];
}

// ---------------------------------------------------------------- frame sampling

/** Bilinear luma at uv over a w x h plane (clamped at the borders). Shared by every sampler. */
function bilinear(g: Float32Array, w: number, h: number, u: number, v: number): number {
  const mx = w - 1, my = h - 1;
  let x = u * mx, y = v * my;
  if (x < 0) x = 0; else if (x > mx) x = mx;
  if (y < 0) y = 0; else if (y > my) y = my;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = x0 < mx ? x0 + 1 : x0, y1 = y0 < my ? y0 + 1 : y0;
  const fx = x - x0, fy = y - y0;
  const top = g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx;
  const bot = g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx;
  return top * (1 - fy) + bot * fy;
}

/** Bilinear luma sampler over the frame in uv (clamped at the borders). */
export function frameSampler(frame: GrayFrame): (u: number, v: number) => number {
  const g = frame.gray, w = frame.width, h = frame.height;
  return (u: number, v: number) => bilinear(g, w, h, u, v);
}

/** Max side of the grid handed to estimatePageEdges (its bins are ~1% of the grid). */
export const EDGE_GRID_MAX_SIDE = 144;
const ROI_MIN_PIXELS = 32;

/**
 * Resample the axis-aligned `roi` (uv) of `frame` into `out` (reused). Output pixel i maps to
 * uv roi.x0 + (roi.x1-roi.x0) * i/(outW-1). Never upsamples; downsampling averages 4 taps.
 * Returns null when the ROI is too small or `out` is too short.
 */
export function extractRoi(frame: GrayFrame, roi: Quad, out: Float32Array, maxSide = EDGE_GRID_MAX_SIDE):
    { width: number; height: number } | null {
  if (!isAxisAligned(roi)) return extractOrientedRoi(frame, roi, out, maxSide);
  const u0 = roi[0].x, v0 = roi[0].y, u1 = roi[3].x, v1 = roi[3].y;
  const pw = (u1 - u0) * (frame.width - 1), ph = (v1 - v0) * (frame.height - 1);
  if (pw < ROI_MIN_PIXELS || ph < ROI_MIN_PIXELS) return null;
  const s = Math.min(1, maxSide / pw, maxSide / ph);
  const ow = Math.max(ROI_MIN_PIXELS, Math.round(pw * s));
  const oh = Math.max(ROI_MIN_PIXELS, Math.round(ph * s));
  if (ow * oh > out.length) return null;
  const g = frame.gray, fw = frame.width, fh = frame.height;
  const du = (u1 - u0) / (ow - 1), dv = (v1 - v0) / (oh - 1);
  if (s >= 0.999) {
    for (let y = 0; y < oh; y++) {
      const v = v0 + y * dv;
      for (let x = 0; x < ow; x++) out[y * ow + x] = bilinear(g, fw, fh, u0 + x * du, v);
    }
  } else {
    const qu = du * 0.25, qv = dv * 0.25;
    for (let y = 0; y < oh; y++) {
      const v = v0 + y * dv;
      for (let x = 0; x < ow; x++) {
        const u = u0 + x * du;
        out[y * ow + x] = (bilinear(g, fw, fh, u - qu, v - qv) + bilinear(g, fw, fh, u + qu, v - qv) +
          bilinear(g, fw, fh, u - qu, v + qv) + bilinear(g, fw, fh, u + qu, v + qv)) * 0.25;
      }
    }
  }
  return { width: ow, height: oh };
}

/**
 * extractRoi for a turned region (TL, TR, BL, BR; a parallelogram from orientedRoiForQuad):
 * output pixel (i, j) samples the region's bilinear point (i/(outW-1), j/(outH-1)).
 */
function extractOrientedRoi(frame: GrayFrame, r: Quad, out: Float32Array, maxSide: number):
    { width: number; height: number } | null {
  const fw = frame.width, fh = frame.height, g = frame.gray;
  const pw = Math.hypot((r[1].x - r[0].x) * (fw - 1), (r[1].y - r[0].y) * (fh - 1));
  const ph = Math.hypot((r[2].x - r[0].x) * (fw - 1), (r[2].y - r[0].y) * (fh - 1));
  if (!(pw >= ROI_MIN_PIXELS) || !(ph >= ROI_MIN_PIXELS)) return null;
  const s = Math.min(1, maxSide / pw, maxSide / ph);
  const ow = Math.max(ROI_MIN_PIXELS, Math.round(pw * s));
  const oh = Math.max(ROI_MIN_PIXELS, Math.round(ph * s));
  if (ow * oh > out.length) return null;
  // Steps along the region's own axes (uv per output pixel).
  const ax = (r[1].x - r[0].x) / (ow - 1), ay = (r[1].y - r[0].y) / (ow - 1);
  const bx = (r[2].x - r[0].x) / (oh - 1), by = (r[2].y - r[0].y) / (oh - 1);
  const avg = s < 0.999;
  const qax = ax * 0.25, qay = ay * 0.25, qbx = bx * 0.25, qby = by * 0.25;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const u = r[0].x + ax * x + bx * y, v = r[0].y + ay * x + by * y;
      out[y * ow + x] = avg
        ? (bilinear(g, fw, fh, u - qax - qbx, v - qay - qby) + bilinear(g, fw, fh, u + qax - qbx, v + qay - qby) +
           bilinear(g, fw, fh, u - qax + qbx, v - qay + qby) + bilinear(g, fw, fh, u + qax + qbx, v + qay + qby)) * 0.25
        : bilinear(g, fw, fh, u, v);
    }
  }
  return { width: ow, height: oh };
}

/**
 * Confidence 0..1 from the luma step across the four quad edges (inside vs just outside),
 * read at five points per edge. A ~40 luma step or more counts as fully confident.
 */
export function edgeContrastConfidence(sample: (u: number, v: number) => number, q: Quad): number {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) * 0.25;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) * 0.25;
  const edges: [Point2, Point2][] = [[q[0], q[1]], [q[1], q[3]], [q[3], q[2]], [q[2], q[0]]];
  let total = 0;
  for (const [a, b] of edges) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) return 0;
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; } // n points inward
    const off = 0.025 * quadDiagonal(q);
    let edge = 0;
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
      edge += Math.abs(sample(px + nx * off, py + ny * off) - sample(px - nx * off, py - ny * off));
    }
    total += Math.min(1, edge / 5 / 40);
  }
  return total / 4;
}

/**
 * Default detector: LocalBookEdges.estimatePageEdges on the ROI (scoped, resampled into one
 * reused scratch buffer) or on the whole frame (unscoped) when `roi` is null.
 */
export function createLocalEdgesDetector(maxSide = EDGE_GRID_MAX_SIDE): QuadDetectorFn {
  let scratch = new Float32Array(maxSide * maxSide);
  return (frame: GrayFrame, roi: Quad | null) => {
    const region: Quad = roi || [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }];
    let gray: Float32Array, gw: number, gh: number;
    if (!roi && frame.width <= maxSide && frame.height <= maxSide) {
      gray = frame.gray; gw = frame.width; gh = frame.height;
    } else {
      if (scratch.length < maxSide * maxSide) scratch = new Float32Array(maxSide * maxSide);
      const size = extractRoi(frame, region, scratch, maxSide);
      if (!size) return null;
      gray = scratch; gw = size.width; gh = size.height;
    }
    const rel = estimatePageEdges(gray, gw, gh, roi !== null);
    if (!rel) return null;
    let quad: Quad;
    if (isAxisAligned(region)) {
      const u0 = region[0].x, v0 = region[0].y, su = region[3].x - u0, sv = region[3].y - v0;
      quad = rel.map((p) => ({ x: u0 + p.x * su, y: v0 + p.y * sv })) as Quad;
    } else {
      quad = rel.map((p) => regionPoint(region, p.x, p.y)) as Quad;
    }
    return { quad, confidence: edgeContrastConfidence(frameSampler(frame), quad) };
  };
}

// ---------------------------------------------------------------- default smoother

/** Minimal dependency-free One Euro filter over the 8 quad coordinates (uv, seconds). */
export class DefaultQuadSmoother implements QuadSmoother {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private x = new Float64Array(8);
  private dx = new Float64Array(8);
  private primed = false;

  constructor(params: { minCutoff: number; beta: number; dCutoff: number }) {
    this.minCutoff = params.minCutoff;
    this.beta = params.beta;
    this.dCutoff = params.dCutoff;
  }

  reset(q?: Quad): void {
    this.dx.fill(0);
    this.primed = false;
    if (q) {
      for (let i = 0; i < 4; i++) { this.x[2 * i] = q[i].x; this.x[2 * i + 1] = q[i].y; }
      this.primed = true;
    }
  }

  filter(q: Quad, dtSec: number): Quad {
    if (!this.primed) { this.reset(q); return copyQuad(q); }
    const dt = dtSec > 1e-4 ? dtSec : 1 / 30;
    const alpha = (cutoff: number) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };
    const ad = alpha(this.dCutoff);
    const out: Point2[] = [];
    for (let i = 0; i < 4; i++) {
      const c = [q[i].x, q[i].y];
      for (let k = 0; k < 2; k++) {
        const j = 2 * i + k;
        const rawD = (c[k] - this.x[j]) / dt;
        this.dx[j] += ad * (rawD - this.dx[j]);
        const a = alpha(this.minCutoff + this.beta * Math.abs(this.dx[j]));
        this.x[j] += a * (c[k] - this.x[j]);
      }
      out.push({ x: this.x[2 * i], y: this.x[2 * i + 1] });
    }
    return out as Quad;
  }
}

// ---------------------------------------------------------------- tracker

type Measurement = { quad: Quad; confidence: number; signature: Float32Array; sigDist: number; usedRoi: boolean };

const MIN_DT = 1 / 240;
const MAX_DT = 0.25;
const NOMINAL_FPS = 30;
/** A turned book (beyond this from the image axes) is searched in a region turned with it. */
const ORIENT_MIN_DEG = 15;
/** Tracking: a missed ROI is retried this much larger before the whole frame (orientedRoi). */
const ROI_RETRY_GROWTH = 2.2;
/** LOST search regions around the hint, cycled one per frame, then the whole frame. */
const LOST_SEARCH_GROWTHS = [1.5, 2.5];
/** looseLock: accepted frames acquired without per-frame gates (each re-centres the search). */
const LOOSE_LOCK_FRAMES = 6;

export class BookTrackerCore {
  readonly config: TrackerConfig;
  readonly gates: TrackerGates;
  private detector: QuadDetectorFn;
  private smoother: QuadSmoother;
  private autoLock: boolean;
  private spineRefine: boolean;
  private orientedRoi: boolean;
  private alignCorners: boolean;
  private refShapeGates: boolean;
  private validate: ((q: Quad) => boolean) | null;
  private lostSearch: boolean;
  private looseLock: boolean;
  /** looseLock frames still to acquire without per-frame gates. */
  private looseLeft = 0;
  /** Which LOST search region (LOST_SEARCH_GROWTHS index, then the whole frame) is next. */
  private lostSearchIdx = 0;

  private state: TrackerState = "IDLE";
  private refQuad: Quad | null = null;
  private refSignature: Float32Array | null = null;
  private refArea = 0;
  private refAspect = 1;
  /** Last accepted raw measurement (drives prediction and gates). */
  private lastMeas: Quad | null = null;
  /** Output (smoothed) anchor quad; held while occluded / lost. */
  private filtered: Quad | null = null;
  private velocity = new Float64Array(8);
  private velocityValid = false;
  private spine: Spine | null = null;
  private lastTimestamp = -1;
  private occludedFrames = 0;
  private occludedSec = 0;
  private cleanFrames = 0;
  private lostSec = 0;
  private streak = 0;
  private candidate: Measurement | null = null;
  private lastConfidence = 0;
  private telemetry: TrackerTelemetry;
  private rejectReason: TrackerRejectReason = "none";
  /** Signature distance of the last candidate that reached the signature gate. */
  private lastSigDist = 0;

  constructor(options: BookTrackerCoreOptions = {}) {
    this.config = { ...DEFAULT_TRACKER_CONFIG, ...(options.config || {}) };
    if (options.config && options.config.oneEuro) this.config.oneEuro = { ...DEFAULT_TRACKER_CONFIG.oneEuro, ...options.config.oneEuro };
    this.gates = { ...DEFAULT_TRACKER_GATES, ...(options.gates || {}) };
    this.detector = options.detector || createLocalEdgesDetector();
    this.smoother = options.smoother || new DefaultQuadSmoother(this.config.oneEuro);
    this.autoLock = options.autoLock !== false;
    this.spineRefine = options.spineRefine !== false;
    this.orientedRoi = options.orientedRoi === true;
    this.alignCorners = options.alignCorners === true;
    this.refShapeGates = options.refShapeGates !== false;
    this.validate = options.validate || null;
    this.lostSearch = options.lostSearch === true;
    this.looseLock = options.looseLock === true;
    this.telemetry = this.makeTelemetry(0, 0, false, null, "idle");
  }

  getState(): TrackerState { return this.state; }
  getQuad(): Quad | null { return this.filtered ? copyQuad(this.filtered) : null; }
  getTelemetry(): TrackerTelemetry { return this.telemetry; }
  getReferenceSignature(): Float32Array | null { return this.refSignature; }
  getReferenceQuad(): Quad | null { return this.refQuad ? copyQuad(this.refQuad) : null; }
  getLastRejectReason(): TrackerRejectReason { return this.rejectReason; }

  /** Back to IDLE; forgets the anchor and reference signature. */
  reset(): void {
    this.state = "IDLE";
    this.looseLeft = 0;
    this.refQuad = null;
    this.refSignature = null;
    this.lastMeas = null;
    this.filtered = null;
    this.velocity.fill(0);
    this.velocityValid = false;
    this.spine = null;
    this.lastTimestamp = -1;
    this.occludedFrames = 0;
    this.occludedSec = 0;
    this.cleanFrames = 0;
    this.lostSec = 0;
    this.streak = 0;
    this.candidate = null;
    this.lastConfidence = 0;
    this.rejectReason = "none";
    this.lastSigDist = 0;
    this.smoother.reset();
    this.telemetry = this.makeTelemetry(0, 0, false, null, "idle");
  }

  /** Lock onto a known quad (e.g. the snapped crop). Invalid quads leave the tracker IDLE. */
  lockInitial(frame: GrayFrame, quad: Quad): TrackerStepResult {
    if (!validQuad(quad, this.config.minCrossProduct)) {
      this.reset();
      this.rejectReason = "invalidQuad";
      return this.result(false, 0, 0, false, null, frame.source);
    }
    const sample = frameSampler(frame);
    const q = copyQuad(quad);
    this.lockOn(q, pageSignature(sample, q), frame.timestampSec);
    this.looseLeft = this.looseLock ? LOOSE_LOCK_FRAMES : 0;
    this.spine = findSpine(sample, q);
    this.lastConfidence = edgeContrastConfidence(sample, q);
    this.rejectReason = "none";
    return this.result(false, this.lastConfidence, 0, false, q, frame.source);
  }

  /**
   * Feed one camera frame. `lastSeenHere` (optional, image uv, TL TR BL BR): where the last
   * accepted quad appears in THIS frame given camera motion only, e.g. the last measurement's
   * world corners projected through this frame's camera pose. While LOCKED / TRACKING the
   * prediction is shifted by (lastSeenHere - last measurement), so head motion moves the ROI and
   * the jump gate with it. Omitted (or a still camera, where the shift is zero) = the old
   * velocity-only prediction.
   */
  step(frame: GrayFrame, lastSeenHere?: Quad | null): TrackerStepResult {
    const dt = this.frameDt(frame.timestampSec);
    switch (this.state) {
      case "IDLE": return this.stepIdle(frame);
      case "LOCKED":
      case "TRACKING": return this.stepTracking(frame, dt,
        lastSeenHere && validQuad(lastSeenHere, this.config.minCrossProduct) ? lastSeenHere : null);
      default: return this.stepLost(frame, dt,
        lastSeenHere && validQuad(lastSeenHere, this.config.minCrossProduct) ? lastSeenHere : null);
    }
  }

  // ------------------------------------------------------------ states

  private stepIdle(frame: GrayFrame): TrackerStepResult {
    if (!this.autoLock) {
      this.rejectReason = "miss";
      return this.result(false, 0, 0, false, null, frame.source);
    }
    const m = this.measure(frame, null, null, false);
    if (!m) {
      this.streak = 0;
      this.candidate = null;
      return this.result(false, 0, 0, false, null, frame.source);
    }
    if (this.consistentWithCandidate(m)) this.streak++; else this.streak = 1;
    this.candidate = m;
    if (this.streak >= this.config.relockStreakFrames) {
      this.lockOn(m.quad, m.signature, frame.timestampSec);
      this.spine = findSpine(frameSampler(frame), m.quad);
      this.lastConfidence = m.confidence;
      return this.result(false, m.confidence, 0, m.usedRoi, m.quad, frame.source);
    }
    return this.result(false, m.confidence, 0, false, m.quad, frame.source);
  }

  private stepTracking(frame: GrayFrame, dt: number, lastSeenHere: Quad | null = null): TrackerStepResult {
    const last = this.lastMeas as Quad;
    const predicted = this.predict(last, dt);
    if (lastSeenHere) {
      for (let i = 0; i < 4; i++) {
        predicted[i].x += lastSeenHere[i].x - last[i].x;
        predicted[i].y += lastSeenHere[i].y - last[i].y;
      }
    }
    const loose = this.looseLeft > 0;
    const roi = this.searchRegion(predicted, this.config.roiGrowth, frame);
    const gates = !loose;
    let m = this.measure(frame, roi, predicted, gates, dt);
    if (!m && this.orientedRoi && this.rejectReason === "miss") {
      // Moving fast: the book left the region; look wider around the prediction first.
      m = this.measure(frame, this.searchRegion(predicted, this.config.roiGrowth * ROI_RETRY_GROWTH, frame), predicted, gates, dt);
    }
    if (!m) {
      const roiReason = this.rejectReason;
      m = this.measure(frame, null, predicted, gates, dt);
      // Report the more informative reason (a gate beats "nothing found").
      if (!m && this.rejectReason === "miss") this.rejectReason = roiReason;
    }
    if (m) {
      this.accept(m, frame, dt);
      if (loose) {
        // Acquiring: the real book's look is the reference.
        this.looseLeft--;
        this.refSignature = m.signature;
        this.refQuad = copyQuad(m.quad);
        this.refArea = quadArea(m.quad);
        this.refAspect = quadAspect(m.quad);
      }
      this.state = "TRACKING";
      return this.result(true, m.confidence, m.sigDist, m.usedRoi, m.quad, frame.source);
    }
    // Occluded / missed: hold the anchor, do not drift on stale velocity.
    this.velocity.fill(0);
    this.velocityValid = false;
    this.occludedFrames++;
    this.occludedSec += dt;
    this.cleanFrames = 0;
    if (this.occludedSec > this.config.occlusionHoldSec) {
      this.state = "LOST";
      this.lostSec = 0;
      this.streak = 0;
      this.candidate = null;
      return this.result(false, 0, this.lastSigDist, false, null, frame.source);
    }
    const conf = this.lastConfidence * Math.max(0, 1 - this.occludedSec / Math.max(1e-6, this.config.occlusionHoldSec));
    return this.result(false, conf, this.lastSigDist, false, null, frame.source);
  }

  private stepLost(frame: GrayFrame, dt: number, hint: Quad | null = null): TrackerStepResult {
    this.lostSec += dt;
    this.occludedFrames++;
    this.occludedSec += dt;
    if (this.lostSec > this.config.lostTimeoutSec) {
      this.reset();
      return this.result(false, 0, 0, false, null, frame.source);
    }
    let m: Measurement | null;
    if (this.lostSearch && hint) {
      // Outward from where the book was last seen: one region per frame, then the whole frame.
      const i = this.lostSearchIdx;
      this.lostSearchIdx = (i + 1) % (LOST_SEARCH_GROWTHS.length + 1);
      const roi = i < LOST_SEARCH_GROWTHS.length ? this.searchRegion(hint, LOST_SEARCH_GROWTHS[i], frame) : null;
      m = this.measure(frame, roi, null, false, dt, hint);
      if (!m && roi) m = this.measure(frame, null, null, false, dt, hint);
    } else {
      m = this.measure(frame, null, null, false);
    }
    if (!m) {
      this.state = "LOST";
      this.streak = 0;
      this.candidate = null;
      return this.result(false, 0, this.lastSigDist, false, null, frame.source);
    }
    if (this.state === "RECOVERING" && this.consistentWithCandidate(m, dt)) this.streak++; else this.streak = 1;
    this.candidate = m;
    this.state = "RECOVERING";
    if (this.streak >= this.config.relockStreakFrames) {
      // Re-lock: the book may have moved while hidden; snap the smoother to it.
      this.smoother.reset(m.quad);
      this.lastMeas = null;
      this.velocity.fill(0);
      this.velocityValid = false;
      this.accept(m, frame, dt);
      this.state = "TRACKING";
      this.lostSec = 0;
      this.streak = 0;
      this.candidate = null;
      return this.result(true, m.confidence, m.sigDist, m.usedRoi, m.quad, frame.source);
    }
    return this.result(false, m.confidence, m.sigDist, m.usedRoi, m.quad, frame.source);
  }

  // ------------------------------------------------------------ measurement + gates

  /**
   * Detect and gate one candidate. `predicted` null means no motion prior (IDLE/LOST): only
   * the shape-vs-reference and signature gates apply. Returns null and sets rejectReason on
   * rejection.
   */
  private measure(frame: GrayFrame, roi: Quad | null, predicted: Quad | null, perFrameGates: boolean,
                  dt = 1 / NOMINAL_FPS, orderHint: Quad | null = null): Measurement | null {
    const det = this.detector(frame, roi);
    if (!det || !det.quad) { this.rejectReason = "miss"; return null; }
    let q = det.quad;
    if (!validQuad(q, this.config.minCrossProduct)) { this.rejectReason = "invalidQuad"; return null; }
    const orderRef = predicted || orderHint;
    if (this.alignCorners && orderRef) q = alignCornersTo(q, orderRef);
    if (!(det.confidence >= this.config.minConfidence)) { this.rejectReason = "lowConfidence"; return null; }
    if (this.validate && !this.validate(q)) { this.rejectReason = "size"; return null; }
    const area = quadArea(q), aspect = quadAspect(q);
    if (this.refQuad && this.refShapeGates) {
      if (Math.abs(Math.log(area / this.refArea)) > this.gates.maxRefAreaLogRatio ||
          Math.abs(Math.log(aspect / this.refAspect)) > this.gates.maxRefAspectLogRatio) {
        this.rejectReason = "shape"; return null;
      }
    }
    if (perFrameGates && this.lastMeas) {
      if (Math.abs(Math.log(area / quadArea(this.lastMeas))) > this.gates.maxFrameAreaLogRatio ||
          Math.abs(Math.log(aspect / quadAspect(this.lastMeas))) > this.gates.maxFrameAspectLogRatio) {
        this.rejectReason = "shape"; return null;
      }
    }
    if (predicted && perFrameGates) {
      const frames = Math.min(3, Math.max(1, dt * NOMINAL_FPS));
      if (maxCornerDistance(q, predicted) > this.config.maxCornerJump * quadDiagonal(predicted) * frames) {
        this.rejectReason = "jump"; return null;
      }
    }
    const sample = frameSampler(frame);
    const signature = pageSignature(sample, q);
    const sigDist = this.refSignature ? signatureDistance(signature, this.refSignature) : 0;
    this.lastSigDist = sigDist;
    if (this.refSignature && sigDist > this.config.maxSignatureDistance && !(this.looseLeft > 0 && predicted)) {
      this.rejectReason = "signature"; return null;
    }
    this.rejectReason = "none";
    return { quad: copyQuad(q), confidence: Math.min(1, det.confidence), signature, sigDist, usedRoi: roi !== null };
  }

  private consistentWithCandidate(m: Measurement, dt = 1 / NOMINAL_FPS): boolean {
    const c = this.candidate;
    if (!c) return false;
    // lostSearch: a book still moving while it is re-found agrees by elapsed time, as the jump gate does.
    const frames = this.lostSearch ? Math.min(3, Math.max(1, dt * NOMINAL_FPS)) : 1;
    if (maxCornerDistance(m.quad, c.quad) > this.config.maxCornerJump * quadDiagonal(c.quad) * frames) return false;
    if (signatureDistance(m.signature, c.signature) > this.config.maxSignatureDistance) return false;
    return true;
  }

  private accept(m: Measurement, frame: GrayFrame, dt: number): void {
    let q = m.quad;
    if (this.spineRefine) {
      const sample = frameSampler(frame);
      const spine = findSpine(sample, q);
      if (spine && spine.strength >= this.gates.spineMinStrength) {
        const trimmed = centerOnSpine(q, spine);
        if (trimmed !== q && maxCornerDistance(trimmed, q) <= this.gates.spineMaxShift * quadDiagonal(q) &&
            validQuad(trimmed, this.config.minCrossProduct)) {
          q = trimmed;
          this.spine = { top: 0.5, bottom: 0.5, strength: spine.strength };
        } else {
          this.spine = spine;
        }
      } else {
        this.spine = spine;
      }
    }
    if (this.lastMeas && this.velocityValid) {
      for (let i = 0; i < 4; i++) {
        const vx = (q[i].x - this.lastMeas[i].x) / dt, vy = (q[i].y - this.lastMeas[i].y) / dt;
        this.velocity[2 * i] = this.velocity[2 * i] * 0.5 + vx * 0.5;
        this.velocity[2 * i + 1] = this.velocity[2 * i + 1] * 0.5 + vy * 0.5;
      }
    } else {
      this.velocity.fill(0);
    }
    // Velocity is only trusted between consecutive accepted frames.
    this.velocityValid = true;
    this.lastMeas = copyQuad(q);
    this.filtered = this.smoother.filter(q, dt);
    this.lastConfidence = m.confidence;
    const wasOccluded = this.occludedFrames > 0;
    this.occludedFrames = 0;
    this.occludedSec = 0;
    this.cleanFrames = wasOccluded ? 1 : this.cleanFrames + 1;
    m.quad = q;
    // Learn lighting drift only from clean, confident, unoccluded frames well inside the gate.
    const g = this.gates;
    if (this.refSignature && g.signatureAdaptRate > 0 && this.state === "TRACKING" &&
        this.cleanFrames > this.config.relockStreakFrames && m.confidence >= g.signatureAdaptMinConfidence &&
        m.sigDist <= this.config.maxSignatureDistance * 0.5) {
      const ref = this.refSignature, a = g.signatureAdaptRate;
      for (let i = 0; i < ref.length; i++) ref[i] = ref[i] * (1 - a) + m.signature[i] * a;
    }
  }

  private lockOn(q: Quad, signature: Float32Array, timestampSec: number): void {
    this.state = "LOCKED";
    this.refQuad = copyQuad(q);
    this.refSignature = new Float32Array(signature);
    this.refArea = quadArea(q);
    this.refAspect = quadAspect(q);
    this.lastMeas = copyQuad(q);
    this.smoother.reset(q);
    this.filtered = copyQuad(q);
    this.velocity.fill(0);
    this.velocityValid = true;
    this.occludedFrames = 0;
    this.occludedSec = 0;
    this.cleanFrames = 0;
    this.lostSec = 0;
    this.streak = 0;
    this.candidate = null;
    this.lastTimestamp = timestampSec;
  }

  /** The ROI for a search around `q`: turned with the book when orientedRoi and it is turned. */
  private searchRegion(q: Quad, growth: number, frame: GrayFrame): Quad {
    if (this.orientedRoi && quadAxisTurnDeg(q, frame.width, frame.height) > ORIENT_MIN_DEG) return orientedRoiForQuad(q, growth);
    return roiForQuad(q, growth);
  }

  private predict(last: Quad, dt: number): Quad {
    const k = this.gates.velocityDamping * dt;
    const out: Point2[] = [];
    for (let i = 0; i < 4; i++) {
      out.push({ x: last[i].x + this.velocity[2 * i] * k, y: last[i].y + this.velocity[2 * i + 1] * k });
    }
    return out as Quad;
  }

  private frameDt(t: number): number {
    const prev = this.lastTimestamp;
    this.lastTimestamp = t;
    if (prev < 0) return 1 / NOMINAL_FPS;
    const dt = t - prev;
    if (!(dt > 0)) return 1 / NOMINAL_FPS;
    return Math.min(MAX_DT, Math.max(MIN_DT, dt));
  }

  // ------------------------------------------------------------ output

  private makeTelemetry(confidence: number, sigDist: number, usedRoi: boolean, raw: Quad | null,
                        source: TrackerTelemetry["frameSource"]): TrackerTelemetry {
    return {
      state: this.state,
      confidence,
      signatureDist: sigDist,
      usedRoi,
      occludedFrames: this.occludedFrames,
      lostSec: this.lostSec,
      rawQuad: raw ? copyQuad(raw) : null,
      filteredQuad: this.filtered ? copyQuad(this.filtered) : null,
      spine: this.spine,
      frameSource: source,
    };
  }

  private result(apply: boolean, confidence: number, sigDist: number, usedRoi: boolean, raw: Quad | null,
                 source: TrackerTelemetry["frameSource"]): TrackerStepResult {
    this.telemetry = this.makeTelemetry(confidence, sigDist, usedRoi, raw, source);
    return {
      state: this.state,
      quad: this.filtered ? copyQuad(this.filtered) : null,
      spine: this.state === "IDLE" ? null : this.spine,
      shouldApplyCorrection: apply,
      confidence,
      telemetry: this.telemetry,
    };
  }
}
