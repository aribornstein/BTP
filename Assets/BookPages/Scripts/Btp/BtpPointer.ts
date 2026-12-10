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

export interface BtpPointerSample {
  /** Pinch point (hand) — null for a mouse ray. */
  point: vec3 | null;
  /** Ray (mouse): origin and unit direction. For a hand, origin = camera, dir toward the pinch. */
  rayOrigin: vec3;
  rayDir: vec3;
  /** True for the Preview mouse stand-in. */
  isMouse: boolean;
}

export class BtpPointer {
  private camera: Camera | null;
  private isEditor: boolean;
  private enabled = false;

  private hands: TrackedHand[] = [];
  private wasPinching: boolean[] = [false, false];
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

  /** Ends the current gesture without a release (fires onCancel with the last sample). */
  cancel(): void {
    if (this.owner < 0) return;
    this.owner = -1;
    if (this.last) this.cancelEvent.invoke(this.last);
  }

  update(dt: number): void {
    if (!this.enabled || this.hands.length < 2) return;
    const pinching = this.hands.map((h) => {
      try {
        return h.isTracked() && h.isPinching();
      } catch (e) {
        return false;
      }
    });
    if (this.owner < 0) {
      // A two-hand pinch frames the book: never start a manipulation from it.
      const both = pinching[0] && pinching[1];
      for (let i = 0; i < 2 && !both; i++) {
        if (pinching[i] && !this.wasPinching[i]) {
          const s = this.handSample(this.hands[i]);
          if (s) {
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
        const s = this.handSample(hand) || this.last;
        this.owner = -1;
        if (s) this.upEvent.invoke(s);
      } else {
        this.lostTime = 0;
        const s = this.handSample(hand);
        if (s) {
          this.last = s;
          this.moveEvent.invoke(s);
        }
      }
    }
    this.wasPinching = pinching;
  }

  /**
   * Where each tracked hand would pinch (index/thumb midpoint: the same point a pinch grabs
   * with), for the hover cursor. Empty in the Preview.
   */
  hoverPoints(): vec3[] {
    const out: vec3[] = [];
    for (const h of this.hands) {
      try {
        if (h.isTracked()) out.push(h.indexTip.position.add(h.thumbTip.position).uniformScale(0.5));
      } catch (e) {
        // ignore
      }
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
