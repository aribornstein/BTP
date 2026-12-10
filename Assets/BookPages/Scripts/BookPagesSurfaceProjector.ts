/**
 * BookPagesSurfaceProjector — plain TS helper (not a @component).
 *
 * Owns: projecting a screen-space crop rectangle onto the real surface under it.
 *   1. Casts World Query rays through a grid INSIDE the crop (inset from its edges, so they land
 *      on the page, not on the table beside the book or the book's side), all at once, in
 *      SAMPLE_PASSES passes so one noisy depth reading cannot decide the page.
 *   2. Fits the page plane to the hits (BookPagesPlaneFit: drops hits that disagree, refits,
 *      and makes it exactly level at the page's median height when it is near level).
 *      0 hits, e.g. in the Lens Studio Preview: an assumed table below the eyes.
 *   3. Intersects the four crop-corner rays with that plane, so the book quad is flat and at
 *      the page's depth.
 * Also owns computeBookLayout(): splitting the quad at its vertical midline into two pages.
 *
 * Expects: Main to call start() in OnStart, update(dt) every frame (drives ray timeouts),
 *   and stop() on destroy.
 * Must not: touch UI or the scene, throw, or reject.
 */

import {
  BookPagesCropRect,
  BookPagesLayout,
  BookPagesSurfaceQuad,
  BOOK_PAGES_FALLBACK_DISTANCE_CM,
  FALLBACK_TABLE_DROP_CM,
  HIT_TEST_RAY_CM,
  HIT_TEST_TIMEOUT_S,
  MAX_SURFACE_DISTANCE_CM,
} from "./BookPagesSceneContracts";
import { fitPagePlane } from "./BookPagesPlaneFit";
import { LEVEL_SNAP_DEG } from "./Btp/BtpBookFrame";

const LOG_PREFIX = "[BookPagesSurfaceProjector] ";

/** Depth sample grid inside the crop: columns x rows, inset this fraction from each edge. */
const SAMPLE_COLS = 4;
const SAMPLE_ROWS = 3;
const SAMPLE_INSET = 0.2;
/** Times the grid is cast; every pass's hits are pooled. */
const SAMPLE_PASSES = 2;

interface RayHit {
  position: vec3;
  normal: vec3;
}

interface PendingRay {
  elapsed: number;
  done: boolean;
  resolve: (hit: RayHit | null) => void;
}

export class BookPagesSurfaceProjector {
  private camera: Camera | null;
  private session: HitTestSession | null = null;
  /** Rays in flight (several at once; each answers through its own callback). */
  private pending: PendingRay[] = [];

  constructor(camera: Camera | null) {
    this.camera = camera;
  }

  start(): void {
    try {
      const wq = require("LensStudio:WorldQueryModule") as WorldQueryModule;
      const options = HitTestSessionOptions.create();
      // No temporal smoothing: each corner ray is a different point and must not blend.
      options.filter = false;
      this.session = wq.createHitTestSessionWithOptions(options);
      this.session.start();
    } catch (e) {
      this.session = null;
      print(LOG_PREFIX + "World Query unavailable, using estimated surface: " + e);
    }
  }

  stop(): void {
    try {
      if (this.session) this.session.stop();
    } catch (e) {
      // ignore
    }
    this.session = null;
  }

  update(dt: number): void {
    if (this.pending.length === 0) return;
    for (const p of this.pending) {
      p.elapsed += dt;
      if (!p.done && p.elapsed > HIT_TEST_TIMEOUT_S) {
        p.done = true;
        p.resolve(null);
      }
    }
    this.pending = this.pending.filter((p) => !p.done);
  }

  /** Never rejects. Null only when there is no camera. */
  async project(rect: BookPagesCropRect): Promise<BookPagesSurfaceQuad | null> {
    const cam = this.camera;
    if (!cam) return null;
    try {
      const camPos = cam.getTransform().getWorldPosition();
      const uvs = [
        new vec2(rect.min.x, rect.min.y), // TL
        new vec2(rect.max.x, rect.min.y), // TR
        new vec2(rect.max.x, rect.max.y), // BR
        new vec2(rect.min.x, rect.max.y), // BL
      ];
      const dirs = uvs.map((uv) => cam.screenSpaceToWorldSpace(uv, HIT_TEST_RAY_CM).sub(camPos).normalize());

      // Depth samples across the page itself, all rays of a pass in flight together.
      const w = rect.max.x - rect.min.x;
      const h = rect.max.y - rect.min.y;
      const grid: vec3[] = [];
      for (let r = 0; r < SAMPLE_ROWS; r++) {
        for (let c = 0; c < SAMPLE_COLS; c++) {
          const u = rect.min.x + w * (SAMPLE_INSET + ((1 - 2 * SAMPLE_INSET) * c) / (SAMPLE_COLS - 1));
          const v = rect.min.y + h * (SAMPLE_INSET + ((1 - 2 * SAMPLE_INSET) * r) / (SAMPLE_ROWS - 1));
          grid.push(cam.screenSpaceToWorldSpace(new vec2(u, v), HIT_TEST_RAY_CM).sub(camPos).normalize());
        }
      }
      const found: vec3[] = [];
      const seen = grid.map(() => false);
      for (let pass = 0; pass < SAMPLE_PASSES; pass++) {
        const hits = await Promise.all(grid.map((d) => this.castRay(camPos, camPos.add(d.uniformScale(HIT_TEST_RAY_CM)))));
        hits.forEach((hit, i) => {
          if (!hit || hit.position.distance(camPos) > MAX_SURFACE_DISTANCE_CM) return;
          found.push(hit.position);
          seen[i] = true;
        });
      }
      const pointsHit = seen.filter((x) => x).length;

      const plane = this.fitPlane(found, camPos);
      const corners: vec3[] = [];
      let allOnPlane = true;
      for (let i = 0; i < 4; i++) {
        const p = BookPagesSurfaceProjector.rayPlane(camPos, dirs[i], plane.point, plane.normal);
        if (p) {
          corners.push(p);
        } else {
          allOnPlane = false;
          corners.push(camPos.add(dirs[i].uniformScale(BOOK_PAGES_FALLBACK_DISTANCE_CM)));
        }
      }

      if (!allOnPlane) {
        // Some corner never reaches the surface within range (looking up, straight ahead, or
        // past the table edge). Mixing plane hits with fallback points gives a warped,
        // non-planar quad, so put ALL corners on one plane facing the viewer instead.
        const fwd = dirs[0].add(dirs[1]).add(dirs[2]).add(dirs[3]).normalize();
        const point = camPos.add(fwd.uniformScale(BOOK_PAGES_FALLBACK_DISTANCE_CM));
        const viewNormal = fwd.uniformScale(-1);
        for (let i = 0; i < 4; i++) {
          const p = BookPagesSurfaceProjector.rayPlane(camPos, dirs[i], point, viewNormal);
          corners[i] = p ? p : camPos.add(dirs[i].uniformScale(BOOK_PAGES_FALLBACK_DISTANCE_CM));
        }
        // The corners lie on the viewer-facing plane, so the normal must say so; claiming
        // "up" here would hand downstream frames a quad that is edge-on to its own normal.
        return { corners: corners, normal: viewNormal, hitCount: 0 };
      }

      // hitCount stays "out of 4" for callers: the share of the page's sample points that hit.
      const hitCount = Math.round((4 * pointsHit) / grid.length);
      print(
        LOG_PREFIX + "page samples hit " + pointsHit + "/" + grid.length + ", hits " + found.length +
          ", used " + plane.used + ", tilt " + plane.tiltDeg.toFixed(1) + " deg" +
          (plane.levelled ? " (levelled)" : "") + ", spread " + plane.spreadCm.toFixed(1) + " cm"
      );
      return { corners: corners, normal: plane.normal, hitCount: hitCount };
    } catch (e) {
      print(LOG_PREFIX + "project error: " + e);
      return null;
    }
  }

  /** Split the quad at the midline between its left and right edges. */
  static computeBookLayout(quad: BookPagesSurfaceQuad): BookPagesLayout {
    const [tl, tr, br, bl] = quad.corners;
    const tm = tl.add(tr).uniformScale(0.5);
    const bm = bl.add(br).uniformScale(0.5);
    const leftCenter = tl.add(tm).add(bm).add(bl).uniformScale(0.25);
    const rightCenter = tm.add(tr).add(br).add(bm).uniformScale(0.25);
    const fromDepth = quad.hitCount > 0;
    return {
      left: { position: leftCenter, normal: quad.normal, fromDepth: fromDepth },
      right: { position: rightCenter, normal: quad.normal, fromDepth: fromDepth },
      pageWidthCm: (tl.distance(tm) + bl.distance(bm)) * 0.5,
      pageHeightCm: (tl.distance(bl) + tr.distance(br)) * 0.5,
    };
  }

  /** One World Query ray: the first surface hit along start->end (world), or null. Never rejects. */
  probe(start: vec3, end: vec3): Promise<vec3 | null> {
    return this.castRay(start, end).then((h) => (h ? h.position : null));
  }

  // ---------------------------------------------------------------- internals

  private castRay(start: vec3, end: vec3): Promise<RayHit | null> {
    const session = this.session;
    if (!session) return Promise.resolve(null);
    return new Promise<RayHit | null>((resolve) => {
      const ray: PendingRay = { elapsed: 0, done: false, resolve: resolve };
      this.pending.push(ray);
      try {
        session.hitTest(start, end, (hit?: WorldQueryHitTestResult | null) => {
          if (ray.done) return; // already timed out
          ray.done = true;
          resolve(hit ? { position: hit.position, normal: hit.normal } : null);
        });
      } catch (e) {
        ray.done = true;
        resolve(null);
      }
    });
  }

  /** The page plane through the hits (BookPagesPlaneFit), normal oriented toward the camera. */
  private fitPlane(hits: vec3[], camPos: vec3): { point: vec3; normal: vec3; used: number; tiltDeg: number; levelled: boolean; spreadCm: number } {
    const fit = fitPagePlane(hits, LEVEL_SNAP_DEG);
    if (!fit) {
      return { point: camPos.add(new vec3(0, -FALLBACK_TABLE_DROP_CM, 0)), normal: vec3.up(), used: 0, tiltDeg: 0, levelled: true, spreadCm: 0 };
    }
    let normal = fit.normal;
    if (normal.dot(camPos.sub(fit.point)) < 0) normal = normal.uniformScale(-1);
    return { point: fit.point, normal: normal, used: fit.used, tiltDeg: fit.tiltDeg, levelled: fit.levelled, spreadCm: fit.spreadCm };
  }

  private static rayPlane(origin: vec3, dir: vec3, planePoint: vec3, planeNormal: vec3): vec3 | null {
    const denom = dir.dot(planeNormal);
    if (Math.abs(denom) < 1e-4) return null;
    const t = planePoint.sub(origin).dot(planeNormal) / denom;
    if (!(t > 0) || t > MAX_SURFACE_DISTANCE_CM) return null;
    return origin.add(dir.uniformScale(t));
  }
}
