#!/usr/bin/env python3
"""Deterministic generator for BTP adaptive music assets (original, synthesized, license-clean).

Palette: Erik Satie (Gymnopedie) x Magritte surrealism. D Dorian / Fmaj7, 3/4 waltz at 90 BPM.
8 bars x 3 beats x (2/3 s) = exactly 16.0 s. All loops are circularly rendered (note tails,
filters and reverbs wrap around the loop point) so they are seamless and layer in lockstep.
Output: 22050 Hz, 16-bit mono PCM, peak <= 0.85. Run: python3 tools/generate_music_assets.py
"""
import os, uuid, wave
import numpy as np

SR = 22050
LOOP = 16.0
N = int(SR * LOOP)
BEAT = LOOP / 24.0
BAR = BEAT * 3
PEAK = 0.80
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Assets", "GeneratedMusic")
rng = np.random.default_rng(20240607)

def mtof(m): return 440.0 * 2 ** ((m - 69) / 12.0)
def snap(f): return round(f * LOOP) / LOOP  # integer cycles per loop

def tt(d): return np.arange(int(d * SR)) / SR

def fade(x, a=0.004, r=0.03):
    x = x.copy(); na, nr = int(a * SR), int(r * SR)
    if na: x[:na] *= np.linspace(0, 1, na)
    if nr and nr < len(x): x[-nr:] *= np.linspace(1, 0, nr)
    return x

def partials(f, dur, parts, attack=0.005):
    t = tt(dur); y = np.zeros_like(t)
    for r, a, d in parts:
        if f * r < 9500:
            y += a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d)
    return fade(y * (1 - np.exp(-t / attack)))

def piano(f, dur, vel=0.7):
    base = 0.8 * (f / 220.0) ** 0.45 + 0.3
    parts = [(k * (1 + 0.0003 * k * k), vel ** (0.5 + 0.35 * k) / k ** 1.5, base * (0.8 + 0.7 * k)) for k in range(1, 9)]
    return partials(f, dur, parts, 0.004) * 0.9

def celesta(f, dur, vel=0.7):
    return partials(f, dur, [(1, 1, 2.2), (4.0, 0.3 * vel, 5), (9.5, 0.08 * vel, 9)], 0.002) * vel

def musicbox(f, dur, vel=0.7):
    return partials(f, dur, [(1, 1, 3), (2.76, 0.35, 5), (5.4, 0.15, 8), (8.9, 0.05, 12)], 0.001) * vel

def bell(f, dur, vel=0.7, decay=1.2):
    return partials(f, dur, [(1, 1, decay), (2.0, 0.5, decay * 1.4), (2.76, 0.35, decay * 1.8),
                             (5.4, 0.2, decay * 2.5), (8.93, 0.1, decay * 3.5)], 0.002) * vel

def harp(f, dur, vel=0.7):
    return partials(f, dur, [(1, 1, 1.8), (2, 0.4, 2.6), (3, 0.2, 3.5), (4, 0.1, 5)], 0.002) * vel

def pizz(f, dur=0.5, vel=0.7):
    return partials(f, dur, [(1, 1, 7), (2, 0.5, 10), (3, 0.3, 14)], 0.002) * vel

def bowed(f, dur, vel=0.5, harm=10, att=0.5, rel=0.5, vib=0.0, det=0.0):
    t = tt(dur); y = np.zeros_like(t)
    ph_vib = vib * 0.003 * np.sin(2 * np.pi * 5.0 * t)
    for dc in (-det, 0.0, det):
        ff = f * 2 ** (dc / 1200.0)
        ph = 2 * np.pi * ff * t * (1 + ph_vib)
        for k in range(1, harm + 1):
            if ff * k < 9500: y += np.sin(ph * k + k) / k ** 1.1
    e = np.minimum(1, t / att) ** 2 * np.minimum(1, (dur - t) / rel) ** 2
    return y * e * vel / 3.0

def glass(f, dur, vel=0.5, att=1.0, rel=1.0):
    t = tt(dur)
    lfo = 1 + 0.12 * np.sin(2 * np.pi * 4.0 * t)
    y = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) * lfo + 0.12 * np.sin(6 * np.pi * f * t)
    e = np.minimum(1, t / att) ** 2 * np.minimum(1, (dur - t) / rel) ** 2
    return y * e * vel

def noise_band(dur, lo, hi):
    n = int(dur * SR); x = rng.standard_normal(n)
    X = np.fft.rfft(x); fr = np.fft.rfftfreq(n, 1 / SR)
    m = np.clip((fr - lo) / (lo * 0.3 + 1), 0, 1) * np.clip((hi - fr) / (hi * 0.3 + 1), 0, 1)
    y = np.fft.irfft(X * m, n); return y / (np.max(np.abs(y)) + 1e-9)

def flute(f, dur, vel=0.5, att=0.4, rel=0.5):
    t = tt(dur)
    y = np.sin(2 * np.pi * f * t) + 0.45 * np.sin(4 * np.pi * f * t) + 0.2 * np.sin(6 * np.pi * f * t)
    y += 0.5 * noise_band(dur, 2000, 6000) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.5 * t))
    e = np.minimum(1, t / att) ** 2 * np.minimum(1, (dur - t) / rel) ** 2
    return y * e * vel * 0.6

def brush(dur=0.18, vel=0.5):
    y = noise_band(dur, 2500, 8500); t = tt(dur)
    return fade(y * np.exp(-t * 18) * (1 - np.exp(-t / 0.01)), 0.002, 0.01) * vel

def glide(f0, f1, dur, vel=0.5, decay=6, harm=2):
    t = tt(dur); f = np.linspace(f0, f1, len(t)); ph = 2 * np.pi * np.cumsum(f) / SR
    y = sum(np.sin(ph * k) / k ** 1.5 for k in range(1, harm + 1))
    return fade(y * np.exp(-t * decay) * (1 - np.exp(-t / 0.004)), 0.003, 0.01) * vel

# ---------- buffer helpers ----------
def place(buf, sig, t0, wrap=True):
    i = int(round(t0 * SR)); n = len(buf)
    if wrap:
        for k in range(0, len(sig), n):
            seg = sig[k:k + n]; idx = (i + k + np.arange(len(seg))) % n
            np.add.at(buf, idx, seg)
    else:
        e = min(n, i + len(sig))
        if e > i: buf[i:e] += sig[:e - i]

def delay_fx(x, taps, wrap=True):
    y = x.copy()
    for dt, g in taps:
        s = int(dt * SR); y += g * (np.roll(x, s) if wrap else np.concatenate([np.zeros(s), x[:len(x) - s]]))
    return y

def make_ir(tau, length=1.6):
    t = tt(length); ir = rng.standard_normal(len(t)) * np.exp(-t / tau)
    ir = np.convolve(ir, np.ones(3) / 3, "same"); ir[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))
    return ir / np.sqrt(np.sum(ir ** 2))

def reverb(x, wet=0.3, tau=0.5, wrap=True):
    ir = make_ir(tau)
    if wrap:
        f = np.zeros(len(x)); np.add.at(f, np.arange(len(ir)) % len(x), ir)
        y = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(f), len(x))
    else:
        n = len(x) + len(ir); y = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[: len(x)]
    return x * (1 - wet * 0.5) + y * wet * 1.5

def finish(x, loop):
    x = np.nan_to_num(x)
    x = x - np.mean(x) if loop else x
    if not loop: x = fade(x, 0.004, 0.08)
    x = x / (np.max(np.abs(x)) + 1e-12) * PEAK
    return x

# ---------- harmony: 8 bars, D Dorian / Fmaj7 ----------
CH = [  # (bass midi, chord midi list, melody)
    (38, [53, 57, 60, 64], 69),  # Dm9
    (43, [59, 62, 64], 71),      # G6
    (38, [53, 57, 60, 64], 69),  # Dm9
    (43, [59, 62, 64], 74),      # G6
    (41, [57, 60, 64], 72),      # Fmaj7
    (40, [55, 59, 62], 71),      # Em7
    (41, [57, 60, 64], 69),      # Fmaj7
    (45, [60, 64, 67], 76),      # Am7 -> leads back to Dm
]
PENT = [74, 76, 77, 79, 81, 83, 84, 86, 88, 89]  # D dorian-friendly high tones
def bar_t(b, beat=0): return b * BAR + beat * BEAT

# ---------- loops ----------
def base():
    b = np.zeros(N)
    for i, (bs, ch, mel) in enumerate(CH):
        place(b, piano(mtof(bs), 3.0, 0.75), bar_t(i))
        for k in (1, 2):
            for j, m in enumerate(ch): place(b, piano(mtof(m), 1.6, 0.4), bar_t(i, k) + 0.012 * j)
        place(b, piano(mtof(mel), 3.5, 0.6), bar_t(i, 0) + 0.02)
    for i in range(0, 8, 2):
        notes = CH[i][1] + CH[i + 1][1][:1]
        for m in notes: place(b, bowed(mtof(m), 2 * BAR + 1.0, 0.18, 6, 1.2, 1.2, 0.4, 6), bar_t(i) - 0.4)
    return reverb(b, 0.25, 0.6)

def spread1():
    b = np.zeros(N)
    for i, (bs, ch, mel) in enumerate(CH):
        seq = [m + 12 for m in ch] + [ch[0] + 24, ch[1] + 24 if len(ch) > 1 else ch[0] + 24]
        for j in range(6):
            m = (ch + [ch[0] + 12] + ch)[j] + (12 if j < 4 else 24)
            place(b, (celesta if i % 2 == 0 else musicbox)(mtof(m), 1.4, 0.5), bar_t(i) + j * BEAT / 2)
    for k in range(18):
        m = PENT[int(rng.integers(len(PENT)))] + 12
        place(b, bell(mtof(m), 2.5, 0.12, 2.5), round(rng.uniform(0, LOOP) / (BEAT / 2)) * BEAT / 2 + 0.07)
    return reverb(b, 0.35, 0.8)

def spread2():
    b = np.zeros(N)
    for i in range(0, 8, 2):
        for m in (CH[i][1][-1] + 12, CH[i][1][1] + 24):
            g = glass(mtof(m), 2 * BAR + 0.8, 0.35, 1.0, 1.0)
            place(b, g, bar_t(i) - 0.3)
            place(b, g[::-1] * 0.25, bar_t(i) + 0.4)  # mirror: reversed reflection
    v = np.zeros(N)
    for i in range(8):
        m = CH[i][2] + 12
        place(v, bowed(mtof(m), 1.8, 0.3, 8, 0.35, 0.6, 1.0, 4), bar_t(i, 1))
    v = delay_fx(v, [(BEAT, 0.45), (BEAT * 2, 0.25)])
    return reverb(b + v, 0.4, 0.9)

def spread3():
    b = np.zeros(N)
    for i, (bs, ch, mel) in enumerate(CH):
        for m in (bs + 12, bs + 19):
            place(b, bowed(mtof(m), BAR + 1.4, 0.4, 12, 0.7, 0.7, 0.6, 5), bar_t(i) - 0.5)
        m = [93, 91, 88, 86][i % 4] - (0 if i % 2 else 12) + (12 if i % 2 else 0)
        for k in (1, 2):
            place(b, bell(mtof(86 + [0, 3, 5, 7][(i + k) % 4]), 1.6, 0.28, 2.0), bar_t(i, k) + 0.5 * BEAT)
    return reverb(b, 0.3, 0.7)

def spread4():
    b = np.zeros(N)
    for i, (bs, ch, mel) in enumerate(CH):
        for j in range(3):
            for h in (0, 1):  # chk-a chk-a train
                place(b, brush(0.16 if h else 0.22, 0.6 if (j == 0 and h == 0) else (0.28 if h else 0.4)), bar_t(i, j) + h * BEAT / 2)
        place(b, pizz(mtof(ch[0]), 0.5, 0.5), bar_t(i, 1)); place(b, pizz(mtof(ch[-1] - 12), 0.5, 0.4), bar_t(i, 2))
    for i in range(0, 8, 2):
        place(b, flute(mtof(CH[i][2] + 12), 2 * BAR - 0.4, 0.45, 0.5, 0.7), bar_t(i) + 0.2)
    return reverb(b, 0.25, 0.5)

def spread5():
    b = np.zeros(N)
    for i in range(0, 8, 2):
        notes = sorted(set(CH[i][1] + [CH[i + 1][0] + 24]))
        for m in notes: place(b, bowed(mtof(m), 2 * BAR + 1.2, 0.25, 8, 1.4, 1.4, 0.5, 7), bar_t(i) - 0.5)
        place(b, bowed(mtof(CH[i][0]), 2 * BAR + 1.0, 0.3, 8, 1.2, 1.2, 0.2, 4), bar_t(i) - 0.5)
    for i, m in ((0, 62), (4, 65)):
        place(b, bell(mtof(m), 6.0, 0.7, 0.6), bar_t(i, 0)); place(b, bell(mtof(m + 7), 5.0, 0.3, 0.8), bar_t(i, 0) + BEAT * 1.5)
    place(b, bell(mtof(74), 4.0, 0.2, 0.9), bar_t(6, 1))
    return reverb(b, 0.45, 1.1)

def tension():
    t = np.arange(N) / SR
    drone = np.zeros(N)
    for f0, a in ((mtof(38), 1.0), (mtof(45), 0.5), (mtof(50), 0.3)):
        f0 = snap(f0)
        drone += a * sum(np.sin(2 * np.pi * f0 * k * t + k) / k for k in range(1, 8))
    drone *= (0.55 + 0.45 * np.sin(2 * np.pi * 8 * t)) * (0.75 + 0.25 * np.sin(2 * np.pi * t / LOOP + 1))  # 8 Hz tremolo
    heart = np.zeros(N)
    for i in range(8):
        for off, g in ((0.0, 1.0), (0.28, 0.6)):
            tb = tt(0.3); th = np.sin(2 * np.pi * 55 * tb) * np.exp(-tb * 16) + 0.4 * np.sin(2 * np.pi * 82 * tb) * np.exp(-tb * 20)
            place(heart, fade(th, 0.003, 0.02) * g * 0.8, i * BAR + off + 0.0 * BEAT)
    shim = (np.sin(2 * np.pi * snap(mtof(74)) * t) + np.sin(2 * np.pi * snap(mtof(75)) * t)) * 0.07
    shim *= 0.5 + 0.5 * np.sin(2 * np.pi * 1 * t / 2 * 1.0 + 0.5)  # 0.5 Hz swell, minor-2nd beating
    return reverb(drone * 0.18 + heart * 0.5 + shim, 0.2, 0.6)

# ---------- one-shots ----------
def shot(length, tail=0.0):
    return np.zeros(int(length * SR))

def sting_page():
    b = shot(2.0)
    r = noise_band(0.9, 800, 7000) * (rng.random(int(0.9 * SR)) ** 3)  # crackle
    r = np.convolve(r, np.ones(6) / 6, "same") * np.hanning(len(r)) ** 0.7
    place(b, r * 0.5, 0.0, False)
    place(b, harp(mtof(74), 1.2, 0.6), 0.35, False); place(b, celesta(mtof(81), 1.3, 0.65), 0.65, False)
    place(b, celesta(mtof(86), 1.0, 0.35), 0.95, False)
    return reverb(b[: int(1.8 * SR)], 0.3, 0.5, False)

def sting_solve():
    b = shot(3.2)
    for j, m in enumerate([38, 45, 54, 61, 64, 69, 73]): place(b, piano(mtof(m), 2.4, 0.7), 0.02 + j * 0.11, False)
    for j, m in enumerate([53, 60, 64, 67, 72, 76, 79]): place(b, piano(mtof(m), 2.4, 0.65), 0.9 + j * 0.12, False)
    for m in (50, 57, 61, 64, 69): place(b, bowed(mtof(m), 3.0, 0.22, 8, 1.2, 1.0, 0.5, 6), 0.1, False)
    for j in range(10): place(b, bell(mtof(PENT[j % len(PENT)] + 12), 1.2, 0.18, 3.0), 1.2 + j * 0.15, False)
    return reverb(b, 0.35, 0.9, False)

def sting_fail():
    b = shot(2.4)
    for j, m in enumerate([81, 79, 77, 76, 74]): place(b, piano(mtof(m), 1.2, 0.5 - j * 0.04), 0.05 + j * 0.28, False)
    for m in (50, 57, 65): place(b, piano(mtof(m), 1.8, 0.45), 1.45, False)
    w = noise_band(1.6, 1500, 6000) * np.hanning(int(1.6 * SR)) ** 2 * 0.1
    place(b, w, 0.3, False)
    return reverb(b[: int(2.2 * SR)], 0.35, 0.8, False)

def motif_bird():
    b = shot(1.5)
    for j, (a, c) in enumerate([(81, 84), (84, 88), (86, 91), (88, 84), (91, 93)]):
        place(b, glide(mtof(a), mtof(c), 0.12, 0.5, 14, 3), 0.05 + j * 0.17, False)
    place(b, celesta(mtof(93), 0.6, 0.3), 0.95, False)
    return reverb(b, 0.25, 0.5, False)

def motif_shard():
    b = shot(1.5)
    for j, m in enumerate([88, 86, 83, 81, 76]): place(b, bell(mtof(m), 1.2, 0.55, 3.5), 0.03 + j * 0.2, False)
    place(b, bell(mtof(77), 1.0, 0.3, 3.0), 0.03, False)
    place(b, brush(0.05, 0.4) * 2, 0.0, False)
    return reverb(b, 0.3, 0.6, False)

def motif_ember():
    b = shot(1.5)
    for j, m in enumerate([50, 53, 57, 60]): place(b, bowed(mtof(m), 1.2, 0.5, 10, 0.18, 0.5, 0.4, 5), 0.02 + j * 0.3, False)
    place(b, piano(mtof(62), 1.0, 0.5), 0.9, False)
    cr = noise_band(1.4, 400, 3000) * (rng.random(int(1.4 * SR)) > 0.995) * 3
    cr = np.convolve(cr, np.hanning(40), "same")
    place(b, cr * 0.4, 0.0, False)
    return reverb(b, 0.25, 0.5, False)

def echo(motif, shift, inst, taps):
    m = motif()
    src = np.zeros(int(2.2 * SR)); place(src, m, 0, False)
    out = delay_fx(src, taps, False)
    # tint: add shifted-pitch re-voicing using resampling (fifth/octave cross-spread colour)
    idx = np.arange(0, len(src) - 1, 2 ** (shift / 12.0)); sh = np.interp(idx, np.arange(len(src)), src)
    tint = np.zeros(len(src)); tint[: len(sh)] = sh[: len(src)]
    out += 0.5 * delay_fx(tint, [(0.35, 0.4), (0.7, 0.2)], False)
    return reverb(out, 0.6, 1.0, False)

ASSETS = [
    ("BtpMusicBase", base, True), ("BtpSpread1Affinities", spread1, True), ("BtpSpread2Reflection", spread2, True),
    ("BtpSpread3Elements", spread3, True), ("BtpSpread4Smoke", spread4, True), ("BtpSpread5Empire", spread5, True),
    ("BtpTensionLayer", tension, True),
    ("BtpStingPageTurn", sting_page, False), ("BtpStingSolve", sting_solve, False), ("BtpStingFailReset", sting_fail, False),
    ("BtpMotifBird", motif_bird, False), ("BtpMotifShard", motif_shard, False), ("BtpMotifEmber", motif_ember, False),
    ("BtpMotifBirdEcho", lambda: echo(motif_bird, 7, None, [(0.33, 0.45), (0.66, 0.25)]), False),
    ("BtpMotifShardEcho", lambda: echo(motif_shard, 12, None, [(0.4, 0.4), (0.8, 0.22)]), False),
    ("BtpMotifEmberEcho", lambda: echo(motif_ember, -5, None, [(0.5, 0.4), (1.0, 0.2)]), False),
]
ONE_SHOT_LEN = {"Page": 1.8, "Solve": 3.2, "Fail": 2.2}

META = """- !<AssetImportMetadata/{a}>
  ImportedAssetIds:
    FileAudioTrack: !<reference> {b}
  ImporterName: FileAudioTrackImporter
  PrimaryAsset: !<reference> {b}
  PackageType: NotAPackage
  LegacyPackagePolicy: ~
  ExtraData:
    {{}}
  AssetDataMap:
    {{}}
  DependentFiles:
    []
  ImporterSettings: !<AssetImporterSettings>
    {{}}
  CompressionSettings: !<own> 00000000-0000-0000-0000-000000000000
"""

def write_wav(path, x):
    pcm = np.clip(np.round(x * 32767), -32767, 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn, loop in ASSETS:
        x = fn()
        if loop: assert len(x) == N, (name, len(x))
        x = finish(x, loop)
        write_wav(os.path.join(OUT, name + ".wav"), x)
        ns = uuid.NAMESPACE_URL
        with open(os.path.join(OUT, name + ".wav.meta"), "w", newline="\n") as f:
            f.write(META.format(a=uuid.uuid5(ns, "btp-music/meta/" + name), b=uuid.uuid5(ns, "btp-music/track/" + name)))
        print(name, round(len(x) / SR, 3), "s peak", round(float(np.max(np.abs(x))), 3))

if __name__ == "__main__":
    main()
