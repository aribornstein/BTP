/**
 * BtpShadows - Magritte "negative" shadows, made only of light (the Specs display is additive:
 * dark = invisible). Under each prop a warm amber-gold light pool lies on the page; offset AWAY from
 * the sun a cool moon-blue light disc stands in for the shadow (the shadow that glows, the light
 * that is dark). Pool y +0.08 cm, shadow y +0.12 cm over the page, drawn late with no depth write.
 * Follows props as they drag or lift (via world position, so the props' own parents don't matter);
 * the shadow drifts opposite the sun and grows/softens (fainter) with height above the rest height.
 * No custom shaders: unitRing/unitCylinder meshes and tinted clones of the glow base material.
 * Never moves, scales or hides a prop; it only reads their transforms.
 */
import { SPREAD_LIGHTS } from "./BtpLightRig";
import type { Level } from "./BtpEngine";
import { glowMaterial, meshObject, setGlowK, forgetGlow, unitCylinder, unitRing } from "./BtpPrims";

const POOL_Y = 0.08;
const HOLE_Y = 0.12;
/** Additive colors: kept modest so the page art stays the star. */
const POOL_COLOR = new vec4(1.0, 0.72, 0.28, 1);
const HOLE_COLOR = new vec4(0.55, 0.7, 1.0, 1);
const POOL_GAIN = 0.34;
const HOLE_GAIN = 0.2;
const SKIP_NAME = /shadow|cursor|ring|halo|opening|wow|salon|portal|backdrop|ground|page|gutter|frame|light|camera|sky|moon|sun|mote|glow|spark|beam|ray|cue|ghost|guide|trail|smoke|veil|juice|hint|vignette|leaf|curl/i;
const MAX_DEPTH = 4;
const MAX_PROPS = 12;
const FADE_IN_S = 0.8;
const RETRY_EVERY_S = 0.5;
const MAX_RETRIES = 8;
const MAX_LIFT_CM = 6;

interface ShadowEntry {
  prop: SceneObject;
  radius: number;
  baseY: number;
  pool: SceneObject;
  hole: SceneObject;
  poolMat: Material;
  holeMat: Material;
  shown: boolean;
}

export class BtpShadows {
  private entries: ShadowEntry[] = [];
  private level: Level = 0;
  private holder: SceneObject;
  private sun = 0.5;
  private glowBase: Material | null;
  private searchRoot: SceneObject | null = null;
  private searchRadius = 1.2;
  private retries = 0;
  private retryT = 0;
  private age = 0;
  // reused scratch vectors (no per-frame allocation)
  private vPos = new vec3(0, 0, 0);
  private vScale = new vec3(1, 1, 1);

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.glowBase = glowBase;
    this.holder = global.scene.createSceneObject("BtpShadows");
    this.holder.setParent(parent);
  }

  /** Track the props of a spread: given explicitly, else discovered among root's children by name. */
  attachSpread(root: SceneObject, level: Level, props?: SceneObject[], radiusCm = 1.2): void {
    this.clear();
    this.setLevel(level);
    this.age = 0;
    this.retries = 0;
    this.retryT = 0;
    this.searchRadius = radiusCm;
    if (props) {
      this.searchRoot = null;
      for (const p of props) this.registerProp(p, radiusCm);
    } else {
      this.searchRoot = root;
      this.discoverNow();
    }
  }

  private discoverNow(): void {
    if (!this.searchRoot || isNull(this.searchRoot)) return;
    const list: SceneObject[] = [];
    this.discover(this.searchRoot, 0, list);
    for (const p of list) this.registerProp(p, this.searchRadius);
  }

  private discover(node: SceneObject, depth: number, out: SceneObject[]): void {
    if (depth >= MAX_DEPTH) return;
    const n = node.getChildrenCount();
    for (let i = 0; i < n && out.length < MAX_PROPS; i++) {
      const c = node.getChild(i);
      if (isNull(c) || c === this.holder || SKIP_NAME.test(c.name) || !c.enabled) continue;
      if (c.getComponent("Component.RenderMeshVisual")) {
        out.push(c); // a prop: do not also take its sub-meshes
        continue;
      }
      this.discover(c, depth + 1, out);
    }
  }

  registerProp(obj: SceneObject, radiusCm: number): void {
    if (!obj || isNull(obj) || !this.glowBase) return;
    for (const e of this.entries) if (e.prop === obj) return;
    const pm = glowMaterial(this.glowBase, POOL_COLOR);
    const hm = glowMaterial(this.glowBase, HOLE_COLOR);
    if (!pm || !hm) return;
    this.noDepthWrite(pm);
    this.noDepthWrite(hm);
    const pool = meshObject("PropPool", this.holder, unitRing(), pm);
    const hole = meshObject("PropHole", this.holder, unitCylinder(), hm);
    this.order(pool, 10);
    this.order(hole, 11);
    pool.enabled = false;
    hole.enabled = false;
    setGlowK(pm, POOL_COLOR, 0);
    setGlowK(hm, HOLE_COLOR, 0);
    const base = this.localPos(obj);
    this.entries.push({
      prop: obj,
      radius: Math.max(0.2, radiusCm),
      baseY: base ? base.y : 0,
      pool,
      hole,
      poolMat: pm,
      holeMat: hm,
      shown: false,
    });
  }

  private order(o: SceneObject, n: number): void {
    try {
      const v = o.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      if (v) v.setRenderOrder(n);
    } catch (e) {
      // keep default order
    }
  }

  /** Transparent decals must not write depth, or they z-fight the depth-writing page art. */
  private noDepthWrite(m: Material): void {
    try {
      if (m.mainPass) m.mainPass.depthWrite = false;
    } catch (e) {
      // keep material as-is
    }
  }

  /** The prop's position in the holder's frame (null if unusable). */
  private localPos(prop: SceneObject): vec3 | null {
    const w = prop.getTransform().getWorldPosition();
    const p = this.holder.getTransform().getInvertedWorldTransform().multiplyPoint(w);
    if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.z)) return null;
    return p;
  }

  setLevel(level: Level): void {
    this.level = level;
    const p = SPREAD_LIGHTS && SPREAD_LIGHTS[level];
    this.sun = p && typeof p.sunAngle === "number" ? p.sunAngle : 0.5;
  }

  update(dt: number): void {
    const step = isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    this.age += step;
    if (this.searchRoot && this.entries.length === 0 && this.retries < MAX_RETRIES) {
      this.retryT += step;
      if (this.retryT >= RETRY_EVERY_S) {
        this.retryT = 0;
        this.retries++;
        this.discoverNow();
      }
    }
    // Shadows fall away from the sun, which stands toward book -x at angle 0.
    const dx = Math.cos(this.sun);
    const dz = Math.sin(this.sun) * 0.6;
    const fade = Math.min(1, this.age / FADE_IN_S);
    for (const e of this.entries) {
      if (isNull(e.prop) || isNull(e.pool)) continue;
      const live = e.prop.isEnabledInHierarchy;
      const p = live ? this.localPos(e.prop) : null;
      if (!p) {
        if (e.shown) this.show(e, false);
        continue;
      }
      if (!e.shown) this.show(e, true);
      const h = Math.max(0, Math.min(p.y - e.baseY, MAX_LIFT_CM));
      const soft = 1 + h * 0.12;
      const k = fade / (1 + h * 0.25);
      const r = e.radius * 2;
      const pt = e.pool.getTransform();
      this.vPos.x = p.x;
      this.vPos.y = POOL_Y;
      this.vPos.z = p.z;
      pt.setLocalPosition(this.vPos);
      this.vScale.x = r * soft * 1.2;
      this.vScale.y = 1;
      this.vScale.z = r * soft * 1.2;
      pt.setLocalScale(this.vScale);
      const off = e.radius * (0.9 + h * 0.3);
      const ht = e.hole.getTransform();
      this.vPos.x = p.x + dx * off;
      this.vPos.y = HOLE_Y;
      this.vPos.z = p.z + dz * off;
      ht.setLocalPosition(this.vPos);
      this.vScale.x = r * soft * 0.9;
      this.vScale.y = 0.01;
      this.vScale.z = r * soft * 0.6;
      ht.setLocalScale(this.vScale);
      setGlowK(e.poolMat, POOL_COLOR, POOL_GAIN * k);
      setGlowK(e.holeMat, HOLE_COLOR, HOLE_GAIN * k);
    }
  }

  private show(e: ShadowEntry, on: boolean): void {
    e.shown = on;
    e.pool.enabled = on;
    e.hole.enabled = on;
  }

  clear(): void {
    for (const e of this.entries) {
      forgetGlow(e.poolMat);
      forgetGlow(e.holeMat);
      if (!isNull(e.pool)) e.pool.destroy();
      if (!isNull(e.hole)) e.hole.destroy();
    }
    this.entries = [];
    this.searchRoot = null;
  }

  destroy(): void {
    this.clear();
    if (!isNull(this.holder)) this.holder.destroy();
  }
}
