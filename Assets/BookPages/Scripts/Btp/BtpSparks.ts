/**
 * BtpSparks — the book's particle effects, as pure maths (no Lens API) so they can be tested:
 * a fixed pool of glowing motes that bursts, trails and fountains. Positions and velocities are
 * plain {x, y, z} in world cm; the book draws each live mote as a small glowing sphere.
 */

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Which tint a mote glows in (the book maps these to its palette). */
export type SparkTint = "warm" | "brass" | "cue";

export interface Spark {
  alive: boolean;
  pos: P3;
  vel: P3;
  age: number;
  life: number;
  /** Diameter at birth (cm). */
  size: number;
  tint: SparkTint;
  /** Pull along the page normal (cm/s^2, negative falls toward the page). */
  gravity: number;
  /** Air drag (1/s): velocity decays by exp(-drag t). */
  drag: number;
}

const add = (a: P3, b: P3, k = 1): P3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

/** How bright and how big a mote is at a fraction u (0..1) of its life: a quick flare, then out. */
export function sparkFade(u: number): { glow: number; size: number } {
  if (u <= 0) return { glow: 0, size: 1 };
  if (u >= 1) return { glow: 0, size: 0 };
  const glow = u < 0.08 ? u / 0.08 : 1 - Math.pow((u - 0.08) / 0.92, 2);
  return { glow, size: 1 - 0.7 * u };
}

/** A random unit vector (rand: () => 0..1). */
function randomDir(rand: () => number): P3 {
  const z = 2 * rand() - 1;
  const a = 2 * Math.PI * rand();
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: r * Math.cos(a), y: r * Math.sin(a), z };
}

export class SparkField {
  readonly parts: Spark[] = [];
  /** The page normal (unit), for gravity and the upward lean of bursts. */
  normal: P3 = { x: 0, y: 1, z: 0 };
  private next = 0;
  readonly cap: number;
  private rand: () => number;

  constructor(cap: number, rand: () => number = Math.random) {
    this.cap = cap;
    this.rand = rand;
    for (let i = 0; i < cap; i++) {
      this.parts.push({ alive: false, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, age: 0, life: 1, size: 0, tint: "warm", gravity: 0, drag: 0 });
    }
  }

  /** A free mote, else the oldest one (a full pool recycles rather than drops). */
  private take(): Spark {
    for (let i = 0; i < this.cap; i++) {
      const s = this.parts[(this.next + i) % this.cap];
      if (!s.alive) {
        this.next = (this.next + i + 1) % this.cap;
        return s;
      }
    }
    let oldest = this.parts[0];
    for (const s of this.parts) if (s.age / s.life > oldest.age / oldest.life) oldest = s;
    return oldest;
  }

  emit(pos: P3, vel: P3, life: number, size: number, tint: SparkTint, gravity = 0, drag = 0): Spark {
    const s = this.take();
    s.alive = true;
    s.pos = { x: pos.x, y: pos.y, z: pos.z };
    s.vel = { x: vel.x, y: vel.y, z: vel.z };
    s.age = 0;
    s.life = Math.max(0.05, life);
    s.size = size;
    s.tint = tint;
    s.gravity = gravity;
    s.drag = drag;
    return s;
  }

  /**
   * A burst: `count` motes flying out from `at` in all directions, leaning up off the page, then
   * arcing back down. `scale` is the prop scale (speeds and sizes grow with the book).
   */
  burst(at: P3, count: number, scale: number, tints: SparkTint[] = ["warm", "brass"]): void {
    for (let i = 0; i < count; i++) {
      const d = add(randomDir(this.rand), this.normal, 0.9);
      const len = Math.max(1e-4, Math.hypot(d.x, d.y, d.z));
      const speed = (14 + 10 * this.rand()) * scale;
      const vel = { x: (d.x / len) * speed, y: (d.y / len) * speed, z: (d.z / len) * speed };
      this.emit(at, vel, 0.7 + 0.45 * this.rand(), (0.6 + 0.4 * this.rand()) * scale, tints[i % tints.length], -22 * scale, 2.2);
    }
  }

  /** One trail mote left behind a carried object: barely drifting, short-lived. */
  trail(at: P3, scale: number): void {
    const d = randomDir(this.rand);
    this.emit(at, { x: d.x * 1.5 * scale, y: d.y * 1.5 * scale, z: d.z * 1.5 * scale }, 0.55, 0.55 * scale, "cue", 2 * scale, 3);
  }

  /** One fountain mote: shot up off the page from `at`, spreading, falling back. */
  fountain(at: P3, scale: number): void {
    const d = randomDir(this.rand);
    const up = (26 + 14 * this.rand()) * scale;
    const side = 7 * scale;
    const vel = add({ x: d.x * side, y: d.y * side, z: d.z * side }, this.normal, up);
    this.emit(at, vel, 1.3 + 0.5 * this.rand(), (0.65 + 0.45 * this.rand()) * scale, this.rand() < 0.5 ? "warm" : "brass", -30 * scale, 0.9);
  }

  /** Advance every live mote by dt seconds. */
  step(dt: number): void {
    for (const s of this.parts) {
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        continue;
      }
      const k = Math.exp(-s.drag * dt);
      s.vel = add({ x: s.vel.x * k, y: s.vel.y * k, z: s.vel.z * k }, this.normal, s.gravity * dt);
      s.pos = add(s.pos, s.vel, dt);
    }
  }

  get liveCount(): number {
    let n = 0;
    for (const s of this.parts) if (s.alive) n++;
    return n;
  }

  clear(): void {
    for (const s of this.parts) s.alive = false;
  }
}
