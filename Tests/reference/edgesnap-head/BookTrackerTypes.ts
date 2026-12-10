/**
 * BookTrackerTypes — pure, Lens-safe shared types and defaults for the continuous book tracker.
 * No Node/DOM/Lens imports. Quad corner order is LocalBookEdges' (TL, TR, BL, BR), image uv.
 */
import type { Point2, Quad, Spine } from "./LocalBookEdges";

export type { Point2, Quad, Spine };

export type TrackerState = "IDLE" | "LOCKED" | "TRACKING" | "LOST" | "RECOVERING";

export type FrameSourceMode = "streaming" | "texture";

export type GrayFrame = {
  gray: Float32Array;
  width: number;
  height: number;
  timestampSec: number;
  source: FrameSourceMode;
};

export type OneEuroParams = { minCutoff: number; beta: number; dCutoff: number };

export type TrackerConfig = {
  /** ROI = previous quad grown about its centre by this factor. */
  roiGrowth: number;
  /** Below this the detection counts as a miss. */
  minConfidence: number;
  /** Max pageSignature distance from the locked signature to accept a quad. */
  maxSignatureDistance: number;
  /** Max corner move per frame, as a share of the quad diagonal. */
  maxCornerJump: number;
  /** Keep the last quad (occluded) this long before going LOST. */
  occlusionHoldSec: number;
  /** In LOST, give up (back to IDLE) after this long. */
  lostTimeoutSec: number;
  /** Consecutive good frames needed to re-lock from RECOVERING. */
  relockStreakFrames: number;
  oneEuro: OneEuroParams;
  /** 0..1 share of the remaining correction applied per frame when following. */
  followDamping: number;
  /** Passed to validQuad. */
  minCrossProduct: number;
};

export type QuadDetectorFn = (
  frame: GrayFrame,
  roi: Quad | null
) => { quad: Quad; confidence: number } | null;

export type TrackerTelemetry = {
  state: TrackerState;
  confidence: number;
  signatureDist: number;
  usedRoi: boolean;
  occludedFrames: number;
  lostSec: number;
  rawQuad: Quad | null;
  filteredQuad: Quad | null;
  spine: Spine | null;
  frameSource: FrameSourceMode | "idle";
};

export type TrackerStepResult = {
  state: TrackerState;
  quad: Quad | null;
  spine: Spine | null;
  shouldApplyCorrection: boolean;
  confidence: number;
  telemetry: TrackerTelemetry;
};

export interface FrameSourceAdapter {
  start(): void;
  stop(): void;
  pollFrame(nowSec: number): GrayFrame | null;
  getMode(): FrameSourceMode | "idle";
}

/**
 * One-euro tuning for image-uv quads (speeds ~0.1-1 uv/s, jitter ~1e-3 uv). beta is large because
 * uv speeds are tiny: cutoff = minCutoff + beta*|speed|. dCutoff stays low so quantised detector noise does not read as speed.
 */
export const UV_ONE_EURO: OneEuroParams = { minCutoff: 0.5, beta: 6, dCutoff: 0.5 };

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  roiGrowth: 1.25,
  minConfidence: 0.5,
  maxSignatureDistance: 0.35,
  maxCornerJump: 0.1,
  occlusionHoldSec: 0.6,
  lostTimeoutSec: 4,
  relockStreakFrames: 5,
  oneEuro: { ...UV_ONE_EURO },
  followDamping: 0.35,
  minCrossProduct: 0.0005,
};
