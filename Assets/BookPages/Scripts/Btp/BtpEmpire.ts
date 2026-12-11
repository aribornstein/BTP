/**
 * BtpEmpire — spread V, The Empire of Time, and the book's ending (plain TS, not a @component).
 *
 * Jo's props on the framed book, laid out as in the storyboard (scene.js empire()):
 *   - the day gate (left page) and the night gate (right page), whose leaves swing on Jo's
 *     hinge empties; the night gate opens late in the day, the day gate only early, once bolted
 *     back by the wedge,
 *   - the sun (left arc) and the crescent (right arc): dragging either moves time, one rising
 *     as the other sets,
 *   - the brass wedge, found behind the night gate at night, carried to its seat at the gate foot,
 *   - the daylight lamp on the day page, lit by the ember carried from the gutter,
 *   - a winter tree and the spine monument as quiet scenery.
 * Ending: night pools under a daylight sky around the lit lamp, and the bird leaves the book
 * (pages turn only once a spread is solved, so this is also the end of the whole book).
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import type { BtpActionId, Derived, SpreadState, TimeDerived, TimeState } from "./BtpEngine";
import { BRASS, CUE, WARM, dim, meshObject, setGlow, setGlowK, unitBox, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { PaperTheatreStage } from "./BtpDiorama";
import { PALETTE } from "./BtpLightRig";
import { BtpViewBase, Piece, findChild, lerp } from "./BtpViewBase";
import { UNFOLD_S } from "./BtpMotion";

const ART_BRIGHTNESS = 0.62;
/** Night stars (book coordinates) over the upper sky, and the dove's colophon. */
const STARS: [number, number][] = [[80, 70], [150, 40], [230, 95], [310, 50], [380, 110], [470, 45], [540, 100], [610, 60], [690, 105], [760, 45], [830, 90], [420, 160], [250, 150], [640, 150]];
const COLOPHON = "Ceci n'est pas une Lens.";
/** The day gate's bolt (storyboard): it slides along its rail, and the set wedge draws it back. */
const BOLT = { x: 266, y: 414, travel: 69, len: 44 };
const BOLT_RAIL = { x0: 245, x1: 327 };
const BOLT_H_CM = 2.2;
/** Night on an additive display: a dim, cool light, never a warm bloom. */
const NIGHT = new vec4(0.35, 0.5, 1.0, 1);
/** Storyboard page shades: slate over the left page as night comes, violet over the right by day. */
const SLATE = new vec4(0.42, 0.56, 0.62, 1);
const VIOLET = new vec4(0.42, 0.34, 0.85, 1);
const DAY_GATE = { x: 249, y: 486 };
const NIGHT_GATE = { x: 658, y: 486 };
const GATE_MAX_DEG = 80;
const SUN_X0 = 98;
const MOON_X0 = 803;
const ARC_SPAN = 287;
const ARC_Y = 200;
const LAMP = { x: 395, y: 470 };
const WEDGE_AT = {
  hidden: { x: 649, y: 470 },
  held: { x: 839, y: 514 },
  placed: { x: 755, y: 502 },
};
const WEDGE_SEAT_CM = 4.4;
const EMBER_HOME = { x: 450, y: 545 };
const EMBER_SEAT_CM = 5;
const TREE = { x: 545, y: 400 };
const MONUMENT = { x: 450, y: 330 };
/** The lamp's glass, in Jo's prop units (her "Removable lamp ember" sits here). */
const LAMP_HEAD_LOCAL = new vec3(0, 4.06, 0);
const BIRD_FLIGHT_S = 4;

interface Gate {
  piece: Piece;
  left: Transform | null;
  right: Transform | null;
  leftRest: quat;
  rightRest: quat;
  open: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class BtpEmpire extends BtpViewBase implements BtpSpreadView {
  private glowBaseRef: Material | null = null;
  private dayGatePrefab: ObjectPrefab | null = null;
  private nightGatePrefab: ObjectPrefab | null = null;
  private sunPrefab: ObjectPrefab | null = null;
  private moonPrefab: ObjectPrefab | null = null;
  private wedgePrefab: ObjectPrefab | null = null;
  private lampPrefab: ObjectPrefab | null = null;
  private emberPrefab: ObjectPrefab | null = null;
  private treePrefab: ObjectPrefab | null = null;
  private monumentPrefab: ObjectPrefab | null = null;
  private dovePrefab: ObjectPrefab | null = null;

  private dayGate!: Gate;
  private nightGate!: Gate;
  private sun!: Piece;
  private moon!: Piece;
  private wedge!: Piece;
  private lamp!: Piece;
  private lampEmber: SceneObject | null = null;
  private ember!: Piece;
  private tree!: Piece;
  private monument!: Piece;
  private bird!: Piece;
  private lampGlowTr!: Transform;
  private lampGlowMat: Material | null = null;
  private poolTr!: Transform;
  private nightWashTr!: Transform;
  private nightWashMat: Material | null = null;
  private dayWashTr!: Transform;
  private dayWashMat: Material | null = null;
  private gateGlowTr!: Transform;
  private gateGlowMat: Material | null = null;
  private poolMat: Material | null = null;
  private boltTr!: Transform;
  private railTr!: Transform;
  private linkTr!: Transform;
  private linkMat: Material | null = null;
  private pulseTr!: Transform;
  private pulseMat: Material | null = null;
  private boltVis = 0;
  private placedAt = -1;
  private dayStage: PaperTheatreStage | null = null;
  private nightStage: PaperTheatreStage | null = null;
  private streetPoolTr: Transform | null = null;
  private streetPoolMat: Material | null = null;
  private starTr: Transform[] = [];
  private starMat: (Material | null)[] = [];
  private plateTr: Transform | null = null;
  private plateMat: Material | null = null;
  private rimTr: Transform | null = null;
  private rimMat: Material | null = null;
  private colophon: Text | null = null;
  private colophonTr: Transform | null = null;
  private finale = 0;
  private danger = 0;
  private perilReason: string | null = null;

  private timeVis = 0;
  private wedgePos: vec3 | null = null;
  private lit = 0;
  private celebrateT = -1;

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpEmpire");
    this.glowBaseRef = glowBase;
    this.dayGatePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/day-garden-gate.glb"));
    this.nightGatePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/night-garden-gate.glb"));
    this.sunPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/gold-sun.glb"));
    this.moonPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/ivory-crescent.glb"));
    this.wedgePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/cast-brass-wedge.glb"));
    this.lampPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/daylight-lamp.glb"));
    this.emberPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/lamp-ember.glb"));
    this.treePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/silent-winter-tree.glb"));
    this.monumentPrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/4 - The Empire of Time/spine-monument.glb"));
    this.dovePrefab = this.loadPrefab(() => requireAsset("../../3D_assets_2-4/2 - The Treachery of Reflection/ivory-dove3d.glb"));
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    this.buildPageArt(() => requireAsset("../../Textures/BtpEmpireArt.png"), () => requireAsset("../../Textures/BtpEmpireArt_Clean.png"));
    this.buildDiorama();
    // The hour over each page (storyboard): night washes the left page as time grows, daylight
    // the right one as it shrinks. Additive light can only add, so the washes are tints.
    this.nightWashMat = this.glow(dim(SLATE, 0));
    this.nightWashTr = meshObject("NightWash", this.root, unitBox(), this.nightWashMat).getTransform();
    this.dayWashMat = this.glow(dim(VIOLET, 0));
    this.dayWashTr = meshObject("DayWash", this.root, unitBox(), this.dayWashMat).getTransform();
    this.gateGlowMat = this.glow(dim(WARM, 0));
    this.gateGlowTr = meshObject("NightGateGlow", this.root, unitSphere(), this.gateGlowMat).getTransform();
    // Scene glow (drawn under the props): the night pooling around the lamp, its light, the seat.
    this.poolMat = this.glow(dim(WARM, 0));
    this.poolTr = meshObject("NightPool", this.root, unitSphere(), this.poolMat).getTransform();
    this.lampGlowMat = this.glow(dim(WARM, 0));
    this.lampGlowTr = meshObject("LampLight", this.root, unitSphere(), this.lampGlowMat).getTransform();
    // The day gate's bolt on its rail, and the filament that ties the wedge seat to it.
    this.railTr = meshObject("BoltRail", this.root, unitBox(), this.glow(dim(BRASS, 0.3))).getTransform();
    this.boltTr = meshObject("DayBolt", this.root, unitBox(), this.glow(dim(BRASS, 0.85))).getTransform();
    this.linkMat = this.glow(dim(CUE, 0));
    this.linkTr = meshObject("WedgeBoltLink", this.root, unitBox(), this.linkMat).getTransform();
    this.pulseMat = this.glow(dim(CUE, 0));
    this.pulseTr = meshObject("WedgeBoltSignal", this.root, unitSphere(), this.pulseMat).getTransform();

    this.dayGate = this.makeGate("DayGate", this.dayGatePrefab, "Left gate hinge", "Right gate hinge", 0.2);
    this.nightGate = this.makeGate("NightGate", this.nightGatePrefab, "Left gate hinge.001", "Right gate hinge.001", 0.25);
    this.sun = this.piece("Sun", this.root, 0.4);
    this.joProp(this.sunPrefab, this.sun.obj, 0.7);
    this.moon = this.piece("Crescent", this.root, 0.45);
    this.joProp(this.moonPrefab, this.moon.obj, 0.7);
    this.lamp = this.piece("DaylightLamp", this.root, 0.3);
    const lamp = this.joProp(this.lampPrefab, this.lamp.obj, 0.4);
    this.lampEmber = lamp ? findChild(lamp, "Removable lamp ember") : null;
    this.wedge = this.piece("BrassWedge", this.root, -UNFOLD_S); // appears on its own: no pop-up unfold
    this.joProp(this.wedgePrefab, this.wedge.obj, 0.5);
    this.ember = this.piece("Ember", this.root, 0.6);
    this.joProp(this.emberPrefab, this.ember.obj, 0.9);
    this.tree = this.piece("WinterTree", this.root, 0.5);
    this.joProp(this.treePrefab, this.tree.obj, 0.35);
    this.monument = this.piece("SpineMonument", this.root, 0.35);
    this.joProp(this.monumentPrefab, this.monument.obj, 0.35);
    this.bird = this.piece("Bird", this.root, 0);
    this.joProp(this.dovePrefab, this.bird.obj, 0.45);
  }

  /** Layered paper theatre: luminous day sky above, night street below, in separate depth planes. */
  private buildDiorama(): void {
    const day = new PaperTheatreStage(this.root, this.glowBaseMat());
    day.addLayer({ name: "DaySkyUpper", depthCm: 7, widthFrac: 0.92, heightFrac: 0.5, offsetY: 0.2, tint: PALETTE.MAGRITTE_SKY, alpha: ART_BRIGHTNESS, parallaxGain: 1.2,
      texLoader: () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/day-blue-sky-mirror-tile.png") as Asset });
    day.addLayer({ name: "DayHedgeAccent", depthCm: 2.5, widthFrac: 0.3, heightFrac: 0.16, offsetX: 0.3, offsetY: -0.02, tint: PALETTE.GESSO, alpha: ART_BRIGHTNESS * 0.8, parallaxGain: 0.6,
      texLoader: () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/day-hedge-leaves-mirror-tile.png") as Asset });
    day.addSkyPortal("EmpireSkyPortal", -0.28, 0.12, 0.2, 0.2, 3);
    this.dayStage = day;
    const night = new PaperTheatreStage(this.root, this.glowBaseMat());
    night.addLayer({ name: "NightStreet", depthCm: 3.5, widthFrac: 0.9, heightFrac: 0.3, offsetY: -0.02, tint: PALETTE.NIGHT_ULTRAMARINE, alpha: ART_BRIGHTNESS * 0.9, parallaxGain: 0.8,
      texLoader: () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/prussian-blue-night-sky-mirror-tile.png") as Asset });
    night.addLayer({ name: "NightMasonry", depthCm: 2, widthFrac: 0.9, heightFrac: 0.1, offsetY: -0.05, tint: PALETTE.INK, alpha: ART_BRIGHTNESS * 0.7, parallaxGain: 0.5,
      texLoader: () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/night-gravel-path-mirror-tile.png") as Asset });
    night.addLayer({ name: "NightHedge", depthCm: 2.8, widthFrac: 0.25, heightFrac: 0.14, offsetX: -0.3, offsetY: 0, tint: PALETTE.INK, alpha: ART_BRIGHTNESS * 0.7, parallaxGain: 0.6,
      texLoader: () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/night-hedge-leaves-mirror-tile.png") as Asset });
    const win = new vec4(1.0, 0.8, 0.45, 1);
    night.addLayer({ name: "WindowA", depthCm: 3, widthFrac: 0.03, heightFrac: 0.05, offsetX: -0.12, offsetY: 0.04, tint: win, alpha: 0.8, parallaxGain: 0.8 });
    night.addLayer({ name: "WindowB", depthCm: 3, widthFrac: 0.03, heightFrac: 0.05, offsetX: 0.08, offsetY: 0.07, tint: win, alpha: 0.7, parallaxGain: 0.8 });
    night.addLayer({ name: "WindowC", depthCm: 3, widthFrac: 0.03, heightFrac: 0.05, offsetX: 0.2, offsetY: 0.03, tint: win, alpha: 0.8, parallaxGain: 0.8 });
    this.nightStage = night;
    // The streetlamp's pool: the one warm light left when night recedes at the end.
    this.streetPoolMat = this.glow(dim(WARM, 0));
    this.streetPoolTr = meshObject("StreetLampPool", this.root, unitSphere(), this.streetPoolMat).getTransform();
    for (let i = 0; i < STARS.length; i++) {
      const m = this.glow(dim(PALETTE.WARM_SUN, 0));
      this.starMat.push(m);
      this.starTr.push(meshObject("Star" + i, this.root, unitSphere(), m).getTransform());
    }
    // Colophon: gesso plate with a gilt rim, lettered in gilt.
    this.rimMat = this.glow(dim(PALETTE.GILT, 0));
    this.rimTr = meshObject("ColophonRim", this.root, unitBox(), this.rimMat).getTransform();
    this.plateMat = this.glow(dim(PALETTE.GESSO, 0));
    this.plateTr = meshObject("ColophonPlate", this.root, unitBox(), this.plateMat).getTransform();
    try {
      const o = global.scene.createSceneObject("Colophon");
      o.setParent(this.root);
      const t = o.createComponent("Component.Text") as Text;
      t.text = "";
      t.size = 32;
      t.horizontalAlignment = HorizontalAlignment.Center;
      t.verticalAlignment = VerticalAlignment.Center;
      t.twoSided = true;
      t.italic = true;
      t.textFill.color = new vec4(PALETTE.GILT.x * 0.6, PALETTE.GILT.y * 0.5, PALETTE.GILT.z * 0.4, 0);
      this.colophon = t;
      this.colophonTr = o.getTransform();
    } catch (e) {
      print("BtpEmpire: colophon text unavailable: " + e);
    }
  }

  private glowBaseMat(): Material | null {
    return this.glowBaseRef;
  }

  setPeril(danger: number, failReason: string | null): void {
    this.danger = danger;
    this.perilReason = failReason;
  }

  private makeGate(name: string, prefab: ObjectPrefab | null, leftName: string, rightName: string, delay: number): Gate {
    const piece = this.piece(name, this.root, delay);
    const obj = this.joProp(prefab, piece.obj, 0.4);
    const l = obj ? findChild(obj, leftName) : null;
    const r = obj ? findChild(obj, rightName) : null;
    return {
      piece,
      left: l ? l.getTransform() : null,
      right: r ? r.getTransform() : null,
      leftRest: l ? l.getTransform().getLocalRotation() : quat.quatIdentity(),
      rightRest: r ? r.getTransform().getLocalRotation() : quat.quatIdentity(),
      open: 0,
    };
  }

  reset(): void {
    super.reset();
    this.timeVis = 0;
    this.wedgePos = null;
    this.lit = 0;
    this.celebrateT = -1;
    this.finale = 0;
    this.danger = 0;
    this.perilReason = null;
    this.boltVis = 0;
    this.placedAt = -1;
    if (this.built) {
      this.dayGate.open = 0;
      this.nightGate.open = 0;
    }
  }

  // ------------------------------------------------------------------ positions

  private sunBook(t: number): { x: number; h: number } {
    return { x: SUN_X0 + ARC_SPAN * t, h: 1.5 + 5 * Math.sin(Math.PI * t) };
  }

  private moonBook(t: number): { x: number; h: number } {
    return { x: MOON_X0 - ARC_SPAN * t, h: 1.5 + 5 * Math.sin(Math.PI * t) };
  }

  private lampHead(): vec3 {
    return this.lamp.tr.getWorldTransform().multiplyPoint(LAMP_HEAD_LOCAL);
  }

  private wedgeHome(f: BtpBookFrame, s: TimeState): vec3 {
    const p = WEDGE_AT[s.wedge];
    return f.toWorld(p.x, p.y, 0);
  }

  // ------------------------------------------------------------------ handles

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built) return [];
    const s = state as TimeState;
    const d = derived as TimeDerived;
    const J = this.joScale(f);
    const out: BtpHandle[] = [];
    if (d.gatesOpen && !s.lamp) {
      // The last step alone: the ember to the lamp.
      out.push({
        key: "ember", id: "ember", kind: "carry", grab: this.ember.tr.getWorldPosition().add(f.normal.uniformScale(0.8 * J)),
        radiusCm: 2.2 * J, value: 0, target: this.lampHead(),
      });
      return out;
    }
    out.push({
      key: "sun", id: "time", kind: "slide", grab: this.sun.tr.getWorldPosition().add(f.normal.uniformScale(1.6 * J)),
      radiusCm: 2.4 * J, value: s.time, axis: "x", span: ARC_SPAN, sign: 1,
      snaps: [{ to: 0, within: 0.06 }, { to: 1, within: 0.06 }],
    });
    out.push({
      key: "moon", id: "time", kind: "slide", grab: this.moon.tr.getWorldPosition().add(f.normal.uniformScale(1.5 * J)),
      radiusCm: 2.4 * J, value: s.time, axis: "x", span: ARC_SPAN, sign: -1,
      snaps: [{ to: 0, within: 0.06 }, { to: 1, within: 0.06 }],
    });
    if (s.wedge !== "placed" && (d.wedgeVisible || s.wedge === "held")) {
      const seat = WEDGE_AT.placed;
      out.push({
        key: "wedge", id: "wedge", kind: "carry", grab: this.wedge.tr.getWorldPosition().add(f.normal.uniformScale(0.8 * J)),
        radiusCm: 2 * J, value: 0, target: f.toWorld(seat.x, seat.y, 0),
      });
    }
    return out;
  }

  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null {
    const f = this.frame;
    const s = state as TimeState;
    const d = derived as TimeDerived;
    if (!f || !this.built) return null;
    // The lamp before the gates are open: the ember is still out of reach.
    if (!d.gatesOpen && !s.lamp && point.distance(this.lampHead()) < Math.max(3, 2.5 * this.joScale(f))) {
      return { key: "ember", action: { id: "ember" }, say: "The lamp is not lit yet. Both gates must open first." };
    }
    // The ember waiting small in the fold: it cannot be lifted until both gates are open.
    const fold = f.toWorld(EMBER_HOME.x, EMBER_HOME.y, 0);
    if (!d.gatesOpen && !s.lamp && point.distance(fold) < Math.max(3, 2.5 * this.joScale(f))) {
      return { key: "ember", action: { id: "ember" }, say: "The ember will not leave the fold until both gates are open." };
    }
    return null;
  }

  inSeat(id: BtpActionId, book: vec3): boolean {
    const f = this.frame;
    if (!f) return false;
    const J = this.joScale(f);
    if (id === "wedge") {
      const p = WEDGE_AT.placed;
      return f.distanceCm(book.x, book.y, p.x, p.y) <= WEDGE_SEAT_CM * J;
    }
    if (id === "ember") {
      return f.distanceCm(book.x, book.y, LAMP.x, LAMP.y) <= EMBER_SEAT_CM * J;
    }
    return false;
  }

  celebrate(): void {
    this.celebrateT = 0;
  }

  beatSource(i: number): vec3 | null {
    if (!this.built) return null;
    if (i === 0 || i === 1) return this.wedge.tr.getWorldPosition();
    if (i === 2) return this.dayGate.piece.tr.getWorldPosition();
    if (i === 3) return this.lampHead();
    return null;
  }

  // ------------------------------------------------------------------ per frame

  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void {
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as TimeState;
    const d = derived as TimeDerived;
    const snap = this.tick(dt);
    const J = this.joScale(f);
    const ease = (rate: number) => (snap ? 1 : 1 - Math.exp(-rate * dt));
    this.timeVis = lerp(this.timeVis, s.time, this.heldId(drag) === "time" ? 1 : ease(12));
    this.lit = lerp(this.lit, s.lamp ? 1 : 0, ease(3));
    if (this.celebrateT >= 0) this.celebrateT += dt;
    const stand = this.standing(f);
    const t = this.timeVis;

    // Static: posed only while it fades in or after a re-frame.
    if (this.layoutDirty) this.layoutPageArt(f, ART_BRIGHTNESS);
    this.layoutHours(f, t, J);
    this.layoutDiorama(f, t, J, ease(2));

    // Gates: the storyboard's openness (the day gate strains against its bolt in the morning).
    const dayIntent = clamp01((0.45 - s.time) / 0.25);
    const dayTarget = d.dayOpen ? 1 : s.wedge === "placed" ? 0.92 * dayIntent : dayIntent * 0.14;
    const nightTarget = d.nightOpen ? 1 : 0.9 * clamp01((s.time - 0.47) / 0.33);
    this.dayGate.open = lerp(this.dayGate.open, dayTarget, ease(5));
    this.nightGate.open = lerp(this.nightGate.open, nightTarget, ease(5));
    this.layoutGate(f, this.dayGate, DAY_GATE, stand, J, this.shake("sun", 0.2 * J));
    this.layoutGate(f, this.nightGate, NIGHT_GATE, stand, J, 0);

    // Sun and crescent on their arcs, rising out of the page at noon / midnight.
    const sb = this.sunBook(t);
    const mb = this.moonBook(t);
    this.pose(this.sun, f.toWorld(sb.x, ARC_Y, sb.h * J), stand, J * lerp(1, 0.75, t));
    this.pose(this.moon, f.toWorld(mb.x, ARC_Y, mb.h * J), stand, J * lerp(0.8, 1.05, t));

    // Lamp, tree, monument.
    if (this.layoutDirty) {
      this.pose(this.lamp, f.toWorld(LAMP.x, LAMP.y, 0), stand, J);
      this.pose(this.tree, f.toWorld(TREE.x, TREE.y, 0), stand, J * 0.85);
      this.pose(this.monument, f.toWorld(MONUMENT.x, MONUMENT.y, 0), stand, J * 0.8);
    }
    if (this.lampEmber && this.lampEmber.enabled !== s.lamp) this.lampEmber.enabled = s.lamp;

    this.layoutWedge(f, s, d, drag, J, stand, ease(10));
    this.layoutBolt(f, s, d, J, ease(4));
    this.layoutEmber(f, s, d, drag, J, stand, ease(12));
    this.layoutLight(f, s, d, J);
    this.layoutBird(f, J, stand);
    this.tock();
  }

  private layoutDiorama(f: BtpBookFrame, t: number, J: number, k: number): void {
    this.finale = lerp(this.finale, this.celebrateT >= 0 ? 1 : 0, k);
    const fin = this.finale;
    // Day sky dims as night rises; at the finale the sky is daylight again and night recedes.
    if (this.dayStage) {
      this.dayStage.layout(f, this.reveal * (1 - 0.7 * t * (1 - fin)));
      this.dayStage.setPeril(this.danger, this.time);
    }
    if (this.nightStage) {
      this.nightStage.layout(f, this.reveal * (0.25 + 0.75 * t) * (1 - 0.9 * fin));
      this.nightStage.setPeril(this.danger, this.time);
    }
    const rot = this.flat(f);
    const rk = Math.min(1, this.reveal / 1.2);
    const lit = Math.max(this.lit, fin);
    if (this.streetPoolTr) {
      this.streetPoolTr.setWorldPosition(f.toWorld(LAMP.x, LAMP.y + 20, 0.07 * f.propScale));
      this.streetPoolTr.setWorldRotation(rot);
      this.streetPoolTr.setWorldScale(lit > 0.01 || t > 0.5
        ? new vec3(180 * f.cmPerUnitX, 0.1, 110 * f.cmPerUnitY) : vec3.one().uniformScale(1e-4));
      setGlowK(this.streetPoolMat, WARM, rk * (0.1 * t + 0.3 * lit));
    }
    // Stars wink out one by one in peril (paradox collapse), and by daylight.
    const hot = this.danger >= 0.6 && (this.perilReason === null || this.perilReason === "paradox_collapse");
    const sprog = hot ? clamp01((this.danger - 0.6) / 0.4) : 0;
    for (let i = 0; i < this.starTr.length; i++) {
      const st = STARS[i];
      const out = clamp01(sprog * 1.6 - (i / this.starTr.length) * 0.6);
      const twinkle = 0.7 + 0.3 * Math.sin(this.time * 2 + i * 1.7);
      const a = clamp01((t - 0.45) / 0.4) * (1 - fin) * (1 - out) * twinkle * rk;
      this.starTr[i].setWorldPosition(f.toWorld(st[0], st[1], 0.06 * f.propScale));
      this.starTr[i].setWorldScale(vec3.one().uniformScale(Math.max(1e-4, (0.35 + 0.15 * (i % 3)) * J * (a > 0.01 ? 1 : 0))));
      setGlowK(this.starMat[i], PALETTE.WARM_SUN, 0.9 * a);
    }
    // Vermilion paradox shiver across the night wash.
    if (hot) {
      const sh = (0.5 + 0.5 * Math.sin(this.time * 22)) * sprog;
      setGlowK(this.gateGlowMat, PALETTE.VERMILION, 0.25 * sh);
    }
    // The colophon, once the dove has gone up into the daylight.
    const show = clamp01((this.celebrateT - 2.2) / 1.5) * fin;
    if (this.plateTr && this.rimTr && this.colophonTr) {
      const stand = this.standing(f);
      const at = f.toWorld(450, 500, 3 * J);
      const w = 300 * f.cmPerUnitX;
      const h = 44 * f.cmPerUnitY;
      const on = show > 0.01;
      const sc = (tr: Transform, ww: number, hh: number, d: number) => {
        tr.setWorldPosition(at);
        tr.setWorldRotation(stand);
        tr.setWorldScale(on ? new vec3(ww, hh, d) : vec3.one().uniformScale(1e-4));
      };
      sc(this.rimTr, w * 1.04, h * 1.12, 0.05 * J);
      sc(this.plateTr, w, h, 0.08 * J);
      this.plateTr.setWorldPosition(at.add(f.towardReader.uniformScale(0.05 * J)));
      setGlowK(this.rimMat, PALETTE.GILT, 0.8 * show);
      setGlowK(this.plateMat, PALETTE.GESSO, 0.55 * show);
      this.colophonTr.setWorldPosition(at.add(f.towardReader.uniformScale(0.2 * J)));
      this.colophonTr.setWorldRotation(stand);
      this.colophonTr.setWorldScale(vec3.one().uniformScale(on ? 2.2 * f.propScale : 1e-4));
      if (this.colophon) {
        this.colophon.text = on ? COLOPHON : "";
        this.colophon.textFill.color = new vec4(0.55, 0.38, 0.12, show);
      }
    }
  }

  private layoutGate(f: BtpBookFrame, g: Gate, at: { x: number; y: number }, stand: quat, J: number, nudge: number): void {
    this.pose(g.piece, f.toWorld(at.x, at.y, 0).add(f.right.uniformScale(nudge)), stand, J);
    const a = (GATE_MAX_DEG * Math.PI) / 180 * g.open;
    // Both leaves swing away from the reader (into the garden).
    if (g.left) g.left.setLocalRotation(quat.angleAxis(-a, vec3.up()).multiply(g.leftRest));
    if (g.right) g.right.setLocalRotation(quat.angleAxis(a, vec3.up()).multiply(g.rightRest));
  }

  private layoutWedge(f: BtpBookFrame, s: TimeState, d: TimeDerived, drag: BtpDragView | null, J: number, stand: quat, k: number): void {
    const visible = s.wedge !== "hidden" || d.wedgeVisible;
    const carrying = !!drag && drag.id === "wedge" && drag.moved && !!drag.carryWorld;
    let target = this.wedgeHome(f, s);
    // In the hand for the whole carry (the book's seat ring says when letting go will be taken);
    // let go, it glides to its seat or home.
    if (carrying) target = drag!.carryWorld as vec3;
    // In book coordinates, so a resting wedge rides with the tracked page instead of trailing it.
    const tb = f.toBook(target);
    this.wedgePos = !this.wedgePos || carrying ? tb : vec3.lerp(this.wedgePos, tb, k);
    const at = f.toWorld(this.wedgePos.x, this.wedgePos.y, this.wedgePos.z);
    // Through pose() so a completed step can make it hop.
    this.pose(this.wedge, at, this.carryLean("wedge", at, carrying).multiply(stand), visible ? J : 1e-4);
    // Its seat at the night gate's foot is drawn by the book (one seat ring for every carry).
  }

  /** The ember as last drawn (book coordinates, z = height in cm), so a release glides instead of jumping. */
  private emberPos: vec3 | null = null;
  private emberScale = 0;

  private layoutEmber(f: BtpBookFrame, s: TimeState, d: TimeDerived, drag: BtpDragView | null, J: number, stand: quat, k: number): void {
    const carrying = !!drag && drag.id === "ember" && drag.moved && !!drag.carryWorld;
    let pos = f.toWorld(EMBER_HOME.x, EMBER_HOME.y, 0);
    if (carrying) {
      pos = drag!.carryWorld as vec3;
    } else if (s.lamp) {
      // Let go at the lamp: it glides into the head and goes out there as the lamp lights.
      pos = this.lampHead();
    }
    const show = !s.lamp && d.gatesOpen;
    // Before the gates open the ember waits, small, in the fold; once lit it lives in the lamp.
    const scale = s.lamp ? 1e-4 : show || carrying ? 1.4 * J : 0.7 * J;
    const follow = carrying || !this.emberPos;
    const pb = f.toBook(pos);
    this.emberPos = follow ? pb : vec3.lerp(this.emberPos!, pb, k);
    this.emberScale = follow ? scale : lerp(this.emberScale, scale, k);
    const at = f.toWorld(this.emberPos.x, this.emberPos.y, this.emberPos.z);
    this.pose(this.ember, at, this.carryLean("ember", at, carrying).multiply(quat.angleAxis(-0.4, f.normal).multiply(stand)), Math.max(1e-4, this.emberScale));
  }

  private flat(f: BtpBookFrame): quat {
    return quat.lookAt(f.towardReader, f.normal);
  }

  /** The storyboard's page shades (scene.js gateStage): slate over the left page at 0.22 x time,
   *  violet over the right at 0.18 x day, and an aureole by the night gate growing with time.
   *  On the additive display a shade is a faint tint, not a darkening. */
  private layoutHours(f: BtpBookFrame, t: number, J: number): void {
    const rot = this.flat(f);
    const k = Math.min(1, this.reveal / 1.2);
    const wash = (tr: Transform, x0: number, x1: number) => {
      tr.setWorldPosition(f.toWorld((x0 + x1) / 2, 300, 0.04 * f.propScale));
      tr.setWorldRotation(rot);
      tr.setWorldScale(new vec3((x1 - x0) * f.cmPerUnitX, 0.02, 560 * f.cmPerUnitY));
    };
    wash(this.nightWashTr, 24, 446);
    wash(this.dayWashTr, 454, 876);
    setGlowK(this.nightWashMat, SLATE, 0.22 * t * k);
    setGlowK(this.dayWashMat, VIOLET, 0.18 * (1 - t) * k);
    this.gateGlowTr.setWorldPosition(f.toWorld(648, 384, 0.06 * f.propScale));
    this.gateGlowTr.setWorldRotation(rot);
    this.gateGlowTr.setWorldScale(t > 0.01
      ? new vec3((170 * t + 50) * f.cmPerUnitX, 0.1, (55 + 60 * t) * f.cmPerUnitY)
      : vec3.one().uniformScale(1e-4));
    // The storyboard's aureole is a gradient that fades out; a flat disc reads far brighter, so
    // it is drawn at the gradient's core size and about a quarter of its opacity.
    setGlowK(this.gateGlowMat, WARM, 0.1 * t * k);
  }

  private layoutLight(f: BtpBookFrame, s: TimeState, d: TimeDerived, J: number): void {
    const head = this.lampHead();
    const flicker = 0.92 + 0.08 * Math.sin(this.time * 9) * Math.sin(this.time * 3.3);
    this.lampGlowTr.setWorldPosition(head);
    this.lampGlowTr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, (1.4 + 0.8 * this.lit) * J * this.lit)));
    setGlowK(this.lampGlowMat, WARM, 0.75 * this.lit * flicker);
    // The Empire of Light: lit under a daylight sky, night pools around the lamp on the page.
    const dusk = s.lamp ? clamp01((0.62 - s.time) / 0.42) : 0;
    // The pool fills the lower left page around the lamp (storyboard: y 338-588 at 0.86 x dusk).
    const pool = this.lit * (0.25 + 0.61 * dusk);
    const base = f.toWorld(237, 463, 0.05);
    this.poolTr.setWorldPosition(base);
    this.poolTr.setWorldRotation(this.flat(f));
    this.poolTr.setWorldScale(pool > 0.01 ? new vec3(426 * f.cmPerUnitX, 0.15, 250 * f.cmPerUnitY) : vec3.one().uniformScale(1e-4));
    setGlowK(this.poolMat, NIGHT, 0.22 * pool);
  }

  /** The bolt across the day gate: drawn back along its rail by the set wedge, through the filament. */
  private layoutBolt(f: BtpBookFrame, s: TimeState, d: TimeDerived, J: number, k: number): void {
    const placed = s.wedge === "placed";
    if (placed && this.placedAt < 0) this.placedAt = this.time;
    if (!placed) this.placedAt = -1;
    this.boltVis = lerp(this.boltVis, placed ? 1 : 0, k);
    const h = BOLT_H_CM * J;
    const x = BOLT.x + BOLT.travel * this.boltVis;
    const rot = quat.lookAt(f.towardReader, f.normal);
    const cm = f.cmPerUnitX;
    this.boltTr.setWorldPosition(f.toWorld(x, BOLT.y, h));
    this.boltTr.setWorldRotation(rot);
    this.boltTr.setWorldScale(new vec3(BOLT.len * cm, 0.35 * J, 0.35 * J));
    const r0 = BOLT_RAIL.x0 + 76 * this.boltVis;
    this.railTr.setWorldPosition(f.toWorld((r0 + BOLT_RAIL.x1) / 2, BOLT.y, h - 0.25 * J));
    this.railTr.setWorldRotation(rot);
    this.railTr.setWorldScale(new vec3(Math.max(0.01, (BOLT_RAIL.x1 - r0) * cm), 0.12 * J, 0.12 * J));
    // The filament (seat -> bolt), faint while the wedge can be set, brighter once it is.
    const ready = d.nightOpen && !placed && (s.wedge === "held" || d.wedgeVisible);
    const a = f.toWorld(WEDGE_AT.placed.x, WEDGE_AT.placed.y, 0.3 * J);
    const b = f.toWorld(BOLT.x + 43, BOLT.y, h);
    const along = b.sub(a);
    const show = (ready || placed) && !s.lamp;
    if (show) {
      this.linkTr.setWorldPosition(a.add(b).uniformScale(0.5));
      this.linkTr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
      this.linkTr.setWorldScale(new vec3(0.1 * J, 0.1 * J, along.length));
    } else this.linkTr.setWorldScale(vec3.one().uniformScale(1e-4));
    setGlowK(this.linkMat, CUE, show ? (placed ? 0.45 : 0.22) : 0);
    // On setting the wedge a spark runs the filament to the bolt.
    const u = this.placedAt < 0 ? -1 : (this.time - this.placedAt) / 0.9;
    const run = u >= 0 && u <= 1;
    this.pulseTr.setWorldPosition(a.add(along.uniformScale(Math.max(0, Math.min(1, u)))));
    this.pulseTr.setWorldScale(vec3.one().uniformScale(run ? 0.9 * J : 1e-4));
    setGlowK(this.pulseMat, CUE, run ? 0.95 : 0);
  }

  /** The ending: the bird rises from the lamp, circles once and leaves the book. */
  private layoutBird(f: BtpBookFrame, J: number, stand: quat): void {
    const t = this.celebrateT < 0 ? -1 : this.celebrateT / BIRD_FLIGHT_S;
    if (t < 0 || t > 1) {
      this.bird.tr.setWorldScale(vec3.one().uniformScale(1e-4));
      return;
    }
    const head = this.lampHead();
    const angle = t * Math.PI * 2.2;
    const r = 4 * J * t;
    // Storyboard: the bird circles up off the lamp, then comes out of the book toward the
    // reader, growing 0.6 -> 3.8x as it nears and fading as it passes.
    // Finale: it spirals up off the lamp and exits straight upward into the daylight sky.
    const out = t * t;
    const offset = f.right.uniformScale(Math.cos(angle) * r * (1 - out))
      .add(f.towardReader.uniformScale(-Math.sin(angle) * r * (1 - out)))
      .add(f.normal.uniformScale(2 * J + 45 * J * out));
    const fade = t < 0.85 ? 1 : 1 - (t - 0.85) / 0.15;
    const facing = quat.angleAxis(-angle - Math.PI / 2, f.normal).multiply(stand);
    this.bird.tr.setWorldPosition(head.add(offset));
    this.bird.tr.setWorldRotation(facing);
    this.bird.tr.setWorldScale(vec3.one().uniformScale(Math.max(1e-4, J * (0.6 + 1.2 * out) * Math.min(1, t * 6) * fade)));
  }

  destroy(): void {
    this.dayStage?.destroy();
    this.nightStage?.destroy();
    this.dayStage = null;
    this.nightStage = null;
    super.destroy();
  }
}
