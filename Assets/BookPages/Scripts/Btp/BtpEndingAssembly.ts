/**
 * BtpEndingAssembly — the book's one ending: "The Returned Keepsakes", after Magritte's
 * *The Treachery of Images* (1929), *The Key to Dreams* (1930) and *Personal Values* (1952).
 *
 * A bird lifts out of the book trailing a gilt thread; four keepsakes from the story rise along
 * it (gilded cage & egg, sky-mirror shard, hearth ember, street-lamp flame) and settle into a slow
 * ring, each labelled with a calm wrong name. The bird then dips back into the page and brings
 * out Magritte's pipe, which grows to full size as it is set down in the centre of the ring,
 * side-on to the reader like the painting. The reader pinches the pipe, holds it and blows across
 * the bowl (microphone; with no mic, or after a long hold, holding it is enough). Smoke rings
 * rise, then the whole scene fades away and only the book is left, with the shared
 * Read again / Close choice beside it.
 * Phases: flight -> callback -> orbit -> deliver -> blow -> smoke -> fade -> choice.
 *
 * The ending's lines go through ctx.say (the book's own in-world label), because the
 * head-following panel is hidden while the ending plays.
 * Plain TS plugin. Null-safe: runs headless in Node (scene helpers return null) and disposes
 * every SceneObject it creates.
 */

import { forgetGlow, setGlowK } from "./BtpPrims";
import {
  ENDING_COLORS,
  endingModel,
  clamp01,
  dim,
  endingMat,
  lerp,
  makeNode,
  makePart,
  makeTextNode,
  quatLookAt,
  safeDestroy,
  setPartEnabled,
  setPartPose,
  smoothstep,
  v3,
  v3Add,
  v3Cross,
  v3Dot,
  v3Len,
  v3Lerp,
  v3Norm,
  v3Scale,
  v3Sub,
  v4,
} from "./BtpEndingShared";
import type { BtpEndingPlugin, EndingContext, EndingInputSnapshot, PartShape } from "./BtpEndingShared";

type Phase = "flight" | "callback" | "orbit" | "deliver" | "blow" | "smoke" | "fade" | "choice";

const FLIGHT_SEC = 2.8;
const RISE_START = 2.8;
const RISE_GAP = 1.1;
const RISE_DUR = 1.5;
const CALLBACK_END = 7.6;
const ORBIT_SEC = 2.4;
/** The bird dips into the page for the pipe (DIP_SEC), then carries it to the ring's centre. */
const DIP_SEC = 1.3;
const DELIVER_SEC = 4.2;
const SMOKE_SEC = 1.5;
/** Everything but the book fades out over this long after the smoke. */
const FADE_SEC = 2.0;
/** A pinch this close to the pipe (cm, from its centre line) picks it up. */
const GRAB_RADIUS_CM = 8;
/** With a working mic, holding the pipe this long (s) without a blow also counts. */
const HOLD_FALLBACK_SEC = 2.5;
/** No blow yet after this long: one line pointing at the pinch-and-hold fallback. */
const BLOW_HINT_SEC = 20;
/** The keepsakes circle wide enough that the pipe in the middle never touches them. */
const ORBIT_RADIUS = 17;
const ORBIT_PERIOD = 20;
const TAU = Math.PI * 2;
const THREAD_SEGS = 8;
const MAX_RINGS = 24;
const LABELS = ["The Dawn", "The Snow", "The Sky", "The Moon"];

// ---- Magritte's pipe ------------------------------------------------------------------------
// Built in pipe space: bowl centre at the origin, rim up (+Y), shank and stem running to the
// mouthpiece at +Z. Shown side-on: pipe +Z is the viewer's right, so the bowl sits on the left
// and the stem runs right, rising gently, as in the painting.
/** Pipe length in pipe space, heel of the bowl to the tip of the mouthpiece. */
const PIPE_SPAN = 15.4;
/** The pipe's middle along its length, in pipe space (the bowl is at 0). */
const PIPE_MID_Z = 5.7;
/** The bowl's rim above the bowl centre, in pipe space. */
const RIM_UP = 3.4;
/** Full size in the ring (cm, heel to mouthpiece). */
export const PIPE_LEN_CM = 22;
/** The ring never comes closer to the reader's eye than this (cm). */
const MIN_EYE_CM = 35;
/** Before an upright book the ring stands this far up from the page centre and out from the page (cm). */
const UPRIGHT_LIFT_CM = 0;
const UPRIGHT_FORWARD_CM = 6;
const PIPE_SCALE = PIPE_LEN_CM / PIPE_SPAN;
/** Size while it is lifted out of the page (fraction of full). */
const PIPE_CARRY_SCALE = 0.3;
/** Yaw for the generated pipe model (BtpPipe.glb: length along its +X, bowl at -X) about pipe +Y,
 *  turning its mouthpiece to pipe +Z (radians). */
const PIPE_MODEL_YAW = -Math.PI / 2;
/** The bowl's rim as fractions of the pipe's length from its middle: along it (negative = toward
 *  the bowl) and up. The glow pipe's from its build; the model's measured off its renders. */
const PRIM_RIM = { along: -PIPE_MID_Z / PIPE_SPAN, up: RIM_UP / PIPE_SPAN };
const MODEL_RIM = { along: -0.33, up: 0.17 };
/** Held, the mouthpiece turns to the reader's mouth: this far below the eye (cm), at this rate (1/s). */
const MOUTH_BELOW_EYE_CM = 8;
/** The mouthpiece tip, as fractions of the length from the pipe's middle (along it, up). The
 *  model's stem rises so its bit sits well above the middle (measured off BtpPipe.glb). */
const PRIM_TIP = { along: (13.4 - PIPE_MID_Z) / PIPE_SPAN, up: 0.9 / PIPE_SPAN };
const MODEL_TIP = { along: 0.5, up: 0.35 };
const PIPE_TURN_RATE = 10;

function qAxis(angle: number, ax: number, ay: number, az: number): quat | null {
  if (typeof quat !== "undefined" && typeof vec3 !== "undefined") {
    try {
      return quat.angleAxis(angle, new vec3(ax, ay, az));
    } catch (e) {
      // fall through
    }
  }
  return null;
}

function qMul(a: quat | null, b: quat | null): quat | null {
  if (!a) return b;
  if (!b) return a;
  try {
    return (a as any).multiply(b) as quat;
  } catch (e) {
    return a;
  }
}

const WORLD_UP = (): vec3 => v3(0, 1, 0);

/** `v` with its world-up component removed, normalised; `fallback` when that vanishes. */
function flatten(v: vec3, fallback: vec3): vec3 {
  const up = WORLD_UP();
  const f = v3Sub(v, v3Scale(up, v3Dot(v, up)));
  return v3Len(f) > 1e-4 ? v3Norm(f) : v3Norm(fallback);
}

interface Glower {
  mat: Material | null;
  base: vec4;
  k: number;
  amp: number;
  freq: number;
  ph: number;
}

interface Keepsake {
  node: SceneObject | null;
  label: SceneObject | null;
  text: Text | null;
  phase0: number;
  page: vec3;
  pos: vec3;
  scale: number;
  front: number;
  chimed: boolean;
}

interface SmokeRing {
  obj: SceneObject | null;
  age: number;
  life: number;
  pos: vec3;
  vel: vec3;
  size: number;
}

export class BtpEndingAssembly implements BtpEndingPlugin {
  readonly id = "assembly" as const;
  readonly title = "The Returned Keepsakes";
  readonly subtitle = "Ceci n'est pas une pipe.";

  private phase: Phase = "flight";
  private t = 0;
  private phaseT = 0;
  private root: SceneObject | null = null;
  private mats: (Material | null)[] = [];
  private glowers: Glower[] = [];
  private keeps: Keepsake[] = [];
  private threadSegs: (SceneObject | null)[] = [];
  private threadGlow: Glower | null = null;
  private ring: SceneObject | null = null;
  private ringGlow: Glower | null = null;
  private washNight: SceneObject | null = null;
  private washSky: SceneObject | null = null;
  private nightGlow: Glower | null = null;
  private skyGlow: Glower | null = null;
  private ctxRef: EndingContext | null = null;
  private running = false;

  // the pipe, its smoke and the captions
  private pipe: SceneObject | null = null;
  private pipeModel: SceneObject | null = null;
  private pipeShown = false;
  private pipePos: vec3 = v3(0, 0, 0);
  private pipeGrow = PIPE_CARRY_SCALE;
  private rings: SmokeRing[] = [];
  private emit = 0;
  private volley = 0;
  private volleyT = 0;
  private wispFil: SceneObject | null = null;
  private wispCurl: (SceneObject | null)[] = [];
  private wispHalo: SceneObject | null = null;
  private wispMat: Material | null = null;
  private haloMat: Material | null = null;
  private wispLevel = 0;
  private micCueShown = false;
  private blowHintShown = false;
  /** The reader is holding the pipe (pinch), and for how long; grab offset from the pinch. */
  private held = false;
  private heldT = 0;
  private grabOff: vec3 = v3(0, 0, 0);
  /** 1 while the scene shows, easing to 0 in the fade. */
  private fadeK = 1;

  // basis + anchors
  private up: vec3 = v3(0, 1, 0);
  private side: vec3 = v3(1, 0, 0);
  private front: vec3 = v3(0, 0, 1);
  /** The keepsakes' ring stands facing the reader (upright book) instead of lying level. */
  private ringUpright = false;
  private toCam: vec3 = v3(0, 0, 1);
  private center: vec3 = v3(0, 0, 0);
  private anchor: vec3 = v3(0, 0, 0);
  private hover: vec3 = v3(0, 0, 0);
  private perchPos: vec3 = v3(0, 0, 0);
  private birdPos: vec3 = v3(0, 0, 0);
  private birdDir: vec3 = v3(0, 0, 1);
  private faceRot: quat | null = null;
  private pipeRot: quat | null = null;
  /** The pipe's current axis (bowl to mouthpiece) and rim-up direction: side-on at rest, the
   *  mouthpiece turned to the reader's mouth while it is held. */
  private pipeAxis: vec3 = v3(1, 0, 0);
  private pipeUp: vec3 = v3(0, 1, 0);
  /** Where the pipe sits in the ring (its middle) and where the bird dips for it. */
  private pipeHome: vec3 = v3(0, 0, 0);
  private pagePick: vec3 = v3(0, 0, 0);
  private deliverFrom: vec3 = v3(0, 0, 0);

  // dynamics
  private orbitAng = 0;

  // ------------------------------------------------------------------ build

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.running = true;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.orbitAng = 0;
    this.held = false;
    this.heldT = 0;
    this.fadeK = 1;
    this.emit = 0;
    this.volley = 0;
    this.volleyT = 0;
    this.wispLevel = 0;
    this.micCueShown = false;
    this.blowHintShown = false;
    this.pipeShown = false;
    this.pipeGrow = PIPE_CARRY_SCALE;

    const i = ctx.input;
    // The page normal is only "up" for a book lying flat: held upright it points at the reader,
    // and lifting the ring along it would put the ending in the reader's face. The ending stands
    // on gravity's up; the page normal is used only for spots on the page itself.
    const n = v3Norm(i.bookUp);
    this.up = v3(0, 1, 0);
    const lying = n.y > 0.6;
    this.anchor = v3Add(i.bookCenter, v3Scale(n, 0.5));
    // Toward the reader, level (from the book; the centre sits above or in front of it).
    const toCamB = v3Sub(i.cameraPos, i.bookCenter);
    const flat = v3Sub(toCamB, v3Scale(this.up, toCamB.y));
    this.front = v3Len(flat) < 1e-3 ? v3Scale(v3Norm(i.bookForward), -1) : v3Norm(flat);
    // Lying flat: the ring floats level above the book. Upright: it stands just in front of the
    // page, facing the reader, so the pipe hangs against the page like the painting on its canvas.
    this.ringUpright = !lying;
    let center = lying
      ? v3Add(i.bookCenter, v3Scale(this.up, 30))
      : v3Add(v3Add(i.bookCenter, v3Scale(this.up, UPRIGHT_LIFT_CM)), v3Scale(this.front, UPRIGHT_FORWARD_CM));
    const eye = v3Sub(center, i.cameraPos);
    if (v3Len(eye) < MIN_EYE_CM && v3Len(eye) > 1e-3) center = v3Add(i.cameraPos, v3Scale(v3Norm(eye), MIN_EYE_CM));
    this.center = center;
    const toCam = v3Sub(i.cameraPos, this.center);
    // The viewer's right (looking at the centre from the camera): up x toward-camera.
    this.side = v3Norm(v3Cross(this.up, this.front));
    this.toCam = v3Len(toCam) < 1e-3 ? this.front : v3Norm(toCam);
    this.faceRot = quatLookAt(this.toCam, this.up);
    // Pipe +Z (mouthpiece) to the viewer's right, rim up: the painting's side view.
    this.pipeRot = quatLookAt(this.side, this.up);
    this.pipeAxis = this.side;
    this.pipeUp = this.up;
    this.pipeHome = v3Add(this.center, v3Scale(this.up, 2));
    this.pagePick = v3Add(i.bookCenter, v3Scale(n, 5));
    this.hover = v3Add(v3Add(this.center, v3Scale(i.bookRight, 16)), v3Scale(this.up, 8));
    this.perchPos = v3Add(this.center, v3Scale(this.up, 17));
    this.birdPos = v3Add(i.bookCenter, v3Add(v3Scale(i.bookRight, -12), v3Scale(n, 4)));
    this.pipePos = this.pagePick;

    this.root = makeNode(ctx.root, "AssemblyEnding");
    this.buildWash(ctx);
    this.buildThread(ctx);
    this.buildKeepsakes(ctx);
    this.buildRing(ctx);
    this.buildPipe(ctx);
    this.buildWisp(ctx);
    this.updateThread(0, ctx);

    ctx.breath.reset();
    ctx.breath.setTarget(this.rimPos());
    this.say(ctx, "A bird lifts a gilt thread out of the book.", false);
    ctx.playSound({ type: "bird_call" });
  }

  private mat(ctx: EndingContext, color: vec4): Material | null {
    const m = endingMat(ctx.glowBase, color);
    this.mats.push(m);
    return m;
  }

  private glow(mat: Material | null, base: vec4, amp?: number, freq?: number, ph?: number, k?: number): Glower {
    const g: Glower = { mat: mat, base: base, k: k === undefined ? 1 : k, amp: amp || 0, freq: freq || 1, ph: ph || 0 };
    this.glowers.push(g);
    return g;
  }

  private part(
    parent: SceneObject | null,
    name: string,
    shape: PartShape,
    ctx: EndingContext,
    color: vec4,
    pos: vec3,
    scale: vec3,
    rot?: quat | null,
    amp?: number,
    freq?: number,
    ph?: number,
    store?: Glower[]
  ): SceneObject | null {
    const m = this.mat(ctx, color);
    const g = this.glow(m, color, amp, freq, ph);
    if (store) store.push(g);
    return makePart(parent, name, shape, m, pos, scale, rot || null);
  }

  private buildWash(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const rot = qMul(this.faceRot, qAxis(Math.PI / 2, 1, 0, 0));
    const pos = v3Sub(this.center, v3Scale(this.toCam, 8));
    const night = this.mat(ctx, C.night);
    const sky = this.mat(ctx, C.sky);
    this.nightGlow = this.glow(night, C.night, 0, 1, 0, 0);
    this.skyGlow = this.glow(sky, C.sky, 0, 1, 0, 0);
    this.washNight = makePart(this.root, "WashNight", "quad", night, pos, v3(90, 1, 62), rot);
    // A hair nearer the reader than the night wash: never coplanar (no z-fighting).
    this.washSky = makePart(this.root, "WashSky", "quad", sky, v3Add(pos, v3Scale(this.toCam, 0.4)), v3(90, 1, 62), rot);
    setPartEnabled(this.washNight, false);
    setPartEnabled(this.washSky, false);
  }

  private buildThread(ctx: EndingContext): void {
    const gilt = ENDING_COLORS.gilt;
    const m = this.mat(ctx, gilt);
    this.threadGlow = this.glow(m, gilt, 0.12, 2.2, 0, 0.9);
    for (let s = 0; s < THREAD_SEGS; s++) {
      this.threadSegs.push(makePart(this.root, "Thread" + s, "cylinder", m, null, v3(0.16, 1, 0.16)));
    }
  }

  private buildKeepsakes(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const brass = v4(0.9, 0.66, 0.3, 1);
    const amber = v4(1.0, 0.7, 0.2, 1);
    const bk = ctx.input.bookRight;
    const nodes: (SceneObject | null)[] = [];
    for (let k = 0; k < 4; k++) nodes.push(makeNode(this.root, "Keepsake" + k));

    // I — Gilded cage & luminous egg
    let n = nodes[0];
    // The real cage with its egg inside; the glow shapes only when the models are unavailable.
    const cage = endingModel(ctx.model, "cage", n, 5.6);
    if (cage) endingModel(ctx.model, "egg", n, 2.2);
    else {
      this.part(n, "Egg", "sphere", ctx, C.ivory, v3(0, 0, 0), v3(1.7, 2.2, 1.7), null, 0.25, 1.4, 0);
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * TAU;
        this.part(n, "Bar" + b, "cylinder", ctx, C.gilt, v3(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4), v3(0.18, 5, 0.18));
      }
      this.part(n, "RingTop", "ring", ctx, C.gilt, v3(0, 2.5, 0), v3(5.2, 1, 5.2));
      this.part(n, "RingBot", "ring", ctx, C.gilt, v3(0, -2.5, 0), v3(5.2, 1, 5.2));
      this.part(n, "Finial", "sphere", ctx, C.gilt, v3(0, 3.1, 0), v3(0.6, 0.6, 0.6));
    }

    // II — Sky-mirror shard (beveled prism, gilt edge)
    n = nodes[1];
    if (!endingModel(ctx.model, "shard", n, 5.8)) {
      const tilt = qAxis(0.3, 0, 0, 1);
      this.part(n, "ShardEdge", "box", ctx, C.gilt, v3(0, 0, -0.35), v3(2.4, 5.8, 0.3), tilt);
      this.part(n, "Shard", "box", ctx, C.sky, v3(0, 0, 0), v3(1.9, 5.3, 0.9), tilt, 0.15, 1.1, 1);
      this.part(n, "Bevel", "box", ctx, C.ivory, v3(-0.45, 0.2, 0.1), v3(0.35, 4.2, 1.0), tilt, 0.2, 1.7, 0);
      this.part(n, "Tip", "box", ctx, C.cloud, v3(0.6, 2.8, 0), v3(1.3, 1.3, 0.95), qMul(tilt, qAxis(Math.PI / 4, 0, 0, 1)));
    }

    // III — Glowing hearth ember (faceted coal)
    n = nodes[2];
    if (!endingModel(ctx.model, "ember", n, 3.6)) {
      this.part(n, "FacetY", "box", ctx, C.vermilion, v3(0, 0, 0), v3(2.6, 2.6, 2.6), qAxis(Math.PI / 4, 0, 1, 0), 0.2, 2.3, 0);
      this.part(n, "FacetX", "box", ctx, C.vermilion, v3(0, 0, 0), v3(2.6, 2.6, 2.6), qAxis(Math.PI / 4, 1, 0, 0), 0.2, 2.9, 1.3);
      this.part(n, "FacetZ", "box", ctx, C.ember, v3(0, 0, 0), v3(2.3, 2.3, 2.3), qAxis(Math.PI / 4, 0, 0, 1), 0.25, 3.3, 2.1);
      this.part(n, "Core", "sphere", ctx, amber, v3(0, 0, 0), v3(2.2, 2.2, 2.2), null, 0.35, 2.6, 0.5);
      this.part(n, "SparkA", "sphere", ctx, C.ivory, v3(1.9, 2.2, 0.5), v3(0.4, 0.4, 0.4), null, 0.5, 4, 0);
      this.part(n, "SparkB", "sphere", ctx, C.gilt, v3(-1.6, 2.7, -0.4), v3(0.3, 0.3, 0.3), null, 0.5, 5, 2);
    }

    // V — Twilight street-lamp flame (brass lantern top + warm tear flame)
    n = nodes[3];
    if (!endingModel(ctx.model, "lamp", n, 6.2)) {
      this.part(n, "Base", "cylinder", ctx, brass, v3(0, -2.6, 0), v3(2.4, 0.5, 2.4));
      this.part(n, "Cap", "cylinder", ctx, brass, v3(0, 2.7, 0), v3(2.8, 0.4, 2.8));
      this.part(n, "Rim", "ring", ctx, brass, v3(0, 3.1, 0), v3(3.4, 1, 3.4));
      for (let p = 0; p < 4; p++) {
        const sx = p % 2 === 0 ? 1.3 : -1.3;
        const sz = p < 2 ? 1.3 : -1.3;
        this.part(n, "Post" + p, "cylinder", ctx, brass, v3(sx, 0, sz), v3(0.2, 5.2, 0.2));
      }
      this.part(n, "Flame", "sphere", ctx, amber, v3(0, -0.2, 0), v3(1.3, 2.3, 1.3), null, 0.25, 6.5, 0);
      this.part(n, "FlameCore", "sphere", ctx, C.ivory, v3(0, -0.5, 0), v3(0.7, 1.3, 0.7), null, 0.2, 8, 1);
      this.part(n, "FlameTip", "sphere", ctx, C.ember, v3(0, 1.3, 0), v3(0.5, 1.2, 0.5), null, 0.3, 7, 2);
    }

    for (let k = 0; k < 4; k++) {
      const page = v3Add(v3Add(ctx.input.bookCenter, v3Scale(bk, -13 + 8.6 * k)), v3Scale(this.up, 1));
      const lab = makeTextNode(this.root, "Label" + k, LABELS[k], {
        size: 40,
        width: 10,
        height: 1.8,
        color: dim(C.ivory, 0),
        font: ctx.font,
      });
      setPartEnabled(nodes[k], false);
      setPartEnabled(lab.obj, false);
      this.keeps.push({
        node: nodes[k],
        label: lab.obj,
        text: lab.text,
        phase0: (k / 4) * TAU,
        page: page,
        pos: page,
        scale: 0.2,
        front: 0,
        chimed: false,
      });
    }
  }


  /** The gilt ring the pipe is set down in: lies in the book's plane, below the pipe. */
  private buildRing(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const rm = this.mat(ctx, C.gilt);
    this.ringGlow = this.glow(rm, C.gilt, 0.35, 3.1, 0, 0.9);
    this.ring = makePart(this.root, "CenterRing", "ring", rm, this.ringPos(), v3(18, 1, 18), this.ringUpright ? quatLookAt(this.up, this.front) : quatLookAt(this.front, this.up));
    setPartEnabled(this.ring, false);
  }

  private ringPos(): vec3 {
    return this.ringUpright ? v3Add(this.center, v3Scale(this.front, -1)) : v3Add(this.center, v3Scale(this.up, -5.5));
  }

  /**
   * Magritte's pipe. The generated model when it loads; otherwise (and always in tests) glow
   * parts in the painting's proportions: a tall warm briar bowl with a lit rim and a sheen down
   * its front, a short shank, a gilt band and a long dark stem that curves up to a flat bit.
   */
  private buildPipe(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const sheen = v4(0.95, 0.62, 0.36, 1);
    this.pipe = makeNode(this.root, "MagrittePipe");
    const prims = makeNode(this.pipe, "PipePrims");
    setPartPose(prims, v3(0, 0, -PIPE_MID_Z), null, null, false);
    this.part(prims, "Bowl", "cylinder", ctx, C.briar, v3(0, 0.5, 0), v3(4.0, 5.8, 4.0));
    this.part(prims, "BowlHeel", "sphere", ctx, C.briar, v3(0, -2.3, 0), v3(4.0, 3.4, 4.0));
    this.part(prims, "Rim", "ring", ctx, sheen, v3(0, RIM_UP, 0), v3(4.1, 1, 4.1));
    this.part(prims, "Tobacco", "cylinder", ctx, C.ember, v3(0, RIM_UP - 0.15, 0), v3(3.2, 0.25, 3.2), null, 0.25, 3, 0);
    // The painting's highlight: a soft vertical sheen on the side facing the reader (pipe -X).
    this.part(prims, "Sheen", "box", ctx, sheen, v3(-1.95, 0.8, -0.6), v3(0.2, 3.6, 0.7), null, 0.08, 0.7, 0);
    this.segment(prims, ctx, "Shank", C.briar, v3(0, -1.4, 1.6), v3(0, -1.2, 5.0), 1.7, 1.7);
    this.segment(prims, ctx, "Band", C.gilt, v3(0, -1.2, 5.0), v3(0, -1.15, 5.4), 1.8, 1.8);
    const stem: vec3[] = [v3(0, -1.15, 5.4), v3(0, -1.0, 7.8), v3(0, -0.5, 10.0), v3(0, 0.4, 12.0)];
    const widths = [1.25, 1.15, 1.05];
    for (let s = 0; s < 3; s++) {
      this.segment(prims, ctx, "Stem" + s, C.briarDark, stem[s], stem[s + 1], widths[s], widths[s]);
      if (s > 0) this.part(prims, "StemJoint" + s, "sphere", ctx, C.briarDark, stem[s], v3(widths[s], widths[s], widths[s]));
    }
    this.segment(prims, ctx, "Bit", C.briarDark, v3(0, 0.4, 12.0), v3(0, 0.9, 13.4), 1.3, 0.5);

    const spot = makeNode(this.pipe, "PipeModelSpot");
    setPartPose(spot, null, null, qAxis(PIPE_MODEL_YAW, 0, 1, 0), false);
    this.pipeModel = endingModel(ctx.model, "pipe", spot, PIPE_SPAN);
    if (this.pipeModel) setPartEnabled(prims, false);
    setPartEnabled(this.pipe, false);
  }

  /** A cylinder from `a` to `b` in pipe space; `w` across (pipe X), `d` its vertical width. */
  private segment(parent: SceneObject | null, ctx: EndingContext, name: string, color: vec4, a: vec3, b: vec3, w: number, d: number): void {
    const axis = v3Sub(b, a);
    const len = v3Len(axis);
    const dir = len > 1e-4 ? v3Scale(axis, 1 / len) : v3(0, 1, 0);
    // The unit cylinder runs along local Y: aim Y down the segment, Z perpendicular to it.
    const across = v3Cross(v3(1, 0, 0), dir);
    const rot = quatLookAt(v3Len(across) > 1e-4 ? across : v3(0, 0, 1), dir);
    this.part(parent, name, "cylinder", ctx, color, v3Scale(v3Add(a, b), 0.5), v3(w, len, d), rot);
  }

  private pipeSize(): number {
    return PIPE_SCALE * this.pipeGrow;
  }

  /** World position of the mouthpiece tip. */
  private tipPos(): vec3 {
    const len = PIPE_LEN_CM * this.pipeGrow;
    const t = this.pipeModel ? MODEL_TIP : PRIM_TIP;
    return v3Add(v3Add(this.pipePos, v3Scale(this.pipeAxis, t.along * len)), v3Scale(this.pipeUp, t.up * len));
  }

  /** World position of the bowl's rim (where the smoke comes from and the blow is aimed). */
  private rimPos(): vec3 {
    const len = PIPE_LEN_CM * this.pipeGrow;
    const r = this.pipeModel ? MODEL_RIM : PRIM_RIM;
    return v3Add(v3Add(this.pipePos, v3Scale(this.pipeAxis, r.along * len)), v3Scale(this.pipeUp, r.up * len));
  }

  private showPipe(on: boolean): void {
    if (this.pipeShown === on) return;
    this.pipeShown = on;
    setPartEnabled(this.pipe, on);
  }

  private posePipe(): void {
    if (!this.pipeShown) return;
    const s = this.pipeSize() * this.fadeK;
    setPartPose(this.pipe, this.pipePos, v3(s, s, s), this.pipeRot, true);
  }

  private buildWisp(ctx: EndingContext): void {
    this.wispMat = this.mat(ctx, ENDING_COLORS.smoke);
    this.haloMat = this.mat(ctx, ENDING_COLORS.ember);
    const rim = this.rimPos();
    this.wispFil = makePart(this.root, "WispFilament", "cylinder", this.wispMat, rim, v3(0.25, 1, 0.25));
    this.wispCurl = [];
    for (let k = 0; k < 3; k++) this.wispCurl.push(makePart(this.root, "WispCurl" + k, "sphere", this.wispMat, rim, v3(0.5, 0.5, 0.5)));
    this.wispHalo = makePart(this.root, "WispHalo", "sphere", this.haloMat, rim, v3(2, 0.8, 2));
    this.setWispEnabled(false);
  }

  /** Say a line through the book's own in-world label (the UI panel is hidden for the ending). */
  private say(ctx: EndingContext, line: string, hold: boolean): void {
    ctx.say(line, hold);
  }

  private setTextAlpha(t: Text | null, a: number): void {
    if (!t) return;
    try {
      t.textFill.color = dim(ENDING_COLORS.ivory, a);
    } catch (e) {
      // mocked text
    }
  }

  // ------------------------------------------------------------------ helpers

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  private orbitPoint(th: number): vec3 {
    const c = this.center;
    return v3Add(
      v3Add(v3Add(c, v3Scale(this.side, Math.cos(th) * ORBIT_RADIUS)), v3Scale(this.ringUpright ? this.up : this.front, Math.sin(th) * ORBIT_RADIUS * 0.9)),
      v3Scale(this.ringUpright ? this.front : this.up, -Math.sin(th) * 2)
    );
  }

  /** A point on the (possibly slack) gilt thread, s = 0 at the book, 1 at the bird. */
  private threadPoint(s: number, t: number): vec3 {
    const sag = 5;
    const wave = Math.sin(t * 2 + s * 5) * 0.7;
    const base = v3Lerp(this.anchor, this.birdPos, s);
    const bow = Math.sin(Math.PI * s);
    return v3Add(
      base,
      v3Add(v3Scale(this.side, bow * (sag + wave)), v3Scale(this.up, -bow * sag * 0.5))
    );
  }

  private updateThread(dt: number, ctx: EndingContext): void {
    let prev = this.threadPoint(0, this.t);
    for (let s = 0; s < THREAD_SEGS; s++) {
      const next = this.threadPoint((s + 1) / THREAD_SEGS, this.t);
      const d = v3Sub(next, prev);
      const len = v3Len(d);
      if (len > 1e-4) {
        const mid = v3Lerp(prev, next, 0.5);
        const rot = qMul(quatLookAt(d, Math.abs(d.y / len) > 0.98 ? v3(0, 0, 1) : this.up), qAxis(Math.PI / 2, 1, 0, 0));
        const w = 0.16 * this.fadeK;
        setPartPose(this.threadSegs[s], mid, v3(w, len, w), rot, true);
      }
      prev = next;
    }
  }

  private applyGlows(): void {
    for (const g of this.glowers) {
      if (!g.mat) continue;
      const pulse = g.amp > 0 ? 1 + g.amp * Math.sin(this.t * g.freq + g.ph) : 1;
      setGlowK(g.mat, g.base, Math.max(0, g.k * pulse * this.fadeK));
    }
  }

  // ------------------------------------------------------------------ update

  update(dt: number, ctx: EndingContext): void {
    if (!this.running) return;
    this.t += dt;
    this.phaseT += dt;
    const inp = ctx.input;
    if (this.phase === "choice") return; // only the book and its choice are left
    this.orbitAng += (dt * TAU) / ORBIT_PERIOD;

    if (this.phase === "flight") {
      if (this.t >= FLIGHT_SEC) this.enter("callback");
    } else if (this.phase === "callback") {
      if (this.t >= CALLBACK_END) this.enter("orbit");
    } else if (this.phase === "orbit") {
      this.showWash(Math.min(1, this.phaseT / 1.5), 0);
      if (this.phaseT >= ORBIT_SEC) this.beginDeliver(ctx);
    } else if (this.phase === "deliver") {
      this.showWash(1, 0);
      this.updateDeliver(ctx);
    } else if (this.phase === "blow") {
      this.showWash(1, 0);
      this.updateBlow(dt, ctx);
    } else if (this.phase === "smoke") {
      this.showWash(1, 0);
      if (this.volley > 0) {
        this.volleyT += dt;
        if (this.volleyT > 0.22) {
          this.volleyT = 0;
          this.volley--;
          this.spawnRing(ctx, 0.8);
        }
      }
      if (this.phaseT >= SMOKE_SEC && this.volley <= 0) this.beginFade(ctx);
    } else if (this.phase === "fade") {
      this.fadeK = 1 - smoothstep(0, FADE_SEC, this.phaseT);
      this.showWash(this.fadeK, 0);
      if (this.ringGlow) this.ringGlow.k = this.fadeK;
      setPartPose(this.ring, this.ringPos(), v3(18 * this.fadeK, 1, 18 * this.fadeK), null, true);
      if (this.phaseT >= FADE_SEC) {
        this.finish(ctx);
        return;
      }
    }

    this.updateBird(dt, ctx);
    this.updateThread(dt, ctx);
    this.updateKeepsakes(dt, ctx);
    this.posePipe();
    ctx.breath.setTarget(this.rimPos());
    this.updateRings(dt);
    this.updateWisp(dt, ctx);
    this.applyGlows();
  }

  private updateBird(dt: number, ctx: EndingContext): void {
    const bird = ctx.bird;
    const i = ctx.input;
    if (this.phase === "flight") {
      const k = clamp01(this.t / FLIGHT_SEC);
      const p0 = this.birdStart(i.bookCenter, i.bookRight);
      const p1 = v3Add(p0, v3Add(v3Scale(this.up, 22), v3Scale(i.bookRight, -8)));
      const p2 = v3Add(this.hover, v3Add(v3Scale(this.up, -12), v3Scale(i.bookRight, -14)));
      const ease = smoothstep(0, 1, k);
      // flyArc owns pose; mirror its position for the thread via the same bezier
      bird.flyArc(ease, p0, p1, p2, this.hover, dt, 4);
      this.birdPos = bird.getPosition();
      return;
    }
    if (this.phase === "deliver") {
      // Set by updateDeliver: the bird dips for the pipe, then carries it in.
      bird.setPose(this.birdPos, this.birdDir, dt, 6, 0);
      return;
    }
    const wob = Math.sin(this.t * 1.4) * 1.2;
    const blowing = this.phase === "blow" || this.phase === "smoke";
    let pos = v3Add(blowing ? this.blowPerch() : this.hover, v3Scale(this.up, wob));
    let dir = blowing ? v3Sub(this.pipePos, pos) : v3Scale(i.bookRight, -1);
    if (this.phase === "fade") {
      // The bird takes its leave: up and away over the book.
      const away = 1 - this.fadeK;
      pos = v3Add(this.blowPerch(), v3Add(v3Scale(this.up, 30 * away), v3Scale(this.side, 25 * away)));
      dir = v3Add(this.side, v3Scale(this.up, 0.5));
    }
    this.birdPos = v3Lerp(this.birdPos, pos, 1 - Math.exp(-dt * 3));
    this.birdDir = dir;
    bird.setPose(this.birdPos, dir, dt, this.phase === "fade" ? 5 : 2.6, 0);
  }

  /** Where the bird waits during the blow: above the mouthpiece end, out of the bowl's smoke. */
  private blowPerch(): vec3 {
    return v3Add(this.pipeHome, v3Add(v3Scale(this.side, 12), v3Scale(this.up, 15)));
  }

  private birdStart(book: vec3, right: vec3): vec3 {
    return v3Add(book, v3Add(v3Scale(right, -12), v3Scale(this.up, 4)));
  }

  private updateKeepsakes(dt: number, ctx: EndingContext): void {
    for (let n = 0; n < this.keeps.length; n++) {
      const k = this.keeps[n];
      const riseT = this.t - (RISE_START + n * RISE_GAP);
      if (riseT < 0) continue;
      if (!k.chimed) {
        k.chimed = true;
        setPartEnabled(k.node, true);
        ctx.playSound({ type: "chime", worldPos: k.page, intensity: 0.55 + 0.15 * n });
      }
      const e = smoothstep(0, RISE_DUR, riseT);
      const th = this.orbitAng + k.phase0;
      const slot = this.orbitPoint(th);
      k.front = Math.sin(th);
      let pos = v3Lerp(k.page, slot, e);
      if (e < 1) {
        const pull = this.threadPoint(clamp01(e * 0.6), this.t);
        pos = v3Lerp(pos, pull, 0.45 * Math.sin(Math.PI * e));
        pos = v3Add(pos, v3Scale(this.up, Math.sin(Math.PI * e) * 4));
      }
      const swell = 1 + 0.5 * smoothstep(0.35, 1, k.front);
      const sc = lerp(0.15, 1, e) * (e >= 1 ? swell : lerp(1, swell, e)) * this.fadeK;
      k.pos = pos;
      k.scale = sc;
      const yaw = qAxis(this.orbitAng * 3 + k.phase0, 0, 1, 0);
      setPartPose(k.node, pos, v3(sc, sc, sc), yaw, true);
      // label (fades with the scene)
      const lt = smoothstep(0, 1, riseT - 1.4) * this.fadeK;
      setPartEnabled(k.label, lt > 0.001);
      if (lt > 0.001) {
        const lp = v3Add(pos, v3Add(v3Scale(this.up, 5.2 * sc + 1), v3Scale(this.toCam, 1)));
        setPartPose(k.label, lp, null, this.faceRot, true);
        this.setTextAlpha(k.text, lt * (0.55 + 0.45 * smoothstep(-0.2, 1, k.front)));
      }
    }
  }

  private showWash(night: number, sky: number): void {
    setPartEnabled(this.washNight, night > 0.001);
    setPartEnabled(this.washSky, sky > 0.001);
    // Dim: on the additive display a bright wash behind everything bleaches the keepsakes and credits.
    if (this.nightGlow) this.nightGlow.k = 0.08 * night * (1 - sky);
    if (this.skyGlow) this.skyGlow.k = 0.1 * sky;
  }

  // ------------------------------------------------------------------ the pipe

  private beginDeliver(ctx: EndingContext): void {
    this.enter("deliver");
    this.deliverFrom = this.birdPos;
    this.pipePos = this.pagePick;
    this.pipeGrow = PIPE_CARRY_SCALE;
    setPartEnabled(this.ring, true);
    this.say(ctx, "The bird brings something out of the book.", false);
    ctx.playSound({ type: "bird_call" });
  }

  /** Dip to the page, pick the pipe out of it, carry it up into the ring, growing to full size. */
  private updateDeliver(ctx: EndingContext): void {
    const T = this.phaseT;
    if (T < DIP_SEC) {
      const k = smoothstep(0, DIP_SEC, T);
      const over = v3Add(this.pagePick, v3Scale(this.up, 4));
      this.birdPos = v3Add(v3Lerp(this.deliverFrom, over, k), v3Scale(this.up, Math.sin(Math.PI * k) * 6));
      this.birdDir = v3Sub(over, this.deliverFrom);
    } else {
      if (!this.pipeShown) {
        this.showPipe(true);
        ctx.playSound({ type: "chime", worldPos: this.pagePick, intensity: 0.8 });
      }
      const k = smoothstep(DIP_SEC, DELIVER_SEC, T);
      const a = 1 - k;
      const mid = v3Add(v3Lerp(this.pagePick, this.pipeHome, 0.5), v3Scale(this.up, 12));
      this.pipePos = v3Add(v3Add(v3Scale(this.pagePick, a * a), v3Scale(mid, 2 * a * k)), v3Scale(this.pipeHome, k * k));
      this.pipeGrow = lerp(PIPE_CARRY_SCALE, 1, k);
      // The bird holds the pipe from just above its middle (the shank).
      const s = this.pipeSize();
      this.birdPos = v3Add(this.pipePos, v3Scale(this.up, RIM_UP * s * 0.6 + 3.5));
      this.birdDir = v3Add(v3Sub(this.pipeHome, this.pagePick), v3Scale(this.toCam, 4));
    }
    this.pulseRing(smoothstep(0, DELIVER_SEC, T));
    if (T >= DELIVER_SEC) this.enterBlow(ctx);
  }

  private pulseRing(k: number): void {
    const rs = 18 * (1 + 0.05 * Math.sin(this.t * 3.1));
    setPartPose(this.ring, this.ringPos(), v3(rs, 1, rs), null, true);
    if (this.ringGlow) this.ringGlow.k = 0.4 + 0.6 * k;
  }

  /** The blow phase is the only time the breath sensor (and so the microphone) listens. */
  private enterBlow(ctx: EndingContext): void {
    this.pipePos = this.pipeHome;
    this.pipeGrow = 1;
    this.showPipe(true);
    this.enter("blow");
    this.held = false;
    this.heldT = 0;
    ctx.breath.reset();
    ctx.breath.setTarget(this.rimPos());
    // The mic opens when the reader picks the pipe up (updateBlow), not before.
    ctx.breath.setListening(false);
    ctx.breath.setHoldGate(false);
    this.say(ctx, "Pinch the pipe, hold it, and blow across its bowl.", false);
    this.maybeMicCue(ctx);
  }

  /** Mic missing or failed: one calm line pointing at the pinch fallback (once per blow). */
  private maybeMicCue(ctx: EndingContext): void {
    if (this.micCueShown) return;
    const st = ctx.breath.micState;
    if (st === "failed" || st === "missing") {
      this.micCueShown = true;
      this.say(ctx, "Mic unavailable — pinch the pipe and keep holding it.", true);
    }
  }

  private updateBlow(dt: number, ctx: EndingContext): void {
    this.pulseRing(1);
    this.maybeMicCue(ctx);
    if (!this.blowHintShown && !this.micCueShown && this.phaseT >= BLOW_HINT_SEC) {
      this.blowHintShown = true;
      this.say(ctx, "Pinch the pipe and blow — or just keep holding it.", true);
    }
    this.updateGrab(dt, ctx);
    const str = ctx.breath.strength;
    if (ctx.breath.blowing && str > 0.12) {
      this.emit += dt * (0.8 + str * 3.5);
      if (this.emit >= 1) {
        this.emit -= 1;
        this.spawnRing(ctx, str);
        ctx.playSound({ type: "blow", worldPos: this.rimPos(), intensity: str });
      }
    }
    if (ctx.breath.completed) this.beginSmoke(ctx);
  }

  /** True when `p` is within reach of the pipe: near its centre line, bowl to mouthpiece. */
  private nearPipe(p: vec3): boolean {
    const half = (PIPE_LEN_CM * this.pipeGrow) / 2;
    const d = v3Sub(p, this.pipePos);
    const a = Math.max(-half, Math.min(half, v3Dot(d, this.pipeAxis)));
    return v3Len(v3Sub(d, v3Scale(this.pipeAxis, a))) <= GRAB_RADIUS_CM;
  }

  /**
   * The pipe in the reader's hand: a pinch on it picks it up and it follows the pinch; let go
   * and it drifts back to the middle of the ring. The mic listens only while it is held; the
   * no-mic fallback (holding counts as blowing) applies when the mic is unavailable, or after
   * HOLD_FALLBACK_SEC of holding with a working one.
   */
  private updateGrab(dt: number, ctx: EndingContext): void {
    const i = ctx.input;
    if (!this.held && i.pinching && i.pinchPoint && this.nearPipe(i.pinchPoint)) {
      this.held = true;
      this.heldT = 0;
      this.grabOff = v3Sub(this.pipePos, i.pinchPoint);
      ctx.playSound({ type: "chime", worldPos: this.pipePos, intensity: 0.5 });
    } else if (this.held && (!i.pinching || !i.pinchPoint)) {
      this.held = false;
    }
    if (this.held && i.pinchPoint) {
      this.heldT += dt;
      this.pipePos = v3Lerp(this.pipePos, v3Add(i.pinchPoint, this.grabOff), 1 - Math.exp(-dt * 20));
    } else {
      this.heldT = 0;
      this.pipePos = v3Lerp(this.pipePos, this.pipeHome, 1 - Math.exp(-dt * 6));
    }
    this.turnPipe(dt, i);
    ctx.breath.setListening(this.held);
    const st = ctx.breath.micState;
    const micDown = st === "failed" || st === "missing";
    ctx.breath.setHoldGate(this.held && (micDown || this.heldT >= HOLD_FALLBACK_SEC));
  }

  /**
   * Held, the mouthpiece swings round to point at the reader's mouth (just below the eye) so it
   * can be blown, the bowl's rim kept up; let go, it turns back side-on like the painting.
   */
  private turnPipe(dt: number, i: EndingInputSnapshot): void {
    let want = this.side;
    if (this.held) {
      const mouth = v3Sub(i.cameraPos, v3Scale(i.cameraUp, MOUTH_BELOW_EYE_CM));
      // Aimed from the bit itself, so the mouthpiece points at the mouth rather than past it.
      const d = v3Sub(mouth, this.tipPos());
      if (v3Len(d) > 1e-3) want = v3Norm(d);
    }
    const axis = v3Lerp(this.pipeAxis, want, 1 - Math.exp(-dt * PIPE_TURN_RATE));
    if (v3Len(axis) < 1e-4) return;
    this.pipeAxis = v3Norm(axis);
    // Rim up: the ring's up with its share along the pipe taken out (the camera's up if they line up).
    let up = v3Sub(this.up, v3Scale(this.pipeAxis, v3Dot(this.up, this.pipeAxis)));
    if (v3Len(up) < 0.2) up = v3Sub(i.cameraUp, v3Scale(this.pipeAxis, v3Dot(i.cameraUp, this.pipeAxis)));
    if (v3Len(up) < 1e-4) return;
    this.pipeUp = v3Norm(up);
    this.pipeRot = quatLookAt(this.pipeAxis, this.pipeUp);
  }

  private beginSmoke(ctx: EndingContext): void {
    this.enter("smoke");
    this.held = false;
    ctx.breath.setListening(false);
    ctx.breath.setHoldGate(null);
    this.volley = 10;
    this.volleyT = 0;
    ctx.playSound({ type: "chord" });
    ctx.playSound({ type: "complete" });
    this.say(ctx, "The keepsakes hold together.", false);
  }

  private spawnRing(ctx: EndingContext, strength: number): void {
    if (this.rings.length >= MAX_RINGS) {
      const old = this.rings.shift();
      if (old) safeDestroy(old.obj);
    }
    const size = 2 + strength * 2;
    const mat = this.mat(ctx, ENDING_COLORS.smoke);
    // Straight up (world up: smoke rises however the book is held) and a little away from the
    // reader; the ring's face turned to its travel so it reads as a ring, not a streak.
    const away = flatten(ctx.input.cameraForward, v3(0, 0, -1));
    const vel = v3Add(v3Scale(WORLD_UP(), 6), v3Scale(away, 2));
    const dir = v3Norm(vel);
    const across = v3Cross(flatten(ctx.input.cameraRight, v3(1, 0, 0)), dir);
    const rot = quatLookAt(v3Len(across) > 1e-4 ? across : away, dir);
    const rim = this.rimPos();
    const obj = makePart(this.root, "Smoke", "ring", mat, null, v3(size, size, size), null);
    setPartPose(obj, rim, null, rot, true);
    this.rings.push({ obj, age: 0, life: 3.2, pos: rim, vel, size });
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.life) {
        safeDestroy(r.obj);
        this.rings.splice(i, 1);
        continue;
      }
      r.pos = v3Add(r.pos, v3Scale(r.vel, dt));
      const s = r.size * (1 + r.age * 0.5) * (1 - 0.5 * smoothstep(0.6, 1, r.age / r.life)) * this.fadeK;
      setPartPose(r.obj, r.pos, v3(s, s, s), null, true);
    }
  }

  private setWispEnabled(on: boolean): void {
    setPartEnabled(this.wispFil, on);
    for (const c of this.wispCurl) setPartEnabled(c, on);
    setPartEnabled(this.wispHalo, on);
  }

  /** A thread of smoke at the rim: height, curl and glow follow the live blow level. */
  private updateWisp(dt: number, ctx: EndingContext): void {
    const on = this.pipeShown && (this.phase === "blow" || this.phase === "smoke");
    this.setWispEnabled(on);
    if (!on) return;
    const target = this.phase === "blow" ? clamp01(ctx.breath.liveLevel) : 0.3;
    this.wispLevel += (target - this.wispLevel) * (1 - Math.exp(-dt * (target > this.wispLevel ? 18 : 4)));
    const L = this.wispLevel;
    const i = ctx.input;
    const up = WORLD_UP();
    const right = flatten(i.cameraRight, v3(1, 0, 0));
    const away = flatten(i.cameraForward, v3(0, 0, -1));
    const rim = this.rimPos();
    const shimmer = 0.5 + 0.5 * Math.sin(this.t * 5.3) * Math.sin(this.t * 2.1 + 1);
    const h = 1.6 + 8 * L;
    const sway = (0.4 + 1.6 * L) * Math.sin(this.t * (1.4 + 2.2 * L));
    const swayZ = (0.3 + 1.0 * L) * Math.cos(this.t * (1.1 + 1.7 * L));
    const lean = v3Add(v3Scale(right, sway * 0.5), v3Scale(away, swayZ * 0.5));
    setPartPose(this.wispFil, v3Add(v3Add(rim, v3Scale(up, h * 0.5)), lean), v3(0.22 + 0.25 * L, h, 0.22 + 0.25 * L), null, true);
    for (let k = 0; k < this.wispCurl.length; k++) {
      const f = (k + 1) / this.wispCurl.length;
      const a = this.t * (1.8 + 2.5 * L) + k * 2.1;
      const r = (0.3 + 1.2 * L) * f;
      const p = v3Add(
        v3Add(rim, v3Scale(up, h * (0.85 + 0.25 * f))),
        v3Add(v3Scale(right, Math.cos(a) * r + sway * f), v3Scale(away, Math.sin(a) * r + swayZ * f))
      );
      const sz = (0.45 + 1.1 * L) * (1.15 - 0.35 * f);
      setPartPose(this.wispCurl[k], p, v3(sz, sz, sz), null, true);
    }
    const hs = 2.2 + 2.6 * L + 0.2 * shimmer;
    setPartPose(this.wispHalo, v3Add(rim, v3Scale(up, 0.3)), v3(hs, 0.6 + 0.8 * L, hs), null, true);
    setGlowK(this.wispMat, ENDING_COLORS.smoke, 0.25 + 0.75 * L);
    setGlowK(this.haloMat, ENDING_COLORS.ember, 0.18 + 0.12 * shimmer + 0.7 * L);
  }

  // ------------------------------------------------------------------ the painting

  /** After the smoke: the say line, then everything but the book fades out. */
  private beginFade(ctx: EndingContext): void {
    if (this.phase === "fade" || this.phase === "choice") return;
    this.enter("fade");
    this.fadeK = 1;
    this.held = false;
    this.say(ctx, "Ceci n'est pas une pipe.", true);
  }

  /** Only the book is left: hide the whole scene and the bird, then offer Read again / Close. */
  private finish(ctx: EndingContext): void {
    this.enter("choice");
    this.fadeK = 0;
    for (const r of this.rings) safeDestroy(r.obj);
    this.rings = [];
    setPartEnabled(this.root, false);
    ctx.bird.show(false);
    ctx.breath.setListening(false);
    ctx.choice.show(ctx.input);
  }

  getPhase(): string {
    return this.phase;
  }

  /** Test hook: the pipe's world centre, its current length (cm), the rim, and whether it shows. */
  getPipeState(): { pos: vec3; lengthCm: number; rim: vec3; shown: boolean; ringCenter: vec3; side: vec3; up: vec3; axis: vec3; tip: vec3 } {
    return {
      pos: this.pipePos,
      lengthCm: PIPE_LEN_CM * this.pipeGrow,
      rim: this.rimPos(),
      shown: this.pipeShown,
      ringCenter: this.center,
      side: this.side,
      up: this.up,
      axis: this.pipeAxis,
      tip: this.tipPos(),
    };
  }

  /** Debug / tests: skip ahead one step (flight -> callback -> orbit -> deliver -> blow -> smoke -> fade -> choice). */
  triggerAction(): void {
    const ctx = this.ctxRef;
    if (!ctx || !this.running) return;
    if (this.phase === "flight") {
      this.t = FLIGHT_SEC;
      this.enter("callback");
    } else if (this.phase === "callback") {
      this.t = CALLBACK_END;
      this.enter("orbit");
    } else if (this.phase === "orbit") {
      this.beginDeliver(ctx);
    } else if (this.phase === "deliver") {
      this.enterBlow(ctx);
    } else if (this.phase === "blow") {
      this.beginSmoke(ctx);
    } else if (this.phase === "smoke") {
      this.volley = 0;
      this.beginFade(ctx);
    } else if (this.phase === "fade") {
      this.finish(ctx);
    }
  }

  dispose(): void {
    for (const r of this.rings) safeDestroy(r.obj);
    this.rings = [];
    for (const m of this.mats) if (m) forgetGlow(m);
    this.mats = [];
    this.glowers = [];
    this.keeps = [];
    this.threadSegs = [];
    this.threadGlow = null;
    this.ringGlow = null;
    this.nightGlow = null;
    this.skyGlow = null;
    safeDestroy(this.root);
    this.root = null;
    this.ring = null;
    this.washNight = null;
    this.washSky = null;
    this.pipe = null;
    this.pipeModel = null;
    this.pipeShown = false;
    this.wispFil = null;
    this.wispCurl = [];
    this.wispHalo = null;
    this.wispMat = null;
    this.haloMat = null;
    if (this.ctxRef) {
      try {
        this.ctxRef.breath.setListening(false);
        this.ctxRef.breath.setHoldGate(null);
      } catch (e) {
        // already disposed
      }
    }
    this.ctxRef = null;
    this.running = false;
  }
}
