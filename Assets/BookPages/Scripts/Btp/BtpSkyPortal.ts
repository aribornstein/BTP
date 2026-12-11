/**
 * BtpSkyPortal: Magritte sky-inside-objects (Decalcomania / The False Mirror). Mounts a framed
 * cerulean sky inset with 2-3 drifting soft cloud puffs on keepsakes and key props.
 * Procedural BtpPrims meshes + unlit glow materials only; no custom shaders. Units: cm.
 */
import { glowMaterial, meshObject, unitCylinder, unitQuad, unitSphere } from "./BtpPrims";
import { PALETTE } from "./BtpLightRig";

// Aligned with the Blue Salon sky (PALETTE.MAGRITTE_SKY, same constant BtpDiorama uses).
const SKY = new vec4(PALETTE.MAGRITTE_SKY.r, PALETTE.MAGRITTE_SKY.g, PALETTE.MAGRITTE_SKY.b, 1);
const PROP_INCLUDE = /bird|egg|hat|bowler|mirror|frame|shard|ember|flame|frost|ice|hearth|train|loco|chimney|smoke|lamp|house|key|pipe|keepsake|prop|figure|apple|dove|statue|cage/i;
const PROP_EXCLUDE = /shadow|portal|opening|wow|cursor|ring|salon|backdrop|page/i;
/** Spread II's mirror, bird and apples (and their children) are never decorated or moved. */
const SPREAD2_EXCLUDE = /^(?!.*shard).*(mirror|bird|apple)/i;
const MAX_PROPS = 6;
const MAX_DEPTH = 4;
const FRAME = new vec4(0.95, 0.82, 0.5, 1);
const CLOUD = new vec4(1, 1, 1, 1);

export interface SkyPortalOpts {
  /** Portal radius (cm). Default 0.8. */
  radius?: number;
  /** Local offset from target (cm). */
  offset?: vec3;
  /** Tilt toward the reader. */
  tilt?: number;
}

interface Puff {
  obj: SceneObject;
  baseX: number;
  y: number;
  z: number;
  span: number;
  speed: number;
  phase: number;
  scale: number;
  mat: Material | null;
}

interface Portal {
  root: SceneObject;
  puffs: Puff[];
}

export class BtpSkyPortal {
  private portals: Portal[] = [];
  private mats: Material[] = [];
  private time = 0;

  private parent: SceneObject;
  private glowBase: Material | null;

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.parent = parent;
    this.glowBase = glowBase;
  }

  private mat(c: vec4): Material | null {
    const m = glowMaterial(this.glowBase, c);
    if (m) this.mats.push(m);
    return m;
  }

  /** Attach to explicit targets, or to a default row of insets under `root` when none are given. */
  attachToSpread(root: SceneObject, level: number, targets?: SceneObject[]): void {
    this.clear();
    if (targets && targets.length) {
      for (const t of targets) this.attachToProp(t);
      return;
    }
    const props: SceneObject[] = [];
    this.scanProps(root, 0, props);
    if (props.length) {
      for (const p of props) this.attachToProp(p);
      return;
    }
    // Fallback: two small insets (egg/bird and hat/mirror stand-ins) whose spot varies by spread.
    const k = (level % 4) * 0.5;
    this.attachToProp(root, { radius: 0.9, offset: new vec3(-3 - k, 0.6, 1.5) });
    this.attachToProp(root, { radius: 0.6, offset: new vec3(3 + k, 0.6, -1.0) });
  }

  private scanProps(node: SceneObject, depth: number, out: SceneObject[]): void {
    if (depth >= MAX_DEPTH || out.length >= MAX_PROPS) return;
    const n = node.getChildrenCount();
    for (let i = 0; i < n && out.length < MAX_PROPS; i++) {
      const c = node.getChild(i);
      if (!c) continue;
      const name = c.name;
      if (PROP_EXCLUDE.test(name) || SPREAD2_EXCLUDE.test(name)) continue;
      if (PROP_INCLUDE.test(name)) out.push(c);
      this.scanProps(c, depth + 1, out);
    }
  }

  attachToProp(target: SceneObject, opts?: SkyPortalOpts): void {
    const r = opts && opts.radius ? opts.radius : 0.8;
    const root = global.scene.createSceneObject("SkyPortal");
    root.setParent(target);
    const tr = root.getTransform();
    tr.setLocalPosition(opts && opts.offset ? opts.offset : new vec3(0, 0.5, 0));
    tr.setLocalRotation(quat.angleAxis(opts && opts.tilt !== undefined ? opts.tilt : 0, vec3.right()));
    // Brass frame ring, recessed sky disc, then cloud puffs layered above.
    const frame = meshObject("Frame", root, unitCylinder(), this.mat(FRAME));
    frame.getTransform().setLocalScale(new vec3(r * 2.2, 0.08, r * 2.2));
    const skyMat = this.mat(SKY);
    if (skyMat) {
      try {
        const mp = skyMat.mainPass;
        if (mp) {
          mp.blendMode = BlendMode.Normal;
          mp.depthWrite = true;
        }
      } catch (e) {
        // keep base blend mode if unsupported
      }
    }
    const sky = meshObject("Sky", root, unitCylinder(), skyMat);
    sky.getTransform().setLocalScale(new vec3(r * 2, 0.1, r * 2));
    sky.getTransform().setLocalPosition(new vec3(0, 0.03, 0));
    const puffs: Puff[] = [];
    for (let i = 0; i < 3; i++) {
      const m = this.mat(new vec4(1, 1, 1, 0.9 - i * 0.2));
      try {
        if (m && m.mainPass) m.mainPass.depthWrite = false;
      } catch (e) {
        // keep material as-is
      }
      const o = meshObject("Cloud" + i, root, unitSphere(), m);
      puffs.push({
        obj: o, baseX: (i - 1) * r * 0.5, y: 0.07 + i * 0.015, z: (i - 1) * r * 0.35,
        span: r * (0.5 + i * 0.15), speed: 0.15 + i * 0.07, phase: i * 2.1, scale: r * (0.7 - i * 0.12), mat: m,
      });
    }
    this.portals.push({ root, puffs });
    void unitQuad;
    void CLOUD;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    for (const p of this.portals) {
      if (isNull(p.root)) continue;
      for (const c of p.puffs) {
        if (isNull(c.obj)) continue;
        const x = c.baseX + Math.sin(t * c.speed + c.phase) * c.span * 0.5;
        const sh = 1 + 0.06 * Math.sin(t * 0.9 + c.phase);
        const tr = c.obj.getTransform();
        tr.setLocalPosition(new vec3(x, c.y, c.z));
        tr.setLocalScale(new vec3(c.scale * 1.5 * sh, c.scale * 0.2, c.scale * sh));
      }
    }
  }

  clear(): void {
    for (const p of this.portals) if (!isNull(p.root)) p.root.destroy();
    this.portals = [];
    this.mats = [];
  }

  destroy(): void {
    this.clear();
  }
}
