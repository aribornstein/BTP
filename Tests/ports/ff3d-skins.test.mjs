// Flame & Frost skins: build/update across states, triangle budget, Lens-only APIs, win reacts to freed.
// Run: node --test Tests/ports/ff3d-skins.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("../../tools/ff-preview/ts-loader.mjs", import.meta.url);
const mock = await import("../../tools/ff-preview/lens-mock.mjs");
mock.install();
const root = path.resolve(import.meta.dirname, "../..");
const reg = await import(pathToFileURL(path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins/index.ts")).href);
const ff = await import(pathToFileURL(path.join(root, "Assets/BookPages/Scripts/FlameFrost/FlameFrost3D.ts")).href);
const atlas = mock.loadAtlas();

const IDS = ["baseline", "popup-theatre", "magritte-sculpture", "elemental-spectacle", "celestial-orrery", "cathedral-shatter", "origami-spirits"];
const PURE3D_FILES = ["CelestialOrrerySkin.ts", "CathedralShatterSkin.ts", "OrigamiSpiritsSkin.ts"];

function run(id, phases) {
  const skin = reg.getSkin(id);
  assert.equal(skin.id, id, "skin registered: " + id);
  mock.stats.errors.length = 0;
  const pose = new mock.SceneObject("art pose"), rootObj = new mock.SceneObject("Flame and Frost 3D"); rootObj.setParent(pose);
  const material = new mock.Material(); material.mainPass.baseTex = atlas;
  const modules = skin.build({ parent: rootObj, material, atlas, layout: ff.makeLayout() });
  assert.ok(modules.length > 0);
  const out = [];
  let t = 0;
  const dt = 1 / 30;
  for (const [s, d, secs] of phases) {
    for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
      t += dt;
      const st = ff.mapState(t, s, d);
      for (const m of modules) m.update({ ...st }, dt);
    }
    const items = mock.collectVisuals(pose);
    out.push({ tris: items.reduce((a, x) => a + x.v.mesh.builder.indices.length / 3, 0), freed: ff.mapState(t, s, d).freed });
  }
  return { out, errors: [...mock.stats.errors] };
}
const locked = [{ valve: 0, tilt: 0, icePull: 0 }, { solved: false, exposed: false, heat: 0, flow: 0, fire: 1, frost: .9, crack: 0, crackStage: 0 }];
const mid = [{ valve: .6, tilt: .4, icePull: .5 }, { solved: false, exposed: true, heat: .5, flow: .5, fire: .7, frost: .5, crack: .5, crackStage: 2 }];
const won = [{ valve: 1, tilt: 0, icePull: 1 }, { solved: true, exposed: true, fire: 1, frost: 0, crack: 1, crackStage: 4 }];

for (const id of IDS) {
  test(`${id}: builds/updates locked, mid, won with 0 errors and < 10000 tris`, () => {
    const r = run(id, [[...locked, 3], [...mid, 3], [...won, 9]]);
    assert.deepEqual(r.errors, []);
    for (const p of r.out) { assert.ok(p.tris > 0); assert.ok(p.tris < 10000, `${id} tris ${p.tris}`); }
    console.log(`# ${id} tris locked/mid/won: ${r.out.map(p => p.tris).join("/")}`);
  });
  test(`${id}: win transition reacts to freed (d.solved) without timers`, () => {
    const r = run(id, [[...locked, 3], [...won, 9]]);
    assert.equal(r.out[0].freed, false);
    assert.equal(r.out[1].freed, true);
    assert.deepEqual(r.errors, []);
  });
}

test("all 7 skins registered", () => {
  const ids = reg.listSkins().map(s => s.id);
  for (const id of IDS) assert.ok(ids.includes(id), id);
});

test("no forbidden non-Lens APIs in skins/", () => {
  const dir = path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins");
  const bad = /\b(window|document|setTimeout|setInterval|requestAnimationFrame|localStorage|XMLHttpRequest|fetch|require|process)\b|\bfrom\s+["'](fs|path|node:[^"']*|os|child_process)["']|\bimport\s*\(/;
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : /\.ts$/.test(p) && files.push(p); } })(dir);
  assert.ok(files.length >= 6);
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8").split("\n").map(l => l.replace(/\/\/.*$/, "")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
    const m = src.match(bad);
    assert.ok(!m, `${path.relative(root, f)} uses forbidden API: ${m && m[0]}`);
  }
});

test("pure-3D skins never reference the 2D atlas", () => {
  const dir = path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins");
  for (const f of PURE3D_FILES) {
    const src = fs.readFileSync(path.join(dir, f), "utf8").split("\n").map(l => l.replace(/\/\/.*$/, "")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/ctx\.atlas|ATLAS_RECTS|\.atlas\b/.test(src), f + " references atlas");
  }
});

for (const id of IDS.filter(i => i !== "baseline")) {
  test(`${id}: FlameFrost3D.update smooths and latches freed end-to-end`, () => {
    mock.stats.errors.length = 0;
    const pose = new mock.SceneObject("art pose");
    const material = new mock.Material(); material.mainPass.baseTex = atlas;
    const crop = [{ x: -ff.FRAME_W / 2, y: ff.FRAME_H / 2 }, { x: ff.FRAME_W / 2, y: ff.FRAME_H / 2 }, { x: -ff.FRAME_W / 2, y: -ff.FRAME_H / 2 }, { x: ff.FRAME_W / 2, y: -ff.FRAME_H / 2 }];
    const inst = new ff.FlameFrost3D(pose, material, atlas, crop, id);
    assert.ok(inst.active);
    const dt = 1 / 30;
    for (let i = 0; i < 30; i++) inst.update(locked[0], locked[1], dt);
    inst.update(...mid, dt);
    const sm = inst.smooth;
    assert.ok(sm.crack > 0 && sm.crack < 0.5, "crack smoothed, not snapped: " + sm.crack);
    assert.equal(sm.freed, false);
    inst.update(...won, dt);
    assert.equal(inst.smooth.freed, true);
    for (let i = 0; i < 60; i++) inst.update(...mid, dt); // regress: freed must stay latched
    assert.equal(inst.smooth.freed, true);
    const tris = mock.collectVisuals(pose).reduce((a, x) => a + x.v.mesh.builder.indices.length / 3, 0);
    assert.ok(tris > 0 && tris < 10000);
    assert.deepEqual(mock.stats.errors, []);
    assert.ok(inst.active);
  });
}
