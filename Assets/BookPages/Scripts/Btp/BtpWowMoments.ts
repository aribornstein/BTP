/**
 * BtpWowMoments: one ~3.6 s procedural Magritte "wow" beat per spread, played on the solve.
 * Built only from BtpPrims meshes + cloned glow materials (no custom shaders). Purely visual:
 * it never reads input, and every piece scales and fades to nothing by the end, so it settles
 * on its own. Offsets are in "page cm" (x across, y up from the page, z down the page) times
 * propScale. The Specs display is additive: dark = invisible, so every piece is made of light
 * (warm sun, cool moon) and fades by dimming its glow as well as by scaling.
 */
import type { BtpBookFrame } from "./BtpBookFrame";
import { forgetGlow, glowMaterial, meshObject, setGlowK, unitCylinder, unitRing, unitSphere } from "./BtpPrims";

const DUR = 3.6; // long enough to read, short enough to stay a beat
const MAX_DT = 0.1; // a frame hitch must not skip the beat

type Fn = (t: number) => vec3; // t 0..1 -> offset (page cm)
interface Part {
  obj: SceneObject;
  mat: Material;
  color: vec4;
  size: vec3; // page cm
  at: Fn;
  t0: number; // start fraction
  t1: number; // end fraction
}

function v(x: number, y: number, z: number): vec3 {
  return new vec3(x, y, z);
}
function ease(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

export class BtpWowMoments {
  private parts: Part[] = [];
  private t = -1;
  private center = new vec3(0, 0, 0);
  private across = new vec3(1, 0, 0);
  private up = new vec3(0, 1, 0);
  private down = new vec3(0, 0, 1);
  private S = 1;
  private rot: quat = quat.quatIdentity();
  private pos = new vec3(0, 0, 0); // scratch, reused every frame
  private scl = new vec3(1, 1, 1);
  private sphere: RenderMesh | null = null;
  private cyl: RenderMesh | null = null;
  private ring: RenderMesh | null = null;

  private bookRoot: SceneObject;
  private glowBase: Material | null;

  constructor(bookRoot: SceneObject, glowBase: Material | null = null) {
    this.bookRoot = bookRoot;
    this.glowBase = glowBase;
  }

  /** Starts the beat for a spread (0..4); pass the book frame so it lands on the page. */
  trigger(level: number, f?: BtpBookFrame): void {
    this.clear();
    // No valid frame (or no glow material) = no page to land on: never spawn at the world origin.
    if (!f || !f.valid || !this.glowBase) return;
    const across = f.across.length > 1e-6 ? f.across.normalize() : null;
    const up = f.normal.length > 1e-6 ? f.normal.normalize() : null;
    const down = f.down.length > 1e-6 ? f.down.normalize() : null;
    if (!across || !up || !down || !(f.propScale > 0) || !isFinite(f.propScale)) return;
    this.center = f.center;
    this.across = across;
    this.up = up;
    this.down = down;
    this.S = f.propScale;
    // Local axes of every part: x across the spread, y off the page, z down the page.
    this.rot = quat.lookAt(down, up);
    this.sphere = this.sphere || unitSphere();
    this.cyl = this.cyl || unitCylinder();
    this.ring = this.ring || unitRing();
    if (level === 0) this.apples();
    else if (level === 1) this.mirror();
    else if (level === 2) this.bloom();
    else if (level === 3) this.doves();
    else this.daySky();
    this.t = 0;
    this.update(0);
  }

  private add(name: string, mesh: RenderMesh | null, color: vec4, size: vec3, at: Fn, t0 = 0, t1 = 1): void {
    if (!mesh) return;
    const mat = glowMaterial(this.glowBase, color);
    if (!mat) return; // a mesh without a material renders as the engine default, not as glow
    const obj = meshObject("Wow_" + name, this.bookRoot, mesh, mat);
    obj.enabled = false;
    obj.getTransform().setWorldRotation(this.rot);
    this.parts.push({ obj, mat, color, size, at, t0, t1 });
  }

  // Level 0: five glossy green apples rise and drift in a slow buoyant arc.
  private apples(): void {
    for (let i = 0; i < 5; i++) {
      const x0 = (i - 2) * 5;
      const ph = i * 0.9;
      const g = new vec4(0.35, 0.75, 0.25, 1);
      this.add("Apple" + i, this.sphere, g, v(2.6, 2.4, 2.6), (u) => v(x0 + Math.sin(u * 3 + ph) * 1.5 * u, 3 + 9 * ease(u) + Math.sin(u * Math.PI) * 2, Math.cos(u * 2 + ph) * 2), i * 0.06, 1);
      this.add("Stem" + i, this.cyl, new vec4(0.6, 0.4, 0.2, 1), v(0.2, 1, 0.2), (u) => v(x0 + Math.sin(u * 3 + ph) * 1.5 * u, 4.4 + 9 * ease(u) + Math.sin(u * Math.PI) * 2, Math.cos(u * 2 + ph) * 2), i * 0.06, 1);
    }
  }

  // Level 1: a floating bowler-hatted figure seen from behind, lit cool, over a warm brass mirror pool.
  // (Additive display: black is invisible, so the silhouette is made of pale moonlight.)
  private mirror(): void {
    const moon = new vec4(0.5, 0.62, 0.95, 1);
    const p: Fn = (u) => v(0, 7 + 2 * ease(u / 0.4), 0);
    // The ring lies flat on the page (its mesh faces local +Y), so it is wide in x and z, thin in y.
    this.add("Halo", this.ring, new vec4(1.0, 0.76, 0.4, 1), v(13, 1, 13), () => v(0, 0.8, 0), 0, 1);
    this.add("Head", this.sphere, moon, v(4.2, 5, 4), (u) => p(u).add(v(0, -1, 0)), 0.05, 1);
    this.add("Shoulders", this.sphere, moon, v(7, 2.6, 3.4), (u) => p(u).add(v(0, -4.6, 0)), 0.05, 1);
    this.add("Brim", this.cyl, moon, v(6.4, 0.3, 6.4), (u) => p(u).add(v(0, 1.6, 0)), 0.1, 1);
    this.add("Crown", this.sphere, moon, v(4, 2.6, 4), (u) => p(u).add(v(0, 2.6, 0)), 0.1, 1);
  }

  // Level 2: frost crystals bloom outward into layered warm flowers along the divide.
  private bloom(): void {
    for (let i = 0; i < 6; i++) {
      const z = (i - 2.5) * 4;
      const warm = i % 2 === 0;
      for (let k = 0; k < 3; k++) {
        const col = k === 0 ? new vec4(0.75, 0.92, 1, 1) : k === 1 ? new vec4(1, 0.62, 0.3, 1) : new vec4(1, 0.85, 0.45, 1);
        const sz = (3.4 - k * 1.0) * (warm ? 1 : 0.85);
        this.add("Flower" + i + "_" + k, this.sphere, col, v(sz, 0.5 + k * 0.2, sz), (u) => v(Math.sin(u * 5 + i) * 0.4 + (k - 1) * 0.3, 0.8 + k * 0.4 + 2.5 * ease(u * 1.5), z), 0.05 * i + 0.12 * k, 1);
      }
      this.add("Stalk" + i, this.cyl, new vec4(0.3, 0.7, 0.35, 1), v(0.25, 2.4, 0.25), (u) => v(0, 1 + 0.4 * ease(u), z), 0.05 * i, 1);
    }
  }

  // Level 3: grey smoke puffs rise and turn into five white doves spiralling upward.
  private doves(): void {
    for (let i = 0; i < 5; i++) {
      const a0 = (i / 5) * Math.PI * 2;
      const grey = new vec4(0.6, 0.6, 0.64, 1);
      const white = new vec4(1, 1, 1, 1);
      this.add("Puff" + i, this.sphere, grey, v(3, 2.4, 3), (u) => v(Math.cos(a0) * 3 * u, 2 + 7 * u, Math.sin(a0) * 3 * u), 0.0, 0.45);
      const dp: Fn = (u) => {
        const r = 4 + 2 * u, a = a0 + u * 5;
        return v(Math.cos(a) * r, 8 + 10 * u, Math.sin(a) * r);
      };
      this.add("Dove" + i, this.sphere, white, v(3, 1.4, 1.6), dp, 0.4, 1);
      this.add("Wing" + i, this.sphere, white, v(0.8, 0.4, 4.4), (u) => dp(u).add(v(0, 0.5 * Math.sin(u * 40 + i), 0)), 0.4, 1);
    }
  }

  // Level 4: a faint daytime sky hangs above the lamp and house (quiet cool shapes), then settles.
  private daySky(): void {
    // Deliberately dim: additive sky over the page must tint, not wash out the spread.
    this.add("DaySky", this.sphere, new vec4(0.2, 0.3, 0.4, 1), v(26, 3, 16), (u) => v(0, 13 - 2 * u, 0), 0, 1);
    this.add("Sun", this.sphere, new vec4(1, 0.9, 0.6, 1), v(4, 1.5, 4), () => v(8, 15, -1), 0.05, 0.9);
    this.add("Lamp", this.sphere, new vec4(1, 0.78, 0.4, 1), v(2.2, 2.2, 2.2), (u) => v(-8, 5 + 0.3 * Math.sin(u * 20), 2), 0.1, 1);
    this.add("House", this.sphere, new vec4(0.35, 0.42, 0.65, 1), v(7, 5, 3), () => v(7, 2.5, 3), 0.1, 1);
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += Math.max(0, Math.min(MAX_DT, isFinite(dt) ? dt : 0));
    const g = this.t / DUR;
    if (g >= 1) {
      this.clear();
      return;
    }
    const S = this.S;
    const c = this.center;
    const a = this.across;
    const up = this.up;
    const dn = this.down;
    for (const p of this.parts) {
      const u = (g - p.t0) / Math.max(0.001, p.t1 - p.t0);
      const on = u > 0;
      if (p.obj.enabled !== on) p.obj.enabled = on;
      if (!on) continue;
      const k = Math.max(0, Math.min(ease(u * 6), 1 - ease((u - 0.82) / 0.18))); // grow in, shrink out
      const o = p.at(Math.min(1, u));
      const px = c.x + (a.x * o.x + up.x * o.y + dn.x * o.z) * S;
      const py = c.y + (a.y * o.x + up.y * o.y + dn.y * o.z) * S;
      const pz = c.z + (a.z * o.x + up.z * o.y + dn.z * o.z) * S;
      if (!isFinite(px + py + pz)) continue;
      const tr = p.obj.getTransform();
      this.pos.x = px;
      this.pos.y = py;
      this.pos.z = pz;
      tr.setWorldPosition(this.pos);
      const sk = S * Math.max(0.001, k);
      this.scl.x = p.size.x * sk;
      this.scl.y = p.size.y * sk;
      this.scl.z = p.size.z * sk;
      tr.setWorldScale(this.scl);
      setGlowK(p.mat, p.color, k); // additive: fading the light fades the object
    }
  }

  clear(): void {
    this.t = -1;
    for (const p of this.parts) {
      forgetGlow(p.mat);
      try {
        p.obj.destroy();
      } catch (e) {
        // already gone
      }
    }
    this.parts = [];
  }

  destroy(): void {
    this.clear();
  }
}
