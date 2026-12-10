// Origami Spirits — the two paper spirits (layered origami kimono women), their hagoromo sashes and the multi-tier
// folded lotus pedestals. Built on addSculptedWoman3D (helper body) + private paper-fold overlays. Unit-figure space:
// feet at origin, +Z up, facing -Y; the overlay replicates the helper's waist pivot / arm / head frames.
import { MeshAcc3D, addSculptedWoman3D, lerp } from "../Sculpt3DHelpers";
import type { P3, ArmPose, WomanPose } from "../Sculpt3DHelpers";
import { T, LIGHT, STAR } from "./palette";
import type { Pal } from "./palette";
import { add, sub, mul, dot, cross, norm, rad, tri, strip, kite, blade, petal, octa, off } from "./fold";

// helper pose presets this module mirrors (Sculpt3DHelpers POSES: hem multiplier + head pitch)
const POSE_HEM: { [k: string]: number } = { bound: 0.9, kneeling: 1.25, reaching: 1.0, triumphant: 1.1, floating: 0.8 };
const POSE_HEAD: { [k: string]: number } = { bound: 14, kneeling: 22, reaching: -12, triumphant: -16, floating: 6 };

export type WomanBuild = {
  pose: WomanPose; H: number; hair: "long" | "crown" | "updo"; lean: number; head: number;
  arms: { left: ArmPose; right: ArmPose }; pal: Pal; flare: number; fire: boolean;
};

/**
 * Layered origami kimono woman (~1000 tris). The paper overlays are emitted BEFORE the helper body so, with depth
 * write on, the outer folded layers occlude the body beneath instead of stacking additively (crisp, not blown out).
 */
export function buildWoman(acc: MeshAcc3D, w: WomanBuild): void {
  const pal = w.pal;
  acc.light = LIGHT;
  const wz = 0.4, leanR = rad(w.lean), hemR = 0.2 * w.flare * (POSE_HEM[w.pose] || 1);
  acc.with({ scale: w.H }, () => {
    skirtPetals(acc, wz, hemR, pal);
    hemPleats(acc, hemR, pal);
    acc.with({ pos: [0, 0, wz], rotX: leanR }, () => {
      lapels(acc, pal);
      obi(acc, pal);
      sleeve(acc, -1, w.arms.left, leanR, pal);
      sleeve(acc, 1, w.arms.right, leanR, pal);
      acc.with({ pos: [0, 0, 0.455], rotY: rad(w.head), rotX: rad(POSE_HEAD[w.pose] || 0) * 0.5 }, () => {
        if (w.fire) flameFanCrown(acc, pal); else snowflakeCrown(acc, pal);
      });
    });
  }, LIGHT);
  acc.temp = T(pal.p);
  addSculptedWoman3D(acc, { base: [0, 0, 0], height: w.H, pose: w.pose, hair: w.hair, lean: w.lean, headTilt: w.head, flare: w.flare, pleats: 8, arms: w.arms, light: LIGHT });
}

/** Accordion-pleated under-kimono hem: a 28-fold paper ring flaring at the floor (2 rows, dual-tone). */
function hemPleats(acc: MeshAcc3D, hemR: number, pal: Pal): void {
  const N = 28, A: P3[] = [], M: P3[] = [], B: P3[] = [];
  for (let k = 0; k <= N; k++) {
    const a = k / N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a) * 0.9, pl = k % 2 ? 1.1 : 0.96;
    A.push([ca * hemR * 0.8, sa * hemR * 0.8, 0.12]); M.push([ca * hemR * 1.0 * pl, sa * hemR * 1.0 * pl, 0.055]); B.push([ca * hemR * 1.16 * pl, sa * hemR * 1.16 * pl, 0.004]);
  }
  strip(acc, A, M, pal.f, pal.p, true); strip(acc, M, B, pal.p, pal.a, true);
}

/** Two tiers of layered pleated skirt petals (outer kimono hem + peplum over-layer). 10 + 10 petals, 8 tris each. */
function skirtPetals(acc: MeshAcc3D, wz: number, hemR: number, pal: Pal): void {
  const ry = 0.9;
  const tier = (n: number, ph: number, zTop: number, rTop: number, zBot: number, rBot: number, lift: number, curl: number, wMul: number, swap: boolean): void => {
    for (let k = 0; k < n; k++) {
      const a = (k + ph) / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const base: P3 = [ca * rTop, sa * rTop * ry, zTop], tip: P3 = [ca * rBot, sa * rBot * ry, zBot];
      const d = sub(tip, base), L = Math.hypot(d[0], d[1], d[2]), radial: P3 = [ca, sa * ry, 0];
      let nv = norm(cross(d, [-sa, ca, 0])); if (dot(nv, radial) < 0) nv = mul(nv, -1);
      const W = Math.PI * 2 * (rTop + rBot) * 0.5 / n * wMul;
      const a1 = (k % 2 === 0) !== swap;
      petal(acc, base, d, nv, L, W, L * lift, curl, a1 ? pal.p : pal.f, a1 ? pal.f : pal.p);
    }
  };
  tier(10, 0, wz - 0.01, 0.068, 0.005, hemR * 1.1, 0.05, 0.06, 0.5, false);           // floor-length outer petals
  tier(10, 0.5, wz + 0.005, 0.07, wz - 0.2, hemR * 0.72, 0.08, 0.12, 0.62, true);      // peplum over-layer
}

/** Crossed V-neck kimono lapels (left over right) with contrasting under-collar + standing eri behind the neck. */
function lapels(acc: MeshAcc3D, pal: Pal): void {
  for (const s of [1, -1]) {
    const layer = s > 0 ? 0.004 : 0;   // right-hand lapel sits on top
    const E: P3[] = [], M: P3[] = [], O: P3[] = [], U: P3[] = [];
    for (let i = 0; i <= 4; i++) {
      const u = i / 4, x = lerp(s * 0.026, -s * 0.034, u), z = lerp(0.3, 0.035, u), y = -(0.057 + 0.009 * Math.sin(Math.PI * u) + layer);
      const wdt = 0.044 * (1 - 0.35 * u);
      const e: P3 = [x, y, z];
      E.push(e); M.push([x + s * wdt * 0.5, y - 0.009, z + 0.003]); O.push([x + s * wdt, y + 0.006, z + 0.006]); U.push([x - s * 0.011, y + 0.002, z - 0.002]);
    }
    strip(acc, E, M, pal.p, pal.f, true); strip(acc, M, O, pal.f, pal.p, true); strip(acc, U, E, pal.a, pal.g);
  }
  const C0: P3[] = [], C1: P3[] = [];   // eri: standing folded collar around the back of the neck
  for (let i = 0; i <= 6; i++) { const a = rad(lerp(-10, 190, i / 6)); C0.push([Math.cos(a) * 0.043, Math.sin(a) * 0.04 + 0.004, 0.29]); C1.push([Math.cos(a) * 0.05, Math.sin(a) * 0.048 + 0.01, 0.345]); }
  strip(acc, C0, C1, pal.p, pal.f, true);
}

/** Pleated obi sash with gold obijime cord and a folded butterfly bow at the back-side. */
function obi(acc: MeshAcc3D, pal: Pal): void {
  const N = 16, B: P3[] = [], M: P3[] = [], Tp: P3[] = [], C0: P3[] = [], C1: P3[] = [];
  for (let k = 0; k <= N; k++) {
    const a = k / N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), pl = k % 2 ? 0.007 : -0.002;
    B.push([ca * 0.071, sa * 0.058, -0.035]); M.push([ca * (0.074 + pl), sa * (0.06 + pl), 0.02]); Tp.push([ca * 0.077, sa * 0.06, 0.08]);
    C0.push([ca * 0.083, sa * 0.067, 0.015]); C1.push([ca * 0.083, sa * 0.067, 0.03]);
  }
  strip(acc, B, M, pal.f, pal.p, true); strip(acc, M, Tp, pal.p, pal.f, true); strip(acc, C0, C1, pal.a, pal.g);
  // butterfly bow, rotated toward the side so the wings read in silhouette
  const a0 = rad(60), cb: P3 = [Math.cos(a0) * 0.07, Math.sin(a0) * 0.068, 0.025], rd = norm([Math.cos(a0), Math.sin(a0), 0]), tg: P3 = [-Math.sin(a0), Math.cos(a0), 0];
  for (const sx of [-1, 1]) for (const sz of [1, -1]) {
    const big = sz > 0 ? 1 : 0.72, tip = off(cb, tg, sx * 0.11 * big, [0, 0, 1], sz * 0.065 * big, rd, 0.03);
    kite(acc, cb, off(cb, tg, sx * 0.05 * big, [0, 0, 1], sz * 0.06 * big + 0.012, rd, 0.03), tip, off(cb, tg, sx * 0.07 * big, [0, 0, 1], -sz * 0.004, rd, 0.02), 0.012 * sx, sz > 0 ? pal.p : pal.f, sz > 0 ? pal.f : pal.p);
  }
  octa(acc, add(cb, mul(rd, 0.012)), 0.016, pal.a, 1.3, a0);
  for (const sx of [-1, 1]) {   // pleated tails
    const A: P3[] = [], Bb: P3[] = [];
    for (let i = 0; i <= 3; i++) { const q = off(cb, tg, sx * (0.01 + i * 0.012), [0, 0, 1], -0.04 * i - 0.01, rd, 0.012 + (i % 2 ? 0.008 : 0)); A.push(q); Bb.push(off(q, tg, sx * 0.024, [0, 0, 1], -0.008)); }
    strip(acc, A, Bb, pal.f, pal.p);
  }
}

/** Furisode sleeve hanging from the forearm: stepped pleats, pointed hem, contrasting lining. ~30 tris. */
function sleeve(acc: MeshAcc3D, side: number, a: ArmPose, leanR: number, pal: Pal): void {
  const sh: P3 = [side * 0.098, 0, 0.275], el = rad(a.elevation), az = rad(a.azimuth);
  const dir = norm([side * Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), -Math.cos(el)]);
  const fwd: P3 = [0, -1, 0], bend = norm(sub(fwd, mul(dir, dot(fwd, dir)))), eb = rad(a.elbow);
  const fdir = norm(add(mul(dir, Math.cos(eb)), mul(bend, Math.sin(eb))));
  const elbow = add(sh, mul(dir, 0.15));   // wrist = elbow + fdir * 0.14 (helper arm)
  const g: P3 = [0, -Math.sin(leanR), -Math.cos(leanR)];
  const tops: P3[] = [add(sh, mul(dir, 0.07)), add(sh, mul(dir, 0.12)), elbow, add(elbow, mul(fdir, 0.065)), add(elbow, mul(fdir, 0.12))];
  const R0: P3[] = [], R1: P3[] = [], R2: P3[] = [], L0: P3[] = [], L1: P3[] = [];
  for (let i = 0; i < 5; i++) {
    const ax = i < 2 ? dir : fdir;
    let h = sub(g, mul(ax, dot(g, ax)));
    if (Math.hypot(h[0], h[1], h[2]) < 0.3) h = add(h, mul(bend, 0.4));
    h = norm(h);
    const n = norm(cross(ax, h)), Lh = lerp(0.05, 0.2, i / 4) * (i % 2 ? 0.88 : 1);
    R0.push(off(tops[i], h, 0.014)); R1.push(off(tops[i], h, Lh * 0.5, n, i % 2 ? 0.014 : -0.006)); R2.push(off(tops[i], h, Lh, n, 0.004, ax, -0.012));
    L0.push(off(tops[i], h, 0.016, n, -0.009)); L1.push(off(tops[i], h, Lh * 0.82, n, -0.009));
  }
  strip(acc, R0, R1, pal.p, pal.f, true); strip(acc, R1, R2, pal.f, pal.p, true); strip(acc, L0, L1, pal.f, pal.a);
  for (let i = 0; i < 4; i++) { const m = mul(add(R2[i], R2[i + 1]), 0.5), dn = norm(sub(m, mul(add(R1[i], R1[i + 1]), 0.5))); tri(acc, R2[i], R2[i + 1], add(m, mul(dn, 0.03)), i % 2 ? pal.g : pal.f); }
}

/** Frost Spirit: six-armed folded paper snowflake kanzashi behind the crown + a tiara of tiny lotus petals. */
function snowflakeCrown(acc: MeshAcc3D, pal: Pal): void {
  const C: P3 = [0, 0.03, 0.08], nrm = norm([0, -1, 0.35]), e1: P3 = [1, 0, 0], e2 = norm(cross(nrm, e1));
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 2 + k * Math.PI / 3, d = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a))), wv = add(mul(e1, -Math.sin(a)), mul(e2, Math.cos(a)));
    const Lr = Math.sin(a) < -0.3 ? 0.075 : k === 0 ? 0.16 : 0.12, root = add(C, mul(d, 0.012)), tip = add(C, mul(d, Lr));
    blade(acc, root, tip, wv, 0.011, nrm, 0.007, pal.p, pal.f, 0.4);
    const bp = add(C, mul(d, Lr * 0.55));
    for (const sg of [-1, 1]) { const bd = norm(add(mul(d, 0.64), mul(wv, sg * 0.77))); blade(acc, bp, add(bp, mul(bd, Lr * 0.36)), norm(cross(bd, nrm)), 0.006, nrm, 0.004, sg > 0 ? pal.f : pal.p, pal.g, 0.4); }
  }
  octa(acc, C, 0.016, pal.g, 1.2, 0.3);
  for (let k = 0; k < 5; k++) { // brow tiara: tiny upright lotus petals
    const x = (k - 2) * 0.017, base: P3 = [x, -0.046 + Math.abs(k - 2) * 0.008, 0.05];
    petal(acc, base, [x * 1.5, -0.25, 1], [0, -1, 0.1], 0.05 - Math.abs(k - 2) * 0.008, 0.011, 0.003, 0.15, pal.p, pal.f);
  }
}

/** Ember Spirit: fanned flame / phoenix-crest headdress + gold kanzashi dangles. */
function flameFanCrown(acc: MeshAcc3D, pal: Pal): void {
  const C: P3 = [0, 0.03, 0.06], nrm = norm([0, -1, 0.25]), e1: P3 = [1, 0, 0], e2 = norm(cross(nrm, e1));
  for (let k = 0; k < 7; k++) {
    const a = rad(lerp(25, 155, k / 6)), d = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a))), wv = add(mul(e1, -Math.sin(a)), mul(e2, Math.cos(a)));
    const Lr = 0.08 + 0.1 * Math.sin(a), root = add(C, mul(d, 0.02)), tip = add(add(C, mul(d, Lr)), mul(wv, 0.02 * (k < 3 ? -1 : 1)));
    blade(acc, root, tip, wv, 0.014, nrm, 0.009, k % 2 ? pal.f : pal.p, k % 2 ? pal.a : pal.f, 0.38);
    const bp = add(C, mul(d, Lr * 0.5)), td = norm(add(mul(d, 0.8), mul(wv, k < 3 ? 0.6 : -0.6)));   // flame tongue
    blade(acc, bp, add(bp, mul(td, Lr * 0.42)), norm(cross(td, nrm)), 0.007, nrm, 0.005, pal.a, pal.g, 0.4);
  }
  for (let k = 0; k < 3; k++) { // phoenix crest plumes sweeping back
    const root: P3 = [(k - 1) * 0.012, 0.0, 0.09], tip: P3 = [(k - 1) * 0.035, 0.1, 0.2 - Math.abs(k - 1) * 0.03], d = norm(sub(tip, root));
    blade(acc, root, tip, norm(cross(d, [0, -1, 0])), 0.01, [0, -1, 0], 0.006, k === 1 ? pal.g : pal.f, pal.a, 0.4, 0.3);
  }
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) octa(acc, [sx * 0.06, -0.006, 0.03 - i * 0.026], 0.008 - i * 0.0015, i === 0 ? pal.a : STAR, 1.7, 0.4);
}

/**
 * Hagoromo: a pleated celestial sash looping behind the freed spirit (cm space, origin = shoulder-height centre).
 * Two-rail accordion ribbon with dual-tone halves, razor tips trailing at both ends.
 */
export function buildHagoromo(acc: MeshAcc3D, H: number, pal: Pal): void {
  acc.light = LIGHT;
  const N = 24, A: P3[] = [], M: P3[] = [], B: P3[] = [];
  for (let i = 0; i <= N; i++) {
    // a shallow drape behind the shoulders whose ends float out and stream downward in a lazy S
    const u = i / N, x = lerp(-1, 1, u), arc = Math.sin(Math.PI * u), sway = Math.sin(u * Math.PI * 3) * 0.025;
    const c: P3 = [x * 0.27 * H, (0.07 + 0.03 * arc) * H + (i % 2 ? 0.05 : -0.05), (-0.3 + 0.36 * arc + sway) * H];
    const tg = norm([0.54, 0, 0.36 * Math.PI * Math.cos(Math.PI * u)]), wdt = (0.022 + 0.018 * arc) * H, nn = norm(cross(tg, [0, 1, 0]));
    A.push(c); M.push(off(c, nn, wdt * 0.5, [0, 1, 0], i % 2 ? -0.04 : 0.04)); B.push(off(c, nn, wdt));
  }
  strip(acc, A, M, pal.p, pal.f, true); strip(acc, M, B, pal.f, pal.a, true);
  for (const [i, sg] of [[0, -1], [N, 1]] as [number, number][]) {
    const root = mul(add(A[i], B[i]), 0.5), tip = add(root, [sg * 0.05 * H, -0.01 * H, -0.12 * H]), d = norm(sub(tip, root));
    blade(acc, root, tip, norm(cross(d, [0, -1, 0])), 0.018 * H, [0, -1, 0], 0.008 * H, pal.p, pal.f, 0.35, 0.3);
  }
}

/**
 * Multi-tier folded paper lotus (cm, centred at origin). tier 0: pleated lily pad + 12 low outer petals;
 * tier 1: 10 rising petals; tier 2: 8 upright curled petals + a ring of crisp folded stamens.
 */
export function buildLotusTier(acc: MeshAcc3D, tier: number, pal: Pal): void {
  acc.light = LIGHT;
  const ring = (n: number, ph: number, r0: number, L: number, tilt: number, W: number, lift: number, curl: number, z0: number): void => {
    for (let k = 0; k < n; k++) {
      const a = (k + ph) / n * Math.PI * 2, rd: P3 = [Math.cos(a), Math.sin(a), 0], tg: P3 = [-Math.sin(a), Math.cos(a), 0];
      const dir = norm(add(mul(rd, Math.cos(tilt)), [0, 0, Math.sin(tilt)])), nv = norm(cross(tg, dir));
      petal(acc, add(mul(rd, r0), [0, 0, z0]), dir, nv, L, W, lift * L, curl, k % 2 ? pal.p : pal.f, k % 2 ? pal.f : pal.p);
    }
  };
  if (tier === 0) {
    const N = 24, In: P3[] = [], Out: P3[] = [];   // pleated lily pad (accordion fan)
    for (let k = 0; k <= N; k++) { const a = k / N * Math.PI * 2; In.push([Math.cos(a) * 0.9, Math.sin(a) * 0.9, -0.16]); Out.push([Math.cos(a) * 2.5, Math.sin(a) * 2.5, k % 2 ? -0.06 : -0.22]); }
    strip(acc, In, Out, pal.f, pal.p, true);
    ring(14, 0, 0.9, 1.85, rad(14), 0.42, 0.1, 0.3, -0.12);
  } else if (tier === 1) {
    ring(12, 0.5, 1.0, 1.45, rad(36), 0.38, 0.12, 0.38, -0.05);
  } else {
    ring(10, 0.25, 1.2, 1.05, rad(62), 0.3, 0.14, 0.45, 0.0);
    ring(10, 0.75, 1.32, 0.7, rad(76), 0.2, 0.16, 0.5, 0.08);   // inner bud petals
    for (let k = 0; k < 14; k++) {   // stamen folds: slender gold blades with glowing tips
      const a = (k + 0.5) / 14 * Math.PI * 2, rd: P3 = [Math.cos(a), Math.sin(a), 0], base = add(mul(rd, 1.5), [0, 0, 0.05]);
      const tip = add(mul(rd, 1.75), [0, 0, 0.8 + (k % 2) * 0.22]), d = norm(sub(tip, base));
      blade(acc, base, tip, norm(cross(d, rd)), 0.05, rd, 0.025, pal.a, pal.g, 0.5);
    }
  }
}
