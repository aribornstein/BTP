/**
 * BookPagesPlaneFit — plain TS helper (not a @component), pure math, no Lens API beyond vec3.
 *
 * Owns: finding the page's plane from depth hits sampled across the page.
 *   1. Robust: every triple of hits proposes a plane; the one most hits agree with (within a
 *      tolerance) wins, so hits that landed on the table beside the book, the book's side or a
 *      hand are dropped instead of tilting the page.
 *   2. Refit: a least-squares plane through the hits that agree.
 *   3. Level: a book on a table is level. The best LEVEL plane is tried too, and wins when it
 *      explains nearly as many hits as any tilted one (a tilted plane can otherwise "explain"
 *      the page plus the table beside it). If the fitted tilt is within `snapDeg` of level (the
 *      same threshold BtpBookFrame stands its props up by), the plane is made exactly level at
 *      the median height of the page hits, so the page and everything on it sits flat at the
 *      right depth instead of floating at one end and sinking at the other.
 *
 * Must not: throw. Returns null only when there are no hits at all.
 */

export interface BookPagesPagePlane {
  /** A point on the plane (cm, world). */
  point: vec3;
  /** Unit plane normal, pointing up (+y) for any plane that is not upside down. */
  normal: vec3;
  /** Angle of the fitted plane from level (degrees), before any levelling. */
  tiltDeg: number;
  /** True when the plane was made exactly level. */
  levelled: boolean;
  /** Hits that agreed with the plane (the rest were dropped). */
  used: number;
  /** Largest distance of a used hit from the final plane (cm): how flat the page read. */
  spreadCm: number;
}

/** Hits farther than this from a candidate plane do not count as agreeing with it (cm). */
export const PLANE_AGREE_CM = 1.2;
/** The level plane wins when it explains at least this share of what the best tilted one does. */
export const LEVEL_PREFERENCE = 0.75;

/** Samples closer than this are one reading (the same grid ray cast twice): averaged into one. */
export const MERGE_CM = 0.5;

const DEG = 180 / Math.PI;

/** Averages samples within `cm` of an earlier one (a repeated pass over the same grid);
 *  `counts` gets how many samples each merged reading stands for. */
function mergeNear(ps: vec3[], cm: number, counts: number[]): vec3[] {
  const out: vec3[] = [];
  counts.length = 0;
  for (const p of ps) {
    let merged = false;
    for (let i = 0; i < out.length; i++) {
      if (out[i].distance(p) <= cm) {
        const c = counts[i];
        out[i] = out[i].uniformScale(c / (c + 1)).add(p.uniformScale(1 / (c + 1)));
        counts[i] = c + 1;
        merged = true;
        break;
      }
    }
    if (!merged) {
      out.push(p);
      counts.push(1);
    }
  }
  return out;
}

/** Distance from `p` to the plane through `o` with unit normal `n`. */
const distTo = (p: vec3, o: vec3, n: vec3): number => Math.abs(p.sub(o).dot(n));

const median = (xs: number[]): number => {
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const centroid = (ps: vec3[]): vec3 => {
  let c = vec3.zero();
  for (const p of ps) c = c.add(p);
  return c.uniformScale(1 / ps.length);
};

/** Least-squares y = y0 + a (x - x0) + b (z - z0) through `ps`; null if they are (near) collinear. */
function leastSquaresNormal(ps: vec3[], c: vec3): vec3 | null {
  let sxx = 0, sxz = 0, szz = 0, sxy = 0, szy = 0;
  for (const p of ps) {
    const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
    sxx += dx * dx;
    sxz += dx * dz;
    szz += dz * dz;
    sxy += dx * dy;
    szy += dz * dy;
  }
  const det = sxx * szz - sxz * sxz;
  // Relative test: the hits must span an area, not a line.
  if (det <= 1e-6 * (sxx + szz) * (sxx + szz) || det <= 1e-9) return null;
  const a = (sxy * szz - szy * sxz) / det;
  const b = (szy * sxx - sxy * sxz) / det;
  return new vec3(-a, 1, -b).normalize();
}

export function fitPagePlane(samples: vec3[], snapDeg: number, agreeCm = PLANE_AGREE_CM): BookPagesPagePlane | null {
  const weight: number[] = [];
  const hits = mergeNear(samples, MERGE_CM, weight);
  const n = hits.length;
  // Samples a set of merged readings stands for.
  const samplesIn = (ps: vec3[]): number => {
    let w = 0;
    for (const p of ps) w += weight[hits.indexOf(p)];
    return w;
  };
  if (n === 0) return null;
  const up = vec3.up();

  // Too few to judge a tilt: level, at their median height.
  if (n < 3) {
    const c = centroid(hits);
    const y = median(hits.map((h) => h.y));
    return { point: new vec3(c.x, y, c.z), normal: up, tiltDeg: 0, levelled: true, used: samples.length, spreadCm: 0 };
  }

  // 1. The plane most hits agree with. Ties go to the plane nearer level (a table is level).
  // Plain numbers in the search (no per-test allocation): n^3 / 6 candidate planes x n tests.
  const xs = hits.map((h) => h.x);
  const ys = hits.map((h) => h.y);
  const zs = hits.map((h) => h.z);
  let bnx = 0, bny = 1, bnz = 0, bo = 0;
  let bestCount = -1;
  let bestTilt = Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ax = xs[j] - xs[i], ay = ys[j] - ys[i], az = zs[j] - zs[i];
      for (let k = j + 1; k < n; k++) {
        const bx = xs[k] - xs[i], by = ys[k] - ys[i], bz = zs[k] - zs[i];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (len < 1e-3) continue;
        const sgn = ny < 0 ? -1 / len : 1 / len;
        nx *= sgn;
        ny *= sgn;
        nz *= sgn;
        const o = nx * xs[i] + ny * ys[i] + nz * zs[i];
        let count = 0;
        for (let q = 0; q < n; q++) if (Math.abs(nx * xs[q] + ny * ys[q] + nz * zs[q] - o) <= agreeCm) count++;
        const tilt = Math.acos(Math.min(1, ny));
        if (count > bestCount || (count === bestCount && tilt < bestTilt)) {
          bestCount = count;
          bestTilt = tilt;
          bnx = nx;
          bny = ny;
          bnz = nz;
          bo = o;
        }
      }
    }
  }
  // All the hits on one line (or one point): nothing to tilt by, so level at the median height.
  if (bestCount < 3) {
    const c = centroid(hits);
    const y = median(ys);
    return { point: new vec3(c.x, y, c.z), normal: up, tiltDeg: 0, levelled: true, used: samples.length, spreadCm: 0 };
  }
  const bestN = new vec3(bnx, bny, bnz);
  const agrees = (p: vec3): boolean => Math.abs(bnx * p.x + bny * p.y + bnz * p.z - bo) <= agreeCm;

  // 2. Refit through the hits that agree.
  const inliers = hits.filter(agrees);
  const c = centroid(inliers);
  let normal = bestN;
  // The y-on-x,z refit holds for anything short of a wall; a near-vertical page keeps its triple.
  if (bestN.dot(up) > 0.5) {
    const ls = leastSquaresNormal(inliers, c);
    if (ls) normal = ls;
  }
  const tiltDeg = Math.acos(Math.max(-1, Math.min(1, normal.dot(up)))) * DEG;

  // The best level plane: the height most hits agree with.
  let levelCount = 0;
  let levelY = hits[0].y;
  for (const h of hits) {
    let count = 0;
    for (const p of hits) if (Math.abs(p.y - h.y) <= agreeCm) count++;
    if (count > levelCount) {
      levelCount = count;
      levelY = h.y;
    }
  }
  const levelWins = levelCount >= 3 && levelCount >= LEVEL_PREFERENCE * bestCount;

  // 3. Level, at the median height of the page, when it is close to level anyway.
  if (levelWins || tiltDeg < snapDeg) {
    // The page hits: those at the level plane's height when it explains the page, else the
    // tilted plane's (a real slope within the snap: its middle height).
    const page = levelWins ? hits.filter((p) => Math.abs(p.y - levelY) <= agreeCm) : inliers;
    const pc = centroid(page);
    const y = median(page.map((p) => p.y));
    const point = new vec3(pc.x, y, pc.z);
    let spread = 0;
    for (const p of page) spread = Math.max(spread, Math.abs(p.y - y));
    return { point: point, normal: up, tiltDeg: tiltDeg, levelled: true, used: samplesIn(page), spreadCm: spread };
  }
  let spread = 0;
  for (const p of inliers) spread = Math.max(spread, distTo(p, c, normal));
  return { point: c, normal: normal, tiltDeg: tiltDeg, levelled: false, used: samplesIn(inliers), spreadCm: spread };
}
