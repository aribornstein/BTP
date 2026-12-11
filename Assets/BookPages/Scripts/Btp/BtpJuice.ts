/**
 * BtpJuice: tactile micro-motion (hover lift, pinch squeeze, snap pulse, blocked rubber-band)
 * as ADDITIVE per-object deltas. World units are cm (4 mm = 0.4 cm).
 *
 * Never fights a spread's base pose: call release() BEFORE the spread updates (it removes exactly
 * the delta applied last frame), then update(dt) AFTER it (adds the new delta on top). Nothing
 * accumulates, so a view that rewrites its transform every frame, or never does, both stay exact.
 */
import { glowMaterial, meshObject, overlay, setGlowK, unitRing } from "./BtpPrims";

const HOVER_LIFT_CM = 0.4;
const HOVER_BREATH = 1.03;
const PINCH_S = 0.14;
const SNAP_S = 0.22;
const SNAP_PEAK = 1.12;
const BLOCK_S = 0.26;
const BLOCK_AMP_CM = 0.55;
const RING_COLOR = new vec4(1.0, 0.76, 0.4, 1);

interface Juice {
  obj: SceneObject;
  hover: number; // 0..1 eased
  hoverGoal: number;
  pinchT: number; // seconds elapsed, -1 idle
  snapT: number;
  blockT: number;
  dirX: number;
  dirZ: number;
  appliedPos: vec3 | null;
  appliedScale: vec3 | null;
}

interface Ring {
  obj: SceneObject;
  mat: Material | null;
  t: number;
}

/** Spread II's mirror, bird and apple objects (and children) are never transformed. */
const SPREAD2_EXCLUDE = /^(?!.*shard).*(mirror|bird|apple)/i;

export class BtpJuice {
  private items: Juice[] = [];
  private hovered: Juice | null = null;
  private rings: Ring[] = [];
  private ringMesh: RenderMesh | null = null;

  private root: SceneObject | null;
  private glowBase: Material | null;

  constructor(root: SceneObject | null = null, glowBase: Material | null = null) {
    this.root = root;
    this.glowBase = glowBase;
  }

  /** Nearest renderable object under `root` within maxCm of a world point (null if none). */
  pick(root: SceneObject, point: vec3, maxCm: number, skip?: (o: SceneObject) => boolean): SceneObject | null {
    let best: SceneObject | null = null;
    let bestD = maxCm;
    const walk = (o: SceneObject): void => {
      if (!o.enabled) return;
      if (SPREAD2_EXCLUDE.test(o.name)) return; // spread II mirror / bird / apples are left alone
      if (skip && skip(o)) return;
      if (o.getComponent("Component.RenderMeshVisual")) {
        const d = o.getTransform().getWorldPosition().distance(point);
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      for (let i = 0; i < o.getChildrenCount(); i++) walk(o.getChild(i));
    };
    walk(root);
    return best;
  }

  setHovered(target: SceneObject | null): void {
    const next = target ? this.get(target) : null;
    if (next === this.hovered) return;
    if (this.hovered) this.hovered.hoverGoal = 0;
    this.hovered = next;
    if (next) next.hoverGoal = 1;
  }

  /** Crisp squeeze 0.94 -> 1.04 -> 1.0 over 140 ms. */
  triggerPinch(target: SceneObject): void {
    this.get(target).pinchT = 0;
  }

  /** Elastic 1.12x pulse over 220 ms, optional glow ring, then onTick (audio tick). */
  triggerSnap(target: SceneObject, onTick?: () => void): void {
    this.get(target).snapT = 0;
    this.spawnRing(target);
    if (onTick) onTick();
  }

  /** Rubber-band 0.55 cm damped oscillation along (dirX, dirZ) over 260 ms. */
  triggerBlocked(target: SceneObject, dirX?: number, dirZ?: number): void {
    const j = this.get(target);
    let x = dirX === undefined ? 1 : dirX;
    let z = dirZ === undefined ? 0 : dirZ;
    const m = Math.sqrt(x * x + z * z);
    if (m < 1e-4) {
      x = 1;
      z = 0;
    } else {
      x /= m;
      z /= m;
    }
    j.dirX = x;
    j.dirZ = z;
    j.blockT = 0;
  }

  /** Removes last frame's applied delta. Call before the spread poses its props. */
  release(): void {
    for (const j of this.items) {
      if (!isNull(j.obj)) {
        const tr = j.obj.getTransform();
        if (j.appliedPos) tr.setWorldPosition(tr.getWorldPosition().sub(j.appliedPos));
        if (j.appliedScale) tr.setLocalScale(tr.getLocalScale().div(j.appliedScale));
      }
      j.appliedPos = null;
      j.appliedScale = null;
    }
  }

  /** Advances the springs and adds the new delta on top of the (already posed) base. */
  update(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const j = this.items[i];
      if (isNull(j.obj)) {
        if (this.hovered === j) this.hovered = null;
        this.items.splice(i, 1);
        continue;
      }
      j.hover += (j.hoverGoal - j.hover) * k;
      let s = 1 + (HOVER_BREATH - 1) * j.hover;
      let dy = HOVER_LIFT_CM * j.hover;
      let ox = 0;
      let oz = 0;
      if (j.pinchT >= 0) {
        j.pinchT += dt;
        const u = j.pinchT / PINCH_S;
        if (u >= 1) j.pinchT = -1;
        else s *= u < 0.4 ? 1 + (0.94 - 1) * (u / 0.4) : u < 0.7 ? 0.94 + 0.1 * ((u - 0.4) / 0.3) : 1.04 - 0.04 * ((u - 0.7) / 0.3);
      }
      if (j.snapT >= 0) {
        j.snapT += dt;
        const u = j.snapT / SNAP_S;
        if (u >= 1) j.snapT = -1;
        else s *= 1 + (SNAP_PEAK - 1) * Math.sin(u * Math.PI * 1.5) * Math.exp(-3 * u) * 1.9;
      }
      if (j.blockT >= 0) {
        j.blockT += dt;
        const u = j.blockT / BLOCK_S;
        if (u >= 1) j.blockT = -1;
        else {
          const a = BLOCK_AMP_CM * Math.exp(-4 * u) * Math.sin(u * Math.PI * 3);
          ox = j.dirX * a;
          oz = j.dirZ * a;
        }
      }
      const tr = j.obj.getTransform();
      const pos = new vec3(ox, dy, oz);
      const sc = new vec3(s, s, s);
      tr.setWorldPosition(tr.getWorldPosition().add(pos));
      tr.setLocalScale(tr.getLocalScale().mult(sc));
      j.appliedPos = pos;
      j.appliedScale = sc;
    }
    this.updateRings(dt);
  }

  clear(): void {
    this.release();
    this.items = [];
    this.hovered = null;
    for (const r of this.rings) if (!isNull(r.obj)) r.obj.destroy();
    this.rings = [];
  }

  destroy(): void {
    this.clear();
  }

  private get(obj: SceneObject): Juice {
    for (const j of this.items) if (j.obj === obj) return j;
    const j: Juice = { obj, hover: 0, hoverGoal: 0, pinchT: -1, snapT: -1, blockT: -1, dirX: 1, dirZ: 0, appliedPos: null, appliedScale: null };
    this.items.push(j);
    return j;
  }

  private spawnRing(target: SceneObject): void {
    if (!this.root || isNull(this.root)) return;
    if (!this.ringMesh) this.ringMesh = unitRing();
    const mat = glowMaterial(this.glowBase, RING_COLOR);
    const obj = meshObject("SnapRing", this.root, this.ringMesh, mat);
    overlay(obj);
    obj.getTransform().setWorldPosition(target.getTransform().getWorldPosition());
    this.rings.push({ obj, mat, t: 0 });
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const u = r.t / SNAP_S;
      if (u >= 1 || isNull(r.obj)) {
        if (!isNull(r.obj)) r.obj.destroy();
        this.rings.splice(i, 1);
        continue;
      }
      const rr = 0.8 + 1.6 * u;
      r.obj.getTransform().setWorldScale(new vec3(rr, 1, rr));
      setGlowK(r.mat, RING_COLOR, 0.9 * (1 - u) * (1 - u));
    }
  }
}
