import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractableManipulation } from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation";
import { InteractorInputType } from "InteractionKit.lspkg/Core/Interactor/Interactor";
import type { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { mapQuad } from "./LocalBookEdges";
import type { Point2, Quad } from "./LocalBookEdges";

// ---------------------------------------------------------------- pure book maths (tested in Node)

export type Point3 = { x: number; y: number; z: number };
export type MeshGroup = { positions: number[]; indices: number[] };
export type BookParts = Record<"pageEdge"|"pageLine"|"coverTop"|"coverSide"|"coverBack"|"spine", MeshGroup>;
export type BookSize = {
  width: number; height: number;
  page: number;      // page block thickness
  cover: number;     // board thickness
  overhang: number;  // board lip beyond the pages
  spineWide: number; // half width of the rounded spine
  spineDeep: number; // how far the spine bulges under the boards
};
export type RimBox = { centre: Point3; angle: number; size: Point3 };

/** Art sits on z=0 of the book frame; the page block starts just under it so the art always wins. */
export const PAGE_GAP = .03;
export const DEFAULT_LIFT_SCALE = 1.6;

export function clampLiftScale(value: number): number {
  if (typeof value !== "number" || !isFinite(value)) return DEFAULT_LIFT_SCALE;
  return Math.max(1, Math.min(3, value));
}

export function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < .5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3) / 2;
}

export function bookSize(q: Quad): BookSize {
  const width = (Math.hypot(q[1].x-q[0].x, q[1].y-q[0].y) + Math.hypot(q[3].x-q[2].x, q[3].y-q[2].y)) / 2;
  const height = (Math.hypot(q[2].x-q[0].x, q[2].y-q[0].y) + Math.hypot(q[3].x-q[1].x, q[3].y-q[1].y)) / 2;
  const page = Math.max(.5, Math.min(2.2, width*.04));
  const cover = Math.max(.18, Math.min(.45, width*.012));
  return {
    width, height, page, cover,
    overhang: Math.max(.25, Math.min(.7, width*.018)),
    spineWide: Math.max(.6, Math.min(2.6, page*1.15)),
    spineDeep: page*.55 + cover,
  };
}

function group(): MeshGroup {
  return { positions: [], indices: [] };
}

function face(g: MeshGroup, points: Point3[]): void {
  const n = g.positions.length / 3;
  points.forEach(p => g.positions.push(p.x, p.y, p.z));
  g.indices.push(n, n+1, n+2, n, n+2, n+3);
}

function at(q: Quad, u: number, v: number, z: number): Point3 {
  const p = mapQuad(q, u, v);
  return { x: p.x, y: p.y, z };
}

/** Walls between two depths along a boundary polyline (u,v pairs on the quad). */
function wall(g: MeshGroup, q: Quad, path: Point2[], top: number, bottom: number): void {
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i+1];
    face(g, [at(q,a.x,a.y,top), at(q,b.x,b.y,top), at(q,b.x,b.y,bottom), at(q,a.x,a.y,bottom)]);
  }
}

function slab(g: MeshGroup, q: Quad, u0: number, u1: number, v0: number, v1: number, z: number): void {
  face(g, [at(q,u0,v0,z), at(q,u1,v0,z), at(q,u1,v1,z), at(q,u0,v1,z)]);
}

/**
 * Procedural open hardback under a crop quad (book frame: x right, y up, +z toward the reader).
 * Page faces stay the puzzle art; this adds page-block edges, two boards and a rounded spine.
 */
export function buildBook(q: Quad, size: BookSize = bookSize(q)): BookParts {
  const parts: BookParts = {
    pageEdge: group(), pageLine: group(), coverTop: group(), coverSide: group(), coverBack: group(), spine: group(),
  };
  const du = size.overhang / Math.max(1, size.width), dv = size.overhang / Math.max(1, size.height);
  const pageTop = -PAGE_GAP, pageBottom = pageTop - size.page;
  const boardTop = pageBottom, boardBottom = boardTop - size.cover;

  // Page blocks: a stack of leaves on both halves, banded so the edges read as paper.
  const halves: [number, number, number][] = [[0, .5, 0], [.5, 1, 1]];
  const bands = 6, step = size.page / bands;
  halves.forEach(([u0, u1, outer]) => {
    const path: Point2[] = outer === 0 ?
      [{x:.5,y:0},{x:0,y:0},{x:0,y:1},{x:.5,y:1}] :
      [{x:.5,y:0},{x:1,y:0},{x:1,y:1},{x:.5,y:1}];
    for (let k = 0; k < bands; k++) {
      const z0 = pageTop - k*step, split = z0 - step*.78, z1 = z0 - step;
      wall(parts.pageEdge, q, path, z0, split);
      wall(parts.pageLine, q, path, split, z1);
    }
    slab(parts.pageEdge, q, u0, u1, 0, 1, pageBottom + .01);
  });

  // Boards: one per half, with a lip beyond the pages on the three outer sides.
  halves.forEach(([, , outer]) => {
    const a = outer === 0 ? -du : .5, b = outer === 0 ? .5 : 1 + du;
    slab(parts.coverTop, q, a, b, -dv, 1 + dv, boardTop);
    slab(parts.coverBack, q, a, b, -dv, 1 + dv, boardBottom);
    const rim: Point2[] = outer === 0 ?
      [{x:.5,y:-dv},{x:-du,y:-dv},{x:-du,y:1+dv},{x:.5,y:1+dv}] :
      [{x:.5,y:-dv},{x:1+du,y:-dv},{x:1+du,y:1+dv},{x:.5,y:1+dv}];
    wall(parts.coverSide, q, rim, boardTop, boardBottom);
  });

  // Rounded spine: a half-ellipse along the gutter that wraps under both boards.
  const head = mapQuad(q, .5, -dv), tail = mapQuad(q, .5, 1 + dv);
  const acrossRaw = { x: (q[1].x - q[0].x + q[3].x - q[2].x) / 2, y: (q[1].y - q[0].y + q[3].y - q[2].y) / 2 };
  const acrossLength = Math.max(.0001, Math.hypot(acrossRaw.x, acrossRaw.y));
  const across = { x: acrossRaw.x / acrossLength, y: acrossRaw.y / acrossLength };
  const segments = 12, spineTop = boardTop - size.cover*.2;
  const ring = (origin: Point2, s: number): Point3 => {
    const theta = Math.PI * s / segments;
    const offset = size.spineWide * Math.cos(theta);
    return { x: origin.x + across.x*offset, y: origin.y + across.y*offset, z: spineTop - size.spineDeep*Math.sin(theta) };
  };
  for (let s = 0; s < segments; s++) {
    face(parts.spine, [ring(head, s), ring(head, s+1), ring(tail, s+1), ring(tail, s)]);
  }
  [head, tail].forEach(end => {
    const centre = { x: end.x, y: end.y, z: spineTop };
    for (let s = 0; s < segments; s++) {
      const a = ring(end, s), b = ring(end, s+1);
      const n = parts.spine.positions.length / 3;
      [centre, a, b].forEach(p => parts.spine.positions.push(p.x, p.y, p.z));
      parts.spine.indices.push(n, n+1, n+2);
    }
  });
  return parts;
}

/**
 * Grab strips around the outer cover edges only. They straddle the edge (a little over the page rim,
 * mostly outside it) and span the full thickness, so pinches on the page faces reach the puzzle.
 */
export function rimBoxes(q: Quad, size: BookSize = bookSize(q)): RimBox[] {
  const du = size.overhang / Math.max(1, size.width), dv = size.overhang / Math.max(1, size.height);
  const band = Math.max(1.6, Math.min(3.2, size.width*.09));
  const inside = .5;
  const top = .3, bottom = -PAGE_GAP - size.page - size.cover - size.spineDeep;
  const centre = mapQuad(q, .5, .5);
  const edges: [Point2, Point2][] = [
    [mapQuad(q,-du,-dv), mapQuad(q,1+du,-dv)],
    [mapQuad(q,1+du,-dv), mapQuad(q,1+du,1+dv)],
    [mapQuad(q,1+du,1+dv), mapQuad(q,-du,1+dv)],
    [mapQuad(q,-du,1+dv), mapQuad(q,-du,-dv)],
  ];
  return edges.map(([a, b]) => {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.max(.001, Math.hypot(dx, dy));
    let nx = -dy / length, ny = dx / length;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if ((mid.x - centre.x)*nx + (mid.y - centre.y)*ny < 0) { nx = -nx; ny = -ny; }
    const shift = band/2 - inside - size.overhang;
    return {
      centre: { x: mid.x + nx*shift, y: mid.y + ny*shift, z: (top + bottom) / 2 },
      angle: Math.atan2(dy, dx),
      size: { x: length + 2*band, y: band, z: top - bottom },
    };
  });
}

/** Double pinch: two short pinches, the second starting soon after the first ends. */
export class DoublePinch {
  private pressedAt = -1;
  private lastTap = -10;
  private tapSeconds: number;
  private gapSeconds: number;

  constructor(tapSeconds = .35, gapSeconds = .5) {
    this.tapSeconds = tapSeconds;
    this.gapSeconds = gapSeconds;
  }

  press(now: number): void {
    this.pressedAt = now;
  }

  /** A second hand joined or the pinch was lost: this is not a tap. */
  cancel(): void {
    this.pressedAt = -1;
    this.lastTap = -10;
  }

  release(now: number): boolean {
    if (this.pressedAt < 0) return false;
    const tap = now - this.pressedAt <= this.tapSeconds;
    const start = this.pressedAt;
    this.pressedAt = -1;
    if (!tap) { this.lastTap = -10; return false; }
    if (start - this.lastTap <= this.gapSeconds) { this.lastTap = -10; return true; }
    this.lastTap = now;
    return false;
  }
}

// ---------------------------------------------------------------- scene object

const COLORS: Record<keyof BookParts, [number, number, number]> = {
  pageEdge: [.94, .9, .8],
  pageLine: [.74, .68, .58],
  coverTop: [.47, .14, .11],
  coverSide: [.35, .1, .085],
  coverBack: [.22, .065, .055],
  spine: [.4, .12, .1],
};
const ART_LIFT = .22;
const RISE_SECONDS = 1.1;
const SNAP_SECONDS = .7;
const MOUSE_TURN = 4;

type Pose = { position: vec3; rotation: quat; scale: number };
type Tween = { from: Pose; to: Pose; start: number; duration: number };
type MouseTurn = { interactor: InteractorEvent["interactor"]; direction: vec3; pose: Pose; pivot: vec3 };

export type Book3DOptions = {
  camera: SceneObject;
  artwork: SceneObject;
  material: Material | null;
  liftScale?: number;
  liftCm?: number;
  tiltTowardViewer?: number;
};

/**
 * Turns the confirmed crop into a hardback that rises off the real book and can be turned in the hand.
 * The existing artwork root (the puzzle pose) is parented under the book, so the puzzle keeps drawing
 * the page faces and its hit tests follow the book's current transform.
 */
export class Book3D {
  private root: SceneObject;
  private body: SceneObject;
  private grab: SceneObject;
  private options: Book3DOptions;
  private parts = new Map<keyof BookParts, { object: SceneObject; visual: RenderMeshVisual }>();
  private colliders: { object: SceneObject; shape: BoxShape }[] = [];
  private manipulation: InteractableManipulation | null = null;
  private home: Pose | null = null;
  private tween: Tween | null = null;
  private mouse: MouseTurn | null = null;
  private centre = vec3.zero();
  private raised = false;
  private pinch = new DoublePinch();
  private holding = 0;
  private liftScale: number;
  private liftCm: number;
  private tilt: number;

  constructor(options: Book3DOptions) {
    this.options = options;
    this.liftScale = clampLiftScale(options.liftScale ?? DEFAULT_LIFT_SCALE);
    this.liftCm = Math.max(0, Math.min(30, options.liftCm ?? 7));
    this.tilt = Math.max(0, Math.min(1, options.tiltTowardViewer ?? .3));
    const layer = options.artwork.layer;
    this.root = global.scene.createSceneObject("Book 3D");
    this.root.layer = layer;
    this.body = this.child("Book 3D body", this.root);
    this.grab = this.child("Book 3D grab edges", this.root);
    if (options.material) {
      (Object.keys(COLORS) as (keyof BookParts)[]).forEach(key => this.makePart(key, options.material!));
    }
    for (let i = 0; i < 4; i++) {
      const object = this.child("Book edge grip " + (i + 1), this.grab);
      const collider = object.createComponent("Physics.ColliderComponent");
      const shape = Shape.createBoxShape();
      shape.size = new vec3(1, 1, 1);
      collider.shape = shape;
      collider.intangible = true;
      this.colliders.push({ object, shape });
    }
    this.makeGrab();
    this.root.enabled = false;
  }

  get isRaised(): boolean {
    return this.raised;
  }

  /** Place on the real book (scale 1), rebuild for the crop, then rise. */
  show(position: vec3, rotation: quat, corners: Quad): void {
    this.stopMouse();
    const art = this.options.artwork;
    if (art.getParent() !== this.root) art.setParent(this.root);
    const at = art.getTransform();
    at.setLocalPosition(new vec3(0, 0, ART_LIFT));
    at.setLocalRotation(quat.quatIdentity());
    at.setLocalScale(vec3.one());
    this.body.getTransform().setLocalPosition(new vec3(0, 0, ART_LIFT));
    this.grab.getTransform().setLocalPosition(new vec3(0, 0, ART_LIFT));
    this.rebuild(corners);
    this.home = { position, rotation, scale: 1 };
    this.apply(this.home);
    // Scale limits in InteractableManipulation are relative to the scale it cached here (1).
    this.manipulation?.setManipulateRoot(this.root.getTransform());
    this.root.enabled = true;
    this.body.enabled = true;
    this.grab.enabled = true;
    this.raise();
    print("[Between Two Pages] Book raised. Grab a cover edge to turn it; double-pinch the edge to snap it back.");
  }

  hide(): void {
    this.stopMouse();
    this.holding = 0;
    this.pinch.cancel();
    this.tween = null;
    this.body.enabled = false;
    this.grab.enabled = false;
  }

  raise(): void {
    if (!this.home) return;
    this.animateTo(this.liftedPose(this.home), RISE_SECONDS);
    this.raised = true;
  }

  snapBack(): void {
    if (!this.home) return;
    this.animateTo(this.home, SNAP_SECONDS);
    this.raised = false;
  }

  toggle(): void {
    if (this.raised) this.snapBack();
    else this.raise();
  }

  update(): void {
    const tween = this.tween;
    if (!tween) return;
    if (this.manipulation?.isManipulating()) { this.tween = null; return; }
    const t = ease((getTime() - tween.start) / tween.duration);
    this.apply({
      position: vec3.lerp(tween.from.position, tween.to.position, t),
      rotation: quat.slerp(tween.from.rotation, tween.to.rotation, t),
      scale: tween.from.scale + (tween.to.scale - tween.from.scale) * t,
    });
    if (t >= 1) this.tween = null;
  }

  /** Leave the artwork where it is and remove the book objects. */
  destroy(): void {
    try {
      const art = this.options.artwork;
      if (art.getParent() === this.root) art.setParentPreserveWorldTransform(null);
      this.root.destroy();
    } catch (error) {
      print("[Between Two Pages] Book cleanup skipped: " + error);
    }
  }

  // -------------------------------------------------------------- building

  private child(name: string, parent: SceneObject): SceneObject {
    const object = global.scene.createSceneObject(name);
    object.setParent(parent);
    object.layer = parent.layer;
    return object;
  }

  private makePart(key: keyof BookParts, source: Material): void {
    const object = this.child("Book " + key, this.body);
    const material = source.clone();
    const [r, g, b] = COLORS[key];
    material.mainPass.baseColor = new vec4(r, g, b, 1);
    material.mainPass.depthWrite = true;
    material.mainPass.depthTest = true;
    material.mainPass.twoSided = true;
    const visual = object.createComponent("Component.RenderMeshVisual");
    visual.mainMaterial = material;
    // Opaque book draws before the transparent art layers (render orders 0+).
    visual.setRenderOrder(-4);
    object.enabled = false;
    this.parts.set(key, { object, visual });
  }

  private rebuild(corners: Quad): void {
    const size = bookSize(corners);
    const geometry = buildBook(corners, size);
    this.parts.forEach((part, key) => {
      const data = geometry[key];
      if (data.indices.length === 0) { part.object.enabled = false; return; }
      const builder = new MeshBuilder([{ name: "position", components: 3 }]);
      builder.topology = MeshTopology.Triangles;
      builder.indexType = MeshIndexType.UInt16;
      builder.appendVerticesInterleaved(data.positions);
      builder.appendIndices(data.indices);
      builder.updateMesh();
      part.visual.mesh = builder.getMesh();
      part.object.enabled = true;
    });
    rimBoxes(corners, size).forEach((box, i) => {
      const grip = this.colliders[i];
      if (!grip) return;
      const t = grip.object.getTransform();
      t.setLocalPosition(new vec3(box.centre.x, box.centre.y, box.centre.z));
      t.setLocalRotation(quat.angleAxis(box.angle, vec3.forward()));
      grip.shape.size = new vec3(box.size.x, box.size.y, box.size.z);
    });
    const c = mapQuad(corners, .5, .5);
    this.centre = new vec3(c.x, c.y, ART_LIFT);
  }

  // -------------------------------------------------------------- input

  private makeGrab(): void {
    try {
      const target = this.grab.createComponent(Interactable.getTypeName()) as Interactable;
      target.allowMultipleInteractors = true;
      target.keepHoverOnTrigger = true;
      const manipulation = this.grab.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation;
      manipulation.setNewInteractable(target);
      manipulation.setManipulateRoot(this.root.getTransform());
      manipulation.setCanTranslate(true);
      manipulation.setCanRotate(true);
      manipulation.setCanScale(true);
      manipulation.minimumScaleFactor = .75;
      manipulation.maximumScaleFactor = 3;
      manipulation.enableStretchZ = false;
      manipulation.onManipulationStart.add(() => { this.tween = null; });
      target.onInteractorTriggerStart.add((event: InteractorEvent) => this.pressed(event));
      target.onTriggerUpdate.add((event: InteractorEvent) => this.dragged(event));
      const up = (event: InteractorEvent) => this.released(event);
      target.onInteractorTriggerEnd.add(up);
      target.onInteractorTriggerEndOutside.add(up);
      target.onTriggerCanceled.add(() => {
        this.holding = 0;
        this.pinch.cancel();
        this.stopMouse();
      });
      this.manipulation = manipulation;
    } catch (error) {
      print("[Between Two Pages] Book grab unavailable: " + error);
      this.manipulation = null;
    }
  }

  private isMouse(event: InteractorEvent): boolean {
    return Boolean(event?.interactor) && (event.interactor.inputType & InteractorInputType.Mouse) !== 0;
  }

  private pressed(event: InteractorEvent): void {
    this.holding++;
    if (this.holding === 1) this.pinch.press(getTime());
    else this.pinch.cancel();
    this.tween = null;
    if (!this.isMouse(event) || this.mouse) return;
    // Preview mouse: a drag turns the book instead of sliding it along the ray.
    if (this.manipulation) this.manipulation.enabled = false;
    const direction = event.interactor.direction;
    if (!direction) return;
    const t = this.root.getTransform();
    this.mouse = {
      interactor: event.interactor,
      direction,
      pose: { position: t.getWorldPosition(), rotation: t.getWorldRotation(), scale: t.getLocalScale().x },
      pivot: t.getWorldTransform().multiplyPoint(this.centre),
    };
  }

  private dragged(event: InteractorEvent): void {
    const turn = this.mouse;
    if (!turn || event.interactor !== turn.interactor) return;
    const direction = event.interactor.direction;
    if (!direction) return;
    const camera = this.options.camera.getTransform();
    const delta = direction.sub(turn.direction);
    const yaw = quat.angleAxis(delta.dot(camera.right) * MOUSE_TURN, camera.up);
    const pitch = quat.angleAxis(-delta.dot(camera.up) * MOUSE_TURN, camera.right);
    const spin = yaw.multiply(pitch);
    this.apply({
      position: turn.pivot.add(spin.multiplyVec3(turn.pose.position.sub(turn.pivot))),
      rotation: spin.multiply(turn.pose.rotation),
      scale: turn.pose.scale,
    });
  }

  private released(event: InteractorEvent): void {
    if (this.mouse && event?.interactor === this.mouse.interactor) this.stopMouse();
    this.holding = Math.max(0, this.holding - 1);
    if (this.holding === 0 && this.pinch.release(getTime())) this.toggle();
  }

  private stopMouse(): void {
    this.mouse = null;
    if (this.manipulation && !this.manipulation.enabled) this.manipulation.enabled = true;
  }

  // -------------------------------------------------------------- poses

  private liftedPose(home: Pose): Pose {
    const normal = home.rotation.multiplyVec3(vec3.forward());
    const toViewer = this.options.camera.getTransform().getWorldPosition().sub(home.position);
    let facing = normal;
    if (toViewer.length > .001) {
      const view = toViewer.normalize();
      const blended = normal.uniformScale(1 - this.tilt).add(view.uniformScale(this.tilt));
      if (blended.length > .001) facing = blended.normalize();
    }
    const rotation = quat.rotationFromTo(normal, facing).multiply(home.rotation);
    return { position: home.position.add(facing.uniformScale(this.liftCm)), rotation, scale: this.liftScale };
  }

  private animateTo(target: Pose, duration: number): void {
    const t = this.root.getTransform();
    this.tween = {
      from: { position: t.getWorldPosition(), rotation: t.getWorldRotation(), scale: t.getLocalScale().x },
      to: target, start: getTime(), duration,
    };
  }

  private apply(pose: Pose): void {
    const t = this.root.getTransform();
    t.setWorldPosition(pose.position);
    t.setWorldRotation(pose.rotation);
    t.setLocalScale(new vec3(pose.scale, pose.scale, pose.scale));
  }
}
