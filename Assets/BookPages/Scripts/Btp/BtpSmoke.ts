/**
 * BtpSmoke — the 3D view of spread IV, "The Weight of Smoke" (plain TS, not a @component).
 *
 * Story (Magritte, Time Transfixed): the dove flies in with the ember lit inside the shard.
 * A train comes through the wall between the two rooms and its nose drops onto the hearth;
 * nothing can be moved until it stops. The gold-framed mirror above the left mantel turns
 * gravity for the whole book, one quarter turn per tap: normal -> weightless -> reversed ->
 * normal. It can also be twisted (drag its top corner sideways) and let go: it settles on the
 * nearest stop. The mirror sets the left room; the right room, across the wall, always has the
 * opposite (normal here is reversed there; weightless is weightless in both). Each room has a
 * plumb line, a readout naming its gravity and an apple that falls its way, and the train
 * follows the gravity of the room it is in. Weightless, the train floats and can be pushed
 * until its coal wagon's hatch sits under the stovepipe's mouth in the right room (a dashed
 * line from the mouth turns gold). A tap opens the hatch; nothing pours while the right room
 * is normal. Back to normal here, the right room is reversed: the coal falls UP into the
 * stovepipe, crosses the spine (over the wall), and in the left room falls down the chimney
 * into the grate. The dove, which gravity cannot move, sets the ember
 * on it; the fire lights, the smoke lifts the train and holds it level, and the clock stopped
 * at 12:43 ticks again. At the finish the ember rides the smoke up the chimney and along the
 * stovepipe, back into the mirror shard at the near end of the spine, and the dove lands beside it.
 *
 * Layout in book units (900 x 600 viewBox, spine at x 450); heights are cm for a 15 cm
 * reference page and scale with the measured book (S).
 *   - Left page: fireplace (facing the reader) with its grate, the mirror over the mantel, the
 *     plumb line beside it; the hearth runs along the room in front of it.
 *   - Spine: the wall between the rooms.
 *   - Right page: the stovepipe's mouth hanging over the train's path, the clock, and its own
 *     plumb line, readout and apple.
 *   - The train runs along book x, nose toward the fireplace, so it is always seen side-on.
 * Reads state only; never changes it (the controller does). Must not: read input or touch UI.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { ALIGN_HALF, type BtpActionId, type Derived, GRAVITY_NORMAL, GRAVITY_REVERSED, GRAVITY_WEIGHTLESS, type SmokeDerived, type SmokeState, type SpreadState, TRAIN_ALIGN, gravityName, otherSide } from "./BtpEngine";
import { PaperTheatreStage } from "./BtpDiorama";
import { ART_BRIGHTNESS, PALETTE } from "./BtpLightRig";
import { BRASS, IVORY, LEFT_TINT, RIGHT_TINT, WARM, dim, meshObject, setGlow, setGlowK, unitBox, unitCylinder, unitQuad, unitRing, unitSphere } from "./BtpPrims";
import type { BtpDragView, BtpHandle, BtpSpreadView } from "./BtpSpreadTypes";
import { BtpViewBase, Piece, applyBookFont, lerp } from "./BtpViewBase";
import { UNFOLD_S } from "./BtpMotion";

/** The shard ember's pale tint. */
const SHARD_TINT = new vec4(0.8, 0.9, 1, 1);

/** The train stops with its hatch under the stovepipe (the drag ends there). */
const TRAIN_SNAPS = [{ to: TRAIN_ALIGN, within: ALIGN_HALF }];

// ---- layout (book units) ----
const FIRE_X = 190;
const FIRE_Y = 165;
/** The chimney stack stands just behind the fireplace; the stovepipe comes down into it. */
const CHIMNEY_Y = 120;
/** The train's path along the room, and the locomotive's centre at trainX 0 and its travel. */
const TRAIN_Y = 335;
const LOCO_X0 = 300;
const LOCO_SPAN = 420;
/** Where the train comes in from (through the wall) at the start. */
const LOCO_ENTER_X = 800;
const DOVE_X = 385;
const DOVE_Y = 480;
/** Each room's plumb line and apple (book units): left by the fireplace, right by the clock. */
const ROOMS = [
  { plumbX: 80, plumbY: 230, appleX: 140, appleY: 430 },
  { plumbX: 830, plumbY: 420, appleX: 700, appleY: 460 },
];
/** The locomotive is in the right room once its centre is past the wall. */
const SPINE_X = 450;
const CLOCK_X = 800;
const CLOCK_Y = 200;
const LEDGE_Y = 540;
/** The wall stops short of the near edge: the spine there is open, and the shard lies on it. */
const WALL_Y: [number, number] = [25, 505];
const SHARD_Y = 550;
/** Twisting: dragging the mirror's top corner this many book units sideways is a half turn. */
const TWIST_SPAN = 150;

// ---- geometry (cm at the 15 cm reference page; multiplied by S) ----
const FIRE_H = 4.5;
const MIRROR_H = 4.0;
const TRAIN_SCALE = 1.25;
/** The locomotive is stretched this much along its length (a longer train, wheels still round enough). */
const LOCO_LENGTH = 1.2;
/** The coal wagon's length, in train-local cm (before TRAIN_SCALE). */
const WAGON_LEN = 2.7;
/** Hatch (and wagon) centre behind the locomotive's centre, in train-local cm (before TRAIN_SCALE):
 *  clear of the stretched locomotive (4.2 cm long) by a 0.5 cm coupling gap. */
const HATCH_LOCAL_Z = 2.1 * LOCO_LENGTH + 0.5 + WAGON_LEN / 2;
const HATCH_LOCAL_Y = 1.25;
/** How far (cm, at prop scale 1) the lid is lifted to open it. */
const HATCH_LIFT_CM = 3;
const FLOAT_H = 2.6;
const CEILING_H = 7.6;
const HELD_H = 3.0;
const PIPE_MOUTH_H = 7.4;
const PIPE_H = 10.5;
const PIPE_R = 0.55;
const WALL_H = 8.5;
const PLUMB_TOP_H = 6.5;
const PLUMB_LEN = 3.0;
const CLOCK_FACE_H = 1.45;
const CLOCK_FACE_OUT = 0.75;
const CLOCK_FACE_R = 0.75;
const SEAT_RADIUS_CM = 4.5;
/** The arrival: the train runs in through the wall, then its nose drops onto the hearth. */
const INTRO_RUN_S = 2.6;
const INTRO_S = 3.3;
const STOPPED_MIN = 43;
const COAL_LUMPS = 6;
const SMOKE_PUFFS = 16;
const DASHES = 9;
const MIN_DOT_CM = 0.45;
/** The coal's trip: up from the hatch into the stovepipe's mouth, then along it into the grate. */
const COAL_RISE_S = 0.9;
const COAL_RUN_S = 2.2;
/** The apple model is 3 cm tall and centred; shown at this scale (so its half height is 0.75). */
const APPLE_SCALE = 0.5;
const APPLE_HALF = 1.5 * APPLE_SCALE;
/** Its fall, in reference-page cm/s², and how much of its speed it keeps on a bounce. */
const APPLE_G = 40;
const APPLE_BOUNCE = 0.3;
const APPLE_RED = new vec4(1.0, 0.42, 0.36, 1);

const SMOKE = new vec4(0.86, 0.88, 0.95, 1);
const EMBER = new vec4(1.0, 0.45, 0.12, 1);
const STEEL = new vec4(0.92, 0.94, 1, 1);
/** Cast iron (wagon): warm and dim, so the drawn parts sit behind the props and cues. */
const IRON = new vec4(0.68, 0.5, 0.36, 1);
/** The stovepipe chimney: sooty graphite. On the additive display black cannot be drawn, so it is
 *  a dim cool grey that reads as dark metal against the room, not a copper tube. */
const SOOT = new vec4(0.55, 0.57, 0.62, 1);
/**
 * Each generated prop's own colour (the average of its baked base-colour texture), for the glow
 * floor that keeps it visible on the additive display without washing its texture out. The
 * train and clock are dark wood and iron: their floors are lifted toward a lighter shade of
 * the same hue, or they vanish against the table.
 */
const TEX = {
  fireplace: new vec3(0.5, 0.45, 0.38),
  mirror: new vec3(0.69, 0.54, 0.37),
  train: new vec3(0.6, 0.27, 0.19),
  clock: new vec3(0.62, 0.53, 0.4),
  shard: new vec3(0.56, 0.76, 0.77),
  apple: new vec3(0.5, 0.59, 0.11),
};
const COAL = new vec4(0.55, 0.6, 0.75, 1);
/** Showpiece: the smoke's cumulus (lobes: right, up, radius in reference cm) and its upward ember rain. */
const CLOUD_LOBES = [
  [0, 0, 1.5], [1.4, -0.2, 1.2], [-1.4, -0.2, 1.2], [0.7, 0.9, 1.3], [-0.7, 0.9, 1.2],
  [0, 1.7, 1.1], [2.3, -0.4, 0.8], [-2.3, -0.4, 0.8], [0.1, 0.6, 1.6],
];
const EMBER_RAIN = 14;
const CLOUD_BLOOM_S = 2.2;
/** A textured diorama quad: where it stands, in book units / cm. */
interface TexQuad {
  tr: Transform;
  mat: Material | null;
  bright: number;
}

interface Room {
  plumbX: number;
  plumbY: number;
  appleX: number;
  appleY: number;
  top: Piece;
  line: Piece;
  bob: Piece;
  hang: vec3 | null;
  apple: Piece;
  /** Height above the floor (reference cm), vertical speed, tumble, and weightless wander. */
  appleH: number;
  appleV: number;
  appleSpin: number;
  appleDx: number;
  appleDy: number;
  appleRot: quat | null;
  readoutObj: SceneObject;
  readout: Text | null;
  readoutText: string;
}

export class BtpSmoke extends BtpViewBase implements BtpSpreadView {
  private firePrefab: ObjectPrefab | null;
  private trainPrefab: ObjectPrefab | null;
  private mirrorPrefab: ObjectPrefab | null;
  private clockPrefab: ObjectPrefab | null;
  private dovePrefab: ObjectPrefab | null;
  private shardPrefab: ObjectPrefab | null;
  private applePrefab: ObjectPrefab | null;

  private fireplace: Piece;
  /** The two rooms (0 left, 1 right): plumb line, readout and apple, each under its own gravity. */
  private rooms: Room[] = [];
  private grate: Piece;
  private grateMat: Material | null = null;
  private mirror: Piece;
  private train: Piece;
  private hatchPivot: Transform;
  private hatchMat: Material | null = null;
  private lumps: Transform[] = [];
  private coalMat: Material | null = null;
  private pipe: Transform[] = [];
  private pipeMat: Material | null = null;
  private dashes: Transform[] = [];
  private dashMat: Material | null = null;
  private plumbMat: Material | null = null;
  private clock: Piece;
  private clockFace: Piece;
  private hourHand: Piece;
  private minuteHand: Piece;
  private handMat: Material | null = null;
  private faceMat: Material | null = null;
  private dove: Piece;
  private ember: Piece;
  private emberMat: Material | null = null;
  private puffs: Transform[] = [];
  private smokeMat: Material | null = null;
  private ledges: { tr: Transform; page: number }[] = [];
  private wall: { tr: Transform; part: "pane" | "top" | "skirt"; side: number }[] = [];
  private halo: Piece;
  private haloMat: Material | null = null;
  private shard: Piece;
  private shardMat: Material | null = null;
  private baseGlow: Material | null;
  private stage: PaperTheatreStage | null = null;
  private hearth: TexQuad | null = null;
  private firebox: TexQuad | null = null;
  private mantel: TexQuad | null = null;
  private pool: TexQuad | null = null;
  private railTr: Transform[] = [];
  private railMat: Material | null = null;
  private cloud: Transform[] = [];
  private cloudMat: Material | null = null;
  private rain: Transform[] = [];
  private rainMat: Material | null = null;
  private litT = 0;
  private danger = 0;
  private failReason: string | null = null;

  // smoothed / animated pose
  private trainPos: vec3 | null = null;
  private trainRot: quat | null = null;
  private mirrorAngle = 0;
  private doveWorld: vec3 | null = null;
  /** Where it rests between frames, in book coordinates: a tracking correction carries it with the page. */
  private doveBook: vec3 | null = null;
  private hatchOpen = 0;
  /** The train's eased position in book coordinates (x, y, height cm). */
  private trainBook: vec3 | null = null;
  private coalState: SmokeState["coal"] = "wagon";
  private coalT = 0;
  /** The coal is inside the stovepipe right now (it glows a little brighter). */
  private get coalInPipe(): boolean {
    return this.coalState === "grate" && this.coalT < COAL_RISE_S + COAL_RUN_S;
  }
  private clockMin = STOPPED_MIN;
  private celebrateT = -1;

  private get breathe(): number {
    return 0.5 + 0.5 * Math.sin(this.time * 3.2);
  }

  /** Nothing can be moved until the train has stopped. */
  private get arriving(): boolean {
    return this.reveal < INTRO_S;
  }

  constructor(parent: SceneObject, glowBase: Material | null) {
    super(parent, glowBase, "BtpSpread_WeightOfSmoke");
    this.baseGlow = glowBase;
    // requireAsset needs literal paths.
    this.firePrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpFireplace.glb"));
    this.trainPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpTrain.glb"));
    this.mirrorPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpGildedMirror.glb"));
    this.clockPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpMantelClock.glb"));
    this.dovePrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpDove.glb"));
    this.shardPrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpShard.glb"));
    this.applePrefab = this.loadPrefab(() => requireAsset("../../../GeneratedMeshes/BtpApple.glb"));
  }

  // ------------------------------------------------------------------ build

  protected build(): void {
    const box = unitBox();
    const sphere = unitSphere();
    const ring = unitRing();
    const cyl = unitCylinder();
    const gilt = new vec4(1.0, 0.85, 0.5, 1);

    // The painting under everything, then the layered paper theatre: Magritte sunlit sky, a
    // painted wall band, gilt proscenium and a sky portal behind the hearth.
    this.buildPageArt(() => requireAsset("../../Textures/BtpSmokeArt.png"), () => requireAsset("../../Textures/BtpSmokeArt_Clean.png"));
    try {
      this.stage = new PaperTheatreStage(this.root, this.baseGlow, [
        { name: "SkyBackdrop", depthCm: 9, widthFrac: 1.15, heightFrac: 0.9, tint: PALETTE.MAGRITTE_SKY, alpha: 0.5, parallaxGain: 1, texLoader: () => this.joyTex(() => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/day-blue-sky-mirror-tile.png")) },
        { name: "WallBand", depthCm: 5, widthFrac: 1.0, heightFrac: 0.5, tint: PALETTE.GILT, alpha: 0.3, parallaxGain: 0.7, texLoader: () => this.joyTex(() => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/terracotta-painted-wall-mirror-tile.png")) },
      ]);
      this.stage.addSkyPortal("HearthSky", (FIRE_X - 450) / 900, 0.1, 0.16, 0.22, 1.5);
    } catch (e) {
      print("[BtpSpread_WeightOfSmoke] paper theatre unavailable: " + e);
      this.stage = null;
    }
    this.hearth = this.texQuad("HearthMarble", () => requireAsset("../../Textures/Joy/03_FlameFrost/Repeatable materials/baluster-polished-stone-mirror-tile.png"), 0.55);
    this.firebox = this.texQuad("Firebox", () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/night-gravel-path-mirror-tile.png"), 0.3);
    this.mantel = this.texQuad("Mantelpiece", () => requireAsset("../../Textures/Joy/01_Affinities/Repeatable materials/left-limestone-ledge-mirror-tile.png"), 0.6);
    // Negative shadow pool: the darkest, coolest patch under the train's path.
    this.pool = this.texQuad("ShadowPool", () => requireAsset("../../Textures/Joy/04_Empire/Repeatable materials/prussian-blue-night-sky-mirror-tile.png"), 0.1);
    // Foreground brass rail: a bar and two posts.
    this.railMat = this.glow(dim(BRASS, 0.7));
    for (let i = 0; i < 3; i++) this.railTr.push(meshObject("BrassRail", this.root, cyl, this.railMat).getTransform());

    for (let page = 0; page < 2; page++) {
      const mat = this.glow(dim(page === 0 ? LEFT_TINT : RIGHT_TINT, 0.26));
      this.ledges.push({ tr: meshObject("Ledge", this.root, box, mat).getTransform(), page });
    }

    // The wall between the rooms: faint light, outlined so it reads on the display.
    const paneMat = this.glow(dim(IVORY, 0.16));
    const edgeMat = this.glow(dim(IVORY, 0.16));
    this.wall.push({ tr: meshObject("WallPane", this.root, box, paneMat).getTransform(), part: "pane", side: 0 });
    this.wall.push({ tr: meshObject("WallTop", this.root, box, edgeMat).getTransform(), part: "top", side: 0 });
    this.wall.push({ tr: meshObject("WallSkirt", this.root, box, this.glow(dim(LEFT_TINT, 0.18))).getTransform(), part: "skirt", side: -1 });
    this.wall.push({ tr: meshObject("WallSkirt", this.root, box, this.glow(dim(RIGHT_TINT, 0.18))).getTransform(), part: "skirt", side: 1 });

    // Left room: the fireplace, and the grate in its mouth.
    this.fireplace = this.piece("Fireplace", this.root, 0);
    if (!this.joProp(this.firePrefab, this.fireplace.obj, 0.22, TEX.fireplace)) this.stand(this.fireplace.obj, dim(IVORY, 0.4), [
      // [x, y, z, w, h, d] in cm: jambs, lintel and mantel shelf (the opening faces -Z, the reader).
      [-2.4, 1.6, 0, 0.9, 3.2, 1.6],
      [2.4, 1.6, 0, 0.9, 3.2, 1.6],
      [0, 3.7, 0, 5.7, 0.9, 1.6],
      [0, 4.35, -0.1, 6.4, 0.3, 2.0],
      [0, 0.06, -0.55, 4.0, 0.12, 0.6],
    ]);
    this.grate = this.piece("Grate", this.root, 0.1);
    this.grateMat = this.glow(dim(IVORY, 0.35));
    const grateRing = meshObject("GrateRing", this.grate.obj, ring, this.grateMat);
    grateRing.getTransform().setLocalScale(new vec3(2.4, 1, 1.5));

    // The gold-framed mirror over the mantel; it turns in its own plane about its centre.
    this.mirror = this.piece("GildedMirror", this.root, 0.08);
    const mirrorBody = global.scene.createSceneObject("MirrorBody");
    mirrorBody.setParent(this.mirror.obj);
    mirrorBody.getTransform().setLocalPosition(new vec3(0, -MIRROR_H / 2, 0));
    if (!this.joProp(this.mirrorPrefab, mirrorBody, 0.3, TEX.mirror)) this.stand(mirrorBody, dim(gilt, 0.75), [
      [-1.45, MIRROR_H / 2, 0, 0.35, MIRROR_H, 0.35],
      [1.45, MIRROR_H / 2, 0, 0.35, MIRROR_H, 0.35],
      [0, 0.17, 0, 3.25, 0.35, 0.35],
      [0, MIRROR_H - 0.17, 0, 3.25, 0.35, 0.35],
      [0, MIRROR_H / 2, 0.05, 2.6, MIRROR_H - 0.35, 0.05],
    ]);

    // The train: locomotive (generated, or a stand-in) with its coal wagon, hatch and coal.
    this.train = this.piece("Train", this.root, 0);
    const loco = this.joProp(this.trainPrefab, this.train.obj, 0.22, TEX.train);
    if (loco) {
      // Stretch on top of the model's own import scale (its root is not unit scale).
      const ls = loco.getTransform().getLocalScale();
      loco.getTransform().setLocalScale(new vec3(ls.x, ls.y, ls.z * LOCO_LENGTH));
    }
    else this.standTrain(this.train.obj);
    // Additive: a box shows its near and far faces together, so it is lit at half what it reads as.
    const wagonMat = this.glow(dim(IRON, 0.28));
    const wagon = meshObject("Wagon", this.train.obj, box, wagonMat);
    wagon.getTransform().setLocalPosition(new vec3(0, 0.75, HATCH_LOCAL_Z));
    wagon.getTransform().setLocalScale(new vec3(1.3, 0.9, WAGON_LEN));
    for (const z of [HATCH_LOCAL_Z - 0.9, HATCH_LOCAL_Z + 0.9]) {
      const w = meshObject("WagonWheel", this.train.obj, cyl, wagonMat);
      w.getTransform().setLocalPosition(new vec3(0, 0.3, z));
      w.getTransform().setLocalRotation(quat.angleAxis(Math.PI / 2, vec3.forward()));
      w.getTransform().setLocalScale(new vec3(0.6, 1.35, 0.6));
    }
    // The hatch hinges on the wagon's far edge and swings up.
    const hinge = global.scene.createSceneObject("HatchHinge");
    hinge.setParent(this.train.obj);
    hinge.getTransform().setLocalPosition(new vec3(0.55, HATCH_LOCAL_Y, HATCH_LOCAL_Z));
    this.hatchPivot = hinge.getTransform();
    this.hatchMat = this.glow(dim(IRON, 0.3));
    const lid = meshObject("Hatch", hinge, box, this.hatchMat);
    lid.getTransform().setLocalPosition(new vec3(-0.55, 0.04, 0));
    lid.getTransform().setLocalScale(new vec3(1.1, 0.08, 2.0));
    this.coalMat = this.glow(dim(COAL, 0.6));
    for (let i = 0; i < COAL_LUMPS; i++) this.lumps.push(meshObject("Coal", this.root, sphere, this.coalMat).getTransform());

    // The stovepipe: from its mouth over the train's path, up, back, across the spine (over the
    // wall) and down into the chimney.
    this.pipeMat = this.glow(dim(SOOT, 0.22));
    for (let i = 0; i < 4; i++) this.pipe.push(meshObject("Stovepipe", this.root, cyl, this.pipeMat).getTransform());
    this.dashMat = this.glow(dim(IVORY, 0.4));
    for (let i = 0; i < DASHES; i++) this.dashes.push(meshObject("PipeDash", this.root, box, this.dashMat).getTransform());

    // Each room: a plumb line (bracket, line, bob), an apple to show which way gravity pulls,
    // and a readout naming its gravity.
    this.plumbMat = this.glow(dim(IVORY, 0.2));
    for (let i = 0; i < ROOMS.length; i++) {
      const top = this.piece("PlumbTop", this.root, 0.28);
      meshObject("Bracket", top.obj, sphere, this.plumbMat);
      const line = this.piece("PlumbLine", this.root, 0.28);
      meshObject("Line", line.obj, box, this.plumbMat);
      const bob = this.piece("PlumbBob", this.root, 0.3);
      meshObject("Bob", bob.obj, sphere, this.plumbMat);
      const apple = this.piece("Apple", this.root, 0.35);
      if (!this.joProp(this.applePrefab, apple.obj, 0.5, TEX.apple)) {
        const body = meshObject("AppleBody", apple.obj, sphere, this.glow(dim(APPLE_RED, 0.7)));
        body.getTransform().setLocalScale(new vec3(2.4, 2.6, 2.4));
      }
      const readoutObj = global.scene.createSceneObject("GravityReadout");
      readoutObj.setParent(this.root);
      this.rooms.push({
        ...ROOMS[i], top, line, bob, hang: null,
        apple, appleH: 0, appleV: 0, appleSpin: 0, appleDx: 0, appleDy: 0, appleRot: null,
        readoutObj, readout: this.makeReadout(readoutObj), readoutText: "",
      });
    }

    // The clock, stopped at 12:43: a face and hands drawn in light.
    this.clock = this.piece("MantelClock", this.root, 0.12);
    if (!this.joProp(this.clockPrefab, this.clock.obj, 0.3, TEX.clock)) this.stand(this.clock.obj, dim(IVORY, 0.3), [
      [0, 0.15, 0, 2.6, 0.3, 1.2],
      [0, 1.3, 0, 2.0, 2.2, 1.0],
    ]);
    this.faceMat = this.glow(dim(IVORY, 0.45));
    this.handMat = this.glow(dim(IVORY, 0.9));
    this.clockFace = this.piece("ClockFace", this.root, 0.2);
    meshObject("FaceRing", this.clockFace.obj, ring, this.faceMat);
    this.hourHand = this.piece("HourHand", this.root, 0.22);
    meshObject("Hand", this.hourHand.obj, box, this.handMat);
    this.minuteHand = this.piece("MinuteHand", this.root, 0.22);
    meshObject("Hand", this.minuteHand.obj, box, this.handMat);

    // The dove and the ember it brings.
    this.dove = this.piece("Dove", this.root, -UNFOLD_S); // flies in on its own: no pop-up unfold
    this.joProp(this.dovePrefab, this.dove.obj, 0.45);
    this.emberMat = this.glow(EMBER);
    this.ember = this.piece("Ember", this.root, 0);
    meshObject("EmberCore", this.ember.obj, sphere, this.emberMat);

    this.smokeMat = this.glow(dim(SMOKE, 0.3));
    for (let i = 0; i < SMOKE_PUFFS; i++) this.puffs.push(meshObject("Smoke", this.root, sphere, this.smokeMat).getTransform());

    this.haloMat = this.glow(dim(WARM, 0));
    this.halo = this.piece("Halo", this.root, 0);
    meshObject("HaloRing", this.halo.obj, ring, this.haloMat);
    this.halo.obj.enabled = false;

    // The mirror shard (spread II's keepsake) on the open spine; the ember comes home to it.
    this.shard = this.piece("Shard", this.root, 0.36);
    if (!this.joProp(this.shardPrefab, this.shard.obj, 0.6, TEX.shard)) {
      this.shardMat = this.glow(dim(new vec4(0.8, 0.9, 1, 1), 0.6));
      const sh = meshObject("ShardStandIn", this.shard.obj, box, this.shardMat);
      sh.getTransform().setLocalPosition(new vec3(0, 0.6, 0));
      sh.getTransform().setLocalRotation(quat.angleAxis(0.5, vec3.forward()));
      sh.getTransform().setLocalScale(new vec3(0.5, 1.2, 0.08));
    }

    // Showpiece: a Magritte cumulus from the smoke, and glowing coal embers raining upward.
    this.cloudMat = this.glow(dim(SMOKE, 0.4));
    for (let i = 0; i < CLOUD_LOBES.length; i++) {
      const tr = meshObject("CumulusLobe", this.root, sphere, this.cloudMat).getTransform();
      tr.getSceneObject().enabled = false;
      this.cloud.push(tr);
    }
    this.rainMat = this.glow(EMBER);
    for (let i = 0; i < EMBER_RAIN; i++) {
      const tr = meshObject("RisingEmber", this.root, sphere, this.rainMat).getTransform();
      tr.getSceneObject().enabled = false;
      this.rain.push(tr);
    }
  }

  /** A texture loaded by literal-path thunk; null (logged) when missing. */
  private joyTex(load: () => Asset): Asset | null {
    try {
      return load();
    } catch (e) {
      print("[BtpSpread_WeightOfSmoke] missing texture: " + e);
      return null;
    }
  }

  /** A quad textured with a Joy repeatable material; a plain glow if it is missing. */
  private texQuad(name: string, load: () => Asset, bright: number): TexQuad {
    let mat: Material | null = this.art(() => requireAsset("../../Materials/BtpPageArt.mat"));
    const tex = mat ? this.joyTex(load) : null;
    if (mat && tex) mat.mainPass.baseTex = tex as Texture;
    else mat = this.glow(dim(IVORY, bright * 0.4));
    return { tr: meshObject(name, this.root, unitQuad(), mat).getTransform(), mat: mat, bright: bright };
  }

  /** Lay a texQuad on the page (flat) or standing (upright) at a book point; sizes in cm. */
  private layQuad(q: TexQuad | null, f: BtpBookFrame, bx: number, by: number, h: number, wCm: number, dCm: number, upright: boolean, k: number): void {
    if (!q) return;
    const rot = upright ? quat.angleAxis(Math.PI / 2, f.right).multiply(f.flatRot) : f.flatRot;
    q.tr.setWorldPosition(f.toWorld(bx, by, h));
    q.tr.setWorldRotation(rot);
    q.tr.setWorldScale(new vec3(Math.max(0.001, wCm * k), 1, Math.max(0.001, dCm * k)));
    const l = q.bright * k;
    setGlow(q.mat, new vec4(l, l, l, 1));
  }

  /** A room's gravity readout: a small line of text under its plumb line. */
  private makeReadout(obj: SceneObject): Text | null {
    try {
      const t = obj.createComponent("Component.Text") as Text;
      t.text = "";
      t.size = 48;
      t.horizontalAlignment = HorizontalAlignment.Center;
      t.verticalAlignment = VerticalAlignment.Center;
      t.horizontalOverflow = HorizontalOverflow.Shrink;
      t.verticalOverflow = VerticalOverflow.Shrink;
      t.twoSided = true;
      t.enableRichText = false;
      t.worldSpaceRect = Rect.create(-6, 6, -1, 1);
      applyBookFont(t);
      return t;
    } catch (e) {
      print("[BtpSpread_WeightOfSmoke] gravity readout unavailable: " + e);
      return null;
    }
  }

  /** A stand-in drawn in light when a generated prop is missing: boxes [x, y, z, w, h, d] (cm). */
  private stand(parent: SceneObject, color: vec4, boxes: number[][]): void {
    const mat = this.glow(color);
    for (const [x, y, z, w, h, dd] of boxes) {
      const o = meshObject("StandIn", parent, unitBox(), mat);
      o.getTransform().setLocalPosition(new vec3(x, y, z));
      o.getTransform().setLocalScale(new vec3(w, h, dd));
    }
  }

  /** A stand-in locomotive pointing along -Z: boiler, cab, smokestack and wheels. */
  private standTrain(parent: SceneObject): void {
    const mat = this.glow(dim(STEEL, 0.95));
    const add = (mesh: RenderMesh, pos: vec3, scale: vec3, rot: quat | null = null) => {
      const o = meshObject("StandIn", parent, mesh, mat);
      o.getTransform().setLocalPosition(pos);
      o.getTransform().setLocalScale(scale);
      if (rot) o.getTransform().setLocalRotation(rot);
    };
    const along = quat.angleAxis(Math.PI / 2, vec3.right());
    const across = quat.angleAxis(Math.PI / 2, vec3.forward());
    add(unitCylinder(), new vec3(0, 0.9, -0.4), new vec3(1.1, 3.0, 1.1), along);
    add(unitBox(), new vec3(0, 1.1, 1.5), new vec3(1.3, 1.6, 1.2));
    add(unitCylinder(), new vec3(0, 1.75, -1.4), new vec3(0.4, 0.9, 0.4));
    for (const z of [-1.3, -0.1, 1.1]) add(unitCylinder(), new vec3(0, 0.35, z), new vec3(0.7, 1.3, 0.7), across);
  }

  // ------------------------------------------------------------------ BtpSpreadView

  reset(): void {
    super.reset();
    this.trainPos = null;
    this.trainBook = null;
    this.trainRot = null;
    this.mirrorAngle = 0;
    for (const r of this.rooms) {
      r.hang = null;
      r.appleRot = null;
      r.appleDx = 0;
      r.appleDy = 0;
    }
    this.doveWorld = null;
    this.doveBook = null;
    this.hatchOpen = 0;
    this.coalState = "wagon";
    this.coalT = 0;
    this.clockMin = STOPPED_MIN;
    this.celebrateT = -1;
    this.litT = 0;
    this.danger = 0;
    this.failReason = null;
    if (this.built) this.halo.obj.enabled = false;
    this.haloShown = this.built ? false : null;
    this.clockShownMin = NaN;
  }

  handles(state: SpreadState, derived: Derived): BtpHandle[] {
    const f = this.frame;
    if (!f || !this.built || this.arriving) return [];
    const s = state as SmokeState;
    const d = derived as SmokeDerived;
    const S = f.propScale;
    const out: BtpHandle[] = [];
    // Everything is pinched, nothing tapped: the mirror is twisted by its top corner, a stop at a
    // time; the train is dragged by its locomotive or its coal wagon; once the wagon sits under
    // the stovepipe its lid is pinched and lifted open; the dove is carried.
    const lidNext = !s.hatch && d.weightless && d.aligned;
    if (!d.mirrorLocked && !d.solved) {
      out.push({
        // The mirror turns counterclockwise as the reader sees it, so its top corner travels
        // toward the fireplace side: pulling it that way turns it on.
        key: "mirror", id: "twist", kind: "slide", grab: this.mirrorCorner(), radiusCm: 2.2 * S, value: s.gravity,
        axis: "x", span: TWIST_SPAN, sign: -1, verb: "twist",
        // Detents at each stop; once the hatch is open the twist runs reversed <-> upright in
        // one pull, through weightless without stopping there.
        snaps: s.hatch
          ? [{ to: GRAVITY_NORMAL, within: 0.12 }, { to: GRAVITY_REVERSED, within: 0.12 }]
          : [{ to: GRAVITY_NORMAL, within: 0.12 }, { to: GRAVITY_WEIGHTLESS, within: 0.12 }, { to: GRAVITY_REVERSED, within: 0.12 }],
      });
    }
    if (d.trainFree) {
      // A detent under the stovepipe: the guide's path ends there, and a push past it stops there.
      out.push({
        key: "train", id: "train", kind: "slide", grab: this.locoGrab(), radiusCm: 1.8 * S, value: s.trainX,
        axis: "x", span: LOCO_SPAN, sign: 1, snaps: TRAIN_SNAPS,
      });
      // The wagon: a big target, since a pinch near it must not land on the locomotive instead.
      // Once it is under the stovepipe a pinch there is for the lid, not the train.
      if (!lidNext) {
        out.push({
          key: "wagon", id: "train", kind: "slide", grab: this.hatchWorld(), radiusCm: 2.8 * S, value: s.trainX,
          axis: "x", span: LOCO_SPAN, sign: 1, snaps: TRAIN_SNAPS,
        });
      }
    }
    if (lidNext) {
      // The lid: pinched and lifted straight up off the wagon; past halfway it swings open.
      out.push({
        key: "hatch", id: "hatch", kind: "slide", grab: this.hatchWorld(), radiusCm: 2.8 * S, value: 0,
        axis: "z", span: HATCH_LIFT_CM * S, sign: 1, verb: "lift", snaps: [{ to: 1, within: 0.5 }],
      });
    }
    // The dove is only grabbable once the coal has reached the grate (not before the coal /
    // firebox / train sequence allows it), and never after the fire is lit.
    if (!s.lit && s.coal === "grate") {
      out.push({
        key: "bird", id: "bird", kind: "carry", grab: this.dove.tr.getWorldPosition().add(f.normal.uniformScale(1.4 * S)),
        radiusCm: 3.2 * S, value: 0, target: this.grateWorld(f),
      });
    }
    return out;
  }

  /** No taps here: every part is pinched and moved (a pinch let go in place does nothing). */
  tap(_key: string, _state: SpreadState, _derived: Derived): { id: BtpActionId; value?: number } | null {
    return null;
  }

  /** The stovepipe arch is the spread's tallest prop: the book's text stands above it. */
  propTopCm(): number {
    const f = this.frame;
    return f ? (PIPE_H + PIPE_R + 0.5) * f.propScale : 0;
  }

  /** "Not yet"s only: a pinch on the mirror once it is locked says why it will not turn. */
  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null {
    const f = this.frame;
    if (!f || !this.built || this.arriving) return null;
    const S = f.propScale;
    if ((derived as SmokeDerived).mirrorLocked && point.distance(this.mirror.tr.getWorldPosition()) < Math.max(3, 2.6 * S)) {
      return { key: "mirror", action: { id: "mirror", value: 1 } };
    }
    return null;
  }

  inSeat(id: BtpActionId, book: vec3): boolean {
    const f = this.frame;
    if (!f || id !== "bird") return false;
    const g = f.toBook(this.grateWorld(f));
    return f.distanceCm(book.x, book.y, g.x, g.y) <= SEAT_RADIUS_CM * f.propScale;
  }

  celebrate(): void {
    this.celebrateT = 0;
  }

  beatSource(i: number): vec3 | null {
    if (!this.built) return null;
    if (i === 0) return this.pipe[0].getWorldPosition();
    if (i === 1) return this.hatchWorld();
    if (i === 2) return this.grate.tr.getWorldPosition();
    if (i === 3) return this.clockFace.tr.getWorldPosition();
    return null;
  }

  // ------------------------------------------------------------------ geometry

  private grateWorld(f: BtpBookFrame): vec3 {
    this.routesFor(f);
    return this.grateCache;
  }

  private hatchWorld(): vec3 {
    return this.train.tr.getWorldTransform().multiplyPoint(new vec3(0, HATCH_LOCAL_Y + 0.1, HATCH_LOCAL_Z));
  }

  /** The mirror frame's top corner on the spine side, where a hand twists it. */
  private mirrorCorner(): vec3 {
    return this.mirror.tr.getWorldTransform().multiplyPoint(new vec3(1.3, MIRROR_H / 2 - 0.2, 0));
  }

  private locoGrab(): vec3 {
    return this.train.tr.getWorldTransform().multiplyPoint(new vec3(0, 1.4, -0.4));
  }

  /** The stovepipe's mouth sits over the hatch when the train is at TRAIN_ALIGN. */
  private pipeX(f: BtpBookFrame): number {
    const hatchCm = HATCH_LOCAL_Z * TRAIN_SCALE * f.propScale;
    return LOCO_X0 + LOCO_SPAN * TRAIN_ALIGN + hatchCm / Math.max(1e-4, f.cmPerUnitX);
  }

  /** The stovepipe's corners: mouth, up, back, across the spine (over the wall), down the chimney. */
  /** The stovepipe's route, mouth first. Depends only on the frame: computed once per frame
   *  object (a new one comes with every place/repose) and shared by the coal, dashes, smoke and
   *  ember, with the grate and the two routes built from it. */
  private pipePath(f: BtpBookFrame): vec3[] {
    this.routesFor(f);
    return this.pathCache;
  }

  private routesFor(f: BtpBookFrame): void {
    if (this.routeFrame === f) return;
    this.routeFrame = f;
    const S = f.propScale;
    const px = this.pipeX(f);
    const path = [
      f.toWorld(px, TRAIN_Y, PIPE_MOUTH_H * S),
      f.toWorld(px, TRAIN_Y, PIPE_H * S),
      f.toWorld(px, CHIMNEY_Y, PIPE_H * S),
      f.toWorld(FIRE_X, CHIMNEY_Y, PIPE_H * S),
      f.toWorld(FIRE_X, CHIMNEY_Y, (FIRE_H - 0.6) * S),
    ];
    const grate = f.toWorld(FIRE_X, FIRE_Y, 0.4 * S).add(f.towardReader.uniformScale(1.1 * S));
    this.pathCache = path;
    this.grateCache = grate;
    // Coal: along the pipe from the mouth's top, then down into the grate.
    this.coalRoute = [path[1], path[2], path[3], path[4], grate];
    // Smoke: the grate, up the chimney, back along the pipe to its mouth over the train.
    this.smokeRoute = [grate, path[4], path[3], path[2], path[1], path[0]];
    this.dashRot = quat.lookAt(f.towardReader, f.normal);
  }

  private routeFrame: BtpBookFrame | null = null;
  private pathCache: vec3[] = [];
  private grateCache: vec3 = vec3.zero();
  private coalRoute: vec3[] = [];
  private smokeRoute: vec3[] = [];
  private dashRot: quat = quat.quatIdentity();
  /** Whether the dashes and the smoke puffs are currently shown (written only on a change;
   *  null until the first write, so the first frame always sets them). */
  private dashesOn: boolean | null = null;
  /** The frame the dashes were last posed for. */
  private dashFrame: BtpBookFrame | null = null;
  /** Minute the clock hands were last posed at, and whether the halo is shown (null: unknown). */
  private clockShownMin = NaN;
  private haloShown: boolean | null = null;
  private puffsOn: boolean | null = null;

  /** A point a fraction u (0..1) of the way along a polyline. */
  private along(path: vec3[], u: number): vec3 {
    let total = 0;
    for (let i = 1; i < path.length; i++) total += path[i].distance(path[i - 1]);
    let left = Math.max(0, Math.min(1, u)) * total;
    for (let i = 1; i < path.length; i++) {
      const seg = path[i].distance(path[i - 1]);
      if (left <= seg || i === path.length - 1) return vec3.lerp(path[i - 1], path[i], seg > 1e-5 ? Math.min(1, left / seg) : 1);
      left -= seg;
    }
    return path[path.length - 1];
  }

  // ------------------------------------------------------------------ per frame

  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void {
    const f = this.frame;
    if (!f || !this.built) return;
    const s = state as SmokeState;
    const d = derived as SmokeDerived;
    const S = f.propScale;
    const snap = this.tick(dt);
    const up = f.normal;
    const facing = f.towardReader;
    const ct = this.celebrateT;
    if (ct >= 0) this.celebrateT += dt;

    // ---- static layout ----
    if (this.layoutDirty) {
      const kk = this.revealK({ delay: 0.3 });
      this.pose(this.fireplace, f.toWorld(FIRE_X, FIRE_Y), f.standingRotation(facing), S);
      this.pose(this.grate, this.grateWorld(f).sub(up.uniformScale(0.35 * S)), f.standingRotation(facing), S);
      this.pose(this.clock, f.toWorld(CLOCK_X, CLOCK_Y), f.standingRotation(facing), S);
      for (const r of this.rooms) this.pose(r.top, f.toWorld(r.plumbX, r.plumbY, PLUMB_TOP_H * S), f.standingRotation(facing), 0.4 * S);
      this.layoutWall(f, kk);
      this.layoutPipe(f, kk);
      for (const l of this.ledges) {
        const a = f.toWorld(l.page === 0 ? 30 : 470, LEDGE_Y, 0.04 * S);
        const b = f.toWorld(l.page === 0 ? 430 : 870, LEDGE_Y, 0.04 * S);
        l.tr.setWorldPosition(a.add(b).uniformScale(0.5));
        l.tr.setWorldRotation(quat.lookAt(facing, up));
        l.tr.setWorldScale(new vec3(a.distance(b) * kk, 0.06, Math.max(0.22, 0.15 * S)));
      }
    }

    // ---- the paper theatre: sky, proscenium, hearth, firebox, mantelpiece, rail ----
    if (this.layoutDirty) {
      this.layoutPageArt(f, ART_BRIGHTNESS);
      if (this.stage) this.stage.layout(f, this.reveal);
      const dk = this.revealK({ delay: 0.15 });
      this.layQuad(this.hearth, f, FIRE_X, FIRE_Y + 75, 0.04 * S, 7.6 * S, 120 * f.cmPerUnitY, false, dk);
      this.layQuad(this.pool, f, (LOCO_X0 + LOCO_SPAN / 2), TRAIN_Y + 20, 0.02 * S, 560 * f.cmPerUnitX, 120 * f.cmPerUnitY, false, dk);
      this.layQuad(this.firebox, f, FIRE_X, FIRE_Y - 6, 1.7 * S, 3.2 * S, 2.8 * S, true, dk);
      this.layQuad(this.mantel, f, FIRE_X, FIRE_Y + 4, (FIRE_H + 0.2) * S, 6.8 * S, 0.45 * S, true, dk);
      const rk = this.revealK({ delay: 0.4 });
      const railY = 590;
      const a = f.toWorld(40, railY, 0.9 * S);
      const b = f.toWorld(860, railY, 0.9 * S);
      const bar = this.railTr[0];
      bar.setWorldPosition(a.add(b).uniformScale(0.5));
      bar.setWorldRotation(quat.lookAt(f.towardReader, f.right));
      bar.setWorldScale(new vec3(0.16 * S, Math.max(0.01, a.distance(b) * rk), 0.16 * S));
      for (let i = 1; i < 3; i++) {
        const post = this.railTr[i];
        post.setWorldPosition(f.toWorld(i === 1 ? 40 : 860, railY, 0.45 * S));
        post.setWorldRotation(quat.lookAt(f.towardReader, f.normal));
        post.setWorldScale(new vec3(0.2 * S, Math.max(0.01, 0.9 * S * rk), 0.2 * S));
      }
    }
    if (this.stage) this.stage.setPeril(this.perilHot ? this.danger : 0, this.time);
    setGlow(this.railMat, dim(this.perilHot ? PALETTE.VERMILION : BRASS, 0.7));

    // ---- the mirror over the mantel: a quarter turn per gravity stop ----
    // While twisted it follows the hand; let go, it settles on its stop.
    const twisting = !!drag && drag.key === "mirror" && drag.moved;
    const mirrorTo = twisting ? Math.max(0, Math.min(1, drag.transient)) : s.gravity;
    this.mirrorAngle = lerp(this.mirrorAngle, mirrorTo * Math.PI, snap || twisting ? 1 : 1 - Math.exp(-9 * dt));
    const mirrorCentre = f.toWorld(FIRE_X, FIRE_Y, (FIRE_H + 0.05 + MIRROR_H / 2) * S);
    // It breathes while tapping it is the next step.
    const mirrorNext = !this.arriving && !d.solved && !d.mirrorLocked && (!d.weightless || s.hatch);
    const pulse = mirrorNext ? 1 + 0.04 * this.breathe : 1;
    this.pose(this.mirror, mirrorCentre, quat.angleAxis(this.mirrorAngle + this.shake("mirror", 0.08) + (this.perilHot ? Math.sin(this.time * 18) * 0.05 : 0), facing).multiply(f.standingRotation(facing)), S * pulse);

    // ---- each room's plumb line, apple and readout, under that room's gravity ----
    for (let i = 0; i < this.rooms.length; i++) {
      const g = this.roomGravity(s, i);
      this.updatePlumb(f, this.rooms[i], g, dt, snap);
      this.updateApple(f, this.rooms[i], g, dt, snap);
      this.updateReadout(f, this.rooms[i], g);
    }

    // ---- train (posed directly: it arrives on its own rather than popping in) ----
    const [tPos, tRot] = this.trainPose(f, s, d);
    // Held, it stays under the fingers; let go, it drifts to rest. Eased in book coordinates, so
    // a tracking correction carries it with the page instead of leaving it trailing.
    const held = !!drag && (drag.key === "train" || drag.key === "wagon") && drag.moved;
    const k = snap || this.arriving || held ? 1 : 1 - Math.exp(-5 * dt);
    const tBook = f.toBook(tPos);
    this.trainBook = !this.trainBook || snap ? tBook : vec3.lerp(this.trainBook, tBook, k);
    this.trainPos = f.toWorld(this.trainBook.x, this.trainBook.y, this.trainBook.z);
    this.trainRot = !this.trainRot || snap ? tRot : quat.slerp(this.trainRot, tRot, k);
    this.train.tr.setWorldPosition(this.trainPos);
    this.train.tr.setWorldRotation(this.trainRot);
    this.train.tr.setWorldScale(vec3.one().uniformScale(TRAIN_SCALE * S));

    // ---- hatch and coal ----
    // Lifted by hand, the lid rises with the fingers (half open at the point it gives); once
    // open it swings the rest of the way by itself.
    const lifting = !s.hatch && !!drag && drag.key === "hatch" && drag.moved;
    const lidTo = lifting ? 0.5 * Math.max(0, Math.min(1, drag.transient)) : s.hatch ? 1 : 0;
    this.hatchOpen = lerp(this.hatchOpen, lidTo, snap || lifting ? 1 : 1 - Math.exp(-8 * dt));
    this.hatchPivot.setLocalRotation(quat.angleAxis(-this.hatchOpen * 1.9 + this.shake("wagon", 0.25), vec3.forward()));
    const hatchNext = !this.arriving && d.weightless && d.aligned && !s.hatch;
    // Brass only once opened (done); next, it breathes ivory under the book's cyan cue.
    if (s.hatch) setGlowK(this.hatchMat, BRASS, 0.5);
    else if (hatchNext) setGlowK(this.hatchMat, IVORY, 0.6 + 0.3 * this.breathe);
    else setGlowK(this.hatchMat, IRON, 0.3);
    this.updateCoal(f, s, d, dt);

    // ---- the dashed line from the stovepipe's mouth: gold when the hatch is under it ----
    this.updateDashes(f, d);
    setGlowK(this.pipeMat, this.coalInPipe ? EMBER : SOOT, this.coalInPipe ? 0.45 : 0.22);

    // ---- grate: ivory, brass once the coal is in it (done), then fire ----
    const flicker = 0.75 + 0.25 * Math.sin(this.time * 11) * Math.sin(this.time * 7.3);
    if (s.lit) setGlowK(this.grateMat, EMBER, 0.75 * flicker);
    else if (s.coal === "grate") setGlowK(this.grateMat, BRASS, 0.5);
    else setGlowK(this.grateMat, IVORY, 0.35);

    this.updateDove(f, s, drag, dt, snap);
    this.updateSmoke(f, s);
    this.updateShowpiece(f, s, dt);
    this.updateClock(f, d, dt, ct);
    if (this.layoutDirty) this.pose(this.shard, f.toWorld(450, SHARD_Y), f.standingRotation(facing), S);
    if (this.shardMat) setGlowK(this.shardMat, SHARD_TINT, ct >= 3 ? 0.9 : 0.6);
    this.tock();
  }

  /** A room's gravity: the mirror's in the left room, the opposite in the right. */
  private roomGravity(s: SmokeState, room: number): number {
    return room === 0 ? s.gravity : otherSide(s.gravity);
  }

  /** A plumb line hangs down, drifts loose when weightless, and points up when reversed. */
  private updatePlumb(f: BtpBookFrame, r: Room, g: number, dt: number, snap: boolean): void {
    const S = f.propScale;
    const up = f.normal;
    const facing = f.towardReader;
    let want: vec3;
    if (g === GRAVITY_WEIGHTLESS) {
      const t = this.time * 0.5 + r.plumbX;
      want = up.uniformScale(Math.sin(t) * 0.6).add(f.right.uniformScale(Math.cos(t * 1.3))).add(facing.uniformScale(Math.sin(t * 0.7) * 0.6)).normalize();
    } else {
      want = g === GRAVITY_REVERSED ? up : up.uniformScale(-1);
    }
    r.hang = !r.hang || snap ? want : vec3.slerp(r.hang, want, 1 - Math.exp(-4 * dt)).normalize();
    const top = f.toWorld(r.plumbX, r.plumbY, PLUMB_TOP_H * S);
    const bob = top.add(r.hang.uniformScale(PLUMB_LEN * S));
    r.line.tr.setWorldPosition(top.add(bob).uniformScale(0.5));
    r.line.tr.setWorldRotation(quat.lookAt(r.hang, Math.abs(r.hang.dot(facing)) > 0.9 ? up : facing));
    r.line.tr.setWorldScale(new vec3(0.12 * S, 0.12 * S, Math.max(0.01, PLUMB_LEN * S * this.revealK(r.line))));
    this.pose(r.bob, bob, f.standingRotation(facing), Math.max(MIN_DOT_CM, 0.6 * S));
  }

  /** An apple falls to the floor, falls up to the ceiling, or drifts and tumbles when weightless. */
  private updateApple(f: BtpBookFrame, r: Room, g: number, dt: number, snap: boolean): void {
    const S = f.propScale;
    const weightless = g === GRAVITY_WEIGHTLESS;
    const reversed = g === GRAVITY_REVERSED;
    const floor = 0;
    const ceiling = CEILING_H + 0.4 - 2 * APPLE_HALF;
    const step = Math.min(dt, 1 / 30);
    if (snap) {
      r.appleH = reversed ? ceiling : weightless ? FLOAT_H : floor;
      r.appleV = 0;
    } else if (weightless) {
      // No weight: a slow spring toward a drifting height, and it keeps turning.
      const target = FLOAT_H + 0.5 + Math.sin(this.time * 0.7 + r.appleX) * 0.6;
      r.appleV += (target - r.appleH) * 1.2 * step;
      r.appleV *= Math.exp(-0.8 * step);
      r.appleH += r.appleV * step;
      r.appleSpin += step * 0.9;
    } else {
      r.appleV += (reversed ? APPLE_G : -APPLE_G) * step;
      r.appleH += r.appleV * step;
      if (r.appleH < floor) {
        r.appleH = floor;
        r.appleV = Math.abs(r.appleV) * APPLE_BOUNCE;
      } else if (r.appleH > ceiling) {
        r.appleH = ceiling;
        r.appleV = -Math.abs(r.appleV) * APPLE_BOUNCE;
      }
    }
    const facing = f.towardReader;
    // It wanders a little while weightless, and stays where it was when it falls again.
    const kd = snap ? 1 : 1 - Math.exp(-2 * dt);
    if (weightless) {
      r.appleDx = lerp(r.appleDx, Math.sin(this.time * 0.5 + r.appleY) * 18, kd);
      r.appleDy = lerp(r.appleDy, Math.cos(this.time * 0.4 + r.appleY) * 10, kd);
    }
    const pos = f.toWorld(r.appleX + r.appleDx, r.appleY + r.appleDy, (r.appleH + APPLE_HALF) * S);
    const upright = f.standingRotation(facing);
    let want: quat;
    if (weightless) want = quat.angleAxis(r.appleSpin, f.right.add(f.normal).normalize()).multiply(upright);
    else want = reversed ? quat.angleAxis(Math.PI, facing).multiply(upright) : upright;
    r.appleRot = !r.appleRot || snap ? want : quat.slerp(r.appleRot, want, 1 - Math.exp(-4 * dt));
    this.pose(r.apple, pos, r.appleRot, APPLE_SCALE * S);
  }

  /** A room's readout under its plumb line: that room's gravity, brighter when it is not normal. */
  private updateReadout(f: BtpBookFrame, r: Room, g: number): void {
    if (!r.readout) return;
    const S = f.propScale;
    const text = gravityName(g);
    if (text !== r.readoutText) {
      r.readoutText = text;
      r.readout.text = text;
      r.readout.textFill.color = text === "Gravity normal" ? new vec4(0.75, 0.73, 0.68, 1) : new vec4(1.0, 0.96, 0.9, 1);
    }
    const tr = r.readoutObj.getTransform();
    // Inset from the page edges so the wider, larger text is never cut at the outer edge.
    tr.setWorldPosition(f.toWorld(Math.min(740, Math.max(160, r.plumbX + 10)), r.plumbY + 70, 0.9 * S));
    // Standing on the page, leaning back toward the reader so it reads from above.
    const lean = (40 * Math.PI) / 180;
    const facing = f.towardReader.uniformScale(Math.cos(lean)).add(f.normal.uniformScale(Math.sin(lean)));
    const textUp = f.normal.uniformScale(Math.cos(lean)).sub(f.towardReader.uniformScale(Math.sin(lean)));
    tr.setWorldRotation(quat.lookAt(facing, textUp));
    // About the size of the book's own step text, so it reads at arm's length.
    tr.setWorldScale(vec3.one().uniformScale(1.8 * f.textScale * this.revealK({ delay: 0.5 })));
  }

  /** The train follows the gravity of the room its locomotive is in; held level once lit. */
  private trainPose(f: BtpBookFrame, s: SmokeState, d: SmokeDerived): [vec3, quat] {
    const S = f.propScale;
    const nose = f.right.uniformScale(-1);
    const base = f.standingRotation(nose);
    // A positive angle about nose x normal lifts the nose; negative drops it.
    const side = nose.cross(f.normal).normalize();
    const pitch = (deg: number) => quat.angleAxis((deg * Math.PI) / 180, side).multiply(base);
    const flipped = quat.angleAxis(Math.PI, nose).multiply(base);
    const at = (x: number, h: number) => f.toWorld(x, TRAIN_Y, h * S);
    if (this.arriving) {
      // In through the right room along its (reversed) ceiling, through the wall, down into the
      // left room, and the nose drops onto the hearth.
      const u = Math.min(1, this.reveal / INTRO_RUN_S);
      const ease = 1 - Math.pow(1 - u, 3);
      const x = lerp(LOCO_ENTER_X, LOCO_X0, ease);
      const r = Math.max(0, Math.min(1, (x - (SPINE_X - 30)) / 60));
      const drop = Math.max(0, Math.min(1, (this.reveal - INTRO_RUN_S) / (INTRO_S - INTRO_RUN_S)));
      return [at(x, lerp(0.15, CEILING_H, r)), quat.slerp(pitch(-7 * drop), flipped, r)];
    }
    const x = LOCO_X0 + LOCO_SPAN * s.trainX;
    if (s.lit) return [at(x, HELD_H + Math.sin(this.time * 1.6) * 0.08), base];
    if (d.weightless) return [at(x, FLOAT_H + Math.sin(this.time * 1.3) * 0.15), pitch(Math.sin(this.time * 0.9) * 4)];
    const g = this.roomGravity(s, x > SPINE_X ? 1 : 0);
    if (g === GRAVITY_REVERSED) return [at(x, CEILING_H), flipped];
    // On the hearth its nose rests down on the grate's lip; out in the room it stands level.
    return [at(x, 0.15), pitch(s.trainX < 0.05 ? -7 : 0)];
  }

  private updateCoal(f: BtpBookFrame, s: SmokeState, d: SmokeDerived, dt: number): void {
    const S = f.propScale;
    if (s.coal !== this.coalState) {
      this.coalState = s.coal;
      this.coalT = 0;
    }
    this.coalT += dt;
    const hatch = this.hatchWorld();
    const path = this.pipePath(f);
    const grate = this.grateWorld(f);
    for (let i = 0; i < this.lumps.length; i++) {
      const tr = this.lumps[i];
      const jitter = f.right.uniformScale(((i % 3) - 1) * 0.35 * S).add(f.towardReader.uniformScale((((i >> 1) % 2) - 0.5) * 0.4 * S));
      let p: vec3;
      if (s.coal === "wagon") {
        // In the wagon; with the hatch open and no gravity they float just above it.
        const lift = s.hatch && d.weightless ? (0.4 + 0.25 * Math.sin(this.time * 1.5 + i)) * S : -0.15 * S;
        p = hatch.add(jitter.uniformScale(0.8)).add(f.normal.uniformScale(lift));
      } else {
        // Up out of the hatch into the stovepipe's mouth (the right room is reversed), then along
        // the pipe, over the wall, and down the chimney into the grate (the left room is normal).
        const t = this.coalT - i * 0.08;
        if (t < COAL_RISE_S) {
          const u = Math.max(0, t / COAL_RISE_S);
          p = vec3.lerp(hatch.add(jitter), path[0], u * u);
        } else {
          const u = Math.min(1, (t - COAL_RISE_S) / COAL_RUN_S);
          p = u < 1 ? this.along(this.coalRoute, u) : grate.add(jitter.uniformScale(0.7)).add(f.normal.uniformScale(0.15 * S));
        }
      }
      tr.setWorldPosition(p);
      tr.setWorldScale(vec3.one().uniformScale(Math.max(0.3, 0.42 * S)));
    }
    setGlowK(this.coalMat, s.lit ? EMBER : COAL, 0.6);
  }

  private updateDashes(f: BtpBookFrame, d: SmokeDerived): void {
    const S = f.propScale;
    const show = !this.arriving && d.trainFree;
    let shownNow = false;
    if (show !== this.dashesOn) {
      this.dashesOn = show;
      shownNow = show;
      for (const tr of this.dashes) tr.getSceneObject().enabled = show;
    }
    if (!show) return;
    if (d.aligned) setGlowK(this.dashMat, BRASS, 0.95);
    else setGlowK(this.dashMat, IVORY, 0.35);
    // Where the dashes stand depends only on the frame: pose them when it changes or they appear.
    if (!shownNow && this.dashFrame === f) return;
    this.dashFrame = f;
    const mouth = this.pipePath(f)[0];
    const bottom = f.toWorld(this.pipeX(f), TRAIN_Y, (FLOAT_H + 1.4) * S);
    const len = (mouth.distance(bottom) / this.dashes.length) * 0.5;
    for (let i = 0; i < this.dashes.length; i++) {
      const tr = this.dashes[i];
      tr.setWorldPosition(vec3.lerp(mouth, bottom, (i + 0.5) / this.dashes.length));
      tr.setWorldRotation(this.dashRot);
      tr.setWorldScale(new vec3(0.1 * S, Math.max(0.01, len), 0.1 * S));
    }
  }

  private updateDove(f: BtpBookFrame, s: SmokeState, drag: BtpDragView | null, dt: number, snap: boolean): void {
    const S = f.propScale;
    const up = f.normal;
    const carrying = !!(drag && drag.id === "bird" && drag.moved && drag.carryWorld);
    const ct = this.celebrateT;
    let target: vec3;
    if (carrying) target = (drag as BtpDragView).carryWorld.sub(up.uniformScale(1.4 * S));
    else if (s.lit && ct >= 3.6) target = f.toWorld(450 - 28, SHARD_Y, 0.2 * S); // on the spine, beside the shard
    else if (s.lit) target = f.toWorld(CLOCK_X, CLOCK_Y, 2.6 * S);
    else target = f.toWorld(DOVE_X, DOVE_Y, 0.2 * S);
    // It flies in at the start, from high over the far edge.
    const intro = this.reveal < 1.4 ? 1 - this.reveal / 1.4 : 0;
    if (intro > 0) target = target.add(up.uniformScale(intro * 12 * S)).sub(f.towardReader.uniformScale(intro * 10 * S));
    const db = this.doveBook;
    this.doveWorld = db ? f.toWorld(db.x, db.y, db.z) : null;
    if (!this.doveWorld || snap || carrying || intro > 0) {
      this.doveWorld = target;
    } else {
      const gap = this.doveWorld.distance(target);
      const next = vec3.lerp(this.doveWorld, target, 1 - Math.exp(-5 * dt));
      this.doveWorld = next.add(up.uniformScale(Math.min(gap, 8 * S) * 4 * dt));
      if (gap < 0.05) this.doveWorld = target;
    }
    this.doveBook = f.toBook(this.doveWorld);
    const press = this.shake("bird", 0.6 * S);
    const bob = Math.sin(this.time * 2.2) * 0.06 * S;
    const lean = this.carryLean("bird", this.doveWorld, carrying);
    // Through pose() so a completed step can make it hop; the wing beat goes on top.
    this.pose(this.dove, this.doveWorld.add(up.uniformScale(bob)).add(f.right.uniformScale(press)),
      lean.multiply(f.standingRotation(s.lit ? f.towardReader : f.right.uniformScale(-1))), S);
    const flap = carrying || intro > 0 ? 1 + 0.2 * Math.sin(this.time * 38) : 1;
    if (flap !== 1) this.dove.tr.setWorldScale(this.dove.tr.getWorldScale().mult(new vec3(flap, 2 - flap, 1)));

    // The ember: with the dove, then in the grate; at the finish it rides the smoke up the
    // chimney and along the stovepipe to the spine.
    let emberAt: vec3;
    if (!s.lit) emberAt = this.doveWorld.add(up.uniformScale(0.9 * S)).add(f.right.uniformScale(-0.9 * S));
    else if (ct >= 0 && ct < 3) {
      // Up the chimney, along the stovepipe over the wall, down to the shard on the open spine.
      const path = this.pipePath(f);
      const overSpine = f.toWorld(450, CHIMNEY_Y, PIPE_H * S);
      const aboveShard = f.toWorld(450, SHARD_Y, PIPE_H * S);
      emberAt = this.along([this.grateWorld(f), path[4], path[3], overSpine, aboveShard, f.toWorld(450, SHARD_Y, 0.7 * S)], ct / 3);
    } else if (ct >= 3) emberAt = f.toWorld(450, SHARD_Y, 0.7 * S);
    else emberAt = this.grateWorld(f).add(up.uniformScale(0.3 * S));
    const glow = s.lit ? 0.65 + 0.3 * Math.sin(this.time * 9) : 0.75 + 0.25 * this.breathe;
    this.ember.tr.setWorldPosition(emberAt);
    this.ember.tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_DOT_CM, 0.55 * S)));
    setGlowK(this.emberMat, EMBER, glow);
  }

  /** Once lit: smoke climbs from the grate and gathers under the train, holding it level. */
  /** Lit: smoke rises from the fire up the chimney, runs back through the stovepipe over the
   *  wall and pours out of its mouth around the train, holding it up. Nothing else smokes. */
  private updateSmoke(f: BtpBookFrame, s: SmokeState): void {
    const S = f.propScale;
    const on = s.lit;
    if (on !== this.puffsOn) {
      this.puffsOn = on;
      for (const tr of this.puffs) tr.getSceneObject().enabled = on;
    }
    if (!on) return;
    const trainAt = this.train.tr.getWorldPosition();
    this.routesFor(f);
    const route = this.smokeRoute;
    const path = this.pathCache;
    const IN_PIPE = 0.6;
    for (let i = 0; i < this.puffs.length; i++) {
      const tr = this.puffs[i];
      const u = (i / this.puffs.length + this.time * 0.16) % 1;
      let p: vec3;
      let size: number;
      if (u < IN_PIPE) {
        // Small and quick inside the chimney and the pipe.
        p = this.along(route, u / IN_PIPE);
        size = (0.35 + 0.25 * (u / IN_PIPE)) * S;
      } else {
        // Out of the mouth: it billows down and around the train, swelling as it thins.
        const v = (u - IN_PIPE) / (1 - IN_PIPE);
        const ang = i * 2.4 + this.time * 0.8;
        const spread = (0.6 + 1.6 * v) * S;
        const around = f.right.uniformScale(Math.cos(ang) * spread * 1.4).add(f.towardReader.uniformScale(Math.sin(ang) * spread));
        p = vec3.lerp(path[0], trainAt.add(f.normal.uniformScale(0.6 * S)), Math.min(1, v * 1.6)).add(around);
        size = (0.6 + 0.9 * v) * S;
      }
      tr.setWorldPosition(p);
      tr.setWorldScale(vec3.one().uniformScale(Math.max(MIN_DOT_CM, size)));
    }
    setGlowK(this.smokeMat, this.perilHot ? PALETTE.VERMILION : SMOKE, 0.34);
  }

  private get perilHot(): boolean {
    return this.danger >= 0.6;
  }

  /** Peril: at danger >= 0.6 the proscenium, rail, smoke and mirror shiver vermilion; for
   *  smoke_extinguished the cloud tears off up the chimney (gravity flips, the smoke departs). */
  setPeril(danger: number, failReason: string | null): void {
    this.danger = Math.max(0, Math.min(1, danger));
    this.failReason = failReason;
  }

  /** Solved / steaming: the locomotive's smoke blooms into a Magritte cumulus that rains
   *  glowing coal embers upward. */
  private updateShowpiece(f: BtpBookFrame, s: SmokeState, dt: number): void {
    const S = f.propScale;
    const on = s.lit;
    if (on) this.litT += dt;
    else this.litT = 0;
    const bloom = on ? Math.min(1, this.litT / CLOUD_BLOOM_S) : 0;
    const showNow = bloom > 0;
    if (this.cloud.length && this.cloud[0].getSceneObject().enabled !== showNow) {
      for (const tr of this.cloud) tr.getSceneObject().enabled = showNow;
      for (const tr of this.rain) tr.getSceneObject().enabled = showNow;
    }
    if (!showNow) return;
    const ease = 1 - Math.pow(1 - bloom, 3);
    const hot = this.perilHot;
    const departing = hot && this.failReason === "smoke_extinguished";
    const shiver = hot ? Math.sin(this.time * 18) * 0.12 * S : 0;
    // The cloud sits above the train; departing, it is pulled up toward the chimney top.
    const trainAt = this.train.tr.getWorldPosition();
    const lift = departing ? Math.min(1, (this.danger - 0.6) / 0.4) : 0;
    const base = trainAt.add(f.normal.uniformScale((4.2 + 3 * lift) * S));
    for (let i = 0; i < this.cloud.length; i++) {
      const [dx, dy, r] = CLOUD_LOBES[i];
      const puff = 1 + 0.05 * Math.sin(this.time * 1.4 + i);
      const p = base.add(f.right.uniformScale(dx * S * ease + shiver)).add(f.normal.uniformScale(dy * S * ease));
      this.cloud[i].setWorldPosition(p);
      this.cloud[i].setWorldScale(vec3.one().uniformScale(Math.max(0.001, r * 1.5 * S * ease * puff * (1 - 0.35 * lift))));
    }
    setGlowK(this.cloudMat, hot ? PALETTE.VERMILION : SMOKE, 0.5 * ease);
    // Embers fall upward from the cloud: born under it, rising and thinning away.
    const emberBase = base.sub(f.normal.uniformScale(0.6 * S));
    for (let i = 0; i < this.rain.length; i++) {
      const u = (i / this.rain.length + this.time * 0.22) % 1;
      const dx = ((i * 37) % 9 - 4) * 0.5 * S;
      const p = emberBase.add(f.right.uniformScale(dx + Math.sin(this.time * 2 + i) * 0.15 * S)).add(f.normal.uniformScale(u * 6 * S));
      this.rain[i].setWorldPosition(p);
      this.rain[i].setWorldScale(vec3.one().uniformScale(Math.max(0.001, 0.32 * S * (1 - u * 0.7) * ease)));
    }
    setGlowK(this.rainMat, EMBER, 0.85 * ease);
  }

  destroy(): void {
    if (this.stage) this.stage.destroy();
    this.stage = null;
    super.destroy();
  }

  private updateClock(f: BtpBookFrame, d: SmokeDerived, dt: number, ct: number): void {
    const S = f.propScale;
    const facing = f.towardReader;
    const up = f.normal;
    void dt;
    const face = f.toWorld(CLOCK_X, CLOCK_Y, CLOCK_FACE_H * S).add(facing.uniformScale(CLOCK_FACE_OUT * S));
    const faceRot = f.flatRot;
    // Whole minutes once it ticks: the minute hand jumps, as a mantel clock's does.
    // The clock holds a crisp 12:43, solved or not.
    const minutes = STOPPED_MIN;
    // The face and hands are still between minute ticks: posed on a re-frame, the reveal, or a tick.
    if (this.layoutDirty || minutes !== this.clockShownMin) {
      this.clockShownMin = minutes;
      this.clockFace.tr.setWorldPosition(face);
      this.clockFace.tr.setWorldRotation(faceRot);
      const fk = this.revealK(this.clockFace);
      this.clockFace.tr.setWorldScale(new vec3(CLOCK_FACE_R * 2 * S * fk, 1, CLOCK_FACE_R * 2 * S * fk));
      this.poseHand(this.minuteHand, f, face, (minutes / 60) * Math.PI * 2, 0.68 * CLOCK_FACE_R * S, 0.07 * S);
      this.poseHand(this.hourHand, f, face, (minutes / 60 / 12) * Math.PI * 2, 0.45 * CLOCK_FACE_R * S, 0.1 * S);
    }
    setGlowK(this.faceMat, IVORY, d.solved ? 0.85 : 0.4);

    const haloOn = ct >= 0 && ct < 3;
    const haloShow = haloOn || d.solved;
    if (haloShow !== this.haloShown) {
      this.haloShown = haloShow;
      this.halo.obj.enabled = haloShow;
    }
    if (haloShow) {
      const g = haloOn ? 0.35 + 0.65 * Math.sin(Math.min(1, ct / 3) * Math.PI) : 0.3 + 0.1 * Math.sin(this.time * 2);
      const r = haloOn ? 2 + 4 * (ct / 3) : 2.2;
      this.halo.tr.setWorldPosition(face.add(facing.uniformScale(0.05 * S)));
      this.halo.tr.setWorldRotation(faceRot);
      this.halo.tr.setWorldScale(new vec3(r * S, 1, r * S));
      setGlowK(this.haloMat, WARM, g);
    }
  }

  /** A hand from the face centre at angle `a` (clockwise from twelve, seen from the reader). */
  private poseHand(hand: Piece, f: BtpBookFrame, face: vec3, a: number, len: number, w: number): void {
    const dir = f.normal.uniformScale(Math.cos(a)).add(f.right.uniformScale(Math.sin(a)));
    const k = this.revealK(hand);
    hand.tr.setWorldPosition(face.add(dir.uniformScale(len / 2)).add(f.towardReader.uniformScale(0.04 * f.propScale)));
    hand.tr.setWorldRotation(quat.lookAt(f.towardReader, dir));
    hand.tr.setWorldScale(new vec3(w * k, len * k, 0.04 * f.propScale));
  }

  /** The wall on the spine: box local Z runs along the spine, Y up the page normal, X across. */
  private layoutWall(f: BtpBookFrame, k: number): void {
    const S = f.propScale;
    const a = f.toWorld(450, WALL_Y[0]);
    const b = f.toWorld(450, WALL_Y[1]);
    const len = a.distance(b);
    const mid = a.add(b).uniformScale(0.5);
    const rot = quat.lookAt(f.towardReader, f.normal);
    const h = WALL_H * S * k;
    for (const w of this.wall) {
      if (w.part === "pane") {
        w.tr.setWorldPosition(mid.add(f.normal.uniformScale(h / 2)));
        w.tr.setWorldScale(new vec3(0.12 * S, Math.max(0.01, h), len));
      } else if (w.part === "top") {
        w.tr.setWorldPosition(mid.add(f.normal.uniformScale(h)));
        w.tr.setWorldScale(new vec3(Math.max(0.25, 0.2 * S), Math.max(0.25, 0.2 * S), len));
      } else {
        w.tr.setWorldPosition(mid.add(f.right.uniformScale(w.side * 0.12 * S)).add(f.normal.uniformScale(0.3 * S)));
        w.tr.setWorldScale(new vec3(0.1 * S, 0.6 * S * k, len));
      }
      w.tr.setWorldRotation(rot);
    }
  }

  /** The stovepipe: one cylinder per leg of its path (the unit cylinder runs along local Y). */
  private layoutPipe(f: BtpBookFrame, k: number): void {
    const S = f.propScale;
    const path = this.pipePath(f);
    const r = PIPE_R * 2 * S;
    for (let i = 0; i < this.pipe.length; i++) {
      const tr = this.pipe[i];
      const a = path[i];
      const b = path[i + 1];
      const along = b.sub(a);
      const len = along.length;
      tr.getSceneObject().enabled = len > 1e-3;
      if (len <= 1e-3) continue;
      const dir = along.uniformScale(1 / len);
      const ref = Math.abs(dir.dot(f.towardReader)) > 0.9 ? f.right : f.towardReader;
      // quat.lookAt(forward, up) puts local Y along `up`: the leg's direction.
      tr.setWorldRotation(quat.lookAt(ref, dir));
      tr.setWorldPosition(a.add(b).uniformScale(0.5));
      tr.setWorldScale(new vec3(r, (len + r * 0.5) * k, r));
    }
  }
}
