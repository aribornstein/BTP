/**
 * BookPagesMain — entry @component on BookPagesMainRoot (top of the hierarchy).
 *
 * Owns: lifecycle, the detection state machine (idle / detecting / found / notFound),
 * the RSG token guard, SFX playback, and the UI wiring (subscribes onDetectRequested and
 * pushes status / button state). Coordinates DepthCache -> Detector -> EffectPlacer.
 * Expects @inputs: uiModule (BookPagesUI), fireEffect / iceEffect (SceneObjects),
 * cameraObject (scene Camera, optional: auto-found), three optional AudioComponents.
 * Must not: build UI (no Text / UIKit here), call sibling components from onAwake, or throw
 * out of the detection flow.
 */
import { BookPagesUI } from "./BookPagesUI";
import { BookPagesDepthCache } from "./BookPagesDepthCache";
import { BookPagesDetector } from "./BookPagesDetector";
import { BookPagesEffectPlacer } from "./BookPagesEffectPlacer";
import {
  BOOK_PAGES_DEFAULT_MODEL,
  BOOK_PAGES_DEFAULT_PROMPT,
  BOOK_PAGES_STATUS,
  BookPagesDetection,
  BookPagesWorldHit,
} from "./BookPagesSceneContracts";

type BookPagesState = "idle" | "detecting" | "found" | "notFound";

@component
export class BookPagesMain extends BaseScriptComponent {
  // ---- References (wired by bootstrap) ----
  @input
  @hint("BookPagesUI ScriptComponent on BookPagesUIRoot")
  uiModule: BookPagesUI;

  @input
  @hint("FirePageEffect SceneObject (disabled until the first detection)")
  fireEffect: SceneObject;

  @input
  @hint("IcePageEffect SceneObject (disabled until the first detection)")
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
  @hint("Detect confirmation chime (optional)")
  detectChimeAudio: AudioComponent;

  // ---- Settings ----
  @input
  @widget(new TextAreaWidget())
  @hint("Gemini prompt for the open book's left and right page centers")
  detectionPrompt: string = BOOK_PAGES_DEFAULT_PROMPT;

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("gemini-2.5-flash", "gemini-2.5-flash")]))
  @hint("Gemini model used through Remote Service Gateway")
  geminiModel: string = BOOK_PAGES_DEFAULT_MODEL;

  @input
  @hint("Fire on the left page and ice on the right (off swaps them)")
  fireOnLeftPage: boolean = true;

  @input
  @widget(new SliderWidget(0, 5, 0.1))
  @hint("Lift above the page surface (cm)")
  surfaceOffsetCm: number = 0.5;

  @input
  @widget(new SliderWidget(1, 20, 0.5))
  @hint("Effect lerp speed when re-detecting")
  followSmoothing: number = 6;

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Volume applied to all SFX")
  sfxVolume: number = 0.7;

  private depthCache: BookPagesDepthCache = null;
  private detector: BookPagesDetector = null;
  private placer: BookPagesEffectPlacer = null;
  private state: BookPagesState = "idle";
  private started = false;
  private refsValid = false;

  onAwake(): void {
    // Own-field work only: validate wiring and bind lifecycle events.
    this.refsValid = this.validateRefs();
    this.createEvent("OnStartEvent").bind(() => this.onStart());
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    this.createEvent("OnDestroyEvent").bind(() => this.onDestroy());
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
    const camera = this.findCamera();
    const camTransform = camera ? camera.getSceneObject().getTransform() : null;

    this.depthCache = new BookPagesDepthCache(camera);
    this.depthCache.start();
    this.detector = new BookPagesDetector(this.geminiModel, this.detectionPrompt);
    this.placer = new BookPagesEffectPlacer(this.fireEffect, this.iceEffect, camTransform, {
      onFireShown: () => this.playLoop(this.fireLoopAudio),
      onIceShown: () => this.playOnce(this.iceShimmerAudio),
    });
    this.placer.setSmoothing(this.followSmoothing);

    this.applySfxSettings();

    this.uiModule.onDetectRequested.add(() => this.onDetectRequested());
    this.started = true;
    this.setState("idle", BOOK_PAGES_STATUS.idle);
    if (!BookPagesDetector.hasGoogleToken()) {
      print("[BookPagesMain] Google RSG token is missing or a placeholder; detection will be refused until it is set.");
      this.pushStatus(BOOK_PAGES_STATUS.tokenMissing);
    }
  }

  private onUpdate(): void {
    if (!this.started || !this.placer) return;
    this.placer.update(getDeltaTime());
  }

  private onDestroy(): void {
    if (this.depthCache) this.depthCache.stop();
  }

  // ---- Detection flow ----

  private onDetectRequested(): void {
    if (!this.started || this.state === "detecting") return;
    if (!BookPagesDetector.hasGoogleToken()) {
      print("[BookPagesMain] Detect refused: Google RSG token missing on RemoteServiceGatewayCredentials.");
      this.pushStatus(BOOK_PAGES_STATUS.tokenMissing);
      return;
    }
    this.runDetection().catch((e) => {
      print("[BookPagesMain] detection flow error: " + e);
      this.finishDetection("notFound", BOOK_PAGES_STATUS.requestFailed);
    });
  }

  private async runDetection(): Promise<void> {
    this.setState("detecting", BOOK_PAGES_STATUS.detecting);
    this.pushBusy(true);

    const id = this.depthCache.snapshot();
    if (id === null) {
      this.finishDetection("notFound", BOOK_PAGES_STATUS.cameraNotReady);
      return;
    }
    try {
      const texture = this.depthCache.getSnapshotTexture(id);
      if (!texture) {
        this.finishDetection("notFound", BOOK_PAGES_STATUS.cameraNotReady);
        return;
      }
      this.detector.setModel(this.geminiModel);
      this.detector.setPrompt(this.detectionPrompt);
      const result: BookPagesDetection = await this.detector.detect(texture);

      if (result.outcome === "error") {
        const status = result.message === "token missing" ? BOOK_PAGES_STATUS.tokenMissing : BOOK_PAGES_STATUS.requestFailed;
        print("[BookPagesMain] detection error: " + result.message);
        this.finishDetection("notFound", status);
        return;
      }
      if (result.outcome !== "found" || !result.leftUv || !result.rightUv) {
        this.finishDetection("notFound", BOOK_PAGES_STATUS.notFound);
        return;
      }

      const leftHit = this.depthCache.backProject(id, result.leftUv);
      const rightHit = this.depthCache.backProject(id, result.rightUv);
      if (!leftHit || !rightHit) {
        this.finishDetection("notFound", BOOK_PAGES_STATUS.placementFailed);
        return;
      }
      const fireHit: BookPagesWorldHit = this.fireOnLeftPage ? leftHit : rightHit;
      const iceHit: BookPagesWorldHit = this.fireOnLeftPage ? rightHit : leftHit;
      if (!leftHit.fromDepth) {
        print("[BookPagesMain] depth unavailable, placed effects at the fallback distance along the camera ray.");
      }
      this.placer.setSmoothing(this.followSmoothing);
      this.placer.setTargets(fireHit, iceHit, this.surfaceOffsetCm);
      this.playOnce(this.detectChimeAudio);
      this.finishDetection("found", this.fireOnLeftPage ? BOOK_PAGES_STATUS.found : BOOK_PAGES_STATUS.foundSwapped);
    } finally {
      this.depthCache.dispose(id);
    }
  }

  private finishDetection(next: BookPagesState, status: string): void {
    this.setState(next, status);
    this.pushBusy(false);
  }

  private setState(next: BookPagesState, status: string): void {
    this.state = next;
    this.pushStatus(status);
  }

  // ---- UI push (guarded: never paints before OnStart) ----

  private pushStatus(text: string): void {
    if (!this.started) return;
    try {
      this.uiModule.setStatus(text);
    } catch (e) {
      print("[BookPagesMain] setStatus failed: " + e);
    }
  }

  private pushBusy(busy: boolean): void {
    if (!this.started) return;
    try {
      this.uiModule.setBusy(busy);
      this.uiModule.setDetectEnabled(!busy);
    } catch (e) {
      print("[BookPagesMain] UI busy update failed: " + e);
    }
  }

  // ---- Audio (all optional; no SFX were rendered for this build) ----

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
    print("[BookPagesMain] no Camera found; preview fallback placement disabled.");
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
