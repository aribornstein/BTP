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
import {
  BOOK_PAGES_RESET_LABEL,
  BOOK_PAGES_STATUS,
  BookPagesCropRect,
  BookPagesWorldHit,
  EFFECT_SCALE_MAX,
  EFFECT_SCALE_MIN,
  OUTLINE_SCREEN_DEPTH_CM,
  OUTLINE_SCREEN_THICKNESS_CM,
  OUTLINE_TABLE_SECONDS,
  OUTLINE_TABLE_THICKNESS_CM,
  REFERENCE_PAGE_CM,
} from "./BookPagesSceneContracts";

type BookPagesState = "idle" | "framing" | "locating" | "placed";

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

  private camera: Camera | null = null;
  private selector: BookPagesCropSelector = null;
  private projector: BookPagesSurfaceProjector = null;
  private placer: BookPagesEffectPlacer = null;
  private outline: BookPagesOutline = null;

  private state: BookPagesState = "idle";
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

    this.outline = new BookPagesOutline(this.loadOutlineMaterial());

    this.selector = new BookPagesCropSelector(this.camera, this.isEditor);
    this.selector.onCropStarted.add(() => this.onCropStarted());
    this.selector.onCropCompleted.add((rect) => this.onCropCompleted(rect));
    this.selector.onCropRejected.add((why) => this.onCropRejected(why));

    this.applySfxSettings();

    this.uiModule.setActionLabel(BOOK_PAGES_RESET_LABEL);
    this.uiModule.onDetectRequested.add(() => this.reset());
    this.started = true;
    this.pushBusy(false);
    this.setState("idle", this.idleStatus());
  }

  private onUpdate(): void {
    if (!this.started) return;
    const dt = getDeltaTime();
    this.selector.update(dt);
    this.projector.update(dt);
    this.placer.update(dt);
    this.updateOutline(dt);
  }

  private onDestroy(): void {
    if (this.projector) this.projector.stop();
  }

  private onTouch(phase: "start" | "move" | "end", uv: vec2): void {
    if (!this.started || !this.isEditor) return;
    if (phase === "start") this.selector.touchStart(uv);
    else if (phase === "move") this.selector.touchMove(uv);
    else this.selector.touchEnd(uv);
  }

  // ---- Crop flow ----

  private onCropStarted(): void {
    if (this.state === "locating") return;
    this.tableOutlineTimer = 0;
    this.setState("framing", BOOK_PAGES_STATUS.framing);
  }

  private onCropRejected(why: BookPagesCropRejection): void {
    this.setState(
      this.placer.hasPlacement() ? "placed" : "idle",
      why === "tooSmall" ? BOOK_PAGES_STATUS.tooSmall : BOOK_PAGES_STATUS.lost
    );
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
        this.setState(this.placer.hasPlacement() ? "placed" : "idle", BOOK_PAGES_STATUS.failed);
      })
      .then(() => {
        this.lockedRect = null;
        this.selector.setEnabled(true);
        this.pushBusy(false);
      });
  }

  private async placeFromCrop(rect: BookPagesCropRect): Promise<void> {
    const quad = await this.projector.project(rect);
    if (!quad) {
      this.setState(this.placer.hasPlacement() ? "placed" : "idle", BOOK_PAGES_STATUS.failed);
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
    this.placer.hideAll();
    this.stopAudio(this.fireLoopAudio);
    this.tableOutlineTimer = 0;
    this.outline.hide();
    this.setState("idle", this.idleStatus());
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

  private setState(next: BookPagesState, status: string): void {
    this.state = next;
    this.pushStatus(status);
    this.pushResetEnabled();
  }

  private pushStatus(text: string): void {
    if (!this.started) return;
    try {
      this.uiModule.setStatus(text);
    } catch (e) {
      print("[BookPagesMain] setStatus failed: " + e);
    }
  }

  private pushResetEnabled(): void {
    if (!this.started) return;
    try {
      this.uiModule.setDetectEnabled(this.state === "placed");
    } catch (e) {
      print("[BookPagesMain] reset button update failed: " + e);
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
