/**
 * BtpViewBase — the plumbing every spread view shares (plain TS, not a @component):
 * prefab loading, glow materials it owns (released on destroy), "pieces" that pop in with a
 * staggered reveal, posing, and the nudge shake. A spread view extends it and implements the
 * story-specific parts of BtpSpreadView.
 * Must not: read input, touch UI, or change engine state.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { forgetGlow, glowMaterial, paintProp } from "./BtpPrims";

export interface Piece {
  obj: SceneObject;
  tr: Transform;
  /** Seconds after the reveal starts before this piece pops in. */
  delay: number;
}

const NUDGE_S = 0.45;

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.min(1, Math.max(0, t));
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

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
  private glowBase: Material | null;
  private mats: (Material | null)[] = [];
  private shakes: { [key: string]: number } = {};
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
    return { obj, tr: obj.getTransform(), delay };
  }

  /** 0 -> ~1 (with overshoot) as a piece pops in. */
  protected revealK(p: { delay: number }): number {
    return easeOutBack((this.reveal - p.delay) / 0.55);
  }

  /** True while anything is still popping in, or right after a re-frame: static parts must be posed. */
  protected get layoutDirty(): boolean {
    return this.snapNext || this.reveal < 1.6;
  }

  protected pose(p: Piece, pos: vec3, rot: quat, scale: number): void {
    const kr = this.revealK(p);
    p.tr.setWorldPosition(pos);
    p.tr.setWorldRotation(rot);
    p.tr.setWorldScale(vec3.one().uniformScale(Math.max(0.0001, scale * kr)));
  }

  /** A short shake on the keyed part (the engine refused, or a drop was refused). */
  nudge(key: string): void {
    this.shakes[key] = NUDGE_S;
  }

  protected shake(key: string, amp: number): number {
    const left = this.shakes[key] || 0;
    return left > 0 ? Math.sin(this.time * 55) * amp * (left / NUDGE_S) : 0;
  }

  /** Advance clocks; returns whether this update should snap. Call first in update(). */
  protected tick(dt: number): boolean {
    this.time += dt;
    this.reveal += dt;
    for (const k of Object.keys(this.shakes)) this.shakes[k] = Math.max(0, this.shakes[k] - dt);
    const snap = this.snapNext;
    return snap;
  }

  /** Call last in update(): the snap has been used. */
  protected tock(): void {
    this.snapNext = false;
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

  setVisible(on: boolean): void {
    this.root.enabled = on;
  }

  /** Clear shared clocks; subclasses reset their own smoothed state then call this. */
  reset(): void {
    this.reveal = 0;
    this.shakes = {};
    this.snapNext = true;
  }

  destroy(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats = [];
    this.root.destroy();
  }

  protected abstract build(): void;
}
