// Usage: node tools/ff-preview/render-variant.mjs <skin id | path/to/Skin.ts> [outDir] [--pure3d] [--side]
//   --pure3d  (auto when skin.pure3d === true) renders over a dark 3D book silhouette (no 2D painting), 3/4 oblique camera,
//             blank ctx.atlas, and FAILS if any visual samples the atlas (2D sprite).
//   --side    (implies --pure3d) also writes <id>-trapped-side.png / <id>-freed-side.png: low-angle side profile (flat-card check).
// Runs the REAL TypeScript skin against a Lens API mock and writes <id>-trapped.png, <id>-freed.png, <id>.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { register } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
register("./ts-loader.mjs", import.meta.url);
const mock = await import("./lens-mock.mjs");
const { render, makeCamera, writePng } = await import("./raster.mjs");
mock.install();

const argv = process.argv.slice(2), flags = new Set(argv.filter(a => a.startsWith("--"))), pos = argv.filter(a => !a.startsWith("--"));
const arg = pos[0] || "baseline";
const outDir = path.resolve(pos[1] || path.join(here, "out"));
fs.mkdirSync(outDir, { recursive: true });

const reg = await import(pathToFileURL(path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins/index.ts")).href);
const ff = await import(pathToFileURL(path.join(root, "Assets/BookPages/Scripts/FlameFrost/FlameFrost3D.ts")).href);
let skin;
const asFile = [arg, path.join(root, arg), path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins", arg + ".ts"), path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins", arg)].find(p => /\.ts$/.test(p) && fs.existsSync(p));
if (asFile) {
  const m = await import(pathToFileURL(path.resolve(asFile)).href);
  skin = m.default || Object.values(m).find(x => x && typeof x === "object" && typeof x.build === "function");
  if (!skin) throw new Error("no FF3DSkin export (default or named) in " + asFile);
  reg.registerSkin(skin);
} else skin = reg.getSkin(arg);
const id = skin.id;
const side = flags.has("--side"), pure3d = flags.has("--pure3d") || side || skin.pure3d === true;

const atlas = pure3d ? new mock.Texture(4, 4, new Uint8Array(64)) : mock.loadAtlas(); // pure3d: blank (fully transparent) atlas
const W = 1400, H = 940, BG = [0.012, 0.014, 0.022];
const base = pure3d ? (() => { // dark physical open-book silhouette: cover slab + two dipped page blocks. Geometry only, no painting.
  const sceneRoot = new mock.SceneObject("scene root");
  const solid = (name, rgb, order, quads) => { const o = new mock.SceneObject(name); o.setParent(sceneRoot);
    const tx = new mock.Texture(2, 2, new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255]));
    const b = new mock.MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]); const vs = [], ix = [];
    for (const q of quads) { const n = vs.length / 5; for (const p of q) vs.push(p[0], p[1], p[2], 0.5, 0.5); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    b.appendVerticesInterleaved(vs); b.appendIndices(ix); const v = o.createComponent("Component.RenderMeshVisual"); const m = new mock.Material();
    m.mainPass.baseTex = tx; m.mainPass.baseColor = new mock.vec4(rgb[0], rgb[1], rgb[2], 1); m.mainPass.depthWrite = true; v.mainMaterial = m; v.mesh = b.getMesh(); v.setRenderOrder(order); };
  const X = 13.2, Y = 8.9, T = 0.9;
  solid("cover", [0.03, 0.034, 0.05], -100, [[[-X, -Y, -T], [X, -Y, -T], [X, Y, -T], [-X, Y, -T]], [[-X, -Y, -T], [X, -Y, -T], [X, -Y, -0.05], [-X, -Y, -0.05]]]);
  for (const s of [-1, 1]) {
    const xo = s * 12, zo = 0.5, tone = s < 0 ? [0.075, 0.09, 0.13] : [0.1, 0.085, 0.075];
    solid("page " + s, tone, -99, [[[0, -8, 0], [xo, -8, zo], [xo, 8, zo], [0, 8, 0]]]);
    solid("page edge " + s, [0.05, 0.055, 0.075], -98, [[[xo, -8, zo], [s * 12.6, -8.5, -0.1], [s * 12.6, 8.5, -0.1], [xo, 8, zo]], [[0, -8, 0], [xo, -8, zo], [s * 12.6, -8.5, -0.1], [0, -8.5, -0.1]]]);
  }
  return { sceneRoot };
})() : (() => { // Jo's painted spread on the page plane: atlas rect 2,2..902,602 => 24 x 16 cm
  const sceneRoot = new mock.SceneObject("scene root"), o = new mock.SceneObject("book page"); o.setParent(sceneRoot);
  const b = new mock.MeshBuilder([{ name: "position", components: 3 }, { name: "texture0", components: 2 }]);
  const u0 = 2 / 2048, u1 = 902 / 2048, v1 = 1 - 2 / 2048, v0 = 1 - 602 / 2048;
  b.appendVerticesInterleaved([-12, 8, 0, u0, v1, 12, 8, 0, u1, v1, 12, -8, 0, u1, v0, -12, -8, 0, u0, v0]); b.appendIndices([0, 3, 2, 0, 2, 1]);
  const v = o.createComponent("Component.RenderMeshVisual"); const m = new mock.Material(); m.mainPass.baseTex = atlas; m.mainPass.depthWrite = true; v.mainMaterial = m; v.mesh = b.getMesh(); v.setRenderOrder(-100);
  return { sceneRoot, o };
})();

function runState(freed, seconds) {
  mock.stats.errors.length = 0;
  const before = new Set(mock.SceneObject.all);
  const pose = new mock.SceneObject("art pose"), rootObj = new mock.SceneObject("Flame and Frost 3D"); rootObj.setParent(pose);
  const artMaterial = new mock.Material(); artMaterial.mainPass.baseTex = atlas;
  const layout = ff.makeLayout();
  let modules = [];
  try { modules = skin.build({ parent: rootObj, material: artMaterial, atlas, layout }); } catch (e) { mock.stats.errors.push("build: " + (e && e.stack || e)); }
  const s = freed ? { valve: 1, tilt: 0, icePull: 1 } : { valve: 0, tilt: 0, icePull: 0 };
  const d = freed ? { solved: true, exposed: true, fire: 1, frost: 0, crack: 1, crackStage: 4 }
                  : { solved: false, exposed: false, heat: 0, flow: 0, fire: 1, frost: 0.9, crack: 0, crackStage: 0 };
  const dt = 1 / 30;
  for (let i = 0, n = Math.round(seconds / dt); i < n; i++) {
    const st = ff.mapState((i + 1) * dt, s, d);
    for (let k = 0; k < modules.length; k++) { if (!modules[k]) continue; try { modules[k].update({ ...st }, dt); } catch (e) { mock.stats.errors.push("update[" + k + "]: " + (e && e.stack || e)); modules[k] = null; } }
  }
  const items = mock.collectVisuals(pose).filter(x => !before.has(x.v.owner) || true);
  const tris = items.reduce((a, x) => a + x.v.mesh.builder.indices.length / 3, 0);
  return { pose, items, tris, errors: [...mock.stats.errors], meshes: items.length };
}

const views = {};
const cam = pure3d ? makeCamera([-15, -19, 14], [0, 0, 4.2], 47, W, H) : makeCamera([0, -15, 26], [0, 2, 3], 44, W, H);
const camSide = makeCamera([30, -3, 3.2], [0, 0, 4.6], 36, W, H);
const result = { id, name: skin.name, tagline: skin.tagline, pure3d, views: {}, apiCalls: null, errors: [] };
for (const [name, freed, secs] of [["trapped", false, 3], ["freed", true, 9]]) {
  const r = runState(freed, secs);
  const all = [...mock.collectVisuals(base.sceneRoot), ...r.items];
  const img = render(all, cam, W, H, BG, 2);
  const file = path.join(outDir, `${id}-${name}.png`);
  writePng(file, W, H, img.pixels, fs);
  let sideFile = null;
  if (side) { sideFile = path.join(outDir, `${id}-${name}-side.png`); writePng(sideFile, W, H, render(all, camSide, W, H, BG, 2).pixels, fs); }
  if (pure3d) { const bad = r.items.filter(x => x.v.mainMaterial.mainPass.baseTex === atlas); if (bad.length) { const e = name + ": pure3d violation: " + bad.length + " visual(s) sample ctx.atlas (2D sprite): " + [...new Set(bad.map(x => x.name))].slice(0, 5).join(", "); r.errors.push(e.slice(name.length + 2)); } }
  let lit = 0; for (let i = 0; i < img.pixels.length; i += 4) if (img.pixels[i] + img.pixels[i+1] + img.pixels[i+2] > 40) lit++;
  result.views[name] = { png: file, sidePng: sideFile, triangles: r.tris, meshes: r.meshes, errors: r.errors, litPixels: lit };
  result.errors.push(...r.errors.map(e => name + ": " + e));
}
result.triangles = Math.max(result.views.trapped.triangles, result.views.freed.triangles);
result.meshes = Math.max(result.views.trapped.meshes, result.views.freed.meshes);
result.apiCalls = { ...mock.stats.calls };
fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ id, triangles: result.triangles, trapped: result.views.trapped.triangles, freed: result.views.freed.triangles, meshes: result.meshes, errors: result.errors.length, out: outDir }, null, 1));
if (result.errors.length) { console.error(result.errors.join("\n")); process.exitCode = 1; }
if (result.triangles >= 10000) { console.error("OVER BUDGET: " + result.triangles + " >= 10000 triangles"); process.exitCode = 1; }
