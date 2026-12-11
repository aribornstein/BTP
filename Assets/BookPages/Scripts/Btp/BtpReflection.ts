/**
 * BtpReflection — spread II, The Treachery of Reflection (plain TS, not a @component).
 *
 * Jo's props on the framed book, laid out as in the storyboard (scene.js reflection()):
 *   - two green apples that slide together, one per page (left one strikes the brass stop),
 *   - the brass stop on the left page's rail, which swings clear once the bird lands on its
 *     reflection,
 *   - the hinged silver mirror on the right page, aimed by turning it: it shows the bowler, the
 *     stop (whose reflection a hand cannot touch) or the bird at the gutter, by its angle. A
 *     shimmer on the glass warms as it nears the angle the step wants; a hand near the glass
 *     meets its own reflection there, stopped at the surface,
 *   - the bird waiting at the gutter: found by the mirror it flies into the glass and rides the
 *     reflection; turned back to the stop it lands on it and the real stop swings clear,
 *   - a bowler on the left page, and a thread between the twin apples while one is moved.
 * Solved: the bird flies out of the mirror with a shard of it (the keepsake for spread III).
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { APPLE_STOP, mirrorAt } from "./BtpEngine";
import type { BtpActionId, Derived, ReflectionDerived, ReflectionState, SpreadState } from "./BtpEngine";
import { PaperTheatreStage } from "./BtpDiorama";
import { PALETTE } from "./BtpLightRig";
import { BRASS, CUE, IVORY, WARM, dim, meshObject, setGlow, setGlowK, unitBox, unitRing, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, findChild, lerp } from "./BtpViewBase";

const ART_BRIGHTNESS = 0.62;
const APPLE_Y = 279;
const LEFT_APPLE_X = 239;
const LEFT_APPLE_SPAN = 148;
const RIGHT_APPLE_X = 809;
const RIGHT_APPLE_SPAN = 146;
const STOP_X = 133;
const STOP_Y = 306;
const MIRROR_X = 600;
const MIRROR_Y = 300;
/** Hand travel (cm) for the mirror's whole swing: long enough to aim it between the three things
 *  it can show, short enough to sweep in one reach. */
const MIRROR_SPAN_CM = 10;
/** The pane turns this far on its hinge over the whole swing. */
const MIRROR_MAX_DEG = 70;
/** The detent the step wants clicks within this of its angle (the engine shows it a little wider). */
const MIRROR_SNAP = 0.05;
/** How far either side of an angle a reflection fades in, and the shimmer starts to warm. */
const SIGHT_FADE = 0.14;
const SHIMMER_FADE = 0.3;
/** A hand nearer the glass than this (cm, x the prop scale) sees itself reflected. */
const HAND_SEEN_CM = 9;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const LATCH_SPAN = 39;
const GUTTER = { x: 450, y: 508 };
/** The painted left face (page art), which the left apple covers until the spread is solved. */
const LEFT_FACE = { x: 227, y: 290 };
const SHARD_AT = { x: 450, y: 545 };
const BOWLER = { x: 330, y: 480 };
/** The mirror's oval centre, in Jo's prop units (cm at her 12 cm page). */
const OVAL_LOCAL = new vec3(0.2, 2.7, 0.3);

export class BtpReflection extends BtpViewBase implements BtpSpreadView {
  private applePrefab: ObjectPrefab | null = null;
  private latchPrefab: ObjectPrefab | null = null;
  private mirrorPrefab: ObjectPrefab | null = null;
  private dovePrefab: ObjectPrefab | null = null;
  private shardPrefab: ObjectPrefab | null = null;
  private bowlerPrefab: ObjectPrefab | null = null;

  private leftApple!: Piece;
  private rightApple!: Piece;
  private stop!: Piece;
  private mirror!: Piece;
  private ovalPivot: Transform | null = null;
  private ovalRest: quat = quat.quatIdentity();
  private ghostLatch!: Piece;
  private ghostBowler!: Piece;
  private bowlerVis = 0;
  private handTr!: Transform;
  private handMat: Material | null = null;
  private handPts: vec3[] = [];
  private handVis = 0;
  private appleLinkTr!: Transform;
  private appleLinkMat: Material | null = null;
  private appleLinkVis = 0;
  private bird!: Piece;
  private shard!: Piece;
  private bowler!: Piece;
  private linkTr!: Transform;
  private linkMat: Material | null = null;
  private haloTr!: Transform;
  private haloMat: Material | null = null;

  private appleVis = 0;
  private mirrorVis = 0;
  /** The bird as last drawn (book coordinates, z = height in cm), so a release glides instead of jumping. */
  private birdPos: vec3 | null = null;
  private birdRot: quat | null = null;
  private birdScale = 0;
  private knobTr!: Transform;
  private knobMat: Material | null = null;
  private glintTr!: Transform;
  private glintMat: Material | null = null;
  private stopVis = 0;
  private ghostVis = 0;
  private celebrateT = -1;
  private glowBaseRef: Material | null = null;
  private stage: PaperTheatreStage | null = null;
  private danger = 0;
  private failReason: string | null = null;
  private silverMat: Material | null = null;
  private silverTr!: Transform;
  private holeMat: Material | null = null;
  private holeTr!: Transform;
  private headMat: Material | null = null;
  private headTr!: Transform;
  private solvedVis = 0;
  private faceRingVis = 0;
  /** Solve payoff: a gilt ring around the revealed left face, and the right apple pressed home. */
  private faceRingMat: Material | null = null;
  private faceRingTr!: Transform;

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpReflection");
    this.glowBaseRef = glowBase;
    this.applePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/green-apple.glb"));
    this.latchPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/brass-rail-latch.glb"));
    this.mirrorPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/silver-hinge-mirror.glb"));
    this.dovePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/ivory-dove3d.glb"));
    this.shardPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/broken-silver-shard.glb"));
    this.bowlerPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/charcoal-bowler.glb"));
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    this.buildPageArt(() => requireAsset("../../Textures/BtpReflectionArt.png"));
    this.buildStage();
    this.leftApple = this.piece("LeftApple", this.root, 0.15);
    this.rightApple = this.piece("RightApple", this.root, 0.2);
    this.joProp(this.applePrefab, this.leftApple.obj, 0.45);
    this.joProp(this.applePrefab, this.rightApple.obj, 0.45);
    this.stop = this.piece("BrassStop", this.root, 0.3);
    this.joProp(this.latchPrefab, this.stop.obj, 0.45);
    this.mirror = this.piece("HingedMirror", this.root, 0.35);
    const m = this.joProp(this.mirrorPrefab, this.mirror.obj, 0.4);
    const pivot = m ? findChild(m, "Pivot - rotating silver oval") : null;
    if (pivot) {
      this.ovalPivot = pivot.getTransform();
      this.ovalRest = this.ovalPivot.getLocalRotation();
    }
    // The mirror's knob lights once it stands open; a glint crosses the glass while the apple
    // waits at the stop and the reflection is still faint (storyboard).
    this.knobMat = this.glow(dim(WARM, 0));
    this.knobTr = meshObject("MirrorKnob", this.root, unitSphere(), this.knobMat).getTransform();
    this.glintMat = this.glow(dim(WARM, 0));
    this.glintTr = meshObject("MirrorGlint", this.root, unitBox(), this.glintMat).getTransform();
    this.ghostLatch = this.piece("ReflectedStop", this.root, 0);
    this.joProp(this.latchPrefab, this.ghostLatch.obj, 0.8);
    this.ghostBowler = this.piece("ReflectedBowler", this.root, 0);
    this.joProp(this.bowlerPrefab, this.ghostBowler.obj, 0.6);
    // The hand's own reflection, stopped at the glass.
    this.handMat = this.glow(dim(IVORY, 0));
    this.handTr = meshObject("ReflectedHand", this.root, unitSphere(), this.handMat).getTransform();
    // The thread between the twin apples (they move as one).
    this.appleLinkMat = this.glow(dim(WARM, 0));
    this.appleLinkTr = meshObject("AppleThread", this.root, unitBox(), this.appleLinkMat).getTransform();
    this.bird = this.piece("Bird", this.root, 0.5);
    this.joProp(this.dovePrefab, this.bird.obj, 0.45);
    this.shard = this.piece("MirrorShard", this.root, 0);
    this.joProp(this.shardPrefab, this.shard.obj, 0.7);
    this.bowler = this.piece("Bowler", this.root, 0.4);
    this.joProp(this.bowlerPrefab, this.bowler.obj, 0.3);
    // The link of light from the reflected stop to the real one, and a halo for drops / reveals.
    this.linkMat = this.glow(dim(WARM, 0));
    this.linkTr = meshObject("ReflectionLink", this.root, unitBox(), this.linkMat).getTransform();
    this.haloMat = this.glow(dim(CUE, 0));
    this.haloTr = meshObject("SeatHalo", this.root, unitSphere(), this.haloMat).getTransform();
    this.holeMat = this.glow(dim(PALETTE.MAGRITTE_SKY, 0));
    this.holeTr = meshObject("SkyHole", this.root, unitSphere(), this.holeMat).getTransform();
    this.headMat = this.glow(dim(PALETTE.GILT, 0));
    this.headTr = meshObject("BackOfHead", this.root, unitSphere(), this.headMat).getTransform();
    this.faceRingMat = this.glow(dim(BRASS, 0));
    this.faceRingTr = meshObject("FaceRing", this.root, unitRing(), this.faceRingMat).getTransform();
    this.silverMat = this.glow(dim(IVORY, 0));
    this.silverTr = meshObject("GlassSilver", this.root, unitSphere(), this.silverMat).getTransform();
  }

  /**
   * Paper-theatre salon: the gilt oval behind the mirror. No painted faces, and nothing upright
   * over the right page, stand here: the spread is about hiding one face and revealing the other,
   * so the only faces are the two on the pages, under the apples.
   */
  private buildStage(): void {
    try {
      const st = new PaperTheatreStage(this.root, this.glowBaseRef);
      const joy = (load: () => Asset): (() => Asset | null) => () => {
        try {
          return load();
        } catch (e) {
          return null;
        }
      };
      const lay = (name: string, depthCm: number, w: number, h: number, ox: number, oy: number, tint: vec4, tex: () => Asset | null) =>
        st.addLayer({ name, depthCm, widthFrac: w, heightFrac: h, offsetX: ox, offsetY: oy, tint, alpha: ART_BRIGHTNESS, texLoader: tex, parallaxGain: 1 });
      lay("GiltOvalMirror", 2.2, 0.26, 0.5, 0.17, 0, PALETTE.GILT, joy(() => requireAsset("../../Textures/Joy/02_Reflection/Elements/silver-mirror-open.png") as Asset));
      // A shadow pool beside the right apple (warm sun from the left).
      st.addCutoutMask("ApplePoolShadow", RIGHT_APPLE_X + 40, APPLE_Y + 50, 0.2, 0.08, new vec4(0.12, 0.1, 0.16, 1));
      this.stage = st;
    } catch (e) {
      print("[BtpReflection] stage unavailable: " + e);
      this.stage = null;
    }
  }

  /** Danger 0..1 from the controller; >= 0.6 silvers the glass and shivers the rim (mirror_shattered). */
  setPeril(danger: number, failReason: string | null): void {
    this.danger = danger;
    this.failReason = failReason;
  }

  reset(): void {
    super.reset();
    this.appleVis = 0;
    this.mirrorVis = 0;
    this.stopVis = 0;
    this.ghostVis = 0;
    this.bowlerVis = 0;
    this.handVis = 0;
    this.appleLinkVis = 0;
    this.handPts = [];
    this.celebrateT = -1;
    this.solvedVis = 0;
    this.faceRingVis = 0;
    this.danger = 0;
    this.failReason = null;
  }

  setVisible(on: boolean): void {
    super.setVisible(on);
    if (this.stage) this.stage.setVisible(on);
  }

  destroy(): void {
    if (this.stage) this.stage.destroy();
    this.stage = null;
    super.destroy();
  }

  /** Hands near the book this frame (the controller's hover points): one near the glass meets
   *  its reflection there. */
  reach(points: vec3[]): void {
    this.handPts = points;
  }

  // ------------------------------------------------------------------ positions

  private leftAppleX(a: number): number {
    return LEFT_APPLE_X - LEFT_APPLE_SPAN * a;
  }

  private rightAppleX(a: number): number {
    return RIGHT_APPLE_X - RIGHT_APPLE_SPAN * a;
  }

  /** The mirror's oval centre (world), the bird's seat: it swings with the oval on its hinge. */
  private ovalWorld(): vec3 {
    const rest = this.mirror.tr.getWorldTransform().multiplyPoint(OVAL_LOCAL);
    const p = this.ovalPivot;
    if (!p) return rest;
    const at = p.getWorldPosition();
    return at.add(this.ovalSwing().multiplyVec3(rest.sub(at)));
  }

  /** The pane's turn from its rest pose (world): a turn about the pivot's local Y, in its parent's frame. */
  private ovalSwing(): quat {
    const p = this.ovalPivot;
    if (!p) return quat.quatIdentity();
    const parent = p.getWorldRotation().multiply(p.getLocalRotation().invert());
    return parent.multiply(p.getLocalRotation().multiply(this.ovalRest.invert())).multiply(parent.invert());
  }

  /** 1 at the angle that shows `at`, fading to 0 `fade` either side. */
  private near(at: number, fade: number): number {
    return clamp01(1 - Math.abs(this.mirrorVis - at) / fade);
  }

  // ------------------------------------------------------------------ handles

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built) return [];
    const s = state as ReflectionState;
    const d = derived as ReflectionDerived;
    const J = this.joScale(f);
    // Solved: everything locks, the glass stays open.
    if (d.solved) return [];
    const out: BtpHandle[] = [];
    const up = f.normal.uniformScale(1.6 * J);
    // Reaching the brass stop is the step: a detent there (a click, not a refusal) while it stands.
    const appleSnaps = s.stop ? undefined : [{ to: APPLE_STOP, within: 0.08 }];
    out.push({
      key: "left-apple", id: "apple", kind: "slide", grab: this.leftApple.tr.getWorldPosition().add(up),
      radiusCm: 2.2 * J, value: s.apple, axis: "x", span: LEFT_APPLE_SPAN, sign: -1, snaps: appleSnaps,
    });
    out.push({
      key: "right-apple", id: "apple", kind: "slide", grab: this.rightApple.tr.getWorldPosition().add(up),
      radiusCm: 2.2 * J, value: s.apple, axis: "x", span: RIGHT_APPLE_SPAN, sign: -1, snaps: appleSnaps,
    });
    // The stop has swung clear: only the apples are left, to slide on past it (reveal the left
    // face, conceal the right).
    if (s.stop) return out;
    // The mirror is aimed. One detent: the angle the step wants (the bird at the spine, then the
    // stop once the bird is in the glass); the other sights just come and go as it turns.
    const mirror = {
      key: "mirror", id: "mirror" as BtpActionId, kind: "slide" as const, value: s.mirror, axis: "x" as const,
      span: MIRROR_SPAN_CM / f.cmPerUnitX, sign: 1, verb: "turn",
      snaps: [{ to: mirrorAt(s.bird === "mirror" ? "stop" : "gutter"), within: MIRROR_SNAP }],
    };
    if (d.latchVisible) {
      // The reflected stop: the hand meets glass (the engine says so). The mirror still turns,
      // from its frame's foot, clear of the glass.
      out.push({
        key: "latch", id: "latch", kind: "slide", grab: this.ovalWorld().add(f.towardReader.uniformScale(0.8 * J)).add(f.normal.uniformScale(1.6 * J)), radiusCm: 1.1 * J, value: 0,
        axis: "y", span: LATCH_SPAN, sign: 1,
      });
      out.push({ ...mirror, grab: this.mirror.tr.getWorldPosition().add(f.normal.uniformScale(0.6 * J)), radiusCm: 3 * J, pickWeight: 1.6 });
    } else {
      out.push({ ...mirror, grab: this.ovalWorld().add(f.towardReader.uniformScale(0.8 * J)), radiusCm: 3 * J });
    }
    return out;
  }

  probe(point: vec3, state: SpreadState, _derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null {
    const f = this.frame;
    const s = state as ReflectionState;
    if (!f || !this.built || s.stop) return null;
    // The real stop, or its reflection: reaching for it lets the engine explain.
    const near = Math.max(3, 2.2 * this.joScale(f));
    if (point.distance(this.stop.tr.getWorldPosition()) < near || point.distance(this.ovalWorld()) < near) {
      return { key: "latch", action: { id: "latch", value: 0.5 } };
    }
    return null;
  }

  /** Nothing is carried on this spread: the bird goes where the mirror looks. */
  inSeat(_id: BtpActionId, _book: vec3): boolean {
    return false;
  }

  celebrate(): void {
    this.celebrateT = 0;
  }

  beatSource(i: number): vec3 | null {
    if (!this.built) return null;
    if (i === 0) return this.leftApple.tr.getWorldPosition();
    if (i === 1) return this.ovalWorld();
    if (i === 2) return this.stop.tr.getWorldPosition();
    if (i === 3) return this.rightApple.tr.getWorldPosition();
    return null;
  }

  // ------------------------------------------------------------------ per frame

  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void {
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as ReflectionState;
    const d = derived as ReflectionDerived;
    const snap = this.tick(dt);
    const J = this.joScale(f);
    const ease = (rate: number) => (snap ? 1 : 1 - Math.exp(-rate * dt));
    const held = this.heldId(drag);
    this.appleVis = lerp(this.appleVis, s.apple, held === "apple" ? 1 : ease(14));
    // The glass stays shut until the apple has been cleared to the stop.
    const mirrorWant = s.apple >= APPLE_STOP - 0.08 || d.solved ? s.mirror : 0;
    this.mirrorVis = lerp(this.mirrorVis, mirrorWant, held === "mirror" ? 1 : ease(12));
    this.stopVis = lerp(this.stopVis, s.stop ? 1 : 0, ease(4));
    // What the glass shows follows its angle: the stop's reflection (faint while its catch is
    // hidden behind the rail), the bowler's.
    const stopSeen = s.stop ? 0 : this.near(mirrorAt("stop"), SIGHT_FADE) * (s.apple >= 0.32 ? 1 : 0.4);
    this.ghostVis = lerp(this.ghostVis, stopSeen, ease(10));
    this.bowlerVis = lerp(this.bowlerVis, this.near(mirrorAt("bowler"), SIGHT_FADE), ease(10));
    if (this.celebrateT >= 0) this.celebrateT += dt;

    // Static: posed only while it fades in or after a re-frame.
    if (this.layoutDirty) this.layoutPageArt(f, ART_BRIGHTNESS);
    if (this.stage) {
      this.stage.layout(f, this.reveal);
      this.stage.setPeril(this.danger, this.time);
    }
    const stand = this.standing(f);
    const at = (x: number, y: number, h: number) => f.toWorld(x, y, h);

    // Apples: the left one rests against the stop until the stop swings clear.
    const atStop = !s.stop && s.apple >= 0.32;
    const nudge = this.shake("left-apple", 0.25 * J) + this.shake("right-apple", 0.25 * J);
    this.pose(this.leftApple, at(this.leftAppleX(this.appleVis), APPLE_Y, 0).add(f.right.uniformScale(nudge)), stand, J);
    // Solved: the right apple presses home over the right face (a small settle).
    const press = this.celebrateT >= 0 && d.solved ? 1 + 0.12 * Math.sin(Math.PI * clamp01(this.celebrateT / 0.5)) : 1;
    this.pose(this.rightApple, at(this.rightAppleX(this.appleVis), APPLE_Y, 0).add(f.right.uniformScale(nudge)), stand, J * press);
    this.layoutFaceRing(f, d.solved, J, ease(4));

    // The brass stop swings clear (a quarter turn about the page normal) once the bird lands.
    const swing = quat.angleAxis((-88 * Math.PI) / 180 * this.stopVis, f.normal);
    const glowStop = atStop ? 1.15 : 1;
    this.pose(this.stop, at(STOP_X, STOP_Y, 0), swing.multiply(stand), J * glowStop);

    // The mirror: Jo's oval swings open on its hinge (local Y).
    this.pose(this.mirror, at(MIRROR_X, MIRROR_Y, 0).add(f.right.uniformScale(this.shake("mirror", 0.2 * J))), stand, J);
    if (this.ovalPivot) {
      const a = (-MIRROR_MAX_DEG * Math.PI) / 180 * this.mirrorVis;
      this.ovalPivot.setLocalRotation(quat.angleAxis(a, vec3.up()).multiply(this.ovalRest));
    }

    // The reflected stop floats in the glass, turned half about the page normal (a cheap stand-in
    // for a reflection: the stop is near-symmetric), only while it can be seen.
    const oval = this.ovalWorld();
    const halfTurn = quat.angleAxis(Math.PI, f.normal).multiply(stand);
    const ghostAt = oval.add(f.towardReader.uniformScale(0.4 * J)).add(f.normal.uniformScale(this.shake("latch", 0.15 * J)));
    this.ghostLatch.tr.setWorldPosition(ghostAt);
    this.ghostLatch.tr.setWorldRotation(halfTurn);
    this.ghostLatch.tr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, 0.5 * J * this.ghostVis)));

    // Knob and glint on the swinging glass.
    const knob = oval.add(f.right.uniformScale(1.4 * J)).add(f.normal.uniformScale(1.2 * J));
    this.knobTr.setWorldPosition(knob);
    this.knobTr.setWorldScale(vec3.one().uniformScale(0.45 * J));
    setGlowK(this.knobMat, WARM, d.aim ? 0.7 : 0.12);
    // Warmer, colder: the shimmer brightens as the mirror nears the angle the step wants (the
    // bird at the spine, then the stop with the bird inside), and is gone once the stop is clear.
    const wantAt = mirrorAt(s.bird === "mirror" ? "stop" : "gutter");
    const warmth = s.stop || s.apple < 0.32 ? 0 : this.near(wantAt, SHIMMER_FADE);
    const glint = warmth > 0 ? 0.15 + 0.65 * warmth * warmth : 0;
    this.glintTr.setWorldPosition(oval.add(f.towardReader.uniformScale(0.5 * J)).add(f.right.uniformScale(0.5 * J)));
    this.glintTr.setWorldRotation(quat.angleAxis(0.6 + 0.3 * Math.sin(this.time * 2), f.normal).multiply(stand));
    this.glintTr.setWorldScale(glint > 0 ? new vec3(1.6 * J, 0.15 * J, 0.15 * J) : vec3.one().uniformScale(1e-4));
    setGlowK(this.glintMat, WARM, glint * (0.85 + 0.15 * Math.sin(this.time * 6)));

    // The bowler's reflection, when the mirror points at it.
    this.ghostBowler.tr.setWorldPosition(oval.add(f.towardReader.uniformScale(0.4 * J)));
    this.ghostBowler.tr.setWorldRotation(halfTurn);
    this.ghostBowler.tr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, 0.45 * J * this.bowlerVis)));

    this.layoutHand(f, oval, J, ease(10));
    this.layoutGlass(f, oval, J, stand, d.solved, ease(5));

    // The link of light: reflected stop -> real stop, while the reflection shows it.
    const linkK = s.stop ? 0.85 * (1 - this.stopVis) : d.latchVisible ? 0.62 : 0;
    this.layoutLink(this.linkTr, this.linkMat, f, ghostAt, this.stop.tr.getWorldPosition().add(f.normal.uniformScale(0.8 * J)), linkK);

    // The twin apples' thread: it lights while either is moved (they move as one), then fades.
    const movingApple = !!drag && drag.id === "apple";
    this.appleLinkVis = lerp(this.appleLinkVis, movingApple && !d.solved ? 0.5 : 0, ease(movingApple ? 12 : 3));
    const lift = f.normal.uniformScale(1.2 * J);
    this.layoutLink(this.appleLinkTr, this.appleLinkMat, f, this.leftApple.tr.getWorldPosition().add(lift),
      this.rightApple.tr.getWorldPosition().add(lift), this.appleLinkVis);

    // The bird: at the gutter, carried, inside the mirror, or flying out with a shard.
    this.layoutBird(f, s, d, drag, J, stand, oval, ease(12));

    // The bowler, a quiet prop on the left page.
    this.pose(this.bowler, at(BOWLER.x, BOWLER.y, 0), quat.angleAxis(0.5, f.normal).multiply(stand), J * 0.8);
    this.tock();
  }

  /**
   * The payoff on the pages: a gilt ring opens around the left face as it is revealed, flaring
   * once on the solve and then resting faintly.
   */
  private layoutFaceRing(f: BtpBookFrame, solved: boolean, J: number, k: number): void {
    const want = solved ? 1 : 0;
    const flare = this.celebrateT >= 0 && solved ? Math.max(0, 1 - this.celebrateT / 1.2) : 0;
    const v = (this.faceRingVis = lerp(this.faceRingVis, want, k));
    this.faceRingTr.setWorldPosition(f.toWorld(LEFT_FACE.x, LEFT_FACE.y, 0.1));
    this.faceRingTr.setWorldRotation(f.flatRot);
    this.faceRingTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, v * (2.4 + 0.4 * flare) * J)));
    setGlowK(this.faceRingMat, BRASS, v * (0.35 + 0.65 * flare));
  }

  /** Sky hole + Magritte back-of-head when solved; silvered glass and vermilion shiver in peril. */
  private layoutGlass(f: BtpBookFrame, oval: vec3, J: number, stand: quat, solved: boolean, k: number): void {
    this.solvedVis = lerp(this.solvedVis, solved ? 1 : 0, k);
    const sv = this.solvedVis;
    const front = oval.add(f.towardReader.uniformScale(0.15 * J));
    this.holeTr.setWorldPosition(front);
    this.holeTr.setWorldRotation(stand);
    this.holeTr.setWorldScale(new vec3(1.5 * J, 0.05 * J, 2.1 * J).uniformScale(Math.max(1e-4, sv)));
    setGlowK(this.holeMat, PALETTE.MAGRITTE_SKY, 0.8 * sv * (0.9 + 0.1 * Math.sin(this.time * 2)));
    this.headTr.setWorldPosition(front.add(f.towardReader.uniformScale(0.12 * J)).sub(f.normal.uniformScale(0.1 * J)));
    this.headTr.setWorldRotation(stand);
    this.headTr.setWorldScale(new vec3(0.8 * J, 0.05 * J, 1.0 * J).uniformScale(Math.max(1e-4, sv)));
    setGlowK(this.headMat, PALETTE.GILT, 0.04 * sv);
    const hot = this.danger >= 0.6 && !solved;
    const peril = hot ? clamp01((this.danger - 0.6) / 0.4) : 0;
    const shiver = hot ? 0.5 + 0.5 * Math.sin(this.time * 18) : 0;
    this.silverTr.setWorldPosition(oval.add(f.towardReader.uniformScale(0.3 * J)).add(f.right.uniformScale(0.12 * shiver * J * peril)));
    this.silverTr.setWorldRotation(stand);
    this.silverTr.setWorldScale(new vec3(1.6 * J, 0.04 * J, 2.2 * J).uniformScale(Math.max(1e-4, hot ? 1 : 0)));
    const rim = this.failReason === "mirror_shattered" ? 1 : 0.6;
    setGlowK(this.silverMat, hot ? PALETTE.VERMILION : IVORY, (0.25 + 0.4 * shiver) * peril * rim);
  }

  private layoutBird(f: BtpBookFrame, s: ReflectionState, d: ReflectionDerived, drag: BtpDragView | null,
    J: number, stand: quat, oval: vec3, k: number): void {
    const gutter = f.toWorld(GUTTER.x, GUTTER.y, 0);
    const carrying = !!drag && drag.id === "bird" && drag.moved && !!drag.carryWorld;
    let pos = gutter;
    let flight = -1;
    let rot = stand;
    let scale = J;
    let halo = 0;
    if (carrying) {
      pos = drag!.carryWorld as vec3;
      const book = f.toBook(pos);
      // The bird stays in the hand for the whole carry; over the glass the halo says it would
      // land (it flies in only when let go). The engine's own test, so halo and seat agree.
      if (d.latchVisible && this.inSeat("bird", book)) halo = 0.7;
    } else if (s.bird === "mirror") {
      const t = this.celebrateT < 0 ? 0 : Math.min(1, this.celebrateT / 1.6);
      // Inside the glass: small and turned; when solved it flies back out to the gutter.
      const k = t * t * (3 - 2 * t);
      flight = d.solved && this.celebrateT >= 0 ? k : -1;
      pos = vec3.lerp(oval.add(f.towardReader.uniformScale(0.2 * J)), gutter, k).add(f.normal.uniformScale(Math.sin(Math.PI * k) * 3 * J));
      rot = quat.slerp(quat.angleAxis(Math.PI, f.normal).multiply(stand), stand, k);
      scale = lerp(0.5, 1, k) * J;
    }
    // Let go: it glides from the fingers into the glass (small and turned) or back to the gutter,
    // instead of appearing there. In the hand and during the solve flight it follows exactly.
    const follow = carrying || flight >= 0 || !this.birdPos;
    // In book coordinates, so a resting bird rides with the tracked page instead of trailing it.
    const pb = f.toBook(pos);
    this.birdPos = follow ? pb : vec3.lerp(this.birdPos!, pb, k);
    // The turn eases only while it glides; at rest it takes the pose exactly, so it never lags a
    // tracked page (the rotation is in world space, the glide in book space).
    const gliding = !follow && this.birdPos!.distance(pb) > 0.5;
    this.birdRot = !gliding || !this.birdRot ? rot : quat.slerp(this.birdRot, rot, k);
    this.birdScale = follow ? scale : lerp(this.birdScale, scale, k);
    const at = f.toWorld(this.birdPos.x, this.birdPos.y, this.birdPos.z);
    this.pose(this.bird, at, this.carryLean("bird", at, carrying).multiply(this.birdRot), this.birdScale);
    // The shard of mirror rides out beside the bird (storyboard: offset -20, +26 book units) and
    // settles at the gutter as the flight ends: spread III's keepsake leaves with it.
    const home = f.toWorld(SHARD_AT.x, SHARD_AT.y, 0);
    let shardAt = home;
    let shardK = 0;
    if (flight >= 0) {
      const beside = pos.add(f.toWorld(-20, 26, 0).sub(f.toWorld(0, 0, 0)));
      shardAt = vec3.lerp(beside, home, flight * flight);
      shardK = Math.min(1, flight / 0.25);
    } else if (d.solved) {
      shardK = 1;
    }
    this.shard.tr.setWorldPosition(shardAt);
    this.shard.tr.setWorldRotation(quat.angleAxis(-0.4, f.normal).multiply(stand));
    // On solve the keepsake gleams: it swells a touch and breathes while it rests at the gutter.
    const gleam = d.solved && flight < 0 ? 1 + 0.08 * Math.sin(this.time * 4) : 1;
    this.shard.tr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, J * shardK * gleam)));
    // A halo at the seat while the bird would land.
    // Brass only over the glass when letting go would be taken (the book's socket agrees).
    const glowK = halo;
    this.haloTr.setWorldPosition(oval);
    this.haloTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, glowK > 0 ? 2.2 * J : 0)));
    // Brass, like the book's seat ring: letting go here will be taken.
    setGlowK(this.haloMat, BRASS, glowK * 0.5);
  }

  private layoutLink(tr: Transform, mat: Material | null, f: BtpBookFrame, a: vec3, b: vec3, k: number): void {
    const along = b.sub(a);
    const len = along.length;
    if (k <= 0.01 || len < 1e-3) {
      tr.setWorldScale(vec3.one().uniformScale(1e-4));
      return;
    }
    tr.setWorldPosition(a.add(b).uniformScale(0.5));
    tr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
    const w = Math.max(0.12, 0.08 * f.propScale);
    tr.setWorldScale(new vec3(w, w, len));
    setGlowK(mat, WARM, k * (0.7 + 0.3 * Math.sin(this.time * 4)));
  }

  /**
   * A hand near the glass sees its fingertip reflected: mirrored across the pane, held just
   * behind the surface (it cannot come through) and within the oval. Brighter the nearer it is.
   */
  private layoutHand(f: BtpBookFrame, oval: vec3, J: number, k: number): void {
    const n = this.ovalSwing().multiplyVec3(f.towardReader).normalize();
    let best: vec3 | null = null;
    let bestD = HAND_SEEN_CM * J;
    for (const p of this.handPts) {
      const dd = p.distance(oval);
      if (dd < bestD && p.sub(oval).dot(n) > 0) {
        best = p;
        bestD = dd;
      }
    }
    const want = best ? clamp01(1 - bestD / (HAND_SEEN_CM * J)) : 0;
    this.handVis = lerp(this.handVis, want, k);
    if (this.handVis < 0.02) {
      this.handTr.setWorldScale(vec3.one().uniformScale(1e-4));
      setGlowK(this.handMat, IVORY, 0);
      return;
    }
    if (best) {
      const off = best.sub(oval);
      let planar = off.sub(n.uniformScale(off.dot(n)));
      const maxR = 1.5 * J;
      if (planar.length > maxR) planar = planar.normalize().uniformScale(maxR);
      this.handTr.setWorldPosition(oval.add(planar).sub(n.uniformScale(0.25 * J)));
    }
    this.handTr.setWorldScale(vec3.one().uniformScale(0.55 * J * (0.6 + 0.4 * this.handVis)));
    setGlowK(this.handMat, IVORY, 0.55 * this.handVis);
  }
}
