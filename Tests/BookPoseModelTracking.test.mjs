// BookPoseModelTracking: runtime MLComponent wiring for bookpose_256 and the classic-detector fallback.
// Run from the repo root: node --test Tests/BookPoseModelTracking.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);
globalThis.print = () => {};
const { BookPoseModelTracking, withFallbackDetector, BOOKPOSE_INPUT, BOOKPOSE_OUTPUTS } =
  await import("../Assets/BookPages/Scripts/BookPoseModelTracking.ts");

const S = 32, K = 6;
const logit = (p) => Math.log(p / (1 - p));
/** synth.py order: TL, TR, BR, BL, SPINE_TOP, SPINE_BOTTOM. */
const BOOK = [
  { x: 0.21, y: 0.23 }, { x: 0.83, y: 0.27 }, { x: 0.78, y: 0.79 }, { x: 0.18, y: 0.74 },
  { x: 0.52, y: 0.25 }, { x: 0.48, y: 0.765 },
];
function heatmaps(points) {
  const out = new Float32Array(K * S * S);
  points.forEach((p, k) => {
    const cx = p.x * S - 0.5, cy = p.y * S - 0.5;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      out[k * S * S + y * S + x] = 0.95 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 2);
    }
  });
  return out;
}

/** Fake MachineLearning namespace + MLComponent + host SceneObject. */
function fakeLens({ buildThrows = false, createThrows = false } = {}) {
  const calls = { build: [], runScheduled: [], stop: 0, destroy: 0, created: [], stretch: [] };
  const builder = (kind) => {
    const p = { kind };
    const b = {
      setName: (n) => { p.name = n; return b; },
      setShape: (s) => { p.shape = s; return b; },
      setTransformer: (t) => { p.transformer = t; return b; },
      setOutputMode: (m) => { p.mode = m; return b; },
      build: () => p,
    };
    return b;
  };
  const ML = {
    ModelState: { Loading: "Loading", Idle: "Idle", Running: "Running", NotReady: "NotReady" },
    FrameTiming: { Update: "Update", OnRender: "OnRender" },
    DataLayout: { NHWC: "NHWC", NCHW: "NCHW" },
    OutputMode: { Data: "Data" },
    createInputBuilder: () => builder("input"),
    createOutputBuilder: () => builder("output"),
    createTransformerBuilder: () => {
      const t = { stretch: false };
      const b = { setStretch: (v) => { t.stretch = v; calls.stretch.push(v); return b; }, build: () => t };
      return b;
    },
  };
  const input = { texture: null };
  const outs = {
    heatmaps: { data: heatmaps(BOOK), dataLayout: "NCHW" },
    presence: { data: Float32Array.from([logit(0.97), ...[0.96, 0.96, 0.96, 0.96, 0.9, 0.9].map(logit)]), dataLayout: "NCHW" },
  };
  const ml = {
    model: null, state: "NotReady",
    onLoadingFinished: null, onRunningFinished: null, onRunningFailed: null,
    build: (ph) => { calls.build.push(ph); if (buildThrows) throw new Error("unsupported layer"); ml.state = "Loading"; },
    runScheduled: (r, s, e) => calls.runScheduled.push([r, s, e]),
    stop: () => calls.stop++,
    destroy: () => calls.destroy++,
    getInput: (n) => (n === "input" ? input : null),
    getOutput: (n) => outs[n] || null,
  };
  const host = {
    createComponent: (t) => { calls.created.push(t); if (createThrows) throw new Error("no ML on this platform"); return ml; },
  };
  const finishLoading = () => { ml.state = "Idle"; ml.onLoadingFinished && ml.onLoadingFinished(); };
  return { ML, ml, host, input, calls, finishLoading };
}

const deps = (f, logs = []) => ({
  machineLearning: f.ML, makeShape: (x, y, z) => ({ x, y, z }), now: () => 1, log: (s) => logs.push(s),
});
const FRAME = { gray: new Float32Array(4), width: 2, height: 2, timestampSec: 0, source: "texture" };
const EDGE_QUAD = [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .1, y: .9 }, { x: .9, y: .9 }];
const edges = () => { edges.n++; return { quad: EDGE_QUAD, confidence: .8 }; };
edges.n = 0;

test("model wiring: MLComponent created, built with Stretch placeholders, run after loading, quads decoded", () => {
  const f = fakeLens();
  const logs = [];
  const m = new BookPoseModelTracking(f.host, "MODEL_ASSET", deps(f, logs));
  assert.equal(m.getStatus(), "idle");
  assert.equal(m.detector(FRAME, null), null, "nothing before the camera");
  m.attachCamera(null);
  assert.equal(m.getStatus(), "idle", "no texture yet: waits");

  m.setActive(true); // tracking asked for before the model is ready
  m.attachCamera("CAMERA_TEX");
  assert.deepEqual(f.calls.created, ["Component.MLComponent"]);
  assert.equal(f.ml.model, "MODEL_ASSET");
  assert.equal(m.getStatus(), "building");
  assert.equal(typeof f.ml.onLoadingFinished, "function", "hooked before build");
  const ph = f.calls.build[0];
  assert.equal(ph.length, 3);
  assert.deepEqual(ph.map((p) => p.name), [BOOKPOSE_INPUT.name, ...BOOKPOSE_OUTPUTS.map((o) => o.name)]);
  assert.deepEqual(ph[0].shape, { x: 256, y: 256, z: 3 });
  assert.equal(ph[0].transformer.stretch, true);
  assert.deepEqual(ph[1].shape, { x: 32, y: 32, z: 6 });
  assert.deepEqual(ph[2].shape, { x: 1, y: 1, z: 7 });
  assert.ok(ph.slice(1).every((p) => p.mode === "Data"));
  assert.equal(f.calls.runScheduled.length, 0, "not run while loading");

  // a second camera (re-request) does not rebuild
  m.attachCamera("OTHER_TEX");
  assert.equal(f.calls.build.length, 1);

  f.finishLoading();
  assert.equal(m.getStatus(), "ready");
  assert.equal(f.input.texture, "CAMERA_TEX", "SnapMLBookDetector assigned the camera texture");
  assert.deepEqual(f.calls.runScheduled, [[true, "Update", "OnRender"]]);
  assert.equal(m.detector(FRAME, null), null, "no result yet");

  f.ml.onRunningFinished();
  const r = m.detector(FRAME, null);
  assert.ok(r && r.quad.length === 4 && r.confidence > .5);
  assert.ok(Math.abs(r.quad[0].x - BOOK[0].x) < .02 && Math.abs(r.quad[2].y - BOOK[3].y) < .02, "TL / BL decoded");

  m.setActive(false);
  assert.equal(f.calls.stop, 1, "inference stopped with tracking");
  m.setActive(true);
  assert.equal(f.calls.runScheduled.length, 2, "and restarted");
});

test("loaded before tracking: armed, starts only when tracking begins", () => {
  const f = fakeLens();
  const m = new BookPoseModelTracking(f.host, "MODEL_ASSET", deps(f));
  m.attachCamera("CAMERA_TEX");
  f.finishLoading();
  assert.equal(f.calls.runScheduled.length, 0);
  m.setActive(true);
  assert.equal(f.calls.runScheduled.length, 1);
});

test("no model / no MachineLearning / createComponent throws / build throws: disabled, never throws, fallback used", () => {
  const cases = [
    ["no model", (f) => new BookPoseModelTracking(f.host, null, deps(f))],
    ["no ML", (f) => new BookPoseModelTracking(f.host, "M", { ...deps(f), machineLearning: null })],
    ["no host", (f) => new BookPoseModelTracking(null, "M", deps(f))],
    ["create throws", (f) => new BookPoseModelTracking(fakeLens({ createThrows: true }).host, "M", deps(f))],
  ];
  for (const [name, make] of cases) {
    const f = fakeLens();
    const m = make(f);
    m.attachCamera("CAMERA_TEX");
    m.setActive(true);
    assert.equal(m.getStatus(), "failed", name);
    assert.equal(m.detector(FRAME, null), null, name);
    assert.equal(f.calls.runScheduled.length, 0, name);
  }

  const f = fakeLens({ buildThrows: true });
  const logs = [];
  const m = new BookPoseModelTracking(f.host, "MODEL_ASSET", deps(f, logs));
  assert.doesNotThrow(() => m.attachCamera("CAMERA_TEX"));
  assert.equal(m.getStatus(), "failed");
  assert.match(m.getFailReason(), /build failed: .*unsupported layer/);
  assert.equal(f.calls.destroy, 1, "the half-built MLComponent is removed");
  assert.ok(logs.some((s) => s.includes("classic tracker in use")));
  f.finishLoading(); // a late callback is ignored
  m.setActive(true);
  assert.equal(m.getStatus(), "failed");
  assert.equal(f.calls.runScheduled.length, 0);

  edges.n = 0;
  const det = withFallbackDetector(() => m.detector, edges);
  assert.deepEqual(det(FRAME, null).quad, EDGE_QUAD);
  assert.equal(edges.n, 1, "classic detector took over");
});

test("repeated run failures disable the model and hand over to the classic detector", () => {
  const f = fakeLens();
  const m = new BookPoseModelTracking(f.host, "MODEL_ASSET", deps(f));
  m.attachCamera("CAMERA_TEX");
  f.finishLoading();
  m.setActive(true);
  for (let i = 0; i < 31; i++) f.ml.onRunningFailed("GPU lost");
  assert.equal(m.detector(FRAME, null), null);
  assert.equal(m.getStatus(), "failed");
});

test("withFallbackDetector: primary result wins; none / null / throwing primary use the fallback", () => {
  edges.n = 0;
  const MLQ = [{ x: .2, y: .2 }, { x: .8, y: .2 }, { x: .2, y: .8 }, { x: .8, y: .8 }];
  assert.deepEqual(withFallbackDetector(() => () => ({ quad: MLQ, confidence: .9 }), edges)(FRAME, null).quad, MLQ);
  assert.equal(edges.n, 0);
  assert.deepEqual(withFallbackDetector(() => null, edges)(FRAME, null).quad, EDGE_QUAD);
  assert.deepEqual(withFallbackDetector(() => () => null, edges)(FRAME, null).quad, EDGE_QUAD);
  assert.deepEqual(withFallbackDetector(() => () => { throw new Error("x"); }, edges)(FRAME, null).quad, EDGE_QUAD);
  assert.equal(edges.n, 3);
});
