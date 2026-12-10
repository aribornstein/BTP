#!/usr/bin/env python3
"""SnapML / Spectacles readiness audit for an ONNX model.

Checks (needs `onnx` for the graph checks, `onnxruntime` for the smoke run; either may be missing):
  * opset (default domain) <= --max-opset (11)
  * exactly one static input of shape --input-shape (1,3,256,256), FP32
  * every node scanned for SnapML hazards: Gather*, TopK, NonMaxSuppression, Loop, If, Scan,
    Scatter*, NonZero, Range, dynamic Resize (scales/sizes not constant), Reshape to >= 5D,
    any tensor of rank >= 5 (shape inference), unknown/custom domains
  * warnings (not blocking): Shape/ConstantOfShape/Expand/Tile (shape plumbing), Sigmoid*Mul (SiLU),
    Softmax/Split/Slice/Concat counts, float64 tensors
  * model size, declared output shapes, onnxruntime CPU smoke inference + timing

Exit code 0 = no hazards and all checks passed, 1 = hazards / failed checks (unless --no-fail).

Usage:
    python audit_snapml_onnx.py bookpose_256.onnx
    python audit_snapml_onnx.py yolo11n_pose_256.onnx --runs 50 --json audit.json
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

HAZARD_OPS = {
    "Gather": "Gather (SnapML/SNPE rejects or mis-compiles index ops - common in YOLO heads / DFL)",
    "GatherElements": "GatherElements (index op)",
    "GatherND": "GatherND (index op)",
    "TopK": "TopK (dynamic output)",
    "NonMaxSuppression": "NonMaxSuppression (export with nms=False and decode in script)",
    "Loop": "Loop (control flow)",
    "If": "If (control flow)",
    "Scan": "Scan (control flow)",
    "ScatterND": "ScatterND (index op)",
    "ScatterElements": "ScatterElements (index op)",
    "Scatter": "Scatter (index op)",
    "NonZero": "NonZero (dynamic shape)",
    "Range": "Range (dynamic shape)",
    "Unique": "Unique (dynamic shape)",
    "Einsum": "Einsum (unsupported)",
}
WARN_OPS = {"Shape", "ConstantOfShape", "Expand", "Tile", "Size", "Where", "Equal", "Cast", "Mod"}


def human(n):
    return f"{n / 1e6:.2f} MB" if n >= 1e5 else f"{n / 1e3:.1f} KB"


def dims_of(vi):
    t = vi.type.tensor_type
    if not t.HasField("shape"):
        return None
    out = []
    for d in t.shape.dim:
        out.append(d.dim_value if d.HasField("dim_value") else (d.dim_param or "?"))
    return out


def graph_audit(path: Path, want_shape, max_opset, rep):
    try:
        import onnx
        from onnx import numpy_helper, shape_inference
    except ImportError:
        rep["warnings"].append("python package 'onnx' not installed: graph/opset/hazard scan skipped (pip install onnx)")
        return
    model = onnx.load(str(path))
    try:
        onnx.checker.check_model(model)
        rep["checks"]["onnx_checker"] = "ok"
    except Exception as e:
        rep["hazards"].append(f"onnx.checker failed: {e}")
    # opset
    opsets = {o.domain or "ai.onnx": o.version for o in model.opset_import}
    rep["opsets"] = opsets
    op = opsets.get("ai.onnx", 0)
    if op > max_opset:
        rep["hazards"].append(f"opset {op} > {max_opset} (re-export with opset_version={max_opset})")
    rep["checks"]["opset"] = op
    for dom in opsets:
        if dom not in ("ai.onnx", "ai.onnx.ml"):
            rep["hazards"].append(f"custom opset domain '{dom}'")
    g = model.graph
    inits = {i.name: i for i in g.initializer}
    real_inputs = [i for i in g.input if i.name not in inits]
    rep["inputs"] = [{"name": i.name, "shape": dims_of(i), "elem_type": i.type.tensor_type.elem_type} for i in real_inputs]
    rep["outputs_declared"] = [{"name": o.name, "shape": dims_of(o)} for o in g.output]
    if len(real_inputs) != 1:
        rep["hazards"].append(f"expected exactly 1 input, found {len(real_inputs)}")
    else:
        i0 = rep["inputs"][0]
        if i0["shape"] != list(want_shape):
            rep["hazards"].append(f"input '{i0['name']}' shape {i0['shape']} != static {list(want_shape)}")
        if i0["elem_type"] != onnx.TensorProto.FLOAT:
            rep["hazards"].append(f"input '{i0['name']}' is not FP32 (elem_type {i0['elem_type']})")
    for o in rep["outputs_declared"]:
        if o["shape"] is None or any(not isinstance(d, int) or d <= 0 for d in o["shape"]):
            rep["hazards"].append(f"output '{o['name']}' has a dynamic/unknown shape {o['shape']}")

    # constants produced by Constant nodes count as static
    const_vals = {}
    for n in g.node:
        if n.op_type == "Constant":
            for a in n.attribute:
                if a.name == "value":
                    const_vals[n.output[0]] = numpy_helper.to_array(a.t)
    for k, v in inits.items():
        const_vals[k] = numpy_helper.to_array(v)

    def is_const(name):
        return name == "" or name in const_vals

    counts = {}
    producers = {o: n for n in g.node for o in n.output}
    for n in g.node:
        counts[n.op_type] = counts.get(n.op_type, 0) + 1
        where = f"{n.op_type} '{n.name or n.output[0]}'"
        if n.domain not in ("", "ai.onnx"):
            rep["hazards"].append(f"{where}: custom domain '{n.domain}'")
        if n.op_type in HAZARD_OPS:
            rep["hazards"].append(f"{where}: {HAZARD_OPS[n.op_type]}")
        elif n.op_type in WARN_OPS:
            rep["warnings"].append(f"{where}: shape/dynamic plumbing op (usually folded by onnxsim)")
        if n.op_type == "Reshape" and len(n.input) > 1:
            shp = const_vals.get(n.input[1])
            if shp is None:
                rep["hazards"].append(f"{where}: Reshape with a non-constant target shape")
            elif shp.size >= 5:
                rep["hazards"].append(f"{where}: Reshape to {shp.size}D {shp.tolist()}")
        if n.op_type in ("Resize", "Upsample"):
            dyn = [x for x in list(n.input)[1:] if not is_const(x)]
            if dyn:
                rep["hazards"].append(f"{where}: dynamic Resize (non-constant scales/sizes from {dyn})")
            mode = next((a.s.decode() for a in n.attribute if a.name == "mode"), "nearest")
            rep.setdefault("resize_modes", []).append(mode)
        if n.op_type == "Mul" and len(n.input) == 2:
            for a_, b_ in ((n.input[0], n.input[1]), (n.input[1], n.input[0])):
                p = producers.get(a_)
                if p is not None and p.op_type == "Sigmoid" and p.input[0] == b_:
                    rep["warnings"].append(f"{where}: SiLU pattern (x*sigmoid(x)) - prefer ReLU/ReLU6 for W8A8 DLC")
                    break
    rep["op_counts"] = dict(sorted(counts.items(), key=lambda kv: -kv[1]))
    rep["num_nodes"] = len(g.node)
    rep["num_params"] = int(sum(int(np.prod(v.dims)) for v in g.initializer))

    try:
        inf = shape_inference.infer_shapes(model)
        for vi in list(inf.graph.value_info) + list(inf.graph.output) + list(inf.graph.input):
            d = dims_of(vi)
            if d is not None and len(d) >= 5:
                rep["hazards"].append(f"tensor '{vi.name}' is {len(d)}D {d}")
            if vi.type.tensor_type.elem_type == onnx.TensorProto.DOUBLE:
                rep["warnings"].append(f"tensor '{vi.name}' is float64")
    except Exception as e:
        rep["warnings"].append(f"shape inference failed: {e}")


def runtime_audit(path: Path, want_shape, runs, rep):
    try:
        import onnxruntime as ort
    except ImportError:
        rep["warnings"].append("onnxruntime not installed: smoke inference skipped (pip install onnxruntime)")
        return
    so = ort.SessionOptions()
    so.intra_op_num_threads = 1
    sess = ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])
    ins = sess.get_inputs()
    feeds = {}
    for i in ins:
        shp = [d if isinstance(d, int) and d > 0 else 1 for d in i.shape]
        if not all(isinstance(d, int) and d > 0 for d in i.shape):
            rep["hazards"].append(f"onnxruntime sees dynamic input '{i.name}' {i.shape}")
        feeds[i.name] = np.random.default_rng(0).random(shp, dtype=np.float32)
    if len(ins) == 1 and list(ins[0].shape) != list(want_shape):
        msg = f"onnxruntime input shape {ins[0].shape} != {list(want_shape)}"
        if msg not in rep["hazards"]:
            rep["hazards"].append(msg)
    outs = sess.run(None, feeds)
    for _ in range(2):
        sess.run(None, feeds)
    ts = []
    for _ in range(max(1, runs)):
        t0 = time.perf_counter()
        sess.run(None, feeds)
        ts.append((time.perf_counter() - t0) * 1000)
    rep["runtime"] = {
        "provider": "CPUExecutionProvider (1 thread)",
        "outputs": [{"name": o.name, "shape": list(v.shape), "dtype": str(v.dtype), "min": float(np.min(v)), "max": float(np.max(v))}
                    for o, v in zip(sess.get_outputs(), outs)],
        "ms_mean": float(np.mean(ts)),
        "ms_median": float(np.median(ts)),
        "runs": len(ts),
    }
    for o, v in zip(sess.get_outputs(), outs):
        if not np.all(np.isfinite(v)):
            rep["hazards"].append(f"output '{o.name}' has NaN/Inf on random input")


def audit(path: Path, want_shape=(1, 3, 256, 256), max_opset=11, runs=20):
    rep = {"model": str(path), "size_bytes": path.stat().st_size, "hazards": [], "warnings": [], "checks": {}}
    graph_audit(path, want_shape, max_opset, rep)
    runtime_audit(path, want_shape, runs, rep)
    rep["ok"] = not rep["hazards"]
    return rep


def print_report(rep):
    print(f"== SnapML audit: {rep['model']}")
    print(f"   size: {human(rep['size_bytes'])}" + (f"   params: {rep['num_params'] / 1e6:.3f} M   nodes: {rep['num_nodes']}" if "num_nodes" in rep else ""))
    if "opsets" in rep:
        print(f"   opsets: {rep['opsets']}")
    for i in rep.get("inputs", []):
        print(f"   input  {i['name']}: {i['shape']}")
    for o in rep.get("outputs_declared", []):
        print(f"   output {o['name']}: {o['shape']}")
    if "op_counts" in rep:
        print("   ops: " + ", ".join(f"{k} x{v}" for k, v in rep["op_counts"].items()))
    if "runtime" in rep:
        r = rep["runtime"]
        for o in r["outputs"]:
            print(f"   onnxruntime {o['name']}: {o['shape']} {o['dtype']} range [{o['min']:.3f}, {o['max']:.3f}]")
        print(f"   onnxruntime CPU: {r['ms_mean']:.2f} ms mean / {r['ms_median']:.2f} ms median over {r['runs']} runs ({r['provider']})")
    uniq_w = list(dict.fromkeys(rep["warnings"]))
    if uniq_w:
        print(f"   warnings ({len(uniq_w)}):")
        for w in uniq_w[:30]:
            print(f"     - {w}")
        if len(uniq_w) > 30:
            print(f"     ... {len(uniq_w) - 30} more")
    print(f"   hazards: {len(rep['hazards'])}")
    for h in rep["hazards"][:60]:
        print(f"     ! {h}")
    print("   RESULT: " + ("PASS - SnapML-safe (0 hazards)" if rep["ok"] else "FAIL - fix the hazards above before importing into Lens Studio"))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model")
    ap.add_argument("--input-shape", default="1,3,256,256")
    ap.add_argument("--max-opset", type=int, default=11)
    ap.add_argument("--runs", type=int, default=20)
    ap.add_argument("--json", default="", help="also write the report as JSON")
    ap.add_argument("--no-fail", action="store_true", help="always exit 0 (report only)")
    a = ap.parse_args(argv)
    p = Path(a.model)
    if not p.exists():
        print(f"no such model: {p}")
        return 2
    shape = tuple(int(s) for s in a.input_shape.split(","))
    rep = audit(p, shape, a.max_opset, a.runs)
    print_report(rep)
    if a.json:
        Path(a.json).write_text(json.dumps(rep, indent=2))
    return 0 if (rep["ok"] or a.no_fail) else 1


if __name__ == "__main__":
    sys.exit(main())
