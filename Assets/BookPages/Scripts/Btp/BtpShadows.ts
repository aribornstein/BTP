/**
 * BtpShadows - Magritte "negative" shadows: under each prop a warm amber-gold light pool lies on the
 * page, and a dark unlit hole sits offset away from the sun (the shadow that glows, the light that
 * is dark). Pool y +0.03 cm, hole y +0.05 cm. Follows props as they drag or lift; the hole drifts
 * opposite the sun, and grows/softens (dimmer) with height. No custom shaders: unitQuad/unitRing
 * meshes and tinted clones of the existing glow base material.
 */
import { SPREAD_LIGHTS } from "./BtpLightRig";
import type { Level } from "./BtpEngine";
import { glowMaterial, meshObject, unitQuad, unitRing } from "./BtpPrims";

const POOL_Y = 0.03;
const HOLE_Y = 0.05;
const POOL_COLOR = new vec4(1.0, 0.72, 0.28, 1);
const HOLE_COLOR = new vec4(0.0, 0.0, 0.0, 1);
const PROP_NAME = /prop|statue|cage|door|orb|key|clock|bird|apple|pipe|candle|mirror|lamp/i;

interface ShadowEntry {
  prop: SceneObject;
  radius: number;
  pool: SceneObject;
  hole: SceneObject;
  poolMat: Material | null;
  holeMat: Material | null;
}

export class BtpShadows {
  private entries: ShadowEntry[] = [];
  private level: Level = 0;
  private holder: SceneObject;
  private sun = 0.5;

  private glowBase: Material | null;

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.glowBase = glowBase;
    this.holder = global.scene.createSceneObject("BtpShadows");
    this.holder.setParent(parent);
  }

  /** Track the props of a spread: given explicitly, else discovered among root's children by name. */
  attachSpread(root: SceneObject, level: Level, props?: SceneObject[], radiusCm = 1.2): void {
    this.clear();
    this.setLevel(level);
    let list = props;
    if (!list) {
      list = [];
      for (let i = 0; i < root.getChildrenCount(); i++) {
        const c = root.getChild(i);
        if (c !== this.holder && PROP_NAME.test(c.name)) list.push(c);
      }
    }
    for (const p of list) this.registerProp(p, radiusCm);
  }

  registerProp(obj: SceneObject, radiusCm: number): void {
    const pm = glowMaterial(this.glowBase, POOL_COLOR);
    const hm = glowMaterial(this.glowBase, HOLE_COLOR);
    const pool = meshObject("PropPool", this.holder, unitRing(), pm);
    const hole = meshObject("PropHole", this.holder, unitQuad(), hm);
    this.entries.push({ prop: obj, radius: radiusCm, pool, hole, poolMat: pm, holeMat: hm });
  }

  setLevel(level: Level): void {
    this.level = level;
    const p = SPREAD_LIGHTS && SPREAD_LIGHTS[level];
    this.sun = p && typeof p.sunAngle === "number" ? p.sunAngle : 0.5;
  }

  update(_dt: number): void {
    const dx = -Math.cos(this.sun);
    const dz = -Math.sin(this.sun) * 0.6;
    for (const e of this.entries) {
      if (isNull(e.prop)) continue;
      const p = e.prop.getTransform().getLocalPosition();
      const h = Math.max(0, p.y);
      const soft = 1 + Math.min(h, 6) * 0.12;
      const r = e.radius * 2;
      const pt = e.pool.getTransform();
      pt.setLocalPosition(new vec3(p.x, POOL_Y, p.z));
      pt.setLocalScale(new vec3(r * soft * 1.2, 1, r * soft * 1.2));
      const off = e.radius * (0.7 + Math.min(h, 6) * 0.25);
      const ht = e.hole.getTransform();
      ht.setLocalPosition(new vec3(p.x + dx * off, HOLE_Y, p.z + dz * off));
      ht.setLocalScale(new vec3(r * soft, 1, r * soft * 0.7));
    }
  }

  clear(): void {
    for (const e of this.entries) {
      if (!isNull(e.pool)) e.pool.destroy();
      if (!isNull(e.hole)) e.hole.destroy();
    }
    this.entries = [];
  }

  destroy(): void {
    this.clear();
    if (!isNull(this.holder)) this.holder.destroy();
  }
}
