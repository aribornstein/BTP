/**
 * BtpEndingGolconda — "The Rain of Golconda": the sky-bird leaves the book, sixteen sculpted
 * bowler hats descend and hang in three depth layers (Golconda, 1953), and one hero hat floats
 * at chest height with a green apple above its brim (The Son of Man, 1964). The reader tips
 * the hat (pinch the brim / hold an open hand beneath it / auto-tip) and the bird bursts out.
 * Phases: flight -> hush -> wait -> release -> credits -> choice.
 *
 * Hats are built from a rounded dome crown, a luminous sky-blue hatband and a gilt-rimmed brim,
 * so the silhouette reads on additive optics even though the bowler "ink" renders translucent.
 * Materials are shared by every hat (4 materials in total). Runs headless: all scene helpers
 * are null-safe. Units are centimetres.
 */

import { forgetGlow } from "./BtpPrims";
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
  v3Sub,
  v3Scale,
  v3Dist,
  v3Lerp,
  v3Norm,
  quatLookAt,
} from "./BtpEndingShared";
import type { BtpEndingPlugin, EndingContext } from "./BtpEndingShared";

type Phase = "flight" | "hush" | "wait" | "release" | "credits" | "choice";

const FLIGHT_SEC = 3.0;
const HUSH_SEC = 4.5; // 3.0 -> 7.5 s overall
const RELEASE_SEC = 4.0;
const IDLE_TIP_SEC = 15;
const HOLD_SEC = 1.2;
const HOLD_BELOW_CM = 14;
const HERO_FRONT_CM = 42;
const HERO_DROP_CM = 28; // chest height below the eyes
const HERO_SCALE = 1.15;
const HERO_GLIDE_SEC = 2.4;
const HAT_COUNT = 16;
const LAYER_DIST = [130, 170, 210];
const LAYER_COUNT = [5, 5, 6];
const HAT_DESCENT_SEC = 1.6;
const HAT_STAGGER_SEC = 0.18;
const CREDITS_DIST = 150;

interface Hat {
  node: SceneObject | null;
  brim: SceneObject | null;
  pos: vec3;
  scale: number;
  layer: number;
  phase: number;
  yaw: number;
  tapped: boolean;
  delay: number;
}

interface HatParts {
  node: SceneObject | null;
  brim: SceneObject | null;
}

/** Rotation about the world up axis (identity where quat does not exist). */
function yawQuat(yaw: number): quat {
  return quatLookAt(v3(Math.sin(yaw), 0, Math.cos(yaw)), v3(0, 1, 0));
}

function axisQuat(angle: number, ax: number, ay: number, az: number): quat {
  if (typeof quat !== "undefined" && typeof vec3 !== "undefined") {
    try {
      return quat.angleAxis(angle, new vec3(ax, ay, az));
    } catch (e) {
      // fall through
    }
  }
  return { x: 0, y: 0, z: 0, w: 1 } as unknown as quat;
}

function flat(v: vec3, fallback: vec3): vec3 {
  const l = Math.sqrt(v.x * v.x + v.z * v.z);
  return l < 1e-4 ? fallback : v3(v.x / l, 0, v.z / l);
}

export class BtpEndingGolconda implements BtpEndingPlugin {
  readonly id = "golconda" as const;
  readonly title = "Golconda";
  readonly subtitle = "A quiet rain of small gentlemen";

  private phase: Phase = "flight";
  private t = 0;
  private phaseT = 0;
  private root: SceneObject | null = null;
  private hats: Hat[] = [];
  private mats: (Material | null)[] = [];
  private ctxRef: EndingContext | null = null;

  // frame of reference captured at start (world fixed)
  private origin: vec3 = v3(0, 0, 0);
  private fwd: vec3 = v3(0, 0, 1);
  private right: vec3 = v3(1, 0, 0);
  private up: vec3 = v3(0, 1, 0);

  // hero
  private heroRoot: SceneObject | null = null;
  private heroTilt: SceneObject | null = null;
  private heroBrim: SceneObject | null = null;
  private heroApple: SceneObject | null = null;
  private heroPos: vec3 = v3(0, 0, 0);
  private heroFrom: vec3 = v3(0, 0, 0);
  private heroYaw = 0;
  private heroT = 0;
  private heroBuilt = false;
  private applePos: vec3 = v3(0, 0, 0);
  private tilt = 0;
  private holdT = 0;
  private idleT = 0;
  private nextCall = 1.2;
  private hushT = 0;
  private hushEnd = false;
  private lastWing = 0;
  private birdU = 0;
  private birdPos: vec3 = v3(0, 0, 0);
  private birdDir: vec3 = v3(0, 0, 1);
  private circleEnd: vec3 = v3(0, 0, 0);
  private chimed = false;
  private choiceT = 0;
  private fallT = 0;
  private bowlerMat: Material | null = null;

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.hushT = 0;
    this.hushEnd = false;
    this.heroBuilt = false;
    this.heroT = 0;
    this.tilt = 0;
    this.holdT = 0;
    this.idleT = 0;
    this.nextCall = 1.2;
    this.lastWing = 0;
    this.birdU = 0;
    this.chimed = false;
    this.choiceT = 0;
    this.fallT = 0;
    this.captureFrame(ctx);

    this.root = makeNode(ctx.root, "GolcondaEnding");
    const C = ENDING_COLORS;
    const ink = endingMat(ctx.glowBase, C.bowler);
    const sky = endingMat(ctx.glowBase, C.sky);
    const gilt = endingMat(ctx.glowBase, C.gilt);
    const apple = endingMat(ctx.glowBase, C.apple);
    this.bowlerMat = ink;
    this.mats.push(ink, sky, gilt, apple);

    this.buildHats();
    ctx.bird.show(true);
    this.birdPos = v3Add(ctx.input.bookCenter, v3Scale(ctx.input.bookUp, 6));
    ctx.say("The bird leaves the book, upward.", false);
    ctx.playSound({ type: "wing", worldPos: this.birdPos });
  }

  private captureFrame(ctx: EndingContext): void {
    const i = ctx.input;
    this.origin = i.cameraPos;
    this.fwd = flat(i.cameraForward, flat(v3Sub(i.bookCenter, i.cameraPos), v3(0, 0, 1)));
    const r = flat(i.cameraRight, v3(this.fwd.z, 0, -this.fwd.x));
    this.right = r;
    this.up = v3(0, 1, 0);
  }

  // -------------------------------------------------------------------------------------------
  // Hats
  // -------------------------------------------------------------------------------------------

  /** One bowler: dome crown + crown wall + sky hatband + ink brim + gilt rims. Centered on brim. */
  private buildHat(parent: SceneObject | null, name: string): HatParts {
    const ink = this.mats[0];
    const sky = this.mats[1];
    const gilt = this.mats[2];
    const node = makeNode(parent, name);
    makePart(node, "Dome", "sphere", ink, v3(0, 3.5, 0), v3(8.8, 8.0, 8.8));
    makePart(node, "Wall", "cylinder", ink, v3(0, 1.7, 0), v3(8.8, 3.4, 8.8));
    makePart(node, "Band", "cylinder", sky, v3(0, 1.1, 0), v3(9.0, 1.1, 9.0));
    makePart(node, "Sheen", "sphere", sky, v3(-1.6, 6.2, 1.2), v3(2.2, 1.0, 2.2));
    const brim = makeNode(node, "Brim");
    makePart(brim, "BrimDisc", "cylinder", ink, v3(0, 0, 0), v3(14.2, 0.5, 14.2));
    makePart(brim, "RimTop", "ring", gilt, v3(0, 0.3, 0), v3(14.8, 1, 14.8));
    makePart(brim, "RimUnder", "ring", gilt, v3(0, -0.3, 0), v3(14.8, 1, 14.8));
    return { node: node, brim: brim };
  }

  private buildHats(): void {
    let n = 0;
    for (let L = 0; L < 3; L++) {
      for (let k = 0; k < LAYER_COUNT[L]; k++) {
        // azimuth around the player, leaving the front cone (hero hat / credits) clear
        const a = 0.5 + ((k + 0.5 * (L % 2) + 0.25 * L) / LAYER_COUNT[L]) * (Math.PI * 2 - 1.0);
        const dist = LAYER_DIST[L] + Math.sin(n * 1.7) * 8;
        const dir = v3Add(v3Scale(this.fwd, Math.cos(a)), v3Scale(this.right, Math.sin(a)));
        const y = Math.sin(n * 2.4) * 40 + 10;
        const pos = v3Add(v3Add(this.origin, v3Scale(dir, dist)), v3(0, y, 0));
        const parts = this.buildHat(this.root, "Hat" + n);
        setPartEnabled(parts.node, false);
        this.hats.push({
          node: parts.node,
          brim: parts.brim,
          pos: pos,
          scale: 1.3 + 0.35 * L,
          layer: L,
          phase: n * 1.3,
          yaw: Math.atan2(this.origin.x - pos.x, this.origin.z - pos.z),
          tapped: false,
          delay: n * HAT_STAGGER_SEC,
        });
        n++;
      }
    }
    if (n !== HAT_COUNT) this.hats.length = Math.min(this.hats.length, HAT_COUNT);
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  private riseOffset(): number {
    return smoothstep(0, 3.2, this.choiceT) * 45;
  }

  /** Pose all hats. Descent while hushing, bob afterwards, turn toward the bird when near. */
  private updateHats(dt: number, ctx: EndingContext, follow: boolean): void {
    const rise = this.riseOffset();
    const bird = this.birdPos;
    for (const h of this.hats) {
      let k: number;
      if (this.phase === "flight") {
        k = 0;
      } else if (this.hushEnd) {
        k = 1;
      } else {
        k = clamp01((this.hushT - h.delay) / HAT_DESCENT_SEC);
      }
      if (k <= 0) {
        setPartEnabled(h.node, false);
        continue;
      }
      setPartEnabled(h.node, true);
      const e = smoothstep(0, 1, k);
      if (k >= 1 && !h.tapped) {
        h.tapped = true;
        ctx.playSound({ type: "hat_tap", worldPos: h.pos, intensity: 0.5 });
      }
      const bob = k >= 1 ? Math.sin(this.t * 0.8 + h.phase) * 1.0 : 0;
      const pos = v3(h.pos.x, h.pos.y + (1 - e) * 70 + bob + rise, h.pos.z);
      let yaw = Math.atan2(this.origin.x - h.pos.x, this.origin.z - h.pos.z);
      if (follow) {
        const dx = bird.x - pos.x;
        const dz = bird.z - pos.z;
        const near = smoothstep(130, 35, v3Dist(bird, pos));
        let diff = Math.atan2(dx, dz) - yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        yaw = yaw + diff * near * 0.85;
      }
      let d = yaw - h.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      h.yaw += d * (1 - Math.exp(-dt * 2.5));
      const s = h.scale * (0.3 + 0.7 * e);
      setPartPose(h.node, pos, v3(s, s, s), yawQuat(h.yaw), true);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Hero hat and apple
  // -------------------------------------------------------------------------------------------

  private buildHero(ctx: EndingContext): void {
    this.captureFrame(ctx);
    const i = ctx.input;
    this.heroBuilt = true;
    this.heroPos = v3(
      i.cameraPos.x + this.fwd.x * HERO_FRONT_CM,
      i.cameraPos.y - HERO_DROP_CM,
      i.cameraPos.z + this.fwd.z * HERO_FRONT_CM
    );
    this.heroFrom = v3Add(v3Add(this.heroPos, v3Scale(this.fwd, 55)), v3(0, 75, 0));
    this.heroYaw = Math.atan2(-this.fwd.x, -this.fwd.z);
    this.heroRoot = makeNode(this.root, "HeroHat");
    this.heroTilt = makeNode(this.heroRoot, "Tilt");
    setPartPose(this.heroTilt, v3(0, 0, -7.4), null, null);
    const parts = this.buildHat(this.heroTilt, "Hat");
    setPartPose(parts.node, v3(0, 0, 7.4), null, null);
    this.heroBrim = parts.brim;
    // The Son of Man: a vivid green apple, gilt stem and leaf, hovering above the brim.
    const apple = this.mats[3];
    const gilt = this.mats[2];
    const ap = makeNode(this.heroRoot, "Apple");
    this.heroApple = ap;
    makePart(ap, "Body", "sphere", apple, v3(0, 0, 0), v3(6.6, 6.0, 6.6));
    makePart(ap, "Shoulder", "sphere", apple, v3(0, 1.8, 0), v3(5.6, 2.6, 5.6));
    const shine = endingMat(ctx.glowBase, ENDING_COLORS.ivory);
    this.mats.push(shine);
    makePart(ap, "Highlight", "sphere", shine, v3(-1.5, 1.3, 2.3), v3(1.5, 1.1, 1.0));
    makePart(ap, "Stem", "cylinder", gilt, v3(0, 3.7, 0), v3(0.35, 1.5, 0.35), axisQuat(0.25, 0, 0, 1));
    makePart(ap, "Leaf", "sphere", gilt, v3(1.3, 3.9, 0), v3(2.4, 0.2, 1.1), axisQuat(0.45, 0, 0, 1));
    setPartEnabled(this.heroRoot, false);
  }

  private posHero(dt: number, ctx: EndingContext): void {
    const glide = smoothstep(0, 1, clamp01(this.heroT / HERO_GLIDE_SEC));
    let base = v3Lerp(this.heroFrom, this.heroPos, glide);
    const rise = this.riseOffset();
    const drop = this.phase === "credits" || this.phase === "choice" ? smoothstep(0, 2.0, this.fallT) * -18 : 0;
    const bob = Math.sin(this.t * 1.1) * 0.8;
    base = v3(base.x, base.y + bob + rise + drop, base.z);
    const s = HERO_SCALE;
    setPartPose(this.heroRoot, base, v3(s, s, s), yawQuat(this.heroYaw), true);
    // brim tremble (grows while the reader's hand is beneath, stops once tipped)
    const trem = this.phase === "wait" ? 0.015 + 0.05 * clamp01(this.holdT / HOLD_SEC) : 0;
    const roll = Math.sin(this.t * 41) * trem + Math.sin(this.t * 23.0) * trem * 0.5;
    setPartPose(this.heroBrim, null, null, axisQuat(roll, 0, 0, 1));
    // tilt about the back edge (front lifts)
    setPartPose(this.heroTilt, null, null, axisQuat(-this.tilt, 1, 0, 0));
    // the apple hovers above the brim, in front of the crown
    const ay = 13.5 + Math.sin(this.t * 1.3) * 0.7 + (this.tilt > 0 ? this.tilt * 1.5 : 0);
    setPartPose(this.heroApple, v3(0, ay, 2.5), null, axisQuat(Math.sin(this.t * 0.7) * 0.08, 0, 0, 1));
    // world position of the apple (for bird path / chimes)
    const f = v3(this.fwd.x * -1, 0, this.fwd.z * -1);
    this.applePos = v3Add(base, v3(f.x * 2.5 * s, ay * s, f.z * 2.5 * s));
    this.curHero = base;
    if (this.phase === "wait") {
      this.nextCall -= dt;
      if (this.nextCall <= 0) {
        this.nextCall = 2.6 + 0.5 * Math.sin(this.t);
        ctx.playSound({ type: "bird_call", worldPos: base, intensity: 0.3 });
      }
    }
  }
  private curHero: vec3 = v3(0, 0, 0);

  // -------------------------------------------------------------------------------------------
  // Bird paths
  // -------------------------------------------------------------------------------------------

  private moveBird(ctx: EndingContext, p: vec3, dt: number, rate: number, bank: number): void {
    const d = v3Sub(p, this.birdPos);
    if (dt > 0 && d.x * d.x + d.y * d.y + d.z * d.z > 1e-6) this.birdDir = v3Norm(d);
    this.birdPos = p;
    ctx.bird.setPose(p, this.birdDir, dt, rate, bank);
  }

  private orbitPos(u: number): vec3 {
    const w = Math.max(0, u - 3.0);
    const theta = 0.4 * w;
    const startDist = HERO_FRONT_CM;
    const dist = lerp(startDist, 150 + 40 * Math.sin(w * 0.9), smoothstep(0, 3, w));
    const y0 = this.applePos.y;
    const y = lerp(y0, this.origin.y + 45, smoothstep(0, 5, w)) + Math.sin(u * 1.7) * 5;
    return v3(
      this.origin.x + (this.fwd.x * Math.cos(theta) + this.right.x * Math.sin(theta)) * dist,
      y,
      this.origin.z + (this.fwd.z * Math.cos(theta) + this.right.z * Math.sin(theta)) * dist
    );
  }

  private circlePos(u: number): vec3 {
    const q = clamp01((u - 1.5) / 1.5);
    const a = q * Math.PI * 2 * 1.25;
    const toward = v3(-this.fwd.x, 0, -this.fwd.z);
    const R = 10;
    return v3Add(
      this.applePos,
      v3(
        this.right.x * Math.cos(a) * R + toward.x * Math.sin(a) * R,
        Math.sin(a * 2) * 2 + q * 3,
        this.right.z * Math.cos(a) * R + toward.z * Math.sin(a) * R
      )
    );
  }

  private releaseBird(ctx: EndingContext, dt: number): void {
    const u = this.birdU;
    if (u < 0.6) {
      ctx.bird.show(false);
      return;
    }
    if (!ctx.bird.isVisible()) ctx.bird.show(true);
    const toward = v3(-this.fwd.x, 0, -this.fwd.z);
    if (u < 1.5) {
      const p0 = v3Add(v3Add(this.curHero, v3(0, 1, 0)), v3Scale(toward, 3));
      const p1 = v3Add(v3Add(this.curHero, v3(0, 12, 0)), v3Scale(toward, 14));
      const p2 = v3Add(v3Add(this.applePos, v3Scale(this.right, 15)), v3(0, 8, 0));
      const p3 = this.circlePos(1.5);
      const k = (u - 0.6) / 0.9;
      const p = smoothPoint(p0, p1, p2, p3, smoothstep(0, 1, k));
      this.moveBird(ctx, p, dt, 6, 0.3);
    } else if (u < 3.0) {
      if (!this.chimed) {
        this.chimed = true;
        ctx.playSound({ type: "apple_chime", worldPos: this.applePos });
        ctx.playSound({ type: "chord" });
        ctx.playSound({ type: "bird_call", worldPos: this.applePos });
      }
      this.moveBird(ctx, this.circlePos(u), dt, 5, 0.5);
      this.circleEnd = this.circlePos(3.0);
    } else {
      if (this.circleEnd.x === 0 && this.circleEnd.y === 0 && this.circleEnd.z === 0) this.circleEnd = this.circlePos(3.0);
      const m = smoothstep(3.0, 3.9, u);
      this.moveBird(ctx, v3Lerp(this.circleEnd, this.orbitPos(u), m), dt, 3.5, 0.2);
    }
    if (u - this.lastWing > 0.4) {
      this.lastWing = u;
      ctx.playSound({ type: "wing", worldPos: this.birdPos, intensity: 0.5 });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------------------------

  update(dt: number, ctx: EndingContext): void {
    this.t += dt;
    this.phaseT += dt;
    const i = ctx.input;

    if (this.phase === "flight") {
      const k = clamp01(this.phaseT / FLIGHT_SEC);
      const start = v3Add(i.bookCenter, v3Scale(i.bookUp, 6));
      const c1 = v3Add(v3Add(this.origin, v3Scale(this.right, 70)), v3Add(v3Scale(this.fwd, 20), v3(0, 10, 0)));
      const c2 = v3Add(v3Add(this.origin, v3Scale(this.right, -50)), v3Add(v3Scale(this.fwd, 30), v3(0, 110, 0)));
      const end = v3Add(v3Add(this.origin, v3Scale(this.fwd, 40)), v3(0, 280, 0));
      ctx.bird.flyArc(k, start, c1, c2, end, dt, 5);
      this.birdPos = ctx.bird.getPosition();
      if (this.phaseT - this.lastWing > 0.4) {
        this.lastWing = this.phaseT;
        ctx.playSound({ type: "wing", worldPos: this.birdPos, intensity: 0.7 });
      }
      if (k >= 1) {
        ctx.bird.show(false);
        this.lastWing = 0;
        this.enter("hush");
        ctx.say("A quiet rain of small gentlemen.", false);
      }
    } else if (this.phase === "hush") {
      this.hushT += dt;
      if (this.hushT >= HUSH_SEC) {
        this.hushEnd = true;
        this.heroT = 0;
        this.buildHero(ctx);
        this.enter("wait");
        ctx.say("Tip the hat.", false);
      }
    } else if (this.phase === "wait") {
      this.heroT += dt;
      if (!this.heroBuilt) this.buildHero(ctx);
      setPartEnabled(this.heroRoot, true);
      if (this.heroT >= HERO_GLIDE_SEC) {
        this.idleT += dt;
        let tip = this.pinchedHat(ctx) || this.idleT >= IDLE_TIP_SEC;
        if (this.handBeneath(ctx)) this.holdT += dt;
        else this.holdT = Math.max(0, this.holdT - dt * 1.5);
        if (this.holdT >= HOLD_SEC) tip = true;
        if (tip) this.beginRelease(ctx);
      }
    } else if (this.phase === "release") {
      this.heroT += dt;
      this.birdU += dt;
      this.tilt = smoothstep(0, 1.0, this.phaseT) * 0.95;
      this.releaseBird(ctx, dt);
      if (this.phaseT >= RELEASE_SEC) {
        this.enter("credits");
        this.fallT = 0;
        ctx.credits.start("golconda", this.creditsInput(ctx));
        ctx.say("Behind the painting: credits.", false);
      }
    } else if (this.phase === "credits") {
      this.heroT += dt;
      this.birdU += dt;
      this.fallT += dt;
      this.releaseBird(ctx, dt);
      if (ctx.credits.isDone()) {
        this.enter("choice");
        this.choiceT = 0;
        ctx.choice.show(i);
      }
    } else if (this.phase === "choice") {
      this.heroT += dt;
      this.birdU += dt;
      this.fallT += dt;
      this.choiceT += dt;
      this.releaseBird(ctx, dt);
    }

    if (this.heroBuilt) {
      this.posHero(dt, ctx);
    }
    const follow = this.phase === "release" || this.phase === "credits" || this.phase === "choice";
    this.updateHats(dt, ctx, follow && this.birdU > 1.0);
  }

  /** Credits rig anchors at bookCenter + bookUp * 15 * scale: aim it between layers 0 and 1. */
  private creditsInput(ctx: EndingContext): typeof ctx.input {
    const i = ctx.input;
    const scale = 4;
    const target = v3(
      this.origin.x + this.fwd.x * CREDITS_DIST,
      this.origin.y + 5,
      this.origin.z + this.fwd.z * CREDITS_DIST
    );
    const centre = v3Sub(target, v3Scale(i.bookUp, 15 * scale));
    return {
      hoverPoints: i.hoverPoints,
      pinching: i.pinching,
      pinchPoint: i.pinchPoint,
      pinchJustStarted: i.pinchJustStarted,
      pinchDelta: i.pinchDelta,
      cameraPos: i.cameraPos,
      cameraForward: i.cameraForward,
      cameraUp: i.cameraUp,
      cameraRight: i.cameraRight,
      bookCenter: centre,
      bookRight: i.bookRight,
      bookForward: i.bookForward,
      bookUp: i.bookUp,
      bookScale: scale,
    };
  }

  private pinchedHat(ctx: EndingContext): boolean {
    const i = ctx.input;
    if (!i.pinching || !i.pinchPoint) return false;
    return v3Dist(i.pinchPoint, this.curHero) <= 11 * HERO_SCALE + 3;
  }

  /** An open hand (any hover point) within 14 cm directly beneath the hat. */
  private handBeneath(ctx: EndingContext): boolean {
    const hc = this.curHero;
    for (const p of ctx.input.hoverPoints) {
      const dx = p.x - hc.x;
      const dz = p.z - hc.z;
      const dy = p.y - hc.y;
      if (Math.sqrt(dx * dx + dz * dz) <= 11 && dy <= 0 && dy >= -HOLD_BELOW_CM) return true;
    }
    return false;
  }

  private beginRelease(ctx: EndingContext): void {
    if (this.phase !== "wait") return;
    this.enter("release");
    this.birdU = 0;
    this.lastWing = 0;
    this.chimed = false;
    this.circleEnd = v3(0, 0, 0);
    this.birdPos = this.curHero;
    ctx.playSound({ type: "latch", worldPos: this.curHero, intensity: 0.4 });
    ctx.say("The hat tips open. The bird, and the apple, and the sky.", false);
  }

  getPhase(): string {
    return this.phase;
  }

  /** Debug / tests: skip ahead one step (flight -> hush -> wait -> release). */
  triggerAction(): void {
    const ctx = this.ctxRef;
    if (!ctx) return;
    if (this.phase === "flight") {
      ctx.bird.show(false);
      this.enter("hush");
    } else if (this.phase === "hush") {
      this.hushT = HUSH_SEC;
      this.hushEnd = true;
      this.heroT = HERO_GLIDE_SEC;
      this.buildHero(ctx);
      setPartEnabled(this.heroRoot, true);
      this.enter("wait");
    } else if (this.phase === "wait") {
      if (!this.heroBuilt) this.buildHero(ctx);
      this.beginRelease(ctx);
    }
  }

  dispose(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.hats = [];
    safeDestroy(this.root);
    this.root = null;
    this.heroRoot = null;
    this.heroTilt = null;
    this.heroBrim = null;
    this.heroApple = null;
    this.heroBuilt = false;
    this.bowlerMat = null;
    if (this.ctxRef) {
      try {
        this.ctxRef.bird.show(false);
      } catch (e) {
        // already gone
      }
    }
    this.ctxRef = null;
  }
}

/** Cubic Bezier point (local copy to keep the import list tight). */
function smoothPoint(p0: vec3, p1: vec3, p2: vec3, p3: vec3, t: number): vec3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return v3(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    a * p0.z + b * p1.z + c * p2.z + d * p3.z
  );
}
