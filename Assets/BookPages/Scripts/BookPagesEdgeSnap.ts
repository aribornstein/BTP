/**
 * BookPagesEdgeSnap — snaps a framed book to the real book's edges and spine.
 *
 * The two-hand crop is a screen-aligned box, so the placed book is wherever the box was: a
 * rotated book, or a box drawn loosely around it, leaves the art off the real pages. After the
 * corner rays have found the table plane, this reads one camera frame, projects the framed
 * corners into it, and looks for the page edges inside (LocalBookEdges.estimatePageEdges).
 * Then it finds the gutter (findSpine):
 *  - edges found: the book takes the edges (the spine is only logged as a check);
 *  - no edges: the box is trimmed so the spine is its middle (a loose box is mostly table on
 *    the wider side).
 * The result is mapped back onto the same table plane. Anything doubtful keeps the box.
 *
 * Owns: the camera request (made once, on the first framing: one request per scene), and the
 * pixel read. Expects update() every frame (pixels can only be read from an UpdateEvent).
 * Must not: create scene objects, or throw from a public method.
 */

import { BookPagesSurfaceQuad } from "./BookPagesSceneContracts";
import { centerOnSpine, estimatePageEdges, findSpine, imageGrid, mapQuad, Point2, Quad, validQuad } from "./LocalBookEdges";

const LOG_PREFIX = "[BookPagesEdgeSnap] ";
/** The box is grown by each of these (about its centre) for a separate edge search. */
const SEARCH_GROWTHS = [1.1, 1.2, 1.3, 1.45, 1.6];
/** Two searches agree when no corner differs by more than this share of the box's diagonal. */
const AGREE_SHARE = 0.04;
/** Give up on a frame after this long and keep the box. */
const FRAME_WAIT_S = 1.0;
/** A snapped corner further than this share of the box's diagonal from its box corner is a misread. */
const MAX_CORNER_MOVE = 0.3;
/** The snapped book's area must stay within these shares of the box's area. */
const MIN_AREA_RATIO = 0.3;
const MAX_AREA_RATIO = 1.35;
/** Device camera frames: edge finding samples a 144-wide grid, so a small image is enough. */
const DEVICE_IMAGE_SMALLER_DIMENSION = 352;

type Pending = { quad: BookPagesSurfaceQuad; resolve: (q: BookPagesSurfaceQuad) => void; waited: number };

export class BookPagesEdgeSnap {
  private camera: Camera | null;
  private isEditor: boolean;
  private camTexture: Texture | null = null;
  private cameraFailed = false;
  private frameReady = false;
  /** Lens model of the device's colour camera (device only; the editor feed matches the screen). */
  private colorCam: DeviceCamera | null = null;
  private pending: Pending | null = null;
  /**
   * Editor only: the camera feed and the preview screen share their vertical field of view but
   * not their shape, so screen x is scaled about the centre by this to land in the feed.
   */
  private editorScaleX = 1;

  constructor(camera: Camera | null, isEditor: boolean) {
    this.camera = camera;
    this.isEditor = isEditor;
  }

  /** Start the camera ahead of time (when a crop starts), so a frame is ready when it ends. */
  warmUp(): void {
    if (this.camTexture || this.cameraFailed) return;
    let cameraModule: CameraModule;
    try {
      cameraModule = require("LensStudio:CameraModule") as CameraModule;
    } catch (e) {
      this.cameraFailed = true;
      print(LOG_PREFIX + "camera module unavailable, books keep their framed box: " + e);
      return;
    }
    // Which cameras a device offers varies (one Specs refused Left_Color: "request
    // Left_Grayscale instead"), so take the first that both streams and has a lens model.
    // Grayscale is fine: edges and the gutter only need brightness.
    const ids = this.isEditor
      ? [CameraModule.CameraId.Default_Color]
      : [CameraModule.CameraId.Default_Color, CameraModule.CameraId.Right_Color,
         CameraModule.CameraId.Left_Color, CameraModule.CameraId.Left_Grayscale];
    const errors: string[] = [];
    for (const id of ids) {
      try {
        const lens = this.isEditor ? null : global.deviceInfoSystem.getTrackingCameraForId(id);
        if (!this.isEditor && !lens) throw new Error("no lens model");
        const request = CameraModule.createCameraRequest();
        request.cameraId = id;
        if (!this.isEditor) {
          try {
            request.imageSmallerDimension = DEVICE_IMAGE_SMALLER_DIMENSION;
          } catch (e) {
            // full-size frames still work, just slower to read
          }
        }
        const texture = cameraModule.requestCamera(request);
        this.colorCam = lens;
        this.camTexture = texture;
        (texture.control as CameraTextureProvider).onNewFrame.add(() => {
          this.frameReady = true;
        });
        print(LOG_PREFIX + "reading camera " + id);
        return;
      } catch (e) {
        errors.push(id + ": " + e);
      }
    }
    // Do not retry every framing: the answer will not change.
    this.cameraFailed = true;
    print(LOG_PREFIX + "no usable camera, books keep their framed box. " + errors.join(" | "));
  }

  /**
   * The framed quad snapped to the book seen in the camera, or the quad unchanged. Never
   * rejects; resolves within about a second.
   */
  refine(quad: BookPagesSurfaceQuad): Promise<BookPagesSurfaceQuad> {
    this.warmUp();
    if (!this.camTexture || !this.camera) return Promise.resolve(quad);
    if (this.pending) this.pending.resolve(this.pending.quad);
    return new Promise((resolve) => {
      this.pending = { quad: quad, resolve: resolve, waited: 0 };
    });
  }

  update(dt: number): void {
    const p = this.pending;
    if (!p) return;
    p.waited += dt;
    if (!this.frameReady) {
      if (p.waited > FRAME_WAIT_S) {
        print(LOG_PREFIX + "no camera frame yet, keeping the framed box");
        this.finish(p.quad);
      }
      return;
    }
    let out = p.quad;
    try {
      out = this.snap(p.quad);
    } catch (e) {
      print(LOG_PREFIX + "edge read failed, keeping the framed box: " + e);
    }
    this.finish(out);
  }

  private finish(q: BookPagesSurfaceQuad): void {
    const p = this.pending;
    this.pending = null;
    if (p) p.resolve(q);
  }

  // ---------------------------------------------------------------- the read

  private snap(quad: BookPagesSurfaceQuad): BookPagesSurfaceQuad {
    const camTr = this.camera.getTransform();
    const camWorld = camTr.getWorldTransform();
    const camInv = camTr.getInvertedWorldTransform();
    const [tl, tr, br, bl] = quad.corners;

    const image = new PixelReader(this.camTexture);
    const luma = (x: number, y: number) => image.luma(x, y);
    if (!this.colorCam) this.editorScaleX = this.camera.aspect / (image.width / image.height);

    // The framed box in image uv, in the edge finder's corner order (TL, TR, BL, BR).
    const boxPts = [tl, tr, bl, br].map((w) => this.toImage(w, camInv));
    if (boxPts.some((p) => !p)) return quad;
    const box = boxPts as Quad;
    // Page edges, searched for in the box grown about its centre by several amounts. One search
    // can lock onto a wrong line (print, a table edge); a real book edge is found again at other
    // growths, a coincidence is not. So a result is used only when at least two searches agree.
    // Measured on a Preview view over 72 boxes (0.95-1.8x the book, off centre by up to 15%):
    // 39 snapped right, none wrong, the rest kept their box.
    const results: Quad[] = [];
    let searched = 0;
    for (const growth of SEARCH_GROWTHS) {
      const roi = grow(box, growth);
      if (roi.some((p) => p.x < 0.01 || p.x > 0.99 || p.y < 0.01 || p.y > 0.99)) continue;
      searched++;
      const q = this.findEdges(image, roi);
      if (q && this.plausible(q, box)) results.push(q);
    }
    if (searched === 0) {
      print(LOG_PREFIX + "book too close to the edge of the camera view, keeping the framed box");
      return quad;
    }
    const diag = Math.hypot(box[3].x - box[0].x, box[3].y - box[0].y);
    let found: Quad | null = null;
    let agreeing = 1;
    for (const a of results) {
      const n = results.filter((b) => farthest(a, b) < AGREE_SHARE * diag).length;
      if (n > agreeing) {
        agreeing = n;
        found = a;
      }
    }
    if (!found && results.length > 0) print(LOG_PREFIX + "edge searches disagree (" + results.length + " of " + searched + " found something), ignoring them");

    // The gutter, inside whichever outline we trust.
    const outline = found || box;
    const spine = findSpine(luma, outline);
    let result = outline;
    let how: string;
    if (found) {
      how = "snapped to the page edges" + (spine ? ", spine at " + spineAt(spine) : ", no spine seen");
    } else if (spine) {
      result = centerOnSpine(box, spine);
      how = "no clear edges; centred on the spine at " + spineAt(spine);
    } else {
      print(LOG_PREFIX + "no edges or spine found, keeping the framed box");
      return quad;
    }

    // Back onto the table plane, in the book's corner order (TL, TR, BR, BL).
    const centre = tl.add(tr).add(br).add(bl).uniformScale(0.25);
    const order = [result[0], result[1], result[3], result[2]];
    const corners: vec3[] = [];
    for (const uv of order) {
      const p = this.toPlane(uv, camWorld, centre, quad.normal);
      if (!p) return quad;
      corners.push(p);
    }
    const moved = corners.map((c, i) => c.distance(quad.corners[i]));
    print(
      LOG_PREFIX + how + "; corners moved " + moved.map((m) => m.toFixed(1)).join("/") + " cm"
    );
    return { corners: corners, normal: quad.normal, hitCount: quad.hitCount };
  }

  /** Page edges inside `roi` (image uv), in image uv, or null. */
  private findEdges(image: PixelReader, roi: Quad): Quad | null {
    const span = (a: Point2, b: Point2) => Math.hypot((a.x - b.x) * image.width, (a.y - b.y) * image.height);
    const w = (span(roi[0], roi[1]) + span(roi[2], roi[3])) * 0.5;
    const h = (span(roi[0], roi[2]) + span(roi[1], roi[3])) * 0.5;
    if (w < 32 || h < 24) return null;
    const grid = imageGrid(w, h, (x, y) => {
      const p = mapQuad(roi, x, y);
      return image.luma(p.x, p.y);
    });
    // Unscoped: the wide search bands suit boxes that are loose or off centre.
    const rel = estimatePageEdges(grid.gray, grid.width, grid.height, false);
    return rel ? (rel.map((p) => mapQuad(roi, p.x, p.y)) as Quad) : null;
  }

  /** Close enough to the box to be the same book: corners near, area similar, convex. */
  private plausible(q: Quad, box: Quad): boolean {
    if (!validQuad(q, 0.0005)) return false;
    const diag = Math.hypot(box[3].x - box[0].x, box[3].y - box[0].y);
    for (let i = 0; i < 4; i++) {
      if (Math.hypot(q[i].x - box[i].x, q[i].y - box[i].y) > MAX_CORNER_MOVE * diag) return false;
    }
    const ratio = area(q) / Math.max(1e-6, area(box));
    return ratio >= MIN_AREA_RATIO && ratio <= MAX_AREA_RATIO;
  }

  // ---------------------------------------------------------------- camera geometry

  /** World point -> camera image uv (top-left origin), or null when it is behind the camera. */
  private toImage(world: vec3, camInv: mat4): Point2 | null {
    if (this.colorCam) {
      const uv = this.colorCam.project(camInv.multiplyPoint(world));
      return uv ? { x: uv.x, y: uv.y } : null;
    }
    // Editor: the camera feed is the preview camera's own view.
    const uv = this.camera.worldSpaceToScreenSpace(world);
    return { x: 0.5 + (uv.x - 0.5) * this.editorScaleX, y: uv.y };
  }

  /** Camera image uv -> the point on the table plane seen there. */
  private toPlane(uv: Point2, camWorld: mat4, planePoint: vec3, normal: vec3): vec3 | null {
    let near: vec3, far: vec3;
    if (this.colorCam) {
      const at = new vec2(uv.x, uv.y);
      near = camWorld.multiplyPoint(this.colorCam.unproject(at, 10));
      far = camWorld.multiplyPoint(this.colorCam.unproject(at, 100));
    } else {
      const at = new vec2(0.5 + (uv.x - 0.5) / this.editorScaleX, uv.y);
      near = this.camera.screenSpaceToWorldSpace(at, 10);
      far = this.camera.screenSpaceToWorldSpace(at, 100);
    }
    const dir = far.sub(near).normalize();
    const denom = dir.dot(normal);
    if (Math.abs(denom) < 1e-4) return null;
    const t = planePoint.sub(near).dot(normal) / denom;
    return t > 0 ? near.add(dir.uniformScale(t)) : null;
  }
}

/** One readable copy of a camera frame (adapted from the collaborator's LocalFrame). */
class PixelReader {
  readonly width: number;
  readonly height: number;
  private pixels: Uint8Array;

  constructor(texture: Texture) {
    const readable = ProceduralTextureProvider.createFromTexture(texture);
    this.width = readable.getWidth();
    this.height = readable.getHeight();
    this.pixels = new Uint8Array(this.width * this.height * 4);
    (readable.control as ProceduralTextureProvider).getPixels(0, 0, this.width, this.height, this.pixels);
  }

  /** Luma at image uv (top-left origin). Procedural texture rows run upward. */
  luma(u: number, v: number): number {
    const x = Math.max(0, Math.min(this.width - 1, Math.floor(u * this.width)));
    const y = Math.max(0, Math.min(this.height - 1, Math.floor((1 - v) * this.height)));
    const o = (y * this.width + x) * 4;
    return 0.2126 * this.pixels[o] + 0.7152 * this.pixels[o + 1] + 0.0722 * this.pixels[o + 2];
  }
}

function grow(q: Quad, s: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * s, y: cy + (p.y - cy) * s })) as Quad;
}

function area(q: Quad): number {
  const ring = [q[0], q[1], q[3], q[2]];
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = ring[i], n = ring[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) * 0.5;
}

/** The largest distance between matching corners of two quads. */
function farthest(a: Quad, b: Quad): number {
  let d = 0;
  for (let i = 0; i < 4; i++) d = Math.max(d, Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y));
  return d;
}

function spineAt(s: { top: number; bottom: number }): string {
  return (((s.top + s.bottom) / 2) * 100).toFixed(0) + "% across";
}
