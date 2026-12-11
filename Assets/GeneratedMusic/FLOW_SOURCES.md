# Flow Music-sourced audio (Assets/GeneratedMusic)

The game's score (the loops and the solve phrase) is now BtpMusic's: Assets/BookPages/Music, made by
tools/music/compose.py. The base, five spread loops, tension layer and solve sting that were here were
removed with it (git history has them); BtpAudio plays only the cues below.

The 8 cues left here (page turn, fail reset, keepsake motifs) were generated in Google Flow Music (flowmusic.app, Lyria 3.5 via the Producer chat, instrumental). Source: ~3 min stereo 48 kHz WAV per song, then processed with ffmpeg: mono, 22.05 kHz, 16-bit PCM, loudnorm ~-16 LUFS (TP -1.5).
Loops: 18 s window, 2 s equal-tri crossfade of tail into head => 16.0 s seamless loop (start offsets: base/spreads 40 s into the song, tension 30 s).
One-shots: cut at detected onset from the "stinger"/"motif" suite songs, 10 ms fade-in, tail fade-out. One-shots land ~-20 LUFS (short clips cannot reach -16 integrated). Echo variants are the same cut as the base motif but 2.2 s long (longer natural tail).
The original synthesized WAVs and generator remain available via `python3 tools/generate_music_assets.py` (git history has the originals).

| File | Flow song | Prompt (Producer chat, instrumental) |
|---|---|---|
| BtpStingPageTurn / FailReset | D Dorian Stinger Suite | series of separate short stingers: page-turn chime w/ celesta flourish; bright solve arpeggio to warm Dmaj; gentle descending fail-reset (cut at 27.4 s / 5.4 s / 25.3 s) |
| BtpMotifBird / Shard / Ember (+Echo) | D Dorian Motif Suite | short motifs: flute-like bird trill; icy glass chime; warm low piano+cello (cut at 6.15 s / 12.0 s / 17.9 s) |

Caveat: the stinger/motif suites did not come out as cleanly separated clips; cut points were chosen from onset/spectral analysis and not by ear. Audition on device and re-cut if needed.
