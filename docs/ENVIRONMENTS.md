# Per-spread environments

The surround around the open book (walls, sky, architecture) is built per spread. Each of the five
spreads owns one spec file in the Lens and one in the browser storyboard; nothing is shared between
spreads except the builder. This replaces the old `BlueSalonEnclosure`, which put the whole Blue Salon
panorama on each of nine flat panels, so the same picture showed nine times around the book, on every
spread.

Direction: Magritte, "daylight inside the object". A warm sun and a cool moon in the same picture, the
blue salon, sky inside things (windows, eggs, mirrors), quiet and uncanny. Each spread's surround
continues its painting. It is not a generic room.

## Files and ownership

| Spread | Painting | Lens spec | Browser spec | Textures |
|---|---|---|---|---|
| I | Elective Affinities (egg in the cage) | `Assets/BookPages/Scripts/Btp/env/Env1Affinities.ts` | `storyboard/env/env1-affinities.js` | `Assets/BookPages/Textures/Env/1/`, `storyboard/media/env/1/` |
| II | Not to Be Reproduced (mirror) | `Assets/BookPages/Scripts/Btp/env/Env2Reflection.ts` | `storyboard/env/env2-reflection.js` | `.../Env/2/`, `storyboard/media/env/2/` |
| III | Flame & Frost | `Assets/BookPages/Scripts/Btp/env/Env3FlameFrost.ts` | `storyboard/env/env3-flame-frost.js` | `.../Env/3/`, `storyboard/media/env/3/` |
| IV | Smoke (the pipe) | `Assets/BookPages/Scripts/Btp/env/Env4Smoke.ts` | `storyboard/env/env4-smoke.js` | `.../Env/4/`, `storyboard/media/env/4/` |
| V | The Empire of Light | `Assets/BookPages/Scripts/Btp/env/Env5Empire.ts` | `storyboard/env/env5-empire.js` | `.../Env/5/`, `storyboard/media/env/5/` |

Shared and owned by the environment system (spread passes should not edit these):

- `Assets/BookPages/Scripts/Btp/BtpEnvironment.ts`: the `EnvSpec` contract, the `ENV_SPECS` registry
  (level → spec function), `buildEnvironment(spread, spec, ctx)`, and `BtpEnvironment`, which
  cross-fades between spreads. `BtpBook.ts` owns one `BtpEnvironment` and calls
  `update(frame, level, dt)` every frame. A level change cross-fades over 1.2 s.
- `storyboard/env/index.js`: `window.BTPEnv` with `register(level, spec)` and `apply(level)`.
  `game.js` calls `apply(level)` in `load()`. It cross-fades two `.env-layer` elements over 1.2 s.

All five spec files are stubs for now. Each returns the current Blue Salon look as one continuous
strip, so the project compiles and looks the same as before, apart from the removed repeats.
Every spread must replace its stub.

## EnvSpec (Lens, `BtpEnvironment.ts`)

Distances are multiples of the measured spread width (`frame.across.length`), from the spine
centre on the page surface. Angles are in degrees around the page normal. 0 is straight behind the
book, +90 is the reader's right, and -90 is the reader's left.

```ts
type WallKind = "room" | "arcade" | "open-sky" | "corridor" | "cliff" | "custom";

interface WallSegment {
  fromDeg: number; toDeg: number;     // -180 < from < to < 180, no wrap
  radius?: number;                     // default 0.9
  height?: number;                     // default 0.55
  lift?: number;                       // bottom edge above the page, default -0.055
  source?: "panorama" | "tint";        // default "panorama"
  tint?: vec4;                         // default palette.wall (panorama) / palette.trim (tint)
  brightness?: number;                 // default 1
  arches?: number;                     // arcade: round-headed openings along the strip
  archSpring?: number;                 // arch spring line, fraction of height (default 0.6)
  ridge?: number;                      // cliff: 0..1 jagged top edge (deterministic)
  taper?: number;                      // corridor: 0..1 top edge falls toward the ends
}

interface EnvSpec {
  id: string;                                     // "env1-affinities"... same id as the browser spec
  panoramaTex?: string;                           // asset path (docs + browser parity)
  loadPanorama?: () => Asset | null;              // literal requireAsset(...) closure
  panoramaMapping?: "equirect" | "cylinder";      // default "equirect"
  panoramaVFovDeg?: number;                       // cylinder only, default 90
  panoramaYawDeg?: number;                        // rotate the image around the book
  horizon?: number;                               // projection eye height, default 0.22
  wallLayout: { kind: WallKind; segments: WallSegment[] };
  palette: { wall: vec4; trim: vec4; sky: vec4 };
  fog: { color: vec4; density: number; start?: number };   // distant strips fade toward color
  lightMood: { sun: vec4; moon: vec4; sunWeight: number; strength: number; brightness: number; breathe?: number };
  props?: EnvProp[];                              // upright planes: sky-window | sun | moon | cloud | column | custom
}

interface EnvProp {
  name: string; kind: "sky-window" | "sun" | "moon" | "cloud" | "column" | "custom";
  angleDeg: number; radius?: number; width?: number; height?: number; lift?: number;
  tint?: vec4; brightness?: number; loadTex?: () => Asset | null;
}
```

`requireAsset` only takes a literal path, resolved at build time, so every spec file supplies its own
`loadPanorama`, written relative to the spec file. For example, from `Scripts/Btp/env/`:
`requireAsset("../../../Textures/Env/1/panorama.png")`.

Colour on the additive display: each strip's colour is `tint × moodTint`. It is mixed toward
`fog.color` by `density × clamp(radius − start)` and then scaled by `lightMood.brightness × brightness`.
`moodTint` is `mix(white, mix(moon, sun, sunWeight), strength)`. A cross-fade scales all of this by the
fade weight. On an additive display, dimmer means more transparent.

The browser spec has the same shape with CSS colour strings instead of `vec4`. It has no
`loadPanorama`, because `panoramaTex` is a URL relative to `storyboard/index.html`, and props use
`texHref`. It adds these optional fields: `palette.background` (CSS background behind everything),
`lightMood.vignette`, and `browser: { filter, opacity }`.

## Seamless rendering

The surround is never tiled. Each `WallSegment` becomes one continuous curved strip, a slice of a
cylinder around the book. Its UVs sample the panorama at the strip's own angle and height:

- u = 0.5 + (angle + panoramaYaw) / 360°
- equirect: v = 0.5 + atan2(y − horizon, radius) / 180°
- cylinder: v = 0.5 + 0.5·((y − horizon)/radius) / tan(vFov/2)

Two strips at different angles show different parts of the same image. A strip in front of another
(smaller radius) shows the part of the image in that direction, so arches and gaps reveal what is
behind them. The browser fills every strip from one `userSpaceOnUse` SVG pattern that covers
360° × 180°, which gives the same result.

Keep segments inside −180°..180° (relative to `panoramaYawDeg`) so a strip never crosses the
panorama's left/right seam. The panorama itself must still wrap seamlessly, because pointer parallax
in the browser and future sweeps may reach the seam.

## Wall formations per spread

`wallLayout.kind` records the intent, and the segments carry the geometry. Spreads should differ,
not reuse the room. Suggested directions:

- **I Affinities**: `room`. A closed salon; the egg's daylight becomes a `sky-window` prop behind the book.
- **II Reflection**: `arcade`. Mirrored bays (`arches: 5`) with the panorama shifted (`panoramaYawDeg`), so no bay repeats another.
- **III Flame & Frost**: `cliff`. A warm hearth rock on the left (`ridge` 0.3, sun tint) and a cold ice ridge on the right (moon tint).
- **IV Smoke**: `corridor`. A long hall (`taper` 0.5), with strips at increasing radius and fog toward the far end.
- **V Empire of Light**: `open-sky`. Low facades only (`height` ~0.2), with a daylight sky panorama above a night street and a `moon` prop.

## Texture conventions

- Lens: `Assets/BookPages/Textures/Env/<n>/`, where n = 1..5. The main file is `panorama.png`, with optional
  `prop-<name>.png`.
- Browser: `storyboard/media/env/<n>/`. The main file is `panorama.webp` (quality around 85), with
  optional `prop-<name>.webp`.
- Panorama format, choose one:
  - **Equirectangular, 4096 × 2048** (360° × 180°). Set `panoramaMapping: "equirect"`.
  - **Cylindrical, 4096 × 1024** (360° × `panoramaVFovDeg`, default 90°). Set
    `panoramaMapping: "cylinder"`. Use this when only the wall band matters; it gives more pixels per
    degree.
- **Seamless.** The left and right edges must tile (wrap-around continuous) with no visible seam
  and no repeated motifs. Don't build a panorama from one wall image copied four times. That is the
  repetition the owner flagged.
- The image centre (u = 0.5) sits behind the book (angle 0). Put the spread's focal motif there, and
  continue the painting outward to the sides.
- sRGB PNG or WebP, 8-bit. No alpha is needed.
- **Additive-display friendly (Spectacles).** Black renders as transparent and dark areas disappear.
  Avoid large dark areas and keep night as ultramarine (#1B2550 or lighter), not black. Keep midtones
  around 0.35–0.7 luminance, and let the warm sun and cool moon carry the contrast instead of
  shadows. Large very bright areas can wash out the page art, so use `lightMood.brightness` of about
  0.3–0.7.
- Keep files under about 4 MB each. Lens Studio compresses them, but the budget covers five spreads.
