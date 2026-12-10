// Usage: node tools/ff-preview/composite-variants.mjs [id1 id2 id3 ...] [--out file.png] [--title "Sheet title"]
// Default ids: every tools/ff-preview/out/*.json except "baseline" (baseline if nothing else exists).
// Needs Python 3 + Pillow (for text); render each variant first with render-variant.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const here = path.dirname(fileURLToPath(import.meta.url)), outDir = path.join(here, "out");
const args = process.argv.slice(2);
let out = path.join(outDir, "level3-variants.png");
const oi = args.indexOf("--out"); if (oi >= 0) { out = args[oi + 1]; args.splice(oi, 2); }
let title = "";
const ti = args.indexOf("--title"); if (ti >= 0) { title = args[ti + 1] || ""; args.splice(ti, 2); }
let ids = args;
if (!ids.length) { const all = fs.readdirSync(outDir).filter(f => f.endsWith(".json") && !f.startsWith("_")).map(f => f.slice(0, -5)).sort(); ids = all.filter(i => i !== "baseline"); if (!ids.length) ids = all; }
const items = ids.map(id => JSON.parse(fs.readFileSync(path.join(outDir, id + ".json"), "utf8")));
const manifest = path.join(outDir, "_manifest.json"); fs.writeFileSync(manifest, JSON.stringify(items));
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
for (const py of ["python", "python3", "py"]) { const r = spawnSync(py, [path.join(here, "composite.py"), manifest, out, title], { stdio: "inherit" }); if (!r.error && r.status === 0) process.exit(0); }
console.error("composite failed (needs python + Pillow)"); process.exit(1);
