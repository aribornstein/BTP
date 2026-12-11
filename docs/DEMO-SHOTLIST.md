# Demo Shot List (Issue #10)

Deliverables: one 15 s shareable cut, one full ~5 min Spectacles run (backup), one browser-prototype clip in `docs/media/`.

## Reference: the arc

| Spread | Title | Keepsake | Core beat |
|---|---|---|---|
| I | Elective Affinities | bird (picked up) | Slide nest in, pull brass catch, swing cage door; carry the freed bird across the spine to the egg's cage |
| II | The Treachery of Reflection | bird in, shard out | Slide apple to its stop, swing mirror panel; carry the bird into the glass; it returns with a shard |
| III | Flame and Frost | shard, then ember | Open valve, tilt the book so heat climbs the baluster; balance meltwater (too steep refreezes); optional shard adds firelight; ice lets go, ember stays lit in the shard |
| IV | The Weight of Smoke | ember | Gravity-mirror train/coal-wagon room (keep the ember dry: failing drowns it) |
| V | The Empire of Time | ember lands in lamp | Open both gates (wedge at right gate, sun back to left); carry ember to the lamp; night pools under a daylight sky |
| Finale | Ceci n'est pas une Lens. | none | Dove lifts off the page, circles the room, returns, cover closes, caption, then "Read again" |

Audio: the score is BtpMusic's per-puzzle loops (`Assets/BookPages/Music/btp_<spread>_*`), with a step sting and a solve phrase per spread; cues `BtpStingPageTurn` / `BtpStingFailReset` and motifs `BtpMotifBird|Shard|Ember` (+`Echo` on the next spread).

Status caveat: the browser prototype has 4 spreads (I, II, III, Empire as IV) and no finale yet. Lens has 5. Capture the 15 s cut on device; browser clip is the fallback and covers I–III plus the Empire.

## 1. 15-Second Shareable Clip

Framing: 3/4 view over the shoulder, book and both hands in frame throughout. Vertical 9:16 crop safe-zone kept centred on the book.

| Time | Shot | Focal point | Audio | Caption | Spectacles / browser notes |
|---|---|---|---|---|---|
| 0:00–0:02 | Closed book on table; cover opens | Cover opening, ghost hand hint | `btp_i_a_two_rooms` fades in | "A pop-up book. Made of light." | Device: start already tracked. Browser: skip, start on Spread I. |
| 0:02–0:04 | Spread I: hand pinches the bird off the cage and carries it across the spine | Bird crossing the gutter | `BtpMotifBird` | none | Device: hands in frame. Browser: mouse drag, show cursor. |
| 0:04–0:06 | Page turn with the bird riding the leaf | Keepsake on the turning leaf | `BtpStingPageTurn` | "Objects travel with you." | Needs keepsake-carry-on-turn (not built on device yet). Browser: supported. |
| 0:06–0:10 | Spread III element trade: operator tilts the book; heat climbs, ice melts, flame calms | Ice and flame swapping on the shared baluster | `btp_iii_b_flame` / `btp_iii_c_frost` + `BtpMotifShard` | "Tilt the book. Trade the elements." | Device: the tilt is the hero move, show the wrist. Browser: tilt is a slider/control; fine as fallback. |
| 0:10–0:12 | Ember glows in the shard; lamp lit on Empire page, night pools under a day sky | Lamp and ultramarine pool | `BtpMotifEmber`, `btp_v_d_night_under_day_sky` | none | Device: check ultramarine reads, not black (additive display drops black). |
| 0:12–0:14 | Dove lifts off the page, circles into the room, returns | Dove in the real room | finale resolve cue | none | Device only; browser has the bird leave the book. |
| 0:14–0:15 | Cover closes; title card | Caption | final cadence ring-out | "Ceci n'est pas une Lens." | Overlay in edit if the in-app caption is unbuilt. |

## 2. Full 5-Minute Spectacles Run (~55 s per spread, demo mode)

Setup: dim, even room; matte non-reflective dark table; no bright windows in frame. Additive display: dark content is invisible, so check each spread on the captured video against what the wearer sees. Log any content that appears in capture but not in-lens (or the reverse).

Cameras: A = 3/4 front-left, tripod, book and both hands (master). B = over-the-shoulder POV approximating wearer view. C = Spectacles native capture (wearer POV) for every beat.

| Time | Segment | Camera / operator cue | Action to hit | Light / display note |
|---|---|---|---|---|
| 0:00–0:20 | Opening framing | A wide, then push to book. Operator places book, taps Reframe, hand away | Book tracked, cover opens | Confirm anchor is stable before rolling |
| 0:20–1:15 | Spread I: Elective Affinities | A master, C close on the cage | Nest, catch, door; carry the bird across the spine | Warm gesso art washes out in bright rooms; keep lights low |
| 1:15–2:10 | Spread II: The Treachery of Reflection | B for the mirror, A for the hands | Apple to stop, mirror panel; bird into the glass; shard emerges | Mirror contents must show the room reflection, not black |
| 2:10–3:05 | Spread III: Flame and Frost (hero) | A low, tilt visible; C on the baluster | Valve, tilt, balance heat; ice releases, ember lit in shard | Tilt slowly; too steep refreezes, so rehearse the angle. Pre-plan one clean retake |
| 3:05–4:00 | Spread IV: The Weight of Smoke | A medium | Gravity-mirror room, keep the ember dry | Weakest art beat; keep it short, cut to the jump gesture if over time |
| 4:00–4:40 | Spread V: The Empire of Time | A, then C | Gates, carry ember to lamp; night appears | Night uses ultramarine, not black |
| 4:40–5:00 | Finale | A widens to include room; C follows the dove | Dove circles, returns, cover closes, caption, "Read again" | Leave negative space above the book for the dove; do not walk through the frame |

Operator rules: speak nothing during takes; hands enter from the lower frame edge; pause 2 s after each solve for the cadence; if a spread stalls past 55 s the help escalates (hint 6 s, step line 20 s, book helps 40 s) so let it, do not reach in. Use the operator gesture to jump spreads for retakes, and the I → III → V route for a fast cut (shard granted by the override).

## 3. Browser Prototype Capture Spec

Source: `storyboard/index.html` (served statically). Output: `docs/media/` (create it; the folder does not exist yet), file `storyboard-demo.webm` plus an mp4 transcode.

- Resolution: 1920×1080 at device scale 1; the SVG book (900×600 viewBox) scales to fit, so confirm no UI chrome clips. Optional 1080×1920 variant for vertical.
- Framerate: 60 fps capture, deliver 30 fps mp4 (H.264, yuv420p, CRF 18).
- Duration: 15 s cut, scripted to the table in section 1 (Spread I to the Empire via the available prototype spreads).
- Reproduce:
  1. `cd storyboard && python3 -m http.server 8000`
  2. Open `http://localhost:8000/index.html` in headless Chromium at 1920×1080, fresh profile, audio enabled.
  3. Drive input with scripted pointer events (Playwright `mouse.move/down/up`) rather than hand recording so the take is identical every run. Hold each beat 0.5 s.
  4. Record with Playwright `record_video` or screen capture; transcode: `ffmpeg -i in.webm -r 30 -c:v libx264 -crf 18 -pix_fmt yuv420p docs/media/storyboard-demo.mp4`.
  5. Note commit hash and viewport in the media README or commit message.
- Caveats: prototype has 4 spreads, the shard is dead in III per the gaps brief, no finale caption; add the "Ceci n'est pas une Lens." caption in the edit and label the clip "browser prototype".
