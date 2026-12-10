/**
 * BookPagesCropSelector — plain TS helper (not a @component).
 *
 * Owns: turning user input into a crop rectangle in normalized screen space.
 *   - Specs: pinch with BOTH hands; each pinch point (index/thumb midpoint) is one corner.
 *     Releasing either pinch completes the crop.
 *   - Lens Studio Preview: raw hand events do not fire there, so a mouse drag
 *     (TouchStart/Move/End forwarded by Main) draws the rectangle instead.
 * Expects: Main to call update(dt) every frame and forward touch events in the Editor.
 * Must not: draw anything (Main draws the outline from getActiveRect()), touch the scene,
 *   or throw.
 */

import Event, { PublicApi } from "InteractionKit.lspkg/Utils/Event";
import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData";
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand";
import {
  BookPagesCropRect,
  CROP_CLICK_SIZE_UV,
  CROP_LOST_GRACE_S,
  CROP_MIN_SIZE_UV,
} from "./BookPagesSceneContracts";

const LOG_PREFIX = "[BookPagesCropSelector] ";

export type BookPagesCropRejection = "tooSmall" | "lost";

export class BookPagesCropSelector {
  private camera: Camera | null;
  private isEditor: boolean;
  private enabled = true;
  private startBlocked = false;

  private leftHand: TrackedHand | null = null;
  private rightHand: TrackedHand | null = null;

  private active = false;
  private cornerA: vec2 = vec2.zero();
  private cornerB: vec2 = vec2.zero();
  private lostTime = 0;

  private startedEvent = new Event<void>();
  private completedEvent = new Event<BookPagesCropRect>();
  private rejectedEvent = new Event<BookPagesCropRejection>();
  readonly onCropStarted: PublicApi<void> = this.startedEvent.publicApi();
  readonly onCropCompleted: PublicApi<BookPagesCropRect> = this.completedEvent.publicApi();
  readonly onCropRejected: PublicApi<BookPagesCropRejection> = this.rejectedEvent.publicApi();

  constructor(camera: Camera | null, isEditor: boolean) {
    this.camera = camera;
    this.isEditor = isEditor;
    if (!isEditor) {
      try {
        const hands = HandInputData.getInstance();
        this.leftHand = hands.getHand("left");
        this.rightHand = hands.getHand("right");
      } catch (e) {
        print(LOG_PREFIX + "hand tracking unavailable: " + e);
      }
    }
  }

  /** While disabled, input is ignored and any crop in progress is dropped. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.active = false;
    }
  }

  /**
   * While blocked, a NEW two-hand crop cannot start (one in progress continues). Main blocks it
   * while a one-hand manipulation is well under way, so a steadying second hand does not
   * reframe the book mid-move.
   */
  setStartBlocked(blocked: boolean): void {
    this.startBlocked = blocked;
  }

  /** The rectangle being drawn right now, or null when no crop is in progress. */
  getActiveRect(): BookPagesCropRect | null {
    return this.active ? BookPagesCropSelector.toRect(this.cornerA, this.cornerB) : null;
  }

  // ---------------------------------------------------------------- Specs: two-hand pinch

  update(dt: number): void {
    if (!this.enabled || this.isEditor || !this.camera || !this.leftHand || !this.rightHand) {
      return;
    }
    try {
      const l = this.leftHand;
      const r = this.rightHand;
      const bothTracked = l.isTracked() && r.isTracked();

      if (!this.active) {
        if (!this.startBlocked && bothTracked && l.isPinching() && r.isPinching()) {
          this.cornerA = this.pinchUv(l);
          this.cornerB = this.pinchUv(r);
          this.active = true;
          this.lostTime = 0;
          this.startedEvent.invoke();
        }
        return;
      }

      if (!bothTracked) {
        this.lostTime += dt;
        if (this.lostTime > CROP_LOST_GRACE_S) {
          this.active = false;
          this.rejectedEvent.invoke("lost");
        }
        return;
      }
      this.lostTime = 0;

      if (l.isPinching() && r.isPinching()) {
        this.cornerA = this.pinchUv(l);
        this.cornerB = this.pinchUv(r);
        return;
      }
      // One hand let go: lock the last rectangle both hands agreed on.
      this.finish();
    } catch (e) {
      print(LOG_PREFIX + "hand update error: " + e);
      this.active = false;
    }
  }

  private pinchUv(hand: TrackedHand): vec2 {
    const p = hand.indexTip.position.add(hand.thumbTip.position).uniformScale(0.5);
    return (this.camera as Camera).worldSpaceToScreenSpace(p);
  }

  // ---------------------------------------------------------------- Preview: mouse drag

  touchStart(uv: vec2): void {
    if (!this.enabled || !this.isEditor) return;
    this.cornerA = uv;
    this.cornerB = uv;
    this.active = true;
  }

  touchMove(uv: vec2): void {
    if (!this.enabled || !this.isEditor || !this.active) return;
    const wasClick = this.isClickSized();
    this.cornerB = uv;
    // Announce the crop only once it is clearly a drag, so clicks on the UI stay silent.
    if (wasClick && !this.isClickSized()) {
      this.startedEvent.invoke();
    }
  }

  touchEnd(uv: vec2): void {
    if (!this.enabled || !this.isEditor || !this.active) return;
    this.cornerB = uv;
    if (this.isClickSized()) {
      this.active = false;
      return;
    }
    this.finish();
  }

  // ---------------------------------------------------------------- shared

  private isClickSized(): boolean {
    const r = BookPagesCropSelector.toRect(this.cornerA, this.cornerB);
    return r.max.x - r.min.x < CROP_CLICK_SIZE_UV && r.max.y - r.min.y < CROP_CLICK_SIZE_UV;
  }

  private finish(): void {
    this.active = false;
    const rect = BookPagesCropSelector.toRect(this.cornerA, this.cornerB);
    if (rect.max.x - rect.min.x < CROP_MIN_SIZE_UV || rect.max.y - rect.min.y < CROP_MIN_SIZE_UV) {
      this.rejectedEvent.invoke("tooSmall");
      return;
    }
    this.completedEvent.invoke(rect);
  }

  private static toRect(a: vec2, b: vec2): BookPagesCropRect {
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return {
      min: new vec2(clamp(Math.min(a.x, b.x)), clamp(Math.min(a.y, b.y))),
      max: new vec2(clamp(Math.max(a.x, b.x)), clamp(Math.max(a.y, b.y))),
    };
  }
}
