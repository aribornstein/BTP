import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { mapQuad, unmapQuad, Quad } from "./LocalBookEdges";
import { FlameFrost3D } from "./ff3d/FlameFrost3D";
import { originalHandlePoints, originalSprites, SpriteRect } from "./OriginalSprites";

type State = Record<string, number | boolean | string>;
type Derived = Record<string, number | boolean | boolean[]>;
type Point = { x: number; y: number };
type Action = { id: string; value?: number; placed?: boolean; dropped?: boolean };
type Rules = {
  initial(level: number): State;
  derive(level: number, state: State): Derived;
  reduce(level: number, state: State, action: Action): { state: State; message: string };
  unlocked(states: State[], level: number): boolean;
  meta: { title: string; goal: string; finish: string }[];
};
type Part = { object: SceneObject; visual: RenderMeshVisual; builder: MeshBuilder; stamp: string };
type Guide = {
  id: string;
  axis: "x" | "y" | "turn" | "carry";
  span: number;
  sign: number;
  centre: Point;
  planeZ: number;
};
type Handle = { object: SceneObject; shape: BoxShape; guide: Guide; cropRevision: number };
type Grab = {
  key: string; guide: Guide; initial: Point; last: Point; start: number; angle: number; heading: number | null;
};
type Ease = { value: number; time: number };

const rules: Rules = require("./engine");
const UNIT = 24 / 900;
const ATLAS = 2048;
// Page units around a turn centre where hand jitter would swing the angle wildly.
const TURN_DEAD_ZONE = 20;
const POP_SECONDS = .38;
const CAPTION_SECONDS = 3.6;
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
  private openedAt = -1;
  private rise = 0;
  private eased = new Map<string, Ease>();
  private pops = new Map<string, number>();
  private animating = false;
  private cues = new PuzzleCues();
  private caption: Text | null = null;
  private captionFailed = false;
  private captionRevision = -1;
  private captionAt = -1;
  private lastMessage = "";
  private messageListeners: ((message: string) => void)[] = [];
  // Fallback tilt from the spine level handle, added to the 3D book's measured tilt.
  private manualTilt = 0;
  private bookTilt = 0;
  // Real-3D Flame & Frost layer (spread III only). Null whenever it is absent or failed to build.
  private ff: FlameFrost3D | null = null;
  private ffTime = -1;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
      if (!this.pose || !this.artMaterial) {
        print("[Between Two Pages] Puzzle needs a pose object and an art material.");
        return;
      }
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
        // Jo's opening rise pops the art off the page; Book3D lifts the whole shell separately.
        const now=getTime();
        const t=this.clamp((now-this.openedAt)/.82);
        const rise=Math.round((1-Math.pow(1-t,3))*18)/18;
        if(rise!==this.rise || this.solvedAt>=0 || this.animating){
          this.rise=rise;
          this.paint();
        }
        if(this.solvedAt>=0 && now-this.solvedAt>2.4)this.solvedAt=-1;
        this.syncTilt();
        this.driveFlameFrost();
        this.updateCaption();
      });
    });
  }

  /** The latest explanation from the rules, e.g. why a move is blocked. */
  get message(): string {
    return this.lastMessage;
  }

  /** Lets a menu or status line mirror the diegetic caption. */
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
    this.parts.forEach((value, key) => { if (!this.visibleParts.has(key)) value.object.enabled = false; });
    this.handles.forEach((value, key) => {
      if (!this.visibleHandles.has(key) && this.grab?.key !== key) value.object.enabled = false;
    });
  }

  private affinities(s: State, d: Derived): void {
    const nest = s.nest as number, door = s.door as number;
    const nx = 110 + 128 * nest, px = 668 + 63 * nest;
    this.sprite("Egg in nest", "nest", nx, 453, 3);
    this.sprite("Brass perch", "perch", px, 448, 3);
    const lf = "leftDoor" + this.frame(door), rf = "rightDoor" + this.frame(door);
    this.sprite("Egg cage door", lf, 239, 359, 5);
    this.sprite("Bird cage door", rf, 661, 359, 5);
    this.hit("Slide the nest", "nest", nx, 453, "x", 128, 1, 40);
    this.hit("Slide the perch", "nest", px, 448, "x", 63, 1, 24);
    this.sourceHit("Close the egg cage door", "door", lf, "x", 100, -1, 30);
    this.sourceHit("Open the bird cage door", "door", rf, "x", 100, -1, 30);
    if (!s.unlocked) {
      const cy = d.catchVisible ? 481 : 451;
      this.sprite("Brass catch", "catch", 752, cy, 5);
      if (d.catchVisible) this.hit("Pull the brass catch", "catch", 752, cy, "y", 39, 1, 25);
    }
    if (d.perched) {
      const p = this.flight(672,196,228,196,.75);
      this.sprite("Bird over the egg", p.flying ? "fly" : "bird", p.x, p.y, 8);
    } else if (d.birdFree) {
      const p = this.carried("Carry the bird", 672, 196);
      this.sprite("Freed bird", "bird", p.x, p.y, 8);
      this.hit("Carry the bird", "bird", 672, 196, "carry", 1, 1, 35);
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
    this.sourceHit("Turn the mirror panel", "mirror", mf, "x", 76, 1, 35);
    this.sprite("Brass stop", "stop", 133, 306, 4, s.stop ? -88 : 0);
    if (d.latchVisible && !s.stop) {
      this.sprite("Reflected latch", "latch", 551, 215, 4);
      this.hit("Touch the reflected stop", "latch", 551, 215, "y", 39, 1, 28);
    }
    this.hit("Slide the left apple", "apple", ax, 279, "x", 148, -1, 55);
    this.hit("Slide the right apple", "apple", bx, 279, "x", 146, -1, 55);
    if (s.bird === "gutter") {
      const p = this.carried("Carry the bird into the mirror", 450, 508);
      this.sprite("Bird from the fold", "bird", p.x, p.y, 8);
      this.hit("Carry the bird into the mirror", "bird", 450, 508, "carry", 1, 1, 37);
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
      }
      this.hit("Pull the ice casing", "ice", ix, iy, "x", 94, -1, 36);
    } else if (!three) this.iceRelease(ix, iy);
    if (flow > .02 && !three) this.heatStream(flow, this.num(d.rise));
    if (!s.ice && !three) this.meltwater(this.ease("water", this.num(d.water)), this.num(d.melt), this.ease("refreeze", this.num(d.refreeze)));
    this.tiltLevel(this.num(s.tilt), Boolean(s.ice));
    const latch = this.popScale("collar", .16);
    this.sprite("Frost collar", "coldCollar", 389, coldY, 5, 0, latch, latch);
    this.sprite("Flame collar", "hotCollar", 506, hotY, 5, 0, latch, latch);
    this.hit("Raise the frost collar", "collar", 389, coldY, "y", 115, -1, 30);
    this.hit("Lower the flame collar", "collar", 506, hotY, "y", 87, 1, 30);
    if (d.exposed) {
      const click = this.popScale("valve", .12);
      this.sprite("Heat valve", "valve", 541, 409, 6, (s.valve as number) * 200, click, click);
      this.hit("Turn the heat valve", "valve", 541, 409, "turn", 200, 1, 38);
    }
    if (d.placed) {
      const out = -13.8 + aim * 146;
      const tilt = (out + Math.atan2(-88,262) * 180 / Math.PI) / 2 + 90;
      const seat = this.popScale("shard", .2);
      this.sprite("Aimed mirror shard", "shard", 450, 158, 8, tilt + 24, seat, seat);
      this.hit("Aim the mirror shard", "aim", 450, 158, "turn", 146, 1, 34);
      const beam = this.ease("beam", this.num(d.beam));
      if (!s.ice) {
        this.sprite("Light entering the shard", "beam", 450, 158, 4, -18.6, 1.06, .85);
        this.sprite("Light reflected into frost", "beam", 450, 158, 4, out, 1.05 - .31 * beam, 0.6 + beam * 0.8);
      } else this.ember(450, 158);
    } else {
      const p = this.carried("Carry the shard to the baluster", 450, 540);
      this.sprite("Mirror shard in the fold", "shard", p.x, p.y, 8);
      this.hit("Carry the shard to the baluster", "shard", 450, 540, "carry", 1, 1, 35);
    }
  }

  private makeFlameFrost(): void {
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
    if (!freed) this.hit("Tip the book", "tilt", x, y, "x", 150, 1, 26);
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
    this.hit("Drag the sun", "time", sun, y, "x", 287, 1, 42);
    this.hit("Drag the moon", "time", moon, y, "x", 287, -1, 42);
    if (d.wedgeVisible || s.wedge === "held") {
      const ox = s.wedge === "held" ? 839 : 649, oy = s.wedge === "held" ? 514 : 481;
      const p = this.carried("Carry the brass wedge", ox, oy);
      this.sprite("Brass wedge", "wedge", p.x, p.y, 5);
      if (d.nightOpen) this.sprite("Wedge seat", "wedgeSeat", 755, 502, 4);
      this.hit("Carry the brass wedge", "wedge", ox, oy, "carry", 1, 1, 36);
    }
    if (s.wedge === "placed") this.sprite("Seated brass wedge", "wedge", 755, 502, 4);
    this.sprite("Daylight lamp", s.lamp ? "lampOn" : "lamp", 395, 300, 3);
    if (!s.lamp && d.gatesOpen) {
      const p = this.carried("Carry the ember to the lamp", 450, 540);
      this.sprite("Ember in the shard", "ember", p.x, p.y, 8);
      this.hit("Carry the ember to the lamp", "ember", 450, 540, "carry", 1, 1, 34);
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
                 angle = 0, sx = 1, sy = 1): void {
    const rect = originalSprites[NAMES[this.chapter]][sprite];
    if (!rect) return;
    this.visibleParts.add(key);
    let part = this.parts.get(key);
    if (!part) {
      const object = global.scene.createSceneObject(key);
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      const visual=object.createComponent("Component.RenderMeshVisual");
      const builder=this.makeQuad();
      visual.mesh=builder.getMesh();
      part = {object,visual,builder,stamp:""};
      this.parts.set(key, part);
    }
    const hold=this.grab?.guide.axis==="carry" && (
      (sprite==="bird"&&this.grab.guide.id==="bird")||(sprite==="shard"&&this.grab.guide.id==="shard")||
      (sprite==="wedge"&&this.grab.guide.id==="wedge")||(sprite==="ember"&&this.grab.guide.id==="ember"));
    const stamp=[this.cropRevision,this.rise,this.chapter,sprite,x,y,order,angle,sx,sy,hold].join(":");
    if (part.stamp!==stamp) {
      this.warp(part.builder,rect,x,y,order,angle,sx,sy,sprite,hold);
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
    const flying=sprite==="fly";
    const low=sprite==="beam"||sprite==="fire"||sprite==="frost"||sprite==="wedgeSeat";
    const lift=upright ? .28 : flying ? 4.7 : low ? .18 : 1.04+order*.105;
    const fold=upright?3.7*(1-v):.39*Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
    return floor+this.rise*(lift+fold+(held?2.45:0));
  }

  private sourceHit(key: string, id: string, sprite: string, axis: Guide["axis"],
                    span: number, sign: number, r: number): void {
    const point = originalHandlePoints[this.chapter][sprite];
    if (point) this.hit(key,id,point[0],point[1],axis,span,sign,r);
  }

  private hit(key: string, id: string, x: number, y: number, axis: Guide["axis"],
              span: number, sign: number, r: number): void {
    if (this.solved) return;
    let handle = this.handles.get(key);
    const guide = {id, axis, span, sign, centre:{x,y},planeZ:1.75};
    const point=mapQuad(this.crop,x/900,y/600);
    if (!handle) {
      const object = global.scene.createSceneObject(key);
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      object.getTransform().setLocalPosition(new vec3(point.x,point.y,guide.planeZ));
      const collider = object.createComponent("Physics.ColliderComponent");
      const shape = Shape.createBoxShape();
      shape.size = new vec3(2*r*UNIT*this.hitScale, 2*r*UNIT*this.hitScale, 3.4);
      collider.shape = shape;
      collider.intangible = false;
      const ik = object.createComponent(Interactable.getTypeName());
      ik.keepHoverOnTrigger = true;
      ik.allowMultipleInteractors = false;
      ik.onTriggerStart.add((event) => this.startGrab(key,event));
      ik.onTriggerUpdate.add((event) => this.moveGrab(key,event));
      ik.onTriggerEnd.add((event) => this.release(key,event,false));
      ik.onTriggerEndOutside.add((event) => this.release(key,event,false));
      ik.onTriggerCanceled.add((event) => this.release(key,event,true));
      handle = {object,shape,guide,cropRevision:this.cropRevision};
      this.handles.set(key,handle);
    }
    handle.guide = guide;
    if(handle.cropRevision!==this.cropRevision){
      handle.shape.size=new vec3(2*r*UNIT*this.hitScale,2*r*UNIT*this.hitScale,3.4);
      handle.cropRevision=this.cropRevision;
    }
    handle.object.getTransform().setLocalPosition(new vec3(point.x,point.y,guide.planeZ));
    handle.object.enabled = true;
    this.visibleHandles.add(key);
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
    if (this.grab || this.solved || event.propagationPhase !== "Target") return;
    const guide = this.handles.get(key)?.guide;
    if (!guide) return;
    const point = this.point(event,guide.planeZ) || guide.centre;
    const state = this.states[this.chapter];
    const start = guide.id === "ice" ? state.icePull : state[guide.id];
    this.grab = {
      key, guide, initial:point, last:point, start:typeof start === "number" ? start : 0, angle:0,
      heading:this.heading(guide.centre, point),
    };
    if (guide.id === "wedge") this.apply({id:"wedge"});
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

  private release(key: string, event: InteractorEvent, canceled: boolean): void {
    const grab = this.grab;
    if (!grab || grab.key !== key || event.propagationPhase !== "Target") return;
    this.grab = null;
    if (grab.guide.axis === "carry" && !canceled) {
      const point = this.point(event,grab.guide.planeZ) || grab.last;
      this.apply({id:grab.guide.id,placed:this.inSeat(grab.guide.id,point),dropped:true});
    } else this.paint();
  }

  private heading(centre: Point, point: Point): number | null {
    const dx = point.x-centre.x, dy = point.y-centre.y;
    return Math.hypot(dx,dy) < TURN_DEAD_ZONE ? null : Math.atan2(dy,dx);
  }

  private apply(action: Action): void {
    const previous = this.states[this.chapter];
    const result = rules.reduce(this.chapter,previous,action);
    this.states[this.chapter] = result.state;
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

  /** Shows a short rules message as a caption written under the spread. */
  private say(message: string): void {
    if (!message) return;
    const fresh = message !== this.lastMessage || this.captionAt < 0;
    this.lastMessage = message;
    this.captionAt = getTime();
    if (fresh) {
      this.messageListeners.forEach(listener => {
        try { listener(message); } catch (error) { print("[Between Two Pages] Message listener failed: " + error); }
      });
    }
    const caption = this.ensureCaption();
    if (caption && caption.text !== message) caption.text = message;
    this.updateCaption();
  }

  private ensureCaption(): Text | null {
    if (this.caption || this.captionFailed || !this.pose) return this.caption;
    try {
      const object = global.scene.createSceneObject("Page caption");
      object.setParent(this.pose);
      object.layer = this.pose.layer;
      const text = object.createComponent("Component.Text");
      text.horizontalOverflow = HorizontalOverflow.Wrap;
      text.sizeToFit = true;
      text.depthTest = false;
      text.setRenderOrder(40);
      this.caption = text;
    } catch (error) {
      this.captionFailed = true;
      print("[Between Two Pages] Caption unavailable: " + error);
    }
    return this.caption;
  }

  private updateCaption(): void {
    const caption = this.caption;
    if (!caption || this.captionAt < 0) return;
    const age = getTime()-this.captionAt;
    const object = caption.getSceneObject();
    if (age > CAPTION_SECONDS) {
      object.enabled = false;
      this.captionAt = -1;
      return;
    }
    try {
      if (this.captionRevision !== this.cropRevision) {
        this.captionRevision = this.cropRevision;
        const width = Math.hypot(this.crop[3].x-this.crop[2].x,this.crop[3].y-this.crop[2].y);
        const at = mapQuad(this.crop,.5,1.075);
        const em = Math.max(.35,Math.min(1.2,width*.024));
        object.getTransform().setLocalPosition(new vec3(at.x,at.y,.6));
        caption.size = Math.max(2,Math.min(800,em*43.886));
        const rect = Rect.create(-width*.46,width*.46,-em*1.3,em*1.3);
        try { caption.layoutRect = rect; } catch (_) { caption.worldSpaceRect = rect; }
      }
      // Held while a drag keeps repeating the message, then fades out.
      const fade = this.clamp((CAPTION_SECONDS-age)/.6);
      caption.textFill.color = new vec4(1,.93,.8,fade);
      object.enabled = true;
    } catch (error) {
      this.captionFailed = true;
      object.enabled = false;
      this.captionAt = -1;
      print("[Between Two Pages] Caption failed: " + error);
    }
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
