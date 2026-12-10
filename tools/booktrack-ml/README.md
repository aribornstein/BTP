# booktrack-ml — SnapML open-book keypoint detector

Backup detector for the BookPages continuous tracker: a tiny CNN finds the 4 outer page corners and the
2 spine ends of an open book, Lens Studio runs it through an `MLComponent`, and
`Assets/BookPages/Scripts/SnapMLBookDetector.ts` turns the outputs into a `LocalBookEdges` quad that
`BookTrackerCore` can consume (`detector: det.asQuadDetector()`).

| file | what |
|---|---|
| `synth.py` | synthetic YOLO-pose dataset (open books, hands, clutter), no downloads |
| `train_bookpose.py` | **Track A** `BookPoseNet` training + opset-11 ONNX export (`bookpose_256.onnx`) |
| `audit_snapml_onnx.py` | SnapML hazard scan (opset, static input, Gather/TopK/5D/dynamic Resize...) + onnxruntime timing |
| `train_booktrack_colab.ipynb` | 1-click Colab GPU notebook (synth -> train -> export -> audit -> download) |
| `make_colab_bundle.py` | builds `booktrack_ml_bundle.zip` (scripts + `storyboard/art/*.webp`, ~1.5 MB) |

## Keypoints (synth.py order, book frame)

```
0 TL   1 TR   2 BR   3 BL   4 SPINE_TOP   5 SPINE_BOTTOM        flip_idx = [1, 0, 3, 2, 4, 5]
v: 0 = outside the frame, 1 = in frame but hand-occluded, 2 = visible
```

`LocalBookEdges.Quad` is **`[TL, TR, BL, BR]`**, so the decoder builds `quad = [kp0, kp1, kp3, kp2]`
(`QUAD_FROM_KEYPOINT = [0, 1, 3, 2]`). Feeding synth order straight through would swap BR/BL and give a
self-crossing quad; `Tests/SnapMLBookDetector.test.mjs` pins this.

## Run it on Colab in 3 steps

1. **Build the bundle** (repo root):
   ```
   python tools/booktrack-ml/make_colab_bundle.py
   ```
   -> `tools/booktrack-ml/booktrack_ml_bundle.zip`
2. **Open** `tools/booktrack-ml/train_booktrack_colab.ipynb` in Google Colab (File -> Upload notebook),
   *Runtime -> Change runtime type -> T4 (or L4/A100) GPU*, then *Runtime -> Run all* and pick the zip when
   cell 2 asks for it (or set `DRIVE_BUNDLE` / `GIT_URL` in that cell).
3. **Collect** `bookpose_256.onnx` (auto-downloaded by cell 5 after the audit reports 0 hazards) and import it into
   Lens Studio with the checklist below / in cell 7.

Time budget: synth of 20,000 frames ≈ 0.2 s/frame/CPU core (≈ 30 min on a free T4 runtime with 2 vCPUs,
5–8 min on 8–12 vCPU runtimes; use `N = 4000` for a first pass), training 35 epochs ≈ 4–6 min on a T4.

## Local commands

```
python tools/booktrack-ml/synth.py --out data --n 20000 --size 256 --workers 8 --preview 24
python tools/booktrack-ml/train_bookpose.py --data data --epochs 35 --batch 128 --out runs/bookpose --export-onnx
python tools/booktrack-ml/train_bookpose.py --smoke --export-onnx         # 40-image end-to-end check, CPU ok
python tools/booktrack-ml/train_bookpose.py --export-only runs/bookpose/bookpose_best.pt --out runs/bookpose
python tools/booktrack-ml/audit_snapml_onnx.py runs/bookpose/bookpose_256.onnx
node --test Tests/SnapMLBookDetector.test.mjs
```

Note: `synth.py --preview` takes a count (`--preview 24`), it is not a bare flag.

## Track A model (BookPoseNet)

* Input `input` `[1, 3, 256, 256]` RGB 0..1, NCHW, FP32, static. Opset 11, `do_constant_folding=True`,
  BatchNorm folded, optional `onnxsim`.
* Outputs `heatmaps [1, 6, 32, 32]` (Gaussian, σ = 1 cell, stride 8) and `presence [1, 7, 1, 1]` logits (strict 4D, read in Lens as 7 flat floats)
  (book present + 6 keypoint in-frame).
* Ops in the exported graph: `Conv, Clip (ReLU6), Relu, Add, Resize (bilinear, constant ×2), GlobalAveragePool,
  Concat` — no Flatten/Reshape, no 5D tensors, `Gather`, `TopK`, NMS or SiLU; enforced by an op allowlist
  (`ONNX_ALLOWED_OPS`) right after export, with or without `onnxsim`. ~0.37 M params, ~1.5 MB.
* Training: whole split cached in RAM (uint8), GPU augmentation (h-flip with `flip_idx`, quarter turns,
  photometric), +12 % no-book crops, heatmap loss weights v=2: 1.0, v=1: 0.6, v=0/no book: 0.25 (all-zero target).
* Val (held-out art `nest`, `reflection`): mean keypoint error in % of image and px @ 256, % of book diagonal,
  presence accuracy, `val_predictions.png` (green/cyan = GT, red/yellow = prediction).

## Lens Studio 5 import checklist

1. Drag `bookpose_256.onnx` into the Asset Browser.
2. Input `input`: 256 × 256 × 3, **Scale = 0.0039215** (1/255) for every channel, **Bias = 0**.
3. Outputs `heatmaps`, `presence` — no NMS.
4. ML Component: Model = `bookpose_256`, input texture = Device Camera Texture, input transformer **Stretch**
   (no flip/rotation, so model uv == camera uv), Auto Run off.
5. Script:
   ```ts
   const det = new SnapMLBookDetector(mlComponent, { mode: "bookpose", inputTexture: cameraTexture });
   det.start();
   const tracker = new BookTrackerCore({ detector: det.asQuadDetector() });
   ```
   Output memory order is taken from each placeholder's `dataLayout` (Lens default NHWC); pass
   `{ layout: "NCHW" }` to override. The detector ignores the tracker ROI (full-frame model) and drops
   results older than `maxAgeSec` (0.5 s).

## Track B (optional): yolo11n-pose

Cell 6 of the notebook trains `yolo11n-pose` on the same `data.yaml` and exports with
`imgsz=256, opset=11, nms=False, simplify=True, dynamic=False` -> `[1, 23, 1344]`, decoded by
`decodeYoloPoseOutput` / `new SnapMLBookDetector(ml, { mode: "yolo" })`. Ultralytics heads frequently contain
ops SnapML rejects; run `audit_snapml_onnx.py` and prefer Track A if it reports hazards.
