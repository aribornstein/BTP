/**
 * BtpBook — plain TS controller for the Between Two Pages spreads (not a @component).
 *
 * Owns: the book frame (from the cropped quad), the current spread's engine state, the
 * direct-manipulation loop (pointer -> handle -> normalized value -> reduce), and the
 * book-wide layer: the page outline and spine (left page cool, right warm), studs on the
 * spine (one per beat, hollow until earned, with a spark flying from the prop that earned
 * it), the next-step cue (a cyan ripple plus a ghost of the motion), a hover cursor for the
 * pinch on Specs, miss feedback, the mirrored "ghost" hand on the facing page, a line of text
 * on the book, the "turn the page" tab after a solve, and the sounds.
 * Every rule and every feedback rule (blocked, which sound, which cue) lives in BtpEngine;
 * the spread's view (BtpSpreadView) only poses objects. Input mapping mirrors the
 * storyboard's game.js: a slide adds delta * sign / span to its start value, a door follows
 * the pull along its swing, a carried object is dropped into a seat.
 * A gesture the player did not end is handled by cause: cancelGesture() (restart, page turn,
 * or a second hand framing an estimated book again) UNDOES it, restoring the state from
 * before the grab; a hand that loses tracking keeps what it did, as if released there,
 * except that a carried object goes home (a lost hand is not a refused drop: no flash).
 * A pinch that grabs nothing near a part that cannot move yet is a probe: the engine says why.
 * Expects: Main to call update(dt) each frame, forward Preview touches, and call
 *   cancelGesture() when a two-hand crop starts.
 * Must not: touch the UI panel directly (status text goes out through onStatus).
 */

import type { BookPagesSurfaceQuad } from "../BookPagesSceneContracts";
import { BOOK_H, BOOK_W, BtpBookFrame, SPINE_X } from "./BtpBookFrame";
import type { BtpViewBasis } from "./BtpBookFrame";
import { blocked, derive, initial, meta, nextCue, reduce, soundFor } from "./BtpEngine";
import type { BtpAction, BtpSound, Derived, Level, SpreadState } from "./BtpEngine";
import { BtpPointer } from "./BtpPointer";
import type { BtpPointerSample } from "./BtpPointer";
import {
  BRASS,
  LEFT_TINT,
  RIGHT_TINT,
  WARM,
  dim,
  forgetGlow,
  glowMaterial,
  meshObject,
  setGlow,
  unitBox,
  unitRing,
  unitSphere,
} from "./BtpPrims";
import { SPREAD_COUNT, turnPage } from "./BtpProgress";
import type { BtpDialHandle, BtpDragView, BtpHandle, BtpHingeHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { hasSpreadView, spreadView } from "./BtpSpreads";

const LOG_PREFIX = "[BtpBook] ";
const ROMAN = ["I", "II", "III", "IV", "V"];
/** Hints whose storyboard wording names a gesture the AR version does differently. */
const AR_HINTS: { [key: string]: string } = {
  "2:2": "Set the mirror shard on the baluster and slide it sideways until it throws the fire onto the ice. Then pull the casing left.",
};
/** The first hint comes quickly (a show floor), later ones are spaced out. */
const FIRST_HINT_AFTER_S = 8;
const HINT_AFTER_S = 10;
const REPEAT_HINT_AFTER_S = 30;
const MOVE_THRESHOLD_CM = 0.3;
/** On device a pinch drifts ~1 cm as it closes: a hand must travel this far before a tap becomes a drag. */
const HAND_MOVE_THRESHOLD_CM = 1.0;
/** A dial ignores the hand closer than this to its axis (cm, at prop scale 1). */
const DIAL_DEADZONE_CM = 1.2;
/** updatePose() ignores tracker corrections smaller than this (cm): 1 mm of corner motion. */
export const POSE_DEADBAND_CM = 0.1;
const MOUSE_RADIUS_BONUS = 1.25;
/** On device the pinch point jitters 1-2 cm and sits a little off the fingertips: never ask
 *  for a smaller target than this, and give every hand target this much extra room. */
const MIN_HAND_RADIUS_CM = 4.5;
const HAND_RADIUS_BONUS = 1.5;
/** A hand pinch that hits nothing takes the nearest handle within this distance (cm). */
const HAND_FALLBACK_CM = 8;
/** The cued handle wins a near-tie: its distance counts this much less when picking. */
const CUE_PICK_BIAS = 0.7;
/** The hover cursor shows while a hand is this close to the book (cm above the page / outside it). */
const HOVER_RANGE_CM = 6;
/** Storyboard cue delays (game.js scheduleCue). */
const CUE_AFTER_MOVE_S = 2.75;
const CUE_AFTER_TAP_S = 1.35;
const CUE_AFTER_PLACE_S = 3.5;
const BLOCKED_SOUND_GAP_S = 0.32;
const MIN_CUE_CM = 0.8;
const STUD_Y = [60, 100, 140, 180];
const STUD_MIN_CM = 1.8;
/** The "turn the page" tab: a lifted corner of the right page (far side, clear of the wrist). */
/** The page-turn corner: the near right one, within easy reach. */
const PAGE_TAB_XY: [number, number] = [BOOK_W - 34, BOOK_H - 34];
const PAGE_TAB_AFTER_S = 2.6;
const SPARK_S = 0.7;
const GHOST = new vec4(0.85, 0.95, 1.0, 1);
/** The cue's own color: a pale cyan that no brass or ivory prop shares, so "try this" stands out. */
const CUE_LIGHT = new vec4(0.55, 0.95, 1.0, 1);
/** "Not here": a coral that no page, prop or cue uses. */
const REFUSE = new vec4(1.0, 0.35, 0.42, 1);
/** "Nothing here": a neutral grey ring (cyan means "try this"; it must not mean "missed"). */
const MISS = new vec4(0.8, 0.8, 0.8, 1);
/** The book text block: this fraction of the spread's width, at most two lines tall. */
const LABEL_WIDTH_FRAC = 0.9;
const FLASH_S = 0.8;
/** World scale of the book text per unit of prop scale (Text.size 32 at this scale is ~1.4 cm caps). */
const LABEL_SCALE = 3.8;
/** The label leans back toward the eye, but never past this (deg from upright). */
const LABEL_MAX_LEAN_DEG = 55;

interface Drag {
  handle: BtpHandle;
  /** Engine state before the grab: restored if the gesture is cancelled. */
  startState: SpreadState;
  startValue: number;
  startBook: vec3;
  startWorld: vec3;
  grabHeight: number;
  startOpen: number;
  /** dial: the pointer's angle around the centre at the last sample, and the turn so far (rad). */
  lastAngle: number;
  turned: number;
  /** hinge: unit direction the knob moves when opening, and the arc length of a full swing (cm). */
  tangent: vec3;
  swingCm: number;
  moved: boolean;
  book: vec3;
  transient: number;
  carryWorld: vec3 | null;
  carryOffset: vec3;
  age: number;
}

interface Stud {
  obj: SceneObject;
  mat: Material | null;
  ring: SceneObject;
  ringMat: Material | null;
  pop: number;
  pos: vec3;
}

interface Flash {
  obj: SceneObject;
  mat: Material | null;
  at: vec3;
  color: vec4;
  t: number;
  /** Seconds the ring lasts. */
  life: number;
}

export interface BtpBookCallbacks {
  onStatus: (text: string) => void;
}

type SoundName = "tick" | "rattle" | "beat" | "solve" | "flutter" | "reveal";

export class BtpBook {
  private camera: Camera | null;
  private isEditor: boolean;
  private glowBase: Material | null;
  private cb: BtpBookCallbacks;
  private root: SceneObject;
  readonly pointer: BtpPointer;

  private level: Level = 0;
  private state: SpreadState = initial(0);
  private derived: Derived = derive(0, initial(0));
  private frame: BtpBookFrame | null = null;
  /** Hidden by Reset while the book is framed again; the old frame is kept to put it back. */
  private lifted = false;
  private view: BtpSpreadView | null = null;
  private placed = false;
  private handleCache: BtpHandle[] = [];
  private handleCacheValid = false;

  private drag: Drag | null = null;
  private lastMessage = "";
  private time = 0;
  private idle = 0;
  private hintIndex = 0;
  private lastBlockedSound = -10;
  private cueAt = -1;
  private wasSolved = false;
  private solvedAt = -1;
  private logHandlesIn = -1;
  /** Beats as of the last update: a diff against them finds the beat just earned (any order). */
  private seenBeats: boolean[] = [];
  /** Reused every frame by dragView(); filled before it is first returned. */
  private dragViewCache: BtpDragView | null = null;
  private hintsGiven = 0;
  /** Playtest counters for the current spread: when it opened, and grabs made. */
  private spreadStart = 0;
  private grabs = 0;
  /** Why the last place() refused the quad ("" when it did not). */
  private refused: "" | "small" | "shape" | "noView" = "";
  private hoverCache: vec3[] = [];
  /** World corners of the quad the book is currently posed on (for updatePose's deadband). */
  private poseCorners: vec3[] | null = null;
  private grabPop = 0;
  private lastStopSound = -10;
  private lastHint = -1;

  // book-wide visuals
  private mats: (Material | null)[] = [];
  private edges: { obj: SceneObject; mat: Material | null; tint: vec4; spine: boolean }[] = [];
  private studs: Stud[] = [];
  private spark: SceneObject;
  private sparkFrom: vec3 | null = null;
  private sparkTo = 0;
  private sparkT = -1;
  private dots: SceneObject[] = [];
  private dotMat: Material | null;
  private cueGhost: SceneObject;
  private cueRing: SceneObject;
  /** The circle a dial is cranked around: shown while it is cued or turned. */
  private crank: SceneObject;
  private crankMat: Material | null;
  private cueRingMat: Material | null;
  private cursor: SceneObject;
  private cursorMat: Material | null;
  private flash: Flash;
  private pageTab: SceneObject;
  private pageTabMat: Material | null;
  private ghost: SceneObject;
  private ghostSelf: SceneObject;
  private label: Text | null = null;
  private labelObj: SceneObject;
  private labelAge = 0;
  private labelK = -1;
  private labelHalfW = -1;
  private sounds: { [name: string]: AudioComponent | null } = {};
  private sfxVolume: number;

  constructor(camera: Camera | null, isEditor: boolean, glowBase: Material | null, sfxVolume: number, cb: BtpBookCallbacks) {
    this.camera = camera;
    this.isEditor = isEditor;
    this.glowBase = glowBase;
    this.sfxVolume = sfxVolume;
    this.cb = cb;
    this.root = global.scene.createSceneObject("BtpBook");
    this.root.enabled = false;
    this.pointer = new BtpPointer(camera, isEditor);
    this.pointer.onDown.add((s) => this.onDown(s));
    this.pointer.onMove.add((s) => this.onMove(s));
    this.pointer.onUp.add((s) => this.onUp(s));
    this.pointer.onCancel.add(() => this.revertDrag());
    this.pointer.onLost.add(() => this.keepDrag());

    const box = unitBox();
    const sphere = unitSphere();
    const ring = unitRing();
    // Page outline: left page edges cool, right page edges warm, the spine between them brass.
    const tints = [LEFT_TINT, LEFT_TINT, LEFT_TINT, RIGHT_TINT, RIGHT_TINT, RIGHT_TINT, BRASS];
    for (let i = 0; i < tints.length; i++) {
      const mat = this.glow(dim(tints[i], 0.4));
      this.edges.push({ obj: meshObject("PageEdge_" + i, this.root, box, mat), mat, tint: tints[i], spine: i === 6 });
    }
    // Studs: a hollow ring until the beat is earned, then a lit stud inside a bright ring.
    for (let i = 0; i < 4; i++) {
      const mat = this.glow(dim(BRASS, 0));
      const obj = meshObject("SpineStud_" + i, this.root, sphere, mat);
      const ringMat = this.glow(dim(BRASS, 0.3));
      const studRing = meshObject("SpineStudRing_" + i, this.root, ring, ringMat);
      this.studs.push({ obj, mat, ring: studRing, ringMat, pop: 0, pos: vec3.zero() });
    }
    this.spark = meshObject("BeatSpark", this.root, sphere, this.glow(dim(WARM, 1)));
    this.spark.enabled = false;
    this.dotMat = this.glow(dim(CUE_LIGHT, 0.9));
    for (let i = 0; i < 4; i++) this.dots.push(meshObject("TouchPoint_" + i, this.root, sphere, this.dotMat));
    this.cueRingMat = this.glow(dim(CUE_LIGHT, 0.8));
    this.cueGhost = meshObject("CueGhost", this.root, sphere, this.glow(dim(CUE_LIGHT, 0.9)));
    this.cueRing = meshObject("CueRipple", this.root, ring, this.cueRingMat);
    this.crankMat = this.glow(dim(CUE_LIGHT, 0));
    this.crank = meshObject("DialCrank", this.root, ring, this.crankMat);
    this.crank.enabled = false;
    this.cursorMat = this.glow(dim(CUE_LIGHT, 0.7));
    this.cursor = meshObject("PinchCursor", this.root, ring, this.cursorMat);
    this.cursor.enabled = false;
    const flashMat = this.glow(dim(WARM, 0));
    this.flash = { obj: meshObject("MissFlash", this.root, ring, flashMat), mat: flashMat, at: vec3.zero(), color: WARM, t: -1, life: 0.5 };
    this.flash.obj.enabled = false;
    this.pageTabMat = this.glow(dim(BRASS, 0));
    // A page corner, folded up: a thin square leaf turned 45 degrees and tilted off the page.
    this.pageTab = global.scene.createSceneObject("PageTurnTab");
    this.pageTab.setParent(this.root);
    const leaf = meshObject("PageCorner", this.pageTab, box, this.pageTabMat);
    leaf.getTransform().setLocalRotation(quat.angleAxis(Math.PI / 4, vec3.up()));
    this.pageTab.enabled = false;
    const ghostMat = this.glow(dim(GHOST, 0.8));
    this.ghost = meshObject("GhostHand", this.root, ring, ghostMat);
    this.ghostSelf = meshObject("GhostHandSelf", this.root, ring, ghostMat);
    this.labelObj = global.scene.createSceneObject("BookLine");
    this.labelObj.setParent(this.root);
    this.label = this.makeLabel(this.labelObj);
    this.loadSounds();
  }

  private glow(color: vec4): Material | null {
    const m = glowMaterial(this.glowBase, color);
    this.mats.push(m);
    return m;
  }

  get isPlaced(): boolean {
    return this.placed;
  }

  /** Lifted by Reset and not yet placed again (unlift() puts it back where it was). */
  get isLifted(): boolean {
    return this.lifted;
  }

  get isDragging(): boolean {
    return this.drag !== null;
  }

  /** Seconds since the current drag started (0 when none). */
  get dragAge(): number {
    return this.drag ? this.drag.age : 0;
  }

  /**
   * Map the spread onto a (re)framed book. Progress is kept when re-framing. Returns false
   * (and changes nothing) when the quad cannot carry a book.
   */
  place(quad: BookPagesSurfaceQuad): boolean {
    this.cancelGesture();
    let view: BtpViewBasis | null = null;
    if (this.camera) {
      const ct = this.camera.getTransform();
      view = { right: ct.right, up: ct.up };
    }
    const frame = new BtpBookFrame(quad, view);
    this.refused = frame.invalidReason;
    if (!frame.valid) {
      print(LOG_PREFIX + "framed area is not a book (" + frame.invalidReason + ", page " + frame.pageWidthCm.toFixed(1) + " cm); not placed");
      return false;
    }
    if (!this.view) this.view = this.makeView(this.level);
    if (!this.view) {
      this.refused = "noView";
      return false;
    }
    this.frame = frame;
    this.poseCorners = quad.corners.map((c) => c);
    this.lifted = false;
    this.view.place(frame);
    this.view.setVisible(true);
    this.root.enabled = true;
    const first = !this.placed;
    this.placed = true;
    this.pointer.setEnabled(true);
    this.layoutStatic(frame);
    if (first) {
      this.announceGoal();
      this.play("reveal");
    } else {
      // Main showed "Finding the pages..." while re-framing: put the current line back.
      this.say(this.lastMessage, true);
    }
    this.cueAt = this.time + CUE_AFTER_PLACE_S;
    this.handleCacheValid = false;
    this.logHandlesIn = 1.2;
    print(
      LOG_PREFIX + "spread " + ROMAN[this.level] + " placed: page " + frame.pageWidthCm.toFixed(1) +
        " cm wide, prop scale " + frame.propScale.toFixed(2) + ", surface tilt " + frame.tiltDeg.toFixed(0) + " deg"
    );
    return true;
  }

  /**
   * Continuous-tracking pose update: re-poses the book on a slightly moved quad WITHOUT touching
   * gestures, status text, cue timers, progress or the log. Ignores moves below POSE_DEADBAND_CM
   * and quads that cannot carry a book. Returns true when the pose changed. Use place() for the
   * initial placement or an explicit re-snap.
   */
  updatePose(quad: BookPagesSurfaceQuad): boolean {
    if (!this.placed || !this.frame || !this.view || !quad || !quad.corners || quad.corners.length < 4) return false;
    const prev = this.poseCorners;
    if (prev) {
      let moved = 0;
      for (let i = 0; i < 4; i++) moved = Math.max(moved, quad.corners[i].distance(prev[i]));
      if (!(moved >= POSE_DEADBAND_CM)) return false;
    }
    let view: BtpViewBasis | null = null;
    if (this.camera) {
      const ct = this.camera.getTransform();
      view = { right: ct.right, up: ct.up };
    }
    const frame = new BtpBookFrame(quad, view);
    if (!frame.valid) return false;
    this.frame = frame;
    this.poseCorners = quad.corners.map((c) => c);
    // repose() (every BtpViewBase spread, I-V) follows the frame without snapping in-flight eases.
    if (this.view.repose) this.view.repose(frame);
    else this.view.place(frame);
    this.layoutStatic(frame);
    this.handleCacheValid = false;
    return true;
  }

  /** Start the current spread over (keeps the book where it is and the built scene). */
  restart(): void {
    this.cancelGesture();
    this.resetProgress();
    if (this.view) this.view.reset();
    this.announceGoal();
  }

  /**
   * Reset's reframe: hide the book and stop play until it is framed again. The spread and its
   * keepsake stay, and the old frame is kept so a failed reframe can put the book back (unlift).
   * The next successful place() counts as a first placement: goal line and reveal again.
   */
  lift(): void {
    if (!this.placed) return;
    this.cancelGesture();
    this.placed = false;
    this.lifted = true;
    this.pointer.setEnabled(false);
    if (this.view) this.view.setVisible(false);
    this.root.enabled = false;
  }

  /** Put a lifted book back where it was (the reframe failed). */
  unlift(): void {
    if (!this.lifted || !this.frame) return;
    this.lifted = false;
    this.placed = true;
    this.root.enabled = true;
    if (this.view) this.view.setVisible(true);
    this.pointer.setEnabled(true);
    this.cueAt = this.time + CUE_AFTER_PLACE_S;
    this.handleCacheValid = false;
  }

  /** Switch to another spread: the old view is destroyed, the new one built on the same book. */
  setLevel(level: Level): boolean {
    const view = this.makeView(level);
    if (!view) return false;
    this.cancelGesture();
    if (this.view) this.view.destroy();
    this.view = view;
    this.level = level;
    this.resetProgress();
    if (this.frame) {
      view.place(this.frame);
      view.setVisible(this.placed);
    }
    this.announceGoal();
    this.logHandlesIn = 1.2;
    return true;
  }

  /** Why the last place() refused the framed quad: "small", "shape", "noView", or "" if it did not. */
  get refusedReason(): "" | "small" | "shape" | "noView" {
    return this.refused;
  }

  destroy(): void {
    this.cancelGesture();
    if (this.view) this.view.destroy();
    this.view = null;
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.root.destroy();
  }

  /**
   * Ends the current gesture without keeping its effect: the state from before the grab is
   * restored. Used when the second hand turns a one-hand grab into a two-hand reframe, before
   * re-framing, and when the pinching hand is lost.
   */
  cancelGesture(): void {
    this.pointer.cancel(); // fires onCancel -> revertDrag() if a gesture was live
    this.revertDrag();
  }

  /** The hand was lost mid-gesture: keep its effect, as if released where it was last seen. */
  private keepDrag(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    // A carried object goes home without the "not here" signal: nothing was refused.
    if (d.handle.kind === "carry" && d.moved) this.apply({ id: d.handle.id, placed: false, dropped: true });
    if (!this.derived.solved) this.cueAt = this.time + CUE_AFTER_MOVE_S;
    this.handleCacheValid = false;
  }

  private revertDrag(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    this.state = d.startState;
    this.derived = derive(this.level, this.state);
    // A beat earned and then undone must not count as seen (or spark twice).
    this.seenBeats = this.derived.beats.slice();
    this.handleCacheValid = false;
  }

  private resetProgress(): void {
    this.state = initial(this.level);
    this.derived = derive(this.level, this.state);
    this.wasSolved = false;
    this.solvedAt = -1;
    this.hintIndex = 0;
    this.hintsGiven = 0;
    this.spreadStart = this.time;
    this.grabs = 0;
    this.idle = 0;
    this.seenBeats = this.derived.beats.slice();
    this.sparkT = -1;
    this.spark.enabled = false;
    this.flash.t = -1;
    this.grabPop = 0;
    this.lastHint = -1;
    this.pageTab.enabled = false;
    this.lastMessage = "";
    for (const s of this.studs) s.pop = 0;
    this.cueAt = this.time + CUE_AFTER_PLACE_S;
    this.handleCacheValid = false;
  }

  /** The 3D view of a spread (from the BtpSpreads registry), or null when it is not built yet. */
  private makeView(level: Level): BtpSpreadView | null {
    const make = spreadView(level);
    return make ? make(this.root, this.glowBase) : null;
  }

  private announceGoal(): void {
    const m = meta[this.level];
    this.say(ROMAN[this.level] + ". " + m.title + "\n" + m.goal, true);
  }

  private say(text: string, force = false): void {
    if (!text || (!force && text === this.lastMessage)) return;
    this.lastMessage = text;
    this.cb.onStatus(text);
    if (this.label) {
      this.label.text = text;
      this.labelAge = 0;
    }
  }

  // ------------------------------------------------------------------ sound

  private loadSounds(): void {
    const load = (name: SoundName, thunk: () => Asset, lowLatency: boolean) => {
      try {
        const track = thunk() as AudioTrackAsset;
        const obj = global.scene.createSceneObject("Sfx_" + name);
        obj.setParent(this.root);
        const a = obj.createComponent("Component.AudioComponent") as AudioComponent;
        a.audioTrack = track;
        if (lowLatency) a.playbackMode = Audio.PlaybackMode.LowLatency;
        this.sounds[name] = a;
      } catch (e) {
        print(LOG_PREFIX + "sound " + name + " unavailable: " + e);
        this.sounds[name] = null;
      }
    };
    // requireAsset needs literal paths.
    load("tick", () => requireAsset("../../../GeneratedSFX/BtpTick.wav"), true);
    load("rattle", () => requireAsset("../../../GeneratedSFX/BtpRattle.wav"), true);
    load("beat", () => requireAsset("../../../GeneratedSFX/BtpBeat.wav"), false);
    load("solve", () => requireAsset("../../../GeneratedSFX/BtpSolve.wav"), false);
    load("flutter", () => requireAsset("../../../GeneratedSFX/BtpFlutter.wav"), true);
    load("reveal", () => requireAsset("../../../GeneratedSFX/BtpReveal.wav"), false);
  }

  /** Sounds live under the book root, so they only play while the book is placed (by design). */
  private play(name: SoundName): void {
    const a = this.sounds[name];
    if (!a || isNull(a)) return;
    try {
      a.volume = this.sfxVolume;
      if (a.isPlaying()) a.stop(false);
      a.play(1);
    } catch (e) {
      // a busy audio channel must never break play
    }
  }

  private playEngineSound(s: BtpSound): void {
    if (s === "unlock" || s === "click") this.play("tick");
    else if (s === "fracture") this.play("rattle");
    else if (s === "beat") this.play("beat");
  }

  // ------------------------------------------------------------------ Preview touches

  /** Returns true when the touch grabbed something (Main then keeps routing to the book). */
  touchStart(uv: vec2): boolean {
    if (!this.placed) return false;
    const before = this.pageTab.enabled;
    this.pointer.touchStart(uv);
    if (!this.drag) {
      this.pointer.cancel();
      // A tap on the page tab turns the page and is consumed (no crop starts).
      return before && !this.pageTab.enabled;
    }
    return true;
  }

  touchMove(uv: vec2): void {
    this.pointer.touchMove(uv);
  }

  touchEnd(uv: vec2): void {
    this.pointer.touchEnd(uv);
  }

  // ------------------------------------------------------------------ gesture

  /** This frame's handles, computed at most once per frame and only when something needs them. */
  private handles(): BtpHandle[] {
    if (!this.handleCacheValid) {
      this.handleCache = this.placed && this.frame && this.view && !this.derived.solved ? this.view.handles(this.state, this.derived) : [];
      this.handleCacheValid = true;
    }
    return this.handleCache;
  }

  /** Distance from the pointer to a world point, and the radius that counts as a hit. */
  private reach(s: BtpPointerSample, p: vec3, radius: number): number {
    if (s.point) {
      return s.point.distance(p) / Math.max(MIN_HAND_RADIUS_CM, radius * HAND_RADIUS_BONUS);
    }
    const t = p.sub(s.rayOrigin).dot(s.rayDir);
    if (t <= 0) return Infinity;
    return p.distance(s.rayOrigin.add(s.rayDir.uniformScale(t))) / (radius * MOUSE_RADIUS_BONUS);
  }

  private pick(s: BtpPointerSample): BtpHandle | null {
    const cue = nextCue(this.level, this.state, this.derived);
    let best: BtpHandle | null = null;
    let bestScore = 1;
    for (const h of this.handles()) {
      // A dial is caught anywhere on (or just past) its visible crank ring, not only at the hub.
      const radius = h.kind === "dial" ? Math.max(h.radiusCm, this.crankCm(h) + 1) : h.radiusCm;
      const at = h.kind === "dial" ? h.center : h.grab;
      let score = this.reach(s, at, radius) * (h.pickWeight || 1);
      if (cue && cue[0] === h.key) score *= CUE_PICK_BIAS;
      if (score <= bestScore) {
        best = h;
        bestScore = score;
      }
    }
    if (!best && s.point) {
      // Missed every target: a pinch near the book still takes the closest thing in reach.
      let bestCm = HAND_FALLBACK_CM;
      for (const h of this.handles()) {
        const cm = s.point.distance(h.kind === "dial" ? h.center : h.grab);
        if (cm < bestCm) {
          best = h;
          bestCm = cm;
        }
      }
    }
    return best;
  }

  private onDown(s: BtpPointerSample): void {
    if (!this.placed || !this.frame || !this.view) return;
    const f = this.frame;
    if (this.pageTab.enabled) {
      const tab = this.pageTab.getTransform().getWorldPosition();
      if (this.reach(s, tab, Math.max(4, 3.4 * f.propScale)) <= 1) this.turnThePage();
      else this.flashAt(tab, WARM, 0.6); // not here: the corner itself answers
      return;
    }
    if (this.derived.solved) return;
    const best = this.pick(s);
    if (!best) {
      const at = s.point || this.pointerWorld(s, 2 * f.propScale);
      // Near a part that cannot move yet (a locked door): let the engine say why.
      const probe = at ? this.view.probe(at, this.state, this.derived) : null;
      if (probe) {
        this.apply(probe.action);
        if (blocked(this.level, this.state, this.derived, probe.action)) {
          this.play("rattle");
          this.view.nudge(probe.key);
        }
        return;
      }
      // A pinch that grabs nothing still answers: a soft tick and a grey ring where it landed.
      if (s.point && this.nearBook(s.point)) {
        this.flashAt(s.point, MISS);
        this.play("tick");
      }
      return;
    }
    const grabHeight = f.toBook(best.grab).z;
    const world = this.handlePointer(s, best, grabHeight);
    if (!world) return;
    const startOpen = best.kind === "hinge" ? best.fromEngine(best.value) : best.value;
    const dialAt = best.kind === "dial" ? this.dialPointer(s, best) : null;
    const startAngle = best.kind === "dial" && dialAt ? this.dialAngle(best, dialAt) : null;
    let tangent = vec3.zero();
    let swingCm = 1;
    if (best.kind === "hinge") [tangent, swingCm] = this.hingeTangent(best, startOpen);
    this.grabs++;
    this.drag = {
      handle: best,
      startState: this.state,
      startValue: best.value,
      startBook: f.toBook(world),
      startWorld: world,
      grabHeight,
      startOpen,
      lastAngle: startAngle === null ? NaN : startAngle,
      turned: 0,
      tangent,
      swingCm,
      moved: false,
      book: f.toBook(world),
      transient: best.value,
      carryWorld: null,
      carryOffset: s.point ? best.grab.sub(s.point) : vec3.zero(),
      age: 0,
    };
    this.idle = 0;
    this.cueAt = -1;
    // The pinch took hold: a tick and a pop of its touch point (no haptics, no occlusion).
    this.play("tick");
    this.grabPop = 0.25;
  }

  private turnThePage(): void {
    this.play("reveal");
    const turn = turnPage(this.level, hasSpreadView);
    if (turn.kind === "next" && this.setLevel(turn.level)) return;
    this.restart();
    if (turn.kind === "replay") {
      this.say("Spread " + ROMAN[turn.missing] + " is still being drawn.\nSpread " + ROMAN[this.level] + " begins again.", true);
    }
  }

  /** Direction the knob travels when the door opens further, and the knob's full arc (cm). */
  private hingeTangent(h: BtpHingeHandle, open: number): [vec3, number] {
    const f = this.frame as BtpBookFrame;
    const r = h.grab.sub(h.hinge);
    const flat = r.sub(f.normal.uniformScale(r.dot(f.normal)));
    const radius = Math.max(0.5, flat.length);
    const max = h.maxAngleRad;
    const th = open * max;
    const c = h.closedDir;
    const o = h.openDir;
    const t = o.uniformScale(Math.cos(th)).sub(c.uniformScale(Math.sin(th)));
    return [t.length > 1e-4 ? t.normalize() : o, radius * max];
  }

  /** A dial's spin axis and the in-plane basis its angle is measured in (right-handed about the axis). */
  private dialBasis(h: BtpDialHandle): [vec3, vec3, vec3] {
    const f = this.frame as BtpBookFrame;
    const a = h.axis ? h.axis.normalize() : f.normal.uniformScale(-1);
    const ref = Math.abs(a.dot(f.towardReader)) < 0.9 ? f.towardReader : f.normal;
    const u = ref.sub(a.uniformScale(a.dot(ref))).normalize();
    return [a, u, a.cross(u)];
  }

  /** Angle of a world point around a dial's axis (rad), or null too close to the axis to read. */
  private dialAngle(h: BtpDialHandle, p: vec3): number | null {
    const f = this.frame as BtpBookFrame;
    const [a, u, v] = this.dialBasis(h);
    const r = p.sub(h.center);
    const flat = r.sub(a.uniformScale(r.dot(a)));
    if (flat.length < DIAL_DEADZONE_CM * Math.min(1.5, f.propScale)) return null;
    return Math.atan2(flat.dot(v), flat.dot(u));
  }

  /** The editor pointer on a dial: where its ray crosses the dial's own plane. */
  private dialPointer(s: BtpPointerSample, h: BtpDialHandle): vec3 | null {
    if (s.point) return s.point;
    const [a] = this.dialBasis(h);
    const denom = s.rayDir.dot(a);
    if (Math.abs(denom) < 1e-4) return null;
    const t = h.center.sub(s.rayOrigin).dot(a) / denom;
    return t > 0 ? s.rayOrigin.add(s.rayDir.uniformScale(t)) : null;
  }

  private onMove(s: BtpPointerSample): void {
    const d = this.drag;
    const f = this.frame;
    if (!d || !f) return;
    const world = this.handlePointer(s, d.handle, d.grabHeight);
    if (!world) return;
    const book = f.toBook(world);
    d.book = book;
    const h = d.handle;
    if (!d.moved) {
      const cm = f.distanceCm(book.x, book.y, d.startBook.x, d.startBook.y) + Math.abs(book.z - d.startBook.z);
      const need = s.point ? Math.max(HAND_MOVE_THRESHOLD_CM, HAND_MOVE_THRESHOLD_CM * f.propScale) : MOVE_THRESHOLD_CM * f.propScale;
      if (cm < need) return;
      d.moved = true;
      if (h.kind === "carry") {
        this.apply({ id: h.id });
        this.play("flutter");
      }
    }
    if (h.kind === "slide") {
      let along = h.axis === "z" ? book.z - d.startBook.z : h.axis === "y" ? book.y - d.startBook.y : book.x - d.startBook.x;
      if (h.axis === "z" && s.point) {
        // Hands: depth is the noisiest axis to track, so a lift may also come toward the reader
        // (up-and-out on the diagonal both count), whichever lifts more.
        const diag = f.normal.add(f.towardReader).normalize();
        // Only in the lifting direction: drifting away from the reader must not lower it
        // (the height reading still does).
        const out = world.sub(d.startWorld).dot(diag) * h.sign;
        if (out > along * h.sign) along = out * h.sign;
      }
      const delta = (along * h.sign) / h.span;
      let value = d.startValue + delta;
      const stop = h.snaps ? h.snaps.find((p) => Math.abs(value - p.to) <= p.within && Math.abs(d.startValue - p.to) > p.within) : undefined;
      if (stop) {
        // Detent reached: set it exactly and end the drag so letting go cannot undo it.
        value = stop.to;
        this.apply({ id: h.id, value });
        this.play("tick");
        this.drag = null;
        this.pointer.cancel();
        this.cueAt = this.time + CUE_AFTER_MOVE_S;
        this.logHandlesIn = 0.8;
        return;
      }
      d.transient = value;
      this.apply({ id: h.id, value });
    } else if (h.kind === "hinge") {
      // A linear pull along the knob's swing: steadier than an angle around a nearby hinge.
      const move = world.sub(d.startWorld);
      const along = move.sub(f.normal.uniformScale(move.dot(f.normal))).dot(d.tangent);
      const open = Math.max(0, Math.min(1, d.startOpen + along / d.swingCm));
      d.transient = open;
      this.apply({ id: h.id, value: h.toEngine(open) });
    } else if (h.kind === "dial") {
      // Accumulate the turn sample by sample so it can pass a full revolution; samples too
      // close to the axis (where hand jitter swings the angle) are skipped.
      const at = this.dialPointer(s, h);
      const a = at ? this.dialAngle(h, at) : null;
      if (a === null) return;
      if (isNaN(d.lastAngle)) {
        d.lastAngle = a;
        return;
      }
      let da = a - d.lastAngle;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      d.lastAngle = a;
      d.turned += da;
      // Past a stop the dial holds: no dead travel to unwind on the way back.
      const perUnit = 2 * Math.PI * h.turnsPerUnit;
      const raw = d.startValue + (h.sign * d.turned) / perUnit;
      const value = Math.max(0, Math.min(1, raw));
      if (value !== raw) {
        d.turned = ((value - d.startValue) * perUnit) / h.sign;
        // The closed stop rattles; the open stop is the goal, so it only holds (no "refused" sound).
        if (value === 0 && this.time - this.lastStopSound > 0.5) {
          this.lastStopSound = this.time;
          this.play("rattle");
        }
      }
      d.transient = value;
      this.apply({ id: h.id, value });
    } else {
      d.carryWorld = s.point ? world.add(d.carryOffset) : world;
    }
  }

  private onUp(s: BtpPointerSample): void {
    const d = this.drag;
    if (!d) return;
    // The release sample is from just before the fingers opened: settle the drag there first.
    if (s.point && d.moved) this.onMove(s);
    this.drag = null;
    // Editor only: the state after each gesture, for scripted playtests.
    if (this.isEditor) print(LOG_PREFIX + "state " + ROMAN[this.level] + " " + JSON.stringify(this.state) + (d.handle.kind === "dial" ? " turnedDeg " + Math.round((d.turned * 180) / Math.PI) + " moved " + d.moved : ""));
    if (d.handle.kind === "carry" && d.moved && this.view && this.frame) {
      const at = d.carryWorld ? this.frame.toBook(d.carryWorld) : d.book;
      const placed = this.view.inSeat(d.handle.id, at);
      this.apply({ id: d.handle.id, placed, dropped: true });
      if (placed) {
        this.play("flutter");
      } else {
        // Not here: a coral ring marks the refused spot, the bird shakes and flutters home.
        this.play("rattle");
        this.flashAt(this.frame.toWorld(at.x, at.y, 0.1 * this.frame.propScale), REFUSE, FLASH_S);
        this.view.nudge(d.handle.key);
      }
    }
    // Grabbed and let go without moving: a tap on that handle, if the spread gives taps a meaning.
    if (!d.moved && this.view && this.view.tap) {
      const action = this.view.tap(d.handle.key, this.state, this.derived);
      if (action) {
        this.apply(action);
        if (blocked(this.level, this.state, this.derived, action)) {
          this.play("rattle");
          this.view.nudge(d.handle.key);
        }
      }
    }
    if (!this.derived.solved) this.cueAt = this.time + (d.moved ? CUE_AFTER_MOVE_S : CUE_AFTER_TAP_S);
    this.logHandlesIn = 0.8;
  }

  private apply(action: BtpAction): void {
    const before = this.state;
    const prev = this.derived;
    const res = reduce(this.level, before, action);
    this.state = res.state;
    this.derived = derive(this.level, this.state);
    this.handleCacheValid = false;
    const keys = Object.keys(this.state) as (keyof SpreadState)[];
    const changed = keys.some((k) => before[k] !== this.state[k]);
    if (changed) this.playEngineSound(soundFor(before, this.state, prev, this.derived));
    if (blocked(this.level, this.state, this.derived, action)) {
      if (this.time - this.lastBlockedSound > BLOCKED_SOUND_GAP_S) {
        this.lastBlockedSound = this.time;
        this.play("rattle");
        if (this.view && this.drag) this.view.nudge(this.drag.handle.key);
      }
    }
    if (res.message && !this.derived.solved) this.say(res.message);
    // One line per earned beat on every platform (the only gameplay trace from a device).
    for (let i = 0; i < this.derived.beats.length; i++) {
      if (this.derived.beats[i] && !prev.beats[i]) print(LOG_PREFIX + "beat " + (i + 1) + " of " + ROMAN[this.level]);
    }
    if (this.derived.solved && !this.wasSolved) {
      this.wasSolved = true;
      this.solvedAt = this.time;
      // One playtest line per spread, on device too: time to solve, grabs, text hints shown.
      print(LOG_PREFIX + "PLAYTEST " + ROMAN[this.level] + " solved in " + (this.time - this.spreadStart).toFixed(1) +
        "s, grabs " + this.grabs + ", hints " + this.hintsGiven);
      this.drag = null;
      this.pointer.cancel();
      this.cueAt = -1;
      if (this.view) this.view.celebrate();
      this.play("solve");
      this.say(meta[this.level].finish, true);
    }
  }

  // ------------------------------------------------------------------ pointer -> book

  /** The pointer for a handle: an upright slide reads it on an upright plane facing the reader. */
  private handlePointer(s: BtpPointerSample, h: BtpHandle, height: number): vec3 | null {
    if (s.point || h.kind !== "slide" || h.axis !== "z" || !this.frame) return this.pointerWorld(s, height);
    const n = this.frame.towardReader;
    const denom = s.rayDir.dot(n);
    if (Math.abs(denom) < 1e-4) return null;
    const t = h.grab.sub(s.rayOrigin).dot(n) / denom;
    return t > 0 ? s.rayOrigin.add(s.rayDir.uniformScale(t)) : null;
  }

  private pointerWorld(s: BtpPointerSample, height: number): vec3 | null {
    if (s.point) return s.point;
    return this.frame ? this.frame.intersectRay(s.rayOrigin, s.rayDir, height) : null;
  }

  private nearBook(p: vec3): boolean {
    const f = this.frame;
    if (!f) return false;
    const b = f.toBook(p);
    const marginX = HOVER_RANGE_CM / Math.max(1e-4, f.cmPerUnitX);
    const marginY = HOVER_RANGE_CM / Math.max(1e-4, f.cmPerUnitY);
    return b.z > -2 && b.z < HOVER_RANGE_CM * 2 && b.x > -marginX && b.x < BOOK_W + marginX && b.y > -marginY && b.y < BOOK_H + marginY;
  }

  private flashAt(p: vec3, color: vec4, life = 0.5): void {
    this.flash.at = p;
    this.flash.color = color;
    this.flash.t = 0;
    this.flash.life = life;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number): void {
    this.time += dt;
    this.handleCacheValid = false;
    const f = this.frame;
    if (this.placed && f && this.view) {
      // Pose first, so handles picked this frame sit where the player sees them.
      this.view.update(this.state, this.derived, this.dragView(), dt);
    }
    this.pointer.update(dt);
    if (!this.placed || !f || !this.view) return;
    if (this.drag) this.drag.age += dt;
    this.grabPop = Math.max(0, this.grabPop - dt);
    // Hands near the book, once per frame (the cursor and the hover highlight share it).
    this.hoverCache.length = 0;
    if (!this.drag) for (const p of this.pointer.hoverPoints()) if (this.nearBook(p)) this.hoverCache.push(p);

    // The beat just earned, if any (diffed, so spreads that earn beats out of order work too).
    let earned = -1;
    const beatsNow = this.derived.beats;
    for (let i = 0; i < beatsNow.length; i++) if (beatsNow[i] && !this.seenBeats[i]) earned = i;
    this.seenBeats.length = beatsNow.length;
    for (let i = 0; i < beatsNow.length; i++) this.seenBeats[i] = beatsNow[i];

    this.updateEdges();
    this.updateStuds(f, dt, earned);
    this.updateTouchPoints(f);
    this.updateCursor(f);
    this.updateFlash(f, dt);
    this.updatePageTab(f);
    this.updateGhost(f);
    this.updateLabel(f, dt);
    if (this.logHandlesIn > 0) {
      this.logHandlesIn -= dt;
      if (this.logHandlesIn <= 0) this.logHandles();
    }

    // Progressive text hints when the player seems stuck: a new beat starts the count over
    // and moves the hints on to the step that is now next (one hint per earned beat).
    // The hint shown is the one for the current step (the view knows which that is).
    if (earned >= 0) this.idle = 0;
    if (!this.derived.solved && !this.drag) {
      this.idle += dt;
      const hints = meta[this.level].hint;
      const i = Math.max(0, Math.min(this.view.hintIndex(this.state, this.derived), hints.length - 1));
      // The same hint again waits longer: repeating it every few seconds only nags.
      const wait = this.hintsGiven === 0 ? FIRST_HINT_AFTER_S : i === this.lastHint ? REPEAT_HINT_AFTER_S : HINT_AFTER_S;
      if (this.idle > wait) {
        this.idle = 0;
        this.lastHint = i;
        this.hintsGiven++;
        this.say("Hint: " + (AR_HINTS[this.level + ":" + i] || hints[i]), true);
      }
    }
  }

  private dragView(): BtpDragView | null {
    const d = this.drag;
    if (!d) return null;
    // One reused view object (read-only to views, refreshed every frame).
    if (!this.dragViewCache) {
      this.dragViewCache = { key: d.handle.key, id: d.handle.id, moved: d.moved, book: d.book, carryWorld: d.carryWorld, transient: d.transient };
    }
    const v = this.dragViewCache;
    v.key = d.handle.key;
    v.id = d.handle.id;
    v.moved = d.moved;
    v.book = d.book;
    v.carryWorld = d.carryWorld;
    v.transient = d.transient;
    return v;
  }

  /** Preview only: where each grabbable is on screen, plus the state (for scripted tests). */
  private logHandles(): void {
    if (!this.isEditor || !this.camera) return;
    const cam = this.camera;
    const at = (p: vec3) => {
      const uv = cam.worldSpaceToScreenSpace(p);
      return uv.x.toFixed(3) + "," + uv.y.toFixed(3);
    };
    const parts = this.handles().map((h) => h.key + "@" + at(h.grab));
    if (this.pageTab.enabled) parts.push("page-tab@" + at(this.pageTab.getTransform().getWorldPosition()));
    print(LOG_PREFIX + "HANDLES " + parts.join(" ") + " STATE " + JSON.stringify(this.state) +
      " BEATS " + JSON.stringify(this.derived.beats));
  }

  /** Everything that only moves when the book is (re)framed: outline, spine, stud seats. */
  private layoutStatic(f: BtpBookFrame): void {
    const S = f.propScale;
    const h = 0.05 * S;
    const segs: [number, number, number, number][] = [
      [0, 0, SPINE_X, 0], [0, BOOK_H, SPINE_X, BOOK_H], [0, 0, 0, BOOK_H],
      [SPINE_X, 0, BOOK_W, 0], [SPINE_X, BOOK_H, BOOK_W, BOOK_H], [BOOK_W, 0, BOOK_W, BOOK_H],
      [SPINE_X, 0, SPINE_X, BOOK_H],
    ];
    for (let i = 0; i < segs.length; i++) {
      const [x0, y0, x1, y1] = segs[i];
      const a = f.toWorld(x0, y0, h);
      const b = f.toWorld(x1, y1, h);
      const tr = this.edges[i].obj.getTransform();
      const along = b.sub(a);
      tr.setWorldPosition(a.add(b).uniformScale(0.5));
      tr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
      tr.setWorldScale(new vec3(this.edges[i].spine ? 0.3 : 0.18, 0.08, along.length));
    }
    const flat = quat.lookAt(f.towardReader, f.normal);
    for (let i = 0; i < this.studs.length; i++) {
      const st = this.studs[i];
      st.pos = f.toWorld(SPINE_X, STUD_Y[i], 0.3 * S);
      st.obj.getTransform().setWorldPosition(st.pos);
      const rt = st.ring.getTransform();
      rt.setWorldPosition(f.toWorld(SPINE_X, STUD_Y[i], 0.08 * S));
      rt.setWorldRotation(flat);
    }
  }

  /** Page outline and spine breathe slowly (the only per-frame work is the tint). */
  private updateEdges(): void {
    const breathe = 0.3 + 0.05 * Math.sin(this.time * 1.2);
    // A solve runs a bright line down the spine (storyboard), fading over about a second.
    const since = this.solvedAt >= 0 ? this.time - this.solvedAt : Infinity;
    const flare = since < 1.4 ? 0.7 * Math.exp(-2.2 * since) : 0;
    for (const e of this.edges) setGlow(e.mat, dim(e.tint, e.spine ? breathe + 0.15 + flare : breathe));
  }

  private updateStuds(f: BtpBookFrame, dt: number, earned: number): void {
    const S = f.propScale;
    // A new beat: a spark flies from the prop that earned it to its stud.
    if (earned >= 0 && this.view) {
      this.sparkFrom = this.view.beatSource(earned);
      this.sparkTo = earned;
      this.sparkT = this.sparkFrom ? 0 : -1;
    }
    this.spark.enabled = this.sparkT >= 0;
    if (this.sparkT >= 0 && this.sparkFrom) {
      this.sparkT += dt;
      const u = Math.min(1, this.sparkT / SPARK_S);
      const to = this.studs[this.sparkTo].pos;
      const p = vec3.lerp(this.sparkFrom, to, u).add(f.normal.uniformScale(Math.sin(u * Math.PI) * 4 * S));
      const tr = this.spark.getTransform();
      tr.setWorldPosition(p);
      tr.setWorldScale(vec3.one().uniformScale(Math.max(1.6, 1.2 * S) * (1 - 0.4 * u)));
      if (u >= 1) this.sparkT = -1;
    }

    // On the solve the studs ripple down the spine one after another.
    const ripple = this.solvedAt >= 0 ? this.time - this.solvedAt : -1;
    for (let i = 0; i < this.studs.length; i++) {
      const st = this.studs[i];
      // A stud lights when its spark arrives.
      const arriving = this.sparkT >= 0 && this.sparkTo === i;
      const on = !!this.derived.beats[i] && !arriving;
      st.pop = on ? Math.min(1, st.pop + dt * 2.5) : 0;
      let pop = on ? 1 + 0.6 * Math.sin(Math.min(1, st.pop) * Math.PI) : 1;
      if (ripple >= 0) {
        const u = ripple - i * 0.15;
        if (u > 0 && u < 0.5) pop += 0.7 * Math.sin((u / 0.5) * Math.PI);
      }
      const size = Math.max(STUD_MIN_CM, 0.85 * S);
      st.obj.enabled = on;
      if (on) st.obj.getTransform().setWorldScale(vec3.one().uniformScale(size * pop));
      const rr = size * (on ? 1.9 * pop : 1.25);
      st.ring.getTransform().setWorldScale(new vec3(rr, 1, rr));
      setGlow(st.mat, dim(BRASS, 1.0));
      setGlow(st.ringMat, dim(BRASS, on ? 0.75 + 0.15 * Math.sin(this.time * 3 + i) : 0.28));
    }
  }

  /**
   * Touch points: only the object worth trying next (the storyboard's cue, after a pause),
   * the object in hand, and on Specs the handle a hand hovers near. A ghost dot rehearses the
   * cue object's motion so the player sees which way it goes.
   */
  private updateTouchPoints(f: BtpBookFrame): void {
    const S = f.propScale;
    const cue = !this.drag && this.cueAt >= 0 && this.time >= this.cueAt ? nextCue(this.level, this.state, this.derived) : null;
    const hovered = this.hoveredHandle();
    const shown: { h: BtpHandle; level: number }[] = [];
    let cueHandle: BtpHandle | null = null;
    const hs = cue || this.drag || hovered ? this.handles() : [];
    for (const h of hs) {
      const active = !!this.drag && this.drag.handle.key === h.key;
      const isCue = !!cue && cue[0] === h.key;
      if (isCue) cueHandle = h;
      if (active) shown.push({ h, level: 1 });
      else if (!this.drag && (isCue || h === hovered)) shown.push({ h, level: h === hovered ? 1 : 0.75 });
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.2);
    for (let i = 0; i < this.dots.length; i++) {
      const dot = this.dots[i];
      const item = shown[i];
      dot.enabled = !!item;
      if (!item) continue;
      const pop = this.grabPop > 0 && this.drag && this.drag.handle === item.h ? 1 + 2 * this.grabPop : 1;
      const size = Math.max(MIN_CUE_CM, 0.5 * S) * (item.level >= 1 ? 1.2 * pop : 0.85 + 0.25 * pulse);
      const tr = dot.getTransform();
      tr.setWorldPosition(item.h.grab.add(f.normal.uniformScale(0.7 * S)));
      tr.setWorldScale(vec3.one().uniformScale(size));
    }
    setGlow(this.dotMat, dim(CUE_LIGHT, 0.75 + 0.25 * pulse));

    // The crank circle of the dial being cued or turned.
    const dialH = this.drag && this.drag.handle.kind === "dial" ? this.drag.handle : cue ? hs.find((h) => h.key === cue[0] && h.kind === "dial") : undefined;
    this.crank.enabled = !!dialH;
    if (dialH && dialH.kind === "dial") {
      const [a, u] = this.dialBasis(dialH);
      const ct = this.crank.getTransform();
      ct.setWorldPosition(dialH.center);
      // The ring mesh lies in its XZ plane: its Y goes along the spin axis.
      ct.setWorldRotation(quat.lookAt(u, a));
      const d = 2 * this.crankCm(dialH);
      ct.setWorldScale(new vec3(d, 1, d));
      setGlow(this.crankMat, dim(CUE_LIGHT, this.drag ? 0.55 : 0.3 + 0.15 * pulse));
    }

    // The cue: a ripple of light spreading around the object ("touch here"), and a ghost dot
    // sliding along the object's path ("this way"), then a rest, then again.
    // The ripple keeps the storyboard's timing; the ghost that acts the move out waits for the
    // first hint after spread I (which teaches the gestures), so later spreads stay puzzles.
    this.cueGhost.enabled = !!cueHandle && (this.level === 0 || this.hintsGiven > 0);
    this.cueRing.enabled = !!cueHandle || this.pageTab.enabled;
    if (cueHandle) {
      // Ripple at the object's own height (above the cage bases), lying flat.
      const at = f.toBook(cueHandle.grab);
      this.showRipple(f, f.toWorld(at.x, at.y, Math.max(0.1 * S, at.z - 0.4 * S)), Math.max(4, cueHandle.radiusCm * 2.2), (this.time - this.cueAt) % 1.8);
      const path = this.cuePath(f, cueHandle);
      const cycle = ((this.time - this.cueAt) % 1.8) / 1.2;
      const u = Math.min(1, cycle);
      const ease = 1 - Math.pow(1 - u, 3);
      let p = cueHandle.grab.add(f.normal.uniformScale(1.1 * S)).add(path.uniformScale(ease));
      if (cueHandle.kind === "dial") {
        // Around the crank circle, a third of a turn the way that works.
        const [a, u, v] = this.dialBasis(cueHandle);
        const R = this.crankCm(cueHandle);
        const ang = cueHandle.sign * ease * (2 * Math.PI / 3);
        p = cueHandle.center.add(u.uniformScale(R * Math.cos(ang))).add(v.uniformScale(R * Math.sin(ang)));
      }
      const tr = this.cueGhost.getTransform();
      tr.setWorldPosition(p);
      tr.setWorldScale(vec3.one().uniformScale(Math.max(1.5, 1.1 * S) * (cycle > 1 ? 0 : 1 - 0.35 * u)));
    }
  }

  private crankCm(h: BtpDialHandle): number {
    const f = this.frame as BtpBookFrame;
    return h.crankCm || 3 * Math.min(1.5, f.propScale);
  }

  /** The cue ripple: a ring of light spreading around a point, every 1.8 s. */
  private showRipple(f: BtpBookFrame, at: vec3, radius: number, phase: number): void {
    const rip = phase / 1.8;
    const rt = this.cueRing.getTransform();
    rt.setWorldPosition(at);
    rt.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    const rr = radius * (0.75 + 0.75 * rip);
    rt.setWorldScale(new vec3(rr, 1, rr));
    setGlow(this.cueRingMat, dim(CUE_LIGHT, 0.95 * (1 - rip * rip)));
  }

  /** On Specs: the handle nearest a hovering hand (within its grab radius x 1.5), if any. */
  private hoveredHandle(): BtpHandle | null {
    if (this.drag) return null;
    const pts = this.hoverCache;
    if (pts.length === 0) return null;
    let best: BtpHandle | null = null;
    let bestScore = 1.5;
    for (const p of pts) {
      for (const h of this.handles()) {
        const score = p.distance(h.grab) / Math.max(MIN_HAND_RADIUS_CM, h.radiusCm);
        if (score < bestScore) {
          bestScore = score;
          best = h;
        }
      }
    }
    return best;
  }

  /** A cyan ring under each hand near the book: "this is where your pinch lands". */
  private updateCursor(f: BtpBookFrame): void {
    const pts = this.hoverCache;
    const p = pts.length > 0 ? pts[0] : null;
    this.cursor.enabled = !!p;
    if (!p) return;
    const S = f.propScale;
    const tr = this.cursor.getTransform();
    tr.setWorldPosition(p);
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    const r = Math.max(1.2, 0.9 * S);
    tr.setWorldScale(new vec3(r, 1, r));
  }

  private updateFlash(f: BtpBookFrame, dt: number): void {
    const fl = this.flash;
    fl.obj.enabled = fl.t >= 0;
    if (fl.t < 0) return;
    fl.t += dt;
    const u = Math.min(1, fl.t / fl.life);
    const tr = fl.obj.getTransform();
    tr.setWorldPosition(fl.at);
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    const r = Math.max(1.5, 1.2 * f.propScale) * (1 + 1.2 * u);
    tr.setWorldScale(new vec3(r, 1, r));
    setGlow(fl.mat, dim(fl.color, 0.9 * (1 - u)));
    if (u >= 1) fl.t = -1;
  }

  /** After the solve has played out: a brass tab on the spine's near end, "turn the page". */
  private updatePageTab(f: BtpBookFrame): void {
    const show = this.derived.solved && this.solvedAt >= 0 && this.time - this.solvedAt > PAGE_TAB_AFTER_S;
    if (show && !this.pageTab.enabled) {
      // The finish line has had its moment; now one short instruction that fits the line.
      // After the last spread, the book is complete and the corner begins it again.
      this.say(this.level === SPREAD_COUNT - 1 ? "Book complete.\nPinch the glowing corner to read again." : "Pinch the glowing corner\nto turn the page.", true);
      this.logHandlesIn = 0.2;
      this.cueAt = this.time;
    }
    this.pageTab.enabled = show;
    if (!show) return;
    const S = f.propScale;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
    // The corner lifts and settles, as if the page wants turning; it tilts up off the page
    // around the corner's diagonal.
    const lift = (0.35 + 0.25 * pulse) * S;
    const at = f.toWorld(PAGE_TAB_XY[0], PAGE_TAB_XY[1], lift);
    const diag = f.right.add(f.towardReader).normalize();
    const tilt = quat.angleAxis((18 + 14 * pulse) * (Math.PI / 180), diag);
    const tr = this.pageTab.getTransform();
    tr.setWorldPosition(at);
    tr.setWorldRotation(tilt.multiply(quat.lookAt(f.towardReader, f.normal)));
    const side = Math.max(3.5, 3 * S);
    tr.setWorldScale(new vec3(side, Math.max(0.12, 0.08 * S), side));
    setGlow(this.pageTabMat, dim(BRASS, 0.8 + 0.2 * pulse));
    // The same "touch here" ripple as every other cue.
    if (!this.drag) this.showRipple(f, at, 3.2 * S, (this.time - this.cueAt) % 1.8);
  }

  /** The motion a handle makes when used the right way (world vector). */
  private cuePath(f: BtpBookFrame, h: BtpHandle): vec3 {
    const S = f.propScale;
    switch (h.kind) {
      case "slide": {
        if (h.axis === "z") return f.normal.uniformScale(h.sign * 0.8 * h.span);
        const dir = h.axis === "y" ? f.towardReader : f.right;
        const units = Math.min(h.span, 120) * 0.8;
        const cm = units * (h.axis === "y" ? f.cmPerUnitY : f.cmPerUnitX);
        return dir.uniformScale(h.sign * Math.max(1.5 * S, cm));
      }
      case "hinge": {
        const [t] = this.hingeTangent(h, h.fromEngine(h.value));
        return t.uniformScale(2.2 * S);
      }
      case "carry":
        return h.target.sub(h.grab);
      case "dial":
        // Drawn as an arc by updateTouchPoints.
        return vec3.zero();
    }
  }

  private updateGhost(f: BtpBookFrame): void {
    const d = this.drag;
    const show = !!d && d.moved;
    this.ghost.enabled = show;
    this.ghostSelf.enabled = show;
    if (!show || !d) return;
    const S = f.propScale;
    const rot = quat.lookAt(f.towardReader, f.normal);
    const g = this.ghost.getTransform();
    g.setWorldPosition(f.toWorld(BOOK_W - d.book.x, d.book.y, 0.08 * S));
    g.setWorldRotation(rot);
    g.setWorldScale(new vec3(2.6 * S, 1, 2.6 * S));
    const me = this.ghostSelf.getTransform();
    me.setWorldPosition(f.toWorld(d.book.x, d.book.y, 0.06 * S));
    me.setWorldRotation(rot);
    me.setWorldScale(new vec3(1.6 * S, 1, 1.6 * S));
  }

  // ------------------------------------------------------------------ text on the book

  private makeLabel(obj: SceneObject): Text | null {
    try {
      const t = obj.createComponent("Component.Text") as Text;
      t.text = "";
      t.size = 32;
      t.horizontalAlignment = HorizontalAlignment.Center;
      t.verticalAlignment = VerticalAlignment.Center;
      t.horizontalOverflow = HorizontalOverflow.Wrap;
      t.twoSided = true;
      t.enableRichText = false;
      t.italic = false;
      t.weight = 400;
      t.textFill.color = new vec4(1.0, 0.94, 0.8, 1);
      // Wrap to the book (the rect is set per frame from its width) and shrink, never spill.
      t.verticalOverflow = VerticalOverflow.Shrink;
      // Always readable: drawn last and over the props (spread III's statues stand between the
      // reader and the far edge, taller than the text sits).
      t.depthTest = false;
      t.renderOrder = 1000;
      return t;
    } catch (e) {
      print(LOG_PREFIX + "book text unavailable: " + e);
      return null;
    }
  }

  /**
   * One line of text just beyond the far edge of the book. It stands on the page and leans
   * back toward the reader's eye (clamped), so looking down at a table does not squash it.
   */
  private updateLabel(f: BtpBookFrame, dt: number): void {
    if (!this.label) return;
    this.labelAge += dt;
    const S = f.propScale;
    // Above the far edge, and clear of the spread's tallest prop (spread III's statues).
    const propTop = this.view && this.view.propTopCm ? this.view.propTopCm() : 0;
    const pos = f.toWorld(SPINE_X, -60, Math.max(4.6 * S, propTop + 1.5 * S));
    const tr = this.labelObj.getTransform();
    tr.setWorldPosition(pos);
    let toEye = f.towardReader;
    if (this.camera) {
      const c = this.camera.getTransform().getWorldPosition().sub(pos);
      if (c.length > 1e-3) toEye = c.normalize();
    }
    // Split toward-eye into its flat part and its rise; clamp the lean from upright.
    const rise = toEye.dot(f.normal);
    let flat = toEye.sub(f.normal.uniformScale(rise));
    flat = flat.length > 1e-3 ? flat.normalize() : f.towardReader;
    const maxLean = (LABEL_MAX_LEAN_DEG * Math.PI) / 180;
    const lean = Math.min(maxLean, Math.max(0, Math.asin(Math.max(-1, Math.min(1, rise)))));
    const facing = flat.uniformScale(Math.cos(lean)).add(f.normal.uniformScale(Math.sin(lean)));
    const textUp = f.normal.uniformScale(Math.cos(lean)).sub(flat.uniformScale(Math.sin(lean)));
    tr.setWorldRotation(quat.lookAt(facing, textUp));
    tr.setWorldScale(vec3.one().uniformScale(LABEL_SCALE * S));
    // Text-local units: the spread's width x LABEL_WIDTH_FRAC across, about two lines high.
    const halfW = (LABEL_WIDTH_FRAC * BOOK_W * f.cmPerUnitX) / (2 * LABEL_SCALE * S);
    if (Math.abs(halfW - this.labelHalfW) > 0.01) {
      this.labelHalfW = halfW;
      this.label.worldSpaceRect = Rect.create(-halfW, halfW, -1.05, 1.05);
    }
    // Fresh messages are bright, then settle so the book stays the focus (written only on change).
    const k = Math.round(Math.max(0.85, 1 - Math.max(0, this.labelAge - 5) * 0.05) * 50) / 50;
    if (k !== this.labelK) {
      this.labelK = k;
      this.label.textFill.color = new vec4(1.0 * k, 0.94 * k, 0.8 * k, 1);
    }
  }
}
