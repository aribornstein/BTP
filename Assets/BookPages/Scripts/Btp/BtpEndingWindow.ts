/**
 * BtpEndingWindow — "La Condition humaine": the bird perches on a gilded easel-window that
 * stands up from the book. Its split shutters (gesso and bowler-ink, a vermilion latch and a
 * luminous gilt seam) part and a Magritte sky of cumulus clouds pours out into the room.
 * Phases: flight -> wait -> spill -> credits -> choice. Plain TS plugin; the director owns the
 * credits and choice rigs (this class only starts/shows them and reads their state).
 * Units are centimetres. Local frame of the window: +X across, +Y up the frame, +Z out of the
 * painting toward the reader.
 */

import {
  ENDING_COLORS,
  endingMat,
  makePart,
  makeNode,
  safeDestroy,
  setPartPose,
  setPartEnabled,
  smoothstep,
  clamp01,
  lerp,
  v3,
  v3Add,
  v3Cross,
  v3Dist,
  v3Len,
  v3Norm,
  v3Scale,
  v3Sub,
  quatLookAt,
  setGlowK,
} from "./BtpEndingShared";
import { forgetGlow } from "./BtpPrims";
import type { BtpEndingPlugin, EndingContext } from "./BtpEndingShared";

type Phase = "flight" | "wait" | "spill" | "credits" | "choice";

const FLIGHT_SEC = 3.2;
const SPILL_SEC = 6;
const AUTO_OPEN_SEC = 18;
const TILT = (70 * Math.PI) / 180;
const FRAME_H = 56; // outer height
const FRAME_W = 44; // outer width
const OPEN_W = 38;
const OPEN_H = 50;
const CLOUD_COUNT = 14;
const SHELL = 108; // clouds stay inside ~1.1 m of the frame
const MIN_CAMERA_DIST = 45;
const SWIPE_OPEN = 8; // cm of sideways travel that opens the latch
const SPREAD_OPEN = 9; // cm two hands must part by

interface Basis {
  p: vec3; // frame centre
  r: vec3;
  u: vec3;
  n: vec3;
}

interface Leg {
  obj: SceneObject | null;
  a: vec3;
  b: vec3;
  thick: number;
}

interface Cloud {
  root: SceneObject | null;
  mat: Material | null;
  base: vec4;
  tx: number;
  ty: number;
  tz: number;
  size: number;
  delay: number;
  ph: number;
  sp: number;
}

function dot(a: vec3, b: vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Rotation about an axis; plain identity where quat does not exist (headless tests). */
function qAxis(angle: number, ax: number, ay: number, az: number): quat {
  if (typeof quat !== "undefined" && typeof vec3 !== "undefined") {
    try {
      return quat.angleAxis(angle, new vec3(ax, ay, az));
    } catch (e) {
      // fall through
    }
  }
  return { x: 0, y: 0, z: 0, w: 1 } as unknown as quat;
}

function easeInOut(k: number): number {
  const t = clamp01(k);
  return t * t * (3 - 2 * t);
}

function seeded(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class BtpEndingWindow implements BtpEndingPlugin {
  readonly id = "window" as const;
  readonly title = "The Human Condition";
  readonly subtitle = "La Condition humaine";

  private phase: Phase = "flight";
  private t = 0;
  private phaseT = 0;
  private root: SceneObject | null = null;
  private frame: SceneObject | null = null;
  private legs: Leg[] = [];
  private shutterL: SceneObject | null = null;
  private shutterR: SceneObject | null = null;
  private latch: SceneObject | null = null;
  private latchRing: SceneObject | null = null;
  private seam: SceneObject | null = null;
  private sky: SceneObject | null = null;
  private clouds: Cloud[] = [];
  private mats: (Material | null)[] = [];
  private latchMat: Material | null = null;
  private seamMat: Material | null = null;
  private skyMats: (Material | null)[] = [];
  private dirH: vec3 = v3(0, 0, 1);
  private bookUp: vec3 = v3(0, 1, 0);
  private pivot: vec3 = v3(0, 0, 0);
  private fin: Basis | null = null;
  private riseK = 0;
  private opened = false;
  private tapped = 0;
  private tapPulse = 0;
  private waitT = 0;
  private grab = 0; // signed swipe accumulation along the latch (cm)
  private crack = 0; // 0..1 visual shutter give while the player pulls
  private spreadStart = -1;
  private spillCues = 0;
  private openAngle = 0;
  private ctxRef: EndingContext | null = null;

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.riseK = 0;
    this.opened = false;
    this.tapped = 0;
    this.tapPulse = 0;
    this.waitT = 0;
    this.grab = 0;
    this.crack = 0;
    this.spreadStart = -1;
    this.spillCues = 0;
    this.openAngle = 0;
    const inp = ctx.input;

    // Horizontal direction from the book to the reader.
    const d = v3Sub(inp.cameraPos, inp.bookCenter);
    const flat = v3Sub(d, v3Scale(inp.bookUp, dot(d, inp.bookUp)));
    this.dirH = v3Len(flat) < 1e-3 ? v3Norm(inp.bookForward) : v3Norm(flat);
    this.bookUp = v3Norm(inp.bookUp);
    this.pivot = v3Add(v3Add(inp.bookCenter, v3Scale(this.dirH, 8)), v3Scale(this.bookUp, 2));
    this.fin = this.basis(TILT);

    this.root = makeNode(ctx.root, "WindowEnding");
    this.buildFrame(ctx);
    this.buildLegs(ctx);
    this.buildClouds(ctx);
    this.applyFrame(0);
    setPartEnabled(this.frame, false);
    ctx.say("The bird leaves the book.", false);
    ctx.playSound({ type: "wing", worldPos: inp.bookCenter });
  }

  // ------------------------------------------------------------------------------------------
  // Geometry
  // ------------------------------------------------------------------------------------------

  /** Window basis at a tilt (0 = flat on the book, TILT = standing). */
  private basis(th: number): Basis {
    const s = Math.sin(th);
    const c = Math.cos(th);
    const u = v3Norm(v3Add(v3Scale(this.dirH, -c), v3Scale(this.bookUp, s)));
    const n = v3Norm(v3Add(v3Scale(this.dirH, s), v3Scale(this.bookUp, c)));
    const r = v3Cross(u, n);
    const p = v3Add(this.pivot, v3Scale(u, FRAME_H / 2));
    return { p: p, r: r, u: u, n: n };
  }

  private fw(b: Basis, x: number, y: number, z: number): vec3 {
    return v3Add(v3Add(v3Add(b.p, v3Scale(b.r, x)), v3Scale(b.u, y)), v3Scale(b.n, z));
  }

  private mat(ctx: EndingContext, c: vec4): Material | null {
    const m = endingMat(ctx.glowBase, c);
    this.mats.push(m);
    return m;
  }

  private buildFrame(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    const gilt = this.mat(ctx, C.gilt);
    const giltHi = this.mat(ctx, C.ivory);
    const gesso = this.mat(ctx, C.gesso);
    const ink = this.mat(ctx, C.bowler);
    const cloud = this.mat(ctx, C.cloud);
    this.latchMat = this.mat(ctx, C.vermilion);
    this.seamMat = this.mat(ctx, C.gilt);
    const f = (this.frame = makeNode(this.root, "Frame"));
    const hw = FRAME_W / 2;
    const hh = FRAME_H / 2;
    const rail = (FRAME_W - OPEN_W) / 2; // 3
    // gilt rails (outer) + lighter inner lip
    makePart(f, "RailTop", "box", gilt, v3(0, hh - rail / 2, 0), v3(FRAME_W, rail, 3.2));
    makePart(f, "RailBottom", "box", gilt, v3(0, -hh + rail / 2, 0), v3(FRAME_W, rail, 3.2));
    makePart(f, "RailLeft", "box", gilt, v3(-hw + rail / 2, 0, 0), v3(rail, FRAME_H, 3.2));
    makePart(f, "RailRight", "box", gilt, v3(hw - rail / 2, 0, 0), v3(rail, FRAME_H, 3.2));
    makePart(f, "LipTop", "box", giltHi, v3(0, OPEN_H / 2 + 0.3, 1.3), v3(OPEN_W + 0.8, 0.6, 0.8));
    makePart(f, "LipBottom", "box", giltHi, v3(0, -OPEN_H / 2 - 0.3, 1.3), v3(OPEN_W + 0.8, 0.6, 0.8));
    makePart(f, "LipLeft", "box", giltHi, v3(-OPEN_W / 2 - 0.3, 0, 1.3), v3(0.6, OPEN_H, 0.8));
    makePart(f, "LipRight", "box", giltHi, v3(OPEN_W / 2 + 0.3, 0, 1.3), v3(0.6, OPEN_H, 0.8));
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        makePart(f, "Corner", "sphere", gilt, v3(sx * (hw - 1.4), sy * (hh - 1.4), 1.8), v3(3.4, 3.4, 2.4));
      }
    }

    // Sky backdrop behind the shutters (hidden until the spill).
    this.sky = makeNode(f, "Sky");
    const skyMid = this.mat(ctx, C.sky);
    const skyLow = this.mat(ctx, C.cloud);
    const skyTop = this.mat(ctx, C.night);
    this.skyMats = [skyMid, skyLow, skyTop];
    // unitQuad lies in local XZ facing +Y: stand it up (+pi/2 about X -> faces +Z, the reader)
    // and scale (width, 1, height) so it fills the opening.
    const upright = qAxis(Math.PI / 2, 1, 0, 0);
    makePart(this.sky, "SkyMid", "quad", skyMid, v3(0, 0, -0.8), v3(OPEN_W, 1, OPEN_H), upright);
    makePart(this.sky, "SkyHorizon", "quad", skyLow, v3(0, -OPEN_H * 0.33, -0.6), v3(OPEN_W, 1, OPEN_H * 0.3), upright);
    makePart(this.sky, "SkyZenith", "quad", skyTop, v3(0, OPEN_H * 0.38, -0.6), v3(OPEN_W, 1, OPEN_H * 0.24), upright);
    makePart(this.sky, "PaintedCloud", "sphere", cloud, v3(-8, -4, -0.4), v3(12, 5, 1));
    makePart(this.sky, "PaintedCloud", "sphere", cloud, v3(9, 8, -0.4), v3(9, 4, 1));
    setPartEnabled(this.sky, false);

    // Split shutters, each hinged on its outer edge.
    const half = OPEN_W / 2;
    for (const side of [-1, 1]) {
      const piv = makeNode(f, side < 0 ? "ShutterL" : "ShutterR");
      setPartPose(piv, v3(side * half, 0, 0.6), null, null);
      // panel extends from the hinge toward the centre seam
      const cx = -side * (half / 2);
      makePart(piv, "Gesso", "box", gesso, v3(cx, 0, 0), v3(half - 0.2, OPEN_H, 1.2));
      makePart(piv, "InkInset", "box", ink, v3(cx, 0, 0.7), v3(half - 3.2, OPEN_H - 3.4, 0.3));
      // the painted view: layered sky and clouds on the ink inset (La Condition humaine)
      makePart(piv, "PaintSky", "box", this.mat(ctx, C.sky), v3(cx, 3, 0.95), v3(half - 5, OPEN_H - 12, 0.2));
      makePart(piv, "PaintCloudA", "sphere", cloud, v3(cx - side * 1, -9, 1.15), v3(11, 4.4, 0.8));
      makePart(piv, "PaintCloudB", "sphere", gesso, v3(cx + side * 2, 7, 1.15), v3(8, 3.4, 0.8));
      makePart(piv, "PaintCloudC", "sphere", cloud, v3(cx - side * 2, 16, 1.15), v3(6, 2.4, 0.8));
      if (side < 0) this.shutterL = piv;
      else this.shutterR = piv;
    }

    // Seam, latch and latch halo.
    this.seam = makePart(f, "Seam", "box", this.seamMat, v3(0, 0, 1.4), v3(0.35, OPEN_H - 1, 0.4));
    this.latch = makePart(f, "Latch", "sphere", this.latchMat, v3(0, 0, 2.2), v3(3, 3, 2.4));
    this.latchRing = makePart(f, "LatchRing", "ring", gilt, v3(0, 0, 2.0), v3(5.4, 5.4, 5.4));
  }

  private strut(ctx: EndingContext, name: string, a: vec3, b: vec3, thick: number, mat: Material | null): void {
    const obj = makePart(this.root, name, "box", mat, null, v3(thick, thick, 1));
    this.legs.push({ obj: obj, a: a, b: b, thick: thick });
  }

  private buildLegs(ctx: EndingContext): void {
    const fin = this.fin!;
    const gilt = this.mat(ctx, ENDING_COLORS.gilt);
    const foot = (dx: number, dh: number): vec3 =>
      v3Add(v3Add(v3Add(this.pivot, v3Scale(fin.r, dx)), v3Scale(this.dirH, dh)), v3Scale(this.bookUp, -1));
    // two front legs reach toward the reader, one prop leg braces the back
    this.strut(ctx, "LegL", this.fw(fin, -15, -14, -2), foot(-17, 18), 2.2, gilt);
    this.strut(ctx, "LegR", this.fw(fin, 15, -14, -2), foot(17, 18), 2.2, gilt);
    this.strut(ctx, "Prop", this.fw(fin, 0, 6, -2), foot(0, -26), 1.8, gilt);
    this.strut(ctx, "Foot", foot(-19, 18), foot(19, 18), 1.6, gilt);
    this.updateLegs(0);
  }

  private updateLegs(k: number): void {
    const kk = clamp01(k);
    for (const leg of this.legs) {
      const dir = v3Sub(leg.b, leg.a);
      const len = Math.max(0.01, v3Len(dir)) * Math.max(0.02, kk);
      const mid = v3Add(leg.a, v3Scale(v3Norm(dir), len / 2));
      const up = Math.abs(dir.y) > 0.98 * v3Len(dir) ? v3(0, 0, 1) : v3(0, 1, 0);
      setPartPose(leg.obj, mid, v3(leg.thick, leg.thick, len), quatLookAt(dir, up), true);
      setPartEnabled(leg.obj, kk > 0.03);
    }
  }

  private buildClouds(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const layer = i % 3;
      let x = (seeded(i + 1) - 0.5) * 112;
      let y = -6 + seeded(i + 31) * 50;
      let z = [26, 60, 94][layer] + (seeded(i + 61) - 0.5) * 12;
      const len = Math.sqrt(x * x + y * y + z * z);
      if (len > SHELL) {
        const k = SHELL / len;
        x *= k;
        y *= k;
        z *= k;
      }
      const base = i % 2 === 0 ? C.cloud : C.gesso;
      const m = this.mat(ctx, base);
      const node = makeNode(this.root, "Cloud" + i);
      const size = 0.75 + seeded(i + 91) * 0.6 + (2 - layer) * 0.12;
      // soft multi-puff cumulus: heart, flanks, crown and a flat base
      const puffs = 5 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const a = (p / puffs) * Math.PI * 2 + seeded(i * 7 + p) * 0.8;
        const rad = p === 0 ? 0 : 4.5 + seeded(i * 13 + p) * 4;
        const sc = p === 0 ? 10 : 5 + seeded(i * 17 + p) * 4;
        makePart(node, "Puff", "sphere", m, v3(Math.cos(a) * rad, Math.abs(Math.sin(a)) * 2.4 + (p === 1 ? 3 : 0), Math.sin(a) * rad * 0.6), v3(sc, sc * 0.78, sc * 0.9));
      }
      makePart(node, "Base", "sphere", m, v3(0, -2.2, 0), v3(15, 3.2, 8));
      setPartEnabled(node, false);
      this.clouds.push({
        root: node,
        mat: m,
        base: base,
        tx: x,
        ty: y,
        tz: z,
        size: size,
        delay: i * 0.28,
        ph: seeded(i + 5) * 6.28,
        sp: 0.15 + seeded(i + 9) * 0.2,
      });
    }
  }

  // ------------------------------------------------------------------------------------------
  // Per-frame
  // ------------------------------------------------------------------------------------------

  private applyFrame(riseK: number): void {
    const th = lerp(0.12, TILT, easeInOut(riseK));
    const b = riseK >= 1 && this.fin ? this.fin : this.basis(th);
    const s = lerp(0.35, 1, easeInOut(riseK));
    setPartPose(this.frame, b.p, v3(s, s, s), quatLookAt(b.n, b.u), true);
    setPartEnabled(this.frame, riseK > 0.02);
    this.updateLegs(smoothstep(0.35, 1, riseK));
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  private perchPos(): vec3 {
    return this.fw(this.fin!, 0, FRAME_H / 2 + 2.6, 1.2);
  }

  private latchWorld(): vec3 {
    return this.fw(this.fin!, 0, 0, 2.2);
  }

  private flightArc(ctx: EndingContext, k: number, dt: number): void {
    const i = ctx.input;
    const flatDist = v3Len(v3Sub(i.cameraPos, i.bookCenter));
    const reach = Math.max(18, Math.min(55, flatDist * 0.45));
    const start = v3Add(i.bookCenter, v3Scale(this.bookUp, 6));
    const p1 = v3Add(v3Add(start, v3Scale(this.bookUp, 42)), v3Add(v3Scale(this.dirH, reach * 0.4), v3Scale(this.fin!.r, -34)));
    const p2 = v3Add(v3Add(i.bookCenter, v3Scale(this.dirH, reach)), v3Add(v3Scale(this.bookUp, 52), v3Scale(this.fin!.r, 30)));
    const end = this.perchPos();
    ctx.bird.flyArc(k, start, p1, p2, end, dt, 4.2);
  }

  private glide(a: number): vec3 {
    const fin = this.fin!;
    return this.fw(fin, Math.sin(a) * 44, 8 + Math.cos(a * 1.3) * 16, 48 + Math.sin(a * 0.7) * 34);
  }

  update(dt: number, ctx: EndingContext): void {
    this.t += dt;
    this.phaseT += dt;
    const i = ctx.input;
    const fin = this.fin;
    if (!fin) return;

    if (this.phase === "flight") {
      const k = clamp01(this.t / FLIGHT_SEC);
      this.riseK = smoothstep(0.08, 0.85, k);
      this.applyFrame(this.riseK);
      this.flightArc(ctx, easeInOut(k), dt);
      if (k >= 1) {
        this.riseK = 1;
        this.applyFrame(1);
        this.enter("wait");
        this.waitT = 0;
        ctx.playSound({ type: "chime", worldPos: this.perchPos() });
        ctx.say("The painting waits to be opened.", false);
      }
    } else if (this.phase === "wait") {
      this.waitT += dt;
      this.updateWait(dt, ctx);
    } else if (this.phase === "spill") {
      this.updateSpill(dt, ctx);
    } else {
      this.updateGlide(dt, ctx, 1);
      if (this.phase === "credits" && ctx.credits.isDone()) {
        this.enter("choice");
        ctx.choice.show(i);
      }
    }
    if (this.phase !== "flight") this.updateClouds(ctx);
    if (this.phase === "wait" || this.phase === "flight") this.updateLatchVisual(dt);
  }

  private updateWait(dt: number, ctx: EndingContext): void {
    const fin = this.fin!;
    // two taps: the bird dips onto the latch each time
    const taps = [0.9, 1.7];
    if (this.tapped < taps.length && this.waitT >= taps[this.tapped]) {
      this.tapped++;
      this.tapPulse = 1;
      ctx.playSound({ type: "latch", worldPos: this.latchWorld() });
    }
    this.tapPulse = Math.max(0, this.tapPulse - dt * 5);
    const dip = Math.sin(this.tapPulse * Math.PI) * 1.4;
    const p = v3Add(this.perchPos(), v3Scale(fin.u, -dip));
    ctx.bird.perch(p, v3Add(v3Scale(fin.n, 0.6), v3Scale(fin.u, -0.45)), this.t);

    this.readGesture(ctx);
    if (this.waitT >= AUTO_OPEN_SEC) this.open(ctx);
  }

  private readGesture(ctx: EndingContext): void {
    const i = ctx.input;
    const fin = this.fin!;
    // Two hands: both hover points on either half, pulled apart.
    if (i.pinching && i.hoverPoints && i.hoverPoints.length >= 2) {
      const a = i.hoverPoints[0];
      const b = i.hoverPoints[1];
      const sep = Math.abs(dot(v3Sub(a, b), fin.r));
      const near = v3Dist(a, this.fw(fin, 0, 0, 0)) < 40 && v3Dist(b, this.fw(fin, 0, 0, 0)) < 40;
      if (near) {
        if (this.spreadStart < 0) this.spreadStart = sep;
        const grow = sep - this.spreadStart;
        this.crack = Math.max(this.crack, clamp01(grow / SPREAD_OPEN));
        if (grow >= SPREAD_OPEN) {
          this.open(ctx);
          return;
        }
      }
    } else {
      this.spreadStart = -1;
    }
    // One hand: pinch near the latch and swipe sideways.
    if (i.pinching && i.pinchPoint && v3Dist(i.pinchPoint, this.latchWorld()) < 16) {
      this.grab += dot(i.pinchDelta, fin.r);
      this.crack = Math.max(this.crack, clamp01(Math.abs(this.grab) / SWIPE_OPEN));
      if (Math.abs(this.grab) >= SWIPE_OPEN) this.open(ctx);
    } else if (!i.pinching) {
      this.grab *= 0.9;
    }
  }

  private updateLatchVisual(dt: number): void {
    if (!this.latch) return;
    if (this.phase === "wait") {
      this.crack *= Math.exp(-dt * (this.grab !== 0 ? 0.5 : 1.5));
    }
    const lx = clamp01(Math.abs(this.grab) / SWIPE_OPEN) * Math.sign(this.grab) * 7;
    setPartPose(this.latch, v3(lx, 0, 2.2), null, null);
    setPartPose(this.latchRing, v3(lx, 0, 2.0), null, null);
    const pulse = 0.65 + 0.35 * Math.sin(this.t * 3.1);
    const k = 0.8 + 0.5 * this.tapPulse + 0.15 * pulse;
    setGlowK(this.latchMat, ENDING_COLORS.vermilion, k);
    setGlowK(this.seamMat, ENDING_COLORS.gilt, this.phase === "wait" ? 0.45 + 0.5 * pulse + this.crack * 0.4 : 0.35);
    // shutters give a little as the player pulls
    const a = this.crack * 0.14;
    setPartPose(this.shutterL, null, null, qAxis(-a, 0, 1, 0));
    setPartPose(this.shutterR, null, null, qAxis(a, 0, 1, 0));
  }

  private open(ctx: EndingContext): void {
    if (this.opened || this.phase !== "wait") return;
    this.opened = true;
    this.enter("spill");
    this.spillCues = 0;
    setPartEnabled(this.sky, true);
    // clouds must not come nearer than 45 cm to the reader
    const fin = this.fin!;
    for (const c of this.clouds) {
      for (let g = 0; g < 8; g++) {
        if (v3Dist(this.fw(fin, c.tx, c.ty, c.tz), ctx.input.cameraPos) >= MIN_CAMERA_DIST || c.tz <= 8) break;
        c.tz = Math.max(8, c.tz - 10);
      }
    }
    ctx.playSound({ type: "whoosh", worldPos: this.latchWorld() });
    ctx.say("The sky spills out.", false);
  }

  private updateSpill(dt: number, ctx: EndingContext): void {
    const fin = this.fin!;
    const s = this.phaseT;
    const k = easeInOut(s / 2.4);
    this.openAngle = k * 1.75;
    setPartPose(this.shutterL, null, null, qAxis(-this.openAngle, 0, 1, 0));
    setPartPose(this.shutterR, null, null, qAxis(this.openAngle, 0, 1, 0));
    // sky fades up behind the parting shutters
    const sk = smoothstep(0, 1.6, s);
    setGlowK(this.skyMats[0], ENDING_COLORS.sky, 0.25 + 0.75 * sk);
    setGlowK(this.skyMats[1], ENDING_COLORS.cloud, 0.2 + 0.8 * sk);
    setGlowK(this.skyMats[2], ENDING_COLORS.night, 0.25 + 0.75 * sk);
    setGlowK(this.seamMat, ENDING_COLORS.gilt, 1.1 * (1 - smoothstep(0, 1.2, s)));
    setGlowK(this.latchMat, ENDING_COLORS.vermilion, 1 - 0.7 * smoothstep(0, 1, s));
    if (this.spillCues < 1 && s > 0.5) {
      this.spillCues = 1;
      ctx.playSound({ type: "chord", worldPos: this.fw(fin, 0, 0, 20) });
    }
    if (this.spillCues < 2 && s > 1.1) {
      this.spillCues = 2;
      ctx.playSound({ type: "bird_call", worldPos: this.fw(fin, 0, 10, 30) });
    }
    if (this.spillCues < 3 && s > 2.6) {
      this.spillCues = 3;
      ctx.playSound({ type: "whoosh", worldPos: this.fw(fin, 0, 0, 60), intensity: 0.6 });
    }
    if (this.spillCues < 4 && s > 4) {
      this.spillCues = 4;
      ctx.playSound({ type: "bird_call", worldPos: this.fw(fin, 20, 10, 60) });
    }
    this.updateGlide(dt, ctx, smoothstep(0, 1.6, s));
    if (s >= SPILL_SEC) {
      this.enter("credits");
      ctx.credits.start("clouds", ctx.input);
      ctx.say("Behind the painting: credits.", false);
    }
  }

  /** The bird flies off its perch and glides happily between the clouds. */
  private updateGlide(dt: number, ctx: EndingContext, blend: number): void {
    const a = this.t * 0.55;
    const g = this.glide(a);
    const g2 = this.glide(a + 0.06);
    const dir = v3Sub(g2, g);
    const perch = this.perchPos();
    const p = v3Add(v3Scale(perch, 1 - blend), v3Scale(g, blend));
    const d = blend < 0.99 ? v3Add(v3Scale(this.fin!.n, 1 - blend), v3Scale(dir, blend)) : dir;
    ctx.bird.setPose(p, v3Len(d) < 1e-4 ? this.fin!.n : d, dt, 2.4, 0.25 * Math.sin(a));
  }

  private updateClouds(ctx: EndingContext): void {
    if (this.phase === "wait") return;
    const fin = this.fin!;
    const base = this.phase === "spill" ? this.phaseT : SPILL_SEC + this.phaseT;
    for (let ci = 0; ci < this.clouds.length; ci++) {
      const c = this.clouds[ci];
      const k = clamp01((base - 0.3 - c.delay) / 3.2);
      if (k <= 0) continue;
      const e = easeInOut(k);
      setPartEnabled(c.root, true);
      const dx = Math.sin(this.t * c.sp + c.ph) * 5;
      const dy = Math.sin(this.t * c.sp * 1.3 + c.ph * 2) * 2.2;
      const dz = Math.cos(this.t * c.sp * 0.8 + c.ph) * 4;
      const out = Math.pow(e, 0.8);
      const p = this.fw(fin, c.tx * out + dx * e, c.ty * out + dy * e, 2 + (c.tz + dz) * out);
      const sc = c.size * (0.15 + 0.85 * e);
      setPartPose(c.root, p, v3(sc, sc, sc), null, true);
      setGlowK(c.mat, c.base, 0.15 + 0.85 * smoothstep(0, 0.6, k));
    }
  }

  getPhase(): string {
    return this.phase;
  }

  /** Debug / tests: skip ahead one step (flight -> wait -> spill). */
  triggerAction(): void {
    const ctx = this.ctxRef;
    if (!ctx || !this.fin) return;
    if (this.phase === "flight") {
      this.t = FLIGHT_SEC;
      this.riseK = 1;
      this.applyFrame(1);
      this.enter("wait");
      this.waitT = 0;
    } else if (this.phase === "wait") {
      this.open(ctx);
    }
  }

  dispose(): void {
    for (const c of this.clouds) safeDestroy(c.root);
    this.clouds = [];
    for (const l of this.legs) safeDestroy(l.obj);
    this.legs = [];
    safeDestroy(this.latch);
    safeDestroy(this.latchRing);
    safeDestroy(this.seam);
    safeDestroy(this.sky);
    safeDestroy(this.shutterL);
    safeDestroy(this.shutterR);
    safeDestroy(this.frame);
    safeDestroy(this.root);
    this.root = null;
    this.frame = null;
    this.latch = null;
    this.latchRing = null;
    this.seam = null;
    this.sky = null;
    this.shutterL = null;
    this.shutterR = null;
    this.latchMat = null;
    this.seamMat = null;
    this.skyMats = [];
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.fin = null;
    this.ctxRef = null;
  }
}
