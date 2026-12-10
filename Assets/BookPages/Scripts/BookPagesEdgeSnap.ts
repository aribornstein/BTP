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

import type { BookPagesSurfaceQuad } from "./BookPagesSceneContracts";
import { BookFrameSource } from "./BookFrameSource";
import { BookTrackerCore, createLocalEdgesDetector } from "./BookTrackerCore";
import { withFallbackDetector } from "./BookPoseModelTracking";
import type { TrackerModel } from "./BookPoseModelTracking";
import { DEFAULT_TRACKER_CONFIG, WORLD_ONE_EURO } from "./BookTrackerTypes";
import type { FrameSourceAdapter, GrayFrame, TrackerTelemetry } from "./BookTrackerTypes";
import { dampFollow, OneEuroVec3Filter } from "./OneEuroFilter";
import { centerOnSpine, estimatePageEdges, findSpine, imageGrid, mapQuadX, mapQuadY, validQuad } from "./LocalBookEdges";
import type { Point2, Quad } from "./LocalBookEdges";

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

/** Tuning for the continuous "anchor-and-correct" mode (surfaced as BookPagesMain @inputs). */
export type EdgeSnapTrackingOptions = {
  /** Keep correcting the placed book from the live camera after the first snap. Default true. */
  continuousTracking?: boolean;
  /** Camera frames read per second for tracking. Default 15. */
  trackingHz?: number;
  /** Anchor follow speed (1/s, exponential). Default 10. */
  followSpeed?: number;
  /** Log tracker state changes. Default false. */
  debugTelemetry?: boolean;
  /**
   * Camera frames read per second once the book has been still (in the world) for
   * REST_AFTER_S while TRACKING. Any movement, miss or other state returns to trackingHz.
   * Default 5; 0 (or >= trackingHz) keeps trackingHz always. Needs a frame source with setMaxFps.
   */
  restHz?: number;
};

/** Test / platform seams. All optional. */
export type EdgeSnapTrackingDeps = {
  frameSource?: TrackingFrameSource;
  tracker?: BookTrackerCore;
};

type TrackingFrameSource = FrameSourceAdapter & {
  setCameraTexture?(t: unknown): void;
  notifyNewFrame?(): void;
  setMaxFps?(fps: number): void;
};

/** A camera pose: where a frame was seen from. `current` = the camera's pose right now. */
type CamPose = { world: mat4; inv: mat4; current: boolean };

/** The tracker's own smoother is bypassed: EdgeSnap filters in world space instead. */
const PASS_THROUGH = {
  filter: (q: Quad): Quad => [{ x: q[0].x, y: q[0].y }, { x: q[1].x, y: q[1].y }, { x: q[2].x, y: q[2].y }, { x: q[3].x, y: q[3].y }],
  reset: (): void => {},
};

export const DEFAULT_TRACKING_HZ = 15;
export const DEFAULT_FOLLOW_SPEED = 25;
export const DEFAULT_REST_HZ = 5;
/** The anchor glide ends (anchor = target) once no corner trails the target by this much (cm). */
export const FOLLOW_SNAP_CM = 0.02;
/** Seconds of stillness (TRACKING, every frame accepted, book within the rest tolerance) before restHz. */
export const REST_AFTER_S = 1.0;
/**
 * "Still" = no corner of the world-filtered target further than max(REST_MOVE_CM,
 * REST_MOVE_SHARE * diagonal) from where it settled. Filtered, because single detections hop
 * by a few cm (edge bins, spine trim) on a book that is not moving.
 */
const REST_MOVE_CM = 1.0;
const REST_MOVE_SHARE = 0.02;
/** Lost this long (s): tell the game (onTrackingLost), so it can ask for the book again. */
export const LOST_NOTICE_S = 1.0;
/** Lost this long (s): keep searching, but at SEARCH_HZ (never give up; full rate on re-find). */
export const SEARCH_AFTER_S = 3.0;
export const SEARCH_HZ = 4;
/**
 * A candidate's page width and height, un-projected onto the table in cm, must each stay within
 * this factor of the placed book's (as lenient as the old image-area gate: the placed size can come
 * from a loose crop when no clear edges were found). Real size does not change as the book moves nearer, further
 * or turns (image size does), and a different object of another size is refused.
 */
export const SIZE_TOLERANCE = 1.6;
/** A one-line tracker summary goes to the log this often (s) while tracking. */
const TELEMETRY_EVERY_S = 2;
/** Until the first accepted detection the placed size may be a loose crop: this much leeway. */
const SIZE_TOLERANCE_ACQUIRE = 2.2;
/**
 * Stillness lock: once the target has stayed within STILL_CM of where it settled for STILL_AFTER_S,
 * it is held exactly there (detection noise on a resting book does not move it) until a
 * detection lands more than STILL_CM (or STILL_SHARE of the diagonal) away.
 */
const STILL_CM = 1.0;
const STILL_SHARE = 0.02;
const STILL_AFTER_S = 0.6;
const STILL_CREEP = 0.1;
/**
 * Depth probe (lifting): a World Query ray through the book's centre this often (s). Two probes
 * in a row that agree (within DEPTH_AGREE_CM) and put the book more than DEPTH_MOVE_CM nearer or
 * further than its surface move the surface there.
 */
const DEPTH_PROBE_S = 0.3;
const DEPTH_MOVE_CM = 2.5;
const DEPTH_AGREE_CM = 2.0;
const DEPTH_RAY_CM = 300;
/**
 * Velocity lead: the glide toward the target trails a moving book by about its speed / followSpeed,
 * so a moving target is aimed that far ahead (book centre velocity, smoothed). None below
 * LEAD_MIN_CM_S (a resting book stays exactly put), full from twice that, capped at LEAD_MAX_CM.
 */
const LEAD_MIN_CM_S = 4;
const LEAD_MAX_CM = 3;
const LEAD_SMOOTH_S = 0.08;

export type BookTrackerHudTelemetry = {
  tracking: boolean;
  tracker: TrackerTelemetry | null;
  frameSource: string;
  /** Largest distance (cm) between the anchor and where the tracker wants it. */
  anchorLagCm: number;
  corrections: number;
};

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

  // ---- continuous tracking state ----
  private opts: Required<EdgeSnapTrackingOptions>;
  private deps: EdgeSnapTrackingDeps;
  private frameSource: TrackingFrameSource | null = null;
  private tracker: BookTrackerCore | null = null;
  private clock = 0;
  private tracking = false;
  private seed: BookPagesSurfaceQuad | null = null;
  private seedWaited = 0;
  private anchor: BookPagesSurfaceQuad | null = null;
  /** Where the tracker says the corners are (world); the anchor glides to it. */
  private target: vec3[] | null = null;
  private hud: BookTrackerHudTelemetry = { tracking: false, tracker: null, frameSource: "idle", anchorLagCm: 0, corrections: 0 };
  private lastState = "";
  /** World one-euro per corner (TL, TR, BR, BL); fed raw un-projected corners. */
  private worldFilters: OneEuroVec3Filter[] = [0, 1, 2, 3].map(() => new OneEuroVec3Filter(WORLD_ONE_EURO));
  /** Last accepted tracker quad, un-projected with the pose of ITS frame (TL, TR, BR, BL). */
  private lastRawWorld: vec3[] | null = null;
  private lastFrameSec = -1;
  /** Camera pose stamped when the camera texture delivered its latest frame (null = none yet). */
  private stampedPose: CamPose | null = null;
  /** Adaptive rate: the (filtered) world pose the book settled at, since when, and whether we rest. */
  private restPose: vec3[] | null = null;
  private restSinceSec = 0;
  private resting = false;
  private rate: "full" | "rest" | "search" = "full";
  private gridBuf = new Float32Array(144 * 144);
  /** follow(): the next corners (x, y, z per corner) before any vec3 is made. */
  private followBuf = new Float64Array(12);
  private scaled = new Float32Array(0);
  private scaledFrame: GrayFrame = { gray: this.scaled, width: 0, height: 0, timestampSec: 0, source: "texture" };
  /** Optional SnapML detector tried before the classic edge detector (null: edges only). */
  private model: TrackerModel | null = null;
  /** Called whenever the anchor moved (world quad, TL, TR, BR, BL). */
  onAnchorUpdated: ((q: BookPagesSurfaceQuad) => void) | null = null;
  /** The book has been out of sight for LOST_NOTICE_S (tracking keeps searching). */
  onTrackingLost: (() => void) | null = null;
  /** The book was found again after onTrackingLost. */
  onTrackingFound: (() => void) | null = null;
  /**
   * True while the player's hand is working on the book (a grab or a page turn): the hand covers
   * the book in the camera, so corrections are held (the book stays put) until it lets go.
   */
  holdPose: (() => boolean) | null = null;
  /** World Query hit along start->end (world), or null. Set by BookPagesMain (surface projector). */
  depthProbe: ((start: vec3, end: vec3) => Promise<vec3 | null>) | null = null;
  /** A point on the book's current surface plane (moves when the book is lifted). */
  private planePoint: vec3 | null = null;
  /** The reference size has been re-taken from a real detection (not the placed crop). */
  private sizeAdopted = false;
  private stillRef: vec3[] | null = null;
  private stillSince = -1;
  private still = false;
  private probeAt = 0;
  private probeBusy = false;
  private probeLast: number | null = null;
  private probeGen = 0;
  private camFrames = 0;
  /** The target before the stillness lock (rest-rate detection watches the book itself). */
  private liveTarget: vec3[] | null = null;
  private holding = false;
  /** Telemetry for the device log (TELEMETRY_EVERY_S). */
  private detStats = { primary: 0, fallback: 0 };
  private telem = { frames: 0, applied: 0, reasons: {} as Record<string, number>, nextAt: -1 };
  /** Placed page size (cm): the real-size check for candidates. */
  private refWidthCm = 0;
  private refHeightCm = 0;
  /** Pose of the frame being stepped (for the real-size check). */
  private stepPose: CamPose | null = null;
  /** Frame time the current loss began (-1: not lost), and whether it was announced. */
  private lostSinceSec = -1;
  private lostAnnounced = false;
  private searching = false;
  /** Smoothed world velocity (cm/s) of the filtered book centre, and that centre last frame. */
  private leadVel = vec3.zero();
  private leadPrev: vec3 | null = null;

  constructor(camera: Camera | null, isEditor: boolean, options?: EdgeSnapTrackingOptions, deps?: EdgeSnapTrackingDeps) {
    this.camera = camera;
    this.isEditor = isEditor;
    const o = options || {};
    this.opts = {
      continuousTracking: o.continuousTracking !== false,
      trackingHz: o.trackingHz && o.trackingHz > 0 ? o.trackingHz : DEFAULT_TRACKING_HZ,
      followSpeed: o.followSpeed && o.followSpeed > 0 ? o.followSpeed : DEFAULT_FOLLOW_SPEED,
      debugTelemetry: !!o.debugTelemetry,
      restHz: o.restHz !== undefined && o.restHz >= 0 ? o.restHz : DEFAULT_REST_HZ,
    };
    this.deps = deps || {};
  }

  /** Read-only snapshot for a HUD / debug overlay. */
  getTrackerTelemetry(): BookTrackerHudTelemetry {
    return this.hud;
  }

  /** The tracked world anchor quad (null before tracking has begun). */
  getAnchorQuad(): BookPagesSurfaceQuad | null {
    return this.anchor;
  }

  get isTracking(): boolean {
    return this.tracking;
  }

  /**
   * Use a model-backed detector as the tracker's primary detector; the classic LocalBookEdges
   * detector stays the fallback whenever the model has no result. Null removes it.
   */
  setTrackerModel(model: TrackerModel | null): void {
    this.model = model || null;
    if (!this.model) return;
    try {
      if (this.camTexture) this.model.attachCamera(this.camTexture);
      this.model.setActive(this.tracking);
    } catch (e) {
      print(LOG_PREFIX + "tracker model refused, classic tracker only: " + e);
      this.model = null;
    }
  }

  /**
   * Begin continuous tracking from a placed (snapped or framed) quad. No-op returning false
   * when continuousTracking is off (legacy one-shot behaviour) or the camera is unusable.
   */
  beginTracking(quad: BookPagesSurfaceQuad): boolean {
    if (!this.opts.continuousTracking || !quad || !this.camera) return false;
    try {
      this.warmUp();
      if (!this.deps.frameSource && !this.camTexture) return false;
      if (!this.frameSource) {
        this.frameSource = this.deps.frameSource || new BookFrameSource({ maxFps: this.opts.trackingHz, cameraTexture: this.camTexture, lumaScale: 255, log: (m) => print(m) });
      }
      if (this.camTexture && this.frameSource.setCameraTexture) this.frameSource.setCameraTexture(this.camTexture);
      if (!this.tracker) {
        // Detections are smoothed in world space (worldFilters), not in image uv: the tracker
        // hands back each accepted quad unfiltered.
        this.tracker = this.deps.tracker || new BookTrackerCore({
          smoother: PASS_THROUGH,
          autoLock: false,
          // The model (when set) first, the classic edge detector whenever it has nothing.
          // A weak model result also falls back, rather than blocking the edge detector.
          detector: withFallbackDetector(() => (this.model ? this.model.detector : null), createLocalEdgesDetector(),
            DEFAULT_TRACKER_CONFIG.minConfidence, this.detStats),
          // Never give up: a lost book is searched for (slowly, after SEARCH_AFTER_S) until re-found.
          // At the device's few frames a second, 0.6 s of misses is only two or three frames.
          config: { lostTimeoutSec: Infinity, occlusionHoldSec: 1.5 },
          looseLock: true,
          orientedRoi: true,
          alignCorners: true,
          lostSearch: true,
          // Image size changes as the book moves nearer or turns; check its real size instead.
          refShapeGates: false,
          validate: (q) => this.plausibleSize(q),
        });
      }
      this.tracker.reset();
      this.stampedPose = null;
      this.setResting(false);
      this.frameSource.start();
      this.seed = quad;
      this.seedWaited = 0;
      this.anchor = cloneQuad(quad);
      this.target = quad.corners.map((c) => c);
      this.resetWorldFilters(quad.corners);
      this.lastRawWorld = null;
      this.lastFrameSec = -1;
      this.restPose = null;
      const c = quad.corners; // TL, TR, BR, BL
      this.refWidthCm = (c[0].distance(c[1]) + c[3].distance(c[2])) * 0.5;
      this.refHeightCm = (c[0].distance(c[3]) + c[1].distance(c[2])) * 0.5;
      this.lostSinceSec = -1;
      this.lostAnnounced = false;
      this.searching = false;
      this.leadPrev = null;
      this.leadVel = vec3.zero();
      this.holding = false;
      this.telem = { frames: 0, applied: 0, reasons: {}, nextAt: -1 };
      this.planePoint = c[0].add(c[1]).add(c[2]).add(c[3]).uniformScale(0.25);
      this.sizeAdopted = false;
      this.stillRef = null;
      this.stillSince = -1;
      this.still = false;
      this.liveTarget = null;
      this.probeAt = 0;
      this.probeBusy = false;
      this.probeLast = null;
      this.probeGen++;
      this.camFrames = 0;
      this.tracking = true;
      this.lastState = "";
      this.hud = { tracking: true, tracker: null, frameSource: this.frameSource.getMode(), anchorLagCm: 0, corrections: 0 };
      this.setModelActive(true);
      return true;
    } catch (e) {
      print(LOG_PREFIX + "tracking could not start, keeping one-shot placement: " + e);
      this.stopTracking();
      return false;
    }
  }

  stopTracking(): void {
    this.tracking = false;
    this.seed = null;
    this.target = null;
    this.lastRawWorld = null;
    this.stampedPose = null;
    this.restPose = null;
    this.stepPose = null;
    this.lostSinceSec = -1;
    this.lostAnnounced = false;
    this.searching = false;
    this.setResting(false);
    try {
      if (this.frameSource) this.frameSource.stop();
    } catch (e) {
      // ignore
    }
    this.hud.tracking = false;
    this.setModelActive(false);
  }

  private setModelActive(active: boolean): void {
    if (!this.model) return;
    try {
      this.model.setActive(active);
    } catch (e) {
      print(LOG_PREFIX + "tracker model error, classic tracker only: " + e);
      this.model = null;
    }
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
        if (!this.isEditor) logCameraStreams(cameraModule);
        this.colorCam = lens;
        this.camTexture = texture;
        if (this.model) {
          try {
            this.model.attachCamera(texture);
          } catch (e) {
            print(LOG_PREFIX + "tracker model refused the camera, classic tracker only: " + e);
            this.model = null;
          }
        }
        (texture.control as CameraTextureProvider).onNewFrame.add(() => {
          this.frameReady = true;
          // The camera stream cannot be released (no API, one request per scene), so at least
          // do nothing per frame unless continuous tracking is reading frames.
          if (!this.tracking) return;
          this.camFrames++;
          this.stampPose();
          if (this.frameSource && this.frameSource.notifyNewFrame) this.frameSource.notifyNewFrame();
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
    if (this.tracking) {
      try {
        this.updateTracking(dt);
      } catch (e) {
        print(LOG_PREFIX + "tracking error, holding the anchor: " + e);
      }
    }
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

  // ---------------------------------------------------------------- continuous tracking

  private updateTracking(dt: number): void {
    this.clock += dt;
    const hold = !this.seed && !!this.holdPose && this.holdPose();
    if (hold !== this.holding) {
      this.holding = hold;
      print(LOG_PREFIX + (hold ? "hand on the book: holding the pose" : "hand off the book: tracking again"));
      // No velocity across the hold; no loss counted while the hand covered the book.
      this.leadPrev = null;
      this.leadVel = vec3.zero();
      this.lostSinceSec = -1;
    }
    if (hold) return; // follow() keeps gliding to the last target; no frames read
    this.probeDepth(dt);
    const raw = this.frameSource ? this.frameSource.pollFrame(this.clock) : null;
    const frame = raw ? this.toTrackerFrame(raw) : null;
    if (frame && this.tracker) {
      // The pose the frame was seen from: stamped when the camera delivered it, else now.
      const pose = this.stampedPose || this.currentPose();
      if (this.seed) {
        this.lockFrom(frame, pose);
      } else {
        const prevState = this.lastState;
        this.stepPose = pose;
        const res = this.tracker.step(frame, this.lastSeenHere(pose));
        this.stepPose = null;
        this.hud.tracker = res.telemetry;
        this.hud.frameSource = frame.source;
        if (this.opts.debugTelemetry && res.state !== this.lastState) print(LOG_PREFIX + "tracker " + this.lastState + " -> " + res.state);
        this.lastState = res.state;
        const relocked = prevState === "LOST" || prevState === "RECOVERING";
        const applied = res.shouldApplyCorrection && res.quad ? this.retarget(res.quad, frame, pose, relocked) : false;
        this.noteTelemetry(res.state, applied, frame.timestampSec, frame.source);
        this.noteLoss(res.state, frame.timestampSec);
        this.updateRate(res.state === "TRACKING" && applied, frame);
        if (res.state === "IDLE") {
          // gave up: keep the anchor where it is, stop reading frames
          this.stopTracking();
          return;
        }
      }
    } else if (this.seed) {
      this.seedWaited += dt;
      if (this.seedWaited > FRAME_WAIT_S * 3) {
        print(LOG_PREFIX + "no frame to start tracking, keeping the placed book");
        this.stopTracking();
        return;
      }
    }
    this.follow(dt);
  }

  /**
   * LocalBookEdges and the tracker's confidence are tuned for luma 0..255 (as PixelReader.luma
   * gives). Frames already in 0..255 (our BookFrameSource, lumaScale 255) pass through; 0..1
   * frames are scaled into one reused buffer.
   */
  private toTrackerFrame(f: GrayFrame): GrayFrame {
    if (f.lumaMax === 255) return f;
    if (this.scaled.length !== f.gray.length) this.scaled = new Float32Array(f.gray.length);
    const out = this.scaled;
    const g = f.gray;
    for (let i = 0; i < g.length; i++) out[i] = g[i] * 255;
    this.scaledFrame.gray = out;
    this.scaledFrame.width = f.width;
    this.scaledFrame.height = f.height;
    this.scaledFrame.timestampSec = f.timestampSec;
    this.scaledFrame.source = f.source;
    return this.scaledFrame;
  }

  private lockFrom(frame: GrayFrame, pose: CamPose): void {
    const q = this.seed as BookPagesSurfaceQuad;
    this.seed = null;
    this.syncScale(frame);
    const [tl, tr, br, bl] = q.corners;
    const pts = [tl, tr, bl, br].map((w) => this.toImageAt(w, pose));
    if (pts.some((p) => !p)) {
      this.stopTracking();
      return;
    }
    const res = this.tracker.lockInitial(frame, pts as Quad);
    // The tracker's last measurement is exactly the placed quad as seen in this frame.
    this.lastRawWorld = q.corners.map((c) => c);
    this.lastFrameSec = frame.timestampSec;
    this.hud.tracker = res.telemetry;
    this.hud.frameSource = frame.source;
    this.lastState = res.state;
    if (res.state === "IDLE") {
      print(LOG_PREFIX + "initial lock refused, keeping the placed book");
      this.stopTracking();
    }
  }

  private syncScale(frame: GrayFrame): void {
    if (!this.colorCam && this.camera) this.editorScaleX = this.camera.aspect / (frame.width / frame.height);
  }

  /**
   * Tracker quad (image uv, TL TR BL BR) -> world corners (TL TR BR BL) on the anchor's plane,
   * un-projected with the pose the frame was SEEN from, then smoothed in world space: a still
   * book stays still while the head moves (no filter lag or frame latency against head motion).
   * `relocked`: the tracker re-found the book after losing it; the filter restarts there (the
   * anchor still glides). Returns false (target kept) when a corner misses the plane.
   */
  private retarget(q: Quad, frame: GrayFrame, pose: CamPose, relocked: boolean): boolean {
    if (!this.anchor) return false;
    this.syncScale(frame);
    const centre = this.surfacePoint();
    const raw: vec3[] = [];
    for (const uv of [q[0], q[1], q[3], q[2]]) {
      const p = this.toPlaneAt(uv, pose, centre, this.anchor.normal);
      if (!p) return false; // keep the previous target
      raw.push(p);
    }
    const dtFrame = this.lastFrameSec >= 0 ? frame.timestampSec - this.lastFrameSec : 1 / this.opts.trackingHz;
    this.lastFrameSec = frame.timestampSec;
    this.lastRawWorld = raw;
    if (!this.sizeAdopted) {
      // The first real detection: its size is the book's, the placed crop's was a guess.
      this.refWidthCm = (raw[0].distance(raw[1]) + raw[3].distance(raw[2])) * 0.5;
      this.refHeightCm = (raw[0].distance(raw[3]) + raw[1].distance(raw[2])) * 0.5;
      this.sizeAdopted = true;
      print(LOG_PREFIX + "book size taken from the camera: " + this.refWidthCm.toFixed(1) + " x " + this.refHeightCm.toFixed(1) + " cm");
    }
    // A relock glides (the world filter follows a large jump quickly) rather than snapping.
    const out: vec3[] = [];
    for (let i = 0; i < 4; i++) {
      const f = this.worldFilters[i].filter(raw[i], dtFrame);
      out.push(new vec3(f.x, f.y, f.z));
    }
    const lead = this.leadFor(out, dtFrame, relocked);
    const next = lead ? out.map((c) => c.add(lead)) : out;
    this.liveTarget = next;
    this.target = this.stillFilter(next, frame.timestampSec);
    this.hud.corrections++;
    return true;
  }

  /** The book's current surface: the probed plane point, else the anchor's centre. */
  private surfacePoint(): vec3 {
    if (this.planePoint) return this.planePoint;
    const a = (this.anchor as BookPagesSurfaceQuad).corners;
    return a[0].add(a[1]).add(a[2]).add(a[3]).uniformScale(0.25);
  }

  /** Stillness lock (STILL_*): holds a settled target exactly until the book really moves. */
  private stillFilter(next: vec3[], t: number): vec3[] {
    const ref = this.stillRef;
    const diag = next[0].distance(next[2]);
    const tol = Math.max(STILL_CM, STILL_SHARE * diag);
    let off = Infinity;
    if (ref) {
      off = 0;
      for (let i = 0; i < 4; i++) off = Math.max(off, next[i].distance(ref[i]));
    }
    if (off > tol) {
      // Moving (or first frame): follow, and settle again from here.
      this.stillRef = next;
      this.stillSince = t;
      this.still = false;
      return next;
    }
    if (!this.still && t - this.stillSince >= STILL_AFTER_S) this.still = true;
    if (!this.still) return next;
    // Held: creep toward the mean of the readings (a tenth a frame), so the held pose is not
    // whichever single reading came first, without passing frame-to-frame noise through.
    const held = (ref as vec3[]).map((r, i) => r.add(next[i].sub(r).uniformScale(STILL_CREEP)));
    this.stillRef = held;
    return held;
  }

  /**
   * Lifting: a World Query ray through the book's centre (DEPTH_PROBE_S). Two agreeing probes
   * that find the book off its current surface move the surface (and the target, along the same
   * sight lines, so it stays where it is seen) to that depth.
   */
  private probeDepth(dt: number): void {
    if (!this.depthProbe || !this.camera || !this.target || this.probeBusy) return;
    this.probeAt -= dt;
    if (this.probeAt > 0) return;
    this.probeAt = DEPTH_PROBE_S;
    const tgt = this.target;
    const camPos = this.camera.getTransform().getWorldPosition();
    const centre = tgt[0].add(tgt[1]).add(tgt[2]).add(tgt[3]).uniformScale(0.25);
    const toC = centre.sub(camPos);
    const dPlane = toC.length;
    if (!(dPlane > 1)) return;
    const dir = toC.uniformScale(1 / dPlane);
    const gen = this.probeGen;
    this.probeBusy = true;
    this.depthProbe(camPos, camPos.add(dir.uniformScale(DEPTH_RAY_CM))).then((hit) => {
      this.probeBusy = false;
      if (gen !== this.probeGen || !this.tracking || !hit || !this.target) return;
      const dHit = hit.sub(camPos).length;
      const prev = this.probeLast;
      this.probeLast = dHit;
      if (Math.abs(dHit - dPlane) < DEPTH_MOVE_CM) return;
      if (prev === null || Math.abs(prev - dHit) > DEPTH_AGREE_CM) return; // wait for a second reading
      const k = dHit / dPlane;
      if (!(k > 0.3 && k < 1.6)) return;
      const scale = (p: vec3) => camPos.add(p.sub(camPos).uniformScale(k));
      this.planePoint = camPos.add(dir.uniformScale(dHit));
      this.target = this.target.map(scale);
      this.liveTarget = this.target;
      if (this.lastRawWorld) this.lastRawWorld = this.lastRawWorld.map(scale);
      this.resetWorldFilters(this.target);
      this.stillRef = null;
      this.still = false;
      this.leadPrev = null;
      print(LOG_PREFIX + "book " + (k < 1 ? "lifted " : "lowered ") + Math.abs(dPlane - dHit).toFixed(1) + " cm (depth)");
    }, () => {
      this.probeBusy = false;
    });
  }

  /** World offset to aim a moving book's target ahead by (see LEAD_*), or null. */
  private leadFor(corners: vec3[], dt: number, relocked: boolean): vec3 | null {
    const c = corners[0].add(corners[1]).add(corners[2]).add(corners[3]).uniformScale(0.25);
    const prev = this.leadPrev;
    this.leadPrev = c;
    if (!prev || relocked || !(dt > 0)) {
      this.leadVel = vec3.zero();
      return null;
    }
    const a = 1 - Math.exp(-dt / LEAD_SMOOTH_S);
    this.leadVel = this.leadVel.add(c.sub(prev).uniformScale(1 / dt).sub(this.leadVel).uniformScale(a));
    const speed = this.leadVel.length;
    if (speed <= LEAD_MIN_CM_S) return null;
    const ramp = Math.min(1, (speed - LEAD_MIN_CM_S) / LEAD_MIN_CM_S);
    const len = Math.min(LEAD_MAX_CM, (speed / this.opts.followSpeed) * ramp);
    return this.leadVel.uniformScale(len / speed);
  }

  private resetWorldFilters(corners: vec3[]): void {
    for (let i = 0; i < 4; i++) this.worldFilters[i].reset(corners[i]);
  }

  /** Where the last accepted quad appears in a frame seen from `pose` (TL TR BL BR), or null. */
  private lastSeenHere(pose: CamPose): Quad | null {
    const w = this.lastRawWorld;
    if (!w) return null;
    const out: Point2[] = [];
    for (const c of [w[0], w[1], w[3], w[2]]) {
      const p = this.toImageAt(c, pose);
      if (!p) return null;
      out.push(p);
    }
    return out as Quad;
  }

  /**
   * Adaptive rate: full trackingHz while acquiring, moving or missing; restHz once the book has
   * stayed within a small world distance of where it settled for REST_AFTER_S (head motion does
   * not count: the corners are in world space). One moved or missed frame returns to full rate.
   */
  private updateRate(trackedFrame: boolean, frame: GrayFrame): void {
    if (this.searching) {
      this.restPose = null;
      this.setRate("search");
      return;
    }
    const raw = this.liveTarget || this.target;
    if (!trackedFrame || !raw) {
      this.restPose = null;
      this.setResting(false);
      return;
    }
    const diag = (raw[0].distance(raw[2]) + raw[1].distance(raw[3])) * 0.5;
    const tol = Math.max(REST_MOVE_CM, REST_MOVE_SHARE * diag);
    let moved = Infinity;
    if (this.restPose) {
      moved = 0;
      for (let i = 0; i < 4; i++) moved = Math.max(moved, raw[i].distance(this.restPose[i]));
    }
    if (moved > tol) {
      this.restPose = raw;
      this.restSinceSec = frame.timestampSec;
      this.setResting(false);
      return;
    }
    if (frame.timestampSec - this.restSinceSec >= REST_AFTER_S) this.setResting(true);
  }

  private setResting(on: boolean): void {
    this.setRate(on ? "rest" : "full");
  }

  /** Frame-read rate: full trackingHz, restHz (book still), or SEARCH_HZ (book long lost). */
  private setRate(mode: "full" | "rest" | "search"): void {
    const hz = this.opts.trackingHz;
    let m = mode;
    if (m === "rest" && !(this.opts.restHz > 0 && this.opts.restHz < hz)) m = "full";
    if (m === "search" && !(SEARCH_HZ < hz)) m = "full";
    if (m === this.rate) return;
    this.rate = m;
    this.resting = m === "rest";
    const fs = this.frameSource;
    if (fs && typeof fs.setMaxFps === "function") fs.setMaxFps(m === "rest" ? this.opts.restHz : m === "search" ? SEARCH_HZ : hz);
  }

  /** True while the book is out of sight and searched for at the slow SEARCH_HZ. */
  get isSearching(): boolean {
    return this.rate === "search";
  }

  /** Counts each tracked frame; every TELEMETRY_EVERY_S prints one summary line and starts over. */
  private noteTelemetry(state: string, applied: boolean, t: number, source: string): void {
    const m = this.telem;
    m.frames++;
    if (applied) m.applied++;
    const why = state + ":" + (this.tracker ? this.tracker.getLastRejectReason() : "?");
    m.reasons[why] = (m.reasons[why] || 0) + 1;
    if (m.nextAt < 0) m.nextAt = t + TELEMETRY_EVERY_S;
    if (t < m.nextAt) return;
    const tel = this.tracker ? this.tracker.getTelemetry() : null;
    const span = TELEMETRY_EVERY_S;
    print(LOG_PREFIX + "telemetry " + (m.frames / span).toFixed(1) + " fps (" + source + "), camera " +
      (this.camFrames / span).toFixed(1) + " fps, " + (this.still ? "still" : "moving") + ", applied " + m.applied +
      ", " + JSON.stringify(m.reasons) + ", conf " + (tel ? tel.confidence.toFixed(2) : "-") +
      ", model " + this.detStats.primary + " / edges " + this.detStats.fallback +
      (this.model ? "" : " (no model)") + ", lag " + this.hud.anchorLagCm.toFixed(1) + " cm, rate " + this.rate);
    this.camFrames = 0;
    m.frames = 0;
    m.applied = 0;
    m.reasons = {};
    m.nextAt = t + TELEMETRY_EVERY_S;
    this.detStats.primary = 0;
    this.detStats.fallback = 0;
  }

  /** Loss bookkeeping after each step: announce a lasting loss once, the re-find once. */
  private noteLoss(state: string, t: number): void {
    if (state === "LOST" || state === "RECOVERING") {
      if (this.lostSinceSec < 0) this.lostSinceSec = t;
      const lostFor = t - this.lostSinceSec;
      this.searching = lostFor >= SEARCH_AFTER_S;
      if (!this.lostAnnounced && lostFor >= LOST_NOTICE_S) {
        this.lostAnnounced = true;
        print(LOG_PREFIX + "book out of sight, searching (last refusal: " +
          (this.tracker ? this.tracker.getLastRejectReason() : "?") + ")");
        if (this.onTrackingLost) this.onTrackingLost();
      }
      return;
    }
    this.lostSinceSec = -1;
    this.searching = false;
    if (this.lostAnnounced && state === "TRACKING") {
      this.lostAnnounced = false;
      print(LOG_PREFIX + "book found again");
      if (this.onTrackingFound) this.onTrackingFound();
    }
  }

  /**
   * Real-size check for a candidate (image uv, TL TR BL BR) seen from the frame being stepped:
   * its corners on the anchor's plane must span the placed page's width and height within
   * SIZE_TOLERANCE. Passes when there is nothing to compare against.
   */
  private plausibleSize(q: Quad): boolean {
    const pose = this.stepPose, a = this.anchor;
    if (!pose || !a || !(this.refWidthCm > 0) || !(this.refHeightCm > 0)) return true;
    const centre = this.surfacePoint();
    const w: vec3[] = [];
    for (const uv of q) {
      const p = this.toPlaneAt(uv, pose, centre, a.normal);
      if (!p) return false;
      w.push(p);
    }
    const width = (w[0].distance(w[1]) + w[2].distance(w[3])) * 0.5;
    const height = (w[0].distance(w[2]) + w[1].distance(w[3])) * 0.5;
    const rw = width / this.refWidthCm, rh = height / this.refHeightCm;
    const tol = this.sizeAdopted ? SIZE_TOLERANCE : SIZE_TOLERANCE_ACQUIRE;
    return rw <= tol && rw >= 1 / tol && rh <= tol && rh >= 1 / tol;
  }

  /** True while tracking reads frames at the reduced rest rate. */
  get isResting(): boolean {
    return this.resting;
  }

  private currentPose(): CamPose {
    const tr = this.camera.getTransform();
    return { world: tr.getWorldTransform(), inv: tr.getInvertedWorldTransform(), current: true };
  }

  /** Stamp the camera pose for the frame the camera texture just delivered. */
  private stampPose(): void {
    try {
      const p = this.currentPose();
      p.current = false;
      this.stampedPose = p;
    } catch (e) {
      this.stampedPose = null;
    }
  }

  /**
   * Glide the anchor to the target: frame-rate independent, never a jump. Scalar maths into a
   * reused buffer, so a frame where nothing moves allocates nothing and fires no callback. Once
   * every corner is within FOLLOW_SNAP_CM of the target the anchor takes the target exactly, so
   * the exponential glide ends instead of nudging (and calling onAnchorUpdated) every frame.
   */
  private follow(dt: number): void {
    if (!this.anchor || !this.target) return;
    const cur = this.anchor.corners;
    const tgt = this.target;
    const k = this.opts.followSpeed;
    const n = this.followBuf;
    let moved = 0;
    let lag = 0;
    for (let i = 0; i < 4; i++) {
      const t = tgt[i];
      const c = cur[i];
      const nx = dampFollow(c.x, t.x, k, dt), ny = dampFollow(c.y, t.y, k, dt), nz = dampFollow(c.z, t.z, k, dt);
      n[3 * i] = nx; n[3 * i + 1] = ny; n[3 * i + 2] = nz;
      moved = Math.max(moved, Math.hypot(nx - c.x, ny - c.y, nz - c.z));
      lag = Math.max(lag, Math.hypot(nx - t.x, ny - t.y, nz - t.z));
    }
    if (moved <= 1e-6) {
      this.hud.anchorLagCm = lag;
      return;
    }
    let next: vec3[];
    if (lag < FOLLOW_SNAP_CM) {
      next = [tgt[0], tgt[1], tgt[2], tgt[3]];
      lag = 0;
    } else {
      next = [0, 1, 2, 3].map((i) => new vec3(n[3 * i], n[3 * i + 1], n[3 * i + 2]));
    }
    this.hud.anchorLagCm = lag;
    this.anchor = { corners: next, normal: this.anchor.normal, hitCount: this.anchor.hitCount };
    if (this.onAnchorUpdated) this.onAnchorUpdated(this.anchor);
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
    // The same samples as mapQuad + luma, without an object per sample, into one reused grid.
    const grid = imageGrid(w, h, (x, y) => image.luma(mapQuadX(roi, x, y), mapQuadY(roi, x, y)), this.gridBuf);
    // Unscoped: the wide search bands suit boxes that are loose or off centre.
    const rel = estimatePageEdges(grid.gray, grid.width, grid.height, false);
    return rel ? (rel.map((p) => ({ x: mapQuadX(roi, p.x, p.y), y: mapQuadY(roi, p.x, p.y) })) as Quad) : null;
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

  /** World point -> image uv of a frame seen from `pose`, or null when behind the camera. */
  private toImageAt(world: vec3, pose: CamPose): Point2 | null {
    if (pose.current || this.colorCam) return this.toImage(world, pose.inv);
    // Editor: the screen mapping uses the camera's current pose; move the point so it sits
    // relative to the current pose where it sat relative to `pose`.
    const now = this.camera.getTransform().getWorldTransform();
    return this.toImage(now.multiplyPoint(pose.inv.multiplyPoint(world)), pose.inv);
  }

  /** Image uv of a frame seen from `pose` -> the point on the table plane seen there. */
  private toPlaneAt(uv: Point2, pose: CamPose, planePoint: vec3, normal: vec3): vec3 | null {
    if (pose.current || this.colorCam) return this.toPlane(uv, pose.world, planePoint, normal);
    const nowInv = this.camera.getTransform().getInvertedWorldTransform();
    const at = new vec2(0.5 + (uv.x - 0.5) / this.editorScaleX, uv.y);
    const near = pose.world.multiplyPoint(nowInv.multiplyPoint(this.camera.screenSpaceToWorldSpace(at, 10)));
    const far = pose.world.multiplyPoint(nowInv.multiplyPoint(this.camera.screenSpaceToWorldSpace(at, 100)));
    return rayPlane(near, far, planePoint, normal);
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
    return rayPlane(near, far, planePoint, normal);
  }
}

function rayPlane(near: vec3, far: vec3, planePoint: vec3, normal: vec3): vec3 | null {
  const dir = far.sub(near).normalize();
  const denom = dir.dot(normal);
  if (Math.abs(denom) < 1e-4) return null;
  const t = planePoint.sub(near).dot(normal) / denom;
  return t > 0 ? near.add(dir.uniformScale(t)) : null;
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

/** Device diagnostics, once: the cameras and streaming capabilities this device offers. */
let camerasLogged = false;
function logCameraStreams(cm: CameraModule): void {
  if (camerasLogged) return;
  camerasLogged = true;
  try {
    const cams = (cm as any).getCameras ? (cm as any).getCameras() : [];
    for (const c of cams) {
      const streams = c.getStreams().map((st: any) => st.description + " " + st.maxFrameRate + "Hz op" + st.operation + " fmt" + st.imageFormat);
      print(LOG_PREFIX + "camera " + c.name + " type " + c.type + " at " + c.location + ": " + streams.join("; "));
    }
  } catch (e) {
    print(LOG_PREFIX + "camera list unavailable: " + e);
  }
}

function cloneQuad(q: BookPagesSurfaceQuad): BookPagesSurfaceQuad {
  return { corners: q.corners.map((c) => c), normal: q.normal, hitCount: q.hitCount };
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
