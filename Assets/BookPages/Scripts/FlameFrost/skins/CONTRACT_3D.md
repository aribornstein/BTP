# Flame & Frost Level 3 — PURE-3D contract (FROZEN for Stage 2)

Supersedes the 2D-sprite parts of `CONTRACT.md` for the pure-3D wave. Create ONE file `Assets/BookPages/Scripts/FlameFrost/skins/<Name>Skin.ts`, `export default` an `FF3DSkin` with **`pure3d: true`**. Do not edit `index.ts`, `FlameFrost3D.ts`, `SkinHelpers.ts`, `Sculpt3DHelpers.ts`, `FF3DSkinTypes.ts`. Reference: `Sculpt3DSampleSkin.ts`.

## Hard rules
1. **ZERO 2D**: no `ctx.atlas`, no `spawnFeatheredCutout`/`cutout`/`plane`/`ribbon`/`particle`/`featherRing`, no flat billboards or cards. Every visible thing is volumetric geometry from `Sculpt3DHelpers` (or your own closed/thick 3D meshes). The preview passes a blank atlas and **fails the run** if any visual samples it.
2. **< 10,000 tris** total (both states; aim <= 6,000). Lens Studio APIs only (no DOM/Node, no `setTimeout`/timers, no custom shaders, no vertex colours).
3. Dark = transparent (additive optics): use `spawn3D` default `Add` blend; never paint grey/black fills. Keep the women's faces unobstructed in both states.
4. No minigames / no extra input: pure function of `FF3DState` + `dt`. **Win = `s.freed === true`** (latches). Locked = women trapped in frost & flame; freed = both freed.
5. Local space: cm, +Z up out of the page, figures face -Y (viewer). Page is 24 x 16 cm centred at origin; stay at z >= 0.05. Never throw in `update`; `destroy()` destroys every root you created.
6. Animate by transforming SceneObjects (`setPos`, rotation, scale) or toggling `enabled` per state — don't rebuild meshes per frame.

## `Sculpt3DHelpers.ts` exports
All builders take the accumulator first. `P3=[x,y,z]`, `P2=[a,b]`, `Xform={pos?,rotX?,rotY?,rotZ?,scale?:number|P3}` (scale, rotX, rotY, rotZ rad, translate). `shadeDir?` = `P3` direction TO the light, or `Light3D {dir, ambient?, rim?}`.
- `class MeshAcc3D(maxTris=9000)` extends `MeshAcc`: `.temp` (0 frost-blue .. 1 flame-orange, written to uv.v), `.tempAt(p)=>t` (per-triangle temperature e.g. by height/x), `.light`, `.with(xform|null, fn, light?, temp?)`, `.tri3(a,b,c,insidePoint?,temp?)`, `.quad3(...)`, `.shade(n)`, `.normals[]`, `.triangles`, `.vertexCount`. Throws if over `maxTris` or 65,000 verts (UInt16).
- `addLathe(acc, profile:[radius,height][], segments, transform?, shadeDir?)` — revolve around +Z. `revolveRings(acc, rings:{z,rx,ry?,cx?,cy?}[], segs, mod?(angle,i), phase?, capEnds?)` for elliptical/pleated forms.
- `addLoft(acc, rings:P3[][], closed, shadeDir?, transform?)` — equal-point-count cross-sections; `closed` => loop rings + end caps.
- `addTube(acc, points:P3[], radii:number|number[], radialSegs, closed?, shadeDir?, transform?)`; `tubeRings(points, radii, segs)`.
- `addTorusRing(acc, radius, tubeRadius, majorSegs, minorSegs, transform?, shadeDir?)` — XY plane torus; tilt via transform.
- `addFacetedCrystal(acc, baseCenter, tipPoint, radius, sides=6, shadeDir?)` (3*sides tris); `addHexColumn(acc, baseCenter, height, radius, tilt:number|P2=0, shadeDir?)` (18 tris).
- `addOrigamiFacet(acc, p0,p1,p2,p3, foldOffset=0.3, shadeDir?)` (4 tris); `addOrigamiWing(acc, root, spanVector, chord, folds=4, shadeDir?)`.
- `addSculptedWoman3D(acc, opts)` — **220–360 tris**. `opts`: `base:P3, height(cm, 10), yaw, pose:"bound"|"kneeling"|"reaching"|"triumphant"|"floating", arms:{left?,right?:{elevation,azimuth,elbow}}` (degrees; elevation 0 hang / 90 side / 180 up; azimuth swings forward toward the viewer; elbow bends forearm toward the viewer), `hair:"long"|"crown"|"updo", flare, pleats, lean, headTilt, lift, light`. Build separate accs/objects per pose and toggle `enabled` (or rotate the object) for the freed animation.
- `addBookBase3D(acc, layout, style:"wire"|"plinth"="wire", z=0.06)` — optional subtle 3D beam outline / dark-glass slab. Use low `tint` (<=0.35).
- `shadeLUT(style)`, `styleColor(style, shade, temp)`, `spawn3D(ctx, parent, name, acc, style, {blend:"add"|"normal", order, tint, cull, depthWrite, texture})` (depthTest+depthWrite on, two-sided unless `cull`), `commitMesh3D(acc,{normals?})`, `xformFn`, `setPos`, `clamp01`, `lerp`. Styles: `crystal | marble | brass | obsidian | paper | plasma`.

## How facets pop (Lens Studio AND preview)
Mesh = `position + texture0` (stride 5; `commitMesh3D({normals:true})` adds `normal`, stride 8, ignored by the unlit material). Every triangle has its own 3 vertices (flat shading). The builder lights each triangle on the CPU (key light + ambient + Fresnel-ish rim; winding made outward-CCW from an inside point) and writes `uv = (faceShade, temperature)`. `shadeLUT(style)` is a 64x32 procedural texture: `u = faceShade`, `v = temperature` -> colour with specular spike on bright facets. The unlit material just samples it, so each facet is a crisp flat tone and Lens Studio and `tools/ff-preview/raster.mjs` render identically. One `spawn3D` per (style, order) group; mix styles by using several accs.

## Preview commands
```
node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/<Name>Skin.ts          # pure3d auto-detected from skin.pure3d
node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/<Name>Skin.ts --pure3d  # force
node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/<Name>Skin.ts --side    # + low-angle side profile (flat-card check)
```
Writes `tools/ff-preview/out/<id>-trapped.png`, `<id>-freed.png` (3/4 oblique over a dark 3D book silhouette, optics-black background), with `--side` also `<id>-trapped-side.png`, `<id>-freed-side.png`, and `<id>.json`. Exit code != 0 on any error, atlas use, or >= 10,000 tris. Look at the side PNGs: everything must show real thickness.
Stage 3 composite: `node tools/ff-preview/composite-variants.mjs idA idB idC --out tools/ff-preview/out/level3-3d-variants.png --title "Level 3 — pure 3D variants"`.
