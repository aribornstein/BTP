// SnapML book keypoint decoders (Track A BookPoseNet heatmaps, Track B yolo11n-pose) and the
// MLComponent wrapper. Run from the repo root: node --test Tests/SnapMLBookDetector.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);
const det = await import("../Assets/BookPages/Scripts/SnapMLBookDetector.ts");
const {
  decodeBookPoseOutput, decodeYoloPoseOutput, SnapMLBookDetector, refinePeak, quadFromKeypoints,
  QUAD_FROM_KEYPOINT, YOLO_POSE_ANCHORS_256,
} = det;
const { validQuad, mapQuad } = await import("../Assets/BookPages/Scripts/LocalBookEdges.ts");

const S = 32, K = 6;
const logit = (p) => Math.log(p / (1 - p));

/** synth.py order: TL, TR, BR, BL, SPINE_TOP, SPINE_BOTTOM (image uv). A tilted open book. */
const BOOK = [
  { x: 0.21, y: 0.23 }, { x: 0.83, y: 0.27 }, { x: 0.78, y: 0.79 }, { x: 0.18, y: 0.74 },
  { x: 0.52, y: 0.25 }, { x: 0.48, y: 0.765 },
];

/** Gaussian heatmaps exactly like train_bookpose.make_targets (cell i centre = (i + .5) / S). */
function heatmaps(points, { sigma = 1.0, amp = 0.95, layout = "NCHW", amps = null } = {}) {
  const out = new Float32Array(K * S * S);
  points.forEach((p, k) => {
    const cx = p.x * S - 0.5, cy = p.y * S - 0.5, a = amps ? amps[k] : amp;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const v = a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma * sigma));
        out[layout === "NHWC" ? (y * S + x) * K + k : k * S * S + y * S + x] = v;
      }
    }
  });
  return out;
}
const presence = (book = 0.97, vis = [0.96, 0.96, 0.96, 0.96, 0.9, 0.9]) =>
  Float32Array.from([logit(book), ...vis.map(logit)]);
const near = (a, b, tol) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

test("corner remap: synth [TL,TR,BR,BL] -> LocalBookEdges Quad [TL,TR,BL,BR], BR/BL never swapped", () => {
  assert.deepEqual([...QUAD_FROM_KEYPOINT], [0, 1, 3, 2]);
  const q = quadFromKeypoints(BOOK);
  assert.deepEqual(q[0], BOOK[0]); // TL
  assert.deepEqual(q[1], BOOK[1]); // TR
  assert.deepEqual(q[2], BOOK[3]); // BL
  assert.deepEqual(q[3], BOOK[2]); // BR
  assert.ok(validQuad(q, 0.0005), "remapped quad is convex in LocalBookEdges order");
  // Feeding synth order straight through is a bow-tie that LocalBookEdges rejects.
  assert.equal(validQuad([BOOK[0], BOOK[1], BOOK[2], BOOK[3]], 0.0005), false);
  // mapQuad(u=1, v=1) is the bottom-right corner of the page spread.
  assert.ok(near(mapQuad(q, 1, 1), BOOK[2], 1e-9));
  assert.ok(near(mapQuad(q, 0, 1), BOOK[3], 1e-9));
});

test("decodeBookPoseOutput: sub-pixel accuracy from 32x32 heatmaps (quadratic default)", () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let worst = 0;
  for (let trial = 0; trial < 40; trial++) {
    const jitter = BOOK.map((p) => ({ x: p.x + (rnd() - 0.5) * 0.06, y: p.y + (rnd() - 0.5) * 0.06 }));
    const d = decodeBookPoseOutput(heatmaps(jitter), presence());
    assert.ok(d, "detected");
    d.keypoints.forEach((p, k) => { worst = Math.max(worst, Math.hypot(p.x - jitter[k].x, p.y - jitter[k].y)); });
  }
  // < 0.02 heatmap cells = < 0.16 px at 256 (integer argmax alone is up to 0.5 cell = 4 px)
  assert.ok(worst * S < 0.02, `worst error ${(worst * S).toFixed(4)} cells`);
});

test("refinePeak soft-argmax mode is sub-pixel and moves toward the true peak", () => {
  const hm = heatmaps(BOOK.map(() => ({ x: (10 + 0.5 + 0.3) / S, y: (20 + 0.5 - 0.2) / S })));
  const at = (x, y) => (x < 0 || y < 0 || x >= S || y >= S ? NaN : hm[y * S + x]);
  const q = refinePeak(at, 10, 20, "quadratic");
  assert.ok(Math.abs(q.x - 10.3) < 1e-3 && Math.abs(q.y - 19.8) < 1e-3, JSON.stringify(q));
  // Plain 3x3 soft-argmax is biased toward the integer cell but always beats integer argmax.
  const s = refinePeak(at, 10, 20, "softargmax", 0.1);
  assert.ok(s.x > 10.05 && s.x < 10.3 && s.y < 19.95 && s.y > 19.8, JSON.stringify(s));
  const d = decodeBookPoseOutput(heatmaps(BOOK), presence(), { subpixel: "softargmax" });
  d.keypoints.forEach((p, k) => assert.ok(Math.hypot(p.x - BOOK[k].x, p.y - BOOK[k].y) * S < 0.35));
});

test("decodeBookPoseOutput: quad order, spine u, confidence; NHWC == NCHW", () => {
  const a = decodeBookPoseOutput(heatmaps(BOOK), presence());
  const b = decodeBookPoseOutput(heatmaps(BOOK, { layout: "NHWC" }), presence(), { layout: "NHWC" });
  for (const d of [a, b]) {
    assert.ok(d);
    assert.ok(near(d.quad[0], BOOK[0], 1e-3) && near(d.quad[1], BOOK[1], 1e-3));
    assert.ok(near(d.quad[2], BOOK[3], 1e-3), "slot 2 is BL");
    assert.ok(near(d.quad[3], BOOK[2], 1e-3), "slot 3 is BR");
    assert.ok(validQuad(d.quad, 0.0005));
    assert.ok(d.spine && Math.abs(mapQuad(d.quad, d.spine.top, 0).x - BOOK[4].x) < 0.01);
    assert.ok(Math.abs(mapQuad(d.quad, d.spine.bottom, 1).x - BOOK[5].x) < 0.01);
    assert.ok(d.confidence > 0.8 && d.confidence <= 1, `confidence ${d.confidence}`);
    assert.equal(d.keypointScores.length, 6);
  }
  // NHWC data read as NCHW must not silently produce the same answer
  const wrong = decodeBookPoseOutput(heatmaps(BOOK, { layout: "NHWC" }), presence());
  assert.ok(!wrong || !near(wrong.quad[3], BOOK[2], 0.02));
});

test("upside-down book (TL at image bottom-right) still maps to a valid quad", () => {
  const flip = BOOK.map((p) => ({ x: 1 - p.x, y: 1 - p.y }));
  const d = decodeBookPoseOutput(heatmaps(flip), presence());
  assert.ok(d && validQuad(d.quad, 0.0005));
  assert.ok(near(d.quad[0], flip[0], 1e-3) && near(d.quad[3], flip[2], 1e-3));
});

test("low presence / low corner visibility / weak peaks are rejected; weak spine only drops the spine", () => {
  assert.equal(decodeBookPoseOutput(heatmaps(BOOK), presence(0.2)), null);
  assert.equal(decodeBookPoseOutput(heatmaps(BOOK), presence(0.97, [0.96, 0.05, 0.96, 0.96, 0.9, 0.9])), null);
  assert.equal(decodeBookPoseOutput(heatmaps(BOOK, { amps: [0.9, 0.9, 0.05, 0.9, 0.9, 0.9] }), presence()), null);
  const d = decodeBookPoseOutput(heatmaps(BOOK), presence(0.97, [0.96, 0.96, 0.96, 0.96, 0.05, 0.9]));
  assert.ok(d && d.spine === null);
  // hand-occluded corner (lower but present peak) is still accepted
  assert.ok(decodeBookPoseOutput(heatmaps(BOOK, { amps: [0.95, 0.95, 0.45, 0.95, 0.9, 0.9] }), presence()));
  assert.equal(decodeBookPoseOutput(null, presence()), null);
  assert.equal(decodeBookPoseOutput(new Float32Array(10), presence()), null);
  assert.equal(decodeBookPoseOutput(heatmaps(BOOK), new Float32Array(3)), null);
});

test("concave and collapsed quads are rejected via validQuad", () => {
  const concave = BOOK.slice();
  concave[2] = { x: 0.4, y: 0.42 }; // BR pulled inside the TL-TR-BL triangle
  assert.equal(decodeBookPoseOutput(heatmaps(concave), presence()), null);
  const crossed = BOOK.slice();
  [crossed[2], crossed[3]] = [crossed[3], crossed[2]]; // model swapped BR/BL -> bow-tie
  assert.equal(decodeBookPoseOutput(heatmaps(crossed), presence()), null);
  const collapsed = BOOK.map(() => ({ x: 0.5, y: 0.5 }));
  assert.equal(decodeBookPoseOutput(heatmaps(collapsed), presence()), null);
});

// ---------------------------------------------------------------- Track B (yolo11n-pose)

function yoloOutput(points, { best = 777, score = 0.9, layout = "channelsFirst", size = 256, vis = 0.95 } = {}) {
  const C = 23, N = YOLO_POSE_ANCHORS_256;
  const out = new Float32Array(C * N);
  const set = (c, a, v) => { out[layout === "channelsLast" ? a * C + c : c * N + a] = v; };
  for (let a = 0; a < N; a++) {
    set(4, a, 0.01);
    for (let k = 0; k < K; k++) { set(5 + 3 * k, a, 128); set(6 + 3 * k, a, 128); set(7 + 3 * k, a, 0.5); }
  }
  set(0, best, 128); set(1, best, 128); set(2, best, 150); set(3, best, 140); set(4, best, score);
  points.forEach((p, k) => { set(5 + 3 * k, best, p.x * size); set(6 + 3 * k, best, p.y * size); set(7 + 3 * k, best, vis); });
  return out;
}

test("decodeYoloPoseOutput: [1,23,1344] best anchor, px -> uv, BR/BL remap, both layouts", () => {
  for (const layout of ["channelsFirst", "channelsLast"]) {
    const d = decodeYoloPoseOutput(yoloOutput(BOOK, { layout }), 1344, 0.25, { layout });
    assert.ok(d, layout);
    assert.ok(near(d.quad[0], BOOK[0], 1e-5) && near(d.quad[1], BOOK[1], 1e-5));
    assert.ok(near(d.quad[2], BOOK[3], 1e-5), "slot 2 is BL");
    assert.ok(near(d.quad[3], BOOK[2], 1e-5), "slot 3 is BR");
    assert.ok(validQuad(d.quad, 0.0005));
    assert.ok(Math.abs(d.presence - 0.9) < 1e-6 && d.spine);
  }
  assert.equal(decodeYoloPoseOutput(yoloOutput(BOOK, { score: 0.1 })), null);
  // raw logits (export without sigmoid) are squashed
  const logits = decodeYoloPoseOutput(yoloOutput(BOOK, { score: 3, vis: 4 }));
  assert.ok(logits && Math.abs(logits.presence - 1 / (1 + Math.exp(-3))) < 1e-6);
  assert.equal(decodeYoloPoseOutput(new Float32Array(100)), null);
  const crossed = BOOK.slice();
  [crossed[2], crossed[3]] = [crossed[3], crossed[2]];
  assert.equal(decodeYoloPoseOutput(yoloOutput(crossed)), null);
});

// ---------------------------------------------------------------- MLComponent wrapper

function mockML({ state = "Loading", layout = "NCHW" } = {}) {
  const ML = {
    ModelState: { Loading: "Loading", Idle: "Idle", Running: "Running", NotReady: "NotReady" },
    FrameTiming: { Update: "Update", OnRender: "OnRender" },
    DataLayout: { NHWC: "NHWC", NCHW: "NCHW" },
  };
  const input = { texture: null };
  const outs = {
    heatmaps: { data: heatmaps(BOOK, { layout }), dataLayout: layout },
    presence: { data: presence(), dataLayout: layout },
  };
  const calls = { runScheduled: [], stop: 0 };
  const ml = {
    state,
    onLoadingFinished: null, onRunningFinished: null, onRunningFailed: null,
    runScheduled: (r, s, e) => calls.runScheduled.push([r, s, e]),
    stop: () => calls.stop++,
    getInput: (n) => (n === "input" ? input : null),
    getOutput: (n) => outs[n] || null,
  };
  return { ML, ml, input, outs, calls };
}

test("SnapMLBookDetector: loading -> scheduled run -> decoded quad -> stale -> stop", () => {
  const m = mockML();
  let t = 10;
  const logs = [];
  const d = new SnapMLBookDetector(m.ml, {
    inputTexture: "CAMERA_TEX", machineLearning: m.ML, now: () => t, maxAgeSec: 0.5, log: (s) => logs.push(s),
  });
  assert.equal(d.getLatest(), null);
  assert.equal(d.start(), true);
  assert.equal(m.calls.runScheduled.length, 0, "waits for loading");
  assert.equal(typeof m.ml.onLoadingFinished, "function");
  m.ml.onLoadingFinished();
  assert.deepEqual(m.calls.runScheduled, [[true, "Update", "OnRender"]]);
  assert.equal(m.input.texture, "CAMERA_TEX");

  m.ml.onRunningFinished();
  const latest = d.getLatest();
  assert.ok(latest && latest.run === 1 && latest.timeSec === 10);
  assert.ok(near(latest.quad[2], BOOK[3], 1e-3) && near(latest.quad[3], BOOK[2], 1e-3), "auto layout NCHW + remap");

  const detector = d.asQuadDetector();
  const r = detector({ gray: new Float32Array(4), width: 2, height: 2, timestampSec: 10, source: "texture" }, null);
  assert.ok(r && validQuad(r.quad, 0.0005) && r.confidence > 0.8);
  r.quad[0].x = 99; // caller mutation must not corrupt the cached detection
  assert.ok(d.getLatest().quad[0].x < 1);

  t = 10.6;
  assert.equal(d.getLatest(), null, "stale after maxAgeSec");
  assert.equal(detector({}, null), null);

  t = 11;
  m.outs.presence.data = presence(0.1);
  m.ml.onRunningFinished();
  assert.equal(d.getLatest(), null, "no book -> null");
  assert.equal(d.getRunCount(), 2);

  m.ml.onRunningFailed("boom");
  assert.equal(d.getFailureCount(), 1);
  d.stop();
  assert.equal(m.calls.stop, 1);
  assert.equal(d.isRunning(), false);
  assert.ok(logs.some((s) => s.includes("boom")));
});

test("SnapMLBookDetector: idle model starts immediately; NHWC placeholders decode; yolo mode", () => {
  const m = mockML({ state: "Idle", layout: "NHWC" });
  const d = new SnapMLBookDetector(m.ml, { machineLearning: m.ML, now: () => 0, recurring: false });
  assert.equal(d.start(), true);
  assert.deepEqual(m.calls.runScheduled, [[false, "Update", "OnRender"]]);
  assert.equal(m.input.texture, null, "no texture configured -> input untouched");
  m.ml.onRunningFinished();
  assert.ok(d.getLatest() && near(d.getLatest().quad[3], BOOK[2], 1e-3));

  const y = mockML({ state: "Idle" });
  y.outs.output0 = { data: yoloOutput(BOOK), dataLayout: "NCHW" };
  const dy = new SnapMLBookDetector(y.ml, { mode: "yolo", machineLearning: y.ML, now: () => 0 });
  dy.start();
  y.ml.onRunningFinished();
  assert.ok(dy.getLatest() && near(dy.getLatest().quad[2], BOOK[3], 1e-5));
});

test("strict 4D presence [1, 7, 1, 1] placeholder (any layout) decodes like flat [1, 7]", () => {
  const flat = mockML({ state: "Idle" });
  const d0 = new SnapMLBookDetector(flat.ml, { machineLearning: flat.ML, now: () => 0 });
  d0.start();
  flat.ml.onRunningFinished();
  for (const layout of ["NCHW", "NHWC"]) {
    const m = mockML({ state: "Idle" });
    m.outs.presence = { data: Float32Array.from(presence()), dataLayout: layout, shape: { x: 1, y: 1, z: 7 } };
    const d = new SnapMLBookDetector(m.ml, { machineLearning: m.ML, now: () => 0 });
    d.start();
    m.ml.onRunningFinished();
    const a = d0.getLatest(), b = d.getLatest();
    assert.ok(a && b, layout);
    assert.deepEqual(b.quad, a.quad, layout);
    assert.ok(Math.abs(b.presence - a.presence) < 1e-6 && Math.abs(b.confidence - a.confidence) < 1e-6, layout);
  }
});

test("SnapMLBookDetector: unassigned / broken MLComponent never throws", () => {
  const logs = [];
  const none = new SnapMLBookDetector(null, { log: (s) => logs.push(s), machineLearning: null });
  assert.equal(none.start(), false);
  assert.equal(none.getLatest(), null);
  assert.equal(none.asQuadDetector()({}, null), null);
  none.handleRunFinished();
  none.stop();
  assert.ok(logs[0].includes("no MLComponent"));

  const broken = {
    runScheduled: () => { throw new Error("not built"); },
    getOutput: () => { throw new Error("no output"); },
  };
  const b = new SnapMLBookDetector(broken, { log: () => {}, machineLearning: null, now: () => 0 });
  assert.equal(b.start(), true);
  assert.doesNotThrow(() => broken.onRunningFinished());
  assert.equal(b.getLatest(), null);
  assert.equal(b.getFailureCount(), 2);
  // no Lens globals at all (Node): falls back to NHWC + undefined timings without throwing
  const m = mockML({ state: "Idle", layout: "NHWC" });
  const g = new SnapMLBookDetector(m.ml, { now: () => 0 });
  assert.equal(g.start(), true);
  assert.deepEqual(m.calls.runScheduled, [[true, undefined, undefined]]);
  m.ml.onRunningFinished();
  assert.ok(g.getLatest());
});

test("asQuadDetector plugs into BookTrackerCore as its QuadDetectorFn", async () => {
  const { BookTrackerCore } = await import("../Assets/BookPages/Scripts/BookTrackerCore.ts");
  const m = mockML({ state: "Idle" });
  let t = 0;
  const d = new SnapMLBookDetector(m.ml, { machineLearning: m.ML, now: () => t });
  d.start();
  const tracker = new BookTrackerCore({ detector: d.asQuadDetector(), spineRefine: false });
  const W = 64, H = 48;
  let res;
  for (let i = 0; i < 12; i++) {
    t = i / 30;
    m.ml.onRunningFinished();
    res = tracker.step({ gray: new Float32Array(W * H).fill(0.5), width: W, height: H, timestampSec: t, source: "texture" });
  }
  assert.ok(res.quad, `tracker state ${res.state}`);
  assert.ok(validQuad(res.quad, 0.0005));
  assert.ok(near(res.quad[3], BOOK[2], 0.03), "tracker keeps BR in slot 3");
});
