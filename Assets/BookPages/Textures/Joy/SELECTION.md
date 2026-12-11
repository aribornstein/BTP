# Joy textures: selection (Issue #8)

Status: **Finalized / Wired** for the textures listed below. Paths were confirmed by grepping `Textures/Joy` in `Assets/BookPages/Scripts/Btp/*.ts`. The scene itself was not re-run in this pass.

## Wired in Spreads I-V (exact paths, relative to `Joy/`)
| Spread (script) | Texture | Status |
|---|---|---|
| I Affinities (`BtpAffinities.ts`) | `01_Affinities/Repeatable materials/turquoise-painted-wall-mirror-tile.png` | Finalized / Wired |
| | `.../terracotta-painted-wall-mirror-tile.png` | Finalized / Wired |
| | `.../left-limestone-ledge-mirror-tile.png` | Finalized / Wired |
| | `.../right-terracotta-ledge-mirror-tile.png` | Finalized / Wired |
| II Reflection (`BtpReflection.ts`) | `02_Reflection/Paintings/open-spread.png` | Finalized / Wired |
| | `02_Reflection/Paintings/right-page.png` | Finalized / Wired |
| | `02_Reflection/Paintings/left-page.png` | Finalized / Wired |
| | `02_Reflection/Elements/silver-mirror-open.png` | Finalized / Wired |
| III Flame & Frost (`BtpElements.ts`) | `03_FlameFrost/Repeatable materials/cold-blue-painted-sky-mirror-tile.png` | Finalized / Wired |
| | `.../warm-vermilion-painted-sky-mirror-tile.png` | Finalized / Wired |
| | `.../baluster-polished-stone-mirror-tile.png` | Finalized / Wired |
| | `.../flame-figure-dress-pigment-mirror-tile.png` | Finalized / Wired |
| | `.../frost-figure-dress-pigment-mirror-tile.png` | Finalized / Wired |
| IV Empire (`BtpEmpire.ts`) | `04_Empire/Repeatable materials/day-blue-sky-mirror-tile.png` | Finalized / Wired |
| | `.../day-hedge-leaves-mirror-tile.png` | Finalized / Wired |
| | `.../prussian-blue-night-sky-mirror-tile.png` | Finalized / Wired |
| | `.../night-gravel-path-mirror-tile.png` | Finalized / Wired |
| | `.../night-hedge-leaves-mirror-tile.png` | Finalized / Wired |
| V Smoke (`BtpSmoke.ts`), reuses existing tiles | `04_Empire/.../day-blue-sky-mirror-tile.png` (SkyBackdrop), `01_Affinities/.../terracotta-painted-wall-mirror-tile.png` (WallBand), `03_FlameFrost/.../baluster-polished-stone-mirror-tile.png` (Hearth), `04_Empire/.../night-gravel-path-mirror-tile.png` (Firebox), `01_Affinities/.../left-limestone-ledge-mirror-tile.png` (Mantel), `04_Empire/.../prussian-blue-night-sky-mirror-tile.png` (ShadowPool) | Finalized / Wired (reuse) |

## Unused variants
Every other file under `Joy/` (other `Paintings/*`, `Elements/*`, and unreferenced mirror tiles) is not referenced by any `Btp*.ts` script. These can be **dropped**, or **kept as alternates** (the Elements props and Paintings are the best alternates). Deleting them does not affect the wired spreads.

## Interim art (not final)
- `Assets/BookPages/Textures/BtpSmokeArt.png` (1024x512) remains **interim art**.
- `storyboard/art/spread4.png` (900x600) remains **interim art**.

Reason: the `gemini-api` image call returned `402 payment_required`, and Pi `codemode` has no configured image provider credentials, so no replacement could be generated. Both files are unchanged.

Target for the final art: 1536x1024 for `BtpSmokeArt.png` (to match the other `Btp*Art.png`), 900x600 for `spread4.png`. The painting should be luminous everywhere, with no real black.
