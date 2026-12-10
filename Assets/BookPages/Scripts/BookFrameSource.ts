/**
 * BookFrameSource — camera luma frames for the continuous book tracker.
 *
 * Primary path: a CameraModule streaming session (Y8 / luma, or RGBA) when the runtime offers
 * one. Fallback path: the camera Texture read through ProceduralTextureProvider, the same
 * approach BookPagesEdgeSnap proved. The fallback is taken when streaming is missing, throws, or
 * delivers no frame within `streamGraceSec`.
 *
 * Output: one reused downsampled Float32Array (luma 0..1, row 0 = top of the image), so there is
 * no per-frame typed-array churn. Polls faster than `maxFps` return null.
 *
 * Must not: import Node/DOM modules, or throw from a public method. All Lens APIs are reached
 * structurally and guarded, so Editor Preview / older OS without them just fall back.
 */
import type { FrameSourceAdapter, FrameSourceMode, GrayFrame } from "./BookTrackerTypes";

/** A raw streamed frame. `data` is Y8 (1 byte/px) or RGBA (4 bytes/px, via format or length). */
export type RawStreamFrame = {
  width: number;
  height: number;
  /** Test / legacy shape. */
  data?: Uint8Array | Uint8ClampedArray | null;
  /** CameraModule.Frame (SPECS): Y8 / Yuv420 bytes, luma plane first. */
  imageData?: Uint8Array | null;
  format?: string;
};

/** Structural view of a streaming session (createStreamingSession result). */
export type StreamingSessionLike = {
  onFrame?: { add(cb: (f: RawStreamFrame) => void): unknown };
  onNewFrame?: { add(cb: (f: RawStreamFrame) => void): unknown };
  start?(): void;
  stop?(): void;
};

/** Structural view of CameraModule. */
export type CameraModuleLike = {
  createStreamingSession?: (request?: unknown) => StreamingSessionLike | null | undefined;
  createCameraRequest?: () => any;
  CameraId?: Record<string, unknown>;
};

/** RGBA readback of a texture (top row first), or null. Injectable for tests. */
export type TextureReadFn = (tex: unknown, reuse: Uint8Array | null) => TexturePixels | null;
export type TexturePixels = { width: number; height: number; pixels: Uint8Array };

export type BookFrameSourceOptions = {
  /** Max frames handed out per second. Default 15. */
  maxFps?: number;
  /** Output width in px (aspect preserved, never upscaled). Default 192. */
  targetWidth?: number;
  /** Seconds without a streamed frame (from the first poll) before falling back. Default 1.0. */
  streamGraceSec?: number;
  /** Camera texture for the fallback path. */
  cameraTexture?: unknown;
  /** Supplies CameraModule; default `require("LensStudio:CameraModule")`, guarded. */
  getCameraModule?: () => CameraModuleLike | null | undefined;
  /** Texture readback; default ProceduralTextureProvider. */
  readTexture?: TextureReadFn;
  /** Optional log sink. */
  log?: (msg: string) => void;
  /**
   * Full-scale value of the output luma: 1 (default, 0..1) or 255 (0..255, what LocalBookEdges
   * is tuned for: saves the consumer a rescaling pass). Stamped on each frame as `lumaMax`.
   */
  lumaScale?: number;
};

const LOG_PREFIX = "[BookFrameSource] ";

export class BookFrameSource implements FrameSourceAdapter {
  private maxFps: number;
  private targetWidth: number;
  private streamGraceSec: number;
  private cameraTexture: unknown;
  private getCameraModule: () => CameraModuleLike | null | undefined;
  private readTexture: TextureReadFn;
  private log: (msg: string) => void;
  private lumaScale: number;

  private running = false;
  private session: StreamingSessionLike | null = null;
  private latestRaw: RawStreamFrame | null = null;
  private streamStartSec = -1;
  /** When the last readable streamed frame was handed out. */
  private lastStreamSec = -Infinity;
  private lastEmitSec = -Infinity;
  private texturePixels: Uint8Array | null = null;
  private newFrame = false;
  private gateOnNewFrame = false;
  private gray: Float32Array = new Float32Array(0);
  private frame: GrayFrame = { gray: this.gray, width: 0, height: 0, timestampSec: 0, source: "texture" };

  constructor(options?: BookFrameSourceOptions) {
    const o = options || {};
    this.maxFps = o.maxFps && o.maxFps > 0 ? o.maxFps : 15;
    this.targetWidth = Math.max(8, Math.floor(o.targetWidth || 192));
    this.streamGraceSec = o.streamGraceSec !== undefined ? o.streamGraceSec : 1.0;
    this.cameraTexture = o.cameraTexture || null;
    this.getCameraModule = o.getCameraModule || defaultGetCameraModule;
    this.readTexture = o.readTexture || defaultReadTexture;
    this.log = o.log || (() => {});
    this.lumaScale = o.lumaScale === 255 ? 255 : 1;
    this.frame.lumaMax = this.lumaScale;
  }

  setCameraTexture(tex: unknown): void {
    this.cameraTexture = tex || null;
  }

  /**
   * Call from the camera texture's onNewFrame. Once called, the texture fallback only reads (an
   * expensive GPU readback) when a new camera frame has arrived since the last read.
   */
  notifyNewFrame(): void {
    this.newFrame = true;
    this.gateOnNewFrame = true;
  }

  setMaxFps(fps: number): void {
    if (fps > 0) this.maxFps = fps;
  }

  getMaxFps(): number {
    return this.maxFps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.latestRaw = null;
    this.streamStartSec = -1;
    this.lastStreamSec = -Infinity;
    this.lastEmitSec = -Infinity;
    this.session = this.openStreaming();
  }

  stop(): void {
    const s = this.session;
    this.session = null;
    this.running = false;
    this.latestRaw = null;
    if (s && typeof s.stop === "function") {
      try {
        s.stop();
      } catch (e) {
        this.log(LOG_PREFIX + "stop failed: " + e);
      }
    }
  }

  getMode(): FrameSourceMode | "idle" {
    if (!this.running) return "idle";
    return this.session ? "streaming" : "texture";
  }

  pollFrame(nowSec: number): GrayFrame | null {
    try {
      if (!this.running) return null;
      if (nowSec - this.lastEmitSec < 1 / this.maxFps - 1e-9) return null;
      if (this.session) {
        if (this.streamStartSec < 0) this.streamStartSec = nowSec;
        const raw = this.latestRaw;
        if (raw) {
          this.latestRaw = null;
          if (this.fromRaw(raw, nowSec)) {
            this.lastStreamSec = nowSec;
            this.lastEmitSec = nowSec;
            return this.frame;
          }
        }
        // Frames that arrive but cannot be read count as no frames: fall back all the same.
        // The grace runs from the first poll, then from the last readable frame.
        if (nowSec - Math.max(this.streamStartSec, this.lastStreamSec) <= this.streamGraceSec) return null;
        this.log(LOG_PREFIX + "no readable streamed frames, falling back to texture");
        this.closeSession();
      }
      if (this.fromTexture(nowSec)) {
        this.lastEmitSec = nowSec;
        return this.frame;
      }
    } catch (e) {
      this.log(LOG_PREFIX + "poll failed: " + e);
    }
    return null;
  }

  // ---------------------------------------------------------------- streaming

  private openStreaming(): StreamingSessionLike | null {
    try {
      const cm = this.getCameraModule();
      if (!cm || typeof cm.createStreamingSession !== "function") return null;
      // createCameraRequest / CameraId may be static members of the CameraModule class.
      const holder: CameraModuleLike = cm.createCameraRequest ? cm : ((cm as any).CameraModule || cm);
      let request: unknown = undefined;
      if (typeof holder.createCameraRequest === "function") {
        request = holder.createCameraRequest();
        const ids = holder.CameraId || cm.CameraId;
        // Default_Color only: it is the camera BookPagesEdgeSnap maps image points through.
        const id = ids && ids["Default_Color"];
        if (request && id) (request as any).cameraId = id;
      }
      const session = cm.createStreamingSession(request);
      if (!session) return null;
      const evt = session.onFrame || session.onNewFrame;
      if (!evt || typeof evt.add !== "function") return null;
      evt.add((f: RawStreamFrame) => {
        this.latestRaw = f;
      });
      if (typeof session.start === "function") session.start();
      return session;
    } catch (e) {
      this.log(LOG_PREFIX + "streaming unavailable: " + e);
      return null;
    }
  }

  private closeSession(): void {
    const s = this.session;
    this.session = null;
    this.latestRaw = null;
    if (s && typeof s.stop === "function") {
      try {
        s.stop();
      } catch (e) {
        // already failing; ignore
      }
    }
  }

  private fromRaw(raw: RawStreamFrame, nowSec: number): boolean {
    const w = raw.width | 0;
    const h = raw.height | 0;
    let data: Uint8Array | Uint8ClampedArray | null | undefined = raw.data;
    if (!data) {
      try {
        data = raw.imageData; // CameraModule.Frame: created on first access, may be null
      } catch (e) {
        data = null;
      }
    }
    if (w <= 0 || h <= 0 || !data) return false;
    const rgba = raw.format ? /rgb/i.test(raw.format) : data.length >= w * h * 4;
    const bpp = rgba ? 4 : 1;
    if (data.length < w * h * bpp) return false;
    this.downsample(data, w, h, bpp, false);
    this.finishFrame(nowSec, "streaming");
    return true;
  }

  // ---------------------------------------------------------------- texture fallback

  private fromTexture(nowSec: number): boolean {
    if (!this.cameraTexture) return false;
    if (this.gateOnNewFrame && !this.newFrame) return false;
    const img = this.readTexture(this.cameraTexture, this.texturePixels);
    if (!img || img.width <= 0 || img.height <= 0) return false;
    this.newFrame = false;
    this.texturePixels = img.pixels;
    // Procedural texture rows run upward, so flip to a top-first image.
    this.downsample(img.pixels, img.width, img.height, 4, true);
    this.finishFrame(nowSec, "texture");
    return true;
  }

  // ---------------------------------------------------------------- shared

  /** Box-average `src` into the reused gray buffer, luma 0..lumaScale. */
  private downsample(src: ArrayLike<number>, w: number, h: number, bpp: number, flipY: boolean): void {
    const ow = Math.min(this.targetWidth, w);
    const oh = Math.max(1, Math.round((ow * h) / w));
    if (this.gray.length !== ow * oh) this.gray = new Float32Array(ow * oh);
    this.frame.gray = this.gray;
    this.frame.width = ow;
    this.frame.height = oh;
    const out = this.gray;
    // One divide folds the box size, the byte range and the output scale together.
    const norm = this.lumaScale === 255 ? 1 : 255;
    for (let j = 0; j < oh; j++) {
      const y0 = Math.floor((j * h) / oh);
      const y1 = Math.max(y0 + 1, Math.floor(((j + 1) * h) / oh));
      for (let i = 0; i < ow; i++) {
        const x0 = Math.floor((i * w) / ow);
        const x1 = Math.max(x0 + 1, Math.floor(((i + 1) * w) / ow));
        let sum = 0;
        for (let y = y0; y < y1; y++) {
          const sy = flipY ? h - 1 - y : y;
          for (let x = x0; x < x1; x++) {
            const o = (sy * w + x) * bpp;
            sum += bpp === 1 ? src[o] : 0.2126 * src[o] + 0.7152 * src[o + 1] + 0.0722 * src[o + 2];
          }
        }
        out[j * ow + i] = sum / ((y1 - y0) * (x1 - x0) * norm);
      }
    }
  }

  private finishFrame(nowSec: number, source: FrameSourceMode): void {
    this.frame.timestampSec = nowSec;
    this.frame.source = source;
  }
}

function defaultGetCameraModule(): CameraModuleLike | null {
  try {
    if (typeof require !== "function") return null;
    return (require as any)("LensStudio:CameraModule") || null;
  } catch (e) {
    return null;
  }
}

/** The BookPagesEdgeSnap PixelReader approach: readable copy of the texture, getPixels. */
function defaultReadTexture(tex: unknown, reuse: Uint8Array | null): TexturePixels | null {
  const ptp = (typeof ProceduralTextureProvider !== "undefined" ? (ProceduralTextureProvider as any) : (globalThis as any).ProceduralTextureProvider);
  if (!ptp || typeof ptp.createFromTexture !== "function") return null;
  const readable = ptp.createFromTexture(tex);
  const width = readable.getWidth();
  const height = readable.getHeight();
  const pixels = reuse && reuse.length === width * height * 4 ? reuse : new Uint8Array(width * height * 4);
  readable.control.getPixels(0, 0, width, height, pixels);
  return { width, height, pixels };
}
