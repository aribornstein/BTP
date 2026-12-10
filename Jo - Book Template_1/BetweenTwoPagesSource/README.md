# Between Two Pages — Codex prototype brief

## Play in the browser

Open [index.html](index.html) directly in a modern browser. The four spreads, artwork, and optional sound are local. Drag objects on either page. The chapter buttons let you revisit a spread without losing its progress during the session. Use **Hint** for up to three clues, or **Reset** to start a spread over.

For keyboard play, use Tab to select an object, the arrow keys to move it, and Enter or Space to activate it or move it a step in the intended direction. On Flame and Frost, Q and E tip the book (or drag the spirit level at the top of the spine).

Run `node --test engine.test.js` for the state tests. The optional browser suite uses Python Playwright. Install `playwright` and its Chromium build, then run `python3 browser_test.py`. Set `CHROMIUM_EXECUTABLE` if you want to use an existing compatible Chromium binary.

## Linked spreads (keepsakes)

The four spreads are one progression. Each spread ends by handing over an impossible object, which rides the page turn into the next spread and becomes the key to its new step. Spreads unlock in order; add `?dev` to the URL to open any spread.

| Spread | New step | Keepsake it hands on |
| --- | --- | --- |
| I. Elective Affinities | The freed bird waits on its cage. Carry it across the spine to perch over the egg. | The bird |
| II. The Treachery of Reflection | The hand meets glass at the reflected stop. Carry the bird into the mirror; its reflection lands on the stop and the real stop swings clear. | A mirror shard |
| III. Flame and Frost | The valve alone cracks the ice but it holds. Heat rises: tip the book so the ice page sits above the flame and heat climbs the baluster. Meltwater runs back down to calm the fire; tip too steeply and it refreezes on the way. The optional shard adds firelight. | An ember in the shard |
| IV. The Empire of Time | After both gates are open, carry the ember to the lamp on the day page: night pools under a daylight sky. The bird leaves the book. | — |

Brass studs on the spine light up for each beat of the current spread. While dragging, a mirrored ring on the facing page shows where your hand is in the other reality.

**Specs note:** the Empire of Light finale darkens the day page below the horizon. An additive display cannot draw dark, so on Specs that dusk must be printed (or the lamp glow alone carries it).

## Project

An illustrated surrealist puzzle book in which doing something to one page affects the other. The browser build is a proof of concept for playtesting and a future port to Lens Studio.

## Creative contract
- A real open book, overlaid with a digital book. Four double-page spreads, eight illustrated pages. Each spread is one connected puzzle box with two mirrored, contrasting realities.
- Directly manipulate either page. Each meaningful manipulation has a continuously visible contrasting consequence on the other page. A → B unlocks an affordance; B → A changes the original problem; both objectives must hold together. No forced simultaneous hand gestures.
- The player discovers and exploits the relationship, not arbitrary secret sequences. The player is physically part of the artwork, not a magician, avatar or external game character.
- Inspirations: René Magritte, Belgian surrealism, the user's supplied artwork with a woman embracing a pawn-like ivory banister. Preserve the shared banister, mirrored figures, pastel blues/oranges, delicate blue outlines, flowing hair and flat painterly style for Flame and Frost. Frost rises from the bottom left, flame descends from the top right. Other spreads have their own coherent compositions. The browser pairs original painted surfaces with live SVG props and effects.
- No conventional inventory, combat, timers, balancing, unrelated minigames, arbitrary placement challenges, generic portal effects or UI-heavy panels. Debug labels and hints are acceptable in the web study; replace with diegetic cues for the polished build.

## Implementation approach
The prototype uses dependency-free HTML, CSS, SVG and JavaScript. `engine.js` holds pure state and rules, `scene.js` renders the illustrated spreads, and `game.js` adapts browser input and sound. If migrating to TypeScript, preserve the reducer and derived state tests. No backend. An SVG viewBox provides a stable book-local coordinate system. Mouse/touch drag = tracked pinch motion; use pointer capture, constrained axes, visible affordance cues, optional keyboard access. Map all screen input through the SVG transform. For the later XR port, replace screen points with hand position in book-local 3D space; use actual hinges/rotation projections and registration. Do not copy the screen-axis gesture approximation directly to SPECS.

### State model
- Each coupled property has one canonical scalar (e.g., door opening). Derive both visual counterparts from it instead of triggering recursively linked updates.
- A direct action is `{id, value}` with a normalized absolute value; wedge placement additionally uses `placed`. The reducer validates the current affordance and constraints. Derive visibility, object poses, goals and solved status from state.
- Continuous changes are reversible until a persistent discovery changes the state. Preserve latched changes (unlocked catch, retracted stop, removed ice, placed wedge). Each spread can be reset. No impossible softlocks.
- One input owner per active gesture. Clamp movement, use dead zones and snapping for the XR version; tune after device tests. Solved = both page conditions at once. Animate resolution, permit advancing the spread. Development tabs may bypass progression for playtesting.

## Four spreads: implementation specification

### I. Elective Affinities (Magritte: Elective Affinities / Clairvoyance)
Left: open cage and egg on sliding nest. Right: closed cage and trapped bird. Goal: egg safely enclosed AND bird free.
- Nest slides in; linked right perch extends. Either can drive the shared `nest` value. Brass catch appears when nest >= .82. Cage handles initially rattle but cannot open.
- Pull exposed catch → `unlocked=true`; drag either door handle → inverse doors move, right opens as left closes. Left closure physically blocked if nest is outside. Egg shelter + bird freedom achieved when nest >= .82 and door >= .9.
- Delight: bird follows the hand; brass catch click; cage reacts to futile pulling; bird flies out on success. No independent unlocking of both doors.

### II. The Treachery of Reflection (The Son of Man / Not to Be Reproduced)
Left: face covered by an apple. Right: counterpart with apple off to the side and a hinged impossible mirror. Goal: reveal left face AND conceal right face.
- Both apples share one progress variable, travel in opposite conceptual directions (away from left face / toward right face). Initially blocked at .35 by visible stop. Drag either apple.
- Rotate mirror (hinge) to reveal inaccessible rear of left obstruction. Latch accessible only when apple >= .32 and mirror >= .78. Pull reflected latch → original stop retracts persistently. Continue moving apple to >= .9.
- Core surprise: a representation is physically manipulable. Improve the mirror art and parallax so the latch is visibly part of the original stop, not an unexplained hidden switch. Use ordinary reflections for surrounding objects where feasible. The existing browser uses an approximate illustrated mirror, not ray-traced optics.

### III. Flame and Frost (user-provided artwork)
Left: frost rising from bottom, woman frozen to shared ivory baluster. Right: descending flames surround her mirrored counterpart. Goal: both figures freed.
- Slide left collar up or right collar down. Inverse linkage catches/redirects flame. At collar >= .7, valve becomes accessible.
- Turn right valve: warmth is redirected through the baluster, ice retreats and fire diminishes together. At valve >= .8, cracked ice becomes removable. Pull ice → opens return channel and frees both.
- Tilt the book (canonical `tilt`, -1..1; positive lowers the flame page so the ice sits above it). Heat rises: the valve alone only cracks the ice; full heat transfer needs the valve open and tilt beyond ~.35. On Specs the tilt is read from the 3D book's world rotation; a spirit-level handle on the spine (and Q/E in the browser) is the fallback.
- Meltwater loop: melting ice produces meltwater that runs back down the baluster and calms the fire in proportion to the water delivered. Too strong a heat stream (valve high + steep tilt) refreezes the drips into icicles before they reach the fire, and the frost creeps back slightly. Crack stages latch and never heal. The casing only lets go while the fire is calmed, so both figures are freed together.
- Provide continuous visual heat stream and crack growth. No literal fluid or thermodynamics simulation required. Ensure heat transfer reads as the same resource being moved, not two unrelated effects. Let player experiment with intermediate positions. Preserve original pose and color scheme; use physical printed art for backgrounds later.

### IV. The Empire of Time (The Empire of Light / Time Transfixed)
Left: day garden, sun, gate. Right: night garden, moon, gate. Goal: both gates remain open at once.
- Drag either celestial body along arc; canonical time from 0 to 1, right history runs opposite. Night gate naturally open at time >= .8. Day gate's natural opening window is time <= .2, but its bolt prevents opening until wedge intervention. No ordinary timeline permits both gates open.
- At right gate's open historical moment, a wedge is accessible. Grab it; it persists outside timeline. Place under night gate foot while open → holds it open and retracts the linked left bolt. Return sun to earlier time (or drag moon in opposite direction) → daylight gate opens while night gate remains wedged.
- State precedence: timeline supplies base animation; a persistent physical override wins over the base animation. No clock matching. Make the daylight bolt visibly connected to the right gate's held-open state so this dependency is discoverable rather than arbitrary.

## Fun and playtesting
The prototype implements the agreed solution paths, not proof of enjoyment. Test with 5 people who have not seen the design. Ask only the objective, then observe: time until first meaningful action, discovery of cross-page link, unassisted solution, number of failed attempts, confusion points, desire to turn page. Record qualitative feedback. Add optional progressive hints (relationship → object → action) rather than tutorial text on every step. Improve a puzzle if the player simply follows a highlighted sequence without understanding why. Allow alternate interaction order and manipulation from either side wherever logically valid. Favor tangible cause/effect, visible mechanical constraints, satisfying sound, and surprise over complexity or decorative animation.

## SPECS port requirements
- Approximately 20–25 cm-wide book, view around 60 cm for direct manipulation. Previously discussed theoretical FoV: 34° horizontal × 40° vertical (about 37 × 44 cm at 60 cm); verify actual binocular clipping on device. Keep interactions inside the spread with margin for head/hand motion.
- Optical additive display: no virtual black masking of the real world, no opaque replacement of physical artwork. Use actual printed backgrounds for rich color; render bright linework and virtual moving objects. Keep active touch targets comfortably sized, avoid tiny latches (visual small part + larger collider).
- World anchor or printed marker identifies the book transform; page recognition identifies active spread. Test with one static spread first. A simple manual spread-selection fallback is acceptable during development if physical page detection is unreliable.
- Hand pose / pinch input from SPECS Interaction Kit. Transform into book-local coordinates, project onto affordance rails or rotation planes. Use smoothing, hysteresis, expanded colliders and a reliable release. Use deterministic state, minimal effects, no cloud or continuous depth dependency. Target 45 FPS, test thermal constraints on actual hardware. Do not claim browser interaction performance proves XR usability.
- Leverage PythicCoder's LensSweeper/CLAD/LEAF infrastructure and Postulate geometry experience subject to competition code reuse rules. Verify rules before reusing pre-existing code or pre-hackathon prototypes as part of submission.

## Acceptance criteria
1. All four spreads can be completed using direct interaction with illustrated objects, no sliders or solution buttons.
2. At least one meaningful A→B→A chain per spread; cross-page response updates during drag, not only after release.
3. Invalid moves are blocked with visible cause; no hidden automatic success or unrecoverable state. Reset each spread.
4. Pure reducer unit tests cover initial, blocked, unlocked, successful and persistent states. Add automated browser pointer tests for all spreads and mobile-size layout.
5. A player can distinguish the goals, manipulable objects, blocked state and resolution at normal viewing size. Both pages remain visible.
6. No dependency on heavy assets, network or backend. Preserve small, readable composition. Add authored artwork and spatial sounds after gameplay validation.
7. Write a port map from web gestures to Lens Studio hand interaction and from SVG rendering to scene objects; keep logic independent of both.

## Browser art and limitations

The runtime images in [art/](art/) were generated with the built-in image generation tool for this prototype. The [art prompts](art/prompts.md) document their subject and composition. The reference museum photographs and storyboards in [references/](references/) were used for visual direction.

The browser proof of concept uses book-local SVG coordinates, a single captured pointer, optional synthesized sound and an in-session chapter state. Accessibility includes keyboard commands, an announced status, reduced motion and responsive framing. The browser mirror uses a hinged illustration. The printed book, optics, hand tracking, and page registration still need device playtesting.

## Lens Studio port map

| Browser component | Lens Studio counterpart |
| --- | --- |
| `engine.js` state, action values and reducer | Pure TypeScript module. Keep normalized values, latched flags and derived objectives. Port the engine tests with it. |
| `scene.js` artwork, live props and paths | Printed static art. Use Lens Studio scene objects for movable props, and bright overlays or material parameters for effects such as heat flow and cracks. |
| `game.js` SVG matrix, pointer capture and drag actions | Convert pinch positions to book-local 3D coordinates. Assign one hand per gesture and project each move onto its rail or rotation plane to compute the same action values. |
| Rotation and wedge drop | Project onto the valve plane and track the signed change in angle. Test wedge placement with a forgiving collider around the foot of the gate. |
| Chapter selection, feedback and sound | Start with one manually selected printed spread. Keep the goal and progress in the artwork where possible. Map browser sound cues to spatial audio after the gestures work. |
