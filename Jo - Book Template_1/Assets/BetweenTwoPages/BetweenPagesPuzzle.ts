import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { mapQuad, unmapQuad, Quad } from "./LocalBookEdges";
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
type Grab = { key: string; guide: Guide; initial: Point; last: Point; start: number; angle: number };

const rules: Rules = require("./engine");
const UNIT = 24 / 900;
const ATLAS = 2048;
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

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => {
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
        if (!this.pose.enabled) return;
        const now=getTime();
        const t=this.clamp((now-this.openedAt)/.82);
        const rise=Math.round((1-Math.pow(1-t,3))*18)/18;
        if(rise!==this.rise || this.solvedAt>=0){
          this.rise=rise;
          this.paint();
          if(this.solvedAt>=0 && now-this.solvedAt>2.4)this.solvedAt=-1;
        }
      });
    });
  }

  setCrop(corners:Quad):void {
    this.crop=corners;
    this.cropRevision++;
    this.hitScale=Math.max(.56,Math.min(1.7,Math.hypot(
      corners[1].x-corners[0].x,corners[1].y-corners[0].y
    )/24));
    if(this.pose.enabled)this.paint();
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
    this.chapter = index;
    this.grab = null;
    this.solvedAt = -1;
    this.openedAt = getTime();
    this.rise = 0;
    this.wasSolved = this.solved;
    this.pose.enabled = true;
    this.paint();
    print("[Between Two Pages] " + this.title + " · " + this.goal);
    return true;
  }

  resetChapter(): void {
    this.states[this.chapter] = rules.initial(this.chapter);
    this.openChapter(this.chapter);
  }

  private paint(): void {
    if (this.material.length !== NAMES.length) return;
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
    const collar = s.collar as number, pull = s.icePull as number, aim = s.aim as number;
    const coldY = 521 - 115 * collar, hotY = 251 + 87 * collar;
    if (!s.ice) {
      this.sprite("Rising frost", "frost", 24, 589 - 574 * (d.frost as number), 1, 0, 1, d.frost as number);
      this.sprite("Descending flame", "fire", 574, 15, 2, 0, 1, d.fire as number);
      const ix = 404 - 94 * pull, iy = 346 - 12 * pull;
      this.sprite("Ice casing", d.loose ? "crackedIce" : "ice", ix, iy, 5);
      this.hit("Pull the ice casing", "ice", ix, iy, "x", 94, -1, 36);
    }
    this.sprite("Frost collar", "coldCollar", 389, coldY, 5);
    this.sprite("Flame collar", "hotCollar", 506, hotY, 5);
    this.hit("Raise the frost collar", "collar", 389, coldY, "y", 115, -1, 30);
    this.hit("Lower the flame collar", "collar", 506, hotY, "y", 87, 1, 30);
    if (d.exposed) {
      this.sprite("Heat valve", "valve", 541, 409, 6, (s.valve as number) * 200);
      this.hit("Turn the heat valve", "valve", 541, 409, "turn", 200, 1, 38);
    }
    if (d.placed) {
      const out = -13.8 + aim * 146;
      const tilt = (out + Math.atan2(-88,262) * 180 / Math.PI) / 2 + 90;
      this.sprite("Aimed mirror shard", "shard", 450, 158, 8, tilt + 24);
      this.hit("Aim the mirror shard", "aim", 450, 158, "turn", 146, 1, 34);
      if (!s.ice) {
        this.sprite("Light entering the shard", "beam", 450, 158, 4, -18.6, 1.06, .85);
        this.sprite("Light reflected into frost", "beam", 450, 158, 4, out, d.beam ? .74 : 1.05, 0.6 + (d.beam as number) * 0.8);
      }
    } else {
      const p = this.carried("Carry the shard to the baluster", 450, 540);
      this.sprite("Mirror shard in the fold", "shard", p.x, p.y, 8);
      this.hit("Carry the shard to the baluster", "shard", 450, 540, "carry", 1, 1, 35);
    }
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
    this.grab = { key, guide, initial:point, last:point, start:typeof start === "number" ? start : 0, angle:0 };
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
      const current = Math.atan2(point.y-centre.y,point.x-centre.x);
      const previous = Math.atan2(grab.last.y-centre.y,grab.last.x-centre.x);
      const difference = current-previous;
      grab.angle += Math.atan2(Math.sin(difference),Math.cos(difference))*180/Math.PI;
      distance = grab.angle;
    }
    grab.last = point;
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

  private apply(action: Action): void {
    const result = rules.reduce(this.chapter,this.states[this.chapter],action);
    this.states[this.chapter] = result.state;
    const solved = this.solved;
    if (solved && !this.wasSolved) {
      this.solvedAt = getTime();
      print("[Between Two Pages] " + rules.meta[this.chapter].finish);
    }
    this.wasSolved = solved;
    this.paint();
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
