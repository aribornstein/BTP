/**
 * BookPagesEffectPlacer — plain-TS helper (NOT a @component).
 *
 * Owns: the target world poses of the FirePageEffect and IcePageEffect SceneObjects
 *   (scene-root, world-space, effect origin at its base). Snaps + enables each effect on its
 *   first placement, then smoothly lerps position / slerps rotation toward re-detected targets.
 * Expects: Main to construct it in OnStart with the two effect SceneObjects, the camera
 *   Transform (nullable), and callbacks; Main drives update(dt) from its UpdateEvent.
 * Must not: build UI, play audio itself (it only fires callbacks), create scene objects,
 *   or call into the effects' scripts. The constructor only stores references.
 */

import { BookPagesWorldHit } from "./BookPagesSceneContracts";

export interface BookPagesPlacerCallbacks {
  /** Fired once, the first time the fire effect is enabled (Main starts the fire loop). */
  onFireShown: () => void;
  /** Fired on EVERY successful setTargets (Main plays the ice shimmer). */
  onIceShown: () => void;
}

const SETTLE_DIST_CM = 0.05;
/** |dot| threshold for ~0.1 degree rotation difference: cos(0.05 deg) ~= 1 - 3.8e-7. */
const SETTLE_ROT_DOT = 1 - 4e-7;
const MIN_SPEED = 1;
const MAX_SPEED = 20;
const DEFAULT_SPEED = 6;

class PlacedEffect {
  readonly obj: SceneObject | null;
  readonly transform: Transform | null;
  placed = false;
  settled = true;
  curPos: vec3 = vec3.zero();
  curRot: quat = quat.quatIdentity();
  targetPos: vec3 = vec3.zero();
  targetRot: quat = quat.quatIdentity();

  constructor(obj: SceneObject | null) {
    this.obj = obj && !isNull(obj) ? obj : null;
    this.transform = this.obj ? this.obj.getTransform() : null;
  }

  isValid(): boolean {
    return this.obj !== null && !isNull(this.obj) && this.transform !== null && !isNull(this.transform);
  }
}

export class BookPagesEffectPlacer {
  private fire: PlacedEffect;
  private ice: PlacedEffect;
  private cameraTransform: Transform | null;
  private callbacks: BookPagesPlacerCallbacks;
  private speed: number = DEFAULT_SPEED;
  private fireShownFired = false;

  constructor(
    fireEffect: SceneObject,
    iceEffect: SceneObject,
    cameraTransform: Transform | null,
    callbacks: BookPagesPlacerCallbacks
  ) {
    this.fire = new PlacedEffect(fireEffect);
    this.ice = new PlacedEffect(iceEffect);
    this.cameraTransform = cameraTransform && !isNull(cameraTransform) ? cameraTransform : null;
    this.callbacks = callbacks;
  }

  setSmoothing(speed: number): void {
    if (typeof speed !== "number" || !isFinite(speed)) {
      return;
    }
    this.speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
  }

  setTargets(fireHit: BookPagesWorldHit, iceHit: BookPagesWorldHit, surfaceOffsetCm: number): void {
    if (!fireHit || !iceHit) {
      return;
    }
    const offset = typeof surfaceOffsetCm === "number" && isFinite(surfaceOffsetCm) ? surfaceOffsetCm : 0;
    const firePlaced = this.applyTarget(this.fire, fireHit, offset, true);
    const icePlaced = this.applyTarget(this.ice, iceHit, offset, false);
    if (firePlaced || icePlaced) {
      this.safeCall(this.callbacks ? this.callbacks.onIceShown : null);
    }
  }

  update(dt: number): void {
    if (!(dt > 0)) {
      return;
    }
    const t = 1 - Math.exp(-this.speed * dt);
    this.step(this.fire, t);
    this.step(this.ice, t);
  }

  /** Uniform scale for both effects (1 = authored size). Applied immediately. */
  setEffectScale(scale: number): void {
    if (typeof scale !== "number" || !isFinite(scale) || scale <= 0) {
      return;
    }
    const s = vec3.one().uniformScale(scale);
    for (const e of [this.fire, this.ice]) {
      if (e.isValid()) {
        (e.transform as Transform).setWorldScale(s);
      }
    }
  }

  hideAll(): void {
    this.hide(this.fire);
    this.hide(this.ice);
  }

  hasPlacement(): boolean {
    return this.fire.placed || this.ice.placed;
  }

  // ---------------------------------------------------------------- internals

  private hide(e: PlacedEffect): void {
    e.placed = false;
    e.settled = true;
    if (e.obj && !isNull(e.obj)) {
      e.obj.enabled = false;
    }
  }

  /** Returns true when the effect was placed (snapped or retargeted). */
  private applyTarget(e: PlacedEffect, hit: BookPagesWorldHit, offset: number, isFire: boolean): boolean {
    if (!e.isValid() || !hit.position) {
      return false;
    }
    const tr = e.transform as Transform;
    const obj = e.obj as SceneObject;
    const up = this.safeNormal(hit.normal);
    const pos = hit.position.add(up.uniformScale(offset));
    const rot = quat.lookAt(this.computeForward(pos, up), up);

    e.targetPos = pos;
    e.targetRot = rot;

    if (!e.placed) {
      e.curPos = pos;
      e.curRot = rot;
      tr.setWorldPosition(pos);
      tr.setWorldRotation(rot);
      obj.enabled = true;
      e.placed = true;
      e.settled = true;
      if (isFire && !this.fireShownFired) {
        this.fireShownFired = true;
        this.safeCall(this.callbacks ? this.callbacks.onFireShown : null);
      }
    } else {
      if (!obj.enabled) {
        obj.enabled = true;
      }
      e.settled = false;
    }
    return true;
  }

  private step(e: PlacedEffect, t: number): void {
    if (!e.placed || e.settled || !e.isValid()) {
      return;
    }
    const tr = e.transform as Transform;
    const posClose = e.curPos.distanceSquared(e.targetPos) <= SETTLE_DIST_CM * SETTLE_DIST_CM;
    const dot = Math.abs(
      e.curRot.w * e.targetRot.w + e.curRot.x * e.targetRot.x + e.curRot.y * e.targetRot.y + e.curRot.z * e.targetRot.z
    );
    const rotClose = dot >= SETTLE_ROT_DOT;

    if (posClose && rotClose) {
      e.curPos = e.targetPos;
      e.curRot = e.targetRot;
      tr.setWorldPosition(e.curPos);
      tr.setWorldRotation(e.curRot);
      e.settled = true;
      return;
    }

    if (!posClose) {
      e.curPos = vec3.lerp(e.curPos, e.targetPos, t);
      tr.setWorldPosition(e.curPos);
    }
    if (!rotClose) {
      e.curRot = quat.slerp(e.curRot, e.targetRot, t);
      tr.setWorldRotation(e.curRot);
    }
  }

  private safeNormal(n: vec3 | null | undefined): vec3 {
    if (!n) {
      return vec3.up();
    }
    const len = n.length;
    if (!(len > 1e-4) || !isFinite(len)) {
      return vec3.up();
    }
    return n.uniformScale(1 / len);
  }

  /** Direction toward the camera projected onto the page plane; any perpendicular if degenerate. */
  private computeForward(pos: vec3, up: vec3): vec3 {
    if (this.cameraTransform && !isNull(this.cameraTransform)) {
      const toCam = this.cameraTransform.getWorldPosition().sub(pos);
      const projected = toCam.sub(up.uniformScale(toCam.dot(up)));
      if (projected.length > 1e-3) {
        return projected.normalize();
      }
    }
    const ref = Math.abs(up.y) < 0.9 ? vec3.up() : vec3.right();
    const perp = up.cross(ref);
    return perp.length > 1e-4 ? perp.normalize() : vec3.forward();
  }

  private safeCall(fn: (() => void) | null | undefined): void {
    if (typeof fn !== "function") {
      return;
    }
    try {
      fn();
    } catch (err) {
      print("[BookPagesEffectPlacer] callback error: " + err);
    }
  }
}
