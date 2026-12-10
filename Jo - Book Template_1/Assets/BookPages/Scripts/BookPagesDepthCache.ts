/**
 * BookPagesDepthCache — depth + color snapshot helper for the Book Pages experience.
 *
 * Owns: the CameraModule color request (live Texture + onNewFrame registration), the
 * DepthModule DepthFrameSession, a short rolling color-frame history used to pair depth
 * frames with color frames (device only), and a map of frozen snapshots
 * {color texture, depth pair, camera world transform} keyed by an incrementing id.
 * Back-projects a normalized (top-left origin) snapshot image point to a world position
 * plus surface normal, falling back to a fixed-distance camera ray when depth is absent.
 *
 * Expects: the scene Camera component (may be null) at construction; start() to be called
 * from the owning component's OnStartEvent.
 *
 * Must not: create UI, create or modify SceneObjects, require assets, or throw from any
 * public method. Adapted from the specs-depth DepthCache reference pattern.
 *
 * Follows the specs-depth Depth Cache pattern (3x3 median depth, deep-copied depth frame
 * and pose, color UV -> depth UV remap through the color and depth device cameras).
 */

import { BookPagesWorldHit, BOOK_PAGES_FALLBACK_DISTANCE_CM } from "./BookPagesSceneContracts";

const LOG_PREFIX = "[BookPagesDepthCache]";
const HISTORY_MAX = 5;
const NORMAL_OFFSET_PX = 6;
const RAY_DISTANCE_CM = 100.0;
/** Edge finding samples a 144-wide grid; a small camera frame keeps each pixel read cheap. */
const COLOR_SMALLER_DIMENSION = 360;

class BookPagesColorFrame {
  constructor(public texture: Texture, public timestampSeconds: number) {}
}

class BookPagesDepthPair {
  constructor(
    public colorFrame: BookPagesColorFrame,
    public depthData: Float32Array,
    public depthCamera: DeviceCamera,
    public depthTimestampSeconds: number,
    public depthPose: mat4
  ) {}
}

interface BookPagesSnapshot {
  colorTexture: Texture | null;
  pair: BookPagesDepthPair | null;
  cameraWorld: mat4 | null;
}

export class BookPagesDepthCache {
  private camera: Camera | null;
  private cameraTransform: Transform | null = null;

  private cameraModule: CameraModule | null = null;
  private depthModule: DepthModule | null = null;
  private depthSession: DepthFrameSession | null = null;
  private depthRegistration: EventRegistration | null = null;

  private camTexture: Texture | null = null;
  private camProvider: CameraTextureProvider | null = null;
  private colorRegistration: EventRegistration | null = null;
  private colorDeviceCamera: DeviceCamera | null = null;

  private isEditor = false;
  private started = false;
  private colorReady = false;
  private firstDepthLogged = false;
  private depthUnavailableLogged = false;

  private history: BookPagesColorFrame[] = [];
  private latestPair: BookPagesDepthPair | null = null;

  private nextId = 1;
  private snapshots: Map<number, BookPagesSnapshot> = new Map();

  constructor(camera: Camera | null) {
    this.camera = camera ? camera : null;
    try {
      this.cameraTransform = this.camera ? this.camera.getTransform() : null;
    } catch (e) {
      this.cameraTransform = null;
      print(LOG_PREFIX + " could not read camera transform: " + e);
    }
  }

  /** Start color + depth streams. Called from Main's OnStartEvent. Never throws. */
  start(): void {
    if (this.started) return;
    this.started = true;
    try {
      this.isEditor = global.deviceInfoSystem.isEditor();
    } catch (e) {
      this.isEditor = false;
    }
    this.startColor();
    this.startDepth();
  }

  /** Remove frame registrations and stop the depth session. */
  stop(): void {
    try {
      if (this.camProvider && this.colorRegistration) {
        this.camProvider.onNewFrame.remove(this.colorRegistration);
      }
    } catch (e) {
      print(LOG_PREFIX + " stop color error: " + e);
    }
    this.colorRegistration = null;

    this.stopDepthTracking();
    this.camTexture = null;
    this.camProvider = null;
    this.colorReady = false;
    this.started = false;
  }

  stopDepthTracking():void {
    try {
      if (this.depthSession) {
        if (this.depthRegistration) this.depthSession.onNewFrame.remove(this.depthRegistration);
        this.depthSession.stop();
      }
    } catch (e) {
      print(LOG_PREFIX + " stop depth error: " + e);
    }
    this.depthRegistration = null;
    this.depthSession = null;
    this.latestPair = null;
    this.history.length = 0;
  }

  isColorReady(): boolean {
    return this.colorReady;
  }

  isDepthAvailable(): boolean {
    return this.latestPair !== null;
  }

  /** Freeze the latest color (+ depth pair if any) and camera pose. Null if no color yet. */
  snapshot(): number | null {
    try {
      if (!this.colorReady || !this.camTexture) return null;

      const pair = this.latestPair;
      let colorTexture: Texture | null = null;
      if (pair) {
        colorTexture = pair.colorFrame.texture;
      } else {
        colorTexture = this.camTexture.copyFrame();
      }

      let cameraWorld: mat4 | null = null;
      if (this.cameraTransform) {
        cameraWorld = BookPagesDepthCache.copyMat4(this.cameraTransform.getWorldTransform());
      }

      const id = this.nextId++;
      this.snapshots.set(id, { colorTexture: colorTexture, pair: pair, cameraWorld: cameraWorld });
      return id;
    } catch (e) {
      print(LOG_PREFIX + " snapshot error: " + e);
      return null;
    }
  }

  getSnapshotTexture(id: number): Texture | null {
    try {
      const snap = this.snapshots.get(id);
      return snap ? snap.colorTexture : null;
    } catch (e) {
      print(LOG_PREFIX + " getSnapshotTexture error: " + e);
      return null;
    }
  }

  /** uv normalized 0..1, origin top-left of the snapshot image. */
  backProject(id: number, uv: vec2): BookPagesWorldHit | null {
    try {
      const snap = this.snapshots.get(id);
      if (!snap) return null;

      if (snap.pair && this.colorDeviceCamera) {
        const hit = this.backProjectDepth(snap.pair, uv);
        if (hit) return hit;
      }
      return this.backProjectFallback(snap, uv);
    } catch (e) {
      print(LOG_PREFIX + " backProject error: " + e);
      return null;
    }
  }

  /** Project a world-space crop into the same captured color frame used for detection. */
  worldToColorUv(id:number, world:vec3):vec2|null {
    const snapshot=this.snapshots.get(id);
    if(!snapshot)return null;
    if(snapshot.pair&&this.colorDeviceCamera){
      return this.colorDeviceCamera.project(snapshot.pair.depthPose.inverse().multiplyPoint(world));
    }
    if(!this.camera||!this.cameraTransform||!snapshot.cameraWorld)return null;
    const before=snapshot.cameraWorld.inverse().multiplyPoint(world);
    const now=this.cameraTransform.getWorldTransform().multiplyPoint(before);
    return this.camera.worldSpaceToScreenSpace(now);
  }

  dispose(id: number): void {
    try {
      this.snapshots.delete(id);
    } catch (e) {
      print(LOG_PREFIX + " dispose error: " + e);
    }
  }

  // ---------------------------------------------------------------- streams

  private startColor(): void {
    try {
      this.cameraModule = require("LensStudio:CameraModule") as CameraModule;
      const request = CameraModule.createCameraRequest();
      request.cameraId = this.isEditor ? CameraModule.CameraId.Default_Color : CameraModule.CameraId.Left_Color;
      if (!this.isEditor) {
        try {
          request.imageSmallerDimension = COLOR_SMALLER_DIMENSION;
        } catch (e) {
          print(LOG_PREFIX + " small camera frame unavailable: " + e);
        }
      }
      this.camTexture = this.cameraModule.requestCamera(request);
      this.camProvider = this.camTexture.control as CameraTextureProvider;
      this.colorRegistration = this.camProvider.onNewFrame.add((frame: CameraFrame) => this.onColorFrame(frame));
    } catch (e) {
      print(LOG_PREFIX + " camera request failed: " + e);
    }

    try {
      this.colorDeviceCamera = global.deviceInfoSystem.getTrackingCameraForId(CameraModule.CameraId.Left_Color);
    } catch (e) {
      this.colorDeviceCamera = null;
    }
  }

  private onColorFrame(frame: CameraFrame): void {
    this.colorReady = true;
    if (this.isEditor || !this.camTexture || !this.depthSession) return;
    try {
      this.history.push(new BookPagesColorFrame(this.camTexture.copyFrame(), frame.timestampSeconds));
      if (this.history.length > HISTORY_MAX) this.history.shift();
    } catch (e) {
      // keep per-frame path quiet
    }
  }

  private startDepth(): void {
    try {
      this.depthModule = require("LensStudio:DepthModule") as DepthModule;
      if (!this.depthModule) {
        this.logDepthUnavailable("module not returned");
        return;
      }
      this.depthSession = this.depthModule.createDepthFrameSession();
      this.depthRegistration = this.depthSession.onNewFrame.add((data: DepthFrameData) => this.onDepthFrame(data));
      this.depthSession.start();
    } catch (e) {
      this.depthSession = null;
      this.depthRegistration = null;
      this.logDepthUnavailable("" + e);
    }
  }

  private logDepthUnavailable(reason: string): void {
    if (this.depthUnavailableLogged) return;
    this.depthUnavailableLogged = true;
    print(LOG_PREFIX + " depth unavailable: " + reason);
  }

  private onDepthFrame(data: DepthFrameData): void {
    try {
      const closest = this.findClosestColorFrame(data.timestampSeconds);
      if (!closest) return;
      const pose = data.toWorldTrackingOriginFromDeviceRef;
      // Deep-copy: the runtime reuses the depth buffer and pose matrix.
      this.latestPair = new BookPagesDepthPair(
        closest,
        data.depthFrame.slice(),
        data.deviceCamera,
        data.timestampSeconds,
        mat4.fromColumns(pose.column0, pose.column1, pose.column2, pose.column3)
      );
      if (!this.firstDepthLogged) {
        this.firstDepthLogged = true;
        print(LOG_PREFIX + " first depth frame received");
      }
    } catch (e) {
      // keep per-frame path quiet
    }
  }

  private findClosestColorFrame(timestamp: number, maxOffset = 0.001): BookPagesColorFrame | null {
    const n = this.history.length;
    if (n === 0) return null;
    let best = this.history[0];
    let bestDelta = Math.abs(best.timestampSeconds - timestamp);
    for (let i = 1; i < n; i++) {
      const d = Math.abs(this.history[i].timestampSeconds - timestamp);
      if (d < bestDelta) {
        best = this.history[i];
        bestDelta = d;
      }
    }
    return bestDelta <= maxOffset ? best : this.history[n - 1];
  }

  // ---------------------------------------------------------------- projection

  private backProjectDepth(pair: BookPagesDepthPair, uv: vec2): BookPagesWorldHit | null {
    const colorCam = this.colorDeviceCamera;
    if (!colorCam) return null;
    const depthCam = pair.depthCamera;

    const pointInCam = colorCam.unproject(uv, RAY_DISTANCE_CM);
    const depthUv = depthCam.project(pointInCam);
    if (!BookPagesDepthCache.inImage(depthUv)) return null;

    const res = depthCam.resolution;
    const w = res.x;
    const h = res.y;
    const px = Math.floor(depthUv.x * w);
    const py = Math.floor(depthUv.y * h);

    const p = this.samplePoint(pair, px, py);
    if (!p) return null;

    let pX = this.samplePoint(pair, px + NORMAL_OFFSET_PX, py);
    let signX = 1;
    if (!pX) {
      pX = this.samplePoint(pair, px - NORMAL_OFFSET_PX, py);
      signX = -1;
    }
    let pY = this.samplePoint(pair, px, py + NORMAL_OFFSET_PX);
    let signY = 1;
    if (!pY) {
      pY = this.samplePoint(pair, px, py - NORMAL_OFFSET_PX);
      signY = -1;
    }

    let normal = vec3.up();
    if (pX && pY) {
      const dx = pX.sub(p).uniformScale(signX);
      const dy = pY.sub(p).uniformScale(signY);
      const c = dx.cross(dy);
      if (c.length >= 1e-4) {
        normal = c.normalize();
        const camPos = pair.depthPose.multiplyPoint(vec3.zero());
        if (normal.dot(camPos.sub(p)) < 0) normal = normal.uniformScale(-1);
      }
    }

    return { position: p, normal: normal, fromDepth: true };
  }

  /** World point for a depth pixel (median 3x3), or null when out of range / invalid. */
  private samplePoint(pair: BookPagesDepthPair, x: number, y: number): vec3 | null {
    const res = pair.depthCamera.resolution;
    const w = res.x;
    const h = res.y;
    if (x < 0 || x >= w || y < 0 || y >= h) return null;
    const d = BookPagesDepthCache.medianDepth(pair.depthData, w, h, x, y, 1);
    if (d === null) return null;
    const uv = new vec2((x + 0.5) / w, (y + 0.5) / h);
    const local = pair.depthCamera.unproject(uv, d);
    return pair.depthPose.multiplyPoint(local);
  }

  private backProjectFallback(snap: BookPagesSnapshot, uv: vec2): BookPagesWorldHit | null {
    // On device the uv belongs to the color camera image, not the display camera. Unproject through the
    // color camera into device-reference space and place it with the tracked camera pose of the snapshot.
    if (!this.isEditor && this.colorDeviceCamera && snap.cameraWorld) {
      try {
        const local = this.colorDeviceCamera.unproject(uv, BOOK_PAGES_FALLBACK_DISTANCE_CM);
        return { position: snap.cameraWorld.multiplyPoint(local), normal: vec3.up(), fromDepth: false };
      } catch (e) {
        print(LOG_PREFIX + " color camera fallback failed: " + e);
        return null;
      }
    }
    // Without the color camera intrinsics a display-camera projection would land in the wrong place.
    if (!this.isEditor) return null;
    if (!this.camera || !this.cameraTransform) return null;
    const curWorld = this.camera.screenSpaceToWorldSpace(uv, BOOK_PAGES_FALLBACK_DISTANCE_CM);
    let world = curWorld;
    if (snap.cameraWorld) {
      const local = this.cameraTransform.getInvertedWorldTransform().multiplyPoint(curWorld);
      world = snap.cameraWorld.multiplyPoint(local);
    }
    return { position: world, normal: vec3.up(), fromDepth: false };
  }

  // ---------------------------------------------------------------- utils

  private static medianDepth(
    data: Float32Array,
    width: number,
    height: number,
    x: number,
    y: number,
    radius: number
  ): number | null {
    const samples: number[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const v = data[nx + ny * width];
        if (v > 0) samples.push(v);
      }
    }
    if (samples.length === 0) return null;
    samples.sort((a, b) => a - b);
    const mid = Math.floor(samples.length / 2);
    return samples.length % 2 === 0 ? (samples[mid - 1] + samples[mid]) / 2 : samples[mid];
  }

  private static inImage(p: vec2): boolean {
    return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  }

  private static copyMat4(m: mat4): mat4 {
    return mat4.fromColumns(m.column0, m.column1, m.column2, m.column3);
  }
}
