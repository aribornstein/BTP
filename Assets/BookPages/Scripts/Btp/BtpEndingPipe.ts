/**
 * BtpEndingPipe — "Ceci n'est pas une pipe": a bird brings a pipe, the reader blows it into
 * smoke rings, the credits drift out of the smoke, then Replay / Close.
 * Phases: flight -> blow -> smoke -> credits -> choice. Plain TS plugin; the director owns the
 * breath sensor, credits and choice rigs (this class only configures and reads them).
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
  v3,
  v3Add,
  v3Scale,
  v3Sub,
} from "./BtpEndingShared";
import { forgetGlow, setGlowK } from "./BtpPrims";
import type { BtpEndingPlugin, EndingContext } from "./BtpEndingShared";

type Phase = "flight" | "blow" | "smoke" | "credits" | "choice";

const FLIGHT_SEC = 3.4;
const MAX_RINGS = 24;

interface Ring {
  obj: SceneObject | null;
  age: number;
  life: number;
  pos: vec3;
  size: number;
}

export class BtpEndingPipe implements BtpEndingPlugin {
  readonly id = "pipe" as const;
  readonly title = "This Is Not a Book";
  readonly subtitle = "Ceci n'est pas un livre";

  private phase: Phase = "flight";
  private t = 0;
  private phaseT = 0;
  private root: SceneObject | null = null;
  private pipeNode: SceneObject | null = null;
  private ember: SceneObject | null = null;
  private rings: Ring[] = [];
  private emit = 0;
  private volley = 0;
  private volleyT = 0;
  private pipePos: vec3 = v3(0, 0, 0);
  private rim: vec3 = v3(0, 0, 0);
  private mats: (Material | null)[] = [];
  private ctxRef: EndingContext | null = null;
  // Diegetic mic-level wisp at the bowl rim: filament, curl beads, soft halo.
  private wispFil: SceneObject | null = null;
  private wispCurl: (SceneObject | null)[] = [];
  private wispHalo: SceneObject | null = null;
  private wispMat: Material | null = null;
  private haloMat: Material | null = null;
  private wispLevel = 0;
  private micCueShown = false;

  start(ctx: EndingContext): void {
    this.dispose();
    this.ctxRef = ctx;
    this.phase = "flight";
    this.t = 0;
    this.phaseT = 0;
    this.emit = 0;
    this.volley = 0;
    const inp = ctx.input;
    this.pipePos = v3Add(inp.bookCenter, v3Scale(inp.bookUp, 14));
    this.rim = v3Add(this.pipePos, v3Add(v3Scale(inp.bookUp, 3), v3Scale(inp.bookRight, -3)));
    this.root = makeNode(ctx.root, "PipeEnding");
    const wood = endingMat(ctx.glowBase, ENDING_COLORS.briar);
    const dark = endingMat(ctx.glowBase, ENDING_COLORS.briarDark);
    const hot = endingMat(ctx.glowBase, ENDING_COLORS.ember);
    this.mats.push(wood, dark, hot);
    this.pipeNode = makeNode(this.root, "Pipe");
    setPartPose(this.pipeNode, this.pipePos, null, null, true);
    makePart(this.pipeNode, "Bowl", "sphere", wood, v3(-3, 0, 0), v3(4, 4, 4));
    makePart(this.pipeNode, "Stem", "cylinder", dark, v3(4, -1, 0), v3(1, 9, 1));
    this.ember = makePart(this.pipeNode, "Ember", "sphere", hot, v3(-3, 2.2, 0), v3(2.6, 0.6, 2.6));
    setPartEnabled(this.pipeNode, false);
    this.buildWisp(ctx);
    this.micCueShown = false;
    this.wispLevel = 0;
    ctx.breath.reset();
    ctx.breath.setTarget(this.rim);
    ctx.say("A bird brings a pipe.", false);
    ctx.playSound({ type: "bird_call" });
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  /** The blow phase is the only time the breath sensor (and so the microphone) listens. */
  private enterBlow(ctx: EndingContext): void {
    this.enter("blow");
    ctx.breath.reset();
    ctx.breath.setListening(true);
    this.maybeMicCue(ctx);
  }

  /** Mic missing or failed: one calm line pointing at the pinch fallback (once per blow). */
  private maybeMicCue(ctx: EndingContext): void {
    if (this.micCueShown) return;
    const st = ctx.breath.micState;
    if (st === "failed" || st === "missing") {
      this.micCueShown = true;
      ctx.say("Mic unavailable \u2014 pinch and hold near the pipe.", true);
    }
  }

  private buildWisp(ctx: EndingContext): void {
    this.wispMat = endingMat(ctx.glowBase, ENDING_COLORS.smoke);
    this.haloMat = endingMat(ctx.glowBase, ENDING_COLORS.ember);
    this.mats.push(this.wispMat, this.haloMat);
    this.wispFil = makePart(this.root, "WispFilament", "cylinder", this.wispMat, this.rim, v3(0.25, 1, 0.25));
    this.wispCurl = [];
    for (let k = 0; k < 3; k++) this.wispCurl.push(makePart(this.root, "WispCurl" + k, "sphere", this.wispMat, this.rim, v3(0.5, 0.5, 0.5)));
    this.wispHalo = makePart(this.root, "WispHalo", "sphere", this.haloMat, this.rim, v3(2, 0.8, 2));
    this.setWispEnabled(false);
  }

  private setWispEnabled(on: boolean): void {
    setPartEnabled(this.wispFil, on);
    for (const c of this.wispCurl) setPartEnabled(c, on);
    setPartEnabled(this.wispHalo, on);
  }

  /** Height, curl sway, scale and glow follow ctx.breath.liveLevel (ember shimmer at rest). */
  private updateWisp(dt: number, ctx: EndingContext): void {
    const on = this.phase === "blow" || (this.phase === "flight" && this.t / FLIGHT_SEC > 0.3);
    this.setWispEnabled(on);
    if (!on) return;
    const target = this.phase === "blow" ? clamp01(ctx.breath.liveLevel) : 0;
    this.wispLevel += (target - this.wispLevel) * (1 - Math.exp(-dt * (target > this.wispLevel ? 18 : 4)));
    const L = this.wispLevel;
    const i = ctx.input;
    const shimmer = 0.5 + 0.5 * Math.sin(this.t * 5.3) * Math.sin(this.t * 2.1 + 1);
    const h = 1.2 + 6.5 * L;
    const sway = (0.4 + 1.6 * L) * Math.sin(this.t * (1.4 + 2.2 * L));
    const swayZ = (0.3 + 1.0 * L) * Math.cos(this.t * (1.1 + 1.7 * L));
    const lean = v3Add(v3Scale(i.bookRight, sway * 0.5), v3Scale(i.bookForward, swayZ * 0.5));
    setPartPose(this.wispFil, v3Add(v3Add(this.rim, v3Scale(i.bookUp, h * 0.5)), lean), v3(0.18 + 0.2 * L, h, 0.18 + 0.2 * L), null, true);
    for (let k = 0; k < this.wispCurl.length; k++) {
      const f = (k + 1) / this.wispCurl.length;
      const a = this.t * (1.8 + 2.5 * L) + k * 2.1;
      const r = (0.3 + 1.2 * L) * f;
      const p = v3Add(
        v3Add(this.rim, v3Scale(i.bookUp, h * (0.85 + 0.25 * f))),
        v3Add(v3Scale(i.bookRight, Math.cos(a) * r + sway * f), v3Scale(i.bookForward, Math.sin(a) * r + swayZ * f))
      );
      const sz = (0.35 + 0.9 * L) * (1.15 - 0.35 * f);
      setPartPose(this.wispCurl[k], p, v3(sz, sz, sz), null, true);
    }
    const hs = 1.6 + 2.2 * L + 0.2 * shimmer;
    setPartPose(this.wispHalo, v3Add(this.rim, v3Scale(i.bookUp, 0.3)), v3(hs, 0.6 + 0.8 * L, hs), null, true);
    setGlowK(this.wispMat, ENDING_COLORS.smoke, 0.25 + 0.75 * L);
    setGlowK(this.haloMat, ENDING_COLORS.ember, 0.18 + 0.12 * shimmer + 0.7 * L);
  }

  private flightPoint(ctx: EndingContext, k: number): { p: vec3; dir: vec3 } {
    const i = ctx.input;
    const start = v3Add(v3Add(i.bookCenter, v3Scale(i.bookRight, -40)), v3Scale(i.bookUp, 30));
    const end = v3Add(this.pipePos, v3Scale(i.bookUp, 8));
    const mid = v3Add(v3Add(i.bookCenter, v3Scale(i.bookUp, 50)), v3Scale(i.bookRight, 10));
    const a = 1 - k;
    const p = v3Add(v3Add(v3Scale(start, a * a), v3Scale(mid, 2 * a * k)), v3Scale(end, k * k));
    const dir = v3Add(v3Scale(v3Sub(mid, start), 2 * a), v3Scale(v3Sub(end, mid), 2 * k));
    return { p, dir };
  }

  private spawnRing(ctx: EndingContext, strength: number): void {
    if (this.rings.length >= MAX_RINGS) {
      const old = this.rings.shift();
      if (old) safeDestroy(old.obj);
    }
    const size = 1.5 + strength * 1.5;
    const mat = endingMat(ctx.glowBase, ENDING_COLORS.smoke);
    this.mats.push(mat);
    const obj = makePart(this.root, "Smoke", "ring", mat, this.rim, v3(size, size, size));
    this.rings.push({ obj, age: 0, life: 3.2, pos: this.rim, size });
  }

  private updateRings(dt: number, ctx: EndingContext): void {
    const up = ctx.input.bookUp;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.life) {
        safeDestroy(r.obj);
        this.rings.splice(i, 1);
        continue;
      }
      r.pos = v3Add(r.pos, v3Scale(up, 5 * dt));
      const s = r.size * (1 + r.age * 0.5) * (1 - 0.5 * smoothstep(0.6, 1, r.age / r.life));
      setPartPose(r.obj, r.pos, v3(s, s, s), null, true);
    }
  }

  update(dt: number, ctx: EndingContext): void {
    this.t += dt;
    this.phaseT += dt;
    const i = ctx.input;
    if (this.phase === "flight") {
      const k = clamp01(this.t / FLIGHT_SEC);
      const f = this.flightPoint(ctx, k);
      ctx.bird.setPose(f.p, f.dir, dt, 4, 0);
      if (k > 0.3) setPartEnabled(this.pipeNode, true);
      if (k >= 1) {
        this.enterBlow(ctx);
        ctx.say("Blow across the bowl.", false);
      }
    } else {
      const wob = Math.sin(this.t * 1.3) * 1.5;
      ctx.bird.setPose(v3Add(this.pipePos, v3Add(v3Scale(i.bookUp, 9 + wob), v3Scale(i.bookRight, 6))), v3Scale(i.bookRight, -1), dt, 2, 0);
    }

    if (this.phase === "blow") {
      this.maybeMicCue(ctx);
      const str = ctx.breath.strength;
      if (ctx.breath.blowing && str > 0.12) {
        this.emit += dt * (0.8 + str * 3.5);
        if (this.emit >= 1) {
          this.emit -= 1;
          this.spawnRing(ctx, str);
          ctx.playSound({ type: "blow", worldPos: this.rim, intensity: str });
        }
      }
      if (ctx.breath.completed) this.beginSmoke(ctx);
    } else if (this.phase === "smoke") {
      if (this.volley > 0) {
        this.volleyT += dt;
        if (this.volleyT > 0.22) {
          this.volleyT = 0;
          this.volley--;
          this.spawnRing(ctx, 0.8);
        }
      }
      if (this.phaseT > 2.8 && this.volley <= 0) {
        this.enter("credits");
        ctx.credits.start("smoke", i);
      }
    } else if (this.phase === "credits") {
      if (ctx.credits.isDone()) {
        this.enter("choice");
        ctx.choice.show(i);
      }
    }
    this.updateRings(dt, ctx);
    this.updateWisp(dt, ctx);
  }

  private beginSmoke(ctx: EndingContext): void {
    this.enter("smoke");
    ctx.breath.setListening(false);
    this.volley = 10;
    this.volleyT = 0;
    ctx.playSound({ type: "chord" });
    ctx.playSound({ type: "complete" });
    ctx.say("Ceci n'est pas une pipe. Behind the painting: credits.", false);
  }

  getPhase(): string {
    return this.phase;
  }

  /** Debug / tests: skip ahead one step (flight -> blow -> smoke). */
  triggerAction(): void {
    const ctx = this.ctxRef;
    if (!ctx) return;
    if (this.phase === "flight") {
      this.t = FLIGHT_SEC;
      this.enterBlow(ctx);
      setPartEnabled(this.pipeNode, true);
    } else if (this.phase === "blow") {
      this.beginSmoke(ctx);
    }
  }

  dispose(): void {
    for (const r of this.rings) safeDestroy(r.obj);
    this.rings = [];
    safeDestroy(this.root);
    this.root = null;
    this.pipeNode = null;
    this.ember = null;
    this.wispFil = null;
    this.wispCurl = [];
    this.wispHalo = null;
    this.wispMat = null;
    this.haloMat = null;
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    if (this.ctxRef) {
      try {
        this.ctxRef.breath.setListening(false);
      } catch (e) {
        // already disposed
      }
    }
    this.ctxRef = null;
  }
}
