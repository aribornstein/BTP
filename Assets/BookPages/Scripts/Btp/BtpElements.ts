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
import { WARM, dim, meshObject, setGlow, setGlowK, unitBox, unitCylinder, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, findChild, lerp } from "./BtpViewBase";
import { PaperTheatreStage } from "./BtpDiorama";
import { PALETTE } from "./BtpLightRig";
import { attachFlameFrostAssets, loadMovingProps } from "./BtpElementsAssets";
import type { MovingPropDef } from "./BtpElementsAssets";
import { FRAME_H, FRAME_W, FlameFrost3D, makeLayout } from "../FlameFrost/FlameFrost3D";

/** After the frame or the state changes, the props' height is re-measured every TOP_EVERY_S for TOP_SETTLE_S. */
const TOP_SETTLE_S = 4;
const TOP_EVERY_S = 0.25;

const ART_BRIGHTNESS = 0.62;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const SWAP_PETALS = 6;

/** Joy's Flame & Frost tiles, by guarded literal path (null if missing). */
const joyTex = (load: () => Asset): (() => Asset | null) => () => {
  try {
    return load();
  } catch (e) {
    print("[BtpElements] missing Joy texture: " + e);
    return null;
  }
};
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
const VALVE_TURNS = 0.65;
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
  /** What the props' height was last measured for, and how long it is still being re-measured. */
  private topFrame: BtpBookFrame | null = null;
  private topState: SpreadState | null = null;
  private topWindow = 0;
  private ff: FlameFrost3D | null = null;
  private baseMat: Material | null = null;
  private atlas: Texture | null = null;
  private shardPrefab: ObjectPrefab | null = null;
  private shard!: Piece;
  /** GLB props that follow the baluster, valve and ice (empty if their GLBs are missing). */
  private movers: { key: MovingPropDef["key"]; piece: Piece; scale: number }[] = [];
  private moverDefs: MovingPropDef[] = [];
  private glintMat: Material | null = null;
  private glintTr!: Transform;
  private sunBeamMat: Material | null = null;
  private sunBeamTr!: Transform;
  private inBeamTr!: Transform;
  private outBeamTr!: Transform;
  private inBeamMat: Material | null = null;
  private outBeamMat: Material | null = null;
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
  private stage: PaperTheatreStage | null = null;
  private glowSrc: Material | null;
  private danger = 0;
  private failReason: string | null = null;
  private petalTr: Transform[] = [];
  private petalMat: (Material | null)[] = [];
  private swapVis = 0;

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpElements");
    this.glowSrc = glowBase;
    try { this.shardPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/refracting-shard.glb")); } catch (e) { print("BTP-ERR elements.shardPrefab: " + e); this.shardPrefab = null; }
    try { this.moverDefs = loadMovingProps(); } catch (e) { print("BTP-ERR elements.loadMovingProps: " + e); this.moverDefs = []; }
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    this.buildPageArt(() => requireAsset("../../Textures/BtpFlameFrostArt.png"), () => requireAsset("../../Textures/BtpFlameFrostArt_Clean.png"));
    try {
      this.baseMat = requireAsset("../../Materials/BtpPageArt.mat") as Material;
      this.atlas = requireAsset("../../Textures/FlameFrostAtlas.png") as Texture;
    } catch (e) {
      print("[BtpElements] missing Flame and Frost atlas: " + e);
    }
    this.buildStage();
    this.pose3d = global.scene.createSceneObject("FlameFrostPose");
    this.pose3d.setParent(this.root);
    this.makeFF();

    for (let i = 0; i < SWAP_PETALS; i++) {
      const m = this.glow(dim(FROST_TINT, 0));
      this.petalMat.push(m);
      this.petalTr.push(meshObject("SwapPetal" + i, this.root, unitSphere(), m).getTransform());
    }
    this.inBeamMat = this.glow(dim(WARM, 0));
    this.inBeamTr = meshObject("FirelightIn", this.root, unitBox(), this.inBeamMat).getTransform();
    this.outBeamMat = this.glow(dim(WARM, 0));
    this.outBeamTr = meshObject("FirelightOut", this.root, unitBox(), this.outBeamMat).getTransform();
    this.splashMat = this.glow(dim(WARM, 0));
    this.splashTr = meshObject("FirelightOnIce", this.root, unitSphere(), this.splashMat).getTransform();
    this.frostSleeveMat = this.glow(dim(FROST_TINT, 0.3));
    this.frostSleeveTr = meshObject("FrostCollar", this.root, unitCylinder(), this.frostSleeveMat).getTransform();
    this.flameSleeveMat = this.glow(dim(WARM, 0.3));
    this.flameSleeveTr = meshObject("FlameCollar", this.root, unitCylinder(), this.flameSleeveMat).getTransform();
    // The wire that links the two collars (storyboard: it glows when either moves).
    this.wireMat = this.glow(dim(WARM, 0));
    this.wireTr = meshObject("CollarWire", this.root, unitCylinder(), this.wireMat).getTransform();
    this.emberMat = this.glow(dim(WARM, 0));
    this.emberTr = meshObject("EmberInShard", this.root, unitSphere(), this.emberMat).getTransform();
    // Keepsake payoff (II -> III): a glint on the carried shard and a soft sunlit beam toward the ice ridge.
    this.glintMat = this.glow(dim(WARM, 0));
    this.glintTr = meshObject("ShardKeepsakeGlint", this.root, unitSphere(), this.glintMat).getTransform();
    this.sunBeamMat = this.glow(dim(WARM, 0));
    this.sunBeamTr = meshObject("ShardKeepsakeSunbeam", this.root, unitBox(), this.sunBeamMat).getTransform();
    this.shard = this.piece("MirrorShard", this.root, 0.5);
    try { this.joProp(this.shardPrefab, this.shard.obj, 0.8); } catch (e) { print("BTP-ERR elements.shardProp: " + e); }
    for (const def of this.moverDefs) {
      if (!def.prefab) continue;
      try {
        const piece = this.piece(def.name, this.root, 0.4);
        if (this.joProp(def.prefab, piece.obj, def.floor)) this.movers.push({ key: def.key, piece, scale: def.scale });
        else piece.obj.destroy();
      } catch (e) { print("BTP-ERR elements.mover " + def.key + ": " + e); }
    }
  }

  /** Paper-theatre staging: sea/sky horizon, balustrade, fire/ice wings, cutouts over the painted women. */
  private buildStage(): void {
    const st = new PaperTheatreStage(this.root, this.glowSrc);
    const sea = joyTex(() => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/cold-blue-painted-sky-mirror-tile.png") as Asset);
    const sky = joyTex(() => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/warm-vermilion-painted-sky-mirror-tile.png") as Asset);
    const stone = joyTex(() => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/baluster-polished-stone-mirror-tile.png") as Asset);
    const flame = joyTex(() => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/flame-figure-dress-pigment-mirror-tile.png") as Asset);
    const frost = joyTex(() => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/frost-figure-dress-pigment-mirror-tile.png") as Asset);
    const A = ART_BRIGHTNESS;
    // Warm half right, cool half left: the spine is the contrast line.
    st.addLayer({ name: "SeaCool", depthCm: 7, widthFrac: 0.5, heightFrac: 0.5, offsetX: -0.25, offsetY: 0.05, tint: FROST_TINT, alpha: A, texLoader: sea });
    st.addLayer({ name: "SkyWarm", depthCm: 7, widthFrac: 0.5, heightFrac: 0.5, offsetX: 0.25, offsetY: 0.05, tint: WARM, alpha: A, texLoader: sky });
    st.addSkyPortal("SkyPortal", 0, 0.12, 0.2, 0.3, 5);
    st.addLayer({ name: "Balustrade", depthCm: 3.5, widthFrac: 0.92, heightFrac: 0.16, offsetX: 0, offsetY: 0.0, tint: PALETTE.GESSO, alpha: A, texLoader: stone });
    st.addLayer({ name: "WingFrost", depthCm: 1.5, widthFrac: 0.12, heightFrac: 0.7, offsetX: -0.43, offsetY: 0.1, tint: FROST_TINT, alpha: A, texLoader: frost });
    st.addLayer({ name: "WingFlame", depthCm: 1.5, widthFrac: 0.12, heightFrac: 0.7, offsetX: 0.43, offsetY: 0.1, tint: WARM, alpha: A, texLoader: flame });
    // Paper laid over the painted women; fades out as the 3D pair rises (no double figures).
    st.addCutoutMask("CutFrostWoman", 285, 330, 0.2, 0.62, undefined, () => { try { return requireAsset("../../Textures/Cutouts/BtpFlameFrostClean.png") as Asset; } catch (e) { return null; } });
    st.addCutoutMask("CutFlameWoman", 640, 330, 0.2, 0.62, undefined, () => { try { return requireAsset("../../Textures/Cutouts/BtpFlameFrostClean.png") as Asset; } catch (e) { return null; } });
    this.stage = st;
  }

  /** Spine danger from the engine: >= 0.6 with thermal_shatter freezes ivory / shivers vermilion. */
  setPeril(danger: number, failReason: string | null): void {
    this.danger = danger;
    this.failReason = failReason;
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
    try { attachFlameFrostAssets(this.pose3d); } catch (e) { print("BTP-ERR elements.assets: " + e); } // optional GLB dressing; procedural stays if any fails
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
    if (this.stage) this.stage.destroy();
    this.stage = null;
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

  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null {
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
    // The props' height only changes with the frame or a move: measure (a walk of the whole
    // FlameFrost tree) a few times while that settles, never on a steady clock.
    // A move starts a settle window (re-measured every TOP_EVERY_S while the props animate); a
    // re-pose re-measures (at most once a second) only when it changed the prop scale.
    if (state !== this.topState) {
      this.topState = state;
      this.topWindow = TOP_SETTLE_S;
      this.topAge = 1e9;
    }
    this.topAge += dt;
    if (this.frame) {
      const settling = this.topWindow > 0;
      if (settling) this.topWindow -= dt;
      // A re-pose leaves the height above the page alone unless the prop scale changed.
      const rescaled = !this.topFrame || Math.abs(this.frame.propScale - this.topFrame.propScale) > 0.01 * this.topFrame.propScale;
      const due = settling ? this.topAge > TOP_EVERY_S : rescaled && this.topAge > 1;
      if (due) {
        this.topAge = 0;
        this.topFrame = this.frame;
        this.topCm = this.measureTop(this.frame);
      }
    }
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as ElementsState;
    const d = derived as ElementsDerived;
    const snap = this.tick(dt);
    const J = this.joScale(f);
    const k = 1 - Math.exp(-14 * dt);
    const held = this.heldId(drag);
    this.aimVis = snap || held === "aim" ? s.aim : lerp(this.aimVis, s.aim, k);
    this.collarVis = snap || held === "collar" ? s.collar : lerp(this.collarVis, s.collar, k);
    this.valveVis = snap || held === "valve" ? s.valve : lerp(this.valveVis, s.valve, k);

    // Static: posed only while they fade in or after a re-frame.
    if (this.layoutDirty) {
      this.layoutPageArt(f, ART_BRIGHTNESS);
      this.layoutFF(f);
    }
    this.poseCache = null;
    if (this.stage) {
      this.stage.layout(f, this.reveal);
      this.stage.setPeril(this.danger, this.time);
    }
    this.layoutSwap(f, s, d, J, dt);
    this.layoutShard(f, s, d, drag, J, snap ? 1 : k);
    this.layoutMovers(f, s, J);
    this.layoutBeams(f, s, d, J);
    this.layoutKeepsakeGlint(f, s, d, J);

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
    const melt = s.ice ? 1 : clamp01(d.heat * 0.8 + (d.placed ? 0.2 * d.beam : 0));
    const water = s.ice ? 0.6 : clamp01(((d.heat - 0.15) / 0.85) * (0.5 + 0.5 * d.beam));
    const icicles = s.ice ? 0 : clamp01(d.frost - 0.2);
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
      melt,
      water,
      icicles,
      calm: d.loose || s.ice,
    };
  }

  /** Showpiece: ice turns to luminous petals/water that drift across the spine and warm into flame. */
  private layoutSwap(f: BtpBookFrame, s: ElementsState, d: ElementsDerived, J: number, dt: number): void {
    const target = s.ice ? 1 : clamp01(d.heat * 0.8 + d.beam * 0.2);
    this.swapVis = lerp(this.swapVis, target, 1 - Math.exp(-4 * dt));
    const a = this.iceWorld(0);
    const b = this.fireWorld();
    for (let i = 0; i < this.petalTr.length; i++) {
      const u = (this.time * 0.22 + i / this.petalTr.length) % 1;
      const arc = Math.sin(Math.PI * u);
      const sz = Math.max(1e-4, this.swapVis * arc * 0.55 * J);
      const pos = vec3.lerp(a, b, u).add(f.normal.uniformScale((1.5 + 3 * arc) * J)).add(f.right.uniformScale(Math.sin(this.time * 2 + i) * 0.4 * J));
      this.petalTr[i].setWorldPosition(pos);
      this.petalTr[i].setWorldScale(new vec3(sz, sz * 0.45, sz * 1.3));
      const c = new vec4(lerp(FROST_TINT.x, WARM.x, u), lerp(FROST_TINT.y, WARM.y, u), lerp(FROST_TINT.z, WARM.z, u), 1);
      setGlowK(this.petalMat[i], c, 0.6 * this.swapVis * arc);
    }
  }

  /** The shard as last drawn (book coordinates, z = height in cm), so a release glides instead of jumping. */
  private shardPos: vec3 | null = null;

  private layoutShard(f: BtpBookFrame, s: ElementsState, d: ElementsDerived, drag: BtpDragView | null, J: number, k: number): void {
    const stand = this.standing(f);
    const carrying = !!drag && drag.id === "shard" && drag.moved && !!drag.carryWorld;
    const seat = this.seatWorld();
    let pos = f.toWorld(FOLD.x, FOLD.y, 0);
    let rot = quat.angleAxis(-0.4, f.normal).multiply(stand);
    if (carrying) {
      pos = drag!.carryWorld as vec3;
      // In the hand for the whole carry: the book's seat ring says when letting go will be taken.
    } else if (d.placed) {
      pos = seat;
      // Turned on the column: its face looks halfway between the fire and where it throws it.
      // Turned with the hand: at true aim its face looks halfway between the fire and the ice.
      const toFire = f.flatten(this.fireWorld().sub(seat)).normalize();
      const toIce = f.flatten(this.iceWorld(0).sub(seat)).normalize();
      rot = this.aimTurn(f, this.aimVis).multiply(quat.lookAt(f.flatten(toFire.add(toIce)), f.normal));
    }
    // Let go: it glides onto the column (or back to the fold) instead of appearing there.
    // In book coordinates, so a resting shard rides with the tracked page instead of trailing it.
    const pb = f.toBook(pos);
    this.shardPos = carrying || !this.shardPos ? pb : vec3.lerp(this.shardPos, pb, k);
    const at = f.toWorld(this.shardPos.x, this.shardPos.y, this.shardPos.z);
    this.pose(this.shard, at, this.carryLean("shard", at, carrying).multiply(rot), J * (d.placed ? 1.2 : 1));
    // Its seat on the column top is drawn by the book (one seat ring for every carry).
  }

  /** GLB props ride the baluster, valve and ice; a failed load leaves no entry (primitives remain). */
  private layoutMovers(f: BtpBookFrame, s: ElementsState, J: number): void {
    if (this.movers.length === 0) return;
    const stand = this.standing(f);
    for (const m of this.movers) {
      let at: vec3;
      let hide = false;
      if (m.key === "baluster") at = this.columnAt(0);
      else if (m.key === "valve") at = this.columnAt(this.valveZ());
      else {
        at = this.iceWorld(s.icePull);
        hide = s.ice;
      }
      this.pose(m.piece, at, stand, hide ? 1e-4 : J * m.scale);
    }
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
    setGlowK(this.splashMat, WARM, 0.35 * splash * (0.85 + 0.15 * Math.sin(this.time * 7)));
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
    const shatter = this.failReason === "thermal_shatter" && this.danger >= 0.6;
    const pk = shatter ? clamp01((this.danger - 0.6) / 0.4) : 0;
    const shiver = pk * (0.5 + 0.5 * Math.sin(this.time * 18));
    const mix = (a: vec4, b: vec4, t: number): vec4 => new vec4(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t), 1);
    // Ivory stone freeze on the cold collar, vermilion thermal shiver on the warm one.
    setGlowK(this.frostSleeveMat, mix(FROST_TINT, PALETTE.GESSO, pk), k + 0.2 * pk);
    setGlowK(this.flameSleeveMat, mix(WARM, PALETTE.VERMILION, shiver), k + 0.25 * shiver);
    // The wire beside the column, from one sleeve to the other.
    const a = this.sleeveWorld(true, this.collarVis);
    const b = this.sleeveWorld(false, this.collarVis);
    const side = f.right.uniformScale(SLEEVE_R * 1.5 * c);
    const len = a.distance(b);
    this.wireTr.setWorldPosition(a.add(b).uniformScale(0.5).add(side));
    this.wireTr.setWorldRotation(rot);
    this.wireTr.setWorldScale(show ? new vec3(0.14 * c, len, 0.14 * c) : vec3.one().uniformScale(1e-4));
    const live = drag && drag.id === "collar" ? 0.6 : 0.29 * s.collar;
    setGlowK(this.wireMat, WARM, live);
  }

  /** Spread II's shard keepsake: while it rests at the gutter it glints and reflects a faint warm beam at the ice. */
  private layoutKeepsakeGlint(f: BtpBookFrame, s: ElementsState, d: ElementsDerived, J: number): void {
    const carried = d.shardBonus && s.shard === "gutter" && !d.placed && !s.ice;
    const pulse = 0.8 + 0.2 * Math.sin(this.time * 5);
    const at = this.shard.tr.getWorldPosition().add(f.normal.uniformScale(0.6 * J));
    this.glintTr.setWorldPosition(at);
    this.glintTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, carried ? 0.35 * J * pulse : 0)));
    setGlowK(this.glintMat, WARM, carried ? 0.8 * pulse : 0);
    this.layoutBeam(f, this.sunBeamTr, this.sunBeamMat, at, this.iceWorld(0), carried ? 0.18 : 0, 0.1);
  }

  /** The keepsake: "one ember stays lit inside the shard" once the ice lets go. */
  private layoutEmber(f: BtpBookFrame, s: ElementsState, J: number): void {
    const lit = s.ice ? 1 : 0;
    this.emberTr.setWorldPosition(this.seatWorld().add(f.normal.uniformScale(0.9 * J)));
    this.emberTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, lit * 0.9 * J * (0.92 + 0.08 * Math.sin(this.time * 4)))));
    setGlowK(this.emberMat, WARM, 0.85 * lit);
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
    setGlowK(mat, WARM, k * (0.8 + 0.2 * Math.sin(this.time * 6)));
  }
}
