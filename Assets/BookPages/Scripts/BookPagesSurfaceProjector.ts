/**
 * BookPagesSurfaceProjector — plain TS helper (not a @component).
 *
 * Owns: projecting a screen-space crop rectangle onto the real surface under it.
 *   1. Casts one World Query ray from the camera through each crop corner (TL, TR, BR, BL).
 *   2. Fits a plane to the hits (3+ hits: plane through them; 1-2 hits: their position and
 *      normal; 0 hits, e.g. in the Lens Studio Preview: an assumed table below the eyes).
 *   3. Intersects all four corner rays with that plane, so the book quad is always flat.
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

const LOG_PREFIX = "[BookPagesSurfaceProjector] ";

interface RayHit {
  position: vec3;
  normal: vec3;
}

interface PendingRay {
  token: number;
  elapsed: number;
  resolve: (hit: RayHit | null) => void;
}

export class BookPagesSurfaceProjector {
  private camera: Camera | null;
  private session: HitTestSession | null = null;
  private pending: PendingRay | null = null;
  private nextToken = 1;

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
    const p = this.pending;
    if (!p) return;
    p.elapsed += dt;
    if (p.elapsed > HIT_TEST_TIMEOUT_S) {
      this.pending = null;
      p.resolve(null);
    }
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

      // Sequential rays: one request in flight at a time keeps results unambiguous.
      const hits: (RayHit | null)[] = [];
      for (const d of dirs) {
        hits.push(await this.castRay(camPos, camPos.add(d.uniformScale(HIT_TEST_RAY_CM))));
      }
      const found = hits.filter((h) => h !== null) as RayHit[];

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

      print(LOG_PREFIX + "corner hits " + found.length + "/4");
      return { corners: corners, normal: plane.normal, hitCount: found.length };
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

  // ---------------------------------------------------------------- internals

  private castRay(start: vec3, end: vec3): Promise<RayHit | null> {
    const session = this.session;
    if (!session) return Promise.resolve(null);
    return new Promise<RayHit | null>((resolve) => {
      const token = this.nextToken++;
      this.pending = { token: token, elapsed: 0, resolve: resolve };
      try {
        session.hitTest(start, end, (hit?: WorldQueryHitTestResult | null) => {
          if (!this.pending || this.pending.token !== token) return; // already timed out
          this.pending = null;
          resolve(hit ? { position: hit.position, normal: hit.normal } : null);
        });
      } catch (e) {
        this.pending = null;
        resolve(null);
      }
    });
  }

  /** Plane through the hits, normal oriented toward the camera. */
  private fitPlane(hits: RayHit[], camPos: vec3): { point: vec3; normal: vec3 } {
    let point: vec3;
    let normal: vec3 | null = null;

    if (hits.length === 0) {
      point = camPos.add(new vec3(0, -FALLBACK_TABLE_DROP_CM, 0));
      normal = vec3.up();
    } else {
      point = vec3.zero();
      for (const h of hits) point = point.add(h.position);
      point = point.uniformScale(1 / hits.length);

      if (hits.length >= 3) {
        const a = hits[0].position;
        const b = hits[1].position;
        const c = hits[2].position;
        // With 4 hits use the diagonals: steadier than any single triangle.
        const n =
          hits.length === 4
            ? c.sub(a).cross(hits[3].position.sub(b))
            : b.sub(a).cross(c.sub(a));
        if (n.length > 1e-3) normal = n.normalize();
      }
      if (!normal) {
        let sum = vec3.zero();
        for (const h of hits) sum = sum.add(h.normal);
        normal = sum.length > 1e-4 ? sum.normalize() : vec3.up();
      }
    }

    if (normal.dot(camPos.sub(point)) < 0) normal = normal.uniformScale(-1);
    return { point: point, normal: normal };
  }

  private static rayPlane(origin: vec3, dir: vec3, planePoint: vec3, planeNormal: vec3): vec3 | null {
    const denom = dir.dot(planeNormal);
    if (Math.abs(denom) < 1e-4) return null;
    const t = planePoint.sub(origin).dot(planeNormal) / denom;
    if (!(t > 0) || t > MAX_SURFACE_DISTANCE_CM) return null;
    return origin.add(dir.uniformScale(t));
  }
}
