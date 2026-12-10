## Summary
I audited the whole experience in two places. For the Lens I read the code (PaintedBookFlow, BookPagesUI, BookCropPlane, Book3D, BetweenPagesPuzzle, engine) and looked at the existing Lens Studio preview screenshots. For the browser prototype I played all four spreads to the end in real Chrome at 1440px and 390px. The puzzles and engine are solid and all tests pass. What would cost us with judges is mostly the experience around the puzzles on Spectacles:
- **The goal disappears.** It shows for 3.6 s and then fades.
- **No way to recover during play.** The menu is hidden while you play, and there is no hint, reset or reframe until the spread is solved.
- **Nothing shows what you can grab.**
- **Spreads swap instantly.** There is no page turn.
- **The book body may barely show on the glasses.** Dark maroon boards come out faint on an additive display, which can only add light.
- **The ending doesn't pay off the theme.** Nothing says "Ceci n'est pas une Lens".

The ranked fixes and four parallel lanes are below. I edited nothing in the repo.

## Design Direction
**Rationale: "Magritte daylight on an additive display."** Spectacles can only add light, so dark things vanish. Every new surface, control and inscription in the Lens has to be light. Magritte supplies the light vocabulary we need:
- sky painted inside objects (*La Grande Famille*, *The False Mirror*);
- a heavy thing floating on clouds (*The Castle in the Pyrenees*);
- the handwritten inscription that contradicts the image (*Ceci n'est pas une pipe*).

So the floating book becomes a sky-lined object resting on clouds, and it closes on an inscription. This comes straight from the brief and the theme. It is not a stock "anti-slop" look.

**Token plan (Lens):**

| Name | Hex | Used for |
|---|---|---|
| sky lining | `#9EC9E8` | boards and endpapers |
| cloud | `#F6F1E6` | cloud puffs, page block |
| brass | `#D9B27A` | controls, progress studs, crop ink (replaces cyan `#40DEFF`) |
| ivory ink | `#FFF1CF` | captions, the inscription |
| gilt | `#F2D794` | spine title, hover glints |

- Dusk rose is not added, because Flame & Frost is out of scope.
- **Type:** the Lens default font only, with no new binaries. Inscriptions stay one size step above captions. In the browser, Baskerville on cream stays as it is.

```
        ☁  caption / goal plate (persistent, ivory)
   ┌──────────── sky-lined boards ────────────┐
   │  left page        ●●●● studs   right page│  ← spine progress studs
   └──────────────────────────────────────────┘
     ribbons: Hint · Begin again · Reframe      ← diegetic recovery
        ☁☁ cloud bank under the floating book ☁☁
```

**What stays:**
- the engine rules and the four puzzle chains;
- the browser's cream, Baskerville and brass art direction;
- the 1.6x rise and the double-pinch snap-back;
- the existing UIKit buttons, for familiarity in the onboarding panel;
- no timers or minigames;
- the Flame & Frost visuals, which stay untouched.

### Ranked improvements (highest judge-impact first)
1. **Lens: "Where am I / what's the goal / how do I recover."** The goal is only spoken by `say()` and fades after `CAPTION_SECONDS=3.6`. The menu is disabled during reading. Reset, hints and reframe only exist after solving.
   - Fix: a persistent title and goal plate in ivory.
   - Add three ribbon bookmarks hanging from the book: **Hint · Begin again · Reframe**.
   - Hints are progressive and come from the existing three tiers in `engine.meta[i].hint`.
2. **Lens: show what can be grabbed and what's linked across the spine.**
   - A gilt glint on hover for every handle.
   - An idle cue after about 6 s that pulses the next object. Port `nextCue` from game.js into the engine as a pure `cue(level,state)`.
   - The browser's mirrored ghost-hand ring on the facing page while dragging. This makes the core mechanic visible: one gesture in two places.
3. **Lens: a real 3D page turn.** `nextChapter` swaps spreads instantly. Instead, a leaf should turn over the spine carrying the old right page, with the keepsake riding across it, as the browser's `pageTurn` already does.
4. **Ending: "Ceci n'est pas une Lens."** After Empire is solved:
   - the bird leaves the book and flies into the room in world space;
   - the book closes;
   - an ivory inscription appears under the closed cover;
   - then Restart and Reframe are offered.

   Today it just says "The book is complete" with Restart/Reframe.
5. **The 3D book as a Magritte object.** The maroon boards `(.47,.14,.11)` will show only faintly on the device.
   - Line the boards and endpapers with sky.
   - Make the page block light.
   - Add a gilt spine title.
   - Add a low-poly cloud bank, around 6 puffs and under 2k triangles, that forms beneath the floating book.
   - Give the rise a gentle settle.
   - Make the cover-edge grips visible. The book rotation, which the Flame & Frost tilt relies on, is currently explained only through `print()`.
6. **A shared win moment and visible progress in the Lens.**
   - Brass progress studs on the spine, driven by `derived.beats`. The browser has them; the Lens doesn't.
   - A light seam along the spine plus a halo when a spread is solved, like the browser's `resolution()`.
7. **Onboarding, crop and scan polish.**
   - Consent copy should say what happens: "Hold an open book in front of you. Edges are read on this device." Buttons: **Find my book / Not now**.
   - Crop: "Drag the four corners onto your book" with **Use this frame / Start over**, drawn in brass ink instead of cyan.
   - Scanning: show visible progress.
   - Add a **Play without a book** path using `manualPlacement` so a demo can't fail.
   - The solved copy "Turn the physical page…" is confusing while the virtual book floats 7 cm above the real one.
8. **Browser prototype polish**, which we can verify visually and which the demo video depends on:
   - The win moment is understated: only the studs light and a small halo appears.
   - The folio numeral is 12px next to a 48px title and reads as a stray mark.
   - The chapter tabs have low contrast.
   - At 390px the book is about 365px wide, so handle targets are about 12px, below the 24px minimum.
   - There is no closing ending page; add one.
   - The hint card stays open after a spread is solved.
9. **Test harness.** `node --test tests/` fails on Node 22 on Windows, even though the file header of book3d.test.mjs documents it. Document `node --test tests/*.test.mjs` instead.
10. **(Risk, no lane) Dark art on the additive display.** The Reflection suits and the Empire night page will look washed out on the device. The fix would be re-baking the atlases with lifted blacks through `bake-lens-art.cjs`. That script re-bakes all four atlases, including the Flame & Frost one, so it is deferred until the Flame & Frost team lands.

## Changes Made
- None in the repo: this was audit only, as instructed. The only files written were screenshots outside the repo, plus a throwaway walkthrough script in `%TEMP%/btpshot/walk.mjs`.

## Verification
**Visual checks**
- The `browser` tool was unavailable: its daemon fails with `EACCES` on `daemon.sock`. I used `playwright-core` with the system Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`) against `python -m http.server 8765`.
- I played all four spreads to the end at **1440×900** and **390×844**. That covered:
  - the start of each spread and blocked moves ("The brass catch is holding both doors.");
  - carrying the bird, the mirror and the latch;
  - Flame & Frost, solved only to reach spread IV; I did not assess its visuals;
  - Empire: night, wedge, both gates open, carrying the ember, the lamp and the ending;
  - the hint card and the page turn.
- Every end state reached "Spread complete" or "Book complete". There is no horizontal overflow at either width.
- The only console error was one 404, probably favicon.ico (not confirmed).

**Lens Studio**
- Not run, because the VM and Lens Studio are busy. The Lens visuals were judged from the existing `Desktop/BTP screenshots/1-4` and from the code.
- Visual verification of every Lens-side finding is therefore **blocked**.

**Commands**
- `node --test BetweenTwoPagesSource/engine.test.js` passed, 18/18.
- `node --test tests/book3d.test.mjs tests/local-book-edges.test.mjs` passed, 19/19. Running it with the lens stub loader also passed 19/19.
- `node --test tests/` failed, with `MODULE_NOT_FOUND` on the directory argument. This is a harness problem, not a code problem.
- `diff` on the two `engine.js` copies: identical.
- `git status`: clean, with 0 staged files.

## Artifacts for Next Agent
- Screenshots in `C:/Users/User/Desktop/BTP screenshots/design/`: `before-1440-*.png` and `before-390-*.png`, 40 files covering the start, blocked, carry and solved states of every spread, the hint, and the ending.
- **Handoff card.** These are the interface contracts between lanes. Every call across a lane boundary must be feature-detected (`typeof (x as any).fn === "function"`) and must never throw, so each lane can land on its own.
  - **Puzzle (Lane A)** adds: `beats: boolean[]`, `showHint(): number`, `hintCount`, `keepsake: string|null`, `spreadMaterial(i): Material|null`, `setInputEnabled(b)`, `addSolvedListener(cb)`.
  - **Book3D (Lane B)** adds: `setBeats(b)`, `turnPage({material, uv:[u0,v0,u1,v1], seconds?, onMidpoint, onDone?})`, `close(onDone?)`, `open()`, `addRibbonListener(cb:(id:"hint"|"reset"|"reframe")=>void)`, `worldPoint(u,v,z): vec3`.
  - **Flow (Lane C)** wires both.
  - `OriginalSprites.ts` is read-only for everyone.

## Notes / Blockers
- **Merge risk with the Flame & Frost team:** they will likely touch `BetweenPagesPuzzle.ts` (spread III), and possibly `engine.js`, to hook in ff3d. Lane A must keep `elements()` and the Flame & Frost helpers byte-for-byte unchanged, change the engine only by adding, and keep its diff small.
- `Book3D.ts` has no `.meta` file, and new `.ts` files won't either. Lens Studio generates these on open, so don't create them by hand.
- `bake-lens-art.cjs` patches `scene.js` by matching exact strings. Lane D must keep those strings intact and must not regenerate the atlases.
- Sound cues (`setCueTrack`) have no tracks. Generated WAVs can't be verified without Lens Studio, so I left them out of the lanes.
- No real users tested anything. The comprehension claims are heuristic.

```acceptance-report
{
  "criteriaSatisfied": [
    {"id": "criterion-1", "status": "satisfied", "evidence": "Audit-only step as instructed: git status clean, no repo files edited; output is ranked list + 4 disjoint lanes"},
    {"id": "criterion-2", "status": "satisfied", "evidence": "40 before-screenshots at 1440x900 and 390x844 in Desktop/BTP screenshots/design; test commands and results listed; Lens-side findings cite file/constant evidence"}
  ],
  "changedFiles": [],
  "testsAddedOrUpdated": [],
  "commandsRun": [
    {"command": "node --test BetweenTwoPagesSource/engine.test.js", "result": "passed", "summary": "18/18 pass"},
    {"command": "node --test tests/book3d.test.mjs tests/local-book-edges.test.mjs", "result": "passed", "summary": "19/19 pass"},
    {"command": "node --test tests/", "result": "failed", "summary": "Node 22 Windows treats dir as module: MODULE_NOT_FOUND (harness issue, pre-existing)"},
    {"command": "diff Assets/BetweenTwoPages/engine.js BetweenTwoPagesSource/engine.js", "result": "passed", "summary": "identical"},
    {"command": "node walk.mjs 1440 900 && node walk.mjs 390 844 (playwright-core + system Chrome)", "result": "passed", "summary": "all 4 spreads completed to Book complete; overflow 0; one 404 (likely favicon)"}
  ],
  "validationOutput": ["engine 18/18, lens tests 19/19, browser walkthrough complete at both widths"],
  "residualRisks": [
    "Lens visuals not verified: Lens Studio unavailable (busy); judged from existing screenshots and code",
    "pi browser tool blocked (daemon EACCES); substituted playwright-core with system Chrome",
    "Lane A vs Flame & Frost team merge risk on BetweenPagesPuzzle.ts/engine.js",
    "Additive-display legibility of dark atlases (Reflection, Empire night) unaddressed pending FF team"
  ],
  "noStagedFiles": true,
  "diffSummary": "No repo changes (audit + lane plan only)",
  "reviewFindings": ["no blockers"],
  "manualNotes": "Interface contracts between lanes are in the handoff card; all cross-lane calls must be feature-detected so lanes merge independently."
}
```

LANES_JSON: [{"name":"A-lens-play-comprehension","files":["Jo - Book Template_1/Assets/BetweenTwoPages/BetweenPagesPuzzle.ts","Jo - Book Template_1/Assets/BetweenTwoPages/engine.js","Jo - Book Template_1/BetweenTwoPagesSource/engine.js","Jo - Book Template_1/BetweenTwoPagesSource/engine.test.js"],"brief":"Make the Lens puzzles legible on Specs without touching Flame & Frost visuals (do NOT modify elements(), cracks, heatStream, meltwater, tiltLevel, iceRelease, ember; generic features skip chapter 2 rendering or stay neutral there; keep diff minimal for merge with the ff3d team). (1) Engine: add pure cue(level,state)->[key,direction]|null (port game.js nextCue) to BOTH engine.js copies byte-identical, additive only, with tests in engine.test.js. (2) Puzzle: gilt hover glint/pop on every handle via Interactable hover events; idle cue after ~6s without input that pulses the object cue() names (light, additive-safe, purposeful, stops on interaction); mirrored ghost-hand ring on the facing page while a handle is dragged (x->900-x) for chapters 0,1,3; persistent title+goal plate (ivory #FFF1CF, never fades) separate from the transient feedback caption; solve moment = bright spine seam + halo for 0.8-1.2s. (3) Public API (no-throw): get beats():boolean[], get hintCount, showHint():number (cycles meta.hint tiers 1..3, says it in caption), get keepsake, spreadMaterial(i):Material|null, setInputEnabled(b), addSolvedListener(cb). Keep existing openChapter/resetChapter/solved/last/index/title/goal/finish signatures. Only APIs in StudioLib.d.ts; runtime-created components only; Spectacles perf (no per-frame allocation spikes, keep sprite count modest). Run node --test BetweenTwoPagesSource/engine.test.js and node --test tests/*.test.mjs."},{"name":"B-book-object-magritte","files":["Jo - Book Template_1/Assets/BetweenTwoPages/Book3D.ts","Jo - Book Template_1/Assets/BetweenTwoPages/BookDressing.ts","Jo - Book Template_1/tests/book3d.test.mjs","Jo - Book Template_1/tests/book-dressing.test.mjs"],"brief":"Turn the floating hardback into a Magritte object that reads on an additive display (dark = invisible). Replace maroon COLORS with light palette: sky-lined boards/endpapers #9EC9E8 (La Grande Famille), light page block #F6F1E6, gilt spine title band #F2D794; keep 1.6x lift and double-pinch snap. New BookDressing.ts (pure geometry exported for Node tests + scene builders): low-poly cloud bank (~6 puffs, <2k tris) that forms beneath the lifted book (Castle in the Pyrenees), brass progress studs on the spine head, three ribbon bookmarks hanging from the tail edge (Hint / Begin again / Reframe) with Interactable colliders >=2cm. Visible gilt highlight on cover-edge grips when hovered (book rotation is currently only explained via print()). Rise gets a gentle settle; respect short durations. Public no-throw API on Book3D: setBeats(b:boolean[]), turnPage({material,uv:[u0,v0,u1,v1],seconds?,onMidpoint,onDone?}) = a leaf mesh rotating about the spine carrying the old right page (UVs from caller), close(onDone?)/open() for the ending (right board swings shut), addRibbonListener(cb:(id:'hint'|'reset'|'reframe')=>void), worldPoint(u,v,z):vec3. Read-only import of OriginalSprites/LocalBookEdges allowed. Do not create .meta files. Extend Node tests for new pure geometry (tri budgets, ribbon/stud placement, leaf rotation). Run node --test tests/*.test.mjs."},{"name":"C-journey-shell-onboarding-ending","files":["Jo - Book Template_1/Assets/PaintedBook/PaintedBookFlow.ts","Jo - Book Template_1/Assets/BookPages/Scripts/BookPagesUI.ts","Jo - Book Template_1/Assets/BetweenTwoPages/BookCropPlane.ts","Jo - Book Template_1/Assets/BetweenTwoPages/Colophon.ts"],"brief":"Own the end-to-end journey and wire lanes A/B with feature detection (typeof (x as any).fn==='function'), so it works before/after they land. Copy: consent 'Hold an open book in front of you. Its edges are read on this device.' buttons 'Find my book'/'Not now'; crop 'Drag the four corners onto your book.' 'Use this frame'/'Start over'; scanning shows progress; clear failure copy with a next step. Add 'Play without a book' path (manualPlacement) for demo safety. Crop ink restyled brass #D9B27A/ivory instead of cyan, same hit sizes. During reading: ribbons -> puzzle.showHint/resetChapter/beginCrop(true); keep a recovery path at all times. Page change: puzzle.setInputEnabled(false) -> book.turnPage(old spread material+base UV from OriginalSprites, onMidpoint=openChapter(next)) -> enable; fall back to instant swap. Push puzzle.beats to book.setBeats each change. Ending (Colophon.ts, new): after Empire solved, bird sprite (EmpireAtlas 'fly' via requireAsset + puzzle.artMaterial clone) flies out of the book into world space and away, book.close(), then ivory inscription 'Ceci n'est pas une Lens.' under the closed book, then Restart/Reframe panel. Replace confusing 'Turn the physical page' copy. Keep BookPagesUI public API backward compatible. Only StudioLib.d.ts APIs; no Scene.scene/.meta edits; avoid Flame & Frost visuals."},{"name":"D-browser-prototype-parity","files":["Jo - Book Template_1/BetweenTwoPagesSource/game.js","Jo - Book Template_1/BetweenTwoPagesSource/scene.js","Jo - Book Template_1/BetweenTwoPagesSource/style.css","Jo - Book Template_1/BetweenTwoPagesSource/index.html","Jo - Book Template_1/BetweenTwoPagesSource/browser_test.py","Jo - Book Template_1/BetweenTwoPagesSource/README.md","Jo - Book Template_1/BetweenTwoPagesSource/bake-lens-art.cjs"],"brief":"Polish the browser prototype (the verifiable demo/video surface) and echo the Lens direction, preserving cream/Baskerville/brass. Do NOT change flameFrost() or its helpers in scene.js; keep every string bake-lens-art.cjs replace() targets intact (update its needles only if unavoidable, never regenerate atlases). Fixes: stronger solve moment (spine seam + halo, purposeful, reduced-motion safe); idle cue reliability; folio numeral sized/aligned with the title; chapter tab contrast >=4.5:1 and >=24px targets; at 390px enlarge effective handle hit radius (>=24 CSS px) and let the book use full width; close hint card on solve; after Book complete show a closing ending page: book closes, 'Ceci n'est pas un livre.' inscription, 'Read again'. Optional diegetic ribbon styling for Hint/Reset that keeps them real buttons. Update browser_test.py for new ending/flows; README: document test commands as node --test engine.test.js and (from project root) node --test tests/*.test.mjs (directory form fails on Node 22 Windows). Verify in real Chrome at 1440 and 390, screenshots to C:/Users/User/Desktop/BTP screenshots/design/ as after-*.png, compare with before-*.png."}]