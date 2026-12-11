// BtpAudio — adaptive music director for the Btp book (Lens Studio TypeScript).
// Seven looping stems crossfade by spread/danger; nine one-shots fire on events.
import { AUDIO_MIX_DEFAULTS, MASTER_VOLUME, type AudioCueKind, BtpAudioDirectorState, type KeepsakeId, type StemMix, deriveSpreadProgress } from "./BtpAudioState";

export { MASTER_VOLUME, AUDIO_MIX_DEFAULTS };

const LOG = "[BtpAudio] ";
const LOOP_NAMES = ["base", "spread1", "spread2", "spread3", "spread4", "spread5", "tension"];
const ONESHOT_NAMES = ["pageTurn", "solve", "failReset", "bird", "shard", "ember", "birdEcho", "shardEcho", "emberEcho"];
const CUES: { [k: string]: string } = {
  page_turn: "pageTurn", solve: "solve", fail_reset: "failReset",
  motif_bird: "bird", motif_shard: "shard", motif_ember: "ember",
  motif_bird_echo: "birdEcho", motif_shard_echo: "shardEcho", motif_ember_echo: "emberEcho",
};

export class BtpAudio {
  private obj: SceneObject | null = null;
  private loops: { [name: string]: AudioComponent | null } = {};
  private shots: { [name: string]: AudioComponent | null } = {};
  private started = false;
  private muted = false;
  private active = true;
  private musicVolume: number;
  private root: SceneObject;
  private director = new BtpAudioDirectorState(0);
  /** Off when another score owns the music (BtpMusic): then no loops load or play, and no solve sting. */
  private withLoops: boolean;
  private withSolveSting: boolean;
  // requireAsset() resolves at compile time: a missing file fails the script, not the try/catch in make().

  constructor(root: SceneObject, musicVolume: number = 0.6, options?: { loops?: boolean; solveSting?: boolean }) {
    this.root = root;
    this.musicVolume = Math.max(0, musicVolume);
    this.withLoops = !options || options.loops !== false;
    this.withSolveSting = !options || options.solveSting !== false;
    this.load();
  }

  private make(name: string, thunk: () => Asset): AudioComponent | null {
    try {
      const track = thunk() as AudioTrackAsset;
      if (!track) throw new Error("asset missing");
      const o = global.scene.createSceneObject("Music_" + name);
      o.setParent(this.obj as SceneObject);
      const a = o.createComponent("Component.AudioComponent") as AudioComponent;
      a.audioTrack = track;
      a.volume = 0;
      return a;
    } catch (e) {
      print(LOG + "track " + name + " unavailable: " + e);
      return null;
    }
  }

  private load(): void {
    try {
      this.obj = global.scene.createSceneObject("BtpMusicDirector");
      this.obj.setParent(this.root);
    } catch (e) {
      print(LOG + "cannot create director object: " + e);
      return;
    }
    // requireAsset needs literal paths.
    if (this.withLoops) this.loadLoops();
    this.loadShots();
  }

  private loadLoops(): void {
    this.loops["base"] = this.make("base", () => requireAsset("../../../GeneratedMusic/BtpMusicBase.wav"));
    this.loops["spread1"] = this.make("spread1", () => requireAsset("../../../GeneratedMusic/BtpSpread1Affinities.wav"));
    this.loops["spread2"] = this.make("spread2", () => requireAsset("../../../GeneratedMusic/BtpSpread2Reflection.wav"));
    this.loops["spread3"] = this.make("spread3", () => requireAsset("../../../GeneratedMusic/BtpSpread3Elements.wav"));
    this.loops["spread4"] = this.make("spread4", () => requireAsset("../../../GeneratedMusic/BtpSpread4Smoke.wav"));
    this.loops["spread5"] = this.make("spread5", () => requireAsset("../../../GeneratedMusic/BtpSpread5Empire.wav"));
    this.loops["tension"] = this.make("tension", () => requireAsset("../../../GeneratedMusic/BtpTensionLayer.wav"));
  }

  private loadShots(): void {

    this.shots["pageTurn"] = this.make("pageTurn", () => requireAsset("../../../GeneratedMusic/BtpStingPageTurn.wav"));
    this.shots["solve"] = this.make("solve", () => requireAsset("../../../GeneratedMusic/BtpStingSolve.wav"));
    this.shots["failReset"] = this.make("failReset", () => requireAsset("../../../GeneratedMusic/BtpStingFailReset.wav"));
    this.shots["bird"] = this.make("bird", () => requireAsset("../../../GeneratedMusic/BtpMotifBird.wav"));
    this.shots["shard"] = this.make("shard", () => requireAsset("../../../GeneratedMusic/BtpMotifShard.wav"));
    this.shots["ember"] = this.make("ember", () => requireAsset("../../../GeneratedMusic/BtpMotifEmber.wav"));
    this.shots["birdEcho"] = this.make("birdEcho", () => requireAsset("../../../GeneratedMusic/BtpMotifBirdEcho.wav"));
    this.shots["shardEcho"] = this.make("shardEcho", () => requireAsset("../../../GeneratedMusic/BtpMotifShardEcho.wav"));
    this.shots["emberEcho"] = this.make("emberEcho", () => requireAsset("../../../GeneratedMusic/BtpMotifEmberEcho.wav"));
  }

  // ------------------------------------------------------------------ lifecycle

  /** Begin (or re-begin after the root was disabled) every loop. Safe to call repeatedly. */
  start(): void {
    this.started = true;
    this.ensureLoops();
  }

  /** Disabling a parent object stops its AudioComponents: restart any loop that is not playing. */
  private ensureLoops(): void {
    if (!this.active || !this.obj || isNull(this.obj) || !this.obj.enabled || isNull(this.root) || !this.root.enabled) return;
    for (const n of LOOP_NAMES) {
      const a = this.loops[n];
      if (!a || isNull(a)) continue;
      try {
        if (!a.isPlaying()) a.play(-1);
      } catch (e) {
        print(LOG + "loop " + n + " failed to start: " + e);
      }
    }
  }

  update(dt: number): void {
    if (!this.started) this.start();
    else this.ensureLoops();
    const mix: StemMix = this.director.update(dt);
    const g = this.director.getMasterVolume() * this.director.getDuckGain();
    const M = AUDIO_MIX_DEFAULTS;
    const levels = [mix.base * M.base, mix.spreadStems[0] * M.stems, mix.spreadStems[1] * M.stems, mix.spreadStems[2] * M.stems,
      mix.spreadStems[3] * M.stems, mix.spreadStems[4] * M.stems, mix.tension * M.tension].map((l) => l * g);
    for (let i = 0; i < LOOP_NAMES.length; i++) {
      const a = this.loops[LOOP_NAMES[i]];
      if (!a || isNull(a)) continue;
      try {
        a.volume = levels[i] * this.musicVolume;
      } catch (e) {
        // audio channel errors must never break the lens
      }
    }
  }

  dispose(): void {
    for (const n of LOOP_NAMES) this.stopTrack(this.loops[n]);
    for (const n of ONESHOT_NAMES) this.stopTrack(this.shots[n]);
    try {
      if (this.obj && !isNull(this.obj)) this.obj.destroy();
    } catch (e) {
      // already gone
    }
    this.obj = null;
    this.loops = {};
    this.shots = {};
    this.started = false;
  }

  private stopTrack(a: AudioComponent | null | undefined): void {
    if (!a || isNull(a)) return;
    try {
      a.stop(false);
    } catch (e) {
      // ignore
    }
  }

  // ------------------------------------------------------------------ state + events

  syncState(spreadIndex: number, derived: any, state?: any, carriedKeepsake?: KeepsakeId | null, danger?: number): void {
    const progress = deriveSpreadProgress(spreadIndex, derived, state);
    const solved = !!(derived && derived.solved === true);
    const cues = this.director.syncFromEngine(spreadIndex, progress, solved, carriedKeepsake || null, danger);
    for (const c of cues) this.playCue(c);
  }

  onPageTurn(fromSpread: number, toSpread: number, carriedKeepsake?: KeepsakeId | null): void {
    // Spread change itself is picked up by syncState; this plays the stings directly.
    for (const c of this.director.triggerPageTurn(fromSpread, toSpread, carriedKeepsake)) this.playCue(c);
  }

  onKeepsakePickup(keepsake: KeepsakeId): void {
    this.playCue(this.director.triggerKeepsakeMotif(keepsake, false));
  }

  onKeepsakeCrossSpread(keepsake: KeepsakeId): void {
    this.playCue(this.director.triggerKeepsakeMotif(keepsake, true));
  }

  onSolve(spreadIndex: number): void {
    this.playCue(this.director.triggerSolve(spreadIndex));
  }

  setDanger(level: number): void {
    this.director.setDanger(level);
  }

  onFailReset(): void {
    this.playCue(this.director.triggerFailReset());
  }

  // ------------------------------------------------------------------ controls

  setMuted(muted: boolean): void {
    this.muted = !!muted;
    this.director.setMuted(this.muted);
  }

  isMuted(): boolean {
    return this.muted;
  }

  setActive(active: boolean): void {
    this.active = !!active;
    this.director.setActive(this.active);
  }

  duckForSfx(depth?: number, holdSec?: number): void {
    if (this.muted || !this.active) return;
    this.director.duck(depth, holdSec);
  }

  setMasterVolume(v: number): void {
    this.director.setMasterVolume(v);
  }

  /** What another score's loops should be multiplied by to follow this one: 0 when muted or inactive, else the SFX duck. */
  musicGain(): number {
    if (this.muted || !this.active) return 0;
    return this.director.getDuckGain();
  }

  setVolume(volume: number): void {
    this.musicVolume = Math.max(0, Number(volume) || 0);
  }

  playCue(cue: AudioCueKind, volumeScale?: number): void {
    if (this.muted || !this.active) return;
    if (cue === "solve" && !this.withSolveSting) return;
    const a = this.shots[CUES[cue]];
    if (!a || isNull(a)) return;
    try {
      a.volume = this.musicVolume * this.director.getMasterVolume() * AUDIO_MIX_DEFAULTS.stings * Math.max(0, volumeScale === undefined ? 1 : volumeScale);
      if (a.isPlaying()) a.stop(false);
      a.play(1);
    } catch (e) {
      // busy audio channel must never break play
    }
  }
}
