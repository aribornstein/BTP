// BookFrameSource: streaming path, texture fallback, throttling, cleanup.
// Run from the repo root: node --test Tests/BookFrameSource.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const { BookFrameSource } = await import("../Assets/BookPages/Scripts/BookFrameSource.ts");

function mockModule() {
  const m = { handlers: [], started: 0, stopped: 0 };
  m.module = {
    createStreamingSession: () => ({
      onFrame: { add: (cb) => m.handlers.push(cb) },
      start: () => m.started++,
      stop: () => m.stopped++,
    }),
  };
  m.push = (f) => m.handlers.forEach((h) => h(f));
  return m;
}

function y8(w, h, fill) {
  return { width: w, height: h, format: "Y8", data: new Uint8Array(w * h).fill(fill) };
}

/** RGBA readback mock: bottom row (stored first) white, others black. */
function textureReader(w, h) {
  let calls = 0;
  const fn = (tex, reuse) => {
    calls++;
    const pixels = reuse || new Uint8Array(w * h * 4);
    pixels.fill(0);
    for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) pixels[x * 4 + c] = 255;
    return { width: w, height: h, pixels };
  };
  fn.calls = () => calls;
  return fn;
}

test("streaming Y8 gives normalized frame and reuses the buffer", () => {
  const m = mockModule();
  const src = new BookFrameSource({ getCameraModule: () => m.module, targetWidth: 16, maxFps: 10 });
  src.start();
  assert.equal(src.getMode(), "streaming");
  assert.equal(m.started, 1);
  m.push(y8(64, 32, 255));
  const a = src.pollFrame(1);
  assert.equal(a.source, "streaming");
  assert.equal(a.width, 16);
  assert.equal(a.height, 8);
  assert.equal(a.gray.length, 128);
  for (const v of a.gray) assert.equal(v, 1);
  const buf = a.gray;
  m.push(y8(64, 32, 51));
  const b = src.pollFrame(2);
  assert.equal(b.gray, buf);
  assert.ok(Math.abs(b.gray[0] - 0.2) < 1e-6);
  assert.equal(b.timestampSec, 2);
});

test("streaming RGBA is converted to luma", () => {
  const m = mockModule();
  const src = new BookFrameSource({ getCameraModule: () => m.module, targetWidth: 4 });
  src.start();
  const data = new Uint8Array(4 * 4 * 4).fill(255);
  m.push({ width: 4, height: 4, format: "RGBA", data });
  const f = src.pollFrame(0);
  assert.ok(Math.abs(f.gray[0] - 1) < 1e-5);
});

test("missing CameraModule falls back to texture without errors", () => {
  const read = textureReader(8, 4);
  const src = new BookFrameSource({ getCameraModule: () => null, readTexture: read, cameraTexture: {}, targetWidth: 8 });
  src.start();
  assert.equal(src.getMode(), "texture");
  const f = src.pollFrame(0);
  assert.equal(f.source, "texture");
  // procedural rows run upward: stored-first (white) row is the image bottom
  assert.equal(f.gray[0], 0);
  assert.ok(Math.abs(f.gray[3 * 8] - 1) < 1e-5);
});

test("throwing CameraModule falls back with 0 uncaught errors", () => {
  const read = textureReader(8, 4);
  for (const getCameraModule of [
    () => { throw new Error("boom"); },
    () => ({ createStreamingSession: () => { throw new Error("no session"); } }),
  ]) {
    const src = new BookFrameSource({ getCameraModule, readTexture: read, cameraTexture: {} });
    assert.doesNotThrow(() => src.start());
    assert.equal(src.pollFrame(0).source, "texture");
  }
});

test("streaming with no frames falls back after grace", () => {
  const m = mockModule();
  const read = textureReader(8, 4);
  const src = new BookFrameSource({ getCameraModule: () => m.module, readTexture: read, cameraTexture: {}, streamGraceSec: 0.5, maxFps: 100 });
  src.start();
  assert.equal(src.pollFrame(0), null);
  assert.equal(src.pollFrame(0.4), null);
  assert.equal(src.getMode(), "streaming");
  const f = src.pollFrame(0.6);
  assert.equal(f.source, "texture");
  assert.equal(src.getMode(), "texture");
  assert.equal(m.stopped, 1);
});

test("setCameraTexture enables the fallback later; throwing reader is contained", () => {
  const read = textureReader(8, 4);
  const src = new BookFrameSource({ getCameraModule: () => null, readTexture: read });
  src.start();
  assert.equal(src.pollFrame(0), null);
  src.setCameraTexture({});
  assert.equal(src.pollFrame(1).source, "texture");
  const bad = new BookFrameSource({ getCameraModule: () => null, cameraTexture: {}, readTexture: () => { throw new Error("x"); } });
  bad.start();
  assert.equal(bad.pollFrame(0), null);
});

test("FPS throttling drops fast polls", () => {
  const m = mockModule();
  const src = new BookFrameSource({ getCameraModule: () => m.module, maxFps: 10, targetWidth: 8 });
  src.start();
  m.push(y8(8, 8, 10));
  assert.ok(src.pollFrame(1.0));
  m.push(y8(8, 8, 10));
  assert.equal(src.pollFrame(1.05), null);
  assert.ok(src.pollFrame(1.1));
  // texture path throttles before reading
  const read = textureReader(8, 4);
  const t = new BookFrameSource({ getCameraModule: () => null, readTexture: read, cameraTexture: {}, maxFps: 5 });
  t.start();
  assert.ok(t.pollFrame(0));
  assert.equal(t.pollFrame(0.1), null);
  assert.equal(read.calls(), 1);
  assert.ok(t.pollFrame(0.2));
});

test("stop cleans up the session", () => {
  const m = mockModule();
  const src = new BookFrameSource({ getCameraModule: () => m.module });
  src.start();
  src.stop();
  assert.equal(m.stopped, 1);
  assert.equal(src.getMode(), "idle");
  m.push(y8(8, 8, 1));
  assert.equal(src.pollFrame(5), null);
  assert.doesNotThrow(() => src.stop());
  assert.equal(m.stopped, 1);
});

const { BookFrameSource: HeadSource } = await import("./reference/edgesnap-head/BookFrameSource.ts");

test("lumaScale 255 = HEAD's 0..1 output x 255 (what EdgeSnap used to rescale), stamped lumaMax", () => {
  const w = 37, h = 29, px = new Uint8Array(w * h * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * 97 + (i >> 5) * 13) & 255;
  const read = () => ({ width: w, height: h, pixels: px });
  const mk = (C, o) => { const s = new C({ targetWidth: 16, cameraTexture: {}, getCameraModule: () => null, readTexture: read, ...o }); s.start(); return s.pollFrame(1); };
  const head = mk(HeadSource, {}), unit = mk(BookFrameSource, {}), byte = mk(BookFrameSource, { lumaScale: 255 });
  assert.deepEqual(Array.from(unit.gray), Array.from(head.gray), "default output unchanged");
  assert.equal(unit.lumaMax, 1);
  assert.equal(byte.lumaMax, 255);
  for (let i = 0; i < head.gray.length; i++) assert.ok(Math.abs(byte.gray[i] - Math.fround(head.gray[i] * 255)) < 1e-3, `px ${i}`);
});

test("SPECS CameraModule.Frame shape (imageData, Y8) is read", () => {
  const m = mockModule();
  const src = new BookFrameSource({ getCameraModule: () => m.module, targetWidth: 8 });
  src.start();
  m.push({ width: 8, height: 4, imageData: new Uint8Array(32).fill(51) });
  const f = src.pollFrame(0);
  assert.ok(f && f.source === "streaming");
  assert.ok(Math.abs(f.gray[0] - .2) < 1e-6);
});

test("streamed frames that cannot be read do not block the texture fallback", () => {
  const m = mockModule();
  const tex = textureReader(8, 8);
  const src = new BookFrameSource({ getCameraModule: () => m.module, cameraTexture: {}, readTexture: tex, streamGraceSec: 1, maxFps: 1000 });
  src.start();
  let f = null;
  for (let k = 0; k < 40 && !f; k++) { m.push({ width: 8, height: 8, imageData: null }); f = src.pollFrame(k * .05); }
  assert.ok(f, "fell back");
  assert.equal(f.source, "texture");
  assert.equal(src.getMode(), "texture");
});

test("setMaxFps changes the throttle; getMaxFps reports it", () => {
  const src = new BookFrameSource({ maxFps: 30, cameraTexture: {}, getCameraModule: () => null, readTexture: textureReader(8, 8) });
  src.start();
  src.setMaxFps(5);
  assert.equal(src.getMaxFps(), 5);
  let n = 0;
  for (let k = 0; k < 60; k++) if (src.pollFrame(k / 30)) n++;
  assert.ok(n >= 9 && n <= 11, `5 Hz over 2 s (${n})`);
});
