// Variant D — "Twin Elemental Orrery". 100% volumetric 3D (no atlas, no cards): the open book projects a towering kinetic
// astrolabe. Trapped: a Frost Goddess and an Ember Goddess, each caged by three nested counter-rotating gimbal rings,
// divided by a brass meridian with a twin-helix locking pendulum. Freed (s.freed): the meridian splits into two golden
// compass arcs, the six rings unlock and tilt into one shared concentric halo over the book, the women levitate, turn
// toward each other and reach across the spine, and a double-helix aurora bridge of ice diamonds and gold shards blooms
// between their hands. Lens Studio runtime APIs only; pure function of FF3DState + dt.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc3D, addTorusRing, addFacetedCrystal, addTube, addLathe, spawn3D } from "./Sculpt3DHelpers";
import type { P3, Style } from "./Sculpt3DHelpers";
import type { Spawned } from "./SkinHelpers";
import type { Q } from "./celestial-orrery/sculpt";
import {
  v3norm, v3lerp, smooth01, rotZv, qAxis, qMul, qSlerp, qFromTo, setRot, setScl, setP, setTint, makeNode, addGem,
  SHOULDER, UPPER_LEN, FORE_LEN, HEART, buildFrostBody, buildEmberBody, buildUpperArm, buildForearm, buildFrostChain, buildOrbitalShackle,
} from "./celestial-orrery/sculpt";

// ------------------------------------------------------------------ composition (cm)
const CAGE_F: P3 = [-6.3, 0.4, 6.8], CAGE_E: P3 = [6.3, 0.4, 6.8];
const RING_R = [5.1, 4.5, 3.9];                       // outer, middle, inner gimbal radius
const HALO_C: P3 = [0.6, 1.8, 7.1], HALO_TILT = 1.0;    // shared halo: near-vertical disc leaning back behind both women
const HALO_R_FROST = [6.9, 5.8, 4.7], HALO_R_EMBER = [7.45, 6.35, 5.25];
const FACE_YAW = [-0.1, -0.4];                        // outer rings face the reader so they frame (never cross) the faces
const H = 6.6;                                       // goddess height
const F_TRAP: P3 = [-6.3, 0.4, 3.6], E_TRAP: P3 = [6.3, 0.4, 3.6];
const F_FREE: P3 = [-4.0, -1.0, 5.0], E_FREE: P3 = [4.0, -1.0, 5.0];
const F_YAW = [-0.35, 0.42], E_YAW = [-0.15, -0.85];
const APEX_TRAP: P3 = [0, 0.4, 12.6], APEX_FREE: P3 = [0, 2.0, 11.7], LEG_LEN = 10.4, LEG_OPEN = 1.15;
const DURATION = 3.6;                                  // seconds for the full freed transformation
const DOWN: P3 = [0, 0, -1];

type Arm = { side: number; upper: SceneObject; fore: SceneObject };
type Goddess = { root: SceneObject; heart: SceneObject; arms: Arm[]; trapPos: P3; freePos: P3; yaw: number[];
  trapArm(side: number, t: number): [P3, P3]; freeArm(side: number, t: number): [P3, P3] };
type Ring = { node: SceneObject; teeth: Spawned | null; ribbon: Spawned | null; frost: boolean; idx: number; base: P3; haloR: number };

const ph = (p: number, a: number, b: number): number => smooth01((p - a) / (b - a));

function handWorld(pos: P3, yaw: number, side: number, up: P3, fo: P3): P3 {
  const l: P3 = [side * SHOULDER[0] * H + up[0] * UPPER_LEN * H + fo[0] * FORE_LEN * H, up[1] * UPPER_LEN * H + fo[1] * FORE_LEN * H,
    SHOULDER[2] * H + up[2] * UPPER_LEN * H + fo[2] * FORE_LEN * H];
  const w = rotZv(l, yaw);
  return [pos[0] + w[0], pos[1] + w[1], pos[2] + w[2]];
}

function build(ctx: FF3DContext): FF3DModule[] {
  const root = makeNode(ctx.parent, "celestial orrery");
  const spawn = (parent: SceneObject, name: string, acc: MeshAcc3D, style: Style, order: number, tint?: number): Spawned =>
    spawn3D(ctx, parent, name, acc, style, { order, tint });
  const acc = (temp: number): MeshAcc3D => { const a = new MeshAcc3D(); a.temp = temp; return a; };

  // ---------------------------------------------------------------- astrolabe stands (static, grounding the towers)
  const stands: SceneObject[] = [];
  for (const c of [CAGE_F, CAGE_E]) { // cage stands sink into the page once the cages lift away
    const n = makeNode(root, "cage stand"), st = acc(c[0] < 0 ? 0.12 : 0.92);
    setP(n, [c[0], c[1], 0]);
    addLathe(st, [[1.7, 0.08], [1.55, 0.3], [0.55, 0.45], [0.26, 0.75], [0.2, 1.25], [0.42, 1.48], [0.0, 1.62]], 10);
    spawn(n, "cage stand", st, "brass", 11, 0.8); stands.push(n);
  }
  {
    const st = acc(0.55);
    addLathe(st, [[1.25, 0.08], [1.05, 0.3], [0.36, 0.55], [0.24, 1.6], [0.5, 1.95], [0.0, 2.15]], 10, { pos: [0, APEX_TRAP[1], 0] });
    spawn(root, "meridian stand", st, "brass", 11, 0.8);
  }

  // ---------------------------------------------------------------- six gimbal rings
  const rings: Ring[] = [];
  for (let i = 0; i < 3; i++) {
    const R = RING_R[i];
    // frost ring: beveled ice band + rune prisms, with inward icicle teeth on their own node (they melt away when freed)
    const fNode = makeNode(root, "frost gimbal " + i);
    const band = acc(0.04);
    addTorusRing(band, R, 0.12, 32, 4, { scale: [1, 1, 2.1] });
    for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3 + i * 0.7; addGem(band, [Math.cos(a) * (R + 0.3), Math.sin(a) * (R + 0.3), 0], 0.14, 1.9, a); }
    spawn(fNode, "frost band " + i, band, "crystal", 12);
    const teeth = acc(0.0);
    for (let k = 0; k < 9; k++) {
      const a = k * 2 * Math.PI / 9 + i * 0.35, len = k % 2 ? 0.55 : 0.85, ca = Math.cos(a), sa = Math.sin(a);
      addFacetedCrystal(teeth, [ca * (R - 0.08), sa * (R - 0.08), 0], [ca * (R - len), sa * (R - len), (k % 3 - 1) * 0.08], 0.09, 4);
    }
    const tSp = spawn(fNode, "frost teeth " + i, teeth, "crystal", 12);
    rings.push({ node: fNode, teeth: tSp, ribbon: null, frost: true, idx: i, base: CAGE_F, haloR: HALO_R_FROST[i] });

    // ember ring: solar-brass band wreathed by a helical plasma-flame ribbon + outward flame spikes
    const eNode = makeNode(root, "ember gimbal " + i);
    const brass = acc(0.92);
    addTorusRing(brass, R, 0.12, 32, 4, { scale: [1, 1, 2.0] });
    spawn(eNode, "ember band " + i, brass, "brass", 12);
    const flame = acc(1.0);
    const pts: P3[] = [], radii: number[] = [], N = 48, turns = 8 + i;
    for (let k = 0; k < N; k++) {
      const a = k / N * Math.PI * 2, w = a * turns, rr = R + 0.3 * Math.cos(w);
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr, 0.42 * Math.sin(w)]); radii.push(0.05 + 0.04 * Math.abs(Math.sin(w * 0.5 + 0.6)));
    }
    addTube(flame, pts, radii, 3, true);
    for (let k = 0; k < 5; k++) {
      const a = k * 2 * Math.PI / 5 + 0.3 + i, ca = Math.cos(a), sa = Math.sin(a);
      addFacetedCrystal(flame, [ca * (R + 0.15), sa * (R + 0.15), 0], [ca * (R + 0.95), sa * (R + 0.95), 0.35], 0.1, 3);
    }
    const rib = spawn(eNode, "ember flame ribbon " + i, flame, "plasma", 12);
    rings.push({ node: eNode, teeth: null, ribbon: rib, frost: false, idx: i, base: CAGE_E, haloR: HALO_R_EMBER[i] });
  }

  // ---------------------------------------------------------------- meridian (two brass compass arcs) + locking pendulum
  const merid = makeNode(root, "meridian");
  {
    const boss = acc(0.6);
    addLathe(boss, [[0.0, -0.45], [0.34, -0.3], [0.42, 0.0], [0.3, 0.28], [0.0, 0.4]], 8);
    addFacetedCrystal(boss, [0, 0, 0.3], [0, 0, 1.25], 0.18, 6);
    addTorusRing(boss, 0.5, 0.06, 14, 3, { rotX: Math.PI / 2 });
    spawn(merid, "meridian hinge", boss, "brass", 13);
  }
  const legs: SceneObject[] = [];
  for (const side of [-1, 1]) {
    const leg = makeNode(merid, "compass arc " + side), a = acc(side < 0 ? 0.35 : 0.7);
    const pts: P3[] = [];
    for (let k = 0; k <= 16; k++) { const s = k / 16; pts.push([side * 0.95 * Math.pow(Math.sin(Math.PI * s), 0.85), 0, -LEG_LEN * s]); }
    addTube(a, pts, pts.map((_, k) => 0.13 - 0.06 * k / 16), 5);
    for (let k = 2; k <= 14; k += 2) { const p = pts[k]; addFacetedCrystal(a, p, [p[0] + side * (k % 4 ? 0.32 : 0.5), 0, p[2]], 0.06, 3); }
    addFacetedCrystal(a, pts[16], [0, 0, -LEG_LEN - 0.45], 0.09, 4);
    spawn(leg, "compass arc " + side, a, "brass", 13);
    legs.push(leg);
  }
  const pend = makeNode(merid, "locking pendulum"), pendSp: Spawned[] = [];
  setP(pend, [0, 0, -0.4]);
  {
    const b = acc(0.55);
    addTube(b, [[0, 0, 0], [0, 0, -6.4]], 0.05, 5);
    addLathe(b, [[0.0, -7.25], [0.5, -6.75], [0.34, -6.35], [0.0, -6.2]], 8);
    pendSp.push(spawn(pend, "pendulum shaft", b, "brass", 13));
  }
  const helix = makeNode(pend, "twin helix");
  for (const e of [0, 1]) {
    const h = acc(e), pts: P3[] = [];
    for (let k = 0; k < 40; k++) { const s = k / 39, a = s * Math.PI * 2 * 3.5 + e * Math.PI; pts.push([Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.5 - 5.6 * s]); }
    addTube(h, pts, 0.045, 3);
    pendSp.push(spawn(helix, e ? "flame helix" : "frost helix", h, e ? "plasma" : "crystal", 13));
  }

  // ---------------------------------------------------------------- the two goddesses
  const mkArms = (parent: SceneObject, style: Style, temp: number, name: string): Arm[] => {
    const out: Arm[] = [];
    for (const side of [-1, 1]) {
      const upper = makeNode(parent, name + " upper arm " + side), fore = makeNode(parent, name + " forearm " + side);
      const u = acc(temp); buildUpperArm(u, H); spawn(upper, name + " upper " + side, u, style, 9);
      const f = acc(temp); buildForearm(f, H); spawn(fore, name + " fore " + side, f, style, 9);
      out.push({ side, upper, fore });
    }
    return out;
  };
  const mkHeart = (parent: SceneObject, temp: number, name: string): SceneObject => {
    const n = makeNode(parent, name); setP(n, [HEART[0] * H, HEART[1] * H, HEART[2] * H]);
    const a = acc(temp); addGem(a, [0, 0, 0], 0.15, 1.5, Math.PI / 4); spawn(n, name, a, "plasma", 10);
    return n;
  };
  const fRoot = makeNode(root, "frost goddess");
  {
    const skin = acc(0.06), ice = acc(0.0);
    buildFrostBody(skin, ice, H);
    spawn(fRoot, "frost body", skin, "marble", 8); spawn(fRoot, "frost gown", ice, "crystal", 9);
  }
  const eRoot = makeNode(root, "ember goddess");
  {
    const skin = acc(0.95), fire = acc(1.0);
    fire.tempAt = p => (p[2] > 0.7 * H ? 0.85 : 1.0);
    buildEmberBody(skin, fire, H);
    spawn(eRoot, "ember body", skin, "brass", 8); spawn(eRoot, "ember gown", fire, "plasma", 9);
  }
  const frost: Goddess = {
    root: fRoot, heart: mkHeart(fRoot, 0.0, "frost heart-core"), arms: mkArms(fRoot, "marble", 0.06, "frost"), trapPos: F_TRAP, freePos: F_FREE, yaw: F_YAW,
    trapArm: (s, t) => [v3norm([s * 0.3, -0.45, -1]), v3norm([-s * 0.85, -0.45, s < 0 ? 0.42 + 0.03 * Math.sin(t * 2.3) : 0.28])],
    freeArm: (s, t) => s > 0
      ? [v3norm([1, -0.28, 0.2 + 0.04 * Math.sin(t * 1.4)]), v3norm([1, -0.3, 0.12 + 0.05 * Math.sin(t * 1.4 + 0.5)])]
      : [v3norm([-0.5, -0.45, 0.75]), v3norm([-0.25, -0.35, 0.9 + 0.1 * Math.sin(t * 1.1)])],
  };
  const ember: Goddess = {
    root: eRoot, heart: mkHeart(eRoot, 1.0, "ember heart-core"), arms: mkArms(eRoot, "brass", 0.95, "ember"), trapPos: E_TRAP, freePos: E_FREE, yaw: E_YAW,
    trapArm: (s, t) => { const j = 0.05 * Math.sin(t * 7.3 + s), k = 0.06 * Math.sin(t * 2.1 + s * 1.7);
      return [v3norm([s * (0.62 + k), -0.12, 0.78]), v3norm([s * (0.28 + j), -0.1, 0.95])]; },
    freeArm: (s, t) => s < 0
      ? [v3norm([-1, -0.28, 0.2 + 0.04 * Math.sin(t * 1.4 + 1)]), v3norm([-1, -0.3, 0.12 + 0.05 * Math.sin(t * 1.4 + 1.5)])]
      : [v3norm([0.5, -0.45, 0.75]), v3norm([0.25, -0.35, 0.9 + 0.1 * Math.sin(t * 1.1 + 2)])],
  };
  // bindings: frost chains (helical, beaded) and the ember goddess's fiery orbital shackles
  const chain = makeNode(fRoot, "frost chains");
  const chainSp = (() => { const a = acc(0.02); buildFrostChain(a, H); return spawn(chain, "frost chains", a, "crystal", 10); })();
  const shackle = makeNode(eRoot, "orbital shackle"); setP(shackle, [0, 0, 1.13 * H]);
  const shackleSps: Spawned[] = [(() => { const a = acc(1.0); buildOrbitalShackle(a, H); return spawn(shackle, "orbital shackle", a, "plasma", 10); })()];
  const cuffs: SceneObject[] = [];
  for (const arm of ember.arms) {
    const c = makeNode(arm.fore, "wrist shackle " + arm.side); setP(c, [0, 0, -0.14 * H]);
    const a = acc(1.0); addTorusRing(a, 0.032 * H, 0.009 * H, 10, 3); shackleSps.push(spawn(c, "wrist shackle " + arm.side, a, "plasma", 10));
    cuffs.push(c);
  }

  // ---------------------------------------------------------------- double-helix aurora bridge (freed)
  const hF = handWorld(F_FREE, F_YAW[1], 1, frost.freeArm(1, 0)[0], frost.freeArm(1, 0)[1]);
  const hE = handWorld(E_FREE, E_YAW[1], -1, ember.freeArm(-1, 0)[0], ember.freeArm(-1, 0)[1]);
  const BL = Math.max(1, Math.hypot(hE[0] - hF[0], hE[1] - hF[1], hE[2] - hF[2]));
  const bridge = makeNode(root, "aurora bridge");
  {
    const iceA = acc(0.0), fireA = acc(1.0), gold = acc(0.8), N = 40;
    for (const e of [0, 1]) {
      const pts: P3[] = [], radii: number[] = [];
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1), env = Math.pow(Math.sin(Math.PI * s), 0.7), r = 0.14 + 0.8 * env, a = e * Math.PI + s * Math.PI * 2 * 2.2;
        pts.push([-BL / 2 + BL * s, Math.cos(a) * r, Math.sin(a) * r]); radii.push(0.05 + 0.05 * env);
      }
      addTube(e ? fireA : iceA, pts, radii, 3);
      for (let k = 3; k < N - 2; k += 3) {
        const p = pts[k], r = Math.hypot(p[1], p[2]) || 1, o: P3 = [p[0], p[1] / r * (r + 0.3), p[2] / r * (r + 0.3)];
        if (e === 0) addGem(iceA, o, 0.13, 1.6, k);
        else addFacetedCrystal(gold, [p[0], p[1] * 1.05, p[2] * 1.05], [p[0] + 0.1, p[1] / r * (r + 0.6), p[2] / r * (r + 0.6)], 0.09, 3);
      }
    }
    spawn(bridge, "bridge frost strand", iceA, "crystal", 14); spawn(bridge, "bridge flame strand", fireA, "plasma", 14); spawn(bridge, "bridge gold shards", gold, "brass", 14);
  }
  bridge.enabled = false;

  // ---------------------------------------------------------------- orrery planets: ice + gold bodies orbiting the shared halo (freed)
  const planets = makeNode(root, "halo planets");
  {
    const ice = acc(0.0), gold = acc(0.85);
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI * 2 / 12, r = k % 2 ? 8.15 : 7.75, big = k % 3 === 0 ? 0.36 : 0.22;
      addGem(k % 2 ? gold : ice, [Math.cos(a) * r, Math.sin(a) * r, 0], big, 1.7, a);
    }
    spawn(planets, "planet ice", ice, "crystal", 12); spawn(planets, "planet gold", gold, "brass", 12);
  }
  planets.enabled = false;

  // ---------------------------------------------------------------- animation
  let p = 0, started = false;
  const poseGoddess = (g: Goddess, eMove: number, eArm: number, t: number, bobPhase: number): void => {
    const pos = v3lerp(g.trapPos, g.freePos, eMove);
    pos[2] += eMove * 0.2 * Math.sin(t * 1.3 + bobPhase);
    const yaw = g.yaw[0] + (g.yaw[1] - g.yaw[0]) * eMove;
    setP(g.root, pos); setRot(g.root, qAxis([0, 0, 1], yaw));
    for (const arm of g.arms) {
      const tr = g.trapArm(arm.side, t), fw = g.freeArm(arm.side, t);
      const fu = rotZv(fw[0], -g.yaw[1]), ff = rotZv(fw[1], -g.yaw[1]);
      const up = v3norm(v3lerp(tr[0], fu, eArm)), fo = v3norm(v3lerp(tr[1], ff, eArm));
      const sh: P3 = [arm.side * SHOULDER[0] * H, 0, SHOULDER[2] * H];
      setP(arm.upper, sh); setRot(arm.upper, qFromTo(DOWN, up));
      setP(arm.fore, [sh[0] + up[0] * UPPER_LEN * H, sh[1] + up[1] * UPPER_LEN * H, sh[2] + up[2] * UPPER_LEN * H]); setRot(arm.fore, qFromTo(DOWN, fo));
    }
    const hb = (1 + 0.5 * eMove) * (1 + 0.14 * Math.sin(t * 4 + bobPhase));
    setScl(g.heart, hb, hb, hb);
  };

  const update = (s: FF3DState, dt: number): void => {
    const t = s.t || 0, step = dt > 0 && dt < 1 ? dt : 0;
    if (s.freed) p = (!started && t > 4) ? 1 : Math.min(1, p + step / DURATION);
    else p = Math.max(0, p - step / DURATION);
    started = true;
    const eOpen = ph(p, 0, 0.45), eRelease = ph(p, 0, 0.35), eCage = ph(p, 0.12, 0.8), eMove = ph(p, 0.25, 0.85), eArm = ph(p, 0.35, 0.95), eBridge = ph(p, 0.6, 1);

    // gimbal cages -> shared halo
    for (const r of rings) {
      const sg = r.frost ? 1 : -1;
      // trapped gimbals: outer ring faces the reader (frames the goddess), middle + inner precess counter-wise at
      // shallow tilts so their front arcs always pass below the face
      const fy = FACE_YAW[r.frost ? 0 : 1];
      const trap = r.idx === 0
        ? qMul(qAxis([0, 0, 1], fy + 0.22 * Math.sin(0.4 * t + (r.frost ? 0 : 2))), qMul(qAxis([1, 0, 0], Math.PI / 2 - 0.35), qAxis([0, 0, 1], sg * 0.35 * t)))
        : r.idx === 1
          ? qMul(qAxis([0, 0, 1], -sg * 0.45 * t + 0.7), qMul(qAxis([1, 0, 0], 0.55 + 0.08 * Math.sin(0.7 * t)), qAxis([0, 0, 1], sg * 0.6 * t)))
          : qMul(qAxis([0, 0, 1], sg * 0.62 * t + 2.1), qMul(qAxis([1, 0, 0], -0.5 + 0.1 * Math.sin(0.9 * t)), qAxis([0, 0, 1], -sg * 0.8 * t)));
      const k = r.idx * 2 + (r.frost ? 0 : 1);
      const halo = qMul(qAxis([1, 0, 0], HALO_TILT), qMul(qAxis([0, 1, 0], 0.035 * (k % 2 ? 1 : -1)), qAxis([0, 0, 1], (k % 2 ? -1 : 1) * (0.12 + 0.03 * k) * t + k)));
      const q: Q = eCage <= 0 ? trap : eCage >= 1 ? halo : qSlerp(trap, halo, eCage);
      const pos = v3lerp(r.base, HALO_C, eCage); pos[2] += Math.sin(Math.PI * eCage) * 2.2;
      const sc = 1 + (r.haloR / RING_R[r.idx] - 1) * eCage;
      setP(r.node, pos); setRot(r.node, q); setScl(r.node, sc, sc, 1 + 0.3 * eCage);
      if (r.ribbon) setTint(r.ribbon.material, 1 - 0.4 * eCage);
      if (r.teeth) { r.teeth.object.enabled = eRelease < 0.999; setTint(r.teeth.material, 1 - eRelease); }
    }

    for (const st of stands) setScl(st, 1, 1, Math.max(0.06, 1 - 0.94 * eCage));
    planets.enabled = eCage > 0.5;
    if (planets.enabled) {
      const k = smooth01((eCage - 0.5) * 2);
      setP(planets, HALO_C); setRot(planets, qMul(qAxis([1, 0, 0], HALO_TILT), qAxis([0, 0, 1], 0.1 * t))); setScl(planets, k, k, k);
    }

    // meridian splits into two compass arcs; pendulum retracts into the hinge
    setP(merid, v3lerp(APEX_TRAP, APEX_FREE, eOpen));
    setRot(legs[0], qAxis([0, 1, 0], LEG_OPEN * eOpen)); setRot(legs[1], qAxis([0, 1, 0], -LEG_OPEN * eOpen));
    pend.enabled = eRelease < 0.999;
    setRot(pend, qAxis([1, 0, 0], 0.14 * Math.sin(t * 1.7) * (1 - eRelease)));
    const ps = Math.max(0.02, 1 - eRelease); setScl(pend, ps, ps, ps);
    for (const sp of pendSp) setTint(sp.material, 1 - eRelease);
    setRot(helix, qAxis([0, 0, 1], t * 1.3));

    // bindings loosen, expand and fade
    chain.enabled = eRelease < 0.999; setTint(chainSp.material, 1 - eRelease);
    const cs = 1 + 0.7 * eRelease; setScl(chain, cs, cs, 1 + 0.2 * eRelease); setRot(chain, qAxis([0, 0, 1], 0.25 * Math.sin(t * 0.9) + 2.5 * eRelease));
    shackle.enabled = eRelease < 0.999; for (const sp of shackleSps) setTint(sp.material, 1 - eRelease);
    const ss = 1 + 1.6 * eRelease; setScl(shackle, ss, ss, ss); setRot(shackle, qMul(qAxis([1, 0, 0], 0.18), qAxis([0, 0, 1], t * 1.6)));
    setP(shackle, [0, 0, (1.13 + 0.5 * eRelease) * H]);
    for (const c of cuffs) { c.enabled = eRelease < 0.999; const k = 1 + eRelease; setScl(c, k, k, k); }

    // goddesses levitate, turn toward each other and reach
    poseGoddess(frost, eMove, eArm, t, 0); poseGoddess(ember, eMove, eArm, t, 1.9);

    // aurora bridge blooms between the outstretched hands
    bridge.enabled = eBridge > 0.001;
    if (bridge.enabled) {
      const pf = v3lerp(F_TRAP, F_FREE, eMove), pe = v3lerp(E_TRAP, E_FREE, eMove);
      pf[2] += eMove * 0.2 * Math.sin(t * 1.3); pe[2] += eMove * 0.2 * Math.sin(t * 1.3 + 1.9);
      const fa = frost.freeArm(1, t), ea = ember.freeArm(-1, t);
      const a = handWorld(pf, F_YAW[1], 1, fa[0], fa[1]), b = handWorld(pe, E_YAW[1], -1, ea[0], ea[1]);
      const d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
      setP(bridge, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
      setRot(bridge, qMul(qFromTo([1, 0, 0], d), qAxis([1, 0, 0], t * 1.8)));
      setScl(bridge, Math.max(0.01, eBridge * L / BL), Math.max(0.01, eBridge), Math.max(0.01, eBridge));
    }
  };
  update({ t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0, icicles: 0, calm: false, icePull: 0, freed: false }, 0);
  started = false;

  return [{
    update(s: FF3DState, dt: number) { try { update(s, dt); } catch (e) { /* never throw from update */ } },
    setVisible(v: boolean) { root.enabled = v; },
    destroy() { root.destroy(); },
  }];
}

export const celestialOrrerySkin: FF3DSkin = {
  id: "celestial-orrery",
  name: "Twin Elemental Orrery",
  tagline: "A towering kinetic astrolabe: frost and ember gimbal cages unlock into one shared celestial halo as the two goddesses reach across the spine.",
  pure3d: true,
  build,
};
export default celestialOrrerySkin;
