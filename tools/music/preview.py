"""
Listening previews of the music, one per spread: the loops play twice (43.6 s) with their volumes
moved the way the puzzle would move them, then the spread's solve phrase. For judging the music
off the glasses; the game does the same fades live.

Usage: python tools/music/preview.py <masters dir>   (writes <masters dir>/previews/*.wav)
"""

import os
import sys

import numpy as np
from scipy.io import wavfile

SR = 48000
LOOP = 1047273


def load(masters, name):
    sr, x = wavfile.read(os.path.join(masters, name + ".wav"))
    assert sr == SR
    return x.astype(np.float64)


def env(points, n):
    """Piecewise-linear gain over n samples from (seconds, gain) points."""
    t = np.arange(n) / SR
    xs, ys = zip(*points)
    return np.interp(t, xs, ys)


# For each spread: the loops with their gain over time (seconds, gain), then the solve one-shot.
PLANS = {
    "i": ([("btp_i_a_two_rooms", [(0, 1), (43.6, 1)]),
           ("btp_i_c_empty_perch", [(0, 1), (8, 1), (18, 0.15), (43.6, 0.15)]),   # nest slides in...
           ("btp_i_b_eggs_cage", [(0, 0.15), (8, 0.15), (18, 1), (43.6, 1)]),      # ...the perch slides out
           ("btp_i_d_freed_bird", [(0, 0), (22, 0), (24, 0.8), (43.6, 0.8)])],     # the bird is freed
          "btp_i_z_together"),
    "ii": ([("btp_ii_a_twin_apples", [(0, 1), (43.6, 1)]),
            ("btp_ii_b_bowler", [(0, 0), (4, 0.9), (12, 0.9), (15, 0), (43.6, 0)]),  # aimed at the hat
            ("btp_ii_c_brass_stop", [(0, 0), (13, 0), (16, 0.9), (24, 0.9), (27, 0), (43.6, 0)]),
            ("btp_ii_d_bird_in_glass", [(0, 0), (25, 0), (28, 0.9), (43.6, 0.9)])],  # the bird in the mirror
           "btp_ii_z_face_revealed"),
    "iii": ([("btp_iii_a_baluster", [(0, 1), (43.6, 1)]),
             ("btp_iii_c_frost", [(0, 1), (26, 1), (36, 0), (43.6, 0)]),
             ("btp_iii_b_flame", [(0, 0), (6, 0), (16, 0.9), (43.6, 0.9)]),         # the valve opens
             ("btp_iii_d_thaw", [(0, 0), (26, 0), (36, 1), (43.6, 1)])],            # the beam reaches the ice
            "btp_iii_z_released"),
    "iv": ([("btp_iv_a_gravity_normal", [(0, 1), (10, 1), (13, 0), (30, 0), (33, 1), (43.6, 1)]),
            ("btp_iv_b_weightless", [(0, 0), (10, 0), (13, 1), (20, 1), (23, 0), (43.6, 0)]),
            ("btp_iv_c_upside_down", [(0, 0), (20, 0), (23, 1), (30, 1), (33, 0.5), (43.6, 0.5)]),  # the other room
            ("btp_iv_d_twelve_forty_three", [(0, 0), (38, 0), (40, 0.9), (43.6, 0.9)])],  # the clock restarts
           "btp_iv_z_clock_ticks_again"),
    "v": ([("btp_v_a_day", [(0, 1), (12, 1), (22, 0), (32, 0), (40, 1), (43.6, 1)]),
           ("btp_v_b_night", [(0, 0), (12, 0), (22, 1), (43.6, 1)]),
           ("btp_v_c_night_gate", [(0, 0), (24, 0), (27, 0.8), (43.6, 0.8)])],
          "btp_v_d_night_under_day_sky"),
}


def main():
    masters = sys.argv[1]
    out_dir = os.path.join(masters, "previews")
    os.makedirs(out_dir, exist_ok=True)
    n = 2 * LOOP
    for spread, (layers, solve) in PLANS.items():
        mix = np.zeros(n)
        for name, pts in layers:
            x = np.tile(load(masters, name), 2)[:n]
            mix += x * env(pts, n)
        end = load(masters, solve)
        out = np.concatenate([mix, end])
        out *= 10 ** (-3 / 20) / max(1e-9, np.max(np.abs(out)))
        path = os.path.join(out_dir, f"btp_preview_{spread}.wav")
        wavfile.write(path, SR, (out * 32767).astype(np.int16))
        print(path, f"{len(out) / SR:.1f} s")


if __name__ == "__main__":
    main()
