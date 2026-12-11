"""
Between Two Pages: the music, composed in code and rendered with sampled instruments.

Follows the music brief (one motif in D Dorian, 3/4, 66 BPM; 8-bar loops of 21.818 s that stay in
sync; one-shots per spread). Every track is written as MIDI and rendered by FluidSynth with the
GeneralUser GS SoundFont (free for commercial music, see its LICENSE.txt), then:
  - loops: rendered three times over and the middle pass kept, so the loop point is seamless and
    reverb tails are baked into its start;
  - one-shots: rendered once with a tail and a short fade;
  - every stem mastered for small speakers: a 110 Hz low cut, a 3:1 compressor and a peak limiter (all run
    circularly on loops so the seam stays clean);
  - a spread's loops are scaled together so all of them playing at once peak at -3 dBFS.

Writes float WAV masters to MASTERS and mono MP3s for the Lens to Assets/BookPages/Music/.

Usage: python tools/music/compose.py <fluidsynth.exe> <GeneralUser-GS.sf2> <masters dir> [ID ...]
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile

import lameenc
import mido
import warnings

import numpy as np
from scipy.io import wavfile

SR = 48000
TPB = 480
BEAT_US = 909091  # 66 BPM
BEAT_S = BEAT_US / 1e6
LOOP_BEATS = 24  # 8 bars of 3/4
LOOP_SAMPLES = round(LOOP_BEATS * BEAT_S * SR)
MP3_KBPS = 112

# General MIDI programs (0-based).
PIANO, CELESTA, GLOCK, MUSICBOX, VIBES = 0, 8, 9, 10, 11
CLARINET, BASSOON, FLUTE = 71, 70, 73
CELLO, PIZZ, HARP, STRINGS, SLOWSTR = 42, 45, 46, 48, 49
WARMPAD, BOWEDPAD, WOODBLOCK = 89, 92, 115

# ---- the shared motif: (start beat, length in beats, MIDI pitch) ----
MOTIF = [
    (0, 2, 69), (2, 1, 65),             # 1  A4 F4
    (3, 3, 67),                         # 2  G4
    (6, 1, 64), (7, 1, 65), (8, 1, 62),  # 3  E4 F4 D4
    (9, 3, 57),                         # 4  A3
    (12, 2, 72), (14, 1, 71),           # 5  C5 B4
    (15, 1, 69), (16, 1, 67), (17, 1, 65),  # 6  A4 G4 F4
    (18, 2, 64), (20, 1, 67),           # 7  E4 G4
    (21, 3, 62),                        # 8  D4
]
# One chord per bar: (bass, voicing). Dm | G | Dm | Am | C | G | Am | Dm, all in D Dorian.
CHORDS = [
    (50, [53, 57, 62]), (43, [55, 59, 62]), (50, [53, 57, 62]), (45, [57, 60, 64]),
    (48, [55, 60, 64]), (43, [55, 59, 62]), (45, [57, 60, 64]), (50, [53, 57, 62]),
]
D4 = 62


def invert(p: int) -> int:
    """Upside down around D4. D Dorian is its own mirror (steps 2 1 2 2 2 1 2), so this stays in key."""
    return 2 * D4 - p


def motif(shift=0, vel=72, bars=range(1, 9), fn=lambda p: p, legato=1.0):
    out = []
    for s, d, p in MOTIF:
        if s // 3 + 1 in bars:
            out.append((s, d * legato, fn(p) + shift, vel))
    return out


def waltz(bass_vel=46, chord_vel=34, fn=lambda p: p, bass_shift=0, chord_shift=0, bars=range(1, 9)):
    """Satie-style accompaniment: bass on beat 1, the chord on beats 2 and 3."""
    out = []
    for i, (bass, chord) in enumerate(CHORDS):
        if i + 1 not in bars:
            continue
        b = i * 3
        if bass_vel:
            out.append((b, 2.8, fn(bass) + bass_shift, bass_vel))
        if chord_vel:
            for beat in (1, 2):
                for p in chord:
                    out.append((b + beat, 0.85, fn(p) + chord_shift, chord_vel - (4 if beat == 2 else 0)))
    return out


def held_chords(vel=40, shift=0, fn=lambda p: p, with_bass=False):
    """Each bar's chord held for the whole bar (no pulse)."""
    out = []
    for i, (bass, chord) in enumerate(CHORDS):
        notes = ([bass] if with_bass else []) + chord
        for p in notes:
            out.append((i * 3, 3.0, fn(p) + shift, vel))
    return out


def fifths(pattern, vel=40, arp=True, octave=0):
    """Open fifths (no thirds) per bar, from a list of 8 roots; arpeggiated in eighths or held."""
    out = []
    for i, root in enumerate(pattern):
        tones = [root, root + 7, root + 14, root + 19]
        if arp:
            seq = tones + tones[2::-1]
            for k, p in enumerate(seq):
                out.append((i * 3 + k * 0.5, 0.9, p + octave, vel - (6 if k % 2 else 0)))
        else:
            for p in tones[:2]:
                out.append((i * 3, 3.0, p + octave, vel))
    return out


class Part:
    def __init__(self, program, notes, volume=100, reverb=40, chorus=0, pedal=False):
        self.program = program
        self.notes = notes
        self.volume = volume
        self.reverb = reverb
        self.chorus = chorus
        self.pedal = pedal


class Track:
    def __init__(self, tid, title, fname, parts, loop=True, length_beats=LOOP_BEATS, room=0.45,
                 reverse_of=None, tail_s=2.5, gain=1.0):
        self.tid, self.title, self.fname = tid, title, fname
        self.parts = parts
        self.loop = loop
        self.length_beats = length_beats
        self.room = room
        self.reverse_of = reverse_of
        self.tail_s = tail_s
        self.gain = gain


# ---- rendering ----

def build_midi(parts, reps, total_beats, path):
    mid = mido.MidiFile(ticks_per_beat=TPB, type=1)
    meta = mido.MidiTrack()
    meta.append(mido.MetaMessage("set_tempo", tempo=BEAT_US, time=0))
    meta.append(mido.MetaMessage("time_signature", numerator=3, denominator=4, time=0))
    mid.tracks.append(meta)
    channels = [c for c in range(16) if c != 9]
    for idx, part in enumerate(parts):
        ch = channels[idx]
        ev = []  # (tick, order, msg)
        ev.append((0, 0, mido.Message("program_change", channel=ch, program=part.program)))
        ev.append((0, 0, mido.Message("control_change", channel=ch, control=7, value=part.volume)))
        ev.append((0, 0, mido.Message("control_change", channel=ch, control=91, value=part.reverb)))
        ev.append((0, 0, mido.Message("control_change", channel=ch, control=93, value=part.chorus)))
        for r in range(reps):
            off = r * LOOP_BEATS
            for s, d, p, v in part.notes:
                if not 0 <= p <= 127:
                    continue
                if s < 0:  # a pickup before beat 1 belongs to the end of the previous pass
                    s += LOOP_BEATS
                on = round((s + off) * TPB)
                offt = round((s + off + d) * TPB) - 1
                ev.append((on, 2, mido.Message("note_on", channel=ch, note=int(p), velocity=int(max(1, min(127, v))))))
                ev.append((max(on + 1, offt), 1, mido.Message("note_off", channel=ch, note=int(p), velocity=0)))
            if part.pedal:
                for bar in range(LOOP_BEATS // 3):
                    t = round((off + bar * 3) * TPB)
                    ev.append((t, 0, mido.Message("control_change", channel=ch, control=64, value=0)))
                    ev.append((t + 20, 0, mido.Message("control_change", channel=ch, control=64, value=127)))
        end = round(total_beats * TPB)
        ev.append((end, 3, mido.Message("control_change", channel=ch, control=64, value=0)))
        ev.sort(key=lambda e: (e[0], e[1]))
        tr = mido.MidiTrack()
        last = 0
        for t, _, msg in ev:
            tr.append(msg.copy(time=t - last))
            last = t
        mid.tracks.append(tr)
    mid.save(path)


def render(fluid, sf2, track: Track) -> np.ndarray:
    reps = 3 if track.loop else 1
    tail_beats = track.tail_s / BEAT_S
    total = reps * track.length_beats + tail_beats
    with tempfile.TemporaryDirectory() as tmp:
        mpath = os.path.join(tmp, "t.mid")
        wpath = os.path.join(tmp, "t.wav")
        build_midi(track.parts, reps, total, mpath)
        cmd = [fluid, "-ni", "-q", "-r", str(SR), "-g", "0.6", "-R", "1", "-C", "0",
               "-o", "audio.file.format=float", "-o", f"synth.reverb.room-size={track.room}",
               "-o", "synth.reverb.width=0.8", "-o", "synth.reverb.damp=0.35",
               "-F", wpath, sf2, mpath]
        subprocess.run(cmd, check=True, capture_output=True)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", wavfile.WavFileWarning)
            rate, data = wavfile.read(wpath)
    assert rate == SR, rate
    mono = data.astype(np.float64).mean(axis=1) if data.ndim == 2 else data.astype(np.float64)
    if track.loop:
        n = LOOP_SAMPLES
        start = round(track.length_beats * BEAT_S * SR)
        seg = mono[start:start + n].copy()
        if len(seg) < n:
            seg = np.pad(seg, (0, n - len(seg)))
        # Seamless seam: blend the last 50 ms into what led into the first sample (the end of the
        # previous pass), so the loop's end runs straight into its start even where vibrato or
        # chorus phase differs between passes.
        xf = int(0.05 * SR)
        w = np.linspace(0, 1, xf)
        seg[-xf:] = seg[-xf:] * (1 - w) + mono[start - xf:start] * w
        return seg * track.gain
    n = round((track.length_beats * BEAT_S + track.tail_s) * SR)
    seg = mono[:n]
    if len(seg) < n:
        seg = np.pad(seg, (0, n - len(seg)))
    fade = min(len(seg), int(0.25 * SR))
    seg[-fade:] *= np.linspace(1, 0, fade)
    return seg * track.gain


HPF_HZ = 110        # Spectacles' speakers give nothing below ~150 Hz; lows only eat headroom
COMP_ABOVE_DB = -4  # threshold: relative to the track's own RMS
COMP_RATIO = 3.0
COMP_ATTACK_S = 0.005
COMP_RELEASE_S = 0.2
COMP_BLOCK_S = 0.002
LIMIT_CREST_DB = 10  # limiter ceiling: this far over the RMS...
LIMIT_MAX_DB = 8     # ...but never shaving more than this off a peak (keeps plucks and ticks alive)
LIMIT_WIN_S = 0.01


def _circular(fn, x: np.ndarray, loop: bool) -> np.ndarray:
    """Run a stateful process so a loop's state wraps: process three copies, keep the middle."""
    if not loop:
        return fn(x)
    n = len(x)
    return fn(np.concatenate([x, x, x]))[n:2 * n]


def master(x: np.ndarray, loop: bool) -> np.ndarray:
    """Make a stem read on small speakers: cut the lows, then compress its loud moments down."""
    from scipy.signal import butter, sosfilt

    sos = butter(2, HPF_HZ, btype="highpass", fs=SR, output="sos")
    x = _circular(lambda s: sosfilt(sos, s), x, loop)

    rms_db = 10 * np.log10(max(1e-12, np.mean(x ** 2)))
    thr = rms_db + COMP_ABOVE_DB
    block = int(COMP_BLOCK_S * SR)

    def comp(s: np.ndarray) -> np.ndarray:
        nb = len(s) // block + 1
        padded = np.pad(s, (0, nb * block - len(s)))
        lvl = 10 * np.log10(np.maximum(1e-12, np.mean(padded.reshape(nb, block) ** 2, axis=1)))
        over = np.maximum(0.0, lvl - thr)
        want = -over * (1 - 1 / COMP_RATIO)          # gain reduction in dB, <= 0
        a_att = np.exp(-COMP_BLOCK_S / COMP_ATTACK_S)
        a_rel = np.exp(-COMP_BLOCK_S / COMP_RELEASE_S)
        g = np.empty(nb)
        cur = 0.0
        for i, w in enumerate(want):
            a = a_att if w < cur else a_rel
            cur = a * cur + (1 - a) * w
            g[i] = cur
        centres = (np.arange(nb) + 0.5) * block
        gain = 10 ** (np.interp(np.arange(len(s)), centres, g) / 20)
        return s * gain

    x = _circular(comp, x, loop)

    # Look-ahead peak limiter: the gain each sample needs, held as a minimum over 2 windows and
    # smoothed over 1, so the smoothed gain is always at or under what each peak needs.
    from scipy.ndimage import minimum_filter1d, uniform_filter1d

    r = np.sqrt(np.mean(x ** 2))
    ceil = max(r * 10 ** (LIMIT_CREST_DB / 20), np.max(np.abs(x)) * 10 ** (-LIMIT_MAX_DB / 20))
    win = int(LIMIT_WIN_S * SR)

    def limit(s: np.ndarray) -> np.ndarray:
        need = np.minimum(1.0, ceil / np.maximum(1e-12, np.abs(s)))
        g = uniform_filter1d(minimum_filter1d(need, size=2 * win + 1), size=win)
        return s * g

    return _circular(limit, x, loop)


def to_mp3(x: np.ndarray, path: str) -> None:
    enc = lameenc.Encoder()
    enc.set_bit_rate(MP3_KBPS)
    enc.set_in_sample_rate(SR)
    enc.set_channels(1)
    enc.set_quality(2)
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    with open(path, "wb") as f:
        f.write(enc.encode(pcm) + enc.flush())


# ---- the tracks (IDs, titles and file names as in the brief's Deliverables) ----

def sting(program, pitches, step=0.5, vel=70, extra=None):
    notes = [(k * step, 1.5, p, vel + 4 * k) for k, p in enumerate(pitches)]
    parts = [Part(program, notes, reverb=60)]
    if extra:
        parts.append(extra)
    return parts


def ending_chord(start, vel=46, program=PIANO):
    return Part(program, [(start, 4, p, vel) for p in (50, 57, 62, 64, 69)], reverb=70, pedal=False)


def tracks() -> list[Track]:
    T = []
    up = lambda n: (lambda p: p + n)

    # I. Elective Affinities: linked opposites.
    T += [
        Track("I-a", "The Two Rooms", "btp_i_a_two_rooms", [Part(PIANO, waltz(40, 28), reverb=50)]),
        Track("I-b", "The Egg's Cage", "btp_i_b_eggs_cage", [Part(MUSICBOX, motif(12, 70, bars=range(1, 5)), reverb=55)]),
        Track("I-c", "The Empty Perch", "btp_i_c_empty_perch", [Part(CELESTA, motif(12, 72, bars=range(5, 9)), reverb=55)]),
        # A birdsong figure from the motif's A-F-G, in the gaps (bars 2, 4, 6, 8).
        Track("I-d", "The Freed Bird", "btp_i_d_freed_bird", [Part(FLUTE, [
            n for b in (1, 3, 5, 7) for n in [
                (b * 3 + 0.0, 0.25, 81, 62), (b * 3 + 0.25, 0.25, 84, 58), (b * 3 + 0.5, 0.5, 81, 60),
                (b * 3 + 1.5, 0.25, 79, 52), (b * 3 + 1.75, 0.75, 77, 56)]], reverb=60)]),
        Track("I-s", "The Catch", "btp_i_s_catch", sting(CELESTA, [74, 77, 81, 88], step=0.25), loop=False, length_beats=1.5),
        Track("I-z", "Together", "btp_i_z_together", [
            Part(MUSICBOX, [(s - 18, d, p + 12, 74) for s, d, p, _ in motif(0, bars=range(7, 9))], reverb=60),
            Part(CELESTA, [(s - 18, d, p, 60) for s, d, p, _ in motif(0, bars=range(7, 9))], reverb=60),
            ending_chord(6)], loop=False, length_beats=9, tail_s=3),
    ]

    # II. The Treachery of Reflection: mirror and aim.
    T += [
        Track("II-a", "Twin Apples", "btp_ii_a_twin_apples", [
            Part(PIANO, waltz(40, 26), reverb=45),
            Part(PIZZ, [(i * 3 + b, 0.4, p + 12, 34) for i, (_, ch) in enumerate(CHORDS) for b in (1, 2) for p in ch[1:2]], reverb=40)]),
        Track("II-b", "The Bowler", "btp_ii_b_bowler", [Part(CLARINET, motif(-12, 64, fn=lambda p: p if p >= 60 else p + 12, legato=0.95), reverb=35)]),
        Track("II-c", "The Brass Stop", "btp_ii_c_brass_stop", [Part(PIZZ, [
            (b, 0.4, p, 66) for s, d, p, _ in motif() for b in range(int(s), int(s + d))], reverb=40)]),
        Track("II-e", "Bird out of the Glass", "btp_ii_e_bird_out_of_glass", [Part(CELESTA, motif(12, 70) + [
            (s - 0.25, 0.25, p + 14, 44) for s, d, p, _ in motif() if d >= 2], reverb=70)], room=0.7),
        Track("II-d", "Bird in the Glass", "btp_ii_d_bird_in_glass", [], reverse_of="II-e"),
        Track("II-s", "The Glint", "btp_ii_s_glint", sting(GLOCK, [81, 86, 93], step=0.33), loop=False, length_beats=1.5),
        Track("II-z", "One Face Revealed", "btp_ii_z_face_revealed", [
            Part(CLARINET, [(s - 12, d, p, 70) for s, d, p, _ in motif(0, bars=range(5, 9))], reverb=45),
            Part(PIANO, [(s - 12, d, p, v) for s, d, p, v in waltz(36, 26, bars=range(5, 9))], reverb=45),
            ending_chord(12, program=PIANO)], loop=False, length_beats=15, tail_s=3),
    ]

    # III. Flame and Frost: heat and cold.
    sparse = [(0, 3, 50, 38), (0, 3, 57, 32), (6, 3, 53, 34), (6, 3, 60, 30),
              (12, 3, 48, 34), (12, 3, 55, 30), (18, 3, 45, 34), (18, 3, 52, 30)]
    frost = [(0, 24, p, 44) for p in (74, 76, 81)]
    tremolo = [(k * 0.5, 0.45, 81 if k % 2 == 0 else 88, 26) for k in range(48)]
    T += [
        Track("III-a", "The Baluster", "btp_iii_a_baluster", [Part(PIANO, sparse, reverb=60, pedal=True)], room=0.6),
        Track("III-b", "Flame", "btp_iii_b_flame", [Part(CELLO, motif(-12, 74, fn=lambda p: p if p >= 60 else p + 12, legato=1.0), reverb=45)]),
        Track("III-c", "Frost", "btp_iii_c_frost", [Part(BOWEDPAD, frost, reverb=80), Part(CELESTA, tremolo, reverb=80)], room=0.75),
        Track("III-d", "Thaw", "btp_iii_d_thaw", [
            Part(BOWEDPAD, [(0, 9, p, 40) for p in (74, 76, 81)] + motif(12, 48, bars=range(4, 9)), reverb=80),
            Part(CELESTA, motif(12, 40, bars=range(1, 9)), reverb=80)], room=0.75),
        Track("III-s", "The Valve", "btp_iii_s_valve", sting(BASSOON, [50, 57, 62], step=0.5, vel=70), loop=False, length_beats=2),
        Track("III-z", "Released", "btp_iii_z_released", [
            Part(CELLO, [(s - 18, d, p - 12, 72) for s, d, p, _ in motif(0, bars=range(7, 9))], reverb=60),
            Part(CELESTA, [(s - 18, d, p + 12, 62) for s, d, p, _ in motif(0, bars=range(7, 9))], reverb=60),
            ending_chord(6, program=BOWEDPAD)], loop=False, length_beats=9, tail_s=3, room=0.7),
    ]

    # IV. The Weight of Smoke: gravity. IV-a and IV-c are often heard together (left/right rooms).
    T += [
        Track("IV-a", "Gravity Normal", "btp_iv_a_gravity_normal", [
            Part(PIANO, motif(0, 66) + waltz(52, 30), reverb=40)]),
        Track("IV-b", "Weightless", "btp_iv_b_weightless", [
            Part(PIANO, motif(12, 54), reverb=110, pedal=True),
            Part(WARMPAD, held_chords(36), reverb=110)], room=0.95),
        Track("IV-c", "Upside Down", "btp_iv_c_upside_down", [
            Part(CLARINET, motif(0, 64, fn=invert), reverb=45),
            Part(PIANO, waltz(0, 26, fn=invert) + [(i * 3, 1.5, invert(b) + 12, 40) for i, (b, _) in enumerate(CHORDS)], reverb=45)]),
        Track("IV-d", "Twelve Forty-Three", "btp_iv_d_twelve_forty_three", [
            Part(WOODBLOCK, [(b, 0.2, 76 if b % 3 == 0 else 77, 70 if b % 3 == 0 else 50) for b in range(24)], reverb=20)]),
        Track("IV-s", "The Hatch", "btp_iv_s_hatch", sting(PIZZ, [50, 57, 62, 69], step=0.25, vel=74), loop=False, length_beats=2),
        Track("IV-z", "The Clock Ticks Again", "btp_iv_z_clock_ticks_again", [
            Part(WOODBLOCK, [(b, 0.2, 76, 60) for b in range(9)], reverb=20),
            Part(PIANO, [(s - 18, d, p, 70) for s, d, p, _ in motif(0, bars=range(7, 9))] + [(s - 18, d, p, v) for s, d, p, v in waltz(46, 28, bars=range(7, 9))], reverb=45),
            ending_chord(6)], loop=False, length_beats=9, tail_s=3),
    ]

    # V. The Empire of Time: day and night. No F# anywhere, so day and night can sound together.
    roots = [50, 43, 50, 45, 48, 43, 45, 50]
    T += [
        Track("V-a", "Day", "btp_v_a_day", [
            Part(HARP, fifths(roots, 52, arp=True, octave=12), reverb=55),
            Part(STRINGS, fifths(roots, 34, arp=False, octave=12), reverb=55)]),
        Track("V-b", "Night", "btp_v_b_night", [
            Part(PIANO, motif(-12, 56, fn=lambda p: p if p >= 55 else p + 12) + fifths(roots, 34, arp=False, octave=0), reverb=70, pedal=True)], room=0.7),
        Track("V-c", "The Night Gate", "btp_v_c_night_gate", [Part(SLOWSTR, [(0, 24, 50, 46), (0, 24, 57, 40)], reverb=70)], room=0.7),
        Track("V-s", "The Wedge", "btp_v_s_wedge", sting(CELESTA, [74, 81], step=0.33, vel=74, extra=Part(HARP, [(0, 2, 62, 60)], reverb=50)), loop=False, length_beats=1.5),
        Track("V-d", "Night Under a Day Sky", "btp_v_d_night_under_day_sky", [
            Part(HARP, fifths(roots[:2], 48, arp=True, octave=12), reverb=60),
            Part(PIANO, fifths(roots[:2], 34, arp=False) + [(6 + s - 12, d, p, 56) for s, d, p, _ in motif(-12, bars=range(5, 9))], reverb=70, pedal=True),
            Part(MUSICBOX, [(6 + s - 12, d, p + 12, 72) for s, d, p, _ in motif(0, bars=range(5, 9))], reverb=65),
            ending_chord(18, vel=44)], loop=False, length_beats=21, tail_s=3, room=0.7),
    ]
    return T


SPREAD_OF = lambda tid: tid.split("-")[0]


def main():
    fluid, sf2, masters = sys.argv[1:4]
    only = set(sys.argv[4:])
    here = os.path.dirname(os.path.abspath(__file__))
    lens_dir = os.path.normpath(os.path.join(here, "..", "..", "Assets", "BookPages", "Music"))
    os.makedirs(masters, exist_ok=True)
    os.makedirs(lens_dir, exist_ok=True)

    all_tracks = tracks()
    audio: dict[str, np.ndarray] = {}
    for t in all_tracks:
        if t.reverse_of:
            continue
        audio[t.tid] = render(fluid, sf2, t)
    for t in all_tracks:
        if t.reverse_of:
            audio[t.tid] = audio[t.reverse_of][::-1].copy()
    for t in all_tracks:
        audio[t.tid] = master(audio[t.tid], t.loop)

    # Level each loop by loudness first (beds and the clock 6 dB under the melodic layers), so any
    # layer the game fades up sits at a comparable level; then scale each spread's loops together
    # so all of them at once peak at -3 dBFS.
    quiet = {"I-a", "II-a", "III-a", "IV-d", "V-c"}
    for t in all_tracks:
        if t.loop:
            x = audio[t.tid]
            rms = np.sqrt(np.mean(x ** 2))
            want = 0.1 * (0.5 if t.tid in quiet else 1.0)
            audio[t.tid] = x * min(want / max(1e-9, rms), 0.9 / max(1e-9, np.max(np.abs(x))))
    target = 10 ** (-3 / 20)
    for spread in sorted({SPREAD_OF(t.tid) for t in all_tracks}):
        loops = [t for t in all_tracks if t.loop and SPREAD_OF(t.tid) == spread]
        mix = sum(audio[t.tid] for t in loops)
        k = target / max(1e-9, np.max(np.abs(mix)))
        for t in loops:
            audio[t.tid] = audio[t.tid] * k
    for t in all_tracks:
        if not t.loop:
            audio[t.tid] = audio[t.tid] * (target / max(1e-9, np.max(np.abs(audio[t.tid]))))

    print(f"{'ID':6} {'title':28} {'secs':>6} {'peak dB':>8} {'rms dB':>7}")
    for t in all_tracks:
        if only and t.tid not in only:
            continue
        x = audio[t.tid]
        wavfile.write(os.path.join(masters, t.fname + ".wav"), SR, x.astype(np.float32))
        to_mp3(x, os.path.join(lens_dir, t.fname + ".mp3"))
        peak = 20 * np.log10(max(1e-9, np.max(np.abs(x))))
        rms = 20 * np.log10(max(1e-9, np.sqrt(np.mean(x ** 2))))
        print(f"{t.tid:6} {t.title:28} {len(x) / SR:6.2f} {peak:8.1f} {rms:7.1f}")


if __name__ == "__main__":
    main()
