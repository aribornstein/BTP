// Run: node --test Tests/AssetIntegrity.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, extname, basename } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SKIP = new Set(["node_modules", ".git"]);
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = [...walk(join(ROOT, "Assets")), ...walk(join(ROOT, "storyboard"))];
const byExt = (x: string) => files.filter((f) => extname(f).toLowerCase() === x);
const head = (f: string, n: number) => readFileSync(f).subarray(0, n);
const rel = (f: string) => f.slice(ROOT.length + 1);

test("no unhydrated Git LFS pointer files", () => {
  const bad = files.filter((f) => statSync(f).size < 1024 &&
    readFileSync(f).toString("latin1").startsWith("version https://git-lfs.github.com/spec/v1"));
  assert.deepEqual(bad.map(rel), []);
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Known mislabeled references: actually GIF89a saved with a .png extension (not used at runtime).
const MISLABELED_GIF = new Set(["flame-frost-style", "time-composition", "reflection-concept"].map((n) => `storyboard/references/${n}.png`));
function checkPng(f: string) {
  assert.ok(statSync(f).size > 64, `${rel(f)} too small`);
  if (MISLABELED_GIF.has(rel(f))) return assert.equal(head(f, 6).toString("latin1"), "GIF89a");
  assert.ok(head(f, 8).equals(PNG), `${rel(f)} bad PNG magic`);
}
test("png files have valid magic and size", () => { for (const f of byExt(".png")) checkPng(f); });
test("glb files have valid magic and size", () => {
  for (const f of byExt(".glb")) {
    assert.ok(statSync(f).size > 64, `${rel(f)} too small`);
    assert.equal(head(f, 4).toString("latin1"), "glTF", rel(f));
  }
});
test("wav files have valid RIFF/WAVE header and size", () => {
  for (const f of byExt(".wav")) {
    assert.ok(statSync(f).size > 44, `${rel(f)} too small`);
    const h = head(f, 12);
    assert.equal(h.subarray(0, 4).toString("latin1"), "RIFF", rel(f));
    assert.equal(h.subarray(8, 12).toString("latin1"), "WAVE", rel(f));
  }
});
test("key art assets exist and pass", () => {
  for (const n of ["BtpAffinitiesArt", "BtpReflectionArt", "BtpFlameFrostArt", "BtpSmokeArt", "BtpEmpireArt"]) {
    const f = files.find((p) => basename(p) === n + ".png");
    assert.ok(f, `${n}.png missing`);
    checkPng(f);
  }
});
