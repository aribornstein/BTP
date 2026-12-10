import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { mapQuad, unmapQuad, Quad } from "./LocalBookEdges";
import { PopupCue, popupCueMeshes } from "./PopupCue";
import { FlameFrost3D } from "./ff3d/FlameFrost3D";
import { originalHandlePoints, originalSprites, SpriteRect } from "./OriginalSprites";

type State = Record<string, number | boolean | string>;
type Derived = Record<string, number | boolean | boolean[]>;
type Point = { x: number; y: number };
type Hint = { text: string; u: number; v: number; target?: Point };
type Action = { id: string; value?: number; placed?: boolean; dropped?: boolean };
type Rules = {
  initial(level: number): State;
  derive(level: number, state: State): Derived;
  reduce(level: number, state: State, action: Action): { state: State; message: string };
  unlocked(states: State[], level: number): boolean;
  meta: { title: string; goal: string; finish: string }[];
};
type ArtPose = {
  rect: SpriteRect; sprite: string; x: number; y: number; order: number;
  angle: number; sx: number; sy: number; held: boolean;
};
type Part = { object: SceneObject; visual: RenderMeshVisual; builder: MeshBuilder; stamp: string; art: ArtPose };
type Guide = {
  id: string;
  axis: "x" | "y" | "turn" | "carry";
  span: number;
  sign: number;
  centre: Point;
  planeZ: number;
};
type Handle = {
  object: SceneObject; shape: BoxShape; guide: Guide; cue: PopupCue;
  cropRevision: number; hovered: boolean; blocked: boolean; radius: number; carried: boolean;
};
type Grab = {
  key: string; guide: Guide; initial: Point; last: Point; start: number; angle: number;
  pace: { at: number; x: number; y: number }[]; heading: number | null;
};
type Ease = { value: number; time: number };

const rules: Rules = require("./engine");
const UNIT = 24 / 900;
const ATLAS = 2048;
const SCREAM_SECONDS = 1.65;
const BURST_SECONDS = 2.45;
const RESTART_DELAY = 1.65;
const BLAST_CLOUDS = 17;
const PLUME_STEM = 7;
const PLUME_CROWN = 16;
const PLUME_BASE = 7;
const SHARDS_PER_COLOR = 24;
const HALO_SEGMENTS = 24;
const CORNER_FADE_SECONDS = .32;
// Page units around a turn centre where hand jitter would swing the angle wildly.
const TURN_DEAD_ZONE = 20;
const POP_SECONDS = .38;
// The beam sprite is a bright 268 x 14 stroke whose anchor sits 4 units in from its left end.
const BEAM_LENGTH = 264;
const HEAT_PATH = bezier({x:528,y:415},{x:479,y:457},{x:437,y:382},6).concat([{x:407,y:348}]);
// Meltwater returns from the ice along the other side of the baluster to the flame page (scene.js waterPath).
const WATER_PATH: Point[] = [
  {x:418,y:330},{x:452,y:312},{x:494,y:296},{x:527,y:262},{x:560,y:214},{x:579,y:182},{x:598,y:150},
];
// Book tilt: the page-across axis tipped this far from level reads as a full tilt of 1.
const TILT_FULL_DEGREES = 45;
// Only dispatch a new tilt when it moved more than this, so hand tremor does not spam the rules.
const TILT_EPSILON = .02;
const TILT_LEVEL = {x:450,y:40};
// Fracture lines on the ice casing, relative to its centre, as drawn in scene.js casing().
const CRACKS: { points: number[][]; gain: number; offset: number; width: number }[] = [
  {points:[[13,-42],[0,-27],[4,-13],[-14,3],[-8,17],[-18,40]],gain:1,offset:0,width:.26},
  {points:[[4,-13],[23,-3],[40,14]],gain:1.53,offset:.35,width:.18},
  {points:[[-14,3],[-32,4],[-42,-10]],gain:1.67,offset:.61,width:.17},
  {points:[[-8,17],[10,22],[17,38]],gain:2,offset:.83,width:.17},
];

function bezier(a: Point, c: Point, b: Point, steps: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    out.push({x:u*u*a.x+2*u*t*c.x+t*t*b.x, y:u*u*a.y+2*u*t*c.y+t*t*b.y});
  }
  return out;
}

/** Optional sound cues. Every call is a no-op until a track is supplied with setCueTrack. */
class PuzzleCues {
  private sources = new Map<string, AudioComponent>();
  private lastPlayed = new Map<string, number>();

  setTrack(host: SceneObject | null, cue: string, track: AudioTrackAsset | null): void {
    try {
      let audio = this.sources.get(cue);
      if (!audio) {
        if (!host || !track) return;
        const object = global.scene.createSceneObject("Cue: " + cue);
        object.setParent(host);
        audio = object.createComponent("Component.AudioComponent");
        this.sources.set(cue, audio);
      }
      audio.audioTrack = track;
    } catch (error) {
      print("[Between Two Pages] Sound cue unavailable: " + error);
    }
  }

  play(cue: string, spacing = .08): void {
    const audio = this.sources.get(cue);
    if (!audio || !audio.audioTrack) return;
    const now = getTime();
    if (now - (this.lastPlayed.get(cue) ?? -1) < spacing) return;
    this.lastPlayed.set(cue, now);
    try {
      if (audio.isPlaying()) audio.stop(false);
      audio.play(1);
    } catch (error) {
      print("[Between Two Pages] Sound cue failed: " + error);
    }
  }
}
const NAMES = ["Affinities", "Reflection", "FlameFrost", "Empire"];
const SPREADS = [
  "Elective Affinities", "The Treachery of Reflection", "Flame and Frost", "The Empire of Time",
];

@component
export class BetweenPagesPuzzle extends BaseScriptComponent {
  @input pose: SceneObject;
  @input artMaterial: Material;
  @input popupMaterial: Material;
  // Real-3D fire, ice, baluster and women on spread III. Off: the flat painted art only, as before.
  @input enableFlameFrost3D: boolean = true;

  private texture: Texture[] = [];
  private material: Material[] = [];
  private parts = new Map<string, Part>();
  private handles = new Map<string, Handle>();
  private crop:Quad=[{x:-12,y:8},{x:12,y:8},{x:-12,y:-8},{x:12,y:-8}];
  private cropRevision=0;
  private hitScale=1;
  private visibleParts = new Set<string>();
  private visibleHandles = new Set<string>();
  private states = [0, 1, 2, 3].map(index => rules.initial(index));
  private chapter = 0;
  private grab: Grab | null = null;
  private solvedAt = -1;
  private wasSolved = false;
  private brokenAt = -1;
  private music: AudioComponent;
  private scream: AudioComponent;
  private crack: AudioComponent;
  private crackPlayed = false;
  private cornerAt = -1;
  private cornerExit = -1;
  private cornerHovered = false;
  private pageTurn: (() => void) | null = null;
  private corner: {
    object: SceneObject; shape: BoxShape; fold: MeshBuilder; ink: MeshBuilder; halo: MeshBuilder;
    label: Text; inkMaterial: Material; haloMaterial: Material;
  } | null = null;
  private foldMaterial: Material;
  private hint: { object: SceneObject; label: Text; plate: Material; line: MeshBuilder; lineMaterial: Material } | null = null;
  private hintLabel = "";
  private hintAt = -1;
  private hintTarget: Hint | null = null;
  private cornerRevision = -1;
  private burst: {
    object: SceneObject;
    layers: { builder: MeshBuilder; material: Material; color: vec3 }[];
    wave: MeshBuilder; waveMaterial: Material;
    fire: MeshBuilder; fireMaterial: Material; smoke: MeshBuilder; smokeMaterial: Material;
    plume: MeshBuilder; plumeMaterial: Material;
  } | null = null;
  private openedAt = -1;
  private rise = 0;
  private cueMeshes:ReturnType<typeof popupCueMeshes>;
  private idleCue:Material;
  private focusedCue:Material;
  private activeCue:Material;
  private blockedCue:Material;
  private paperCue:Material;
  private eased = new Map<string, Ease>();
  private pops = new Map<string, number>();
  private animating = false;
  private cues = new PuzzleCues();
  private lastMessage = "";
  private messageListeners: ((message: string) => void)[] = [];
  // Fallback tilt from the spine level handle, added to the 3D book's measured tilt.
  private manualTilt = 0;
  private bookTilt = 0;
  // Real-3D Flame & Frost layer (spread III only). Null whenever it is absent, disabled or failed to build.
  private ff: FlameFrost3D | null = null;
  private ffTime = -1;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.pose || !this.artMaterial) {
        print("[Between Two Pages] Puzzle needs a pose object and an art material.");
        return;
      }
      this.cueMeshes=popupCueMeshes();
      this.music=this.makeAudio(requireAsset("./SomeOfTheseDaysBackwards.mp3") as AudioTrackAsset,.24,false);
      this.music.fadeInTime=1.3;
      this.scream=this.makeAudio(requireAsset("./WilhelmScream.wav") as AudioTrackAsset,.66,true);
      this.crack=this.makeAudio(requireAsset("./EggRupture.wav") as AudioTrackAsset,.61,true);
      this.idleCue=this.cueMaterial(new vec4(.54,.84,1,.94));
      this.focusedCue=this.cueMaterial(new vec4(.92,1,1,1));
      this.activeCue=this.cueMaterial(new vec4(1,.70,.25,1));
      this.blockedCue=this.cueMaterial(new vec4(.68,.53,.39,.61));
      this.foldMaterial=this.cueMaterial(new vec4(1,.79,.38,1));
      this.paperCue=this.cueMaterial(new vec4(.88,.77,.57,.72));
      this.texture = [
        requireAsset("./AffinitiesAtlas.png") as Texture,
        requireAsset("./ReflectionAtlas.png") as Texture,
        requireAsset("./FlameFrostAtlas.png") as Texture,
        requireAsset("./EmpireAtlas.png") as Texture,
      ];
      this.material = this.texture.map(texture => {
        const mat = this.artMaterial.clone();
        const pass = mat.mainPass;
        pass.baseTex = texture;
        pass.baseColor = new vec4(1, 1, 1, 1);
        pass.blendMode = BlendMode.Normal;
        pass.depthWrite = false;
        return mat;
      });
      this.createEvent("UpdateEvent").bind(() => {
        if (!this.pose || !this.pose.enabled) return;
        const now=getTime();
        const t=this.clamp((now-this.openedAt)/.82);
        const rise=Math.round((1-Math.pow(1-t,3))*18)/18;
        if (this.brokenAt >= 0) this.updateFailure(now);
        this.updateCornerGlow(now);
        this.updateHint(now);
        if(rise!==this.rise || this.solvedAt>=0 || this.animating){
          this.rise=rise;
          this.paint();
        }
        if(this.solvedAt>=0 && now-this.solvedAt>2.4)this.solvedAt=-1;
        this.syncTilt();
        this.driveFlameFrost();
      });
    });
  }

  private makeAudio(track: AudioTrackAsset, volume: number, responsive: boolean): AudioComponent {
    const audio = this.getSceneObject().createComponent("Component.AudioComponent");
    audio.audioTrack = track;
    audio.volume = volume;
    audio.playbackMode = responsive ? Audio.PlaybackMode.LowLatency : Audio.PlaybackMode.LowPower;
    return audio;
  }

  private cueMaterial(color:vec4):Material {
    const material=this.popupMaterial.clone();
    const pass=material.mainPass;
    pass.baseColor=color;
    pass.blendMode=BlendMode.Normal;
    pass.depthWrite=false;
    return material;
  }

  /** The latest explanation from the rules, e.g. why a move is blocked. */
  get message(): string {
    return this.lastMessage;
  }

  /** Lets a menu or status line mirror the rules' messages. */
  addMessageListener(listener: (message: string) => void): void {
    if (listener) this.messageListeners.push(listener);
  }

  /** Optional sounds: latch, click, crack, seat, release, blocked, solve. */
  setCueTrack(cue: string, track: AudioTrackAsset | null): void {
    this.cues.setTrack(this.pose, cue, track);
  }

  setCrop(corners:Quad):void {
    this.crop=corners;
    this.cropRevision++;
    try { this.ff?.setCrop(corners); } catch (error) { print("[Between Two Pages] 3D crop failed: " + error); }
    this.hitScale=Math.max(.56,Math.min(1.7,Math.hypot(
      corners[1].x-corners[0].x,corners[1].y-corners[0].y
    )/24));
    if(this.pose?.enabled)this.paint();
  }

  setPageTurnHandler(handler: () => void): void {
    this.pageTurn = handler;
  }

  get title(): string {
    return SPREADS[this.chapter];
  }

  get finish(): string {
    return rules.meta[this.chapter].finish;
  }

  get goal(): string {
    return rules.meta[this.chapter].goal;
  }

  get index(): number {
    return this.chapter;
  }

  get solved(): boolean {
    return Boolean(rules.derive(this.chapter, this.states[this.chapter]).solved);
  }

  get last(): boolean {
    return this.chapter === SPREADS.length - 1;
  }

  openChapter(index: number, previewOverride = false): boolean {
    if (index < 0 || index >= SPREADS.length || (!previewOverride && !rules.unlocked(this.states, index))) return false;
    if (!this.pose) return false;
    this.dropFlameFrost();
    this.chapter = index;
    if (this.brokenAt >= 0) {
      this.scream.stop(false);
      this.crack.stop(false);
    }
    this.brokenAt = -1;
    this.crackPlayed = false;
    this.cornerAt = -1;
    this.cornerExit = -1;
    this.cornerHovered = false;
    this.cornerRevision = -1;
    this.hintLabel = "";
    this.music.volume = .24;
    if (!this.music.isPlaying()) this.music.play(-1);
    if (this.burst) this.burst.object.enabled = false;
    this.grab = null;
    this.solvedAt = -1;
    this.openedAt = getTime();
    this.rise = 0;
    this.wasSolved = this.solved;
    this.eased.clear();
    this.pops.clear();
    this.pose.enabled = true;
    if (index === 2) this.makeFlameFrost();
    this.paint();
    this.say(this.solved ? this.finish : this.goal);
    print("[Between Two Pages] " + this.title + " · " + this.goal);
    return true;
  }

  resetChapter(): void {
    this.states[this.chapter] = rules.initial(this.chapter);
    if (this.chapter === 2) this.manualTilt = 0;
    this.openChapter(this.chapter);
  }

  private paint(): void {
    if (this.material.length !== NAMES.length || !this.pose) return;
    this.animating = false;
    this.visibleParts.clear();
    this.visibleHandles.clear();
    this.sprite("Paper spread", "base", 450, 300, 0);
    const s = this.states[this.chapter];
    const d = rules.derive(this.chapter, s);
    switch (this.chapter) {
      case 0: this.affinities(s, d); break;
      case 1: this.reflection(s, d); break;
      case 2: this.elements(s, d); break;
      case 3: this.time(s, d); break;
    }
    this.paintCorner();
    this.setHint(this.instruction(s,d),getTime());
    this.parts.forEach((value, key) => { if (!this.visibleParts.has(key)) value.object.enabled = false; });
    this.handles.forEach((value, key) => {
      if (!this.visibleHandles.has(key) && this.grab?.key !== key) {
        value.hovered=false;
        value.object.enabled=false;
      }
    });
  }

  private affinities(s: State, d: Derived): void {
    const nest = s.nest as number, door = s.door as number;
    const nx = 110 + 128 * nest, px = 668 + 63 * nest;
    const age = this.brokenAt < 0 ? 0 : getTime()-this.brokenAt;
    if (age < SCREAM_SECONDS) {
      const windup = this.clamp(age/SCREAM_SECONDS);
      this.sprite("Egg in nest","nest",nx+Math.sin(age*38)*windup*4,453-windup*9,3,
        Math.sin(age*21)*windup*7,1-windup*.16,1+windup*.66);
    } else {
      const [tx,ty,w,h,dx,dy] = originalSprites.Affinities.nest;
      const splitX = Math.floor(w/2), splitY = Math.floor(h*.55);
      this.sprite("Empty nest", "nest", nx, 453, 3, 0, 1, 1,
        [tx,ty+splitY,w,h-splitY,dx,dy+splitY]);
      this.sprite("Left eggshell", "nest", nx-31, 473, 4, -52, 1.15, .76,
        [tx,ty,splitX,splitY,dx,dy]);
      this.sprite("Right eggshell", "nest", nx+36, 473, 4, 58, 1.24, .69,
        [tx+splitX,ty,w-splitX,splitY,dx+splitX,dy]);
    }
    this.sprite("Brass perch", "perch", px, 448, 3);
    const lf = "leftDoor" + this.frame(door), rf = "rightDoor" + this.frame(door);
    this.sprite("Egg cage door", lf, 239, 359, 5);
    this.sprite("Bird cage door", rf, 661, 359, 5);
    this.hit("Slide the nest", "nest", nx, 453, "x", 128, 1, 40, "Egg in nest", s.door as number > .35);
    this.hit("Slide the perch", "nest", px, 448, "x", 63, 1, 24, "Brass perch", s.door as number > .35);
    this.sourceHit("Close the egg cage door", "door", lf, "x", 100, -1, 30, "Egg cage door", !s.unlocked);
    this.sourceHit("Open the bird cage door", "door", rf, "x", 100, -1, 30, "Bird cage door", !s.unlocked);
    if (!s.unlocked) {
      const cy = d.catchVisible ? 481 : 451;
      this.sprite("Brass catch", "catch", 752, cy, 5);
      if (d.catchVisible) this.hit("Pull the brass catch", "catch", 752, cy, "y", 39, 1, 25, "Brass catch", false);
    }
    if (d.perched) {
      const p = this.flight(672,196,228,196,.75);
      this.sprite("Bird over the egg", p.flying ? "fly" : "bird", p.x, p.y, 8);
    } else if (d.birdFree) {
      const p = this.carried("Carry the bird", 672, 196);
      this.sprite("Freed bird", "bird", p.x, p.y, 8);
      this.hit("Carry the bird", "bird", p.x, p.y, "carry", 1, 1, 35, "Freed bird", false);
    } else {
      this.sprite("Caged bird", "bird", 654 + 14 * nest, 423, 2);
    }
  }

  private reflection(s: State, d: Derived): void {
    const apple = s.apple as number, mirror = s.mirror as number;
    const ax = 239 - 148 * apple, bx = 809 - 146 * apple;
    this.sprite("Left apple", "apple", ax, 279, 5);
    this.sprite("Right apple", "apple", bx, 279, 5);
    const mf = "mirror" + this.frame(mirror);
    this.sprite("Hinged mirror", mf, 0, 0, 2);
    this.sourceHit("Turn the mirror panel", "mirror", mf, "x", 76, 1, 35, "Hinged mirror", false);
    this.sprite("Brass stop", "stop", 133, 306, 4, s.stop ? -88 : 0);
    if (d.latchVisible && !s.stop) {
      this.sprite("Reflected latch", "latch", 551, 215, 4);
      this.hit("Touch the reflected stop", "latch", 551, 215, "y", 39, 1, 28, "Reflected latch", true);
    }
    this.hit("Slide the left apple", "apple", ax, 279, "x", 148, -1, 55, "Left apple", false);
    this.hit("Slide the right apple", "apple", bx, 279, "x", 146, -1, 55, "Right apple", false);
    if (s.bird === "gutter") {
      const p = this.carried("Carry the bird into the mirror", 450, 508);
      this.sprite("Bird from the fold", "bird", p.x, p.y, 8);
      this.hit("Carry the bird into the mirror", "bird", p.x, p.y, "carry", 1, 1, 37, "Bird from the fold", false);
    } else if (d.solved) {
      const p = this.flight(551,190,450,508,1.3);
      this.sprite("Returning bird", "bird", p.x, p.y, 8);
      this.sprite("Mirror shard reward", "shard", p.x - 12, p.y + 26, 9);
    } else {
      this.sprite("Bird in the mirror", "bird", 551, 190, 6, 0, -.54, .54);
    }
  }

  private elements(s: State, d: Derived): void {
    // When the real-3D layer is alive it draws the women, fire, frost, ice, heat and meltwater; only hit targets stay flat.
    const three = Boolean(this.ff?.active);
    const collar = s.collar as number, pull = s.icePull as number, aim = s.aim as number;
    const coldY = 521 - 115 * collar, hotY = 251 + 87 * collar;
    // Consequences ease toward the rules so frost and flame retreat continuously, never in jumps.
    const frost = this.ease("frost", s.ice ? 0 : this.num(d.frost));
    const fire = this.ease("fire", s.ice ? 0 : this.num(d.fire));
    const flow = this.ease("flow", s.ice ? 0 : this.num(d.flow));
    const crack = this.ease("crack", this.num(d.crackStage) / 4, 9);
    if (frost > .02 && !three) this.sprite("Rising frost", "frost", 24, 589 - 574 * frost, 1, 0, 1, frost);
    if (fire > .02 && !three) this.sprite("Descending flame", "fire", 574, 15, 2, 0, 1, fire);
    const ix = 404 - 94 * pull, iy = 346 - 12 * pull;
    if (!s.ice) {
      const pop = this.popScale("ice", d.loose ? .16 : .1);
      if (!three) {
        this.sprite("Ice casing", d.loose ? "crackedIce" : "ice", ix, iy, 5, 0, pop, pop);
        this.cracks(ix, iy, crack, pop);
      } else this.hiddenSprite("Ice casing", d.loose ? "crackedIce" : "ice", ix, iy, 5);
      this.hit("Pull the ice casing", "ice", ix, iy, "x", 94, -1, 36, "Ice casing", !d.loose);
    } else if (!three) this.iceRelease(ix, iy);
    if (flow > .02 && !three) this.heatStream(flow, this.num(d.rise));
    if (!s.ice && !three) this.meltwater(this.ease("water", this.num(d.water)), this.num(d.melt), this.ease("refreeze", this.num(d.refreeze)));
    this.tiltLevel(this.num(s.tilt), Boolean(s.ice));
    const latch = this.popScale("collar", .16);
    this.sprite("Frost collar", "coldCollar", 389, coldY, 5, 0, latch, latch);
    this.sprite("Flame collar", "hotCollar", 506, hotY, 5, 0, latch, latch);
    this.hit("Raise the frost collar", "collar", 389, coldY, "y", 115, -1, 30, "Frost collar", false);
    this.hit("Lower the flame collar", "collar", 506, hotY, "y", 87, 1, 30, "Flame collar", false);
    if (d.exposed) {
      const click = this.popScale("valve", .12);
      this.sprite("Heat valve", "valve", 541, 409, 6, (s.valve as number) * 200, click, click);
      this.hit("Turn the heat valve", "valve", 541, 409, "turn", 200, 1, 38, "Heat valve", false);
    }
    if (d.placed) {
      const out = -13.8 + aim * 146;
      const tilt = (out + Math.atan2(-88,262) * 180 / Math.PI) / 2 + 90;
      const seat = this.popScale("shard", .2);
      this.sprite("Aimed mirror shard", "shard", 450, 158, 8, tilt + 24, seat, seat);
      this.hit("Aim the mirror shard", "aim", 450, 158, "turn", 146, 1, 34, "Aimed mirror shard", false);
      const beam = this.ease("beam", this.num(d.beam));
      if (!s.ice) {
        this.sprite("Light entering the shard", "beam", 450, 158, 4, -18.6, 1.06, .85);
        this.sprite("Light reflected into frost", "beam", 450, 158, 4, out, 1.05 - .31 * beam, 0.6 + beam * 0.8);
      } else this.ember(450, 158);
    } else {
      const p = this.carried("Carry the shard to the baluster", 450, 540);
      this.sprite("Mirror shard in the fold", "shard", p.x, p.y, 8);
      this.hit("Carry the shard to the baluster", "shard", p.x, p.y, "carry", 1, 1, 35, "Mirror shard in the fold", false);
    }
  }

  /**
   * Registers a sprite's pose for its pop-up handle without drawing it (the 3D layer draws that piece).
   * The part is left out of visibleParts, so paint() switches it off before the frame renders.
   */
  private hiddenSprite(key: string, sprite: string, x: number, y: number, order: number): void {
    this.sprite(key, sprite, x, y, order);
    this.visibleParts.delete(key);
  }

  private makeFlameFrost(): void {
    if (!this.enableFlameFrost3D) return;
    try {
      const atlas = this.texture[2];
      if (!this.pose || !this.artMaterial || !atlas) return;
      const ff = new FlameFrost3D(this.pose, this.artMaterial, atlas, this.crop);
      if (ff.active) {
        this.ff = ff;
        this.ffTime = getTime();
      } else ff.destroy();
    } catch (error) {
      this.ff = null;
      print("[Between Two Pages] Flame & Frost 3D unavailable: " + error);
    }
  }

  private dropFlameFrost(): void {
    const ff = this.ff;
    this.ff = null;
    try { ff?.destroy(); } catch (error) { print("[Between Two Pages] Flame & Frost 3D destroy failed: " + error); }
  }

  private driveFlameFrost(): void {
    const ff = this.ff;
    if (!ff) return;
    const now = getTime();
    const dt = this.ffTime < 0 ? 0 : now - this.ffTime;
    this.ffTime = now;
    if (this.chapter !== 2) {
      this.dropFlameFrost();
      return;
    }
    try {
      ff.update(this.states[2], rules.derive(2, this.states[2]), dt);
    } catch (error) {
      print("[Between Two Pages] Flame & Frost 3D update failed: " + error);
    }
  }

  /** Glowing fractures grow along the casing lines; each stage is one more line. */
  private cracks(x: number, y: number, progress: number, scale: number): void {
    CRACKS.forEach((line, index) => {
      let left = this.clamp(progress * line.gain - line.offset);
      const lengths = line.points.slice(1).map((p, i) =>
        Math.hypot(p[0] - line.points[i][0], p[1] - line.points[i][1]));
      left *= lengths.reduce((sum, length) => sum + length, 0);
      lengths.forEach((length, i) => {
        const shown = Math.min(length, left);
        left -= shown;
        if (shown < 1) return;
        const [ax, ay] = line.points[i], [bx, by] = line.points[i + 1];
        this.sprite("Ice fracture " + index + "." + i, "beam", x + ax * scale, y + ay * scale, 6,
          Math.atan2(by - ay, bx - ax) * 180 / Math.PI, shown * scale / BEAM_LENGTH, line.width);
      });
    });
  }

  /** One stream of heat runs from the flame valve through the baluster into the ice; it climbs faster uphill. */
  private heatStream(flow: number, rise: number): void {
    const thickness = .3 + .9 * flow;
    for (let i = 0; i < HEAT_PATH.length - 1; i++) {
      const a = HEAT_PATH[i], b = HEAT_PATH[i + 1];
      this.sprite("Heat channel " + i, "beam", a.x, a.y, 3,
        Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, (Math.hypot(b.x - a.x, b.y - a.y) + 3) / BEAM_LENGTH, thickness);
    }
    // Pulses travel with the flow, faster as more heat is sent across the spine.
    const travel = getTime() * (.15 + .35 * flow + .7 * rise);
    for (let k = 0; k < 3; k++) {
      const p = this.along(HEAT_PATH, (travel + k / 3) % 1);
      this.sprite("Heat pulse " + k, "beam", p.x - 9 * Math.cos(p.angle), p.y - 9 * Math.sin(p.angle), 4,
        p.angle * 180 / Math.PI, 18 / BEAM_LENGTH, .7 + 1.1 * flow);
    }
    this.animating = true;
  }

  /** Meltwater drips back down the baluster to the flame; a strong heat stream freezes it into icicles. */
  private meltwater(water: number, melt: number, refreeze: number): void {
    if (melt <= .02) return;
    const reach = 1 - .75 * refreeze;
    for (let i = 0; i < WATER_PATH.length - 1; i++) {
      const a = WATER_PATH[i], b = WATER_PATH[i + 1];
      const end = (i + 1) / (WATER_PATH.length - 1);
      if (end - 1 / (WATER_PATH.length - 1) >= reach) break;
      this.sprite("Meltwater channel " + i, "beam", a.x, a.y, 3,
        Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, (Math.hypot(b.x - a.x, b.y - a.y) + 2) / BEAM_LENGTH, .15 + .35 * water);
    }
    const travel = getTime() * (.2 + .5 * water);
    for (let k = 0; k < 4; k++) {
      const p = this.along(WATER_PATH, reach * ((travel + k / 4) % 1));
      const size = .05 + .04 * melt;
      this.sprite("Meltwater drop " + k, "ice", p.x, p.y, 6, 0, size, size * 1.25);
    }
    if (refreeze > .05) {
      const stall = this.along(WATER_PATH, reach);
      for (let k = 0; k < 3; k++) {
        this.sprite("Icicle " + k, "ice", stall.x - 9 + 9 * k, stall.y + 4, 6, 0, .05, (.12 + .06 * (k % 2)) * refreeze);
      }
    }
    this.animating = true;
  }

  /** A spirit level on the spine shows the book's tilt; dragging it is the fallback when the book cannot be turned. */
  private tiltLevel(tilt: number, freed: boolean): void {
    const angle = 18 * tilt, theta = angle * Math.PI / 180, half = 30;
    const {x, y} = TILT_LEVEL;
    this.sprite("Spine level", "beam", x - half * Math.cos(theta), y - half * Math.sin(theta), 7, angle, 2 * half / BEAM_LENGTH, .9);
    const bubble = -18 * tilt;
    this.sprite("Spine level bubble", "ice", x + bubble * Math.cos(theta) - 4, y + bubble * Math.sin(theta) - 3, 8, 0, .07, .07);
    if (!freed) this.hit("Tip the book", "tilt", x, y, "x", 150, 1, 26, "Spine level", false);
  }

  /** Reads the 3D book's tilt from the world and adds the spine-level fallback; dispatches only on real change. */
  private syncTilt(): void {
    if (this.chapter !== 2 || this.solved || !this.pose) return;
    this.bookTilt = this.measureTilt();
    const target = Math.max(-1, Math.min(1, this.bookTilt + this.manualTilt));
    if (Math.abs(target - this.num(this.states[2].tilt)) < TILT_EPSILON) return;
    this.apply({id:"tilt", value:target});
  }

  /** Positive when the ice (left) page is above the flame (right) page, from the page-across axis vs world up. */
  private measureTilt(): number {
    try {
      const a = mapQuad(this.crop, 0, .5), b = mapQuad(this.crop, 1, .5);
      const across = this.pose.getTransform().getWorldTransform().multiplyDirection(new vec3(b.x - a.x, b.y - a.y, 0));
      if (across.length < 1e-4) return 0;
      const climb = -across.normalize().dot(vec3.up());
      return Math.max(-1, Math.min(1, climb / Math.sin(TILT_FULL_DEGREES * Math.PI / 180)));
    } catch (error) {
      return 0;
    }
  }

  /** The freed casing breaks away from the hand and dissolves. */
  private iceRelease(x: number, y: number): void {
    const t = this.solvedAt < 0 ? 1 : this.clamp((getTime() - this.solvedAt) / .9);
    if (t >= 1) return;
    const out = 1 - (1 - t) * (1 - t);
    const size = 1 - t * t;
    this.sprite("Released ice", "crackedIce", x - 70 * out, y + 50 * t * t, 5, -38 * out, size, size);
    for (let k = 0; k < 6; k++) {
      const angle = k * 60 + 25;
      this.sprite("Ice spark " + k, "beam", x, y, 7, angle, (12 + 70 * out) / BEAM_LENGTH * size, .5 * size);
    }
    this.animating = true;
  }

  /** The keepsake: an ember kindles inside the shard once the ice lets go. */
  private ember(x: number, y: number): void {
    const t = this.solvedAt < 0 ? 1 : this.clamp((getTime() - this.solvedAt - .45) / 1.3);
    if (t <= 0) {
      this.animating = true;
      return;
    }
    const grow = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
    const k = .15 * grow;
    this.sprite("Ember in the shard", "fire", x + 4 - 151 * k, y - 3 - 105 * k, 9, 0, k, k);
    const glint = (10 + 16 * grow) / BEAM_LENGTH;
    const spin = 45 * t;
    for (let i = 0; i < 4; i++) {
      this.sprite("Ember glint " + i, "beam", x + 4, y - 3, 10, spin + 90 * i, glint, .45 * grow);
    }
    if (t < 1) this.animating = true;
  }

  private along(points: Point[], fraction: number): Point & { angle: number } {
    const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
    let left = fraction * lengths.reduce((sum, length) => sum + length, 0);
    for (let i = 0; i < lengths.length; i++) {
      if (left <= lengths[i] || i === lengths.length - 1) {
        const a = points[i], b = points[i + 1], f = lengths[i] > 0 ? Math.min(1, left / lengths[i]) : 0;
        return {x:a.x + (b.x - a.x) * f, y:a.y + (b.y - a.y) * f, angle:Math.atan2(b.y - a.y, b.x - a.x)};
      }
      left -= lengths[i];
    }
    return {x:points[0].x, y:points[0].y, angle:0};
  }

  private time(s: State, d: Derived): void {
    const time = s.time as number;
    const y = 230 - 100 * Math.sin(Math.PI * time);
    const sun = 98 + 287 * time, moon = 803 - 287 * time;
    const day = d.dayOpen ? 1 : this.clamp((.45 - time) / .25) * (s.wedge === "placed" ? .92 : .14);
    const night = d.nightOpen ? 1 : .9 * this.clamp((time - .47) / .33);
    this.sprite("Day gate", "dayGate" + this.frame(day), 249, 486, 2);
    this.sprite("Night gate", "nightGate" + this.frame(night), 658, 486, 2);
    this.sprite("Sun", "sun", sun, y, 4);
    this.sprite("Moon", "moon", moon, y, 4);
    this.hit("Drag the sun", "time", sun, y, "x", 287, 1, 42, "Sun", false);
    this.hit("Drag the moon", "time", moon, y, "x", 287, -1, 42, "Moon", false);
    if (d.wedgeVisible || s.wedge === "held") {
      const ox = s.wedge === "held" ? 839 : 649, oy = s.wedge === "held" ? 514 : 481;
      const p = this.carried("Carry the brass wedge", ox, oy);
      this.sprite("Brass wedge", "wedge", p.x, p.y, 5);
      if (d.nightOpen) this.sprite("Wedge seat", "wedgeSeat", 755, 502, 4);
      this.hit("Carry the brass wedge", "wedge", p.x, p.y, "carry", 1, 1, 36, "Brass wedge", false);
    }
    if (s.wedge === "placed") this.sprite("Seated brass wedge", "wedge", 755, 502, 4);
    this.sprite("Daylight lamp", s.lamp ? "lampOn" : "lamp", 395, 300, 3);
    if (!s.lamp && d.gatesOpen) {
      const p = this.carried("Carry the ember to the lamp", 450, 540);
      this.sprite("Ember in the shard", "ember", p.x, p.y, 8);
      this.hit("Carry the ember to the lamp", "ember", p.x, p.y, "carry", 1, 1, 34, "Ember in the shard", false);
    }
    if (d.solved && this.solvedAt >= 0) {
      const elapsed = getTime() - this.solvedAt;
      if (elapsed < 2.35) {
        const t = elapsed / 2.35;
        const p = this.flight(395,280,470,40,2.35);
        this.sprite("Bird leaving the book", "fly", p.x, p.y, 9 + 12 * t, -12, .65 + 1.65 * t, .65 + 1.65 * t);
      }
    }
  }

  private sprite(key: string, sprite: string, x: number, y: number, order: number,
                 angle = 0, sx = 1, sy = 1, slice?: SpriteRect): void {
    const rect = slice ?? originalSprites[NAMES[this.chapter]][sprite];
    if (!rect) return;
    this.visibleParts.add(key);
    const held=this.grab?.guide.axis==="carry" && (
      (sprite==="bird"&&this.grab.guide.id==="bird")||(sprite==="shard"&&this.grab.guide.id==="shard")||
      (sprite==="wedge"&&this.grab.guide.id==="wedge")||(sprite==="ember"&&this.grab.guide.id==="ember"));
    const art={rect,sprite,x,y,order,angle,sx,sy,held};
    let part = this.parts.get(key);
    if (!part) {
      const object = global.scene.createSceneObject(key);
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      const visual=object.createComponent("Component.RenderMeshVisual");
      const builder=this.makeQuad();
      visual.mesh=builder.getMesh();
      part = {object,visual,builder,stamp:"",art};
      this.parts.set(key, part);
    }
    part.art=art;
    const stamp=[this.cropRevision,this.rise,this.chapter,sprite,x,y,order,angle,sx,sy,held].join(":");
    if (part.stamp!==stamp) {
      this.warp(part.builder,rect,x,y,order,angle,sx,sy,sprite,held);
      part.visual.mainMaterial = this.material[this.chapter];
      part.visual.setRenderOrder(order);
      part.stamp=stamp;
    }
    part.object.enabled = true;
  }

  private makeQuad():MeshBuilder {
    const builder=new MeshBuilder([{name:"position",components:3},{name:"texture0",components:2}]);
    builder.topology=MeshTopology.Triangles;
    builder.indexType=MeshIndexType.UInt16;
    builder.appendVerticesInterleaved(new Array(16*5).fill(0));
    const triangles:number[]=[];
    for(let j=0;j<3;j++){
      for(let i=0;i<3;i++){
        const a=j*4+i;
        triangles.push(a,a+4,a+5,a,a+5,a+1,a,a+5,a+4,a,a+1,a+5);
      }
    }
    builder.appendIndices(triangles);
    builder.updateMesh();
    return builder;
  }

  private warp(builder:MeshBuilder, rect:SpriteRect,x:number,y:number,order:number,
               angle:number,sx:number,sy:number,sprite:string,held:boolean):void {
    const [tx,ty,w,h,dx,dy]=rect;
    const theta=angle*Math.PI/180, cos=Math.cos(theta), sin=Math.sin(theta);
    for(let j=0;j<4;j++){
      for(let i=0;i<4;i++){
        const u=i/3,v=j/3;
        const bx=(dx+u*w)*sx,by=(dy+v*h)*sy;
        const p=mapQuad(this.crop,(x+cos*bx-sin*by)/900,(y+sin*bx+cos*by)/600);
        builder.setVertexInterleaved(j*4+i,[
          p.x,p.y,this.paperDepth(sprite,order,u,v,held),
          (tx+.5+u*(w-1))/ATLAS, 1-(ty+.5+v*(h-1))/ATLAS,
        ]);
      }
    }
    builder.updateMesh();
  }

  private paperDepth(sprite:string,order:number,u:number,v:number,held:boolean):number {
    if(sprite==="base")return 0;
    const floor=order*.018;
    const upright=/Door|Gate|mirror|lamp/.test(sprite);
    const low=sprite==="beam"||sprite==="fire"||sprite==="frost"||sprite==="wedgeSeat";
    const flight=sprite==="fly";
    const lift=upright ? .64 : flight ? 6.8 : low ? .18 :
      sprite==="bird" ? 4.5 : sprite==="sun"||sprite==="moon" ? 4.9 : 2.8+order*.22;
    const fold=upright ? 6.5*(1-v) :
      low ? 0 : .66*Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
    return floor+this.rise*(lift+fold+(held?3.9:0))*Math.sqrt(this.hitScale);
  }

  private partDepth(art:ArtPose,x:number,y:number):number {
    const [,,width,height,dx,dy]=art.rect;
    const a=art.angle*Math.PI/180, cos=Math.cos(a), sin=Math.sin(a);
    const px=x-art.x,py=y-art.y;
    const u=((cos*px+sin*py)/art.sx-dx)/width;
    const v=((-sin*px+cos*py)/Math.max(.001,art.sy)-dy)/height;
    return this.paperDepth(art.sprite,art.order,this.clamp(u),this.clamp(v),art.held);
  }

  private sourceHit(key: string, id: string, sprite: string, axis: Guide["axis"],
                    span: number, sign: number, r: number, partKey:string, blocked:boolean): void {
    const point = originalHandlePoints[this.chapter][sprite];
    if (point) this.hit(key,id,point[0],point[1],axis,span,sign,r,partKey,blocked);
  }

  private hit(key: string, id: string, x: number, y: number, axis: Guide["axis"],
              span: number, sign: number, r: number, partKey:string, blocked:boolean): void {
    if (this.solved || this.brokenAt >= 0) return;
    const part=this.parts.get(partKey);
    if(!part)return;
    const height=this.partDepth(part.art,x,y);
    const guide = {id, axis, span, sign, centre:{x,y},planeZ:height};
    const point=mapQuad(this.crop,x/900,y/600);
    const radius=Math.min(1.42,Math.max(.79,r*UNIT*this.hitScale*.97));
    const carried=this.grab?.key===key&&axis==="carry";
    let handle = this.handles.get(key);
    if (!handle) {
      const object = global.scene.createSceneObject(key);
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      object.getTransform().setLocalPosition(new vec3(point.x,point.y,height));
      const collider = object.createComponent("Physics.ColliderComponent");
      const shape = Shape.createBoxShape();
      shape.size = new vec3(2*r*UNIT*this.hitScale, 2*r*UNIT*this.hitScale, 2.55);
      collider.shape = shape;
      collider.intangible = false;
      const ik = object.createComponent(Interactable.getTypeName());
      ik.keepHoverOnTrigger = true;
      ik.allowMultipleInteractors = false;
      const cue=new PopupCue(object,this.cueMeshes.ring,this.cueMeshes.foot,this.cueMeshes.support,this.idleCue,this.paperCue);
      ik.onHoverEnter.add(event=>this.hover(key,event,true));
      ik.onHoverExit.add(event=>this.hover(key,event,false));
      ik.onTriggerStart.add((event) => this.startGrab(key,event));
      ik.onTriggerUpdate.add((event) => this.moveGrab(key,event));
      ik.onTriggerEnd.add((event) => this.release(key,event,false));
      ik.onTriggerEndOutside.add((event) => this.release(key,event,false));
      ik.onTriggerCanceled.add((event) => this.release(key,event,true));
      handle = {object,shape,guide,cue,cropRevision:this.cropRevision,hovered:false,blocked,radius,carried:false};
      this.handles.set(key,handle);
    }
    handle.guide = guide;
    handle.radius=radius;
    handle.carried=carried;
    handle.blocked=blocked;
    if(handle.cropRevision!==this.cropRevision){
      handle.shape.size=new vec3(2*r*UNIT*this.hitScale,2*r*UNIT*this.hitScale,2.55);
      handle.cropRevision=this.cropRevision;
    }
    handle.object.getTransform().setLocalPosition(new vec3(point.x,point.y,height));
    handle.object.enabled = true;
    this.updateCue(key,handle);
    this.visibleHandles.add(key);
  }

  private hover(key:string,event:InteractorEvent,hovered:boolean):void {
    if(event.propagationPhase!=="Target")return;
    const handle=this.handles.get(key);
    if(!handle)return;
    handle.hovered=hovered;
    this.updateCue(key,handle);
  }

  private updateCue(key:string,handle:Handle):void {
    const active=this.grab?.key===key;
    const material=active&&!handle.blocked ? this.activeCue : handle.hovered ?
      this.focusedCue : handle.blocked ? this.blockedCue : this.idleCue;
    const size=handle.radius*(active?1.13:handle.hovered?1.17:1);
    handle.cue.update(size,handle.guide.planeZ,material,handle.carried);
  }

  private point(event: InteractorEvent, height: number): Point | null {
    const inv = this.pose.getTransform().getInvertedWorldTransform();
    const rayOrigin = event.interactor.startPoint;
    const rayDirection = event.interactor.direction;
    let local: vec3 | null = null;
    if (rayOrigin && rayDirection) {
      const from = inv.multiplyPoint(rayOrigin);
      const ray = inv.multiplyDirection(rayDirection);
      if (Math.abs(ray.z) > .0001) {
        const distance=(height - from.z) / ray.z;
        if(distance>=0)local=from.add(ray.uniformScale(distance));
      }
    }
    if (!local && event.interactor.targetHitPosition) local = inv.multiplyPoint(event.interactor.targetHitPosition);
    if(!local)return null;
    const p=unmapQuad(this.crop,local);
    return {x:p.x*900,y:p.y*600};
  }

  private startGrab(key: string, event: InteractorEvent): void {
    if (this.grab || this.solved || this.brokenAt >= 0 || event.propagationPhase !== "Target") return;
    const guide = this.handles.get(key)?.guide;
    if (!guide) return;
    const point = this.point(event,guide.planeZ) || guide.centre;
    const state = this.states[this.chapter];
    const start = guide.id === "ice" ? state.icePull : state[guide.id];
    this.grab = {
      key, guide, initial:point, last:point, start:typeof start === "number" ? start : 0, angle:0, pace:[],
      heading:this.heading(guide.centre, point),
    };
    if (guide.id === "nest") this.nestTooFast(this.grab, Number(state.nest), getTime());
    if (guide.id === "wedge") this.apply({id:"wedge"});
    else this.paint();
  }

  private moveGrab(key: string, event: InteractorEvent): void {
    const grab = this.grab;
    if (!grab || grab.key !== key || event.propagationPhase !== "Target") return;
    const point = this.point(event,grab.guide.planeZ);
    if (!point) return;
    const {id,axis,span,sign,centre} = grab.guide;
    if (axis === "carry") {
      grab.last = point;
      this.paint();
      return;
    }
    let distance = axis === "y" ? point.y - grab.initial.y : point.x - grab.initial.x;
    if (axis === "turn") {
      // Near the pivot a millimetre of hand jitter is a large angle, so the dial ignores it.
      const current = this.heading(centre, point);
      if (current === null) {
        grab.heading = null;
        return;
      }
      if (grab.heading !== null) {
        const difference = current-grab.heading;
        grab.angle += Math.atan2(Math.sin(difference),Math.cos(difference))*180/Math.PI;
      }
      grab.heading = current;
      distance = grab.angle;
    }
    grab.last = point;
    if (id === "tilt") {
      // The spine level offsets the measured book tilt; syncTilt dispatches the sum.
      this.manualTilt = Math.max(-2, Math.min(2, grab.start + sign*distance/span - this.bookTilt));
      this.syncTilt();
      return;
    }
    this.apply({id,value:grab.start + sign*distance/span});
  }

  private heading(centre: Point, point: Point): number | null {
    const dx = point.x-centre.x, dy = point.y-centre.y;
    return Math.hypot(dx,dy) < TURN_DEAD_ZONE ? null : Math.atan2(dy,dx);
  }

  private release(key: string, event: InteractorEvent, canceled: boolean): void {
    const grab = this.grab;
    if (!grab || grab.key !== key || event.propagationPhase !== "Target") return;
    this.grab = null;
    if (grab.guide.axis === "carry" && !canceled) {
      const point = this.point(event,grab.guide.planeZ) || grab.last;
      this.apply({id:grab.guide.id,placed:this.inSeat(grab.guide.id,point),dropped:true});
    } else this.paint();
  }

  private apply(action: Action, now = getTime()): void {
    if (this.brokenAt >= 0) return;
    const previous = this.states[this.chapter];
    const result = rules.reduce(this.chapter,previous,action);
    this.states[this.chapter] = result.state;
    if (this.chapter === 0 && action.id === "nest" && this.grab &&
        this.nestTooFast(this.grab, Number(result.state.nest), now)) {
      this.brokenAt = now;
      this.grab = null;
      this.scream.play(1);
      this.paint();
      return;
    }
    const solved = this.solved;
    this.feedback(previous,result.state,result.message);
    if (solved && !this.wasSolved) {
      this.solvedAt = getTime();
      this.cues.play("solve");
      this.say(rules.meta[this.chapter].finish);
      print("[Between Two Pages] " + rules.meta[this.chapter].finish);
    } else if (result.message) this.say(result.message);
    this.wasSolved = solved;
    this.paint();
  }

  /** Records the rules' latest message and passes it to listeners (the on-page text stays Jo's hint). */
  private say(message: string): void {
    if (!message || message === this.lastMessage) return;
    this.lastMessage = message;
    this.messageListeners.forEach(listener => {
      try { listener(message); } catch (error) { print("[Between Two Pages] Message listener failed: " + error); }
    });
  }

  /** Small physical acknowledgements: pops and optional sounds at each latched moment. */
  private feedback(previous: State, next: State, message: string): void {
    const changed = Object.keys(next).some(key => next[key] !== previous[key]);
    if (!changed && message) this.cues.play("blocked", .6);
    if (!changed) return;
    const before = rules.derive(this.chapter,previous), after = rules.derive(this.chapter,next);
    const turned = (key: string) => !previous[key] && Boolean(next[key]);
    switch (this.chapter) {
      case 0:
        if (turned("unlocked")) this.cues.play("latch");
        break;
      case 1:
        if (turned("stop")) this.cues.play("latch");
        break;
      case 2: {
        if (!before.exposed && after.exposed) {
          this.pop("collar");
          this.pop("valve");
          this.cues.play("latch");
        }
        const detent = (state: State) => Math.floor(this.num(state.valve) * 10);
        if (after.exposed && detent(previous) !== detent(next)) {
          this.pop("valve");
          this.cues.play("click");
        }
        if (this.num(after.crackStage) > this.num(before.crackStage)) {
          this.pop("ice");
          this.cues.play("crack");
        }
        if (!before.placed && after.placed) {
          this.pop("shard");
          this.cues.play("seat");
        }
        if (!before.calm && after.calm) {
          this.pop("valve");
          this.cues.play("latch");
        }
        if (turned("ice")) this.cues.play("release");
        break;
      }
      case 3:
        if (next.wedge === "placed" && previous.wedge !== "placed") this.cues.play("seat");
        if (turned("lamp")) this.cues.play("release");
        break;
    }
  }

  private pop(key: string): void {
    this.pops.set(key,getTime());
    this.animating = true;
  }

  /** 1 at rest; a quick overshoot after pop(key). */
  private popScale(key: string, amount: number): number {
    const start = this.pops.get(key);
    if (start === undefined) return 1;
    const p = (getTime()-start)/POP_SECONDS;
    if (p >= 1 || p < 0) {
      this.pops.delete(key);
      return 1;
    }
    this.animating = true;
    return 1 + amount*Math.sin(Math.PI*p)*(1-p*.5);
  }

  private ease(key: string, target: number, rate = 6): number {
    const now = getTime(), eased = this.eased.get(key);
    if (!eased) {
      this.eased.set(key,{value:target,time:now});
      return target;
    }
    const dt = Math.min(.1,Math.max(0,now-eased.time));
    eased.value += (target-eased.value)*(1-Math.exp(-rate*dt));
    eased.time = now;
    if (Math.abs(target-eased.value) < .003) eased.value = target;
    else this.animating = true;
    return eased.value;
  }

  private num(value: unknown): number {
    return typeof value === "number" && isFinite(value) ? value : 0;
  }

  private nestTooFast(grab: Grab, nest: number, now: number): boolean {
    const point = mapQuad(this.crop,(110+128*nest)/900,453/600);
    const pace = grab.pace;
    const previous = pace[pace.length-1];
    if (previous && now <= previous.at) return false;
    while (pace.length > 1 && pace[0].at < now-.20) pace.shift();
    pace.push({at:now,x:point.x,y:point.y});
    const first = pace[0];
    const distance = Math.hypot(point.x-first.x,point.y-first.y);
    return distance >= 1 && distance >= 17*Math.max(.04,now-first.at);
  }

  private paperTriangles(object: SceneObject, material: Material, order: number, count: number): MeshBuilder {
    const builder = new MeshBuilder([{name:"position",components:3}]);
    builder.topology = MeshTopology.Triangles;
    builder.indexType = MeshIndexType.UInt16;
    builder.appendVerticesInterleaved(new Array(count*9).fill(0));
    const indices: number[] = [];
    for (let i=0; i<count*3; i+=3) indices.push(i,i+1,i+2,i,i+2,i+1);
    builder.appendIndices(indices);
    builder.updateMesh();
    const visual = object.createComponent("Component.RenderMeshVisual");
    visual.mainMaterial = material;
    visual.mesh = builder.getMesh();
    visual.setRenderOrder(order);
    return builder;
  }

  private instruction(state: State, derived: Derived): Hint | null {
    if (this.solved || this.brokenAt >= 0) return null;
    const at = (text: string, x: number, y: number): Hint => ({
      text, u:Math.max(.18,Math.min(.82,x/900)), v:Math.max(.12,(y-94)/600), target:{x,y}
    });
    switch(this.chapter) {
      case 0:
        if (derived.birdFree) return at("Bring the bird to the egg",672,196);
        if (state.unlocked) return at("Slide the cage door",661,359);
        if (derived.catchVisible) return at("Pull the brass catch",752,481);
        if (getTime()-this.openedAt < 2.65) return {text:"Free the bird",u:.5,v:-.065};
        return at("Slide the egg gently",110+128*Number(state.nest),453);
      case 1:
        if (state.stop || Number(state.apple)<.32)
          return at("Switch the apples",239-148*Number(state.apple),279);
        if (derived.latchVisible) return at("Carry the bird into the mirror",450,508);
        return at("Open the mirror",551,215);
      case 2:
        // engine.js: heat must climb (tilt) and meltwater must calm the flame before the casing lets go.
        if (derived.loose && !derived.calm) return at("Let the meltwater reach the fire",598,150);
        if (derived.loose) return at("Pull the ice free",404-94*Number(state.icePull),346);
        if (!derived.exposed) return at("Raise the frost collar",389,521);
        if (Number(state.valve)<.95) return at("Turn the heat valve",541,409);
        if (Number(derived.rise)<.5) return at("Tip the book: ice above the flame",TILT_LEVEL.x,TILT_LEVEL.y);
        if (!derived.placed) return at("Set the shard on the railing",450,540);
        return at("Aim light at the ice",450,158);
      default:
        if (derived.gatesOpen) return at("Light the lamp with the ember",450,540);
        if (state.wedge==="placed") return at("Slide the sun left",98+287*Number(state.time),230);
        if (derived.wedgeVisible || state.wedge==="held") return at("Wedge the night gate",649,481);
        return at("Slide the moon left",803-287*Number(state.time),230);
    }
  }

  private setHint(next: Hint | null, now: number): void {
    this.hintTarget = next;
    if (!next) {
      if (this.hint) this.hint.object.enabled=false;
      this.hintLabel="";
      return;
    }
    if (!this.hint) {
      const object=global.scene.createSceneObject("Animated puzzle instruction");
      object.setParent(this.pose);
      object.layer=this.pose.layer;
      const plate=this.cueMaterial(new vec4(.19,.10,.045,.85));
      const visual=this.paperTriangles(object,plate,29,2);
      [[-1,-1,0],[1,-1,0],[1,1,0],[-1,-1,0],[1,1,0],[-1,1,0]].forEach((v,i)=>visual.setVertexInterleaved(i,v));
      visual.updateMesh();
      const labelObject=global.scene.createSceneObject("Instruction lettering");
      labelObject.setParent(object);
      labelObject.layer=object.layer;
      const label=labelObject.createComponent("Component.Text");
      label.font=requireAsset("./HandelsonThree.otf") as Font;
      label.horizontalAlignment=HorizontalAlignment.Center;
      label.verticalAlignment=VerticalAlignment.Center;
      label.setRenderOrder(31);
      const lineMaterial=this.cueMaterial(new vec4(1,.79,.24,.68));
      const line=this.paperTriangles(object,lineMaterial,30,2);
      this.hint={object,label,plate,line,lineMaterial};
    }
    this.hint.object.enabled=true;
    if (this.hintLabel!==next.text) {
      this.hintLabel=next.text;
      this.hint.label.text=next.text;
      this.hintAt=now;
    }
  }

  private updateHint(now: number): void {
    const hint=this.hint;
    if (!hint?.object.enabled || !this.hintTarget) return;
    if (this.hintLabel==="Free the bird" && now-this.openedAt>=2.65) {
      const state=this.states[this.chapter];
      this.setHint(this.instruction(state,rules.derive(this.chapter,state)),now);
    }
    const {u,v,target}=this.hintTarget;
    const position=mapQuad(this.crop,u,v);
    const progress=this.clamp((now-this.hintAt)/.42);
    const opacity=progress*progress*(3-2*progress);
    const intro=!target;
    const fade=intro ? this.clamp((2.65-(now-this.openedAt))/.35) : 1;
    const alpha=opacity*fade*(this.grab ? .27 : 1);
    const width=Math.max(2.4,.225*this.hintLabel.length)*this.hitScale*.58;
    const height=(intro?.64:.52)*this.hitScale;
    const rise=(1-opacity)*-.6 + Math.sin(now*2.7)*.12;
    const transform=hint.object.getTransform();
    transform.setLocalPosition(new vec3(position.x,position.y+rise,(intro ? 1.3 : 7.7)*Math.sqrt(this.hitScale)));
    transform.setLocalScale(new vec3(width,height,1));
    const labelTransform=hint.label.getTransform();
    labelTransform.setLocalScale(new vec3(1/width,1/height,1));
    labelTransform.setLocalPosition(new vec3(0,0,.045));
    hint.label.size=(intro?48:38)*this.hitScale;
    hint.label.textFill.color=new vec4(1,.94,.66,alpha);
    hint.plate.mainPass.baseColor=new vec4(.15,.077,.034,alpha*.85);
    hint.lineMaterial.mainPass.baseColor=new vec4(1,.76,.19,target ? alpha*.76 : 0);
    if (target) {
      const anchor=mapQuad(this.crop,target.x/900,target.y/600);
      const x=(anchor.x-position.x)/width;
      const y=(anchor.y-position.y-rise)/height+.62;
      const tipZ=-3.2*Math.sqrt(this.hitScale);
      [[-.014,-.89,.02],[.014,-.89,.02],[x+.014,y,tipZ],
        [-.014,-.89,.02],[x+.014,y,tipZ],[x-.014,y,tipZ]].forEach((value,i)=>hint.line.setVertexInterleaved(i,value));
      hint.line.updateMesh();
    }
  }

  private paintCorner(): void {
    const failed = this.brokenAt >= 0;
    const available = failed ? getTime()-this.brokenAt >= SCREAM_SECONDS+RESTART_DELAY : this.solved;
    if (!available) {
      if (this.corner) this.corner.object.enabled = false;
      return;
    }
    if (!this.corner) {
      const object = global.scene.createSceneObject("Glowing outer page edge");
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      const collider = object.createComponent("Physics.ColliderComponent");
      const shape = Shape.createBoxShape();
      collider.shape = shape;
      const inkMaterial = this.cueMaterial(new vec4(1,.95,.73,1));
      const haloMaterial = this.cueMaterial(new vec4(1,.67,.20,.25));
      const halo = this.paperTriangles(object,haloMaterial,24,8);
      const fold = this.paperTriangles(object,this.foldMaterial,25,2);
      const ink = this.paperTriangles(object,inkMaterial,26,2);
      const labelObject = global.scene.createSceneObject("Page corner lettering");
      labelObject.setParent(object);
      labelObject.layer = object.layer;
      const label = labelObject.createComponent("Component.Text");
      label.font = requireAsset("./HandelsonThree.otf") as Font;
      label.horizontalAlignment = HorizontalAlignment.Center;
      label.verticalAlignment = VerticalAlignment.Center;
      label.setRenderOrder(27);
      const interactable = object.createComponent(Interactable.getTypeName());
      interactable.onHoverEnter.add(event => {
        if (event.propagationPhase === "Target") this.cornerHovered = true;
      });
      interactable.onHoverExit.add(event => {
        if (event.propagationPhase === "Target") this.cornerHovered = false;
      });
      interactable.onTriggerEnd.add(event => {
        if (event.propagationPhase === "Target") this.activateCorner();
      });
      this.corner = {object,shape,fold,ink,halo,label,inkMaterial,haloMaterial};
    }
    const {object,shape,fold,ink,halo,label} = this.corner;
    object.enabled = true;
    if (this.cornerAt < 0) this.cornerAt = getTime();
    if (this.cornerRevision === this.cropRevision) return;
    this.cornerRevision = this.cropRevision;
    const page = (u: number,v: number) => mapQuad(this.crop,failed ? 1-u : u,v);
    const position = page(.975,.467);
    object.getTransform().setLocalPosition(new vec3(position.x,position.y,.12));
    const lettering = page(.848,.467);
    label.text = failed ? "Restart" : this.last ? "Replay" : "Turn Page";
    label.size = 44*this.hitScale;
    label.getTransform().setLocalPosition(new vec3(lettering.x-position.x,lettering.y-position.y,5.25));
    shape.size = new vec3(3.35*this.hitScale,8.4*this.hitScale,2.7);
    const draw = (builder: MeshBuilder, vertices: number[][]): void => {
      vertices.forEach(([u,v,z],i) => {
        const point = page(u,v);
        builder.setVertexInterleaved(i,[point.x-position.x,point.y-position.y,z]);
      });
      builder.updateMesh();
    };
    const stripe = (left: number,right: number,top: number,bottom: number,depth: number): number[][] => [
      [left,top,depth],[right,top,depth],[right,bottom,depth],
      [left,top,depth],[right,bottom,depth],[left,bottom,depth]
    ];
    draw(halo,[
      ...stripe(.91,.995,.178,.795,.025),
      ...stripe(.936,1.001,.211,.76,.042),
      ...stripe(.952,1.001,.242,.728,.05),
      ...stripe(.969,1.001,.26,.705,.07),
    ]);
    draw(fold,stripe(.978,1,.229,.741,.10));
    draw(ink,stripe(.988,.996,.245,.725,.12));
    this.updateCornerGlow(getTime());
  }

  private updateCornerGlow(now: number): void {
    if (!this.corner?.object.enabled || this.cornerAt < 0) return;
    const failed = this.brokenAt >= 0;
    const entrance = this.clamp((now-this.cornerAt)/.78);
    const exiting = this.cornerExit >= 0;
    const exit = exiting ? this.clamp((now-this.cornerExit)/CORNER_FADE_SECONDS) : 0;
    const pulse = .63+.37*Math.cos((now-this.cornerAt)*2.65);
    const opacity = entrance*(1-exit);
    const brightness = this.cornerHovered ? 1 : pulse;
    this.foldMaterial.mainPass.baseColor =
      new vec4(1,.72+brightness*.23,.08+brightness*.35,opacity*(.61+.39*brightness));
    this.corner.inkMaterial.mainPass.baseColor = new vec4(1,.96,.78,opacity*brightness);
    this.corner.haloMaterial.mainPass.baseColor = new vec4(1,.72,.035,opacity*.19*brightness);
    this.corner.label.textFill.color = new vec4(1,.94,.47,opacity*(.72+.28*brightness));
    if (exit < 1) return;
    this.corner.object.enabled = false;
    if (failed) this.resetChapter();
    else if (this.solved) this.pageTurn?.();
  }

  private activateCorner(): void {
    if (!this.corner?.object.enabled || this.cornerExit >= 0) return;
    this.cornerExit = getTime();
  }

  private updateFailure(now: number): void {
    const age = now-this.brokenAt;
    const afterScream = age-SCREAM_SECONDS;
    this.music.volume = .09+.15*this.clamp((afterScream-.4)/1.8);
    if (afterScream < 0) {
      this.paint();
      return;
    }
    if (!this.crackPlayed) {
      this.crackPlayed = true;
      this.crack.play(1);
      this.paint();
      print("[Between Two Pages] Egg burst. The bird is safe.");
    }
    if (afterScream < BURST_SECONDS || this.burst?.object.enabled) this.paintBurst(afterScream);
    if (afterScream >= RESTART_DELAY && this.cornerAt < 0) this.paintCorner();
  }

  private writeRing(builder: MeshBuilder, origin: vec3, rx: number, ry: number, width: number, wave: number): void {
    const vertex = (i: number, inner: boolean): number[] => {
      const a=i*2*Math.PI/HALO_SEGMENTS;
      const ripple=1+.07*Math.sin(a*5+wave);
      return [origin.x+Math.cos(a)*(rx-(inner?width:0))*ripple,
        origin.y+Math.sin(a)*(ry-(inner?width:0))*ripple,
        origin.z+.15*Math.sin(3*a+wave)];
    };
    for (let i=0; i<HALO_SEGMENTS; i++) {
      const outer=vertex(i,false), inner=vertex(i,true);
      const nextOuter=vertex(i+1,false), nextInner=vertex(i+1,true);
      [outer,inner,nextOuter,nextOuter,inner,nextInner].forEach((v,j)=>builder.setVertexInterleaved(i*6+j,v));
    }
    builder.updateMesh();
  }

  private paintBurst(elapsed: number): void {
    const t = this.clamp(elapsed/BURST_SECONDS);
    if (!this.burst) {
      const object = global.scene.createSceneObject("Egg rupture and molten yolk");
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      const colors = [new vec3(1,.95,.73),new vec3(1,.34,.06),new vec3(1,.64,.12)];
      const layers = colors.map((color,i)=>{
        const material = this.cueMaterial(new vec4(color.x,color.y,color.z,1));
        return {builder:this.paperTriangles(object,material,12+i,SHARDS_PER_COLOR),material,color};
      });
      const waveMaterial = this.cueMaterial(new vec4(1,.72,.24,1));
      const wave = this.paperTriangles(object,waveMaterial,15,HALO_SEGMENTS*2);
      const fireMaterial=this.material[0].clone();
      fireMaterial.mainPass.baseTex=requireAsset("./EggBlast.png") as Texture;
      const smokeMaterial=fireMaterial.clone();
      const fire=this.cloudMesh(object,fireMaterial,19);
      const smoke=this.cloudMesh(object,smokeMaterial,18);
      const plumeMaterial=fireMaterial.clone();
      plumeMaterial.mainPass.baseTex=requireAsset("./ScreenprintSmokePuffs.png") as Texture;
      const plume=this.cloudMesh(object,plumeMaterial,20,PLUME_STEM+PLUME_CROWN+PLUME_BASE);
      this.burst = {object,layers,wave,waveMaterial,fire,fireMaterial,smoke,smokeMaterial,plume,plumeMaterial};
    }
    const {object,layers,wave,waveMaterial,fire,fireMaterial,smoke,smokeMaterial,
      plume,plumeMaterial} = this.burst;
    object.enabled = t < 1;
    if (!object.enabled) return;
    const nest = Number(this.states[0].nest);
    const origin = mapQuad(this.crop,(110+128*nest)/900,425/600);
    const lift = 4*Math.sqrt(this.hitScale);
    const expansion = 1-Math.exp(-elapsed*8.5);
    const radius = (.65+13*expansion)*this.hitScale;
    const flash=Math.max(0,1-elapsed/.30);
    waveMaterial.mainPass.baseColor = new vec4(1,.76,.22,flash*.82);
    fireMaterial.mainPass.baseColor=new vec4(1,1+.48*flash,1+.63*flash,Math.pow(this.clamp(1-elapsed/.50),1.2));
    smokeMaterial.mainPass.baseColor=new vec4(1,1,1,this.clamp(elapsed/.12)*Math.pow(1-t,1.8)*.65);
    this.paintClouds(fire,origin,lift,elapsed,false);
    this.paintClouds(smoke,origin,lift,elapsed,true);
    const inkIn = this.clamp((elapsed-.075)/.14);
    const inkOut = this.clamp((BURST_SECONDS-elapsed)/.60);
    plumeMaterial.mainPass.baseColor=new vec4(1,1,1,inkIn*inkOut);
    this.paintPlume(plume,origin,lift,elapsed);
    this.writeRing(wave,new vec3(origin.x,origin.y,lift+2*expansion),
      radius,radius*.54,Math.min(radius*.35,(.18+.75*(1-t))*this.hitScale),t*14);
    layers.forEach(({builder,material,color},layer)=>{
      material.mainPass.baseColor = new vec4(color.x,color.y,color.z,(1-t)*(1-t));
      for (let i=0; i<SHARDS_PER_COLOR; i++) {
        const a = i*2.39996+layer*.72;
        const distance = radius*(.33+(i%7)*.115);
        const x = origin.x+Math.cos(a)*distance;
        const y = origin.y+Math.sin(a)*distance*.83-3.7*t*t;
        const z = lift+Math.sin(Math.PI*t*.83)*(2.6+(i%6)*1.6);
        const spin = a+elapsed*(2+(i%4));
        const length = (.13+(i%5)*.19+layer*.30)*(1-.78*t)*this.hitScale;
        const dx = Math.cos(spin)*length, dy = Math.sin(spin)*length;
        const taper = layer === 0 ? .54 : .24;
        builder.setVertexInterleaved(i*3,[x+dx,y+dy,z]);
        builder.setVertexInterleaved(i*3+1,[x-dx-dy*taper,y-dy+dx*taper,z-.38]);
        builder.setVertexInterleaved(i*3+2,[x-dx+dy*taper,y-dy-dx*taper,z+.38]);
      }
      builder.updateMesh();
    });
  }

  private paintPlume(builder: MeshBuilder, origin: Point, lift:number, age:number):void {
    const scale=this.hitScale;
    const column=1-Math.exp(-Math.max(0,age-.025)*5.7);
    const rise=(.22+7.7*column+age*.40)*scale;
    const swell=1-Math.exp(-Math.max(0,age-.14)*3.2);
    const dissipation=this.clamp((age-1.08)/(BURST_SECONDS-1.08));
    const drift=(.62*age+.30*Math.sin(age*3.2))*scale;
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
    const puff=(index:number,x:number,y:number,z:number,rx:number,ry:number,angle:number)=>{
      const cos=Math.cos(angle),sin=Math.sin(angle);
      const tile=(index%4)/4;
      corners.forEach(([u,v],j)=>{
        const localX=u*rx,localY=v*ry;
        builder.setVertexInterleaved(index*4+j,[x+localX*cos-localY*sin,y+localX*sin+localY*cos,z,
          tile+.003+(u+1)*.122,.008+(v+1)*.492]);
      });
    };
    for(let i=0;i<PLUME_BASE;i++) {
      const theta=i*2*Math.PI/PLUME_BASE;
      const surge=1-Math.exp(-age*9);
      const radius=(.12+3.45*surge)*scale;
      const spread=(.27+.82*surge+.30*dissipation)*scale;
      puff(i,origin.x+Math.cos(theta)*radius,origin.y+Math.sin(theta)*radius*.21+.21*scale,
        lift+Math.sin(theta)*1.25*surge,spread*1.35,spread*.60,theta*.21+age*.6);
    }
    for(let i=0;i<PLUME_STEM;i++) {
      const h=(i+.45)/PLUME_STEM;
      const birth=Math.max(0,age-i*.026);
      const grow=1-Math.exp(-birth*12);
      const turn=i*2.39996+age*(2.4+i*.12);
      const radius=(.35+.63*(1-h)+.18*Math.sin(turn))*scale*grow;
      puff(PLUME_BASE+i,origin.x+drift*h+Math.sin(turn)*radius*.31,origin.y+rise*h,
        lift+1.05*h+Math.cos(turn)*.48*grow,radius,.82*radius+rise/PLUME_STEM*.78,turn);
    }
    for(let i=0;i<PLUME_CROWN;i++) {
      const theta=i*2.39996;
      const birth=Math.max(0,age-.095-(i%6)*.035);
      const unfold=1-Math.exp(-birth*5.2);
      const roll=theta+birth*(2.75+(i%4)*.26);
      const radius=(.18+(2.2+(i%7)*.51)*unfold+1.15*dissipation)*scale;
      const x=origin.x+drift+Math.cos(theta)*radius;
      const y=origin.y+rise+(Math.sin(roll)*1.10*unfold+Math.sin(theta)*.58*unfold+
        ((i%3)-1)*.36*unfold+dissipation*.72)*scale;
      const z=lift+1.0+Math.sin(theta)*(1.12+1.7*swell)+Math.cos(roll)*.45*unfold;
      const size=(.32+(1.33+(i%4)*.19)*unfold+.59*dissipation)*scale*this.clamp(birth/.07);
      puff(PLUME_BASE+PLUME_STEM+i,x,y,z,size*1.13,size*(.77+.22*Math.sin(roll)),roll);
    }
    builder.updateMesh();
  }

  private cloudMesh(object: SceneObject, material: Material, order: number, count=BLAST_CLOUDS): MeshBuilder {
    const builder=new MeshBuilder([{name:"position",components:3},{name:"texture0",components:2}]);
    builder.topology=MeshTopology.Triangles;
    builder.indexType=MeshIndexType.UInt16;
    builder.appendVerticesInterleaved(new Array(count*4*5).fill(0));
    const indices:number[]=[];
    for (let i=0;i<count*4;i+=4) indices.push(i,i+1,i+2,i,i+2,i+3,i,i+2,i+1,i,i+3,i+2);
    builder.appendIndices(indices);
    builder.updateMesh();
    const visual=object.createComponent("Component.RenderMeshVisual");
    visual.mainMaterial=material;
    visual.mesh=builder.getMesh();
    visual.setRenderOrder(order);
    return builder;
  }

  private paintClouds(builder: MeshBuilder, origin: Point, lift:number, age:number, smoke:boolean): void {
    const speed=1-Math.exp(-age*(smoke ? 3.8 : 10.5));
    const scale=this.hitScale;
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
    for (let i=0;i<BLAST_CLOUDS;i++) {
      const angle=i*2.39996;
      const distance=(i ? 2.0+(i%6)*.82 : 0)*speed*scale;
      const centerX=origin.x+Math.cos(angle)*distance;
      const centerY=origin.y+Math.sin(angle)*distance*.76+(smoke?age*2.4:0)*scale;
      const centerZ=lift+(i%5)*.23+(smoke?1.1:2.4)*speed;
      const radius=((i?.65:2.15)+(i%5)*.21+(smoke?2.45:1.75)*speed)*scale;
      corners.forEach(([x,y],j)=>{
        const u=(smoke?.502:.002)+(x+1)*.248;
        const v=.004+(y+1)*.496;
        builder.setVertexInterleaved(i*4+j,[centerX+x*radius,centerY+y*radius,centerZ,u,v]);
      });
    }
    builder.updateMesh();
  }

  private carried(key: string, x: number, y: number): Point {
    return this.grab?.key === key ? this.grab.last : {x,y};
  }

  private inSeat(id: string,p: Point): boolean {
    const seat = id === "wedge" ? [755,502,42,34] :
      id === "shard" ? [450,158,62,52] :
      id === "ember" ? [395,300,46,46] :
      this.chapter === 0 ? [236,345,125,195] : [560,212,62,72];
    return Math.hypot((p.x-seat[0])/seat[2],(p.y-seat[1])/seat[3]) <= 1;
  }

  private flight(x0: number, y0: number, x1: number, y1: number, duration: number):
    Point & {flying:boolean} {
    const p = this.solvedAt < 0 ? 1 : this.clamp((getTime()-this.solvedAt)/duration);
    return {x:x0+(x1-x0)*p, y:y0+(y1-y0)*p-55*Math.sin(Math.PI*p),flying:p<1};
  }

  private clamp(value: number): number {
    return Math.min(1,Math.max(0,value));
  }

  private frame(value: number): number {
    return Math.round(8*this.clamp(value));
  }
}
