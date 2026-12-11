// Run: node --test Tests/BtpEnding.test.ts   (Node 22.6+ strips the TypeScript types)
// The ending: picker, director lifecycle, breath sensor, the one ending end to end (the
// keepsakes' ring with Magritte's pipe set down in its centre and blown on), headless (no Lens
// globals, so every scene helper returns null and only the logic runs) and on a mock scene,
// plus the storyboard prototype's pure pickNext.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { registerHooks } from "node:module";
import type { EndingPersistence } from "../Assets/BookPages/Scripts/Btp/BtpEndingDirector.ts";
import type { EndingId, EndingInputSnapshot } from "../Assets/BookPages/Scripts/Btp/BtpEndingShared.ts";

// Lens Studio resolves extensionless imports ("./BtpEndingShared"); Node does not. Retry with .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return nextResolve(specifier + ".ts", context);
      throw e;
    }
  },
});
// Minimal Lens math globals: BtpPrims builds colour constants (vec4) at module load.
const G = globalThis as any;
G.vec3 ??= function (this: any, x: number, y: number, z: number) {
  Object.assign(this, { x, y, z });
};
G.vec4 ??= function (this: any, x: number, y: number, z: number, w: number) {
  Object.assign(this, { x, y, z, w });
};
const base = "../Assets/BookPages/Scripts/Btp/";
const { BtpEndingDirector, createDefaultEndingDirector, pickNextEnding } = await import(base + "BtpEndingDirector.ts");
const { BtpEndingAssembly, PIPE_LEN_CM } = await import(base + "BtpEndingAssembly.ts");
const { BtpBreathSensor, ENDING_IDS, ENDING_META, v3 } = await import(base + "BtpEndingShared.ts");

const require = createRequire(import.meta.url);
const ID = "assembly";
const FULL = ["flight", "callback", "orbit", "deliver", "blow", "smoke", "fade", "choice"];

function snap(over: Partial<EndingInputSnapshot> = {}): EndingInputSnapshot {
  return {
    hoverPoints: [],
    pinching: false,
    pinchPoint: null,
    pinchJustStarted: false,
    pinchDelta: v3(0, 0, 0),
    cameraPos: v3(0, 0, 0),
    cameraForward: v3(0, 0, -1),
    cameraUp: v3(0, 1, 0),
    cameraRight: v3(1, 0, 0),
    bookCenter: v3(0, -20, -45),
    bookRight: v3(1, 0, 0),
    bookForward: v3(0, 0, 1),
    bookUp: v3(0, 1, 0),
    bookScale: 1,
    ...over,
  };
}

class MemPersistence implements EndingPersistence {
  last: EndingId | null = null;
  sets = 0;
  getLastId() {
    return this.last;
  }
  setLastId(id: EndingId) {
    this.last = id;
    this.sets++;
  }
}

function startParams(input: EndingInputSnapshot, log?: { say: string[]; sounds: string[]; replay: number; close: number }) {
  const l = log || { say: [], sounds: [], replay: 0, close: 0 };
  return {
    parent: null as any,
    glowBase: null,
    font: null,
    input,
    playSound: (c: { type: string }) => l.sounds.push(c.type),
    say: (s: string) => l.say.push(s),
    onReplay: () => l.replay++,
    onClose: () => l.close++,
  };
}

const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const dot3 = (a: any, b: any) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub3 = (a: any, b: any) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const near3 = (a: any, b: any, eps = 1e-6) =>
  Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps;

/** Run the director to the end with an action every 15 frames (flight after 20 s). */
function runToChoice(d: any, input: EndingInputSnapshot, seen?: string[]) {
  for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
    d.update(1 / 30, input);
    const p = d.getCurrentPhase();
    if (seen && p && seen[seen.length - 1] !== p) seen.push(p);
    if (i % 15 === 14 && p !== "credits" && p !== "choice" && p !== "flight") d.triggerCurrentAction();
    if (i % 15 === 14 && p === "flight" && i > 30 * 20) d.triggerCurrentAction();
  }
}

test("the book has exactly one ending: the keepsakes with Magritte's pipe", () => {
  assert.deepEqual([...ENDING_IDS], [ID]);
  assert.deepEqual(Object.keys(ENDING_META), [ID]);
  const d = createDefaultEndingDirector();
  assert.deepEqual(d.getRegisteredIds(), [ID]);
  assert.equal(new BtpEndingAssembly().subtitle, "Ceci n'est pas une pipe.");
});

test("pickNextEnding: one ending repeats; with several it never repeats; overrides", () => {
  assert.equal(pickNextEnding(ENDING_IDS, ID, Math.random), ID, "the single ending plays every time");
  assert.equal(pickNextEnding([], null, Math.random), ID);
  const many = ["a", "b", "c"] as any;
  for (let i = 0; i < 100; i++) assert.notEqual(pickNextEnding(many, "b", Math.random), "b");
  assert.equal(pickNextEnding(ENDING_IDS, null, Math.random, "nonsense"), ID, "bad override is ignored");
});

test("the director plays the one ending every time and persists it", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per });
  for (let i = 0; i < 20; i++) {
    assert.equal(d.start(startParams(snap())), ID);
    d.cancel();
  }
  assert.equal(per.last, ID);
  assert.equal(per.sets, 20);
});

test("director: start, phases, triggerCurrentAction, cancel", () => {
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [new BtpEndingAssembly()] });
  assert.equal(d.isActive(), false);
  assert.equal(d.start(startParams(snap())), ID);
  assert.equal(d.isActive(), true);
  assert.equal(d.getCurrentId(), ID);
  assert.equal(d.getCurrentPhase(), "flight");
  d.update(1 / 60, snap());
  const steps = ["callback", "orbit", "deliver", "blow", "smoke", "fade", "choice"];
  for (const want of steps) {
    d.triggerCurrentAction();
    assert.equal(d.getCurrentPhase(), want);
  }
  d.cancel();
  assert.equal(d.isActive(), false);
  assert.equal(d.getCurrentPhase(), "");
  d.update(0.1, snap()); // inert after cancel
});

test("breath sensor: sustained injected blow completes", () => {
  const b = new BtpBreathSensor();
  b.injectLevel(0.9);
  for (let i = 0; i < 40; i++) b.update(1 / 30, snap());
  assert.equal(b.blowing, true);
  assert.equal(b.source, "injected");
  assert.equal(b.completed, true);
  b.injectLevel(null);
  b.reset();
  assert.equal(b.completed, false);
});

test("breath sensor: pinch near the mouth works without a mic", () => {
  const b = new BtpBreathSensor();
  const mouth = v3(0, -8, -18);
  const input = snap({ pinching: true, pinchPoint: mouth });
  for (let i = 0; i < 60; i++) b.update(1 / 30, input);
  assert.equal(b.source, "fallback");
  assert.equal(b.completed, true);
  const far = new BtpBreathSensor();
  const farInput = snap({ pinching: true, pinchPoint: v3(200, 0, 0) });
  for (let i = 0; i < 60; i++) far.update(1 / 30, farInput);
  assert.equal(far.completed, false);
  const idle = new BtpBreathSensor();
  for (let i = 0; i < 60; i++) idle.update(1 / 30, snap());
  assert.equal(idle.blowing, false);
});

test("the ending runs every phase in order headless, finished by holding the pipe (no mic)", () => {
  const plugin = new BtpEndingAssembly();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const log = { say: [] as string[], sounds: [] as string[], replay: 0, close: 0 };
  const input = snap();
  assert.equal(d.start(startParams(input, log)), ID);
  const seen: string[] = ["flight"];
  const step = (inp: EndingInputSnapshot, n: number, until?: string) => {
    for (let i = 0; i < n && (!until || d.getCurrentPhase() !== until); i++) {
      d.update(1 / 30, inp);
      const p = d.getCurrentPhase();
      if (p && seen[seen.length - 1] !== p) seen.push(p);
    }
  };
  step(input, 30 * 20, "blow");
  assert.equal(d.getCurrentPhase(), "blow", "the pipe arrives by itself; phases: " + seen.join(","));
  // Without a blow the ending waits (no auto-finish) and points at the pinch fallback.
  step(input, 30 * 22);
  assert.equal(d.getCurrentPhase(), "blow");
  assert.ok(log.say.some((s) => /pinch the pipe/i.test(s)), log.say.join(" | "));
  // A pinch near the face no longer blows: the pipe has to be in hand.
  step(snap({ pinching: true, pinchPoint: v3(0, -8, -18) }), 30 * 6);
  assert.equal(d.getCurrentPhase(), "blow", "a pinch away from the pipe does nothing");
  step(input, 2);
  // Pinch the bowl's rim and keep holding (no mic here: holding is the blow).
  const rim = plugin.getPipeState().rim;
  step(snap({ pinching: true, pinchPoint: rim }), 30 * 6, "smoke");
  assert.equal(d.getCurrentPhase(), "smoke");
  step(input, 30 * 10, "choice");
  assert.deepEqual(seen, FULL);
  assert.ok(log.sounds.indexOf("complete") >= 0);
  assert.ok(log.say.indexOf("Ceci n'est pas une pipe.") >= 0);
  assert.equal(d.getContext()!.choice.isShown(), true, "Read again / Close are offered");
  d.cancel();
  assert.equal(d.isActive(), false);
});

test("an upright book (page facing the reader): the ending stands on gravity's up, at arm's length, not in the face", () => {
  const plugin = new BtpEndingAssembly();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const input = snap({ bookCenter: v3(0, -4, -45), bookUp: v3(0, 0.05, 1), bookForward: v3(0, -1, 0) });
  d.start(startParams(input));
  for (let i = 0; i < 30 * 20 && d.getCurrentPhase() !== "blow"; i++) d.update(1 / 30, input);
  assert.equal(d.getCurrentPhase(), "blow");
  const st = plugin.getPipeState();
  assert.ok(Math.abs(st.up.y - 1) < 1e-6, "up is world up: " + JSON.stringify(st.up));
  assert.ok(dist(st.ringCenter, input.cameraPos) >= 34.9, "the ring is at arm's length: " + dist(st.ringCenter, input.cameraPos));
  assert.ok(dist(st.pos, input.cameraPos) >= 30, "the pipe is not in the reader's face: " + dist(st.pos, input.cameraPos));
  assert.ok(dot3(sub3(st.pos, input.cameraPos), input.cameraForward) > 30, "the pipe is in front of the reader");
  assert.ok(st.pos.y > input.bookCenter.y, "the pipe hangs at or above the page centre: " + (st.pos.y - input.bookCenter.y));
  // Where the reader is already looking: within 12 degrees of the line to the book.
  const toBook = Shared.v3Norm(sub3(input.bookCenter, input.cameraPos));
  const toPipe = Shared.v3Norm(sub3(st.pos, input.cameraPos));
  assert.ok(dot3(toBook, toPipe) > Math.cos((12 * Math.PI) / 180), "the pipe is in view, by the book");
  assert.ok(dot3(st.side, input.cameraRight) > 0.9, "the pipe still runs across the view");
  // The keepsakes circle in a ring facing the reader: none swings into the face.
  let nearest = Infinity;
  for (let i = 0; i < 30 * 21; i++) {
    d.update(1 / 30, input);
    for (const k of (plugin as any).keeps) nearest = Math.min(nearest, dist(k.pos, input.cameraPos));
  }
  assert.ok(nearest > 30, "keepsakes stay at arm's length: " + nearest);
  d.cancel();
});

test("the pipe: out of the book, set down full size in the centre of the ring, side-on, clear of the keepsakes", () => {
  const plugin = new BtpEndingAssembly();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const input = snap();
  d.start(startParams(input));
  for (let i = 0; i < 30 * 9 && d.getCurrentPhase() !== "deliver"; i++) {
    d.update(1 / 30, input);
    assert.equal(plugin.getPipeState().shown, false, "no pipe before the bird fetches it (" + d.getCurrentPhase() + ")");
  }
  for (let i = 0; i < 30 * 3 && d.getCurrentPhase() !== "deliver"; i++) d.update(1 / 30, input);
  assert.equal(d.getCurrentPhase(), "deliver");
  // The bird dips into the page and comes out with a small pipe.
  let first: any = null;
  for (let i = 0; i < 30 * 6 && d.getCurrentPhase() === "deliver"; i++) {
    d.update(1 / 30, input);
    const st = plugin.getPipeState();
    if (st.shown && !first) first = { pos: st.pos, len: st.lengthCm };
  }
  assert.ok(first, "the pipe appears during the delivery");
  assert.ok(dist(first.pos, input.bookCenter) < 12, "it comes out of the book: " + dist(first.pos, input.bookCenter));
  assert.ok(first.len < 10, "small as it leaves the page: " + first.len);
  assert.equal(d.getCurrentPhase(), "blow");
  const st = plugin.getPipeState();
  assert.equal(st.shown, true);
  assert.equal(st.lengthCm, PIPE_LEN_CM);
  assert.ok(st.lengthCm >= 20 && st.lengthCm <= 28, "large: " + st.lengthCm);
  assert.ok(dist(st.pos, st.ringCenter) < 3, "in the centre of the ring: " + dist(st.pos, st.ringCenter));
  // Side-on to the reader, as in the painting: the bowl (and its smoke) on the viewer's left.
  const rimOff = sub3(st.rim, st.pos);
  assert.ok(dot3(rimOff, st.side) < -5, "bowl on the left");
  assert.ok(dot3(rimOff, st.up) > 2, "rim on top");
  assert.ok(dot3(st.side, input.cameraRight) > 0.9, "the pipe's length runs across the view (viewer's right)");
  // A full orbit: no keepsake passes through the pipe.
  const half = PIPE_LEN_CM / 2;
  const a = v3(st.pos.x - st.side.x * half, st.pos.y - st.side.y * half, st.pos.z - st.side.z * half);
  let closest = Infinity;
  for (let i = 0; i < 30 * 21; i++) {
    d.update(1 / 30, input);
    for (const k of (plugin as any).keeps) {
      const ap = sub3(k.pos, a);
      const t = Math.max(0, Math.min(PIPE_LEN_CM, dot3(ap, st.side)));
      const q = v3(a.x + st.side.x * t, a.y + st.side.y * t, a.z + st.side.z * t);
      closest = Math.min(closest, dist(k.pos, q));
    }
  }
  assert.equal(d.getCurrentPhase(), "blow");
  assert.ok(closest > 5, "keepsakes keep clear of the pipe: " + closest.toFixed(2));
  d.cancel();
});

test("the pipe is grabbable: a pinch on it picks it up, it follows the hand, and springs back when let go", () => {
  const plugin = new BtpEndingAssembly();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const input = snap();
  d.start(startParams(input));
  for (const _ of [0, 1, 2, 3]) d.triggerCurrentAction(); // -> blow
  assert.equal(d.getCurrentPhase(), "blow");
  const home = plugin.getPipeState().pos;
  // A pinch well off the pipe does not take it.
  const off = Shared.v3Add(home, v3(0, 20, 0));
  for (let i = 0; i < 15; i++) d.update(1 / 30, snap({ pinching: true, pinchPoint: off }));
  assert.ok(dist(plugin.getPipeState().pos, home) < 0.01, "untouched by a pinch 20 cm away");
  d.update(1 / 30, input);
  // Pinch on the stem, then move the hand 10 cm toward the reader and 5 cm up.
  const grip = Shared.v3Add(home, v3(4, 0, 0));
  d.update(1 / 30, snap({ pinching: true, pinchPoint: grip }));
  const moved = Shared.v3Add(grip, v3(0, 5, 10));
  for (let i = 0; i < 30; i++) d.update(1 / 30, snap({ pinching: true, pinchPoint: moved }));
  const want = Shared.v3Add(home, v3(0, 5, 10));
  assert.ok(dist(plugin.getPipeState().pos, want) < 0.2, "the pipe follows the pinch, keeping the grip: " + dist(plugin.getPipeState().pos, want));
  assert.equal(d.getCurrentPhase(), "blow", "a 1 s hold is shorter than the 1.15 s blow");
  // Held, the mouthpiece points at the reader's mouth (just below the eye), the bowl's rim above it.
  const held = plugin.getPipeState();
  const mouth = Shared.v3Sub(input.cameraPos, Shared.v3Scale(input.cameraUp, 8));
  const toMouth = Shared.v3Norm(Shared.v3Sub(mouth, held.tip));
  assert.ok(Shared.v3Dot(held.axis, toMouth) > 0.97, "mouthpiece toward the mouth: " + Shared.v3Dot(held.axis, toMouth).toFixed(3));
  assert.ok(Shared.v3Dot(Shared.v3Sub(held.rim, held.pos), Shared.v3Norm(held.up)) > 0, "the rim stays up");
  assert.ok(Shared.v3Dot(Shared.v3Sub(held.rim, held.pos), toMouth) < 0, "the bowl is the far end, away from the mouth");
  // Let go: it drifts back to the middle of the ring and turns side-on again.
  for (let i = 0; i < 60; i++) d.update(1 / 30, input);
  assert.ok(dist(plugin.getPipeState().pos, home) < 0.5, "back home after release");
  assert.ok(Shared.v3Dot(plugin.getPipeState().axis, plugin.getPipeState().side) > 0.99, "side-on again after release");
  d.cancel();
});

test("the mic opens only for the blow on the pipe, closes after it, and cancel mid-blow closes it", () => {
  const mic = fakeMic();
  const d = createDefaultEndingDirector({ persistence: new MemPersistence() });
  d.setMicTrack(mic);
  const input = lensSnap();
  d.start(startParams(input));
  for (let i = 0; i < 30; i++) d.update(1 / 30, input);
  for (const _ of [0, 1, 2]) d.triggerCurrentAction(); // -> callback -> orbit -> deliver
  for (let i = 0; i < 30; i++) d.update(1 / 30, input);
  assert.equal(d.getCurrentPhase(), "deliver");
  assert.equal(mic.starts, 0, "closed until the pipe is set down");
  d.triggerCurrentAction(); // -> blow
  assert.equal(d.getCurrentPhase(), "blow");
  for (let i = 0; i < 30; i++) d.update(1 / 30, input);
  assert.equal(mic.starts, 0, "still closed: the pipe is not in hand");
  const pipe = (d as any).active.getPipeState().pos;
  const holding = lensSnap({ active: { point: pipe, rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, -1) } });
  // Mic blowing completes well before the long-hold fallback (2.5 s + 1.15 s) could.
  for (let i = 0; i < 100 && d.getCurrentPhase() === "blow"; i++) d.update(1 / 30, holding);
  assert.equal(mic.starts, 1, "opened when the pipe was picked up");
  assert.equal(d.getCurrentPhase(), "smoke", "the (mic) blow completed");
  assert.equal(mic.stops, 1, "closed once the blow is done");
  assert.equal(d.getContext()!.breath.isMicOpen(), false);
  d.cancel();

  const mic2 = fakeMic();
  d.setMicTrack(mic2);
  d.start(startParams(input));
  for (const _ of [0, 1, 2, 3]) d.triggerCurrentAction(); // -> blow
  const pipe2 = (d as any).active.getPipeState().pos;
  d.update(1 / 30, lensSnap({ active: { point: pipe2, rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, -1) } }));
  assert.equal(mic2.starts, 1);
  d.cancel();
  assert.equal(mic2.stops, 1, "cancel mid-blow stops the microphone");
});

test("the ending runs to the choice and cancels cleanly; cancel mid-way is restartable", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per });
  const input = snap();
  assert.equal(d.start(startParams(input)), ID);
  const seen: string[] = [];
  runToChoice(d, input, seen);
  assert.equal(d.getCurrentPhase(), "choice", "reached choice; phases: " + seen.join(","));
  d.update(1 / 30, input);
  d.cancel();
  assert.equal(d.isActive(), false);
  assert.equal(d.getCurrentPhase(), "");
  d.start(startParams(input));
  for (let i = 0; i < 10; i++) d.update(1 / 30, input);
  d.cancel();
  d.start(startParams(input));
  for (const _ of [0, 1, 2, 3]) d.triggerCurrentAction();
  for (let i = 0; i < 10; i++) d.update(1 / 30, input);
  d.cancel();
  assert.equal(d.isActive(), false);
});

test("storyboard ending-director pickNext", () => {
  const { pickNext } = require("../storyboard/ending-director.js");
  const ids = ["pipe", "window", "golconda"];
  for (let i = 0; i < 100; i++) assert.notEqual(pickNext(ids, "window", null, Math.random), "window");
  assert.equal(pickNext(ids, "pipe", "golconda", Math.random), "golconda");
  assert.equal(pickNext(ids, null, "nope", () => 0), "pipe");
  assert.equal(pickNext(["pipe"], "pipe", null, Math.random), "pipe");
  assert.equal(pickNext([], null, null, Math.random), null);
});

// The storyboard (the web prototype) still has its five sketches; the lens ships one ending.
const SB_ALL = ["pipe", "window", "golconda", "assembly", "inversion"];

test("storyboard ending-*.js all register cleanly against a mock director", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const path = require("node:path");
  const dir = path.join(import.meta.dirname, "..", "storyboard");
  const registered: any[] = [];
  const win: any = { BTPEndingDirector: { register: (p: any) => registered.push(p) } };
  win.window = win;
  const ctx = vm.createContext(win);
  for (const f of ["ending-shared.js", "ending-pipe.js", "ending-window.js", "ending-golconda.js", "ending-assembly.js", "ending-inversion.js"]) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f });
  }
  assert.deepEqual(registered.map((p) => p.id).sort(), [...SB_ALL].sort());
  const { pickNext } = require("../storyboard/ending-director.js");
  for (let i = 0; i < 100; i++) assert.notEqual(pickNext(SB_ALL, SB_ALL[i % 5], null, Math.random), SB_ALL[i % 5]);
});

// ---------------------------------------------------------------------------------------------
// Stage-3 audit regressions: Lens camera convention, bird visibility, choice hit-test, mic and
// scene teardown. Everything below builds its input the way BtpBook does on device.
// ---------------------------------------------------------------------------------------------

const Shared = await import(base + "BtpEndingShared.ts");

/**
 * A snapshot exactly as BtpBook builds it on Spectacles: an unrotated Lens camera at the origin
 * reports Transform.forward = +Z (it LOOKS down -Z) and the book lies 45 cm ahead, below.
 */
function lensSnap(over: any = {}): EndingInputSnapshot {
  return Shared.buildEndingSnapshot({
    cameraPos: v3(0, 0, 0),
    transformForward: v3(0, 0, 1),
    transformUp: v3(0, 1, 0),
    bookCenter: v3(0, -20, -45),
    bookRight: v3(1, 0, 0),
    bookForward: v3(0, 0, 1),
    bookUp: v3(0, 1, 0),
    bookScale: 1,
    hoverPoints: [],
    active: null,
    prevPinchPoint: null,
    wasPinching: false,
    ...over,
  });
}

test("lensCameraBasis: Lens cameras look down -Z; forward x up = right (also when yawed)", () => {
  const b = Shared.lensCameraBasis(v3(0, 0, 1), v3(0, 1, 0));
  assert.ok(near3(b.forward, v3(0, 0, -1)), "forward is the viewing direction (-Z)");
  assert.ok(near3(b.right, v3(1, 0, 0)), "right = forward x up = +X (Lens Transform.right)");
  assert.ok(near3(b.up, v3(0, 1, 0)));
  // Camera yawed +90 deg about Y: Transform.forward = +X, so it looks down -X; its right is -Z.
  const y = Shared.lensCameraBasis(v3(1, 0, 0), v3(0, 1, 0));
  assert.ok(near3(y.forward, v3(-1, 0, 0)));
  assert.ok(near3(y.right, v3(0, 0, -1)));
});

test("buildEndingSnapshot: cameraForward points at the book, cameraRight is the viewer's right", () => {
  const s = lensSnap();
  assert.ok(dot3(s.cameraForward, sub3(s.bookCenter, s.cameraPos)) > 0, "the book is in front of the camera");
  assert.ok(near3(s.cameraRight, v3(1, 0, 0)));
  assert.ok(near3(s.cameraUp, v3(0, 1, 0)));
});

test("buildEndingSnapshot: the pinch point is the pinching hand's, not hoverPoints[0]", () => {
  const left = v3(-20, -10, -30);
  const right = v3(20, -10, -30);
  const s = lensSnap({ hoverPoints: [left, right], active: { point: right, rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, -1) } });
  assert.equal(s.pinching, true);
  assert.equal(s.pinchJustStarted, true);
  assert.ok(near3(s.pinchPoint as any, right), "right hand pinching -> right hand's point");
  const s2 = lensSnap({
    hoverPoints: [left, right],
    active: { point: v3(22, -10, -30), rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, -1) },
    prevPinchPoint: right,
    wasPinching: true,
  });
  assert.equal(s2.pinchJustStarted, false);
  assert.ok(near3(s2.pinchDelta, v3(2, 0, 0)));
  const idle = lensSnap({ hoverPoints: [left] });
  assert.equal(idle.pinching, false);
  assert.equal(idle.pinchPoint, null);
});

test("choice plaques sit in front of the player, Read again on the left; Preview mouse can tap them", () => {
  const input = lensSnap();
  const rig = new Shared.EndingChoiceRig(null, null, null);
  rig.show(input);
  const c0 = rig.getPlaqueCenter(0);
  const c1 = rig.getPlaqueCenter(1);
  assert.ok(dot3(sub3(c0, input.cameraPos), input.cameraForward) > 0, "Read again is in front");
  assert.ok(dot3(sub3(c1, input.cameraPos), input.cameraForward) > 0, "Close is in front");
  assert.ok(dot3(sub3(c0, c1), input.cameraRight) < 0, "Read again is to the viewer's left of Close");
  // The Preview mouse has a ray but no pinch point: it meets the plaques' plane.
  const dir = Shared.v3Norm(sub3(c0, input.cameraPos));
  const mouse = lensSnap({ active: { point: null, rayOrigin: input.cameraPos, rayDir: dir } });
  assert.ok(mouse.pinchPoint && Shared.v3Dist(mouse.pinchPoint, c0) < 1e-6, "mouse ray lands on the plaque");
  assert.equal(rig.update(1 / 30, mouse), "replay");
  rig.dispose();
});

test("choice plaques for an upright book sit below it, clear of the page; the Preview mouse still lands on them", () => {
  const input = lensSnap({ bookCenter: v3(0, -4, -45), bookUp: v3(0, 0.05, 1), bookForward: v3(0, -1, 0) });
  const rig = new Shared.EndingChoiceRig(null, null, null);
  rig.show(input);
  const c0 = rig.getPlaqueCenter(0);
  assert.ok(c0.y < input.bookCenter.y - 8, "below the page centre: " + (c0.y - input.bookCenter.y));
  const dir = Shared.v3Norm(sub3(c0, input.cameraPos));
  const mouse = lensSnap({ bookCenter: input.bookCenter, bookUp: input.bookUp, bookForward: input.bookForward, active: { point: null, rayOrigin: input.cameraPos, rayDir: dir } });
  assert.ok(mouse.pinchPoint && Shared.v3Dist(mouse.pinchPoint, c0) < 1e-6, "mouse ray lands on the plaque");
  assert.equal(rig.update(1 / 30, mouse), "replay");
  rig.dispose();
});

test("choice: a resting hand needs a full dwell, and a hand off the plaque plane never chooses", () => {
  const input = lensSnap();
  const rig = new Shared.EndingChoiceRig(null, null, null);
  rig.show(input);
  const c1 = rig.getPlaqueCenter(1);
  let got: string | null = null;
  // 10 cm in front of "Close" (between the player and the plaque) for 3 s: nothing.
  const off = lensSnap({ hoverPoints: [v3(c1.x, c1.y, c1.z + 10)] });
  for (let i = 0; i < 90 && !got; i++) got = rig.update(1 / 30, off);
  assert.equal(got, null);
  // On the plaque: not after 0.6 s, but after the full dwell.
  const on = lensSnap({ hoverPoints: [c1] });
  for (let i = 0; i < 18 && !got; i++) got = rig.update(1 / 30, on);
  assert.equal(got, null, "0.6 s of hover is not a choice");
  for (let i = 0; i < 30 && !got; i++) got = rig.update(1 / 30, on);
  assert.equal(got, "close");
  rig.dispose();
});

test("breath fallback: the mouth is in front of the face (Lens snapshot), not behind the head", () => {
  const front = new BtpBreathSensor();
  const inFront = lensSnap({ active: { point: v3(0, -8, -18), rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, -1) } });
  for (let i = 0; i < 60; i++) front.update(1 / 30, inFront);
  assert.equal(front.source, "fallback");
  assert.equal(front.completed, true);
  const back = new BtpBreathSensor();
  const behind = lensSnap({ active: { point: v3(0, -8, 18), rayOrigin: v3(0, 0, 0), rayDir: v3(0, 0, 1) } });
  for (let i = 0; i < 60; i++) back.update(1 / 30, behind);
  assert.equal(back.blowing, false, "a pinch behind the head is not a blow");
});

test("the bird is visible during its flight and stays on stage afterwards (Lens snapshot)", () => {
  const d = createDefaultEndingDirector({ persistence: new MemPersistence() });
  const input = lensSnap();
  assert.equal(d.start(startParams(input)), ID);
  const bird = d.getContext()!.bird;
  assert.equal(bird.isVisible(), true, "visible as the ending starts");
  for (let i = 0; i < 20; i++) {
    d.update(1 / 30, input);
    assert.equal(d.getCurrentPhase(), "flight");
    assert.equal(bird.isVisible(), true, "visible on flight frame " + i);
  }
  let laterVisible = true;
  for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
    d.update(1 / 30, input);
    const ph = d.getCurrentPhase();
    if (ph !== "flight" && !bird.isVisible()) laterVisible = false;
    if (i % 15 === 14 && ph !== "credits" && ph !== "choice") d.triggerCurrentAction();
  }
  assert.ok(laterVisible, "the bird stays on stage");
  d.cancel();
});

// A minimal Lens scene: records objects, poses, enabled and destroy (no components).
class MockTransform {
  local: any = {};
  world: any = {};
  setLocalPosition(p: any) { this.local.pos = p; }
  setWorldPosition(p: any) { this.world.pos = p; }
  setLocalRotation(r: any) { this.local.rot = r; }
  setWorldRotation(r: any) { this.world.rot = r; }
  setLocalScale(s: any) { this.local.scale = s; }
}
class MockObj {
  parent: MockObj | null = null;
  enabled = true;
  destroyed = false;
  tr = new MockTransform();
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  setParent(p: MockObj | null) { this.parent = p; }
  getTransform() { return this.tr; }
  createComponent(): never { throw new Error("no components in the mock"); }
  destroy() { this.destroyed = true; }
}
const alive = (o: MockObj | null): boolean => !!o && !o.destroyed && (!o.parent || alive(o.parent));
const shown = (o: MockObj | null): boolean => !!o && o.enabled && (!o.parent || shown(o.parent));
function withMockScene<T>(fn: (all: MockObj[], parent: MockObj) => T): T {
  const all: MockObj[] = [];
  const had = "global" in G;
  const prev = G.global;
  G.global = { scene: { createSceneObject: (n: string) => { const o = new MockObj(n); all.push(o); return o; } } };
  try {
    return fn(all, new MockObj("Book"));
  } finally {
    if (had) G.global = prev;
    else delete G.global;
  }
}

test("(mock scene) bird shown in flight; the pipe shows for the blow; after the fade only the choice is left; cancel destroys everything", () => {
  withMockScene((all, parent) => {
    const d = createDefaultEndingDirector({ persistence: new MemPersistence() });
    const input = lensSnap();
    assert.equal(d.start({ ...startParams(input), parent } as any), ID);
    const find = (n: string) => all.find((o) => o.name === n) || null;
    const birdNode = find("EndingBird");
    assert.ok(birdNode, "bird rig was built");
    const pipe = find("MagrittePipe");
    const root = find("AssemblyEnding");
    assert.ok(pipe && root, "pipe was built");
    assert.equal(find("GalleryFrame"), null, "no gilt frame any more");
    assert.equal(find("PipeCaption"), null, "no caption plaque any more");
    assert.ok(all.some((o) => o.name === "Bowl") && all.some((o) => o.name === "Stem2") && all.some((o) => o.name === "Bit"), "a bowl, a curved stem and a bit");
    assert.equal(all.some((o) => o.name === "GiltFeather"), false, "no gilt feather any more");
    for (let i = 0; i < 10; i++) {
      d.update(1 / 30, input);
      assert.ok(shown(birdNode), "bird node (and its parents) enabled on flight frame " + i);
      assert.equal(shown(pipe), false, "no pipe during the flight");
    }
    const seenShown: Record<string, boolean> = {};
    let blowScale: any = null;
    for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
      d.update(1 / 30, input);
      const ph = d.getCurrentPhase();
      if (ph === "blow") {
        seenShown.pipeInBlow = shown(pipe);
        blowScale = pipe!.tr.local.scale;
      }
      if (ph === "fade") seenShown.pipeInFade = shown(pipe);
      if (i % 15 === 14 && ph !== "fade" && ph !== "choice") d.triggerCurrentAction();
    }
    assert.equal(d.getCurrentPhase(), "choice");
    assert.deepEqual(seenShown, { pipeInBlow: true, pipeInFade: true });
    assert.equal(shown(root), false, "the whole scene is put away: only the book is left");
    assert.equal(d.getContext()!.bird.isVisible(), false, "the bird has gone");
    assert.equal(d.getContext()!.choice.isShown(), true, "Read again / Close are offered");
    // The pipe sat at full size for the blow: 22 cm over a 15.4-unit build.
    const sc = blowScale;
    assert.ok(Math.abs(sc.x * 15.4 - PIPE_LEN_CM) < 1e-6, "pipe scale " + JSON.stringify(sc));
    d.cancel();
    const leaked = all.filter((o) => alive(o)).map((o) => o.name);
    assert.deepEqual(leaked, [], "no live ending objects after cancel");
  });
});

// ---- deterministic synthetic audio (seeded PRNG; no Math.random) ----
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Sum of random-phase cosines on a dense grid of frequencies in [lo, hi] Hz, scaled to `rms`. */
function bandNoise(sr: number, lo: number, hi: number, rms: number, seed: number, tailTo = 0) {
  const r = prng(seed);
  const comps: { w: number; ph: number; a: number }[] = [];
  const top = Math.max(hi, tailTo);
  const nc = 240;
  let pw = 0;
  for (let i = 0; i < nc; i++) {
    const f = lo + ((top - lo) * (i + r() * 0.8)) / nc;
    if (f >= sr * 0.48) continue;
    const a = f <= hi ? 1 : 0.4; // a breath rolls off (-8 dB) above its main band
    comps.push({ w: (2 * Math.PI * f) / sr, ph: r() * 2 * Math.PI, a });
    pw += (a * a) / 2;
  }
  const g = rms / Math.sqrt(pw);
  return (i: number) => {
    let v = 0;
    for (const c of comps) v += c.a * Math.cos(c.w * i + c.ph);
    return v * g;
  };
}
/** A breath: broadband 150-1500 Hz with a soft tail to 3 kHz (what a real blow looks like). */
const breathNoise = (sr: number, rms: number, seed: number) => bandNoise(sr, 150, 1500, rms, seed, 3000);
function toneSum(sr: number, freqs: number[], rms: number) {
  const amp = rms * Math.sqrt(2 / freqs.length);
  return (i: number) => {
    let v = 0;
    for (const f of freqs) v += Math.cos((2 * Math.PI * f * i) / sr);
    return v * amp;
  };
}
type Gen = (i: number) => number;
/** A mic provider that plays quiet ambient for ~1.05 s, then `sig` forever (or silence/ambient after `stopAfterSec`). */
function synthMic(sr: number, sig: Gen, opts: { ambientSec?: number; ambientRms?: number; sigSec?: number } = {}) {
  const amb = bandNoise(sr, 100, 2000, opts.ambientRms ?? 0.005, 7, 3000);
  // frames are polled once per 1/30 s update, so durations are counted in 1024-sample frames
  const ambN = Math.round((opts.ambientSec ?? 1.05) * 30) * 1024;
  const sigN = opts.sigSec === undefined ? Infinity : Math.round(opts.sigSec * 30) * 1024;
  let pos = 0;
  return {
    starts: 0,
    stops: 0,
    get sampleRate() { return sr; }, // fixed-rate provider (a write is ignored)
    maxFrameSize: 1024,
    start() { this.starts++; },
    stop() { this.stops++; },
    getAudioFrame(buf: Float32Array) {
      for (let i = 0; i < buf.length; i++, pos++) {
        buf[i] = pos < ambN ? amb(pos) : pos < ambN + sigN ? sig(pos - ambN) : amb(pos);
      }
      return { x: buf.length };
    },
  };
}
function fakeMic() {
  return synthMic(16000, breathNoise(16000, 0.12, 11));
}
function runSensor(mic: any, sec: number) {
  const b = new BtpBreathSensor();
  b.setMicTrack(mic);
  const dt = 1 / 30;
  let everBlowing = false;
  for (let t = 0; t < sec; t += dt) {
    b.update(dt, snap());
    if (b.blowing) everBlowing = true;
  }
  return { b, everBlowing };
}
function frameOf(gen: Gen, n = 256, off = 0) {
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = gen(off + i);
  return f;
}

// ---------------------------------------------------------------------------------------------
// Synthetic-frame DSP tests
// ---------------------------------------------------------------------------------------------
const { analyzeBreathFrame } = Shared;
const sbShared = require("../storyboard/ending-shared.js");

for (const sr of [16000, 44100, 48000]) {
  test(`DSP: broadband breath noise at ${sr} Hz is breath-like and the sensor completes`, () => {
    const gen = breathNoise(sr, 0.12, 21);
    const a = analyzeBreathFrame(frameOf(gen, 1024), 1024, sr);
    assert.equal(a.isBreathLike, true, JSON.stringify(a));
    const { b, everBlowing } = runSensor(synthMic(sr, gen), 3.5);
    assert.equal(b.micState, "ready");
    assert.equal(everBlowing, true);
    assert.equal(b.blowing, true);
    assert.ok(b.liveLevel > 0);
    assert.equal(b.completed, true);
  });
}

const rejects: [string, number, Gen][] = [
  ["voiced vowel (180 Hz + harmonics)", 16000, toneSum(16000, [180, 360, 540, 720, 900], 0.18)],
  ["voiced vowel at 48 kHz", 48000, toneSum(48000, [180, 360, 540, 720, 900], 0.18)],
  ["440 Hz pure sine", 16000, toneSum(16000, [440], 0.18)],
  ["sibilant sss/shh 3500-7000 Hz", 16000, bandNoise(16000, 3500, 7000, 0.18, 5)],
  ["sibilant sss/shh at 48 kHz", 48000, bandNoise(48000, 3500, 7000, 0.18, 5)],
];
for (const [name, sr, gen] of rejects) {
  test(`DSP: ${name} is rejected`, () => {
    const a = analyzeBreathFrame(frameOf(gen, 1024), 1024, sr);
    assert.equal(a.isBreathLike, false, JSON.stringify(a));
    const { b, everBlowing } = runSensor(synthMic(sr, gen), 3.5);
    assert.equal(everBlowing, false);
    assert.equal(b.blowing, false);
    assert.equal(b.completed, false);
  });
}

test("DSP: silence is never breath-like", () => {
  assert.equal(analyzeBreathFrame(new Float32Array(256), 256, 16000).isBreathLike, false);
});

test("sensor: 1 s adaptive calibration + onset/release hysteresis", () => {
  const sr = 16000;
  const dt = 256 / sr;
  const amb = bandNoise(sr, 100, 2000, 0.025, 3, 3000);
  const breath = breathNoise(sr, 0.2, 4);
  let pos = 0;
  let mode: "amb" | "breath" | "dip" | "silent" = "amb";
  const dip = bandNoise(sr, 150, 1500, 0.0, 4);
  const mic: any = {
    sampleRate: sr, maxFrameSize: 256, start() {}, stop() {},
    getAudioFrame(buf: Float32Array) {
      let g: Gen = amb;
      if (mode === "breath") g = breath;
      for (let i = 0; i < buf.length; i++, pos++) buf[i] = mode === "silent" ? 0 : g(pos);
      return { x: buf.length };
    },
  };
  void dip;
  const b = new BtpBreathSensor();
  b.setMicTrack(mic);
  let t = 0;
  let trig = false;
  const step = () => { b.update(dt, snap()); t += dt; if (b.blowing) trig = true; };
  while (t < 1.2) step();
  assert.equal(b.micState, "ready");
  assert.ok(Math.abs(b.noiseFloor - 0.025) < 0.012, "noiseFloor " + b.noiseFloor);
  assert.equal(trig, false, "ambient never triggers");
  // single-frame spike does not latch
  mode = "breath"; step(); mode = "amb";
  for (let i = 0; i < 20; i++) step();
  assert.equal(trig, false, "one frame does not latch");
  assert.equal(b.blowing, false);
  // sustained breath latches
  mode = "breath";
  for (let i = 0; i < 20; i++) step();
  assert.equal(b.blowing, true);
  // brief dip to ambient-level-but-above-release breath: a short silent gap inside grace holds
  mode = "silent"; step();
  mode = "breath";
  for (let i = 0; i < 5; i++) step();
  assert.equal(b.blowing, true, "holds across a brief dip");
  // release on silence
  mode = "silent";
  for (let i = 0; i < 80; i++) step();
  assert.equal(b.blowing, false, "releases on silence");
});

test("sensor: missing / throwing mic is surfaced, never swallowed", () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const m = new BtpBreathSensor();
    const seen: string[] = [];
    m.onMicStatus = (s, e) => seen.push(s + ":" + e);
    m.setListening(false);
    m.setListening(true);
    m.update(1 / 30, snap());
    assert.equal(m.micState, "missing");
    assert.ok(m.micError && m.micError.length > 0);
    assert.ok(seen.some((x) => x.startsWith("missing")));

    const s = new BtpBreathSensor();
    const seen2: string[] = [];
    s.onMicStatus = (st, e) => seen2.push(st + ":" + e);
    s.setMicTrack({ start() { throw new Error("denied"); }, getAudioFrame() { return { x: 0 }; } });
    s.update(1 / 30, snap());
    assert.equal(s.micState, "failed");
    assert.ok(s.micError && /denied/.test(s.micError));
    assert.ok(seen2.some((x) => x.startsWith("failed")));

    const g = new BtpBreathSensor();
    const seen3: string[] = [];
    g.onMicStatus = (st, e) => seen3.push(st + ":" + e);
    g.setMicTrack({ start() {}, stop() {}, getAudioFrame() { throw new Error("read boom"); } });
    g.update(1 / 30, snap());
    assert.equal(g.micState, "failed");
    assert.ok(g.micError && /read boom/.test(g.micError));
    assert.ok(seen3.some((x) => x.startsWith("failed")));
  } finally {
    console.warn = warn;
  }
});

test("storyboard DSP parity: accepts breath, rejects voiced tone, sibilant and silence at 48 kHz", () => {
  const sr = 48000;
  const f = (g: Gen) => frameOf(g, 256);
  assert.equal(sbShared.analyzeBreathFrame(f(breathNoise(sr, 0.12, 21)), 256, sr).isBreathLike, true);
  assert.equal(sbShared.analyzeBreathFrame(f(toneSum(sr, [180, 360, 540, 720, 900], 0.18)), 256, sr).isBreathLike, false);
  assert.equal(sbShared.analyzeBreathFrame(f(bandNoise(sr, 3500, 7000, 0.18, 5)), 256, sr).isBreathLike, false);
  assert.equal(sbShared.analyzeBreathFrame(new Float32Array(256), 256, sr).isBreathLike, false);
});
