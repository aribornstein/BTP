// Variant D — "Twin Elemental Orrery". 100% volumetric 3D (no atlas, no cards): the open book projects a towering kinetic
// astrolabe rendered like fine jewelry. Trapped: a Frost Spirit and an Ember Spirit stand on scalloped astrolabe plinths,
// each caged by three razor-slender counter-rotating filigree gimbal hoops (pale silver-ice / burnished rose-gold) set
// with degree ticks, star-pins, crescent / sunburst finials and gossamer inner astrolabe arcs, divided by a slender brass
// meridian with a twin-helix locking pendulum. Freed (s.freed): the meridian splits into two golden compass arcs, the
// six hoops unlock and lift into one open concentric celestial halo studded with 4-point star-crystals and orbital
// filaments, the spirits levitate, turn toward each other and reach across the spine, and a braided three-strand aurora
// bridge (frost-cyan, pearl, gold-amber) with stepping-arch ribs and starlight motes blooms between their hands.
// Lens Studio runtime APIs only; pure function of FF3DState + dt.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc3D, addFacetedCrystal, addTube, addLathe, revolveRings, spawn3D } from "./Sculpt3DHelpers";
import type { P3, Style } from "./Sculpt3DHelpers";
import type { Spawned } from "./SkinHelpers";
import type { Q } from "./celestial-orrery/sculpt";
import {
  v3norm, v3lerp, smooth01, rotZv, qAxis, qMul, qSlerp, qFromTo, setRot, setScl, setP, setTint, makeNode,
  SHOULDER, UPPER_LEN, FORE_LEN, HEART, buildFrostBody, buildFrostDrapery, buildEmberBody, buildEmberShawl, buildHeartCore,
  buildUpperArm, buildForearm, buildFrostChain, buildOrbitalShackle,
} from "./celestial-orrery/sculpt";
import {
  addProfileHoop, bevelProfile, lozengeProfile, addHairRing, addDegreeTicks, addRingStar, addStarPin, addBead, addTick,
  addCrescent, addSunburst, arcPoints,
} from "./celestial-orrery/filigree";

// ------------------------------------------------------------------ composition (cm)
const CAGE_F: P3 = [-6.3, 0.4, 6.8], CAGE_E: P3 = [6.3, 0.4, 6.8];
const RING_R = [5.1, 4.5, 3.9];                       // outer, middle, inner gimbal radius
const HALO_C: P3 = [0.6, 2.2, 7.4], HALO_TILT = 1.02;   // shared halo: open disc leaning back over and behind both spirits
const HALO_R_FROST = [6.9, 5.8, 4.7], HALO_R_EMBER = [7.45, 6.35, 5.25];
const FACE_YAW = [-0.1, -0.4];                        // outer rings face the reader so they frame (never cross) the faces
const H = 6.6;                                       // spirit height
const F_TRAP: P3 = [-6.3, 0.4, 3.6], E_TRAP: P3 = [6.3, 0.4, 3.6];
const F_FREE: P3 = [-4.0, -1.0, 5.0], E_FREE: P3 = [4.0, -1.0, 5.0];
const F_YAW = [-0.35, 0.42], E_YAW = [-0.15, -0.85];
const APEX_TRAP: P3 = [0, 0.4, 12.6], APEX_FREE: P3 = [0, 2.0, 11.7], LEG_LEN = 10.4, LEG_OPEN = 1.15;
const DURATION = 3.6;                                  // seconds for the full freed transformation
const DOWN: P3 = [0, 0, -1];
const TAU = Math.PI * 2;

type Arm = { side: number; upper: SceneObject; fore: SceneObject };
type Spirit = { root: SceneObject; heart: SceneObject; drape: SceneObject; arms: Arm[]; trapPos: P3; freePos: P3; yaw: number[];
  trapArm(side: number, t: number): [P3, P3]; freeArm(side: number, t: number): [P3, P3] };
type Ring = { node: SceneObject; gossamer: SceneObject | null; pins: Spawned; teeth: Spawned | null; ribbon: Spawned | null;
  frost: boolean; idx: number; base: P3; haloR: number };

const ph = (p: number, a: number, b: number): number => smooth01((p - a) / (b - a));

/** World hand position: the shoulder is in the spirit's (yawed) frame; freed arm directions `up`/`fo` are world-space. */
function handWorld(pos: P3, yaw: number, side: number, up: P3, fo: P3): P3 {
  const sh = rotZv([side * SHOULDER[0] * H, 0, SHOULDER[2] * H], yaw);
  return [pos[0] + sh[0] + (up[0] * UPPER_LEN + fo[0] * FORE_LEN) * H, pos[1] + sh[1] + (up[1] * UPPER_LEN + fo[1] * FORE_LEN) * H,
    pos[2] + sh[2] + (up[2] * UPPER_LEN + fo[2] * FORE_LEN) * H];
}

function build(ctx: FF3DContext): FF3DModule[] {
  const root = makeNode(ctx.parent, "celestial orrery");
  const spawn = (parent: SceneObject, name: string, acc: MeshAcc3D, style: Style, order: number, tint?: number): Spawned =>
    spawn3D(ctx, parent, name, acc, style, { order, tint });
  const acc = (temp: number): MeshAcc3D => { const a = new MeshAcc3D(); a.temp = temp; return a; };

  // ---------------------------------------------------------------- scalloped astrolabe plinths (spirits stand on the dais)
  const stands: SceneObject[] = [], runeSps: Spawned[] = [];
  for (const c of [CAGE_F, CAGE_E]) { // plinths sink into the page once the cages lift away
    const frostSide = c[0] < 0, n = makeNode(root, "astrolabe plinth"), st = acc(frostSide ? 0.1 : 0.9), rune = acc(frostSide ? 0.0 : 1.0);
    setP(n, [c[0], c[1], 0]);
    // scalloped stepped base (12 scallops) rising into a slender baluster stem and a small cupped dais
    revolveRings(st, [{ z: 0.06, rx: 1.72 }, { z: 0.2, rx: 1.66 }, { z: 0.3, rx: 1.22 }, { z: 0.42, rx: 0.52 }], 20,
      (a, i) => 1 + (i < 2 ? 0.075 : 0.03) * Math.cos(10 * a));
    addLathe(st, [[0.5, 0.42], [0.2, 0.66], [0.11, 1.6], [0.19, 2.15], [0.1, 2.75], [0.08, 3.22], [0.4, 3.48], [0.0, 3.56]], 8);
    addHairRing(st, 1.92, 0.028, 20, 0.12, 0.05, 5);                 // filigree ring foot
    for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + 0.26; addBead(st, [Math.cos(a) * 1.92, Math.sin(a) * 1.92, 0.12 + 0.05 * Math.sin(a * 6)], 0.07, [0, 0, 1], 1.3); }
    for (let k = 0; k < 6; k++) { // recessed starlight runes on the sloped shoulder of the base
      const a = k * TAU / 6, ca = Math.cos(a), sa = Math.sin(a);
      addStarPin(rune, [ca * 1.42, sa * 1.42, 0.27], [ca, sa, -0.15], [-sa, ca, 0], 0.13, 0.03, 4, 0.03);
    }
    spawn(n, "plinth", st, "brass", 11, 0.85); runeSps.push(spawn(n, "plinth runes", rune, frostSide ? "crystal" : "plasma", 11));
    stands.push(n);
  }
  {
    const st = acc(0.55);
    revolveRings(st, [{ z: 0.06, rx: 1.2 }, { z: 0.2, rx: 1.14 }, { z: 0.36, rx: 0.4 }], 16, (a, i) => 1 + (i < 2 ? 0.08 : 0) * Math.cos(8 * a), 0, false);
    addLathe(st, [[0.4, 0.36], [0.16, 0.6], [0.11, 1.65], [0.32, 1.92], [0.0, 2.08]], 8, { pos: [0, APEX_TRAP[1], 0] });
    spawn(root, "meridian stand", st, "brass", 11, 0.8);
  }

  // ---------------------------------------------------------------- six filigree gimbal hoops
  const rings: Ring[] = [];
  const buildRing = (frost: boolean, i: number): Ring => {
    const R = RING_R[i], node = makeNode(root, (frost ? "frost" : "ember") + " gimbal " + i);
    const metal = acc(frost ? 0.05 : 0.93), pins = acc(frost ? 0.0 : 1.0), mStyle: Style = frost ? "marble" : "brass";
    if (i === 0) {
      // master meridian hoop: polished bezel band with an inner knife-edge bevel, hairline counter-rail, degree ticks
      addProfileHoop(metal, R, bevelProfile(0.045, 0.11), 36);
      addHairRing(metal, R - 0.24, 0.02, 32);
      addDegreeTicks(metal, R + 0.05, 24, 0.12, 0.03, 6);
      for (let k = 0; k < 4; k++) addRingStar(pins, R + 0.06, k * Math.PI / 2 + Math.PI / 4, 0.36, 0.06, 4, 0.07);
    } else if (i === 1) {
      addProfileHoop(metal, R, lozengeProfile(0.04, 0.085), 32, 0.1);
      for (let k = 0; k < 8; k++) { const a = k * TAU / 8 + 0.2; addBead(metal, [Math.cos(a) * R, Math.sin(a) * R, 0], 0.055, [Math.cos(a), Math.sin(a), 0], 1.5, a); }
      for (const a of [Math.PI / 2, -Math.PI / 2]) { // crescent-moon (frost) / sunburst (ember) finials on fine stems
        const ca = Math.cos(a), sa = Math.sin(a), u: P3 = [ca, sa, 0], v: P3 = [-sa, ca, 0];
        addTick(metal, [ca * (R + 0.04), sa * (R + 0.04), 0], u, 0.3, 0.025);
        if (frost) addCrescent(pins, [ca * (R + 0.55), sa * (R + 0.55), 0], u, v, 0.24, 0.06);
        else addSunburst(pins, [ca * (R + 0.55), sa * (R + 0.55), 0], u, v, 0.3);
      }
    } else {
      addProfileHoop(metal, R, lozengeProfile(0.035, 0.075), 28, 0.2);
      for (let k = 0; k < 3; k++) addRingStar(pins, R, k * TAU / 3 + 0.5, 0.27, 0.05, 4, 0.06);
    }
    spawn(node, (frost ? "frost" : "ember") + " hoop " + i, metal, mStyle, 12);
    const pinSp = spawn(node, (frost ? "frost" : "ember") + " star-pins " + i, pins, frost ? "crystal" : "plasma", 12);
    let teeth: Spawned | null = null, ribbon: Spawned | null = null, gossamer: SceneObject | null = null;
    if (frost) { // slender inward icicle teeth (melt away when freed)
      const tA = acc(0.0);
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6 + i * 0.35, len = k % 2 ? 0.5 : 0.78, ca = Math.cos(a), sa = Math.sin(a);
        addFacetedCrystal(tA, [ca * (R - 0.06), sa * (R - 0.06), 0], [ca * (R - len), sa * (R - len), (k % 3 - 1) * 0.06], 0.045, 3);
      }
      teeth = spawn(node, "frost teeth " + i, tA, "crystal", 12);
    } else if (i === 0) { // fine solar filament winding the hoop + slender flame spikes
      const fA = acc(1.0), pts: P3[] = [], N = 40, turns = 9;
      for (let k = 0; k < N; k++) { const a = k / N * TAU, w = a * turns, rr = R + 0.17 * Math.cos(w); pts.push([Math.cos(a) * rr, Math.sin(a) * rr, 0.2 * Math.sin(w)]); }
      addTube(fA, pts, 0.022, 3, true);
      for (let k = 0; k < 5; k++) {
        const a = k * TAU / 5 + 0.3 + i, ca = Math.cos(a), sa = Math.sin(a);
        addFacetedCrystal(fA, [ca * (R + 0.1), sa * (R + 0.1), 0], [ca * (R + 0.75), sa * (R + 0.75), 0.25], 0.045, 3);
      }
      ribbon = spawn(node, "ember solar filament " + i, fA, "plasma", 12);
    }
    if (i === 2) { // hair-thin gossamer astrolabe arcs counter-rotating inside the innermost hoop
      gossamer = makeNode(node, "gossamer arcs");
      const g = acc(frost ? 0.0 : 0.85);
      for (const a0 of [0, Math.PI]) {
        const pts = arcPoints(R - 0.42, a0 + 0.2, a0 + 0.2 + 2.5, 10, s => 0.18 * Math.sin(Math.PI * s));
        addTube(g, pts, 0.014, 3);
        addBead(g, pts[0], 0.05, [0, 0, 1], 1.6); addBead(g, pts[9], 0.05, [0, 0, 1], 1.6);
      }
      spawn(gossamer, "gossamer arcs", g, frost ? "crystal" : "brass", 12);
    }
    return { node, gossamer, pins: pinSp, teeth, ribbon, frost, idx: i, base: frost ? CAGE_F : CAGE_E, haloR: frost ? HALO_R_FROST[i] : HALO_R_EMBER[i] };
  };
  for (let i = 0; i < 3; i++) { rings.push(buildRing(true, i)); rings.push(buildRing(false, i)); }

  // ---------------------------------------------------------------- meridian (two slender brass compass arcs) + locking pendulum
  const merid = makeNode(root, "meridian");
  {
    const boss = acc(0.6), sun = acc(0.95);
    addLathe(boss, [[0.0, -0.36], [0.26, -0.24], [0.32, 0.0], [0.22, 0.22], [0.0, 0.32]], 8);
    addHairRing(boss, 0.42, 0.03, 16);
    addFacetedCrystal(boss, [0, 0, 0.28], [0, 0, 0.75], 0.05, 4);
    addSunburst(sun, [0, 0, 1.12], [1, 0, 0], [0, 0, 1], 0.42);           // sunburst finial crowning the meridian
    addCrescent(sun, [0, 0, 0.55], [0, 0, 1], [1, 0, 0], 0.32, 0.05);      // crescent cradling it
    spawn(merid, "meridian hinge", boss, "brass", 13); spawn(merid, "meridian finial", sun, "plasma", 13);
  }
  const legs: SceneObject[] = [];
  for (const side of [-1, 1]) {
    const leg = makeNode(merid, "compass arc " + side), a = acc(side < 0 ? 0.35 : 0.7);
    const pts: P3[] = [];
    for (let k = 0; k <= 16; k++) { const s = k / 16; pts.push([side * 0.95 * Math.pow(Math.sin(Math.PI * s), 0.85), 0, -LEG_LEN * s]); }
    addTube(a, pts, pts.map((_, k) => 0.075 - 0.035 * k / 16), 4);
    for (let k = 1; k <= 15; k++) { // degree ticks along the arc, every 4th a longer major tick
      const p = pts[k]; addTick(a, [p[0] + side * 0.05, 0, p[2]], [side, 0, 0], k % 4 ? 0.16 : 0.32, k % 4 ? 0.025 : 0.035);
    }
    addStarPin(a, [pts[8][0] - side * 0.02, -0.08, pts[8][2]], [1, 0, 0], [0, 0, 1], 0.32, 0.06, 4, 0.06);
    addFacetedCrystal(a, pts[16], [0, 0, -LEG_LEN - 0.45], 0.05, 4);
    spawn(leg, "compass arc " + side, a, "brass", 13);
    legs.push(leg);
  }
  const pend = makeNode(merid, "locking pendulum"), pendSp: Spawned[] = [];
  setP(pend, [0, 0, -0.4]);
  {
    const b = acc(0.55);
    addTube(b, [[0, 0, 0], [0, 0, -6.4]], 0.03, 3);
    addLathe(b, [[0.0, -7.2], [0.38, -6.78], [0.24, -6.4], [0.0, -6.25]], 8);
    pendSp.push(spawn(pend, "pendulum shaft", b, "brass", 13));
  }
  const helix = makeNode(pend, "twin helix");
  for (const e of [0, 1]) {
    const h = acc(e), pts: P3[] = [];
    for (let k = 0; k < 28; k++) { const s = k / 27, a = s * TAU * 3.5 + e * Math.PI; pts.push([Math.cos(a) * 0.28, Math.sin(a) * 0.28, -0.5 - 5.6 * s]); }
    addTube(h, pts, 0.028, 3);
    pendSp.push(spawn(helix, e ? "flame helix" : "frost helix", h, e ? "plasma" : "crystal", 13));
  }

  // ---------------------------------------------------------------- the two spirits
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
  const mkHeart = (parent: SceneObject, temp: number, frost: boolean, name: string): SceneObject => {
    const n = makeNode(parent, name); setP(n, [HEART[0] * H, HEART[1] * H, HEART[2] * H]);
    const a = acc(temp); buildHeartCore(a, 0.12, frost); spawn(n, name, a, "plasma", 10);
    return n;
  };
  const fRoot = makeNode(root, "frost spirit");
  {
    const skin = acc(0.06), ice = acc(0.0);
    buildFrostBody(skin, ice, H);
    spawn(fRoot, "frost body", skin, "marble", 8); spawn(fRoot, "frost gown", ice, "crystal", 9);
  }
  const fDrape = makeNode(fRoot, "frost drapery"); setP(fDrape, [0, 0, 0.6 * H]);
  { const d = acc(0.02); d.with({ pos: [0, 0, -0.6 * H] }, () => buildFrostDrapery(d, H)); spawn(fDrape, "frost drapery", d, "crystal", 9); }
  const eRoot = makeNode(root, "ember spirit");
  {
    const skin = acc(0.95), fire = acc(1.0);
    fire.tempAt = p => (p[2] > 0.7 * H ? 0.85 : 1.0);
    buildEmberBody(skin, fire, H);
    spawn(eRoot, "ember body", skin, "brass", 8); spawn(eRoot, "ember gown", fire, "plasma", 9);
  }
  const eDrape = makeNode(eRoot, "ember shawl"); setP(eDrape, [0, 0, 0.45 * H]);
  { const d = acc(0.88); d.with({ pos: [0, 0, -0.45 * H] }, () => buildEmberShawl(d, H)); spawn(eDrape, "ember shawl", d, "plasma", 9); }
  const frost: Spirit = {
    root: fRoot, heart: mkHeart(fRoot, 0.0, true, "frost heart-core"), drape: fDrape, arms: mkArms(fRoot, "marble", 0.06, "frost"), trapPos: F_TRAP, freePos: F_FREE, yaw: F_YAW,
    trapArm: (s, t) => [v3norm([s * 0.3, -0.45, -1]), v3norm([-s * 0.85, -0.45, s < 0 ? 0.42 + 0.03 * Math.sin(t * 2.3) : 0.28])],
    freeArm: (s, t) => s > 0
      ? [v3norm([1, -0.28, 0.2 + 0.04 * Math.sin(t * 1.4)]), v3norm([1, -0.3, 0.12 + 0.05 * Math.sin(t * 1.4 + 0.5)])]
      : [v3norm([-0.5, -0.45, 0.75]), v3norm([-0.25, -0.35, 0.9 + 0.1 * Math.sin(t * 1.1)])],
  };
  const ember: Spirit = {
    root: eRoot, heart: mkHeart(eRoot, 1.0, false, "ember heart-core"), drape: eDrape, arms: mkArms(eRoot, "brass", 0.95, "ember"), trapPos: E_TRAP, freePos: E_FREE, yaw: E_YAW,
    trapArm: (s, t) => { const j = 0.05 * Math.sin(t * 7.3 + s), k = 0.06 * Math.sin(t * 2.1 + s * 1.7);
      return [v3norm([s * (0.62 + k), -0.12, 0.78]), v3norm([s * (0.28 + j), -0.1, 0.95])]; },
    freeArm: (s, t) => s < 0
      ? [v3norm([-1, -0.28, 0.2 + 0.04 * Math.sin(t * 1.4 + 1)]), v3norm([-1, -0.3, 0.12 + 0.05 * Math.sin(t * 1.4 + 1.5)])]
      : [v3norm([0.5, -0.45, 0.75]), v3norm([0.25, -0.35, 0.9 + 0.1 * Math.sin(t * 1.1 + 2)])],
  };
  // bindings: fine beaded frost chains and the ember spirit's hairline orbital shackles
  const chain = makeNode(fRoot, "frost chains");
  const chainSp = (() => { const a = acc(0.02); buildFrostChain(a, H); return spawn(chain, "frost chains", a, "crystal", 10); })();
  const shackle = makeNode(eRoot, "orbital shackle"); setP(shackle, [0, 0, 1.13 * H]);
  const shackleSps: Spawned[] = [(() => { const a = acc(1.0); buildOrbitalShackle(a, H); return spawn(shackle, "orbital shackle", a, "plasma", 10); })()];
  const cuffs: SceneObject[] = [];
  for (const arm of ember.arms) {
    const c = makeNode(arm.fore, "wrist shackle " + arm.side); setP(c, [0, 0, -0.14 * H]);
    const a = acc(1.0); addHairRing(a, 0.03 * H, 0.0055 * H, 10); shackleSps.push(spawn(c, "wrist shackle " + arm.side, a, "plasma", 10));
    cuffs.push(c);
  }

  // ---------------------------------------------------------------- braided three-strand aurora bridge (freed)
  const hF = handWorld(F_FREE, F_YAW[1], 1, frost.freeArm(1, 0)[0], frost.freeArm(1, 0)[1]);
  const hE = handWorld(E_FREE, E_YAW[1], -1, ember.freeArm(-1, 0)[0], ember.freeArm(-1, 0)[1]);
  const BL = Math.max(1, Math.hypot(hE[0] - hF[0], hE[1] - hF[1], hE[2] - hF[2]));
  const bridge = makeNode(root, "aurora bridge");
  const env = (s: number): number => Math.pow(Math.sin(Math.PI * s), 0.7);
  {
    const strands: [MeshAcc3D, Style, string][] = [[acc(0.0), "crystal", "frost-cyan"], [acc(0.1), "marble", "pearl"], [acc(0.82), "plasma", "gold-amber"]];
    const N = 36;
    strands.forEach(([a], e) => {
      const pts: P3[] = [], radii: number[] = [];
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1), r = 0.1 + 0.62 * env(s), ang = e * TAU / 3 + s * TAU * 1.8;
        pts.push([-BL / 2 + BL * s, Math.cos(ang) * r, Math.sin(ang) * r]); radii.push(0.022 + 0.026 * env(s));
      }
      addTube(a, pts, radii, 3);
    });
    const ribs = acc(0.8);
    for (let k = 1; k <= 5; k++) { // delicate stepping-arch ribs spanning the braid
      const s = k / 6, x = -BL / 2 + BL * s, r = 0.1 + 0.62 * env(s) + 0.16;
      const arch: P3[] = [];
      for (let j = 0; j < 6; j++) { const a = Math.PI * 0.1 + j / 5 * Math.PI * 0.8; arch.push([x, Math.cos(a) * r, Math.sin(a) * r]); }
      addTube(ribs, arch, 0.016, 3);
      addBead(ribs, [x, 0, r + 0.06], 0.05, [0, 0, 1], 1.6);
    }
    strands.forEach(([a, style, nm]) => spawn(bridge, "bridge " + nm + " strand", a, style, 14));
    spawn(bridge, "bridge arch ribs", ribs, "brass", 14);
  }
  const motes = makeNode(bridge, "starlight motes");
  {
    const m = acc(0.3);
    for (let k = 0; k < 14; k++) {
      const s = (k + 0.5) / 14, a = k * 2.4, r = 0.35 + 0.7 * env(s) + (k % 3) * 0.12, c: P3 = [-BL / 2 + BL * s, Math.cos(a) * r, Math.sin(a) * r];
      if (k % 3 === 0) addStarPin(m, c, [1, 0, 0], [0, Math.cos(a + 1), Math.sin(a + 1)], 0.13, 0.025, 4, 0.04);
      else addBead(m, c, 0.04, [Math.cos(a), 0, Math.sin(a)], 1.5, a);
    }
    spawn(motes, "starlight motes", m, "crystal", 14);
  }
  bridge.enabled = false;

  // ---------------------------------------------------------------- halo star-crystals + orbital filaments (freed)
  const halo = makeNode(root, "halo stars"), haloSp: Spawned[] = [];
  {
    const ice = acc(0.0), gold = acc(0.85), fil = acc(0.6);
    for (let k = 0; k < 12; k++) {
      const a = k * TAU / 12, r = k % 2 ? 8.35 : 7.95, big = k % 3 === 0 ? 0.42 : 0.26, ca = Math.cos(a), sa = Math.sin(a);
      addStarPin(k % 2 ? gold : ice, [ca * r, sa * r, 0], [ca, sa, 0], [-sa, ca, 0], big, big * 0.2, 4, big * 0.32);
    }
    addHairRing(fil, 7.95, 0.02, 36, 0, 0.12, 4);
    addHairRing(fil, 8.65, 0.016, 32, 0, 0.1, 8);
    haloSp.push(spawn(halo, "halo star ice", ice, "crystal", 12), spawn(halo, "halo star gold", gold, "plasma", 12));
    spawn(halo, "halo filaments", fil, "brass", 12);
  }
  halo.enabled = false;

  // ---------------------------------------------------------------- animation
  let p = 0, started = false;
  const poseSpirit = (g: Spirit, eMove: number, eArm: number, t: number, bobPhase: number): void => {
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
    setRot(g.heart, qAxis([0, 0, 1], 0.6 * Math.sin(t * 0.7 + bobPhase)));
    // gentle drapery sway + breathing (freer, wider flow once released)
    const sw = 1 + 1.2 * eMove;
    setRot(g.drape, qMul(qAxis([1, 0, 0], sw * 0.05 * Math.sin(t * 1.1 + bobPhase)), qAxis([0, 0, 1], sw * 0.06 * Math.sin(t * 0.8 + bobPhase * 2))));
    const br = 1 + 0.025 * Math.sin(t * 1.6 + bobPhase);
    setScl(g.drape, br, br, 1 + 0.015 * Math.sin(t * 1.6 + bobPhase + 0.8));
  };

  const update = (s: FF3DState, dt: number): void => {
    const t = s.t || 0, step = dt > 0 && dt < 1 ? dt : 0;
    if (s.freed) p = (!started && t > 4) ? 1 : Math.min(1, p + step / DURATION);
    else p = Math.max(0, p - step / DURATION);
    started = true;
    const eOpen = ph(p, 0, 0.45), eRelease = ph(p, 0, 0.35), eCage = ph(p, 0.12, 0.8), eMove = ph(p, 0.25, 0.85), eArm = ph(p, 0.35, 0.95), eBridge = ph(p, 0.6, 1);

    // filigree gimbal cages -> shared open celestial halo
    for (const r of rings) {
      const sg = r.frost ? 1 : -1;
      // trapped gimbals: outer hoop faces the reader (frames the spirit), middle + inner precess counter-wise at
      // shallow tilts so their front arcs always pass below the face
      const fy = FACE_YAW[r.frost ? 0 : 1];
      const trap = r.idx === 0
        ? qMul(qAxis([0, 0, 1], fy + 0.22 * Math.sin(0.4 * t + (r.frost ? 0 : 2))), qMul(qAxis([1, 0, 0], Math.PI / 2 - 0.35), qAxis([0, 0, 1], sg * 0.35 * t)))
        : r.idx === 1
          ? qMul(qAxis([0, 0, 1], -sg * 0.45 * t + 0.7), qMul(qAxis([1, 0, 0], 0.55 + 0.08 * Math.sin(0.7 * t)), qAxis([0, 0, 1], sg * 0.6 * t)))
          : qMul(qAxis([0, 0, 1], sg * 0.62 * t + 2.1), qMul(qAxis([1, 0, 0], -0.5 + 0.1 * Math.sin(0.9 * t)), qAxis([0, 0, 1], -sg * 0.8 * t)));
      const k = r.idx * 2 + (r.frost ? 0 : 1);
      const haloQ = qMul(qAxis([1, 0, 0], HALO_TILT), qMul(qAxis([0, 1, 0], 0.035 * (k % 2 ? 1 : -1)), qAxis([0, 0, 1], (k % 2 ? -1 : 1) * (0.12 + 0.03 * k) * t + k)));
      const q: Q = eCage <= 0 ? trap : eCage >= 1 ? haloQ : qSlerp(trap, haloQ, eCage);
      const pos = v3lerp(r.base, HALO_C, eCage); pos[2] += Math.sin(Math.PI * eCage) * 2.2;
      const sc = 1 + (r.haloR / RING_R[r.idx] - 1) * eCage;
      setP(r.node, pos); setRot(r.node, q); setScl(r.node, sc, sc, 1 + 0.3 * eCage);
      if (r.gossamer) setRot(r.gossamer, qMul(qAxis([0, 0, 1], -sg * 1.1 * t), qAxis([1, 0, 0], 0.25 * Math.sin(0.6 * t + k))));
      setTint(r.pins.material, 0.72 + 0.28 * Math.sin(t * 3.1 + k * 1.7) * Math.sin(t * 1.3 + k));      // shimmering star-pins
      if (r.ribbon) setTint(r.ribbon.material, (1 - 0.45 * eCage) * (0.85 + 0.15 * Math.sin(t * 5 + k)));
      if (r.teeth) { r.teeth.object.enabled = eRelease < 0.999; setTint(r.teeth.material, 1 - eRelease); }
    }

    const sink = Math.max(0.04, 1 - smooth01(eCage / 0.7));      // plinths fully sink before the bridge blooms
    for (const st of stands) { setScl(st, 1, 1, sink); st.enabled = eCage < 0.7; }
    runeSps.forEach((sp, i) => setTint(sp.material, 0.6 + 0.4 * Math.sin(t * 2.2 + i * 2)));
    halo.enabled = eCage > 0.5;
    if (halo.enabled) {
      const kk = smooth01((eCage - 0.5) * 2);
      setP(halo, HALO_C); setRot(halo, qMul(qAxis([1, 0, 0], HALO_TILT), qAxis([0, 0, 1], 0.1 * t))); setScl(halo, kk, kk, kk);
      haloSp.forEach((sp, i) => setTint(sp.material, 0.7 + 0.3 * Math.sin(t * 2.7 + i * 1.9)));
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
    for (const c of cuffs) { c.enabled = eRelease < 0.999; const kk = 1 + eRelease; setScl(c, kk, kk, kk); }

    // spirits levitate, turn toward each other and reach
    poseSpirit(frost, eMove, eArm, t, 0); poseSpirit(ember, eMove, eArm, t, 1.9);

    // braided aurora bridge blooms between the outstretched hands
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
      setRot(motes, qAxis([1, 0, 0], -t * 3.1));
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
  tagline: "A jewel-fine kinetic astrolabe: filigree frost and ember gimbal cages unlock into one star-studded celestial halo as the two spirits reach across the spine on a braided aurora.",
  pure3d: true,
  build,
};
export default celestialOrrerySkin;
