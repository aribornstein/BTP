// Variant B, "Magritte Sculpture": an homage to Brussels surrealism for SPECS Hack Brussels '26.
//
// The spread becomes an impossible floating sculpture. Above the book hangs a triptych in mid-air (Magritte's
// "Le Seuil de la liberte": panels of ice, sky and fire): a curtain of hanging ice crystals, a cantilevered stone
// doorway of turned bilboquet balusters holding a blue-hour sky, and Joy's flame tongues hanging from nothing.
// The two women are lifted a few millimetres off the page as clean painted cut-outs with luminous rim light; the
// silhouettes they leave behind in the paper are filled with sky (Magritte's sky-filled cut-outs), so the parallax
// gap is light, never a dark shadow band. The Ice Woman stands in a floating bevelled ice vitrine ringed by razor
// prisms (nothing crosses her face); the Fire Woman is circled by sinuous flame ribbons and slow brass orbs.
//
// Freed (s.freed latches): the vitrine lifts away, the doorway levitates and splits into twin portals that open a
// shared daylight sky-frame, prisms and orbs fly up and braid with ice/fire bands into a crown above the sky, the
// paper silhouettes turn to daylight and both women rise toward the sky-frame. Pure function of FF3DState + dt.
//
// Optics: every glow is BlendMode.Add on black; opaque pieces (painting, stone, sky) are bright and never grey.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc, spawn, ATLAS_RECTS, atlasUV, clamp01, lerp } from "./SkinHelpers";
import type { Spawned } from "./SkinHelpers";
import { WOMEN, pairs, smoothOutline, signedArea, triangulate, atlasUV as paintUV } from "../Women3D";
import type { V3, Q } from "./magritte-sculpture/sculpt";
import {
  add, sub, mul, norm, cross, smooth, hash, qAxis, qMul, qFromZ, qFromBasis, VIEW,
  toneTexture, skyTexture, rampTexture, glowTex, flameRibbonTexture, iceRibbonTexture, glintTexture,
  stoneShade, iceShade, goldShade, lathe, box, crystal, orb, band, facingSides, spline, bevelFrame,
} from "./magritte-sculpture/sculpt";

// ------------------------------------------------------------------ composition constants (stage cm)

const PX_W = 900, PX_H = 600, HINGE_Y = 590;
const BACK_Y = 8.75;                 // the floating triptych stands just behind the page top edge
const DOOR_LEV = 0.7, DOOR_LEV_FREED = 1.25;
const PORTAL_X_FREED = 8.7;
const PORTAL_SCALE = 1.25;
const CROWN: V3 = [0, 9.2, 6.55];
const CROWN_RX = 7.4, CROWN_RY = 1.25;
const LIFT = 0.25, LIFT_FREED = 0.45, STAND_DEG = 1.5, STAND_FREED_DEG = 17;
const ICE: V3 = [0.02, 0.07, 0.17], ICE_HI: V3 = [0.62, 0.9, 1.0];
const COOL: V3 = [0.42, 0.74, 1.0], WARM: V3 = [1.0, 0.58, 0.22], DAWN: V3 = [1.0, 0.9, 0.74];

/** Freed choreography, seconds after the latch: [start, duration]. */
const SEQ = {
  vitrine: [0, 1.3], curtains: [0, 1.6], ribbonsOut: [0, 1.8], doorRise: [0, 1.1], split: [0.8, 2.2],
  sky: [1.0, 2.2], hollowDay: [0.4, 2.2], rise: [0.3, 2.6], fly: [0.6, 2.0], crown: [2.0, 1.6], glints: [2.4, 1.2],
  end: 10,
};
function ph(fc: number, span: number[]): number { return smooth((fc - span[0]) / span[1]); }

type P2 = [number, number];

// ------------------------------------------------------------------ the module

type Woman = {
  side: number; hinge: V3; pivot: SceneObject;
  cut: Spawned; halo: Spawned; rim: Spawned; dusk: Spawned; day: Spawned;
};
type Mover = { object: SceneObject; mats: Material[]; seed: number; from: V3; dir: V3; to: V3; toDir: V3; len: number };

class MagritteSculpture implements FF3DModule {
  private ctx: FF3DContext;
  private root: SceneObject;
  private destroyed = false;
  private visible = true;
  private freed = false;
  private fc = 0;
  private lastT = 0;
  private cache = new Map<Material, number[]>();
  private sv = new vec3(0, 0, 0);
  private sq = new quat(1, 0, 0, 0);
  private sc = new vec4(1, 1, 1, 1);
  private errored = false;

  private ramp: Texture;
  private glow: Texture;
  private women: Woman[] = [];
  private vitrine: SceneObject;
  private vitrineMats: Material[] = [];
  private glassMat: Material;
  private crackMat: Material;
  private prisms: Mover[] = [];
  private orbs: Mover[] = [];
  private icicles: SceneObject;
  private icicleMat: Material;
  private flameCurtain: SceneObject;
  private flameCurtainMat: Material;
  private ribbons: { object: SceneObject; mat: Material; seed: number }[] = [];
  private portals: { object: SceneObject; stone: Material; dusk: Material; day: Material; side: number }[] = [];
  private skyFrame: SceneObject;
  private skyMat: Material;
  private skyRimMat: Material;
  private crownObj: SceneObject;
  private crownMats: Material[] = [];
  private sun: SceneObject;
  private sunMat: Material;
  private glints: { object: SceneObject; mat: Material; seed: number }[] = [];

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    this.root = global.scene.createSceneObject("Magritte Sculpture");
    this.root.setParent(ctx.parent);
    this.root.layer = ctx.parent.layer;
    this.placeStage();
    this.ramp = rampTexture(2);
    this.glow = glowTex(64);

    const stone = toneTexture([0.56, 0.47, 0.37], [1.0, 0.96, 0.88]);
    const ice = toneTexture(ICE, ICE_HI);
    const gold = toneTexture([0.22, 0.07, 0.0], [1.0, 0.74, 0.3]);
    const duskSky = skyTexture(false), daySky = skyTexture(true);

    WOMEN.forEach((spec, i) => this.women.push(this.buildWoman(spec.whole, spec.hingeX, i === 0 ? -1 : 1, duskSky, daySky)));
    this.vitrine = this.buildVitrine(ice);
    this.glassMat = this.vitrineMats[2];
    this.crackMat = this.vitrineMats[3];
    this.buildPrisms(ice);
    this.buildOrbs(gold);
    this.icicles = this.child("Ice curtain", this.root);
    this.icicleMat = this.buildIcicles(ice);
    this.flameCurtain = this.child("Flame curtain", this.root);
    this.flameCurtainMat = this.buildFlameCurtain();
    this.buildRibbons();
    this.skyFrame = this.child("Shared sky frame", this.root);
    this.skyMat = this.buildSkyFrame(daySky);
    this.skyRimMat = this.lastRim;
    for (const side of [-1, 1]) this.buildPortal(side, stone, duskSky, daySky);
    this.crownObj = this.child("Crown", this.root);
    this.buildCrown();
    this.sun = this.child("Crown light", this.root);
    this.sunMat = this.quadFacing(this.sun, 1, this.glow, 30);
    this.buildGlints();
    this.update(idle(), 0);
  }

  // ---------------------------------------------------------------- FF3DModule

  update(s: FF3DState, dt: number): void {
    if (this.destroyed) return;
    try { this.tick(s, dt); } catch (e) {
      if (!this.errored) { this.errored = true; print("[MagritteSculpture] update skipped: " + e); }
    }
  }
  setVisible(v: boolean): void { this.visible = v; if (!this.destroyed) this.root.enabled = v; }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try { this.root.destroy(); } catch (e) { print("[MagritteSculpture] cleanup skipped: " + e); }
    this.women = []; this.prisms = []; this.orbs = []; this.ribbons = []; this.portals = []; this.glints = [];
  }

  // ---------------------------------------------------------------- per frame

  private tick(s: FF3DState, dt: number): void {
    const step = isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const t = isFinite(s.t) ? Math.max(0, s.t) : 0;
    if (t + 0.5 < this.lastT && !s.freed) { this.freed = false; this.fc = 0; }
    this.lastT = t;
    if (s.freed && !this.freed) { this.freed = true; this.fc = t < 0.25 ? SEQ.end : 0; } // reopened solved: settled
    if (this.freed) this.fc = Math.min(SEQ.end + 60, this.fc + step);
    const fc = this.freed ? this.fc : 0, F = this.freed;
    const num = (x: number, d: number) => (isFinite(x) ? x : d);
    const frost = clamp01(num(s.frost, 0)), fire = clamp01(num(s.fire, 1)), crack = clamp01(num(s.crack, 0));
    const pull = clamp01(num(s.icePull, 0)), heat = clamp01(num(s.heat, 0)), tilt = Math.max(-1, Math.min(1, num(s.tilt, 0)));
    const calm = s.calm ? 1 : 0;
    const deg = Math.PI / 180;
    const breath = Math.sin(t * 2 * Math.PI / 6.2);
    const flick = 0.5 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 12.9 + 1.7) + 0.2 * Math.sin(t * 21.1 + 0.4);

    // Women: lifted cut-outs, rising toward the sky-frame when freed.
    const rise = F ? ph(fc, SEQ.rise) : 0, dayK = F ? ph(fc, SEQ.hollowDay) : 0;
    this.women.forEach((w, i) => {
      const lift = lerp(LIFT, LIFT_FREED, rise) + 0.05 * breath;
      const stand = lerp(STAND_DEG, STAND_FREED_DEG, rise) * deg;
      const roll = (F ? 0 : (i === 0 ? -0.4 : 0.6) * Math.sin(t * (i === 0 ? 0.8 : 1.1))) * deg - tilt * 1.5 * deg;
      this.place(w.pivot, w.hinge[0], w.hinge[1], w.hinge[2] + lift, qMul(qAxis(stand, 1, 0, 0), qAxis(roll, 0, 0, 1)), 1, 1, 1);
      const trappedTint = i === 0 ? [lerp(1, 0.92, frost), lerp(1, 0.97, frost), 1] : [1, lerp(1, 0.95, fire), lerp(1, 0.9, fire)];
      this.color(w.cut.material, lerp(trappedTint[0], 1, rise), lerp(trappedTint[1], 1, rise), lerp(trappedTint[2], 1, rise), 1);
      const base = i === 0 ? COOL : WARM;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 6);
      const trappedI = i === 0 ? 0.5 + 0.35 * frost + 0.3 * pull : 0.55 + 0.35 * fire * (1 - 0.4 * calm) + 0.12 * flick * fire;
      const I = lerp(trappedI * 0.8, 0.36 + 0.1 * pulse, rise);
      const c = [lerp(base[0], DAWN[0], rise), lerp(base[1], DAWN[1], rise), lerp(base[2], DAWN[2], rise)];
      this.color(w.halo.material, c[0] * I, c[1] * I, c[2] * I, 1);
      this.color(w.rim.material, c[0] * I * 0.55, c[1] * I * 0.55, c[2] * I * 0.55, 1);
      this.color(w.day.material, 1, 1, 1, dayK);
    });

    // Ice vitrine around the Ice Woman: glass weakens with heat, cracks with s.crack, lifts away when freed.
    const vk = F ? ph(fc, SEQ.vitrine) : 0;
    const vI = 0.75 * (0.6 + 0.4 * frost) * (1 - vk);
    this.place(this.vitrine, 0, 0, 0.6 * pull + 3.5 * vk, null, 1, 1, 1);
    this.vitrine.enabled = vI > 0.01;
    this.color(this.vitrineMats[0], vI, vI, vI, 1);
    this.color(this.vitrineMats[1], vI, vI, vI, 1);
    const gI = 0.16 * (0.5 + frost) * (1 - 0.5 * pull) * (1 - vk);
    this.color(this.glassMat, gI * 0.8, gI * 0.95, gI, 1);
    const cI = (F ? 1 : crack) * (0.55 + 0.45 * heat) * (1 - vk);
    this.color(this.crackMat, cI * 0.85, cI * 0.95, cI, 1);

    // Prisms (ice) and orbs (brass): orbit their woman, then fly up into the crown.
    this.prisms.forEach((p, k) => this.moveMover(p, k, t, fc, F, 0.95 + 0.1 * Math.sin(t * 1.3 + k), true));
    this.orbs.forEach((p, k) => this.moveMover(p, k + this.prisms.length, t, fc, F, 0.75 + 0.25 * fire * (1 - 0.35 * calm), false));

    // Floating triptych wings dissolve on freedom (their matter becomes the crown).
    const ck = F ? ph(fc, SEQ.curtains) : 0;
    const iI = (0.65 + 0.35 * frost) * (1 - ck);
    this.place(this.icicles, 0, 0, 0.12 * Math.sin(t * 0.7) + 1.5 * ck, null, 1, 1, 1);
    this.color(this.icicleMat, iI, iI, iI, 1);
    this.icicles.enabled = iI > 0.01;
    const fI = (0.35 + 0.6 * fire * (1 - 0.45 * calm) + 0.08 * flick) * (1 - ck);
    this.place(this.flameCurtain, 0, 0, 0.1 * Math.sin(t * 0.9 + 1) + 1.5 * ck, null, 1, 1, 1);
    this.color(this.flameCurtainMat, fI * 1.7, fI * 1.35, fI * 1.05, 1);
    this.flameCurtain.enabled = fI > 0.01;

    // Flame ribbons around the Fire Woman: sway, flicker, then spiral up and out.
    const rk = F ? ph(fc, SEQ.ribbonsOut) : 0;
    this.ribbons.forEach(r => {
      const sway = (2.5 * Math.sin(t * 1.4 + r.seed) + 1.2 * flick) * deg * (1 - rk);
      const sc = 1 + 0.04 * Math.sin(t * 3.1 + r.seed);
      this.place(r.object, 0, 0, 3 * rk, qAxis(sway, 0, 0, 1), sc, sc, sc);
      const I = (0.35 + 0.5 * fire * (1 - 0.4 * calm) + 0.1 * flick) * (1 - rk);
      this.color(r.mat, I, I, I, 1);
      r.object.enabled = I > 0.01;
    });

    // The threshold: one levitating doorway that tips with the puzzle's balance, then splits into twin portals.
    const up = F ? ph(fc, SEQ.doorRise) : 0, split = F ? ph(fc, SEQ.split) : 0, skyK = F ? ph(fc, SEQ.sky) : 0;
    this.portals.forEach(p => {
      const x = p.side * PORTAL_X_FREED * split;
      const z = lerp(DOOR_LEV, DOOR_LEV_FREED, up) + 0.08 * Math.sin(t * 0.6 + p.side) * (1 - split);
      const r = qAxis((F ? -p.side * 4 * split : tilt * 5) * deg, 0, 1, 0);
      this.place(p.object, x, BACK_Y, z, r, PORTAL_SCALE, PORTAL_SCALE, PORTAL_SCALE);
      this.color(p.day, 1, 1, 1, Math.max(dayK, skyK));
    });
    this.portals[1].object.enabled = F && split > 0.001; // identical twin hidden until it separates
    const skyW = lerp(0.18, 1, skyK);
    this.place(this.skyFrame, 0, BACK_Y + 0.2, lerp(DOOR_LEV, DOOR_LEV_FREED, up), null, skyW, 1, 1);
    this.color(this.skyMat, 1, 1, 1, skyK);
    this.color(this.skyRimMat, skyK, skyK, skyK, 1);
    this.skyFrame.enabled = skyK > 0.001;

    // Crown of intertwined ice and fire bands, and its light.
    const crK = F ? ph(fc, SEQ.crown) : 0;
    this.crownObj.enabled = crK > 0.001;
    this.place(this.crownObj, CROWN[0], CROWN[1], CROWN[2] + 0.08 * Math.sin(t * 0.8), qAxis(0.05 * Math.sin(t * 0.3), 0, 0, 1), 1, 1, 1);
    const pulse = 0.85 + 0.15 * Math.sin(t * 2 * Math.PI / 5);
    this.crownMats.forEach(m => this.color(m, crK * pulse, crK * pulse, crK * pulse, 1));
    this.sun.enabled = crK > 0.001;
    const sunS = 4 + 3 * crK;
    this.place(this.sun, CROWN[0], CROWN[1], CROWN[2] + 0.4, null, sunS * 2.2, sunS, sunS);
    const sI = crK * 0.38 * pulse;
    this.color(this.sunMat, sI * DAWN[0], sI * DAWN[1], sI * DAWN[2], 1);

    // Joyful glints drifting up between the women once the crown forms.
    const gK = F ? ph(fc, SEQ.glints) : 0;
    this.glints.forEach(g => {
      g.object.enabled = gK > 0.001;
      if (!g.object.enabled) return;
      const life = (fc * 0.12 + g.seed) % 1;
      // they rise in the open air around the sky-frame, behind the women's heads (never across a face)
      const x = (hash(g.seed * 100, 1, 2) - 0.5) * 19, y = BACK_Y - 0.6 + hash(g.seed * 100, 2, 2) * 1.4;
      const z = 0.3 + life * 7.2;
      const k = gK * Math.sin(Math.PI * life);
      this.place(g.object, x + 0.4 * Math.sin(fc + g.seed * 9), y, z, qAxis(fc * 1.5 + g.seed * 6, 0, 0, 1), 1, 1, 1);
      const warm = g.seed > 0.5;
      this.color(g.mat, k * (warm ? 1 : 0.6), k * (warm ? 0.8 : 0.85), k * (warm ? 0.5 : 1), 1);
    });
  }

  private moveMover(p: Mover, k: number, t: number, fc: number, F: boolean, intensity: number, isPrism: boolean): void {
    const st = SEQ.fly[0] + 0.1 * (k % 12);
    const f = F ? smooth((fc - st) / SEQ.fly[1]) : 0;
    // trapped: a slow, quiet orbit around the home position (orbs travel a wider ellipse around the Fire Woman)
    const a = t * (isPrism ? 0.35 : 0.42) + p.seed * 6.283;
    const home: V3 = isPrism
      ? [p.from[0] + 0.22 * Math.cos(a), p.from[1] + 0.22 * Math.sin(a), p.from[2] + 0.18 * Math.sin(a * 1.7)]
      : [p.from[0] + 4.1 * Math.cos(a), p.from[1] + 2.0 * Math.sin(a), p.from[2] + 0.5 * Math.sin(a * 2)];
    // freed: slot on the slowly turning crown
    const ca = p.seed * 6.283 + fc * 0.12;
    const slot: V3 = [CROWN[0] + CROWN_RX * Math.cos(ca), CROWN[1] + CROWN_RY * Math.sin(ca), CROWN[2] + (isPrism ? p.len * 0.42 : 0.05)];
    // arc the flight upward so pieces rise rather than slide across the faces
    const mid = add(mul(add(home, slot), 0.5), [0, 0, 3]);
    const g = f, a1 = add(mul(home, (1 - g) * (1 - g)), add(mul(mid, 2 * g * (1 - g)), mul(slot, g * g)));
    const toDir: V3 = norm([Math.cos(ca) * 0.25, Math.sin(ca) * 0.1, 1]);
    const dir = norm(add(mul(p.dir, 1 - f), mul(toDir, f)));
    const spin = qAxis(t * (isPrism ? 0.6 : 1.2) + p.seed * 4, 0, 0, 1);
    const sc = isPrism ? lerp(1, 0.85, f) : 1;
    this.place(p.object, a1[0], a1[1], a1[2], qMul(qFromZ(dir), spin), sc, sc, sc);
    const I = intensity * (F ? lerp(1, 1.15, f) : 1);
    this.color(p.mats[0], I, I, I, 1);
    if (p.mats[1]) this.color(p.mats[1], I * 0.55, I * 0.42, I * 0.2, 1);
  }

  // ---------------------------------------------------------------- building

  private placeStage(): void {
    const L = this.ctx.layout;
    const cm = L.cm > 0 ? L.cm : 1;
    const v = (p: vec3): V3 => [p.x, p.y, p.z];
    const o = v(L.toLocal(0.5, 0.5, 0));
    const A = sub(v(L.toLocal(1, 0.5, 0)), v(L.toLocal(0, 0.5, 0))), B = sub(v(L.toLocal(0.5, 1, 0)), v(L.toLocal(0.5, 0, 0)));
    let N = sub(v(L.toLocal(0.5, 0.5, 1)), o);
    if (Math.hypot(N[0], N[1], N[2]) < 1e-9) N = cross(A, B);
    const a = norm(A), n = norm(N), b = cross(n, a);
    this.pageW = Math.hypot(A[0], A[1], A[2]) / cm || 24;
    this.pageH = Math.hypot(B[0], B[1], B[2]) / cm || 16;
    const q = qFromBasis(a, b, n), tr = this.root.getTransform();
    tr.setLocalPosition(new vec3(o[0], o[1], o[2]));
    tr.setLocalRotation(new quat(q[0], q[1], q[2], q[3]));
    tr.setLocalScale(new vec3(cm, cm, cm));
  }
  private pageW = 24;
  private pageH = 16;
  /** Painting pixel (900 x 600, y down) -> stage cm. */
  private px(x: number, y: number): P2 { return [(x / PX_W - 0.5) * this.pageW, (0.5 - y / PX_H) * this.pageH]; }

  private buildWoman(whole: number[], hingeX: number, side: number, duskSky: Texture, daySky: Texture): Woman {
    let outPx = smoothOutline(pairs(whole));
    let pts = outPx.map(p => this.px(p[0], p[1]));
    if (signedArea(pts) < 0) { pts = pts.slice().reverse(); outPx = outPx.slice().reverse(); }
    const tris = triangulate(pts);
    const h = this.px(hingeX, HINGE_Y), hinge: V3 = [h[0], h[1], 0];
    const name = side < 0 ? "Ice Woman" : "Fire Woman";
    const pivot = this.child(name, this.root);

    // painted cut-out (front cap only: no dark walls), samples the painting at the exact pixels it covers
    const cut = new MeshAcc();
    pts.forEach((p, i) => { const uv = paintUV(outPx[i][0], outPx[i][1]); cut.v(p[0] - h[0], p[1] - h[1], 0, uv[0], uv[1]); });
    for (let i = 0; i < tris.length; i += 3) cut.tri(tris[i], tris[i + 1], tris[i + 2]);
    const cutS = spawn(this.ctx, pivot, name + " cut-out", cut, this.ctx.atlas, BlendMode.Normal, 12);
    cutS.material.mainPass.depthWrite = true;

    // luminous halo outside and rim light just inside the silhouette (Add: light, never a grey band)
    const normals = this.outward(pts);
    // no halo where the silhouette runs along the page border (that would read as a glowing page edge, not a figure)
    const inner = outPx.map(q => smooth(Math.min(q[0] - 40, PX_W - 40 - q[0], PX_H - 44 - q[1], q[1] - 30) / 40));
    const ring = (w: number, z: number, inward: boolean): MeshAcc => {
      const acc = new MeshAcc(), a: number[] = [], b: number[] = [];
      pts.forEach((p, i) => {
        const n = normals[i], d = (inward ? -w : w) * inner[i];
        a.push(acc.v(p[0] - h[0], p[1] - h[1], z, lerp(0.98, 0.02, inner[i]), 0.5));
        b.push(acc.v(p[0] - h[0] + n[0] * d, p[1] - h[1] + n[1] * d, z, 0.98, 0.5));
      });
      for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; acc.tri(a[i], b[i], b[j]); acc.tri(a[i], b[j], a[j]); }
      return acc;
    };
    const halo = spawn(this.ctx, pivot, name + " halo", ring(0.4, -0.01, false), this.ramp, BlendMode.Add, 22);
    const rim = spawn(this.ctx, pivot, name + " rim light", ring(0.26, 0.01, true), this.ramp, BlendMode.Add, 23);

    // the silhouette left in the paper is full of sky (Magritte): blue hour while trapped, daylight when freed
    const hollow = (): MeshAcc => {
      const acc = new MeshAcc();
      // the bottom edge is pulled up a little so the lifted figure's hem always overlaps it (no sky seam at the hem)
      pts.forEach((q, i) => {
        const p = outPx[i][1] > 528 ? this.px(outPx[i][0], 528) : q;
        acc.v(p[0], p[1], 0.03, clamp01(0.06 + 0.88 * (p[1] / this.pageH + 0.5)), clamp01(p[0] / this.pageW + 0.5));
      });
      for (let i = 0; i < tris.length; i += 3) acc.tri(tris[i], tris[i + 1], tris[i + 2]);
      return acc;
    };
    const dusk = spawn(this.ctx, this.root, name + " sky silhouette (blue hour)", hollow(), duskSky, BlendMode.Normal, 2);
    const day = spawn(this.ctx, this.root, name + " sky silhouette (day)", hollow(), daySky, BlendMode.Normal, 3);
    return { side, hinge, pivot, cut: cutS, halo, rim, dusk, day };
  }

  /** Mitred outward unit normals for a CCW polygon. */
  private outward(p: P2[]): P2[] {
    const n = p.length;
    return p.map((q, i) => {
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
      const e1 = norm([q[0] - a[0], q[1] - a[1], 0]), e2 = norm([b[0] - q[0], b[1] - q[1], 0]);
      const n1: P2 = [e1[1], -e1[0]], n2: P2 = [e2[1], -e2[0]];
      let m: P2 = [n1[0] + n2[0], n1[1] + n2[1]];
      const l = Math.hypot(m[0], m[1]);
      if (l < 1e-4) return n1;
      m = [m[0] / l, m[1] / l];
      const k = Math.min(1.8, 1 / Math.max(0.55, m[0] * n1[0] + m[1] * n1[1]));
      return [m[0] * k, m[1] * k];
    });
  }

  private buildVitrine(ice: Texture): SceneObject {
    const obj = this.child("Ice vitrine", this.root);
    const [x0, yTop] = this.px(20, 26), [x1, yBot] = this.px(446, 580);
    const z = 1.75;
    // bevelled ice frame floating parallel to the page
    const frame = new MeshAcc();
    bevelFrame(frame, x0, yBot, x1, yTop, z, 0.26, iceShade);
    this.vitrineMats.push(spawn(this.ctx, obj, "Vitrine frame", frame, ice, BlendMode.Add, 26).material);
    // four razor corner posts, standing a breath off the paper (cantilevered: they never touch it)
    const posts = new MeshAcc();
    const corners: P2[] = [[x0, yBot], [x1, yBot], [x0, yTop], [x1, yTop]];
    corners.forEach((c, i) => {
      const a = new MeshAcc();
      crystal(a, z - 0.1, 0.11, 6, iceShade, i);
      const off = posts.vertexCount;
      for (let k = 0; k < a.data.length; k += 5) posts.v(a.data[k] + c[0], a.data[k + 1] + c[1], a.data[k + 2] + z / 2 + 0.05, a.data[k + 3], a.data[k + 4]);
      for (const ix of a.indices) posts.indices.push(ix + off);
    });
    this.vitrineMats.push(spawn(this.ctx, obj, "Vitrine posts", posts, ice, BlendMode.Add, 26).material);
    // glass: two diagonal glints in the lower corners only (the face stays clear)
    const glass = new MeshAcc();
    const glint = (cx: number, cy: number, len: number, w: number) => {
      const a = 0.85, ux = Math.cos(a) * len / 2, uy = Math.sin(a) * len / 2, vx = -Math.sin(a) * w / 2, vy = Math.cos(a) * w / 2;
      glass.quad([cx - ux + vx, cy - uy + vy, z], [cx + ux + vx, cy + uy + vy, z], [cx + ux - vx, cy + uy - vy, z], [cx - ux - vx, cy - uy - vy, z], { u0: 0, v0: 0, u1: 1, v1: 1 });
    };
    const g1 = this.px(120, 470), g2 = this.px(165, 505), g3 = this.px(395, 520);
    glint(g1[0], g1[1], 5.2, 0.9); glint(g2[0], g2[1], 3.6, 0.35); glint(g3[0], g3[1], 2.6, 0.45);
    this.vitrineMats.push(spawn(this.ctx, obj, "Vitrine glass glints", glass, glintTexture(), BlendMode.Add, 27).material);
    // hairline cracks radiating from the corner nearest the heat (bottom right, by the hands), away from the face
    const cracks = new MeshAcc();
    const start = this.px(440, 572);
    for (let k = 0; k < 6; k++) {
      let x = start[0], y = start[1], dir = Math.PI * (0.55 + 0.4 * k / 5) + (hash(k, 1, 9) - 0.5) * 0.2;
      const path: V3[] = [[x, y, z + 0.02]];
      const steps = 5 + Math.floor(hash(k, 2, 9) * 4);
      for (let j = 0; j < steps; j++) {
        dir += (hash(k, j, 13) - 0.5) * 0.7;
        const l = 0.45 + hash(k, j, 17) * 0.5;
        x += Math.cos(dir) * l; y += Math.sin(dir) * l;
        path.push([x, y, z + 0.02]);
      }
      band(cracks, path, path.map(() => [0, 0, 0] as V3).map((_, i) => {
        const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], d = norm(sub(b, a));
        return [-d[1], d[0], 0] as V3;
      }), tt => 0.07 * (1 - tt * 0.8));
    }
    this.vitrineMats.push(spawn(this.ctx, obj, "Vitrine cracks", cracks, iceRibbonTexture(), BlendMode.Add, 28).material);
    return obj;
  }

  private buildPrisms(ice: Texture): void {
    // home positions (painting px, height cm, length cm, tilt) chosen to ring the Ice Woman outside her face
    const homes: [number, number, number, number, number, number][] = [
      [-34, 90, 2.6, 2.6, -1.2, 0.9], [150, -26, 2.4, 2.2, -1.6, 0.5], [-48, 260, 2.0, 2.4, -0.3, -1.4],
      [-30, 440, 2.8, 2.8, -1.4, -0.6], [190, 622, 1.6, 2.2, 1.5, -0.4], [372, 620, 1.4, 1.9, 0.6, -1.3],
      [318, -34, 2.6, 1.8, 1.0, 1.2], [20, -16, 3.0, 2.0, -0.4, 1.5], [-6, 600, 2.0, 1.6, -1.5, -0.9],
    ];
    homes.forEach((h, k) => {
      const obj = this.child("Ice prism " + k, this.root);
      const acc = new MeshAcc();
      crystal(acc, h[3], 0.13 + 0.035 * (k % 3), 6, iceShade, k * 0.7);
      const m = spawn(this.ctx, obj, "Ice prism " + k + " facets", acc, ice, BlendMode.Add, 30).material;
      const p = this.px(h[0], h[1]);
      this.prisms.push({ object: obj, mats: [m], seed: k / homes.length, from: [p[0], p[1], h[2]], dir: norm([h[4], h[5], 1]), to: [0, 0, 0], toDir: [0, 0, 1], len: h[3] });
    });
  }

  private buildOrbs(gold: Texture): void {
    const centre = this.px(735, 430);
    for (let k = 0; k < 4; k++) {
      const obj = this.child("Brass orb " + k, this.root);
      const acc = new MeshAcc();
      orb(acc, 0.34 + 0.06 * (k % 2), 8, goldShade);
      const m = spawn(this.ctx, obj, "Brass orb " + k + " facets", acc, gold, BlendMode.Add, 31).material;
      const halo = this.child("Brass orb " + k + " glow", obj);
      const gm = this.quadFacing(halo, 1.5, this.glow, 32);
      this.orbs.push({ object: obj, mats: [m, gm], seed: (k + 0.5) / 4 + 0.03, from: [centre[0], centre[1], 1.9], dir: [0, 0, 1], to: [0, 0, 0], toDir: [0, 0, 1], len: 0.7 });
    }
  }

  private buildIcicles(ice: Texture): Material {
    // a curtain of razor crystals hanging from nothing, top-left of the triptych
    const acc = new MeshAcc();
    const xs = [-10.6, -9.7, -8.9, -8.0, -7.2, -6.3, -5.5];
    xs.forEach((x, k) => {
      const len = 2.4 + 2.2 * hash(k, 3, 4) * (k % 2 ? 0.6 : 1);
      const a = new MeshAcc();
      crystal(a, len, 0.2 + 0.07 * hash(k, 5, 4), 6, iceShade, k);
      const off = acc.vertexCount, top = 6.4 - 0.25 * Math.abs(k - 3);
      for (let i = 0; i < a.data.length; i += 5) acc.v(a.data[i] + x, a.data[i + 1] + BACK_Y, a.data[i + 2] + top - len / 2, a.data[i + 3], a.data[i + 4]);
      for (const ix of a.indices) acc.indices.push(ix + off);
    });
    // a thin floating ice lintel they hang from
    box(acc, [-8.05, BACK_Y, 6.55], 3.0, 0.18, 0.09, iceShade);
    return spawn(this.ctx, this.icicles, "Ice curtain crystals", acc, ice, BlendMode.Add, 29).material;
  }

  private buildFlameCurtain(): Material {
    // Joy's flame tongues hanging in mid-air, top-right of the triptych (upright, facing the reader)
    const acc = new MeshAcc(), r = atlasUV(ATLAS_RECTS.flameDrips, 3);
    const cx = 8.05, w = 6.2, hgt = w * (209 / 294), top = 6.6;
    acc.quad([cx - w / 2, BACK_Y, top], [cx + w / 2, BACK_Y, top], [cx + w / 2, BACK_Y, top - hgt], [cx - w / 2, BACK_Y, top - hgt], r);
    return spawn(this.ctx, this.flameCurtain, "Flame curtain tongues", acc, this.ctx.atlas, BlendMode.Add, 29).material;
  }

  private buildRibbons(): void {
    const tex = flameRibbonTexture();
    // sinuous ribbons around the Fire Woman: along her back, across her lap, curling over her hair (never the face)
    const paths: [number, number, number][][] = [
      [[872, 560, 0.3], [884, 430, 1.2], [850, 300, 2.0], [880, 200, 2.4], [820, 120, 2.8], [740, 70, 3.0], [690, 40, 2.6]],
      [[548, 575, 0.4], [640, 520, 1.4], [760, 548, 1.9], [840, 470, 1.4], [890, 500, 0.9]],
      [[790, 330, 0.9], [850, 260, 1.8], [810, 190, 2.5], [865, 140, 3.0], [900, 96, 2.6]],
    ];
    paths.forEach((ctrl, k) => {
      const obj = this.child("Flame ribbon " + k, this.root);
      const pts = spline(ctrl.map(c => { const p = this.px(c[0], c[1]); return [p[0], p[1], c[2]] as V3; }), 30);
      const acc = new MeshAcc();
      band(acc, pts, facingSides(pts), tt => (k === 2 ? 0.7 : 1.05) * Math.sin(Math.PI * Math.pow(tt, 0.8)) + 0.05);
      const s = spawn(this.ctx, obj, "Flame ribbon " + k + " band", acc, tex, BlendMode.Add, 33);
      this.ribbons.push({ object: obj, mat: s.material, seed: k * 1.9 });
    });
  }

  private lastRim!: Material;
  private buildSkyFrame(daySky: Texture): Material {
    // a wide upright pane of daylight (shared by both women), hidden behind the doorway until it opens
    const acc = new MeshAcc(), hw = 7.6, z0 = 0.35, z1 = 5.0;
    const a = acc.v(-hw, 0, z1, 1, 0), b = acc.v(hw, 0, z1, 1, 1), c = acc.v(hw, 0, z0, 0.04, 1), d = acc.v(-hw, 0, z0, 0.04, 0);
    acc.tri(a, d, c); acc.tri(a, c, b);
    const sky = spawn(this.ctx, this.skyFrame, "Shared sky pane", acc, daySky, BlendMode.Normal, 4);
    // thin gilt rails top and bottom (Add)
    const rails = new MeshAcc();
    for (const z of [z1 + 0.06, z0 - 0.06]) rails.quad([-hw, -0.02, z + 0.05], [hw, -0.02, z + 0.05], [hw, -0.02, z - 0.05], [-hw, -0.02, z - 0.05], { u0: 0.95, v0: 0.4, u1: 0.95, v1: 0.6 });
    this.lastRim = spawn(this.ctx, this.skyFrame, "Shared sky gilt rails", rails, toneTexture([0.3, 0.16, 0.02], [1.0, 0.82, 0.45]), BlendMode.Add, 25).material;
    return sky.material;
  }

  private buildPortal(side: number, stone: Texture, duskSky: Texture, daySky: Texture): void {
    const obj = this.child(side < 0 ? "Threshold portal (left)" : "Threshold portal (right)", this.root);
    const acc = new MeshAcc();
    const jamb: [number, number][] = [
      [0, 0], [0, 0.42], [0.2, 0.42], [0.28, 0.3], [0.55, 0.26], [1.05, 0.36], [1.5, 0.44], [1.95, 0.38],
      [2.45, 0.24], [3.1, 0.17], [3.35, 0.17], [3.42, 0.32], [3.56, 0.32], [3.62, 0.0],
    ];
    for (const x of [-1.85, 1.85]) lathe(acc, [x, 0, 0], jamb, 8, stoneShade, Math.PI / 8);
    box(acc, [0, 0, 3.86], 2.45, 0.46, 0.24, stoneShade);   // lintel
    box(acc, [0, 0, 4.17], 2.2, 0.38, 0.07, stoneShade);    // cornice
    // Magritte's bilboquet ball balanced on the lintel
    const ball: [number, number][] = [];
    for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + i / 6 * Math.PI; ball.push([0.48 + Math.sin(a) * 0.48, Math.max(0, Math.cos(a) * 0.48)]); }
    lathe(acc, [0, 0, 4.24], ball, 8, stoneShade);
    const st = spawn(this.ctx, obj, "Portal stone", acc, stone, BlendMode.Normal, 6);
    st.material.mainPass.depthWrite = true;
    // the opening holds a sky: blue hour while trapped, daylight when freed
    const sky = (tex: Texture, order: number, nm: string): Material => {
      const q = new MeshAcc(), hw = 1.5, z0 = 0.05, z1 = 3.62, y = 0.05;
      const a = q.v(-hw, y, z1, 1, 0.3), b = q.v(hw, y, z1, 1, 0.7), c = q.v(hw, y, z0, 0.04, 0.7), d = q.v(-hw, y, z0, 0.04, 0.3);
      q.tri(a, d, c); q.tri(a, c, b);
      return spawn(this.ctx, obj, nm, q, tex, BlendMode.Normal, order).material;
    };
    const dusk = sky(duskSky, 5, "Portal sky (blue hour)");
    const day = sky(daySky, 5, "Portal sky (day)");
    this.portals.push({ object: obj, stone: st.material, dusk, day, side });
  }

  private buildCrown(): void {
    const bands: [Texture, number][] = [[flameRibbonTexture(), 1], [iceRibbonTexture(), -1]];
    bands.forEach(([tex, sgn], k) => {
      const pts: V3[] = [];
      const n = 72;
      for (let i = 0; i <= n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([CROWN_RX * Math.cos(a), CROWN_RY * Math.sin(a), sgn * 0.28 * Math.sin(a * 5)]);
      }
      // braid: each band rides above then below the other; the band stands upright like a crown's circlet
      const acc = new MeshAcc();
      band(acc, pts, pts.map(() => [0, 0, 1] as V3), () => 0.34);
      // U runs 0..1 along the whole loop: remap so the texture's tip fade does not cut the circlet
      for (let i = 0; i < acc.data.length; i += 5) acc.data[i + 3] = 0.3 + 0.4 * (0.5 + 0.5 * Math.sin(acc.data[i + 3] * Math.PI * 10 + k));
      this.crownMats.push(spawn(this.ctx, this.crownObj, k ? "Crown ice band" : "Crown flame band", acc, tex, BlendMode.Add, 34).material);
    });
  }

  private buildGlints(): void {
    const tex = glintTexture();
    for (let k = 0; k < 16; k++) {
      const obj = this.child("Freedom glint " + k, this.root);
      const acc = new MeshAcc(), s = 0.22 + 0.2 * hash(k, 9, 9);
      // a four-point star: two crossed glints
      acc.quad([-s * 2, s * 0.3, 0], [s * 2, s * 0.3, 0], [s * 2, -s * 0.3, 0], [-s * 2, -s * 0.3, 0], { u0: 0, v0: 0, u1: 1, v1: 1 });
      acc.quad([-s * 0.3, s * 2, 0], [s * 0.3, s * 2, 0], [s * 0.3, -s * 2, 0], [-s * 0.3, -s * 2, 0], { u0: 0, v0: 1, u1: 1, v1: 0 });
      // second quad: u along y (rotate uv) so the glint runs vertically
      const off = acc.data.length - 20;
      acc.data[off + 3] = 0; acc.data[off + 4] = 0; acc.data[off + 8] = 0; acc.data[off + 9] = 1;
      acc.data[off + 13] = 1; acc.data[off + 14] = 1; acc.data[off + 18] = 1; acc.data[off + 19] = 0;
      const m = spawn(this.ctx, obj, "Freedom glint " + k + " star", acc, tex, BlendMode.Add, 36).material;
      this.glints.push({ object: obj, mat: m, seed: (k + 0.5) / 16 });
    }
  }

  /** Unit quad facing the reader (perpendicular to VIEW), centred on `obj`, scaled by `size`. Returns its material. */
  private quadFacing(obj: SceneObject, size: number, tex: Texture, order: number): Material {
    const right: V3 = [1, 0, 0], up = norm(cross(VIEW, right));
    const h = size / 2, p = (x: number, y: number): V3 => add(mul(right, x * h), mul(up, y * h));
    const acc = new MeshAcc();
    acc.quad(p(-1, 1), p(1, 1), p(1, -1), p(-1, -1), { u0: 0, v0: 0, u1: 1, v1: 1 });
    return spawn(this.ctx, obj, obj.name + " quad", acc, tex, BlendMode.Add, order).material;
  }

  // ---------------------------------------------------------------- Lens plumbing

  private child(name: string, parent: SceneObject): SceneObject {
    const o = global.scene.createSceneObject(name);
    o.setParent(parent);
    o.layer = parent.layer;
    return o;
  }
  private place(o: SceneObject, x: number, y: number, z: number, r: Q | null, sx: number, sy: number, sz: number): void {
    const tr = o.getTransform();
    this.sv.x = x; this.sv.y = y; this.sv.z = z; tr.setLocalPosition(this.sv);
    if (r) { this.sq.w = r[0]; this.sq.x = r[1]; this.sq.y = r[2]; this.sq.z = r[3]; tr.setLocalRotation(this.sq); }
    this.sv.x = sx; this.sv.y = sy; this.sv.z = sz; tr.setLocalScale(this.sv);
  }
  /** Sets baseColor only when it visibly changed. */
  private color(m: Material, r: number, g: number, b: number, a: number): void {
    const last = this.cache.get(m);
    if (last && Math.abs(last[0] - r) < 0.003 && Math.abs(last[1] - g) < 0.003 && Math.abs(last[2] - b) < 0.003 && Math.abs(last[3] - a) < 0.003) return;
    this.cache.set(m, [r, g, b, a]);
    this.sc.x = r; this.sc.y = g; this.sc.z = b; this.sc.w = a;
    m.mainPass.baseColor = this.sc;
  }
}

function idle(): FF3DState {
  return { t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0,
    icicles: 0, calm: false, icePull: 0, freed: false };
}

export const magritteSculptureSkin: FF3DSkin = {
  id: "magritte-sculpture",
  name: "Magritte Sculpture",
  tagline: "A floating Brussels-surrealist sculpture: sky-filled silhouettes, a baluster threshold that splits into twin portals, and a crown of ice and fire",
  build(ctx: FF3DContext): FF3DModule[] {
    return [new MagritteSculpture({ ...ctx, material: ctx.material.clone() })];
  },
};
export default magritteSculptureSkin;
