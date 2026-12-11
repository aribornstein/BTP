/**
 * BtpEndingInversion — "Empire of Light, Inverted" (after Magritte's L'Empire des lumieres):
 * daylight sky over a night street. A gilt-corded bird lifts from the book, a canopy of
 * luminous daytime clouds unfolds overhead while a twilight pool of stars gathers beneath the
 * book, a gilded lamp-pull tassel lowers to chest height, and pulling it (click!) inverts the
 * paradox: the clouds descend to cradle the book, the stars rise into a crown around the room.
 * Phases: flight -> canopy -> wait -> flip -> credits -> choice. Everything is additive-friendly
 * (bright emissive prims, no dark fills). Runs headless: every scene call is null-safe.
 */

import {
  ENDING_COLORS,
  endingMat,
  makePart,
  makeNode,
  safeDestroy,
  setPartPose,
  setPartEnabled,
  setGlowK,
  smoothstep,
  clamp01,
  lerp,
  v3,
  v3Add,
  v3Dist,
  v3Lerp,
  v3Scale,
  v3Sub,
} from "./BtpEndingShared";
import type { BtpEndingPlugin, EndingContext } from "./BtpEndingShared";
import { forgetGlow } from "./BtpPrims";

type Phase = "flight" | "canopy" | "wait" | "flip" | "credits" | "choice";

const FLIGHT_SEC = 2.8;
const CANOPY_END = 6.0;
const CANOPY_SEC = CANOPY_END - FLIGHT_SEC;
const FLIP_SEC = 4.0;
const INVERT_SEC = 1.6;
const ARC_START = 1.0;
const ARC_SEC = 3.0;
const IDLE_FLIP_SEC = 18;
const CHIME_SEC = 2.2;
const PULL_CM = 6;
const GRAB_CM = 9;
const TAP_CM = 9;
const RAISE_SEC = 1.0;

const BIRD_LIFT = 55;
const CANOPY_UP = 78;
const CANOPY_W = 110;
const CLOUD_N = 10;
const PUFFS = 4;
const STAR_N = 28;
const CORD_N = 14;
const TRAIL_N = 10;
const CROWN_R = 85;
const CROWN_UP = 100;

interface Puff {
  obj: SceneObject | null;
  dx: number;
  dy: number;
  dz: number;
  r: number;
  mat: number;
}

interface Cloud {
  puffs: Puff[];
  cx: number; // canopy offset (cm) along book right
  cz: number; // canopy offset along book forward
  cy: number; // canopy height jitter
  ax: number; // cradle offset
  az: number;
  ay: number;
  delay: number;
}

interface Star {
  obj: SceneObject | null;
  mat: number;
  tw: number;
  poolA: number;
  poolR: number;
  poolY: number;
  crownA: number;
  crownR: number;
  crownY: number;
  size: number;
  delay: number;
}

export class BtpEndingInversion implements BtpEndingPlugin {
  readonly id = "inversion" as const;
  readonly title = "Empire of Light, Inverted";
  readonly subtitle = "L'Empire des lumieres";

  private phase: Phase = "flight";
  private t = 0;
  private phaseT = 0;
  private root: SceneObject | null = null;
  private ctxRef: EndingContext | null = null;
  private mats: (Material | null)[] = [];
  private cloudMats: (Material | null)[] = [];
  private starMats: (Material | null)[] = [];
  private clouds: Cloud[] = [];
  private stars: Star[] = [];
  private cord: (SceneObject | null)[] = [];
  private cordMat: Material | null = null;
  private trail: (SceneObject | null)[] = [];
  private trailPts: vec3[] = [];
  private trailT = 0;
  private tasselRoot: SceneObject | null = null;
  private tasselBead: SceneObject | null = null;
  private tasselHalo: SceneObject | null = null;
  private tasselMat: Material | null = null;
  private haloMat: Material | null = null;
  private pool: SceneObject | null = null;
  private poolMat: Material | null = null;
  private dayGlow: SceneObject | null = null;
  private dayMat: Material | null = null;

  private wingT = 0;
  private chimeT = 0;
  private sway = 0;
  private grabbed = false;
  private grabStart: vec3 | null = null;
  private grabT = 0;
  private pull = 0;
  private pullPeak = 0;
  private raiseT = 0;
  private clickPlayed = false;
  private resolved = false;
  private crownTheta = 0;
  private cordFade = 1;
  private birdPos: vec3 = v3(0, 0, 0);
  private tasselRest: vec3 = v3(0, 0, 0);
  private tasselPos: vec3 = v3(0, 0, 0);

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.wingT = 0;
    this.chimeT = 0;
    this.grabbed = false;
    this.grabStart = null;
    this.pull = 0;
    this.pullPeak = 0;
    this.raiseT = 0;
    this.clickPlayed = false;
    this.resolved = false;
    this.crownTheta = 0;
    this.cordFade = 1;
    this.trailPts = [];
    this.trailT = 0;
    this.build(ctx);
    try {
      ctx.bird.show(true);
    } catch (e) {
      // headless
    }
    ctx.say("A bird lifts a thread of light.", false);
    ctx.playSound({ type: "bird_call" });
  }

  // -----------------------------------------------------------------------------------------
  // Build
  // -----------------------------------------------------------------------------------------

  private mat(ctx: EndingContext, c: vec4): Material | null {
    const m = endingMat(ctx.glowBase, c);
    this.mats.push(m);
    return m;
  }

  private build(ctx: EndingContext): void {
    const C = ENDING_COLORS;
    this.root = makeNode(ctx.root, "InversionEnding");
    const r = this.root;
    this.cloudMats = [this.mat(ctx, C.sky), this.mat(ctx, C.cloud), this.mat(ctx, C.gesso)];
    this.starMats = [this.mat(ctx, C.ivory), this.mat(ctx, C.gilt), this.mat(ctx, C.sky), this.mat(ctx, C.gesso)];
    this.cordMat = this.mat(ctx, C.gilt);
    this.tasselMat = this.mat(ctx, C.gilt);
    this.haloMat = this.mat(ctx, C.ivory);
    this.poolMat = this.mat(ctx, C.night);
    this.dayMat = this.mat(ctx, C.sky);

    // Twilight pool beneath the book and the daylight pool that will spill over the pages.
    this.pool = makePart(r, "TwilightPool", "sphere", this.poolMat, null, v3(1, 1, 1));
    this.dayGlow = makePart(r, "DaySpill", "sphere", this.dayMat, null, v3(1, 1, 1));
    setPartEnabled(this.pool, false);
    setPartEnabled(this.dayGlow, false);

    // 10 multi-puff clouds: canopy grid (~1.1 m wide) and a ring that cradles the book.
    for (let i = 0; i < CLOUD_N; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const ang = (i / CLOUD_N) * Math.PI * 2 + 0.3;
      const cloud: Cloud = {
        puffs: [],
        cx: (col / 4 - 0.5) * (CANOPY_W - 22) + (row ? 6 : -6),
        cz: (row - 0.5) * 34 + Math.sin(i * 2.1) * 6,
        cy: Math.sin(i * 1.7) * 4,
        ax: Math.cos(ang) * (22 + (i % 3) * 5),
        az: Math.sin(ang) * (17 + (i % 2) * 5),
        ay: 3 + (i % 3) * 2,
        delay: (i / CLOUD_N) * 0.55,
      };
      const node = makeNode(r, "Cloud" + i);
      for (let p = 0; p < PUFFS; p++) {
        const f = p - (PUFFS - 1) / 2;
        const rad = (p === 1 || p === 2 ? 11 : 8) - (i % 3);
        const puff: Puff = {
          obj: makePart(node, "Puff" + p, "sphere", this.cloudMats[(p + i) % 3], null, v3(0.01, 0.01, 0.01)),
          dx: f * 7.2,
          dy: p === 1 || p === 2 ? 2.2 : -0.5,
          dz: Math.sin(p * 2.3 + i) * 3,
          r: rad,
          mat: (p + i) % 3,
        };
        cloud.puffs.push(puff);
      }
      this.clouds.push(cloud);
      setPartEnabled(node, true);
    }

    // 28 stars: twilight pool beneath the book -> crown around the room.
    for (let i = 0; i < STAR_N; i++) {
      const s: Star = {
        obj: makePart(r, "Star" + i, "sphere", this.starMats[i % 4], null, v3(0.01, 0.01, 0.01)),
        mat: i % 4,
        tw: i * 1.37,
        poolA: i * 2.399 + 0.4,
        poolR: 8 + 38 * Math.sqrt((i + 0.5) / STAR_N),
        poolY: -10 - ((i * 7) % 11) * 1.6,
        crownA: (i / STAR_N) * Math.PI * 2,
        crownR: CROWN_R + ((i % 3) - 1) * 9,
        crownY: CROWN_UP + Math.sin(i * 1.9) * 9,
        size: 1.0 + (i % 4) * 0.35,
        delay: ((i * 11) % STAR_N) / STAR_N * 0.5,
      };
      this.stars.push(s);
      setPartEnabled(s.obj, false);
    }

    // Light cord + tassel.
    for (let i = 0; i < CORD_N; i++) {
      const o = makePart(r, "Cord" + i, "sphere", this.cordMat, null, v3(0.5, 0.5, 0.5));
      this.cord.push(o);
    }
    for (let i = 0; i < TRAIL_N; i++) {
      const o = makePart(r, "Trail" + i, "sphere", this.cordMat, null, v3(0.01, 0.01, 0.01));
      setPartEnabled(o, false);
      this.trail.push(o);
    }
    this.tasselRoot = makeNode(r, "Tassel");
    this.tasselBead = makePart(this.tasselRoot, "Bead", "sphere", this.tasselMat, v3(0, -1.2, 0), v3(2.6, 3.0, 2.6));
    makePart(this.tasselRoot, "Cap", "cylinder", this.tasselMat, v3(0, 0.4, 0), v3(1.0, 1.2, 1.0));
    makePart(this.tasselRoot, "Skirt", "cylinder", this.tasselMat, v3(0, -4.0, 0), v3(1.8, 2.2, 1.8));
    for (let i = 0; i < 3; i++) {
      makePart(this.tasselRoot, "Fringe" + i, "cylinder", this.tasselMat, v3((i - 1) * 0.7, -6.6, 0), v3(0.35, 3.2, 0.35));
    }
    this.tasselHalo = makePart(this.tasselRoot, "Halo", "sphere", this.haloMat, v3(0, -2.5, 0), v3(7, 7, 7));
    this.tasselRest = this.tasselPoint(ctx);
    this.tasselPos = this.tasselRest;
  }

  // -----------------------------------------------------------------------------------------
  // Geometry helpers
  // -----------------------------------------------------------------------------------------

  private at(ctx: EndingContext, x: number, y: number, z: number): vec3 {
    const i = ctx.input;
    return v3Add(
      i.bookCenter,
      v3Add(v3Add(v3Scale(i.bookRight, x), v3Scale(i.bookUp, y)), v3Scale(i.bookForward, z))
    );
  }

  private tasselPoint(ctx: EndingContext): vec3 {
    const i = ctx.input;
    return v3Add(v3Add(i.cameraPos, v3Scale(i.cameraForward, 35)), v3Scale(i.cameraUp, -33));
  }

  private crownPoint(ctx: EndingContext, theta: number, r: number, y: number): vec3 {
    return this.at(ctx, Math.cos(theta) * r, y, Math.sin(theta) * r);
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  private order(): number {
    return ["flight", "canopy", "wait", "flip", "credits", "choice"].indexOf(this.phase);
  }

  // -----------------------------------------------------------------------------------------
  // Update
  // -----------------------------------------------------------------------------------------

  update(dt: number, ctx: EndingContext): void {
    this.t += dt;
    this.phaseT += dt;
    this.sway += dt;
    const i = ctx.input;
    const ord = this.order();

    // --- progress values (phase-relative, robust to triggerAction skips) -------------------
    const flightK = ord === 0 ? clamp01(this.phaseT / FLIGHT_SEC) : 1;
    const canopyK = ord < 1 ? 0 : ord === 1 ? clamp01(this.phaseT / CANOPY_SEC) : 1;
    const lowerK = ord < 2 ? 0 : ord === 2 ? smoothstep(0, 1.6, this.phaseT) : 1;
    const inv = ord < 3 ? 0 : ord === 3 ? smoothstep(0, 1, this.phaseT / INVERT_SEC) : 1;

    // --- phase transitions -----------------------------------------------------------------
    if (this.phase === "flight" && flightK >= 1) {
      this.enter("canopy");
      ctx.say("Daylight unfolds above; twilight gathers below.", false);
      ctx.playSound({ type: "chord", worldPos: this.at(ctx, 0, CANOPY_UP, 0), intensity: 0.5 });
    } else if (this.phase === "canopy" && canopyK >= 1) {
      this.enter("wait");
      this.chimeT = CHIME_SEC;
      ctx.say("Pull the lamp cord.", false);
    }

    // --- bird -------------------------------------------------------------------------------
    this.updateBird(dt, ctx, flightK, inv);

    // --- cloud canopy / cradle ---------------------------------------------------------------
    this.updateClouds(ctx, canopyK, inv);
    this.updateStars(ctx, canopyK, inv);
    this.updatePools(ctx, canopyK, inv);

    // --- cord + tassel ------------------------------------------------------------------------
    if (this.phase === "wait") this.updateInput(dt, ctx);
    this.updateCord(dt, ctx, lowerK, inv);

    // --- phase logic -------------------------------------------------------------------------
    if (this.phase === "wait") {
      this.chimeT += dt;
      if (this.chimeT >= CHIME_SEC) {
        this.chimeT -= CHIME_SEC;
        ctx.playSound({ type: "chime", worldPos: this.tasselPos, intensity: 0.6 });
      }
      if (this.phaseT >= IDLE_FLIP_SEC) this.beginFlip(ctx);
    } else if (this.phase === "flip") {
      if (!this.resolved && this.phaseT >= ARC_START + ARC_SEC * 0.55) {
        this.resolved = true;
        ctx.playSound({ type: "chord", worldPos: this.at(ctx, 0, CROWN_UP, 0) });
        ctx.playSound({ type: "bird_call", worldPos: this.birdPos });
      }
      if (this.phaseT >= FLIP_SEC) {
        this.enter("credits");
        ctx.credits.start("stars", i);
        ctx.say("Behind the painting: credits.", false);
      }
    } else if (this.phase === "credits") {
      if (ctx.credits.isDone()) {
        this.enter("choice");
        ctx.choice.show(i);
      }
    }
  }

  private updateBird(dt: number, ctx: EndingContext, flightK: number, inv: number): void {
    const i = ctx.input;
    const hover = this.at(ctx, 0, BIRD_LIFT, 0);
    const ord = this.order();
    let pos: vec3;
    let dir: vec3;
    let rate = 3;
    if (ord === 0) {
      // lift from the page, a lazy spiral as the thread unspools
      const k = smoothstep(0, 1, flightK);
      const a = k * 1.1;
      const rad = 14 * Math.sin(k * Math.PI);
      pos = this.at(ctx, Math.sin(a * 2) * rad, 6 + (BIRD_LIFT - 6) * k, Math.cos(a * 2) * rad * 0.5 - rad * 0.2);
      const nk = smoothstep(0, 1, Math.min(1, flightK + 0.03));
      const na = nk * 1.1;
      const nrad = 14 * Math.sin(nk * Math.PI);
      const np = this.at(ctx, Math.sin(na * 2) * nrad, 6 + (BIRD_LIFT - 6) * nk, Math.cos(na * 2) * nrad * 0.5 - nrad * 0.2);
      dir = v3Sub(np, pos);
      if (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z < 1e-8) dir = i.bookUp;
      rate = 5;
      this.wingT += dt;
      if (this.wingT >= 0.3) {
        this.wingT = 0;
        ctx.playSound({ type: "wing", worldPos: pos, intensity: 0.7 });
      }
    } else if (ord <= 2) {
      const bob = Math.sin(this.t * 1.4) * 1.5;
      pos = v3Add(hover, v3Scale(i.bookUp, bob));
      dir = v3Add(v3Scale(i.bookRight, Math.cos(this.t * 0.7)), v3Scale(i.bookForward, Math.sin(this.t * 0.7)));
      rate = 2.4;
    } else {
      // flip / credits / choice: a glowing gilt arc through the star crown, then a slow orbit
      let theta: number;
      if (ord === 3) {
        const s = smoothstep(0, 1, (this.phaseT - ARC_START) / ARC_SEC);
        theta = -0.6 + s * Math.PI * 1.7;
        this.crownTheta = theta;
      } else {
        this.crownTheta += dt * 0.35;
        theta = this.crownTheta;
      }
      const into = ord === 3 ? smoothstep(0, 1, (this.phaseT - ARC_START * 0.4) / (ARC_START * 1.4)) : 1;
      const rim = this.crownPoint(ctx, theta, CROWN_R - 6, CROWN_UP - 4 + Math.sin(theta * 2) * 7);
      const rim2 = this.crownPoint(ctx, theta + 0.06, CROWN_R - 6, CROWN_UP - 4 + Math.sin((theta + 0.06) * 2) * 7);
      pos = v3Lerp(hover, rim, into);
      dir = v3Sub(rim2, rim);
      rate = ord === 3 ? 4.5 : 2.6;
      if (ord === 3) {
        this.wingT += dt;
        if (this.wingT >= 0.35) {
          this.wingT = 0;
          ctx.playSound({ type: "wing", worldPos: pos, intensity: 0.5 });
        }
      }
    }
    this.birdPos = pos;
    ctx.bird.setPose(pos, dir, dt, rate, 0);
    this.updateTrail(dt, ord >= 3, pos);
    void inv;
  }

  private updateTrail(dt: number, active: boolean, pos: vec3): void {
    if (!active) return;
    this.trailT += dt;
    if (this.trailT >= 0.07) {
      this.trailT = 0;
      this.trailPts.unshift(pos);
      if (this.trailPts.length > TRAIL_N) this.trailPts.pop();
    }
    for (let k = 0; k < this.trail.length; k++) {
      const p = this.trailPts[k];
      if (!p) {
        setPartEnabled(this.trail[k], false);
        continue;
      }
      setPartEnabled(this.trail[k], true);
      const s = 1.6 * (1 - k / TRAIL_N) + 0.2;
      setPartPose(this.trail[k], p, v3(s, s, s), null, true);
    }
  }

  private updateClouds(ctx: EndingContext, canopyK: number, inv: number): void {
    for (let c = 0; c < this.clouds.length; c++) {
      const cl = this.clouds[c];
      const unfold = smoothstep(cl.delay, cl.delay + 0.45, canopyK);
      const d = smoothstep(cl.delay * 0.4, cl.delay * 0.4 + 0.6, inv);
      const bob = Math.sin(this.t * 0.6 + c) * 1.2 * (1 - d);
      // unfold outward from the canopy centre
      const spread = lerp(0.35, 1, unfold);
      const cx = lerp(cl.cx * spread, cl.ax, d);
      const cz = lerp(cl.cz * spread, cl.az, d);
      const cy = lerp(CANOPY_UP + cl.cy + bob, cl.ay, d);
      const sc = unfold * lerp(1, 0.72, d);
      for (let p = 0; p < cl.puffs.length; p++) {
        const pf = cl.puffs[p];
        const pos = this.at(ctx, cx + pf.dx * sc, cy + pf.dy * sc, cz + pf.dz * sc);
        const sz = pf.r * sc;
        setPartPose(pf.obj, pos, v3(sz, sz * 0.62, sz), null, true);
        setPartEnabled(pf.obj, unfold > 0.01);
      }
    }
    const lit = 0.75 + 0.25 * inv;
    for (let m = 0; m < this.cloudMats.length; m++) {
      setGlowK(this.cloudMats[m], [ENDING_COLORS.sky, ENDING_COLORS.cloud, ENDING_COLORS.gesso][m], lit);
    }
  }

  private updateStars(ctx: EndingContext, canopyK: number, inv: number): void {
    const bases = [ENDING_COLORS.ivory, ENDING_COLORS.gilt, ENDING_COLORS.sky, ENDING_COLORS.gesso];
    const gather = smoothstep(0.2, 1, canopyK);
    const order = this.order();
    for (let k = 0; k < this.stars.length; k++) {
      const s = this.stars[k];
      const appear = smoothstep(s.delay * 0.8, s.delay * 0.8 + 0.4, canopyK);
      const d = smoothstep(s.delay * 0.5, s.delay * 0.5 + 0.55, inv);
      // pool: swirl in toward the book's underside
      const swirl = s.poolA + (1 - gather) * 1.4 + this.t * 0.05;
      const pr = s.poolR * lerp(1.7, 1, gather);
      const pool = this.at(ctx, Math.cos(swirl) * pr, s.poolY, Math.sin(swirl) * pr * 0.8);
      const th = s.crownA + this.t * 0.06 * d;
      const crown = this.crownPoint(ctx, th, s.crownR, s.crownY + Math.sin(this.t * 0.8 + s.tw) * 1.5);
      // rising path bows outward a little for a shimmering sweep
      const mid = Math.sin(d * Math.PI) * 12;
      const pos = v3Add(v3Lerp(pool, crown, d), v3Scale(ctx.input.bookRight, mid * Math.cos(s.tw)));
      const tw = 0.6 + 0.45 * Math.sin(this.t * 3.1 + s.tw) * Math.sin(this.t * 1.3 + s.tw * 0.5);
      const sz = s.size * appear * (0.8 + 0.5 * tw) * lerp(1, 1.5, d);
      setPartPose(s.obj, pos, v3(sz, sz, sz), null, true);
      setPartEnabled(s.obj, appear > 0.01 && order >= 1);
    }
    const twinkle = 0.7 + 0.3 * Math.sin(this.t * 2.3);
    for (let m = 0; m < this.starMats.length; m++) {
      setGlowK(this.starMats[m], bases[m], lerp(0.7, 1.25, inv) * (twinkle * 0.5 + 0.7 + 0.1 * m));
    }
  }

  private updatePools(ctx: EndingContext, canopyK: number, inv: number): void {
    const poolK = smoothstep(0.1, 0.9, canopyK) * (1 - smoothstep(0, 0.6, inv));
    const pos = this.at(ctx, 0, -14, 0);
    setPartPose(this.pool, pos, v3(86, 1.5, 70), null, true);
    setPartEnabled(this.pool, poolK > 0.01);
    setGlowK(this.poolMat, ENDING_COLORS.night, 0.7 * poolK);
    const dayK = smoothstep(0.1, 1, inv);
    setPartPose(this.dayGlow, this.at(ctx, 0, 1.5, 0), v3(52, 2.5, 40), null, true);
    setPartEnabled(this.dayGlow, dayK > 0.01);
    setGlowK(this.dayMat, ENDING_COLORS.sky, 0.55 * dayK);
  }

  private updateInput(dt: number, ctx: EndingContext): void {
    const i = ctx.input;
    const up = i.bookUp;
    // 1. pinch the tassel and pull down
    if (i.pinching && i.pinchPoint) {
      const p = i.pinchPoint;
      if (!this.grabbed && v3Dist(p, this.tasselPos) <= GRAB_CM) {
        this.grabbed = true;
        this.grabStart = p;
        this.grabT = 0;
        this.pullPeak = 0;
      }
      if (this.grabbed && this.grabStart) {
        this.grabT += dt;
        const d = v3Sub(this.grabStart, p);
        const down = d.x * up.x + d.y * up.y + d.z * up.z; // grabStart - p along up (positive = hand moved down)
        this.pull = Math.max(0, Math.min(12, down));
        this.pullPeak = Math.max(this.pullPeak, this.pull);
        if (this.pull >= PULL_CM) {
          this.beginFlip(ctx);
          return;
        }
      }
    } else if (this.grabbed) {
      // 2. pinch-tap: a quick pinch released near the tassel
      if (this.grabT < 0.6 && this.pullPeak < 2.5) {
        this.grabbed = false;
        this.beginFlip(ctx);
        return;
      }
      this.grabbed = false;
    }
    if (!this.grabbed) this.pull = this.pull * Math.max(0, 1 - dt * 9);
    // 3. hand raised above eye level for 1 s
    let raised = false;
    const eye = i.cameraPos;
    for (let k = 0; k < i.hoverPoints.length; k++) {
      const h = i.hoverPoints[k];
      const rel = v3Sub(h, eye);
      if (rel.x * up.x + rel.y * up.y + rel.z * up.z > 3) {
        raised = true;
        break;
      }
    }
    this.raiseT = raised ? this.raiseT + dt : 0;
    if (this.raiseT >= RAISE_SEC) this.beginFlip(ctx);
  }

  private updateCord(dt: number, ctx: EndingContext, lowerK: number, inv: number): void {
    void dt;
    const i = ctx.input;
    const bookPt = this.at(ctx, 0, 1.5, 0);
    this.tasselRest = this.tasselPoint(ctx);
    const swayAmp = lowerK > 0 ? 1.4 : 0.4;
    const swayV = v3Add(
      v3Scale(i.cameraRight, Math.sin(this.sway * 1.3) * swayAmp),
      v3Scale(i.cameraForward, Math.cos(this.sway * 0.9) * swayAmp * 0.6)
    );
    const pulled = v3Sub(this.tasselRest, v3Scale(i.bookUp, this.pull));
    let free = v3Lerp(bookPt, v3Add(pulled, swayV), lowerK);
    // after the click the cord is drawn back up into the arc
    this.cordFade = this.order() >= 3 ? 1 - smoothstep(0.2, 1, inv) : 1;
    const top = this.birdPos;
    free = v3Lerp(free, top, 1 - this.cordFade);
    this.tasselPos = free;
    const sag = 5 * lowerK + 2;
    for (let k = 0; k < this.cord.length; k++) {
      const s = k / (this.cord.length - 1);
      const base = v3Lerp(top, free, s);
      const droop = Math.sin(s * Math.PI) * sag;
      const wob = Math.sin(this.sway * 1.6 + s * 4) * 0.6 * s * (1 - s) * 4;
      const p = v3Add(v3Add(base, v3Scale(i.bookUp, -droop)), v3Scale(i.cameraRight, wob));
      const sz = (0.45 + 0.15 * Math.sin(k * 1.9)) * this.cordFade;
      setPartPose(this.cord[k], p, v3(sz, sz, sz), null, true);
      setPartEnabled(this.cord[k], this.cordFade > 0.02);
    }
    // tassel
    setPartPose(this.tasselRoot, free, null, null, true);
    setPartEnabled(this.tasselRoot, this.cordFade > 0.02);
    const pulse = this.phase === "wait" ? 0.5 + 0.5 * Math.sin((this.chimeT / CHIME_SEC) * Math.PI * 2 - 1.2) : 0.3;
    const hs = 6 + 2.2 * Math.max(0, pulse) + (this.grabbed ? 2 : 0);
    setPartPose(this.tasselHalo, null, v3(hs, hs, hs));
    setGlowK(this.haloMat, ENDING_COLORS.ivory, (0.18 + 0.3 * pulse) * this.cordFade);
    setGlowK(this.tasselMat, ENDING_COLORS.gilt, (0.9 + 0.3 * pulse) * this.cordFade);
    setGlowK(this.cordMat, ENDING_COLORS.gilt, 0.85);
  }

  private beginFlip(ctx: EndingContext): void {
    if (this.phase !== "wait") return;
    this.enter("flip");
    this.grabbed = false;
    this.resolved = false;
    if (!this.clickPlayed) {
      this.clickPlayed = true;
      ctx.playSound({ type: "click", worldPos: this.tasselPos, intensity: 1 });
    }
    ctx.playSound({ type: "whoosh", worldPos: this.at(ctx, 0, 40, 0), intensity: 0.5 });
    ctx.say("Day settles on the page; the stars take the sky.", false);
  }

  getPhase(): string {
    return this.phase;
  }

  /** Debug / tests: skip ahead one step (flight -> canopy -> wait -> flip). */
  triggerAction(): void {
    const ctx = this.ctxRef;
    if (!ctx) return;
    if (this.phase === "flight") {
      this.enter("canopy");
    } else if (this.phase === "canopy") {
      this.enter("wait");
      this.chimeT = CHIME_SEC;
    } else if (this.phase === "wait") {
      this.beginFlip(ctx);
    }
  }

  dispose(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.cloudMats = [];
    this.starMats = [];
    this.clouds = [];
    this.stars = [];
    this.cord = [];
    this.trail = [];
    this.trailPts = [];
    this.tasselRoot = null;
    this.tasselBead = null;
    this.tasselHalo = null;
    this.pool = null;
    this.dayGlow = null;
    safeDestroy(this.root);
    this.root = null;
    this.ctxRef = null;
  }
}
