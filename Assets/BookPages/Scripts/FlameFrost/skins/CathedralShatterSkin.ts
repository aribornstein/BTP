// Variant E — "Shattered Glacier & Volcanic Cathedral" (pure 3D, no atlas, no billboards).
// Trapped: a Gothic glacier vault (left) and a basalt + spiral-flame spire cage (right) hold two sculpted women,
// split by an obsidian/glacier tectonic fault wall on the spine. Freed (s.freed latches): the wall shatters upward
// into a suspended arc of tumbling shards, the cocoons bloom open like quartz petals, the ribs + buttresses bend
// inward and fuse into one cyan-crystal / liquid-gold cathedral bridge, and both women rise onto floating plinths
// beneath an aurora keystone spire. Pure function of FF3DState + dt; geometry built once, animated by transforms.
// Render: node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/CathedralShatterSkin.ts --side
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import {
  MeshAcc3D, addSculptedWoman3D, addTorusRing, addFacetedCrystal, addHexColumn, addBookBase3D, addLathe, addTube, addLoft,
  spawn3D, shadeLUT, setPos, clamp01, lerp,
} from "./Sculpt3DHelpers";
import type { P3, Style, Light3D, WomanOpts } from "./Sculpt3DHelpers";
import type { Spawned } from "./SkinHelpers";

// ------------------------------------------------------------------ layout constants (cm, local space)
const LX = -6.2, RX = 6.2, CY = 0.7;           // cathedral centres
const PLINTH = 1.2;                            // trapped plinth top height
const H_TRAP = 8.4, H_FREE = 7.6;              // figure heights
const FREE_ICE: P3 = [-2.5, -0.4, 1.8], FREE_FIRE: P3 = [2.5, -0.4, 1.8]; // freed feet positions (on floating plinths)
const BR = 9.4, BR_APEX = 11.0;                // bridge half-span and apex height
const DUR = 3.4;                               // seconds for the liberation
const KEY: Light3D = { dir: [-0.5, -0.6, 0.65], ambient: 0.2, rim: 0.55 };

// ------------------------------------------------------------------ small math
let seed = 7;
const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const seg = (p: number, a: number, b: number): number => { const x = clamp01((p - a) / (b - a)); return x * x * (3 - 2 * x); };
const lerp3 = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const nrm = (v: P3): P3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const addv = (a: P3, b: P3, k: number = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Pointed Gothic arch in the local XZ plane, legs at x = +-R. Returns the centre-line from -R to +R. */
function pointedArch(R: number, h0: number, dFrac: number, n: number): P3[] {
  const d = R * dFrac, r = R + d, tMax = Math.acos(d / r), half: P3[] = [[-R, 0, 0], [-R, 0, h0 * 0.5]];
  for (let i = 0; i <= n; i++) { const th = tMax * i / n; half.push([d - r * Math.cos(th), 0, h0 + r * Math.sin(th)]); }
  const right = half.slice(0, half.length - 1).reverse().map(p => [-p[0], p[1], p[2]] as P3);
  return half.concat(right);
}
/** Small faceted gem / ember (double pyramid). 2 * sides tris. */
function addGem(acc: MeshAcc3D, c: P3, r: number, h: number, sides: number = 4): void {
  addLathe(acc, [[0, -h], [r, 0], [0, h]], sides, { pos: c, rotZ: rnd() * 3, rotX: (rnd() - 0.5) * 0.8 });
}

// ------------------------------------------------------------------ scene object helpers
type Obj = { o: SceneObject; parts: Spawned[] };
function group(parent: SceneObject, name: string): SceneObject {
  const g = global.scene.createSceneObject(name); g.setParent(parent); g.layer = parent.layer; return g;
}
function rotQ(o: SceneObject, axis: P3, angle: number, pre?: quat): void {
  let q = quat.angleAxis(angle, new vec3(axis[0], axis[1], axis[2]));
  if (pre) q = pre.multiply(q);
  o.getTransform().setLocalRotation(q);
}
function scl(o: SceneObject, x: number, y?: number, z?: number): void {
  o.getTransform().setLocalScale(new vec3(x, y === undefined ? x : y, z === undefined ? x : z));
}
function tint(parts: Spawned[], k: number, base: number = 1): void {
  const v = Math.max(0, k) * base;
  for (const p of parts) {
    const pass = p.material.mainPass;
    pass.baseColor = new vec4(v, v, v, 1);
    pass.depthWrite = k > 0.97;
    p.object.enabled = k > 0.01;
  }
}

// ------------------------------------------------------------------ the women
function iceMaiden(acc: MeshAcc3D, freed: boolean): void {
  const H = freed ? H_FREE : H_TRAP;
  const o: WomanOpts = freed
    ? { pose: "triumphant", height: H, yaw: 0.42, hair: "updo", flare: 1.15, pleats: 8, lean: -6, headTilt: 10, light: KEY,
        arms: { left: { elevation: 136, azimuth: 10, elbow: 14 }, right: { elevation: 98, azimuth: 22, elbow: 8 } } }
    : { pose: "bound", height: H, yaw: 0.22, hair: "updo", flare: 0.85, pleats: 8, lean: -12, headTilt: -10, light: KEY,
        arms: { left: { elevation: 118, azimuth: 12, elbow: 30 }, right: { elevation: 118, azimuth: 12, elbow: 30 } } };
  addSculptedWoman3D(acc, o);
  // sculpted crystal-braid cape: three strands twisted around a sweeping path from the crown to the floor
  const yaw = o.yaw || 0, cz = Math.cos(yaw), sz = Math.sin(yaw);
  const path: P3[] = [];
  for (let i = 0; i < 11; i++) {
    const t = i / 10, sweep = freed ? -1.3 * t * t : 0.25 * t; // freed: braid streams outward (away from centre)
    const local: P3 = [sweep + Math.sin(t * 5) * 0.12, 0.45 + 1.25 * t + (freed ? 0.6 * t : 0), H * 0.86 - t * H * (freed ? 0.62 : 0.84)];
    path.push([local[0] * cz - local[1] * sz, local[0] * sz + local[1] * cz, local[2]]);
  }
  for (let k = 0; k < 3; k++) {
    const strand = path.map((p, i) => {
      const a = i * 1.35 + k * 2.094, r = 0.17 * (1 - i / 14);
      return [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r * 0.6, p[2] + Math.sin(a) * 0.08] as P3;
    });
    addTube(acc, strand, path.map((_, i) => 0.13 * (1 - i / 12) + 0.03), 4, false, KEY);
  }
}
function flameMaiden(body: MeshAcc3D, mantle: MeshAcc3D, freed: boolean): void {
  const H = freed ? H_FREE : H_TRAP;
  const o: WomanOpts = freed
    ? { pose: "triumphant", height: H, yaw: -0.42, hair: "crown", flare: 1.2, pleats: 7, lean: -6, headTilt: -10, light: KEY,
        arms: { left: { elevation: 98, azimuth: 22, elbow: 8 }, right: { elevation: 136, azimuth: 10, elbow: 14 } } }
    : { pose: "reaching", height: H, yaw: -0.22, hair: "crown", flare: 0.95, pleats: 7, lean: -10, headTilt: 8, light: KEY,
        arms: { left: { elevation: 150, azimuth: 18, elbow: 24 }, right: { elevation: 142, azimuth: 24, elbow: 30 } } };
  addSculptedWoman3D(body, o);
  // flame-mantle shoulders: S-curved tapering tongues rising off each shoulder (true tubes, 5-sided)
  const yaw = o.yaw || 0, cz = Math.cos(yaw), sz = Math.sin(yaw), shZ = H * 0.66, grow = freed ? 1.05 : 0.8;
  const R = (p: P3): P3 => [p[0] * cz - p[1] * sz, p[0] * sz + p[1] * cz, p[2]];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const pts: P3[] = [];
    for (let i = 0; i < 7; i++) {
      const t = i / 6, out = (0.75 + 0.3 * k) * grow;
      pts.push(R([s * (0.62 + t * 1.3 * out + Math.sin(t * 4 + k) * 0.18), 0.25 + k * 0.28 + t * 0.4, shZ - 0.3 + t * (1.0 + k * 0.4) * grow]));
    }
    addTube(mantle, pts, [0.3, 0.32, 0.26, 0.2, 0.13, 0.07, 0.015], 5, false, KEY);
  }
}

// ------------------------------------------------------------------ skin
function build(ctx: FF3DContext): FF3DModule[] {
  seed = 7;
  const root = group(ctx.parent, "cathedral shatter");
  const sp = (parent: SceneObject, name: string, acc: MeshAcc3D, style: Style, order: number, tintK: number = 1, depthWrite: boolean = true): Spawned =>
    spawn3D(ctx, parent, name, acc, style, { order, tint: tintK, depthWrite });

  // ---------- book wire (subtle grounding)
  const book = new MeshAcc3D(); addBookBase3D(book, ctx.layout);
  sp(root, "book wire", book, "plasma", 1, 0.22);

  // ---------- ICE: stalagmite plinth (static)
  const icePl = new MeshAcc3D(); icePl.temp = 0.05;
  addLathe(icePl, [[2.0, 0.05], [1.75, 0.55], [1.35, PLINTH - 0.15], [1.25, PLINTH], [0, PLINTH]], 7, { pos: [LX, CY, 0] }, KEY);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.3, r = 1.9 + rnd() * 0.4, b: P3 = [LX + Math.cos(a) * r, CY + Math.sin(a) * r, 0.05];
    addFacetedCrystal(icePl, b, [b[0] + Math.cos(a) * 0.7, b[1] + Math.sin(a) * 0.7, 0.9 + rnd() * 1.4], 0.32 + rnd() * 0.18, 5, KEY);
  }
  sp(root, "ice plinth", icePl, "crystal", 4);

  // ---------- FIRE: basalt pedestal + stepped column ring (static)
  const basalt = new MeshAcc3D(); basalt.temp = 0.9;
  addHexColumn(basalt, [RX, CY, 0.05], PLINTH - 0.15, 0.62, 0, KEY);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; addHexColumn(basalt, [RX + Math.cos(a) * 1.08, CY + Math.sin(a) * 1.08, 0.05], PLINTH - 0.35 - (i % 2) * 0.25, 0.6, 0, KEY); }
  const ring = 11;
  for (let i = 0; i < ring; i++) {
    const a = i / ring * Math.PI * 2 + 0.2, front = Math.max(0, -Math.sin(a)); // 1 at the viewer side
    const h = lerp(6.2, 1.0, front) + rnd() * 0.9;
    addHexColumn(basalt, [RX + Math.cos(a) * 3.3, CY + Math.sin(a) * 3.3, 0.05], h, 0.55, [(-Math.sin(a)) * -0.08, Math.cos(a) * 0.08], KEY);
  }
  sp(root, "basalt", basalt, "obsidian", 4, 1);
  const basaltGlow = new MeshAcc3D(); basaltGlow.temp = 1; // ember-lit crowns: a molten gem on each ring column
  for (let i = 0; i < ring; i++) {
    const a = i / ring * Math.PI * 2 + 0.2, front = Math.max(0, -Math.sin(a)), h = lerp(6.2, 1.0, front);
    addGem(basaltGlow, [RX + Math.cos(a) * 3.3, CY + Math.sin(a) * 3.3, h + 0.9], 0.22, 0.35, 4);
  }
  sp(root, "basalt embers", basaltGlow, "plasma", 5, 0.9);

  // ---------- ICE vault ribs (pivot at the vault foot; bends inward + fades on freedom)
  const iceVault = group(root, "ice vault"); setPos(iceVault, LX, CY, 0);
  const ribs = new MeshAcc3D(); ribs.tempAt = p => clamp01(0.02 + p[2] * 0.012);
  const ribAngles = [-0.62, 0.62, 1.5708];
  for (const ang of ribAngles) ribs.with({ rotZ: ang }, () => {
    const full = pointedArch(3.7, 6.0, 0.36, 7), arch = ang > 1.5 ? full.slice(0, 10) : full; // back rib: half arch (keeps the front open)
    addTube(ribs, arch, arch.map(p => 0.16 + 0.2 * (1 - p[2] / 11.5)), 5, false, KEY);
    // glacier fins along the outer face of the rib
    for (let i = 2; i < arch.length - 2; i += 2) {
      const p = arch[i], out = nrm([p[0], 0, p[2] - 5.4]), up = nrm(addv(out, [0, 0, 0.6]));
      addFacetedCrystal(ribs, p, addv(p, up, 0.7 + 0.4 * ((i / 2) % 2)), 0.2, 4, KEY);
    }
  }, KEY);
  addFacetedCrystal(ribs, [0, 0, 10.6], [0, 0, 13.0], 0.42, 6, KEY);   // vault apex spire
  addFacetedCrystal(ribs, [0, 0, 11.2], [0, 0, 10.0], 0.3, 6, KEY);    // pendant boss
  const iceVaultS = sp(iceVault, "ice ribs", ribs, "crystal", 6);

  // ---------- FIRE spiral flame buttresses (pivot at cage foot)
  const fireCage = group(root, "fire cage"); setPos(fireCage, RX, CY, 0);
  const butt = new MeshAcc3D(); butt.temp = 0.92;
  const tongues = new MeshAcc3D(); tongues.temp = 1;
  const phis = [-0.35, 1.22, 2.79];
  for (const f0 of phis) {
    const pts: P3[] = [], rad: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t = i / 14, phi = f0 + 1.5 * t, r = (3.3 * Math.pow(1 - t, 0.6) + 0.12) * (1 + 0.3 * Math.sin(Math.PI * t));
      pts.push([Math.cos(phi) * r, Math.sin(phi) * r, 5.0 + t * 7.0]); rad.push(0.36 * (1 - t) + 0.05);
    }
    addTube(butt, pts, rad, 5, false, KEY);
    for (const k of [3, 6, 9]) {
      const p = pts[k], o = nrm([p[0], p[1], 0]);
      addFacetedCrystal(tongues, p, addv(addv(p, o, 0.8), [0, 0, 1], 1.1), 0.22, 4, KEY);
    }
  }
  addFacetedCrystal(tongues, [0, 0, 11.6], [0, 0, 13.4], 0.38, 6, KEY);
  const fireCageS = [sp(fireCage, "flame buttress", butt, "brass", 6), sp(fireCage, "flame tongues", tongues, "plasma", 7, 0.9)];

  // ---------- floating motes: frost crystals (left) & magma embers (right), orbit slowly
  const motesL = group(root, "frost motes"); setPos(motesL, LX, CY, 0);
  const ml = new MeshAcc3D(); ml.temp = 0.0;
  for (let i = 0; i < 12; i++) { const a = rnd() * 6.28, r = 2.4 + rnd() * 2.4; addGem(ml, [Math.cos(a) * r, Math.sin(a) * r, 2 + rnd() * 9], 0.12, 0.3, 4); }
  sp(motesL, "frost motes", ml, "crystal", 8);
  const motesR = group(root, "magma embers"); setPos(motesR, RX, CY, 0);
  const mr = new MeshAcc3D(); mr.temp = 1;
  for (let i = 0; i < 16; i++) { const a = rnd() * 6.28, r = 1.8 + rnd() * 2.8; addGem(mr, [Math.cos(a) * r, Math.sin(a) * r, 3 + rnd() * 9], 0.15, 0.18, 4); }
  sp(motesR, "magma embers", mr, "plasma", 8);

  // ---------- women: trapped + freed versions per side, crossfaded and moved along the same path
  const mkWoman = (name: string, freed: boolean, ice: boolean): Obj => {
    const g = group(root, name), parts: Spawned[] = [];
    if (ice) { const a = new MeshAcc3D(); a.temp = 0.04; iceMaiden(a, freed); parts.push(sp(g, name + " body", a, "crystal", 12)); }
    else {
      const a = new MeshAcc3D(); a.temp = 0.85; const m = new MeshAcc3D(); m.tempAt = p => clamp01(0.7 + (p[2] - H_TRAP * 0.6) * 0.12);
      flameMaiden(a, m, freed); parts.push(sp(g, name + " body", a, "brass", 12)); parts.push(sp(g, name + " mantle", m, "plasma", 13));
    }
    return { o: g, parts };
  };
  const iceT = mkWoman("ice maiden bound", false, true), iceF = mkWoman("ice maiden free", true, true);
  const fireT = mkWoman("flame maiden bound", false, false), fireF = mkWoman("flame maiden free", true, false);

  // ---------- cocoon petals (hinged at the base, bloom outward)
  type Petal = { o: SceneObject; phi: number; c: P3 };
  const petals: Petal[] = [], petalParts: Spawned[] = [];
  const mkCocoon = (cx: number, ice: boolean): void => {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const phi = i / n * Math.PI * 2 + (ice ? 0.2 : 0.65), h = 3.0 + rnd() * 0.8, w = 0.62, th = 0.2;
      const a = new MeshAcc3D(); a.temp = ice ? 0.06 : 0.95;
      const rings: P3[][] = [];
      const prof = [[0, 1, 0], [0.4, 1.15, -0.25], [0.78, 0.8, -0.6], [1, 0.05, -0.95]];
      for (const [t, wk, lean] of prof) {
        const z = t * h, x = lean;
        rings.push([[x + th, 0, z], [x, w * wk, z], [x - th * 0.6, 0, z], [x, -w * wk, z]]);
      }
      addLoft(a, rings, true, KEY);
      const g = group(root, "petal"), c: P3 = [cx + Math.cos(phi) * 1.75, CY + Math.sin(phi) * 1.75, PLINTH - 0.1];
      setPos(g, c[0], c[1], c[2]);
      const s = sp(g, "petal mesh", a, ice ? "crystal" : "plasma", 14, ice ? 0.4 : 0.5, false);
      petals.push({ o: g, phi, c }); petalParts.push(s);
    }
  };
  mkCocoon(LX, true); mkCocoon(RX, false);

  // ---------- tectonic fault wall shards (obsidian <-> glacier), each its own object
  type Shard = { o: SceneObject; from: P3; to: P3; axis: P3; spin: number; ember: boolean; s: Spawned };
  const shards: Shard[] = [];
  const cols = 7, tiers = 2;
  for (let j = 0; j < cols; j++) for (let k = 0; k < tiers; k++) {
    const idx = j * tiers + k, ember = idx % 2 === 0, a = new MeshAcc3D(); a.temp = ember ? 1 : 0.08;
    const fade = 0.55 + 0.45 * j / (cols - 1); // the wall steps down toward the viewer to keep sightlines open
    const w = 0.5 + rnd() * 0.2, d = 0.32 + rnd() * 0.14, h = (k === 0 ? 2.8 + rnd() * 0.8 : 1.8 + rnd() * 1.6) * fade;
    const ringAt = (z: number, sc: number, dx: number, dy: number): P3[] => [[-d * sc + dx, -w * sc + dy, z], [d * 0.6 * sc + dx, -w * 0.9 * sc + dy, z], [d * sc + dx, w * 0.3 * sc + dy, z], [-d * 0.4 * sc + dx, w * sc + dy, z], [-d * 1.1 * sc + dx, w * 0.2 * sc + dy, z]];
    const tipX = (rnd() - 0.5) * 0.5, tipY = (rnd() - 0.5) * 0.9;
    addLoft(a, [ringAt(-h / 2, 1, 0, 0), ringAt(h * 0.15, 0.92, tipX * 0.4, tipY * 0.3), ringAt(h / 2, 0.18, tipX, tipY)], true, KEY);
    const y = -5.4 + j * 1.75 + (k ? 0.5 : 0), from: P3 = [(rnd() - 0.5) * 0.3, y, k === 0 ? 0.05 + h / 2 : 2.6 * fade + h / 2 + (j % 2) * 0.4];
    const u = (idx + 0.5) / (cols * tiers), ang = lerp(0.12, Math.PI - 0.12, u), RA = 9.6;
    const to: P3 = [-Math.cos(ang) * RA, 5.3 + Math.sin(idx * 2.1) * 0.6, 1.2 + Math.sin(ang) * RA * 0.98];
    const o = group(root, "shard"); setPos(o, from[0], from[1], from[2]);
    const s = sp(o, "shard mesh", a, ember ? "obsidian" : "crystal", 9, 1);
    shards.push({ o, from, to, axis: nrm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), spin: 0.5 + rnd() * 0.9, ember, s });
  }
  const glowLUT = (shards[0].s.material.mainPass.baseTex as Texture);
  const plasmaLUT = shadeLUT("plasma");

  // ---------- FREED: fused cathedral bridge (left half crystal, right half liquid gold), halves swing in
  const bridgeHalf = (sgn: number): Obj => {
    const pv = group(root, sgn < 0 ? "bridge ice" : "bridge gold"); setPos(pv, sgn * BR, CY, 0);
    const a = new MeshAcc3D(); a.tempAt = p => clamp01(sgn < 0 ? 0.03 + 0.02 * p[2] : 0.8);
    const fins = new MeshAcc3D(); fins.temp = sgn < 0 ? 0.02 : 1;
    const d = BR * 0.36, r = BR + d, tMax = Math.acos(d / r), h0 = BR_APEX - r * Math.sin(tMax);
    const arch = (y: number): P3[] => {
      const pts: P3[] = [[0, y, 0.05], [0, y, Math.max(0.8, h0)]];
      for (let i = 1; i <= 9; i++) { const th = tMax * i / 9, xc = d - r * Math.cos(th); /* -R..0 */ pts.push([-sgn * (xc + BR), y, h0 + r * Math.sin(th)]); }
      return pts;
    };
    const ys = [0.3, 1.9, 3.5], rails = ys.map(y => arch(y));
    rails.forEach((pts, ri) => addTube(a, pts, pts.map((_, i) => (ri === 1 ? 0.3 : 0.24) * (1 - i / 16) + 0.06), 6, false, KEY));
    // groin cross-ribs between the front and back rails (vault web)
    for (let i = 3; i < 10; i += 2) {
      addTube(a, [rails[0][i], rails[1][i + 1], rails[2][i]], 0.08, 4, false, KEY);
    }
    // pinnacles on the back/front rails + leg clusters
    for (let i = 3; i < 11; i += 3) for (const rr of [0, 2]) { const p = rails[rr][i]; addFacetedCrystal(fins, p, addv(p, nrm([-sgn * 0.0 + sgn * 0.5, 0, 1]), 1.0), 0.17, 4, KEY); }
    for (let k = 0; k < 5; k++) { const a2 = k / 5 * 6.28, b: P3 = [Math.cos(a2) * 0.9, CY * 0 + 0.4 + Math.sin(a2) * 1.6, 0.05]; addFacetedCrystal(fins, b, addv(b, [sgn * 0.35, 0, 1], 1.4 + rnd() * 1.2), 0.3, 5, KEY); }
    const parts = [sp(pv, "bridge", a, sgn < 0 ? "crystal" : "brass", 10), sp(pv, "bridge fins", fins, sgn < 0 ? "crystal" : "plasma", 11)];
    return { o: pv, parts };
  };
  const bridgeL = bridgeHalf(-1), bridgeR = bridgeHalf(1);

  // ---------- FREED: floating plinths (crystal lotus / solar disc)
  const lotus = new MeshAcc3D(); lotus.temp = 0.05;
  addLathe(lotus, [[0, -0.9], [0.6, -0.55], [1.5, 0.0], [1.7, 0.2], [0, 0.22]], 8, undefined, KEY);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28 + 0.2; addFacetedCrystal(lotus, [Math.cos(a) * 1.4, Math.sin(a) * 1.4, 0.1], [Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0.95], 0.22, 4, KEY); }
  const lotusO = group(root, "lotus plinth"), lotusS = sp(lotusO, "lotus", lotus, "crystal", 10, 0.8);
  const solar = new MeshAcc3D(); solar.temp = 0.9;
  addLathe(solar, [[0, -0.6], [1.3, -0.2], [1.55, 0.05], [1.45, 0.22], [0, 0.24]], 10, undefined, KEY);
  const rays = new MeshAcc3D(); rays.temp = 1;
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; addFacetedCrystal(rays, [Math.cos(a) * 1.45, Math.sin(a) * 1.45, 0], [Math.cos(a) * (2.4 + (i % 2) * 0.5), Math.sin(a) * (2.4 + (i % 2) * 0.5), 0.15], 0.17, 4, KEY); }
  const solarO = group(root, "solar plinth"), solarS = [sp(solarO, "solar", solar, "brass", 10), sp(solarO, "solar rays", rays, "plasma", 11, 0.9)];

  // ---------- FREED: aurora keystone spire + halo rings
  const keyO = group(root, "aurora keystone"); setPos(keyO, 0, 1.9, BR_APEX + 0.35);
  const ks = new MeshAcc3D(); ks.tempAt = p => clamp01((p[2] + 0.9) / 2.8); // aurora: frost-blue base -> flame-gold tip
  addLathe(ks, [[0, -0.9], [0.6, 0.15], [0.38, 1.0], [0, 1.9]], 8, undefined, KEY);
  const keyS = sp(keyO, "keystone", ks, "plasma", 15);
  const haloO = group(keyO, "halo");
  const halo = new MeshAcc3D(); halo.tempAt = p => clamp01(0.5 + p[0] * 0.25);
  addTorusRing(halo, 1.2, 0.07, 22, 4, { rotX: 1.25 }, KEY);
  addTorusRing(halo, 0.95, 0.06, 18, 4, { rotY: 1.2 }, KEY);
  const haloS = sp(haloO, "halo", halo, "plasma", 15, 0.9);

  // ------------------------------------------------------------------ animation
  let prog = 0, seen = false, clock = 0;
  const ICE_T: P3 = [LX, CY, PLINTH], FIRE_T: P3 = [RX, CY, PLINTH];

  const apply = (s: FF3DState): void => {
    const p = prog, t = clock;
    const shatter = seg(p, 0.0, 0.5), bloom = seg(p, 0.05, 0.45), rise = seg(p, 0.25, 0.85), vault = seg(p, 0.18, 0.78);
    const plin = seg(p, 0.15, 0.6), keyK = seg(p, 0.62, 1.0), cross = seg(p, 0.3, 0.62);
    // shards: wall -> suspended arc (with upward overshoot) + tumbling
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i], pos = lerp3(sh.from, sh.to, shatter);
      pos[2] += Math.sin(Math.PI * shatter) * 2.2 + (shatter > 0 ? Math.sin(t * 0.9 + i) * 0.15 * shatter : 0);
      setPos(sh.o, pos[0], pos[1], pos[2]);
      rotQ(sh.o, sh.axis, shatter * (2.4 * sh.spin + t * 0.35 * sh.spin));
      scl(sh.o, lerp(1, 0.85, shatter));
      if (sh.ember) sh.s.material.mainPass.baseTex = shatter > 0.12 ? plasmaLUT : glowLUT;
    }
    // cocoon petals: hinge outward (slight strain with s.crack while trapped)
    const strain = s.freed ? 0 : clamp01(s.crack) * 0.12;
    for (const pt of petals) {
      const open = strain + bloom * 1.35;
      rotQ(pt.o, [0, 1, 0], -open, quat.angleAxis(pt.phi, new vec3(0, 0, 1)));
    }
    // vault ribs bend inward toward the spine and dissolve; bridge halves swing in from outside and fuse
    rotQ(iceVault, [0, 1, 0], vault * 0.55); tint([iceVaultS], 1 - vault);
    rotQ(fireCage, [0, 1, 0], -vault * 0.55); tint(fireCageS, 1 - vault);
    rotQ(bridgeL.o, [0, 1, 0], -(1 - vault) * 0.9); tint(bridgeL.parts, vault);
    rotQ(bridgeR.o, [0, 1, 0], (1 - vault) * 0.9); tint(bridgeR.parts, vault);
    // floating plinths
    const bob = Math.sin(t * 1.3) * 0.12 * rise;
    setPos(lotusO, FREE_ICE[0], FREE_ICE[1], FREE_ICE[2] - 0.25 + bob); scl(lotusO, Math.max(0.01, plin)); tint([lotusS], plin, 0.8);
    setPos(solarO, FREE_FIRE[0], FREE_FIRE[1], FREE_FIRE[2] - 0.25 + bob); scl(solarO, Math.max(0.01, plin)); rotQ(solarO, [0, 0, 1], t * 0.3); tint(solarS, plin);
    // women: move along an arc from the cathedral plinth to the floating plinth; bound -> free crossfade
    const lift = Math.sin(Math.PI * rise) * 1.6;
    const pi = lerp3(ICE_T, FREE_ICE, rise), pf = lerp3(FIRE_T, FREE_FIRE, rise);
    for (const w of [iceT, iceF]) setPos(w.o, pi[0], pi[1], pi[2] + lift + bob);
    for (const w of [fireT, fireF]) setPos(w.o, pf[0], pf[1], pf[2] + lift + bob);
    tint(iceT.parts, 1 - cross); tint(fireT.parts, 1 - cross); tint(iceF.parts, cross); tint(fireF.parts, cross);
    // keystone + halo
    tint([keyS], keyK); tint([haloS], keyK, 0.9);
    scl(keyO, Math.max(0.01, keyK)); rotQ(keyO, [0, 0, 1], t * 0.5); rotQ(haloO, [1, 0, 0], t * 0.8);
    // motes orbit (faster once free)
    rotQ(motesL, [0, 0, 1], t * (0.12 + 0.2 * p)); rotQ(motesR, [0, 0, 1], -t * (0.16 + 0.2 * p));
  };

  apply({ freed: false, crack: 0 } as FF3DState);
  return [{
    update(s: FF3DState, dt: number): void {
      try {
        const step = Math.max(0, Math.min(0.1, dt || 0));
        clock += step;
        if (s.freed) {
          if (!seen && (s.t || 0) > 6) prog = 1;              // spread reopened long after the win: settled view
          prog = Math.min(1, prog + step / DUR);
        } else prog = 0;
        seen = true;
        apply(s);
      } catch (e) { /* never throw from update */ }
    },
    setVisible(v: boolean): void { root.enabled = v; },
    destroy(): void { root.destroy(); },
  }];
}

export const cathedralShatterSkin: FF3DSkin = {
  id: "cathedral-shatter",
  name: "Shattered Glacier & Volcanic Cathedral",
  tagline: "A glacier vault and a basalt flame spire split by a tectonic fault; freedom shatters the wall and fuses one crystal-and-gold cathedral bridge.",
  pure3d: true,
  build,
};
export default cathedralShatterSkin;
