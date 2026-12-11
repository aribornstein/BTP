/**
 * BtpOpening — plain TS helper (not a @component). The first 10 seconds: the book opens itself,
 * sky curtains part, a bowler hat drifts down, a sky-bird points at the first piece on Spread I.
 * Built from BtpPrims meshes only (no shaders). Non-blocking: dismiss() fades it out in 0.25 s.
 * Works in book units (900 x 600, spine at 450); place() maps the group onto the framed book.
 */
import { BtpBookFrame, BOOK_H, BOOK_W, SPINE_X } from "./BtpBookFrame";
import { meshObject, unitBox, unitCylinder, unitQuad, unitSphere, glowMaterial, setGlow } from "./BtpPrims";

const TOTAL_S = 10;
const FADE_S = 0.25;
const NAVY = new vec4(0.06, 0.1, 0.3, 1);
const SKY = new vec4(0.35, 0.65, 0.95, 1);
const BOWLER = new vec4(0.09, 0.09, 0.11, 1);
const BIRD = new vec4(0.75, 0.9, 1.0, 1);
const GOLD = new vec4(1.0, 0.82, 0.4, 1);

function seg(t: number, a: number, b: number): number {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

interface Part {
  obj: SceneObject;
  mat: Material | null;
  color: vec4;
}

export class BtpOpening {
  private group: SceneObject;
  private parts: Part[] = [];
  private t = 0;
  private active = false;
  private fade = 1;
  private dismissing = false;
  private base: Material | null;
  private coverL: SceneObject | null = null;
  private coverR: SceneObject | null = null;
  private curtL: SceneObject | null = null;
  private curtR: SceneObject | null = null;
  private hat: SceneObject | null = null;
  private bird: SceneObject | null = null;
  private pulse: SceneObject | null = null;
  private pulseMat: Material | null = null;
  private target = new vec2(SPINE_X + 230, 300);

  constructor(bookRoot: SceneObject, glowBase: Material | null = null) {
    this.base = glowBase;
    this.group = global.scene.createSceneObject("BtpOpening");
    this.group.setParent(bookRoot);
    this.group.enabled = false;
  }

  /** Map the reveal onto the book (book units -> world cm). */
  place(frame: BtpBookFrame): void {
    const c = frame.toWorld(SPINE_X, BOOK_H / 2, 0);
    const r = frame.toWorld(SPINE_X + 1, BOOK_H / 2, 0).sub(c);
    const d = frame.toWorld(SPINE_X, BOOK_H / 2 + 1, 0).sub(c);
    const s = Math.max(1e-4, r.length);
    const x = r.normalize();
    const up = d.normalize().uniformScale(-1);
    const z = x.cross(up).normalize();
    const tr = this.group.getTransform();
    tr.setWorldPosition(c);
    tr.setWorldRotation(quat.lookAt(z, up));
    tr.setWorldScale(new vec3(s, s, s));
  }

  /** Where the bird points: book coordinates of the first interactive piece on Spread I. */
  setTarget(x: number, y: number): void {
    this.target = new vec2(x, y);
  }

  isActive(): boolean {
    return this.active;
  }

  private add(name: string, mesh: RenderMesh, color: vec4): SceneObject {
    const mat = glowMaterial(this.base, color);
    const obj = meshObject(name, this.group, mesh, mat);
    this.parts.push({ obj, mat, color });
    return obj;
  }

  start(): void {
    if (this.active || this.t > 0) return;
    this.active = true;
    this.group.enabled = true;
    const box = unitBox();
    const quad = unitQuad();
    const sph = unitSphere();
    const cyl = unitCylinder();
    const hw = BOOK_W / 2;
    // Cover leaves: pivots at the spine, leaf offset outward.
    const mkLeaf = (n: string, dir: number) => {
      const piv = global.scene.createSceneObject(n + "Pivot");
      piv.setParent(this.group);
      piv.getTransform().setLocalPosition(new vec3(0, 0, -2));
      const m = glowMaterial(this.base, NAVY);
      const leaf = meshObject(n, piv, box, m);
      leaf.getTransform().setLocalPosition(new vec3(dir * hw / 2, 0, -3));
      leaf.getTransform().setLocalScale(new vec3(hw, BOOK_H + 30, 6));
      this.parts.push({ obj: leaf, mat: m, color: NAVY });
      return piv;
    };
    this.coverL = mkLeaf("CoverL", -1);
    this.coverR = mkLeaf("CoverR", 1);
    // Curtains: tall sky panels in front of the spread, parting from the gutter.
    const mkCurt = (n: string) => {
      const o = this.add(n, quad, SKY);
      o.getTransform().setLocalScale(new vec3(hw, BOOK_H, 1));
      return o;
    };
    this.curtL = mkCurt("CurtainL");
    this.curtR = mkCurt("CurtainR");
    // Bowler: brim + crown.
    this.hat = global.scene.createSceneObject("Bowler");
    this.hat.setParent(this.group);
    const brim = meshObject("Brim", this.hat, cyl, glowMaterial(this.base, BOWLER));
    brim.getTransform().setLocalScale(new vec3(70, 6, 70));
    const crown = meshObject("Crown", this.hat, sph, glowMaterial(this.base, BOWLER));
    crown.getTransform().setLocalScale(new vec3(44, 40, 44));
    crown.getTransform().setLocalPosition(new vec3(0, 20, 0));
    for (const o of [brim, crown]) this.parts.push({ obj: o, mat: o.getComponent("Component.RenderMeshVisual").mainMaterial, color: BOWLER });
    // Bird: body + two wing boxes.
    this.bird = global.scene.createSceneObject("SkyBird");
    this.bird.setParent(this.group);
    const body = meshObject("Body", this.bird, sph, glowMaterial(this.base, BIRD));
    body.getTransform().setLocalScale(new vec3(34, 14, 14));
    const wing = meshObject("Wing", this.bird, box, glowMaterial(this.base, BIRD));
    wing.getTransform().setLocalScale(new vec3(8, 60, 2));
    for (const o of [body, wing]) this.parts.push({ obj: o, mat: o.getComponent("Component.RenderMeshVisual").mainMaterial, color: BIRD });
    this.pulseMat = glowMaterial(this.base, GOLD);
    this.pulse = meshObject("InvitePulse", this.group, sph, this.pulseMat);
    this.pulse.enabled = false;
    this.update(0);
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    if (this.dismissing) {
      this.fade = Math.max(0, this.fade - dt / FADE_S);
      if (this.fade <= 0) {
        this.finish();
        return;
      }
    } else if (this.t >= TOTAL_S) {
      this.fade = Math.max(0, 1 - (this.t - TOTAL_S) / FADE_S);
      if (this.fade <= 0) {
        this.finish();
        return;
      }
    }
    const t = this.t;
    const hw = BOOK_W / 2;
    const f = this.fade;
    // 0-2.4 covers open from upright (90 deg) to flat.
    const open = seg(t, 0, 2.4);
    const ang = (1 - open) * (Math.PI / 2);
    this.coverL?.getTransform().setLocalRotation(quat.angleAxis(ang, vec3.up()));
    this.coverR?.getTransform().setLocalRotation(quat.angleAxis(-ang, vec3.up()));
    // 2.0-4.8 curtains part (and are fully out of the way afterwards).
    const part = seg(t, 2.0, 4.8);
    const cIn = seg(t, 1.6, 2.0);
    const cz = 12 * cIn;
    const sw = hw * (1 - part * 0.92);
    const place = (o: SceneObject | null, dir: number) => {
      if (!o) return;
      const tr = o.getTransform();
      tr.setLocalScale(new vec3(Math.max(1, sw), BOOK_H, 1));
      tr.setLocalPosition(new vec3(dir * (Math.max(1, sw) / 2 + part * hw * 1.0), 0, cz + 20));
      o.enabled = cIn > 0 && part < 1;
    };
    place(this.curtL, -1);
    place(this.curtR, 1);
    // 4.4-7.2 hat swings in on a pendulum arc, lands beside the spread.
    if (this.hat) {
      const k = seg(t, 4.4, 7.2);
      const swing = Math.sin(k * Math.PI * 2) * (1 - k) * 120;
      const lx = hw * 0.78, ly = BOOK_H * 0.42;
      this.hat.enabled = t >= 4.4;
      const z = 260 * (1 - k) + 6;
      this.hat.getTransform().setLocalPosition(new vec3(lx + swing, ly - 0 * k, z));
      this.hat.getTransform().setLocalRotation(quat.angleAxis(Math.PI / 2 + swing * 0.004, vec3.right()));
    }
    // 6.8-10 bird glides in an arc to the target; golden pulse; settles.
    if (this.bird && this.pulse) {
      const k = seg(t, 6.8, 10);
      const on = t >= 6.8;
      this.bird.enabled = on;
      const sx = -hw * 0.6, sy = -BOOK_H * 0.4;
      const tx = this.target.x - SPINE_X, ty = this.target.y - BOOK_H / 2;
      const x = sx + (tx - sx) * k;
      const y = sy + (ty - sy) * k + Math.sin(k * Math.PI) * 140;
      const flap = Math.sin(t * 14) * 0.7 * (1 - k * 0.6);
      this.bird.getTransform().setLocalPosition(new vec3(x, y, 60 + 30 * Math.sin(k * Math.PI)));
      this.bird.getTransform().setLocalRotation(quat.angleAxis(flap, vec3.right()));
      const pk = seg(t, 8.0, 10);
      this.pulse.enabled = on && pk > 0;
      const beat = 0.5 + 0.5 * Math.sin(t * 6);
      const ps = 30 + 26 * beat;
      this.pulse.getTransform().setLocalPosition(new vec3(tx, ty, 12));
      this.pulse.getTransform().setLocalScale(new vec3(ps, ps, 4));
      if (this.pulseMat) setGlow(this.pulseMat, new vec4(GOLD.r, GOLD.g, GOLD.b, 0.55 * pk * (1 - seg(t, 9.4, 10)) * f));
    }
    // Global fade for every part (material alpha).
    if (f < 1 || this.dismissing) {
      for (const p of this.parts) {
        if (p.mat) setGlow(p.mat, new vec4(p.color.r, p.color.g, p.color.b, p.color.a * f));
      }
    }
  }

  /** Fade out (0.25 s) and never block play. Safe to call repeatedly. */
  dismiss(): void {
    if (!this.active || this.dismissing) return;
    this.dismissing = true;
  }

  private finish(): void {
    this.active = false;
    this.group.enabled = false;
  }

  destroy(): void {
    this.active = false;
    this.parts = [];
    try {
      this.group.destroy();
    } catch (e) {
      // already gone
    }
  }
}
