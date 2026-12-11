// Run: node --test Tests/BtpMusic.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as E from "../Assets/BookPages/Scripts/Btp/BtpEngine.ts";
import {
  GRAVITY_REVERSED, GRAVITY_WEIGHTLESS, MIRROR_AT, MUSIC_LOOPS, MUSIC_SOLVE, MUSIC_STEP, OTHER_ROOM, SOLVE_DUCK,
  glide, musicMix, solveDuck,
} from "../Assets/BookPages/Scripts/Btp/BtpMusic.ts";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
const mixOf = (level: E.Level, patch: object = {}) => {
  const s = { ...E.initial(level), ...patch } as E.SpreadState;
  return musicMix(level, s, E.derive(level, s));
};

test("the copied engine values are the engine's", () => {
  assert.equal(GRAVITY_WEIGHTLESS, E.GRAVITY_WEIGHTLESS);
  assert.equal(GRAVITY_REVERSED, E.GRAVITY_REVERSED);
  for (const m of E.MIRROR_SIGHTS) assert.equal(MIRROR_AT[m.sight], m.at);
});

test("every track has its file, and the book loads it under its ID", () => {
  const book = readFileSync(new URL("../Assets/BookPages/Scripts/Btp/BtpBook.ts", import.meta.url), "utf8");
  const ids = [...MUSIC_LOOPS.flat(), ...MUSIC_STEP, ...MUSIC_SOLVE];
  assert.equal(new Set(ids).size, 30);
  for (const id of ids) {
    const m = book.match(new RegExp('\\["' + id + '", \\(\\) => requireAsset\\("\\.\\./\\.\\./Music/([a-z0-9_]+\\.mp3)"\\)\\]'));
    assert.ok(m, "BtpBook loads " + id);
    assert.ok(existsSync(new URL("../Assets/BookPages/Music/" + m![1], import.meta.url)), m![1] + " exists");
  }
});

test("each spread's mix names exactly its own loops, all within 0..1", () => {
  for (const level of [0, 1, 2, 3, 4] as E.Level[]) {
    const mix = mixOf(level);
    assert.deepEqual(Object.keys(mix).sort(), [...MUSIC_LOOPS[level]].sort());
    for (const v of Object.values(mix)) assert.ok(v >= 0 && v <= 1, String(v));
  }
});

test("I: the nest crossfades the two cages; the freed bird sings; solved, both cages play", () => {
  const out = mixOf(0, { nest: 0 });
  const inn = mixOf(0, { nest: 1 });
  assert.ok(out["I-c"] > out["I-b"]);
  assert.ok(inn["I-b"] > inn["I-c"]);
  assert.equal(out["I-d"], 0);
  const solved = mixOf(0, { nest: 1, unlocked: true, door: 1, bird: "perched" });
  assert.equal(solved["I-b"], 1);
  assert.equal(solved["I-c"], 1);
  assert.ok(solved["I-d"] > 0);
});

test("II: the mirror's angle tunes in what it shows; the bird sounds backwards inside the glass", () => {
  const hat = mixOf(1, { mirror: MIRROR_AT.bowler });
  near(hat["II-b"], 0.9);
  assert.equal(hat["II-c"], 0);
  const stop = mixOf(1, { mirror: MIRROR_AT.stop });
  near(stop["II-c"], 0.9);
  assert.equal(stop["II-b"], 0);
  const glass = mixOf(1, { mirror: 0, bird: "mirror" });
  near(glass["II-d"], 0.9);
  assert.equal(glass["II-e"], 0);
});

test("III: frozen at first; the fire grows with the valve; the beam thaws the ice", () => {
  const start = mixOf(2);
  assert.equal(start["III-c"], 1);
  assert.equal(start["III-d"], 0);
  assert.ok(mixOf(2, { collar: 1, valve: 1 })["III-b"] > start["III-b"]);
  const aimed = mixOf(2, { collar: 1, valve: 1, shard: "placed", aim: 0.8 });
  assert.equal(aimed["III-d"], 1);
  assert.equal(aimed["III-c"], 0);
});

test("IV: the mirror's room plays its gravity, the other room under it; the clock waits for the solve", () => {
  const normal = mixOf(3, { gravity: E.GRAVITY_NORMAL });
  assert.deepEqual([normal["IV-a"], normal["IV-b"], normal["IV-c"]], [1, 0, OTHER_ROOM]);
  const floating = mixOf(3, { gravity: E.GRAVITY_WEIGHTLESS });
  assert.deepEqual([floating["IV-a"], floating["IV-b"], floating["IV-c"]], [0, 1, 0]);
  const upside = mixOf(3, { gravity: E.GRAVITY_REVERSED });
  assert.deepEqual([upside["IV-a"], upside["IV-b"], upside["IV-c"]], [OTHER_ROOM, 0, 1]);
  assert.equal(normal["IV-d"], 0);
  assert.ok(mixOf(3, { lit: true })["IV-d"] > 0);
});

test("V: the hour crossfades day and night; the lit lamp plays both", () => {
  const day = mixOf(4, { time: 0.2 });
  near(day["V-a"], 1);
  near(day["V-b"], 0);
  const night = mixOf(4, { time: 0.8 });
  near(night["V-a"], 0);
  near(night["V-b"], 1);
  assert.ok(night["V-c"] > 0);
  const end = mixOf(4, { time: 0.2, wedge: "placed", lamp: true });
  assert.equal(end["V-a"], 1);
  assert.equal(end["V-b"], 1);
});

test("layers glide to their targets, and the solve phrase dips the loops then lets them back", () => {
  let g = 0;
  for (let i = 0; i < 60; i++) g = glide(g, 1, 1 / 30);
  assert.ok(g > 0.9 && g <= 1);
  near(glide(0.4, 1, 0), 0.4);
  assert.equal(solveDuck(-1), 1);
  near(solveDuck(0), SOLVE_DUCK);
  assert.ok(solveDuck(5) > SOLVE_DUCK && solveDuck(5) < 1);
  assert.equal(solveDuck(10), 1);
});
