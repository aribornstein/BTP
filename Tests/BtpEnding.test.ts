// Run: node --test Tests/BtpEnding.test.ts   (Node 22.6+ strips the TypeScript types)
// Endings framework: picker, director lifecycle, breath sensor, the Pipe ending end to end
// (headless: no Lens globals, so every scene helper returns null and only the logic runs),
// and the storyboard's pure pickNext.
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
const { BtpEndingPipe } = await import(base + "BtpEndingPipe.ts");
const { BtpBreathSensor, ENDING_IDS, v3 } = await import(base + "BtpEndingShared.ts");

const require = createRequire(import.meta.url);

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

test("pickNextEnding never repeats lastId, honours the override", () => {
  for (let i = 0; i < 100; i++) {
    const last = ENDING_IDS[i % ENDING_IDS.length];
    assert.notEqual(pickNextEnding(ENDING_IDS, last, Math.random), last);
  }
  assert.equal(pickNextEnding(["pipe"], "pipe", Math.random), "pipe", "a single ending may repeat");
  assert.equal(pickNextEnding(ENDING_IDS, "golconda", Math.random, "golconda"), "golconda");
  assert.notEqual(pickNextEnding(ENDING_IDS, "pipe", Math.random, "nonsense"), "pipe", "bad override is ignored");
});

test("the director persists the pick and respects the override", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per, overrideId: "pipe" });
  assert.deepEqual([...d.getRegisteredIds()].sort(), [...ENDING_IDS].sort());
  assert.equal(d.start(startParams(snap())), "pipe");
  assert.equal(per.last, "pipe");
  assert.equal(per.sets, 1);
  d.cancel();
  d.setDebugOverride("window");
  assert.equal(d.start(startParams(snap())), "window", "registered override is honoured");
  d.cancel();
});

test("director: start, phases, triggerCurrentAction, cancel", () => {
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [new BtpEndingPipe()] });
  assert.equal(d.isActive(), false);
  assert.equal(d.start(startParams(snap())), "pipe");
  assert.equal(d.isActive(), true);
  assert.equal(d.getCurrentId(), "pipe");
  assert.equal(d.getCurrentPhase(), "flight");
  d.update(1 / 60, snap());
  d.triggerCurrentAction();
  assert.equal(d.getCurrentPhase(), "blow");
  d.triggerCurrentAction();
  assert.equal(d.getCurrentPhase(), "smoke");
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

test("Pipe ending runs flight -> blow -> smoke -> credits -> choice headless", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per, overrideId: "pipe" });
  const log = { say: [] as string[], sounds: [] as string[], replay: 0, close: 0 };
  const input = snap();
  assert.equal(d.start(startParams(input, log)), "pipe");
  const seen: string[] = [];
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      d.update(1 / 30, input);
      const p = d.getCurrentPhase();
      if (p && seen[seen.length - 1] !== p) seen.push(p);
    }
  };
  step(30 * 5);
  assert.equal(d.getCurrentPhase(), "blow");
  // The sensor is owned by the director's context; drive it through the pinch fallback.
  const blowInput = snap({ pinching: true, pinchPoint: v3(0, -8, -18) });
  for (let i = 0; i < 30 * 3 && d.getCurrentPhase() === "blow"; i++) {
    d.update(1 / 30, blowInput);
    const p = d.getCurrentPhase();
    if (seen[seen.length - 1] !== p) seen.push(p);
  }
  step(30 * 4);
  assert.equal(d.isActive(), true);
  step(30 * 60);
  assert.deepEqual(seen, ["flight", "blow", "smoke", "credits", "choice"]);
  assert.equal(d.getCurrentPhase(), "choice");
  assert.ok(log.sounds.indexOf("complete") >= 0);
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

const ALL = ["pipe", "window", "golconda", "assembly", "inversion"];

test("all 5 endings are registered and in ENDING_IDS", () => {
  const d = createDefaultEndingDirector();
  assert.deepEqual([...d.getRegisteredIds()].sort(), [...ALL].sort());
  assert.deepEqual([...ENDING_IDS].sort(), [...ALL].sort());
});

for (const id of ALL) {
  test(`${id}: runs flight -> action -> resolution -> credits -> choice and cancels cleanly`, () => {
    const per = new MemPersistence();
    const d = createDefaultEndingDirector({ persistence: per, overrideId: id });
    const input = snap();
    assert.equal(d.start(startParams(input)), id);
    assert.equal(per.last, id);
    assert.equal(d.getCurrentPhase(), "flight");
    const seen: string[] = [];
    for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
      d.update(1 / 30, input);
      const p = d.getCurrentPhase();
      if (p && seen[seen.length - 1] !== p) seen.push(p);
      if (i % 15 === 14 && p !== "credits" && p !== "choice" && p !== "flight") d.triggerCurrentAction();
      if (i % 15 === 14 && p === "flight" && i > 30 * 20) d.triggerCurrentAction();
    }
    assert.equal(d.getCurrentPhase(), "choice", "reached choice; phases: " + seen.join(","));
    assert.equal(seen[0], "flight");
    assert.ok(seen.indexOf("credits") > 0 && seen.indexOf("credits") < seen.length - 1 + 1);
    assert.equal(d.isActive(), true);
    d.update(1 / 30, input);
    d.cancel();
    assert.equal(d.isActive(), false);
    assert.equal(d.getCurrentPhase(), "");
  });

  test(`${id}: cancel mid-flight and mid-action is clean and restartable`, () => {
    const d = createDefaultEndingDirector({ persistence: new MemPersistence(), overrideId: id });
    const input = snap();
    d.start(startParams(input));
    for (let i = 0; i < 10; i++) d.update(1 / 30, input);
    d.cancel();
    assert.equal(d.isActive(), false);
    d.start(startParams(input));
    d.triggerCurrentAction();
    for (let i = 0; i < 10; i++) d.update(1 / 30, input);
    d.cancel();
    assert.equal(d.isActive(), false);
  });
}

test("no-immediate-repeat persisted selection across all 5 ids over 100 iterations", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per });
  const seenIds = new Set<string>();
  let prev: string | null = null;
  for (let i = 0; i < 100; i++) {
    const id = d.start(startParams(snap()));
    assert.ok(ALL.includes(id));
    assert.notEqual(id, prev);
    seenIds.add(id);
    prev = id;
    d.cancel();
  }
  assert.equal(seenIds.size, 5);
});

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
  assert.deepEqual(registered.map((p) => p.id).sort(), [...ALL].sort());
  const { pickNext } = require("../storyboard/ending-director.js");
  for (let i = 0; i < 100; i++) assert.notEqual(pickNext(ALL, ALL[i % 5], null, Math.random), ALL[i % 5]);
});

// ---------------------------------------------------------------------------------------------
// Stage-3 audit regressions: Lens camera convention, bird visibility, choice hit-test, mic and
// scene teardown. Everything below builds its input the way BtpBook does on device.
// ---------------------------------------------------------------------------------------------

const Shared = await import(base + "BtpEndingShared.ts");
const { BtpEndingGolconda } = await import(base + "BtpEndingGolconda.ts");
const { BtpEndingInversion } = await import(base + "BtpEndingInversion.ts");
const { BtpEndingWindow } = await import(base + "BtpEndingWindow.ts");

const dot3 = (a: any, b: any) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub3 = (a: any, b: any) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const near3 = (a: any, b: any, eps = 1e-6) =>
  Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps;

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

test("Golconda: hero hat, apple and credits are in front of the player (Lens snapshot)", () => {
  const plugin = new BtpEndingGolconda();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const input = lensSnap();
  d.start(startParams(input));
  d.update(1 / 30, input);
  d.triggerCurrentAction(); // flight -> hush
  d.triggerCurrentAction(); // hush -> wait (builds the hero)
  assert.equal(d.getCurrentPhase(), "wait");
  const p = plugin as any;
  // "In front" = toward the book the player is looking at (independent of the snapshot's basis).
  const view = Shared.v3Norm(sub3(input.bookCenter, input.cameraPos));
  const ahead = (q: any) => dot3(sub3(q, input.cameraPos), view);
  assert.ok(ahead(p.heroPos) > 20, "hero hat is in front: " + ahead(p.heroPos));
  for (let i = 0; i < 10; i++) d.update(1 / 30, input);
  assert.ok(ahead(p.applePos) > 20, "apple is in front");
  const ci = p.creditsInput(d.getContext());
  assert.ok(ahead(ci.bookCenter) > 100, "credits anchor is ~150 cm ahead");
  d.cancel();
});

test("Inversion: the lamp-cord tassel hangs in front of the player (Lens snapshot)", () => {
  const plugin = new BtpEndingInversion();
  const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [plugin] });
  const input = lensSnap();
  d.start(startParams(input));
  const tassel = (plugin as any).tasselPoint(d.getContext());
  const view = Shared.v3Norm(sub3(input.bookCenter, input.cameraPos));
  assert.ok(dot3(sub3(tassel, input.cameraPos), view) > 20, "tassel is in front of the face");
  d.cancel();
});

for (const id of ALL) {
  test(`${id}: the bird is visible during its flight (Lens snapshot)`, () => {
    const d = createDefaultEndingDirector({ persistence: new MemPersistence(), overrideId: id });
    const input = lensSnap();
    assert.equal(d.start(startParams(input)), id);
    const bird = d.getContext()!.bird;
    assert.equal(bird.isVisible(), true, "visible as the ending starts");
    for (let i = 0; i < 20; i++) {
      d.update(1 / 30, input);
      assert.equal(d.getCurrentPhase(), "flight");
      assert.equal(bird.isVisible(), true, "visible on flight frame " + i);
    }
    // Endings that keep the bird on stage after the flight show it in later phases too.
    let laterVisible = false;
    for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
      d.update(1 / 30, input);
      const ph = d.getCurrentPhase();
      if (ph !== "flight" && ph !== "hush" && bird.isVisible()) laterVisible = true;
      if (i % 15 === 14 && ph !== "credits" && ph !== "choice") d.triggerCurrentAction();
    }
    assert.ok(laterVisible, "the bird comes back after the flight");
    d.cancel();
  });
}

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

for (const id of ALL) {
  test(`${id}: (mock scene) bird node enabled in flight; cancel destroys every ending object`, () => {
    withMockScene((all, parent) => {
      const d = createDefaultEndingDirector({ persistence: new MemPersistence(), overrideId: id });
      const input = lensSnap();
      const params = { ...startParams(input), parent };
      assert.equal(d.start(params as any), id);
      const birdNode = all.find((o) => o.name === "EndingBird") || null;
      assert.ok(birdNode, "bird rig was built");
      for (let i = 0; i < 10; i++) {
        d.update(1 / 30, input);
        assert.ok(shown(birdNode), "bird node (and its parents) enabled on flight frame " + i);
      }
      for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
        d.update(1 / 30, input);
        const ph = d.getCurrentPhase();
        if (i % 15 === 14 && ph !== "credits" && ph !== "choice") d.triggerCurrentAction();
      }
      assert.equal(d.getCurrentPhase(), "choice");
      assert.ok(all.length > 20, "built a scene: " + all.length);
      d.cancel();
      const leaked = all.filter((o) => alive(o)).map((o) => o.name);
      assert.deepEqual(leaked, [], "no live ending objects after cancel");
    });
  });
}

test("Window (mock scene): the sky backdrop quads stand up in the opening (W x 1 x H)", () => {
  withMockScene((all, parent) => {
    const d = new BtpEndingDirector({ persistence: new MemPersistence(), plugins: [new BtpEndingWindow()] });
    d.start({ ...startParams(lensSnap()), parent } as any);
    const sky = all.filter((o) => o.name === "SkyMid" || o.name === "SkyHorizon" || o.name === "SkyZenith");
    assert.equal(sky.length, 3);
    for (const q of sky) {
      const s = q.tr.local.scale;
      assert.equal(s.y, 1, q.name + " is flat along its own Y (the quad normal)");
      assert.ok(s.x === 38 && s.z > 10, q.name + " spans the opening: " + JSON.stringify(s));
      assert.ok(q.tr.local.rot, q.name + " is rotated upright");
    }
    d.cancel();
  });
});

function fakeMic() {
  return {
    starts: 0,
    stops: 0,
    maxFrameSize: 256,
    start() { this.starts++; },
    stop() { this.stops++; },
    getAudioFrame(buf: Float32Array) {
      for (let i = 0; i < buf.length; i++) buf[i] = i % 2 ? 0.3 : -0.3; // loud broadband: a blow
      return { x: buf.length };
    },
  };
}

for (const id of ALL.filter((x) => x !== "pipe")) {
  test(`${id}: never opens the microphone (no blow in this ending)`, () => {
    const mic = fakeMic();
    const d = createDefaultEndingDirector({ persistence: new MemPersistence(), overrideId: id });
    d.setMicTrack(mic);
    const input = lensSnap();
    d.start(startParams(input));
    for (let i = 0; i < 30 * 400 && d.getCurrentPhase() !== "choice"; i++) {
      d.update(1 / 30, input);
      const ph = d.getCurrentPhase();
      if (i % 15 === 14 && ph !== "credits" && ph !== "choice") d.triggerCurrentAction();
    }
    d.cancel();
    assert.equal(mic.starts, 0);
  });
}

test("pipe: the mic opens only for the blow, closes after it, and cancel mid-blow closes it", () => {
  const mic = fakeMic();
  const d = createDefaultEndingDirector({ persistence: new MemPersistence(), overrideId: "pipe" });
  d.setMicTrack(mic);
  const input = lensSnap();
  d.start(startParams(input));
  for (let i = 0; i < 30; i++) d.update(1 / 30, input);
  assert.equal(d.getCurrentPhase(), "flight");
  assert.equal(mic.starts, 0, "closed during the flight");
  d.triggerCurrentAction(); // -> blow
  assert.equal(d.getCurrentPhase(), "blow");
  for (let i = 0; i < 90 && d.getCurrentPhase() === "blow"; i++) d.update(1 / 30, input);
  assert.equal(mic.starts, 1, "opened for the blow");
  assert.equal(d.getCurrentPhase(), "smoke", "the (mic) blow completed");
  assert.equal(mic.stops, 1, "closed once the blow is done");
  assert.equal(d.getContext()!.breath.isMicOpen(), false);
  d.cancel();

  const mic2 = fakeMic();
  d.setMicTrack(mic2);
  d.start(startParams(input));
  d.triggerCurrentAction(); // -> blow
  d.update(1 / 30, input);
  assert.equal(mic2.starts, 1);
  d.cancel();
  assert.equal(mic2.stops, 1, "cancel mid-blow stops the microphone");
});

test("director: forceId replays the ending a reframe interrupted (even though it was last)", () => {
  const per = new MemPersistence();
  const d = createDefaultEndingDirector({ persistence: per });
  const first = d.start(startParams(lensSnap()));
  d.cancel();
  assert.equal(per.last, first);
  assert.equal(d.start({ ...startParams(lensSnap()), forceId: first } as any), first);
  d.cancel();
});
