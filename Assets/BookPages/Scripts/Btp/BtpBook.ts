/**
 * BtpBook — plain TS controller for the Between Two Pages spreads (not a @component).
 *
 * Owns: the book frame (from the cropped quad), the current spread's engine state, the
 * direct-manipulation loop (pointer -> handle -> normalized value -> reduce), and the
 * book-wide layer: the page outline and spine (left page cool, right warm), studs on the
 * spine (one per beat, hollow until earned, with a spark flying from the prop that earned
 * it), the next-step cue (a sky-blue ripple plus a ghost of the motion), a hover cursor for the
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
 * A pinch that grabs nothing near a probe is a working tap or a "not yet" (actionTakes decides).
 * Expects: Main to call update(dt) each frame, forward Preview touches, and call
 *   cancelGesture() when a two-hand crop starts.
 * Must not: touch the UI panel directly (status text goes out through onStatus).
 */

import type { BookPagesSurfaceQuad } from "../BookPagesSceneContracts";
import { BOOK_H, BOOK_W, BtpBookFrame, SPINE_X } from "./BtpBookFrame";
import type { BtpViewBasis } from "./BtpBookFrame";
import { BtpAudio } from "./BtpAudio";
import { MUSIC_LEVEL, MUSIC_LOOPS, MUSIC_SOLVE, MUSIC_STEP, glide, musicMix, solveDuck } from "./BtpMusic";
import { BtpOpening } from "./BtpOpening";
import { actionTakes, blocked, carried, derive, initial, meta, nextCue, reduce, soundFor, stepHint, dropAccepted } from "./BtpEngine";
import type { BtpAction, BtpSound, Derived, Level, SpreadState } from "./BtpEngine";
import type { BtpEnvironment } from "./BtpEnvironment";
import { BtpSkyPortal } from "./BtpSkyPortal";
import { evaluateFail, failMeta, initialFailState } from "./BtpFailRules";
import type { SpreadFailState } from "./BtpFailRules";
import { BtpJuice } from "./BtpJuice";
import { BtpLightRig, PALETTE } from "./BtpLightRig";
import { BtpShadows } from "./BtpShadows";
import { BtpPointer } from "./BtpPointer";
import type { BtpPointerSample } from "./BtpPointer";
import {
  BRASS,
  IVORY,
  LEFT_TINT,
  PageCurl,
  PageLeaf,
  RIGHT_TINT,
  WARM,
  dim,
  forgetGlow,
  glowMaterial,
  meshObject,
  overlay,
  setGlow, setGlowK,
  unitBox,
  unitRing,
  unitSphere,
} from "./BtpPrims";
import { SPREAD_COUNT, turnPage } from "./BtpProgress";
import { SpatialSfxBank } from "./BtpSpatialSfx";
import { lightJoProp, setBookFont } from "./BtpViewBase";
import { BtpEndingDirector, createDefaultEndingDirector } from "./BtpEndingDirector";
import { buildEndingSnapshot } from "./BtpEndingShared";
import type { EndingId, EndingInputSnapshot, EndingModelId, EndingSoundCue } from "./BtpEndingShared";
import { BtpWowMoments } from "./BtpWowMoments";
import { BtpHandoff, alongIndex, bezier1, carryPull, detentHit, gestureWords, rehearsalPose, shouldRehearse, slideEnd } from "./BtpGuide";
import type { BtpCarryHandle, BtpDialHandle, BtpDragView, BtpHandle, BtpHingeHandle, BtpSlideHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { hasSpreadView, spreadView } from "./BtpSpreads";

/** A hint in a few words: the first clause, at most five words. */
function terse(text: string): string {
  const first = text.split(/[.;:\n—]/)[0].trim();
  const words = first.split(/\s+/);
  return words.length > 5 ? words.slice(0, 5).join(" ") : first;
}

const LOG_PREFIX = "[BtpBook] ";
/** Seconds the music waits after starting a spread's loops before it may restart them (a streamed
 *  MP3 can take a while to report it is playing; restarting sooner churned the players). */
const MUSIC_RESTART_GAP = 3;
const ROMAN = ["I", "II", "III", "IV", "V"];
/** Text hints show only after this many failed attempts at a step, or this much idle time (s). */
const HINT_FAILS = 2;
/** After a fail: the dramatic beat, then the smooth rewind (s). */
const FAIL_BEAT_S = 1.2;
const FAIL_REWIND_S = 0.8;
/** After a step lands, a thread of light runs from it to the next object over this long (s). */
const HANDOFF_S = 0.75;
/** The thread's tail, as a fraction of its length. */
const THREAD_TAIL = 0.55;
const THREAD_DOTS = 10;
/** The next object's cue follows the thread this soon after it lands (s). */
const CUE_AFTER_HANDOFF_S = 0.1;
/** A refused move points at what to do instead at most this often (s). */
const POINT_GAP_S = 2.5;
/** Idle this long and the ghost acts the next move out, on every spread (s). */
const GHOST_AFTER_IDLE_S = 4;
/** Dots that mark the path the cued (or held) object moves along. */
const PATH_DOTS = 12;
/** No reach for the next object this long after a hand-off: the thread runs once more (s). */
const THREAD_REPLAY_S = 3;
/** After a hand-off, the message about what happened stands this long before the next step's line (s). */
const STEP_LINE_AFTER_S = 1.8;
/** One ghost rehearsal (pinch, travel, let go) lasts this long (s). */
const GHOST_ONCE_S = 2.2;
/** The game's very first step (spread I's opening cue), where the ghost rehearses until it is done. */
const FIRST_STEP_KEY = ((): string => {
  const s0 = initial(0);
  const cue = nextCue(0, s0, derive(0, s0));
  return cue ? cue[0] : "";
})();
/** A spread's goal stands this long before its first step's line (s). */
const GOAL_THEN_STEP_S = 4.5;
/** Scale of the gesture tag beside the cued object (text units to cm, x prop scale). */
const TAG_SCALE = 2.6;
const HINT_AFTER_S = 10;
const REPEAT_HINT_AFTER_S = 30;
const MOVE_THRESHOLD_CM = 0.3;
/** Each half of the book text's cross-fade (s). */
const LABEL_FADE_S = 0.12;
/** Score bias for the handle already hovered (below 1 keeps it). */
const HOVER_KEEP = 0.8;
/** Seconds over which the travel that started a drag is taken up (no first-frame jump). */
const CATCH_UP_S = 0.08;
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
const CUE_AFTER_MOVE_S = 1.6;
const CUE_AFTER_TAP_S = 1.35;
const CUE_AFTER_PLACE_S = 3.5;
const BLOCKED_SOUND_GAP_S = 0.32;
const MIN_CUE_CM = 0.8;
const STUD_Y = [60, 100, 140, 180];
const STUD_MIN_CM = 1.8;
/** After a solve, the near-right page corner dog-ears up ("turn the page") after this delay (s). */
/** The spread's finish line stands this long before the page corner is offered (s). */
const PAGE_TAB_AFTER_S = 4;
/** Turning the page by hand: released past this angle (rad) it goes over, short of it it falls back. */
const TURN_COMMIT_RAD = Math.PI / 2;
/** ...unless flicked toward the spine at least this fast (rad/s). */
const TURN_FLICK_RAD_S = 3;
/** How quickly the held leaf follows the hand (1/s), and its free swing after release (rad/s). */
const TURN_FOLLOW = 14;
/** A held page follows the hand relative to the grab, blending into its absolute angle over this much turn (rad). */
const TURN_BLEND_RAD = 0.6;
/** How fast (1/s) a released page's swing blends from the hand's speed into its fall. */
const TURN_BLEND = 6;
const TURN_SWING_RAD_S = 4.2;
/** The turned leaf lies on the left page this long, fading, as the next spread opens. */
const TURN_SETTLE_S = 0.45;
const SPARK_S = 0.7;
/** The menu panel stands this far behind the book's far edge (cm). */
const MENU_BEHIND_CM = 15;
/** The pages' border fades out over this long once the eggs are first moved (s). */
const BORDER_FADE_S = 0.6;
const GHOST = PALETTE.GESSO;
/** The cue's own color: Magritte sky, so "try this" stands out from the gilt and gesso props. */
const CUE_LIGHT = PALETTE.MAGRITTE_SKY;
/** "Not here": vermilion. */
const REFUSE = PALETTE.VERMILION;
/** "Nothing here": a quiet gesso ring (sky means "try this"; it must not mean "missed"). */
const MISS = new vec4(PALETTE.GESSO.x * 0.8, PALETTE.GESSO.y * 0.8, PALETTE.GESSO.z * 0.8, 1);
const GILT = PALETTE.GILT;
const KEEPSAKE_LIFT_CM = 3;
/** The book text block: this fraction of the spread's width, at most two lines tall. */
const LABEL_WIDTH_FRAC = 0.9;
const FLASH_S = 0.8;
/** World scale of the book text per unit of prop scale (Text.size 32 at this scale is ~1.4 cm caps). */
const LABEL_SCALE = 3.8;
/** The title line sits this far above the goal block (text-local units). */
const TITLE_RAISE = 1.6;
/** The label leans back toward the eye, but never past this (deg from upright). */
const LABEL_MAX_LEAN_DEG = 55;

interface Drag {
  handle: BtpHandle;
  /** A reckless strike already counted in this gesture. */
  struck?: boolean;
  /** Engine state before the grab: restored if the gesture is cancelled. */
  startState: SpreadState;
  startValue: number;
  startBook: vec3;
  startWorld: vec3;
  grabHeight: number;
  /** hinge: openness so far, and the (eased) hand position it was last advanced from: the pull
   *  is followed step by step along the swing at the current angle, so a hand that follows the
   *  knob round its arc keeps opening it all the way. */
  open: number;
  lastWorld: vec3;
  /** The book frame at the grab: a slide is read through it, so a tracking correction under a
   *  still hand does not move the value (the parts still follow the new pose). */
  frame0: BtpBookFrame;
  /** The last move sample (replayed at release to finish an ease the hand outran). */
  lastSample?: BtpPointerSample;
  /** dial: the pointer's angle around the centre at the last sample, and the turn so far (rad). */
  lastAngle: number;
  turned: number;
  /** The travel it took to count as a drag (book): eased in over CATCH_UP_S, not landed at once. */
  lag: vec3 | null;
  moved: boolean;
  book: vec3;
  transient: number;
  carryWorld: vec3 | null;
  carryOffset: vec3;
  /** When the drag first moved (s): a carried object eases from where it was pinched into the fingers. */
  movedAt: number;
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
/** Prop one-shots voiced at the prop in hand (or last touched) through the spatial bank. */
const PROP_SOUNDS: { [name: string]: boolean } = { tick: true, rattle: true, beat: true, flutter: true };
/** The keepsake each spread's page carries over as it turns (by outgoing spread). */
const LEAF_KEEPSAKES: ("cage" | "shard" | "valve" | "dove" | "lantern")[] = ["cage", "shard", "valve", "dove", "lantern"];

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
  private opening: BtpOpening | null = null;
  private openingGrabs = 0;
  private handleCache: BtpHandle[] = [];
  private handleCacheValid = false;
  /** Last visibility written per object (setOn): idle frames skip the native write. Every
   *  visibility change of this controller's objects goes through setOn, so it never goes stale. */
  private shown = new Map<SceneObject, boolean>();

  private drag: Drag | null = null;
  private lastMessage = "";
  private time = 0;
  private idle = 0;
  private lastBlockedSound = -10;
  private cueAt = -1;
  private wasSolved = false;
  private wow: BtpWowMoments | null = null;
  private solvedAt = -1;
  private logHandlesIn = -1;
  private loggedHandleCount = -1;
  /** The handle the hand hovered last (hysteresis). */
  private hoverKey = "";
  private juice: BtpJuice | null = null;
  private juiceKey = "";
  private juiceObj(h: BtpHandle | null): SceneObject | null {
    try {
      return h && this.juice ? this.juice.pick(this.root, h.grab, Math.max(1, h.radiusCm)) : null;
    } catch (e) {
      print("BTP-ERR juiceObj: " + e);
      return null;
    }
  }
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
  private lastHint = "";

  // book-wide visuals
  private mats: (Material | null)[] = [];
  private edges: { obj: SceneObject; mat: Material | null; tint: vec4; spine: boolean }[] = [];
  /** The pages' border and the spine line frame the opening until the eggs are first moved, then fade for the reading. */
  private borderK = 1;
  private borderOff = false;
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
  /** The dog-eared corner's paper (the rim uses pageTabMat), its mesh, and its pinch point. */
  private pageSheetMat: Material | null;
  private pageCurl!: PageCurl;
  private pageTabAt = vec3.zero();
  /** The page being turned by hand (null when none): its swing over the spine and what it is doing. */
  private leaf!: SceneObject;
  private leafSheetMat: Material | null;
  private leafRimMat: Material | null;
  private pageLeaf!: PageLeaf;
  private leafBackMat: Material | null = null;
  private leafSheetVis: RenderMeshVisual | null = null;
  private leafBackVis: RenderMeshVisual | null = null;
  /** Unscaled twin of the leaf's hinge: PageLeaf hangs its 3D keepsake here. */
  private leafHinge!: SceneObject;
  /** Each spread's page art (null where it failed to load): the turning leaf shows it. */
  private leafArt: (Texture | null)[] = [];
  private orb!: SceneObject;
  private orbMat: Material | null = null;
  private lightRig!: BtpLightRig;
  private shadows!: BtpShadows;
  /** Per-spread surround: off (the backgrounds did not work on device). */
  private salon: BtpEnvironment | null = null;
  private skyPortal!: BtpSkyPortal;
  private fail: SpreadFailState = initialFailState();
  private failAt = -1;
  private failReset = false;
  private perilRing!: SceneObject;
  private perilMat: Material | null = null;
  private perilSent = -1;
  private failedAttempts = 0;
  /** Decides when the step has really changed (judged with the hand free). */
  private handoff = new BtpHandoff();
  /** Where the player last had hold of something (book space): the hand-off thread starts there. */
  private touchedBook: vec3 | null = null;
  private lastPointAt = -10;
  /** A thread of light from what just changed (book space) to a handle (re-read every frame). */
  private thread: { fromBook: vec3; toKey: string; toSeat: boolean; t: number } | null = null;
  /** The hand-off's follow-ups: the thread again if nothing is grabbed, and the next step's line. */
  private threadReplayAt = -1;
  private grabsAtHandoff = 0;
  private stepLineAt = -1;
  /** When the ghost's current rehearsal began, and until when it plays after a hand-off. */
  private ghostFrom = -1;
  private ghostUntil = -1;
  /** The path is refilled into this one array every frame. */
  private pathBuf: vec3[] = [];
  private takenMemo: { state: SpreadState; id: BtpCarryHandle["id"]; taken: boolean } | null = null;
  /** Ghost rehearsals are per step: set when the step began, cleared by a hand-off. */
  private stepHinted = false;
  /** The spread's title and goal in the book's display face (setFont); instructions stay in the default face. */
  private titleLabel: Text | null = null;
  /** When play() last ran: a tap's tick is skipped when the engine already answered with a sound. */
  private lastSoundAt = -1;
  /** Whether the line now showing is the title (so a reframe restores it in the same face). */
  private lastWasTitle = false;
  /** Label cross-fade: seconds into it (-1 idle), and the line waiting to be swapped in. */
  private labelSwap = -1;
  /** The tallest prop's height the book text clears (cm), smoothed. */
  private labelTop = 0;
  private pendingBody: string | null = null;
  private pendingHead = "";
  /** The chevron on the path (two thin bars), and the gesture tag beside the cued object. */
  private pathArrow: SceneObject[] = [];
  private stepTag: Text | null = null;
  private stepTagObj: SceneObject;
  private threadDots: SceneObject[] = [];
  private threadMat: Material | null;
  /** The cued object's path ahead (feedforward) and its end stop. */
  private pathDots: SceneObject[] = [];
  private pathMat: Material | null;
  private pathEnd: SceneObject;
  private pathEndMat: Material | null;
  /** Where a carried object goes: a ring on the page that answers as the object nears. */
  private socket: SceneObject;
  private socketMat: Material | null;
  /** The ghost's pinch: a ring that closes on the ghost as it takes hold, opens as it lets go. */
  private ghostPinch: SceneObject;
  private ghostPinchMat: Material | null;
  /** The leaf has been carried past upright (where letting go turns the page). */
  private turnCrossed = false;
  /** The turn-the-page line has been said for this solve. */
  private tabSaid = false;
  private turn: { phase: "drag" | "over" | "back" | "settle"; theta: number; target: number; speed: number; t: number; reading0?: number } | null = null;
  private ghost: SceneObject;
  private ghostSelf: SceneObject;
  private label: Text | null = null;
  private labelObj: SceneObject;
  private labelAge = 0;
  private labelK = -1;
  private labelHalfW = -1;
  private sounds: { [name: string]: AudioComponent | null } = {};
  /** Music (BtpMusic): one player per track, its track assigned once at load and never swapped
   *  (re-pointing a playing streamed MP3 at another file froze the Preview); the current spread's
   *  loops (started together) with their gliding volume. */
  private musicPlayers: { [id: string]: AudioComponent | null } = {};
  private musicLoops: { id: string; a: AudioComponent; gain: number }[] = [];
  /** The level whose loops are playing (-1 none). */
  private musicFor = -1;
  /** When the loops were last started (a player can take a moment to report it is playing). */
  private musicStartedAt = -1;
  /** Loop restarts by the stopped-loop watchdog (logged; it waits MUSIC_RESTART_GAP between tries). */
  private musicRestarts = 0;
  private tracks: { [name: string]: AudioTrackAsset | null } = {};
  private spatialSfx: SpatialSfxBank | null = null;
  /** Spread II's mirror shard keepsake has been earned this reading (spread III arrives with it). */
  private shardCarried = false;
  /** Spread III's ember (from III solved) and spread IV's dove (from IV solved) keepsakes, earned this reading. */
  private emberCarried = false;
  private doveCarried = false;
  private sfxVolume: number;
  private music: BtpAudio | null = null;
  /** Last danger level sent to the music layer (-1: none yet). */
  private musicDanger = -1;
  /** The post-book ending: scheduled when the last spread solves, runs until Replay / Close. */
  private ending: BtpEndingDirector = createDefaultEndingDirector();
  private endingPendingAt: number | null = null;
  /** The book was lifted (reframed) during or just before the ending: replay it once placed. */
  private endingResume = false;
  /** The ending a lift interrupted: the same one plays again (not the next in the shuffle). */
  private endingResumeId: EndingId | null = null;
  /** The book is won: from spread V's solve through the ending (and after Close), until a new reading. */
  private endingHidesReset = false;
  /** True while the ending has put the spread's picture away (so the pipe reads against the room). */
  private spreadPutAway = false;
  private prevPinchPoint: vec3 | null = null;
  private wasPinching = false;
  private bookFont: Font | null = null;

  constructor(camera: Camera | null, isEditor: boolean, glowBase: Material | null, sfxVolume: number, cb: BtpBookCallbacks) {
    this.camera = camera;
    this.isEditor = isEditor;
    this.glowBase = glowBase;
    this.sfxVolume = sfxVolume;
    this.cb = cb;
    this.root = global.scene.createSceneObject("BtpBook");
    this.setOn(this.root, false);
    try {
      this.spatialSfx = new SpatialSfxBank(this.root);
    } catch (e) {
      this.spatialSfx = null;
    }
    this.lightRig = new BtpLightRig(this.root, glowBase);
    this.shadows = new BtpShadows(this.root, glowBase);
    this.skyPortal = new BtpSkyPortal(this.root, glowBase);
    try {
      // BtpAudio keeps the page-turn, fail-reset and keepsake cues; the score itself (loops, solve
      // phrase) is BtpMusic's (Vincent's), which follows BtpAudio's mute, active state and SFX duck.
      this.music = new BtpAudio(this.root, Math.min(1, sfxVolume * 0.65));
    } catch (e) {
      this.music = null;
    }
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
    this.setOn(this.spark, false);
    this.dotMat = this.glow(dim(CUE_LIGHT, 0.9));
    for (let i = 0; i < 4; i++) this.dots.push(meshObject("TouchPoint_" + i, this.root, sphere, this.dotMat));
    this.cueRingMat = this.glow(dim(CUE_LIGHT, 0.8));
    this.cueGhost = meshObject("CueGhost", this.root, sphere, this.glow(dim(CUE_LIGHT, 0.9)));
    this.cueRing = meshObject("CueRipple", this.root, ring, this.cueRingMat);
    this.crankMat = this.glow(dim(CUE_LIGHT, 0));
    this.crank = meshObject("DialCrank", this.root, ring, this.crankMat);
    this.setOn(this.crank, false);
    this.cursorMat = this.glow(dim(CUE_LIGHT, 0.7));
    this.cursor = meshObject("PinchCursor", this.root, ring, this.cursorMat);
    this.setOn(this.cursor, false);
    const flashMat = this.glow(dim(WARM, 0));
    this.flash = { obj: meshObject("MissFlash", this.root, ring, flashMat), mat: flashMat, at: vec3.zero(), color: WARM, t: -1, life: 0.5 };
    this.setOn(this.flash.obj, false);
    this.pageTabMat = this.glow(dim(BRASS, 0));
    this.pageSheetMat = this.glow(dim(IVORY, 0));
    // The page's own corner, dog-eared: a curled flap of paper with a lit brass edge.
    this.pageTab = global.scene.createSceneObject("PageTurnTab");
    this.pageTab.setParent(this.root);
    this.pageCurl = new PageCurl();
    const curlSheet = meshObject("PageCornerSheet", this.pageTab, this.pageCurl.sheet, this.pageSheetMat);
    const curlRim = meshObject("PageCornerRim", this.pageTab, this.pageCurl.rim, this.pageTabMat);
    this.pageCurl.bind(
      curlSheet.getComponent("Component.RenderMeshVisual") as RenderMeshVisual,
      curlRim.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    );
    this.setOn(this.pageTab, false);
    // The leaf you turn: the right page itself, hinged at the spine.
    this.leafSheetMat = this.glow(dim(IVORY, 0));
    this.leafRimMat = this.glow(dim(BRASS, 0));
    this.leaf = global.scene.createSceneObject("PageLeaf");
    this.leaf.setParent(this.root);
    this.pageLeaf = new PageLeaf();
    const leafSheet = meshObject("PageLeafSheet", this.leaf, this.pageLeaf.sheet, this.leafSheetMat);
    meshObject("PageLeafRim", this.leaf, this.pageLeaf.rim, this.leafRimMat);
    this.leafBackMat = this.glow(dim(IVORY, 0));
    const leafBack = meshObject("PageLeafBack", this.leaf, this.pageLeaf.back, this.leafBackMat);
    this.leafSheetVis = leafSheet.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    this.leafBackVis = leafBack.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    // The leaf object is scaled to the page (W, W, H); the keepsake needs an unscaled parent.
    this.leafHinge = global.scene.createSceneObject("PageLeafHinge");
    this.leafHinge.setParent(this.root);
    this.pageLeaf.bindVisuals(this.leafSheetVis, this.leafBackVis, this.leafHinge);
    this.loadLeafArt();
    this.orbMat = this.glow(dim(GILT, 0));
    this.orb = meshObject("KeepsakeOrb", this.root, unitSphere(), this.orbMat);
    this.setOn(this.orb, false);
    this.perilMat = this.glow(dim(PALETTE.VERMILION, 0));
    this.perilRing = meshObject("PerilPulse", this.root, unitRing(), this.perilMat);
    this.setOn(this.perilRing, false);
    this.setOn(this.leaf, false);
    // Guidance: the hand-off thread, the path ahead, the seat ring and the ghost's pinch.
    this.threadMat = this.glow(dim(CUE_LIGHT, 0.95));
    for (let i = 0; i < THREAD_DOTS; i++) {
      const d = meshObject("HandoffThread_" + i, this.root, sphere, this.threadMat);
      this.setOn(d, false);
      this.threadDots.push(d);
    }
    this.pathMat = this.glow(dim(CUE_LIGHT, 0.5));
    for (let i = 0; i < PATH_DOTS; i++) {
      const d = meshObject("PathDot_" + i, this.root, sphere, this.pathMat);
      this.setOn(d, false);
      this.pathDots.push(d);
    }
    this.pathEndMat = this.glow(dim(CUE_LIGHT, 0.8));
    this.pathEnd = meshObject("PathEnd", this.root, ring, this.pathEndMat);
    this.setOn(this.pathEnd, false);
    this.socketMat = this.glow(dim(CUE_LIGHT, 0.7));
    this.socket = meshObject("CarrySeat", this.root, ring, this.socketMat);
    this.setOn(this.socket, false);
    this.ghostPinchMat = this.glow(dim(CUE_LIGHT, 0.8));
    this.ghostPinch = meshObject("GhostPinch", this.root, ring, this.ghostPinchMat);
    this.setOn(this.ghostPinch, false);
    for (let i = 0; i < 2; i++) {
      const arm = meshObject("PathArrow_" + i, this.root, box, this.pathEndMat);
      this.setOn(arm, false);
      this.pathArrow.push(arm);
    }
    for (const o of [...this.threadDots, ...this.pathDots, ...this.pathArrow, this.pathEnd, this.socket, this.ghostPinch, this.cueGhost]) overlay(o);
    const ghostMat = this.glow(dim(GHOST, 0.8));
    this.ghost = meshObject("GhostHand", this.root, ring, ghostMat);
    this.ghostSelf = meshObject("GhostHandSelf", this.root, ring, ghostMat);
    this.labelObj = global.scene.createSceneObject("BookLine");
    this.labelObj.setParent(this.root);
    this.label = this.makeLabel(this.labelObj);
    this.stepTagObj = global.scene.createSceneObject("StepTag");
    this.stepTagObj.setParent(this.root);
    this.stepTag = this.makeLabel(this.stepTagObj);
    if (this.stepTag) this.stepTag.worldSpaceRect = Rect.create(-7, 7, -1.1, 1.1);
    this.setOn(this.stepTagObj, false);
    this.loadSounds();
    this.loadMusic();
  }

  private glow(color: vec4): Material | null {
    const m = glowMaterial(this.glowBase, color);
    this.mats.push(m);
    return m;
  }

  get isPlaced(): boolean {
    return this.placed;
  }

  /**
   * Where the menu panel stands once the book is down: centred on the spine, MENU_BEHIND_CM past
   * the book's far edge (beyond the furthest pop-up), on the table plane. Null while not placed.
   */
  menuAnchor(): vec3 | null {
    const f = this.frame;
    if (!this.placed || !f) return null;
    try {
      // The far edge is whichever of the two spine ends lies further from the reader.
      const a = f.toWorld(SPINE_X, 0, 0);
      const b = f.toWorld(SPINE_X, BOOK_H, 0);
      const far = a.dot(f.towardReader) < b.dot(f.towardReader) ? a : b;
      return far.add(f.towardReader.uniformScale(-MENU_BEHIND_CM));
    } catch (e) {
      return null;
    }
  }

  /** Lifted by Reset and not yet placed again (unlift() puts it back where it was). */
  get isLifted(): boolean {
    return this.lifted;
  }

  get isDragging(): boolean {
    return this.drag !== null || this.turningByHand;
  }

  /** Seconds since the current drag (or the page held for turning) started (0 when none). */
  get dragAge(): number {
    if (this.drag) return this.drag.age;
    return this.turningByHand && this.turn ? this.turn.t : 0;
  }

  private get turningByHand(): boolean {
    return !!this.turn && this.turn.phase === "drag";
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
    this.setOn(this.root, true);
    this.music?.setActive(true);
    this.music?.start();
    const first = !this.placed;
    this.placed = true;
    this.pointer.setEnabled(true);
    this.layoutStatic(frame);
    // First, so announceGoal's ghost window starts when this cue appears.
    this.cueAt = this.time + CUE_AFTER_PLACE_S;
    if (first) {
      this.opening = new BtpOpening(this.root, this.glowBase);
      this.opening.place(frame);
      try {
        const hs = this.view.handles(this.state, this.derived);
        if (hs.length > 0) {
          const bp = frame.toBook(hs[0].grab);
          this.opening.setTarget(bp.x, bp.y);
        }
      } catch (e) { print("BTP-ERR opening.setTarget: " + e); }
      this.openingGrabs = this.grabs;
      this.opening.start();
      this.announceGoal();
      this.play("reveal");
    } else {
      // Main showed "Finding the pages..." while re-framing: put the current line back, in the
      // face it was shown in.
      this.say(this.lastMessage, true, this.lastWasTitle);
    }
    this.handleCacheValid = false;
    this.logHandlesIn = 1.2;
    this.resumeEnding();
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
    try { this.opening?.place(frame); } catch (e) { print("BTP-ERR opening.place: " + e); }
    this.layoutStatic(frame);
    this.handleCacheValid = false;
    return true;
  }

  /** Recovery UI: show this step's hint now, skipping the idle timer. */
  public requestHint(): void {
    if (this.derived.solved || this.failAt >= 0) return;
    const text = stepHint(this.level, this.state, this.derived);
    if (!text) return;
    this.idle = 0;
    this.failedAttempts = 0;
    this.lastHint = text;
    this.hintsGiven++;
    this.stepHinted = true;
    this.say(terse(text), true);
  }

  /** Recovery UI: reset only the active spread (earlier spreads and keepsakes stay), no fail beat. */
  public restartCurrentSpread(): void {
    this.restart(false);
  }

  /** Start the current spread over (keeps the book where it is and the built scene). */
  restart(silent = false): void {
    this.cancelEnding();
    this.failAt = -1;
    this.failReset = false;
    this.cancelGesture();
    this.dropTurn();
    this.resetProgress();
    if (!silent) this.music?.onFailReset();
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
    // The ending is anchored to this frame: stop it (mic, rigs) and play it again on the next
    // placement instead of running on, invisible, at the old pose.
    const hadEnding = this.ending.isActive() || this.endingPendingAt !== null;
    const interrupted = this.ending.getCurrentId();
    this.cancelEnding();
    this.endingResume = hadEnding;
    this.endingResumeId = interrupted;
    this.failAt = -1;
    this.failReset = false;
    this.cancelGesture();
    this.dropTurn();
    this.clearGuidance();
    this.placed = false;
    this.lifted = true;
    this.music?.setActive(false);
    this.pointer.setEnabled(false);
    if (this.view) this.view.setVisible(false);
    this.setOn(this.root, false);
  }

  /** Put a lifted book back where it was (the reframe failed). */
  unlift(): void {
    if (!this.lifted || !this.frame) return;
    this.lifted = false;
    this.placed = true;
    this.music?.setActive(true);
    // lift() cleared the pending guidance: the step's line comes back shortly.
    this.stepLineAt = this.time + 1;
    this.setOn(this.root, true);
    this.music?.start();
    if (this.view) this.view.setVisible(true);
    this.pointer.setEnabled(true);
    this.cueAt = this.time + CUE_AFTER_PLACE_S;
    this.handleCacheValid = false;
    this.resumeEnding();
  }

  /** Switch to another spread: the old view is destroyed, the new one built on the same book. */
  setLevel(level: Level): boolean {
    const prevLevel = this.level;
    let view: BtpSpreadView | null = null;
    try {
      view = this.makeView(level);
    } catch (e) {
      print("BTP-ERR setLevel.makeView: " + e);
      view = null;
    }
    if (!view) return false;
    if (level === 0) this.borderOff = false; // a new reading: the border frames the opening again
    this.cancelEnding();
    this.failAt = -1;
    this.failReset = false;
    this.cancelGesture();
    if (this.view) this.view.destroy();
    this.view = view;
    // Back to I is a new reading: spread II's shard must be earned again.
    if (level === 0) { this.shardCarried = false; this.emberCarried = false; this.doveCarried = false; }
    this.level = level;
    try { this.lightRig.setLevel(level); } catch (e) { print("BTP-ERR setLevel.lightRig: " + e); }
    try { this.skyPortal.attachToSpread(this.root, level); } catch (e) { print("BTP-ERR setLevel.skyPortal: " + e); }
    try { this.shadows.attachSpread(this.root, level); } catch (e) { print("BTP-ERR setLevel.shadows: " + e); }
    try { this.juice?.clear(); this.juiceKey = ""; } catch (e) { print("BTP-ERR setLevel.juice: " + e); }
    this.resetProgress();
    if (this.frame) {
      try {
        view.place(this.frame);
        view.setVisible(this.placed);
      } catch (e) { print("BTP-ERR setLevel.place: " + e); }
    }
    try { this.announceGoal(); } catch (e) { print("BTP-ERR setLevel.announceGoal: " + e); }
    this.logHandlesIn = 1.2;
    print("BTP-TURN from " + prevLevel + " to " + level + " ok");
    return true;
  }

  /** Debug: force an ending by id (there is one, "assembly"); null clears it. */
  setEndingOverride(id: string | null): void {
    this.ending.setDebugOverride(id);
  }

  /** The microphone the endings listen to for a blow (optional; pinch near the mouth otherwise). */
  setMicTrack(track: unknown): void {
    this.ending.setMicTrack(track);
  }

  /** True from spread V's solve until a new reading starts (Read again, a page turn, restart, lift):
   *  the ending covers the Restart button and offers its own Read again / Close, so it is hidden. */
  get resetHidden(): boolean {
    return this.endingHidesReset;
  }

  private cancelEnding(): void {
    this.endingHidesReset = false;
    this.ending.cancel();
    this.endingPendingAt = null;
    this.endingResume = false;
    this.endingResumeId = null;
    this.wasPinching = false;
    this.prevPinchPoint = null;
  }

  /** After a reframe that interrupted the ending: start it again, fresh, at the new frame. */
  private resumeEnding(): void {
    if (!this.endingResume) return;
    this.endingResume = false;
    this.endingPendingAt = this.time + 1.5;
    this.endingHidesReset = true;
  }

  /** Once per frame (hoverPoints() steps its smoother, so it must not be read twice). */
  private endingSnapshot(): EndingInputSnapshot | null {
    const f = this.frame;
    const cam = this.camera;
    if (!f || !cam) return null;
    const ct = cam.getTransform();
    const sample = this.pointer.activeSample;
    const snap = buildEndingSnapshot({
      cameraPos: ct.getWorldPosition(),
      // Lens cameras look down local -Z: the builder flips this to the viewing direction.
      transformForward: ct.forward,
      transformUp: ct.up,
      bookCenter: f.center,
      bookRight: f.right,
      bookForward: f.towardReader,
      bookUp: f.normal,
      bookScale: f.propScale,
      hoverPoints: this.pointer.hoverPoints(),
      active: sample,
      prevPinchPoint: this.prevPinchPoint,
      wasPinching: this.wasPinching,
    });
    this.wasPinching = snap.pinching;
    this.prevPinchPoint = snap.pinching ? snap.pinchPoint : null;
    return snap;
  }

  private endingSound(cue: EndingSoundCue): void {
    const map: { [k: string]: SoundName } = {
      wing: "flutter", whoosh: "flutter", blow: "flutter",
      chime: "reveal", apple_chime: "reveal", bird_call: "reveal",
      latch: "tick", hat_tap: "tick", click: "tick",
      chord: "beat", complete: "solve",
    };
    this.play(map[cue.type] || "tick");
  }

  /**
   * Once the keepsakes have risen out of the book, the spread's picture is put away so the pipe,
   * the ring and the smoke read against the room, not against spread V's diorama. It comes back
   * as soon as the ending stops (Close, cancel, lift); Read again builds spread I afresh.
   */
  private syncSpreadUnderEnding(endingOn: boolean): void {
    const phase = endingOn ? this.ending.getCurrentPhase() : "";
    // Put away while the keepsakes and the pipe hold the stage; back for the closing choice.
    const hide = endingOn && this.placed && phase !== "flight" && phase !== "callback" && phase !== "choice";
    if (hide === this.spreadPutAway) return;
    this.spreadPutAway = hide;
    if (this.view && this.placed) this.view.setVisible(!hide);
  }

  /** Starts the ending when due and drives it; true while it owns the book (spread play is off). */
  private updateEnding(dt: number): boolean {
    const ending = this.ending;
    // Nothing runs while the book is lifted: a pending ending waits for the next placement.
    if (!this.placed) return false;
    const due = this.endingPendingAt !== null && this.time >= this.endingPendingAt && !ending.isActive();
    if (!due && !ending.isActive()) return false;
    const snap = this.endingSnapshot();
    if (!snap) return ending.isActive();
    if (due) {
      this.endingPendingAt = null;
      const forceId = this.endingResumeId;
      this.endingResumeId = null;
      ending.start({
        forceId: forceId,
        parent: this.root,
        glowBase: this.glowBase,
        font: this.bookFont,
        input: snap,
        playSound: (cue) => this.endingSound(cue),
        say: (line, hold) => this.say(line, !!hold),
        // "Read again" reads the whole book again from spread I, like turning the last page
        // (and like the storyboard); restart() only replays spread V.
        onReplay: () => {
          if (!this.setLevel(0 as Level)) this.restart();
        },
        onClose: () => {
          this.say("Book closed. Turn the page to read again.", false);
        },
        // The spreads' own textured models for the ending's keepsakes and bird (in colour).
        model: (id, parent, sizeCm) => this.endingModel(id, parent, sizeCm),
      });
    }
    if (!ending.isActive()) return false;
    ending.update(dt, snap);
    return ending.isActive();
  }

  /** The keepsake models the ending asks for, loaded once (requireAsset needs literal paths). */
  private endingPrefabs: { [id: string]: ObjectPrefab | null } | null = null;

  /**
   * One of the story's real models for the ending, under `parent`: lit like the spreads' props
   * (its own colours with a light floor), centred on `parent` and `sizeCm` across its longest side.
   */
  private endingModel(id: EndingModelId, parent: SceneObject, sizeCm: number): SceneObject | null {
    if (!this.endingPrefabs) {
      const load = (thunk: () => Asset): ObjectPrefab | null => {
        try {
          const a = thunk() as any;
          return a && typeof a.instantiate === "function" ? (a as ObjectPrefab) : null;
        } catch (e) {
          print(LOG_PREFIX + "ending model unavailable: " + e);
          return null;
        }
      };
      this.endingPrefabs = {
        cage: load(() => requireAsset("../../../GeneratedMeshes/BtpBirdcage.glb")),
        egg: load(() => requireAsset("../../../GeneratedMeshes/BtpNestEgg.glb")),
        shard: load(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/broken-silver-shard.glb")),
        ember: load(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/lamp-ember.glb")),
        lamp: load(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/daylight-lamp.glb")),
        dove: load(() => requireAsset("../../../GeneratedMeshes/BtpDove.glb")),
        pipe: load(() => requireAsset("../../../GeneratedMeshes/BtpPipe.glb")),
      };
    }
    const prefab = this.endingPrefabs[id];
    if (!prefab) return null;
    try {
      const holder = global.scene.createSceneObject("EndingModel_" + id);
      holder.setParent(parent);
      const fit = global.scene.createSceneObject("Fit");
      fit.setParent(holder);
      const obj = prefab.instantiate(fit);
      lightJoProp(obj, 0.45);
      // Bounds in the holder's space: every mesh's box through its own transform chain.
      const toHolder = holder.getTransform().getInvertedWorldTransform();
      let mn: vec3 | null = null;
      let mx: vec3 | null = null;
      const visit = (o: SceneObject) => {
        for (const rmv of o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[]) {
          const mesh = rmv.mesh;
          if (!mesh) continue;
          const a = mesh.aabbMin;
          const b = mesh.aabbMax;
          const w = o.getTransform().getWorldTransform();
          for (let c = 0; c < 8; c++) {
            const p = toHolder.multiplyPoint(w.multiplyPoint(new vec3(c & 1 ? b.x : a.x, c & 2 ? b.y : a.y, c & 4 ? b.z : a.z)));
            mn = mn ? new vec3(Math.min(mn.x, p.x), Math.min(mn.y, p.y), Math.min(mn.z, p.z)) : p;
            mx = mx ? new vec3(Math.max(mx.x, p.x), Math.max(mx.y, p.y), Math.max(mx.z, p.z)) : p;
          }
        }
        for (let i = 0; i < o.getChildrenCount(); i++) visit(o.getChild(i));
      };
      visit(obj);
      if (mn && mx) {
        const lo = mn as vec3;
        const hi = mx as vec3;
        const size = Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z);
        fit.getTransform().setLocalPosition(lo.add(hi).uniformScale(-0.5));
        if (size > 1e-6) holder.getTransform().setLocalScale(vec3.one().uniformScale(sizeCm / size));
      }
      return holder;
    } catch (e) {
      print(LOG_PREFIX + "ending model " + id + " failed: " + e);
      return null;
    }
  }

  /** Why the last place() refused the framed quad: "small", "shape", "noView", or "" if it did not. */
  get refusedReason(): "" | "small" | "shape" | "noView" {
    return this.refused;
  }

  /** Audio hooks (danger 0..1, fail reset, mute) for the immersion layer. */
  public setDanger(level: number): void {
    this.music?.setDanger(level);
  }
  public onFailReset(): void {
    this.music?.onFailReset();
  }
  public setMusicMuted(muted: boolean): void {
    this.music?.setMuted(muted);
  }

  destroy(): void {
    // The ending owns materials and possibly the microphone: release them first.
    this.cancelEnding();
    this.music?.dispose();
    this.juice?.destroy();
    this.cancelGesture();
    if (this.view) this.view.destroy();
    this.view = null;
    this.pageLeaf?.destroy();
    this.spatialSfx?.destroy();
    this.spatialSfx = null;
    this.lightRig.destroy();
    this.shadows.destroy();
    this.salon?.destroy();
    this.skyPortal.destroy();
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

  /** Pending guidance (threads, step lines, ghost rehearsals) goes: the book is restarting or lifted. */
  private clearGuidance(): void {
    this.handoff.reset();
    this.touchedBook = null;
    this.thread = null;
    for (const d of this.threadDots) this.setOn(d, false);
    this.lastPointAt = -10;
    this.threadReplayAt = -1;
    this.stepLineAt = -1;
    this.ghostFrom = -1;
    this.ghostUntil = -1;
    this.stepHinted = false;
    this.takenMemo = null;
  }

  /** A page turn in progress stops where it is (restart, reframe): it must not turn the page later. */
  private dropTurn(): void {
    this.turn = null;
    this.turnCrossed = false;
    this.setOn(this.leaf, false);
    this.setOn(this.orb, false);
    this.pageLeaf?.setKeepsakeVisual("none");
  }

  /** The hand was lost mid-gesture: keep its effect, as if released where it was last seen. */
  private keepDrag(): void {
    if (this.turn && this.turn.phase === "drag") this.releaseTurn();
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    // A carried object goes home without the "not here" signal: nothing was refused.
    if (d.handle.kind === "carry" && d.moved) this.apply({ id: d.handle.id, placed: false, dropped: true });
    if (!this.derived.solved) this.cueAt = this.time + CUE_AFTER_MOVE_S;
    this.handleCacheValid = false;
  }

  private revertDrag(): void {
    if (this.turn && this.turn.phase === "drag") this.turn.phase = "back";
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
    // Spread III arrives with spread II's mirror shard once it is earned (its sunlight boosts the heat).
    this.state = initial(this.level, (this.level === 2 && this.shardCarried) || (this.level === 3 && this.emberCarried) || (this.level === 4 && this.doveCarried));
    this.derived = derive(this.level, this.state);
    this.fail = initialFailState();
    this.failedAttempts = 0;
    this.wasSolved = false;
    this.wow?.clear();
    this.solvedAt = -1;
    this.hintsGiven = 0;
    this.spreadStart = this.time;
    this.grabs = 0;
    this.idle = 0;
    this.seenBeats = this.derived.beats.slice();
    this.sparkT = -1;
    this.setOn(this.spark, false);
    this.flash.t = -1;
    this.grabPop = 0;
    this.lastHint = "";
    this.clearGuidance();
    this.setOn(this.pageTab, false);
    this.tabSaid = false;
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
    this.say(ROMAN[this.level] + ". " + m.title + "\n" + m.goal, true, true);
    // Then the first step's own line, once the goal has been read (no 8 s wait for a hint), and
    // the ghost acts the first move out once as its cue appears.
    this.stepLineAt = this.time + GOAL_THEN_STEP_S;
    this.ghostUntil = Math.max(this.cueAt, this.time) + GHOST_ONCE_S;
  }

  private say(text: string, force = false, title = false): void {
    if (!text || (!force && text === this.lastMessage)) return;
    this.lastMessage = text;
    this.cb.onStatus(text);
    if (this.label) {
      this.lastWasTitle = title;
      // A title message is "<title>\n<goal>": the title line in the display face, the goal under it
      // in the plain face (a script goal is hard to read at arm's length).
      const asTitle = title && !!this.titleLabel;
      const cut = asTitle ? text.indexOf("\n") : -1;
      const head = asTitle ? (cut >= 0 ? text.slice(0, cut) : text) : "";
      const body = asTitle ? (cut >= 0 ? text.slice(cut + 1) : "") : text;
      // Cross-fade: the old line fades out, the new one in (updateLabel). From blank, or with
      // no frame to animate in, it shows at once.
      const blank = !this.label.text && !(this.titleLabel && this.titleLabel.text);
      if (blank || !this.frame) {
        this.label.text = body;
        if (this.titleLabel) this.titleLabel.text = head;
        this.labelSwap = -1;
      } else {
        this.pendingBody = body;
        this.pendingHead = head;
        // Already fading in: turn round from the current brightness, no flash to full.
        if (this.labelSwap >= LABEL_FADE_S) this.labelSwap = Math.max(0, 2 * LABEL_FADE_S - this.labelSwap);
        else if (this.labelSwap < 0) this.labelSwap = 0;
      }
      this.labelAge = 0;
    }
  }

  // ------------------------------------------------------------------ sound

  private loadSounds(): void {
    const load = (name: SoundName, thunk: () => Asset, lowLatency: boolean) => {
      try {
        const track = thunk() as AudioTrackAsset;
        this.tracks[name] = track;
        const obj = global.scene.createSceneObject("Sfx_" + name);
        obj.setParent(this.root);
        const a = obj.createComponent("Component.AudioComponent") as AudioComponent;
        a.audioTrack = track;
        if (lowLatency) a.playbackMode = Audio.PlaybackMode.LowLatency;
        this.sounds[name] = a;
      } catch (e) {
        print(LOG_PREFIX + "sound " + name + " unavailable: " + e);
        this.sounds[name] = null;
        this.tracks[name] = null;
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
    this.lastSoundAt = this.time;
    const a = this.sounds[name];
    if (!a || isNull(a)) return;
    if (name === "tick") this.music?.duckForSfx(0.25, 0.05); // gentle: rapid ticks must not pump the bed
    else this.music?.duckForSfx();
    // A prop one-shot comes from the prop: the spatial bank voices it at its book-local position.
    if (PROP_SOUNDS[name] && this.spatialSfx) {
      const at = this.propSfxLocal();
      if (at && this.spatialSfx.playAt(this.tracks[name] || null, at, this.sfxVolume)) return;
    }
    try {
      a.volume = this.sfxVolume;
      if (a.isPlaying()) a.stop(false);
      a.play(1);
    } catch (e) {
      // a busy audio channel must never break play
    }
  }

  // ------------------------------------------------------------------ music

  /** Every track of the music brief, by its ID (Assets/BookPages/Music, made by tools/music). */
  private loadMusic(): void {
    const tracks: [string, () => Asset][] = [
      // requireAsset needs literal paths.
      ["I-a", () => requireAsset("../../Music/btp_i_a_two_rooms.mp3")],
      ["I-b", () => requireAsset("../../Music/btp_i_b_eggs_cage.mp3")],
      ["I-c", () => requireAsset("../../Music/btp_i_c_empty_perch.mp3")],
      ["I-d", () => requireAsset("../../Music/btp_i_d_freed_bird.mp3")],
      ["I-s", () => requireAsset("../../Music/btp_i_s_catch.mp3")],
      ["I-z", () => requireAsset("../../Music/btp_i_z_together.mp3")],
      ["II-a", () => requireAsset("../../Music/btp_ii_a_twin_apples.mp3")],
      ["II-b", () => requireAsset("../../Music/btp_ii_b_bowler.mp3")],
      ["II-c", () => requireAsset("../../Music/btp_ii_c_brass_stop.mp3")],
      ["II-d", () => requireAsset("../../Music/btp_ii_d_bird_in_glass.mp3")],
      ["II-e", () => requireAsset("../../Music/btp_ii_e_bird_out_of_glass.mp3")],
      ["II-s", () => requireAsset("../../Music/btp_ii_s_glint.mp3")],
      ["II-z", () => requireAsset("../../Music/btp_ii_z_face_revealed.mp3")],
      ["III-a", () => requireAsset("../../Music/btp_iii_a_baluster.mp3")],
      ["III-b", () => requireAsset("../../Music/btp_iii_b_flame.mp3")],
      ["III-c", () => requireAsset("../../Music/btp_iii_c_frost.mp3")],
      ["III-d", () => requireAsset("../../Music/btp_iii_d_thaw.mp3")],
      ["III-s", () => requireAsset("../../Music/btp_iii_s_valve.mp3")],
      ["III-z", () => requireAsset("../../Music/btp_iii_z_released.mp3")],
      ["IV-a", () => requireAsset("../../Music/btp_iv_a_gravity_normal.mp3")],
      ["IV-b", () => requireAsset("../../Music/btp_iv_b_weightless.mp3")],
      ["IV-c", () => requireAsset("../../Music/btp_iv_c_upside_down.mp3")],
      ["IV-d", () => requireAsset("../../Music/btp_iv_d_twelve_forty_three.mp3")],
      ["IV-s", () => requireAsset("../../Music/btp_iv_s_hatch.mp3")],
      ["IV-z", () => requireAsset("../../Music/btp_iv_z_clock_ticks_again.mp3")],
      ["V-a", () => requireAsset("../../Music/btp_v_a_day.mp3")],
      ["V-b", () => requireAsset("../../Music/btp_v_b_night.mp3")],
      ["V-c", () => requireAsset("../../Music/btp_v_c_night_gate.mp3")],
      ["V-s", () => requireAsset("../../Music/btp_v_s_wedge.mp3")],
      ["V-d", () => requireAsset("../../Music/btp_v_d_night_under_day_sky.mp3")],
    ];
    let missing = 0;
    for (const [id, thunk] of tracks) {
      let track: AudioTrackAsset | null = null;
      try {
        track = thunk() as AudioTrackAsset;
      } catch (e) {
        missing++;
      }
      this.musicPlayers[id] = track ? this.musicPlayer(id, track) : null;
    }
    if (missing) print(LOG_PREFIX + "music: " + missing + " tracks unavailable");
  }

  /** A silent player bound to one track for the whole session. */
  private musicPlayer(id: string, track: AudioTrackAsset): AudioComponent | null {
    try {
      const obj = global.scene.createSceneObject("Music_" + id);
      obj.setParent(this.root);
      const a = obj.createComponent("Component.AudioComponent") as AudioComponent;
      a.audioTrack = track;
      a.volume = 0;
      return a;
    } catch (e) {
      print(LOG_PREFIX + "music player unavailable: " + e);
      return null;
    }
  }

  /** The spread's loops, started together (in one frame) from silence, so they stay in sync. */
  private startMusic(level: Level): void {
    for (const l of this.musicLoops) this.stopQuietly(l.a);
    this.musicLoops = [];
    for (const id of MUSIC_LOOPS[level]) {
      const a = this.musicPlayers[id];
      if (!a || isNull(a)) continue;
      a.volume = 0;
      this.musicLoops.push({ id, a, gain: 0 });
    }
    for (const l of this.musicLoops) {
      try {
        l.a.play(-1);
      } catch (e) {
        // a busy audio channel must never break play
      }
    }
    this.musicFor = level;
    this.musicStartedAt = this.time;
  }

  private stopQuietly(a: AudioComponent | null): void {
    if (!a || isNull(a)) return;
    try {
      if (a.isPlaying()) a.stop(false);
    } catch (e) {
      // nothing to stop
    }
  }

  /** One-shots (a step's sting, the solve phrase) play over the loops. */
  private playMusicShot(id: string, volume: number): void {
    const a = this.musicPlayers[id];
    if (!a || isNull(a)) return;
    if (this.music && this.music.musicGain() === 0) return; // muted, or the book is away
    try {
      this.stopQuietly(a);
      a.volume = volume;
      a.play(1);
    } catch (e) {
      // a busy audio channel must never break play
    }
  }

  /**
   * Per frame: the spread's loops glide toward the mix its state asks for (BtpMusic.musicMix),
   * dipped under the solve phrase; a step earned plays the spread's sting. The loops restart
   * together if any stopped (the book hidden and found again), so they never drift apart.
   */
  private updateMusic(dt: number, earned: number): void {
    if (this.musicFor !== this.level) this.startMusic(this.level);
    if (this.musicLoops.length && this.time - this.musicStartedAt > MUSIC_RESTART_GAP) {
      let stopped = false;
      for (const l of this.musicLoops) if (isNull(l.a) || !l.a.isPlaying()) stopped = true;
      if (stopped) {
        this.musicRestarts++;
        print(LOG_PREFIX + "music: a loop stopped, restarting spread " + this.level + "'s loops (restart " + this.musicRestarts + ")");
        this.startMusic(this.level);
      }
    }
    const mix = musicMix(this.level, this.state, this.derived);
    const duck = this.solvedAt >= 0 ? solveDuck(this.time - this.solvedAt) : 1;
    const level = this.sfxVolume * MUSIC_LEVEL * (this.music ? this.music.musicGain() : 1);
    for (const l of this.musicLoops) {
      l.gain = glide(l.gain, mix[l.id] || 0, dt);
      l.a.volume = level * l.gain * duck;
    }
    // The last step is the solve: its phrase plays instead (from the solve, below).
    if (earned >= 0 && !this.derived.solved) this.playMusicShot(MUSIC_STEP[this.level], this.sfxVolume * 0.8);
  }

  /** The active prop's position in the book root's space: the one in hand, else the last touched; null while a page turns. */
  private propSfxLocal(): vec3 | null {
    const f = this.frame;
    if (!f || this.turn) return null;
    let world: vec3 | null = null;
    const d = this.drag;
    if (d) world = d.carryWorld || this.grabOf(d.handle);
    else if (this.touchedBook) world = f.toWorld(this.touchedBook.x, this.touchedBook.y, Math.max(0, this.touchedBook.z));
    if (!world) return null;
    try {
      return this.root.getTransform().getInvertedWorldTransform().multiplyPoint(world);
    } catch (e) {
      return null;
    }
  }

  /** Each spread's page art for the turning leaf (requireAsset needs literal paths). */
  private loadLeafArt(): void {
    const load = (thunk: () => Asset): Texture | null => {
      try {
        return thunk() as Texture;
      } catch (e) {
        print(LOG_PREFIX + "leaf art unavailable: " + e);
        return null;
      }
    };
    this.leafArt = [
      load(() => requireAsset("../../Textures/BtpAffinitiesArt.png")),
      load(() => requireAsset("../../Textures/BtpReflectionArt.png")),
      load(() => requireAsset("../../Textures/BtpFlameFrostArt.png")),
      load(() => requireAsset("../../Textures/BtpSmokeArt_Diptych.png")),
      load(() => requireAsset("../../Textures/BtpEmpireArt.png")),
    ];
  }

  /** The leaf about to turn: the outgoing spread's art on its face, the incoming one's on its back, and the keepsake it carries. */
  private dressLeaf(): void {
    const from = this.level;
    const next = turnPage(from, hasSpreadView);
    const to = next.kind === "next" ? next.level : from;
    const f = this.frame;
    // Back to the plain paper first, so a missing texture never leaves the last turn's art.
    if (this.leafSheetVis && this.leafSheetMat) this.leafSheetVis.mainMaterial = this.leafSheetMat;
    if (this.leafBackVis && this.leafBackMat) this.leafBackVis.mainMaterial = this.leafBackMat;
    const W = f ? (BOOK_W - SPINE_X) * f.cmPerUnitX : 1;
    const H = f ? BOOK_H * f.cmPerUnitY : 1;
    this.pageLeaf.bindVisuals(this.leafSheetVis, this.leafBackVis, this.leafHinge, W, H);
    this.pageLeaf.setArtTextures(this.leafArt[from] || null, this.leafArt[to] || null);
    try { this.pageLeaf.setKeepsakeVisual(LEAF_KEEPSAKES[from] || "none"); } catch (e) { print("BTP-ERR dressLeaf.keepsake: " + e); }
    this.pageLeaf.setProgress(0);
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
    this.pointer.touchStart(uv);
    // A grab on the page corner holds the page for turning.
    if (this.turn && this.turn.phase === "drag") return true;
    // During the ending the press belongs to it (picking up the pipe, the closing choice).
    if (this.ending.isActive()) return true;
    if (!this.drag) {
      this.pointer.cancel();
      return false;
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
    // A pinch right at a part that cannot move yet is a "not yet" (onDown's probe), not a grab
    // of whatever movable part happens to be within the fallback reach; a working probe (spread
    // IV's mirror tap) is answered there too, rather than by some other handle within reach.
    if (!best && s.point && !(this.view && this.view.probe(s.point, this.state, this.derived))) {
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
    if (!this.placed || !this.frame || !this.view || this.turn || this.failAt >= 0 || this.ending.isActive()) return;
    const f = this.frame;
    if (this.pageTab.enabled) {
      const tab = this.pageTabAt;
      if (this.reach(s, tab, Math.max(4, 3.4 * f.propScale)) <= 1) this.startTurn();
      // Missed the corner: a grey ring where the pinch landed (a miss, not a refusal).
      else if (s.point) this.flashAt(s.point, MISS);
      return;
    }
    if (this.derived.solved) return;
    const best = this.pick(s);
    if (!best) {
      const at = s.point || this.pointerWorld(s, 2 * f.propScale);
      // Near a part that cannot move yet (a locked door): let the engine say why.
      const probe = at ? this.view.probe(at, this.state, this.derived) : null;
      if (probe && !probe.say && actionTakes(this.level, this.state, probe.action)) {
        // A working tap (spread IV's mirror quarter-turn, the coal hatch): it answers as a
        // success, a gilt ring where the hand met it, never as a refusal. The player is busy:
        // no hint timer, and the cue waits as after any tap.
        this.grabs++;
        this.idle = 0;
        if (at) this.touchedBook = f.toBook(at);
        this.answerTap(probe.action, at);
        if (!this.derived.solved) this.cueAt = this.time + CUE_AFTER_TAP_S;
        return;
      }
      if (probe) {
        // Everything else a probe offers is a part that cannot move yet: a "not yet".
        if (probe.say) this.say(probe.say, true);
        else this.apply(probe.action);
        if (at) this.touchedBook = f.toBook(at);
        // Not this, yet: a vermilion ring where the hand met it (the mirror's glass ripples), and a
        // thread to what has to happen first. apply() already rattled if the engine refused it.
        if (probe.say || !blocked(this.level, this.state, this.derived, probe.action)) this.play("rattle");
        this.view.nudge(probe.key);
        if (at) {
          this.flashAt(at, REFUSE, FLASH_S);
          this.pointPast(probe.key, at);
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
    this.grabs++;
    if (this.level === 0 && best.id === "nest") this.borderOff = true; // the eggs moved: the border has done its job
    this.drag = {
      handle: best,
      startState: this.state,
      startValue: best.value,
      startBook: f.toBook(world),
      startWorld: world,
      grabHeight,
      open: startOpen,
      lastWorld: world,
      frame0: f,
      lastAngle: startAngle === null ? NaN : startAngle,
      turned: 0,
      lag: null,
      moved: false,
      book: f.toBook(world),
      transient: best.value,
      carryWorld: null,
      carryOffset: s.point ? best.grab.sub(s.point) : vec3.zero(),
      movedAt: -1,
      age: 0,
    };
    this.idle = 0;
    this.cueAt = -1;
    // The pinch took hold: a tick and a pop of its touch point (no haptics, no occlusion).
    this.play("reveal");
    this.grabPop = 0.25;
    const jo = this.juiceObj(best);
    if (jo) this.juice?.triggerPinch(jo);
  }

  /** The corner was pinched: the leaf lifts from where the dog-ear already was. */
  private startTurn(): void {
    this.turn = { phase: "drag", theta: 0.25, target: 0.25, speed: 0, t: 0 };
    this.turnCrossed = false;
    try { this.dressLeaf(); } catch (e) { print("BTP-ERR startTurn.dressLeaf: " + e); }
    this.grabs++;
    this.idle = 0;
    this.play("tick");
    this.grabPop = 0.25;
  }

  /** Where the hand is, seen end-on down the spine, is how far over the leaf has come. */
  private followTurn(s: BtpPointerSample): void {
    const f = this.frame;
    const t = this.turn;
    if (!f || !t) return;
    const world = this.pointerWorld(s, 0);
    if (!world) return;
    const b = f.toBook(world);
    const across = (b.x - SPINE_X) * f.cmPerUnitX;
    const up = Math.max(0, b.z);
    // Two readings of the same turn: the hand's angle about the spine (a hand lifting the page
    // high), and how far the corner has been drawn toward the spine (a hand or pointer sliding
    // low over the page: a leaf of width W turned by theta puts its edge W cos(theta) out).
    const width = Math.max(1, (BOOK_W - SPINE_X) * f.cmPerUnitX);
    const swung = Math.atan2(up, across);
    const drawn = Math.acos(Math.max(-1, Math.min(1, across / width)));
    const reading = Math.max(swung, drawn);
    // Relative to the grab: the pinch reads ~0.47 rad at the tab (it sits in from the edge) while
    // the leaf starts at 0.25, so the first reading would jerk the leaf up. Follow the hand's
    // change from the grab, blending into the absolute reading over TURN_BLEND_RAD of turn.
    if (t.reading0 === undefined) t.reading0 = reading;
    const moved = reading - t.reading0;
    const rel = 0.25 + moved;
    const w = Math.max(0, Math.min(1, moved / TURN_BLEND_RAD));
    t.target = Math.max(0.05, Math.min(Math.PI, rel + (reading - rel) * w));
  }

  private releaseTurn(): void {
    const t = this.turn;
    if (!t) return;
    const over = t.theta > TURN_COMMIT_RAD || (t.theta > 0.35 && t.speed > TURN_FLICK_RAD_S);
    t.phase = over ? "over" : "back";
    if (this.isEditor) print(LOG_PREFIX + "page turn released at " + Math.round((t.theta * 180) / Math.PI) + " deg: " + (over ? "over" : "back"));
    if (over) this.play("flutter");
  }

  /** Per frame: the leaf follows the hand, swings over or falls back, then lies down and fades. */
  private updatePageTurn(f: BtpBookFrame, dt: number): void {
    const t = this.turn;
    if (!t) {
      this.setOn(this.leaf, false);
      this.setOn(this.orb, false);
      return;
    }
    const before = t.theta;
    if (t.phase === "drag") {
      t.t += dt;
      t.theta += (t.target - t.theta) * (1 - Math.exp(-TURN_FOLLOW * dt));
      // Past upright the page will fall over by itself: a tick and a warm edge say so.
      const crossed = t.theta > TURN_COMMIT_RAD;
      if (crossed !== this.turnCrossed) {
        this.turnCrossed = crossed;
        this.play("tick");
      }
    } else if (t.phase === "over") {
      // Gravity takes it once it is past upright: it speeds up as it falls. It leaves the hand
      // at the hand's own speed and blends into the fall, so a flick keeps going and a slow
      // release does not lurch.
      const fall = TURN_SWING_RAD_S * (0.6 + 0.8 * Math.max(0, Math.cos(Math.PI - t.theta)));
      const from = Math.max(0, t.speed);
      const rate = from + (fall - from) * (1 - Math.exp(-TURN_BLEND * dt));
      t.theta = Math.min(Math.PI, t.theta + rate * dt);
      if (t.theta >= Math.PI - 1e-3) {
        t.phase = "settle";
        t.t = 0;
        this.turnThePage();
      }
    } else if (t.phase === "back") {
      const fall = TURN_SWING_RAD_S * (0.6 + 0.8 * Math.max(0, Math.cos(t.theta)));
      const from = Math.max(0, -t.speed);
      const rate = from + (fall - from) * (1 - Math.exp(-TURN_BLEND * dt));
      t.theta = Math.max(0, t.theta - rate * dt);
      if (t.theta <= 1e-3) {
        this.turn = null;
        this.setOn(this.leaf, false);
        this.setOn(this.orb, false);
        this.pageLeaf.setKeepsakeVisual("none");
        return;
      }
    } else {
      t.t += dt;
      if (t.t >= TURN_SETTLE_S) {
        this.turn = null;
        this.setOn(this.leaf, false);
        this.setOn(this.orb, false);
        this.pageLeaf.setKeepsakeVisual("none");
        return;
      }
    }
    if (dt > 1e-4) t.speed = (t.theta - before) / dt;
    const S = f.propScale;
    const W = (BOOK_W - SPINE_X) * f.cmPerUnitX;
    const H = BOOK_H * f.cmPerUnitY;
    this.pageLeaf.setTurn(t.theta);
    const tr = this.leaf.getTransform();
    tr.setWorldPosition(f.toWorld(SPINE_X, 0, 0.1 * S));
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    tr.setWorldScale(new vec3(W, W, H));
    // The keepsake's hinge follows the leaf's pivot unscaled; the keepsake rides the turn.
    const ht = this.leafHinge.getTransform();
    ht.setWorldPosition(tr.getWorldPosition());
    ht.setWorldRotation(tr.getWorldRotation());
    ht.setWorldScale(vec3.one());
    this.pageLeaf.setProgress(t.phase === "settle" ? 1 : Math.max(0, Math.min(1, t.theta / Math.PI)));
    // Paper while it is in the air; it fades as it lies down on the left page.
    const fade = t.phase === "settle" ? 1 - t.t / TURN_SETTLE_S : Math.min(1, 0.55 + 2 * Math.sin(Math.min(Math.PI, t.theta)));
    // Front: the old right-half art tint; reverse: the new left-half art tint.
    setGlowK(this.leafSheetMat, RIGHT_TINT, 0.34 * fade);
    setGlowK(this.leafBackMat, LEFT_TINT, 0.34 * fade);
    setGlowK(this.leafRimMat, GILT, (t.phase === "drag" && this.turnCrossed ? 1 : 0.7) * fade);
    // The keepsake orb rides the leaf apex, lifted sin(pi p) * 3 cm off the page.
    const p = Math.max(0, Math.min(1, t.theta / Math.PI));
    const apex = tr.getWorldTransform().multiplyPoint(new vec3(this.pageLeaf.tipX, this.pageLeaf.tipY, 0.5));
    const orbTr = this.orb.getTransform();
    orbTr.setWorldPosition(apex.add(f.normal.uniformScale(Math.sin(Math.PI * p) * KEEPSAKE_LIFT_CM * S)));
    orbTr.setWorldScale(vec3.one().uniformScale(0.5 * S));
    setGlowK(this.orbMat, GILT, 0.9 * fade);
    this.setOn(this.orb, true);
    this.showCommitMark(f, t.phase === "drag");
    this.setOn(this.leaf, true);
  }

  /**
   * While the page is in hand: a column of light standing up from the spine, the line the leaf
   * has to pass for letting go to turn the page. Sky until the leaf passes it, then brass.
   */
  // Borrows the path dots: updatePageTurn runs after updateTouchPoints, and no path is cued
  // while the page is in hand (the spread is solved), so they are free.
  private showCommitMark(f: BtpBookFrame, on: boolean): void {
    if (!on) return;
    const S = f.propScale;
    const W = (BOOK_W - SPINE_X) * f.cmPerUnitX;
    const base = f.toWorld(SPINE_X, BOOK_H * 0.75, 0.2 * S);
    for (let i = 0; i < this.pathDots.length; i++) {
      const dot = this.pathDots[i];
      this.setOn(dot, true);
      const tr = dot.getTransform();
      tr.setWorldPosition(base.add(f.normal.uniformScale((0.7 * W * (i + 1)) / this.pathDots.length)));
      tr.setWorldScale(vec3.one().uniformScale(Math.max(0.5, 0.35 * S)));
    }
    if (this.turnCrossed) setGlowK(this.pathMat, GILT, 0.9);
    else setGlowK(this.pathMat, CUE_LIGHT, 0.45);
  }

  private turnThePage(): void {
    // The leaf still settles onto the new spread: keep it through the restart below.
    const leaf = this.turn;
    const turn = turnPage(this.level, hasSpreadView);
    this.play("reveal");
    if (turn.kind === "next" && this.setLevel(turn.level)) {
      this.turn = leaf;
      return;
    }
    this.restart(true);
    this.turn = leaf;
    if (leaf) this.setOn(this.leaf, true);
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
    if (this.turn && this.turn.phase === "drag") {
      this.followTurn(s);
      return;
    }
    const d = this.drag;
    const f = this.frame;
    if (!d || !f) return;
    let world = this.handlePointer(s, d.handle, d.grabHeight);
    if (!world) return;
    d.lastSample = s;
    const vf = d.handle.kind === "slide" ? d.frame0 : f;
    let book = vf.toBook(world);
    d.book = book;
    const h = d.handle;
    if (!d.moved) {
      const cm = f.distanceCm(book.x, book.y, d.startBook.x, d.startBook.y) + Math.abs(book.z - d.startBook.z);
      const need = s.point ? Math.max(HAND_MOVE_THRESHOLD_CM, HAND_MOVE_THRESHOLD_CM * f.propScale) : MOVE_THRESHOLD_CM * f.propScale;
      if (cm < need) return;
      d.moved = true;
      d.movedAt = this.time;
      if (h.kind === "carry") {
        this.apply({ id: h.id });
        this.play("flutter");
      }
      // A slide or door picks up the threshold's travel over CATCH_UP_S instead of in one frame.
      if (h.kind === "slide" || h.kind === "hinge") d.lag = book.sub(d.startBook);
    }
    if (d.lag) {
      const k = Math.min(1, (this.time - d.movedAt) / CATCH_UP_S);
      const r = 1 - k * k * (3 - 2 * k);
      if (r <= 0) {
        d.lag = null;
      } else {
        book = book.sub(d.lag.uniformScale(r));
        world = vf.toWorld(book.x, book.y, book.z);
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
      // Reached (or jumped past in one frame) a detent the drag did not start on.
      const stop = detentHit(d.startValue, value, h.snaps);
      if (stop) {
        // Detent reached: set it exactly and end the drag so letting go cannot undo it. A brass
        // ring says it is set (the shard's aim locking on, the mirror swung open).
        value = stop.to;
        // Brass only when this is the detent the step asked for (the mirror swung open, the
        // aim locked); a detent reached the other way (closing it again) just ticks.
        const wanted = this.wantedEnd(f, h, d.startValue) === stop.to;
        this.apply({ id: h.id, value });
        this.play("tick");
        const jo = this.juiceObj(h);
        if (jo) this.juice?.triggerSnap(jo, () => this.play("tick"));
        // At the hand: the handles are re-read from last frame's pose, before the view moves it.
        if (wanted) this.flashAt(world, BRASS, 0.6);
        this.drag = null;
        this.pointer.cancel();
        if (this.derived.solved) return;
        this.cueAt = this.time + CUE_AFTER_MOVE_S;
        this.logHandlesIn = 0.8;
        return;
      }
      d.transient = value;
      this.apply({ id: h.id, value });
    } else if (h.kind === "hinge") {
      // A pull along the knob's swing at its current angle, step by step: steadier than an angle
      // around a nearby hinge, and it follows the knob round the whole arc.
      const step = world.sub(d.lastWorld);
      d.lastWorld = world;
      const [tangent, swingCm] = this.hingeTangent(h, d.open);
      const along = step.sub(f.normal.uniformScale(step.dot(f.normal))).dot(tangent);
      const open = Math.max(0, Math.min(1, d.open + along / swingCm));
      d.open = open;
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
          this.flashAt(h.center, REFUSE, FLASH_S);
        }
      }
      d.transient = value;
      this.apply({ id: h.id, value });
    } else {
      // Pinching is forgiving (it can catch an object a few cm off), so once the carry moves the
      // object eases into the fingers and rides there: it is in the hand, not floating beside it.
      d.carryWorld = s.point ? world.add(d.carryOffset.uniformScale(carryPull(this.time - d.movedAt))) : world;
    }
  }

  private onUp(s: BtpPointerSample): void {
    if (this.turn && this.turn.phase === "drag") {
      if (s.point) this.followTurn(s);
      this.releaseTurn();
      return;
    }
    const d = this.drag;
    if (!d) return;
    // The release sample is from just before the fingers opened: settle the drag there first,
    // at the hand itself (a quick flick may let go inside the catch-up ease: its full travel counts).
    // A carry drops where the hand was just before the fingers opened (the release sample looks
    // back past the opening drift). A slide, door or dial keeps the value it was last moved to:
    // replaying an older sample would pull it back. Only an unfinished catch-up is completed, at
    // the hand's last position.
    const easing = d.lag !== null;
    d.lag = null;
    if (d.handle.kind === "carry") {
      if (s.point && d.moved) this.onMove(s);
    } else if (easing && d.lastSample && this.drag === d) {
      this.onMove(d.lastSample);
    }
    this.drag = null;
    // Editor only: the state after each gesture, for scripted playtests.
    if (this.isEditor) print(LOG_PREFIX + "state " + ROMAN[this.level] + " " + JSON.stringify(this.state) + (d.handle.kind === "dial" ? " turnedDeg " + Math.round((d.turned * 180) / Math.PI) + " moved " + d.moved : ""));
    if (d.handle.kind === "carry" && d.moved && this.view && this.frame) {
      const at = d.carryWorld ? this.frame.toBook(d.carryWorld) : d.book;
      const placed = this.view.inSeat(d.handle.id, at);
      const taken = placed && dropAccepted(this.level, this.state, d.handle.id);
      this.apply({ id: d.handle.id, placed, dropped: true });
      if (taken) {
        this.play("flutter");
      } else {
        // Not here (or not yet, like the wedge in daylight): a vermilion ring marks the refused spot,
        // the object shakes and goes home, and a thread shows where it does go (or what is first).
        this.play("rattle");
        const spot = this.frame.toWorld(at.x, at.y, 0.1 * this.frame.propScale);
        this.flashAt(spot, REFUSE, FLASH_S);
        this.view.nudge(d.handle.key);
        const cue = nextCue(this.level, this.state, this.derived);
        if (cue && cue[0] === d.handle.key) {
          this.startThread(spot, d.handle.key, true);
          this.lastPointAt = this.time;
        } else {
          this.pointPast(d.handle.key, spot);
        }
      }
    }
    // Grabbed and let go without moving: a tap on that handle, if the spread gives taps a meaning.
    if (!d.moved && this.view && this.view.tap) {
      const action = this.view.tap(d.handle.key, this.state, this.derived);
      if (action) {
        const refused = !actionTakes(this.level, this.state, action);
        const h = this.handleByKey(d.handle.key);
        const at = h ? this.grabOf(h) : null;
        if (!refused) {
          this.answerTap(action, at);
        } else {
          this.apply(action);
          // A tap the mechanism refuses (the hatch not yet under the stovepipe): the same "not
          // yet" as a refused drag, a vermilion ring on it and a thread to what comes first. apply()
          // rattles (once, rate-limited) when the engine refuses it; a tap that changes nothing
          // rattles here. With no drag, apply() does not flash or point.
          if (!blocked(this.level, this.state, this.derived, action)) this.play("rattle");
          this.view.nudge(d.handle.key);
          if (at) {
            this.flashAt(at, REFUSE, FLASH_S);
            this.pointPast(d.handle.key, at);
          }
        }
      }
    }
    // Just pointed somewhere (a refused move): the cue shows there now, not after the usual pause.
    const pointed = this.time - this.lastPointAt < POINT_GAP_S;
    if (!this.derived.solved) this.cueAt = this.time + (pointed ? CUE_AFTER_HANDOFF_S : d.moved ? CUE_AFTER_MOVE_S : CUE_AFTER_TAP_S);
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
        this.failedAttempts++;
        this.play("rattle");
        if (this.view && this.drag) {
          const key = this.drag.handle.key;
          const h = this.handleByKey(key);
          const at = this.drag.carryWorld || (h ? this.grabOf(h) : null);
          this.view.nudge(key);
          const jo = this.juiceObj(h || null);
          if (jo) this.juice?.triggerBlocked(jo, this.drag.lastWorld.x - this.drag.startWorld.x, this.drag.lastWorld.z - this.drag.startWorld.z);
          if (at) {
            this.flashAt(at, REFUSE, FLASH_S);
            this.pointPast(key, at);
          }
        }
      }
    }
    if (this.failAt < 0 && !this.derived.solved) this.evaluateFailRules(before, action);
    if (res.message && !this.derived.solved && this.failAt < 0) this.say(res.message);
    // One line per earned beat on every platform (the only gameplay trace from a device).
    for (let i = 0; i < this.derived.beats.length; i++) {
      if (this.derived.beats[i] && !prev.beats[i]) print(LOG_PREFIX + "beat " + (i + 1) + " of " + ROMAN[this.level]);
    }
    if (this.derived.solved && !this.wasSolved) {
      this.wasSolved = true;
      this.solvedAt = this.time;
      if (this.level === 1) this.shardCarried = true; // II's mirror shard rides on into III
      if (this.level === 2) this.emberCarried = true; // III's ember rides on into IV
      if (this.level === 3) this.doveCarried = true; // IV's dove rides on into V
      try {
        if (!this.wow) this.wow = new BtpWowMoments(this.root, this.glowBase);
        if (this.frame) this.wow.trigger(this.level, this.frame);
      } catch (e) { print("BTP-ERR wow.trigger: " + e); }
      if (this.level === SPREAD_COUNT - 1) {
        this.endingPendingAt = this.time + 3.2;
        this.endingHidesReset = true;
      }
      // One playtest line per spread, on device too: time to solve, grabs, text hints shown.
      print(LOG_PREFIX + "PLAYTEST " + ROMAN[this.level] + " solved in " + (this.time - this.spreadStart).toFixed(1) +
        "s, grabs " + this.grabs + ", hints " + this.hintsGiven);
      this.drag = null;
      this.pointer.cancel();
      // Solved: no peril/fail timer or grab lock may outlive it (a pending fail rewind would
      // un-solve the spread and block the page turn, notably III -> IV).
      this.failAt = -1;
      this.failReset = false;
      this.fail = initialFailState();
      this.handleCacheValid = false;
      if (this.view && this.view.setPeril) {
        this.perilSent = 0;
        this.view.setPeril(0, this.fail.failReason);
      }
      this.cueAt = -1;
      if (this.view) this.view.celebrate();
      this.play("solve");
      // BtpMusic's solve phrase is the solve sting (BtpAudio's own is off: our score owns the music).
      this.playMusicShot(MUSIC_SOLVE[this.level], this.sfxVolume * 0.85);
      this.say(meta[this.level].finish, true);
    }
  }

  /** Magritte losing conditions: one strike per gesture, a telegraph, then fail, beat and rewind. */
  private evaluateFailRules(before: SpreadState, action: BtpAction): void {
    const ev = evaluateFail(this.level, before, this.state, this.derived, action, this.fail);
    const struck = ev.fail.strikes > this.fail.strikes;
    if (this.drag) {
      // A drag calls apply every frame: only its first strike counts, the rest is ignored.
      if (!struck || this.drag.struck) return;
      this.drag.struck = true;
    }
    const was = this.fail.danger;
    this.fail = ev.fail;
    if (struck) this.failedAttempts++;
    if (ev.justFailed && ev.fail.failReason) {
      this.failAt = this.time;
      this.failReset = false;
      this.play("rattle");
      const meta = failMeta(ev.fail.failReason);
      this.say(meta.title + "\n" + (ev.failMessage || meta.message), true, true);
      this.pointer.cancel();
      this.drag = null;
      this.cueAt = -1;
      return;
    }
    if (struck && ev.fail.danger >= 0.5 && was < 0.5) this.play("beat");
    if (ev.warning && struck) this.say(ev.warning, true);
  }

  /** The fail beat, then the one-gesture rewind of only this spread (earlier spreads and keepsakes stay). */
  private updateFail(f: BtpBookFrame, dt: number): void {
    let danger = this.fail.danger;
    if (this.failAt >= 0) {
      const e = this.time - this.failAt;
      if (e >= FAIL_BEAT_S && !this.failReset) {
        this.failReset = true;
        this.revertDrag();
        this.resetProgress(); // initial(level) + initialFailState(), this spread only
        this.derived = derive(this.level, this.state);
        this.music?.onFailReset();
      }
      if (e < FAIL_BEAT_S) danger = 1;
      else danger = Math.max(0, 1 - (e - FAIL_BEAT_S) / FAIL_REWIND_S);
      if (e >= FAIL_BEAT_S + FAIL_REWIND_S) {
        this.failAt = -1;
        this.failReset = false;
        if (this.view) this.view.reset();
        this.announceGoal();
        danger = 0;
      }
    }
    if (this.music && Math.abs(danger - this.musicDanger) > 0.01) {
      this.musicDanger = danger;
      this.music.setDanger(danger);
    }
    if (this.view && this.view.setPeril && Math.abs(danger - this.perilSent) > 0.01) {
      this.perilSent = danger;
      this.view.setPeril(danger, this.fail.failReason);
    }
    this.lightRig.update(dt, f, danger, this.time);
    try { this.shadows.update(dt); } catch (e) { print("BTP-ERR shadows.update: " + e); }
    this.salon?.update(f, this.level, dt);
    try { this.skyPortal.update(dt); } catch (e) { print("BTP-ERR skyPortal.update: " + e); }
    // Subtle diegetic vermilion pulse around the spread while danger is high.
    const on = danger >= 0.6;
    this.setOn(this.perilRing, on);
    if (on) {
      const tr = this.perilRing.getTransform();
      tr.setWorldPosition(f.toWorld(BOOK_W / 2, BOOK_H / 2, 0.04 * f.propScale));
      tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
      tr.setWorldScale(new vec3(BOOK_W * f.cmPerUnitX * 0.5, 1, BOOK_H * f.cmPerUnitY * 0.5));
      const pulse = 0.5 + 0.5 * Math.sin(this.time * (4 + 4 * danger));
      setGlowK(this.perilMat, PALETTE.VERMILION, (0.12 + 0.28 * pulse) * danger);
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

  /** obj.enabled = on, written only when it changes (see `shown`). */
  private setOn(obj: SceneObject, on: boolean): void {
    if (this.shown.get(obj) === on) return;
    this.shown.set(obj, on);
    obj.enabled = on;
  }

  update(dt: number): void {
    this.time += dt;
    if (this.opening) {
      if (this.grabs !== this.openingGrabs) this.opening.dismiss();
      try { this.opening.update(dt); } catch (e) { print("BTP-ERR opening.update: " + e); this.opening = null; }
    }
    try { this.juice?.release(); } catch (e) { print("BTP-ERR juice.release: " + e); }
    if (this.music) {
      this.music.update(dt);
      this.music.syncState(this.level, this.derived, this.state, carried(this.level));
    }
    // The handle cache still holds last frame's post-update positions: exactly where the player
    // saw the parts, which is what this frame's pinch picks against (apply() invalidates it).
    const f = this.frame;
    // Hand first: a pinch picks against the parts where the player last saw them (last frame's
    // pose), and then the view poses with this frame's hand, so a held part is never a frame
    // behind the fingers.
    this.pointer.update(dt);
    const endingOn = this.updateEnding(dt);
    this.syncSpreadUnderEnding(endingOn);
    if (endingOn) {
      // The ending owns the book: the spread only animates; no handles, hints or gestures.
      if (this.placed && f && this.view) this.view.update(this.state, this.derived, null, dt);
      if (this.placed && f) this.updateLabel(f, dt);
      return;
    }
    if (this.placed && f && this.view) {
      this.view.update(this.state, this.derived, this.dragView(), dt);
      // The parts just moved: handles read from here on are where they now are.
      this.handleCacheValid = false;
    }
    if (!this.placed || !f || !this.view) return;
    if (this.drag) this.drag.age += dt;
    this.grabPop = Math.max(0, this.grabPop - dt);
    // Hands near the book, once per frame (the cursor and the hover highlight share it).
    this.hoverCache.length = 0;
    if (!this.drag) for (const p of this.pointer.hoverPoints()) if (this.nearBook(p)) this.hoverCache.push(p);
    if (this.view.reach) this.view.reach(this.hoverCache);

    // The beat just earned, if any (diffed, so spreads that earn beats out of order work too).
    let earned = -1;
    const beatsNow = this.derived.beats;
    for (let i = 0; i < beatsNow.length; i++) if (beatsNow[i] && !this.seenBeats[i]) earned = i;
    this.seenBeats.length = beatsNow.length;
    for (let i = 0; i < beatsNow.length; i++) this.seenBeats[i] = beatsNow[i];

    this.updateEdges(dt);
    this.updateStuds(f, dt, earned);
    this.updateMusic(dt, earned);
    this.updateHandoff();
    this.updateThread(f, dt);
    this.updateTouchPoints(f, dt);
    this.updateCursor(f);
    this.updateFlash(f, dt);
    this.updatePageTab(f);
    this.updatePageTurn(f, dt);
    try { this.wow?.update(dt); } catch (e) { print("BTP-ERR wow.update: " + e); }
    this.updateFail(f, dt);
    this.updateGhost(f);
    this.updateLabel(f, dt);
    // Preview only: log again whenever the set of grabbables changes (a scripted test aims by it).
    if (this.isEditor && this.view) {
      const n = this.handles().length;
      if (n !== this.loggedHandleCount) {
        this.loggedHandleCount = n;
        if (this.logHandlesIn <= 0) this.logHandlesIn = 0.3;
      }
    }
    if (this.logHandlesIn > 0) {
      this.logHandlesIn -= dt;
      if (this.logHandlesIn <= 0) this.logHandles();
    }

    // Text hints when the player seems stuck: one per step, naming one gesture. A new step
    // starts the count over (updateHandoff), so the hint is always for the step that is next.
    if (earned >= 0) this.idle = 0;
    if (!this.derived.solved && !this.drag) {
      this.idle += dt;
      const text = stepHint(this.level, this.state, this.derived);
      // Only after two failed attempts or 10 s idle; the same hint again waits longer.
      const wait = text === this.lastHint ? REPEAT_HINT_AFTER_S : HINT_AFTER_S;
      if (text && this.failAt < 0 && (this.failedAttempts >= HINT_FAILS || this.idle > wait)) {
        this.idle = 0;
        this.failedAttempts = 0;
        this.lastHint = text;
        this.hintsGiven++;
        this.stepHinted = true;
        this.say(terse(text), true);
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
    if (this.pageTab.enabled) parts.push("page-tab@" + at(this.pageTabAt));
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

  /**
   * Page outline and spine breathe slowly (the only per-frame work is the tint). Both frame the book
   * with the opening, until the player first moves the eggs (spread I's nest); then they fade out
   * (BORDER_FADE_S) and stay off for the rest of the reading. The studs are separate and stay.
   */
  private updateEdges(dt: number): void {
    const breathe = 0.3 + 0.05 * Math.sin(this.time * 1.2);
    // A solve runs a bright line down the spine (storyboard), fading over about a second.
    const since = this.solvedAt >= 0 ? this.time - this.solvedAt : Infinity;
    const flare = since < 1.4 ? 0.7 * Math.exp(-2.2 * since) : 0;
    const want = this.borderOff ? 0 : 1;
    const step = Math.max(0, dt) / BORDER_FADE_S;
    this.borderK = want > this.borderK ? Math.min(want, this.borderK + step) : Math.max(want, this.borderK - step);
    for (const e of this.edges) {
      this.setOn(e.obj, this.borderK > 0);
      if (this.borderK > 0) setGlowK(e.mat, e.tint, (e.spine ? breathe + 0.15 + flare : breathe) * this.borderK);
    }
  }

  private updateStuds(f: BtpBookFrame, dt: number, earned: number): void {
    const S = f.propScale;
    // A new beat: a spark flies from the prop that earned it to its stud.
    if (earned >= 0 && this.view) {
      this.sparkFrom = this.view.beatSource(earned);
      this.sparkTo = earned;
      this.sparkT = this.sparkFrom ? 0 : -1;
    }
    this.setOn(this.spark, this.sparkT >= 0);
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
      this.setOn(st.obj, on);
      if (on) st.obj.getTransform().setWorldScale(vec3.one().uniformScale(size * pop));
      const rr = size * (on ? 1.9 * pop : 1.25);
      st.ring.getTransform().setWorldScale(new vec3(rr, 1, rr));
      setGlowK(st.mat, BRASS, 1.0);
      setGlowK(st.ringMat, BRASS, on ? 0.75 + 0.15 * Math.sin(this.time * 3 + i) : 0.12);
    }
  }

  /**
   * Touch points: only the object worth trying next (the storyboard's cue, after a pause),
   * the object in hand, and on Specs the handle a hand hovers near. A ghost dot rehearses the
   * cue object's motion so the player sees which way it goes.
   */
  private updateTouchPoints(f: BtpBookFrame, dt: number): void {
    const S = f.propScale;
    const cue = !this.drag && this.cueAt >= 0 && this.time >= this.cueAt ? nextCue(this.level, this.state, this.derived) : null;
    const hovered = this.hoveredHandle();
    try {
      if (!this.juice) this.juice = new BtpJuice(this.root, this.glowBase);
      if (hovered?.key !== this.juiceKey) { this.juiceKey = hovered ? hovered.key : ""; this.juice.setHovered(this.juiceObj(hovered)); }
      this.juice.update(dt);
    } catch (e) { print("BTP-ERR juice.update: " + e); }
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
      this.setOn(dot, !!item);
      if (!item) continue;
      const pop = this.grabPop > 0 && this.drag && this.drag.handle === item.h ? 1 + 2 * this.grabPop : 1;
      const size = Math.max(MIN_CUE_CM, 0.5 * S) * (item.level >= 1 ? 1.2 * pop : 0.85 + 0.25 * pulse);
      const tr = dot.getTransform();
      tr.setWorldPosition(item.h.grab.add(f.normal.uniformScale(0.7 * S)));
      tr.setWorldScale(vec3.one().uniformScale(size));
    }
    setGlowK(this.dotMat, CUE_LIGHT, 0.75 + 0.25 * pulse);

    // The crank circle of the dial being cued or turned.
    const dialH = this.drag && this.drag.handle.kind === "dial" ? this.drag.handle : cue ? hs.find((h) => h.key === cue[0] && h.kind === "dial") : undefined;
    this.setOn(this.crank, !!dialH);
    if (dialH && dialH.kind === "dial") {
      const [a, u] = this.dialBasis(dialH);
      const ct = this.crank.getTransform();
      ct.setWorldPosition(dialH.center);
      // The ring mesh lies in its XZ plane: its Y goes along the spin axis.
      ct.setWorldRotation(quat.lookAt(u, a));
      const d = 2 * this.crankCm(dialH);
      ct.setWorldScale(new vec3(d, 1, d));
      setGlowK(this.crankMat, CUE_LIGHT, this.drag ? 0.55 : 0.3 + 0.15 * pulse);
    }

    // What to do with it: the path the cued object (or the one in hand) moves along, and for a
    // carry the seat it goes to. Shown as soon as the object is cued or a hand comes near.
    const held = this.drag ? hs.find((h) => h.key === this.drag!.handle.key) || null : null;
    const pathH = held ? (this.drag!.moved ? held : null) : cueHandle || hovered;
    const path = pathH ? this.pathPoints(f, pathH, this.stepDir(pathH)) : [];
    this.showPath(f, path, pathH, !!this.drag);
    // The seat stays lit from the pinch on (also before the carry has moved).
    this.updateSocket(f, held || cueHandle || hovered);
    this.updateStepTag(f, this.drag ? null : cueHandle, path);

    // The cue: a ripple of light spreading around the object ("touch here"), and a ghost that
    // pinches it, carries it along its path ("this way") and lets go, then a rest, then again.
    // The very first step of the game rehearses until it is done (it teaches the ghost); every
    // other step gets it once as it begins, then again only after a stall or a hint for it.
    const rehearse = shouldRehearse({
      cued: !!cueHandle,
      firstOfGame: this.level === 0 && !!cueHandle && cueHandle.key === FIRST_STEP_KEY,
      hinted: this.stepHinted,
      idle: this.idle,
      idleAfter: GHOST_AFTER_IDLE_S,
      time: this.time,
      ghostUntil: this.ghostUntil,
    });
    if (rehearse && this.ghostFrom < 0) this.ghostFrom = this.time;
    if (!rehearse) this.ghostFrom = -1;
    this.setOn(this.cueGhost, rehearse);
    this.setOn(this.ghostPinch, rehearse);
    this.setOn(this.cueRing, !!cueHandle || this.pageTab.enabled);
    if (cueHandle) {
      // Ripple at the object's own height (above the cage bases), lying flat.
      const at = f.toBook(cueHandle.grab);
      this.showRipple(f, f.toWorld(at.x, at.y, Math.max(0.1 * S, at.z - 0.4 * S)), Math.max(4, cueHandle.radiusCm * 2.2), (this.time - this.cueAt) % 1.8);
      if (rehearse) {
        if (path.length < 2) path.push(this.grabOf(cueHandle));
        this.rehearse(f, path, f.normal.uniformScale(1.1 * S), ((this.time - this.ghostFrom) % 2.2) / 1.6);
      }
    }
  }

  /**
   * The ghost acting out one move along a world path (lifted by `lift`): it pinches (its ring
   * closes), travels, lets go (the ring opens), then rests hidden (BtpGuide.rehearsalPose).
   */
  private rehearse(f: BtpBookFrame, path: vec3[], lift: vec3, u: number): void {
    const S = f.propScale;
    const pose = rehearsalPose(u);
    this.setOn(this.cueGhost, pose.visible);
    this.setOn(this.ghostPinch, pose.visible);
    if (!pose.visible) return;
    const p = this.along(path, pose.travel).add(lift);
    const tr = this.cueGhost.getTransform();
    tr.setWorldPosition(p);
    tr.setWorldScale(vec3.one().uniformScale(Math.max(1.2, 0.9 * S)));
    const r = Math.max(1.6, 1.2 * S) * (2.2 - 1.2 * pose.close);
    const rt = this.ghostPinch.getTransform();
    rt.setWorldPosition(p);
    rt.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    rt.setWorldScale(new vec3(r, 1, r));
    setGlowK(this.ghostPinchMat, CUE_LIGHT, 0.35 + 0.5 * pose.close);
  }

  /** A point a fraction t (0..1) of the way along a polyline. */
  private along(path: vec3[], t: number): vec3 {
    if (path.length === 1) return path[0];
    const [i, k] = alongIndex(path.length, t);
    return path[i].uniformScale(1 - k).add(path[i + 1].uniformScale(k));
  }

  private grabOf(h: BtpHandle): vec3 {
    return h.kind === "dial" ? h.center : h.grab;
  }

  private handleByKey(key: string): BtpHandle | null {
    for (const h of this.handles()) if (h.key === key) return h;
    return null;
  }

  /**
   * The direction word the current step wants for a handle: the cue's own for the cued handle,
   * and for its twin (another handle on the same action, e.g. sun and moon) the cue's word
   * mirrored when the twin runs the other way. Empty for anything else.
   */
  private stepDir(h: BtpHandle): string {
    const cue = this.derived.solved ? null : nextCue(this.level, this.state, this.derived);
    if (!cue) return "";
    if (cue[0] === h.key) return cue[1];
    const c = this.handleByKey(cue[0]);
    if (!c || c.id !== h.id || c.kind !== "slide" || h.kind !== "slide") return "";
    const flip = c.sign * h.sign < 0;
    if (!flip) return cue[1];
    return cue[1] === "left" ? "right" : cue[1] === "right" ? "left" : cue[1];
  }

  /**
   * A working tap (through a handle or a probe): apply it, a sky ring
   * where the hand met it, and a tick unless the engine already answered with its own sound.
   */
  private answerTap(action: BtpAction, at: vec3 | null): void {
    const soundBefore = this.lastSoundAt;
    this.apply(action);
    if (at) this.flashAt(at, CUE_LIGHT, FLASH_S);
    if (this.lastSoundAt === soundBefore) this.play("tick");
    if (this.isEditor) print(LOG_PREFIX + "state " + ROMAN[this.level] + " " + JSON.stringify(this.state));
  }

  /** The end a slide is cued toward from `from` for the current step, or -1 when it is not cued. */
  private wantedEnd(f: BtpBookFrame, h: BtpSlideHandle, from: number): number {
    const dir = this.stepDir(h);
    if (!dir) return -1;
    const want = this.dirVector(f, h, dir);
    return slideEnd(from, h.snaps, want ? this.slideVector(f, h, 1).dot(want) : 0);
  }

  /** World direction of a storyboard direction word for a handle, or null when it names none. */
  private dirVector(f: BtpBookFrame, h: BtpHandle, dir: string): vec3 | null {
    switch (dir) {
      case "right":
        return f.right;
      case "left":
        return f.right.uniformScale(-1);
      case "up":
        return f.normal;
      case "down":
        // On the page "down" is toward the reader; for a lift it is back toward the page.
        return h.kind === "slide" && h.axis === "z" ? f.normal.uniformScale(-1) : f.towardReader;
      default:
        return null;
    }
  }

  /** Where a slide's value moving by `delta` takes it (world vector). */
  private slideVector(f: BtpBookFrame, h: BtpSlideHandle, delta: number): vec3 {
    const k = h.sign * delta * h.span;
    if (h.axis === "z") return f.normal.uniformScale(k);
    if (h.axis === "y") return f.towardReader.uniformScale(k * f.cmPerUnitY);
    return f.right.uniformScale(k * f.cmPerUnitX);
  }

  /**
   * The path a handle travels when used the way the step wants (world points, from where it is
   * now; refilled into one reused array): a slide to its detent or its end, a door around its
   * hinge, a carry over to its seat, a dial round the rest of its travel to the stop. Empty when
   * it has nowhere left to go.
   */
  private pathPoints(f: BtpBookFrame, h: BtpHandle, dir: string): vec3[] {
    const out = this.pathBuf;
    out.length = 0;
    // A tap goes nowhere: no path, and the ghost pinches in place.
    if (dir === "tap") return out;
    const n = PATH_DOTS;
    switch (h.kind) {
      case "slide": {
        const want = this.dirVector(f, h, dir);
        const end = slideEnd(h.value, h.snaps, want ? this.slideVector(f, h, 1).dot(want) : 0);
        const delta = end - h.value;
        if (Math.abs(delta) < 0.03) return out;
        const v = this.slideVector(f, h, delta);
        for (let i = 0; i < n; i++) out.push(h.grab.add(v.uniformScale(i / (n - 1))));
        return out;
      }
      case "hinge": {
        const from = h.fromEngine(h.value);
        if (from > 0.95) return out;
        const r = h.grab.sub(h.hinge);
        const height = r.dot(f.normal);
        const flat = r.sub(f.normal.uniformScale(height));
        const radius = Math.max(0.5, flat.length);
        const base = h.hinge.add(f.normal.uniformScale(height));
        for (let i = 0; i < n; i++) {
          const th = (from + ((1 - from) * i) / (n - 1)) * h.maxAngleRad;
          out.push(base.add(h.closedDir.uniformScale(radius * Math.cos(th))).add(h.openDir.uniformScale(radius * Math.sin(th))));
        }
        return out;
      }
      case "carry": {
        // Up off the page, over, and down into the seat.
        const a = h.grab;
        const b = h.target;
        const mid = a.add(b).uniformScale(0.5).add(f.normal.uniformScale(Math.max(3, 0.3 * a.distance(b))));
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1);
          out.push(new vec3(bezier1(a.x, mid.x, b.x, t), bezier1(a.y, mid.y, b.y, t), bezier1(a.z, mid.z, b.z, t)));
        }
        return out;
      }
      case "dial": {
        // The rest of its travel round the crank, from where it has got to, ending at its stop.
        const [, u, v] = this.dialBasis(h);
        const R = this.crankCm(h);
        const full = h.sign * 2 * Math.PI * h.turnsPerUnit;
        if (h.value > 0.97) return out;
        for (let i = 0; i < n; i++) {
          const ang = full * (h.value + ((1 - h.value) * i) / (n - 1));
          out.push(h.center.add(u.uniformScale(R * Math.cos(ang))).add(v.uniformScale(R * Math.sin(ang))));
        }
        return out;
      }
    }
  }

  /**
   * Dots along the path ahead with a wave of light running toward its end and a chevron on it
   * (which way), and a small ring where it stops (how far). Dimmer while the object is in hand.
   */
  private showPath(f: BtpBookFrame, path: vec3[], h: BtpHandle | null, held: boolean): void {
    const S = f.propScale;
    const on = path.length > 1;
    // A carry ends at its seat ring instead.
    const cap = on && !!h && h.kind !== "carry";
    for (let i = 0; i < this.pathDots.length; i++) {
      // The first point is the object itself.
      const k = i + 1;
      const dot = this.pathDots[i];
      this.setOn(dot, on && k < path.length - (cap ? 1 : 0));
      if (!dot.enabled) continue;
      const t = k / (path.length - 1);
      const wave = 0.5 + 0.5 * Math.sin(this.time * 6 - t * 9);
      const size = Math.max(0.6, 0.45 * S) * (0.7 + 0.6 * wave);
      const tr = dot.getTransform();
      tr.setWorldPosition(this.pathAt(f, h, path[k]));
      tr.setWorldScale(vec3.one().uniformScale(size));
    }
    setGlowK(this.pathMat, CUE_LIGHT, held ? 0.32 : 0.55);
    this.setOn(this.pathEnd, cap);
    if (cap) {
      const tr = this.pathEnd.getTransform();
      tr.setWorldPosition(this.pathAt(f, h, path[path.length - 1]));
      tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
      const r = Math.max(1.4, 1.0 * S);
      tr.setWorldScale(new vec3(r, 1, r));
      setGlowK(this.pathEndMat, CUE_LIGHT, held ? 0.5 : 0.8);
    }
    // A chevron two thirds of the way along, pointing on.
    const showArrow = on && !held;
    for (const arm of this.pathArrow) this.setOn(arm, showArrow);
    if (!showArrow) return;
    const [i, k] = alongIndex(path.length, 0.62);
    const a = this.pathAt(f, h, path[i]);
    const b = this.pathAt(f, h, path[i + 1]);
    const tip = a.uniformScale(1 - k).add(b.uniformScale(k));
    const d = b.sub(a);
    if (d.length < 1e-4) {
      for (const arm of this.pathArrow) this.setOn(arm, false);
      return;
    }
    const dir = d.normalize();
    const plane = Math.abs(dir.dot(f.normal)) > 0.9 ? f.towardReader : f.normal;
    const side = dir.cross(plane).normalize();
    const len = Math.max(1.2, 0.9 * S);
    for (let j = 0; j < this.pathArrow.length; j++) {
      const back = dir.uniformScale(-Math.cos(0.6)).add(side.uniformScale((j === 0 ? 1 : -1) * Math.sin(0.6)));
      const tr = this.pathArrow[j].getTransform();
      tr.setWorldPosition(tip.add(back.uniformScale(len / 2)));
      tr.setWorldRotation(quat.lookAt(back, plane));
      tr.setWorldScale(new vec3(0.18 * len, 0.18 * len, len));
    }
  }

  /**
   * Where a path point is drawn: a slide along the page or a door's swing is drawn on the page
   * itself, like a groove; a lift, a carry and a crank are drawn where they travel. (Guidance
   * draws over the props, so a groove under a cage still shows.)
   */
  private pathAt(f: BtpBookFrame, h: BtpHandle | null, p: vec3): vec3 {
    const S = f.propScale;
    if (h && ((h.kind === "slide" && h.axis !== "z") || h.kind === "hinge")) {
      const b = f.toBook(p);
      return f.toWorld(b.x, b.y, 0.25 * S);
    }
    return p.add(f.normal.uniformScale(0.3 * S));
  }

  /** dropAccepted for a carry, memoised: the state cannot change while it is carried. */
  private dropTaken(id: BtpCarryHandle["id"]): boolean {
    const m = this.takenMemo;
    if (!m || m.state !== this.state || m.id !== id) this.takenMemo = { state: this.state, id, taken: dropAccepted(this.level, this.state, id) };
    return this.takenMemo!.taken;
  }

  /**
   * A carry's seat: a ring where the object goes (flat on the page, or upright in a mirror). It
   * breathes while the carry is next, tightens and brightens as the carried object nears, and
   * over the seat turns brass when letting go there would be taken, vermilion when it would not
   * (the wedge in daylight).
   */
  private updateSocket(f: BtpBookFrame, h: BtpHandle | null): void {
    const carry = h && h.kind === "carry" ? h : null;
    this.setOn(this.socket, !!carry);
    if (!carry || !this.view) return;
    const S = f.propScale;
    const d = this.drag && this.drag.handle.key === carry.key ? this.drag : null;
    const held = d && d.carryWorld ? d.carryWorld : null;
    const near = held ? Math.max(0, 1 - held.distance(carry.target) / Math.max(8, 8 * S)) : 0;
    const over = !!held && this.view.inSeat(carry.id, f.toBook(held));
    const taken = over && this.dropTaken(carry.id);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.2);
    const tr = this.socket.getTransform();
    tr.setWorldPosition(carry.target.add((carry.seatUpright ? f.towardReader : f.normal).uniformScale(0.15 * S)));
    tr.setWorldRotation(carry.seatUpright ? quat.lookAt(f.normal, f.towardReader) : quat.lookAt(f.towardReader, f.normal));
    const r = Math.max(2.2, 1.7 * S) * (held ? 1.25 - 0.35 * near : 1 + 0.12 * pulse);
    tr.setWorldScale(new vec3(r, 1, r));
    const color = over ? (taken ? dim(BRASS, 1) : dim(REFUSE, 0.9)) : dim(CUE_LIGHT, held ? 0.45 + 0.5 * near : 0.55 + 0.3 * pulse);
    setGlow(this.socketMat, color);
  }

  /**
   * A short tag beside the cued object naming its gesture ("slide left", "lift up", "carry to
   * the ring"), so the how sits where the eyes and hands are, not only in the line at the far edge.
   */
  private updateStepTag(f: BtpBookFrame, h: BtpHandle | null, path: vec3[]): void {
    const tag = this.stepTag;
    if (!tag) return;
    const text = h ? this.gestureWords(f, h, path) : "";
    if (!this.stepHinted) {
      this.setOn(this.stepTagObj, false);
      return;
    }
    this.setOn(this.stepTagObj, text !== "");
    if (!text) return;
    if (tag.text !== text) tag.text = text;
    const S = f.propScale;
    // In front of the object (toward the reader) and a little up: looking down at the book, that
    // reads just below it, clear of the object, its ripple and the ghost.
    const pos = this.grabOf(h!).add(f.normal.uniformScale(1.2 * S)).add(f.towardReader.uniformScale(5 * S));
    const tr = this.stepTagObj.getTransform();
    tr.setWorldPosition(pos);
    tr.setWorldRotation(this.faceReader(f, pos));
    tr.setWorldScale(vec3.one().uniformScale(TAG_SCALE * S));
  }

  /** The gesture as two or three words, from the handle and the path it is cued along (BtpGuide.gestureWords). */
  private gestureWords(f: BtpBookFrame, h: BtpHandle, path: vec3[]): string {
    if (this.stepDir(h) === "tap") return "tap it";
    if (path.length < 2) return gestureWords(h.kind, h.kind === "slide" ? h.axis : undefined, null, null, h.verb);
    const d = path[path.length - 1].sub(path[0]);
    return gestureWords(h.kind, h.kind === "slide" ? h.axis : undefined, d.dot(f.right), d.dot(f.towardReader), h.verb);
  }

  /**
   * Hand-off: when the step changes (judged with the hand free, BtpHandoff), a thread of light
   * runs from what the player just moved to what is next, the ghost plays the next move once,
   * and the cue follows at once instead of the book going quiet for the usual pause. The step's
   * line follows the message about what just happened.
   */
  private updateHandoff(): void {
    const f = this.frame;
    if (!f) return;
    if (this.drag) {
      const h = this.handleByKey(this.drag.handle.key);
      const at = this.drag.carryWorld || (h ? this.grabOf(h) : null);
      if (at) this.touchedBook = f.toBook(at);
    }
    const cue = this.derived.solved ? null : nextCue(this.level, this.state, this.derived);
    const key = cue ? cue[0] : "";
    const left = this.handoff.observe(key, !!this.drag);
    if (left !== null) {
      // The hint clock and the ghost start over with each step.
      this.idle = 0;
      this.failedAttempts = 0;
      this.stepHinted = false;
      const to = this.handleByKey(key);
      const from = this.touchedBook ? f.toWorld(this.touchedBook.x, this.touchedBook.y, this.touchedBook.z) : null;
      const far = !!to && !!from && from.distance(this.grabOf(to)) > Math.max(2, 1.5 * f.propScale);
      if (far && from) this.startThread(from, key, false);
      this.cueAt = this.time + (far ? HANDOFF_S : 0) + CUE_AFTER_HANDOFF_S;
      this.ghostUntil = this.cueAt + GHOST_ONCE_S;
      this.threadReplayAt = far ? this.time + THREAD_REPLAY_S : -1;
      this.grabsAtHandoff = this.grabs;
      this.stepLineAt = this.time + STEP_LINE_AFTER_S;
    }
    // Still not reached for a while after the hand-off: the thread runs once more.
    if (this.threadReplayAt > 0 && this.time >= this.threadReplayAt) {
      this.threadReplayAt = -1;
      if (!this.drag && this.grabs === this.grabsAtHandoff && this.touchedBook && key) {
        this.startThread(f.toWorld(this.touchedBook.x, this.touchedBook.y, this.touchedBook.z), key, false);
      }
    }
    // What happened has had its moment: now what to do next.
    if (this.stepLineAt > 0 && this.time >= this.stepLineAt) {
      if (this.drag) {
        // Busy hands: the line waits for them to let go rather than being lost.
        this.stepLineAt = this.time + 0.5;
      } else {
        this.stepLineAt = -1;
        // Step lines are no longer spoken: hints show only after failures or idling.
      }
    }
  }

  /** A refused move (or a pinch on a part that cannot move yet): a thread to the next step's object. */
  private pointPast(fromKey: string, from: vec3): void {
    if (this.time - this.lastPointAt < POINT_GAP_S) return;
    const cue = nextCue(this.level, this.state, this.derived);
    if (!cue || !this.handleByKey(cue[0])) return;
    const fromH = this.handleByKey(fromKey);
    if (cue[0] === fromKey || (fromH && fromH.id === this.handleByKey(cue[0])!.id)) {
      // It is the right thing, the wrong way (the sun pushed back to day): its cue and path,
      // which run the way it does go, come back at once.
      this.lastPointAt = this.time;
      if (!this.drag) this.cueAt = this.time;
      return;
    }
    this.lastPointAt = this.time;
    this.startThread(from, cue[0], false);
    if (!this.drag) this.cueAt = this.time + HANDOFF_S + CUE_AFTER_HANDOFF_S;
  }

  /** Starts the thread from a world point to a handle (its grab, or a carry's seat), kept in book space. */
  private startThread(from: vec3, toKey: string, toSeat: boolean): void {
    const f = this.frame;
    if (!f) return;
    this.thread = { fromBook: f.toBook(from), toKey, toSeat, t: 0 };
  }

  /**
   * The thread: a bright head arcs from its start to its handle over HANDOFF_S, its tail fading
   * behind. Both ends are re-read every frame, so it stays on them while the tracker moves the book.
   */
  private updateThread(f: BtpBookFrame, dt: number): void {
    const th = this.thread;
    const toH = th ? this.handleByKey(th.toKey) : null;
    if (th) th.t += dt;
    const u = th ? th.t / HANDOFF_S : 0;
    if (!th || !toH || u > 1 + THREAD_TAIL) {
      this.thread = null;
      for (const d of this.threadDots) this.setOn(d, false);
      return;
    }
    const S = f.propScale;
    const from = f.toWorld(th.fromBook.x, th.fromBook.y, th.fromBook.z);
    const to = th.toSeat && toH.kind === "carry" ? toH.target : this.grabOf(toH);
    const mid = from.add(to).uniformScale(0.5).add(f.normal.uniformScale(Math.max(3, 0.25 * from.distance(to))));
    const n = this.threadDots.length;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const dot = this.threadDots[i];
      this.setOn(dot, Math.min(u, 1) - t >= 0 && u - t < THREAD_TAIL);
      if (!dot.enabled) continue;
      const tr = dot.getTransform();
      tr.setWorldPosition(new vec3(bezier1(from.x, mid.x, to.x, t), bezier1(from.y, mid.y, to.y, t), bezier1(from.z, mid.z, to.z, t)));
      const fade = 1 - (u - t) / THREAD_TAIL;
      tr.setWorldScale(vec3.one().uniformScale(Math.max(0.7, 0.6 * S) * (0.5 + 1.1 * Math.max(0, fade))));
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
    setGlowK(this.cueRingMat, CUE_LIGHT, 0.95 * (1 - rip * rip));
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
        // The part already highlighted keeps it until another is clearly nearer (no flicker
        // for a hand between two parts).
        const keep = h.key === this.hoverKey ? HOVER_KEEP : 1;
        const score = (keep * p.distance(h.grab)) / Math.max(MIN_HAND_RADIUS_CM, h.radiusCm);
        if (score < bestScore) {
          bestScore = score;
          best = h;
        }
      }
    }
    this.hoverKey = best ? best.key : "";
    return best;
  }

  /** A gilt ring under each hand near the book: "this is where your pinch lands". */
  private updateCursor(f: BtpBookFrame): void {
    const pts = this.hoverCache;
    const p = pts.length > 0 ? pts[0] : null;
    this.setOn(this.cursor, !!p);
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
    this.setOn(fl.obj, fl.t >= 0);
    if (fl.t < 0) return;
    fl.t += dt;
    const u = Math.min(1, fl.t / fl.life);
    const tr = fl.obj.getTransform();
    tr.setWorldPosition(fl.at);
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    const r = Math.max(1.5, 1.2 * f.propScale) * (1 + 1.2 * u);
    tr.setWorldScale(new vec3(r, 1, r));
    setGlowK(fl.mat, fl.color, 0.9 * (1 - u));
    if (u >= 1) fl.t = -1;
  }

  /** After the solve has played out: a sky tab on the spine's near end, "turn the page". */
  private updatePageTab(f: BtpBookFrame): void {
    const show = this.derived.solved && this.solvedAt >= 0 && this.time - this.solvedAt > PAGE_TAB_AFTER_S;
    if (show && !this.tabSaid) {
      this.tabSaid = true;
      // The finish line has had its moment; now one short instruction that fits the line.
      // After the last spread, the book is complete and the corner begins it again.
      this.say(this.level === SPREAD_COUNT - 1 ? "Book complete.\nTurn the page to read again." : "Pinch the page corner\nand turn it over.", true);
      this.logHandlesIn = 0.2;
      this.cueAt = this.time;
    }
    // While the page is in your hand the leaf itself is the corner.
    this.setOn(this.pageTab, show && !this.turn);
    if (!this.pageTab.enabled) return;
    const S = f.propScale;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
    // The near-right corner of the page curls up and settles, as if it wants turning: the flap
    // sits on the page's real corner and rolls 40..70 degrees off it, its face toward the reader.
    const leg = Math.max(5, 5 * S);
    const corner = f.toWorld(BOOK_W, BOOK_H, 0.15 * S);
    this.pageCurl.setCurl(((40 + 30 * pulse) * Math.PI) / 180);
    const tr = this.pageTab.getTransform();
    tr.setWorldPosition(corner);
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    tr.setWorldScale(vec3.one().uniformScale(leg));
    // Pinch anywhere on the flap: aim at its middle, a little up off the page.
    const at = corner
      .sub(f.right.uniformScale(0.33 * leg))
      .sub(f.towardReader.uniformScale(0.33 * leg))
      .add(f.normal.uniformScale(0.2 * leg));
    this.pageTabAt = at;
    setGlowK(this.pageSheetMat, IVORY, 0.62 + 0.1 * pulse);
    // The corner is a "try this" affordance: cue sky, like every other cue.
    setGlowK(this.pageTabMat, CUE_LIGHT, 0.7 + 0.25 * pulse);
    // The same "touch here" ripple as every other cue.
    if (!this.drag) this.showRipple(f, at, 3.2 * S, (this.time - this.cueAt) % 1.8);
    // Still not turned a while later: the ghost pinches the corner and swings it over the spine.
    const waited = this.time - this.solvedAt - PAGE_TAB_AFTER_S;
    if (waited > GHOST_AFTER_IDLE_S) {
      const spine = f.toWorld(SPINE_X, 0, 0);
      const rel = at.sub(spine);
      const along = f.towardReader.uniformScale(rel.dot(f.towardReader));
      const out = rel.dot(f.right);
      const up = rel.dot(f.normal);
      const arc: vec3[] = [];
      for (let i = 0; i <= 12; i++) {
        const th = (Math.PI * i) / 12;
        arc.push(spine.add(along).add(f.right.uniformScale(out * Math.cos(th))).add(f.normal.uniformScale(out * Math.sin(th) + up)));
      }
      this.rehearse(f, arc, vec3.zero(), ((waited - GHOST_AFTER_IDLE_S) % 3) / 2.2);
    }
  }

  private updateGhost(f: BtpBookFrame): void {
    const d = this.drag;
    const show = !!d && d.moved;
    this.setOn(this.ghost, show);
    this.setOn(this.ghostSelf, show);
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

  /** The book's face for all in-world text: title, goal, step lines, hints, the gesture tag and
   *  the spreads' own labels (the UI panel keeps its own face). */
  setFont(font: Font): void {
    this.bookFont = font;
    setBookFont(font);
    if (this.label) this.label.font = font;
    if (this.stepTag) this.stepTag.font = font;
    // A second line in the same place (a child of the book line, so it shares its pose) that
    // carries the display face; say() shows one or the other.
    if (!this.titleLabel) {
      const obj = global.scene.createSceneObject("BookTitle");
      obj.setParent(this.labelObj);
      this.titleLabel = this.makeLabel(obj);
      // One line above the goal (text-local units: the goal's block is about two lines high).
      obj.getTransform().setLocalPosition(new vec3(0, TITLE_RAISE, 0));
    }
    if (this.titleLabel) this.titleLabel.font = font;
  }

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

  /** Upright text at `pos` turned toward the eye, leaning back toward it at most LABEL_MAX_LEAN_DEG. */
  private faceReader(f: BtpBookFrame, pos: vec3): quat {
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
    return quat.lookAt(facing, textUp);
  }

  private updateLabel(f: BtpBookFrame, dt: number): void {
    if (!this.label) return;
    this.labelAge += dt;
    const S = f.propScale;
    // Above the far edge, and clear of the spread's tallest prop (spread III's statues).
    const measured = this.view && this.view.propTopCm ? this.view.propTopCm() : 0;
    // Measured in steps: rise quickly (never sit inside a prop for long), settle slowly.
    if (measured <= 0 || this.labelTop <= 0) this.labelTop = measured;
    else this.labelTop += (measured - this.labelTop) * (1 - Math.exp(-(measured > this.labelTop ? 12 : 2) * dt));
    const propTop = this.labelTop;
    // Just past the far edge (not far beyond it), so a look down at the book keeps it in view.
    // The block is centred on pos and about two lines high, so it clears a tall prop by its own
    // half height plus a margin (spread IV's stovepipe arch otherwise runs through the goal).
    const pos = f.toWorld(SPINE_X, -4, Math.max(4.6 * S, propTop > 0 ? propTop + 2.5 * S : 0));
    const tr = this.labelObj.getTransform();
    tr.setWorldPosition(pos);
    tr.setWorldRotation(this.faceReader(f, pos));
    tr.setWorldScale(vec3.one().uniformScale(LABEL_SCALE * S));
    // Text-local units: the spread's width x LABEL_WIDTH_FRAC across, about two lines high.
    const halfW = (LABEL_WIDTH_FRAC * BOOK_W * f.cmPerUnitX) / (2 * LABEL_SCALE * S);
    if (Math.abs(halfW - this.labelHalfW) > 0.01) {
      this.labelHalfW = halfW;
      this.label.worldSpaceRect = Rect.create(-halfW, halfW, -1.05, 1.05);
      if (this.titleLabel) this.titleLabel.worldSpaceRect = Rect.create(-halfW, halfW, -0.55, 0.55);
    }
    // A line change: fade out, swap the text, fade in.
    let a = 1;
    if (this.labelSwap >= 0) {
      this.labelSwap += dt;
      if (this.labelSwap < LABEL_FADE_S) {
        a = 1 - this.labelSwap / LABEL_FADE_S;
      } else {
        if (this.pendingBody !== null) {
          this.label.text = this.pendingBody;
          if (this.titleLabel) this.titleLabel.text = this.pendingHead;
          this.pendingBody = null;
        }
        a = Math.min(1, (this.labelSwap - LABEL_FADE_S) / LABEL_FADE_S);
        if (a >= 1) this.labelSwap = -1;
      }
      a = a * a * (3 - 2 * a);
    }
    // Fresh messages are bright, then settle so the book stays the focus (written only on change).
    const k = Math.round(Math.max(0.85, 1 - Math.max(0, this.labelAge - 5) * 0.05) * a * 50) / 50;
    if (k !== this.labelK) {
      this.labelK = k;
      this.label.textFill.color = new vec4(1.0 * k, 0.94 * k, 0.8 * k, 1);
      if (this.titleLabel) this.titleLabel.textFill.color = this.label.textFill.color;
    }
  }
}
