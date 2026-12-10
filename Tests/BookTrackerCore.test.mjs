// Continuous book tracker (anchor-and-correct) on synthetic open-book camera frames.
// Run from the repo root: node --test Tests/BookTrackerCore.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);
const core = await import("../Assets/BookPages/Scripts/BookTrackerCore.ts");
const {
  BookTrackerCore, computeQuadDelta, roiForQuad, extractRoi, createLocalEdgesDetector,
  DefaultQuadSmoother, maxCornerDistance, quadDiagonal,
} = core;
const { DEFAULT_TRACKER_CONFIG } = await import("../Assets/BookPages/Scripts/BookTrackerTypes.ts");

const W = 320, H = 240, FPS = 30;

/** Seeded uniform random in [0,1). */
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
/** Integer hash -> [0,1), stable per glyph so the "print" moves with the book. */
function hash2(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * An open book on a darker table, rendered at W x H with 2x2 supersampling. Book pose in uv:
 * centre (cx, cy), size (w, h) and in-plane rotation `deg`. Pages carry a gutter shadow down
 * the middle and rows of hashed "print". Optional: a flat hand/forearm occluder (ellipse +
 * arm to the frame edge), a print-free `blank` sheet instead of the book, Gaussian noise.
 */
function renderFrame({ cx = .5, cy = .5, w = .56, h = .5, deg = 0, page = 205, table = 85, gutter = 55,
                       blank = false, hand = null, noise = 2.5, seed = 1, gain = 1 } = {}) {
  const gray = new Float32Array(W * H);
  const t = deg * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
  const pcx = cx * (W - 1), pcy = cy * (H - 1), hw = w * (W - 1) / 2, hh = h * (H - 1) / 2;
  const lum = (x, y) => {
    if (hand) {
      const hx = (x / (W - 1) - hand.cx) / hand.rx, hy = (y / (H - 1) - hand.cy) / hand.ry;
      const inPalm = hx * hx + hy * hy <= 1;
      const inArm = x / (W - 1) >= hand.cx && Math.abs(y / (H - 1) - hand.cy) <= hand.ry * .7;
      if (inPalm || inArm) return hand.luma ?? 150;
    }
    const dx = x - pcx, dy = y - pcy;
    const u = dx * cos + dy * sin, v = -dx * sin + dy * cos;
    if (Math.abs(u) > hw || Math.abs(v) > hh) return table;
    const a = (u / hw + 1) / 2, b = (v / hh + 1) / 2;
    let l = page - gutter * Math.exp(-((a - .5) * (a - .5)) / (2 * .012 * .012));
    if (!blank && ((a > .07 && a < .45) || (a > .55 && a < .93)) && b > .1 && b < .9) {
      const line = (b - .1) / .04, row = Math.floor(line);
      if (line - row < .55 && hash2(row, Math.floor(a * 120)) < .62) l -= 115;
    }
    return l;
  };
  const rand = rng(seed);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = (lum(x - .25, y - .25) + lum(x + .25, y - .25) + lum(x - .25, y + .25) + lum(x + .25, y + .25)) / 4;
      let n = 0;
      if (noise > 0) { // Box-Muller
        const r1 = Math.max(1e-9, rand()), r2 = rand();
        n = noise * Math.sqrt(-2 * Math.log(r1)) * Math.cos(2 * Math.PI * r2);
      }
      gray[y * W + x] = v * gain + n;
    }
  }
  const corner = (su, sv) => {
    const u = su * hw, v = sv * hh;
    return { x: (pcx + u * cos - v * sin) / (W - 1), y: (pcy + u * sin + v * cos) / (H - 1) };
  };
  return { gray, expected: [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)] };
}

/** A camera-frame stream: frame(scene) stamps 30 fps timestamps. */
function stream(start = 0) {
  let i = 0;
  return (scene) => ({ gray: scene.gray, width: W, height: H, timestampSec: start + (i++) / FPS, source: "texture" });
}

/** A tracker locked (via auto-lock) onto the default book, plus its frame stamper. */
function lockedTracker(options = {}, pose = {}) {
  const tracker = new BookTrackerCore(options);
  const next = stream();
  let r;
  for (let k = 0; k < 12 && tracker.getState() !== "LOCKED"; k++) r = tracker.step(next(renderFrame({ ...pose, seed: 100 + k })));
  assert.equal(tracker.getState(), "LOCKED", "auto-locked");
  return { tracker, next, lockResult: r };
}

const err = (q, expected) => maxCornerDistance(q, expected);

// ---------------------------------------------------------------- geometry helpers

test("computeQuadDelta recovers translation, scale and rotation; flags non-rigid change", () => {
  const prev = [{ x: .3, y: .3 }, { x: .7, y: .3 }, { x: .3, y: .6 }, { x: .7, y: .6 }];
  const th = 3 * Math.PI / 180, s = 1.05, cx = .5, cy = .45, tx = .02, ty = -.01;
  const next = prev.map((p) => {
    const x = p.x - cx, y = p.y - cy;
    return { x: cx + tx + s * (x * Math.cos(th) - y * Math.sin(th)), y: cy + ty + s * (x * Math.sin(th) + y * Math.cos(th)) };
  });
  const d = computeQuadDelta(prev, next);
  assert.ok(Math.abs(d.dx - tx) < 1e-9 && Math.abs(d.dy - ty) < 1e-9, `t ${d.dx} ${d.dy}`);
  assert.ok(Math.abs(d.scale - s) < 1e-9, `scale ${d.scale}`);
  assert.ok(Math.abs(d.dTheta - th) < 1e-9, `rot ${d.dTheta}`);
  assert.ok(d.rigidResidual < 1e-9);
  assert.ok(d.maxCornerShift > .02);
  const bent = next.map((p, i) => (i === 3 ? { x: p.x + .05, y: p.y + .04 } : p));
  assert.ok(computeQuadDelta(prev, bent).rigidResidual > .1, "one corner dragged = non-rigid");
  const same = computeQuadDelta(prev, prev);
  assert.deepEqual([same.dx, same.dy, same.scale, same.dTheta, same.maxCornerShift], [0, 0, 1, 0, 0]);
});

test("ROI is the grown, clamped bounding box and extractRoi maps back to frame uv", () => {
  const q = [{ x: .2, y: .3 }, { x: .7, y: .25 }, { x: .25, y: .8 }, { x: .75, y: .7 }];
  const roi = roiForQuad(q, 1.25);
  // bbox x .2-.75, y .25-.8 -> centre (.475, .525), half extents .275 * 1.25
  assert.ok(Math.abs(roi[0].x - (.475 - .34375)) < 1e-9 && Math.abs(roi[3].y - (.525 + .34375)) < 1e-9);
  const edge = roiForQuad([{ x: .01, y: .01 }, { x: .9, y: .01 }, { x: .01, y: .99 }, { x: .9, y: .99 }], 1.5);
  assert.ok(edge.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1), "clamped to frame");
  // A frame whose luma is its own x pixel coordinate: extracted values reveal the mapping.
  const gray = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) gray[y * W + x] = x;
  const out = new Float32Array(144 * 144);
  const size = extractRoi({ gray, width: W, height: H, timestampSec: 0, source: "texture" }, roi, out);
  assert.ok(size && size.width <= 144 && size.height <= 144);
  assert.ok(Math.abs(out[0] - roi[0].x * (W - 1)) < 1e-3, "first column = roi left edge");
  assert.ok(Math.abs(out[size.width - 1] - roi[1].x * (W - 1)) < 1e-3, "last column = roi right edge");
});

test("default detector: full frame and ROI paths agree with the rendered book", () => {
  const s = renderFrame();
  const det = createLocalEdgesDetector();
  const f = { gray: s.gray, width: W, height: H, timestampSec: 0, source: "texture" };
  const full = det(f, null), roi = det(f, roiForQuad(s.expected, 1.25));
  assert.ok(full && roi, "both paths find the book");
  assert.ok(err(full.quad, s.expected) < .02 && err(roi.quad, s.expected) < .02);
  assert.ok(full.confidence > .9 && roi.confidence > .9);
  const flat = { gray: new Float32Array(W * H).fill(120), width: W, height: H, timestampSec: 0, source: "texture" };
  assert.equal(det(flat, null), null);
});

// ---------------------------------------------------------------- tracking

test("auto-lock, then smooth ROI tracking across translation and slight rotation", () => {
  const { tracker, next, lockResult } = lockedTracker();
  assert.equal(lockResult.shouldApplyCorrection, false, "locking itself is not a correction");
  assert.ok(lockResult.quad && tracker.getReferenceSignature());
  let roiFrames = 0, s, r;
  const steps = 30;
  for (let k = 1; k <= steps; k++) {
    s = renderFrame({ cx: .5 + .004 * k, cy: .5 + .0015 * k, deg: .1 * k, seed: 200 + k });
    r = tracker.step(next(s));
    assert.equal(r.state, "TRACKING", `frame ${k}: ${tracker.getLastRejectReason()}`);
    assert.equal(r.shouldApplyCorrection, true);
    assert.ok(err(r.telemetry.rawQuad, s.expected) < .03, `raw frame ${k} off by ${err(r.telemetry.rawQuad, s.expected)}`);
    assert.ok(r.telemetry.signatureDist <= DEFAULT_TRACKER_CONFIG.maxSignatureDistance);
    if (r.telemetry.usedRoi) roiFrames++;
  }
  assert.equal(roiFrames, steps, "every frame was found in the ROI (no full-frame fallback)");
  // Book stops; the smoothed anchor converges onto it.
  const raws = [];
  for (let k = 0; k < 20; k++) {
    r = tracker.step(next(renderFrame({ cx: .62, cy: .545, deg: 3, seed: 300 + k })));
    if (k >= 10) raws.push(r.telemetry.rawQuad);
  }
  const rawMean = [0, 1, 2, 3].map((i) => ({
    x: raws.reduce((a, q) => a + q[i].x, 0) / raws.length, y: raws.reduce((a, q) => a + q[i].y, 0) / raws.length,
  }));
  // The smoother has converged onto the (bin-hopping) measurements; those are within the detector's
  // accuracy (estimatePageEdges quantizes tilt to 7.5 degree steps, so 3 degrees costs ~.02).
  assert.ok(err(r.quad, rawMean) < .006, `smoother not settled: ${err(r.quad, rawMean)}`);
  assert.ok(err(r.quad, s.expected) < .03, `settled anchor off by ${err(r.quad, s.expected)}`);
  assert.ok(r.spine && r.spine.strength > .8, "gutter seen as the spine");
  const total = computeQuadDelta(lockResult.quad, r.quad, W / H);
  assert.ok(Math.abs(total.dx - .12) < .015 && Math.abs(total.dy - .045) < .015, `delta ${total.dx} ${total.dy}`);
  assert.ok(Math.abs(total.dTheta * 180 / Math.PI - 3) < 2.5, `rotation ${total.dTheta * 180 / Math.PI}`);
});

test("stationary book with sub-pixel jitter and sensor noise: smoothed anchor barely moves", () => {
  const { tracker, next } = lockedTracker();
  const rand = rng(42);
  let prev = null, maxStep = 0, maxRawStep = 0, prevRaw = null, maxDrift = 0;
  const truth = renderFrame().expected;
  for (let k = 0; k < 40; k++) {
    const s = renderFrame({ cx: .5 + (rand() - .5) * .003, cy: .5 + (rand() - .5) * .003, deg: (rand() - .5) * .3, seed: 400 + k, noise: 4 });
    const r = tracker.step(next(s));
    assert.equal(r.state, "TRACKING");
    if (prev) {
      const d = computeQuadDelta(prev, r.quad, W / H);
      maxStep = Math.max(maxStep, d.maxCornerShift);
      assert.ok(Math.abs(d.dTheta) < .005 && Math.abs(d.scale - 1) < .01, `frame ${k} delta ${JSON.stringify(d)}`);
    }
    if (prevRaw) maxRawStep = Math.max(maxRawStep, maxCornerDistance(prevRaw, r.telemetry.rawQuad));
    maxDrift = Math.max(maxDrift, err(r.quad, truth));
    prev = r.quad; prevRaw = r.telemetry.rawQuad;
  }
  // Raw detections hop by whole edge bins (~2 px here); the anchor moves < 1.6 px per frame.
  assert.ok(maxStep < .005, `smoothed step ${maxStep}`);
  assert.ok(maxStep < .35 * maxRawStep, `smoothed ${maxStep} vs raw ${maxRawStep}`);
  assert.ok(maxDrift < .02, `anchor drift ${maxDrift}`);
});

const HAND = { cx: .72, cy: .5, rx: .2, ry: .22 };

test("brief hand occlusion: anchor held without jumps, tracking resumes when the hand leaves", () => {
  const { tracker, next } = lockedTracker();
  let r;
  for (let k = 0; k < 5; k++) r = tracker.step(next(renderFrame({ seed: 500 + k })));
  const anchor = r.quad;
  const refBefore = Float32Array.from(tracker.getReferenceSignature());
  const holdFrames = Math.floor(DEFAULT_TRACKER_CONFIG.occlusionHoldSec * FPS) - 3;
  for (let k = 0; k < holdFrames; k++) {
    r = tracker.step(next(renderFrame({ hand: HAND, seed: 600 + k })));
    assert.equal(r.state, "TRACKING", `held frame ${k}`);
    assert.equal(r.shouldApplyCorrection, false);
    assert.ok(maxCornerDistance(r.quad, anchor) < 1e-12, "anchor did not move");
    assert.ok(r.telemetry.occludedFrames === k + 1);
    assert.notEqual(tracker.getLastRejectReason(), "none");
  }
  assert.ok(r.confidence < .5, "confidence fades while held");
  assert.deepEqual(Array.from(tracker.getReferenceSignature()), Array.from(refBefore), "hand never learned");
  r = tracker.step(next(renderFrame({ seed: 700 })));
  assert.equal(r.state, "TRACKING");
  assert.equal(r.shouldApplyCorrection, true);
  assert.equal(r.telemetry.occludedFrames, 0);
  assert.ok(maxCornerDistance(r.quad, anchor) < .01);
});

test("sustained hand: LOST holds the anchor, RECOVERING needs a streak, then TRACKING", () => {
  const { tracker, next } = lockedTracker();
  let r;
  for (let k = 0; k < 5; k++) r = tracker.step(next(renderFrame({ seed: 800 + k })));
  const anchor = r.quad;
  const states = [];
  for (let k = 0; k < 45; k++) {
    r = tracker.step(next(renderFrame({ hand: HAND, seed: 900 + k })));
    states.push(r.state);
    assert.ok(r.quad && maxCornerDistance(r.quad, anchor) < 1e-12, `frame ${k}: anchor held (${r.state})`);
    assert.equal(r.shouldApplyCorrection, false);
    assert.notEqual(r.state, "RECOVERING", "the hand never counts as the book");
  }
  const firstLost = states.indexOf("LOST");
  assert.ok(firstLost >= DEFAULT_TRACKER_CONFIG.occlusionHoldSec * FPS - 2 && firstLost <= DEFAULT_TRACKER_CONFIG.occlusionHoldSec * FPS + 2,
    `LOST after the hold window (frame ${firstLost})`);
  assert.ok(states.slice(firstLost).every((st) => st === "LOST"));
  assert.ok(r.telemetry.lostSec > .5);
  // Hand gone: a streak of consistent frames is needed before corrections resume.
  const streak = DEFAULT_TRACKER_CONFIG.relockStreakFrames;
  for (let k = 0; k < streak - 1; k++) {
    r = tracker.step(next(renderFrame({ seed: 1000 + k })));
    assert.equal(r.state, "RECOVERING", `recovering frame ${k}`);
    assert.equal(r.shouldApplyCorrection, false);
    assert.ok(maxCornerDistance(r.quad, anchor) < 1e-12);
  }
  r = tracker.step(next(renderFrame({ seed: 1100 })));
  assert.equal(r.state, "TRACKING");
  assert.equal(r.shouldApplyCorrection, true);
  assert.ok(err(r.quad, renderFrame().expected) < .02);
});

test("hand during RECOVERING resets the streak", () => {
  const { tracker, next } = lockedTracker({ config: { occlusionHoldSec: .1 } });
  let r;
  for (let k = 0; k < 6; k++) r = tracker.step(next(renderFrame({ hand: HAND, seed: 1200 + k })));
  assert.equal(r.state, "LOST");
  for (let k = 0; k < 3; k++) r = tracker.step(next(renderFrame({ seed: 1300 + k })));
  assert.equal(r.state, "RECOVERING");
  r = tracker.step(next(renderFrame({ hand: HAND, seed: 1400 })));
  assert.equal(r.state, "LOST");
  for (let k = 0; k < DEFAULT_TRACKER_CONFIG.relockStreakFrames - 1; k++) {
    r = tracker.step(next(renderFrame({ seed: 1500 + k })));
    assert.equal(r.state, "RECOVERING");
  }
  r = tracker.step(next(renderFrame({ seed: 1600 })));
  assert.equal(r.state, "TRACKING");
});

test("LOST longer than lostTimeoutSec gives up to IDLE", () => {
  const { tracker, next } = lockedTracker({ config: { occlusionHoldSec: .1, lostTimeoutSec: .5 }, autoLock: true });
  let r;
  const empty = { gray: new Float32Array(W * H).fill(85) };
  for (let k = 0; k < 30 && tracker.getState() !== "IDLE"; k++) r = tracker.step(next(empty));
  assert.equal(r.state, "IDLE");
  assert.equal(r.quad, null);
  assert.equal(tracker.getReferenceSignature(), null);
});

// ---------------------------------------------------------------- gates

test("blank wrong rectangle is rejected by the signature gate, never re-locked", () => {
  const { tracker, next } = lockedTracker();
  let r;
  for (let k = 0; k < 4; k++) r = tracker.step(next(renderFrame({ seed: 1700 + k })));
  const anchor = r.quad;
  r = tracker.step(next(renderFrame({ blank: true, cx: .52, seed: 1800 })));
  assert.equal(tracker.getLastRejectReason(), "signature");
  assert.ok(r.telemetry.signatureDist > DEFAULT_TRACKER_CONFIG.maxSignatureDistance);
  assert.equal(r.shouldApplyCorrection, false);
  for (let k = 0; k < 40; k++) {
    r = tracker.step(next(renderFrame({ blank: true, cx: .52, seed: 1900 + k })));
    assert.ok(r.state === "TRACKING" || r.state === "LOST", r.state);
    assert.ok(maxCornerDistance(r.quad, anchor) < 1e-12);
  }
  assert.equal(r.state, "LOST");
});

test("sudden teleport is rejected by the jump gate; a sustained move re-locks via RECOVERING", () => {
  const { tracker, next } = lockedTracker();
  let r;
  for (let k = 0; k < 4; k++) r = tracker.step(next(renderFrame({ seed: 2000 + k })));
  const anchor = r.quad;
  const moved = renderFrame({ cx: .66, seed: 2100 });
  r = tracker.step(next(moved));
  assert.equal(tracker.getLastRejectReason(), "jump");
  assert.equal(r.shouldApplyCorrection, false);
  assert.ok(maxCornerDistance(r.quad, anchor) < 1e-12, "did not teleport");
  const seen = new Set();
  for (let k = 0; k < 40 && !(seen.has("RECOVERING") && r.state === "TRACKING"); k++) {
    r = tracker.step(next(renderFrame({ cx: .66, seed: 2200 + k })));
    seen.add(r.state);
    if (r.state !== "TRACKING") assert.ok(maxCornerDistance(r.quad, anchor) < 1e-12);
  }
  assert.ok(seen.has("LOST") && seen.has("RECOVERING"));
  assert.equal(r.state, "TRACKING");
  assert.equal(r.shouldApplyCorrection, true);
  assert.ok(err(r.quad, moved.expected) < .02, "re-locked on the moved book");
});

test("slow lighting drift keeps tracking (reference signature adapts on clean frames only)", () => {
  const { tracker, next } = lockedTracker();
  const ref0 = Float32Array.from(tracker.getReferenceSignature());
  let r;
  for (let k = 0; k < 60; k++) {
    r = tracker.step(next(renderFrame({ gain: 1 - .45 * k / 59, seed: 2300 + k })));
    assert.equal(r.state, "TRACKING", `frame ${k} (${tracker.getLastRejectReason()}, sig ${r.telemetry.signatureDist})`);
  }
  let changed = 0;
  const ref1 = tracker.getReferenceSignature();
  for (let i = 0; i < ref0.length; i++) if (Math.abs(ref0[i] - ref1[i]) > 1e-6) changed++;
  assert.ok(changed > 0, "reference adapted");
});

// ---------------------------------------------------------------- seams

test("pluggable detector: receives the predicted ROI, its quads are gated like any other", () => {
  const page = renderFrame();
  const truth = page.expected;
  const calls = [];
  let script = () => ({ quad: truth, confidence: .9 });
  const detector = (frame, roi) => { calls.push(roi); return script(frame, roi); };
  const smoother = { reset() {}, filter: (q) => q }; // pass-through, so outputs are exact
  const tracker = new BookTrackerCore({ detector, smoother, spineRefine: false });
  const next = stream();
  let r;
  for (let k = 0; k < DEFAULT_TRACKER_CONFIG.relockStreakFrames; k++) r = tracker.step(next(page));
  assert.equal(r.state, "LOCKED");
  assert.ok(calls.every((roi) => roi === null), "IDLE searches the full frame");
  calls.length = 0;
  r = tracker.step(next(page));
  assert.equal(r.state, "TRACKING");
  assert.deepEqual(calls[0], roiForQuad(truth, DEFAULT_TRACKER_CONFIG.roiGrowth), "ROI around the prediction");
  assert.equal(calls.length, 1, "no full-frame fallback when the ROI hit");
  assert.ok(r.telemetry.usedRoi);

  // Low confidence -> miss (ROI then full frame were both asked).
  calls.length = 0;
  script = () => ({ quad: truth, confidence: .2 });
  r = tracker.step(next(page));
  assert.equal(tracker.getLastRejectReason(), "lowConfidence");
  assert.equal(calls.length, 2);
  assert.ok(calls[0] !== null && calls[1] === null);
  assert.equal(r.shouldApplyCorrection, false);

  // One page only (aspect halves): shape gate.
  const leftPage = [truth[0], { x: .5, y: truth[1].y }, truth[2], { x: .5, y: truth[3].y }];
  script = () => ({ quad: leftPage, confidence: .95 });
  r = tracker.step(next(page));
  assert.equal(tracker.getLastRejectReason(), "shape");

  // Self-crossing quad: invalid.
  script = () => ({ quad: [truth[0], truth[1], truth[3], truth[2]], confidence: .95 });
  r = tracker.step(next(page));
  assert.equal(tracker.getLastRejectReason(), "invalidQuad");

  // Small in-gate motion is accepted exactly (pass-through smoother).
  const nudged = truth.map((p) => ({ x: p.x + .01, y: p.y }));
  script = () => ({ quad: nudged, confidence: .95 });
  r = tracker.step(next(renderFrame({ cx: .51 })));
  assert.equal(r.state, "TRACKING");
  assert.equal(r.shouldApplyCorrection, true);
  assert.ok(maxCornerDistance(r.quad, nudged) < 1e-12);
  const d = computeQuadDelta(truth, r.quad);
  assert.ok(Math.abs(d.dx - .01) < 1e-9 && d.rigidResidual < 1e-9);
});

test("lockInitial locks directly; invalid quads stay IDLE; reset forgets everything", () => {
  const s = renderFrame();
  const tracker = new BookTrackerCore({ autoLock: false });
  const next = stream();
  assert.equal(tracker.step(next(s)).state, "IDLE", "no auto-lock when disabled");
  const bad = tracker.lockInitial(next(s), [s.expected[0], s.expected[1], s.expected[3], s.expected[2]]);
  assert.equal(bad.state, "IDLE");
  const r = tracker.lockInitial(next(s), s.expected);
  assert.equal(r.state, "LOCKED");
  assert.ok(maxCornerDistance(r.quad, s.expected) < 1e-12);
  assert.ok(r.confidence > .9);
  assert.equal(tracker.step(next(renderFrame({ seed: 9 }))).state, "TRACKING");
  tracker.reset();
  assert.equal(tracker.getState(), "IDLE");
  assert.equal(tracker.getQuad(), null);
  assert.equal(tracker.getTelemetry().frameSource, "idle");
});

test("DefaultQuadSmoother: first sample passes through, then follows smoothly", () => {
  const sm = new DefaultQuadSmoother(DEFAULT_TRACKER_CONFIG.oneEuro);
  const a = [{ x: .2, y: .2 }, { x: .8, y: .2 }, { x: .2, y: .8 }, { x: .8, y: .8 }];
  assert.deepEqual(sm.filter(a, 1 / 30), a);
  const b = a.map((p) => ({ x: p.x + .1, y: p.y }));
  const out = sm.filter(b, 1 / 30);
  assert.ok(out[0].x > .2 && out[0].x < .3, "moves part way");
  let q = out;
  for (let k = 0; k < 120; k++) q = sm.filter(b, 1 / 30);
  assert.ok(maxCornerDistance(q, b) < 1e-3, "converges");
  sm.reset(a);
  assert.ok(maxCornerDistance(sm.filter(a, 1 / 30), a) < 1e-12);
  assert.ok(quadDiagonal(a) > 0);
});

// ---------------------------------------------------------------- perf pass: same answers as HEAD; camera prior
const HEADCORE = await import("./reference/edgesnap-head/BookTrackerCore.ts");
const PASS = { filter: (q) => q.map((p) => ({ x: p.x, y: p.y })), reset() {} };

test("inlined extractRoi and frameSampler match HEAD exactly", () => {
  const s = renderFrame({ deg: 7, seed: 4 });
  const f = { gray: s.gray, width: W, height: H, timestampSec: 0, source: "texture" };
  for (const roi of [roiForQuad(s.expected, 1.25), roiForQuad(s.expected, .5), [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]]) {
    const a = new Float32Array(144 * 144), b = new Float32Array(144 * 144);
    assert.deepEqual(extractRoi(f, roi, a), HEADCORE.extractRoi(f, roi, b));
    assert.deepEqual(Array.from(a), Array.from(b));
  }
  const sa = core.frameSampler(f), sb = HEADCORE.frameSampler(f);
  for (const [u, v] of [[-.1, .2], [.31, .77], [.999, 1.2], [.5, .5]]) assert.equal(sa(u, v), sb(u, v));
});

test("a full tracking run matches HEAD step for step", () => {
  const run = (Core) => {
    const tracker = new Core({});
    const next = stream();
    const out = [];
    for (let k = 0; k < 70; k++) {
      const pose = k < 20 ? { seed: k } : k < 45 ? { cx: .5 + .002 * (k - 20), deg: .1 * (k - 20), seed: k } : { cx: .55, deg: 2.5, hand: k > 55 && k < 62 ? HAND_CORE : null, seed: k };
      const r = tracker.step(next(renderFrame(pose)));
      out.push([r.state, r.shouldApplyCorrection, r.quad, r.confidence, tracker.getLastRejectReason()]);
    }
    return out;
  };
  assert.deepEqual(run(BookTrackerCore), run(HEADCORE.BookTrackerCore));
});
const HAND_CORE = { cx: .72, cy: .5, rx: .2, ry: .22 };

test("step(frame, lastSeenHere): a still camera (zero shift) changes nothing; a head jerk is followed instead of rejected", () => {
  // Zero shift: bit-identical to the plain step.
  const a = lockedTracker({ smoother: PASS }), b = lockedTracker({ smoother: PASS });
  let last = b.lockResult.quad;
  for (let k = 0; k < 30; k++) {
    const f = renderFrame({ cx: .5 + .003 * k, seed: 300 + k });
    const ra = a.tracker.step(a.next(f)), rb = b.tracker.step(b.next(f), last);
    assert.deepEqual(rb, ra, `frame ${k}`);
    if (rb.shouldApplyCorrection) last = rb.quad;
  }
  // A 0.12 uv jump in the image between two frames (the head turned; the book did not move).
  const c = lockedTracker({ smoother: PASS }), d = lockedTracker({ smoother: PASS });
  let lastD = d.lockResult.quad;
  for (let k = 0; k < 5; k++) { c.tracker.step(c.next(renderFrame({ seed: 400 + k }))); const r = d.tracker.step(d.next(renderFrame({ seed: 400 + k })), lastD); if (r.shouldApplyCorrection) lastD = r.quad; }
  const jerk = renderFrame({ cx: .62, seed: 500 });
  const rc = c.tracker.step(c.next(jerk));
  assert.equal(rc.shouldApplyCorrection, false, "without the camera prior the jump gate rejects it");
  const seen = lastD.map((p) => ({ x: p.x + .12, y: p.y }));
  const rd = d.tracker.step(d.next(jerk), seen);
  assert.equal(rd.shouldApplyCorrection, true, `with it the book is tracked (${d.tracker.getLastRejectReason()})`);
  assert.ok(err(rd.quad, jerk.expected) < .02);
});
