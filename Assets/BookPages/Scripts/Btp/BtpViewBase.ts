/**
 * BtpViewBase — the plumbing every spread view shares (plain TS, not a @component):
 * prefab loading, glow materials it owns (released on destroy), "pieces" that pop in with a
 * staggered reveal, posing, and the nudge shake. A spread view extends it and implements the
 * story-specific parts of BtpSpreadView.
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import type { BtpDragView } from "./BtpSpreadTypes";
import { forgetGlow, glowMaterial, meshObject, paintProp, setGlow, setGlowK, unitQuad, WHITE_GLOW } from "./BtpPrims";
import { HOP_S, UNFOLD_S, carryTiltDeg, easeOutBack, hopPose, unfoldPose } from "./BtpMotion";

/** Jo's spread II-IV props (Assets/BookPages/3D_assets_2-4) are authored for a page this wide (cm). */
export const JO_PAGE_CM = 12;
/** Where every storyboard painting lies on the spread (book units), as in the storyboard. */
export const ART_RECT: [number, number, number, number] = [24, 19, 876, 577];

/** Brightness of the painted art on the additive display. */
export const ART_BRIGHTNESS = 0.62;

const mag = (r: number, g: number, b: number): vec4 => new vec4(r / 255, g / 255, b / 255, 1);
/** Diegetic Magritte palette: Sky, Gilt, Gesso, Vermilion. */
export const MAGRITTE = {
  SKY: mag(0x9c, 0xc4, 0xe6),
  GILT: mag(0xd9, 0xb2, 0x7a),
  GESSO: mag(0xf3, 0xed, 0xe1),
  VERMILION: mag(0xc8, 0x45, 0x2f),
};

/** A Magritte palette colour scaled by k (alpha stays 1). */
export function magritte(name: "SKY" | "GILT" | "GESSO" | "VERMILION", k = 1): vec4 {
  const c = MAGRITTE[name];
  return new vec4(c.x * k, c.y * k, c.z * k, 1);
}

/** First object named `name` under `o` (depth first), or null. */
export function findChild(o: SceneObject, name: string): SceneObject | null {
  if (o.name === name) return o;
  for (let i = 0; i < o.getChildrenCount(); i++) {
    const hit = findChild(o.getChild(i), name);
    if (hit) return hit;
  }
  return null;
}

let joLogged = false;

/**
 * Glow tints for Jo's textured materials, by material name. Her glTF shader has no emissive
 * texture, so a textured surface cannot glow in its own texture colour; the floor is tinted to
 * the material it names instead (brass glows gold, iron cool grey, ivory cream), and scene light
 * shows the texture itself. Keys are matched lower-case, first match wins.
 */
const JO_TEXTURE_TINTS: [string, vec3][] = [
  ["brass", new vec3(1.0, 0.68, 0.24)],
  ["night iron", new vec3(0.36, 0.42, 0.62)],
  ["iron", new vec3(0.48, 0.5, 0.56)],
  ["ivory", new vec3(1.0, 0.92, 0.76)],
  ["porcelain", new vec3(1.0, 0.95, 0.86)],
  ["limestone", new vec3(0.92, 0.84, 0.7)],
  ["silk", new vec3(0.22, 0.2, 0.2)],
  ["apple", new vec3(0.56, 0.86, 0.3)],
  ["leaf", new vec3(0.4, 0.7, 0.24)],
  ["enamel", new vec3(0.36, 0.6, 1.0)],
  ["sky", new vec3(0.55, 0.75, 1.0)],
  ["wax flame", new vec3(1.0, 0.6, 0.22)],
  ["atlas", new vec3(0.9, 0.85, 0.8)],
];


const joUnmatched: { [name: string]: boolean } = {};

function joTextureTint(name: string): vec3 {
  const key = (name || "").toLowerCase();
  for (const [k, c] of JO_TEXTURE_TINTS) if (key.indexOf(k) >= 0) return c;
  if (!joUnmatched[key]) {
    joUnmatched[key] = true;
    print("[BtpViewBase] no glow tint for textured material '" + name + "': add it to JO_TEXTURE_TINTS");
  }
  return new vec3(0.8, 0.78, 0.74);
}

/** Lit clones shared by every prop that uses the same source material at the same floor and
 *  tint (the two apples, say), and reused when a spread is visited again: fewer materials, and
 *  the batcher can merge them. Bounded by the props x their (floor, tint) pairs. */
const joLitCache = new Map<Material, Map<string, Material>>();

function readVec(pass: any, name: string): vec3 | null {
  try {
    const v = pass[name];
    if (v === undefined || v === null) return null;
    return new vec3(v.x, v.y, v.z);
  } catch (e) {
    return null;
  }
}

/**
 * Jo's props keep their own colours. Each material gets a light floor so nothing goes dark on
 * the additive display: an untextured surface glows in its own glTF base colour x `floor`; a
 * textured one in its material's tint x `floor` (see JO_TEXTURE_TINTS); and a surface Jo made
 * glow (sun, lamp, fire, ember) keeps her emissive wherever that is brighter.
 */
/** The book's face (Handelson Three) for all in-world text; set once by BtpBook.setFont. */
let bookFont: Font | null = null;
export function setBookFont(font: Font): void {
  bookFont = font;
}
export function applyBookFont(t: Text): void {
  if (bookFont) t.font = bookFont;
}

export function lightJoProp(obj: SceneObject, floor: number, tint?: vec3): void {
  const visit = (o: SceneObject) => {
    const rmvs = o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[];
    for (const rmv of rmvs) {
      const n = rmv.getMaterialsCount();
      const clones: Material[] = [];
      for (let i = 0; i < n; i++) {
        const src = rmv.getMaterial(i);
        if (!src) continue;
        let byFloor = joLitCache.get(src);
        if (!byFloor) {
          byFloor = new Map<string, Material>();
          joLitCache.set(src, byFloor);
        }
        const look = tint ? floor + "|" + tint.x.toFixed(3) + "," + tint.y.toFixed(3) + "," + tint.z.toFixed(3) : String(floor);
        const cached = byFloor.get(look);
        if (cached) {
          clones.push(cached);
          continue;
        }
        const m = src.clone();
        byFloor.set(look, m);
        const pass = m.mainPass as any;
        let textured = false;
        try {
          textured = !!pass.baseColorTexture;
        } catch (e) {
          // no texture input
        }
        const base = readVec(pass, "baseColorFactor") || readVec(pass, "baseColor") || new vec3(1, 1, 1);
        // A tinted textured prop (spread IV's generated ones): the room's light bleaches its texture
        // toward white, so the texture is drawn through its own hue (the tint, brightest channel
        // at 1). Dark iron stays dark, red trim reads red, stone reads warm; the glow underneath
        // stays low so it does not wash the pattern out.
        if (textured && tint) {
          try {
            const bc = pass.baseColorFactor;
            if (bc !== undefined && bc !== null) {
              const top = Math.max(tint.x, tint.y, tint.z, 1e-3);
              const h = new vec3(tint.x / top, tint.y / top, tint.z / top);
              pass.baseColorFactor = bc.w === undefined
                ? new vec3(bc.x * h.x, bc.y * h.y, bc.z * h.z)
                : new vec4(bc.x * h.x, bc.y * h.y, bc.z * h.z, bc.w);
            }
          } catch (e) {
            // no base colour factor on this shader
          }
        }
        const colour = textured ? tint || joTextureTint(src.name) : base;
        const own = readVec(pass, "emissiveFactor") || new vec3(0, 0, 0);
        const g = new vec3(
          Math.max(own.x, colour.x * floor),
          Math.max(own.y, colour.y * floor),
          Math.max(own.z, colour.z * floor),
        );
        let wrote = "none";
        for (const name of ["emissiveFactor", "emissive"]) {
          try {
            if (pass[name] === undefined) continue;
            pass[name] = g;
            wrote = name;
            break;
          } catch (e) {
            // this shader has no such input
          }
        }
        if (!joLogged) {
          joLogged = true;
          print("[BtpViewBase] Jo prop light input: " + wrote + " (" + src.name + ", textured " + textured + ")");
        }
        clones.push(m);
      }
      if (clones.length === 0) continue;
      rmv.clearMaterials();
      for (const m of clones) rmv.addMaterial(m);
    }
    for (let c = 0; c < o.getChildrenCount(); c++) visit(o.getChild(c));
  };
  try {
    visit(obj);
  } catch (e) {
    print("[BtpViewBase] Jo prop light failed: " + e);
  }
}

export interface Piece {
  obj: SceneObject;
  tr: Transform;
  /** Seconds after the reveal starts before this piece pops in. */
  delay: number;
  /** Seconds left of a step-bounce hop (0 = resting). */
  hop?: number;
  /** Set once the piece is placed through pose(), which is where a hop is drawn. */
  posed?: boolean;
}

/** How high a step-bounce hop lifts a prop (cm, x prop scale). */
const HOP_CM = 1.6;
/** A step bounce finds the prop within this distance (cm, x prop scale) of the step's spark. */
const HOP_REACH_CM = 9;

const NUDGE_S = 0.45;

export function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

export abstract class BtpViewBase {
  protected root: SceneObject;
  protected frame: BtpBookFrame | null = null;
  protected built = false;
  protected reveal = 0;
  protected time = 0;
  /** True on the first update after a (re)frame: poses jump instead of easing. */
  protected snapNext = true;
  /** True on the first update after a tracking repose(): static parts follow the frame, eases keep easing. */
  private relayoutNext = false;
  private glowBase: Material | null;
  private mats: (Material | null)[] = [];
  private shakes: { [key: string]: number } = {};
  /** Every piece made by piece(), for the step bounce to choose from. */
  private pieces: Piece[] = [];
  /** This frame's dt (set by tick()). */
  private frameDt = 0;
  /** Per carried object: its last position and its smoothed lean (carry feel). */
  private carries: { [key: string]: { last: vec3 | null; lean: vec3 } } = {};
  /** Any nudge still running (the per-frame countdown is skipped when none is). */
  private shaking = false;
  private logPrefix: string;

  protected constructor(parent: SceneObject, glowBase: Material | null, name: string) {
    this.glowBase = glowBase;
    this.logPrefix = "[" + name + "] ";
    this.root = global.scene.createSceneObject(name);
    this.root.setParent(parent);
  }

  /** requireAsset needs a literal path (resolved at build time), hence the thunk. */
  protected loadPrefab(load: () => Asset): ObjectPrefab | null {
    try {
      const a = load() as any;
      if (a && typeof a.instantiate === "function") return a as ObjectPrefab;
      print(this.logPrefix + "a prop did not load as a prefab");
    } catch (e) {
      print(this.logPrefix + "missing prop: " + e);
    }
    return null;
  }

  /** A generated prop under `parent`, repainted with a light floor (see paintProp). */
  protected prop(prefab: ObjectPrefab | null, parent: SceneObject, tint: vec4, glowFloor: number): SceneObject | null {
    if (!prefab) return null;
    try {
      const obj = prefab.instantiate(parent);
      paintProp(obj, tint, glowFloor);
      return obj;
    } catch (e) {
      print(this.logPrefix + "prop failed: " + e);
      return null;
    }
  }

  /** One of Jo's props under `parent`, in her colours with a light floor. */
  protected joProp(prefab: ObjectPrefab | null, parent: SceneObject, floor = 0.35, tint?: vec3): SceneObject | null {
    if (!prefab) return null;
    try {
      const obj = prefab.instantiate(parent);
      lightJoProp(obj, floor, tint);
      return obj;
    } catch (e) {
      print(this.logPrefix + "prop failed: " + e);
      return null;
    }
  }

  /** Scale for Jo's props on this book (she authored them for a JO_PAGE_CM page), popped up. */
  protected joScale(f: BtpBookFrame): number {
    return (f.paperPageCm / JO_PAGE_CM) * f.popUp;
  }

  /** Standing on the page, front (+Z) toward the reader, up along the page normal. */
  protected standing(f: BtpBookFrame): quat {
    return quat.lookAt(f.towardReader, f.normal);
  }

  private pageArtMat: Material | null = null;
  private pageArtTr: Transform | null = null;

  /** The spread's painting (a texture on the shared additive page material), under everything. */
  protected buildPageArt(tex: () => Asset, clean?: () => Asset): void {
    const m = this.art(() => requireAsset("../../Materials/BtpPageArt.mat"));
    if (!m) return;
    try {
      // The 3D props stand in for the painted subjects: prefer the "clean plate" (props painted out) when present.
      let t: Asset | null = null;
      if (clean) {
        try { t = clean(); } catch (e) { t = null; }
      }
      m.mainPass.baseTex = (t || tex()) as Texture;
      this.pageArtMat = m;
      this.pageArtTr = meshObject("PageArt", this.root, unitQuad(), m).getTransform();
    } catch (e) {
      print(this.logPrefix + "missing painting: " + e);
    }
  }

  /** Lay the painting on the pages (optionally carried by `tip`), fading in with the reveal. */
  protected layoutPageArt(f: BtpBookFrame, brightness: number, tip?: (p: vec3) => vec3, q?: quat): void {
    const tr = this.pageArtTr;
    if (!tr) return;
    const [x0, y0, x1, y1] = ART_RECT;
    const flat = quat.lookAt(f.towardReader, f.normal);
    const at = f.toWorld((x0 + x1) / 2, (y0 + y1) / 2, 0.03 * f.propScale);
    tr.setWorldPosition(tip ? tip(at) : at);
    tr.setWorldRotation(q ? q.multiply(flat) : flat);
    // Local +X must run with book x (left -> right), or the painting would be mirrored.
    const xSign = flat.multiplyVec3(vec3.right()).dot(f.right) >= 0 ? 1 : -1;
    tr.setWorldScale(new vec3(xSign * (x1 - x0) * f.cmPerUnitX, 1, (y1 - y0) * f.cmPerUnitY));
    const k = Math.min(1, Math.max(0, this.reveal / 1.2)) * Math.max(brightness, ART_BRIGHTNESS);
    setGlowK(this.pageArtMat, WHITE_GLOW, k);
  }

  /** A glow material owned by this view (its cached tint is released on destroy). */
  protected glow(color: vec4): Material | null {
    const m = glowMaterial(this.glowBase, color);
    this.mats.push(m);
    return m;
  }

  /**
   * A painting in light: a clone (owned by this view) of an additive textured material asset,
   * loaded by literal path (thunk). Null, with a log line, if the asset is missing.
   */
  protected art(load: () => Asset): Material | null {
    try {
      const m = (load() as Material).clone();
      this.mats.push(m);
      return m;
    } catch (e) {
      print(this.logPrefix + "missing page art: " + e);
      return null;
    }
  }

  protected piece(name: string, parent: SceneObject, delay: number): Piece {
    const obj = global.scene.createSceneObject(name);
    obj.setParent(parent);
    const p: Piece = { obj, tr: obj.getTransform(), delay };
    this.pieces.push(p);
    return p;
  }

  /** 0 -> ~1 (with overshoot) as a piece pops in. */
  protected revealK(p: { delay: number }): number {
    return easeOutBack((this.reveal - p.delay) / 0.55);
  }

  /** The action id the hand is holding and moving right now, or null. A held value is shown
   *  exactly where the hand puts it (no ease on top of the pointer filter); it glides again once
   *  the drag ends (a detent or release). */
  protected heldId(drag: BtpDragView | null): string | null {
    return drag && drag.moved ? drag.id : null;
  }

  /** True while anything is still popping in, or right after a re-frame: static parts must be posed.
   *  The latest piece starts unfolding at 0.6 s; the window covers its whole unfold, with margin. */
  protected get layoutDirty(): boolean {
    return this.snapNext || this.relayoutNext || this.reveal < 0.85 + UNFOLD_S || this.hopping;
  }

  /**
   * Place a piece. While the spread opens it unfolds out of the page like a pop-up: hinged at its
   * base on the page's left-right axis, it swings up from lying flat (away from the reader), past
   * upright, and settles, growing in as it rises.
   */
  protected pose(p: Piece, pos: vec3, rot: quat, scale: number): void {
    const { foldDeg, size } = unfoldPose(this.reveal - p.delay);
    p.posed = true;
    const f = this.frame;
    // A step bounce: up off the page, squashed and stretched along the piece's own up.
    const hop = p.hop ? hopPose(HOP_S - p.hop) : null;
    if (hop && f) pos = pos.add(f.normal.uniformScale(hop.lift * HOP_CM * f.propScale));
    p.tr.setWorldPosition(pos);
    if (foldDeg !== 0 && f) {
      // Which way round the hinge lays the piece's up onto the far side of the page.
      const away = f.right.cross(f.normal).dot(f.towardReader) < 0 ? 1 : -1;
      p.tr.setWorldRotation(quat.angleAxis(away * foldDeg * (Math.PI / 180), f.right).multiply(rot));
    } else {
      p.tr.setWorldRotation(rot);
    }
    const k = Math.max(0.0001, scale * size);
    if (hop && hop.stretch !== 1) {
      const side = k / Math.sqrt(hop.stretch);
      p.tr.setWorldScale(new vec3(side, k * hop.stretch, side));
    } else {
      p.tr.setWorldScale(vec3.one().uniformScale(k));
    }
  }

  /** True while any piece is mid-hop (static parts must be re-posed to draw it). */
  private get hopping(): boolean {
    for (const p of this.pieces) if (p.hop && p.hop > 0) return true;
    return false;
  }

  /**
   * A step was completed at `world` (the spark's source): the posed piece nearest it hops. Does
   * nothing when no piece is near enough (the step's prop is not a pose()d piece).
   */
  bounceNear(world: vec3): void {
    const f = this.frame;
    if (!f) return;
    let best: Piece | null = null;
    let bestD = HOP_REACH_CM * f.propScale;
    for (const p of this.pieces) {
      if (!p.posed || !p.obj.enabled) continue;
      const d = p.tr.getWorldPosition().distance(world);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) best.hop = HOP_S;
  }

  /**
   * Carry feel: the lean to put on a carried object this frame (multiply it onto its rotation).
   * It leans into its motion, sways a little while held, and eases back upright when let go.
   * `key` names the object (one smoothed lean each); `pos` is where it is drawn this frame. Call
   * once per frame per object, after tick().
   */
  protected carryLean(key: string, pos: vec3, carrying: boolean): quat {
    const f = this.frame;
    const dt = this.frameDt;
    if (!f) return quat.quatIdentity();
    let c = this.carries[key];
    if (!c) c = this.carries[key] = { last: null, lean: vec3.zero() };
    // Page-plane velocity (cm/s) while carried; nothing when let go, so it settles upright.
    let want = vec3.zero();
    if (carrying && c.last && dt > 1e-4) {
      const v = pos.sub(c.last).uniformScale(1 / dt);
      const flat = v.sub(f.normal.uniformScale(v.dot(f.normal)));
      want = flat;
    }
    c.last = carrying ? pos : null;
    c.lean = vec3.lerp(c.lean, want, 1 - Math.exp(-8 * dt));
    const speed = c.lean.length;
    let q = quat.quatIdentity();
    if (speed > 1e-3) {
      // Lean the top forward, into the motion: about the axis across it.
      const axis = f.normal.cross(c.lean.uniformScale(1 / speed));
      q = quat.angleAxis(carryTiltDeg(speed) * (Math.PI / 180), axis);
    }
    if (carrying) {
      // A gentle sway while held, as if hanging from the pinch.
      const sway = Math.sin(this.time * 3.1) * 5 * (Math.PI / 180);
      q = quat.angleAxis(sway, f.towardReader).multiply(q);
    }
    return q;
  }

  /** A short shake on the keyed part (the engine refused, or a drop was refused). */
  nudge(key: string): void {
    this.shakes[key] = NUDGE_S;
    this.shaking = true;
  }

  protected shake(key: string, amp: number): number {
    const left = this.shakes[key] || 0;
    return left > 0 ? Math.sin(this.time * 55) * amp * (left / NUDGE_S) : 0;
  }

  /** Advance clocks; returns whether this update should snap. Call first in update(). */
  protected tick(dt: number): boolean {
    this.time += dt;
    this.reveal += dt;
    this.frameDt = dt;
    for (const p of this.pieces) if (p.hop) p.hop = Math.max(0, p.hop - dt);
    if (this.shaking) {
      let any = false;
      for (const k in this.shakes) {
        const left = Math.max(0, this.shakes[k] - dt);
        this.shakes[k] = left;
        if (left > 0) any = true;
      }
      this.shaking = any;
    }
    const snap = this.snapNext;
    return snap;
  }

  /** Call last in update(): the snap has been used. */
  protected tock(): void {
    this.snapNext = false;
    this.relayoutNext = false;
  }

  place(frame: BtpBookFrame): void {
    this.frame = frame;
    if (!this.built) {
      this.build();
      this.built = true;
      this.reveal = 0;
    }
    // A re-framed book moves everything: snap to the new poses, never fly across the room.
    this.snapNext = true;
    this.root.enabled = true;
  }

  /**
   * Continuous tracking nudged the book: follow the new frame on the next update (static parts
   * re-posed) without snapping in-flight eases or touching visibility. Unbuilt views fall back to place().
   */
  repose(frame: BtpBookFrame): void {
    if (!this.built) {
      this.place(frame);
      return;
    }
    this.frame = frame;
    this.relayoutNext = true;
  }

  setVisible(on: boolean): void {
    this.root.enabled = on;
  }

  /** Clear shared clocks; subclasses reset their own smoothed state then call this. */
  reset(): void {
    this.reveal = 0;
    this.shakes = {};
    this.carries = {};
    for (const p of this.pieces) p.hop = 0;
    this.snapNext = true;
  }

  destroy(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.root.destroy();
  }

  protected abstract build(): void;
}
