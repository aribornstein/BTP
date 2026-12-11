/**
 * BookPoseModelTracking — optional SnapML primary detector for the continuous book tracker.
 *
 * Given the bookpose_256 MLAsset (tools/booktrack-ml, Track A), creates an MLComponent at runtime
 * on a host SceneObject, builds it (input `input` 256 x 256 x 3, Stretch; outputs `heatmaps`
 * 32 x 32 x 6 and `presence` 1 x 1 x 7), and once the model has loaded hands it to
 * SnapMLBookDetector, which assigns the camera texture, schedules recurring inference and decodes.
 *
 * The camera texture is the one BookPagesEdgeSnap requested (attachCamera), so model uv == tracker
 * frame uv == the uv EdgeSnap maps through the camera model.
 *
 * Every failure (no model, no MachineLearning, createComponent / build throws, loading never
 * finishes, runs fail) leaves `detector` returning null, and the tracker then uses its classic
 * LocalBookEdges detector (see withFallbackDetector). Never throws from a public method.
 */
import { SnapMLBookDetector } from "./SnapMLBookDetector";
import type { BookPoseDecodeDiag, MLComponentLike, SnapMLQuadDetectorFn } from "./SnapMLBookDetector";
import type { GrayFrame, Quad, QuadDetectorFn } from "./BookTrackerTypes";

declare const MachineLearning: any;
declare function print(msg: string): void;

export const BOOKPOSE_INPUT = { name: "input", width: 256, height: 256, channels: 3 };
export const BOOKPOSE_OUTPUTS = [
  { name: "heatmaps", width: 32, height: 32, channels: 6 },
  { name: "presence", width: 1, height: 1, channels: 7 },
];

/** What BookPagesEdgeSnap needs from a model-backed detector. */
/**
 * One model run: `quad` null when it gave no book; `why` then says "noBook" (presence too low),
 * "corner" (two or more corners unclear) or "badQuad". `inferred` is the corner (TL TR BL BR
 * index of `quad`) placed from the other three, or -1.
 */
export type ModelPoll = { run: number; quad: Quad | null; confidence: number; why?: string; presence?: number; inferred?: number };

export type TrackerModel = {
  /** Called once the camera texture exists (EdgeSnap's CameraModule request). */
  attachCamera(texture: unknown): void;
  /** Run inference only while tracking. */
  setActive(active: boolean): void;
  /** Latest model quad (image uv, TL TR BL BR) or null: the tracker then uses its own detector. */
  detector: QuadDetectorFn;
  /**
   * Model-driven tracking: the number of finished runs and the last run's result (quad null when
   * that run saw no book). Null while the model is not usable (loading, failed).
   */
  poll?(): ModelPoll | null;
  /** Set by the tracker: called right after each run finishes (same frame as its camera image). */
  onResult?: (() => void) | null;
  /** True once the model can never be used (the classic tracker takes over). */
  hasFailed?(): boolean;
};

/** Minimal view of the SceneObject the MLComponent is created on. */
export type MLHostLike = { createComponent(typeName: string): unknown };

export type BookPoseModelTrackingDeps = {
  /** MachineLearning namespace; default the Lens global. */
  machineLearning?: any;
  /** vec3 constructor for placeholder shapes; default the Lens global. */
  makeShape?: (x: number, y: number, z: number) => unknown;
  now?: () => number;
  log?: (msg: string) => void;
};

export type BookPoseModelStatus = "idle" | "building" | "ready" | "failed";

const LOG_PREFIX = "[BookPoseModel] ";
/** Model results older than this (s) are not used: about two frames at 15 Hz tracking. */
export const MODEL_MAX_AGE_S = 0.12;
/** Book-present probability below which a run counts as "no book". */
export const MODEL_PRESENCE_MIN = 0.25;
/** Give up on the model (classic tracker only) after this many failed runs / decodes. */
const MAX_RUN_FAILURES = 30;

export class BookPoseModelTracking implements TrackerModel {
  private host: MLHostLike | null;
  private model: unknown;
  private deps: BookPoseModelTrackingDeps;
  private ML: any;
  private ml: MLComponentLike | null = null;
  private det: SnapMLBookDetector | null = null;
  private quadFn: SnapMLQuadDetectorFn | null = null;
  private status: BookPoseModelStatus = "idle";
  private wantActive = false;
  private failReason = "";

  constructor(host: MLHostLike | null | undefined, model: unknown, deps: BookPoseModelTrackingDeps = {}) {
    this.host = host || null;
    this.model = model || null;
    this.deps = deps;
    this.ML = deps.machineLearning !== undefined ? deps.machineLearning
      : (typeof MachineLearning !== "undefined" ? MachineLearning : null);
  }

  onResult: (() => void) | null = null;

  private diag: BookPoseDecodeDiag = { why: "noBook", presence: 0, minCorner: 0, inferred: -1 };

  poll(): ModelPoll | null {
    if (this.status !== "ready" || !this.det) return null;
    if (this.det.getFailureCount() > MAX_RUN_FAILURES) {
      this.fail("model runs keep failing");
      return null;
    }
    const d = this.det.getLatestRaw();
    const g = this.diag;
    // Keypoint order TL TR BR BL -> quad order TL TR BL BR.
    const inferred = g.inferred === 2 ? 3 : g.inferred === 3 ? 2 : g.inferred;
    return {
      run: this.det.getRunCount(), quad: d ? d.quad : null, confidence: d ? d.confidence : 0,
      why: d ? "ok" : g.why, presence: g.presence, inferred: d ? inferred : -1,
    };
  }

  hasFailed(): boolean { return this.status === "failed"; }

  getStatus(): BookPoseModelStatus { return this.status; }
  getFailReason(): string { return this.failReason; }
  getDetector(): SnapMLBookDetector | null { return this.det; }

  readonly detector: QuadDetectorFn = (frame: GrayFrame, roi: Quad | null) => {
    if (this.status !== "ready" || !this.quadFn) return null;
    if (this.det && this.det.getFailureCount() > MAX_RUN_FAILURES) {
      this.fail("model runs keep failing");
      return null;
    }
    try {
      return this.quadFn(frame, roi);
    } catch (e) {
      return null;
    }
  };

  attachCamera(texture: unknown): void {
    if (this.status !== "idle") return;
    if (!texture) return;
    if (!this.model) return this.fail("no model assigned");
    if (!this.host) return this.fail("no host SceneObject");
    if (!this.ML) return this.fail("MachineLearning API unavailable");
    this.status = "building";
    try {
      const ml = this.host.createComponent("Component.MLComponent") as any;
      if (!ml) return this.fail("createComponent returned nothing");
      this.ml = ml;
      ml.model = this.model;
      this.det = new SnapMLBookDetector(ml, {
        mode: "bookpose",
        // A moving book: only a result from about the latest camera frame describes this frame,
        // and each result is used once (see SnapMLBookDetector.asQuadDetector).
        maxAgeSec: MODEL_MAX_AGE_S,
        onRun: () => { if (this.onResult) this.onResult(); },
        // The tracker weighs each result itself: weak ones are offered too, a covered corner is
        // placed from the other three, and `diag` says why a run gave nothing.
        decode: { presenceThreshold: MODEL_PRESENCE_MIN, inferCorner: true, diag: this.diag },
        inputName: BOOKPOSE_INPUT.name,
        inputTexture: texture,
        machineLearning: this.ML,
        now: this.deps.now,
        log: this.deps.log,
      });
      this.quadFn = this.det.asQuadDetector();
      // Set before build (Lens docs: otherwise it may not be called).
      ml.onLoadingFinished = () => this.onLoaded();
      ml.build(this.placeholders());
      this.log("building bookpose model");
    } catch (e) {
      this.fail("build failed: " + e);
    }
  }

  setActive(active: boolean): void {
    this.wantActive = active;
    if (this.status !== "ready" || !this.det) return;
    try {
      if (active) {
        if (!this.det.isRunning() && !this.det.start()) this.fail("detector did not start");
      } else if (this.det.isRunning()) {
        this.det.stop();
      }
    } catch (e) {
      this.fail("setActive failed: " + e);
    }
  }

  private onLoaded(): void {
    if (this.status !== "building") return;
    this.status = "ready";
    this.log("model loaded; ML tracking " + (this.wantActive ? "running" : "armed"));
    this.setActive(this.wantActive);
  }

  private placeholders(): unknown[] {
    const ML = this.ML;
    const shape = this.deps.makeShape || ((x: number, y: number, z: number) => new vec3(x, y, z));
    const transformer = ML.createTransformerBuilder().setStretch(true).build();
    const inB = ML.createInputBuilder();
    inB.setName(BOOKPOSE_INPUT.name);
    inB.setShape(shape(BOOKPOSE_INPUT.width, BOOKPOSE_INPUT.height, BOOKPOSE_INPUT.channels));
    inB.setTransformer(transformer);
    const out: unknown[] = [inB.build()];
    for (const o of BOOKPOSE_OUTPUTS) {
      const b = ML.createOutputBuilder();
      b.setName(o.name);
      b.setShape(shape(o.width, o.height, o.channels));
      b.setOutputMode(ML.OutputMode.Data);
      out.push(b.build());
    }
    return out;
  }

  private fail(why: string): void {
    this.status = "failed";
    this.failReason = why;
    this.quadFn = null;
    try {
      if (this.det) this.det.stop();
    } catch (e) {
      // ignore
    }
    try {
      const ml = this.ml as any;
      if (ml && typeof ml.destroy === "function") ml.destroy();
    } catch (e) {
      // ignore
    }
    this.ml = null;
    this.log("disabled, classic tracker in use: " + why);
  }

  private log(msg: string): void {
    if (this.deps.log) { this.deps.log(LOG_PREFIX + msg); return; }
    if (typeof print === "function") print(LOG_PREFIX + msg);
  }
}

/**
 * QuadDetectorFn that asks `primary()` first and uses `fallback` when there is no primary, it
 * has nothing (or throws), or its result is below `minConfidence` (the tracker would refuse it,
 * so the classic detector gets its turn; the more confident of the two is returned). `primary`
 * is read per call so a model can be attached later.
 */
export function withFallbackDetector(primary: () => QuadDetectorFn | null | undefined,
                                     fallback: QuadDetectorFn, minConfidence = 0,
                                     stats?: { primary: number; fallback: number }): QuadDetectorFn {
  return (frame: GrayFrame, roi: Quad | null) => {
    const p = primary();
    let weak: ReturnType<QuadDetectorFn> = null;
    if (p) {
      try {
        const r = p(frame, roi);
        if (r && r.quad) {
          if (!(r.confidence < minConfidence)) {
            if (stats) stats.primary++;
            return r;
          }
          weak = r;
        }
      } catch (e) {
        // fall through to the classic detector
      }
    }
    const f = fallback(frame, roi);
    if (weak && (!f || !f.quad || f.confidence < weak.confidence)) {
      if (stats) stats.primary++;
      return weak;
    }
    if (stats && f && f.quad) stats.fallback++;
    return f;
  };
}
