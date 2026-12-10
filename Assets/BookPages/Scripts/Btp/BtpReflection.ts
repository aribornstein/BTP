/**
 * BtpReflection — spread II, The Treachery of Reflection (plain TS, not a @component).
 *
 * Jo's props on the framed book, laid out as in the storyboard (scene.js reflection()):
 *   - two green apples that slide together, one per page (left one strikes the brass stop),
 *   - the brass stop on the left page's rail, which swings clear once the bird lands on its
 *     reflection,
 *   - the hinged silver mirror on the right page: swung open it shows the stop's reflection,
 *     which a hand cannot touch (only something that can live in a reflection: the bird),
 *   - the bird waiting at the gutter, and a bowler on the left page.
 * Solved: the bird flies out of the mirror with a shard of it (the keepsake for spread III).
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { APPLE_STOP } from "./BtpEngine";
import type { BtpActionId, Derived, ReflectionDerived, ReflectionState, SpreadState } from "./BtpEngine";
import { BRASS, CUE, WARM, dim, meshObject, setGlow, unitBox, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, findChild, lerp } from "./BtpViewBase";

const ART_BRIGHTNESS = 0.45;
const APPLE_Y = 279;
const LEFT_APPLE_X = 239;
const LEFT_APPLE_SPAN = 148;
const RIGHT_APPLE_X = 809;
const RIGHT_APPLE_SPAN = 146;
const STOP_X = 133;
const STOP_Y = 306;
const MIRROR_X = 600;
const MIRROR_Y = 300;
/** By hand the mirror's swing takes a longer drag (cm for the whole 0..1), and it clicks fully
 *  open once past three quarters and fully shut near closed, so jitter cannot flicker it
 *  across the open threshold (0.78). */
/** A short push swings the pane: ~3 cm of hand travel reaches the open detent (9 cm was stiff). */
const MIRROR_SPAN_CM = 6;
const MIRROR_STOPS = [{ to: 1, within: 0.45 }, { to: 0, within: 0.2 }];
const MIRROR_MAX_DEG = 50;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const LATCH_SPAN = 39;
const GUTTER = { x: 450, y: 508 };
const SHARD_AT = { x: 450, y: 545 };
const BOWLER = { x: 330, y: 480 };
/** The mirror's oval centre, in Jo's prop units (cm at her 12 cm page). */
const OVAL_LOCAL = new vec3(0.2, 2.7, 0.3);
const SEAT_CM = 5;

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

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpReflection");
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
  }

  reset(): void {
    super.reset();
    this.appleVis = 0;
    this.mirrorVis = 0;
    this.stopVis = 0;
    this.ghostVis = 0;
    this.celebrateT = -1;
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
    // The swing is a turn about the pivot's local Y (in its parent's frame), applied to the rest pose.
    const parent = p.getWorldRotation().multiply(p.getLocalRotation().invert());
    const swing = parent.multiply(p.getLocalRotation().multiply(this.ovalRest.invert())).multiply(parent.invert());
    return at.add(swing.multiplyVec3(rest.sub(at)));
  }

  // ------------------------------------------------------------------ handles

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built) return [];
    const s = state as ReflectionState;
    const d = derived as ReflectionDerived;
    const J = this.joScale(f);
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
    if (s.stop) return out;
    const oval = this.ovalWorld().add(f.towardReader.uniformScale(0.8 * J));
    if (d.latchVisible && s.bird === "gutter") {
      // The reflected stop: the hand meets glass (the engine says so); the bird is what fits.
      out.push({
        key: "bird", id: "bird", kind: "carry", grab: this.bird.tr.getWorldPosition().add(f.normal.uniformScale(1 * J)),
        radiusCm: 2.2 * J, value: 0, target: this.ovalWorld(), seatUpright: true,
      });
      out.push({
        key: "latch", id: "latch", kind: "slide", grab: oval, radiusCm: 2 * J, value: 0,
        axis: "y", span: LATCH_SPAN, sign: 1, pickWeight: 1.6,
      });
      // The mirror still turns (as in the storyboard), from its frame's foot, clear of the glass.
      out.push({
        key: "mirror", id: "mirror", kind: "slide", grab: this.mirror.tr.getWorldPosition().add(f.normal.uniformScale(0.6 * J)),
        radiusCm: 2.6 * J, value: s.mirror, axis: "x", span: MIRROR_SPAN_CM / f.cmPerUnitX, sign: 1, snaps: MIRROR_STOPS, verb: "push right",
      });
    } else {
      out.push({
        key: "mirror", id: "mirror", kind: "slide", grab: oval, radiusCm: 3 * J, value: s.mirror,
        axis: "x", span: MIRROR_SPAN_CM / f.cmPerUnitX, sign: 1, snaps: MIRROR_STOPS, verb: "push right",
      });
      if (s.bird === "gutter") {
        out.push({
          key: "bird", id: "bird", kind: "carry", grab: this.bird.tr.getWorldPosition().add(f.normal.uniformScale(1 * J)),
          radiusCm: 2.2 * J, value: 0, target: this.ovalWorld(), seatUpright: true,
        });
      }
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

  inSeat(id: BtpActionId, book: vec3): boolean {
    const f = this.frame;
    if (!f || id !== "bird") return false;
    const seat = f.toBook(this.ovalWorld());
    // At most half way from the gutter: on a small book a 5 cm seat reached back to where the bird
    // waits, so the first nudge "carried" it into the glass and it never seemed to be in hand.
    const reach = Math.min(SEAT_CM * this.joScale(f), 0.5 * f.distanceCm(GUTTER.x, GUTTER.y, seat.x, seat.y));
    return f.distanceCm(book.x, book.y, seat.x, seat.y) <= reach;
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
    this.appleVis = lerp(this.appleVis, s.apple, ease(14));
    this.mirrorVis = lerp(this.mirrorVis, s.mirror, ease(12));
    this.stopVis = lerp(this.stopVis, s.stop ? 1 : 0, ease(4));
    // The reflection fades in as the mirror swings (storyboard: from 0.33 to 0.88), the stop's
    // image at 0.79 of the reveal, full once the latch can be seen in it.
    const reveal = clamp01((this.mirrorVis - 0.33) / 0.55);
    this.ghostVis = lerp(this.ghostVis, s.stop ? 0 : d.latchVisible ? 1 : 0.79 * reveal, ease(6));
    if (this.celebrateT >= 0) this.celebrateT += dt;

    this.layoutPageArt(f, ART_BRIGHTNESS);
    const stand = this.standing(f);
    const at = (x: number, y: number, h: number) => f.toWorld(x, y, h);

    // Apples: the left one rests against the stop until the stop swings clear.
    const atStop = !s.stop && s.apple >= 0.32;
    const nudge = this.shake("left-apple", 0.25 * J) + this.shake("right-apple", 0.25 * J);
    this.pose(this.leftApple, at(this.leftAppleX(this.appleVis), APPLE_Y, 0).add(f.right.uniformScale(nudge)), stand, J);
    this.pose(this.rightApple, at(this.rightAppleX(this.appleVis), APPLE_Y, 0).add(f.right.uniformScale(nudge)), stand, J);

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
    setGlow(this.knobMat, dim(WARM, s.mirror >= 0.78 ? 0.7 : 0.12));
    const atStopNow = !s.stop && s.apple >= 0.32;
    const glint = atStopNow && reveal < 0.58 ? 0.62 - reveal : 0;
    this.glintTr.setWorldPosition(oval.add(f.towardReader.uniformScale(0.5 * J)).add(f.right.uniformScale(0.5 * J)));
    this.glintTr.setWorldRotation(quat.angleAxis(0.6 + 0.3 * Math.sin(this.time * 2), f.normal).multiply(stand));
    this.glintTr.setWorldScale(glint > 0 ? new vec3(1.6 * J, 0.15 * J, 0.15 * J) : vec3.one().uniformScale(1e-4));
    setGlow(this.glintMat, dim(WARM, 0.8 * glint));

    // The link of light: reflected stop -> real stop, while the reflection shows it.
    const linkK = s.stop ? 0.85 * (1 - this.stopVis) : atStop ? (d.latchVisible ? 0.62 : 0.34) : 0;
    this.layoutLink(f, ghostAt, this.stop.tr.getWorldPosition().add(f.normal.uniformScale(0.8 * J)), linkK);

    // The bird: at the gutter, carried, inside the mirror, or flying out with a shard.
    this.layoutBird(f, s, d, drag, J, stand, oval, ease(12));

    // The bowler, a quiet prop on the left page.
    this.pose(this.bowler, at(BOWLER.x, BOWLER.y, 0), quat.angleAxis(0.5, f.normal).multiply(stand), J * 0.8);
    this.tock();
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
    this.pose(this.bird, f.toWorld(this.birdPos.x, this.birdPos.y, this.birdPos.z), this.birdRot, this.birdScale);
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
    this.shard.tr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, J * shardK)));
    // A halo at the seat while the bird would land.
    // Brass only over the glass when letting go would be taken (the book's socket agrees).
    const glowK = halo;
    this.haloTr.setWorldPosition(oval);
    this.haloTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, glowK > 0 ? 2.2 * J : 0)));
    // Brass, like the book's seat ring: letting go here will be taken.
    setGlow(this.haloMat, dim(BRASS, glowK * 0.5));
  }

  private layoutLink(f: BtpBookFrame, a: vec3, b: vec3, k: number): void {
    const along = b.sub(a);
    const len = along.length;
    if (k <= 0.01 || len < 1e-3) {
      this.linkTr.setWorldScale(vec3.one().uniformScale(1e-4));
      return;
    }
    this.linkTr.setWorldPosition(a.add(b).uniformScale(0.5));
    this.linkTr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
    const w = Math.max(0.12, 0.08 * f.propScale);
    this.linkTr.setWorldScale(new vec3(w, w, len));
    setGlow(this.linkMat, dim(WARM, k * (0.7 + 0.3 * Math.sin(this.time * 4))));
  }
}
