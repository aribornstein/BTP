// Origami Spirits — folded paper creatures and set pieces: accordion-pleated Ice Serpent / Ember Wyrm (+ horned
// dragon heads), Miura pleat screen, accordion-arch bridge, Frost Swan / Fire Phoenix bodies, starburst, star-sparks,
// tiny crane flocks. Pure faceted sheet geometry. Local space = cm, +Z up, viewer at -Y.
import { MeshAcc3D, lerp } from "../Sculpt3DHelpers";
import type { P3 } from "../Sculpt3DHelpers";
import { LIGHT, STAR, GOLD, ICE_P, ICE_F, ICE_GLOW, FIRE_P, FIRE_F, FIRE_GLOW, FROST, EMBER } from "./palette";
import type { Pal } from "./palette";
import { add, sub, mul, cross, norm, off, frameOf, catmull, smooth, tri, strip, blade, octa, creaseLine, loft, diamondSec, hexSec, pleatBand, hexBand, featherWing, crane } from "./fold";

// ------------------------------------------------------------------ serpent / wyrm
function coilPath(n: number, turns: number, phaseTop: number, dir: number, r0: number, r1: number, z0: number, z1: number, pow: number, squash: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), th = phaseTop + dir * Math.PI * 2 * turns * (t - 1), r = lerp(r0, r1, t);
    out.push([Math.cos(th) * r, Math.sin(th) * r * squash, z0 + (z1 - z0) * Math.pow(t, pow)]);
  }
  return out;
}
export type DragonSpec = { fire: boolean; n: number; turns: number; dir: number; r0: number; z1: number; pow: number; neck: P3[]; rMax: number };
export const SERPENT: DragonSpec = { fire: false, n: 116, turns: 1.5, dir: 1, r0: 3.7, z1: 9.0, pow: 1.7, neck: [[-0.9, 1.6, 9.6], [-1.8, 0.9, 10.1], [-2.3, 0.1, 10.25]], rMax: 0.5 };
export const WYRM: DragonSpec = { fire: true, n: 100, turns: 1.25, dir: -1, r0: 3.4, z1: 8.2, pow: 1.5, neck: [[1.0, 1.7, 8.9], [1.9, 1.0, 9.6], [2.3, 0.2, 9.9]], rMax: 0.48 };

/**
 * Slender accordion-pleated paper dragon coiled around local Z: diamond-section loft whose rings alternate
 * full / pinched (accordion), dual-tone pleat faces, a crest of folded dorsal fins, paired lateral fin-folds and a
 * razor-tapered tail fan. Returns the neck end (head base) and the head heading.
 */
export function buildDragonBody(acc: MeshAcc3D, d: DragonSpec): { head: P3; fwd: P3 } {
  acc.light = LIGHT;
  const pal = d.fire ? EMBER : FROST;
  const coil = coilPath(d.n, d.turns, Math.PI / 2, d.dir, d.r0, 2.5, 0.45, d.z1, d.pow, 0.86);
  const neck = catmull([coil[coil.length - 2], coil[coil.length - 1], ...d.neck], 3).slice(2);
  const pts = coil.concat(neck), N = pts.length;
  const R = (i: number): number => { const t = i / (N - 1); return 0.012 + d.rMax * smooth(0, 0.3, t) * (1 - 0.3 * smooth(0.82, 1, t)); };
  const F = loft(acc, pts, i => { const k = i % 2 ? 0.74 : 1, r = R(i) * k; return diamondSec(r * 1.0, r * 1.15, 0.55); }, pleatBand(pal));
  for (let i = 3; i < N - 5; i += 2) {   // dorsal crest fins, swept back
    const f = F[i], r = R(i), base = add(f.p, mul(f.u, r * 1.1));
    const tip = off(base, f.u, 0.22 + r * (d.fire ? 1.7 : 1.3), f.t, -(0.32 + r * 0.6));
    const glow = i % 8 === 3;
    blade(acc, base, tip, f.t, 0.09 + r * 0.5, f.s, 0.04, glow ? pal.g : pal.p, glow ? pal.a : pal.f, 0.4, d.fire ? 0.35 : 0);
  }
  for (let i = 10; i < N - 8; i += 7) {  // paired lateral fin-folds (paper "legs")
    const f = F[i], r = R(i);
    for (const sg of [-1, 1]) {
      const root = add(f.p, mul(f.s, sg * r * 0.95)), tip = off(root, f.s, sg * (0.45 + r * 0.8), f.u, -0.3, f.t, -0.4);
      blade(acc, root, tip, f.t, 0.08 + r * 0.25, f.u, 0.03, pal.f, pal.p, 0.38, 0.3);
    }
  }
  const f0 = F[0];                        // tail fan: three razor blades
  for (let k = -1; k <= 1; k++) {
    const tip = off(f0.p, f0.t, -1.15 + Math.abs(k) * 0.25, f0.u, k * 0.42 + 0.1, f0.s, k * 0.15);
    blade(acc, add(f0.p, mul(f0.t, 0.35)), tip, f0.s, 0.1, f0.u, 0.03, k === 0 ? pal.g : pal.p, pal.f, 0.4);
  }
  const fl = F[N - 1];
  return { head: fl.p, fwd: norm(d.fire ? [-0.35, -1, -0.15] : [0.35, -1, -0.25]) };
}

/** Horned origami dragon head at the local origin, heading `fwd` (separate pivot so it can sway). ~170 tris. */
export function buildDragonHead(acc: MeshAcc3D, fwd: P3, fire: boolean): void {
  acc.light = LIGHT;
  const pal = fire ? EMBER : FROST, { f, s, u } = frameOf(fwd);
  const o: P3 = [0, 0, 0];
  const skull: P3[] = [off(o, f, -0.25), off(o, f, 0.45, u, 0.04), off(o, f, 1.15, u, -0.02), off(o, f, 1.8, u, -0.12)];
  const sz = [[0.4, 0.42], [0.5, 0.48], [0.3, 0.27], [0.05, 0.04]];
  loft(acc, skull, i => hexSec(sz[i][0], sz[i][1]), hexBand(pal), u);
  const jaw: P3[] = [off(o, f, 0.1, u, -0.28), off(o, f, 0.85, u, -0.55), off(o, f, 1.5, u, -0.8)];
  const jz = [[0.3, 0.14], [0.22, 0.1], [0.04, 0.03]];
  loft(acc, jaw, i => diamondSec(jz[i][0], jz[i][1], 0.8), () => pal.f, u);
  for (const sg of [-1, 1]) {
    // swept horns: faceted diamond lofts
    const hb = off(o, s, sg * 0.26, u, 0.32, f, -0.05);
    const horn = catmull([hb, off(hb, f, -0.6, u, 0.55, s, sg * 0.22), off(hb, f, -1.35, u, 0.72, s, sg * 0.42), off(hb, f, -1.9, u, 1.05, s, sg * 0.5)], 2);
    loft(acc, horn, i => { const r = 0.12 * (1 - i / (horn.length - 1)) + 0.004; return diamondSec(r, r, 0.9); }, (i, j) => j === 0 ? pal.g : j === 2 ? pal.f : pal.p, u);
    const sb = off(o, f, 0.25, s, sg * 0.36, u, 0.12);   // cheek spike
    blade(acc, sb, off(sb, f, -0.6, s, sg * 0.45, u, 0.1), f, 0.08, u, 0.03, pal.p, pal.f, 0.4);
    // whisker folds: thin zig-zag ribbons trailing from the snout
    const ws = off(o, f, 1.45, s, sg * 0.14, u, -0.08), A: P3[] = [], B: P3[] = [];
    for (let k = 0; k <= 5; k++) { const q = off(ws, s, sg * 0.32 * k, f, -0.3 * k, u, -0.2 * k + (k % 2 ? 0.12 : 0)); A.push(q); B.push(off(q, u, 0.075 * (1 - k / 6), f, 0.03)); }
    strip(acc, A, B, pal.p, pal.f);
    octa(acc, off(o, f, 0.72, s, sg * 0.31, u, 0.2), 0.075, STAR, 1.2, 0.3);   // eyes
  }
  for (let k = 0; k < 5; k++) {          // crest frill fanned back over the neck
    const root = off(o, u, 0.38, f, -0.05), dd = norm(add(add(mul(f, -1), mul(u, 0.55 + 0.22 * k)), mul(s, (k - 2) * 0.32)));
    const Lc = (fire ? 1.25 : 1.0) - Math.abs(k - 2) * 0.15, tip = add(root, mul(dd, Lc));
    blade(acc, root, tip, norm(cross(dd, u)), 0.13, u, 0.05, k === 2 ? pal.g : k % 2 ? pal.p : pal.f, k % 2 ? pal.f : pal.a, 0.4, fire ? 0.3 : 0);
  }
  for (let k = 0; k < 4; k++) {          // teeth / fangs on the open jaw
    const x = (k - 1.5) * 0.12, base = off(o, f, 1.2 - Math.abs(k - 1.5) * 0.15, s, x, u, -0.16);
    tri(acc, add(base, mul(f, -0.06)), add(base, mul(f, 0.06)), off(base, u, -0.2), STAR);
  }
}

/** Ember wyrm's sheltering multi-feather wings, curving round the fire spirit from behind. */
export function buildWyrmWings(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  for (const s of [-1, 1]) {
    const th = (u: number): number => Math.PI / 2 + s * 1.7 * u;   // stays behind the spirit: shelters, never hides her
    const lead = (u: number): P3 => { const r = lerp(2.2, 3.9, Math.pow(u, 0.7)); return [Math.cos(th(u)) * r, Math.sin(th(u)) * r * 0.86, lerp(8.3, 6.6, u) + Math.sin(Math.PI * u) * 1.1]; };
    featherWing(acc, {
      lead, droop: u => norm([Math.cos(th(u)) * 0.3, Math.sin(th(u)) * 0.26, -1]), chord: u => lerp(2.3, 1.3, u),
      facing: [0, 0, 1], pal: EMBER, nCov: 12, nSec: 9, nPri: 9, flame: true, crease: 0.06,
    });
  }
}

/**
 * Miura-ori folding screen on the spine: 40 fine accordion columns x 3 rows of zero-thickness facets, middle crease rows
 * shifted (herringbone), serrated pointed crest, luminous crest + mid creases (glow mesh).
 */
export function buildWall(acc: MeshAcc3D, glow: MeshAcc3D): void {
  acc.light = LIGHT; glow.light = LIGHT;
  const NF = 40, Y = 5.6, A = 0.26, NR = 3;
  const P = (k: number, r: number): P3 => {
    const yk = lerp(-Y, Y, k / NF), fall = 1 - 0.32 * Math.pow(Math.abs(yk) / Y, 2), x = (k % 2 ? A : -A) * (r === 1 || r === 2 ? 0.55 : 1);
    const z = r === 0 ? 0.08 : r === NR ? (k % 2 ? 2.75 : 2.15) * fall : r * 0.68 * fall;
    return [x, yk + (r % 2 ? 0.2 : 0), z];
  };
  for (let k = 0; k < NF; k++) for (let r = 0; r < NR; r++) {
    const a = P(k, r), b = P(k + 1, r), c = P(k + 1, r + 1), d = P(k, r + 1), hot = (k % 4) >= 2;
    tri(acc, a, b, c, hot ? (r % 2 ? FIRE_P : FIRE_F) : (r % 2 ? ICE_P : ICE_F));
    tri(acc, a, c, d, hot ? (r % 2 ? FIRE_F : FIRE_P) : (r % 2 ? ICE_F : ICE_P));
  }
  const crest: P3[] = [], mid: P3[] = [];
  for (let k = 0; k <= NF; k++) { crest.push(P(k, NR)); mid.push(P(k, 2)); }
  creaseLine(glow, crest.filter(p => p[1] <= 0.01), 0.04, ICE_GLOW); creaseLine(glow, crest.filter(p => p[1] >= -0.01), 0.04, FIRE_GLOW);
  creaseLine(glow, mid, 0.025, STAR);
}

// ------------------------------------------------------------------ freed set pieces
export function bridgeTop(x: number): number { return 0.5 + 2.6 * Math.pow(Math.cos(Math.PI / 2 * Math.min(1, Math.abs(x) / 8.2)), 1.3); }
/**
 * Airy accordion-arch paper bridge: pleated 3-rail deck, zig-zag pleated paper railings, a pleated arch curtain on
 * both faces with an open arch below, folded paper lanterns; glowing crease lines in the glow mesh.
 */
export function buildBridge(acc: MeshAcc3D, glow: MeshAcc3D): void {
  acc.light = LIGHT; glow.light = LIGHT;
  const N = 40, X0 = -7.7, X1 = 7.7, ya = -2.1, ym = -0.4, yb = 1.3;
  const side = (x: number, k: number): number => x < -0.7 ? (k % 2 ? ICE_P : ICE_F) : x > 0.7 ? (k % 2 ? FIRE_P : FIRE_F) : (k % 2 ? STAR : GOLD);
  const glowAt = (x: number): number => x < -0.7 ? ICE_GLOW : x > 0.7 ? FIRE_GLOW : STAR;
  const xs: number[] = []; for (let k = 0; k <= N; k++) xs.push(lerp(X0, X1, k / N));
  const deck = (y: number, k: number, lift: number): P3 => [xs[k], y, bridgeTop(xs[k]) + (k % 2 ? lift : 0)];
  const under = (k: number): number => { const x = xs[k], t = Math.abs(x) / 7.7; return Math.max(0.08, bridgeTop(x) - (0.45 + 2.4 * t * t * t)); };
  for (let k = 0; k < N; k++) {
    const x = (xs[k] + xs[k + 1]) / 2, b1 = side(x, k), b2 = side(x, k + 1);
    // deck: accordion pleats across the walkway, ridge rail lifted
    tri(acc, deck(ya, k, 0.1), deck(ya, k + 1, 0.1), deck(ym, k + 1, 0.16), b1); tri(acc, deck(ya, k, 0.1), deck(ym, k + 1, 0.16), deck(ym, k, 0.16), b2);
    tri(acc, deck(ym, k, 0.16), deck(ym, k + 1, 0.16), deck(yb, k + 1, 0.1), b2); tri(acc, deck(ym, k, 0.16), deck(yb, k + 1, 0.1), deck(yb, k, 0.1), b1);
    // arch curtains (front + back), vertical accordion folds
    for (const [y, dy] of [[ya, -0.08], [yb, 0.08]] as [number, number][]) {
      const t0: P3 = [xs[k], y + (k % 2 ? dy : 0), bridgeTop(xs[k])], t1: P3 = [xs[k + 1], y + (k % 2 ? 0 : dy), bridgeTop(xs[k + 1])];
      const u0: P3 = [xs[k], y + (k % 2 ? dy : 0), under(k)], u1: P3 = [xs[k + 1], y + (k % 2 ? 0 : dy), under(k + 1)];
      tri(acc, t0, t1, u1, b2); tri(acc, t0, u1, u0, b1);
    }
  }
  for (const y of [ya - 0.05, yb + 0.05]) {   // zig-zag pleated paper railings with pointed posts
    const A: P3[] = [], B: P3[] = [];
    for (let k = 0; k <= N; k++) { const z = bridgeTop(xs[k]) + 0.1; A.push([xs[k], y, z]); B.push([xs[k] + (k % 2 ? 0.12 : -0.12), y + (y < 0 ? -0.06 : 0.06), z + (k % 4 === 0 ? 0.72 : 0.42)]); }
    for (let k = 0; k < N; k++) { const x = xs[k]; tri(acc, A[k], A[k + 1], B[k + 1], side(x, k)); tri(acc, A[k], B[k + 1], B[k], side(x, k + 1)); }
  }
  for (let k = 2; k < N; k += 6) octa(acc, [xs[k], ya - 0.3, bridgeTop(xs[k]) + 1.05], 0.16, xs[k] < 0 ? ICE_GLOW : FIRE_GLOW, 1.6, 0.4);  // paper lanterns
  const front: P3[] = [], arch: P3[] = [];
  for (let k = 0; k <= N; k++) { front.push([xs[k], ya - 0.02, bridgeTop(xs[k]) + 0.02]); arch.push([xs[k], ya - 0.06, under(k)]); }
  const half = (pts: P3[], neg: boolean): P3[] => pts.filter(p => neg ? p[0] <= 0.3 : p[0] >= -0.3);
  creaseLine(glow, half(front, true), 0.045, ICE_GLOW); creaseLine(glow, half(front, false), 0.045, FIRE_GLOW);
  creaseLine(glow, half(arch, true).filter(p => p[2] > 0.1), 0.03, glowAt(-1)); creaseLine(glow, half(arch, false).filter(p => p[2] > 0.1), 0.03, glowAt(1));
}

/** Origami bird body (swan / phoenix) at the local origin, facing -Y. Wings are separate meshes. */
export function buildBirdBody(acc: MeshAcc3D, fire: boolean): void {
  acc.light = LIGHT;
  const pal = fire ? EMBER : FROST;
  const body: P3[] = [[0, 1.9, 0.35], [0, 1.2, 0.1], [0, 0.3, 0.0], [0, -0.6, 0.05], [0, -1.3, 0.25], [0, -1.75, 0.5]];
  const bw = fire ? [0.1, 0.5, 0.85, 0.8, 0.5, 0.12] : [0.1, 0.6, 1.0, 0.95, 0.6, 0.12], bh = fire ? [0.08, 0.45, 0.72, 0.68, 0.45, 0.12] : [0.08, 0.5, 0.82, 0.78, 0.52, 0.12];
  loft(acc, body, i => hexSec(bw[i], bh[i]), hexBand(pal));
  if (!fire) {
    // graceful S-curved accordion neck, folded head, amber beak
    const neck = catmull([[0, -1.55, 0.4], [0, -2.1, 1.4], [0, -1.55, 2.6], [0, -1.75, 3.5], [0, -2.2, 3.85]], 4);
    loft(acc, neck, i => { const r = lerp(0.42, 0.2, i / (neck.length - 1)) * (i % 2 ? 0.8 : 1); return diamondSec(r, r * 1.1, 0.8); }, pleatBand(pal));
    const hf = norm([0, -1, -0.28]), { u } = frameOf(hf);
    const hp: P3[] = [[0, -2.0, 3.88], off([0, -2.0, 3.88], hf, 0.4), off([0, -2.0, 3.88], hf, 0.8)];
    const hz = [[0.24, 0.27], [0.22, 0.21], [0.11, 0.1]];
    loft(acc, hp, i => hexSec(hz[i][0], hz[i][1]), hexBand(pal), u);
    const bk: P3[] = [hp[2], off(hp[2], hf, 0.45, u, -0.05), off(hp[2], hf, 0.8, u, -0.16)];
    loft(acc, bk, i => { const r = [0.1, 0.06, 0.004][i]; return diamondSec(r, r * 0.8, 0.8); }, (i, j) => j === 0 ? GOLD : FIRE_F, u);
    blade(acc, off(hp[0], u, 0.2), off(hp[0], u, 0.75, hf, -0.5), hf, 0.08, [1, 0, 0], 0.03, ICE_P, ICE_GLOW, 0.4);   // folded crest
    for (const sg of [-1, 1]) octa(acc, off(hp[1], [1, 0, 0], sg * 0.2, u, 0.06), 0.045, STAR, 1.2, 0);
    // fanned tail plumage: 9 long + 6 covert blades rising behind
    for (let k = 0; k < 9; k++) {
      const q = k - 4, d = norm([q * 0.22, 1, 0.55 + Math.abs(q) * 0.06]), L = 1.7 - Math.abs(q) * 0.09, root: P3 = [q * 0.06, 1.6, 0.35];
      blade(acc, root, add(root, mul(d, L)), norm(cross(d, [0, 0, 1])), 0.15, norm(cross(cross(d, [0, 0, 1]), d)), 0.06, k % 2 ? ICE_P : ICE_F, k % 2 ? ICE_F : ICE_P, 0.38, 0.25);
    }
    for (let k = 0; k < 6; k++) {
      const q = k - 2.5, d = norm([q * 0.25, 1, 0.8]), root: P3 = [q * 0.08, 1.2, 0.55];
      blade(acc, root, add(root, mul(d, 1.0)), norm(cross(d, [0, 0, 1])), 0.13, [0, -0.3, 1], 0.05, ICE_P, ICE_GLOW, 0.4);
    }
    for (const sg of [-1, 1]) for (let k = 0; k < 6; k++) {   // layered scapular feather-folds over the back
      const root: P3 = [sg * 0.25, -0.9 + k * 0.42, 0.72 - k * 0.04], d = norm([sg * 0.55, 1, 0.12]);
      blade(acc, root, add(root, mul(d, 0.95 - k * 0.05)), norm(cross(d, [0, 0, 1])), 0.16, [0, 0, 1], 0.05, k % 2 ? ICE_P : ICE_F, ICE_P, 0.38, 0.2);
    }
  } else {
    const neck = catmull([[0, -1.45, 0.35], [0, -1.85, 1.3], [0, -1.9, 2.3]], 4);
    loft(acc, neck, i => { const r = lerp(0.42, 0.27, i / (neck.length - 1)) * (i % 2 ? 0.8 : 1); return diamondSec(r, r * 1.1, 0.8); }, pleatBand(pal));
    const hf = norm([0, -1, 0.1]), { u } = frameOf(hf);
    const hp: P3[] = [[0, -1.65, 2.35], off([0, -1.65, 2.35], hf, 0.5), off([0, -1.65, 2.35], hf, 0.95)];
    const hz = [[0.34, 0.36], [0.3, 0.3], [0.14, 0.13]];
    loft(acc, hp, i => hexSec(hz[i][0], hz[i][1]), hexBand(pal), u);
    const bk: P3[] = [hp[2], off(hp[2], hf, 0.38, u, -0.05), off(hp[2], hf, 0.6, u, -0.38)];
    loft(acc, bk, i => { const r = [0.14, 0.08, 0.004][i]; return diamondSec(r, r, 0.8); }, (i, j) => j === 0 ? GOLD : FIRE_F, u);
    for (const sg of [-1, 1]) octa(acc, off(hp[1], [1, 0, 0], sg * 0.27, u, 0.08), 0.05, STAR, 1.2, 0);
    for (let k = 0; k < 7; k++) {   // ornate crest: fanned flame plumes
      const q = k - 3, d = norm([q * 0.3, 0.55 + Math.abs(q) * 0.1, 1]), L = 1.7 - Math.abs(q) * 0.16, root: P3 = [0, -1.75, 2.65];
      blade(acc, root, add(root, mul(d, L)), norm(cross(d, [0, 1, 0])), 0.12, [0, -1, 0], 0.05, k % 2 ? FIRE_F : GOLD, k % 2 ? GOLD : FIRE_GLOW, 0.4, 0.3);
    }
    for (let k = 0; k < 7; k++) {   // short fanned tail coverts
      const q = k - 3, d = norm([q * 0.25, 1, -0.2]), root: P3 = [q * 0.05, 1.6, 0.3];
      blade(acc, root, add(root, mul(d, 1.2 - Math.abs(q) * 0.08)), norm(cross(d, [0, 0, 1])), 0.14, [0, 0, 1], 0.05, k % 2 ? FIRE_P : FIRE_F, GOLD, 0.4, 0.2);
    }
    // five long ribbon-pleated tail streamers arching dramatically upward, eye-feather fans at the tips
    for (let k = 0; k < 5; k++) {
      const q = k - 2, A: P3[] = [], B: P3[] = [], S = 16;
      for (let i = 0; i <= S; i++) {
        const t = i / S, x = q * (0.35 + 0.75 * t) + 3.4 * t * t + 0.35 * Math.sin(t * Math.PI * 2 + q), y = 1.5 + (2.2 - Math.abs(q) * 0.2) * t, z = 0.2 - 1.1 * Math.sin(Math.PI * t) + (3.6 - q * 0.35) * t * t;
        const wdt = lerp(0.9, 0.3, t) * (1 + 0.25 * Math.sin(t * Math.PI * 3)), c: P3 = [x, y, z];
        A.push(off(c, [1, 0, 0], -wdt / 2, [0, 0.35, -0.35], i % 2 ? 0.07 : -0.07)); B.push(off(c, [1, 0, 0], wdt / 2, [0, 0.35, -0.35], i % 2 ? -0.07 : 0.07));
      }
      strip(acc, A, B, k % 2 ? FIRE_F : FIRE_P, k % 2 ? GOLD : FIRE_F, true);
      const end = mul(add(A[S], B[S]), 0.5), dirE = norm(sub(end, mul(add(A[S - 1], B[S - 1]), 0.5)));
      for (let j = -1; j <= 1; j++) {
        const d = norm(add(dirE, [j * 0.85, 0, -Math.abs(j) * 0.2])), tip = add(end, mul(d, 0.95 - Math.abs(j) * 0.2));
        blade(acc, end, tip, norm(cross(d, [0, -1, 0.3])), 0.17, [0, -1, 0.3], 0.05, j === 0 ? FIRE_GLOW : GOLD, FIRE_F, 0.42);
      }
    }
  }
}

/** Multi-feather bird wing in the wing pivot's frame (root = origin). */
export function buildBirdWing(acc: MeshAcc3D, span: P3, droop: P3, chord: number, arch: number, pal: Pal, flame: boolean): void {
  acc.light = LIGHT;
  const sd = norm(span), up = norm(sub([0, 0, 1], mul(sd, sd[2])));
  featherWing(acc, {
    lead: u => add(mul(span, u), mul(up, Math.sin(Math.PI * u) * arch)), droop: () => droop,
    chord: u => chord * (1 - 0.45 * u), facing: [0, -0.4, 1], pal, nCov: 16, nSec: flame ? 11 : 12, nPri: flame ? 12 : 13, flame, crease: 0.065,
  });
}

/** Crystalline-paper starburst where the inner wingtips meet: radiating blades + a folded 8-point star. */
export function buildStarburst(acc: MeshAcc3D): void {
  acc.light = LIGHT;
  const dirs: P3[] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0.5, -0.8, 0.5], [-0.5, -0.8, -0.5], [0.4, 0.8, -0.4], [-0.4, 0.8, 0.4],
    [1, 0, 0.4], [-1, 0, 0.4], [1, 0, -0.4], [-1, 0, -0.4], [0.4, 0, 1], [-0.4, 0, 1], [0.4, 0, -1], [-0.4, 0, -1], [0.6, -0.6, -0.4], [-0.6, -0.6, 0.4]];
  dirs.forEach((d0, i) => {
    const d = norm(d0), Lr = i < 4 ? 2.2 : 1.4, w = norm(cross(d, Math.abs(d[1]) > 0.7 ? [0, 0, 1] : [0, 1, 0]));
    blade(acc, mul(d, 0.25), mul(d, Lr), w, 0.16, norm(cross(w, d)), 0.08, i % 2 ? FIRE_GLOW : ICE_GLOW, STAR, 0.36);
  });
  for (let k = 0; k < 8; k++) {   // folded 8-point paper star facing the viewer
    const a = k / 8 * Math.PI * 2 + 0.2, a1 = a - Math.PI / 8, a2 = a + Math.PI / 8, r = k % 2 ? 0.9 : 1.3;
    const tip: P3 = [Math.cos(a) * r, 0, Math.sin(a) * r], L: P3 = [Math.cos(a1) * 0.38, 0, Math.sin(a1) * 0.38], R: P3 = [Math.cos(a2) * 0.38, 0, Math.sin(a2) * 0.38];
    const cf: P3 = [0, -0.3, 0], cb: P3 = [0, 0.3, 0], bd = k % 2 ? GOLD : STAR;
    tri(acc, cf, L, tip, bd); tri(acc, cf, tip, R, k % 2 ? STAR : ICE_GLOW); tri(acc, cb, tip, L, bd); tri(acc, cb, R, tip, bd);
  }
}

/** Octahedral paper star-sparks scattered along the bridge arc (one of two drifting sets). */
export function buildSparks(acc: MeshAcc3D, set: number): void {
  acc.light = LIGHT;
  for (let i = 0; i < 22; i++) {
    const x = lerp(-10.5, 10.5, (i + set * 0.5) / 21.5), z = bridgeTop(x) + 3.4 + ((i * 7 + set * 3) % 5) * 1.15, y = 0.4 + ((i * 3 + set) % 4) * 0.75;
    octa(acc, [x, y, z], 0.13 + (i % 3) * 0.04, x < 0 ? (i % 3 ? ICE_GLOW : STAR) : (i % 3 ? FIRE_GLOW : GOLD), 1.6, i * 0.7);
  }
}

/** A drifting flock of tiny folded cranes along an arc (centre of the arc = flock pivot origin). */
export function buildCraneFlock(acc: MeshAcc3D, R: number, a0: number, a1: number, count: number, heading: number, fire: boolean | null, seed: number): void {
  acc.light = LIGHT;
  for (let i = 0; i < count; i++) {
    const a = lerp(a0, a1, (i + 0.5) / count), jy = ((i * 5 + seed) % 7 - 3) * 0.55, jr = ((i * 3 + seed) % 5 - 2) * 0.45;
    const c: P3 = [Math.sin(a) * (R + jr), jy, Math.cos(a) * (R + jr)];
    const f = fire === null ? i % 2 === 1 : fire, pal = f ? EMBER : FROST;
    crane(acc, c, 0.95 + ((i + seed) % 3) * 0.18, heading + (((i * 7 + seed) % 5) - 2) * 0.25, (i % 3 - 1) * 0.25, pal.p, pal.f, f ? GOLD : STAR);
  }
}
