/**
 * BtpPointer — plain TS helper (not a @component).
 *
 * Owns: one pointer for direct manipulation, the same on both platforms.
 *   - Specs: a single-hand pinch. The pointer is the index/thumb midpoint (a world point),
 *     so the player reaches into the book and pinches the object itself. A pinch with BOTH
 *     hands is left alone (that gesture frames the book).
 *   - Lens Studio Preview: raw hand events do not fire there, so Main forwards mouse
 *     Touch events; the pointer is a camera ray through the cursor.
 * One owner per gesture: a second hand pinching mid-gesture is ignored until release.
 * A deliberate release fires onUp. If the pinching hand loses tracking, onLost fires with
 * its last sample (callers keep what was done, as if released there). cancel() by the owner
 * fires onCancel, so callers can undo the gesture (e.g. a second hand starting a reframe).
 * Hover: hoverPoints() gives the would-be pinch point of each tracked hand.
 * Must not: know about the book, the puzzle, or the scene.
 */

import Event, { PublicApi } from "InteractionKit.lspkg/Utils/Event";
import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData";
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand";

const LOG_PREFIX = "[BtpPointer] ";
/** A hand that loses tracking mid-gesture releases after this long (s). */
const LOST_GRACE_S = 0.25;
/** Pinch smoothing (a one-euro filter): cut-off (Hz) at rest, and how fast it rises with hand
 *  speed (Hz per cm/s); the speed estimate's own cut-off (Hz). */
const SMOOTH_MIN_HZ = 2.5;
const SMOOTH_SPEED_GAIN = 0.12;
const SPEED_CUTOFF_HZ = 1.0;
/** Tracking jitter reads as speed (0.5-1 cm a frame is 30-60 cm/s): speeds below this floor
 *  (cm/s) count as still, so a held pinch keeps the at-rest smoothing. */
const SPEED_NOISE_CMS = 12;
/** On release, use the pinch point from this long before (s), from a ring of recent samples. */
const RELEASE_LOOKBACK_S = 0.08;
const RING = 12;

export interface BtpPointerSample {
  /** Pinch point (hand) — null for a mouse ray. */
  point: vec3 | null;
  /** Ray (mouse): origin and unit direction. For a hand, origin = camera, dir toward the pinch. */
  rayOrigin: vec3;
  rayDir: vec3;
  /** True for the Preview mouse stand-in. */
  isMouse: boolean;
}

/** Hover smoothing: rate at rest (1/s), extra rate per cm/s of hand speed, and a jump that resets it. */
const HOVER_REST_HZ = 9;
const HOVER_SPEED_GAIN = 0.15;
const HOVER_RESET_CM = 8;

export class BtpPointer {
  private lastDt = 1 / 60;
  private hoverSmooth: (vec3 | null)[] = [null, null];
  private hoverPrevRaw: (vec3 | null)[] = [null, null];
  private hoverOut: vec3[] = [];
  private camera: Camera | null;
  private isEditor: boolean;
  private enabled = false;

  private hands: TrackedHand[] = [];
  private wasPinching: boolean[] = [false, false];
  private pinchNow: boolean[] = [false, false];
  private owner = -1; // hand index, 2 = mouse, -1 = none
  private lostTime = 0;

  private downEvent = new Event<BtpPointerSample>();
  private moveEvent = new Event<BtpPointerSample>();
  private upEvent = new Event<BtpPointerSample>();
  private cancelEvent = new Event<BtpPointerSample>();
  private lostEvent = new Event<BtpPointerSample>();
  readonly onDown: PublicApi<BtpPointerSample> = this.downEvent.publicApi();
  readonly onMove: PublicApi<BtpPointerSample> = this.moveEvent.publicApi();
  readonly onUp: PublicApi<BtpPointerSample> = this.upEvent.publicApi();
  readonly onCancel: PublicApi<BtpPointerSample> = this.cancelEvent.publicApi();
  readonly onLost: PublicApi<BtpPointerSample> = this.lostEvent.publicApi();

  private last: BtpPointerSample | null = null;
  /** Filter state: smoothed point, previous raw point, smoothed speed, and the release ring. */
  private smooth: vec3 | null = null;
  private prevRaw: vec3 | null = null;
  private speed = 0;
  private clock = 0;
  private ringT: number[] = [];
  private ringS: (BtpPointerSample | null)[] = [];
  private ringHead = 0;
  private ringCount = 0;

  constructor(camera: Camera | null, isEditor: boolean) {
    this.camera = camera;
    this.isEditor = isEditor;
    if (!isEditor) {
      try {
        const data = HandInputData.getInstance();
        this.hands = [data.getHand("left"), data.getHand("right")];
      } catch (e) {
        print(LOG_PREFIX + "hand tracking unavailable: " + e);
      }
    }
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) {
      this.cancel();
      return;
    }
    // A hand still pinching from the crop that placed the book is not a new pinch: seed the
    // edge detector so only a fresh pinch fires onDown.
    this.wasPinching = this.hands.map((h) => {
      try {
        return h.isTracked() && h.isPinching();
      } catch (e) {
        return false;
      }
    });
  }

  get active(): boolean {
    return this.owner >= 0;
  }

  /**
   * The latest sample of whatever owns the current pinch (the pinching hand, or the Preview
   * mouse), else null. Unlike hoverPoints()[0] this is the hand that is actually pinching.
   */
  get activeSample(): BtpPointerSample | null {
    return this.owner >= 0 ? this.last : null;
  }

  /** Ends the current gesture without a release (fires onCancel with the last sample). */
  cancel(): void {
    if (this.owner < 0) return;
    this.owner = -1;
    if (this.last) this.cancelEvent.invoke(this.last);
  }

  private resetFilter(): void {
    this.smooth = null;
    this.prevRaw = null;
    this.speed = 0;
    this.ringCount = 0;
  }

  /** One-euro filter on the pinch point (it jitters 1-2 cm as fingers close and open): speed is
   *  taken raw-to-raw and smoothed, and the cut-off rises with it, so slow moves are steady and
   *  quick ones do not lag. */
  private filtered(s: BtpPointerSample, dt: number): BtpPointerSample {
    const raw = s.point;
    if (!raw) return s;
    const step = Math.max(1e-3, dt);
    if (!this.smooth || !this.prevRaw) {
      this.smooth = raw;
    } else {
      const v = Math.max(0, raw.distance(this.prevRaw) / step - SPEED_NOISE_CMS);
      this.speed += (v - this.speed) * (1 - Math.exp(-2 * Math.PI * SPEED_CUTOFF_HZ * step));
      const cutoff = SMOOTH_MIN_HZ + SMOOTH_SPEED_GAIN * this.speed;
      this.smooth = vec3.lerp(this.smooth, raw, 1 - Math.exp(-2 * Math.PI * cutoff * step));
    }
    this.prevRaw = raw;
    const out: BtpPointerSample = { point: this.smooth, rayOrigin: s.rayOrigin, rayDir: s.rayDir, isMouse: false };
    if (this.ringT.length < RING) {
      this.ringT.push(this.clock);
      this.ringS.push(out);
    } else {
      this.ringT[this.ringHead] = this.clock;
      this.ringS[this.ringHead] = out;
    }
    this.ringHead = (this.ringHead + 1) % RING;
    this.ringCount = Math.min(RING, this.ringCount + 1);
    return out;
  }

  /** The sample from just before release: opening the fingers drags the pinch point away. */
  private beforeRelease(): BtpPointerSample | null {
    let oldest: BtpPointerSample | null = null;
    for (let k = 1; k <= this.ringCount; k++) {
      const i = (this.ringHead - k + RING) % RING;
      if (this.clock - this.ringT[i] >= RELEASE_LOOKBACK_S) return this.ringS[i];
      oldest = this.ringS[i];
    }
    return oldest || this.last;
  }

  update(dt: number): void {
    this.clock += dt;
    this.lastDt = dt;
    if (!this.enabled || this.hands.length < 2) return;
    // Two reused arrays swapped each frame (no per-frame allocation).
    const pinching = this.pinchNow;
    pinching.length = this.hands.length;
    for (let i = 0; i < this.hands.length; i++) {
      try {
        pinching[i] = this.hands[i].isTracked() && this.hands[i].isPinching();
      } catch (e) {
        pinching[i] = false;
      }
    }
    if (this.owner < 0) {
      // A two-hand pinch frames the book: never start a manipulation from it.
      const both = pinching[0] && pinching[1];
      for (let i = 0; i < 2 && !both; i++) {
        if (pinching[i] && !this.wasPinching[i]) {
          const raw = this.handSample(this.hands[i]);
          if (raw) {
            this.resetFilter();
            const s = this.filtered(raw, dt);
            this.owner = i;
            this.lostTime = 0;
            this.last = s;
            this.downEvent.invoke(s);
          }
          break;
        }
      }
    } else if (this.owner < 2) {
      const hand = this.hands[this.owner];
      let tracked = false;
      try {
        tracked = hand.isTracked();
      } catch (e) {
        tracked = false;
      }
      if (!tracked) {
        this.lostTime += dt;
        if (this.lostTime > LOST_GRACE_S) {
          this.owner = -1;
          if (this.last) this.lostEvent.invoke(this.last);
        }
      } else if (!pinching[this.owner]) {
        const s = this.beforeRelease();
        this.owner = -1;
        if (s) this.upEvent.invoke(s);
      } else {
        this.lostTime = 0;
        const raw = this.handSample(hand);
        const s = raw ? this.filtered(raw, dt) : null;
        if (s) {
          this.last = s;
          this.moveEvent.invoke(s);
        }
      }
    }
    this.pinchNow = this.wasPinching;
    this.wasPinching = pinching;
  }

  /**
   * Where each tracked hand would pinch (index/thumb midpoint: the same point a pinch grabs
   * with), for the hover cursor. Empty in the Preview.
   */
  hoverPoints(): vec3[] {
    // Smoothed per hand (fingertip midpoints jitter 1-2 cm): heavily at rest, lightly while the
    // hand moves, so the cursor is calm but does not lag a reach. One reused array.
    const out = this.hoverOut;
    out.length = 0;
    const dt = Math.max(1e-3, this.lastDt);
    for (let i = 0; i < this.hands.length && i < 2; i++) {
      const h = this.hands[i];
      let raw: vec3 | null = null;
      try {
        if (h.isTracked()) raw = h.indexTip.position.add(h.thumbTip.position).uniformScale(0.5);
      } catch (e) {
        raw = null;
      }
      if (!raw) {
        this.hoverSmooth[i] = null;
        this.hoverPrevRaw[i] = null;
        continue;
      }
      const prev = this.hoverSmooth[i];
      const prevRaw = this.hoverPrevRaw[i];
      this.hoverPrevRaw[i] = raw;
      if (!prev || !prevRaw || prev.distance(raw) > HOVER_RESET_CM) {
        this.hoverSmooth[i] = raw;
      } else {
        // Hand speed raw-to-raw (not smoothed-to-raw, which counts the filter's own lag), less
        // the jitter floor.
        const speed = Math.max(0, prevRaw.distance(raw) / dt - SPEED_NOISE_CMS);
        const k = 1 - Math.exp(-dt * (HOVER_REST_HZ + HOVER_SPEED_GAIN * speed));
        this.hoverSmooth[i] = vec3.lerp(prev, raw, k);
      }
      out.push(this.hoverSmooth[i] as vec3);
    }
    return out;
  }

  // ---- Preview mouse stand-in (Main forwards Touch events only in the Editor) ----

  touchStart(uv: vec2): void {
    if (!this.enabled || !this.isEditor || this.owner >= 0) return;
    const s = this.mouseSample(uv);
    if (!s) return;
    this.owner = 2;
    this.last = s;
    this.downEvent.invoke(s);
  }

  touchMove(uv: vec2): void {
    if (this.owner !== 2) return;
    const s = this.mouseSample(uv);
    if (!s) return;
    this.last = s;
    this.moveEvent.invoke(s);
  }

  touchEnd(uv: vec2): void {
    if (this.owner !== 2) return;
    const s = this.mouseSample(uv) || this.last;
    this.owner = -1;
    if (s) this.upEvent.invoke(s);
  }

  private handSample(hand: TrackedHand): BtpPointerSample | null {
    try {
      const p = hand.indexTip.position.add(hand.thumbTip.position).uniformScale(0.5);
      const origin = this.camera ? this.camera.getTransform().getWorldPosition() : p.add(vec3.back());
      const d = p.sub(origin);
      return { point: p, rayOrigin: origin, rayDir: d.length > 1e-4 ? d.normalize() : vec3.forward(), isMouse: false };
    } catch (e) {
      return null;
    }
  }

  private mouseSample(uv: vec2): BtpPointerSample | null {
    if (!this.camera) return null;
    const origin = this.camera.getTransform().getWorldPosition();
    const far = this.camera.screenSpaceToWorldSpace(uv, 200);
    const d = far.sub(origin);
    if (d.length < 1e-4) return null;
    return { point: null, rayOrigin: origin, rayDir: d.normalize(), isMouse: true };
  }
}
