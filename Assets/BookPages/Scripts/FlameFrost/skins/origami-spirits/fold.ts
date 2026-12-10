// Origami Spirits — private paper-folding kit (pleats, kite petals, feather blades, multi-feather wings, cranes,
// talisman rings). Every surface is a zero-thickness flat-shaded sheet or a crisp faceted loft: paper-thin, sharp
// creases, dual-tone (outer paper / inner fold) bands. Lens Studio runtime APIs only (via Sculpt3DHelpers).
import { MeshAcc3D, addTube, lerp } from "../Sculpt3DHelpers";
import type { P3, P2 } from "../Sculpt3DHelpers";
import { T } from "./palette";
import type { Pal } from "./palette";

// ------------------------------------------------------------------ vector kit
export const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: P3): number => Math.hypot(a[0], a[1], a[2]);
export function norm(a: P3): P3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
export function mix(a: P3, b: P3, t: number): P3 { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
/** a + b*k + c*m (+ d*n): compact point offsets. */
export function off(a: P3, b: P3, k: number, c?: P3, m?: number, d?: P3, n?: number): P3 {
  let r = add(a, mul(b, k));
  if (c && m !== undefined) r = add(r, mul(c, m));
  if (d && n !== undefined) r = add(r, mul(d, n));
  return r;
}
export const rad = (d: number): number => d * Math.PI / 180;
export const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Orthonormal frame for a direction: f forward, s side, u up-ish. */
export function frameOf(f0: P3, upHint: P3 = [0, 0, 1]): { f: P3; s: P3; u: P3 } {
  const f = norm(f0);
  let s = cross(f, upHint);
  if (len(s) < 1e-3) s = cross(f, [0, -1, 0]);
  s = norm(s);
  return { f, s, u: cross(s, f) };
}
/** Centripetal-ish Catmull-Rom through control points, `per` samples per span. */
export function catmull(c: P3[], per: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (j: number): number => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(c[c.length - 1]);
  return out;
}

// ------------------------------------------------------------------ sheet primitives
/** One paper triangle in a band (wound toward the viewer, two-sided material). */
export function tri(acc: MeshAcc3D, a: P3, b: P3, c: P3, band: number): void { acc.tri3(a, b, c, undefined, T(band)); }
/** Solid-facet triangle wound away from `inside`. */
export function triIn(acc: MeshAcc3D, a: P3, b: P3, c: P3, inside: P3, band: number): void { acc.tri3(a, b, c, inside, T(band)); }
/**
 * Paper strip between two rails (same length). Each quad splits along its diagonal crease. diag=true: the two halves
 * take bandA / bandB (dual-tone fold) and swap every segment; otherwise whole segments alternate A / B (accordion).
 */
export function strip(acc: MeshAcc3D, A: P3[], B: P3[], bandA: number, bandB: number, diag: boolean = false): void {
  for (let i = 0; i < A.length - 1; i++) {
    const odd = i % 2 === 1;
    const b1 = diag ? (odd ? bandB : bandA) : (odd ? bandB : bandA), b2 = diag ? (odd ? bandA : bandB) : b1;
    if (odd) { tri(acc, A[i], A[i + 1], B[i], b1); tri(acc, A[i + 1], B[i + 1], B[i], b2); }
    else { tri(acc, A[i], A[i + 1], B[i + 1], b1); tri(acc, A[i], B[i + 1], B[i], b2); }   // alternating diagonals = herringbone creases
  }
}
/** Folded kite / diamond: p0..p3 around the rim, ridge lifted by `fold` along the face normal. 4 tris, dual-tone. */
export function kite(acc: MeshAcc3D, p0: P3, p1: P3, p2: P3, p3: P3, fold: number, bandA: number, bandB: number): void {
  const n = norm(cross(sub(p1, p0), sub(p3, p0))), m = add(mul(add(add(p0, p1), add(p2, p3)), 0.25), mul(n, fold));
  tri(acc, p0, p1, m, bandA); tri(acc, p1, p2, m, bandB); tri(acc, p2, p3, m, bandA); tri(acc, p3, p0, m, bandB);
}
/**
 * Feather / fin blade root -> tip: razor-pointed kite with a lifted centre crease (mountain fold along `n`).
 * Width along unit `w`. Left half bandA, right half bandB. barb > 0 adds a notched trailing barb (+1 tri). 4-5 tris.
 */
export function blade(acc: MeshAcc3D, root: P3, tip: P3, w: P3, width: number, n: P3, lift: number, bandA: number, bandB: number, at: number = 0.38, barb: number = 0): void {
  const ax = sub(tip, root), m = add(add(root, mul(ax, at + 0.05)), mul(n, lift));
  const c = add(root, mul(ax, at)), L = add(c, mul(w, width)), R = add(c, mul(w, -width));
  tri(acc, root, L, m, bandA); tri(acc, L, tip, m, bandA); tri(acc, root, m, R, bandB); tri(acc, m, tip, R, bandB);
  if (barb > 0) {
    const b0 = add(root, mul(ax, at + 0.18)), b1 = add(add(root, mul(ax, at + 0.32)), mul(w, -width * 0.55));
    tri(acc, b0, b1, add(add(root, mul(ax, 0.62 + barb * 0.2)), mul(w, -width * (0.9 + barb))), bandB);
  }
}
/**
 * Lotus / skirt petal: base -> tip along `dir`, opening toward `n`. Raised centre crease, two folded wings, curled
 * razor tip (curl bends along n). 8 tris, left half bandA / right half bandB.
 */
export function petal(acc: MeshAcc3D, base: P3, dir: P3, n: P3, L: number, W: number, lift: number, curl: number, bandA: number, bandB: number): void {
  const d = norm(dir), s = norm(cross(d, n)), nn = cross(s, d);
  const P = (u: number, v: number, h: number): P3 => add(add(add(base, mul(d, u * L)), mul(s, v * W)), mul(nn, h + curl * u * u * L));
  const sp1 = P(0.42, 0, lift), sp2 = P(0.78, 0, lift * 0.6), tip = P(1, 0, 0);
  for (const sg of [1, -1]) {
    const L1 = P(0.36, sg, -lift * 0.35), L2 = P(0.72, sg * 0.7, -lift * 0.2), b = sg > 0 ? bandA : bandB;
    tri(acc, base, L1, sp1, b); tri(acc, L1, sp2, sp1, b); tri(acc, L1, L2, sp2, b); tri(acc, L2, tip, sp2, b);
  }
}
/** Octahedral folded paper star / bead (8 tris). */
export function octa(acc: MeshAcc3D, c: P3, r: number, band: number, stretch: number = 1.5, rot: number = 0.4): void {
  const ca = Math.cos(rot), sa = Math.sin(rot);
  const e: P3[] = [[c[0] + ca * r, c[1] + sa * r, c[2]], [c[0] - sa * r, c[1] + ca * r, c[2]], [c[0] - ca * r, c[1] - sa * r, c[2]], [c[0] + sa * r, c[1] - ca * r, c[2]]];
  const top: P3 = [c[0], c[1], c[2] + r * stretch], bot: P3 = [c[0], c[1], c[2] - r * stretch];
  for (let k = 0; k < 4; k++) { triIn(acc, e[k], e[(k + 1) % 4], top, c, band); triIn(acc, e[(k + 1) % 4], e[k], bot, c, band); }
}
/** Luminous crease beam along a polyline (3-sided, uncapped feel). */
export function creaseLine(acc: MeshAcc3D, pts: P3[], r: number, band: number): void {
  acc.with(null, () => addTube(acc, pts, r, 3), undefined, T(band));
}

// ------------------------------------------------------------------ faceted lofts
export type Frame = { p: P3; t: P3; s: P3; u: P3 };
/** Stable frames along a path: s = t x up (fallback: transported). */
export function frames(pts: P3[], upHint: P3 = [0, 0, 1]): Frame[] {
  const out: Frame[] = [];
  let prevS: P3 = [1, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const t = norm(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    let s = cross(t, upHint);
    if (len(s) < 0.25) s = sub(prevS, mul(t, dot(prevS, t)));
    s = norm(s);
    if (i > 0 && dot(s, prevS) < 0) s = mul(s, -1);
    prevS = s;
    out.push({ p: pts[i], t, s, u: cross(s, t) });
  }
  return out;
}
/**
 * Crisp faceted loft: cross-section sec(i) = [side, up] offsets in each frame. band(i, j) per face. Faces wound
 * outward. Returns the frames (for hanging fins / crests).
 */
export function loft(acc: MeshAcc3D, pts: P3[], sec: (i: number) => P2[], band: (i: number, j: number) => number, upHint: P3 = [0, 0, 1]): Frame[] {
  const F = frames(pts, upHint);
  const rings = F.map((f, i) => sec(i).map(q => add(add(f.p, mul(f.s, q[0])), mul(f.u, q[1]))));
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1], m = a.length, ins = mul(add(pts[i], pts[i + 1]), 0.5);
    for (let j = 0; j < m; j++) {
      const k = (j + 1) % m, bd = band(i, j);
      triIn(acc, a[j], a[k], b[k], ins, bd); triIn(acc, a[j], b[k], b[j], ins, bd);
    }
  }
  return F;
}
/** Diamond (4-facet) cross-section: top, side, keel, side. */
export function diamondSec(rw: number, rh: number, keel: number = 0.6): P2[] { return [[0, rh], [rw, 0], [0, -rh * keel], [-rw, 0]]; }
/** Hexagonal origami body section: ridge, upper sides, lower sides, keel. */
export function hexSec(w: number, h: number): P2[] { return [[0, h], [w * 0.85, h * 0.35], [w * 0.6, -h * 0.55], [0, -h * 0.8], [-w * 0.6, -h * 0.55], [-w * 0.85, h * 0.35]]; }
/** Dual-tone accordion band for diamond lofts: upper faces swap paper/fold per pleat, keel faces fold. */
export function pleatBand(pal: Pal): (i: number, j: number) => number {
  return (i, j) => j === 1 || j === 2 ? pal.f : (j === 0) === (i % 2 === 0) ? pal.p : pal.f;
}
export function hexBand(pal: Pal): (i: number, j: number) => number {
  return (i, j) => j === 0 ? pal.p : j === 5 ? pal.f : j === 1 ? (i % 2 ? pal.f : pal.p) : j === 4 ? (i % 2 ? pal.p : pal.f) : pal.f;
}

// ------------------------------------------------------------------ multi-feather origami wing
export type WingSpec = {
  lead: (u: number) => P3;       // leading-edge bone, u 0 = shoulder .. 1 = tip
  droop: (u: number) => P3;      // unit trailing direction at u
  chord: (u: number) => number;
  facing: P3;                    // layering side (coverts sit toward this)
  pal: Pal;
  nCov?: number; nSec?: number; nPri?: number;
  flame?: boolean;               // second tier of long curling flame feathers behind
  crease?: number;               // leading crease radius (0 = none)
};
/**
 * Layered origami wing: 3 scalloped covert rows (pleated strips with pointed feather tips), secondaries along the
 * forearm, a fanned hand of razor primaries swinging toward the span direction, optional flame tier, glowing bone.
 */
export function featherWing(acc: MeshAcc3D, w: WingSpec): void {
  const nCov = w.nCov || 10, nSec = w.nSec || 8, nPri = w.nPri || 9, pal = w.pal;
  const tang = (u: number): P3 => norm(sub(w.lead(Math.min(1, u + 0.02)), w.lead(Math.max(0, u - 0.02))));
  const nrm = (u: number): P3 => { const n = norm(cross(tang(u), w.droop(u))); return dot(n, w.facing) < 0 ? mul(n, -1) : n; };
  // primaries (back layer): fan from the wrist to the tip
  for (let k = 0; k < nPri; k++) {
    const u = lerp(0.5, 1, k / (nPri - 1)), q = (u - 0.5) / 0.5, ch = w.chord(u);
    const d = norm(add(mul(w.droop(u), 1 - q * 0.7), mul(tang(u), q * 1.05)));
    const root = off(w.lead(u), w.droop(u), ch * 0.18, nrm(u), -0.02 * ch);
    const L = ch * (1.0 + 0.55 * q) * (k % 2 ? 0.92 : 1), tip = add(root, mul(d, L)), n = nrm(u), wd = norm(cross(d, n));
    blade(acc, root, tip, wd, L * 0.085, n, L * 0.035, k % 2 ? pal.f : pal.p, k % 2 ? pal.p : pal.f, 0.36, 0.25);
    if (w.flame) { // flame tier: longer curling feathers behind, alternating amber / vermilion
      const tip2 = add(add(root, mul(d, L * 1.3)), mul(n, -0.12 * L)), d2 = norm(sub(tip2, root));
      blade(acc, off(root, n, -0.04 * ch), add(tip2, mul(cross(d2, n), 0.18 * L * (k % 2 ? 1 : -1))), norm(cross(d2, n)), L * 0.07, n, L * 0.03, k % 2 ? pal.a : pal.f, pal.a, 0.42, 0);
    }
  }
  // secondaries along the forearm
  for (let k = 0; k < nSec; k++) {
    const u = lerp(0.04, 0.5, k / (nSec - 1)), ch = w.chord(u), d = norm(add(w.droop(u), mul(tang(u), 0.18)));
    const root = off(w.lead(u), w.droop(u), ch * 0.3, nrm(u), -0.01 * ch), L = ch * (0.78 + (k % 2 ? -0.06 : 0.04)), n = nrm(u);
    blade(acc, root, add(root, mul(d, L)), norm(cross(d, n)), L * 0.12, n, L * 0.04, k % 2 ? pal.p : pal.f, k % 2 ? pal.f : pal.p, 0.34, 0.2);
  }
  // covert rows (front layers): scalloped pleated strips, row 0 nearest the bone and front-most
  const rows: [number, number, number, number][] = [[0, 1, 0, 0.3], [0.02, 0.86, 0.18, 0.5], [0.04, 0.66, 0.34, 0.66]];
  rows.forEach(([u0, u1, a0, b0], r) => {
    const A: P3[] = [], B: P3[] = [];
    for (let i = 0; i <= nCov; i++) {
      const u = lerp(u0, u1, i / nCov), ch = w.chord(u), n = nrm(u), lift = (3 - r) * 0.025 * ch;
      A.push(off(w.lead(u), w.droop(u), ch * a0, n, lift));
      B.push(off(w.lead(u), w.droop(u), ch * (b0 + (i % 2 ? 0.07 : -0.03)), n, lift + (i % 2 ? -0.02 : 0.02) * ch));
    }
    strip(acc, A, B, r === 1 ? pal.f : pal.p, r === 1 ? pal.p : pal.f, true);
  });
  if (w.crease) { const lp: P3[] = []; for (let i = 0; i <= 8; i++) lp.push(w.lead(i / 8)); creaseLine(acc, lp, w.crease, pal.g); }
}

// ------------------------------------------------------------------ tiny origami crane (14 tris)
/** Classic folded crane at c facing +X in its own frame (yaw about Z), scale s (cm per unit). */
export function crane(acc: MeshAcc3D, c: P3, s: number, yaw: number, wingUp: number, body: number, wing: number, accent: number): void {
  acc.with({ pos: c, rotZ: yaw, scale: s }, () => {
    const F: P3 = [0.34, 0, 0.02], B: P3 = [-0.34, 0, 0.02], Tp: P3 = [0, 0, 0.2], L: P3 = [0, 0.11, 0.04], R: P3 = [0, -0.11, 0.04], K: P3 = [0, 0, -0.16];
    tri(acc, F, Tp, L, body); tri(acc, F, R, Tp, wing); tri(acc, B, L, Tp, wing); tri(acc, B, Tp, R, body);
    tri(acc, F, K, B, body);                                                                     // keel sheet
    const nk: P3 = [0.78, 0, 0.62], nb1: P3 = [0.14, 0.03, 0.0], nb2: P3 = [0.14, -0.03, 0.0], nm: P3 = [0.18, 0, 0.08];
    tri(acc, nb1, nk, nm, body); tri(acc, nm, nk, nb2, wing);                                    // folded neck
    tri(acc, nk, [0.84, 0.025, 0.6], [0.95, 0, 0.48], accent);                                   // reverse-folded head
    const tk: P3 = [-0.8, 0, 0.56], tb1: P3 = [-0.14, 0.03, 0.0], tb2: P3 = [-0.14, -0.03, 0.0], tm: P3 = [-0.18, 0, 0.08];
    tri(acc, tb1, tk, tm, body); tri(acc, tm, tk, tb2, wing);                                    // folded tail
    for (const sg of [1, -1]) {                                                                   // creased wings
      const r1: P3 = [0.14, 0, 0.17], r2: P3 = [-0.16, 0, 0.17], tip: P3 = [-0.12, sg * 0.95, 0.2 + wingUp], m: P3 = [0, sg * 0.32, 0.3 + wingUp * 0.4];
      tri(acc, r1, tip, m, wing); tri(acc, m, tip, r2, body);
    }
  });
}

// ------------------------------------------------------------------ talisman / seal ring (orbits a trapped spirit)
/**
 * Thin diamond-pleated paper band around +Z at radius R (height h): every segment is a folded diamond (4 tris,
 * alternating paper / fold), a narrow glowing flange on the upper rim, and `charms` hanging shide (zig-zag paper
 * lightning strips) + folded ofuda seals.
 */
export function talismanRing(acc: MeshAcc3D, R: number, h: number, N: number, pal: Pal, charms: number, charmLen: number): void {
  const at = (k: number, r: number, z: number): P3 => { const a = k / N * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  for (let k = 0; k < N; k++) {
    const a = at(k, R, -h / 2), b = at(k + 1, R, -h / 2), c = at(k + 1, R, h / 2), d = at(k, R, h / 2);
    const mid = at(k + 0.5, R + (k % 2 ? 0.1 : -0.04), 0);
    tri(acc, a, b, mid, k % 2 ? pal.p : pal.f); tri(acc, b, c, mid, k % 2 ? pal.f : pal.p);
    tri(acc, c, d, mid, k % 2 ? pal.p : pal.f); tri(acc, d, a, mid, k % 2 ? pal.f : pal.p);
  }
  const F0: P3[] = [], F1: P3[] = [];
  for (let k = 0; k <= N; k++) { F0.push(at(k, R, h / 2)); F1.push(at(k, R + 0.07, h / 2 + 0.04)); }
  strip(acc, F0, F1, pal.g, pal.f);
  for (let c = 0; c < charms; c++) {
    const k = (c + 0.5) * N / charms, a = k / N * Math.PI * 2, rd: P3 = [Math.cos(a), Math.sin(a), 0], tg: P3 = [-Math.sin(a), Math.cos(a), 0];
    const top = add(mul(rd, R + 0.02), [0, 0, -h / 2]);
    if (c % 2 === 0) { // shide: zig-zag lightning strip, 4 folds
      const A: P3[] = [], B: P3[] = [];
      for (let i = 0; i <= 4; i++) { const z = -i * charmLen / 4, x = (i % 2 ? 0.16 : -0.05); A.push(add(add(top, mul(tg, x)), [0, 0, z])); B.push(add(add(top, mul(tg, x + 0.16)), [0, 0, z - 0.06])); }
      strip(acc, A, B, pal.p, pal.f);
    } else {          // ofuda seal: folded paper slip + white-gold seal bead
      const w = 0.16, q0 = add(top, mul(tg, -w)), q1 = add(top, mul(tg, w)), q2 = add(add(top, mul(tg, w)), [0, 0, -charmLen * 0.8]), q3 = add(add(top, mul(tg, -w)), [0, 0, -charmLen * 0.8]);
      kite(acc, q0, q1, q2, q3, 0.06, pal.p, pal.f);
      octa(acc, add(add(top, [0, 0, -charmLen * 0.4]), mul(rd, 0.07)), 0.07, pal.a, 1.4, a);
    }
  }
}
