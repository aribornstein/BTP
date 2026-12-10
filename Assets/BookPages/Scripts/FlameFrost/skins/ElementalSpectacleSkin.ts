// Variant C: "Elemental Spectacle" — a light sculpture tuned for Snap Spectacles optical see-through displays.
//
// Everything luminous is additive light on transparent black: a spiralling crystal-ice vortex + frost-fern sprays
// sweep up the left edge, a twisting fire-plume vortex + ember helix rises on the right, and both crest in crown
// arcs that frame the women from behind. The women are single, gently curved pop-up panels cut cleanly from Jo's
// painting (no layer seams, no dark hollows) and lit by a luminous additive rim instead of grey/dark edges.
//
// Trapped (freed=false): a frost lattice + ice shards bind the frost woman's body, Jo's flame tongues lick up the
// flame woman's robe, and a cyan/gold double-helix barrier twists between them over the baluster. Faces stay in an
// open window (nothing is placed on the camera sightline to either face).
// Freed (freed=true, latched): the barrier flares open and dissolves, cages shatter outward, a mingled cyan->gold
// aurora stream blooms up out of the barrier and arches over the whole spread carrying petals, ice gems and sparks;
// both women rise, stand taller and glow.
//
// Pure function of FF3DState + dt (the freed choreography clock only advances while freed). Lens APIs only.
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc, spawn, commitMesh, ATLAS_RECTS, atlasUV, glowTexture, clamp01, lerp } from "./SkinHelpers";
import type { UVRect } from "./SkinHelpers";
import { WOMEN, pairs, smoothOutline, signedArea, triangulate, insetOutline, atlasUV as paintUV, qMul, qAxis, qFromTo } from "../Women3D";

type V = [number, number, number];
type Q = [number, number, number, number];

// ------------------------------------------------------------------ small maths

const D2R = Math.PI / 180;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sc = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerpV = (a: V, b: V, t: number): V => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (x: number): number => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const frac = (x: number): number => x - Math.floor(x);
function hash(i: number, k: number): number { return frac(Math.sin(i * 127.1 + k * 311.7) * 43758.5453); }
function bez(p0: V, p1: V, p2: V, t: number): V {
  const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
  return [p0[0] * a + p1[0] * b + p2[0] * c, p0[1] * a + p1[1] * b + p2[1] * c, p0[2] * a + p1[2] * b + p2[2] * c];
}
function fin(x: number, d: number = 0): number { return typeof x === "number" && isFinite(x) ? x : d; }

/** Toward the typical viewer (reader in front of the book, ~53 deg above the table). */
const VIEW: V = norm([0, -0.594, 0.804]);
const FACE_TILT = Math.asin(0.594); // rotation about +X that turns an XY card toward VIEW

// Painting pixel -> spread-local cm (900 x 600 on 24 x 16 cm, origin centre, y up).
const PX = (px: number): number => px / 900 * 24 - 12;
const PY = (py: number): number => 8 - py / 600 * 16;
const HINGE_Y = PY(562);

// ------------------------------------------------------------------ procedural textures (additive: black = clear)

function b8(x: number): number { return Math.max(0, Math.min(255, Math.round(x * 255))); }
/** f(u, v) with u = column 0..1 (left->right, unambiguous), v = row 0..1; returns rgb (alpha 1). */
function makeTex(w: number, h: number, f: (u: number, v: number) => V): Texture {
  const t = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm);
  const d = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = f((i + .5) / w, (j + .5) / h), o = (j * w + i) * 4;
    d[o] = b8(c[0]); d[o + 1] = b8(c[1]); d[o + 2] = b8(c[2]); d[o + 3] = 255;
  }
  (t.control as ProceduralTextureProvider).setPixels(0, 0, w, h, d);
  return t;
}
const g = (d: number, s: number): number => Math.exp(-(d / s) * (d / s));

/** Luminous line along u (rib / trail): white-hot core, coloured halo; fades in fast, out slowly toward the tip. */
function lineTex(halo0: V, halo1: V, core: V): Texture {
  return makeTex(64, 16, (u, v) => {
    const d = Math.abs(v - .5) * 2, e = smooth(u / .06) * smooth((1 - u) / .4);
    const k = g(d, .2), hl = g(d, .6) * .9, hc = lerpV(halo0, halo1, u);
    return [(core[0] * k + hc[0] * hl) * e, (core[1] * k + hc[1] * hl) * e, (core[2] * k + hc[2] * hl) * e];
  });
}
/** Sculpted flame tongue, root at u=0, tip at u=1: white-gold core -> amber -> crimson rim. */
function flameTex(): Texture {
  return makeTex(64, 32, (u, v) => {
    const d = Math.abs(v - .5) * 2;
    const w = .92 * Math.pow(1 - u, .62) * (.35 + .65 * smooth(u / .14)) + .015;
    const inside = clamp01(1 - d / w), heat = inside * Math.pow(1 - u, .7);
    const k = Math.pow(inside, 1.25) * (1 - Math.pow(u, 2.4)) * smooth(u / .05 + .35);
    const c: V = heat > .62 ? lerpV([1, .62, .16], [1, .96, .78], (heat - .62) / .38)
      : heat > .25 ? lerpV([.95, .2, .05], [1, .62, .16], (heat - .25) / .37) : lerpV([.35, .03, .01], [.95, .2, .05], heat / .25);
    return sc(c, k);
  });
}
/** Four-point glint star (white). */
function starTex(): Texture {
  return makeTex(32, 32, (u, v) => {
    const x = Math.abs(u * 2 - 1), y = Math.abs(v * 2 - 1), r = Math.hypot(x, y);
    const k = Math.min(1, Math.exp(-x * 16) * Math.pow(clamp01(1 - y), 2) + Math.exp(-y * 16) * Math.pow(clamp01(1 - x), 2) + g(r, .2) * .9);
    return [k, k, k];
  });
}
/** Elongated crystal shard along u, bright facet spine and edges (cyan-white). */
function shardTex(): Texture {
  return makeTex(32, 16, (u, v) => {
    const q = Math.abs(u - .5) * 2 / .98 + Math.abs(v - .5) * 2 / .9;
    if (q >= 1) return [0, 0, 0];
    const spine = g(Math.abs(v - .5), .06), edge = g(1 - q, .12), k = .25 + .45 * edge + .6 * spine * (1 - q);
    return [.72 * k + .2 * spine, .93 * k, k];
  });
}
/** Frost-fern frond along u: thin stem, angled barbs tapering to the tip. */
function fernTex(): Texture {
  return makeTex(64, 32, (u, v) => {
    const d = Math.abs(v - .5) * 2, w = .95 * Math.pow(1 - u, .75) * smooth(u / .06);
    const stem = g(d, .07) * (1 - .5 * u);
    const ph = frac(u * 13 - d * 1.7), barb = g(Math.min(ph, 1 - ph), .09) * smooth((w - d) / .12);
    const k = Math.max(stem, barb * .85) * (1 - Math.pow(u, 3)) * smooth(u / .03);
    return [.72 * k, .95 * k, k];
  });
}
/** Diamond frost lattice with glinting nodes and a soft oval vignette (symmetric both ways). */
function latticeTex(): Texture {
  return makeTex(128, 128, (u, v) => {
    const a = frac(u * 5 + v * 3.5), b = frac(u * 5 - v * 3.5);
    const la = g(Math.min(a, 1 - a), .035), lb = g(Math.min(b, 1 - b), .035), node = la * lb;
    const r = Math.hypot((u - .5) / .5, (v - .5) / .5), env = smooth((1 - r) / .45);
    const k = (Math.max(la, lb) * .75 + node * .9) * env;
    return [.5 * k + .4 * node * env, .86 * k + .1 * node * env, k];
  });
}
/** Aurora band along u (left frost-cyan -> white-mint -> right fire-gold), vertical curtain streaks, soft across v. */
function auroraTex(): Texture {
  return makeTex(128, 32, (u, v) => {
    const d = Math.abs(v - .5) * 2, band = .75 * g(d, .5) + .5 * g(d, .14);
    const st = .72 + .28 * Math.pow(Math.sin(u * Math.PI * 37 + Math.sin(u * 11) * 2.2), 2);
    const env = smooth(u / .07) * smooth((1 - u) / .07);
    const c: V = u < .5 ? lerpV([.22, .78, 1], [.82, 1, .95], u / .5) : lerpV([.82, 1, .95], [1, .7, .2], (u - .5) / .5);
    return sc(c, band * st * env);
  });
}
/** Soft petal (elongated along u). */
function petalTex(): Texture {
  return makeTex(32, 16, (u, v) => {
    const q = Math.pow((u - .5) / .5, 2) + Math.pow((v - .5) / .3, 2), k = Math.pow(clamp01(1 - q), 1.4);
    return [k, k, k];
  });
}
/** Rim-light ramp across a feather ring: u=0 at the figure edge (bright) -> u=1 outside (black). */
function rimTex(): Texture {
  return makeTex(32, 4, u => {
    const k = u < .1 ? lerp(.55, 1, u / .1) : Math.pow(1 - (u - .1) / .9, 2.4);
    return [k, k, k];
  });
}

// ------------------------------------------------------------------ geometry

const FULL: UVRect = { u0: 0, v0: 0, u1: 1, v1: 1 };
const uvLine = (t: number, s: number): [number, number] => [t, s];

/** Ribbon along a 3D polyline facing VIEW; `crossed` adds a perpendicular sheet so it reads as a volume from any side. */
function tube(acc: MeshAcc, path: V[], widthAt: (t: number) => number, uv: (t: number, s: number) => [number, number],
  crossed: boolean, view: V = VIEW): void {
  const n = path.length;
  for (let k = 0; k < (crossed ? 2 : 1); k++) {
    const L: number[] = [], R: number[] = [];
    for (let i = 0; i < n; i++) {
      const T = norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
      let A = cross(T, view);
      if (len(A) < 1e-4) A = cross(T, [1, 0, 0]);
      A = norm(A);
      const W = k === 0 ? A : norm(cross(T, A)), t = i / (n - 1), w = widthAt(t) / 2, p = path[i];
      const a = uv(t, 1), b = uv(t, 0);
      L.push(acc.v(p[0] + W[0] * w, p[1] + W[1] * w, p[2] + W[2] * w, a[0], a[1]));
      R.push(acc.v(p[0] - W[0] * w, p[1] - W[1] * w, p[2] - W[2] * w, b[0], b[1]));
    }
    for (let i = 0; i + 1 < n; i++) { acc.tri(L[i], R[i], R[i + 1]); acc.tri(L[i], R[i + 1], L[i + 1]); }
  }
}
function sample(n: number, f: (t: number) => V): V[] { const o: V[] = []; for (let i = 0; i <= n; i++) o.push(f(i / n)); return o; }

// ------------------------------------------------------------------ layout of the spectacle (spread-local cm)

/** Vortex axis: base on the page edge, leaning inward/back so the crest stays in view and behind the figures. */
const VORTEX = [
  { base: [-12.3, -1.4, .05] as V, top: [-10.4, 3.4, 9.6] as V },
  { base: [12.3, -1.4, .05] as V, top: [10.4, 3.4, 9.6] as V },
];
/** Aurora stream arch (freed), grows out of the barrier origin. */
const BARRIER_O: V = [0, 3.3, .25];
const ARCH = { p0: [-10.6, 3.0, 9.0] as V, p1: [0, 7.4, 12.6] as V, p2: [10.6, 3.0, 9.0] as V };
const archAt = (t: number): V => bez(ARCH.p0, ARCH.p1, ARCH.p2, t);
const HANDS: V = [0, -1.2, 2.7];

const TILT_TRAPPED = 24 * D2R, TILT_FREED = 31 * D2R, BEND = .35, RIM_W = .5;

// ------------------------------------------------------------------ module

type Woman = {
  side: number; pivot: SceneObject; panel: Material; rim: Material; aura: Material; auraObj: SceneObject;
  cage: SceneObject[]; cageHome: V[]; cageMat: Material[];
};
type Particle = { o: SceneObject; kind: number; seed: number; i: number };

class ElementalSpectacle implements FF3DModule {
  private ctx: FF3DContext;
  private root: SceneObject;
  private women: Woman[] = [];
  private vortex: { o: SceneObject; lean: Q; dir: V; p1: V; p2: V }[] = [];
  private mats: { [k: string]: Material } = {};
  private barrier: SceneObject;
  private aurora: SceneObject;
  private particles: Particle[] = [];
  private flameCards: { o: SceneObject; home: V; h: number }[] = [];
  private v3 = new vec3(0, 0, 0);
  private q = new quat(1, 0, 0, 0);
  private c4 = new vec4(1, 1, 1, 1);
  private freed = false;
  private fc = 0;
  private lastT = 0;
  private dead = false;
  private tex: { [k: string]: Texture } = {};

  constructor(ctx: FF3DContext) {
    this.ctx = ctx;
    this.root = this.child("Elemental Spectacle", ctx.parent);
    this.tex = {
      cold: lineTex([.12, .55, 1], [.3, .85, 1], [.9, 1, 1]),
      hot: lineTex([1, .16, .04], [1, .6, .1], [1, .94, .72]),
      flame: flameTex(), star: starTex(), shard: shardTex(), fern: fernTex(), lattice: latticeTex(),
      aurora: auroraTex(), petal: petalTex(), rim: rimTex(), glow: glowTexture(64, 1, 1, 1, 2),
    };
    WOMEN.forEach((spec, i) => this.women.push(this.buildWoman(spec, i)));
    this.buildVortices();
    this.buildFerns();
    this.buildCrowns();
    this.barrier = this.buildBarrier();
    this.aurora = this.buildAurora();
    this.buildParticles();
    this.update(idle(), 0);
  }

  // ---------------------------------------------------------------- FF3DModule

  update(s: FF3DState, dt: number): void {
    if (this.dead) return;
    const step = Math.min(.1, Math.max(0, fin(dt)));
    const t = Math.max(0, fin(s.t));
    if (t + .5 < this.lastT && !s.freed) { this.freed = false; this.fc = 0; }
    this.lastT = t;
    if (s.freed && !this.freed) { this.freed = true; this.fc = t < .25 ? 8 : 0; } // re-opened solved spread: settled ending
    if (this.freed) this.fc = Math.min(60, this.fc + step);
    const fc = this.fc, F = this.freed;
    const shatter = F ? smooth(fc / 1.3) : 0;
    const bloom = F ? smooth((fc - .35) / 1.9) : 0;
    const frost = clamp01(fin(s.frost)), fire = clamp01(fin(s.fire, 1)), crack = clamp01(fin(s.crack));
    const pull = clamp01(fin(s.icePull)), heat = clamp01(fin(s.heat));
    const frostI = (.6 + .4 * frost) * (1 - .25 * heat);
    const fireI = .5 + .5 * fire;
    const pulse = .5 + .5 * Math.sin(t * 2 * Math.PI / 5);
    const flick = .55 * Math.sin(t * 7.3) + .3 * Math.sin(t * 13.1 + 1.7) + .15 * Math.sin(t * 23.7 + .4);

    // Women: lift + stand taller when freed; luminous rim + aura; no darkening ever (avoid murky tint on optics).
    this.women.forEach((w, i) => {
      const breath = Math.sin(t * 2 * Math.PI / (F ? 6 : i ? 5.2 : 6.5) + (F ? 0 : i * 1.3));
      const tilt = lerp(TILT_TRAPPED, TILT_FREED, bloom) + .5 * D2R * breath;
      this.place(w.pivot, [0, HINGE_Y + .25 * bloom, .06 + 1.1 * bloom], qAxis(tilt, 1, 0, 0), 1, 1, 1);
      const cold = i === 0;
      const tint: V = cold ? lerpV([.9, .96, 1], [1, 1, 1], bloom) : lerpV([1, .94, .87], [1, 1, 1], bloom);
      this.color(w.panel, tint[0], tint[1], tint[2], 1);
      const rimK = F ? lerp(.55, .66 + .1 * pulse, bloom) : .5 * (cold ? frostI : fireI) + (cold ? 0 : .08 * flick * fire);
      const rc: V = cold ? lerpV([.3, .72, 1], [.75, .95, 1], bloom) : lerpV([1, .5, .14], [1, .86, .5], bloom);
      this.color(w.rim, rc[0] * rimK, rc[1] * rimK, rc[2] * rimK, 1);
      const auraK = F ? lerp(.16, .62 + .12 * pulse, bloom) : .16 * (cold ? frostI : fireI);
      const ac: V = cold ? [.45, .8, 1] : [1, .62, .25];
      const aw: V = lerpV(ac, [1, .95, .85], .35 * bloom);
      this.color(w.aura, aw[0] * auraK, aw[1] * auraK, aw[2] * auraK, 1);
      // Cages: frost lattice + shards (frost) / Jo's flame tongues (flame); shatter outward on freedom.
      w.cage.forEach((o, k) => {
        const home = w.cageHome[k];
        if (shatter >= 1) { o.enabled = false; return; }
        o.enabled = true;
        const dirx = (home[0] - (cold ? -6.5 : 6.5)) * .5 + (cold ? -1 : 1) * 1.2, h = hash(k + i * 17, 3);
        const fly: V = [dirx * shatter * 2.2, home[1] * .4 * shatter + 5 * shatter * shatter, (1.5 + 3 * h) * shatter];
        const sink = cold ? -.9 * pull * (1 - shatter) : 0;
        let sy = 1 - shatter;
        if (!cold) sy *= (.55 + .45 * fire) * (.9 + .1 * Math.sin(t * (6 + k) + k * 2.1)) * (1 - .25 * heat);
        this.place(o, [home[0] + fly[0], home[1] + sink + fly[1], home[2] + fly[2]], qAxis(shatter * (h - .5) * 3, 0, 0, 1), 1 - .6 * shatter, sy, 1);
      });
      w.cageMat.forEach((m, k) => {
        const kk = (cold ? frostI * (1 - .35 * pull) : fireI * (.85 + .15 * flick)) * (1 - shatter) * (1 + 1.5 * shatter * (1 - shatter));
        // Saturated tints: additive light over the pale robe must add colour, not wash to white/peach.
        const c: V = cold ? (k === 0 ? [.75, .95, 1] : [.35, .7, 1]) : [1, .42, .1];
        this.color(m, c[0] * kk, c[1] * kk, c[2] * kk, 1);
      });
    });

    // Vortices: crystal ribs spin slowly while trapped, joyfully when freed; colours mingle on freedom.
    const spin = t * (F ? .55 : .22) + 2.2 * bloom;
    this.vortex.forEach((v, i) => this.place(v.o, VORTEX[i].base, qMul(v.lean, qAxis((i ? -1 : 1) * spin, 0, 0, 1)), 1, 1, 1));
    const fk = F ? lerp(frostI, 1.05, bloom) : frostI;
    this.color(this.mats.rib, lerp(.85, 1, bloom) * fk, .95 * fk, fk * lerp(1, .9, bloom), 1);
    this.color(this.mats.shard, .9 * fk, .95 * fk, fk, 1);
    this.color(this.mats.fern, .85 * fk, .9 * fk, fk, 1);
    this.color(this.mats.crownCold, fk, fk, fk, 1);
    const hk = (F ? lerp(fireI, 1.05, bloom) : fireI) * (1 + .08 * flick);
    this.color(this.mats.plume, hk, hk * lerp(.92, 1, bloom), hk * lerp(.85, 1, bloom), 1);
    this.color(this.mats.ember, hk, lerp(.85, 1, bloom) * hk, lerp(.8, 1, bloom) * hk, 1);
    this.color(this.mats.crownHot, hk, hk, hk, 1);
    this.flameCards.forEach((c, k) => {
      const sy = (.62 + .38 * fire + .35 * bloom) * (.9 + .1 * Math.sin(t * (5.1 + k * .7) + k));
      this.place(c.o, c.home, null, 1, 1, sy);
    });

    // Barrier: twisting double helix between the women; flares open and dissolves on freedom.
    if (shatter >= 1) this.barrier.enabled = false;
    else {
      this.barrier.enabled = true;
      const r = 1 + 3.2 * shatter, crackFl = crack * (.5 + .5 * Math.sin(t * 31)) * .5;
      this.place(this.barrier, BARRIER_O, qAxis(t * 1.1 + 3 * shatter, 0, 0, 1), r, r, 1 + .45 * shatter);
      const bk = (1 - shatter) * (1 + 1.6 * shatter * (1 - shatter) * 4);
      this.color(this.mats.barCold, (.85 * frostI + crackFl) * bk, (.85 * frostI + crackFl) * bk, (.85 * frostI + crackFl) * bk, 1);
      this.color(this.mats.barHot, (.85 * fireI + crackFl) * bk, (.85 * fireI + crackFl) * bk, (.85 * fireI + crackFl) * bk, 1);
    }

    // Aurora stream: blooms out of the barrier and arches over the spread.
    if (bloom <= .001) this.aurora.enabled = false;
    else {
      this.aurora.enabled = true;
      const sAur = .12 + .88 * bloom;
      this.place(this.aurora, BARRIER_O, qAxis(1.5 * D2R * Math.sin(t * .6), 1, 0, 0), sAur, sAur, sAur * (1 + .03 * Math.sin(t * 1.3)));
      const ak = bloom * (.85 + .15 * Math.sin(t * 1.7));
      this.color(this.mats.auroraBand, ak, ak, ak, 1);
      this.color(this.mats.auroraCore, ak * .9, ak * .9, ak * .9, 1);
      this.color(this.mats.auroraHaze, ak * .35, ak * .35, ak * .35, 1);
    }

    this.updateParticles(t, F, fc, bloom, frostI, fireI, shatter);
  }

  setVisible(v: boolean): void { if (!this.dead) this.root.enabled = v; }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    try { this.root.destroy(); } catch (e) { print("[ElementalSpectacle] cleanup skipped: " + e); }
    this.women = []; this.particles = []; this.vortex = []; this.flameCards = [];
  }

  // ---------------------------------------------------------------- women

  private buildWoman(spec: typeof WOMEN[number], i: number): Woman {
    const pivot = this.child(spec.name + " (spectacle)", this.root);
    let px = smoothOutline(closeNotch(pairs(spec.whole), i));
    let pts: [number, number][] = px.map(p => [PX(p[0]), PY(p[1]) - HINGE_Y]);
    if (signedArea(pts) < 0) { px = px.slice().reverse(); pts = pts.slice().reverse(); }
    const tri = triangulate(pts);
    this.buildFacePatch(spec, i);
    let x0 = 1e9, x1 = -1e9;
    pts.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); });
    const cx = (x0 + x1) / 2, hw = Math.max(1e-3, (x1 - x0) / 2);
    const bend = (x: number): number => BEND * Math.max(0, 1 - Math.pow((x - cx) / hw, 2));
    // Crisp painted panel (opaque, writes depth so light placed behind it is correctly hidden).
    const pan = new MeshAcc();
    pts.forEach((p, k) => { const uv = paintUV(px[k][0], px[k][1]); pan.v(p[0], p[1], bend(p[0]), uv[0], uv[1]); });
    for (let k = 0; k < tri.length; k += 3) pan.tri(tri[k], tri[k + 1], tri[k + 2]);
    const panel = spawn(this.ctx, pivot, spec.name + " panel", pan, this.ctx.atlas, BlendMode.Normal, 2);
    panel.material.mainPass.depthWrite = true;
    // Luminous additive rim (replaces jagged/dark cut edges): starts just inside the cut and fades outward.
    const ring = new MeshAcc(), n = pts.length, inner: number[] = [], outer: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = pts[(k + n - 1) % n], b = pts[(k + 1) % n];
      let nx = b[1] - a[1], ny = -(b[0] - a[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; // outward (CCW)
      // Rim light follows the real figure; along the synthetic notch closure (painted sky) it stays a faint seam.
      const onNotch = notchDist(px[k], i) < 5;
      const p = pts[k], z = bend(p[0]) + .015, wOut = onNotch ? .1 : p[1] < .3 ? RIM_W * .4 : RIM_W;
      inner.push(ring.v(p[0] - nx * .07, p[1] - ny * .07, z, onNotch ? 1 : 0, .5)); // u=1 = black ramp end: no light
      outer.push(ring.v(p[0] + nx * wOut, p[1] + ny * wOut, z, 1, .5));
    }
    for (let k = 0; k < n; k++) { const j = (k + 1) % n; ring.tri(inner[k], outer[k], outer[j]); ring.tri(inner[k], outer[j], inner[j]); }
    const rim = spawn(this.ctx, pivot, spec.name + " rim light", ring, this.tex.rim, BlendMode.Add, 9);
    // Back-light aura (hidden by the panel's depth where it covers, so it only blooms around the silhouette).
    const auraObj = this.child(spec.name + " aura", pivot);
    const au = new MeshAcc();
    // Centred behind the back/hair (away from the spine) so the halo frames the silhouette instead of washing the gap.
    au.plane(cx + (i === 0 ? -2.2 : 2.2), 8, -.35, (x1 - x0) * 1.25, 17, FULL);
    const aura = spawn(this.ctx, auraObj, spec.name + " aura glow", au, this.tex.glow, BlendMode.Add, 8);
    // Cage pieces (separate objects so they can shatter): frost lattice tiles + ice shards / Jo's flame tongues.
    const cage: SceneObject[] = [], cageHome: V[] = [], cageMat: Material[] = [];
    if (i === 0) {
      const lat = this.addMat("lattice", this.tex.lattice);
      const shd = this.addMat("cageShard", this.tex.shard);
      cageMat.push(lat, shd);
      const X0 = PX(36), X1 = PX(352), Y0 = .1, Y1 = PY(338) - HINGE_Y, cols = 3, rows = 2;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const ax = lerp(X0, X1, c / cols), bx = lerp(X0, X1, (c + 1) / cols), ay = lerp(Y0, Y1, r / rows), by = lerp(Y0, Y1, (r + 1) / rows);
        const home: V = [(ax + bx) / 2, (ay + by) / 2, .62];
        const acc = new MeshAcc();
        acc.plane(0, 0, 0, bx - ax, by - ay, { u0: c / cols, u1: (c + 1) / cols, v0: r / rows, v1: (r + 1) / rows });
        cage.push(this.meshObj("frost lattice " + r + c, pivot, acc, lat, 13)); cageHome.push(home);
      }
      const shards = [[-10.6, 3.6, -.12], [-9.1, 4.6, .08], [-7.4, 3.2, -.05], [-5.6, 4.1, .1], [-3.8, 2.8, .16], [-8.2, 2.4, -.3]];
      shards.forEach((sd, k) => {
        const acc = new MeshAcc(), hgt = sd[1];
        tube(acc, sample(3, u => [Math.sin(sd[2]) * hgt * u, hgt * u, 0]), () => .62 + .1 * (k % 2), uvLine, true, [0, 0, 1]);
        cage.push(this.meshObj("ice shard " + k, pivot, acc, shd, 14)); cageHome.push([sd[0], .05, .75]);
      });
    } else {
      const fl = this.addMat("cageFlame", this.ctx.atlas);
      cageMat.push(fl);
      const r = atlasUV(ATLAS_RECTS.flameDrips, 2);
      const cards = [[PX(575), 3.3, 3.6, 0, .42], [PX(700), 4.2, 4.4, .3, .72], [PX(820), 3.4, 3.9, .58, 1], [PX(650), 2.6, 2.4, .62, .95]];
      cards.forEach((cd, k) => {
        const acc = new MeshAcc();
        // Jo's drips flipped: tongue roots (sprite top) at the hem, tips rising; additive drops the dark outline.
        acc.quad([-cd[1] / 2, cd[2], 0], [cd[1] / 2, cd[2], 0], [cd[1] / 2, 0, 0], [-cd[1] / 2, 0, 0],
          { u0: lerp(r.u0, r.u1, cd[3]), u1: lerp(r.u0, r.u1, cd[4]), v0: r.v1, v1: lerp(r.v1, r.v0, .97) });
        cage.push(this.meshObj("flame tongue " + k, pivot, acc, fl, 13 + k % 2)); cageHome.push([cd[0], .02, .6 + .05 * k]);
      });
    }
    return { side: i ? 1 : -1, pivot, panel: panel.material, rim: rim.material, aura: aura.material, auraObj, cage, cageHome, cageMat };
  }

  /**
   * The flat painted head under each standing panel peeks out as a ghost sliver in front of the profile. Cover just
   * that head on the page with Jo's own clean sky (strip between the head and the spine, above the column), so the
   * gap reads as bright painted sky — never a dark hollow, never a double face.
   */
  private buildFacePatch(spec: typeof WOMEN[number], i: number): void {
    const head = spec.layers.find(l => l.key === "head");
    if (!head) return;
    // Grown ~9 px so the painted nose/lips are fully covered, clamped clear of the painted column ball.
    let hp = insetOutline(smoothOutline(pairs(head.pts)), -9).map(p => [i === 0 ? Math.min(p[0], 390) : Math.max(p[0], 510), p[1]] as [number, number]);
    const loc: [number, number][] = hp.map(p => [PX(p[0]), PY(p[1])]);
    if (signedArea(loc) < 0) { hp = hp.slice().reverse(); loc.reverse(); }
    const tri = triangulate(loc);
    const sky = i === 0 ? { x0: 386, x1: 440, y0: 40, y1: 150 } : { x0: 460, x1: 514, y0: 40, y1: 150 };
    let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
    hp.forEach(p => { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); by0 = Math.min(by0, p[1]); by1 = Math.max(by1, p[1]); });
    const acc = new MeshAcc();
    hp.forEach(p => {
      const uv = paintUV(lerp(sky.x0, sky.x1, (p[0] - bx0) / (bx1 - bx0)), lerp(sky.y0, sky.y1, (p[1] - by0) / (by1 - by0)));
      acc.v(PX(p[0]), PY(p[1]), .05, uv[0], uv[1]);
    });
    for (let k = 0; k < tri.length; k += 3) acc.tri(tri[k], tri[k + 1], tri[k + 2]);
    spawn(this.ctx, this.root, spec.name + " lifted-head sky", acc, this.ctx.atlas, BlendMode.Normal, 1);
  }

  // ---------------------------------------------------------------- elemental structures

  private buildVortices(): void {
    const rib = this.addMat("rib", this.tex.cold), shard = this.addMat("shard", this.tex.shard);
    const plume = this.addMat("plume", this.tex.flame), ember = this.addMat("ember", this.tex.hot);
    VORTEX.forEach((vx, i) => {
      const dir = norm(sub(vx.top, vx.base)), H = len(sub(vx.top, vx.base));
      const o = this.child(i ? "Flame vortex" : "Frost vortex", this.root);
      const lean = qFromTo([0, 0, 1], dir) as Q;
      const p1 = norm(cross(dir, [0, 1, 0])), p2 = cross(dir, p1);
      this.vortex.push({ o, lean, dir, p1, p2 });
      if (i === 0) {
        // Spiralling crystal-ice ribs with shard barbs.
        const ribs = new MeshAcc(), barbs = new MeshAcc();
        for (let k = 0; k < 6; k++) {
          const ph = k * Math.PI * 2 / 6, turns = 1.15 + .12 * (k % 3), hk = H * (.78 + .22 * hash(k, 1));
          const at = (s: number): V => { const r = .55 + 2.5 * Math.pow(s, .85), a = ph + turns * Math.PI * 2 * s; return [Math.cos(a) * r, Math.sin(a) * r, hk * s]; };
          tube(ribs, sample(26, at), s => .34 * (1 - .65 * s) + .05, uvLine, true, [0, 0, 1]);
          for (const s of [.34, .62, .9]) {
            const p = at(s), out = norm(add(sub(at(s + .03), p), sc(norm([p[0], p[1], 0]), .12))), l = .45 + .25 * s;
            tube(barbs, [p, add(p, sc(out, l * .5)), add(p, sc(out, l))], () => .3, uvLine, true, [0, 0, 1]);
          }
        }
        this.meshObj("ice ribs", o, ribs, rib, 16);
        this.meshObj("ice rib shards", o, barbs, shard, 17);
      } else {
        // Sculpted fire plumes twisting up, wrapped in an ember helix.
        const pl = new MeshAcc(), em = new MeshAcc();
        for (let k = 0; k < 5; k++) {
          const ph = k * Math.PI * 2 / 5, hk = H * (.62 + .3 * hash(k, 9));
          const path = sample(10, s => { const r = .7 + 1.5 * s, a = ph - .85 * Math.PI * s; return [Math.cos(a) * r, Math.sin(a) * r, hk * s]; });
          tube(pl, path, () => 2.3 + .4 * hash(k, 4), uvLine, true, [0, 0, 1]);
        }
        for (let k = 0; k < 4; k++) {
          const ph = k * Math.PI / 2, hk = H * (.85 + .15 * hash(k, 2));
          tube(em, sample(26, s => { const r = .9 + 2.2 * Math.pow(s, .9), a = ph - 1.3 * Math.PI * 2 * s; return [Math.cos(a) * r, Math.sin(a) * r, hk * s]; }),
            s => .26 * (1 - .6 * s) + .04, uvLine, true, [0, 0, 1]);
        }
        this.meshObj("fire plumes", o, pl, plume, 18);
        this.meshObj("ember helix", o, em, ember, 19);
      }
    });
    // Ground flames at the right page edge (Jo-style tongues glowing, rooted at the book).
    const fcards = [[11.2, -6.6, 3.2, 4.8], [12.4, -3.6, 2.6, 4.0], [12.6, 1.2, 2.4, 3.4]];
    fcards.forEach((c, k) => {
      const acc = new MeshAcc();
      tube(acc, sample(4, s => [0, 0, c[3] * s]), () => c[2], uvLine, true, [0, -.6, .3]);
      const o = this.meshObj("edge flame " + k, this.root, acc, this.mats.plume, 18);
      this.flameCards.push({ o, home: [c[0], c[1], .05], h: c[3] });
    });
  }

  private buildFerns(): void {
    const fern = this.addMat("fern", this.tex.fern), acc = new MeshAcc();
    // Two sprays rooted on the frost page's outer edge, fanning up and outward behind the hair.
    const sprays: [V, number][] = [[[-11.0, -6.6, .05], 4], [[-11.6, -2.2, .05], 3]];
    sprays.forEach(([b, cnt], si) => {
      for (let k = 0; k < cnt; k++) {
        const a = .1 - .55 * k / Math.max(1, cnt - 1), l = (si ? 2.8 : 3.4) + .8 * hash(k + si * 5, 7);
        const d = norm([Math.sin(a) * .7, .5, Math.cos(a)]);
        const curl: V = [-.25, .2, -.05];
        tube(acc, sample(6, s => add(add(b, sc(d, l * s)), sc(curl, 1.1 * s * s))), () => 1.25, uvLine, false);
      }
    });
    this.meshObj("frost fern sprays", this.root, acc, fern, 15);
  }

  private buildCrowns(): void {
    const cold = this.addMat("crownCold", this.tex.cold), hot = this.addMat("crownHot", this.tex.hot);
    for (let side = 0; side < 2; side++) {
      const acc = new MeshAcc(), m = side ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const p0: V = [m * (10.4 - .3 * k), 3.2 + .4 * k, 9.0 + .3 * k], p1: V = [m * (7.6 - k), 7.8 + .6 * k, 12.2 - .7 * k];
        const p2: V = [m * (1.9 + 1.5 * k), 7.8 + .5 * k, 9.4 - .9 * k];
        tube(acc, sample(22, s => bez(p0, p1, p2, s)), s => .3 * (1 - .7 * s) + .05, uvLine, true);
      }
      this.meshObj(side ? "ember crown" : "frost crown", this.root, acc, side ? hot : cold, 20);
    }
  }

  private buildBarrier(): SceneObject {
    const o = this.child("Elemental barrier", this.root);
    const c = this.addMat("barCold", this.tex.cold), h = this.addMat("barHot", this.tex.hot);
    for (let k = 0; k < 2; k++) {
      const acc = new MeshAcc();
      tube(acc, sample(40, s => { const a = k * Math.PI + s * Math.PI * 2 * 2.4, r = .72 - .14 * s; return [Math.cos(a) * r, Math.sin(a) * r, 8.2 * s]; }),
        s => .46 - .16 * s, uvLine, true);
      this.meshObj(k ? "barrier flame strand" : "barrier frost strand", o, acc, k ? h : c, 21);
    }
    return o;
  }

  private buildAurora(): SceneObject {
    const o = this.child("Aurora stream", this.root);
    const band = this.addMat("auroraBand", this.tex.aurora), core = this.addMat("auroraCore", this.tex.aurora);
    const haze = this.addMat("auroraHaze", this.tex.aurora);
    const rel = (p: V): V => sub(p, BARRIER_O);
    const layers: [Material, number, number, number][] = [[haze, 4.6, .9, 22], [band, 2.6, 0, 23], [core, .8, -.35, 24]];
    layers.forEach(([m, w, dy, order]) => {
      const acc = new MeshAcc();
      tube(acc, sample(40, s => rel(add(archAt(s), [0, dy, 0]))), s => w * (.55 + .45 * Math.sin(Math.PI * s)), uvLine, false);
      this.meshObj("aurora layer " + order, o, acc, m, order);
    });
    o.enabled = false;
    return o;
  }

  // ---------------------------------------------------------------- particles

  private buildParticles(): void {
    const card = (r: UVRect): RenderMesh => { const a = new MeshAcc(); a.plane(0, 0, 0, 1, 1, r); return commitMesh(a).getMesh(); };
    const starM = card(FULL), petalM = card(FULL);
    const gemA = card(atlasUV(ATLAS_RECTS.iceIntact, 3)), gemB = card(atlasUV(ATLAS_RECTS.iceCracked, 3));
    const gemMat = this.addMat("gem", this.ctx.atlas), sparkMat = this.addMat("spark", this.tex.star);
    const glintMat = this.addMat("glint", this.tex.star), coldPetal = this.addMat("petalCold", this.tex.petal);
    const hotPetal = this.addMat("petalHot", this.tex.petal);
    const make = (name: string, mesh: RenderMesh, mat: Material, kind: number, count: number, order: number): void => {
      for (let i = 0; i < count; i++) {
        const o = this.child(name + " " + i, this.root);
        const v = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
        v.mesh = mesh; v.mainMaterial = mat; v.setRenderOrder(order);
        this.particles.push({ o, kind, seed: hash(i + kind * 31, 5), i });
      }
    };
    make("ice gem", gemA, gemMat, 0, 7, 25);
    make("cracked ice gem", gemB, gemMat, 0, 5, 25);
    make("spark", starM, sparkMat, 1, 16, 26);
    make("glint", starM, glintMat, 2, 8, 27);
    make("frost petal", petalM, coldPetal, 3, 12, 26);
    make("flame petal", petalM, hotPetal, 4, 12, 26);
    this.color(gemMat, .5, .78, 1, 1); // keep Jo's ice gems crystal-blue instead of blowing out to white
  }

  private vortexPoint(i: number, z: number, a: number, r: number): V {
    const v = this.vortex[i];
    return add(add(VORTEX[i].base, sc(v.dir, z)), add(sc(v.p1, Math.cos(a) * r), sc(v.p2, Math.sin(a) * r)));
  }

  private updateParticles(t: number, F: boolean, fc: number, bloom: number, frostI: number, fireI: number, shatter: number): void {
    const H = 10;
    this.color(this.mats.spark, fireI, .72 * fireI, .32 * fireI, 1);
    this.color(this.mats.glint, .9, .97, 1, 1);
    const pk = bloom;
    this.color(this.mats.petalCold, .45 * pk, .85 * pk, 1 * pk, 1);
    this.color(this.mats.petalHot, 1 * pk, .7 * pk, .28 * pk, 1);
    for (const p of this.particles) {
      const sd = p.seed, i = p.i;
      let pos: V, size: number, spin = t * (.6 + sd) + sd * 6;
      // Trapped choreography.
      let trapped: V, tSize: number;
      if (p.kind === 0) { // ice diamonds drifting down the frost vortex
        const ph = frac(sd + t * .045), z = H * (1 - ph);
        trapped = this.vortexPoint(0, z, sd * 9 + t * .35, 1.6 + 2.2 * hash(i, 2));
        tSize = (.55 + .35 * hash(i, 3)) * Math.sin(Math.PI * ph) * frostI;
      } else if (p.kind === 1) { // sparks rising through the flame vortex
        const ph = frac(sd + t * .14), z = H * 1.05 * ph;
        trapped = this.vortexPoint(1, z, sd * 9 - t * .9 - ph * 3, .8 + 2.4 * ph);
        tSize = (.35 + .3 * hash(i, 3)) * Math.sin(Math.PI * ph) * fireI;
      } else if (p.kind === 2) { // glints on crown tips + barrier clash
        if (i < 4) {
          const m = i % 2 ? 1 : -1, k = (i >> 1);
          trapped = [m * (1.9 + 1.5 * k), 8.6 + .5 * k, 10.2 - .9 * k];
        } else trapped = add(BARRIER_O, [.5 * Math.cos(t * 3 + i), .5 * Math.sin(t * 3 + i), 1.5 + 6.5 * hash(i, 8) + .4 * Math.sin(t * 2 + i)]);
        tSize = (i < 4 ? .9 : .7) * Math.pow(.5 + .5 * Math.sin(t * (2.2 + sd * 2) + sd * 7), 3) * (i < 4 ? 1 : 1 - shatter);
      } else { trapped = HANDS; tSize = 0; }
      // Freed choreography: everything streams along the aurora arch, frost left->right, flame right->left (mingling),
      // a fountain of petals rises from the joined hands into the crest.
      let free: V = trapped, fSize = 0;
      if (F) {
        const dirSign = (p.kind === 0 || p.kind === 3) ? 1 : -1;
        if ((p.kind === 3 || p.kind === 4) && i % 3 === 0) {
          const ph = frac(sd + t * .16), c = add(lerpV(HANDS, archAt(.5), ph), [0, 0, 0]);
          const a = t * 2.4 + sd * 9;
          free = add(c, [Math.cos(a) * .35 * (1 - ph), Math.sin(a) * .35, 0]);
          fSize = .55 * Math.sin(Math.PI * ph);
        } else {
          const ph = frac(sd + t * (.06 + .02 * hash(i, 4))), s = dirSign > 0 ? ph : 1 - ph, c = archAt(s);
          const a = t * 1.8 + sd * 12 + s * 9, r = (p.kind === 2 ? .2 : .9) + .5 * hash(i, 6);
          free = add(c, [0, Math.cos(a) * r, Math.sin(a) * r]);
          fSize = (p.kind === 0 ? .7 : p.kind === 1 ? .45 : p.kind === 2 ? .8 * Math.pow(.5 + .5 * Math.sin(t * 3 + i), 2) : .75) * Math.sin(Math.PI * ph);
        }
      }
      const k = F ? smooth((fc - .7 - sd * .9) / 1.6) : 0;
      pos = lerpV(trapped, free, k);
      size = lerp(tSize, fSize, k);
      if (p.kind >= 3) spin = Math.atan2(free[2] - trapped[2], 1) + t * .8 + sd * 4;
      if (size < .01) { p.o.enabled = false; continue; }
      p.o.enabled = true;
      const elong = p.kind >= 3 ? 1.9 : 1;
      this.place(p.o, pos, qMul(qAxis(FACE_TILT, 1, 0, 0), qAxis(spin, 0, 0, 1)) as Q, size * elong, size, size);
    }
  }

  // ---------------------------------------------------------------- Lens plumbing

  private child(name: string, parent: SceneObject): SceneObject {
    const o = global.scene.createSceneObject(name);
    o.setParent(parent);
    o.layer = parent.layer;
    return o;
  }
  private addMat(key: string, tex: Texture): Material {
    const m = this.ctx.material.clone(), p = m.mainPass;
    p.baseTex = tex; p.baseColor = new vec4(1, 1, 1, 1); p.blendMode = BlendMode.Add;
    p.depthWrite = false; p.depthTest = true; p.twoSided = true;
    this.mats[key] = m;
    return m;
  }
  private meshObj(name: string, parent: SceneObject, acc: MeshAcc, mat: Material, order: number): SceneObject {
    const o = this.child(name, parent);
    const v = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    v.mesh = commitMesh(acc).getMesh(); v.mainMaterial = mat; v.setRenderOrder(order);
    return o;
  }
  private place(o: SceneObject, p: V, r: Q | null, sx: number, sy: number, sz: number): void {
    const tr = o.getTransform();
    this.v3.x = p[0]; this.v3.y = p[1]; this.v3.z = p[2]; tr.setLocalPosition(this.v3);
    if (r) { this.q.w = r[0]; this.q.x = r[1]; this.q.y = r[2]; this.q.z = r[3]; tr.setLocalRotation(this.q); }
    this.v3.x = sx; this.v3.y = sy; this.v3.z = sz; tr.setLocalScale(this.v3);
  }
  private color(m: Material, r: number, gg: number, b: number, a: number): void {
    this.c4.x = r; this.c4.y = gg; this.c4.z = b; this.c4.w = a; m.mainPass.baseColor = this.c4;
  }
}

/**
 * The standing panel must hide its own flat painted original. The baseline silhouettes have a concave notch between
 * chin and reaching hand; seen from the reader that notch exposes the flat painted face below (a ghost double).
 * Closing it (chin -> top of the hand, keeping Jo's painted sky/column inside the card) removes the ghost without
 * any dark hollow on the page.
 */
const NOTCH = [[[347, 225], [397, 307]], [[485, 302], [556, 231]]];
function notchDist(p: [number, number], i: number): number {
  const [a, b] = NOTCH[i], dx = b[0] - a[0], dy = b[1] - a[1];
  const t = clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
function closeNotch(pts: [number, number][], i: number): [number, number][] {
  const keys = NOTCH[i];
  const find = (k: number[]): number => pts.findIndex(p => p[0] === k[0] && p[1] === k[1]);
  const a = find(keys[0]), b = find(keys[1]);
  if (a < 0 || b < 0 || b <= a + 1) return pts;
  const mid: [number, number][] = [];
  for (let k = 1; k < 6; k++) mid.push([lerp(keys[0][0], keys[1][0], k / 6), lerp(keys[0][1], keys[1][1], k / 6)]);
  return pts.slice(0, a + 1).concat(mid, pts.slice(b));
}

function idle(): FF3DState {
  return { t: 0, valve: 0, tilt: 0, heat: 0, flow: 0, fire: 1, frost: 1, crack: 0, crackStage: 0, melt: 0, water: 0,
    icicles: 0, calm: false, icePull: 0, freed: false };
}

export const elementalSpectacleSkin: FF3DSkin = {
  id: "elemental-spectacle",
  name: "Elemental Spectacle",
  tagline: "Luminous frost-lattice and fire-plume vortices frame the women; freedom blooms into an aurora over the spread",
  build(ctx: FF3DContext): FF3DModule[] {
    return [new ElementalSpectacle({ ...ctx, material: ctx.material.clone() })];
  },
};
export default elementalSpectacleSkin;
