# Operator hand-off

Never put the `ignas` password or any secret in this repo or in chat.

## Launch on `btp-ws` (run from the main PC)
```sh
CLOUDSDK_ACTIVE_CONFIG_NAME=btp gcloud compute instances start btp-ws --zone=europe-west3-a   # skip if already running
~/btp-vm/vmctl.sh 'cd C:\Projects\BTP; git pull --ff-only'   # needs the ignas session already detached (HUMAN-TODO)
~/btp-vm/vmctl.sh 'Start-Process "C:\Projects\BTP\Project.esproj"'   # opens it in Lens Studio 5.25.2
```
Check: `git log -1 --oneline` on `btp-ws` matches `origin/main`, and Lens Studio shows the project with no errors.

## On stage (Issue #3, Spectacles demo)
1. Operator holds the book open and frames it flat, fully in view, in even light, before the glasses go on.
2. Hand over the glasses only once the book is framed and the page overlay appears (target: under 3 s).
3. Say: "Look at the book and pinch to begin." If nothing shows after 3 s, re-frame the book and retry.

Fallback if the book is not detected: not yet documented. `bookPoseModel` is already bound in `Assets/Scene.scene:305` to `Assets/BookPages/ML/bookpose_256.onnx` (`0b1e1d2b-0981-40b7-b218-e537db763208`).
