# Flow Music-sourced audio (Assets/GeneratedMusic)

All 16 WAVs were replaced with cues generated in Google Flow Music (flowmusic.app, Lyria 3.5 via the Producer chat, instrumental). Source: ~3 min stereo 48 kHz WAV per song, then processed with ffmpeg: mono, 22.05 kHz, 16-bit PCM, loudnorm ~-16 LUFS (TP -1.5).
Loops: 18 s window, 2 s equal-tri crossfade of tail into head => 16.0 s seamless loop (start offsets: base/spreads 40 s into the song, tension 30 s).
One-shots: cut at detected onset from the "stinger"/"motif" suite songs, 10 ms fade-in, tail fade-out. One-shots land ~-20 LUFS (short clips cannot reach -16 integrated). Echo variants are the same cut as the base motif but 2.2 s long (longer natural tail).
The original synthesized WAVs and generator remain available via `python3 tools/generate_music_assets.py` (git history has the originals).
Note: Spread 3 keeps the in-repo filename `BtpSpread3Elements.wav` (code references it); content is the flame-vs-frost cue.

| File | Flow song | Prompt (Producer chat, instrumental) |
|---|---|---|
| BtpMusicBase | Velvet Pendulum | 72 BPM 3/4 waltz in D Dorian, calm surreal Satie/Magritte style, soft felt piano, gentle warm string pad, delicate music box. Sparse and steady. |
| BtpSpread1Affinities | Morning Aviary Waltz | warm bright birdsong-tinged pastoral waltz, soft piano, pizzicato strings, flute-like songbird warbles, music box, same 72 BPM 3/4 D Dorian |
| BtpSpread2Reflection | Mirrored Glass Waltz | glassy, mirrored, reflective: glass harmonica, vibraphone, celesta, soft piano with echoing mirrored delay |
| BtpSpread3Elements | Frost and Ember Waltz | warm vs icy timbres alternating: warm cello+piano vs icy glassy bells and frosty pads |
| BtpSpread4Smoke | Midnight Platform Waltz | train and smoky: soft train-like brush pulse, low smoky clarinet melody, muted piano |
| BtpSpread5Empire | Imperial Dawn Waltz | night turning to day, celesta lead over soft piano and warm strings, regal but gentle |
| BtpTensionLayer | Low Tremolo Swell | subtle rising tension, low sustained tremolo strings slowly swelling, no melody |
| BtpStingPageTurn / Solve / FailReset | D Dorian Stinger Suite | series of separate short stingers: page-turn chime w/ celesta flourish; bright solve arpeggio to warm Dmaj; gentle descending fail-reset (cut at 27.4 s / 5.4 s / 25.3 s) |
| BtpMotifBird / Shard / Ember (+Echo) | D Dorian Motif Suite | short motifs: flute-like bird trill; icy glass chime; warm low piano+cello (cut at 6.15 s / 12.0 s / 17.9 s) |

Caveat: the stinger/motif suites did not come out as cleanly separated clips; cut points were chosen from onset/spectral analysis and not by ear. Audition on device and re-cut if needed.
