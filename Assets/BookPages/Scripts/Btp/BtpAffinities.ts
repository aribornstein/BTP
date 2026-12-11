/**
 * BtpAffinities — the 3D view of spread I, "Elective Affinities" (plain TS, not a @component).
 *
 * Storyboard (scene.js affinities(), art/affinities.webp): two brass cages in two painted
 * rooms, slate-blue left, terracotta right. An egg nest slides into the open left cage while
 * a LINKED perch slides out of the right cage. A faint brass wire joins the two across the
 * spine. The perch's tip exposes a brass catch; pulling it unlocks two linked doors (one
 * opens as its twin closes). The freed bird steps onto its cage and is carried across the
 * spine to perch over the egg (Magritte: the huge egg in the cage).
 * 3D layout: x/y are the storyboard's own book coordinates (900 x 600 viewBox); heights are
 * cm for a 15 cm reference page and scale with the measured book (S).
 *   - Cages stand on the page centre line (storyboard y 359) and face OUTWARD, so the nest
 *     rides its rail straight through the left door.
 *   - The egg is a lit ivory ovoid that fills most of the cage height (the painting's subject).
 *   - The perch is a bright rod that pierces the right cage wall (away from the reader, clear
 *     of the door) and runs along its own rail. The catch hangs from its tip, small and dim
 *     until exposed, then bright. Once used it STAYS, pulled (latched changes stay visible).
 *   - Doors hinge on the reader side and fold back flat when open, clear of the nest.
 *   - One step at a time: only the parts the current step uses are grabbable, and only they
 *     are amber (HANDLE) and breathe; used parts settle to quiet brass. Close-set props never
 *     compete for a pinch. A tap on a part that is not yet movable (a locked door) is a probe:
 *     the engine says why (the storyboard's "The brass catch is holding both doors.").
 *   - Brightness for the additive display: things you can move (amber HANDLE) brightest; the
 *     egg and dove (ivory) next; state (studs, glows); decoration (rooms, rails, sky) faint.
 *   - The storyboard's own painting (art/affinities.webp: two rooms, slate-blue and terracotta,
 *     arches on the sea, cumulus) lies on the real pages as light, exactly where the storyboard
 *     draws it (book x 24..876, y 19..577), fading in as the spread opens. The props stand on
 *     it. Only if the image is missing is the room drawn in lines instead (arch, cumulus,
 *     horizon, ledge).
 * Static parts are posed only while they pop in or after a re-frame (layoutDirty).
 * Reads state only; never changes it (the controller does). Must not: read input or touch UI.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import type { BtpActionId, CagesDerived, CagesState, Derived, SpreadState } from "./BtpEngine";
import { BRASS, CUE, HANDLE, IVORY, LEFT_TINT, RIGHT_TINT, WARM, dim, meshObject, setGlow, setGlowK, unitBox, unitCylinder, unitQuad, unitRing, unitSphere, WHITE_GLOW } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpHingeHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, lerp } from "./BtpViewBase";
import { PaperTheatreStage } from "./BtpDiorama";
import { ART_BRIGHTNESS, PALETTE } from "./BtpLightRig";

// ---- storyboard layout (book units) ----
const LEFT_CAGE_X = 239;
const RIGHT_CAGE_X = 661;
const ROW_Y = 360;
const NEST_X0 = 110;
const NEST_SPAN = 128;
const NEST_RAIL: [number, number] = [91, 273];
const PERCH_SPAN = 63;
const CATCH_SPAN = 39;
const HORIZON_Y = 205;
const LEDGE_Y = 555;
const CLOUD_Y = 95;
/** Where the storyboard draws the painting (scene.js: x 24, y 19, 852 x 558), and how bright. */
const ART_RECT: [number, number, number, number] = [24, 19, 876, 577];
/** Solved egg swell, shadow pool size (cm), and the catch pull below which a release is a failed tug. */
const EGG_SWELL = 1.35;
const SHADOW_R_CM = 3.4;
const CATCH_FAIL_PULL = 0.65;
const ART_FADE_S = 1.2;

// ---- prop geometry (cm at the 15 cm reference page; multiplied by the prop scale S) ----
const CAGE_RADIUS = 2.7; // the door plane, in front of the cage axis
const DOOR_HALF = 0.95;
const DOOR_BASE = 0.45;
/** Open = folded back flat against the cage front on the reader side (clear of the nest). */
const DOOR_MAX_DEG = 165;
const PERCH_H = 2.5;
/** The rod runs this far to the far side of the cage axis, so it clears the door leaf. */
const ROD_SIDE = 1.5;
/** Rod tip distance outward from the cage axis with the nest out (it already pokes through). */
const ROD_TIP_OUT0 = 4.4;
const CAGE_TOP_H = 6.9;
const BIRD_ON_TOP_OFFSET = 26; // book units toward the spine from the cage axis
const SEAT_RADIUS_CM = 5.5;
/** The egg: width and height (cm), the painting's oversized egg. */
const EGG_W = 1.9;
const EGG_H = 4.4;
/** The room arch at each outer edge: pilaster height and the arch's span in book y. */
const PILASTER_H = 3.2;
const ARCH_Y: [number, number] = [170, 470];
const ARCH_SEGMENTS = 6;
/** Link dots show while a linked part moves, and this long after a beat (s). */
const LINK_AFTER_BEAT_S = 2.2;
const CORD_SEGMENTS = 8;

// ---- minimum on-glass sizes (cm). ~1 degree at 55 cm is ~1 cm; nothing smaller than a few mm. ----
const MIN_DOT_CM = 0.45;
const MIN_RAIL_CM = 0.28;
const MIN_ROD_CM = 0.5;
const MIN_KNOB_CM = 0.9;

interface Rail {
  bar: Piece;
  fittings: Piece[];
}

/** One door, described once: which way its hinge sits and how its openness maps to the engine. */
interface DoorSpec {
  key: string;
  /** Cage-local X of the hinge (the reader side): -1 on the left cage, +1 on the right. */
  hingeSide: number;
  /** Engine door value <-> this door's openness (its own inverse: the egg door closes as the bird door opens). */
  openOf: (door: number) => number;
}

interface Door {
  spec: DoorSpec;
  pivot: Transform;
  knob: Transform;
  knobMat: Material | null;
}

const EGG_DOOR: DoorSpec = { key: "egg-door", hingeSide: -1, openOf: (v) => 1 - v };
const BIRD_DOOR: DoorSpec = { key: "bird-door", hingeSide: 1, openOf: (v) => v };

export class BtpAffinities extends BtpViewBase implements BtpSpreadView {
  private celebrateT = -1;

  private cagePrefab: ObjectPrefab | null;
  private doorPrefab: ObjectPrefab | null;
  private dovePrefab: ObjectPrefab | null;
  private nestPrefab: ObjectPrefab | null;
  private artTr: Transform | null = null;
  private artMat: Material | null = null;

  private leftCage: Piece;
  private rightCage: Piece;
  private rims: Transform[] = [];
  private eggDoor: Door;
  private birdDoor: Door;
  private nest: Piece;
  private eggMat: Material | null = null;
  private nestGlow: SceneObject;
  private nestGlowMat: Material | null = null;
  private bird: Piece;
  private rod: Piece;
  private rodKnob: Piece;
  private rodMat: Material | null = null;
  private catchPiece: Piece;
  private catchStem: Piece;
  private catchMat: Material | null = null;
  private nestRail: Rail;
  private perchRail: Rail;
  private cord: Transform[] = [];
  private cordMat: Material | null = null;
  private room: { tr: Transform; page: number; part: string; i: number }[] = [];
  private linkDots: RenderMeshVisual[] = [];
  private linkMats: [Material | null, Material | null] = [null, null];
  private arcDots: SceneObject[] = [];
  private arcMat: Material | null = null;
  private halo: Piece;
  private glowBaseMat: Material | null;
  private stage: PaperTheatreStage | null = null;
  private shadows: Piece[] = [];
  private rimMat: Material | null = null;
  private eggTr: Transform | null = null;
  private radiance: Piece;
  private radianceMat: Material | null = null;
  private cracks: Piece[] = [];
  private crackMat: Material | null = null;
  private eggScale = 1;
  private crackK = 0;
  private danger = 0;
  private failReason: string | null = null;
  private catchBounce = 0;
  private catchPeak = 0;
  private haloMat: Material | null = null;

  // smoothed pose
  private nestPos = 0;
  private leftOpen = 1;
  private rightOpen = 0;
  private birdWorld: vec3 | null = null;
  /** Where it rests between frames, in book coordinates: a tracking correction carries it with the page. */
  private birdBook: vec3 | null = null;
  private catchPull = 0;
  private beatCount = 0;
  private linkFlash = 0;

  /** 0..1, slow: grabbable parts breathe in scale and light (hue alone washes out on paper). */
  private get breathe(): number {
    return 0.5 + 0.5 * Math.sin(this.time * 3.2);
  }
  private flap = 0;

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpSpread_ElectiveAffinities");
    this.glowBaseMat = glowBase;
    // requireAsset needs literal paths.
    this.cagePrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpBirdcage.glb"));
    this.doorPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpCageDoor.glb"));
    this.dovePrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpDove.glb"));
    this.nestPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpNestEgg.glb"));
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    const box = unitBox();
    const sphere = unitSphere();
    const ring = unitRing();
    const paleBrass = new vec4(1.0, 0.9, 0.72, 1);

    // The painting first (drawn behind everything else).
    // (BtpPageArt.mat: the Unlit graph with its base texture on, additive, two-sided, no depth write.)
    this.artMat = this.art(() => requireAsset("../../Materials/BtpPageArt.mat"));
    if (this.artMat) {
      try {
        let art: Asset | null = null;
        try { art = requireAsset("../../Textures/BtpAffinitiesArt_Clean.png"); } catch (e) { art = null; } // props painted out, if present
        this.artMat.mainPass.baseTex = (art || requireAsset("../../Textures/BtpAffinitiesArt.png")) as Texture;
        this.artTr = meshObject("PageArt", this.root, unitQuad(), this.artMat).getTransform();
      } catch (e) {
        print("[BtpAffinities] missing painting: " + e);
      }
    }
    // Paper-theatre staging: Magritte sky far back, Joy's painted salon walls midground, gilt proscenium.
    // Textures are guarded: a missing one falls back to a plain tint.
    const joyTex = (load: () => Asset): (() => Asset | null) => () => {
      try {
        return load();
      } catch (e) {
        return null;
      }
    };
    this.stage = new PaperTheatreStage(this.root, this.glowBaseMat, [
      { name: "SkyBackdrop", depthCm: 7, widthFrac: 1.1, heightFrac: 0.95, tint: PALETTE.MAGRITTE_SKY, alpha: 0.5, parallaxGain: 0.6 },
      {
        name: "SalonLeftWall", depthCm: 3.5, widthFrac: 0.48, heightFrac: 0.8, offsetX: -0.25, tint: LEFT_TINT, alpha: ART_BRIGHTNESS * 0.7,
        texLoader: joyTex(() => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/turquoise-painted-wall-mirror-tile.png")),
      },
      {
        name: "SalonRightWall", depthCm: 3.5, widthFrac: 0.48, heightFrac: 0.8, offsetX: 0.25, tint: RIGHT_TINT, alpha: ART_BRIGHTNESS * 0.7,
        texLoader: joyTex(() => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/terracotta-painted-wall-mirror-tile.png")),
      },
      {
        name: "SalonLedgeL", depthCm: 2.2, widthFrac: 0.46, heightFrac: 0.07, offsetX: -0.25, offsetY: 0.02, tint: LEFT_TINT, alpha: ART_BRIGHTNESS * 0.8,
        texLoader: joyTex(() => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/left-limestone-ledge-mirror-tile.png")),
      },
      {
        name: "SalonLedgeR", depthCm: 2.2, widthFrac: 0.46, heightFrac: 0.07, offsetX: 0.25, offsetY: 0.02, tint: RIGHT_TINT, alpha: ART_BRIGHTNESS * 0.8,
        texLoader: joyTex(() => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/right-terracotta-ledge-mirror-tile.png")),
      },
    ]);
    // Daylight inside the cage, and paper over the painted cage so the 3D one is not doubled.
    this.stage.addSkyPortal("CagePortal", LEFT_CAGE_X / 900 - 0.5, 0.03, 0.16, 0.34, 1.5);
    this.stage.addCutoutMask("CageCutout", LEFT_CAGE_X, ROW_Y, 0.2, 0.42, undefined, () => { try { return requireAsset("../../Textures/Cutouts/BtpAffinitiesClean.png") as Asset; } catch (e) { return null; } });
    // Without it, the rooms are drawn in lines of light.
    const ivoryMat = this.glow(dim(IVORY, 0.34));
    for (let page = 0; page < 2 && !this.artTr; page++) {
      // The room's colour lives in its horizon and ledge (slate-blue / terracotta); its
      // architecture and clouds are painted ivory light, as in the painting.
      const tintMat = this.glow(dim(page === 0 ? LEFT_TINT : RIGHT_TINT, 0.3));
      const add = (part: string, mesh: RenderMesh, i: number) => {
        const mat = part === "horizon" || part === "ledge" || part === "sea" ? tintMat : ivoryMat;
        this.room.push({ tr: meshObject("Room_" + part, this.root, mesh, mat).getTransform(), page, part, i });
      };
      add("horizon", box, 0);
      add("ledge", box, 0);
      add("sea", box, 0);
      add("pilaster", box, 0);
      add("pilaster", box, 1);
      for (let i = 0; i < ARCH_SEGMENTS; i++) add("arch", box, i);
      for (let i = 0; i < 5; i++) add("cloud", sphere, i);
    }

    // Cages with a faint rim of light at the base, and their doors.
    this.leftCage = this.piece("LeftCage", this.root, 0);
    this.rightCage = this.piece("RightCage", this.root, 0.08);
    this.prop(this.cagePrefab, this.leftCage.obj, paleBrass, 0.22);
    this.prop(this.cagePrefab, this.rightCage.obj, paleBrass, 0.22);
    const rimMat = this.glow(dim(BRASS, 0.35));
    this.rimMat = rimMat;
    for (const cage of [this.leftCage, this.rightCage]) {
      const rim = meshObject("CageRim", cage.obj, ring, rimMat);
      rim.getTransform().setLocalPosition(new vec3(0, 0.05, 0));
      rim.getTransform().setLocalScale(new vec3(CAGE_RADIUS * 2.1, 1, CAGE_RADIUS * 2.1));
      this.rims.push(rim.getTransform());
    }
    this.eggDoor = this.buildDoor(this.leftCage, EGG_DOOR, paleBrass, sphere);
    this.birdDoor = this.buildDoor(this.rightCage, BIRD_DOOR, paleBrass, sphere);

    // Nest with its lit egg, and the warm "sheltered" glow.
    this.nest = this.piece("Nest", this.root, 0.18);
    this.prop(this.nestPrefab, this.nest.obj, IVORY, 0.3);
    this.eggMat = this.glow(dim(IVORY, 0.85));
    const egg = meshObject("Egg", this.nest.obj, sphere, this.eggMat);
    egg.getTransform().setLocalPosition(new vec3(0, 0.45 + EGG_H / 2, 0));
    egg.getTransform().setLocalScale(new vec3(EGG_W, EGG_H, EGG_W));
    this.eggTr = egg.getTransform();
    // Solve radiance: warm gilt and sky light filling the cage behind the egg.
    this.radianceMat = this.glow(dim(PALETTE.MAGRITTE_SKY, 0));
    this.radiance = this.piece("Radiance", this.nest.obj, 0);
    meshObject("RadianceOrb", this.radiance.obj, sphere, this.radianceMat);
    this.radiance.obj.enabled = false;
    // Sky crack through the shell (egg_shattered): two bright zigzag slivers on the reader side.
    this.crackMat = this.glow(dim(PALETTE.MAGRITTE_SKY, 0));
    const crackDef: [number, number, number, number, number][] = [
      [0.0, 0.3, 0.16, 0.9, 20], [0.12, -0.5, 0.14, 0.8, -35], [-0.1, -1.2, 0.13, 0.7, 25],
    ];
    for (const c of crackDef) {
      const cp = this.piece("EggCrack", this.nest.obj, 0);
      const cm = meshObject("Crack", cp.obj, box, this.crackMat);
      cm.getTransform().setLocalScale(new vec3(0.1, c[3], 0.06));
      cm.getTransform().setLocalRotation(quat.angleAxis((c[4] * Math.PI) / 180, vec3.forward()));
      cp.tr.setLocalPosition(new vec3(c[0], 0.45 + EGG_H * 0.6 + c[1], EGG_W * 0.46));
      cp.obj.enabled = false;
      this.cracks.push(cp);
    }
    // Negative shadows: gesso pools with an unlit hole, pushed toward the warm left sun.
    const poolMat = this.glow(dim(PALETTE.GESSO, 0.22));
    for (let i = 0; i < 2; i++) {
      const sp = this.piece("NegShadow", this.root, 0.1);
      meshObject("Pool", sp.obj, unitRing(), poolMat).getTransform().setLocalScale(new vec3(SHADOW_R_CM * 2, 1, SHADOW_R_CM * 1.6));
      this.shadows.push(sp);
    }
    this.nestGlowMat = this.glow(dim(WARM, 0));
    this.nestGlow = meshObject("NestGlow", this.nest.obj, ring, this.nestGlowMat);
    this.nestGlow.getTransform().setLocalPosition(new vec3(0, 0.05, 0));
    this.nestGlow.getTransform().setLocalScale(new vec3(5.5, 1, 5.5));

    // Rails the nest and the perch ride on (faint), and the wire that links them.
    this.nestRail = this.buildRail(this.glow(dim(LEFT_TINT, 0.26)), box, sphere);
    this.perchRail = this.buildRail(this.glow(dim(RIGHT_TINT, 0.16)), box, sphere);
    this.cordMat = this.glow(dim(BRASS, 0.18));
    for (let i = 0; i < CORD_SEGMENTS; i++) this.cord.push(meshObject("LinkCord", this.root, box, this.cordMat).getTransform());

    // Perch rod through the right cage wall, its knob, and the catch that hangs at its tip.
    this.rodMat = this.glow(dim(HANDLE, 0.9));
    this.rod = this.piece("PerchRod", this.root, 0.26);
    meshObject("Rod", this.rod.obj, unitCylinder(), this.rodMat);
    this.rodKnob = this.piece("PerchKnob", this.root, 0.26);
    meshObject("Knob", this.rodKnob.obj, sphere, this.rodMat);
    this.catchMat = this.glow(dim(HANDLE, 0.3));
    this.catchStem = this.piece("CatchStem", this.root, 0.3);
    meshObject("Stem", this.catchStem.obj, box, this.catchMat);
    this.catchPiece = this.piece("BrassCatch", this.root, 0.3);
    meshObject("Catch", this.catchPiece.obj, box, this.catchMat);

    // The dove: white, lit well enough to read through the bars.
    this.bird = this.piece("Bird", this.root, 0.34);
    this.prop(this.dovePrefab, this.bird.obj, new vec4(1, 1, 1, 1), 0.8);

    // The link across the spine: dots travel between the two linked mechanisms.
    this.linkMats = [this.glow(dim(LEFT_TINT, 0.3)), this.glow(dim(RIGHT_TINT, 0.3))];
    for (let i = 0; i < 9; i++) {
      const dot = meshObject("LinkDot", this.root, sphere, this.linkMats[0]);
      this.linkDots.push(dot.getComponent("Component.RenderMeshVisual") as RenderMeshVisual);
    }

    // Dotted flight path (and, at the finish, rising motes).
    this.arcMat = this.glow(dim(CUE, 0.85));
    for (let i = 0; i < 11; i++) this.arcDots.push(meshObject("ArcDot", this.root, sphere, this.arcMat));

    // Celebration halo around the perched bird.
    this.haloMat = this.glow(dim(WARM, 0));
    this.halo = this.piece("Halo", this.root, 0);
    meshObject("HaloRing", this.halo.obj, ring, this.haloMat);
    this.halo.obj.enabled = false;
  }

  private buildRail(mat: Material | null, box: RenderMesh, sphere: RenderMesh): Rail {
    const bar = this.piece("Rail", this.root, 0.1);
    meshObject("Bar", bar.obj, box, mat);
    const fittings: Piece[] = [];
    for (let i = 0; i < 2; i++) {
      const f = this.piece("RailFitting", this.root, 0.12);
      meshObject("Fitting", f.obj, sphere, mat);
      fittings.push(f);
    }
    return { bar, fittings };
  }

  private buildDoor(cage: Piece, spec: DoorSpec, tint: vec4, sphere: RenderMesh): Door {
    const pivot = global.scene.createSceneObject("DoorPivot_" + spec.key);
    pivot.setParent(cage.obj);
    pivot.getTransform().setLocalPosition(new vec3(spec.hingeSide * DOOR_HALF, DOOR_BASE, -CAGE_RADIUS));
    const leaf = global.scene.createSceneObject("DoorLeaf");
    leaf.setParent(pivot);
    leaf.getTransform().setLocalPosition(new vec3(-spec.hingeSide * DOOR_HALF, 0, 0));
    this.prop(this.doorPrefab, leaf, tint, 0.22);
    const knobMat = this.glow(dim(HANDLE, 0.4));
    const knob = meshObject("DoorKnob", pivot, sphere, knobMat);
    knob.getTransform().setLocalPosition(new vec3(-spec.hingeSide * DOOR_HALF * 1.8, 1.5, -0.25));
    knob.getTransform().setLocalScale(vec3.one().uniformScale(0.55));
    return { spec, pivot: pivot.getTransform(), knob: knob.getTransform(), knobMat };
  }

  // ------------------------------------------------------------------ BtpSpreadView

  reset(): void {
    super.reset();
    this.celebrateT = -1;
    this.nestPos = 0;
    this.leftOpen = 1;
    this.rightOpen = 0;
    this.birdWorld = null;
    this.birdBook = null;
    this.catchPull = 0;
    this.beatCount = 0;
    this.linkFlash = 0;
    this.flap = 0;
    this.eggScale = 1;
    this.crackK = 0;
    this.danger = 0;
    this.failReason = null;
    this.catchBounce = 0;
    this.catchPeak = 0;
    if (this.built) this.halo.obj.enabled = false;
  }

  setPeril(danger: number, failReason: string | null): void {
    this.danger = Math.max(0, Math.min(1, danger));
    this.failReason = failReason;
  }

  destroy(): void {
    if (this.stage) this.stage.destroy();
    this.stage = null;
    super.destroy();
  }

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built) return [];
    const s = state as CagesState;
    const d = derived as CagesDerived;
    const S = f.propScale;
    const out: BtpHandle[] = [];
    // Solved: every piece is locked in place; nothing stays grabbable.
    if (d.solved) return out;
    // One step at a time: only the parts the current step uses can be grabbed, so on a real
    // hand no two grab spheres compete (the props are close together on a small book).
    // Everything else stays visible; the twin of a linked pair moves on its own.
    if (!d.catchVisible && !s.unlocked) {
      // Step 1: the nest slides in, or the perch slides out (the same link, from either page).
      out.push({
        key: "nest", id: "nest", kind: "slide", grab: this.nest.tr.getWorldPosition().add(f.normal.uniformScale(1.6 * S)),
        radiusCm: 2.4 * S, value: s.nest, axis: "x", span: NEST_SPAN, sign: 1,
      });
      out.push({
        key: "perch", id: "nest", kind: "slide", grab: this.rodKnob.tr.getWorldPosition(),
        radiusCm: 1.6 * S, value: s.nest, axis: "x", span: PERCH_SPAN, sign: 1,
      });
    } else if (!s.unlocked) {
      // Step 2: the catch alone (the perch has done its work; it no longer competes).
      out.push({
        key: "catch", id: "catch", kind: "slide", grab: this.catchPiece.tr.getWorldPosition(),
        radiusCm: 1.8 * S, value: 0, axis: "y", span: CATCH_SPAN, sign: 1,
      });
    } else if (!d.birdFree) {
      // Step 3: either door (one per page; the twin moves by itself, as in the storyboard).
      out.push(this.doorHandle(this.eggDoor, f.right.uniformScale(-1), s.door, S));
      out.push(this.doorHandle(this.birdDoor, f.right, s.door, S));
    }
    if (d.birdFree && !d.perched) {
      out.push({
        key: "bird", id: "bird", kind: "carry", grab: this.bird.tr.getWorldPosition().add(f.normal.uniformScale(1.4 * S)),
        radiusCm: 2.4 * S, value: 0, target: this.perchSeat(f),
      });
    }
    return out;
  }

  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null {
    const f = this.frame;
    const s = state as CagesState;
    if (!f || !this.built || s.unlocked) return null;
    // A locked door: rattle it, so the engine can name the catch.
    for (const door of [this.eggDoor, this.birdDoor]) {
      if (point.distance(door.knob.getWorldPosition()) < Math.max(3, 2.2 * f.propScale)) {
        return { key: door.spec.key, action: { id: "door", value: 0.5 } };
      }
    }
    return null;
  }

  private doorHandle(door: Door, facing: vec3, value: number, S: number): BtpHingeHandle {
    const f = this.frame as BtpBookFrame;
    const spec = door.spec;
    const cageRot = door.pivot.getSceneObject().getParent().getTransform().getWorldRotation();
    // Closed leaf direction from the hinge: across the door opening, away from the hinge.
    const closedDir = cageRot.multiplyVec3(new vec3(-spec.hingeSide, 0, 0));
    return {
      key: spec.key, id: "door", kind: "hinge", grab: door.knob.getWorldPosition(), radiusCm: 1.8 * S, value,
      hinge: door.pivot.getWorldPosition(), closedDir: f.flatten(closedDir), openDir: facing,
      maxAngleRad: (DOOR_MAX_DEG * Math.PI) / 180, toEngine: spec.openOf, fromEngine: spec.openOf,
    };
  }

  private perchSeat(f: BtpBookFrame): vec3 {
    return f.toWorld(LEFT_CAGE_X + BIRD_ON_TOP_OFFSET, ROW_Y, CAGE_TOP_H * f.propScale);
  }

  inSeat(id: BtpActionId, book: vec3): boolean {
    const f = this.frame;
    if (!f || id !== "bird") return false;
    return f.distanceCm(book.x, book.y, LEFT_CAGE_X, ROW_Y) <= SEAT_RADIUS_CM * f.propScale;
  }

  celebrate(): void {
    this.celebrateT = 0;
  }

  beatSource(i: number): vec3 | null {
    if (!this.built) return null;
    if (i === 0) return this.nest.tr.getWorldPosition();
    if (i === 1) return this.catchPiece.tr.getWorldPosition();
    if (i === 2 || i === 3) return this.bird.tr.getWorldPosition();
    return null;
  }

  // ------------------------------------------------------------------ per frame

  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void {
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as CagesState;
    const d = derived as CagesDerived;
    const S = f.propScale;
    const snap = this.tick(dt);
    const k = snap ? 1 : 1 - Math.exp(-14 * dt);
    let beats = 0;
    for (const b of d.beats) if (b) beats++;
    if (beats > this.beatCount) this.linkFlash = LINK_AFTER_BEAT_S;
    this.beatCount = beats;
    this.linkFlash = Math.max(0, this.linkFlash - dt);

    // Smoothed motion toward the engine's state; what the hand holds follows it exactly.
    const held = this.heldId(drag);
    this.nestPos = lerp(this.nestPos, s.nest, held === "nest" ? 1 : k);
    const kd = held === "door" ? 1 : k;
    this.leftOpen = lerp(this.leftOpen, EGG_DOOR.openOf(s.door), kd);
    this.rightOpen = lerp(this.rightOpen, d.birdFree ? 1 : BIRD_DOOR.openOf(s.door), kd);

    const facingL = f.right.uniformScale(-1);
    const facingR = f.right;
    const up = f.normal;
    const away = f.towardReader.uniformScale(-1);
    const perchRailY = ROW_Y - (ROD_SIDE * S) / Math.max(1e-4, f.cmPerUnitY);
    const rodTipMaxX = RIGHT_CAGE_X + (ROD_TIP_OUT0 * S) / Math.max(1e-4, f.cmPerUnitX) + PERCH_SPAN;

    // ---- static layout: only while popping in or right after a re-frame ----
    if (this.layoutDirty) {
      this.pose(this.leftCage, f.toWorld(LEFT_CAGE_X, ROW_Y), f.standingRotation(facingL), S);
      this.pose(this.rightCage, f.toWorld(RIGHT_CAGE_X, ROW_Y), f.standingRotation(facingR), S);
      this.layoutRail(this.nestRail, f, NEST_RAIL[0], NEST_RAIL[1], ROW_Y, S);
      this.layoutRail(this.perchRail, f, RIGHT_CAGE_X - 30, Math.min(890, rodTipMaxX), perchRailY, S);
      this.layoutCord(f, perchRailY, S);
      this.layoutRoom(f, S);
      this.layoutArt(f);
      const sunward = f.right.uniformScale(-0.9 * S);
      this.pose(this.shadows[0], f.toWorld(LEFT_CAGE_X, ROW_Y, 0.05 * S).add(sunward), quat.lookAt(f.towardReader, f.normal), S);
      this.pose(this.shadows[1], f.toWorld(RIGHT_CAGE_X, ROW_Y, 0.05 * S).add(sunward), quat.lookAt(f.towardReader, f.normal), S);
    }

    // ---- doors ----
    const maxRad = (DOOR_MAX_DEG * Math.PI) / 180;
    for (const door of [this.eggDoor, this.birdDoor]) {
      const open = door === this.eggDoor ? this.leftOpen : this.rightOpen;
      const wobble = this.shake(door.spec.key, 0.12) + this.shake("door", 0.12);
      // Opening swings the free edge outward; the hinge side decides the rotation sense.
      door.pivot.setLocalRotation(quat.angleAxis(-door.spec.hingeSide * (open * maxRad + wobble), vec3.up()));
      // Knobs are handles: faint while locked; once unlocked, as bright as their door is open,
      // so "one opens as its twin closes" reads in light too.
      const live = s.unlocked && !d.birdFree;
      if (live) setGlowK(door.knobMat, HANDLE, 0.8 + 0.2 * this.breathe);
      else setGlowK(door.knobMat, BRASS, 0.3);
    }

    // ---- nest and egg ----
    const perilK = this.danger >= 0.6 ? (this.danger - 0.5) * 2 : 0;
    const shiver = perilK * Math.sin(this.time * 47) * 2.2;
    const nestX = NEST_X0 + NEST_SPAN * this.nestPos + this.shake("nest", 6) + shiver;
    this.pose(this.nest, f.toWorld(nestX, ROW_Y), f.standingRotation(f.towardReader), S);
    // Step 1: an amber ring under the nest marks it as a handle (it breathes with the rod).
    // Later: a warm "sheltered" glow once the egg is safe inside.
    const nestStep = !d.catchVisible && !s.unlocked;
    const shelter = d.eggSafe ? 0.6 + 0.2 * Math.sin(this.time * 3) : 0;
    this.nestGlow.enabled = nestStep || shelter > 0;
    if (nestStep) setGlowK(this.nestGlowMat, HANDLE, 0.55 + 0.3 * this.breathe);
    else setGlowK(this.nestGlowMat, WARM, shelter);
    // The egg is the brightest ivory once sheltered: the painting's subject.
    setGlowK(this.eggMat, IVORY, d.eggSafe ? 0.95 + 0.05 * Math.sin(this.time * 3) : 0.75);
    // Solved: the egg swells smoothly 1.0 -> 1.35 and floods the cage with gilt + sky light.
    this.eggScale = lerp(this.eggScale, d.solved ? EGG_SWELL : 1, snap ? 1 : 1 - Math.exp(-3.5 * dt));
    const swell = Math.max(0, Math.min(1, (this.eggScale - 1) / (EGG_SWELL - 1)));
    if (this.eggTr) {
      this.eggTr.setLocalScale(new vec3(EGG_W * this.eggScale, EGG_H * this.eggScale, EGG_W * this.eggScale));
      this.eggTr.setLocalPosition(new vec3(0, 0.45 + (EGG_H * this.eggScale) / 2, 0));
    }
    this.radiance.obj.enabled = swell > 0.01;
    if (this.radiance.obj.enabled) {
      this.radiance.tr.setLocalPosition(new vec3(0, 0.45 + (EGG_H * this.eggScale) / 2, 0));
      this.radiance.tr.setLocalScale(vec3.one().uniformScale(EGG_H * this.eggScale * (1.05 + 0.04 * Math.sin(this.time * 2.5))));
      setGlowK(this.radianceMat, PALETTE.GILT, 0.3 * swell);
    }
    if (swell > 0.01) setGlowK(this.nestGlowMat, PALETTE.MAGRITTE_SKY, 0.5 * swell);
    // Shattered egg: a luminous sky crack inside the shell.
    this.crackK = lerp(this.crackK, this.failReason === "egg_shattered" ? 1 : 0, snap ? 1 : 1 - Math.exp(-8 * dt));
    for (const c of this.cracks) {
      c.obj.enabled = this.crackK > 0.02;
      c.tr.setLocalScale(vec3.one().uniformScale(this.eggScale));
    }
    setGlowK(this.crackMat, PALETTE.MAGRITTE_SKY, this.crackK * (0.8 + 0.2 * Math.sin(this.time * 9)));
    // Rim: brass, or vermilion shivering when in danger.
    if (perilK > 0) setGlowK(this.rimMat, PALETTE.VERMILION, 0.35 + 0.6 * perilK * (0.5 + 0.5 * Math.sin(this.time * 18)));
    else setGlowK(this.rimMat, BRASS, 0.35);
    if (this.stage) {
      this.stage.layout(f, this.reveal);
      this.stage.setPeril(this.danger, this.time);
    }

    // ---- perch rod: from inside the right cage out through its far-side wall ----
    const axis = f.toWorld(RIGHT_CAGE_X, ROW_Y, PERCH_H * S);
    const side = axis.add(away.uniformScale(ROD_SIDE * S));
    const tipOut = ROD_TIP_OUT0 * S + PERCH_SPAN * f.cmPerUnitX * this.nestPos + this.shake("perch", 0.25 * S);
    const rodA = side.sub(facingR.uniformScale(0.8 * S));
    const rodB = side.add(facingR.uniformScale(tipOut));
    this.rod.tr.setWorldPosition(rodA.add(rodB).uniformScale(0.5));
    this.rod.tr.setWorldRotation(quat.lookAt(up, facingR));
    const rodW = Math.max(MIN_ROD_CM, 0.3 * S);
    this.rod.tr.setWorldScale(new vec3(rodW, Math.max(0.01, rodB.distance(rodA)) * this.revealK(this.rod), rodW));
    this.rodKnob.tr.setWorldPosition(rodB);
    const perchLive = !!drag && drag.id === "nest";
    const rodStep = !d.catchVisible && !s.unlocked;
    const knobBreathe = rodStep && !perchLive ? 1 + 0.15 * this.breathe : 1;
    this.rodKnob.tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_KNOB_CM, 0.75 * S) * knobBreathe * this.revealK(this.rodKnob)));
    if (rodStep) setGlowK(this.rodMat, HANDLE, perchLive ? 1.0 : 0.8 + 0.2 * this.breathe);
    else setGlowK(this.rodMat, BRASS, 0.35);

    // ---- catch: tucked small under the tip, exposed by the perch, pulled toward the reader ----
    const pulling = drag && drag.key === "catch" ? Math.max(0, Math.min(1.2, drag.transient)) : 0;
    // A tug released short of the threshold: crisp bounce and shake.
    if (drag && drag.key === "catch") this.catchPeak = Math.max(this.catchPeak, pulling);
    else if (this.catchPeak > 0) {
      if (!s.unlocked && this.catchPeak < CATCH_FAIL_PULL) {
        this.nudge("catch");
        this.catchBounce = 1;
      }
      this.catchPeak = 0;
    }
    this.catchBounce = Math.max(0, this.catchBounce - dt * 3);
    this.catchPull = lerp(this.catchPull, s.unlocked ? 1 : pulling, snap || (drag && drag.key === "catch" && drag.moved) ? 1 : 1 - Math.exp(-25 * dt));
    const exposed = d.catchVisible || s.unlocked;
    const catchK = this.revealK(this.catchPiece) * (exposed ? 1 : 0.5);
    const catchPos = rodB
      .sub(up.uniformScale((exposed ? 1.1 : 0.55) * S))
      .add(f.towardReader.uniformScale((exposed ? 0.9 : 0) * S + 1.3 * S * this.catchPull + this.shake("catch", 0.3 * S)));
    const stem = catchPos.sub(rodB);
    this.catchStem.tr.setWorldPosition(rodB.add(catchPos).uniformScale(0.5));
    this.catchStem.tr.setWorldRotation(quat.lookAt(stem.length > 1e-4 ? stem.normalize() : up, facingR));
    this.catchStem.tr.setWorldScale(new vec3(0.14 * S, 0.14 * S, Math.max(0.01, stem.length) * catchK));
    this.catchPiece.tr.setWorldPosition(catchPos);
    this.catchPiece.tr.setWorldRotation(f.standingRotation(facingR));
    const catchLive = d.catchVisible && !s.unlocked;
    const sz = Math.max(MIN_KNOB_CM, 0.8 * S) * catchK * (catchLive && !(drag && drag.key === "catch") ? 1 + 0.15 * this.breathe : 1);
    const bounce = 1 + 0.35 * this.catchBounce * Math.abs(Math.sin(this.catchBounce * 14));
    this.catchPiece.tr.setWorldScale(new vec3(sz * bounce, sz * 1.3 * bounce, sz * 0.7 * bounce));
    // Hidden: a dim hint. Exposed: the brightest thing on the page. Used: kept, quietly.
    if (catchLive) setGlowK(this.catchMat, HANDLE, 0.85 + 0.15 * this.breathe);
    else setGlowK(this.catchMat, BRASS, 0.3);

    // ---- bird ----
    const carrying = !!(drag && drag.id === "bird" && drag.moved && drag.carryWorld);
    let birdTarget: vec3;
    let birdFacing: vec3;
    if (d.perched) {
      // Perched over the egg, looking out of its page as in the storyboard.
      birdTarget = this.perchSeat(f);
      birdFacing = facingL;
    } else if (carrying) {
      birdTarget = (drag as BtpDragView).carryWorld.sub(up.uniformScale(1.4 * S));
      birdFacing = facingL;
    } else if (d.birdFree) {
      birdTarget = f.toWorld(RIGHT_CAGE_X - BIRD_ON_TOP_OFFSET, ROW_Y, CAGE_TOP_H * S);
      birdFacing = facingL;
    } else {
      // On the perch inside the cage: shifts out with the rod, stays behind the bars.
      birdTarget = axis
        .add(away.uniformScale(0.1 * ROD_SIDE * S))
        .add(facingR.uniformScale(0.4 * S * this.nestPos))
        .add(up.uniformScale(0.35 * S));
      birdFacing = f.towardReader;
    }
    let flying = carrying;
    // Last frame's resting place, re-read through this frame's page.
    const bb = this.birdBook;
    this.birdWorld = bb ? f.toWorld(bb.x, bb.y, bb.z) : null;
    if (!this.birdWorld || snap || carrying) {
      this.birdWorld = birdTarget;
    } else {
      // Fly: ease toward the target, lifting a little while far (frame-rate independent).
      const gap = this.birdWorld.distance(birdTarget);
      const next = vec3.lerp(this.birdWorld, birdTarget, 1 - Math.exp(-7 * dt));
      this.birdWorld = next.add(up.uniformScale(Math.min(gap, 8 * S) * 4.8 * dt));
      if (gap < 0.05) this.birdWorld = birdTarget;
      flying = gap > 0.4 * S;
    }
    this.birdBook = f.toBook(this.birdWorld);
    // Wing beat while flying or carried (the storyboard's flap), settling on landing.
    this.flap = lerp(this.flap, flying ? 1 : 0, 1 - Math.exp(-10 * dt));
    const press = this.shake("bird", 0.6 * S);
    const ct = this.celebrateT;
    const hop = d.perched && ct >= 0 && ct < 2.4 ? Math.abs(Math.sin(ct * 7)) * 1.2 * S * (1 - ct / 2.4) : 0;
    const bob = Math.sin(this.time * 2.2) * 0.06 * S;
    const lean = this.carryLean("bird", this.birdWorld, carrying);
    this.pose(this.bird, this.birdWorld.add(up.uniformScale(hop + bob)).add(f.right.uniformScale(press)),
      lean.multiply(f.standingRotation(birdFacing)), S);
    if (this.flap > 0.01) {
      const w = 1 + 0.22 * this.flap * Math.sin(this.time * 38);
      this.bird.tr.setWorldScale(this.bird.tr.getWorldScale().mult(new vec3(w, 2 - w, 1)));
    }

    // ---- the link: a faint wire always, warming as the nest moves; travelling dots in action ----
    setGlowK(this.cordMat, BRASS, 0.16 + 0.34 * this.nestPos + (perchLive ? 0.3 : 0));
    this.updateLink(f, d, drag, S);

    // ---- flight cue (bird free, not yet carried) or celebration motes ----
    const showArc = d.birdFree && !d.perched && !carrying;
    const motes = ct >= 0 && ct < 2.6;
    const from = f.toWorld(RIGHT_CAGE_X - BIRD_ON_TOP_OFFSET, ROW_Y, (CAGE_TOP_H + 1.6) * S);
    const to = f.toWorld(LEFT_CAGE_X + BIRD_ON_TOP_OFFSET, ROW_Y, (CAGE_TOP_H + 1.6) * S);
    const seat = this.perchSeat(f);
    for (let i = 0; i < this.arcDots.length; i++) {
      const dot = this.arcDots[i];
      dot.enabled = showArc || motes;
      if (!dot.enabled) continue;
      const tr = dot.getTransform();
      if (motes) {
        // Motes rise from the bird in a loose spiral and fade.
        const u = Math.min(1, ct / 2.6);
        const ang = i * 2.4 + u * 5;
        const rad = (1.2 + 2.6 * u) * S;
        const off = f.right.uniformScale(Math.cos(ang) * rad).add(f.towardReader.uniformScale(Math.sin(ang) * rad));
        tr.setWorldPosition(seat.add(off).add(up.uniformScale((1 + 7 * u + 0.3 * i) * S)));
        tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_DOT_CM, 0.35 * S) * (1 - u * 0.7)));
      } else {
        const t = (i + 1) / (this.arcDots.length + 1);
        const p = vec3.lerp(from, to, t).add(up.uniformScale(Math.sin(t * Math.PI) * 5 * S));
        const tw = 0.5 + 0.5 * Math.sin(this.time * 4 - i * 0.7);
        tr.setWorldPosition(p);
        tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_DOT_CM, (0.2 + 0.12 * tw) * S)));
      }
    }
    setGlowK(this.arcMat, CUE, motes ? 1 - 0.6 * Math.min(1, ct / 2.6) : 0.7);

    // ---- celebration halo: a ring of light around the perched bird ----
    if (ct >= 0) this.celebrateT += dt;
    const haloOn = ct >= 0 && ct < 3;
    this.halo.obj.enabled = haloOn || d.solved;
    if (this.halo.obj.enabled) {
      const g = haloOn ? 0.35 + 0.65 * Math.sin(Math.min(1, ct / 3) * Math.PI) : 0.35 + 0.1 * Math.sin(this.time * 2);
      const r = haloOn ? 3 + 6 * (ct / 3) : 3.4;
      this.halo.tr.setWorldPosition(seat.add(up.uniformScale(0.4 * S)));
      this.halo.tr.setWorldRotation(quat.lookAt(f.towardReader, up));
      this.halo.tr.setWorldScale(new vec3(r * S, 1, r * S));
      setGlowK(this.haloMat, WARM, g);
    }
    this.tock();
  }

  /** A rail lying on the page from x0 to x1 at book y, with a fitting at each end. */
  private layoutRail(r: Rail, f: BtpBookFrame, x0: number, x1: number, y: number, S: number): void {
    const a = f.toWorld(x0, y, 0.06 * S);
    const b = f.toWorld(x1, y, 0.06 * S);
    r.bar.tr.setWorldPosition(a.add(b).uniformScale(0.5));
    r.bar.tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    r.bar.tr.setWorldScale(new vec3(a.distance(b) * this.revealK(r.bar), Math.max(0.12, 0.08 * S), Math.max(MIN_RAIL_CM, 0.18 * S)));
    r.fittings.forEach((fit, i) => {
      fit.tr.setWorldPosition(i === 0 ? a : b);
      fit.tr.setWorldScale(vec3.one().uniformScale(Math.max(0.5, 0.35 * S) * this.revealK(fit)));
    });
  }

  /** The wire across the spine, from the nest rail's end to the perch rail (scene.js path). */
  private layoutCord(f: BtpBookFrame, perchRailY: number, S: number): void {
    const p0 = new vec3(NEST_RAIL[1], ROW_Y, 0);
    const p1 = new vec3(450, ROW_Y + 70, 0);
    const p2 = new vec3(RIGHT_CAGE_X - 30, perchRailY, 0);
    const at = (t: number) => {
      const a = vec3.lerp(p0, p1, t);
      const b = vec3.lerp(p1, p2, t);
      const q = vec3.lerp(a, b, t);
      return f.toWorld(q.x, q.y, 0.07 * S);
    };
    const k = this.revealK({ delay: 0.35 });
    for (let i = 0; i < CORD_SEGMENTS; i++) {
      const a = at(i / CORD_SEGMENTS);
      const b = at((i + 1) / CORD_SEGMENTS);
      const tr = this.cord[i];
      const along = b.sub(a);
      tr.setWorldPosition(a.add(b).uniformScale(0.5));
      tr.setWorldRotation(quat.lookAt(along.normalize(), f.normal));
      tr.setWorldScale(new vec3(Math.max(0.16, 0.1 * S), 0.06, along.length * k));
    }
  }

  /** The painting lying on the pages, fading in with the reveal. */
  private layoutArt(f: BtpBookFrame): void {
    if (!this.artTr) return;
    const [x0, y0, x1, y1] = ART_RECT;
    const tr = this.artTr;
    tr.setWorldPosition(f.toWorld((x0 + x1) / 2, (y0 + y1) / 2, 0.03 * f.propScale));
    tr.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
    // Local +X must run with book x (left -> right), or the painting would be mirrored.
    const xSign = tr.getWorldRotation().multiplyVec3(vec3.right()).dot(f.right) >= 0 ? 1 : -1;
    tr.setWorldScale(new vec3(xSign * (x1 - x0) * f.cmPerUnitX, 1, (y1 - y0) * f.cmPerUnitY));
    const k = Math.min(1, Math.max(0, this.reveal / ART_FADE_S));
    setGlowK(this.artMat, WHITE_GLOW, ART_BRIGHTNESS * k);
  }

  /** Each page's room in light: arch on pilasters at the outer edge, clouds, horizon, ledge. */
  private layoutRoom(f: BtpBookFrame, S: number): void {
    const up = f.normal;
    const flat = quat.lookAt(f.towardReader, up);
    const cmY = Math.max(1e-4, f.cmPerUnitY);
    const archR = ((ARCH_Y[1] - ARCH_Y[0]) / 2) * cmY; // cm
    const archMid = (ARCH_Y[0] + ARCH_Y[1]) / 2;
    const w = Math.max(0.22, 0.15 * S);
    const k = this.revealK({ delay: 0.45 });
    for (const r of this.room) {
      const edgeX = r.page === 0 ? 22 : 878;
      const tr = r.tr;
      if (r.part === "sea") {
        // A short sea line seen through the arch, at half the pilaster height.
        const a = f.toWorld(edgeX, ARCH_Y[0] + 30, PILASTER_H * S * 0.45);
        const b = f.toWorld(edgeX, ARCH_Y[1] - 30, PILASTER_H * S * 0.45);
        tr.setWorldPosition(a.add(b).uniformScale(0.5));
        tr.setWorldRotation(quat.lookAt(b.sub(a).normalize(), f.right));
        tr.setWorldScale(new vec3(w * 0.7, w * 0.7, a.distance(b) * k));
      } else if (r.part === "horizon" || r.part === "ledge") {
        const y = r.part === "horizon" ? HORIZON_Y : LEDGE_Y;
        const a = f.toWorld(r.page === 0 ? 30 : 470, y, 0.04 * S);
        const b = f.toWorld(r.page === 0 ? 430 : 870, y, 0.04 * S);
        tr.setWorldPosition(a.add(b).uniformScale(0.5));
        tr.setWorldRotation(flat);
        tr.setWorldScale(new vec3(a.distance(b) * k, 0.06, w));
      } else if (r.part === "pilaster") {
        const y = ARCH_Y[r.i];
        const h = PILASTER_H * S;
        tr.setWorldPosition(f.toWorld(edgeX, y, h / 2));
        tr.setWorldRotation(flat);
        tr.setWorldScale(new vec3(w, h * k, w));
      } else if (r.part === "arch") {
        // Semicircle over the pilasters, in the plane of the outer edge.
        const point = (t: number) => {
          const th = Math.PI * (1 - t);
          return f.toWorld(edgeX, archMid + (Math.cos(th) * archR) / cmY, PILASTER_H * S + Math.sin(th) * archR);
        };
        const a = point(r.i / ARCH_SEGMENTS);
        const b = point((r.i + 1) / ARCH_SEGMENTS);
        const along = b.sub(a);
        tr.setWorldPosition(a.add(b).uniformScale(0.5));
        tr.setWorldRotation(quat.lookAt(along.normalize(), f.right));
        tr.setWorldScale(new vec3(w, w, along.length * k));
      } else {
        // Cumulus: three soft lobes standing in the outer top corner, facing the reader.
        // Cumulus: five soft ivory lobes heaped in the outer top corner, facing the reader.
        const lobes: [number, number, number][] = [
          [-56, 0, 1.0],
          [-22, 0.7, 1.45],
          [14, 0.9, 1.6],
          [48, 0.4, 1.25],
          [76, 0, 0.9],
        ];
        const [dx, dh, rr] = lobes[r.i];
        const cx = r.page === 0 ? 150 : 750;
        const mirror = r.page === 0 ? 1 : -1;
        tr.setWorldPosition(f.toWorld(cx + mirror * dx, CLOUD_Y, (4.6 + dh) * S));
        tr.setWorldRotation(quat.lookAt(f.towardReader, up));
        const sc = rr * S * k;
        tr.setWorldScale(new vec3(1.5 * sc, 1.2 * sc, 0.5 * sc));
      }
    }
  }

  /**
   * Dots travelling between the two linked mechanisms: while the nest/perch or a door is
   * dragged (from the side being moved to its twin), and briefly after each beat.
   */
  private updateLink(f: BtpBookFrame, d: CagesDerived, drag: BtpDragView | null, S: number): void {
    const doorDrag = !!drag && drag.id === "door" && drag.moved;
    const nestDrag = !!drag && drag.id === "nest" && drag.moved;
    const active = doorDrag || nestDrag;
    const show = !d.solved && (active || this.linkFlash > 0);
    const level = active ? 0.95 : 0.8 * (this.linkFlash / LINK_AFTER_BEAT_S);
    setGlowK(this.linkMats[0], LEFT_TINT, level);
    setGlowK(this.linkMats[1], RIGHT_TINT, level);
    let a: vec3;
    let b: vec3;
    let lift: number;
    if (doorDrag || (!active && d.beats[1])) {
      a = this.eggDoor.knob.getWorldPosition();
      b = this.birdDoor.knob.getWorldPosition();
      lift = 3 * S;
    } else {
      a = this.nest.tr.getWorldPosition().add(f.normal.uniformScale(0.3 * S));
      b = this.rodKnob.tr.getWorldPosition();
      lift = 1.5 * S;
    }
    // Travel from the side the hand is on toward its twin.
    const reverse = !!drag && (drag.key === "perch" || drag.key === "bird-door");
    const speed = active ? 0.55 : 0.3;
    const n = this.linkDots.length;
    for (let i = 0; i < n; i++) {
      const rmv = this.linkDots[i];
      const obj = rmv.getSceneObject();
      obj.enabled = show;
      if (!show) continue;
      let t = (i / n + this.time * speed) % 1;
      if (reverse) t = 1 - t;
      const mat = this.linkMats[t < 0.5 ? 0 : 1];
      if (mat && rmv.mainMaterial !== mat) rmv.mainMaterial = mat;
      const tr = obj.getTransform();
      tr.setWorldPosition(vec3.lerp(a, b, t).add(f.normal.uniformScale(Math.sin(t * Math.PI) * lift)));
      tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_DOT_CM, 0.3 * S)));
    }
  }
}
