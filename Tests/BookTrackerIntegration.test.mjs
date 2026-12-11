// Integrated continuous tracker: BookFrameSource -> BookTrackerCore + OneEuroQuadFilter -> BookPagesEdgeSnap anchor.
// Run from the repo root: node --test Tests/BookTrackerIntegration.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ports/lens-stub-loader.mjs", import.meta.url);

// ---- minimal Lens globals ----
class vec3 {
  constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
  add(o) { return new vec3(this.x + o.x, this.y + o.y, this.z + o.z); }
  sub(o) { return new vec3(this.x - o.x, this.y - o.y, this.z - o.z); }
  dot(o) { return this.x * o.x + this.y * o.y + this.z * o.z; }
  uniformScale(s) { return new vec3(this.x * s, this.y * s, this.z * s); }
  distance(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); }
  cross(o) { return new vec3(this.y * o.z - this.z * o.y, this.z * o.x - this.x * o.z, this.x * o.y - this.y * o.x); }
  get length() { return Math.hypot(this.x, this.y, this.z); }
  static up() { return new vec3(0, 1, 0); }
  static right() { return new vec3(1, 0, 0); }
  static zero() { return new vec3(0, 0, 0); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; return new vec3(this.x / l, this.y / l, this.z / l); }
}
class vec2 { constructor(x, y) { this.x = x; this.y = y; } }
globalThis.vec3 = vec3;
globalThis.vec2 = vec2;
globalThis.vec4 = class vec4 { constructor(x, y, z, w) { Object.assign(this, { x, y, z, w }); } };
globalThis.quat = class quat {};
globalThis.global = globalThis;
globalThis.print = () => {};

// BtpBook pulls in the scene-building modules; stub just those (the pose logic under test is real).
const btpStubs = {
  BtpPointer: "export class BtpPointer {}",
  BtpPrims: "export const BRASS={},IVORY={},LEFT_TINT={},RIGHT_TINT={},WARM={}; export class PageCurl{constructor(){this.sheet={};this.rim={};}setCurl(){}} export class PageLeaf{constructor(){this.sheet={};this.rim={};}setTurn(){}} export const dim=()=>({}),forgetGlow=()=>{},glowMaterial=()=>null,meshObject=()=>({}),overlay=()=>{},setGlow=()=>{},setGlowK=()=>{},unitBox=()=>({}),unitRing=()=>({}),unitSphere=()=>({});",
  BtpSpreads: "export const hasSpreadView=()=>false, spreadView=()=>null;",
};
register("data:text/javascript," + encodeURIComponent(`
const S = ${JSON.stringify(btpStubs)};
export async function resolve(spec, ctx, next) {
  const m = /\\.\\/(BtpPointer|BtpPrims|BtpSpreads)$/.exec(spec);
  if (m && ctx.parentURL && /BtpBook\\.ts$/.test(ctx.parentURL)) return { url: "data:text/javascript," + encodeURIComponent(S[m[1]]), shortCircuit: true };
  return next(spec, ctx);
}`));

const edgeSnapModule = await import("../Assets/BookPages/Scripts/BookPagesEdgeSnap.ts");
const { BookPagesEdgeSnap } = edgeSnapModule;
const { BookFrameSource } = await import("../Assets/BookPages/Scripts/BookFrameSource.ts");

const W = 320, H = 240, FPS = 30;
const CM_X = 100, CM_Y = 75; // the table plane z=0 spans this many cm across the camera view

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

const HAND = { cx: .72, cy: .5, rx: .2, ry: .22 };

const toWorld = (p) => new vec3((p.x - .5) * CM_X, (p.y - .5) * CM_Y, 0);
/** Ground-truth world quad (TL, TR, BR, BL) of a rendered pose. */
const worldQuad = (pose) => {
  const [tl, tr, bl, br] = renderFrame(pose).expected;
  return { corners: [tl, tr, br, bl].map(toWorld), normal: new vec3(0, 0, 1), hitCount: 4 };
};
const worldErr = (a, b) => Math.max(...a.corners.map((c, i) => c.distance(b.corners[i])));

const camera = {
  aspect: W / H,
  getTransform: () => ({
    getWorldTransform: () => ({ multiplyPoint: (p) => p }),
    getInvertedWorldTransform: () => ({ multiplyPoint: (p) => p }),
  }),
  worldSpaceToScreenSpace: (w) => new vec2(.5 + w.x / CM_X, .5 + w.y / CM_Y),
  screenSpaceToWorldSpace: (uv, depth) => new vec3((uv.x - .5) * CM_X, (uv.y - .5) * CM_Y, 200 - depth),
};

/** RGBA readback mock of a procedural texture: rows run upward, values 0..255. */
function makeReader(getScene) {
  const fn = (tex, reuse) => {
    const f = renderFrame(getScene());
    const pixels = reuse || new Uint8Array(W * H * 4);
    for (let r = 0; r < H; r++) {
      for (let x = 0; x < W; x++) {
        const v = Math.max(0, Math.min(255, Math.round(f.gray[(H - 1 - r) * W + x])));
        const o = (r * W + x) * 4;
        pixels[o] = pixels[o + 1] = pixels[o + 2] = v;
        pixels[o + 3] = 255;
      }
    }
    return { width: W, height: H, pixels };
  };
  return fn;
}

function rig({ continuousTracking = true, cameraModule = null, follow = 10, model = null } = {}) {
  let scene = {};
  const polls = { n: 0 };
  const inner = new BookFrameSource({
    maxFps: FPS, targetWidth: W, cameraTexture: {}, streamGraceSec: 1.0,
    getCameraModule: () => cameraModule, readTexture: makeReader(() => scene),
  });
  const source = {
    start: () => inner.start(), stop: () => inner.stop(), getMode: () => inner.getMode(),
    pollFrame: (t) => { polls.n++; return inner.pollFrame(t); },
  };
  const snap = new BookPagesEdgeSnap(camera, true, { continuousTracking, trackingHz: FPS, followSpeed: follow }, { frameSource: source });
  if (model) snap.setTrackerModel(model);
  const moves = [];
  snap.onAnchorUpdated = (q) => moves.push(q);
  const history = [];
  /** Run `n` frames; `sceneAt(k)` gives the render args of frame k. Returns max per-frame anchor step (cm). */
  const run = (n, sceneAt) => {
    let maxStep = 0;
    for (let k = 0; k < n; k++) {
      scene = sceneAt(k);
      const before = snap.getAnchorQuad();
      snap.update(1 / FPS);
      const after = snap.getAnchorQuad();
      if (before && after) maxStep = Math.max(maxStep, worldErr(before, after));
      history.push(after);
    }
    return maxStep;
  };
  return { snap, run, polls, moves, history, source, setScene: (s) => { scene = s; } };
}

const BASE = { seed: 1 };
const noisy = (pose, k) => ({ ...pose, seed: 10 + k });

test("initial lock seeds the tracker and leaves the world anchor exactly where it was placed", () => {
  const r = rig();
  const placed = worldQuad(BASE);
  assert.equal(r.snap.beginTracking(placed), true);
  assert.equal(r.snap.isTracking, true);
  assert.equal(r.snap.getTrackerTelemetry().tracker, null, "nothing read yet");
  const step = r.run(3, (k) => noisy(BASE, k));
  const t = r.snap.getTrackerTelemetry();
  assert.equal(t.tracking, true);
  assert.ok(["LOCKED", "TRACKING"].includes(t.tracker.state), t.tracker.state);
  assert.equal(t.frameSource, "texture");
  assert.ok(worldErr(r.snap.getAnchorQuad(), placed) < 1.0, "anchor stays near the placed book (<1 cm)");
  assert.ok(step < .3, `no jump on lock (${step} cm)`);
  assert.equal(placed.corners.length, 4);
});

test("book slide and rotation move the anchor smoothly with low jitter", () => {
  const r = rig();
  r.snap.beginTracking(worldQuad(BASE));
  r.run(6, (k) => noisy(BASE, k));
  const N = 60;
  const pose = (k) => ({ cx: .5 + .06 * Math.min(1, k / N), deg: 5 * Math.min(1, k / N) });
  const maxStep = r.run(N + 30, (k) => ({ ...pose(k), seed: 100 + k }));
  const truth = worldQuad(pose(N));
  const err = worldErr(r.snap.getAnchorQuad(), truth);
  assert.ok(err < 2.0, `anchor converged on the moved book (${err.toFixed(2)} cm)`);
  assert.ok(maxStep < 1.0, `no jump while following (${maxStep.toFixed(3)} cm/frame)`);
  assert.ok(r.snap.getTrackerTelemetry().corrections > 10, "corrections were applied");
  // Jitter once the book is still: tiny frame-to-frame anchor motion.
  const still = r.run(30, (k) => ({ ...pose(N), seed: 400 + k }));
  assert.ok(still < .6, `steady-state anchor step ${still.toFixed(3)} cm`);
  assert.ok(r.moves.length > 0);
});

test("hand occlusion freezes the anchor (zero jump) and recovery converges smoothly", () => {
  const r = rig();
  r.snap.beginTracking(worldQuad(BASE));
  r.run(40, (k) => noisy(BASE, k));
  // brief occlusion
  const settled = r.snap.getAnchorQuad();
  const brief = r.run(10, (k) => ({ ...BASE, hand: HAND, seed: 200 + k }));
  assert.ok(brief < .1, `no jump through a brief occlusion (${brief}); only the tail of the last glide`);
  assert.ok(worldErr(r.snap.getAnchorQuad(), settled) < .3);
  // sustained occlusion: through LOST
  r.run(12, (k) => ({ ...BASE, hand: HAND, seed: 280 + k })); // the last glide decays
  const lost = r.run(50, (k) => ({ ...BASE, hand: HAND, seed: 300 + k }));
  assert.equal(r.snap.getTrackerTelemetry().tracker.state, "LOST");
  assert.ok(lost < 1e-3, `held through LOST (${lost})`);
  assert.ok(worldErr(r.snap.getAnchorQuad(), settled) < .3, "anchor did not drift under the hand");
  // hand leaves; the book is now a little to the side
  const moved = { cx: .53, deg: 2 };
  const rec = r.run(60, (k) => ({ ...moved, seed: 500 + k }));
  assert.equal(r.snap.getTrackerTelemetry().tracker.state, "TRACKING");
  assert.ok(rec < 1.5, `smooth recovery (a glide, far below the ~3.5 cm offset) (${rec.toFixed(3)} cm/frame)`);
  assert.ok(worldErr(r.snap.getAnchorQuad(), worldQuad(moved)) < 2.0, "converged on the book after recovery");
});

test("streaming unavailable (throws, or silent) falls back to the texture path automatically", () => {
  // createStreamingSession throws
  const a = rig({ cameraModule: { createStreamingSession: () => { throw new Error("no stream"); } } });
  a.snap.beginTracking(worldQuad(BASE));
  a.run(10, (k) => noisy(BASE, k));
  assert.equal(a.snap.getTrackerTelemetry().frameSource, "texture");

  // a session that never delivers: texture after the grace period, and tracking still works
  let started = 0;
  const silent = { createStreamingSession: () => ({ onFrame: { add() {} }, start: () => started++, stop() {} }) };
  const b = rig({ cameraModule: silent });
  b.snap.beginTracking(worldQuad(BASE));
  assert.equal(b.source.getMode(), "streaming");
  b.run(FPS * 2, (k) => noisy(BASE, k));
  assert.equal(started, 1);

  const moved = { cx: .54 };
  b.run(FPS * 2, (k) => ({ ...moved, seed: 70 + k }));
  assert.equal(b.snap.getTrackerTelemetry().frameSource, "texture");
  assert.ok(worldErr(b.snap.getAnchorQuad(), worldQuad(moved)) < 2.0);
});

test("continuousTracking = false keeps the legacy one-shot behaviour", async () => {
  const r = rig({ continuousTracking: false });
  const placed = worldQuad(BASE);
  assert.equal(r.snap.beginTracking(placed), false);
  assert.equal(r.snap.isTracking, false);
  r.run(20, (k) => ({ cx: .6, seed: k }));
  assert.equal(r.polls.n, 0, "frame source never polled");
  assert.equal(r.snap.getAnchorQuad(), null);
  assert.equal(r.moves.length, 0);
  assert.equal(r.snap.getTrackerTelemetry().tracking, false);
  // one-shot refine with no usable camera hands the quad back untouched
  const legacy = new BookPagesEdgeSnap(null, true);
  assert.equal(await legacy.refine(placed), placed);
});

// ================================================================ SnapML primary detector seam

/** A TrackerModel stand-in: returns `quadAt()` (image uv, TL TR BL BR) or null, and records setActive. */
function fakeModel(quadAt) {
  const m = { active: [], calls: 0, attached: [] };
  m.attachCamera = (t) => m.attached.push(t);
  m.setActive = (a) => m.active.push(a);
  m.detector = () => { m.calls++; const q = quadAt(); return q ? { quad: q, confidence: .9 } : null; };
  return m;
}

test("model detector leads the tracker; inference runs only while tracking", () => {
  let pose = BASE;
  const model = fakeModel(() => renderFrame(pose).expected);
  const r = rig({ model });
  assert.deepEqual(model.active, [false], "idle until tracking");
  r.snap.beginTracking(worldQuad(BASE));
  assert.equal(model.active.at(-1), true);
  r.run(3, (k) => noisy(BASE, k));
  pose = { cx: .54 };
  r.run(FPS * 2, (k) => ({ ...pose, seed: 300 + k }));
  assert.ok(model.calls > 0, "model consulted");
  assert.ok(worldErr(r.snap.getAnchorQuad(), worldQuad(pose)) < 1.5, "followed the model's quad");
  r.snap.stopTracking();
  assert.equal(model.active.at(-1), false);
});

test("model with no result (or a disabled model) falls back to the classic edge tracker", () => {
  const model = fakeModel(() => null);
  const r = rig({ model });
  r.snap.beginTracking(worldQuad(BASE));
  r.run(FPS, (k) => noisy(BASE, k));
  const moved = { cx: .54 };
  r.run(FPS * 2, (k) => ({ ...moved, seed: 400 + k }));
  assert.ok(model.calls > 0);
  assert.ok(worldErr(r.snap.getAnchorQuad(), worldQuad(moved)) < 2.0, "edges still track the slide");

  // A model whose setActive throws is dropped, tracking carries on.
  const bad = fakeModel(() => null);
  bad.setActive = () => { throw new Error("boom"); };
  const b = rig({ model: bad });
  assert.equal(b.snap.beginTracking(worldQuad(BASE)), true);
  b.run(5, (k) => noisy(BASE, k));
  assert.equal(b.snap.isTracking, true);
});

// ================================================================ review fixes: regression coverage

const { OneEuroQuadFilter } = await import("../Assets/BookPages/Scripts/OneEuroFilter.ts");
const { DEFAULT_TRACKER_CONFIG, UV_ONE_EURO } = await import("../Assets/BookPages/Scripts/BookTrackerTypes.ts");
const { BtpBook, POSE_DEADBAND_CM } = await import("../Assets/BookPages/Scripts/Btp/BtpBook.ts");

/** A 30 x 20 cm spread lying level (y = 0); `dx` slides it along x. Corner order TL, TR, BR, BL. */
const tableQuad = (dx = 0, dz = 0, scale = 1) => ({
  corners: [[-15, -10], [15, -10], [15, 10], [-15, 10]].map(([x, z]) => new vec3(x * scale + dx, 0, z * scale + dz)),
  normal: new vec3(0, 1, 0),
  hitCount: 4,
});

/** A placed BtpBook (constructor bypassed: it builds ~60 scene objects) with spies on everything updatePose must not touch. */
function placedBook() {
  const spy = { cancel: 0, say: 0, status: 0, revert: 0, viewPlace: 0, layout: 0, logs: 0 };
  const b = Object.create(BtpBook.prototype);
  const drag = { handle: { kind: "slide", id: "x" }, moved: false };
  Object.assign(b, {
    camera: { getTransform: () => ({ right: new vec3(1, 0, 0), up: new vec3(0, 0.7071, -0.7071) }) },
    placed: true, lifted: false, drag, lastMessage: "Keep going", labelAge: 1.5, cueAt: 7, time: 3,
    handleCacheValid: true, label: null,
    cb: { onStatus: () => spy.status++ },
    pointer: { cancel: () => spy.cancel++ },
    view: { place: () => spy.viewPlace++ },
    layoutStatic: () => spy.layout++,
    cancelGesture: () => spy.cancel++,
    revertDrag: () => spy.revert++,
    say: () => spy.say++,
  });
  return { b, spy, drag };
}

test("BtpBook.updatePose re-poses on a moved quad without cancelling gestures, re-announcing, or resetting timers", async () => {
  const { BtpBookFrame } = await import("../Assets/BookPages/Scripts/Btp/BtpBookFrame.ts");
  const { b, spy, drag } = placedBook();
  const q0 = tableQuad();
  b.frame = new BtpBookFrame(q0, null);
  b.poseCorners = q0.corners;
  const realPrint = globalThis.print;
  globalThis.print = () => { spy.logs++; };
  try {
    // 100 continuous tracker updates, 1.2 cm further each: an active hover/pinch/drag must survive all of them.
    for (let k = 1; k <= 100; k++) {
      assert.equal(b.updatePose(tableQuad(1.2 * k)), true, `update ${k} applied`);
    }
  } finally { globalThis.print = realPrint; }
  assert.equal(spy.cancel, 0, "no cancelGesture / pointer.cancel (pinches and drags live on)");
  assert.equal(spy.revert, 0, "no drag revert");
  assert.equal(b.drag, drag, "the active drag is untouched");
  assert.equal(spy.say, 0, "no status re-send");
  assert.equal(spy.status, 0, "no onStatus callback");
  assert.equal(b.labelAge, 1.5, "label age not reset (the label can still fade)");
  assert.equal(b.cueAt, 7, "hint cue timer not pushed back");
  assert.equal(b.lastMessage, "Keep going");
  assert.equal(spy.logs, 0, "no per-update console logging");
  assert.equal(spy.viewPlace, 100, "the view follows every real move");
  assert.equal(spy.layout, 100);
  assert.equal(b.handleCacheValid, false, "handle positions are recomputed after a move");
  assert.ok(Math.abs(b.frame.center.x - 120) < 1e-6, "frame now centred on the latest quad");
});

test("BtpBook.updatePose deadband ignores sub-millimetre jitter, and refuses unplaced / invalid quads", async () => {
  const { BtpBookFrame } = await import("../Assets/BookPages/Scripts/Btp/BtpBookFrame.ts");
  assert.ok(POSE_DEADBAND_CM >= 0.05 && POSE_DEADBAND_CM <= 0.1, "deadband is 0.5-1 mm");
  const { b, spy } = placedBook();
  const q0 = tableQuad();
  b.frame = new BtpBookFrame(q0, null);
  b.poseCorners = q0.corners;
  for (let k = 0; k < 50; k++) {
    const j = (k % 2 ? 1 : -1) * 0.04; // 0.4 mm
    assert.equal(b.updatePose(tableQuad(j, -j)), false);
  }
  assert.equal(spy.viewPlace, 0, "micro-updates never touch the view");
  assert.equal(b.updatePose(tableQuad(POSE_DEADBAND_CM * 1.5)), true, "a 1.5x-deadband move applies");
  assert.equal(spy.viewPlace, 1);
  // Deadband is measured against the last APPLIED pose, so a slow drift still gets through.
  let applied = 0;
  for (let k = 1; k <= 40; k++) if (b.updatePose(tableQuad(POSE_DEADBAND_CM * 1.5 + 0.03 * k))) applied++;
  assert.ok(applied >= 8 && applied <= 14, `slow drift applied in steps (${applied})`);
  // A quad too small / not a book is refused and leaves the pose alone.
  const before = b.frame;
  assert.equal(b.updatePose(tableQuad(0, 0, 0.05)), false);
  assert.equal(b.frame, before);
  // Not placed (never placed, or lifted by Reset): nothing happens.
  b.placed = false;
  assert.equal(b.updatePose(tableQuad(50)), false);
  assert.equal(b.frame, before);
});

test("BtpBook.updatePose prefers view.repose (spreads I-IV) so in-flight eases are not snapped", async () => {
  const { BtpBookFrame } = await import("../Assets/BookPages/Scripts/Btp/BtpBookFrame.ts");
  const { b, spy } = placedBook();
  let reposed = 0, lastFrame = null;
  b.view = { place: () => spy.viewPlace++, repose: (f) => { reposed++; lastFrame = f; } };
  const q0 = tableQuad();
  b.frame = new BtpBookFrame(q0, null);
  b.poseCorners = q0.corners;
  for (let k = 1; k <= 10; k++) assert.equal(b.updatePose(tableQuad(1.2 * k)), true);
  assert.equal(reposed, 10, "repose follows every real move");
  assert.equal(spy.viewPlace, 0, "place() (which snaps every ease) is not used while tracking");
  assert.equal(lastFrame, b.frame);
  assert.equal(spy.cancel + spy.say + spy.status + spy.revert, 0);
});

test("BtpViewBase.repose re-poses static parts without snapping eases or touching visibility", async () => {
  const { BtpViewBase } = await import("../Assets/BookPages/Scripts/Btp/BtpViewBase.ts");
  const { BtpBookFrame } = await import("../Assets/BookPages/Scripts/Btp/BtpBookFrame.ts");
  class Probe extends BtpViewBase {
    build() { this.builds = (this.builds || 0) + 1; }
    step(dt) { const snap = this.tick(dt); const dirty = this.layoutDirty; this.tock(); return { snap, dirty }; }
  }
  const v = Object.create(Probe.prototype); // constructor bypassed (it creates scene objects)
  Object.assign(v, { root: { enabled: false }, frame: null, built: false, reveal: 0, time: 0, snapNext: true, relayoutNext: false, shakes: {}, mats: [], pieces: [], carries: {}, frameDt: 0 });
  const f0 = new BtpBookFrame(tableQuad(), null), f1 = new BtpBookFrame(tableQuad(3), null);
  // Unbuilt view: repose falls back to place (build once, snap, show).
  v.repose(f0);
  assert.equal(v.builds, 1);
  assert.equal(v.frame, f0);
  assert.equal(v.root.enabled, true);
  assert.deepEqual(v.step(2), { snap: true, dirty: true });
  assert.deepEqual(v.step(0.1), { snap: false, dirty: false }, "settled: static parts left alone");
  // Tracking nudge: frame follows, static parts re-posed once, eases NOT snapped, visibility untouched.
  v.root.enabled = false;
  v.repose(f1);
  assert.equal(v.builds, 1, "no rebuild");
  assert.equal(v.frame, f1);
  assert.equal(v.root.enabled, false, "repose never shows a hidden view");
  assert.deepEqual(v.step(0.1), { snap: false, dirty: true });
  assert.deepEqual(v.step(0.1), { snap: false, dirty: false });
  // place() (re-frame / Restart) still snaps as before.
  v.place(f0);
  assert.deepEqual(v.step(0.1), { snap: true, dirty: true });
});

test("tracker one-euro is tuned for uv: a moving book tracks with low lag, a stationary one stays steady", () => {
  assert.deepEqual(DEFAULT_TRACKER_CONFIG.oneEuro, UV_ONE_EURO);
  assert.ok(UV_ONE_EURO.beta >= 4, "beta scaled for uv speeds (0.1-1 uv/s), not the 0.02 default");
  const quadAt = (x, y = .5) => [{ x: x - .2, y: y - .2 }, { x: x + .2, y: y - .2 }, { x: x - .2, y: y + .2 }, { x: x + .2, y: y + .2 }];
  const noiseAt = rng(3);
  const jitter = (a) => (noiseAt() - .5) * 2 * a;
  const legacy = { minCutoff: 1.0, beta: 0.02, dCutoff: 1.0 };
  const lagOf = (params, fps) => {
    const f = new OneEuroQuadFilter(params);
    let lag = 0;
    for (let k = 0; k < fps * 4; k++) {
      const t = k / fps, x = .3 + .3 * t; // 0.3 uv/s ramp
      const q = quadAt(x).map((p) => ({ x: p.x + jitter(.003), y: p.y + jitter(.003) }));
      const out = f.filter(q, 1 / fps);
      if (t > 3) lag = Math.max(lag, (x - .2) - out[0].x);
    }
    return lag;
  };
  for (const fps of [15, 30]) {
    const tuned = lagOf(UV_ONE_EURO, fps), old = lagOf(legacy, fps);
    assert.ok(tuned < 0.02, `${fps} Hz ramp lag ${tuned.toFixed(4)} uv < 0.02`);
    assert.ok(old > 0.035, `(legacy lag was ${old.toFixed(4)} uv)`);
    assert.ok(tuned < 0.5 * old, `tuned lag is under half the legacy lag at ${fps} Hz`);
  }
  // Stationary: +-0.005 uv detector hop noise is attenuated to a fraction of the raw step.
  for (const fps of [15, 30]) {
    const f = new OneEuroQuadFilter(UV_ONE_EURO);
    let prev = null, maxStep = 0, maxRaw = 0, prevRaw = null, rms = 0, n = 0;
    for (let k = 0; k < fps * 4; k++) {
      const raw = quadAt(.5).map((p) => ({ x: p.x + jitter(.005), y: p.y + jitter(.005) }));
      const out = f.filter(raw, 1 / fps)[0];
      if (prev) maxStep = Math.max(maxStep, Math.abs(out.x - prev.x));
      if (prevRaw) maxRaw = Math.max(maxRaw, Math.abs(raw[0].x - prevRaw.x));
      prev = out; prevRaw = raw[0];
      if (k > fps) { rms += (out.x - .3) ** 2; n++; }
    }
    assert.ok(maxStep < 0.003, `${fps} Hz stationary step ${maxStep.toFixed(4)} uv`);
    assert.ok(maxStep < 0.4 * maxRaw, `step ${maxStep.toFixed(4)} vs raw ${maxRaw.toFixed(4)}`);
    assert.ok(Math.sqrt(rms / n) < 0.0015, `${fps} Hz stationary rms ${Math.sqrt(rms / n).toFixed(4)} uv`);
  }
});

test("end to end: a sliding book is followed with small anchor lag (quantified), then settles", () => {
  const r = rig({ follow: 25 });
  const START = { cx: .35 };
  r.snap.beginTracking(worldQuad(START));
  r.run(6, (k) => noisy(START, k));
  const SPEED = .2, N = 45; // 0.2 uv/s = 20 cm/s on this 100 cm-wide view
  const pose = (k) => ({ cx: .35 + SPEED * Math.min(k, N) / FPS });
  r.run(N, (k) => ({ ...pose(k), seed: 700 + k }));
  const lagCm = worldErr(r.snap.getAnchorQuad(), worldQuad(pose(N)));
  // The old tuning (beta 0.02, follow 10) lags ~0.26 s x speed = 5.2 cm here; the uv tuning about half that.
  assert.ok(lagCm < 3.5, `anchor lag while sliding ${lagCm.toFixed(2)} cm (0.2 uv/s)`);
  r.run(60, (k) => ({ ...pose(N), seed: 800 + k }));
  const rest = worldErr(r.snap.getAnchorQuad(), worldQuad(pose(N)));
  assert.ok(rest < 1.5, `settles on the book (${rest.toFixed(2)} cm)`);
});

test("BookFrameSource texture fallback reads only when the camera produced a new frame (once notified)", () => {
  let reads = 0;
  const readTexture = () => { reads++; return { width: 8, height: 8, pixels: new Uint8Array(8 * 8 * 4).fill(128) }; };
  const src = new BookFrameSource({ maxFps: 15, targetWidth: 8, cameraTexture: {}, readTexture, getCameraModule: () => null });
  src.start();
  assert.ok(src.pollFrame(1), "before any notification it reads (legacy behaviour)");
  src.notifyNewFrame();
  assert.ok(src.pollFrame(2), "a new camera frame is read");
  assert.equal(reads, 2);
  for (let k = 0; k < 20; k++) assert.equal(src.pollFrame(3 + k * .1), null, "no new camera frame: no GPU readback");
  assert.equal(reads, 2, "no extra readbacks while the camera is idle");
  src.notifyNewFrame();
  assert.ok(src.pollFrame(10));
  assert.equal(reads, 3);
});

test("BookFrameSource streaming requests Default_Color (the camera EdgeSnap maps through), from static CameraModule members", () => {
  let requested = null, started = 0;
  const Static = {
    CameraId: { Default_Color: "DC", Left_Grayscale: "LG" },
    createCameraRequest: () => ({}),
  };
  const mod = { CameraModule: Static, createStreamingSession: (req) => { requested = req; return { onFrame: { add() {} }, start: () => started++, stop() {} }; } };
  const src = new BookFrameSource({ cameraTexture: {}, getCameraModule: () => mod, readTexture: () => null });
  src.start();
  assert.equal(started, 1);
  assert.equal(requested.cameraId, "DC", "never the grayscale camera");
  src.stop();
});

// ================================================================ HEAD (before the perf / world-space pass) vs now
// Tests/reference/edgesnap-head holds verbatim copies of the six tracking modules as committed
// before the optimisation pass, so old and new run on the very same inputs.

const OLD = {
  ...(await import("./reference/edgesnap-head/BookPagesEdgeSnap.ts")),
  ...(await import("./reference/edgesnap-head/BookFrameSource.ts")),
};

/** A camera whose world pose is a translation by `cam.o` (cm), seen through the same 100 x 75 cm view. */
function movableCamera() {
  const cam = { o: new vec3(0, 0, 0) };
  cam.camera = {
    aspect: W / H,
    getTransform: () => {
      const o = cam.o;
      return {
        getWorldTransform: () => ({ multiplyPoint: (p) => p.add(o) }),
        getInvertedWorldTransform: () => ({ multiplyPoint: (p) => p.sub(o) }),
      };
    },
    worldSpaceToScreenSpace: (w) => new vec2(.5 + (w.x - cam.o.x) / CM_X, .5 + (w.y - cam.o.y) / CM_Y),
    screenSpaceToWorldSpace: (uv, depth) => new vec3((uv.x - .5) * CM_X + cam.o.x, (uv.y - .5) * CM_Y + cam.o.y, 200 - depth),
  };
  return cam;
}

/** A tracking rig over either implementation. `sceneOf()` gives render args (the camera offset is applied here). */
function rigOf(impl, { camera = movableCamera(), follow = 10, restHz, exposeRate = false } = {}) {
  let scene = {};
  const view = () => ({ ...scene, cx: (scene.cx ?? .5) - camera.o.x / CM_X, cy: (scene.cy ?? .5) - camera.o.y / CM_Y });
  const inner = new impl.BookFrameSource({
    maxFps: FPS, targetWidth: W, cameraTexture: {}, getCameraModule: () => null, readTexture: makeReader(view),
  });
  const emitted = [];
  let clock = 0;
  const source = {
    start: () => inner.start(), stop: () => inner.stop(), getMode: () => inner.getMode(),
    pollFrame: (t) => { const f = inner.pollFrame(t); if (f) emitted.push(clock); return f; },
  };
  if (exposeRate) source.setMaxFps = (hz) => inner.setMaxFps(hz);
  const opts = { continuousTracking: true, trackingHz: FPS, followSpeed: follow };
  if (restHz !== undefined) opts.restHz = restHz;
  const snap = new impl.BookPagesEdgeSnap(camera.camera, true, opts, { frameSource: source });
  const step = (s) => { scene = s; clock += 1 / FPS; snap.update(1 / FPS); return snap.getAnchorQuad(); };
  return { snap, step, emitted, camera, now: () => clock };
}

test("refine (one-shot snap): new code gives the HEAD corners on the same frames (within 0.5 cm)", async (t) => {
  let pixels = null;
  globalThis.ProceduralTextureProvider = {
    createFromTexture: () => ({ getWidth: () => W, getHeight: () => H, control: { getPixels: (x, y, w, h, d) => d.set(pixels) } }),
  };
  const cases = [];
  for (const pose of [{}, { cx: .47, cy: .52 }, { deg: 8 }, { deg: -12, cx: .53 }, { w: .5, h: .46 }, { gain: .8, noise: 4 }]) {
    for (const [grow, dx, dy] of [[1.0, 0, 0], [1.12, 0, 0], [1.25, .03, -.02], [.95, -.02, .01], [1.4, 0, .03]]) {
      cases.push({ pose: { ...pose, seed: 3 }, grow, dx, dy });
    }
  }
  let snapped = 0, worst = 0;
  for (const c of cases) {
    pixels = makeReader(() => c.pose)({}, null).pixels;
    // The framed box: the true corners' axis-aligned bounds, grown about the centre and shifted (uv).
    const t = renderFrame(c.pose).expected;
    const xs = t.map((p) => p.x), ys = t.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2 + c.dx, cy = (Math.min(...ys) + Math.max(...ys)) / 2 + c.dy;
    const hw = (Math.max(...xs) - Math.min(...xs)) / 2 * c.grow, hh = (Math.max(...ys) - Math.min(...ys)) / 2 * c.grow;
    const box = { corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => toWorld({ x: cx + sx * hw, y: cy + sy * hh })), normal: new vec3(0, 0, 1), hitCount: 4 };
    const run = async (Cls) => {
      const s = new Cls(camera, true, { continuousTracking: false });
      s.camTexture = {}; s.frameReady = true; // what warmUp + the first camera frame would set
      const p = s.refine(box);
      s.update(1 / 30);
      return p;
    };
    const a = await run(OLD.BookPagesEdgeSnap), b = await run(BookPagesEdgeSnap);
    const d = worldErr(a, b);
    worst = Math.max(worst, d);
    assert.ok(d < .5, `case ${JSON.stringify(c)}: new corners differ from HEAD by ${d.toFixed(3)} cm`);
    if (worldErr(a, box) > .5) snapped++;
  }
  delete globalThis.ProceduralTextureProvider;
  t.diagnostic(`refine: ${snapped}/${cases.length} cases snapped; worst old/new corner difference ${worst} cm`);
  assert.ok(snapped >= cases.length / 3, `the cases exercise real snaps (${snapped}/${cases.length})`);
  assert.ok(worst < 1e-6, `bit-for-bit in practice (worst ${worst})`);
});

// 0.8 cm, not 0.5: the stillness lock (STILL_CM) holds a settled book until it has moved 1 cm, so
// the slow start of this move trails HEAD by up to ~0.7 cm (it stops a resting book jittering).
test("tracking with a still camera: new anchor matches HEAD's frame by frame (within 0.8 cm)", (t) => {
  const a = rigOf(OLD), b = rigOf({ BookPagesEdgeSnap, BookFrameSource }, { restHz: 0 });
  const start = worldQuad(BASE);
  a.snap.beginTracking(start); b.snap.beginTracking(start);
  const N = 60;
  const pose = (k) => k < 10 ? { ...BASE, seed: 10 + k }
    : k < 10 + N ? { cx: .5 + .06 * (k - 10) / N, deg: 4 * (k - 10) / N, seed: 100 + k }
    : k < 110 ? { cx: .56, deg: 4, seed: 300 + k }
    : k < 125 ? { cx: .56, deg: 4, hand: HAND, seed: 400 + k }
    : { cx: .56, deg: 4, seed: 500 + k };
  let worst = 0;
  for (let k = 0; k < 160; k++) {
    const s = pose(k);
    const qa = a.step(s), qb = b.step(s);
    worst = Math.max(worst, worldErr(qa, qb));
  }
  t.diagnostic(`largest old/new anchor difference ${worst.toFixed(3)} cm`);
  assert.ok(worst < .8, `largest old/new anchor difference ${worst.toFixed(3)} cm`);
  assert.equal(b.snap.getTrackerTelemetry().tracker.state, a.snap.getTrackerTelemetry().tracker.state);
});

test("world-space filtering: a still book stays still while the head sways (HEAD swam against it)", (t) => {
  const book = { cx: .5 };
  const run = (impl, opts) => {
    const r = rigOf(impl, opts);
    r.snap.beginTracking(worldQuad(book));
    for (let k = 0; k < 15; k++) r.step({ ...book, seed: 10 + k });
    let worst = 0;
    for (let k = 0; k < 90; k++) {
      const t = k / FPS;
      r.camera.o = new vec3(8 * Math.sin(2 * Math.PI * .7 * t), 3 * Math.sin(2 * Math.PI * .5 * t), 0); // ~35 cm/s sway
      const q = r.step({ ...book, seed: 50 + k });
      worst = Math.max(worst, worldErr(q, worldQuad(book)));
    }
    return worst;
  };
  const oldSwim = run(OLD);
  const newSwim = run({ BookPagesEdgeSnap, BookFrameSource }, { restHz: 0 });
  t.diagnostic(`anchor error under head sway: HEAD ${oldSwim.toFixed(2)} cm, now ${newSwim.toFixed(2)} cm`);
  assert.ok(newSwim < .8, `still book under head sway: anchor stays within ${newSwim.toFixed(2)} cm`);
  assert.ok(newSwim < oldSwim * .5, `(HEAD's uv filter swam ${oldSwim.toFixed(2)} cm)`);
});

test("adaptive rate: restHz once the book is still in the world, full rate again as soon as it moves", () => {
  const r = rigOf({ BookPagesEdgeSnap, BookFrameSource }, { restHz: 5, exposeRate: true });
  r.snap.beginTracking(worldQuad(BASE));
  for (let k = 0; k < FPS * 3; k++) r.step({ ...BASE, seed: 10 + k });
  assert.equal(r.snap.isResting, true, "rests after a still second");
  const lastSec = r.emitted.filter((t) => t > r.now() - 1 + 1e-9).length;
  assert.ok(lastSec >= 4 && lastSec <= 6, `about 5 frames read in the last still second (${lastSec})`);
  // The book slides: back to full rate within a few rest frames, then it is followed as before.
  const moved = (k) => ({ cx: .5 + .06 * Math.min(1, k / 30), seed: 200 + k });
  let woke = -1, worstLag = 0;
  for (let k = 0; k < 90; k++) {
    const q = r.step(moved(k));
    if (woke < 0 && !r.snap.isResting) woke = k;
    worstLag = Math.max(worstLag, worldErr(q, worldQuad(moved(k))));
  }
  // A slow (6 cm/s) slide must move the filtered anchor ~1.4 cm before it counts: <= 0.5 s.
  assert.ok(woke >= 0 && woke <= 15, `woke after ${woke} frames`);
  assert.ok(worstLag < 3.5, `anchor never trails the sliding book by more than ${worstLag.toFixed(2)} cm`);
  assert.ok(worldErr(r.snap.getAnchorQuad(), worldQuad(moved(90))) < 2.0, "converged on the moved book");
  // Head motion alone (book still in the world) never counts as movement.
  // (the filtered anchor finishes settling after the slide first, which may wake it once)
  for (let k = 0; k < FPS * 3; k++) r.step({ ...moved(90), seed: 400 + k });
  assert.equal(r.snap.isResting, true);
  for (let k = 0; k < FPS; k++) {
    r.camera.o = new vec3(4 * Math.sin(2 * Math.PI * k / FPS), 0, 0);
    r.step({ ...moved(90), seed: 500 + k });
  }
  assert.equal(r.snap.isResting, true, "still resting under head motion");
  assert.ok(worldErr(r.snap.getAnchorQuad(), worldQuad(moved(90))) < 1.0);
});

test("follow: matches HEAD's glide to within FOLLOW_SNAP_CM, then ends (no allocation, no callback once settled)", (t) => {
  const { FOLLOW_SNAP_CM } = edgeSnapModule;
  assert.equal(FOLLOW_SNAP_CM, .02);
  const mk = (Cls) => {
    const s = new Cls(camera, true, { continuousTracking: true, followSpeed: 10 });
    s.calls = 0;
    s.onAnchorUpdated = () => s.calls++;
    s.anchor = { corners: tableQuad().corners, normal: new vec3(0, 1, 0), hitCount: 4 };
    return s;
  };
  const a = mk(OLD.BookPagesEdgeSnap), b = mk(BookPagesEdgeSnap);
  let worst = 0, seed = 5;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - .5);
  const steps = [];
  for (let k = 0; k < 600; k++) {
    // A target that glides, jitters, jumps and then holds still; 60 Hz updates, new target at ~15 Hz.
    if (k % 4 === 0) {
      const base = k < 200 ? k * .05 : k < 300 ? 10 + r() * .3 : k < 320 ? 15 : 15;
      const tq = tableQuad(base, r() * (k < 300 ? .2 : 0)).corners;
      a.target = tq; b.target = tq;
    }
    const dt = k % 7 === 0 ? 1 / 45 : 1 / 60;
    a.follow(dt); b.follow(dt);
    const d = worldErr(a.anchor, b.anchor);
    worst = Math.max(worst, d);
    steps.push(d);
  }
  t.diagnostic(`largest HEAD/new anchor difference ${worst.toFixed(4)} cm; callbacks over 600 updates: HEAD ${a.calls}, new ${b.calls}`);
  assert.ok(worst <= FOLLOW_SNAP_CM + 1e-9, `anchor within the snap distance of HEAD's (${worst})`);
  assert.ok(b.calls < a.calls, "fewer onAnchorUpdated calls once settled");
  assert.ok(worldErr(b.anchor, { corners: b.target }) === 0, "settled exactly on the target");
  // Settled: further updates do nothing at all.
  const before = b.anchor, calls = b.calls;
  for (let k = 0; k < 30; k++) b.follow(1 / 60);
  assert.equal(b.anchor, before);
  assert.equal(b.calls, calls);
  // Far from the target (lag >= FOLLOW_SNAP_CM) the step is HEAD's exactly.
  const c = mk(OLD.BookPagesEdgeSnap), e = mk(BookPagesEdgeSnap);
  c.target = e.target = tableQuad(3, -2).corners;
  for (let k = 0; k < 20; k++) { c.follow(1 / 60); e.follow(1 / 60); assert.equal(worldErr(c.anchor, e.anchor), 0); }
});
