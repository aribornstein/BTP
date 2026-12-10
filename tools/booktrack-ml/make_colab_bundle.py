#!/usr/bin/env python3
"""Builds tools/booktrack-ml/booktrack_ml_bundle.zip for the Colab notebook (train_booktrack_colab.ipynb).

The zip keeps repo-relative paths so synth.py finds the art at <root>/storyboard/art by default:

    tools/booktrack-ml/synth.py
    tools/booktrack-ml/train_bookpose.py
    tools/booktrack-ml/audit_snapml_onnx.py
    tools/booktrack-ml/README.md
    storyboard/art/*.webp

Usage:
    python tools/booktrack-ml/make_colab_bundle.py            # -> tools/booktrack-ml/booktrack_ml_bundle.zip
    python tools/booktrack-ml/make_colab_bundle.py --out /tmp/bundle.zip
"""
from __future__ import annotations

import argparse
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TOOLS = ["synth.py", "train_bookpose.py", "audit_snapml_onnx.py", "README.md"]
REQUIRED = {"synth.py", "train_bookpose.py", "audit_snapml_onnx.py"}


def build(out: Path) -> list[tuple[str, int]]:
    files: list[tuple[Path, str]] = []
    for name in TOOLS:
        p = HERE / name
        if not p.exists():
            if name in REQUIRED:
                raise SystemExit(f"missing required file: {p}")
            continue
        files.append((p, f"tools/booktrack-ml/{name}"))
    art = sorted((ROOT / "storyboard" / "art").glob("*.webp"))
    if not art:
        raise SystemExit(f"no storyboard art found in {ROOT / 'storyboard' / 'art'}")
    files += [(p, f"storyboard/art/{p.name}") for p in art]
    out.parent.mkdir(parents=True, exist_ok=True)
    listing = []
    with zipfile.ZipFile(out, "w") as z:
        for src, arc in files:
            # webp is already compressed: store it; deflate the scripts
            comp = zipfile.ZIP_STORED if src.suffix == ".webp" else zipfile.ZIP_DEFLATED
            z.write(src, arc, compress_type=comp)
            listing.append((arc, src.stat().st_size))
    with zipfile.ZipFile(out) as z:
        bad = z.testzip()
        if bad:
            raise SystemExit(f"corrupt entry in bundle: {bad}")
    return listing


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(HERE / "booktrack_ml_bundle.zip"))
    a = ap.parse_args(argv)
    out = Path(a.out)
    listing = build(out)
    for arc, size in listing:
        print(f"  {size / 1024:8.1f} KB  {arc}")
    print(f"wrote {out} ({out.stat().st_size / 1e6:.2f} MB, {len(listing)} files)")
    print("Upload it in Colab (cell 2 of train_booktrack_colab.ipynb) or put it in Google Drive.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
