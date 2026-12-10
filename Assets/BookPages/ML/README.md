# Book pose model (optional ML tracking)

`bookpose_256.onnx` is the open-book keypoint model trained by `tools/booktrack-ml` (Track A, BookPoseNet).
When it is assigned, `BookPagesMain` creates an MLComponent at runtime and its detections lead the
continuous book tracker; the classic edge tracker stays the fallback. When it is not assigned (or anything
about it fails) the lens behaves exactly as before.

## First open in Lens Studio 5

1. Open `Project.esproj`. Lens Studio imports `bookpose_256.onnx` and writes its `.meta`.
2. Select the model in the Asset Browser and check its import settings (Inspector):
   - Input `input`, 256 x 256 x 3: **Scale = 0.0039215** (1/255) on every channel, **Bias = 0**.
   - Outputs `heatmaps` and `presence`.
   - ML Component settings, if Lens asks (or if you ever add an ML Component by hand): **Auto Build ON,
     Auto Run OFF**. The script-created component is built and run by `BookPoseModelTracking`.
3. Select `BookPagesMainRoot`. If the **Book Pose Model** field of `BookPagesMain` is empty, drag
   `Assets/BookPages/ML/bookpose_256.onnx` onto it. Keep **Use ML Tracking** ticked.
4. Preview / Send to Spectacles. The Logger shows `[BookPoseModel] model loaded` once tracking starts on
   a placed book; `[BookPoseModel] disabled, classic tracker in use: ...` means it fell back.

You do not need to add an ML Component to the scene: the script creates one (input Stretch, no flip /
rotation, so model uv equals camera uv) on the camera texture the tracker already reads.

To turn ML tracking off, untick **Use ML Tracking** or clear the **Book Pose Model** field.
