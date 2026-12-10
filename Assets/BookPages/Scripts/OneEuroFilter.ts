/**
 * OneEuroFilter — pure, Lens-safe 1€ filter (Casiez et al. 2012) plus frame-rate-independent follow damping.
 * No Node/DOM/Lens imports. Quads use LocalBookEdges' corner order (TL, TR, BL, BR); every corner is
 * filtered by index so the order is preserved.
 */
import type { OneEuroParams, Point2, Quad } from "./BookTrackerTypes";

export type Vec3 = { x: number; y: number; z: number };

export const MIN_DT = 1 / 240;
export const MAX_DT = 0.25;

export const DEFAULT_ONE_EURO: OneEuroParams = { minCutoff: 1.0, beta: 0.02, dCutoff: 1.0 };

function clampDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return MIN_DT;
  return dt < MIN_DT ? MIN_DT : dt > MAX_DT ? MAX_DT : dt;
}

function alphaFor(cutoff: number, dt: number): number {
  const c = Number.isFinite(cutoff) && cutoff > 0 ? cutoff : 1e-6;
  const tau = 1 / (2 * Math.PI * c);
  return 1 / (1 + tau / dt);
}

export class OneEuroScalarFilter {
  private params: OneEuroParams;
  private x: number | null = null;
  private dx = 0;

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO) {
    this.params = { minCutoff: params.minCutoff, beta: params.beta, dCutoff: params.dCutoff };
  }

  /** Last filtered value, or null before the first sample. */
  get lastValue(): number | null { return this.x; }

  setParams(params: OneEuroParams): void {
    this.params = { minCutoff: params.minCutoff, beta: params.beta, dCutoff: params.dCutoff };
  }

  reset(value?: number): void {
    this.x = value !== undefined && Number.isFinite(value) ? value : null;
    this.dx = 0;
  }

  filter(value: number, dt: number): number {
    if (!Number.isFinite(value)) return this.x === null ? 0 : this.x; // never corrupt state
    if (this.x === null) { this.x = value; this.dx = 0; return value; }
    const d = clampDt(dt);
    const rawDx = (value - this.x) / d;
    const aD = alphaFor(this.params.dCutoff, d);
    this.dx = this.dx + aD * (rawDx - this.dx);
    const cutoff = this.params.minCutoff + this.params.beta * Math.abs(this.dx);
    const a = alphaFor(cutoff, d);
    this.x = this.x + a * (value - this.x);
    return this.x;
  }
}

export class OneEuroQuadFilter {
  private fx: OneEuroScalarFilter[];
  private fy: OneEuroScalarFilter[];
  private has = false;

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO) {
    this.fx = [0, 1, 2, 3].map(() => new OneEuroScalarFilter(params));
    this.fy = [0, 1, 2, 3].map(() => new OneEuroScalarFilter(params));
  }

  setParams(params: OneEuroParams): void {
    for (let i = 0; i < 4; i++) { this.fx[i].setParams(params); this.fy[i].setParams(params); }
  }

  /** Snap to `quad` (or clear when omitted) with zero velocity. */
  reset(quad?: Quad): void {
    for (let i = 0; i < 4; i++) {
      this.fx[i].reset(quad ? quad[i].x : undefined);
      this.fy[i].reset(quad ? quad[i].y : undefined);
    }
    this.has = !!quad && quad.every(p => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!this.has) this.reset_();
  }

  private reset_(): void {
    for (let i = 0; i < 4; i++) { this.fx[i].reset(); this.fy[i].reset(); }
  }

  filter(quad: Quad, dt: number): Quad {
    if (quad.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
      return (this.current() ?? quad) as Quad; // reject whole bad quad, keep corners consistent
    }
    const out = [0, 1, 2, 3].map(i => ({
      x: this.fx[i].filter(quad[i].x, dt),
      y: this.fy[i].filter(quad[i].y, dt),
    })) as Quad;
    this.has = true;
    return out;
  }

  current(): Quad | null {
    if (!this.has) return null;
    return [0, 1, 2, 3].map(i => ({ x: this.fx[i].lastValue as number, y: this.fy[i].lastValue as number })) as Quad;
  }
}

export class OneEuroVec3Filter {
  private f: OneEuroScalarFilter[];

  constructor(params: OneEuroParams = DEFAULT_ONE_EURO) {
    this.f = [0, 1, 2].map(() => new OneEuroScalarFilter(params));
  }

  setParams(params: OneEuroParams): void { this.f.forEach(f => f.setParams(params)); }

  reset(v?: Vec3): void {
    const ok = !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    this.f[0].reset(ok ? v!.x : undefined);
    this.f[1].reset(ok ? v!.y : undefined);
    this.f[2].reset(ok ? v!.z : undefined);
  }

  filter(v: Vec3, dt: number): Vec3 {
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
      return this.current() ?? { x: 0, y: 0, z: 0 };
    }
    return { x: this.f[0].filter(v.x, dt), y: this.f[1].filter(v.y, dt), z: this.f[2].filter(v.z, dt) };
  }

  current(): Vec3 | null {
    const x = this.f[0].lastValue;
    return x === null ? null : { x, y: this.f[1].lastValue as number, z: this.f[2].lastValue as number };
  }
}

/** Frame-rate-independent exponential follow: current + (target-current) * (1 - exp(-lambda*dt)). */
export function dampFollow(current: number, target: number, lambda: number, dt: number): number {
  if (!Number.isFinite(target)) return current;
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(lambda) || lambda <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function dampFollowQuad(current: Quad, target: Quad, lambda: number, dt: number): Quad {
  return [0, 1, 2, 3].map(i => ({
    x: dampFollow(current[i].x, target[i].x, lambda, dt),
    y: dampFollow(current[i].y, target[i].y, lambda, dt),
  })) as Quad;
}

export type { Point2 };
