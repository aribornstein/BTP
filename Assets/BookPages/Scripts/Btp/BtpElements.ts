/**
 * BtpElements — spread III, Flame and Frost (plain TS, not a @component).
 *
 * Rules: the storyboard's (aribornstein/Between-Two-Pages engine.js): slide a collar to expose
 * the valve, open the valve (the baluster alone cracks the ice but cannot free it), carry the
 * mirror shard (spread II's keepsake) onto the top of the baluster, slide it sideways (it turns) until it throws the
 * fire across the spine onto the ice, then pull the loosened casing left.
 *
 * The 3D is Ignas's FlameFrost3D (Scripts/FlameFrost: women, baluster with collar and valve,
 * ice casing, fire), used as is. This view hosts it on the framed book, lays the painting under
 * it, adds the shard (Jo's refracting shard) with its beams of firelight, and offers the handles.
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import type { BtpActionId, Derived, ElementsDerived, ElementsState, SpreadState } from "./BtpEngine";
import { CUE, WARM, dim, meshObject, setGlow, unitBox, unitCylinder, unitRing, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, findChild, lerp } from "./BtpViewBase";
import { FRAME_H, FRAME_W, FlameFrost3D, makeLayout } from "../FlameFrost/FlameFrost3D";

const ART_BRIGHTNESS = 0.4;
/** Storyboard spans (book units) for a full 0..1. */
const ICE_SPAN = 94;
/** By hand, the collar lift and the ice pull take longer drags (cm for the whole 0..1) and click
 *  home once past their thresholds (collar 0.7, ice 0.65), so jitter cannot flicker them. */
const COLLAR_DRAG_CM = 5;
const ICE_DRAG_CM = 7;
const ICE_X = 404;
const ICE_Y = 346;
/** Ignas's baluster: collar height (cm, canonical frame). One full crank opens the valve. */
const COLLAR_Z = 5.45;
const VALVE_TURNS = 1;
/** The two linked collar sleeves (canonical cm): they rise this far up the column off the valve. */
const SLEEVE_RISE = 2.6;
const SLEEVE_R = 0.78;
const SLEEVE_H = 1.0;
/** The warm sleeve follows the cold one, a little behind. */
const FROST_TINT = new vec4(0.62, 0.82, 1, 1);
/** Top of Ignas's column (cm, canonical frame): the shard sits here. */
const COLUMN_TOP_Z = 8.6;
/** The shard turns through 146 degrees for aim 0..1 (storyboard). */
/** Sideways drag (cm) that sweeps aim through its whole 0..1 range. */
const AIM_SPAN_CM = 14;
const AIM_TARGET = 0.8;
const FIRE_X = 740;
const FIRE_Y = 160;
const FOLD = { x: 450, y: 545 };
const SHARD_SEAT_CM = 5;

export class BtpElements extends BtpViewBase implements BtpSpreadView {
  private pose3d!: SceneObject;
  /** Height of Ignas's statues above the page (cm), re-measured about once a second. */
  private topCm = 0;
  private topAge = 1e9;
  private ff: FlameFrost3D | null = null;
  private baseMat: Material | null = null;
  private atlas: Texture | null = null;
  private shardPrefab: ObjectPrefab | null = null;
  private shard!: Piece;
  private inBeamTr!: Transform;
  private outBeamTr!: Transform;
  private inBeamMat: Material | null = null;
  private outBeamMat: Material | null = null;
  private seatTr!: Transform;
  private seatMat: Material | null = null;
  private splashTr!: Transform;
  private splashMat: Material | null = null;
  private aimVis = 0.3;
  private collarVis = 0;
  private valveVis = 0;
  private balT: Transform | null = null;
  private valveT: Transform | null = null;
  private wheelT: Transform | null = null;
  private iceT: Transform | null = null;
  private iceRest = vec3.zero();
  private iceShook = false;
  private poseCache: { m: mat4; up: vec3; z: number } | null = null;
  private readonly layout = makeLayout();
  private wireTr!: Transform;
  private wireMat: Material | null = null;
  private frostSleeveTr!: Transform;
  private flameSleeveTr!: Transform;
  private frostSleeveMat: Material | null = null;
  private flameSleeveMat: Material | null = null;
  private emberTr!: Transform;
  private emberMat: Material | null = null;

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpElements");
    this.shardPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/refracting-shard.glb"));
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    this.buildPageArt(() => requireAsset("../../Textures/BtpFlameFrostArt.png"));
    try {
      this.baseMat = requireAsset("../../Materials/BtpPageArt.mat") as Material;
      this.atlas = requireAsset("../../Textures/FlameFrostAtlas.png") as Texture;
    } catch (e) {
      print("[BtpElements] missing Flame and Frost atlas: " + e);
    }
    this.pose3d = global.scene.createSceneObject("FlameFrostPose");
    this.pose3d.setParent(this.root);
    this.makeFF();

    this.inBeamMat = this.glow(dim(WARM, 0));
    this.inBeamTr = meshObject("FirelightIn", this.root, unitBox(), this.inBeamMat).getTransform();
    this.outBeamMat = this.glow(dim(WARM, 0));
    this.outBeamTr = meshObject("FirelightOut", this.root, unitBox(), this.outBeamMat).getTransform();
    this.splashMat = this.glow(dim(WARM, 0));
    this.splashTr = meshObject("FirelightOnIce", this.root, unitSphere(), this.splashMat).getTransform();
    this.seatMat = this.glow(dim(CUE, 0));
    this.seatTr = meshObject("ShardSeat", this.root, unitRing(), this.seatMat).getTransform();
    this.frostSleeveMat = this.glow(dim(FROST_TINT, 0.3));
    this.frostSleeveTr = meshObject("FrostCollar", this.root, unitCylinder(), this.frostSleeveMat).getTransform();
    this.flameSleeveMat = this.glow(dim(WARM, 0.3));
    this.flameSleeveTr = meshObject("FlameCollar", this.root, unitCylinder(), this.flameSleeveMat).getTransform();
    // The wire that links the two collars (storyboard: it glows when either moves).
    this.wireMat = this.glow(dim(WARM, 0));
    this.wireTr = meshObject("CollarWire", this.root, unitCylinder(), this.wireMat).getTransform();
    this.emberMat = this.glow(dim(WARM, 0));
    this.emberTr = meshObject("EmberInShard", this.root, unitSphere(), this.emberMat).getTransform();
    this.shard = this.piece("MirrorShard", this.root, 0.5);
    this.joProp(this.shardPrefab, this.shard.obj, 0.8);
  }

  /** Ignas's modules latch "freed", so Restart builds them again. */
  private makeFF(): void {
    if (this.ff) this.ff.destroy();
    this.ff = null;
    if (!this.baseMat || !this.atlas) return;
    const w = FRAME_W / 2;
    const h = FRAME_H / 2;
    // A crop equal to the canonical frame: FlameFrost3D's own root stays at identity under pose3d.
    this.ff = new FlameFrost3D(this.pose3d, this.baseMat, this.atlas, [
      { x: -w, y: h }, { x: w, y: h }, { x: -w, y: -h }, { x: w, y: -h },
    ]);
    // Found once: searching Ignas's tree every frame is costly on device.
    const tr = (name: string) => {
      const o = findChild(this.pose3d, name);
      if (!o) print("[BtpElements] WARNING: FlameFrost3D child '" + name + "' not found; its motion is skipped.");
      return o ? o.getTransform() : null;
    };
    this.balT = tr("Baluster3D");
    this.valveT = tr("ValvePivot");
    this.wheelT = tr("ValveWheel");
    this.iceT = tr("Ice3D");
    this.iceRest = this.iceT ? this.iceT.getLocalPosition() : vec3.zero();
  }

  reset(): void {
    super.reset();
    this.aimVis = 0.3;
    this.collarVis = 0;
    this.valveVis = 0;
    // A fresh FlameFrost3D: Ignas's modules latch their own state (the baluster's freed shell
    // and cracks, the women's freed pose), which only a rebuild clears reliably.
    if (this.built) this.makeFF();
  }

  destroy(): void {
    if (this.ff) this.ff.destroy();
    this.ff = null;
    super.destroy();
  }

  // ------------------------------------------------------------------ geometry

  /** Ignas's frame pose, read once per frame (after layoutFF) instead of on every query. */
  private ffPose(): { m: mat4; up: vec3; z: number } {
    if (!this.poseCache) {
      const t = this.pose3d.getTransform();
      this.poseCache = { m: t.getWorldTransform(), up: t.getWorldRotation().multiplyVec3(vec3.forward()), z: t.getWorldScale().z };
    }
    return this.poseCache;
  }

  /** Canonical frame point (Ignas's local units: 24 x 16 cm spread, Z up) -> world. */
  private ffWorld(local: vec3): vec3 {
    return this.ffPose().m.multiplyPoint(local);
  }

  private ffLocal(x: number, y: number, hCm: number): vec3 {
    return this.layout.toLocal(x / 900, 1 - y / 600, hCm);
  }

  private ffUp(): vec3 {
    return this.ffPose().up;
  }

  /** A point on Ignas's column axis at canonical height z (cm). */
  private columnAt(z: number): vec3 {
    const foot = this.balT ? this.balT.getWorldPosition() : this.ffWorld(this.ffLocal(450, 461, 0));
    return foot.add(this.ffUp().uniformScale(z * this.zScale()));
  }

  /** Canonical cm -> world cm along the column. */
  private zScale(): number {
    return this.ffPose().z;
  }

  /** Height of the valve on the column (canonical cm). */
  private valveZ(): number {
    if (!this.valveT) return COLLAR_Z;
    return this.valveT.getWorldPosition().sub(this.columnAt(0)).dot(this.ffUp()) / Math.max(1e-4, this.zScale());
  }

  /** Centre of a collar sleeve on the column, mirrored as in the storyboard: the cold one
   *  starts on the valve and slides up, the warm one starts under it and slides down. */
  private sleeveWorld(frost: boolean, collar: number): vec3 {
    const z = frost ? this.valveZ() + SLEEVE_RISE * collar : this.valveZ() - SLEEVE_H * 1.05 - SLEEVE_RISE * collar;
    return this.columnAt(z);
  }

  private collarWorld(): vec3 {
    return this.sleeveWorld(true, this.collarVis);
  }

  private valveWorld(): vec3 {
    return this.valveT ? this.valveT.getWorldPosition() : this.columnAt(COLLAR_Z);
  }

  /** The valve wheel's spin axis (world): Ignas's pivot Z, pointing into the column. */
  private valveAxis(): vec3 {
    return this.valveT ? this.valveT.getWorldRotation().multiplyVec3(vec3.forward()) : this.frame!.towardReader.uniformScale(-1);
  }

  private iceWorld(pull: number): vec3 {
    return this.ffWorld(this.ffLocal(ICE_X - ICE_SPAN * pull, ICE_Y, 3));
  }

  private fireWorld(): vec3 {
    return this.ffWorld(this.ffLocal(FIRE_X, FIRE_Y, 4));
  }

  private seatWorld(): vec3 {
    return this.columnAt(COLUMN_TOP_Z);
  }

  /** Where the shard throws the fire: straight at the ice when aimed (aim 0.8), else off to the side. */
  private beamDir(f: BtpBookFrame, aim: number): vec3 {
    const seat = this.seatWorld();
    const toIce = f.flatten(this.iceWorld(0).sub(seat));
    return this.aimTurn(f, aim).multiplyVec3(toIce);
  }

  /** The shard's turn away from true aim: clockwise from above as aim grows, like the hand. */
  private aimTurn(f: BtpBookFrame, aim: number): quat {
    return quat.angleAxis(((aim - AIM_TARGET) * 146 * Math.PI) / 180, f.normal.uniformScale(-1));
  }

  // ------------------------------------------------------------------ handles

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built) return [];
    const s = state as ElementsState;
    const d = derived as ElementsDerived;
    const S = f.propScale;
    const J = this.joScale(f);
    const out: BtpHandle[] = [];
    if (s.ice) return out;
    // One step at a time, as on spread I: only the parts the current step uses can be grabbed.
    if (!d.exposed) {
      // Either sleeve lifts both: they are one linked collar (pull up the column).
      const rise = SLEEVE_RISE * this.zScale();
      out.push({
        key: "frost-collar", id: "collar", kind: "slide", grab: this.sleeveWorld(true, s.collar),
        radiusCm: 3 * S, value: s.collar, axis: "z", span: Math.max(rise, COLLAR_DRAG_CM), sign: 1,
        snaps: [{ to: 1, within: 0.4 }, { to: 0, within: 0.1 }],
      });
      // The warm collar is not a second control: it follows the cold one down (storyboard),
      // and seen from above the two sleeves are too close to tell apart for a pinch.
      return out;
    }
    if (s.valve < 0.9) {
      // Cranked like a tap: the hand circles the wheel's own axis, and the wheel turns with it.
      const valve = this.valveWorld();
      out.push({
        key: "valve", id: "valve", kind: "dial", grab: valve, radiusCm: 2.4 * S, value: s.valve,
        center: valve, turnsPerUnit: VALVE_TURNS, sign: -1, axis: this.valveAxis(),
      });
      return out;
    }
    if (!d.placed) {
      out.push({
        key: "shard", id: "shard", kind: "carry", grab: this.shard.tr.getWorldPosition().add(f.normal.uniformScale(0.8 * J)),
        radiusCm: 2.2 * J, value: 0, target: this.seatWorld(),
      });
      return out;
    }
    if (!d.loose) {
      const seat = this.seatWorld();
      // Aim by sliding the shard sideways (a crank around a small seat was too fiddly by hand).
      // The direction follows the beam: dragging the way the beam swings toward the ice raises
      // aim. Near true aim it snaps on and locks, so the release cannot knock the beam off.
      const swing = this.beamDir(f, AIM_TARGET + 0.1).sub(this.beamDir(f, AIM_TARGET - 0.1)).dot(f.right);
      out.push({
        key: "shard-aim", id: "aim", kind: "slide", grab: seat, radiusCm: 3 * J, value: s.aim,
        axis: "x", span: AIM_SPAN_CM / f.cmPerUnitX, sign: swing >= 0 ? 1 : -1,
        snaps: [{ to: AIM_TARGET, within: 0.15 }],
      });
      return out;
    }
    out.push({
      key: "ice", id: "ice", kind: "slide", grab: this.iceWorld(s.icePull),
      radiusCm: 3 * S, value: s.icePull, axis: "x", span: Math.max(ICE_SPAN, ICE_DRAG_CM / f.cmPerUnitX), sign: -1,
      snaps: [{ to: 1, within: 0.5 }],
    });
    return out;
  }

  hintIndex(state: SpreadState, derived: Derived): number {
    const s = state as ElementsState;
    const d = derived as ElementsDerived;
    // meta hints: 0 = both hold one baluster, 1 = collar then valve, 2 = the shard, then the ice.
    if (d.placed || s.valve >= 0.9) return 2;
    if (d.exposed || s.collar > 0.3) return 1;
    return 0;
  }

  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number } } | null {
    const f = this.frame;
    const s = state as ElementsState;
    const d = derived as ElementsDerived;
    if (!f || !this.built || s.ice) return null;
    const near = Math.max(3, 2.5 * f.propScale);
    // The ice, still frozen to the hand: let the engine say so.
    if (!d.loose && point.distance(this.iceWorld(0)) < near) return { key: "ice", action: { id: "ice", value: 0.5 } };
    // The valve, behind the fire until the collars open.
    if (!d.exposed && point.distance(this.valveWorld()) < near) return { key: "valve", action: { id: "valve", value: 0.5 } };
    return null;
  }

  inSeat(id: BtpActionId, book: vec3): boolean {
    const f = this.frame;
    if (!f || id !== "shard") return false;
    // The column stands straight up, so its top lies over its foot on the page.
    const foot = f.toBook(this.columnAt(0));
    return f.distanceCm(book.x, book.y, foot.x, foot.y) <= SHARD_SEAT_CM * this.joScale(f);
  }

  celebrate(): void {
    // Ignas's modules play the release (shatter, the women join hands, the ember orb).
  }

  beatSource(i: number): vec3 | null {
    if (!this.built) return null;
    if (i === 0) return this.collarWorld();
    if (i === 1 || i === 2) return this.seatWorld();
    if (i === 3) return this.iceWorld(0);
    return null;
  }

  // ------------------------------------------------------------------ per frame

  propTopCm(): number {
    return this.topCm;
  }

  /** The highest point of any mesh under the 3D pose, measured along the page normal. */
  private measureTop(f: BtpBookFrame): number {
    const origin = f.toWorld(450, 300, 0);
    let top = 0;
    const walk = (o: SceneObject): void => {
      if (!o.enabled) return;
      const vis = o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[];
      for (const v of vis) {
        if (!v.enabled || !v.mesh) continue;
        const a = v.worldAabbMin();
        const b = v.worldAabbMax();
        for (let i = 0; i < 8; i++) {
          const c = new vec3(i & 1 ? b.x : a.x, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z);
          top = Math.max(top, c.sub(origin).dot(f.normal));
        }
      }
      for (let i = 0; i < o.getChildrenCount(); i++) walk(o.getChild(i));
    };
    walk(this.pose3d);
    return top;
  }

  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void {
    this.topAge += dt;
    if (this.frame && this.topAge > 1) {
      this.topAge = 0;
      this.topCm = this.measureTop(this.frame);
    }
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as ElementsState;
    const d = derived as ElementsDerived;
    const snap = this.tick(dt);
    const J = this.joScale(f);
    const k = 1 - Math.exp(-14 * dt);
    this.aimVis = snap ? s.aim : lerp(this.aimVis, s.aim, k);
    this.collarVis = snap ? s.collar : lerp(this.collarVis, s.collar, k);
    this.valveVis = snap ? s.valve : lerp(this.valveVis, s.valve, k);

    this.layoutPageArt(f, ART_BRIGHTNESS);
    this.layoutFF(f);
    this.poseCache = null;
    this.layoutShard(f, s, d, drag, J);
    this.layoutBeams(f, s, d, J);

    if (this.ff) this.ff.update(this.ffState(s), this.ffDerived(s, d), dt);
    // Transform ownership: this view owns the wheel's final rotation. Baluster3D also eases
    // it in its update, but ff.update runs just above, so this write is the one that renders.
    // The wheel turns exactly with the hand (one crank = fully open), over Ignas's own spin.
    // A refused turn rattles the wheel; a refused pull wiggles the ice (storyboard nudges).
    const wobble = this.shake("valve", 0.18);
    if (this.wheelT) this.wheelT.setLocalRotation(quat.angleAxis(-this.valveVis * 2 * Math.PI * VALVE_TURNS + wobble, vec3.forward()));
    const iceShake = this.shake("ice", 0.35);
    if (this.iceT && (iceShake !== 0 || this.iceShook)) this.iceT.setLocalPosition(this.iceRest.add(new vec3(iceShake, 0, 0)));
    this.iceShook = iceShake !== 0;
    this.layoutSleeves(f, s, drag);
    this.layoutEmber(f, s, J);
    this.tock();
  }

  /** Ignas's frame onto the book: X along the spread, Y to the far edge, Z up out of the page. */
  private layoutFF(f: BtpBookFrame): void {
    this.poseCache = null;
    const tr = this.pose3d.getTransform();
    const far = f.towardReader.uniformScale(-1);
    tr.setWorldPosition(f.toWorld(450, 300, 0.05 * f.propScale));
    tr.setWorldRotation(quat.lookAt(f.normal, far));
    const sx = (f.cmPerUnitX * 900) / FRAME_W;
    const sy = (f.cmPerUnitY * 600) / FRAME_H;
    tr.setWorldScale(new vec3(sx, sy, (sx + sy) / 2));
  }

  /** Engine state for Ignas's modules: the book never tips here. */
  private ffState(s: ElementsState): { [k: string]: number | boolean | string } {
    return { valve: s.valve, icePull: s.icePull, tilt: 0 };
  }

  /** The storyboard's derived values in the names Ignas's modules read. */
  private ffDerived(s: ElementsState, d: ElementsDerived): { [k: string]: number | boolean | string } {
    const crackStage = d.loose ? 4 : Math.min(3, Math.floor(d.crack * 4));
    return {
      solved: d.solved,
      exposed: d.exposed,
      heat: d.heat,
      // The heat stream along the baluster follows the valve (storyboard: flow = pipe / .55).
      flow: d.pipe / 0.55,
      fire: d.fire,
      frost: d.frost,
      crack: d.crack,
      crackStage,
      melt: 0,
      water: 0,
      icicles: 0,
      calm: d.loose || s.ice,
    };
  }

  private layoutShard(f: BtpBookFrame, s: ElementsState, d: ElementsDerived, drag: BtpDragView | null, J: number): void {
    const stand = this.standing(f);
    const carrying = !!drag && drag.id === "shard" && drag.moved && !!drag.carryWorld;
    const seat = this.seatWorld();
    let pos = f.toWorld(FOLD.x, FOLD.y, 0);
    let rot = quat.angleAxis(-0.4, f.normal).multiply(stand);
    let nearSeat = false;
    if (carrying) {
      pos = drag!.carryWorld as vec3;
      nearSeat = this.inSeat("shard", f.toBook(pos));
      if (nearSeat) pos = seat;
    } else if (d.placed) {
      pos = seat;
      // Turned on the column: its face looks halfway between the fire and where it throws it.
      // Turned with the hand: at true aim its face looks halfway between the fire and the ice.
      const toFire = f.flatten(this.fireWorld().sub(seat)).normalize();
      const toIce = f.flatten(this.iceWorld(0).sub(seat)).normalize();
      rot = this.aimTurn(f, this.aimVis).multiply(quat.lookAt(f.flatten(toFire.add(toIce)), f.normal));
    }
    this.pose(this.shard, pos, rot, J * (d.placed ? 1.2 : 1));
    // The seat: a ring of light on the column top while the shard can be set there.
    const ready = !d.placed && s.valve >= 0.9;
    const k = nearSeat ? 0.95 : ready && carrying ? 0.45 + 0.15 * Math.sin(this.time * 5) : 0;
    this.seatTr.setWorldPosition(seat);
    this.seatTr.setWorldRotation(stand);
    this.seatTr.setWorldScale(vec3.one().uniformScale(k > 0 ? 1.8 * J : 1e-4));
    setGlow(this.seatMat, dim(CUE, k));
  }

  /** Firelight: fire -> shard, and shard -> wherever it is aimed (onto the ice when right). */
  private layoutBeams(f: BtpBookFrame, s: ElementsState, d: ElementsDerived, J: number): void {
    const lit = d.placed && !s.ice ? Math.max(0.75, d.fire) : 0;
    const seat = this.seatWorld();
    const beam = d.placed ? d.beam : 0;
    this.layoutBeam(f, this.inBeamTr, this.inBeamMat, this.fireWorld(), seat, 0.55 * lit, 0.2);
    const ice = this.iceWorld(0);
    const reach = beam >= 0.5 ? ice.distance(seat) : 9 * J;
    const end = seat.add(this.beamDir(f, this.aimVis).uniformScale(reach));
    this.layoutBeam(f, this.outBeamTr, this.outBeamMat, seat, end, (0.3 + 0.65 * beam) * lit, 0.15 + 0.35 * beam);
    const splash = beam >= 0.5 && !s.ice ? beam : 0;
    this.splashTr.setWorldPosition(ice);
    this.splashTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, splash * 2.6 * J)));
    setGlow(this.splashMat, dim(WARM, 0.35 * splash * (0.85 + 0.15 * Math.sin(this.time * 7))));
  }

  /** The linked collar: two glowing sleeves that slide up the column together. */
  private layoutSleeves(f: BtpBookFrame, s: ElementsState, drag: BtpDragView | null): void {
    const c = this.zScale();
    const show = !s.ice;
    const up = this.ffUp();
    const rot = quat.lookAt(f.towardReader, up);
    const size = new vec3(2 * SLEEVE_R * c, SLEEVE_H * c, 2 * SLEEVE_R * c);
    const place = (tr: Transform, frost: boolean) => {
      tr.setWorldPosition(this.sleeveWorld(frost, this.collarVis));
      tr.setWorldRotation(rot);
      tr.setWorldScale(show ? size : vec3.one().uniformScale(1e-4));
    };
    place(this.frostSleeveTr, true);
    place(this.flameSleeveTr, false);
    // Brighter while they still close the valve.
    const k = 0.22 + 0.12 * (1 - Math.min(1, s.collar / 0.7));
    setGlow(this.frostSleeveMat, dim(FROST_TINT, k));
    setGlow(this.flameSleeveMat, dim(WARM, k));
    // The wire beside the column, from one sleeve to the other.
    const a = this.sleeveWorld(true, this.collarVis);
    const b = this.sleeveWorld(false, this.collarVis);
    const side = f.right.uniformScale(SLEEVE_R * 1.5 * c);
    const len = a.distance(b);
    this.wireTr.setWorldPosition(a.add(b).uniformScale(0.5).add(side));
    this.wireTr.setWorldRotation(rot);
    this.wireTr.setWorldScale(show ? new vec3(0.14 * c, len, 0.14 * c) : vec3.one().uniformScale(1e-4));
    const live = drag && drag.id === "collar" ? 0.6 : 0.29 * s.collar;
    setGlow(this.wireMat, dim(WARM, live));
  }

  /** The keepsake: "one ember stays lit inside the shard" once the ice lets go. */
  private layoutEmber(f: BtpBookFrame, s: ElementsState, J: number): void {
    const lit = s.ice ? 1 : 0;
    this.emberTr.setWorldPosition(this.seatWorld().add(f.normal.uniformScale(0.9 * J)));
    this.emberTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, lit * 0.9 * J * (0.92 + 0.08 * Math.sin(this.time * 4)))));
    setGlow(this.emberMat, dim(WARM, 0.85 * lit));
  }

  private layoutBeam(f: BtpBookFrame, tr: Transform, mat: Material | null, a: vec3, b: vec3, k: number, widthCm: number): void {
    const along = b.sub(a);
    const len = along.length;
    if (k <= 0.01 || len < 1e-3) {
      tr.setWorldScale(vec3.one().uniformScale(1e-4));
      return;
    }
    tr.setWorldPosition(a.add(b).uniformScale(0.5));
    tr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
    const w = Math.max(0.08, widthCm * f.propScale);
    tr.setWorldScale(new vec3(w, w, len));
    setGlow(mat, dim(WARM, k * (0.8 + 0.2 * Math.sin(this.time * 6))));
  }
}
