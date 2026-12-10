// Variant F — "Origami Spirits: Frost Swan & Fire Phoenix". 100% volumetric 3D, zero atlas / zero 2D cards.
// The trigger is a paper book, so Level 3 becomes museum-grade folded washi sculpture: paper-thin flat-shaded sheets,
// razor creases, dual-tone outer paper / inner fold faces (frost-ivory + glacier blue | cream parchment + vermilion
// and amber gold). Trapped: a kimono-clad Frost Spirit coiled by an accordion-pleated Ice Serpent (left), an Ember
// Spirit sheltered by a winged Ember Wyrm (right), each ringed by counter-rotating diamond-pleated talisman bands with
// hanging shide / ofuda charms, and a Miura pleat screen on the spine. Freed (s.freed latches): serpent and wyrm
// collapse away; a multi-feather Frost Swan and Fire Phoenix unfold and meet in a folded starburst, an accordion-arch
// bridge unfolds between multi-tier lotus pedestals, the spirits ascend in hagoromo sashes, tiny paper cranes and
// octahedral star-sparks drift along the arc. Folding kit + builders live in ./origami-spirits/.
// Lens Studio runtime APIs only. Pure function of FF3DState + dt. Local space = cm, +Z up, figures face -Y.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc3D, spawn3D, clamp01, lerp } from "./Sculpt3DHelpers";
import type { P3, ArmPose } from "./Sculpt3DHelpers";
import type { Spawned } from "./SkinHelpers";
import { origamiLUT, LIGHT, FROST, EMBER } from "./origami-spirits/palette";
import { sub, mul, norm, smooth, talismanRing } from "./origami-spirits/fold";
import { buildWoman, buildHagoromo, buildLotusTier } from "./origami-spirits/figures";
import type { WomanBuild } from "./origami-spirits/figures";
import {
  SERPENT, WYRM, buildDragonBody, buildDragonHead, buildWyrmWings, buildWall, buildBridge, bridgeTop,
  buildBirdBody, buildBirdWing, buildStarburst, buildSparks, buildCraneFlock,
} from "./origami-spirits/creatures";

const backOut = (t: number): number => { const c = 1.6, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

// ------------------------------------------------------------------ transforms
function quatEuler(x: number, y: number, z: number): quat { // R = Rz * Ry * Rx
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2), cy = Math.cos(y / 2), sy = Math.sin(y / 2), cz = Math.cos(z / 2), sz = Math.sin(z / 2);
  return new quat(cz * cy * cx + sz * sy * sx, cz * cy * sx - sz * sy * cx, cz * sy * cx + sz * cy * sx, sz * cy * cx - cz * sy * sx);
}
function place(o: SceneObject, p: P3, rot?: P3, sc?: number | P3): void {
  const tr = o.getTransform();
  tr.setLocalPosition(new vec3(p[0], p[1], p[2]));
  if (rot) tr.setLocalRotation(quatEuler(rot[0], rot[1], rot[2]));
  if (sc !== undefined) { const s: P3 = typeof sc === "number" ? [sc, sc, sc] : sc; tr.setLocalScale(new vec3(Math.max(1e-4, s[0]), Math.max(1e-4, s[1]), Math.max(1e-4, s[2]))); }
}
function pivot(name: string, parent: SceneObject): SceneObject {
  const o = global.scene.createSceneObject(name); o.setParent(parent); o.layer = parent.layer; return o;
}

// ------------------------------------------------------------------ layout constants
const ICE_TRAP: P3 = [-6.0, 0.3, 0.1], FIRE_TRAP: P3 = [6.0, 0.3, 0.1];
const W_FREE_X = 2.95, W_FREE_Y = -0.9, W_FREE_LIFT = 1.0;
const ICE_FREE: P3 = [-W_FREE_X, W_FREE_Y, bridgeTop(W_FREE_X) + W_FREE_LIFT], FIRE_FREE: P3 = [W_FREE_X, W_FREE_Y, bridgeTop(W_FREE_X) + W_FREE_LIFT];
const SWAN_POS: P3 = [-6.8, 2.8, 7.6], PHX_POS: P3 = [9.4, 2.0, 7.9], STAR_POS: P3 = [0.4, 2.4, 10.9];
const FLOCK_C: P3 = [0, 1.2, -7.5];
const TRANSFORM_SECONDS = 3.8;

function build(ctx: FF3DContext): FF3DModule[] {
  const root = pivot("origami spirits", ctx.parent);
  const tex = origamiLUT();
  const spawned: Spawned[] = [];
  const sp = (name: string, parent: SceneObject, acc: MeshAcc3D, order: number, tint?: number): Spawned => {
    const s = spawn3D(ctx, parent, name, acc, "paper", { texture: tex, order, tint }); spawned.push(s); return s;
  };

  // ---- kimono spirits (order 5: drawn first so their faces win the depth test against anything behind them)
  const H_TRAP = 8.4, H_FREE = 6.9;
  const mkWoman = (fire: boolean, freed: boolean, parent: SceneObject): Spawned => {
    const a = new MeshAcc3D();
    const outer: ArmPose = { elevation: 150, azimuth: 12, elbow: 14 }, inner: ArmPose = { elevation: 102, azimuth: 22, elbow: 12 };
    const pal = fire ? EMBER : FROST;
    const w: WomanBuild = freed
      ? { pose: "triumphant", H: H_FREE, hair: fire ? "long" : "crown", lean: -7, head: fire ? 8 : -8, arms: fire ? { left: inner, right: outer } : { left: outer, right: inner }, pal, flare: 1.0, fire }
      : fire
        ? { pose: "reaching", H: H_TRAP, hair: "long", lean: -3, head: -6, arms: { left: { elevation: 120, azimuth: 40, elbow: 30 }, right: { elevation: 70, azimuth: 55, elbow: 40 } }, pal, flare: 1.05, fire }
        : { pose: "bound", H: H_TRAP, hair: "crown", lean: 7, head: 8, arms: { left: { elevation: 52, azimuth: 122, elbow: 70 }, right: { elevation: 46, azimuth: 128, elbow: 80 } }, pal, flare: 1.0, fire };
    buildWoman(a, w);
    return sp((fire ? "fire" : "ice") + " spirit " + (freed ? "freed" : "trapped"), parent, a, 5);
  };
  const iceP = pivot("ice spirit", root), fireP = pivot("fire spirit", root);
  const iceTrap = mkWoman(false, false, iceP), iceFree = mkWoman(false, true, iceP);
  const fireTrap = mkWoman(true, false, fireP), fireFree = mkWoman(true, true, fireP);
  const SASH: P3 = [0, 0.02 * H_FREE, 0.66 * H_FREE];
  const sashIceP = pivot("ice hagoromo", iceP), sashFireP = pivot("fire hagoromo", fireP);
  const ha = new MeshAcc3D(), hb = new MeshAcc3D(); buildHagoromo(ha, H_FREE, FROST); buildHagoromo(hb, H_FREE, EMBER);
  sp("ice hagoromo mesh", sashIceP, ha, 6); sp("fire hagoromo mesh", sashFireP, hb, 6);
  // multi-tier lotus pedestals: each tier its own pivot so the petals sway / counter-rotate
  const mkLotus = (name: string, parent: SceneObject, pal: typeof FROST): { p: SceneObject; tiers: SceneObject[] } => {
    const p = pivot(name, parent), tiers: SceneObject[] = [];
    for (let k = 0; k < 3; k++) { const tp = pivot(name + " tier " + k, p), a = new MeshAcc3D(); buildLotusTier(a, k, pal); sp(name + " tier " + k + " mesh", tp, a, 7); tiers.push(tp); }
    return { p, tiers };
  };
  const lotusIce = mkLotus("ice lotus", iceP, FROST), lotusFire = mkLotus("fire lotus", fireP, EMBER);

  // ---- prisons: serpent / wyrm + talisman rings (all under a prison pivot that collapses on release)
  const mkPrison = (fire: boolean, at: P3) => {
    const p = pivot(fire ? "ember wyrm prison" : "ice serpent prison", root);
    const bodyP = pivot(fire ? "ember wyrm" : "ice serpent", p);
    const ba = new MeshAcc3D(), spec = fire ? WYRM : SERPENT, res = buildDragonBody(ba, spec);
    if (fire) buildWyrmWings(ba);
    sp((fire ? "ember wyrm" : "ice serpent") + " body", bodyP, ba, 12);
    const headP = pivot((fire ? "wyrm" : "serpent") + " head", bodyP);
    const hd = new MeshAcc3D(); buildDragonHead(hd, res.fwd, fire); sp((fire ? "wyrm" : "serpent") + " head mesh", headP, hd, 12);
    const pal = fire ? EMBER : FROST;
    const lowP = pivot("talisman ring low", p), lowSpin = pivot("talisman ring low spin", lowP);
    const r1 = new MeshAcc3D(); r1.light = LIGHT; talismanRing(r1, 4.4, 0.26, 44, pal, 8, 1.1); sp("talisman ring low mesh", lowSpin, r1, 13);
    const haloP = pivot("talisman halo", p), haloSpin = pivot("talisman halo spin", haloP);
    const r2 = new MeshAcc3D(); r2.light = LIGHT; talismanRing(r2, 2.1, 0.26, 32, pal, 6, 0.7); sp("talisman halo mesh", haloSpin, r2, 13);
    return { p, bodyP, headP, head: res.head, lowP, lowSpin, haloP, haloSpin, at, s: fire ? 1 : -1 };
  };
  const serpent = mkPrison(false, ICE_TRAP), wyrm = mkPrison(true, FIRE_TRAP);
  const wallP = pivot("pleat screen", root);
  const wl = new MeshAcc3D(), wg = new MeshAcc3D(); buildWall(wl, wg);
  sp("pleat screen mesh", wallP, wl, 11); const wallGlow = sp("pleat screen creases", wallP, wg, 13);

  // ---- freed forms
  const bridgeP = pivot("origami bridge", root);
  const bl = new MeshAcc3D(), bg = new MeshAcc3D(); buildBridge(bl, bg);
  sp("bridge mesh", bridgeP, bl, 11); const bridgeGlow = sp("bridge creases", bridgeP, bg, 13);
  const mkBird = (fire: boolean) => {
    const p = pivot(fire ? "fire phoenix" : "frost swan", root);
    const body = new MeshAcc3D(); buildBirdBody(body, fire); sp((fire ? "phoenix" : "swan") + " body", p, body, 12);
    const s = fire ? 1 : -1, pal = fire ? EMBER : FROST;
    const shIn: P3 = [-s * 0.75, -0.3, 0.55], shOut: P3 = [s * 0.75, -0.3, 0.55];
    const pos = fire ? PHX_POS : SWAN_POS;
    const inSpan: P3 = sub(sub(STAR_POS, pos), shIn), outSpan: P3 = fire ? [4.0, 0.8, 3.6] : [-3.9, 0.8, 3.3];
    const mkWing = (name: string, sh: P3, span: P3, droop: P3, chord: number) => {
      const wp = pivot(name, p); place(wp, sh);
      const a = new MeshAcc3D(); buildBirdWing(a, span, droop, chord, 0.9, pal, fire);
      sp(name + " mesh", wp, a, 12);
      return wp;
    };
    const wIn = mkWing((fire ? "phoenix" : "swan") + " inner wing", shIn, mul(inSpan, 1.0), norm([s * 0.25, 0.35, -1]), 1.8);
    const wOut = mkWing((fire ? "phoenix" : "swan") + " outer wing", shOut, outSpan, norm([-s * 0.2, 0.25, -1]), 2.6);
    return { p, wIn, wOut, s };
  };
  const swan = mkBird(false), phoenix = mkBird(true);
  const starP = pivot("starburst", root);
  const st = new MeshAcc3D(); buildStarburst(st); sp("starburst mesh", starP, st, 14);
  const sparkPs = [0, 1].map(k => { const p = pivot("star sparks " + k, root), a = new MeshAcc3D(); buildSparks(a, k); sp("star sparks mesh " + k, p, a, 14, 0.9); return p; });
  // tiny crane flocks drifting along arcs over the bridge (pivot at the arc centre, swung about Y)
  const flocks = [
    { R: 15.6, a0: -0.62, a1: -0.12, n: 9, heading: 0, fire: false as boolean | null, seed: 1 },
    { R: 15.2, a0: 0.12, a1: 0.62, n: 9, heading: Math.PI, fire: true as boolean | null, seed: 4 },
    { R: 17.4, a0: -0.3, a1: 0.32, n: 8, heading: 0, fire: null as boolean | null, seed: 2 },
  ].map((f, i) => { const p = pivot("crane flock " + i, root), a = new MeshAcc3D(); buildCraneFlock(a, f.R, f.a0, f.a1, f.n, f.heading, f.fire, f.seed); sp("crane flock mesh " + i, p, a, 14); return p; });

  // ---- state
  let p = 0, sawTrapped = false, lastT = 0;
  const setOn = (o: SceneObject, on: boolean): void => { if (o.enabled !== on) o.enabled = on; };
  const apply = (t: number): void => {
    const a = smooth(0, 0.26, p), bridgeK = smooth(0.2, 0.6, p), walk = smooth(0.12, 0.72, p), birdK = smooth(0.25, 0.72, p);
    const wingK = smooth(0.45, 0.95, p), starK = clamp01((p - 0.78) / 0.22), sashK = smooth(0.55, 0.92, p), settled = smooth(0.85, 1, p);
    const lotusK = smooth(0.36, 0.85, p), flockK = smooth(0.5, 1, p);
    // enable each piece only while it has visible extent: keeps the transition's tri count close to one state's
    const trapOn = a < 0.999;
    for (const o of [serpent.p, wyrm.p, wallP]) setOn(o, trapOn);
    setOn(bridgeP, bridgeK > 0.001); setOn(swan.p, birdK > 0.001); setOn(phoenix.p, birdK > 0.001); setOn(starP, starK > 0.001);
    for (const o of sparkPs) setOn(o, p > 0.4);
    for (const o of flocks) setOn(o, flockK > 0.001);
    setOn(sashIceP, sashK > 0.001); setOn(sashFireP, sashK > 0.001); setOn(lotusIce.p, lotusK > 0.001); setOn(lotusFire.p, lotusK > 0.001);

    // prisons: gentle serpent undulation + counter-rotating talisman rings; on release spin, stretch up, shrink away
    const breathe = 1 + 0.015 * Math.sin(t * 1.3);
    for (const pr of [serpent, wyrm]) {
      const s = pr.s, ph = s > 0 ? 1.3 : 0;
      place(pr.p, [pr.at[0], pr.at[1], pr.at[2] + a * 2.5], [0, 0, -s * a * 2.6], [lerp(breathe, 0.08, a), lerp(breathe, 0.08, a), lerp(1, 1.5, a)]);
      place(pr.bodyP, [0, 0, 0.12 * Math.sin(t * 0.9 + ph)], [0.025 * Math.sin(t * 0.7 + ph), 0.025 * Math.cos(t * 0.8 + ph), 0.06 * Math.sin(t * 0.55 + ph)]);
      place(pr.headP, pr.head, [0.12 * Math.sin(t * 1.25 + ph), 0.08 * Math.sin(t * 0.9 + ph), 0.16 * Math.sin(t * 0.75 + ph)]);
      place(pr.lowP, [0, 0, 1.7 + 0.12 * Math.sin(t * 0.8 + ph)], [0.2 * Math.sin(t * 0.3 + ph) + 0.12, 0.16 * Math.cos(t * 0.35 + ph), 0]);
      place(pr.lowSpin, [0, 0, 0], [0, 0, s * t * 0.32]);
      place(pr.haloP, [s * -0.3, -0.1, 11.6 + 0.1 * Math.sin(t * 1.1 + ph)], [-0.34 + 0.08 * Math.sin(t * 0.5 + ph), s * 0.12 + 0.08 * Math.cos(t * 0.45 + ph), 0]);
      place(pr.haloSpin, [0, 0, 0], [0, 0, -s * t * 0.5]);
    }
    place(wallP, [0, 0, 0], [0, 0, 0], [lerp(1, 3.2, a), lerp(1, 0.6, a), lerp(1, 0.03, a)]);
    place(bridgeP, [0, 0, 0], [0, 0, 0], [lerp(0.06, 1, bridgeK), 1, lerp(0.03, 1, bridgeK)]);
    // spirits ascend: trapped figure carries the motion, then the freed sculpture takes over mid-flight
    const bob = settled * 0.18;
    const iceTo: P3 = [ICE_FREE[0], ICE_FREE[1], ICE_FREE[2] + Math.sin(t * 1.4) * bob], fireTo: P3 = [FIRE_FREE[0], FIRE_FREE[1], FIRE_FREE[2] + Math.sin(t * 1.4 + 1.7) * bob];
    const arc = Math.sin(Math.PI * walk) * 1.6;
    const lp = (x: P3, y: P3, k: number): P3 => [lerp(x[0], y[0], k), lerp(x[1], y[1], k), lerp(x[2], y[2], k)];
    const ip = lp(ICE_TRAP, iceTo, walk), fp = lp(FIRE_TRAP, fireTo, walk);
    place(iceP, [ip[0], ip[1], ip[2] + arc], [0, 0, lerp(-0.28, 0.2, walk)]);
    place(fireP, [fp[0], fp[1], fp[2] + arc], [0, 0, lerp(-0.1, -0.32, walk)]);
    const swap = walk > 0.42;
    setOn(iceTrap.object, !swap); setOn(fireTrap.object, !swap); setOn(iceFree.object, swap); setOn(fireFree.object, swap);
    const sc = swap ? 1 : lerp(1, H_FREE / H_TRAP, walk / 0.42);
    iceTrap.object.getTransform().setLocalScale(new vec3(sc, sc, sc)); fireTrap.object.getTransform().setLocalScale(new vec3(sc, sc, sc));
    const sway = 0.06 * Math.sin(t * 0.9);
    place(sashIceP, SASH, [sway, 0, 0.05 * Math.sin(t * 0.7)], [sashK, lerp(0.3, 1, sashK), sashK]);
    place(sashFireP, SASH, [-sway, 0, -0.05 * Math.sin(t * 0.7 + 1)], [sashK, lerp(0.3, 1, sashK), sashK]);
    for (const [L, dirS] of [[lotusIce, 1], [lotusFire, -1]] as [typeof lotusIce, number][]) {
      place(L.p, [0, 0, -0.45], [0, 0, dirS * t * 0.12], lerp(0.05, 1, lotusK));
      L.tiers.forEach((tp, k) => {
        const open = 1 + 0.05 * Math.sin(t * 1.2 + k * 1.1);        // petals breathe open / closed
        place(tp, [0, 0, 0], [0.03 * Math.sin(t * 0.8 + k), 0.03 * Math.cos(t * 0.7 + k), dirS * (k % 2 ? -1 : 1) * t * 0.1 * (k + 1)], [open, open, lerp(1, 1.08, (open - 0.95) * 10)]);
      });
    }
    // serpent -> swan, wyrm -> phoenix: bodies rise out of the coils, wings unfold, then beat gracefully
    const flap = settled * Math.sin(t * 1.6) * 0.16, hover = settled * Math.sin(t * 1.1) * 0.24;
    for (const b of [swan, phoenix]) {
      const from: P3 = b.s < 0 ? [ICE_TRAP[0], ICE_TRAP[1] + 1.5, 9.5] : [FIRE_TRAP[0], FIRE_TRAP[1] + 1.5, 8.6];
      const to = b.s < 0 ? SWAN_POS : PHX_POS, bp = lp(from, to, birdK);
      place(b.p, [bp[0], bp[1], bp[2] + hover], [0, settled * 0.04 * Math.sin(t * 1.1 + 0.5), b.s * (1 - birdK) * 1.2], lerp(0.15, 1, birdK));
      place(b.wOut, [b.s * 0.75, -0.3, 0.55], [0, b.s * -(1 - wingK) * 1.9 + b.s * flap, 0], lerp(0.25, 1, wingK));
      place(b.wIn, [-b.s * 0.75, -0.3, 0.55], [0, b.s * (1 - wingK) * 1.9 - b.s * flap * 0.35, 0], lerp(0.25, 1, wingK));
    }
    place(starP, STAR_POS, [0.3 * Math.sin(t * 0.5), 0, t * 0.45], starK <= 0 ? 0.0001 : backOut(starK));
    sparkPs.forEach((o, k) => place(o, [0.4 * Math.sin(t * 0.21 + k * 2), 0.2 * Math.cos(t * 0.3 + k), 0.35 * Math.sin(t * 0.6 + k * 3.1)], [0, 0, 0.01 * Math.sin(t * 0.2 + k)], lerp(0.4, 1, smooth(0.4, 1, p))));
    flocks.forEach((o, k) => {
      const dirF = k === 1 ? -1 : 1, swing = dirF * (0.22 * Math.sin(t * 0.16 + k * 1.7) + 0.05 * k);
      place(o, [FLOCK_C[0], FLOCK_C[1] + 0.3 * Math.sin(t * 0.5 + k), FLOCK_C[2] + 0.25 * Math.sin(t * 0.9 + k * 2)], [0, swing, 0], lerp(0.3, 1, flockK));
    });
    // luminous creases breathe gently
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.1);
    wallGlow.material.mainPass.baseColor = new vec4(pulse, pulse, pulse, 1);
    bridgeGlow.material.mainPass.baseColor = new vec4(pulse, pulse, pulse, 1);
  };
  apply(0);

  return [{
    update(s: FF3DState, dt: number): void {
      try {
        const t = s && typeof s.t === "number" ? s.t : lastT + (dt || 0);
        lastT = t;
        const freed = !!(s && s.freed);
        if (!freed) { sawTrapped = true; p = 0; }
        else if (!sawTrapped) p = 1;                              // opened already solved: show the settled finale
        else p = Math.min(1, p + Math.max(0, Math.min(0.1, dt || 0)) / TRANSFORM_SECONDS);
        apply(t);
      } catch (e) { /* never throw in update */ }
    },
    setVisible(v: boolean): void { root.enabled = v; },
    destroy(): void { root.destroy(); },
  }];
}

export const origamiSpiritsSkin: FF3DSkin = {
  id: "origami-spirits",
  name: "Origami Spirits — Frost Swan & Fire Phoenix",
  tagline: "Museum-grade folded washi: kimono spirits bound by a pleated serpent and an ember wyrm inside orbiting talisman rings unfold into a multi-feather swan and phoenix over an accordion-arch bridge.",
  pure3d: true,
  build,
};
export default origamiSpiritsSkin;
