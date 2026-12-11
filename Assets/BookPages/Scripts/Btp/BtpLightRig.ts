/**
 * BtpLightRig — plain TS helper (not a @component).
 *
 * Owns: the "Daylight inside the object" palette, per-spread warm-sun / cool-moon light
 * profiles (crossfaded 0.8 s), subtle glow accents and 24 pooled atmospheric motes whose
 * colour and motion flip across the book spine, plus negative-shadow pools.
 * Built only from glow meshes (additive-safe); no scene lights are created.
 * Must not: read input or touch UI.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { BOOK_W, BOOK_H, SPINE_X } from "./BtpBookFrame";
import type { Level } from "./BtpEngine";
import { dim, forgetGlow, glowMaterial, meshObject, setGlow, unitCylinder, unitQuad, unitRing, unitSphere } from "./BtpPrims";

const hex = (r: number, g: number, b: number, a = 1): vec4 => new vec4(r / 255, g / 255, b / 255, a);

export const PALETTE = {
  GESSO: hex(0xf3, 0xed, 0xe1),
  INK: hex(0x1f, 0x2a, 0x33),
  MAGRITTE_SKY: hex(0x9c, 0xc4, 0xe6),
  GILT: hex(0xd9, 0xb2, 0x7a),
  VERMILION: hex(0xc8, 0x45, 0x2f),
  NIGHT_ULTRAMARINE: hex(0x1b, 0x25, 0x50),
  WARM_SUN: hex(0xff, 0xe3, 0xb0),
  COOL_MOON: hex(0x9c, 0xc4, 0xe6),
};

export const ART_BRIGHTNESS = 0.62;

/** Lift a 0..1 brightness so painted art reads on an additive display. */
export function liftBrightness(v: number): number {
  const c = Math.max(0, Math.min(1, v));
  return 0.16 + 0.84 * Math.pow(c, 0.8);
}

export interface SpreadLightProfile {
  sun: vec4;
  moon: vec4;
  sunIntensity: number;
  moonIntensity: number;
  /** Sun direction on the page, radians from book -x (0 = from the left edge). */
  sunAngle: number;
  /** Mote brightness. */
  moteGain: number;
}

const prof = (sun: vec4, moon: vec4, si: number, mi: number, ang: number, mg: number): SpreadLightProfile => ({
  sun: sun,
  moon: moon,
  sunIntensity: si,
  moonIntensity: mi,
  sunAngle: ang,
  moteGain: mg,
});

export const SPREAD_LIGHTS: Record<Level, SpreadLightProfile> = {
  0: prof(PALETTE.WARM_SUN, PALETTE.COOL_MOON, 0.55, 0.4, 0.5, 0.5),
  1: prof(hex(0xff, 0xd8, 0x98), hex(0x8a, 0xb4, 0xdc), 0.6, 0.45, 0.35, 0.55),
  2: prof(hex(0xff, 0xdd, 0xa6), PALETTE.COOL_MOON, 0.5, 0.5, 0.65, 0.5),
  3: prof(hex(0xff, 0xcf, 0x90), hex(0x7f, 0xa4, 0xd8), 0.65, 0.5, 0.25, 0.6),
  4: prof(PALETTE.WARM_SUN, hex(0xb4, 0xd2, 0xee), 0.7, 0.55, 0.5, 0.65),
};

const FADE_S = 0.8;
const MOTE_COUNT = 24;

interface Mote {
  obj: SceneObject;
  tr: Transform;
  mat: Material | null;
  seed: number;
  x: number;
  y: number;
  h: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerpV = (a: vec4, b: vec4, t: number): vec4 => new vec4(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t), 1);
const fract = (v: number): number => v - Math.floor(v);

export class BtpLightRig {
  private root: SceneObject;
  private glowBase: Material | null;
  private from: SpreadLightProfile;
  private to: SpreadLightProfile;
  private t = 1;
  private level: Level = 0;
  private motes: Mote[] = [];
  private sunMat: Material | null;
  private moonMat: Material | null;
  private sunTr: Transform;
  private moonTr: Transform;
  private mats: (Material | null)[] = [];
  private visible = true;
  private shown = true;
  private lastTime = 0;

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.glowBase = glowBase;
    this.root = global.scene.createSceneObject("BtpLightRig");
    this.root.setParent(parent);
    this.from = SPREAD_LIGHTS[0];
    this.to = SPREAD_LIGHTS[0];
    this.sunMat = glowMaterial(glowBase, new vec4(0, 0, 0, 1));
    this.moonMat = glowMaterial(glowBase, new vec4(0, 0, 0, 1));
    this.mats.push(this.sunMat, this.moonMat);
    this.sunTr = meshObject("SunRim", this.root, unitQuad(), this.sunMat).getTransform();
    this.moonTr = meshObject("MoonRim", this.root, unitQuad(), this.moonMat).getTransform();
    for (let i = 0; i < MOTE_COUNT; i++) {
      const m = glowMaterial(glowBase, new vec4(0, 0, 0, 1));
      this.mats.push(m);
      const obj = meshObject("Mote" + i, this.root, unitSphere(), m);
      this.motes.push({ obj: obj, tr: obj.getTransform(), mat: m, seed: fract(Math.sin(i * 12.9898) * 43758.5453), x: 0, y: 0, h: 0 });
    }
  }

  setLevel(level: Level, immediate = false): void {
    if (level === this.level && this.t >= 1) return;
    const next = SPREAD_LIGHTS[level];
    if (!next) return; // unknown level: keep the current light
    this.from = this.t >= 1 ? this.to : this.current();
    this.level = level;
    this.to = next;
    this.t = immediate ? 1 : 0;
  }

  private current(): SpreadLightProfile {
    const k = Math.min(1, Math.max(0, this.t));
    const a = this.from;
    const b = this.to;
    if (k >= 1) return b;
    return {
      sun: lerpV(a.sun, b.sun, k),
      moon: lerpV(a.moon, b.moon, k),
      sunIntensity: lerp(a.sunIntensity, b.sunIntensity, k),
      moonIntensity: lerp(a.moonIntensity, b.moonIntensity, k),
      sunAngle: lerp(a.sunAngle, b.sunAngle, k),
      moteGain: lerp(a.moteGain, b.moteGain, k),
    };
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.shown = on;
    this.root.enabled = on;
  }

  update(dt: number, frame: BtpBookFrame | null, danger = 0, time = 0): void {
    if (!(dt >= 0) || dt > 0.5) dt = 0;
    if (!(time >= 0)) time = this.lastTime;
    this.lastTime = time;
    if (!(danger >= 0)) danger = 0;
    if (this.t < 1) this.t = Math.min(1, this.t + dt / FADE_S);
    // No valid page: hide the rig instead of leaving it at stale positions.
    const want = !!frame && frame.valid && this.visible;
    if (want !== this.shown) {
      this.shown = want;
      this.root.enabled = want;
    }
    if (!frame || !want) return;
    const p = this.current();
    const pulse = 1 + 0.08 * Math.sin(time * 1.3);
    // Danger bleeds the sun toward vermilion.
    const sun = lerpV(p.sun, PALETTE.VERMILION, Math.max(0, Math.min(1, danger)) * 0.5);
    const rot = frame.flatRot;
    const cmX = frame.cmPerUnitX;
    const cmY = frame.cmPerUnitY;
    // Rim accents: a long soft strip along each outer edge, brighter toward the light.
    const place = (tr: Transform, bx: number, w: number, mat: Material | null, c: vec4, k: number) => {
      tr.setWorldPosition(frame.toWorld(bx, BOOK_H * 0.5, 0.08 * frame.propScale));
      tr.setWorldRotation(rot);
      tr.setWorldScale(new vec3(w * cmX, 1, BOOK_H * cmY * 0.96));
      setGlow(mat, dim(c, k));
    };
    const sa = Math.cos(p.sunAngle);
    place(this.sunTr, 34, 60, this.sunMat, sun, 0.22 * p.sunIntensity * pulse * (0.6 + 0.4 * sa));
    place(this.moonTr, BOOK_W - 34, 60, this.moonMat, p.moon, 0.2 * p.moonIntensity);

    for (const m of this.motes) {
      const left = m.seed < 0.5;
      const sp = 0.012 + 0.02 * m.seed;
      const ph = fract(time * sp + m.seed * 7.3);
      let x: number;
      let y: number;
      let h: number;
      if (left) {
        // Warm: motes rise slowly through sunbeams.
        x = 30 + (SPINE_X - 70) * fract(m.seed * 3.7 * 2) + 14 * Math.sin(time * 0.6 + m.seed * 20);
        y = BOOK_H * (1 - ph);
        h = 1 + 4 * ph;
      } else {
        // Cool: motes drift sideways and sink, a night lull.
        x = SPINE_X + 40 + (BOOK_W - SPINE_X - 80) * fract(m.seed * 5.1 * 2) + 20 * Math.sin(time * 0.4 + m.seed * 11);
        y = BOOK_H * fract(m.seed * 9.7) + 18 * Math.cos(time * 0.5 + m.seed * 9);
        h = 4 - 3.5 * ph;
      }
      m.x = x;
      m.y = y;
      m.h = h;
      const base = left ? sun : p.moon;
      const edge = Math.sin(Math.PI * ph);
      const twinkle = 0.6 + 0.4 * Math.sin(time * (1.5 + m.seed * 3) + m.seed * 30);
      m.tr.setWorldPosition(frame.toWorld(x, y, h * frame.propScale));
      m.tr.setWorldScale(vec3.one().uniformScale((0.3 + 0.3 * m.seed) * frame.propScale));
      setGlow(m.mat, dim(base, 1.1 * p.moteGain * edge * twinkle));
    }
  }

  /**
   * A luminous gesso pool with an unlit dark hole offset toward the warm sun (left):
   * the shadow drawn as absence of light. Radius in cm; returns the pool's root object.
   */
  createNegativeShadow(parent: SceneObject, name: string, radiusCm: number, level: Level): SceneObject {
    const root = global.scene.createSceneObject(name);
    root.setParent(parent);
    const pr = SPREAD_LIGHTS[level];
    const pool = glowMaterial(this.glowBase, dim(PALETTE.GESSO, 0.22));
    const halo = glowMaterial(this.glowBase, dim(pr.sun, 0.08));
    this.mats.push(pool, halo);
    // Soft halo disc, centred.
    const haloObj = meshObject(name + "Halo", root, unitCylinder(), halo);
    haloObj.getTransform().setLocalScale(new vec3(radiusCm * 2.6, 0.02, radiusCm * 2.6));
    // Gesso ring around an unlit hole (the ring's inner radius is left dark), offset toward the sun.
    const ringObj = meshObject(name + "Pool", root, unitRing(), pool);
    const off = -Math.cos(pr.sunAngle) * radiusCm * 0.35;
    ringObj.getTransform().setLocalPosition(new vec3(off, 0.03, radiusCm * 0.1));
    ringObj.getTransform().setLocalScale(new vec3(radiusCm * 2, 1, radiusCm * 1.6));
    return root;
  }

  destroy(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats.length = 0;
    this.motes.length = 0;
    try {
      this.root.destroy();
    } catch (e) {
      // already gone
    }
  }
}
