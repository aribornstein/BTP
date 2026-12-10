// Twin Elemental Orrery — private jewelry-grade filigree primitives (pure volumetric geometry, Lens Studio APIs only).
// Every primitive is a closed, thick solid (no cards): beveled hoops, hairline rails, star-pins, tick notches,
// crescent / sunburst finials and tapered flat ribbons. Units: cm, rings live in the local XY plane (axis +Z).
import { MeshAcc3D, addTube, addLoft } from "../Sculpt3DHelpers";
import type { P3 } from "../Sculpt3DHelpers";

const TAU = Math.PI * 2;
function sub(a: P3, b: P3): P3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a: P3, b: P3): P3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function mul(a: P3, k: number): P3 { return [a[0] * k, a[1] * k, a[2] * k]; }
function cross(a: P3, b: P3): P3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function nrm(a: P3): P3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

/** Cross-section profiles as (radial, axial) offsets, convex, walked around the section. */
export type Profile = [number, number][];
/** Flat polished outer face + knife-edge inner bevel ridge (5 facets): the jewelry "bezel" hoop. */
export function bevelProfile(rw: number, aw: number): Profile {
  return [[rw, aw], [rw, -aw], [-0.25 * rw, -0.62 * aw], [-rw, 0], [-0.25 * rw, 0.62 * aw]];
}
/** Diamond lozenge (4 crisp facets, ridge on both faces). */
export function lozengeProfile(rw: number, aw: number): Profile { return [[rw, 0], [0, aw], [-rw, 0], [0, -aw]]; }

/** Closed hoop of radius R in the XY plane swept with `profile`. segs * profile.length * 2 tris. */
export function addProfileHoop(acc: MeshAcc3D, R: number, profile: Profile, segs: number, phase: number = 0, z0: number = 0): void {
  const n = profile.length, rows: P3[][] = [];
  for (let i = 0; i < segs; i++) {
    const a = phase + i / segs * TAU, ca = Math.cos(a), sa = Math.sin(a), row: P3[] = [];
    for (const [dr, dz] of profile) row.push([ca * (R + dr), sa * (R + dr), z0 + dz]);
    rows.push(row);
  }
  for (let i = 0; i < segs; i++) {
    const A = rows[i], B = rows[(i + 1) % segs], am = phase + (i + 0.5) / segs * TAU, c: P3 = [Math.cos(am) * R, Math.sin(am) * R, z0];
    for (let j = 0; j < n; j++) { const k = (j + 1) % n; acc.quad3(A[j], A[k], B[k], B[j], c); }
  }
}

/** Points along an arc of radius R in the XY plane from a0 to a1 (radians), optional z wobble. */
export function arcPoints(R: number, a0: number, a1: number, n: number, z: (s: number) => number = () => 0, rr?: (s: number) => number): P3[] {
  const out: P3[] = [];
  for (let k = 0; k < n; k++) { const s = k / (n - 1), a = a0 + (a1 - a0) * s, r = rr ? rr(s) : R; out.push([Math.cos(a) * r, Math.sin(a) * r, z(s)]); }
  return out;
}
/** Hair-thin closed rail (3-sided tube) of radius R: segs * 6 tris. */
export function addHairRing(acc: MeshAcc3D, R: number, r: number, segs: number, z0: number = 0, zWave: number = 0, waves: number = 0): void {
  const pts: P3[] = [];
  for (let k = 0; k < segs; k++) { const a = k / segs * TAU; pts.push([Math.cos(a) * R, Math.sin(a) * R, z0 + zWave * Math.sin(a * waves)]); }
  addTube(acc, pts, r, 3, true);
}

/** Bi-pyramidal star-pin: `points` long rays + valleys in plane (u,v), apex lifted ±depth along n. 4 * points tris. */
export function addStarPin(acc: MeshAcc3D, c: P3, u: P3, v: P3, rOut: number, rIn: number, points: number = 4, depth: number = 0.05, twist: number = 0): void {
  const n = nrm(cross(u, v)), ring: P3[] = [], m = points * 2;
  for (let k = 0; k < m; k++) {
    const a = twist + k / m * TAU, r = k % 2 ? rIn : (points > 4 && (k / 2) % 2 ? rOut * 0.62 : rOut);
    ring.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))));
  }
  const f = add(c, mul(n, depth)), b = add(c, mul(n, -depth));
  for (let k = 0; k < m; k++) { const j = (k + 1) % m; acc.tri3(ring[k], ring[j], f, c); acc.tri3(ring[j], ring[k], b, c); }
}
/** Star-pin lying in the ring plane at angle a, radius R (faces the ring axis). */
export function addRingStar(acc: MeshAcc3D, R: number, a: number, rOut: number, rIn: number, points: number = 4, depth: number = 0.05): void {
  const ca = Math.cos(a), sa = Math.sin(a);
  addStarPin(acc, [ca * R, sa * R, 0], [ca, sa, 0], [-sa, ca, 0], rOut, rIn, points, depth);
}

/** Tiny tetrahedral notch pointing from c along dir (4 tris). */
export function addTick(acc: MeshAcc3D, c: P3, dir: P3, len: number, w: number): void {
  const d = nrm(dir), h: P3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = nrm(cross(d, h)), v = cross(d, u);
  const p0 = add(c, mul(u, w)), p1 = add(c, add(mul(u, -0.5 * w), mul(v, 0.87 * w))), p2 = add(c, add(mul(u, -0.5 * w), mul(v, -0.87 * w)));
  const tip = add(c, mul(d, len)), ins = mul(add(add(p0, p1), add(p2, tip)), 0.25);
  acc.tri3(p0, p1, p2, ins); acc.tri3(p0, p1, tip, ins); acc.tri3(p1, p2, tip, ins); acc.tri3(p2, p0, tip, ins);
}
/** Degree ticks around a hoop: `count` notches pointing outward, every `major`-th one longer. */
export function addDegreeTicks(acc: MeshAcc3D, R: number, count: number, len: number, w: number, major: number = 6, phase: number = 0, inward: boolean = false): void {
  for (let k = 0; k < count; k++) {
    const a = phase + k / count * TAU, d: P3 = [Math.cos(a) * (inward ? -1 : 1), Math.sin(a) * (inward ? -1 : 1), 0];
    addTick(acc, [Math.cos(a) * R, Math.sin(a) * R, 0], d, k % major ? len : len * 1.9, k % major ? w : w * 1.4);
  }
}

/** Faceted bead: octahedron elongated along `axis` (8 tris). */
export function addBead(acc: MeshAcc3D, c: P3, r: number, axis: P3 = [0, 0, 1], stretch: number = 1.4, twist: number = 0): void {
  const d = nrm(axis), h: P3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = nrm(cross(d, h)), v = cross(d, u), e: P3[] = [];
  for (let i = 0; i < 4; i++) { const a = twist + i * Math.PI / 2; e.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r)))); }
  const top = add(c, mul(d, r * stretch)), bot = add(c, mul(d, -r * stretch));
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; acc.tri3(e[i], e[j], top, c); acc.tri3(e[j], e[i], bot, c); }
}

/** Crescent moon finial in plane (u,v) centred at c, horns pointing along +u (tapered 3-sided arc, ~54 tris). */
export function addCrescent(acc: MeshAcc3D, c: P3, u: P3, v: P3, R: number, thick: number): void {
  const pts: P3[] = [], radii: number[] = [], N = 9;
  for (let k = 0; k < N; k++) {
    const s = k / (N - 1), a = Math.PI * 0.28 + s * Math.PI * 1.44, rr = R * (1 - 0.12 * Math.sin(Math.PI * s));
    pts.push(add(c, add(mul(u, Math.cos(a) * rr), mul(v, Math.sin(a) * rr)))); radii.push(0.004 + thick * Math.pow(Math.sin(Math.PI * s), 0.8));
  }
  addTube(acc, pts, radii, 3);
}
/** Sunburst finial: 8-ray star-pin (alternating long/short) + faceted bead core (40 tris). */
export function addSunburst(acc: MeshAcc3D, c: P3, u: P3, v: P3, r: number): void {
  addStarPin(acc, c, u, v, r, r * 0.3, 8, r * 0.22, Math.PI / 8);
  addBead(acc, c, r * 0.28, cross(u, v), 1.2);
}

/**
 * Tapered flat ribbon (volumetric lozenge section) along `path`. widths/thick per point; `side(i)` = the ribbon's
 * broad direction at point i (lets it twist/curl). (n-1)*8 + 8 tris.
 */
export function addRibbon(acc: MeshAcc3D, path: P3[], widths: number[], thick: number, side: (i: number, t: P3) => P3): void {
  const rings: P3[][] = [], n = path.length;
  for (let i = 0; i < n; i++) {
    const t = nrm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
    let s = side(i, t); s = sub(s, mul(t, s[0] * t[0] + s[1] * t[1] + s[2] * t[2])); s = nrm(s);
    const b = cross(t, s), w = widths[Math.min(widths.length - 1, i)], th = thick * Math.max(0.25, w / (widths[0] || 1));
    const p = path[i];
    rings.push([add(p, mul(s, w)), add(p, mul(b, th)), add(p, mul(s, -w)), add(p, mul(b, -th))]);
  }
  addLoft(acc, rings, true);
}
