/**
 * BtpJuice: tactile micro-motion (hover lift, pinch squeeze, snap pulse, blocked rubber-band)
 * as ADDITIVE per-object deltas. World units are cm (5 mm = 0.5 cm).
 *
 * Never fights a spread's base pose: call release() BEFORE the spread updates (it removes exactly
 * the delta applied last frame), then update(dt) AFTER it (adds the new delta on top). Nothing
 * accumulates, so a view that rewrites its transform every frame, or never does, both stay exact.
 * An idle object (no hover, no animation) is not touched at all, so there is no float drift.
 */
import { glowMaterial, meshObject, overlay, setGlowK, unitRing } from "./BtpPrims";

const HOVER_LIFT_CM = 0.5;
const HOVER_BREATH = 1.035;
const PINCH_S = 0.18;
const SNAP_S = 0.3;
const SNAP_PEAK = 1.12;
const BLOCK_S = 0.3;
const BLOCK_AMP_CM = 0.55;
const RING_S = 0.5;
/** Ring diameters in cm (the unit ring has diameter 1). */
const RING_D0_CM = 1.4;
const RING_D1_CM = 4.2;
/** Largest step the springs integrate (a hitch must not fling a prop). */
const MAX_DT = 0.05;
/** Peak of sin(2.2*pi*u) * exp(-3.2u): the snap pulse really reaches SNAP_PEAK. */
const SNAP_NORM = 0.53;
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
  /** Delta applied last frame (valid only when `has`). */
  has: boolean;
  apX: number;
  apY: number;
  apZ: number;
  apS: number;
}

interface Ring {
  obj: SceneObject;
  mat: Material | null;
  t: number;
}

/** Spread II's mirror, bird and apple objects (and children) are never transformed. */
const SPREAD2_EXCLUDE = /^(?!.*shard).*(mirror|bird|apple)/i;
/** The page, the frame and every other effect module's objects are never picked or moved. */
const FX_EXCLUDE = /snapring|shadow|portal|lightrig|opening|pivot|bowler|skybird|page|book|frame|touch|ghost|cue|smoke|guide|readout|hinge/i;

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
    if (!root || isNull(root) || !point) return null;
    let best: SceneObject | null = null;
    let bestD = maxCm;
    const walk = (o: SceneObject): void => {
      if (!o.enabled) return;
      if (SPREAD2_EXCLUDE.test(o.name) || FX_EXCLUDE.test(o.name)) return; // left alone, children too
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
    const next = target && !isNull(target) ? this.get(target) : null;
    if (next === this.hovered) return;
    if (this.hovered) this.hovered.hoverGoal = 0;
    this.hovered = next;
    if (next) next.hoverGoal = 1;
  }

  /** Crisp squeeze 0.94 -> 1.04 -> 1.0 over 180 ms. */
  triggerPinch(target: SceneObject): void {
    if (!target || isNull(target)) return;
    this.get(target).pinchT = 0;
  }

  /** Elastic 1.12x pulse over 300 ms, glow ring, then onTick (audio tick; always called). */
  triggerSnap(target: SceneObject, onTick?: () => void): void {
    if (target && !isNull(target)) {
      this.get(target).snapT = 0;
      this.spawnRing(target);
    }
    if (onTick) onTick();
  }

  /** Rubber-band 0.55 cm damped oscillation along (dirX, dirZ) over 300 ms. */
  triggerBlocked(target: SceneObject, dirX?: number, dirZ?: number): void {
    if (!target || isNull(target)) return;
    const j = this.get(target);
    let x = dirX === undefined || !isFinite(dirX) ? 1 : dirX;
    let z = dirZ === undefined || !isFinite(dirZ) ? 0 : dirZ;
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
      if (j.has && !isNull(j.obj)) {
        const tr = j.obj.getTransform();
        const p = tr.getWorldPosition();
        tr.setWorldPosition(new vec3(p.x - j.apX, p.y - j.apY, p.z - j.apZ));
        const l = tr.getLocalScale();
        tr.setLocalScale(new vec3(l.x / j.apS, l.y / j.apS, l.z / j.apS));
      }
      j.has = false;
    }
  }

  /** Advances the springs and adds the new delta on top of the (already posed) base. */
  update(dt: number): void {
    dt = isFinite(dt) ? Math.min(Math.max(dt, 0), MAX_DT) : 0;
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
      const dy = HOVER_LIFT_CM * j.hover;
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
        else s *= 1 + ((SNAP_PEAK - 1) * Math.sin(u * Math.PI * 2.2) * Math.exp(-3.2 * u)) / SNAP_NORM;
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
      if (!isFinite(s) || s <= 0.05 || !isFinite(ox + oz + dy)) continue;
      if (Math.abs(s - 1) < 1e-4 && Math.abs(dy) < 1e-4 && ox === 0 && oz === 0) continue; // idle: untouched
      const tr = j.obj.getTransform();
      const p = tr.getWorldPosition();
      tr.setWorldPosition(new vec3(p.x + ox, p.y + dy, p.z + oz));
      const l = tr.getLocalScale();
      tr.setLocalScale(new vec3(l.x * s, l.y * s, l.z * s));
      j.has = true;
      j.apX = ox;
      j.apY = dy;
      j.apZ = oz;
      j.apS = s;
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
    const j: Juice = { obj, hover: 0, hoverGoal: 0, pinchT: -1, snapT: -1, blockT: -1, dirX: 1, dirZ: 0, has: false, apX: 0, apY: 0, apZ: 0, apS: 1 };
    this.items.push(j);
    return j;
  }

  private spawnRing(target: SceneObject): void {
    if (!this.root || isNull(this.root)) return;
    if (!this.glowBase) return; // without the glow material a ring would draw opaque
    if (!this.ringMesh) this.ringMesh = unitRing();
    const mat = glowMaterial(this.glowBase, RING_COLOR);
    if (!mat) return;
    const obj = meshObject("SnapRing", this.root, this.ringMesh, mat);
    overlay(obj);
    const p = target.getTransform().getWorldPosition();
    obj.getTransform().setWorldPosition(new vec3(p.x, p.y + 0.15, p.z));
    obj.getTransform().setWorldScale(new vec3(RING_D0_CM, 1, RING_D0_CM));
    this.rings.push({ obj, mat, t: 0 });
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const u = r.t / RING_S;
      if (u >= 1 || isNull(r.obj)) {
        if (!isNull(r.obj)) r.obj.destroy();
        this.rings.splice(i, 1);
        continue;
      }
      const e = 1 - (1 - u) * (1 - u);
      const rr = RING_D0_CM + (RING_D1_CM - RING_D0_CM) * e;
      r.obj.getTransform().setWorldScale(new vec3(rr, 1, rr));
      setGlowK(r.mat, RING_COLOR, (1 - u) * (1 - u));
    }
  }
}
