// Twin Elemental Orrery — sculpt + math helpers. Pure volumetric geometry (Sculpt3DHelpers), Lens Studio APIs only.
// Units: cm. +Z up out of the page, figures face -Y (the viewer). Quaternions are [w, x, y, z].
import { MeshAcc3D, revolveRings, addLoft, addTube, addFacetedCrystal, addTorusRing } from "../Sculpt3DHelpers";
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
export const SHOULDER: P3 = [0.1, 0, 0.632]; // x mirrored per side
export const UPPER_LEN = 0.15, FORE_LEN = 0.19;
export const HEART: P3 = [0, -0.066, 0.575];
const HEAD_Z = 0.792;

function headAndNeck(skin: MeshAcc3D): void {
  revolveRings(skin, [{ z: 0.652, rx: 0.029, ry: 0.026 }, { z: 0.728, rx: 0.023, ry: 0.022 }], 6);
  skin.with({ pos: [0, -0.004, HEAD_Z], scale: 0.9, rotX: -0.08 }, () => {
    revolveRings(skin, [
      { z: -0.085, rx: 0.014, ry: 0.014, cy: -0.016 }, { z: -0.058, rx: 0.036, ry: 0.038, cy: -0.004 }, { z: -0.015, rx: 0.051, ry: 0.058 },
      { z: 0.035, rx: 0.054, ry: 0.06 }, { z: 0.075, rx: 0.037, ry: 0.041 }, { z: 0.094, rx: 0.0, ry: 0.0 },
    ], 8, undefined, Math.PI / 8);
    // nose ridge + brow plane: crisp facets catching the key light
    skin.tri3([0, -0.064, 0.0], [-0.012, -0.052, -0.024], [0.012, -0.052, -0.024], [0, 0, 0]);
    skin.tri3([0, -0.07, -0.008], [0.012, -0.053, -0.022], [-0.012, -0.053, -0.022], [0, 0, 0]);
    skin.tri3([-0.042, -0.053, 0.03], [0.042, -0.053, 0.03], [0, -0.063, 0.016], [0, 0, 0.02]);
    // cheekbones
    skin.tri3([-0.045, -0.05, -0.006], [-0.02, -0.06, -0.02], [-0.03, -0.045, -0.045], [0, 0, 0]);
    skin.tri3([0.045, -0.05, -0.006], [0.02, -0.06, -0.02], [0.03, -0.045, -0.045], [0, 0, 0]);
  });
}
function bodice(skin: MeshAcc3D): void {
  revolveRings(skin, [
    { z: 0.44, rx: 0.058, ry: 0.046 }, { z: 0.515, rx: 0.064, ry: 0.049 }, { z: 0.578, rx: 0.08, ry: 0.06, cy: -0.007 },
    { z: 0.622, rx: 0.102, ry: 0.052 }, { z: 0.658, rx: 0.046, ry: 0.036 },
  ], 10, undefined, Math.PI / 10);
}

/** Frost Goddess body (no arms). skin = ice-alabaster (marble), ice = crystal gown, tiara, collar, sleek hair. */
export function buildFrostBody(skin: MeshAcc3D, ice: MeshAcc3D, H: number): void {
  skin.with({ scale: H }, () => { bodice(skin); headAndNeck(skin); });
  ice.with({ scale: H }, () => {
    // geometric ice-crystal gown: 5-point star section that twists as it rises (spiral crystal pleats)
    const amp = [0.2, 0.15, 0.09, 0.04, 0.0];
    revolveRings(ice, [
      { z: 0.0, rx: 0.2, ry: 0.18 }, { z: 0.14, rx: 0.16, ry: 0.145 }, { z: 0.27, rx: 0.112, ry: 0.098 },
      { z: 0.37, rx: 0.077, ry: 0.063 }, { z: 0.442, rx: 0.06, ry: 0.048 },
    ], 10, (a, i) => 1 + amp[i] * Math.cos(5 * a + i * 0.55), -Math.PI / 2);
    // hem shards (5 star points) splaying down/out + 5 rising facets on the skirt
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + k * 2 * Math.PI / 5, ca = Math.cos(a), sa = Math.sin(a);
      addFacetedCrystal(ice, [ca * 0.2, sa * 0.18, 0.05], [ca * 0.33, sa * 0.3, -0.05], 0.03, 3);
      const b = a + Math.PI / 5, cb = Math.cos(b), sb = Math.sin(b);
      addFacetedCrystal(ice, [cb * 0.13, sb * 0.12, 0.1], [cb * 0.2, sb * 0.18, 0.27], 0.022, 3);
    }
    // standing crystal collar fanning behind the neck
    for (let k = -2; k <= 2; k++) addFacetedCrystal(ice, [k * 0.03, 0.03, 0.63], [k * 0.07, 0.07, 0.75 - Math.abs(k) * 0.02], 0.017, 3);
    ice.with({ pos: [0, -0.004, HEAD_Z], scale: 0.9, rotX: -0.08 }, () => {
      // sleek ice-sheet hair: skull cap + long back sheet down to the shoulder blades
      revolveRings(ice, [{ z: 0.0, rx: 0.062, ry: 0.066, cy: 0.006 }, { z: 0.06, rx: 0.056, ry: 0.058, cy: 0.006 }, { z: 0.1, rx: 0.0, cy: 0.006 }], 8, undefined, Math.PI / 8);
      const rows: P3[][] = [];
      for (let i = 0; i < 4; i++) {
        const t = i / 3, z = 0.02 - t * 0.36, w = 0.064 + 0.04 * t, row: P3[] = [];
        for (let j = 0; j < 5; j++) { const a = Math.PI * (0.12 + 0.76 * j / 4); row.push([Math.cos(a) * w * 1.15, 0.045 + Math.sin(a) * (0.05 + 0.03 * t) + t * 0.05, z]); }
        rows.push(row);
      }
      addLoft(ice, rows, false);
      // crystalline tiara: 5 spires, tallest at the brow
      for (let k = -2; k <= 2; k++) {
        const a = -Math.PI / 2 + k * 0.5, ca = Math.cos(a), sa = Math.sin(a), h = 0.11 - Math.abs(k) * 0.025;
        addFacetedCrystal(ice, [ca * 0.05, sa * 0.054, 0.05], [ca * 0.07, sa * 0.075, 0.05 + h], 0.014, 3);
      }
    });
  });
}

/** Ember Goddess body (no arms). skin = gold-amber (brass), fire = plasma molten gown, flame crown hair. */
export function buildEmberBody(skin: MeshAcc3D, fire: MeshAcc3D, H: number): void {
  skin.with({ scale: H }, () => {
    bodice(skin); headAndNeck(skin);
    skin.with({ pos: [0, -0.004, HEAD_Z], scale: 0.9, rotX: -0.08 }, () =>
      revolveRings(skin, [{ z: 0.0, rx: 0.062, ry: 0.066, cy: 0.008 }, { z: 0.062, rx: 0.054, ry: 0.058, cy: 0.008 }, { z: 0.098, rx: 0.0, cy: 0.008 }], 8, undefined, Math.PI / 8));
  });
  fire.with({ scale: H }, () => {
    // flared molten-pleat dress with a swirling 8-fold pleat and a slight back train
    const amp = [0.2, 0.15, 0.08, 0.03, 0.0];
    revolveRings(fire, [
      { z: 0.0, rx: 0.27, ry: 0.23, cy: 0.035 }, { z: 0.1, rx: 0.2, ry: 0.17, cy: 0.02 }, { z: 0.24, rx: 0.128, ry: 0.108 },
      { z: 0.36, rx: 0.08, ry: 0.065 }, { z: 0.442, rx: 0.06, ry: 0.048 },
    ], 16, (a, i) => 1 + amp[i] * Math.cos(8 * a + i * 0.4), 0);
    // flame tongues licking up from the pleat crests
    for (let k = 0; k < 8; k++) {
      const a = k * 2 * Math.PI / 8 + 0.05, ca = Math.cos(a), sa = Math.sin(a);
      addFacetedCrystal(fire, [ca * 0.3, sa * 0.26 + 0.035, 0.02], [ca * 0.36, sa * 0.31 + 0.035, 0.14 + (k % 2) * 0.06], 0.028, 3);
    }
    // swept flame-crown hair: tapered curling flame tubes rising up and back
    fire.with({ pos: [0, -0.004, HEAD_Z], scale: 0.9, rotX: -0.08 }, () => {
      const spec: [number, number][] = [[-0.048, 0.7], [-0.024, 0.95], [0, 1.1], [0.024, 0.9], [0.048, 0.65]];
      for (const [x0, k] of spec) {
        const curl = (x0 === 0 ? 0.03 : Math.sign(x0) * 0.035);
        addTube(fire, [[x0, 0.015, 0.05], [x0 * 1.8, 0.07, 0.05 + 0.09 * k], [x0 * 2.7 + curl * 0.4, 0.15, 0.06 + 0.17 * k], [x0 * 3.0 + curl, 0.24, 0.09 + 0.22 * k], [x0 * 2.4 + curl * 1.8, 0.32, 0.12 + 0.25 * k]],
          [0.032, 0.028, 0.02, 0.011, 0.002], 4);
      }
      // brow diadem flames
      for (let k = -1; k <= 1; k++) addFacetedCrystal(fire, [k * 0.03, -0.05, 0.05], [k * 0.05, -0.055, 0.12 - Math.abs(k) * 0.02], 0.013, 3);
    });
  });
}

/** Arm bones built hanging along -Z from the joint; oriented at runtime. */
export function buildUpperArm(acc: MeshAcc3D, H: number): void {
  addTube(acc, [[0, 0, 0.012 * H], [0, 0, -0.06 * H], [0, 0, -UPPER_LEN * H]], [0.026 * H, 0.022 * H, 0.018 * H], 5);
}
export function buildForearm(acc: MeshAcc3D, H: number): void {
  addTube(acc, [[0, 0, 0.004 * H], [0, 0, -0.075 * H], [0, 0, -0.14 * H]], [0.018 * H, 0.015 * H, 0.011 * H], 5);
  // hand: a flattened faceted blade with a slight palm swell (reads as an open hand, not a spear tip)
  acc.with({ pos: [0, 0, -0.165 * H], scale: [1, 0.55, 1] }, () => addGem(acc, [0, 0, 0], 0.017 * H, 1.6, Math.PI / 4));
}

/** Frost chain: beaded helix binding torso + crossed arms. */
export function buildFrostChain(acc: MeshAcc3D, H: number): void {
  const pts: P3[] = [], radii: number[] = [], N = 64, turns = 2.6;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), a = t * turns * Math.PI * 2 - Math.PI / 2;
    pts.push([Math.cos(a) * 0.19 * H, Math.sin(a) * 0.175 * H - 0.03 * H, (0.42 + 0.25 * t) * H]);
    radii.push((i % 2 ? 0.005 : 0.012) * H);
  }
  addTube(acc, pts, radii, 3);
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k - 1) * 0.9; addGem(acc, [Math.cos(a) * 0.205 * H, Math.sin(a) * 0.19 * H - 0.03 * H, (0.48 + k * 0.07) * H], 0.022 * H, 1.8, 0.4); }
}

/** Fiery orbital shackle hovering above the Ember Goddess's straining hands. */
export function buildOrbitalShackle(acc: MeshAcc3D, H: number): void {
  addTorusRing(acc, 0.24 * H, 0.012 * H, 22, 3);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4, c: P3 = [Math.cos(a) * 0.24 * H, Math.sin(a) * 0.24 * H, 0];
    addFacetedCrystal(acc, c, [c[0] * 1.05, c[1] * 1.05, -0.09 * H], 0.016 * H, 3);
    addFacetedCrystal(acc, c, [c[0] * 1.15, c[1] * 1.15, 0.06 * H], 0.014 * H, 3);
  }
}
