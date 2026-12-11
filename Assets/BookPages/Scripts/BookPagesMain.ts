/**
 * BookPagesMain — entry @component on BookPagesMainRoot (top of the hierarchy).
 *
 * Owns: lifecycle, the state machine (idle / framing / locating / placed), SFX playback,
 * the crop outline visual, and the UI wiring. Coordinates
 *   CropSelector (user frames the book) -> SurfaceProjector (crop onto the table)
 *   -> computeBookLayout (split into two pages) -> EffectPlacer (fire + ice).
 * Fully on-device: no network, no AI service.
 * Expects @inputs: uiModule (BookPagesUI), fireEffect / iceEffect (SceneObjects),
 * cameraObject (scene Camera, optional: auto-found), three optional AudioComponents.
 * Must not: build UI (no Text / UIKit here), call sibling components from onAwake, or throw
 * out of the placement flow.
 */
import { BookPagesUI } from "./BookPagesUI";
import { BookPagesEffectPlacer } from "./BookPagesEffectPlacer";
import { BookPagesCropSelector, BookPagesCropRejection } from "./BookPagesCropSelector";
import { BookPagesSurfaceProjector } from "./BookPagesSurfaceProjector";
import { BookPagesOutline } from "./BookPagesOutline";
import { BookPagesEdgeSnap } from "./BookPagesEdgeSnap";
import type { BookHandSample } from "./BookPagesEdgeSnap";
import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData";
import { BookPoseModelTracking } from "./BookPoseModelTracking";
import type { Level } from "./Btp/BtpEngine";

/** Status while the placed book is out of the camera's view (tracking keeps looking). */
const TRACKING_LOST_HINT = "Lost the book - bring it back into view";
/**
 * Following the book after placement (continuous tracking). Off: the book is detected when it is
 * framed (page edges, spine, surface depth), the book model then finds the real book inside the
 * crop and the overlay settles onto it, and from then on it stays where it was placed (the model
 * is stopped). In the editor, which has no model, placement is one-shot.
 */
const TRACKING_ENABLED = false;

/** Development only: the spread the book opens on (0 = spread I). Must be 0 when shipped. */
const DEV_START_LEVEL: Level = 0;
import { BtpBook } from "./Btp/BtpBook";
import {
  BOOK_PAGES_RESET_LABEL,
  BOOK_PAGES_RESTART_LABEL,
  BOOK_PAGES_STATUS,
  BookPagesCropRect,
  BookPagesSurfaceQuad,
  BookPagesWorldHit,
  EFFECT_SCALE_MAX,
  EFFECT_SCALE_MIN,
  OUTLINE_SCREEN_DEPTH_CM,
  OUTLINE_SCREEN_THICKNESS_CM,
  OUTLINE_TABLE_SECONDS,
  OUTLINE_TABLE_THICKNESS_CM,
  REFERENCE_PAGE_CM,
} from "./BookPagesSceneContracts";

/** Longest frame the book's animations step through at once (s). */
const MAX_ANIM_DT = 1 / 20;

type BookPagesState = "idle" | "framing" | "locating" | "placed";

/** Crop corners that must hit a real surface before the book locks in place. */
const SURFACE_LOCK_HITS = 3;

@component
export class BookPagesMain extends BaseScriptComponent {
  // ---- References (wired by bootstrap) ----
  @input
  @hint("BookPagesUI ScriptComponent on BookPagesUIRoot")
  uiModule: BookPagesUI;

  @input
  @hint("FirePageEffect SceneObject (hidden until the book is framed)")
  fireEffect: SceneObject;

  @input
  @hint("IcePageEffect SceneObject (hidden until the book is framed)")
  iceEffect: SceneObject;

  @input
  @allowUndefined
  @hint("Scene Camera object; auto-found when empty")
  cameraObject: SceneObject;

  @input
  @allowUndefined
  @hint("Typeface for the words drawn on the book: titles, hints and messages (optional; the menu keeps its own)")
  bookFont: Font;

  @input
  @allowUndefined
  @hint("Looping fire crackle (optional)")
  fireLoopAudio: AudioComponent;

  @input
  @allowUndefined
  @hint("Ice shimmer one-shot (optional)")
  iceShimmerAudio: AudioComponent;

  @input
  @allowUndefined
  @hint("Placement confirmation chime (optional)")
  detectChimeAudio: AudioComponent;

  // ---- Settings ----
  @input
  @hint("Map the Between Two Pages spreads onto the framed book (off: the fire/ice proof of concept)")
  useSpreads: boolean = true;

  @input
  @hint("Fire on the left page and ice on the right (off swaps them)")
  fireOnLeftPage: boolean = true;

  @input
  @widget(new SliderWidget(0, 5, 0.1))
  @hint("Lift above the page surface (cm)")
  surfaceOffsetCm: number = 0.5;

  @input
  @widget(new SliderWidget(1, 20, 0.5))
  @hint("Effect glide speed when the book is framed again")
  followSmoothing: number = 6;

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Volume applied to all SFX")
  sfxVolume: number = 0.7;

  @input
  @hint("Keep correcting the placed book from the live camera (off: one-shot snap only)")
  continuousTracking: boolean = true;

  @input
  @widget(new SliderWidget(5, 30, 1))
  @hint("Camera frames read per second for tracking")
  trackingHz: number = 15;

  @input
  @widget(new SliderWidget(1, 30, 0.5))
  @hint("How fast the book glides to its tracked position (1/s)")
  trackingFollowSpeed: number = 10;

  @input
  @hint("Log tracker state changes")
  trackingDebug: boolean = false;

  @input
  @allowUndefined
  @hint("Book keypoint model (Assets/BookPages/ML/bookpose_256.onnx); empty = classic tracker")
  bookPoseModel: MLAsset;

  @input
  @hint("Track the placed book with the keypoint model when it is set (edge tracker stays the fallback)")
  useMLTracking: boolean = true;

  @input
  @allowUndefined
  @hint("Microphone for the blow on the pipe in the ending (optional; pinching the bowl works without)")
  micAudioTrack: AudioTrackAsset;

  private camera: Camera | null = null;
  private selector: BookPagesCropSelector = null;
  private projector: BookPagesSurfaceProjector = null;
  private edgeSnap: BookPagesEdgeSnap = null;
  private placer: BookPagesEffectPlacer = null;
  private outline: BookPagesOutline = null;
  private book: BtpBook = null;
  private touchOwner: "none" | "book" | "crop" = "none";

  private state: BookPagesState = "idle";
  /**
   * The spreads book sits on a real surface (3+ of the crop's corners hit it, not an estimate):
   * framing is then done until Reset.
   */
  private placedOnSurface = false;
  /** placedOnSurface of a book lifted by Reset, restored with it if the reframe fails. */
  private liftedOnSurface = false;
  private isEditor = false;
  private started = false;
  private refsValid = false;

  private lockedRect: BookPagesCropRect | null = null;
  private screenOutlineShown = false;
  private tableOutlineTimer = 0;

  onAwake(): void {
    // Own-field work only: validate wiring and bind lifecycle events.
    this.refsValid = this.validateRefs();
    this.createEvent("OnStartEvent").bind(() => this.onStart());
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    this.createEvent("OnDestroyEvent").bind(() => this.onDestroy());
    // Preview stand-in for the two-hand pinch: drag a box with the mouse.
    this.createEvent("TouchStartEvent").bind((e) => this.onTouch("start", e.getTouchPosition()));
    this.createEvent("TouchMoveEvent").bind((e) => this.onTouch("move", e.getTouchPosition()));
    this.createEvent("TouchEndEvent").bind((e) => this.onTouch("end", e.getTouchPosition()));
  }

  private validateRefs(): boolean {
    const missing: string[] = [];
    if (!this.uiModule) missing.push("uiModule");
    if (!this.fireEffect || isNull(this.fireEffect)) missing.push("fireEffect");
    if (!this.iceEffect || isNull(this.iceEffect)) missing.push("iceEffect");
    if (missing.length > 0) {
      print("[BookPagesMain] required @input not wired: " + missing.join(", ") + ". Check bootstrap wiring.");
      return false;
    }
    return true;
  }

  private onStart(): void {
    if (!this.refsValid) return;
    try {
      this.isEditor = global.deviceInfoSystem.isEditor();
    } catch (e) {
      this.isEditor = false;
    }
    this.camera = this.findCamera();
    const camTransform = this.camera ? this.camera.getSceneObject().getTransform() : null;

    this.placer = new BookPagesEffectPlacer(this.fireEffect, this.iceEffect, camTransform, {
      onFireShown: () => {},
      onIceShown: () => this.playOnce(this.iceShimmerAudio),
    });
    this.placer.setSmoothing(this.followSmoothing);
    // Never show the effects before a book is framed, whatever the scene's saved state.
    this.placer.hideAll();

    this.projector = new BookPagesSurfaceProjector(this.camera);
    this.projector.start();
    this.edgeSnap = new BookPagesEdgeSnap(this.camera, this.isEditor, {
      continuousTracking: this.continuousTracking,
      followBook: TRACKING_ENABLED,
      trackingHz: this.trackingHz,
      followSpeed: this.trackingFollowSpeed,
      debugTelemetry: this.trackingDebug,
    });
    this.edgeSnap.onAnchorUpdated = (q) => this.onAnchorMoved(q);
    this.edgeSnap.onTrackingLost = () => this.showTrackingHint(true);
    this.edgeSnap.onTrackingFound = () => this.showTrackingHint(false);
    // A hand grabbing a piece or turning the page covers the book: hold the pose meanwhile.
    this.edgeSnap.holdPose = () => !!this.book && this.state === "placed" && this.book.isDragging;
    this.edgeSnap.hands = () => this.handSamples();
    this.setUpModelTracking();

    const glowBase = this.loadOutlineMaterial();
    this.outline = new BookPagesOutline(glowBase);

    // The spreads (about 60 objects and six sounds) exist only when they are in use.
    if (this.useSpreads) {
      this.book = new BtpBook(this.camera, this.isEditor, glowBase, this.sfxVolume, {
        onStatus: (text) => this.pushStatus(text),
      });
      if (this.micAudioTrack) this.book.setMicTrack(this.micAudioTrack);
      else print("[BtpEnding] micAudioTrack is not assigned on BookPagesMain: the ending's blow on the pipe will use the pinch-the-bowl fallback only (assign Assets/BookPages/BtpMicrophone.micaudio).");
      if (this.bookFont) this.book.setFont(this.bookFont);
      // Development only: open on a later spread (index 0 = spread I). Ships at 0.
      if (DEV_START_LEVEL > 0) this.book.setLevel(DEV_START_LEVEL);
    }

    this.selector = new BookPagesCropSelector(this.camera, this.isEditor);
    this.selector.onCropStarted.add(() => this.onCropStarted());
    this.selector.onCropCompleted.add((rect) => this.onCropCompleted(rect));
    this.selector.onCropRejected.add((why) => this.onCropRejected(why));

    this.applySfxSettings();

    this.uiModule.setActionLabel(this.useSpreads ? BOOK_PAGES_RESTART_LABEL : BOOK_PAGES_RESET_LABEL);
    this.uiModule.onDetectRequested.add(() => this.reset());
    this.uiModule.onHint.add(() => this.onHintRequested());
    this.uiModule.onRestartSpread.add(() => this.onRestartSpreadRequested());
    this.uiModule.onReframe.add(() => this.onReframeRequested());
    this.uiModule.onToggleNoBook.add(() => this.onToggleNoBook());
    this.started = true;
    this.pushBusy(false);
    this.setState("idle", this.idleStatus());
  }

  private onUpdate(): void {
    if (!this.started) return;
    const dt = getDeltaTime();
    // Only while the book can still be framed (before placement, or after an estimate): a
    // one-hand grab that a second hand joins within 0.25 s becomes a crop (onCropStarted
    // cancels the grab); after that the grab owns the hands until it is released.
    if (this.book) this.selector.setStartBlocked(this.book.isDragging && this.book.dragAge > 0.25);
    this.selector.update(dt);
    this.projector.update(dt);
    this.edgeSnap.update(dt);
    this.placer.update(dt);
    // Animations step at most 1/20 s: a hitch (a spread being built) slows them for a frame
    // instead of skipping a fade or flinging an eased bird. Tracking and timeouts use real time.
    if (this.playWithoutBook && this.book && this.virtualQuad) {
      if (this.book.isPlaced) this.book.updatePose(this.virtualQuad);
      else this.book.place(this.virtualQuad);
    }
    if (this.book) this.book.update(Math.min(dt, MAX_ANIM_DT));
    // Once the book is down the menu stays put behind it; before that it follows the head.
    if (this.uiModule) this.uiModule.setAnchor(this.book && this.book.isPlaced ? this.book.menuAnchor() : null);
    this.pushResetHidden();
    this.updateOutline(dt);
  }

  /**
   * Optional SnapML tracking: with a Book Pose Model assigned, an MLComponent is created on this
   * object (once EdgeSnap has the camera) and its detections lead the tracker, the edge detector
   * behind them. Anything missing or failing leaves the classic tracker exactly as it was.
   */
  /** The tracked hands, for carrying the book while the tracker's model cannot see it. */
  private handSamples(): (BookHandSample | null)[] {
    const out: (BookHandSample | null)[] = [];
    const hands = HandInputData.getInstance();
    for (const side of ["left", "right"] as const) {
      const h = hands.getHand(side);
      const palm = h && h.isTracked() ? h.getPalmCenter() : null;
      if (!h || !palm) { out.push(null); continue; }
      out.push({ pos: palm, dir: h.middleKnuckle.position.sub(h.wrist.position), busy: h.isPinching() });
    }
    return out;
  }

  private setUpModelTracking(): void {
    if (!this.useMLTracking || !this.continuousTracking) return;
    if (!this.bookPoseModel || isNull(this.bookPoseModel)) {
      print("[BookPagesMain] no Book Pose Model assigned: classic edge tracker");
      return;
    }
    try {
      const model = new BookPoseModelTracking(this.getSceneObject(), this.bookPoseModel);
      this.edgeSnap.setTrackerModel(model);
      print("[BookPagesMain] Book Pose Model assigned: ML tracking with edge fallback");
    } catch (e) {
      print("[BookPagesMain] ML tracking unavailable, classic edge tracker: " + e);
    }
  }

  /**
   * The tracker moved the anchor: re-pose the book only (no gesture cancel, status, cue reset or
   * log; BtpBook.updatePose applies its own deadband). place() stays for initial placement.
   */
  private onAnchorMoved(q: BookPagesSurfaceQuad): void {
    if (!this.book || this.state !== "placed" || this.playWithoutBook) return;
    this.book.updatePose(q);
  }

  private onDestroy(): void {
    if (this.edgeSnap) this.edgeSnap.stopTracking();
    if (this.projector) this.projector.stop();
    if (this.book) this.book.destroy();
  }

  /** "placed" once anything is on the table, otherwise "idle". */
  private settledState(): BookPagesState {
    return this.placer.hasPlacement() || (this.book && this.book.isPlaced) ? "placed" : "idle";
  }

  /**
   * The spreads book is framed once: once placed (on a seen surface or at an estimate), hands
   * only play with it; only the Reset button frames it again.
   */
  private get bookLocked(): boolean {
    return this.useSpreads && !!this.book && this.book.isPlaced;
  }

  private onTouch(phase: "start" | "move" | "end", uv: vec2): void {
    if (!this.started || !this.isEditor) return;
    // A drag that starts on a book object manipulates it; before the book is placed it frames it.
    if (phase === "start") {
      if (this.book && this.state === "placed" && this.book.touchStart(uv)) {
        this.touchOwner = "book";
        return;
      }
      if (this.bookLocked) {
        this.touchOwner = "none";
        return;
      }
      this.touchOwner = "crop";
      this.selector.touchStart(uv);
      return;
    }
    if (this.touchOwner === "book") {
      if (!this.book) return;
      if (phase === "move") this.book.touchMove(uv);
      else this.book.touchEnd(uv);
    } else if (this.touchOwner === "crop") {
      if (phase === "move") this.selector.touchMove(uv);
      else this.selector.touchEnd(uv);
    }
    if (phase === "end") this.touchOwner = "none";
  }

  // ---- Crop flow ----

  private onCropStarted(): void {
    if (this.state === "locating") return;
    // Two hands now frame the book: a one-hand grab that began a moment ago is undone.
    if (this.book) this.book.cancelGesture();
    // Start the camera now so a frame is ready to find the book's edges when the crop ends.
    if (this.useSpreads) {
      this.edgeSnap.stopTracking();
      this.edgeSnap.warmUp();
    }
    this.tableOutlineTimer = 0;
    this.setState("framing", BOOK_PAGES_STATUS.framing);
  }

  private onCropRejected(why: BookPagesCropRejection): void {
    const status = why === "tooSmall" ? BOOK_PAGES_STATUS.tooSmall : BOOK_PAGES_STATUS.lost;
    if (this.restoreLiftedBook(status)) {
      this.selector.setEnabled(!this.bookLocked);
      return;
    }
    this.setState(this.settledState(), status);
  }

  /**
   * A reframe after Reset failed: put the lifted book back where it was, saying why the new
   * frame did not take. False when no book is lifted.
   */
  private restoreLiftedBook(why: string): boolean {
    if (!this.useSpreads || !this.book || !this.book.isLifted) return false;
    this.book.unlift();
    print("[BookPagesMain] reframe failed (" + why + "): book kept where it was");
    this.placedOnSurface = this.liftedOnSurface;
    this.setState("placed", why + ". " + BOOK_PAGES_STATUS.keptOld);
    return true;
  }

  private onCropCompleted(rect: BookPagesCropRect): void {
    if (this.state === "locating") return;
    this.lockedRect = rect;
    this.setState("locating", BOOK_PAGES_STATUS.locating);
    this.selector.setEnabled(false);
    this.pushBusy(true);
    this.placeFromCrop(rect)
      .catch((e) => {
        print("[BookPagesMain] placement error: " + e);
        if (!this.restoreLiftedBook(BOOK_PAGES_STATUS.failed)) this.setState(this.settledState(), BOOK_PAGES_STATUS.failed);
      })
      .then(() => {
        this.lockedRect = null;
        // Once the spreads book is placed it stays: no further crops (two hands are free to play).
        this.selector.setEnabled(!this.bookLocked);
        this.pushBusy(false);
      });
  }

  private async placeFromCrop(rect: BookPagesCropRect): Promise<void> {
    let quad = await this.projector.project(rect);
    // Snap the framed box to the real book's edges and spine seen by the camera.
    if (quad && this.useSpreads) quad = await this.edgeSnap.refine(quad);
    if (!quad) {
      if (!this.restoreLiftedBook(BOOK_PAGES_STATUS.failed)) this.setState(this.settledState(), BOOK_PAGES_STATUS.failed);
      return;
    }
    if (this.useSpreads && this.book) {
      if (!this.book.place(quad)) {
        const r = this.book.refusedReason;
        const why = r === "shape" ? BOOK_PAGES_STATUS.badShape : r === "noView" ? BOOK_PAGES_STATUS.failed : BOOK_PAGES_STATUS.tooSmall;
        if (!this.restoreLiftedBook(why)) this.setState(this.settledState(), why);
        return;
      }
      // One or two hits fit a plane whose tilt is a guess: the player is told so (it still locks).
      this.placedOnSurface = quad.hitCount >= SURFACE_LOCK_HITS;
      this.placer.hideAll();
      // The book draws its own page outline and plays its own reveal.
      this.outline.hide();
      this.tableOutlineTimer = 0;
      this.setState("placed", null);
      this.edgeSnap.beginTracking(quad);
      // Said after place(), whose goal line would otherwise replace it straight away.
      if (!this.placedOnSurface && !this.isEditor) this.pushStatus(BOOK_PAGES_STATUS.placedEstimate);
      return;
    }
    const layout = BookPagesSurfaceProjector.computeBookLayout(quad);
    const fireHit: BookPagesWorldHit = this.fireOnLeftPage ? layout.left : layout.right;
    const iceHit: BookPagesWorldHit = this.fireOnLeftPage ? layout.right : layout.left;
    const scale = Math.min(EFFECT_SCALE_MAX, Math.max(EFFECT_SCALE_MIN, layout.pageWidthCm / REFERENCE_PAGE_CM));
    print(
      "[BookPagesMain] book framed: page " + layout.pageWidthCm.toFixed(1) + " x " +
        layout.pageHeightCm.toFixed(1) + " cm, effect scale " + scale.toFixed(2) +
        ", surface hits " + quad.hitCount + "/4"
    );

    this.placer.setSmoothing(this.followSmoothing);
    this.placer.setEffectScale(scale);
    this.placer.setTargets(fireHit, iceHit, this.surfaceOffsetCm);

    if (this.camera) {
      this.outline.showQuad(quad.corners, this.camera.getTransform().getWorldPosition(), OUTLINE_TABLE_THICKNESS_CM);
      this.tableOutlineTimer = OUTLINE_TABLE_SECONDS;
    }
    this.playOnce(this.detectChimeAudio);
    this.playLoop(this.fireLoopAudio);

    let status = this.fireOnLeftPage ? BOOK_PAGES_STATUS.placed : BOOK_PAGES_STATUS.placedSwapped;
    if (quad.hitCount === 0 && !this.isEditor) status = BOOK_PAGES_STATUS.placedEstimate;
    this.setState("placed", status);
  }

  private reset(): void {
    if (!this.started || this.state === "locating") return;
    if (this.useSpreads) {
      // Frame the book again and restart the current spread (its keepsake stays). The book is
      // hidden meanwhile; if the new frame fails it comes back where it was.
      if (this.book && this.book.isPlaced) {
        this.book.restart();
        this.book.lift();
        this.liftedOnSurface = this.placedOnSurface;
        this.placedOnSurface = false;
        this.tableOutlineTimer = 0;
        this.outline.hide();
        this.selector.setEnabled(true);
        this.setState("idle", this.isEditor ? BOOK_PAGES_STATUS.reframeEditor : BOOK_PAGES_STATUS.reframe);
      } else {
        this.pushStatus(this.idleStatus());
      }
      return;
    }
    this.placer.hideAll();
    this.stopAudio(this.fireLoopAudio);
    this.tableOutlineTimer = 0;
    this.outline.hide();
    this.setState("idle", this.idleStatus());
  }

  // ---- Recovery controls ----

  private playWithoutBook = false;
  private virtualQuad: BookPagesSurfaceQuad | null = null;

  private onHintRequested(): void {
    const b = this.book as any;
    if (b && typeof b.requestHint === "function") {
      try {
        b.requestHint();
      } catch (e) {
        print("[BookPagesMain] hint failed: " + e);
      }
    } else {
      this.pushStatus("No hint available right now");
    }
  }

  private onRestartSpreadRequested(): void {
    const b = this.book as any;
    if (!b) return;
    try {
      if (typeof b.restartCurrentSpread === "function") b.restartCurrentSpread();
      else b.restart();
    } catch (e) {
      print("[BookPagesMain] restart spread failed: " + e);
    }
  }

  private onReframeRequested(): void {
    if (!this.started || this.state === "locating") return;
    if (this.playWithoutBook) this.setPlayWithoutBook(false);
    else this.reset();
  }

  private onToggleNoBook(): void {
    if (!this.started || !this.useSpreads || !this.book || this.state === "locating") return;
    this.setPlayWithoutBook(!this.playWithoutBook);
  }

  private setPlayWithoutBook(on: boolean): void {
    if (on === this.playWithoutBook) return;
    this.playWithoutBook = on;
    try {
      this.uiModule.setNoBookActive(on);
    } catch (e) {}
    if (on) {
      this.virtualQuad = this.makeVirtualQuad();
      if (!this.virtualQuad) {
        this.playWithoutBook = false;
        try {
          this.uiModule.setNoBookActive(false);
        } catch (e) {}
        return;
      }
      this.edgeSnap.stopTracking();
      this.selector.setEnabled(false);
      if (this.book.isLifted) this.book.unlift();
      this.placedOnSurface = true;
      this.placer.hideAll();
      this.outline.hide();
      this.tableOutlineTimer = 0;
      if (this.book.isPlaced) this.book.updatePose(this.virtualQuad);
      else this.book.place(this.virtualQuad);
      this.setState("placed", "Playing without a book");
      return;
    }
    // Back to a physical book: re-prompt framing.
    this.virtualQuad = null;
    this.placedOnSurface = false;
    if (this.book && this.book.isPlaced) {
      if (!this.book.isLifted) this.book.lift();
      this.liftedOnSurface = false;
    }
    this.outline.hide();
    this.selector.setEnabled(true);
    this.setState("idle", this.isEditor ? BOOK_PAGES_STATUS.reframeEditor : BOOK_PAGES_STATUS.reframe);
  }

  /** A 36x24 cm virtual book ~55 cm ahead of the camera, top edge tipped away from the viewer. */
  private makeVirtualQuad(): BookPagesSurfaceQuad | null {
    if (!this.camera) return null;
    const t = this.camera.getSceneObject().getTransform();
    const pos = t.getWorldPosition();
    let fwd = t.back.uniformScale(-1);
    fwd = new vec3(fwd.x, 0, fwd.z);
    if (fwd.length < 1e-4) fwd = new vec3(0, 0, -1);
    fwd = fwd.normalize();
    const worldUp = vec3.up();
    const right = fwd.cross(worldUp).normalize();
    const tilt = (50 * Math.PI) / 180; // from vertical toward lying flat
    const up = worldUp.uniformScale(Math.cos(tilt)).add(fwd.uniformScale(Math.sin(tilt))).normalize();
    const normal = right.cross(up).normalize();
    const c = pos.add(fwd.uniformScale(55)).add(new vec3(0, -8, 0));
    const hw = right.uniformScale(18);
    const hh = up.uniformScale(12);
    return {
      corners: [c.sub(hw).add(hh), c.add(hw).add(hh), c.add(hw).sub(hh), c.sub(hw).sub(hh)],
      normal,
      hitCount: 4,
    };
  }

  // ---- Outline ----

  private updateOutline(dt: number): void {
    const rect = this.selector.getActiveRect() || (this.state === "locating" ? this.lockedRect : null);
    if (rect && this.camera) {
      this.outline.showScreenRect(this.camera, rect, OUTLINE_SCREEN_DEPTH_CM, OUTLINE_SCREEN_THICKNESS_CM);
      this.screenOutlineShown = true;
      return;
    }
    if (this.screenOutlineShown) {
      this.screenOutlineShown = false;
      if (this.tableOutlineTimer <= 0) this.outline.hide();
    }
    if (this.tableOutlineTimer > 0) {
      this.tableOutlineTimer -= dt;
      if (this.tableOutlineTimer <= 0) this.outline.hide();
    }
  }

  private loadOutlineMaterial(): Material | null {
    try {
      return requireAsset("../Materials/BookPagesIceAdditive.mat") as Material;
    } catch (e) {
      print("[BookPagesMain] outline material not found: " + e);
      return null;
    }
  }

  // ---- State + UI push (guarded: never paints before OnStart) ----

  private idleStatus(): string {
    return this.isEditor ? BOOK_PAGES_STATUS.idleEditor : BOOK_PAGES_STATUS.idle;
  }

  private setState(next: BookPagesState, status: string | null): void {
    this.state = next;
    this.trackingHint = false;
    if (status !== null) this.pushStatus(status);
    this.pushResetEnabled();
  }

  /** Last status the game asked for (shown again when the lost-book hint ends). */
  private lastStatus = "";
  /** The lost-book hint is showing (other status updates wait behind it). */
  private trackingHint = false;

  private pushStatus(text: string): void {
    this.lastStatus = text;
    if (!this.trackingHint) this.sendStatus(text);
  }

  private sendStatus(text: string): void {
    if (!this.started) return;
    try {
      this.uiModule.setStatus(text);
    } catch (e) {
      print("[BookPagesMain] setStatus failed: " + e);
    }
  }

  /** Book out of sight while placed: ask for it; found again: back to the game's own status. */
  private showTrackingHint(on: boolean): void {
    if (on && this.state !== "placed") return;
    if (on === this.trackingHint) return;
    this.trackingHint = on;
    this.sendStatus(on ? TRACKING_LOST_HINT : this.lastStatus);
  }

  private pushResetEnabled(): void {
    if (!this.started) return;
    try {
      this.uiModule.setDetectEnabled(this.state === "placed");
    } catch (e) {
      print("[BookPagesMain] reset button update failed: " + e);
    }
  }

  /** The won book's ending hides the whole panel (it would sit across the ending's view and
   *  repeat its lines); Read again, Close, a page turn or a restart bring it back. */
  private resetHiddenSent = false;
  private pushResetHidden(): void {
    const hidden = !!this.book && this.book.resetHidden;
    if (hidden === this.resetHiddenSent) return;
    this.resetHiddenSent = hidden;
    try {
      this.uiModule.setActionHidden(hidden);
      this.uiModule.setPanelHidden(hidden);
    } catch (e) {
      print("[BookPagesMain] panel hide update failed: " + e);
    }
  }

  private pushBusy(busy: boolean): void {
    if (!this.started) return;
    try {
      this.uiModule.setBusy(busy);
    } catch (e) {
      print("[BookPagesMain] UI busy update failed: " + e);
    }
  }

  // ---- Audio (all optional) ----

  private applySfxSettings(): void {
    const all = [this.fireLoopAudio, this.iceShimmerAudio, this.detectChimeAudio];
    for (const a of all) {
      if (!a || isNull(a)) continue;
      a.volume = this.sfxVolume;
    }
    if (this.detectChimeAudio && !isNull(this.detectChimeAudio)) {
      this.detectChimeAudio.playbackMode = Audio.PlaybackMode.LowLatency;
    }
  }

  private playOnce(audio: AudioComponent): void {
    if (!audio || isNull(audio) || !audio.audioTrack) return;
    try {
      audio.volume = this.sfxVolume;
      audio.play(1);
    } catch (e) {
      print("[BookPagesMain] SFX play failed: " + e);
    }
  }

  private playLoop(audio: AudioComponent): void {
    if (!audio || isNull(audio) || !audio.audioTrack) return;
    try {
      if (audio.isPlaying()) return;
      audio.volume = this.sfxVolume;
      audio.play(-1);
    } catch (e) {
      print("[BookPagesMain] SFX loop failed: " + e);
    }
  }

  private stopAudio(audio: AudioComponent): void {
    if (!audio || isNull(audio)) return;
    try {
      if (audio.isPlaying()) audio.stop(false);
    } catch (e) {
      print("[BookPagesMain] SFX stop failed: " + e);
    }
  }

  // ---- Camera lookup ----

  private findCamera(): Camera | null {
    if (this.cameraObject && !isNull(this.cameraObject)) {
      const c = this.cameraObject.getComponent("Component.Camera") as Camera;
      if (c) return c;
    }
    for (let i = 0; i < global.scene.getRootObjectsCount(); i++) {
      const found = this.searchCamera(global.scene.getRootObject(i));
      if (found) return found;
    }
    print("[BookPagesMain] no Camera found; framing disabled.");
    return null;
  }

  private searchCamera(obj: SceneObject): Camera | null {
    const c = obj.getComponent("Component.Camera") as Camera;
    if (c) return c;
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      const found = this.searchCamera(obj.getChild(i));
      if (found) return found;
    }
    return null;
  }
}
