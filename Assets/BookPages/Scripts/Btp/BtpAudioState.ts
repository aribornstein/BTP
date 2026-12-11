/**
 * BtpAudioState: pure, Lens-free audio director state (stem mixes + cue events).
 */
export type SpreadId = 0 | 1 | 2 | 3 | 4;
export type KeepsakeId = "bird" | "shard" | "ember";
export type AudioCueKind =
  | "page_turn" | "solve" | "fail_reset"
  | "motif_bird" | "motif_shard" | "motif_ember"
  | "motif_bird_echo" | "motif_shard_echo" | "motif_ember_echo";

/**
 * Master mix config. Spectacles' open-ear speakers are small and leak into the room, so tune on device:
 * change MASTER_VOLUME here (one place; recommended 0.55-0.85, raise if inaudible outdoors, lower if
 * stings sound harsh). Loops play at stem * stemGain * masterVolume * duckGain * musicVolume (BtpAudio); stings at
 * masterVolume * stingGain * musicVolume, so stings stay crisp above ducked music. Worst-case simultaneous stems
 * (base + one spread stem + tension) sum to < 1.0 after gains * master (0.72), leaving headroom.
 * Ducking: music dips to duckGain (0.45, about -7 dB) in duckAttackSec, holds duckHoldSec, then
 * eases back to 1.0 over duckReleaseSec. Stings never duck themselves.
 */
export const MASTER_VOLUME = 0.72;
export const AUDIO_MIX_DEFAULTS = {
  masterVolume: MASTER_VOLUME,
  base: 0.7,
  stems: 0.6,
  tension: 0.45,
  stings: 1.0,
  duckGain: 0.45,
  duckAttackSec: 0.05,
  duckHoldSec: 0.3,
  duckReleaseSec: 0.65,
};

export interface AudioSnapshot {
  spread: SpreadId;
  progress: number;
  solved: boolean;
  danger: number;
  carriedKeepsake: KeepsakeId | null;
  muted: boolean;
  active: boolean;
  masterVolume?: number;
  duckGain?: number;
}
export interface StemMix {
  base: number;
  spreadStems: [number, number, number, number, number];
  tension: number;
}

export function clamp01(v: number): number {
  const n = Number(v);
  return n > 0 ? (n < 1 ? n : 1) : 0; // NaN -> 0
}
export function zeroMix(): StemMix {
  return { base: 0, spreadStems: [0, 0, 0, 0, 0], tension: 0 };
}
const toSpread = (n: number): SpreadId => Math.max(0, Math.min(4, Math.round(Number(n) || 0))) as SpreadId;

export function computeTargetMix(snapshot: AudioSnapshot): StemMix {
  const m = zeroMix();
  if (!snapshot.active || snapshot.muted) return m;
  const danger = clamp01(snapshot.danger);
  const duck = clamp01((danger - 0.5) / 0.5);
  m.base = 0.62 - 0.2 * duck;
  const p = clamp01(snapshot.progress);
  m.spreadStems[toSpread(snapshot.spread)] = snapshot.solved ? 0.95 : 0.12 + 0.73 * p;
  if (danger > 0.05) {
    const t = clamp01((danger - 0.05) / 0.95);
    m.tension = 0.85 * t * t * (3 - 2 * t);
  }
  return m;
}

export function stepMix(current: StemMix, target: StemMix, dt: number, fadeRate = 4): StemMix {
  const k = 1 - Math.exp(-Math.max(0, Number(dt) || 0) * Math.max(0, fadeRate));
  const f = (a: number, b: number) => a + (b - a) * k;
  return {
    base: f(current.base, target.base),
    spreadStems: current.spreadStems.map((v, i) => f(v, target.spreadStems[i])) as StemMix["spreadStems"],
    tension: f(current.tension, target.tension),
  };
}

/** 0..1 progress from BtpEngine derive() output (fraction of beats reached); 1 when solved. */
export function deriveSpreadProgress(spreadIndex: number, derived: any, state?: any): number {
  void spreadIndex;
  void state;
  try {
    if (!derived) return 0;
    if (derived.solved === true) return 1;
    const beats = derived.beats;
    if (Array.isArray(beats) && beats.length > 0) {
      let n = 0;
      for (const b of beats) if (b) n++;
      return clamp01(n / beats.length);
    }
  } catch (e) {
    return 0;
  }
  return 0;
}

export function motifCueFor(keepsake: KeepsakeId, isEcho = false): AudioCueKind {
  return ((isEcho ? "motif_" + keepsake + "_echo" : "motif_" + keepsake) as AudioCueKind);
}

export class BtpAudioDirectorState {
  private snap: AudioSnapshot;
  private current: StemMix = zeroMix();
  private target: StemMix;
  private everSolved = new Set<number>();
  private initialized = false;
  private masterVolume = AUDIO_MIX_DEFAULTS.masterVolume;
  private duckValue = 1;
  private duckFloor = 1;
  private duckHold = 0;
  private duckActive = false;

  constructor(initialSpread = 0) {
    this.snap = {
      spread: toSpread(initialSpread), progress: 0, solved: false, danger: 0,
      carriedKeepsake: null, muted: false, active: true,
    };
    this.target = computeTargetMix(this.snap);
  }
  getSnapshot(): AudioSnapshot { return { ...this.snap, masterVolume: this.masterVolume, duckGain: this.duckValue }; }
  setMasterVolume(v: number): void { this.masterVolume = clamp01(v); }
  getMasterVolume(): number { return this.masterVolume; }
  getDuckGain(): number { return this.duckValue; }
  /** Dip music under an SFX/sting. depth 0..1 scales the dip (1 = full duckGain); holdSec defaults to duckHoldSec. */
  duck(depth = 1, holdSec: number = AUDIO_MIX_DEFAULTS.duckHoldSec): void {
    const d = clamp01(depth);
    const floor = d >= 1 ? AUDIO_MIX_DEFAULTS.duckGain : 1 - (1 - AUDIO_MIX_DEFAULTS.duckGain) * d;
    const hs = Number(holdSec);
    const hold = Number.isFinite(hs) ? Math.min(10, Math.max(0, hs)) : 0; // NaN/Infinity can't pin the duck
    const releasing = this.duckActive && this.duckReached && this.duckHold <= 0;
    // A new duck during release takes the new floor (don't keep the stale deeper one).
    this.duckFloor = this.duckActive && !releasing ? Math.min(this.duckFloor, floor) : floor;
    this.duckHold = Math.max(this.duckActive ? this.duckHold : 0, hold);
    this.duckActive = true;
    this.duckReached = this.duckValue <= this.duckFloor;
  }
  private duckReached = false;
  private emit(cues: AudioCueKind[]): AudioCueKind[] { if (cues.length) this.duck(); return cues; }
  getCurrentMix(): StemMix { return { ...this.current, spreadStems: [...this.current.spreadStems] as StemMix["spreadStems"] }; }
  getTargetMix(): StemMix { return { ...this.target, spreadStems: [...this.target.spreadStems] as StemMix["spreadStems"] }; }
  private retarget(): void { this.target = computeTargetMix(this.snap); }
  setActive(active: boolean): void { this.snap.active = !!active; this.retarget(); }
  setMuted(muted: boolean): void { this.snap.muted = !!muted; this.retarget(); }
  setDanger(level: number): void { this.snap.danger = clamp01(level); this.retarget(); }

  syncFromEngine(spreadIndex: number, progress: number, solved: boolean,
    carriedKeepsake: KeepsakeId | null, danger?: number): AudioCueKind[] {
    const cues: AudioCueKind[] = [];
    const prev = this.snap;
    const spread = toSpread(spreadIndex);
    const carried = carriedKeepsake ?? null;
    // The first sync only establishes a baseline (no sting at lens start / wrong initial spread).
    if (this.initialized) {
      if (spread !== prev.spread) {
        cues.push(...this.pageTurnCues(carried));
      } else {
        if (carried && carried !== prev.carriedKeepsake) cues.push(motifCueFor(carried, false));
        if (solved && !prev.solved) cues.push("solve");
      }
    }
    this.initialized = true;
    this.snap = {
      ...this.snap, spread, progress: clamp01(progress), solved: !!solved, carriedKeepsake: carried,
      danger: danger === undefined ? prev.danger : clamp01(danger),
    };
    if (solved) this.everSolved.add(spread);
    this.retarget();
    return this.emit(cues);
  }

  private pageTurnCues(carriedKeepsake?: KeepsakeId | null): AudioCueKind[] {
    const cues: AudioCueKind[] = ["page_turn"];
    if (carriedKeepsake) cues.push(motifCueFor(carriedKeepsake, true));
    return cues;
  }
  // Explicit triggers record state so a later syncFromEngine with the same data emits nothing twice.
  triggerPageTurn(fromSpread: number, toSpreadIdx: number, carriedKeepsake?: KeepsakeId | null): AudioCueKind[] {
    void fromSpread;
    const to = toSpread(toSpreadIdx);
    // Do not erase solved: a spread already solved stays solved (no false solve cue on next sync).
    const solved = to === this.snap.spread ? this.snap.solved : this.everSolved.has(to);
    this.snap = { ...this.snap, spread: to, solved, carriedKeepsake: carriedKeepsake ?? null };
    this.initialized = true;
    this.retarget();
    return this.emit(this.pageTurnCues(carriedKeepsake));
  }
  triggerKeepsakeMotif(k: KeepsakeId, isEcho = false): AudioCueKind {
    if (!isEcho) this.snap = { ...this.snap, carriedKeepsake: k };
    this.initialized = true;
    return this.emit([motifCueFor(k, isEcho)])[0];
  }
  triggerSolve(spreadIndex: number): AudioCueKind {
    const s = toSpread(spreadIndex);
    this.everSolved.add(s);
    this.snap = { ...this.snap, spread: s, solved: true };
    this.initialized = true;
    this.retarget();
    return this.emit(["solve"])[0];
  }
  triggerFailReset(): AudioCueKind { return this.emit(["fail_reset"])[0]; }

  update(dt: number): StemMix {
    this.stepDuck(dt);
    this.current = stepMix(this.current, this.target, dt);
    return this.getCurrentMix();
  }

  private stepDuck(dt: number): void {
    if (!this.duckActive) return;
    let t = Math.max(0, Number(dt) || 0);
    const depth = 1 - this.duckFloor;
    if (!this.duckReached) { // fast attack
      const step = t * depth / Math.max(1e-4, AUDIO_MIX_DEFAULTS.duckAttackSec);
      if (this.duckValue - step > this.duckFloor) { this.duckValue -= step; return; }
      t -= (this.duckValue - this.duckFloor) * AUDIO_MIX_DEFAULTS.duckAttackSec / Math.max(1e-4, depth);
      this.duckValue = this.duckFloor;
      this.duckReached = true;
      t = Math.max(0, t);
    }
    if (this.duckHold > 0) { // hold
      const used = Math.min(this.duckHold, t);
      this.duckHold -= used;
      t -= used;
      if (this.duckHold > 0) return;
    }
    // release: linear ramp back to unity
    this.duckValue = Math.min(1, this.duckValue + t * Math.max(depth, 1e-4) / Math.max(1e-4, AUDIO_MIX_DEFAULTS.duckReleaseSec));
    if (this.duckValue >= 1) { this.duckValue = 1; this.duckActive = false; this.duckFloor = 1; }
  }
}

export { BtpAudioDirectorState as BtpAudioDirector };
