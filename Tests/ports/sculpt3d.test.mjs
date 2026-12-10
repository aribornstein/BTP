// Sculpt3DHelpers: every builder emits finite, budgeted, flat-shaded 3D geometry (stride 5 uv = faceShade,temp).
// Run: node --test Tests/ports/sculpt3d.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("../../tools/ff-preview/ts-loader.mjs", import.meta.url);
const mock = await import("../../tools/ff-preview/lens-mock.mjs");
mock.install();
const root = path.resolve(import.meta.dirname, "../..");
const S = await import(pathToFileURL(path.join(root, "Assets/BookPages/Scripts/FlameFrost/skins/Sculpt3DHelpers.ts")).href);

function check(acc, min = 1) {
  assert.ok(acc.triangles >= min, "triangles " + acc.triangles);
  assert.equal(acc.data.length, acc.vertexCount * 5);
  assert.equal(acc.normals.length, acc.vertexCount * 3);
  for (const x of acc.data) assert.ok(Number.isFinite(x));
  for (const x of acc.normals) assert.ok(Number.isFinite(x));
  for (let i = 0; i < acc.vertexCount; i++) { const u = acc.data[i * 5 + 3], v = acc.data[i * 5 + 4]; assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1); }
  for (const i of acc.indices) assert.ok(i < acc.vertexCount);
  assert.ok(acc.vertexCount < 65000);
}

test("primitives build clean meshes", () => {
  const a = new S.MeshAcc3D();
  S.addLathe(a, [[0.5, 0], [1, 1], [0.4, 3], [0, 4]], 12, { pos: [1, 2, 0] });
  S.addLoft(a, [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[0, 0, 2], [1, 0, 2], [1, 1, 2], [0, 1, 2]]], true);
  S.addTube(a, [[0, 0, 0], [1, 1, 1], [2, 0, 2], [3, 1, 3]], [0.2, 0.2, 0.1, 0.05], 6);
  S.addTube(a, Array.from({ length: 12 }, (_, i) => [Math.cos(i / 12 * 6.28) * 3, Math.sin(i / 12 * 6.28) * 3, 0]), 0.1, 4, true);
  S.addTorusRing(a, 3, 0.2, 24, 6, { rotX: 0.5 });
  S.addFacetedCrystal(a, [0, 0, 0], [0, 0, 5], 1, 6);
  S.addHexColumn(a, [4, 0, 0], 4, 0.8, 0.1);
  S.addOrigamiFacet(a, [0, 0, 0], [1, 0, 0], [1, 1, 0.2], [0, 1, 0]);
  S.addOrigamiWing(a, [0, 0, 0], [5, 0, 1], 2, 4);
  S.addBookBase3D(a, { pageWidth: 12, pageHeight: 16 }, "wire");
  S.addBookBase3D(a, undefined, "plinth");
  check(a, 200);
});

test("lathe is outward wound and lit (shade varies with facet direction)", () => {
  const a = new S.MeshAcc3D();
  S.addLathe(a, [[1, 0], [1, 2]], 16);
  check(a, 32);
  for (let i = 0; i < a.vertexCount; i += 3) { // outward normal: normal . (xy of vertex) > 0 on a cylinder
    const nx = a.normals[i * 3], ny = a.normals[i * 3 + 1];
    assert.ok(nx * a.data[i * 5] + ny * a.data[i * 5 + 1] > 0);
  }
  const us = new Set(Array.from({ length: a.vertexCount }, (_, i) => a.data[i * 5 + 3].toFixed(3)));
  assert.ok(us.size > 4, "facets have distinct shades");
});

test("woman poses: 220-360 tris, finite, budget guard throws", () => {
  for (const pose of ["bound", "kneeling", "reaching", "triumphant", "floating"]) for (const hair of ["long", "crown", "updo"]) {
    const a = new S.MeshAcc3D();
    S.addSculptedWoman3D(a, { pose, hair, base: [0, 0, 0], height: 10 });
    check(a, 220);
    assert.ok(a.triangles <= 360, pose + "/" + hair + " " + a.triangles);
  }
  const a = new S.MeshAcc3D();
  S.addSculptedWoman3D(a, { pose: "reaching", arms: { left: { elevation: 100, azimuth: 0, elbow: 40 } } });
  check(a, 220);
  assert.throws(() => S.addSculptedWoman3D(new S.MeshAcc3D(50), {}), /budget/);
});

test("LUT, spawn3D and normal-attribute commit work against Lens API", () => {
  for (const st of ["crystal", "marble", "brass", "obsidian", "paper", "plasma"]) {
    const t = S.shadeLUT(st); assert.equal(t.w, 64); assert.equal(t.h, 32);
  }
  const a = new S.MeshAcc3D(); S.addTorusRing(a, 2, 0.3, 12, 5);
  const b = S.commitMesh3D(a, { normals: true });
  assert.equal(b.stride, 8); assert.equal(b.getVerticesCount(), a.vertexCount);
  const parent = new mock.SceneObject("p"), mat = new mock.Material();
  const sp = S.spawn3D({ parent, material: mat, atlas: null, layout: null }, parent, "x", a, "crystal");
  assert.equal(sp.triangles, a.triangles);
});
