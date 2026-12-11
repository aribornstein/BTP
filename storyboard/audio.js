/* BTPAudio — zero-dependency procedural adaptive score + SFX director.
 * Satie/Magritte waltz: D Dorian / Fmaj7, 72 BPM, 3/4. Everything is synthesized.
 * AudioContext is created ONLY inside unlock() (call from a user gesture).
 * Safe to require() in Node: no DOM/WebAudio is touched until unlock() and it no-ops without support. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.BTPAudio = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, Number(v) || 0));
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const BPM = 72, BEAT = 60 / BPM, LOOKAHEAD = 0.25, TICK_MS = 30;
  const N = { D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, C: 0 };
  // Note helper: n('F',4) -> midi
  const n = (name, oct, acc = 0) => 12 * (oct + 1) + N[name] + acc;

  // 8-bar loop. bass, chord (voicing), melody per beat (null = rest). D Dorian colour: G6 / Bnatural.
  const FMAJ7 = [n('A', 3), n('C', 4), n('E', 4)];
  const DM9 = [n('F', 3), n('A', 3), n('C', 4), n('E', 4)];
  const G6 = [n('B', 3), n('D', 4), n('E', 4)];
  const AM7 = [n('G', 3), n('C', 4), n('E', 4)];
  const BARS = [
    { bass: n('F', 2), chord: FMAJ7, mel: [n('A', 5), null, n('E', 5)] },
    { bass: n('D', 2), chord: DM9, mel: [n('F', 5), n('E', 5), null] },
    { bass: n('F', 2), chord: FMAJ7, mel: [n('C', 6), null, n('A', 5)] },
    { bass: n('G', 2), chord: G6, mel: [n('B', 5), null, n('D', 6)] },
    { bass: n('F', 2), chord: FMAJ7, mel: [n('A', 5), n('C', 6), n('E', 6)] },
    { bass: n('D', 2), chord: DM9, mel: [n('D', 6), null, n('A', 5)] },
    { bass: n('A', 2), chord: AM7, mel: [n('E', 5), null, n('G', 5)] },
    { bass: n('G', 2), chord: G6, mel: [n('D', 5), n('F', 5, 0), null] }
  ];
  const STEM_NAMES = ['affinities', 'reflection', 'flame', 'smoke', 'empire'];

  const S = {
    ctx: null, master: null, bus: null, sfxBus: null, reverbIn: null, delayIn: null,
    stems: [], stemLevel: [0, 0, 0, 0, 0], danger: null, noiseBuf: null,
    muted: false, volume: 0.8, running: false, timer: null,
    nextTime: 0, beatIdx: 0, spread: 0, progress: 0, solved: false, keepsake: null, dangerLevel: 0,
    heartAcc: 0, unlocked: false
  };

  const live = () => !!(S.ctx && S.ctx.state === 'running' && S.master);

  function makeImpulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 400 ? i / 400 : 1);
    }
    return buf;
  }

  function buildGraph(ctx) {
    S.master = ctx.createGain();
    S.master.gain.value = S.muted ? 0 : S.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3;
    S.master.connect(comp); comp.connect(ctx.destination);
    S.bus = ctx.createGain(); S.bus.gain.value = 0.9; S.bus.connect(S.master);
    S.sfxBus = ctx.createGain(); S.sfxBus.gain.value = 0.9; S.sfxBus.connect(S.master);
    // Reverb tail
    const conv = ctx.createConvolver();
    conv.buffer = makeImpulse(ctx, 3.2, 2.6);
    const rv = ctx.createGain(); rv.gain.value = 0.55;
    S.reverbIn = ctx.createGain(); S.reverbIn.gain.value = 1;
    S.reverbIn.connect(conv); conv.connect(rv); rv.connect(S.master);
    // Dotted-beat feedback delay
    const dl = ctx.createDelay(2); dl.delayTime.value = BEAT * 1.5;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2400;
    const dout = ctx.createGain(); dout.gain.value = 0.3;
    S.delayIn = ctx.createGain();
    S.delayIn.connect(dl); dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(dout);
    dout.connect(S.master); dout.connect(S.reverbIn);
    // Noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    S.noiseBuf = nb;
    // Stems
    S.stems = STEM_NAMES.map(() => { const g = ctx.createGain(); g.gain.value = 0; g.connect(S.bus); return g; });
    buildDanger(ctx);
    applyStems(true);
  }

  function buildDanger(ctx) {
    const out = ctx.createGain(); out.gain.value = 0; out.connect(S.bus);
    // low cello tremolo
    const cello = ctx.createOscillator(); cello.type = 'sawtooth'; cello.frequency.value = mtof(n('D', 2));
    const clp = ctx.createBiquadFilter(); clp.type = 'lowpass'; clp.frequency.value = 320;
    const trem = ctx.createGain(); trem.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.45;
    lfo.connect(lfoAmt); lfoAmt.connect(trem.gain);
    const cg = ctx.createGain(); cg.gain.value = 0.22;
    cello.connect(clp); clp.connect(trem); trem.connect(cg); cg.connect(out);
    // shimmer
    const sh = ctx.createGain(); sh.gain.value = 0;
    const shf = ctx.createBiquadFilter(); shf.type = 'bandpass'; shf.Q.value = 4; shf.frequency.value = 1200;
    [n('D', 5), n('A', 5), n('F', 6), n('C', 7)].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m); o.detune.value = (i - 1.5) * 7;
      o.connect(shf); o.start();
    });
    shf.connect(sh); sh.connect(out); sh.connect(S.reverbIn);
    cello.start(); lfo.start();
    S.danger = { out, sh, shf, lfo, clp };
    applyDanger(true);
  }

  function ramp(param, v, tc, t) {
    const now = S.ctx.currentTime;
    try { param.cancelScheduledValues(now); param.setValueAtTime(param.value, now); } catch (e) { /* noop */ }
    param.setTargetAtTime(v, t === undefined ? now : t, tc);
  }

  function applyDanger(instant) {
    if (!S.danger) return;
    const d = S.dangerLevel;
    const tc = instant ? 0.001 : 0.4;
    ramp(S.danger.out.gain, d * 0.9, tc);
    ramp(S.danger.sh.gain, Math.max(0, d - 0.25) * 0.12, tc);
    ramp(S.danger.shf.frequency, 900 + d * 3800, 0.5);
    ramp(S.danger.lfo.frequency, 4.5 + d * 4, 0.5);
    ramp(S.danger.clp.frequency, 220 + d * 380, 0.5);
  }

  function stemTargets() {
    const t = [0, 0, 0, 0, 0];
    const s = Math.max(0, Math.min(4, Math.round(S.spread)));
    t[s] = clamp(0.3 + 0.55 * S.progress + (S.solved ? 0.25 : 0));
    return t;
  }
  function applyStems(instant) {
    if (!S.ctx) return;
    S.stemLevel = stemTargets();
    S.stems.forEach((g, i) => ramp(g.gain, S.stemLevel[i], instant ? 0.001 : 1.2));
  }

  // ---------- voices ----------
  function tone(freq, t, dur, o = {}) {
    const ctx = S.ctx;
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(freq, t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(o.glideTo, t + dur);
    const g = ctx.createGain();
    const v = Math.max(0.0002, o.vol === undefined ? 0.1 : o.vol), a = o.attack || 0.01;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.02));
    let node = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f;
    }
    node.connect(g);
    const dest = o.dest || S.bus;
    g.connect(dest);
    if (o.rev) { const r = ctx.createGain(); r.gain.value = o.rev; g.connect(r); r.connect(S.reverbIn); }
    if (o.echo) { const e = ctx.createGain(); e.gain.value = o.echo; g.connect(e); e.connect(S.delayIn); }
    osc.start(t); osc.stop(t + dur + 0.1);
    return g;
  }
  function noise(t, dur, o = {}) {
    const ctx = S.ctx;
    const src = ctx.createBufferSource(); src.buffer = S.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f0 || 1500, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    f.Q.value = o.q || 0.8;
    const g = ctx.createGain(); const v = o.vol || 0.1, a = o.attack || 0.02;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest || S.sfxBus);
    if (o.rev) { const r = ctx.createGain(); r.gain.value = o.rev; g.connect(r); r.connect(S.reverbIn); }
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  // Felt upright piano: soft partials, lowpassed, slow-ish attack
  function piano(m, t, vol, dur = 2.4, dest) {
    const f = mtof(m), lp = 900 + f * 1.5;
    tone(f, t, dur, { vol, attack: 0.012, lp, dest, rev: 0.5, echo: 0.25 });
    tone(f * 2, t, dur * 0.6, { vol: vol * 0.28, attack: 0.012, lp, dest, rev: 0.4 });
    tone(f * 3.01, t, dur * 0.3, { vol: vol * 0.08, attack: 0.012, lp, dest });
    tone(f, t, dur * 0.8, { vol: vol * 0.3, attack: 0.015, type: 'triangle', detune: 4, lp, dest });
  }
  function pad(notes, t, dur, vol) {
    notes.forEach((m, i) => {
      [-6, 6].forEach(dt => tone(mtof(m + 12), t, dur, { type: 'sawtooth', vol: vol / notes.length, attack: dur * 0.45, detune: dt + i, lp: 700, rev: 0.6 }));
    });
  }

  // ---------- stems (each uses stem gain bus) ----------
  function stemVoice(i, beatInBar, bar, t) {
    const d = S.stems[i]; const b = BARS[bar]; const mel = b.mel[beatInBar];
    if (i === 0) { // music-box / celesta
      if (mel) { const f = mtof(mel + 12); tone(f, t, 1.6, { type: 'triangle', vol: 0.07, attack: 0.004, dest: d, rev: 0.6, echo: 0.4 }); tone(f * 4.01, t, 0.5, { vol: 0.025, attack: 0.002, dest: d, rev: 0.5 }); }
      if (beatInBar === 0) tone(mtof(b.chord[2] + 24), t + BEAT * 0.5, 1.2, { vol: 0.04, attack: 0.004, dest: d, rev: 0.6 });
    } else if (i === 1) { // glass harp fifths
      if (beatInBar === 0) {
        const r = b.chord[0] + 12;
        [r, r + 7].forEach((m, k) => tone(mtof(m), t, BEAT * 3.2, { vol: 0.05, attack: 0.5, dest: d, rev: 0.9, detune: k * 3 }));
        tone(mtof(r + 19), t + BEAT, 2, { vol: 0.02, attack: 0.3, dest: d, rev: 1 });
      }
    } else if (i === 2) { // hearth cello + frost bells
      if (beatInBar === 0) {
        tone(mtof(b.bass + 12), t, BEAT * 3, { type: 'sawtooth', vol: 0.06, attack: 0.5, lp: 520, dest: d, rev: 0.4, detune: 3 });
        tone(mtof(b.bass + 19), t, BEAT * 3, { type: 'sawtooth', vol: 0.035, attack: 0.7, lp: 480, dest: d, rev: 0.4 });
      }
      if (beatInBar === 2 && bar % 2 === 0) { const m = b.chord[2] + 24; tone(mtof(m), t, 2.2, { vol: 0.045, attack: 0.003, dest: d, rev: 0.9 }); tone(mtof(m) * 2.76, t, 0.8, { vol: 0.015, attack: 0.003, dest: d, rev: 0.9 }); }
    } else if (i === 3) { // muted brush + pizzicato pulse + flute
      noise(t, 0.12, { type: 'bandpass', f0: 3200, q: 1.2, vol: beatInBar === 0 ? 0.035 : 0.02, dest: d, attack: 0.03 });
      tone(mtof(b.chord[beatInBar % b.chord.length]), t, 0.25, { type: 'triangle', vol: 0.06, attack: 0.003, lp: 1400, dest: d, rev: 0.3 });
      if (mel && bar % 2 === 1) tone(mtof(mel), t, 1.8, { vol: 0.045, attack: 0.18, dest: d, rev: 0.7, detune: 2 });
    } else if (i === 4) { // twilight strings + tower chime
      if (beatInBar === 0) {
        b.chord.forEach((m, k) => tone(mtof(m + 12), t, BEAT * 3.2, { type: 'sawtooth', vol: 0.025, attack: 0.9, lp: 900, dest: d, rev: 0.7, detune: k * 4 - 4 }));
        if (bar % 4 === 0) { const f = mtof(n('D', 4)); [1, 2.4, 3.9].forEach((r, k) => tone(f * r, t, 4, { vol: 0.04 / (k + 1), attack: 0.004, dest: d, rev: 0.9 })); }
      }
    }
  }

  // ---------- scheduler ----------
  function scheduleBeat(beat, t) {
    const bi = beat % 3, bar = Math.floor(beat / 3) % BARS.length, b = BARS[bar];
    const slight = (Math.random() - 0.5) * 0.012; // human feel
    if (bi === 0) {
      piano(b.bass, t, 0.16, 3);
      if (bar % 4 === 0) pad(b.chord, t, BEAT * 3.4, 0.05);
    } else {
      b.chord.forEach((m, k) => piano(m, t + slight + k * 0.012, 0.05, 1.8));
    }
    const mel = b.mel[bi];
    if (mel) piano(mel, t + BEAT * 0.02, 0.085, 2.6);
    for (let i = 0; i < 5; i++) if (S.stemLevel[i] > 0.02) stemVoice(i, bi, bar, t);
    // heartbeat
    if (S.dangerLevel > 0.2) {
      const hb = 0.04 + S.dangerLevel * 0.1;
      const gap = BEAT * (0.9 - 0.3 * S.dangerLevel);
      thump(t, hb); thump(t + gap * 0.3, hb * 0.7);
    }
  }
  function thump(t, vol) {
    tone(62, t, 0.22, { vol, attack: 0.008, glideTo: 40, lp: 140, dest: S.danger ? S.danger.out : S.bus });
  }
  function pump() {
    if (!S.running || !S.ctx) return;
    if (S.ctx.state !== 'running') { S.nextTime = S.ctx.currentTime + 0.1; return; }
    if (S.nextTime < S.ctx.currentTime) S.nextTime = S.ctx.currentTime + 0.05;
    while (S.nextTime < S.ctx.currentTime + LOOKAHEAD) {
      try { scheduleBeat(S.beatIdx, S.nextTime); } catch (e) { /* never kill the scheduler */ }
      S.nextTime += BEAT; S.beatIdx++;
    }
  }

  // ---------- public API ----------
  function unlock() {
    if (S.unlocked && S.ctx) { // re-resume if suspended (e.g. iOS interruption)
      if (S.ctx.state === 'suspended' && S.ctx.resume) { try { S.ctx.resume(); } catch (e) { /* noop */ } }
      return true;
    }
    const AC = root && (root.AudioContext || root.webkitAudioContext);
    if (!AC) return false;
    try {
      S.ctx = new AC();
      buildGraph(S.ctx);
      S.unlocked = true;
      if (S.ctx.state === 'suspended') { const p = S.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (S.running) { S.running = false; start(); }
      return true;
    } catch (e) { S.ctx = null; return false; }
  }
  function start() {
    if (S.running) return;
    S.running = true;
    if (!S.ctx) return; // will begin after unlock()
    S.nextTime = S.ctx.currentTime + 0.12; S.beatIdx = 0;
    applyStems(true);
    S.timer = setInterval(pump, TICK_MS);
    pump();
  }
  function stop() {
    S.running = false;
    if (S.timer) { clearInterval(S.timer); S.timer = null; }
    if (S.ctx && S.stems.length) S.stems.forEach(g => ramp(g.gain, 0, 0.3));
    if (S.ctx && S.danger) ramp(S.danger.out.gain, 0, 0.3);
  }
  function applyMaster() {
    if (S.master && S.ctx) ramp(S.master.gain, S.muted ? 0 : S.volume, 0.05);
  }
  function setMuted(m) { S.muted = !!m; applyMaster(); return S.muted; }
  function toggleMute() { return setMuted(!S.muted); }
  function isMuted() { return S.muted; }
  function setVolume(v) { S.volume = clamp(v); applyMaster(); return S.volume; }

  function setDanger(d) {
    S.dangerLevel = clamp(d);
    if (S.ctx) applyDanger(false);
  }
  function syncState(spread, progress, solved, carriedKeepsake, danger) {
    const prevSolved = S.solved, prevSpread = S.spread;
    if (spread !== undefined && spread !== null) S.spread = clamp(spread, 0, 4);
    S.progress = clamp(progress);
    S.solved = !!solved;
    if (carriedKeepsake !== undefined) S.keepsake = carriedKeepsake || null;
    if (danger !== undefined && danger !== null) S.dangerLevel = clamp(danger);
    if (S.ctx) { applyStems(false); applyDanger(false); }
    if (S.solved && !prevSolved && prevSpread === S.spread) playSolve();
    return getState();
  }
  function deriveProgress(spread, derived, state) {
    if (!derived) return 0;
    if (derived.solved) return 1;
    let p = 0;
    if (Array.isArray(derived.beats) && derived.beats.length) p = derived.beats.filter(Boolean).length / derived.beats.length;
    if (spread === 2 && typeof derived.heat === 'number') p = Math.max(p, clamp(derived.heat) * 0.85);
    if (spread === 4 && state && typeof state.time === 'number' && !derived.gatesOpen) p = Math.max(p, 0.1 + 0.2 * Math.abs(state.time - 0.5) * 2);
    return clamp(Math.min(p, 0.95));
  }

  const MOTIFS = {
    bird: { notes: [n('A', 5), n('C', 6), n('E', 6), n('A', 6)], gap: 0.09, type: 'triangle', ring: 1.4 },
    shard: { notes: [n('E', 6), n('B', 5, -1), n('A', 5), n('F', 5)], gap: 0.13, type: 'sine', ring: 2.2, glass: true },
    ember: { notes: [n('D', 3), n('A', 3), n('F', 4), n('C', 5)], gap: 0.2, type: 'triangle', ring: 2.4, warm: true }
  };
  function motif(k, t, vol, dest, rev) {
    const m = MOTIFS[k]; if (!m) return;
    m.notes.forEach((midi, i) => {
      const f = mtof(midi), tt = t + i * m.gap;
      if (m.warm) {
        tone(f, tt, m.ring, { type: 'sawtooth', vol: vol * 0.5, attack: 0.08, lp: 700, dest, rev });
        tone(f * 2, tt, m.ring * 0.6, { vol: vol * 0.3, attack: 0.05, dest, rev });
      } else {
        tone(f, tt, m.ring, { type: m.type, vol, attack: 0.004, dest, rev, echo: 0.3 });
        if (m.glass) tone(f * 2.76, tt, 0.6, { vol: vol * 0.3, attack: 0.002, dest, rev });
        else tone(f * 2, tt, 0.5, { vol: vol * 0.2, attack: 0.003, dest, rev });
      }
    });
  }
  function playKeepsakeMotif(k, isEcho, delay = 0) {
    if (!live() || !MOTIFS[k]) return;
    const t = S.ctx.currentTime + 0.03 + delay;
    if (!isEcho) { motif(k, t, 0.1, S.sfxBus, 0.5); return; }
    // dreamy distant multi-tap echo: low-passed, far away, decaying taps
    const far = S.ctx.createBiquadFilter(); far.type = 'lowpass'; far.frequency.value = 2200;
    const fg = S.ctx.createGain(); fg.gain.value = 0.7; far.connect(fg); fg.connect(S.sfxBus);
    [0, 0.42, 0.9, 1.5, 2.2].forEach((off, i) => motif(k, t + off, 0.07 * Math.pow(0.58, i), far, 1.1));
  }
  function playSolve() {
    if (!live()) return;
    const t = S.ctx.currentTime + 0.03;
    // major 9th arpeggio on D: D F# A C# E? keep in Fmaj9: F A C E G
    [n('F', 3), n('A', 3), n('C', 4), n('E', 4), n('G', 4), n('A', 4), n('C', 5), n('E', 5)].forEach((m, i) => piano(m, t + i * 0.13, 0.1, 3.2, S.sfxBus));
    pad([n('F', 3), n('A', 3), n('C', 4), n('E', 4), n('G', 4)], t, 3.5, 0.12);
    tone(mtof(n('G', 6)), t + 1.1, 3, { vol: 0.04, attack: 0.004, dest: S.sfxBus, rev: 1 });
  }
  function playFailReset() {
    if (!live()) return;
    const t = S.ctx.currentTime + 0.03;
    [n('A', 4), n('G', 4), n('F', 4), n('D', 4), n('A', 3)].forEach((m, i) => piano(m, t + i * 0.28, 0.08 - i * 0.008, 2.2, S.sfxBus));
    noise(t + 0.1, 0.9, { type: 'bandpass', f0: 2600, f1: 600, q: 0.6, vol: 0.04, attack: 0.15, rev: 0.3 });
  }
  function pageSting() {
    if (!live()) return;
    const t = S.ctx.currentTime + 0.01;
    noise(t, 0.6, { type: 'bandpass', f0: 600, f1: 3400, q: 0.7, vol: 0.09, attack: 0.12, rev: 0.3 });
    noise(t + 0.05, 0.3, { type: 'highpass', f0: 4000, vol: 0.02, attack: 0.05 });
    [n('D', 5), n('A', 5)].forEach((m, i) => tone(mtof(m), t + 0.22 + i * 0.11, 1.6, { type: 'triangle', vol: 0.07, attack: 0.005, dest: S.sfxBus, rev: 0.7, echo: 0.3 }));
  }
  function onPageTurn(from, to, carriedKeepsake) {
    pageSting();
    S.spread = clamp(to, 0, 4);
    S.keepsake = carriedKeepsake || null;
    if (S.ctx) applyStems(false);
    if (carriedKeepsake) playKeepsakeMotif(carriedKeepsake, true, 0.55);
  }

  const SFX = {
    tick: t => tone(1900, t, 0.04, { type: 'square', vol: 0.025, attack: 0.001, lp: 4000, dest: S.sfxBus }),
    rattle: t => { for (let i = 0; i < 4; i++) noise(t + i * 0.035, 0.05, { type: 'bandpass', f0: 1800 + i * 300, q: 3, vol: 0.06, attack: 0.003 }); tone(140, t, 0.15, { type: 'triangle', vol: 0.06, dest: S.sfxBus }); },
    beat: t => { tone(mtof(n('D', 5)), t, 1.2, { type: 'triangle', vol: 0.08, attack: 0.004, dest: S.sfxBus, rev: 0.6 }); tone(mtof(n('A', 5)), t + 0.07, 1.2, { vol: 0.06, attack: 0.004, dest: S.sfxBus, rev: 0.6 }); },
    solve: () => playSolve(),
    flutter: t => { for (let i = 0; i < 7; i++) noise(t + i * 0.05, 0.05, { type: 'bandpass', f0: 2500 + (i % 2) * 900, q: 2, vol: 0.035 * (1 - i / 9), attack: 0.005 }); },
    reveal: t => { [n('D', 5), n('F', 5), n('A', 5), n('E', 6)].forEach((m, i) => tone(mtof(m), t + i * 0.11, 1.8, { vol: 0.06, attack: 0.15, dest: S.sfxBus, rev: 0.9 })); },
    unlock: t => { tone(mtof(n('E', 5)), t, 0.9, { type: 'triangle', vol: 0.09, attack: 0.004, dest: S.sfxBus, rev: 0.5 }); tone(mtof(n('B', 5)), t + 0.07, 1, { vol: 0.08, attack: 0.004, dest: S.sfxBus, rev: 0.5 }); },
    click: t => { tone(510, t, 0.1, { type: 'triangle', vol: 0.07, attack: 0.003, dest: S.sfxBus }); tone(732, t + 0.03, 0.09, { vol: 0.05, attack: 0.003, dest: S.sfxBus }); },
    fracture: t => { noise(t, 0.12, { type: 'highpass', f0: 3500, vol: 0.08, attack: 0.002 }); tone(mtof(n('E', 6)), t, 0.6, { vol: 0.05, attack: 0.002, dest: S.sfxBus, rev: 0.7 }); tone(mtof(n('B', 5, -1)), t + 0.03, 0.9, { vol: 0.05, attack: 0.002, dest: S.sfxBus, rev: 0.7 }); }
  };
  function playSfx(kind) {
    if (!live()) return false;
    const key = kind === 'solved' ? 'solve' : kind;
    if (!SFX[key]) return false;
    SFX[key](S.ctx.currentTime + 0.01);
    return true;
  }

  function getState() {
    return {
      unlocked: S.unlocked, running: S.running, muted: S.muted, volume: S.volume,
      spread: S.spread, progress: S.progress, solved: S.solved, keepsake: S.keepsake,
      danger: S.dangerLevel, stems: S.stemLevel.slice(), ctxState: S.ctx ? S.ctx.state : 'none'
    };
  }

  if (root && typeof root.addEventListener === 'function') {
    const val = e => { const d = e && e.detail; return d && typeof d === 'object' ? (d.danger ?? d.level ?? d.value ?? 0) : d; };
    root.addEventListener('btp:danger', e => setDanger(val(e)));
    root.addEventListener('btp:fail', () => playFailReset());
  }

  return { unlock, start, stop, setMuted, toggleMute, isMuted, setVolume, syncState, deriveProgress, onPageTurn, pageSting, playKeepsakeMotif, playSolve, setDanger, playFailReset, playSfx, getState };
});
