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
