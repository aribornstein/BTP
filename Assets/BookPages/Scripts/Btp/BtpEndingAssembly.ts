/**
 * BtpEndingAssembly — "The Returned Keepsakes (The Final Canvas)", after Magritte's
 * *The Key to Dreams* (1930) and *Personal Values* (1952).
 *
 * A bird lifts out of the book trailing a gilt thread; four keepsakes from the story rise along
 * it (gilded cage & egg, sky-mirror shard, hearth ember, street-lamp flame) and settle into a slow
 * constellation. Whichever keepsake passes in front swells to 1.5x, labelled with a calm wrong
 * name. The reader places a gilt feather in the centre ring (or taps / waits 18 s); the thread
 * pulls taut and the constellation freezes into a framed tableau under a Magritte-sky wash.
 * Then credits drift round it and the shared Replay / Close choice appears.
 * Phases: flight -> callback -> orbit -> wait -> tableau -> credits -> choice.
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
  v3Dist,
  v3Len,
  v3Lerp,
  v3Norm,
  v3Scale,
  v3Sub,
  v4,
} from "./BtpEndingShared";
import type { BtpEndingPlugin, EndingContext, PartShape } from "./BtpEndingShared";

type Phase = "flight" | "callback" | "orbit" | "wait" | "tableau" | "credits" | "choice";

const FLIGHT_SEC = 2.8;
const RISE_START = 2.8;
const RISE_GAP = 1.1;
const RISE_DUR = 1.5;
const CALLBACK_END = 7.6;
const ORBIT_SEC = 2.4;
const TABLEAU_SEC = 2.8;
const IDLE_LOCK_SEC = 18;
const TOUCH_RADIUS = 14;
const ORBIT_RADIUS = 14;
const ORBIT_PERIOD = 20;
const TAU = Math.PI * 2;
const THREAD_SEGS = 8;
const LABELS = ["The Dawn", "The Snow", "The Sky", "The Moon"];
const FRAME_HW = 22;
const FRAME_HH = 14;
/** Tableau slots in the frame plane (cm): balanced, mirrored composition. */
const TABLEAU: [number, number][] = [
  [-12, 2],
  [-4, -3],
  [4, 3],
  [12, -2],
];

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

export class BtpEndingAssembly implements BtpEndingPlugin {
  readonly id = "assembly" as const;
  readonly title = "The Returned Keepsakes";
  readonly subtitle = "Ceci n'est pas une Lens.";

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
  private feather: SceneObject | null = null;
  private featherGlow: Glower[] = [];
  private frame: SceneObject | null = null;
  private frameGlow: Glower[] = [];
  private washNight: SceneObject | null = null;
  private washSky: SceneObject | null = null;
  private nightGlow: Glower | null = null;
  private skyGlow: Glower | null = null;
  private ctxRef: EndingContext | null = null;
  private running = false;

  // basis + anchors
  private up: vec3 = v3(0, 1, 0);
  private side: vec3 = v3(1, 0, 0);
  private front: vec3 = v3(0, 0, 1);
  private toCam: vec3 = v3(0, 0, 1);
  private center: vec3 = v3(0, 0, 0);
  private anchor: vec3 = v3(0, 0, 0);
  private hover: vec3 = v3(0, 0, 0);
  private perchPos: vec3 = v3(0, 0, 0);
  private birdPos: vec3 = v3(0, 0, 0);
  private birdDir: vec3 = v3(0, 0, 1);
  private faceRot: quat | null = null;

  // dynamics
  private orbitAng = 0;
  private waitT = 0;
  private tabT = 0;
  private taut = 0;
  private featherPos: vec3 = v3(0, 0, 0);
  private dragging = false;
  private wasPinching = false;
  private autoFly = false;
  private autoT = 0;
  private autoFrom: vec3 = v3(0, 0, 0);
  private locked = false;

  // ------------------------------------------------------------------ build

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.running = true;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.orbitAng = 0;
    this.waitT = 0;
    this.tabT = 0;
    this.taut = 0;
    this.dragging = false;
    this.wasPinching = false;
    this.autoFly = false;
    this.autoT = 0;
    this.locked = false;

    const i = ctx.input;
    this.up = v3Norm(i.bookUp);
    this.anchor = v3Add(i.bookCenter, v3Scale(this.up, 0.5));
    this.center = v3Add(i.bookCenter, v3Scale(this.up, 30));
    const toCam = v3Sub(i.cameraPos, this.center);
    const flat = v3Sub(toCam, v3Scale(this.up, toCam.x * this.up.x + toCam.y * this.up.y + toCam.z * this.up.z));
    this.front = v3Len(flat) < 1e-3 ? v3Scale(v3Norm(i.bookForward), -1) : v3Norm(flat);
    this.side = v3Norm(v3Cross(this.up, this.front));
    this.toCam = v3Len(toCam) < 1e-3 ? this.front : v3Norm(toCam);
    this.faceRot = quatLookAt(this.toCam, this.up);
    this.hover = v3Add(v3Add(i.bookCenter, v3Scale(i.bookRight, 16)), v3Scale(this.up, 38));
    this.perchPos = v3Add(i.bookCenter, v3Scale(this.up, 47));
    this.birdPos = v3Add(i.bookCenter, v3Add(v3Scale(i.bookRight, -12), v3Scale(this.up, 4)));
    this.featherPos = this.birdPos;

    this.root = makeNode(ctx.root, "AssemblyEnding");
    this.buildWash(ctx);
    this.buildThread(ctx);
    this.buildKeepsakes(ctx);
    this.buildRingAndFeather(ctx);
    this.buildFrame(ctx);
    this.updateThread(0, ctx);

    ctx.say("A bird lifts a gilt thread out of the book.", false);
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

  private buildRingAndFeather(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const rm = this.mat(ctx, C.gilt);
    this.ringGlow = this.glow(rm, C.gilt, 0.35, 3.1, 0, 0.9);
    this.ring = makePart(this.root, "CenterRing", "ring", rm, this.center, v3(10, 1, 10));
    setPartEnabled(this.ring, false);
    this.feather = makeNode(this.root, "GiltFeather");
    this.part(this.feather, "Vane", "sphere", ctx, C.gilt, v3(0, 0, 0), v3(0.9, 0.15, 3.4), null, 0.2, 2.5, 0, this.featherGlow);
    this.part(this.feather, "Quill", "box", ctx, C.ivory, v3(0, 0, -0.2), v3(0.1, 0.1, 4.4), null, 0.1, 2, 0, this.featherGlow);
    setPartEnabled(this.feather, false);
  }

  private buildFrame(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    this.frame = makeNode(this.root, "GalleryFrame");
    setPartPose(this.frame, this.center, v3(0.7, 0.7, 0.7), this.faceRot, true);
    const f = this.frame;
    const hw = FRAME_HW;
    const hh = FRAME_HH;
    const st = this.frameGlow;
    // outer gilt moulding
    this.part(f, "Top", "box", ctx, C.gilt, v3(0, hh, 0), v3(hw * 2, 0.9, 0.5), null, 0.1, 1.2, 0, st);
    this.part(f, "Bottom", "box", ctx, C.gilt, v3(0, -hh, 0), v3(hw * 2, 0.9, 0.5), null, 0.1, 1.2, 1, st);
    this.part(f, "Left", "box", ctx, C.gilt, v3(-hw, 0, 0), v3(0.9, hh * 2, 0.5), null, 0.1, 1.2, 2, st);
    this.part(f, "Right", "box", ctx, C.gilt, v3(hw, 0, 0), v3(0.9, hh * 2, 0.5), null, 0.1, 1.2, 3, st);
    // inner ivory fillet
    this.part(f, "InTop", "box", ctx, C.ivory, v3(0, hh - 1.2, 0.1), v3(hw * 2 - 2.4, 0.3, 0.3), null, 0, 1, 0, st);
    this.part(f, "InBottom", "box", ctx, C.ivory, v3(0, -hh + 1.2, 0.1), v3(hw * 2 - 2.4, 0.3, 0.3), null, 0, 1, 0, st);
    this.part(f, "InLeft", "box", ctx, C.ivory, v3(-hw + 1.2, 0, 0.1), v3(0.3, hh * 2 - 2.4, 0.3), null, 0, 1, 0, st);
    this.part(f, "InRight", "box", ctx, C.ivory, v3(hw - 1.2, 0, 0.1), v3(0.3, hh * 2 - 2.4, 0.3), null, 0, 1, 0, st);
    // ornaments: corner bosses and a crest
    const corners: [number, number][] = [
      [-hw, hh],
      [hw, hh],
      [-hw, -hh],
      [hw, -hh],
    ];
    for (let c = 0; c < 4; c++) {
      this.part(f, "Boss" + c, "sphere", ctx, C.gilt, v3(corners[c][0], corners[c][1], 0), v3(2, 2, 1.2), null, 0.2, 2, c, st);
    }
    this.part(f, "Crest", "sphere", ctx, C.gilt, v3(0, hh + 1.4, 0), v3(2.6, 2.2, 1), null, 0.2, 1.8, 0, st);
    this.part(f, "CrestL", "sphere", ctx, C.ivory, v3(-4.5, hh + 0.9, 0), v3(1.2, 1.2, 0.8), null, 0, 1, 0, st);
    this.part(f, "CrestR", "sphere", ctx, C.ivory, v3(4.5, hh + 0.9, 0), v3(1.2, 1.2, 0.8), null, 0, 1, 0, st);
    for (const g of st) g.k = 0;
    setPartEnabled(this.frame, false);
  }

  // ------------------------------------------------------------------ helpers

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  private slot(idx: number): vec3 {
    const th = this.orbitAng + this.keeps[idx].phase0;
    return this.orbitPoint(th);
  }

  private orbitPoint(th: number): vec3 {
    const c = this.center;
    return v3Add(
      v3Add(v3Add(c, v3Scale(this.side, Math.cos(th) * ORBIT_RADIUS)), v3Scale(this.front, Math.sin(th) * ORBIT_RADIUS * 0.9)),
      v3Scale(this.up, -Math.sin(th) * 2)
    );
  }

  /** A point on the (possibly slack) gilt thread, s = 0 at the book, 1 at the bird. */
  private threadPoint(s: number, t: number): vec3 {
    const sag = 5 * (1 - this.taut);
    const wave = Math.sin(t * 2 + s * 5) * 0.7 * (1 - this.taut);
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
        setPartPose(this.threadSegs[s], mid, v3(0.16, len, 0.16), rot, true);
      }
      prev = next;
    }
  }

  private applyGlows(): void {
    for (const g of this.glowers) {
      if (!g.mat) continue;
      const pulse = g.amp > 0 ? 1 + g.amp * Math.sin(this.t * g.freq + g.ph) : 1;
      setGlowK(g.mat, g.base, Math.max(0, g.k * pulse));
    }
  }

  private frontness(th: number): number {
    return Math.sin(th);
  }

  // ------------------------------------------------------------------ update

  update(dt: number, ctx: EndingContext): void {
    if (!this.running) return;
    this.t += dt;
    this.phaseT += dt;
    const inp = ctx.input;
    const speed = this.phase === "tableau" || this.phase === "credits" || this.phase === "choice" ? 1 - smoothstep(0, 1.2, this.tabT) : 1;
    this.orbitAng += (dt * TAU * speed) / ORBIT_PERIOD;
    if (this.phase === "tableau" || this.phase === "credits" || this.phase === "choice") this.tabT += dt;
    this.taut = this.phase === "tableau" || this.phase === "credits" || this.phase === "choice" ? smoothstep(0, 1.4, this.tabT) : 0;

    this.updateBird(dt, ctx);
    this.updateThread(dt, ctx);
    this.updateKeepsakes(dt, ctx);

    if (this.phase === "flight") {
      if (this.t >= FLIGHT_SEC) this.enter("callback");
    } else if (this.phase === "callback") {
      if (this.t >= CALLBACK_END) this.enter("orbit");
    } else if (this.phase === "orbit") {
      this.showWash(Math.min(1, this.phaseT / 1.5), 0);
      if (this.phaseT >= ORBIT_SEC) this.beginWait(ctx);
    } else if (this.phase === "wait") {
      this.waitT += dt;
      this.showWash(1, 0);
      this.updateInvitation(dt, ctx, inp);
    } else if (this.phase === "tableau") {
      this.updateTableau(dt, ctx);
      if (this.phaseT >= TABLEAU_SEC) {
        this.enter("credits");
        ctx.credits.start("orbit", inp);
        ctx.say("Ceci n'est pas une Lens.", true);
      }
    } else if (this.phase === "credits") {
      this.updateTableau(dt, ctx);
      if (ctx.credits.isDone()) {
        this.enter("choice");
        ctx.choice.show(inp);
      }
    } else {
      this.updateTableau(dt, ctx);
    }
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
    const wob = Math.sin(this.t * 1.4) * 1.2;
    let pos = v3Add(this.hover, v3Scale(this.up, wob));
    let dir = v3Scale(i.bookRight, -1);
    if (this.taut > 0) {
      pos = v3Lerp(pos, this.perchPos, this.taut);
      dir = v3Lerp(dir, this.toCam, this.taut);
    }
    this.birdPos = pos;
    this.birdDir = dir;
    bird.setPose(pos, dir, dt, this.taut > 0.98 ? 1.2 : 2.6, 0);
  }

  private birdStart(book: vec3, right: vec3): vec3 {
    return v3Add(book, v3Add(v3Scale(right, -12), v3Scale(this.up, 4)));
  }

  private updateKeepsakes(dt: number, ctx: EndingContext): void {
    const tabbing = this.phase === "tableau" || this.phase === "credits" || this.phase === "choice";
    const tabK = tabbing ? smoothstep(0.3, 2.3, this.tabT) : 0;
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
      k.front = this.frontness(th);
      let pos = v3Lerp(k.page, slot, e);
      if (e < 1) {
        const pull = this.threadPoint(clamp01(e * 0.6), this.t);
        pos = v3Lerp(pos, pull, 0.45 * Math.sin(Math.PI * e));
        pos = v3Add(pos, v3Scale(this.up, Math.sin(Math.PI * e) * 4));
      }
      const swell = 1 + 0.5 * smoothstep(0.35, 1, k.front);
      let sc = lerp(0.15, 1, e) * (e >= 1 ? swell : lerp(1, swell, e));
      if (tabK > 0) {
        const tp = v3Add(v3Add(this.center, v3Scale(this.side, TABLEAU[n][0])), v3Scale(this.up, TABLEAU[n][1]));
        pos = v3Lerp(pos, tp, tabK);
        sc = lerp(sc, 1.15, tabK);
      }
      k.pos = pos;
      k.scale = sc;
      const yaw = qAxis(this.orbitAng * 3 + k.phase0 + (tabbing ? 0 : 0), 0, 1, 0);
      setPartPose(k.node, pos, v3(sc, sc, sc), yaw, true);
      // label
      const lt = smoothstep(0, 1, riseT - 1.4);
      if (lt > 0) {
        setPartEnabled(k.label, true);
        const lp = v3Add(pos, v3Add(v3Scale(this.up, 5.2 * sc + 1), v3Scale(this.toCam, 1)));
        setPartPose(k.label, lp, null, this.faceRot, true);
        if (k.text) {
          try {
            k.text.textFill.color = dim(ENDING_COLORS.ivory, lt * (0.55 + 0.45 * smoothstep(-0.2, 1, k.front)));
          } catch (e2) {
            // mocked text
          }
        }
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

  private beginWait(ctx: EndingContext): void {
    this.enter("wait");
    this.waitT = 0;
    setPartEnabled(this.ring, true);
    setPartEnabled(this.feather, true);
    this.featherPos = this.birdPos;
    ctx.say("A gilt feather drifts down. Place it in the ring.", false);
    ctx.playSound({ type: "bird_call" });
  }

  private featherHome(): vec3 {
    const bob = Math.sin(this.t * 1.7) * 0.8;
    return v3Add(v3Add(this.center, v3Add(v3Scale(this.side, 22), v3Scale(this.up, -7 + bob))), v3Scale(this.front, 4));
  }

  private updateInvitation(dt: number, ctx: EndingContext, inp: EndingContext["input"]): void {
    // ring pulse
    const rs = 10 * (1 + 0.07 * Math.sin(this.t * 3.1));
    setPartPose(this.ring, this.center, v3(rs, 1, rs), null, true);
    if (this.ringGlow) this.ringGlow.k = 0.5 + 0.5 * smoothstep(0, 1.2, this.waitT);

    const pp = inp.pinchPoint;
    if (!this.locked && !this.autoFly) {
      if (inp.pinching && pp) {
        if (inp.pinchJustStarted && this.waitT > 0.8) {
          if (v3Dist(pp, this.featherPos) < TOUCH_RADIUS) {
            this.dragging = true;
          } else if (v3Dist(pp, this.center) < TOUCH_RADIUS) {
            this.beginAuto();
          }
        }
        if (this.dragging) {
          this.featherPos = v3Lerp(this.featherPos, pp, 1 - Math.exp(-dt * 14));
          if (v3Dist(this.featherPos, this.center) < 6) this.lock(ctx);
        }
      } else if (this.wasPinching && this.dragging) {
        this.dragging = false;
        this.beginAuto(); // tap, or a drag dropped short: the feather flies in by itself
      }
    }
    this.wasPinching = inp.pinching;

    if (!this.locked) {
      if (this.autoFly) {
        this.autoT += dt;
        const k = smoothstep(0, 0.9, this.autoT);
        this.featherPos = v3Lerp(this.autoFrom, this.center, k);
        if (this.autoT >= 0.9) this.lock(ctx);
      } else if (!this.dragging) {
        if (this.waitT < 0.05) this.featherPos = this.birdPos;
        this.featherPos = v3Lerp(this.featherPos, this.featherHome(), 1 - Math.exp(-dt * 1.6));
      }
      if (!this.autoFly && this.waitT >= IDLE_LOCK_SEC) this.beginAuto();
    }
    this.poseFeather();
  }

  private poseFeather(): void {
    const roll = qAxis(Math.sin(this.t * 1.3) * 0.5, 0, 0, 1);
    const yaw = qAxis(0.8 + Math.sin(this.t * 0.9) * 0.3, 0, 1, 0);
    setPartPose(this.feather, this.featherPos, v3(1, 1, 1), qMul(yaw, roll), true);
  }

  private beginAuto(): void {
    if (this.autoFly || this.locked) return;
    this.autoFly = true;
    this.autoT = 0;
    this.autoFrom = this.featherPos;
    this.dragging = false;
  }

  private lock(ctx: EndingContext): void {
    if (this.locked) return;
    this.locked = true;
    this.autoFly = false;
    this.dragging = false;
    this.enter("tableau");
    this.tabT = 0;
    setPartEnabled(this.frame, true);
    ctx.playSound({ type: "chord" });
    ctx.playSound({ type: "bird_call" });
    ctx.say("The keepsakes hold together.", false);
  }

  private updateTableau(dt: number, ctx: EndingContext): void {
    const bloom = smoothstep(0.4, 2.4, this.tabT);
    const fs = lerp(0.7, 1, bloom);
    setPartPose(this.frame, this.center, v3(fs, fs, fs), this.faceRot, true);
    for (const g of this.frameGlow) g.k = bloom;
    // ring dissolves into the frame, feather is absorbed
    const gone = 1 - smoothstep(0, 1.0, this.tabT);
    if (this.ringGlow) this.ringGlow.k = gone;
    const rs = 10 * (1 + 0.5 * (1 - gone));
    setPartPose(this.ring, this.center, v3(rs, 1, rs), null, true);
    if (gone <= 0.001) {
      setPartEnabled(this.ring, false);
      setPartEnabled(this.feather, false);
    }
    // night ultramarine -> Magritte sky
    const sky = smoothstep(0.2, 2.6, this.tabT);
    this.showWash(1, sky);
    // thread glows a little brighter once taut
    if (this.threadGlow) this.threadGlow.k = 0.9 + 0.4 * this.taut;
  }

  getPhase(): string {
    return this.phase;
  }

  /** Debug / tests: skip ahead one step (flight -> callback -> orbit -> wait -> tableau). */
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
      this.beginWait(ctx);
    } else if (this.phase === "wait") {
      this.lock(ctx);
    }
  }

  dispose(): void {
    for (const m of this.mats) if (m) forgetGlow(m);
    this.mats = [];
    this.glowers = [];
    this.featherGlow = [];
    this.frameGlow = [];
    this.keeps = [];
    this.threadSegs = [];
    this.threadGlow = null;
    this.ringGlow = null;
    this.nightGlow = null;
    this.skyGlow = null;
    safeDestroy(this.root);
    this.root = null;
    this.ring = null;
    this.feather = null;
    this.frame = null;
    this.washNight = null;
    this.washSky = null;
    this.ctxRef = null;
    this.running = false;
  }
}
