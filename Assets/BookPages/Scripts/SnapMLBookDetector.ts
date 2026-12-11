/**
 * SnapMLBookDetector — decodes the SnapML open-book keypoint models trained by
 * tools/booktrack-ml (train_bookpose.py = Track A "BookPoseNet", Ultralytics yolo11n-pose = Track B)
 * and wraps a Lens Studio MLComponent so BookTrackerCore can use it as its QuadDetectorFn.
 *
 * Model keypoint order (synth.py): 0 TL, 1 TR, 2 BR, 3 BL, 4 SPINE_TOP, 5 SPINE_BOTTOM.
 * LocalBookEdges Quad order:        [TL, TR, BL, BR]  ->  quad = [kp0, kp1, kp3, kp2].
 * Getting this wrong swaps BR/BL and yields a self-crossing ("bow-tie") quad that validQuad rejects.
 *
 * All coordinates are image uv (0..1, row 0 = top of the model input = top of the camera frame
 * when the MLComponent input transformer is Stretch with no flip/rotation).
 *
 * Pure Lens TypeScript: no Node/DOM imports, only ./LocalBookEdges. Lens globals
 * (MachineLearning, getTime) are reached through typeof guards so tests and Editor Preview
 * without them never throw.
 */
import { validQuad } from "./LocalBookEdges";
import type { Point2, Quad, Spine } from "./LocalBookEdges";

declare const MachineLearning: any;
declare function getTime(): number;

export const BOOKPOSE_KEYPOINTS = ["TL", "TR", "BR", "BL", "SPINE_TOP", "SPINE_BOTTOM"];
/** For each LocalBookEdges Quad slot [TL, TR, BL, BR], the synth.py keypoint index feeding it. */
export const QUAD_FROM_KEYPOINT: readonly number[] = [0, 1, 3, 2];
export const NUM_BOOK_KEYPOINTS = 6;
/** YOLO-pose at 256 px: 32^2 + 16^2 + 8^2 anchors. */
export const YOLO_POSE_ANCHORS_256 = 1344;

/** Memory order of a 4D [1, C, H, W] tensor as handed to script. Lens' default is NHWC. */
export type TensorLayout = "NCHW" | "NHWC";

export type BookPoseDetection = {
  /** LocalBookEdges order: TL, TR, BL, BR (image uv). */
  quad: Quad;
  /** u (0..1 across the quad) of the gutter at the top / bottom edge; null when not confident. */
  spine: Spine | null;
  /** 0..1: presence probability x mean corner score. */
  confidence: number;
  /** Book-present probability (sigmoid of presence[0], or the YOLO class score). */
  presence: number;
  /** Per keypoint 0..1, synth.py order (TL, TR, BR, BL, SPINE_TOP, SPINE_BOTTOM). */
  keypointScores: number[];
  /** Decoded keypoints in synth.py order, image uv. */
  keypoints: Point2[];
};

/** Why a decode ended as it did: "ok", "noBook" (presence), "corner" (unclear corners), "badQuad". */
export type BookPoseDecodeDiag = { why: string; presence: number; minCorner: number; inferred: number };

export type BookPoseDecodeOptions = {
  /** Memory order of `heatmaps`. Default "NCHW" (ONNX order). */
  layout?: TensorLayout;
  /** Heatmap side; default inferred from heatmaps.length / 6. */
  gridSize?: number;
  /** Reject below this book-present probability. Default 0.5. */
  presenceThreshold?: number;
  /** Reject when any corner scores below this. Default 0.15. */
  minCornerScore?: number;
  /** Spine reported only when both spine keypoints reach this. Default 0.2. */
  minSpineScore?: number;
  /** validQuad minimum cross product. Default 0.0005 (BookTrackerCore default). */
  minCrossProduct?: number;
  /**
   * When exactly one corner is below minCornerScore (a hand over it), place it from the other
   * three (the page is close to a parallelogram in the image) instead of rejecting the book.
   */
  inferCorner?: boolean;
  /** Filled by the decoder with what it saw, also when it returns null. */
  diag?: BookPoseDecodeDiag;
  /**
   * 3x3 sub-pixel refinement. "quadratic" (default): Gaussian log-quadratic fit per axis, exact
   * for the Gaussian targets the model is trained on, with a 3x3 soft-argmax fallback when the fit
   * is degenerate. "softargmax": 3x3 soft-argmax only (weights exp((h - peak) / temperature)).
   */
  subpixel?: "quadratic" | "softargmax";
  /** Soft-argmax temperature in heatmap units. Default 0.1. */
  softArgmaxTemperature?: number;
};

export type YoloPoseDecodeOptions = {
  /** "channelsFirst" = ONNX [1, 23, N] order (data[c * N + a]); "channelsLast" = data[a * 23 + c]. */
  layout?: "channelsFirst" | "channelsLast";
  /** Model input side in px (keypoints are in input px). Default 256. */
  inputSize?: number;
  minCornerScore?: number;
  minSpineScore?: number;
  minCrossProduct?: number;
};

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const isNum = (v: number): boolean => typeof v === "number" && isFinite(v);

/** u of `p` projected onto the segment a->b (0 at a, 1 at b). */
function projectU(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  return len2 > 1e-12 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0.5;
}

/** Quad [TL, TR, BL, BR] from synth-order keypoints [TL, TR, BR, BL, ...]. */
export function quadFromKeypoints(kps: Point2[]): Quad {
  const q = QUAD_FROM_KEYPOINT.map((i) => ({ x: kps[i].x, y: kps[i].y }));
  return [q[0], q[1], q[2], q[3]];
}

/** Spine (u along TL->TR at the top, u along BL->BR at the bottom) from synth-order keypoints. */
export function spineFromKeypoints(kps: Point2[], quad: Quad, strength: number): Spine | null {
  const top = projectU(kps[4], quad[0], quad[1]);
  const bottom = projectU(kps[5], quad[2], quad[3]);
  if (!isNum(top) || !isNum(bottom) || top < -0.05 || top > 1.05 || bottom < -0.05 || bottom > 1.05) return null;
  return { top: clamp01(top), bottom: clamp01(bottom), strength };
}

/**
 * Sub-pixel peak of one heatmap channel around integer peak (px, py). `at(x, y)` returns the
 * value or NaN outside the grid. Returns the refined cell coordinate.
 */
export function refinePeak(at: (x: number, y: number) => number, px: number, py: number,
                           mode: "quadratic" | "softargmax" = "quadratic", temperature = 0.1): Point2 {
  const peak = at(px, py);
  const axis = (lo: number, hi: number): number | null => {
    if (!(peak > 0) || !isNum(lo) || !isNum(hi)) return null;
    const a = Math.log(Math.max(lo, 1e-6)), b = Math.log(peak), c = Math.log(Math.max(hi, 1e-6));
    const den = a - 2 * b + c;
    if (den >= -1e-6) return null;
    return Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den));
  };
  let dx: number | null = null, dy: number | null = null;
  if (mode === "quadratic") {
    dx = axis(at(px - 1, py), at(px + 1, py));
    dy = axis(at(px, py - 1), at(px, py + 1));
  }
  if (dx === null || dy === null) {
    let w = 0, sx = 0, sy = 0;
    const t = temperature > 0 ? temperature : 0.1;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const v = at(px + ox, py + oy);
        if (!isNum(v)) continue;
        const k = Math.exp((v - peak) / t);
        w += k; sx += k * ox; sy += k * oy;
      }
    }
    if (dx === null) dx = w > 0 ? sx / w : 0;
    if (dy === null) dy = w > 0 ? sy / w : 0;
  }
  return { x: px + dx, y: py + dy };
}

/**
 * Track A decoder. `heatmaps` = [1, 6, S, S] (S = 32) flattened in `layout` order, `presence` =
 * [1, 7, 1, 1] logits read as 7 flat floats (same in NCHW / NHWC since H = W = 1; a flat [1, 7] also
 * works): book present, then the 6 keypoint in-frame logits. Null when no book, a corner
 * is not confident, or the quad is not convex.
 */
export function decodeBookPoseOutput(heatmaps: ArrayLike<number> | null | undefined,
                                     presence: ArrayLike<number> | null | undefined,
                                     opts: BookPoseDecodeOptions = {}): BookPoseDetection | null {
  const K = NUM_BOOK_KEYPOINTS;
  if (!heatmaps || !presence || presence.length < K + 1) return null;
  const S = opts.gridSize || Math.round(Math.sqrt(heatmaps.length / K));
  if (!(S > 2) || S * S * K > heatmaps.length) return null;
  const pres = sigmoid(presence[0]);
  const diag = opts.diag;
  if (diag) { diag.why = "noBook"; diag.presence = isNum(pres) ? pres : 0; diag.minCorner = 0; diag.inferred = -1; }
  if (!isNum(pres) || pres < (opts.presenceThreshold ?? 0.5)) return null;
  const nhwc = opts.layout === "NHWC";
  const mode = opts.subpixel || "quadratic";
  const kps: Point2[] = [], scores: number[] = [];
  for (let k = 0; k < K; k++) {
    const at = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= S || y >= S ? NaN : heatmaps[nhwc ? (y * S + x) * K + k : k * S * S + y * S + x];
    let best = -Infinity, bx = 0, by = 0;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const v = at(x, y);
        if (v > best) { best = v; bx = x; by = y; }
      }
    }
    if (!isNum(best)) return null;
    const p = refinePeak(at, bx, by, mode, opts.softArgmaxTemperature ?? 0.1);
    kps.push({ x: (p.x + 0.5) / S, y: (p.y + 0.5) / S });
    scores.push(clamp01(best) * sigmoid(presence[1 + k]));
  }
  return assemble(kps, scores, pres, opts.minCornerScore ?? 0.15, opts.minSpineScore ?? 0.2,
    opts.minCrossProduct ?? 0.0005, !!opts.inferCorner, diag);
}

function assemble(kps: Point2[], scores: number[], pres: number, minCorner: number, minSpine: number,
                  minCross: number, infer = false, diag?: BookPoseDecodeDiag): BookPoseDetection | null {
  let weak = -1, weakCount = 0;
  for (let i = 0; i < 4; i++) if (!(scores[i] >= minCorner)) { weak = i; weakCount++; }
  if (diag) { diag.minCorner = Math.min(scores[0], scores[1], scores[2], scores[3]); diag.why = "corner"; }
  if (weakCount > 1 || (weakCount === 1 && !infer)) return null;
  if (weakCount === 1) {
    // Keypoints run TL, TR, BR, BL: the missing one completes the parallelogram of the other three.
    const a = kps[(weak + 3) % 4], b = kps[(weak + 1) % 4], o = kps[(weak + 2) % 4];
    kps[weak] = { x: a.x + b.x - o.x, y: a.y + b.y - o.y };
    scores[weak] = 0.5 * Math.min(scores[(weak + 3) % 4], scores[(weak + 1) % 4], scores[(weak + 2) % 4]);
    if (diag) diag.inferred = weak;
  }
  const quad = quadFromKeypoints(kps);
  if (diag) diag.why = "badQuad";
  if (!validQuad(quad, minCross)) return null;
  if (diag) diag.why = "ok";
  const spineScore = Math.min(scores[4], scores[5]);
  const spine = spineScore >= minSpine ? spineFromKeypoints(kps, quad, spineScore) : null;
  const corner = (scores[0] + scores[1] + scores[2] + scores[3]) / 4;
  return { quad, spine, confidence: clamp01(pres * corner), presence: pres, keypointScores: scores, keypoints: kps };
}

/**
 * Track B decoder for an Ultralytics yolo11n-pose export (nms=False): [1, 4 + 1 + 6 * 3, N]
 * = [1, 23, 1344] at 256 px. Rows: cx, cy, w, h, book score, then (x, y, visibility) per keypoint
 * in input px (visibility already sigmoid-ed by the export). Takes the best-scoring anchor.
 */
export function decodeYoloPoseOutput(output: ArrayLike<number> | null | undefined,
                                     numAnchors: number = YOLO_POSE_ANCHORS_256, confThresh = 0.25,
                                     opts: YoloPoseDecodeOptions = {}): BookPoseDetection | null {
  const K = NUM_BOOK_KEYPOINTS, C = 5 + 3 * K;
  if (!output || !(numAnchors > 0) || output.length < C * numAnchors) return null;
  const N = numAnchors;
  const last = opts.layout === "channelsLast";
  const at = (c: number, a: number): number => output[last ? a * C + c : c * N + a];
  let best = -Infinity, ba = -1;
  for (let a = 0; a < N; a++) {
    const s = at(4, a);
    if (s > best) { best = s; ba = a; }
  }
  if (ba < 0 || !isNum(best)) return null;
  const score = best >= 0 && best <= 1 ? best : sigmoid(best);
  if (score < confThresh) return null;
  const size = opts.inputSize || 256;
  const kps: Point2[] = [], scores: number[] = [];
  for (let k = 0; k < K; k++) {
    const x = at(5 + 3 * k, ba), y = at(6 + 3 * k, ba), v = at(7 + 3 * k, ba);
    if (!isNum(x) || !isNum(y)) return null;
    kps.push({ x: x / size, y: y / size });
    scores.push(isNum(v) ? (v >= 0 && v <= 1 ? v : sigmoid(v)) : 0);
  }
  return assemble(kps, scores, score, opts.minCornerScore ?? 0.15, opts.minSpineScore ?? 0.2,
    opts.minCrossProduct ?? 0.0005);
}

// ---------------------------------------------------------------- MLComponent wrapper

/** Structural view of an Input/OutputPlaceholder. */
export type MLPlaceholderLike = {
  data?: ArrayLike<number>;
  texture?: unknown;
  dataLayout?: unknown;
  shape?: unknown;
};

/** Structural view of Lens Studio's MLComponent (only what this wrapper touches). */
export type MLComponentLike = {
  state?: unknown;
  onLoadingFinished?: (() => void) | null;
  onRunningFinished?: (() => void) | null;
  onRunningFailed?: ((error: string) => void) | null;
  runScheduled?: (recurring: boolean, startTiming: unknown, endTiming: unknown) => void;
  stop?: () => void;
  getInput?: (name: string) => MLPlaceholderLike | null | undefined;
  getOutput?: (name: string) => MLPlaceholderLike | null | undefined;
};

export type SnapMLBookDetectorOptions = {
  /** "bookpose" (Track A, default) or "yolo" (Track B). */
  mode?: "bookpose" | "yolo";
  inputName?: string;
  /** Camera texture assigned to the model input on start (optional if set in the Inspector). */
  inputTexture?: unknown;
  heatmapsOutput?: string;
  presenceOutput?: string;
  yoloOutput?: string;
  /** Output memory order; "auto" (default) reads placeholder.dataLayout, Lens default NHWC. */
  layout?: TensorLayout | "auto";
  /** Run every frame (default true). */
  recurring?: boolean;
  /** Defaults: MachineLearning.FrameTiming.Update -> OnRender. */
  startTiming?: unknown;
  endTiming?: unknown;
  /** getLatest() / the quad detector drop results older than this (seconds). Default 0.5. */
  maxAgeSec?: number;
  /** Called after every finished run (its result, or "no book", is then in getLatestRaw()). */
  onRun?: () => void;
  decode?: BookPoseDecodeOptions;
  yolo?: YoloPoseDecodeOptions & { numAnchors?: number; confThresh?: number };
  /** Clock in seconds; default Lens getTime(). */
  now?: () => number;
  /** MachineLearning namespace; default the Lens global (injectable for tests). */
  machineLearning?: any;
  log?: (msg: string) => void;
};

export type TimedBookPoseDetection = BookPoseDetection & { timeSec: number; run: number };

/** Same shape as BookTrackerTypes.QuadDetectorFn (structural, so no extra import is needed). */
export type SnapMLQuadDetectorFn = (frame: unknown, roi: Quad | null) => { quad: Quad; confidence: number } | null;

const LOG_PREFIX = "[SnapMLBookDetector] ";

export class SnapMLBookDetector {
  private ml: MLComponentLike | null;
  private opts: SnapMLBookDetectorOptions;
  private ML: any;
  private latest: TimedBookPoseDetection | null = null;
  private running = false;
  private runs = 0;
  private failures = 0;

  constructor(ml: MLComponentLike | null | undefined, opts: SnapMLBookDetectorOptions = {}) {
    this.ml = ml || null;
    this.opts = opts;
    this.ML = opts.machineLearning !== undefined ? opts.machineLearning
      : (typeof MachineLearning !== "undefined" ? MachineLearning : null);
  }

  /** Hooks callbacks and schedules recurring inference (after loading if still loading). */
  start(): boolean {
    const ml = this.ml;
    if (!ml) { this.log("no MLComponent assigned - detector disabled"); return false; }
    if (this.running) return true;
    try {
      ml.onRunningFinished = () => this.handleRunFinished();
      ml.onRunningFailed = (e: string) => { this.failures++; this.log("run failed: " + e); };
      const loading = this.ML && this.ML.ModelState && ml.state !== undefined &&
        (ml.state === this.ML.ModelState.Loading || ml.state === this.ML.ModelState.NotReady);
      this.running = true;
      if (loading) ml.onLoadingFinished = () => this.schedule();
      else this.schedule();
      return true;
    } catch (e) {
      this.running = false;
      this.log("start failed: " + e);
      return false;
    }
  }

  stop(): void {
    this.running = false;
    try { if (this.ml && this.ml.stop) this.ml.stop(); } catch (e) { this.log("stop failed: " + e); }
  }

  isRunning(): boolean { return this.running; }
  getRunCount(): number { return this.runs; }
  getFailureCount(): number { return this.failures; }

  /** Latest decoded detection, or null (no book / stale / not running yet). */
  getLatest(): TimedBookPoseDetection | null {
    const d = this.latest;
    if (!d) return null;
    const maxAge = this.opts.maxAgeSec ?? 0.5;
    if (maxAge > 0 && this.now() - d.timeSec > maxAge) return null;
    return d;
  }

  /**
   * QuadDetectorFn for BookTrackerCore({ detector }). Full-frame model: `roi` is ignored. Each
   * run's result is handed out once: a tracker that rejected it, or retries the same frame
   * (another region), gets null and so its classic fallback, never the same stale quad again.
   */
  asQuadDetector(): SnapMLQuadDetectorFn {
    let handedRun = -1;
    return (_frame: unknown, _roi: Quad | null) => {
      const d = this.getLatest();
      if (!d || d.run === handedRun) return null;
      handedRun = d.run;
      const q = d.quad;
      return {
        quad: [{ x: q[0].x, y: q[0].y }, { x: q[1].x, y: q[1].y }, { x: q[2].x, y: q[2].y }, { x: q[3].x, y: q[3].y }],
        confidence: d.confidence,
      };
    };
  }

  /** Reads the outputs of the run that just finished. Public so scripts can drive runImmediate. */
  handleRunFinished(): void {
    const ml = this.ml;
    if (!ml || !ml.getOutput) return;
    this.runs++;
    let det: BookPoseDetection | null = null;
    try {
      if (this.opts.mode === "yolo") {
        const out = ml.getOutput(this.opts.yoloOutput || "output0");
        const y = this.opts.yolo || {};
        const layout = this.resolveLayout(out) === "NCHW" ? "channelsFirst" : "channelsLast";
        det = decodeYoloPoseOutput(out && out.data, y.numAnchors ?? YOLO_POSE_ANCHORS_256, y.confThresh ?? 0.25,
          { layout, ...y });
      } else {
        const hm = ml.getOutput(this.opts.heatmapsOutput || "heatmaps");
        const pr = ml.getOutput(this.opts.presenceOutput || "presence");
        det = decodeBookPoseOutput(hm && hm.data, pr && pr.data, { layout: this.resolveLayout(hm), ...(this.opts.decode || {}) });
      }
    } catch (e) {
      this.failures++;
      this.log("decode failed: " + e);
      det = null;
    }
    this.latest = det ? { ...det, timeSec: this.now(), run: this.runs } : null;
    if (this.opts.onRun) {
      try { this.opts.onRun(); } catch (e) { this.log("onRun failed: " + e); }
    }
  }

  /** The last run's detection whatever its age (null: that run saw no book). See getRunCount(). */
  getLatestRaw(): TimedBookPoseDetection | null { return this.latest; }

  private schedule(): void {
    const ml = this.ml;
    if (!ml || !this.running) return;
    try {
      if (this.opts.inputTexture && ml.getInput) {
        const input = ml.getInput(this.opts.inputName || "input");
        if (input) input.texture = this.opts.inputTexture;
        else this.log("input placeholder '" + (this.opts.inputName || "input") + "' not found");
      }
      if (!ml.runScheduled) { this.log("MLComponent has no runScheduled"); return; }
      const timing = this.ML && this.ML.FrameTiming;
      const start = this.opts.startTiming !== undefined ? this.opts.startTiming : timing ? timing.Update : undefined;
      const end = this.opts.endTiming !== undefined ? this.opts.endTiming : timing ? timing.OnRender : undefined;
      ml.runScheduled(this.opts.recurring !== false, start, end);
    } catch (e) {
      this.failures++;
      this.log("schedule failed: " + e);
    }
  }

  private resolveLayout(p: MLPlaceholderLike | null | undefined): TensorLayout {
    const l = this.opts.layout;
    if (l === "NCHW" || l === "NHWC") return l;
    const DL = this.ML && this.ML.DataLayout;
    if (p && DL && p.dataLayout !== undefined && p.dataLayout === DL.NCHW) return "NCHW";
    return "NHWC"; // Lens Scripting default placeholder layout
  }

  private now(): number {
    if (this.opts.now) return this.opts.now();
    return typeof getTime === "function" ? getTime() : 0;
  }

  private log(msg: string): void {
    if (this.opts.log) { this.opts.log(LOG_PREFIX + msg); return; }
    if (typeof print === "function") print(LOG_PREFIX + msg);
  }
}

declare function print(msg: string): void;
