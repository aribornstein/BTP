/**
 * BtpOpening — plain TS helper (not a @component). The first 10 seconds: the book opens itself,
 * sky curtains part, a bowler hat drifts down, a sky-bird points at the first piece on Spread I.
 * Built from BtpPrims meshes only (no shaders). Non-blocking: dismiss() fades it out in 0.25 s.
 * Works in book units (900 x 600, spine at 450); place() maps the group onto the framed book.
 *
 * Group frame (set by place()): local x = book right, local y = toward the book's top (far)
 * edge, local z = page normal (toward the viewer). Book (x, y) -> local (x - SPINE_X, BOOK_H/2 - y).
 * The display is additive: dark = invisible, so every colour here is mid-bright and intensity
 * (not alpha) is what fades a part (setGlowK).
 */
import { BtpBookFrame, BOOK_H, BOOK_W, SPINE_X } from "./BtpBookFrame";
import { meshObject, unitBox, unitCylinder, unitQuad, unitSphere, glowMaterial, setGlowK, forgetGlow } from "./BtpPrims";

const TOTAL_S = 10;
/** Soft fade when the opening runs its course. */
const END_FADE_S = 0.8;
/** Quick fade when the player starts playing. */
const FADE_S = 0.25;
/** Longest frame the clock accepts (a hitch must not skip the whole show). */
const MAX_DT = 0.1;
// Bright enough to read on an additive display (nothing near black).
const COVER = new vec4(0.22, 0.38, 0.9, 1);
const SKY = new vec4(0.5, 0.72, 1.0, 1);
const BOWLER = new vec4(0.42, 0.46, 0.62, 1);
const BIRD = new vec4(0.85, 0.95, 1.0, 1);
const GOLD = new vec4(1.0, 0.82, 0.4, 1);
/** Curtains cover the page for a few seconds: keep them a veil, never a wall of light. */
const CURTAIN_LEVEL = 0.5;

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
  private coverParts: Part[] = [];
  private curtL: Part | null = null;
  private curtR: Part | null = null;
  private hat: SceneObject | null = null;
  private hatParts: Part[] = [];
  private bird: SceneObject | null = null;
  private birdParts: Part[] = [];
  private wingL: SceneObject | null = null;
  private wingR: SceneObject | null = null;
  private pulse: SceneObject | null = null;
  private pulsePart: Part | null = null;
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
    const s = r.length;
    if (!(s > 1e-6) || !(d.length > 1e-6)) return; // degenerate frame: keep the last pose
    const x = r.normalize();
    const up = d.normalize().uniformScale(-1);
    const zr = x.cross(up);
    if (!(zr.length > 1e-6)) return;
    const z = zr.normalize();
    const tr = this.group.getTransform();
    tr.setWorldPosition(c);
    tr.setWorldRotation(quat.lookAt(z, up));
    tr.setWorldScale(new vec3(s, s, s));
  }

  /** Where the bird points: book coordinates of the first interactive piece on Spread I. */
  setTarget(x: number, y: number): void {
    if (isFinite(x) && isFinite(y)) this.target = new vec2(x, y);
  }

  isActive(): boolean {
    return this.active;
  }

  /** A lit part under `parent`, with its own material (kept for fading). */
  private part(name: string, parent: SceneObject, mesh: RenderMesh, color: vec4, into: Part[]): SceneObject {
    const mat = glowMaterial(this.base, color);
    const obj = meshObject(name, parent, mesh, mat);
    const p: Part = { obj, mat, color };
    this.parts.push(p);
    into.push(p);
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
    // Cover leaves: pivots at the spine, leaf offset outward, just under the page plane.
    const mkLeaf = (n: string, dir: number) => {
      const piv = global.scene.createSceneObject(n + "Pivot");
      piv.setParent(this.group);
      piv.getTransform().setLocalPosition(new vec3(0, 0, -2));
      const leaf = this.part(n, piv, box, COVER, this.coverParts);
      leaf.getTransform().setLocalPosition(new vec3((dir * hw) / 2, 0, -3));
      leaf.getTransform().setLocalScale(new vec3(hw, BOOK_H + 30, 6));
      return piv;
    };
    this.coverL = mkLeaf("CoverL", -1);
    this.coverR = mkLeaf("CoverR", 1);
    // Curtains: sky panels standing up in front of the spread (the quad lies in XZ, so turn
    // it to face +Z), parting from the gutter.
    const faceZ = quat.angleAxis(Math.PI / 2, vec3.right());
    const mkCurt = (n: string): Part => {
      const tmp: Part[] = [];
      const o = this.part(n, this.group, quad, SKY, tmp);
      o.getTransform().setLocalRotation(faceZ);
      o.enabled = false;
      return tmp[0];
    };
    this.curtL = mkCurt("CurtainL");
    this.curtR = mkCurt("CurtainR");
    // Bowler: brim + crown, lying with its crown toward the viewer.
    this.hat = global.scene.createSceneObject("Bowler");
    this.hat.setParent(this.group);
    this.hat.enabled = false;
    const brim = this.part("Brim", this.hat, cyl, BOWLER, this.hatParts);
    brim.getTransform().setLocalScale(new vec3(90, 7, 90));
    const crown = this.part("Crown", this.hat, sph, BOWLER, this.hatParts);
    crown.getTransform().setLocalScale(new vec3(56, 52, 56));
    crown.getTransform().setLocalPosition(new vec3(0, 24, 0));
    // Bird: elongated body (long axis = local x = heading) + two wings, each on its own pivot.
    this.bird = global.scene.createSceneObject("SkyBird");
    this.bird.setParent(this.group);
    this.bird.enabled = false;
    const body = this.part("Body", this.bird, sph, BIRD, this.birdParts);
    body.getTransform().setLocalScale(new vec3(64, 26, 26));
    const mkWing = (n: string, dir: number) => {
      const piv = global.scene.createSceneObject(n + "Pivot");
      piv.setParent(this.bird as SceneObject);
      piv.getTransform().setLocalPosition(new vec3(0, dir * 8, 0));
      const w = this.part(n, piv, box, BIRD, this.birdParts);
      w.getTransform().setLocalPosition(new vec3(-4, dir * 28, 0));
      w.getTransform().setLocalScale(new vec3(22, 56, 3));
      return piv;
    };
    this.wingL = mkWing("WingL", 1);
    this.wingR = mkWing("WingR", -1);
    // Invitation pulse at the target (a flat golden disc on the page).
    this.pulse = global.scene.createSceneObject("InvitePulseRoot");
    this.pulse.setParent(this.group);
    this.pulse.enabled = false;
    const tmp: Part[] = [];
    const disc = this.part("InvitePulse", this.pulse, sph, GOLD, tmp);
    disc.getTransform().setLocalScale(new vec3(1, 1, 0.1));
    this.pulsePart = tmp[0];
    this.update(0);
  }

  update(dt: number): void {
    if (!this.active) return;
    const step = isFinite(dt) && dt > 0 ? Math.min(dt, MAX_DT) : 0;
    this.t += step;
    if (this.dismissing) {
      this.fade = Math.max(0, this.fade - step / FADE_S);
    } else if (this.t >= TOTAL_S) {
      this.fade = Math.max(0, 1 - (this.t - TOTAL_S) / END_FADE_S);
    }
    if (this.fade <= 0) {
      this.finish();
      return;
    }
    const t = this.t;
    const hw = BOOK_W / 2;
    const f = this.fade;
    const glow = (ps: Part[], k: number) => {
      for (const p of ps) setGlowK(p.mat, p.color, k * f);
    };
    // 0-2.4 covers open from upright (90 deg) to flat, then melt away (they lie under the page).
    const open = seg(t, 0, 2.4);
    const ang = (1 - open) * (Math.PI / 2);
    this.coverL?.getTransform().setLocalRotation(quat.angleAxis(ang, vec3.up()));
    this.coverR?.getTransform().setLocalRotation(quat.angleAxis(-ang, vec3.up()));
    const kCover = seg(t, 0, 0.5) * (1 - seg(t, 2.0, 3.2));
    glow(this.coverParts, kCover);
    if (this.coverL) this.coverL.enabled = kCover > 0.002;
    if (this.coverR) this.coverR.enabled = kCover > 0.002;
    // 1.6-2.2 curtains fade in; 2.0-4.8 they part and are fully out of the way afterwards.
    const part = seg(t, 2.0, 4.8);
    const kCurt = CURTAIN_LEVEL * seg(t, 1.6, 2.2) * (1 - seg(t, 4.2, 4.8));
    const sw = Math.max(1, hw * (1 - part * 0.92));
    const place = (p: Part | null, dir: number) => {
      if (!p) return;
      const tr = p.obj.getTransform();
      tr.setLocalScale(new vec3(sw, 1, BOOK_H));
      tr.setLocalPosition(new vec3(dir * (sw / 2 + part * hw), 0, 24));
      p.obj.enabled = kCurt > 0.002;
      setGlowK(p.mat, p.color, kCurt * f);
    };
    place(this.curtL, -1);
    place(this.curtR, 1);
    // 4.4-7.2 hat swings in on a pendulum arc, lands beside the spread, then melts away.
    if (this.hat) {
      const k = seg(t, 4.4, 7.2);
      const swing = Math.sin(k * Math.PI * 2) * (1 - k) * 120;
      const lx = hw * 0.8, ly = BOOK_H * 0.4;
      const kHat = seg(t, 4.4, 5.0) * (1 - seg(t, 8.2, 9.2));
      this.hat.enabled = kHat > 0.002;
      const z = 260 * (1 - k) + 6;
      this.hat.getTransform().setLocalPosition(new vec3(lx + swing, ly, z));
      this.hat.getTransform().setLocalRotation(quat.angleAxis(Math.PI / 2 + swing * 0.004, vec3.right()));
      glow(this.hatParts, kHat);
    }
    // 6.8-10 bird glides in an arc to the target; golden pulse; settles.
    if (this.bird && this.pulse && this.pulsePart) {
      const k = seg(t, 6.8, 10);
      const kBird = seg(t, 6.8, 7.4);
      this.bird.enabled = kBird > 0.002;
      const sx = -hw * 0.6, sy = -BOOK_H * 0.4;
      // book y runs toward the near edge; the group's y runs toward the far edge.
      const tx = this.target.x - SPINE_X, ty = BOOK_H / 2 - this.target.y;
      const x = sx + (tx - sx) * k;
      const y = sy + (ty - sy) * k + Math.sin(k * Math.PI) * 140;
      const heading = Math.atan2(ty - sy + Math.PI * Math.cos(k * Math.PI) * 140, tx - sx);
      const flap = Math.sin(t * 14) * 0.7 * (1 - k * 0.6);
      this.bird.getTransform().setLocalPosition(new vec3(x, y, 60 + 30 * Math.sin(k * Math.PI)));
      this.bird.getTransform().setLocalRotation(quat.angleAxis(heading, vec3.forward()));
      this.wingL?.getTransform().setLocalRotation(quat.angleAxis(flap, vec3.right()));
      this.wingR?.getTransform().setLocalRotation(quat.angleAxis(-flap, vec3.right()));
      glow(this.birdParts, kBird * (1 - seg(t, 9.4, 10)));
      const pk = seg(t, 8.0, 9.0);
      this.pulse.enabled = pk > 0.002;
      const beat = 0.5 + 0.5 * Math.sin(t * 6);
      const ps = 40 + 30 * beat;
      this.pulse.getTransform().setLocalPosition(new vec3(tx, ty, 12));
      this.pulse.getTransform().setLocalScale(new vec3(ps, ps, ps));
      setGlowK(this.pulsePart.mat, GOLD, 0.6 * pk * f);
    }
  }

  /** Fade out (0.25 s) and never block play. Safe to call repeatedly. */
  dismiss(): void {
    if (!this.active || this.dismissing) return;
    this.dismissing = true;
  }

  private release(): void {
    for (const p of this.parts) forgetGlow(p.mat);
  }

  private finish(): void {
    this.active = false;
    this.group.enabled = false;
    this.release();
  }

  destroy(): void {
    this.active = false;
    this.release();
    this.parts = [];
    this.coverParts = [];
    this.hatParts = [];
    this.birdParts = [];
    try {
      this.group.destroy();
    } catch (e) {
      // already gone
    }
  }
}
