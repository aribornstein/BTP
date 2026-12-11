/**
 * BtpSkyPortal: Magritte sky-inside-objects (Decalcomania / The False Mirror). Mounts a framed
 * cerulean sky inset with 2-3 drifting soft cloud puffs on keepsakes and key props.
 * Procedural BtpPrims meshes + additive glow materials only (dark = invisible on Specs, so the
 * sky is a pale light disc); no custom shaders. Units: cm.
 */
import { forgetGlow, glowMaterial, meshObject, unitCylinder, unitRing, unitSphere } from "./BtpPrims";
import { PALETTE } from "./BtpLightRig";

// Aligned with the Blue Salon sky (PALETTE.MAGRITTE_SKY, same constant BtpDiorama uses).
const SKY = new vec4(PALETTE.MAGRITTE_SKY.r, PALETTE.MAGRITTE_SKY.g, PALETTE.MAGRITTE_SKY.b, 1);
const PROP_INCLUDE = /bird|egg|hat|bowler|mirror|frame|shard|ember|flame|frost|ice|hearth|train|loco|chimney|smoke|lamp|house|key|pipe|keepsake|prop|figure|apple|dove|statue|cage/i;
const PROP_EXCLUDE = /shadow|portal|opening|wow|cursor|ring|salon|backdrop|page|rig|light|beam|glow|halo|aura|trail|mote|spark|fx|juice|hand|pointer|guide|ghost|cue|hint|rail|slot|detent/i;
/** Spread II's mirror, bird and apples (and their children) are never decorated or moved. */
const SPREAD2_EXCLUDE = /^(?!.*shard).*(mirror|bird|apple)/i;
const MAX_PROPS = 6;
const MAX_DEPTH = 4;
const FRAME = new vec4(0.95, 0.82, 0.5, 1);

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
  pos: vec3;
  size: vec3;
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
      if (PROP_INCLUDE.test(name)) {
        out.push(c);
        continue; // one inset per prop: do not also decorate its children
      }
      this.scanProps(c, depth + 1, out);
    }
  }

  attachToProp(target: SceneObject, opts?: SkyPortalOpts): void {
    if (!target || isNull(target)) return;
    const r = opts && opts.radius && opts.radius > 0 ? opts.radius : 0.8;
    const root = global.scene.createSceneObject("SkyPortal");
    root.setParent(target);
    root.enabled = true;
    const tr = root.getTransform();
    tr.setLocalPosition(opts && opts.offset ? opts.offset : new vec3(0, 0.5, 0));
    tr.setLocalRotation(quat.angleAxis(opts && opts.tilt !== undefined ? opts.tilt : 0, vec3.right()));
    // The target may itself be scaled (GLB props): cancel it so the inset stays r cm in the world.
    try {
      const ws = target.getTransform().getWorldScale();
      const inv = (v: number): number => (Math.abs(v) > 1e-4 ? Math.min(100, 1 / Math.abs(v)) : 1);
      tr.setLocalScale(new vec3(inv(ws.x), inv(ws.y), inv(ws.z)));
    } catch (e) {
      // keep unit scale
    }
    // All additive light: a brass ring, a pale sky disc inside it (no overlap, so no
    // double-bright band and no z-fighting) and cloud puffs floating just above the disc.
    const frame = meshObject("Frame", root, unitRing(), this.mat(FRAME));
    frame.getTransform().setLocalScale(new vec3(r * 2.2, 1, r * 2.2));
    frame.getTransform().setLocalPosition(new vec3(0, 0.03, 0));
    const sky = meshObject("Sky", root, unitCylinder(), this.mat(SKY));
    sky.getTransform().setLocalScale(new vec3(r * 1.5, 0.02, r * 1.5));
    const puffs: Puff[] = [];
    for (let i = 0; i < 3; i++) {
      // Additive: fade a cloud by scaling its colour (alpha alone may not dim an additive pass).
      const a = 0.85 - i * 0.2;
      const m = this.mat(new vec4(a, a, a, a));
      const o = meshObject("Cloud" + i, root, unitSphere(), m);
      puffs.push({
        obj: o, baseX: (i - 1) * r * 0.22, y: 0.05 + i * 0.01, z: (i - 1) * r * 0.2,
        span: r * 0.36, speed: 0.15 + i * 0.07, phase: i * 2.1, scale: r * (0.4 - i * 0.07), mat: m,
        pos: new vec3(0, 0, 0), size: new vec3(1, 1, 1),
      });
    }
    this.portals.push({ root, puffs });
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt > 0.5 ? 0.5 : dt;
    const t = this.time;
    for (const p of this.portals) {
      if (isNull(p.root)) continue;
      for (const c of p.puffs) {
        if (isNull(c.obj)) continue;
        const sh = 1 + 0.06 * Math.sin(t * 0.9 + c.phase);
        const tr = c.obj.getTransform();
        c.pos.x = c.baseX + Math.sin(t * c.speed + c.phase) * c.span * 0.5;
        c.pos.y = c.y;
        c.pos.z = c.z;
        c.size.x = c.scale * 1.5 * sh;
        c.size.y = c.scale * 0.25;
        c.size.z = c.scale * sh;
        tr.setLocalPosition(c.pos);
        tr.setLocalScale(c.size);
      }
    }
  }

  clear(): void {
    for (const p of this.portals) if (!isNull(p.root)) p.root.destroy();
    for (const m of this.mats) forgetGlow(m);
    this.portals = [];
    this.mats = [];
  }

  destroy(): void {
    this.clear();
  }
}
