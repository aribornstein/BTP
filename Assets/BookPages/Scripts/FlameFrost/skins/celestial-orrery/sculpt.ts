// Twin Elemental Orrery — sculpt + math helpers. Pure volumetric geometry (Sculpt3DHelpers), Lens Studio APIs only.
// Units: cm. +Z up out of the page, figures face -Y (the viewer). Quaternions are [w, x, y, z].
import { MeshAcc3D, revolveRings, addLoft, addTube, addFacetedCrystal, addTorusRing } from "../Sculpt3DHelpers";
import { addStarPin, addSunburst, addBead, addRibbon, addHairRing } from "./filigree";
import type { P3 } from "../Sculpt3DHelpers";

// ------------------------------------------------------------------ small vector + quaternion math
export type Q = [number, number, number, number];
export function v3norm(a: P3): P3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
export function v3lerp(a: P3, b: P3, t: number): P3 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
export function smooth01(x: number): number { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); }
export function rotZv(p: P3, a: number): P3 { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; }
export function qAxis(ax: P3, a: number): Q { const n = v3norm(ax), s = Math.sin(a / 2); return [Math.cos(a / 2), n[0] * s, n[1] * s, n[2] * s]; }
export function qMul(a: Q, b: Q): Q {
  return [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
}
export function qSlerp(a: Q, b0: Q, t: number): Q {
  let b = b0, d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
  if (d > 0.9995) { const r: Q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; const l = Math.hypot(r[0], r[1], r[2], r[3]) || 1; return [r[0] / l, r[1] / l, r[2] / l, r[3] / l]; }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, a[3] * wa + b[3] * wb];
}
/** Shortest rotation taking unit vector `from` onto direction `to`. */
export function qFromTo(from: P3, to: P3): Q {
  const a = v3norm(from), b = v3norm(to), d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d < -0.9999) { const ax: P3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const c: P3 = [a[1] * ax[2] - a[2] * ax[1], a[2] * ax[0] - a[0] * ax[2], a[0] * ax[1] - a[1] * ax[0]]; return qAxis(c, Math.PI); }
  const c: P3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const r: Q = [1 + d, c[0], c[1], c[2]], l = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
  return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
}

// ------------------------------------------------------------------ transforms on SceneObjects
export function setRot(o: SceneObject, q: Q): void { o.getTransform().setLocalRotation(new quat(q[0], q[1], q[2], q[3])); }
export function setScl(o: SceneObject, x: number, y: number, z: number): void { o.getTransform().setLocalScale(new vec3(x, y, z)); }
export function setP(o: SceneObject, p: P3): void { o.getTransform().setLocalPosition(new vec3(p[0], p[1], p[2])); }
export function setTint(m: Material, k: number): void { m.mainPass.baseColor = new vec4(k, k, k, 1); }
export function makeNode(parent: SceneObject, name: string): SceneObject {
  const o = global.scene.createSceneObject(name); o.setParent(parent); o.layer = parent.layer; return o;
}

// ------------------------------------------------------------------ primitives
/** Faceted octahedral gem (8 tris), elongated along z by `stretch`. */
export function addGem(acc: MeshAcc3D, c: P3, r: number, stretch: number = 1.5, twist: number = 0): void {
  const e: P3[] = [];
  for (let i = 0; i < 4; i++) { const a = twist + i * Math.PI / 2; e.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2]]); }
  const top: P3 = [c[0], c[1], c[2] + r * stretch], bot: P3 = [c[0], c[1], c[2] - r * stretch];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; acc.tri3(e[i], e[j], top, c); acc.tri3(e[j], e[i], bot, c); }
}

// ------------------------------------------------------------------ goddess sculpture (unit height, scaled by H)
// Museum-miniature proportions: narrow waist, slender neck, small poised head, tapered limbs. Figures face -Y.
export const SHOULDER: P3 = [0.088, 0, 0.616]; // x mirrored per side
export const UPPER_LEN = 0.15, FORE_LEN = 0.19;
export const HEART: P3 = [0, -0.06, 0.563];
const HEAD_Z = 0.79;
const HEAD_X = { pos: [0, -0.006, HEAD_Z] as P3, scale: 0.86, rotX: -0.1 };

function headAndNeck(skin: MeshAcc3D): void {
  revolveRings(skin, [{ z: 0.64, rx: 0.024, ry: 0.022 }, { z: 0.7, rx: 0.0175, ry: 0.017, cy: -0.002 }, { z: 0.738, rx: 0.019, ry: 0.018, cy: -0.004 }], 6);
  skin.with(HEAD_X, () => {
    revolveRings(skin, [
      { z: -0.085, rx: 0.012, ry: 0.012, cy: -0.017 }, { z: -0.06, rx: 0.032, ry: 0.036, cy: -0.006 }, { z: -0.018, rx: 0.048, ry: 0.057 },
      { z: 0.032, rx: 0.052, ry: 0.06 }, { z: 0.072, rx: 0.036, ry: 0.042 }, { z: 0.093, rx: 0.0, ry: 0.0 },
    ], 8, undefined, Math.PI / 8);
    // nose ridge + brow plane + cheekbones: crisp facets catching the key light
    skin.tri3([0, -0.063, 0.0], [-0.011, -0.052, -0.024], [0.011, -0.052, -0.024], [0, 0, 0]);
    skin.tri3([0, -0.069, -0.008], [0.011, -0.053, -0.022], [-0.011, -0.053, -0.022], [0, 0, 0]);
    skin.tri3([-0.04, -0.053, 0.03], [0.04, -0.053, 0.03], [0, -0.062, 0.016], [0, 0, 0.02]);
    skin.tri3([-0.043, -0.05, -0.006], [-0.019, -0.06, -0.02], [-0.028, -0.045, -0.046], [0, 0, 0]);
    skin.tri3([0.043, -0.05, -0.006], [0.019, -0.06, -0.02], [0.028, -0.045, -0.046], [0, 0, 0]);
  });
}
function bodice(skin: MeshAcc3D): void {
  revolveRings(skin, [
    { z: 0.44, rx: 0.046, ry: 0.038 }, { z: 0.49, rx: 0.05, ry: 0.04 }, { z: 0.545, rx: 0.066, ry: 0.05, cy: -0.006 },
    { z: 0.585, rx: 0.074, ry: 0.052, cy: -0.005 }, { z: 0.612, rx: 0.09, ry: 0.044 }, { z: 0.634, rx: 0.066, ry: 0.036 }, { z: 0.652, rx: 0.026, ry: 0.024 },
  ], 12, undefined, Math.PI / 12);
}

/** Frost Goddess body (no arms). skin = ice-alabaster (marble); ice = crystal gown, ice-lace mantle, snowflake tiara, hair. */
export function buildFrostBody(skin: MeshAcc3D, ice: MeshAcc3D, H: number): void {
  skin.with({ scale: H }, () => { bodice(skin); headAndNeck(skin); });
  ice.with({ scale: H }, () => {
    // crystal gown: 5-point star section twisting as it rises (spiral crystal pleats), wasp waist
    const amp = [0.2, 0.16, 0.12, 0.07, 0.03, 0.0];
    revolveRings(ice, [
      { z: 0.0, rx: 0.19, ry: 0.17 }, { z: 0.09, rx: 0.15, ry: 0.135 }, { z: 0.19, rx: 0.112, ry: 0.1 },
      { z: 0.29, rx: 0.08, ry: 0.068 }, { z: 0.375, rx: 0.058, ry: 0.048 }, { z: 0.445, rx: 0.046, ry: 0.038 },
    ], 15, (a, i) => 1 + amp[i] * Math.cos(5 * a + i * 0.5), -Math.PI / 2);
    // hem: 10 slender icicle shards splaying down/out + 5 hairline pleat spines rising up the skirt
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5, ca = Math.cos(a), sa = Math.sin(a), o = k % 2 ? 0.84 : 1;
      addFacetedCrystal(ice, [ca * 0.18 * o, sa * 0.16 * o, 0.04], [ca * 0.27 * o, sa * 0.245 * o, k % 2 ? 0.0 : -0.04], 0.011, 3);
    }
    for (let k = 0; k < 5; k++) {
      const b = -Math.PI / 2 + Math.PI / 5 + k * 2 * Math.PI / 5, cb = Math.cos(b), sb = Math.sin(b);
      addFacetedCrystal(ice, [cb * 0.15, sb * 0.135, 0.06], [cb * 0.09, sb * 0.08, 0.3], 0.01, 3);
    }
    // ice-lace mantle: zig-zag lace collar + a fan of fine shards rising behind the shoulders (never in front of the face)
    const lace: P3[] = [];
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, o = k % 2 ? 1.28 : 1; lace.push([Math.cos(a) * 0.064 * o, Math.sin(a) * 0.046 * o + 0.004, 0.633 + (k % 2 ? 0.01 : 0)]); }
    addTube(ice, lace, 0.0035, 3, true);
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * (0.08 + 0.84 * k / 6), ca = Math.cos(a), sa = Math.sin(a), l = 1 - 0.35 * Math.abs(k - 3) / 3;
      addFacetedCrystal(ice, [ca * 0.075, sa * 0.045 + 0.012, 0.628], [ca * (0.1 + 0.08 * l), sa * (0.08 + 0.06 * l) + 0.04, 0.66 + 0.1 * l * sa], 0.0065, 3);
    }
    for (const s of [-1, 1]) for (let k = 0; k < 2; k++) addFacetedCrystal(ice, [s * (0.07 + k * 0.012), 0.006, 0.622], [s * (0.115 + k * 0.03), 0.012 + k * 0.01, 0.57 - k * 0.025], 0.006, 3);
    ice.with(HEAD_X, () => {
      // sleek ice-sheet hair: skull cap + long back sheet
      revolveRings(ice, [{ z: 0.0, rx: 0.058, ry: 0.064, cy: 0.006 }, { z: 0.058, rx: 0.052, ry: 0.056, cy: 0.006 }, { z: 0.096, rx: 0.0, cy: 0.006 }], 8, undefined, Math.PI / 8);
      const rows: P3[][] = [];
      for (let i = 0; i < 4; i++) {
        const t = i / 3, z = 0.02 - t * 0.36, w = 0.06 + 0.04 * t, row: P3[] = [];
        for (let j = 0; j < 5; j++) { const a = Math.PI * (0.12 + 0.76 * j / 4); row.push([Math.cos(a) * w * 1.15, 0.045 + Math.sin(a) * (0.05 + 0.03 * t) + t * 0.05, z]); }
        rows.push(row);
      }
      addLoft(ice, rows, false);
      // multi-spire snowflake tiara: hairline circlet + 7 spires (tallest at the brow) with snowflake side-barbs
      const circ: P3[] = [];
      for (let k = 0; k < 9; k++) { const a = -Math.PI / 2 + (k / 8 - 0.5) * 2.6; circ.push([Math.cos(a) * 0.056, Math.sin(a) * 0.062, 0.044]); }
      addTube(ice, circ, 0.0032, 3);
      for (let k = -3; k <= 3; k++) {
        const a = -Math.PI / 2 + k * 0.36, ca = Math.cos(a), sa = Math.sin(a), h = 0.125 - Math.abs(k) * 0.024;
        const b: P3 = [ca * 0.056, sa * 0.062, 0.046], tip: P3 = [ca * 0.068, sa * 0.074, 0.046 + h];
        addFacetedCrystal(ice, b, tip, 0.0075, 3);
        if (Math.abs(k) <= 1) {
          const m: P3 = [b[0] + (tip[0] - b[0]) * 0.55, b[1] + (tip[1] - b[1]) * 0.55, b[2] + (tip[2] - b[2]) * 0.55], tx = -sa * 0.024, ty = ca * 0.024;
          addFacetedCrystal(ice, m, [m[0] + tx, m[1] + ty, m[2] + 0.018], 0.0035, 3);
          addFacetedCrystal(ice, m, [m[0] - tx, m[1] - ty, m[2] + 0.018], 0.0035, 3);
        }
      }
      addStarPin(ice, [0, -0.064, 0.05], [1, 0, 0], [0, 0, 1], 0.017, 0.005, 6, 0.006); // snowflake brooch at the brow
    });
  });
}

/** Cascading frost drapery: four tapered ice ribbons flowing back from the shoulders into floating icicle drops. */
export function buildFrostDrapery(ice: MeshAcc3D, H: number): void {
  ice.with({ scale: H }, () => {
    const xs = [-0.07, -0.028, 0.028, 0.07];
    xs.forEach((x0, r) => {
      const path: P3[] = [], w: number[] = [], N = 8, sg = x0 < 0 ? -1 : 1, len = r === 1 || r === 2 ? 0.56 : 0.5;
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1);
        path.push([x0 * (1 + 1.1 * s) + sg * 0.025 * Math.sin(Math.PI * 2 * s + r), 0.04 + 0.22 * s + 0.02 * Math.sin(3 * s + r), 0.605 - len * s]);
        w.push(0.02 * (1 - 0.8 * s) + 0.002);
      }
      addRibbon(ice, path, w, 0.0035, i => [Math.cos(i * 0.3 + r), -Math.sin(i * 0.3 + r) * 0.6, 0.2]);
      const e = path[N - 1];
      addBead(ice, [e[0], e[1] + 0.01, e[2] - 0.035], 0.008, [0, 0, 1], 2.2, r);
      addBead(ice, [e[0] + sg * 0.004, e[1] + 0.016, e[2] - 0.072], 0.0055, [0, 0, 1], 2.2, r + 0.5);
    });
  });
}

/** Ember Goddess body (no arms). skin = gold-amber (brass); fire = plasma molten gown, sunburst coronet, flame tresses. */
export function buildEmberBody(skin: MeshAcc3D, fire: MeshAcc3D, H: number): void {
  skin.with({ scale: H }, () => {
    bodice(skin); headAndNeck(skin);
    skin.with(HEAD_X, () =>
      revolveRings(skin, [{ z: 0.0, rx: 0.058, ry: 0.064, cy: 0.008 }, { z: 0.06, rx: 0.05, ry: 0.056, cy: 0.012 }, { z: 0.1, rx: 0.0, cy: 0.016 }], 8, undefined, Math.PI / 8));
  });
  fire.with({ scale: H }, () => {
    // flared molten-pleat dress with a swirling 8-fold pleat and a slight back train, wasp waist
    const amp = [0.18, 0.14, 0.09, 0.05, 0.02, 0.0];
    revolveRings(fire, [
      { z: 0.0, rx: 0.25, ry: 0.22, cy: 0.03 }, { z: 0.08, rx: 0.19, ry: 0.165, cy: 0.02 }, { z: 0.2, rx: 0.13, ry: 0.112 },
      { z: 0.31, rx: 0.085, ry: 0.07 }, { z: 0.385, rx: 0.06, ry: 0.049 }, { z: 0.445, rx: 0.046, ry: 0.038 },
    ], 16, (a, i) => 1 + amp[i] * Math.cos(8 * a + i * 0.45), 0);
    // slender flame tongues licking up from the pleat crests
    for (let k = 0; k < 8; k++) {
      const a = k * 2 * Math.PI / 8 + 0.05, ca = Math.cos(a), sa = Math.sin(a);
      addFacetedCrystal(fire, [ca * 0.27, sa * 0.235 + 0.03, 0.02], [ca * 0.33, sa * 0.285 + 0.03, 0.12 + (k % 2) * 0.06], 0.012, 3);
    }
    fire.with(HEAD_X, () => {
      // filigree sunburst coronet: hairline halo standing behind the head + alternating long/short flame rays
      const R = 0.088, cy = 0.035, cz = 0.035, halo: P3[] = [];
      for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; halo.push([Math.cos(a) * R, cy, cz + Math.sin(a) * R]); }
      addTube(fire, halo, 0.0035, 3, true);
      for (let k = 0; k < 11; k++) {
        const a = -0.35 + k / 10 * (Math.PI + 0.7), ca = Math.cos(a), sa = Math.sin(a), l = k % 2 ? 0.04 : 0.075;
        addFacetedCrystal(fire, [ca * R, cy, cz + sa * R], [ca * (R + l), cy + 0.008, cz + sa * (R + l)], 0.006, 3);
      }
      addSunburst(fire, [0, -0.06, 0.045], [1, 0, 0], [0, 0, 1], 0.02); // brow sunburst diadem
      // three short swept flame tresses curling up and back
      for (const [x0, k] of [[-0.035, 0.6], [0, 0.85], [0.035, 0.6]] as [number, number][]) {
        const curl = x0 === 0 ? 0.02 : Math.sign(x0) * 0.03;
        addTube(fire, [[x0, 0.02, 0.05], [x0 * 1.6, 0.075, 0.05 + 0.08 * k], [x0 * 2.2 + curl * 0.5, 0.15, 0.06 + 0.15 * k], [x0 * 2.2 + curl * 1.6, 0.23, 0.1 + 0.18 * k], [x0 * 1.6 + curl * 2.2, 0.28, 0.13 + 0.15 * k]],
          [0.022, 0.018, 0.012, 0.006, 0.0015], 4);
      }
    });
  });
}

/** Ember shawl: a broad sash wrapping diagonally around her (back-shoulder -> waist -> hip) and fluttering out as a
 *  free tail + two curling solar-ribbon streamers spiralling down around the gown. */
export function buildEmberShawl(fire: MeshAcc3D, H: number): void {
  fire.with({ scale: H }, () => {
    const shawl: P3[] = [], NW = 9;
    for (let k = 0; k < NW; k++) { // wrap: back-left shoulder blade, across the back, round the right side, over the front hip
      const s = k / (NW - 1), a = 2.45 - s * 5.1, z = 0.6 - 0.3 * s, rx = z > 0.44 ? 0.098 : 0.075 + 0.2 * (0.44 - z), ry = rx * 0.78;
      shawl.push([Math.cos(a) * rx, Math.sin(a) * ry + 0.004, z]);
    }
    const e = shawl[NW - 1];
    shawl.push([e[0] * 1.7, e[1] * 1.5 + 0.02, e[2] - 0.04], [e[0] * 2.4, e[1] * 1.6 + 0.06, e[2] - 0.065], [e[0] * 3.0, e[1] * 1.4 + 0.11, e[2] - 0.07]);
    const sw = shawl.map((_, i) => 0.03 * Math.sin(Math.PI * Math.min(1, (i + 1.5) / (shawl.length + 0.5))) + 0.006);
    addRibbon(fire, shawl, sw, 0.003, i => (i < NW ? [0, 0, 1] : [0.2, 0.3, 1]));
    for (const a0 of [0.4, 0.4 + Math.PI]) {
      const path: P3[] = [], w: number[] = [], N = 12;
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1), a = a0 + s * Math.PI * 1.6, r = 0.065 + 0.27 * s;
        path.push([Math.cos(a) * r, Math.sin(a) * r * 0.9 + 0.02, 0.44 - 0.42 * s + 0.03 * Math.sin(Math.PI * s)]); w.push(0.004 + 0.016 * Math.sin(Math.PI * Math.min(1, s * 1.15)));
      }
      addRibbon(fire, path, w, 0.003, () => [0, 0, 1]);
      const e = path[N - 1];
      addBead(fire, [e[0] * 1.08, e[1] * 1.08, e[2] + 0.03], 0.007, [0, 0, 1], 1.8);
      addBead(fire, [e[0] * 1.14, e[1] * 1.14, e[2] + 0.07], 0.0045, [0, 0, 1], 1.8);
    }
  });
}

/** Faceted heart-core: elongated gem wrapped by a fine star-pin halo. frost = 6-point snowflake, ember = 8-ray sunburst. */
export function buildHeartCore(acc: MeshAcc3D, r: number, frost: boolean): void {
  addBead(acc, [0, 0, 0], r, [0, 0, 1], 1.5, Math.PI / 4);
  if (frost) addStarPin(acc, [0, 0, 0], [1, 0, 0], [0, 0, 1], r * 2.1, r * 0.45, 6, r * 0.35);
  else addSunburst(acc, [0, 0, 0], [1, 0, 0], [0, 0, 1], r * 2.2);
}

/** Arm bones built hanging along -Z from the joint; oriented at runtime. Tapered limbs, slender hands, filigree bangles. */
export function buildUpperArm(acc: MeshAcc3D, H: number): void {
  addTube(acc, [[0, 0, 0.012 * H], [0, 0, -0.05 * H], [0, 0, -UPPER_LEN * H]], [0.019 * H, 0.016 * H, 0.0115 * H], 6);
}
export function buildForearm(acc: MeshAcc3D, H: number): void {
  addTube(acc, [[0, 0, 0.004 * H], [0, 0, -0.07 * H], [0, 0, -0.13 * H], [0, 0, -0.146 * H]], [0.0115 * H, 0.0098 * H, 0.0068 * H, 0.0062 * H], 5);
  // hand: slender leaf-shaped palm + a fine thumb (reads as an open, expressive hand)
  acc.with({ pos: [0, 0, -0.166 * H], scale: [1, 0.42, 1] }, () => addBead(acc, [0, 0, 0], 0.0125 * H, [0, 0, 1], 1.75, Math.PI / 4));
  addFacetedCrystal(acc, [0.006 * H, -0.003 * H, -0.152 * H], [0.014 * H, -0.009 * H, -0.172 * H], 0.0028 * H, 3);
  // hairline bangle
  addTorusRing(acc, 0.0095 * H, 0.0016 * H, 6, 3, { pos: [0, 0, -0.128 * H] });
}

/** Frost chain: fine beaded helix binding torso + crossed arms. */
export function buildFrostChain(acc: MeshAcc3D, H: number): void {
  const pts: P3[] = [], radii: number[] = [], N = 44, turns = 2.6;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), a = t * turns * Math.PI * 2 - Math.PI / 2;
    pts.push([Math.cos(a) * 0.17 * H, Math.sin(a) * 0.155 * H - 0.03 * H, (0.42 + 0.25 * t) * H]);
    radii.push((i % 2 ? 0.0035 : 0.0085) * H);
  }
  addTube(acc, pts, radii, 3);
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k - 1) * 0.9; addBead(acc, [Math.cos(a) * 0.182 * H, Math.sin(a) * 0.168 * H - 0.03 * H, (0.48 + k * 0.07) * H], 0.016 * H, [0, 0, 1], 1.9, 0.4); }
}

/** Fiery orbital shackle hovering above the Ember Goddess's straining hands: hairline orbit + star-pins + flame barbs. */
export function buildOrbitalShackle(acc: MeshAcc3D, H: number): void {
  addHairRing(acc, 0.24 * H, 0.0065 * H, 28);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4, ca = Math.cos(a), sa = Math.sin(a), c: P3 = [ca * 0.24 * H, sa * 0.24 * H, 0];
    addStarPin(acc, c, [ca, sa, 0], [0, 0, 1], 0.03 * H, 0.008 * H, 4, 0.008 * H);
    addFacetedCrystal(acc, c, [c[0] * 1.12, c[1] * 1.12, 0.07 * H], 0.008 * H, 3);
  }
}
