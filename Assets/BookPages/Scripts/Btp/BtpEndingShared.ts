/**
 * BtpEndingShared — shared types, math/scene helpers and rigs for the book's five endings
 * (plain TS, not a @component).
 *
 * Owns: the ending plugin contract, a Magritte palette (luminous tints for the additive Specs
 * display), safe vec/quat helpers, an articulated sky-bird rig, a breath (blow) sensor with
 * pinch fallback, a credits rig and a replay/close choice rig.
 *
 * Runs in Lens Studio AND under `node --test`: nothing here touches vec3/vec4/quat/global/
 * MeshBuilder/MicrophoneAudioProvider at module load. Helpers build vectors lazily and fall
 * back to plain {x,y,z} objects when the Lens classes do not exist.
 *
 * Ownership contract: the BtpEndingDirector calls `ctx.breath.update`, `ctx.credits.update`
 * and `ctx.choice.update` once per frame; plugins only configure them (start/show/hide) and
 * read their state. Plugins pose `ctx.bird` themselves.
 * Model convention: the bird faces local +Z, up is +Y, wings run along +/-X.
 */

import { dim, glowMaterial, forgetGlow, setGlow, setGlowK, unitBox, unitCylinder, unitQuad, unitRing, unitSphere } from "./BtpPrims";
import { applyBookFont } from "./BtpViewBase";

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type EndingId = "pipe" | "window" | "golconda" | "assembly" | "inversion";
export const ENDING_IDS: readonly EndingId[] = ["pipe", "window", "golconda", "assembly", "inversion"];

export interface EndingMeta {
  id: EndingId;
  title: string;
  subtitle: string;
  reference: string;
}

export const ENDING_META: Record<EndingId, EndingMeta> = {
  pipe: {
    id: "pipe",
    title: "This Is Not a Book",
    subtitle: "Ceci n'est pas un livre",
    reference: "The Treachery of Images (1929)",
  },
  window: {
    id: "window",
    title: "The Human Condition",
    subtitle: "The sky, painted over the sky",
    reference: "La condition humaine (1933)",
  },
  golconda: {
    id: "golconda",
    title: "Golconda",
    subtitle: "A quiet rain of small gentlemen",
    reference: "Golconde (1953)",
  },
  assembly: {
    id: "assembly",
    title: "The Son of Man",
    subtitle: "The apple that hides the face",
    reference: "Le fils de l'homme (1964)",
  },
  inversion: {
    id: "inversion",
    title: "The Listening Room",
    subtitle: "Everything, a little too large",
    reference: "La chambre d'ecoute (1952)",
  },
};

export interface CreditEntry {
  role: string;
  name: string;
}

export const ENDING_CREDITS: readonly CreditEntry[] = [
  { name: "Ari Bornstein (@aribornstein)", role: "Direction, ML & Sound" },
  { name: "Vincent (@vincvloo)", role: "World & Spread IV" },
  { name: "IceFrosst (@IceFrosst)", role: "Flame, Frost & Craft" },
  { name: "Joy", role: "Paintings & Textures" },
  { name: "Ren\u00e9 Magritte (1898\u20131967)", role: "In Homage To" },
];

export type EndingSoundType =
  | "wing"
  | "chime"
  | "blow"
  | "latch"
  | "whoosh"
  | "hat_tap"
  | "apple_chime"
  | "chord"
  | "click"
  | "bird_call"
  | "complete";

export interface EndingSoundCue {
  type: EndingSoundType;
  worldPos?: vec3;
  intensity?: number;
}

export type CreditsStyle = "smoke" | "clouds" | "golconda" | "orbit" | "stars";

export interface EndingInputSnapshot {
  hoverPoints: vec3[];
  pinching: boolean;
  pinchPoint: vec3 | null;
  pinchJustStarted: boolean;
  pinchDelta: vec3;
  cameraPos: vec3;
  cameraForward: vec3;
  cameraUp: vec3;
  cameraRight: vec3;
  bookCenter: vec3;
  bookRight: vec3;
  bookForward: vec3;
  bookUp: vec3;
  bookScale: number;
}

/** What the host (BtpBook) reads off Lens each frame; buildEndingSnapshot turns it into input. */
export interface EndingSnapshotSource {
  cameraPos: vec3;
  /** The camera's raw Transform.forward / .up (a Lens camera looks down local -Z). */
  transformForward: vec3;
  transformUp: vec3;
  bookCenter: vec3;
  bookRight: vec3;
  bookForward: vec3;
  bookUp: vec3;
  bookScale: number;
  hoverPoints: vec3[];
  /** The sample that owns the current pinch (hand or Preview mouse ray), else null. */
  active: { point: vec3 | null; rayOrigin: vec3; rayDir: vec3 } | null;
  /** The pinch point of the previous frame (null when not pinching then). */
  prevPinchPoint: vec3 | null;
  wasPinching: boolean;
}

/**
 * The per-frame ending input: the camera basis is converted from Lens' local -Z convention, the
 * pinch point is the pinching hand's (not hoverPoints[0], which is the left hand), and a Preview
 * mouse ray is met with a camera-facing plane at the choice plaques' height above the book.
 */
export function buildEndingSnapshot(src: EndingSnapshotSource): EndingInputSnapshot {
  const basis = lensCameraBasis(src.transformForward, src.transformUp);
  const scale = Math.max(0.3, src.bookScale || 1);
  const a = src.active;
  const pinching = !!a;
  let point: vec3 | null = null;
  if (a) {
    if (a.point) point = a.point;
    else {
      const planeAt = v3Add(src.bookCenter, v3Scale(src.bookUp, 9 * scale));
      point = rayPlanePoint(a.rayOrigin, a.rayDir, planeAt, v3Scale(basis.forward, -1));
    }
  }
  const started = pinching && !src.wasPinching;
  const delta = pinching && point && src.prevPinchPoint ? v3Sub(point, src.prevPinchPoint) : v3(0, 0, 0);
  return {
    hoverPoints: src.hoverPoints,
    pinching: pinching,
    pinchPoint: point,
    pinchJustStarted: started,
    pinchDelta: delta,
    cameraPos: src.cameraPos,
    cameraForward: basis.forward,
    cameraUp: basis.up,
    cameraRight: basis.right,
    bookCenter: src.bookCenter,
    bookRight: src.bookRight,
    bookForward: src.bookForward,
    bookUp: src.bookUp,
    bookScale: src.bookScale,
  };
}

export interface EndingContext {
  root: SceneObject;
  glowBase: Material | null;
  font: Font | null;
  elapsed: number;
  input: EndingInputSnapshot;
  bird: EndingBirdRig;
  credits: EndingCreditsRig;
  choice: EndingChoiceRig;
  breath: BtpBreathSensor;
  playSound(cue: EndingSoundCue): void;
  say(line: string, hold?: boolean): void;
  onReplay(): void;
  onClose(): void;
}

export interface BtpEndingPlugin {
  readonly id: EndingId;
  readonly title: string;
  readonly subtitle: string;
  start(ctx: EndingContext): void;
  update(dt: number, ctx: EndingContext): void;
  dispose(): void;
  getPhase(): string;
  triggerAction?(): void;
}

// ---------------------------------------------------------------------------------------------
// Safe math helpers (no Lens globals touched at load)
// ---------------------------------------------------------------------------------------------

export function v3(x: number, y: number, z: number): vec3 {
  if (typeof vec3 !== "undefined") return new vec3(x, y, z);
  return { x: x, y: y, z: z } as unknown as vec3;
}

export function v4(x: number, y: number, z: number, w: number): vec4 {
  if (typeof vec4 !== "undefined") return new vec4(x, y, z, w);
  return { x: x, y: y, z: z, w: w } as unknown as vec4;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function v3Add(a: vec3, b: vec3): vec3 {
  return v3(a.x + b.x, a.y + b.y, a.z + b.z);
}
export function v3Sub(a: vec3, b: vec3): vec3 {
  return v3(a.x - b.x, a.y - b.y, a.z - b.z);
}
export function v3Scale(a: vec3, s: number): vec3 {
  return v3(a.x * s, a.y * s, a.z * s);
}
export function v3Len(a: vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}
export function v3Dist(a: vec3, b: vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
export function v3Norm(a: vec3): vec3 {
  const l = v3Len(a);
  return l < 1e-6 ? v3(0, 0, 1) : v3(a.x / l, a.y / l, a.z / l);
}
export function v3Lerp(a: vec3, b: vec3, t: number): vec3 {
  return v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
}
export function v3Cross(a: vec3, b: vec3): vec3 {
  return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

export function v3Dot(a: vec3, b: vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * The viewer's basis from a Lens camera transform. A Lens camera looks down its LOCAL -Z, so
 * `Transform.forward` points back at the viewer (BookPagesUI flips it the same way). Returns
 * `forward` = the direction the camera looks, `up`, and `right` = forward x up (right-handed),
 * so `cameraPos + forward * d` is in front of the player and `right` is the player's right.
 */
export function lensCameraBasis(transformForward: vec3, transformUp: vec3): { forward: vec3; up: vec3; right: vec3 } {
  const forward = v3Norm(v3Scale(transformForward, -1));
  let up = v3Norm(transformUp);
  let right = v3Cross(forward, up);
  if (v3Len(right) < 1e-4) {
    // degenerate up: pick any perpendicular
    right = v3Cross(forward, Math.abs(forward.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0));
  }
  right = v3Norm(right);
  up = v3Norm(v3Cross(right, forward));
  return { forward: forward, up: up, right: right };
}

/**
 * Where a ray meets the plane through `planePoint` with normal `normal`; null when the ray is
 * parallel to it or the plane is behind the origin. Used for the Preview mouse, whose sample
 * has a ray but no pinch point.
 */
export function rayPlanePoint(origin: vec3, dir: vec3, planePoint: vec3, normal: vec3): vec3 | null {
  const denom = v3Dot(dir, normal);
  if (Math.abs(denom) < 1e-5) return null;
  const t = v3Dot(v3Sub(planePoint, origin), normal) / denom;
  if (!(t > 0) || !Number.isFinite(t)) return null;
  return v3Add(origin, v3Scale(dir, t));
}

export function cubicBezier(p0: vec3, p1: vec3, p2: vec3, p3: vec3, t: number): vec3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return v3(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    a * p0.z + b * p1.z + c * p2.z + d * p3.z
  );
}

/** quat.lookAt(forward, up), or an identity-like plain object where quat does not exist. */
export function quatLookAt(forward: vec3, up: vec3): quat {
  if (typeof quat !== "undefined") {
    try {
      return quat.lookAt(v3Norm(forward), up);
    } catch (e) {
      // fall through
    }
  }
  return { x: 0, y: 0, z: 0, w: 1 } as unknown as quat;
}

/** Rotation of `angle` radians about the axis (ax, ay, az); identity without quat. */
function quatAxis(angle: number, ax: number, ay: number, az: number): quat {
  if (typeof quat !== "undefined" && typeof vec3 !== "undefined") {
    try {
      return quat.angleAxis(angle, new vec3(ax, ay, az));
    } catch (e) {
      // fall through
    }
  }
  return { x: 0, y: 0, z: 0, w: 1 } as unknown as quat;
}

function quatMul(a: quat, b: quat): quat {
  try {
    if (typeof (a as any).multiply === "function") return (a as any).multiply(b);
  } catch (e) {
    // fall through
  }
  return a;
}

function bridge(): any {
  const g = globalThis as any;
  return g.global || g;
}

/** Palette: luminous tints that read on additive optics (never near-black). */
export function getEndingColors(): {
  gesso: vec4;
  bowler: vec4;
  sky: vec4;
  gilt: vec4;
  vermilion: vec4;
  night: vec4;
  apple: vec4;
  ember: vec4;
  smoke: vec4;
  briar: vec4;
  briarDark: vec4;
  cloud: vec4;
  ivory: vec4;
} {
  return {
    gesso: v4(0.96, 0.93, 0.85, 1),
    bowler: v4(0.34, 0.38, 0.52, 1),
    sky: v4(0.45, 0.72, 1.0, 1),
    gilt: v4(1.0, 0.76, 0.4, 1),
    vermilion: v4(1.0, 0.3, 0.2, 1),
    night: v4(0.2, 0.26, 0.55, 1),
    apple: v4(0.5, 0.9, 0.3, 1),
    ember: v4(1.0, 0.5, 0.15, 1),
    smoke: v4(0.7, 0.72, 0.8, 1),
    briar: v4(0.45, 0.62, 0.28, 1),
    briarDark: v4(0.24, 0.36, 0.2, 1),
    cloud: v4(0.92, 0.96, 1.0, 1),
    ivory: v4(1.0, 0.96, 0.88, 1),
  };
}

export const ENDING_COLORS = getEndingColors();

// ---------------------------------------------------------------------------------------------
// Scene helpers (all null-safe)
// ---------------------------------------------------------------------------------------------

export type PartShape = "box" | "sphere" | "cylinder" | "ring" | "quad" | "empty";

/** A tinted glow material from the additive base (null without a base, e.g. in tests). */
export function endingMat(base: Material | null, color: vec4): Material | null {
  try {
    return glowMaterial(base, color);
  } catch (e) {
    return null;
  }
}

/** Create an empty scene object under `parent`; null when the scene is unavailable. */
export function makeNode(parent: SceneObject | null, name: string): SceneObject | null {
  try {
    const scene = bridge().scene;
    if (!scene || typeof scene.createSceneObject !== "function") return null;
    const o = scene.createSceneObject(name) as SceneObject;
    if (parent) o.setParent(parent);
    return o;
  } catch (e) {
    return null;
  }
}

/** A mesh part: shape rendered with `mat` under `parent`. Null if the scene is unavailable. */
export function makePart(
  parent: SceneObject | null,
  name: string,
  shape: PartShape,
  mat: Material | null,
  pos?: vec3 | null,
  scale?: vec3 | null,
  rot?: quat | null
): SceneObject | null {
  const o = makeNode(parent, name);
  if (!o) return null;
  if (shape !== "empty") {
    try {
      const mesh =
        shape === "box"
          ? unitBox()
          : shape === "sphere"
          ? unitSphere()
          : shape === "cylinder"
          ? unitCylinder()
          : shape === "ring"
          ? unitRing()
          : unitQuad();
      const rmv = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      rmv.mesh = mesh;
      if (mat) rmv.mainMaterial = mat;
    } catch (e) {
      // no mesh builder here: the node still exists for pose logic
    }
  }
  setPartPose(o, pos || null, scale || null, rot || null, false);
  return o;
}

/** Set local (default) or world pose; null arguments are left alone. */
export function setPartPose(
  obj: SceneObject | null,
  pos: vec3 | null,
  scale?: vec3 | null,
  rot?: quat | null,
  world?: boolean
): void {
  if (!obj) return;
  try {
    const tr = obj.getTransform();
    if (pos) (world ? tr.setWorldPosition(pos) : tr.setLocalPosition(pos));
    if (rot) (world ? tr.setWorldRotation(rot) : tr.setLocalRotation(rot));
    if (scale) tr.setLocalScale(scale);
  } catch (e) {
    // mocked scene
  }
}

export function setPartEnabled(obj: SceneObject | null, on: boolean): void {
  if (!obj) return;
  try {
    obj.enabled = on;
  } catch (e) {
    // mocked scene
  }
}

export function safeDestroy(obj: SceneObject | null | undefined): void {
  if (!obj) return;
  try {
    obj.destroy();
  } catch (e) {
    // already gone
  }
}

export interface EndingTextOpts {
  size?: number;
  width?: number;
  height?: number;
  color?: vec4;
  font?: Font | null;
  renderOrder?: number;
}

/** A world-space text node. `width`/`height` are the text rect in cm (like BtpBook's labels). */
export function makeTextNode(
  parent: SceneObject | null,
  name: string,
  str: string,
  opts?: EndingTextOpts
): { obj: SceneObject | null; text: Text | null } {
  const o = makeNode(parent, name);
  if (!o) return { obj: null, text: null };
  const op = opts || {};
  try {
    const t = o.createComponent("Component.Text") as Text;
    t.text = str;
    t.size = op.size || 36;
    if (typeof HorizontalAlignment !== "undefined") t.horizontalAlignment = HorizontalAlignment.Center;
    if (typeof VerticalAlignment !== "undefined") t.verticalAlignment = VerticalAlignment.Center;
    if (typeof HorizontalOverflow !== "undefined") t.horizontalOverflow = HorizontalOverflow.Wrap;
    if (typeof VerticalOverflow !== "undefined") t.verticalOverflow = VerticalOverflow.Shrink;
    try {
      t.twoSided = true;
      t.enableRichText = false;
      t.depthTest = false;
      t.renderOrder = op.renderOrder || 1000;
    } catch (e) {
      // optional
    }
    applyBookFont(t);
    if (op.font) t.font = op.font;
    if (typeof Rect !== "undefined") {
      const w = (op.width || 16) / 2;
      const h = (op.height || 2.4) / 2;
      t.worldSpaceRect = Rect.create(-w, w, -h, h);
    }
    t.textFill.color = op.color || ENDING_COLORS.gesso;
    return { obj: o, text: t };
  } catch (e) {
    return { obj: o, text: null };
  }
}

function setTextColor(t: Text | null, c: vec4, k: number): void {
  if (!t) return;
  try {
    t.textFill.color = v4(c.x * k, c.y * k, c.z * k, 1);
  } catch (e) {
    // mocked text
  }
}

// ---------------------------------------------------------------------------------------------
// EndingBirdRig
// ---------------------------------------------------------------------------------------------

interface WingSide {
  inner: SceneObject | null;
  outer: SceneObject | null;
  sign: number;
}

/**
 * Magritte's sky-bird: a streamlined ovoid body in sky blue with a gesso cloud band on the
 * breast, a tilted head with a gilt beak, layered inner + outer wings that flap with a strong
 * downstroke and a wrist lag, and a fan of tail feathers. ~12 cm long, ~22 cm span.
 */
export class EndingBirdRig {
  readonly root: SceneObject | null;
  private mats: (Material | null)[] = [];
  private wings: WingSide[] = [];
  private head: SceneObject | null = null;
  private tail: SceneObject | null = null;
  private phase = 0;
  private pos: vec3 = v3(0, 0, 0);
  private visible = true;

  constructor(parent?: SceneObject | null, glowBase?: Material | null) {
    const base = glowBase || null;
    const C = ENDING_COLORS;
    this.root = makeNode(parent || null, "EndingBird");
    const sky = this.mat(base, C.sky);
    const skyLight = this.mat(base, v4(0.62, 0.82, 1.0, 1));
    const gesso = this.mat(base, C.gesso);
    const gilt = this.mat(base, C.gilt);
    const eye = this.mat(base, C.night);
    // Built hidden (with or without a scene): the director shows it when an ending starts.
    this.visible = false;
    if (!this.root) return;
    const r = this.root;
    // Body: streamlined ovoid, then the cloud-band across the breast.
    makePart(r, "Body", "sphere", sky, v3(0, 0, 0), v3(4.2, 4.0, 9.5));
    makePart(r, "Breast", "sphere", gesso, v3(0, -0.95, 1.3), v3(4.1, 1.9, 5.0));
    // Head, tilted, with a gilt beak and a dark eye on each side.
    this.head = makeNode(r, "Head");
    setPartPose(this.head, v3(0, 1.4, 4.3), null, quatAxis(0.22, 0, 0, 1));
    makePart(this.head, "Skull", "sphere", sky, v3(0, 0, 0), v3(3.1, 3.0, 3.4));
    makePart(this.head, "Beak", "cylinder", gilt, v3(0, -0.2, 2.1), v3(0.9, 2.4, 0.9), quatAxis(Math.PI / 2, 1, 0, 0));
    makePart(this.head, "EyeL", "sphere", eye, v3(-1.15, 0.35, 0.8), v3(0.55, 0.55, 0.55));
    makePart(this.head, "EyeR", "sphere", eye, v3(1.15, 0.35, 0.8), v3(0.55, 0.55, 0.55));
    // Tail: five fanned feathers from one pivot.
    this.tail = makeNode(r, "Tail");
    setPartPose(this.tail, v3(0, 0.1, -4.4), null, null);
    for (let i = 0; i < 5; i++) {
      const yaw = (i - 2) * 0.2;
      const pivot = makeNode(this.tail, "TailF" + i);
      setPartPose(pivot, v3(0, -0.02 * i, 0), null, quatAxis(yaw, 0, 1, 0));
      makePart(pivot, "Feather", "box", i % 2 === 0 ? sky : skyLight, v3(0, 0, -2.6), v3(0.95, 0.14, 5.2 - Math.abs(i - 2) * 0.5));
    }
    // Wings: left and right, each an inner pivot (shoulder) carrying an outer pivot (wrist).
    for (const s of [-1, 1]) {
      const inner = makeNode(r, s < 0 ? "WingL" : "WingR");
      setPartPose(inner, v3(s * 1.7, 0.9, 0.9), null, null);
      makePart(inner, "Arm", "box", sky, v3(s * 2.1, 0, 0), v3(4.2, 0.26, 4.8));
      makePart(inner, "Coverts", "box", skyLight, v3(s * 1.6, 0.18, 0.7), v3(3.0, 0.14, 2.2));
      const outer = makeNode(inner, "Outer");
      setPartPose(outer, v3(s * 4.2, 0, 0), null, null);
      makePart(outer, "Hand", "box", skyLight, v3(s * 2.4, 0, -0.3), v3(4.8, 0.2, 3.8));
      for (let k = 0; k < 3; k++) {
        const fp = makeNode(outer, "Primary" + k);
        setPartPose(fp, v3(s * 4.2, 0, -0.5 - k * 0.5), null, quatAxis(s * (0.12 + 0.1 * k), 0, 1, 0));
        makePart(fp, "Tip", "box", k === 1 ? gesso : sky, v3(s * 1.4, 0, 0), v3(2.8, 0.12, 0.8));
      }
      this.wings.push({ inner: inner, outer: outer, sign: s });
    }
    this.setPose(v3(0, 0, 0), v3(0, 0, 1), 0, 0, 0);
    this.show(false);
  }

  private mat(base: Material | null, c: vec4): Material | null {
    const m = endingMat(base, c);
    this.mats.push(m);
    return m;
  }

  show(visible: boolean): void {
    this.visible = visible;
    setPartEnabled(this.root, visible);
  }

  isVisible(): boolean {
    return this.visible;
  }

  /** Flap: downstroke is faster and larger than the recovery; the wrist lags the shoulder. */
  private applyWings(amp: number, fold: number): void {
    const s = Math.sin(this.phase);
    const skew = Math.sin(this.phase + 0.45 * Math.sin(this.phase)); // sharper downstroke
    const shoulder = (skew > 0 ? skew * 0.55 : skew * 0.95) * amp;
    const wristRaw = Math.sin(this.phase - 0.9);
    const wrist = (wristRaw > 0 ? wristRaw * 0.4 : wristRaw * 0.85) * amp * (0.6 + 0.4 * Math.abs(s));
    for (const w of this.wings) {
      const inner = lerp(shoulder, -1.1, fold);
      const outer = lerp(wrist, -0.55, fold);
      setPartPose(w.inner, null, null, quatAxis(w.sign * inner, 0, 0, 1));
      setPartPose(w.outer, null, null, quatAxis(w.sign * outer, 0, 0, 1));
    }
  }

  setPose(pos: vec3, dir: vec3, dt: number, flapRate?: number, bankRad?: number): void {
    const rate = flapRate === undefined ? 3 : flapRate;
    this.pos = pos;
    this.phase += dt * rate * Math.PI * 2;
    if (this.phase > 1e4) this.phase = 0;
    const bank = bankRad || 0;
    const up = v3(0, 1, 0);
    const d = v3Norm(dir);
    // Avoid a degenerate up when flying straight up/down.
    const upv = Math.abs(d.y) > 0.98 ? v3(0, 0, 1) : up;
    let rot = quatLookAt(d, upv);
    if (bank !== 0) rot = quatMul(rot, quatAxis(bank, 0, 0, 1));
    setPartPose(this.root, pos, null, rot, true);
    this.applyWings(rate > 0.01 ? 1.0 : 0, 0);
    // Tail and head trail the motion a touch.
    setPartPose(this.tail, null, null, quatAxis(-0.12 + 0.1 * Math.sin(this.phase * 0.5), 1, 0, 0));
    setPartPose(this.head, null, null, quatAxis(0.22, 0, 0, 1));
  }

  /** Fly a cubic Bezier at 0..1: heading from the tangent, bank from its turn. */
  flyArc(t01: number, p0: vec3, p1: vec3, p2: vec3, p3: vec3, dt: number, flapRate?: number): void {
    const t = clamp01(t01);
    const p = cubicBezier(p0, p1, p2, p3, t);
    const t0 = Math.max(0, Math.min(t, 0.97));
    const a = cubicBezier(p0, p1, p2, p3, t0);
    const b = cubicBezier(p0, p1, p2, p3, t0 + 0.03);
    const c = cubicBezier(p0, p1, p2, p3, Math.min(1, t0 + 0.06));
    const d1 = v3Sub(b, a);
    const d2 = v3Sub(c, b);
    const turn = v3Cross(d1, d2).y;
    const bank = Math.max(-0.6, Math.min(0.6, turn * 0.08 / (v3Len(d1) * v3Len(d2) + 1e-4) * 10));
    this.setPose(p, v3Len(d1) < 1e-5 ? v3(0, 0, 1) : d1, dt, flapRate === undefined ? 4 : flapRate, bank);
  }

  /** Rest on a perch: wings folded, head turning and a slow breath. */
  perch(pos: vec3, lookDir: vec3, elapsed: number): void {
    this.phase = 0;
    const bob = Math.sin(elapsed * 2.1) * 0.08;
    const d = v3Norm(lookDir);
    const upv = Math.abs(d.y) > 0.98 ? v3(0, 0, 1) : v3(0, 1, 0);
    setPartPose(this.root, v3(pos.x, pos.y + bob, pos.z), null, quatLookAt(d, upv), true);
    this.pos = pos;
    this.applyWings(0, 1);
    setPartPose(this.head, null, null, quatAxis(0.22 + 0.2 * Math.sin(elapsed * 0.9), 0, 0, 1));
    setPartPose(this.tail, null, null, quatAxis(0.2, 1, 0, 0));
  }

  getPosition(): vec3 {
    return this.pos;
  }

  dispose(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats.length = 0;
    this.wings.length = 0;
    this.head = null;
    this.tail = null;
    safeDestroy(this.root);
  }
}

// ---------------------------------------------------------------------------------------------
// BtpBreathSensor
// ---------------------------------------------------------------------------------------------

/** Blow detector: microphone (RMS + zero-crossing rate) with a pinch-and-hold fallback. */
export class BtpBreathSensor {
  strength = 0;
  blowing = false;
  sustainedSec = 0;
  source: "none" | "mic" | "fallback" | "injected" = "none";
  targetPos: vec3 | null = null;

  private micTrack: any = null;
  private buf: Float32Array | null = null;
  private micStarted = false;
  private micFailed = false;
  private injected: number | null = null;
  private smoothed = 0;
  /** Off: the mic is not read (and is stopped) and the pinch fallback is ignored. */
  private listening = true;

  static readonly COMPLETE_SEC = 1.15;
  /** Head/mouth fallback radius (cm) and target fallback radius (cm). */
  static readonly HEAD_RADIUS = 34;
  static readonly TARGET_RADIUS = 14;

  get completed(): boolean {
    return this.sustainedSec >= BtpBreathSensor.COMPLETE_SEC;
  }

  setMicTrack(track: unknown): void {
    this.stopMic();
    this.micTrack = track || null;
    this.micStarted = false;
    this.micFailed = false;
    this.buf = null;
  }

  setTarget(pos: vec3 | null): void {
    this.targetPos = pos;
  }

  /** Listen only while an ending asks for a blow: off stops the microphone. */
  setListening(on: boolean): void {
    if (this.listening === on) return;
    this.listening = on;
    if (!on) {
      this.stopMic();
      this.reset();
    }
  }

  isListening(): boolean {
    return this.listening;
  }

  /** True while the microphone has been started (and not stopped) by this sensor. */
  isMicOpen(): boolean {
    return this.micStarted && !this.micFailed;
  }

  private stopMic(): void {
    if (!this.micStarted) return;
    this.micStarted = false;
    const track = this.micTrack;
    if (!track) return;
    try {
      const control = track.control || track;
      if (typeof control.stop === "function") control.stop();
      else if (typeof track.stop === "function") track.stop();
    } catch (e) {
      // already stopped
    }
  }

  /** Stops the microphone and forgets the track (the ending is over). */
  dispose(): void {
    this.stopMic();
    this.micTrack = null;
    this.buf = null;
    this.targetPos = null;
    this.reset();
  }

  /** Tests: force the breath level (0..1); null returns to real sensing. */
  injectLevel(level: number | null): void {
    this.injected = level === null ? null : clamp01(level);
  }

  reset(): void {
    this.strength = 0;
    this.blowing = false;
    this.sustainedSec = 0;
    this.source = "none";
    this.smoothed = 0;
  }

  /** Mic level 0..1 if the microphone reports a breath-like (noisy, loud) frame, else null. */
  private readMic(): number | null {
    const track = this.micTrack;
    if (!track || this.micFailed) return null;
    try {
      const control = track.control || track;
      const getFrame =
        typeof control.getAudioFrame === "function"
          ? control
          : typeof track.getAudioFrame === "function"
          ? track
          : null;
      if (!getFrame) return null;
      if (!this.micStarted) {
        this.micStarted = true;
        try {
          if (typeof getFrame.start === "function") getFrame.start();
        } catch (e) {
          // already started
        }
      }
      if (!this.buf) {
        const n = typeof getFrame.maxFrameSize === "number" && getFrame.maxFrameSize > 0 ? getFrame.maxFrameSize : 1024;
        this.buf = new Float32Array(n);
      }
      const shape = getFrame.getAudioFrame(this.buf);
      const n = shape && typeof shape.x === "number" ? Math.min(this.buf.length, Math.floor(shape.x)) : this.buf.length;
      if (n < 16) return 0;
      let sum = 0;
      let zc = 0;
      let prev = this.buf[0];
      for (let i = 0; i < n; i++) {
        const s = this.buf[i];
        sum += s * s;
        if (i > 0 && (s >= 0) !== (prev >= 0)) zc++;
        prev = s;
      }
      const rms = Math.sqrt(sum / n);
      const zcr = zc / n;
      // Breath is loud-ish broadband noise: high zero-crossing rate rules out voice and thumps.
      const noisy = clamp01((zcr - 0.08) / 0.12);
      return clamp01((rms - 0.008) / 0.09) * noisy;
    } catch (e) {
      this.micFailed = true;
      return null;
    }
  }

  private fallbackBlowing(input: EndingInputSnapshot): boolean {
    if (!input.pinching || !input.pinchPoint) return false;
    const mouth = v3Sub(v3Add(input.cameraPos, v3Scale(input.cameraForward, 18)), v3Scale(input.cameraUp, 8));
    if (v3Dist(input.pinchPoint, mouth) <= BtpBreathSensor.HEAD_RADIUS) return true;
    return !!this.targetPos && v3Dist(input.pinchPoint, this.targetPos) <= BtpBreathSensor.TARGET_RADIUS;
  }

  update(dt: number, input: EndingInputSnapshot): void {
    let level = 0;
    let src: "none" | "mic" | "fallback" | "injected" = "none";
    if (this.injected !== null) {
      level = this.injected;
      src = "injected";
    } else if (this.listening) {
      const mic = this.readMic();
      if (mic !== null && mic > 0.12) {
        level = mic;
        src = "mic";
      } else if (this.fallbackBlowing(input)) {
        level = 0.75;
        src = "fallback";
      }
    }
    const k = 1 - Math.exp(-dt * (level > this.smoothed ? 12 : 6));
    this.smoothed += (level - this.smoothed) * k;
    this.strength = clamp01(this.smoothed);
    this.blowing = level > 0.12;
    this.source = this.blowing ? src : "none";
    if (this.blowing) this.sustainedSec += dt;
    else this.sustainedSec = Math.max(0, this.sustainedSec - dt * 1.5);
  }
}

// ---------------------------------------------------------------------------------------------
// EndingCreditsRig
// ---------------------------------------------------------------------------------------------

interface CreditCard {
  root: SceneObject | null;
  name: Text | null;
  role: Text | null;
  bar: SceneObject | null;
  barMat: Material | null;
}

/** Magritte-styled credits: one card at a time (with a short overlap) over ~14 s. */
export class EndingCreditsRig {
  static readonly DURATION = 14;
  private cards: CreditCard[] = [];
  private mats: (Material | null)[] = [];
  private root: SceneObject | null;
  private glowBase: Material | null;
  private font: Font | null;
  private style: CreditsStyle = "clouds";
  private t = 0;
  private running = false;
  private anchor: vec3 = v3(0, 0, 0);
  private toCamera: vec3 = v3(0, 0, 1);
  private up: vec3 = v3(0, 1, 0);
  private right: vec3 = v3(1, 0, 0);
  private scale = 1;

  constructor(parent?: SceneObject | null, glowBase?: Material | null, font?: Font | null) {
    this.glowBase = glowBase || null;
    this.font = font || null;
    this.root = makeNode(parent || null, "EndingCredits");
    setPartEnabled(this.root, false);
  }

  start(style: CreditsStyle, input: EndingInputSnapshot): void {
    this.stop();
    this.style = style;
    this.t = 0;
    this.running = true;
    this.scale = Math.max(0.3, input.bookScale || 1);
    this.up = input.bookUp;
    this.right = input.cameraRight;
    this.anchor = v3Add(input.bookCenter, v3Scale(input.bookUp, 15 * this.scale));
    this.toCamera = v3Norm(v3Sub(input.cameraPos, this.anchor));
    // Looking straight down at the book: lookAt(toCamera, bookUp) degenerates; use the camera's up.
    if (Math.abs(v3Dot(this.toCamera, v3Norm(this.up))) > 0.96) this.up = input.cameraUp;
    setPartEnabled(this.root, true);
    const C = ENDING_COLORS;
    const tint = this.tintFor(style);
    for (let i = 0; i < ENDING_CREDITS.length; i++) {
      const e = ENDING_CREDITS[i];
      const node = makeNode(this.root, "Credit" + i);
      const barMat = endingMat(this.glowBase, C.gilt);
      this.mats.push(barMat);
      const n = makeTextNode(node, "Name", e.name, { size: 44, width: 18, height: 2.4, color: tint, font: this.font });
      const r = makeTextNode(node, "Role", e.role, { size: 26, width: 18, height: 1.6, color: C.gilt, font: this.font });
      setPartPose(n.obj, v3(0, 0.9, 0));
      setPartPose(r.obj, v3(0, -1.5, 0));
      const bar = makePart(node, "Underline", "box", barMat, v3(0, -0.35, 0), v3(9, 0.07, 0.05));
      this.cards.push({ root: node, name: n.text, role: r.text, bar: bar, barMat: barMat });
      setPartEnabled(node, false);
    }
    this.update(0, input);
  }

  private tintFor(style: CreditsStyle): vec4 {
    const C = ENDING_COLORS;
    switch (style) {
      case "smoke":
        return C.smoke;
      case "golconda":
        return C.gesso;
      case "stars":
        return C.ivory;
      case "orbit":
        return C.sky;
      default:
        return C.cloud;
    }
  }

  isDone(): boolean {
    return !this.running || this.t >= EndingCreditsRig.DURATION;
  }

  isRunning(): boolean {
    return this.running;
  }

  /** 0..1 progress through the credits. */
  getProgress(): number {
    return clamp01(this.t / EndingCreditsRig.DURATION);
  }

  /** Alpha of card i at the current time (sequential windows with a soft overlap). */
  static cardAlpha(i: number, n: number, t: number): number {
    const D = EndingCreditsRig.DURATION;
    const w = Math.min(D, (D / n) * 1.3);
    const startI = n > 1 ? (i * (D - w)) / (n - 1) : 0;
    const local = t - startI;
    if (local < 0 || local > w) return 0;
    const fade = 0.6;
    return Math.min(smoothstep(0, fade, local), 1 - smoothstep(w - fade, w, local));
  }

  update(dt: number, input: EndingInputSnapshot): void {
    if (!this.running) return;
    this.t += dt;
    const n = this.cards.length;
    const D = EndingCreditsRig.DURATION;
    const w = Math.min(D, (D / n) * 1.3);
    const C = ENDING_COLORS;
    const tint = this.tintFor(this.style);
    const rot = quatLookAt(this.toCamera, this.up);
    for (let i = 0; i < n; i++) {
      const card = this.cards[i];
      const alpha = EndingCreditsRig.cardAlpha(i, n, this.t);
      setPartEnabled(card.root, alpha > 0.01);
      if (alpha <= 0.01) continue;
      const startI = n > 1 ? (i * (D - w)) / (n - 1) : 0;
      const local = this.t - startI;
      const u = clamp01(local / w);
      let ox = 0;
      let oy = 0;
      let k = alpha;
      let sc = 1;
      switch (this.style) {
        case "smoke":
          oy = (u - 0.3) * 3.0;
          ox = Math.sin(local * 1.3 + i) * 0.9 * u;
          k *= 0.9;
          break;
        case "clouds":
          ox = (u - 0.5) * 4.0;
          oy = Math.sin(local * 0.7 + i) * 0.4;
          break;
        case "golconda":
          oy = (0.5 - u) * 4.0;
          ox = Math.sin(local * 0.9 + i * 2) * 0.5;
          break;
        case "orbit": {
          const a = -Math.PI / 2 + (u - 0.5) * 1.1;
          ox = Math.sin(a + Math.PI / 2) * 5.5;
          oy = (Math.cos(a + Math.PI / 2) - 1) * 1.2;
          break;
        }
        case "stars":
          k *= 0.82 + 0.18 * Math.sin(local * 5 + i * 1.7);
          sc = 1 + 0.05 * Math.sin(local * 2 + i);
          break;
      }
      const pos = v3Add(
        v3Add(this.anchor, v3Scale(this.right, ox * this.scale)),
        v3Scale(this.up, oy * this.scale)
      );
      setPartPose(card.root, pos, v3(this.scale * sc, this.scale * sc, this.scale), rot, true);
      setTextColor(card.name, tint, k);
      setTextColor(card.role, C.gilt, k * 0.9);
      setGlowK(card.barMat, C.gilt, 0.8 * k);
    }
    if (this.t >= D) {
      for (const c of this.cards) setPartEnabled(c.root, false);
      this.running = false;
    }
  }

  stop(): void {
    for (const c of this.cards) safeDestroy(c.root);
    this.cards.length = 0;
    for (const m of this.mats) forgetGlow(m);
    this.mats.length = 0;
    this.running = false;
    setPartEnabled(this.root, false);
  }

  dispose(): void {
    this.stop();
    safeDestroy(this.root);
    this.root = null;
  }
}

// ---------------------------------------------------------------------------------------------
// EndingChoiceRig
// ---------------------------------------------------------------------------------------------

interface Plaque {
  root: SceneObject | null;
  fill: SceneObject | null;
  text: Text | null;
  mats: (Material | null)[];
  fillMat: Material | null;
  center: vec3;
  dwell: number;
  /** The plaque's current world axes (it re-faces the camera every frame). */
  ax: vec3;
  ay: vec3;
  az: vec3;
}

/** "Read again" and "Close the book": two gilt-trimmed plaques chosen by pinch-tap or hover. */
export class EndingChoiceRig {
  /** Hover dwell to choose (a tap chooses at once). Long enough that a resting hand does not. */
  static readonly DWELL_SEC = 1.1;
  /** How far in front of / behind the plaque's face a hand still counts as on it (cm). */
  static readonly DEPTH_CM = 6;
  static readonly WIDTH = 13;
  static readonly HEIGHT = 4.6;
  private root: SceneObject | null;
  private glowBase: Material | null;
  private font: Font | null;
  private plaques: Plaque[] = [];
  private shown = false;
  private latched = false;
  private fade = 0;
  private scale = 1;
  private right: vec3 = v3(1, 0, 0);
  private up: vec3 = v3(0, 1, 0);

  constructor(parent?: SceneObject | null, glowBase?: Material | null, font?: Font | null) {
    this.glowBase = glowBase || null;
    this.font = font || null;
    this.root = makeNode(parent || null, "EndingChoice");
    setPartEnabled(this.root, false);
  }

  isShown(): boolean {
    return this.shown;
  }

  show(input: EndingInputSnapshot): void {
    this.hide();
    this.shown = true;
    this.latched = false;
    this.fade = 0;
    this.scale = Math.max(0.3, input.bookScale || 1);
    this.right = input.cameraRight;
    this.up = input.cameraUp;
    const mid = v3Add(input.bookCenter, v3Scale(input.bookUp, 9 * this.scale));
    const C = ENDING_COLORS;
    const labels = ["Read again", "Close the book"];
    const W = EndingChoiceRig.WIDTH;
    const H = EndingChoiceRig.HEIGHT;
    setPartEnabled(this.root, true);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const center = v3Add(mid, v3Scale(this.right, side * (W / 2 + 1.2) * this.scale));
      const node = makeNode(this.root, "Plaque" + i);
      const face = endingMat(this.glowBase, v4(0.22, 0.26, 0.4, 1));
      const trim = endingMat(this.glowBase, C.gilt);
      const fillMat = endingMat(this.glowBase, C.sky);
      makePart(node, "Face", "box", face, v3(0, 0, -0.05), v3(W, H, 0.1));
      const t = 0.22;
      makePart(node, "TrimT", "box", trim, v3(0, H / 2, 0), v3(W + t, t, 0.2));
      makePart(node, "TrimB", "box", trim, v3(0, -H / 2, 0), v3(W + t, t, 0.2));
      makePart(node, "TrimL", "box", trim, v3(-W / 2, 0, 0), v3(t, H + t, 0.2));
      makePart(node, "TrimR", "box", trim, v3(W / 2, 0, 0), v3(t, H + t, 0.2));
      const fill = makePart(node, "Dwell", "box", fillMat, v3(-W / 2, -H / 2 + 0.55, 0.12), v3(0.01, 0.28, 0.1));
      const text = makeTextNode(node, "Label", labels[i], { size: 40, width: W - 1, height: H - 1.6, color: C.gesso, font: this.font });
      setPartPose(text.obj, v3(0, 0.3, 0.2));
      this.plaques.push({
        root: node,
        fill: fill,
        text: text.text,
        mats: [face, trim, fillMat],
        fillMat: fillMat,
        center: center,
        dwell: 0,
        ax: this.right,
        ay: this.up,
        az: v3(0, 0, 1),
      });
    }
    this.layout(input);
  }

  private layout(input: EndingInputSnapshot): void {
    for (const p of this.plaques) {
      // Each plaque faces the camera; the hit test uses the same axes the plaque is drawn with
      // (lookAt: local +Z = toCam, +Y ~ up, +X = up x toCam = the viewer's right).
      const toCam = v3Norm(v3Sub(input.cameraPos, p.center));
      let ax = v3Cross(this.up, toCam);
      if (v3Len(ax) < 1e-4) ax = this.right;
      ax = v3Norm(ax);
      p.ax = ax;
      p.az = toCam;
      p.ay = v3Norm(v3Cross(toCam, ax));
      setPartPose(p.root, p.center, v3(this.scale, this.scale, this.scale), quatLookAt(toCam, p.ay), true);
    }
  }

  hide(): void {
    for (const p of this.plaques) {
      for (const m of p.mats) forgetGlow(m);
      safeDestroy(p.root);
    }
    this.plaques.length = 0;
    this.shown = false;
    setPartEnabled(this.root, false);
  }

  /** Is world point `p` over plaque `pl`: inside its face and within DEPTH_CM of its plane? */
  private over(p: vec3, pl: Plaque): boolean {
    const d = v3Sub(p, pl.center);
    const x = v3Dot(d, pl.ax);
    const y = v3Dot(d, pl.ay);
    const depth = v3Dot(d, pl.az);
    const hw = (EndingChoiceRig.WIDTH / 2 + 0.8) * this.scale;
    const hh = (EndingChoiceRig.HEIGHT / 2 + 0.8) * this.scale;
    return Math.abs(x) <= hw && Math.abs(y) <= hh && Math.abs(depth) <= EndingChoiceRig.DEPTH_CM * this.scale;
  }

  /** Tests / debug: the world centre of plaque 0 ("Read again") or 1 ("Close the book"). */
  getPlaqueCenter(i: number): vec3 | null {
    const p = this.plaques[i];
    return p ? p.center : null;
  }

  /** Returns the chosen action once, else null. */
  update(dt: number, input: EndingInputSnapshot): "replay" | "close" | null {
    if (!this.shown || this.latched) return null;
    this.fade = Math.min(1, this.fade + dt * 2);
    this.layout(input);
    const C = ENDING_COLORS;
    let result: "replay" | "close" | null = null;
    for (let i = 0; i < this.plaques.length; i++) {
      const p = this.plaques[i];
      let hovered = false;
      for (const h of input.hoverPoints) {
        if (this.over(h, p)) {
          hovered = true;
          break;
        }
      }
      const tapped = !!(input.pinchJustStarted && input.pinchPoint && this.over(input.pinchPoint, p));
      p.dwell = hovered ? p.dwell + dt : Math.max(0, p.dwell - dt * 2);
      const frac = clamp01(p.dwell / EndingChoiceRig.DWELL_SEC);
      setPartPose(p.fill, v3(-EndingChoiceRig.WIDTH / 2 + (EndingChoiceRig.WIDTH * frac) / 2, -EndingChoiceRig.HEIGHT / 2 + 0.55, 0.12), v3(Math.max(0.01, EndingChoiceRig.WIDTH * frac), 0.28, 0.1));
      setGlowK(p.fillMat, C.sky, this.fade * (hovered ? 1 : 0.4));
      setGlowK(p.mats[1], C.gilt, this.fade * (hovered ? 1 : 0.7));
      setGlowK(p.mats[0], v4(0.22, 0.26, 0.4, 1), this.fade * (hovered ? 1.2 : 0.8));
      setTextColor(p.text, C.gesso, this.fade);
      if (!result && (tapped || p.dwell >= EndingChoiceRig.DWELL_SEC)) {
        result = i === 0 ? "replay" : "close";
      }
    }
    if (result) this.latched = true;
    return result;
  }

  dispose(): void {
    this.hide();
    safeDestroy(this.root);
    this.root = null;
  }
}

// Re-exported for plugins that tint materials directly.
export { dim, setGlow, setGlowK };
