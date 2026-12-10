# Flame & Frost Level 3 skin contract (FROZEN for Stage 2)

Create ONE file: `Assets/BookPages/Scripts/FlameFrost/skins/<YourName>Skin.ts`, `export default` an `FF3DSkin`. Do not edit `index.ts`, `FlameFrost3D.ts`, `SkinHelpers.ts`, `FF3DSkinTypes.ts` or any baseline module (the integrator registers skins).

```ts
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc, spawn, spawnFeatheredCutout, ATLAS_RECTS, atlasUV, glowTexture, streakTexture, solidTexture,
         rimTexture, toneRampTexture, additive, setPos, setScale, clamp01, lerp } from "./SkinHelpers";
const skin: FF3DSkin = { id: "my-id", name: "…", tagline: "…", build(ctx: FF3DContext): FF3DModule[] { … } };
export default skin;
```
- `FF3DSkin { id; name; tagline; build(ctx): FF3DModule[] }`. `FF3DModule { update(s: FF3DState, dt); setVisible(v); destroy() }`. State/layout types: `../FF3DTypes.ts` (read it).
- ctx: `parent` (parent every SceneObject here), `material` (clone per visual; `spawn()` does it), `atlas` (Joy's 2048², see below), `layout` (24 x 16 cm page frame, origin spread centre, +Z toward viewer, `toLocal(u,v,h)`, anchors for fire/ice/baluster/women/hands).
- Win = `s.freed === true` (latches): both women freed together. Locked/initial = `freed:false` (women trapped in frost & flame). NO timers, NO minigames, no extra input — pure function of `FF3DState` + `dt`.

## Hard constraints
1. **< 10,000 triangles total** (visible, both views; renderer fails over budget). Aim ≤ 6,000.
2. Lens Studio APIs ONLY: `vec2/3/4, quat, SceneObject, RenderMeshVisual, MeshBuilder (position+texture0, stride 5), MeshTopology.Triangles, MeshIndexType.UInt16 (<65k verts), ProceduralTextureProvider, BlendMode.Normal|Add, Material.mainPass.{baseTex,baseColor,blendMode,depthWrite,depthTest,twoSided}`. No DOM/Node, no vertex colours, no custom shaders, no `setTimeout`. Reuse scratch vec3/vec4 (Lens copies on assign) in `update`.
3. Optical see-through glass: **black = transparent**. Glows/light/fire/ice highlights use `BlendMode.Add` with dark backgrounds; never paint grey/black fills or soft grey shadow bands. Avoid jagged dark edges: use `spawnFeatheredCutout` / `atlasUV(rect, insetPx>=2)` to crop Joy's dark outlines.
4. NEVER bury the women's faces behind chunky/opaque ice or flame: keep a clear sightline to both faces (≈ page px (260-380, 90-260) frost; (520-640, 90-250) flame) in BOTH states; ice there must be thin/translucent/rimmed.
5. Don't hide Joy's painting: it renders below you at z=0 (base sprite). Stay at h ≥ 0.05 cm. Render orders: use 1..40; Normal first, Add after.
6. Never throw in `update`; guard with clamp01. `destroy()` must destroy every root you created.

## Joy atlas `FlameFrostAtlas.png` (2048 x 2048, pixel boxes x0,y0,x1,y1; y down; verified on the real PNG) = `ATLAS_RECTS`
| key | box | contents |
|---|---|---|
| base | 2,2 → 902,602 | painted open spread (900x600 = 24x16 cm) |
| frostPanel | 906,9 → 1332,565 | blue gradient page + frost ferns (bottom-left) |
| flameDrips | 1344,8 → 1638,217 | orange flame tongues |
| iceIntact | 1652,11 → 1757,103 | faceted ice casing |
| iceCracked | 1821,10 → 1926,103 | cracked ice casing |
| arrow | 1777,40 → 1812,58 | cream arrow |
| sunToken | 1941,7 → 2035,93 | gold token with ice glyph |
| valveWheel | 15,609 → 77,680 | brass wheel |
| blueBand / goldBand | 105,613 → 183,650 / 206,613 → 284,650 | bands |
| goldBar | 296,609 → 564,617 | thin gold bar |
Everything else is transparent black. `atlasUV(rect, inset)` returns `{u0,v0,u1,v1}` (v up). Women: `Women3D.atlasUV(px,py)` maps painting pixels; painting pixel (px,py) == `layout.toLocal(px/900, 1-py/600, 0)`.

## Render + check your variant
```
node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/<YourName>Skin.ts
```
Writes `tools/ff-preview/out/<id>-trapped.png`, `<id>-freed.png`, `<id>.json` (`triangles`, per-view tris, `meshes`, `errors`, Lens API call counts). Exit code ≠ 0 on any error or ≥ 10,000 tris. Look at both PNGs (3D perspective over the book on a dark optical backdrop; additive = true brightness). Baseline reference: `node tools/ff-preview/render-variant.mjs baseline` (4,288 tris).
