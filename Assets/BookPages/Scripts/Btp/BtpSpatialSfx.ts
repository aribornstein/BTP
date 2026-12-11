// BtpSpatialSfx — pooled positional AudioComponents for prop SFX (book-local space).
// Music stays in BtpAudio; this bank only voices short prop one-shots.
const LOG = "[BtpSpatialSfx] ";

export class SpatialSfxBank {
  private voices: { obj: SceneObject; audio: AudioComponent }[] = [];
  private next = 0;

  constructor(bookRoot: SceneObject, voiceCount: number = 6) {
    for (let i = 0; i < Math.max(1, voiceCount); i++) {
      try {
        const obj = global.scene.createSceneObject("SpatialSfx" + i);
        obj.setParent(bookRoot);
        const audio = obj.createComponent("Component.AudioComponent") as AudioComponent;
        this.configure(audio);
        this.voices.push({ obj, audio });
      } catch (e) {
        print(LOG + "voice " + i + " failed: " + e);
      }
    }
  }

  private configure(audio: AudioComponent): void {
    const a = audio as any;
    try { a.playbackMode = Audio.PlaybackMode.LowLatency; } catch (e) { /* optional */ }
    try { if ("spatialAudio" in a && a.spatialAudio) a.spatialAudio.enabled = true; } catch (e) { /* optional */ }
    try {
      if ("positionEffect" in a) a.positionEffect = true;
    } catch (e) { /* optional */ }
    try {
      const d = a.distanceEffect;
      if (d) { d.enabled = true; d.type = Audio.DistanceEffectType.Inverse; d.minDistance = 5; d.maxDistance = 200; }
    } catch (e) { /* optional */ }
    try { a.loops = 1; } catch (e) { /* optional */ }
  }

  playAt(track: AudioTrackAsset | null, localPos: vec3, volume: number = 1): boolean {
    if (!track || this.voices.length === 0) return false;
    try {
      const v = this.voices[this.next];
      this.next = (this.next + 1) % this.voices.length;
      if (v.audio.isPlaying()) v.audio.stop(false);
      v.obj.getTransform().setLocalPosition(localPos);
      v.audio.audioTrack = track;
      v.audio.volume = Math.max(0, volume);
      v.audio.play(1);
      return true;
    } catch (e) {
      print(LOG + "playAt failed: " + e);
      return false;
    }
  }

  destroy(): void {
    for (const v of this.voices) {
      try { if (v.audio.isPlaying()) v.audio.stop(false); } catch (e) { /* noop */ }
      try { v.obj.destroy(); } catch (e) { /* noop */ }
    }
    this.voices = [];
  }
}
