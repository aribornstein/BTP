import { BookPagesUI } from "../BookPages/Scripts/BookPagesUI";
import { BookPagesDepthCache } from "../BookPages/Scripts/BookPagesDepthCache";
import { BookPagesDetector } from "../BookPages/Scripts/BookPagesDetector";
import { Gemini } from "RemoteServiceGateway.lspkg/HostedExternal/Gemini";
import { GoogleGenAITypes } from "RemoteServiceGateway.lspkg/HostedExternal/GoogleGenAITypes";

type Phase = "consent" | "stopped" | "detecting" | "reading";
type PageMatch = "same" | "new" | "uncertain";
type PagePose = { position: vec3; rotation: quat; scale: number };
type Observation = { points: vec2[]; page: PageMatch };
const UPDATE_SECONDS = 2.4;
const REVEAL_SECONDS = 1.15;
const LOST_SAMPLES = 2;

@component
export class PaintedBookFlow extends BaseScriptComponent {
  @input menu: BookPagesUI;
  @input camera: SceneObject;
  @input artworkRoot: SceneObject;
  @input eye: SceneObject;
  @input bird: SceneObject;
  @input cloudLayer: RenderMeshVisual;
  @input latitude: number = 50.85;
  @input longitude: number = 4.35;
  @input simulateBookInPreview: boolean = false;

  private phase: Phase = "consent";
  private depth: BookPagesDepthCache | null = null;
  private target: PagePose | null = null;
  private simulate = false;
  private alive = true;
  private busy = false;
  private nextScan = 0;
  private reference = "";
  private misses = 0;
  private changedSamples = 0;
  private errors = 0;
  private volume = 0;
  private revealAt = 0;
  private opacity = 0.62;
  private cloudSpeed = 0.11;
  private cloudAngle = 0;
  private cloudMaterial: Material;
  private cloudRotation: quat;
  private refreshWeatherAt = 0;

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.start());
    this.createEvent("OnDestroyEvent").bind(() => {
      this.alive = false;
      this.depth?.stop();
      this.reference = "";
    });
  }

  private start(): void {
    this.simulate = this.simulateBookInPreview && global.deviceInfoSystem.isEditor();
    this.artworkRoot.enabled = false;
    this.cloudMaterial = this.cloudLayer.mainMaterial.clone();
    this.cloudLayer.mainMaterial = this.cloudMaterial;
    this.cloudRotation = this.cloudLayer.getTransform().getLocalRotation();
    this.menu.onDetectRequested.add(() => this.accept());
    this.menu.onDeclined.add(() => this.stop());
    this.ask();
    this.createEvent("UpdateEvent").bind(() => this.update());
  }

  private ask(): void {
    this.phase = "consent";
    const detail = this.simulate ? "Preview uses a simulated page." : "Camera images are checked by Gemini.";
    this.showMenu("Do you wish to detect a book?\n" + detail, "Yes", true);
  }

  private accept(): void {
    if (this.phase === "stopped") {
      this.ask();
      return;
    }
    if (!this.simulate && (this.phase === "reading" || this.phase === "detecting")) {
      this.stop();
      return;
    }
    if (this.phase === "reading" && this.simulate) {
      this.showVolume(this.volume + 1);
      return;
    }
    if (this.phase !== "consent") return;
    if (!this.simulate && !BookPagesDetector.hasGoogleToken()) {
      this.stop("Set the Google token in Remote Service Gateway");
      print("[Painted Book] Google detection token unavailable");
      return;
    }
    this.phase = "detecting";
    this.errors = 0;
    this.showMenu("Detecting the open book…", this.simulate ? "" : "Stop", false);
    print("[Painted Book] Book detection accepted");
    if (this.simulate) {
      const timer = this.createEvent("DelayedCallbackEvent");
      timer.bind(() => {
        if (this.phase !== "detecting") return;
        const t = this.camera.getTransform();
        this.target = {
          position: t.getWorldPosition().sub(t.forward.uniformScale(53)).sub(t.up.uniformScale(8)),
          rotation: t.getWorldRotation(),
          scale: 1.75,
        };
        this.snapToTarget();
        this.showVolume(0);
      });
      timer.reset(0.9);
      return;
    }
    const camera = this.camera.getComponent("Component.Camera");
    this.depth = new BookPagesDepthCache(camera);
    this.depth.start();
    this.nextScan = getTime();
  }

  private stop(status = "Detection is off"): void {
    this.phase = "stopped";
    this.depth?.stop();
    this.depth = null;
    this.reference = "";
    this.target = null;
    this.misses = 0;
    this.changedSamples = 0;
    this.artworkRoot.enabled = false;
    this.showMenu(status, "Try again", false);
  }

  private update(): void {
    const now = getTime();
    if (this.phase !== "detecting" && this.phase !== "reading") return;
    if (this.depth && !this.busy && now >= this.nextScan) {
      this.nextScan = now + UPDATE_SECONDS;
      void this.scan(this.depth);
    }
    if (!this.target || !this.artworkRoot.enabled) return;

    const k = 1 - Math.exp(-9 * getDeltaTime());
    const face = this.target.rotation;
    const t = this.artworkRoot.getTransform();
    const reveal = Math.min(1, Math.max(0, (now - this.revealAt) / REVEAL_SECONDS));
    const eased = 1 - Math.pow(1 - reveal, 3);
    const scale = this.target.scale * (0.82 + 0.18 * eased);
    const normal = face.multiplyVec3(vec3.forward());
    const position = this.target.position.add(normal.uniformScale((0.25 + 2.4 * eased) * this.target.scale));
    const angle = face.multiply(quat.angleAxis(-(1 - eased) * 0.24, vec3.right()));
    t.setWorldRotation(quat.slerp(t.getWorldRotation(), angle, k));
    t.setWorldPosition(vec3.lerp(t.getWorldPosition(), position, k));
    t.setLocalScale(vec3.lerp(t.getLocalScale(), new vec3(scale, scale, scale), k));

    this.cloudAngle += getDeltaTime() * this.cloudSpeed;
    this.cloudLayer.getTransform().setLocalRotation(
      this.cloudRotation.multiply(quat.angleAxis(this.cloudAngle, vec3.forward()))
    );
    this.cloudMaterial.mainPass.baseColorFactor = new vec4(1, 1, 1, this.opacity);
    if (now >= this.refreshWeatherAt) {
      this.refreshWeatherAt = now + 600;
      void this.weather();
    }
  }

  private async scan(cache: BookPagesDepthCache): Promise<void> {
    const id = cache.snapshot();
    if (id === null) return;
    this.busy = true;
    try {
      const texture = cache.getSnapshotTexture(id);
      if (!texture) return;
      const frame = await this.encode(texture);
      if (!this.alive || this.depth !== cache) return;
      const observed = await this.inspect(frame, this.reference);
      if (!this.alive || this.depth !== cache) return;
      this.errors = 0;
      const pose = observed ? this.measure(cache, id, observed.points) : null;
      if (!pose || !observed) {
        this.changedSamples = 0;
        if (++this.misses >= LOST_SAMPLES) {
          this.target = null;
          this.artworkRoot.enabled = false;
          this.showMenu("Keep the open pages in view", "Stop", false);
        }
        return;
      }
      this.misses = 0;
      this.target = pose;
      if (this.phase === "detecting") {
        this.reference = frame;
        this.snapToTarget();
        this.showVolume(0);
        print("[Painted Book] Physical page scale " + pose.scale.toFixed(2));
        return;
      }
      this.changedSamples = observed.page === "new" ? this.changedSamples + 1 : 0;
      if (this.changedSamples >= 2) {
        this.reference = frame;
        this.changedSamples = 0;
        this.showVolume(this.volume + 1);
      } else if (!this.artworkRoot.enabled && observed.page === "same") {
        this.snapToTarget();
        this.showVolume(this.volume);
      }
    } catch (error) {
      if (this.alive && this.depth === cache) {
        print("[Painted Book] Detection request failed: " + error);
        if (++this.errors >= 3) this.stop("Book detection couldn’t connect");
      }
    } finally {
      cache.dispose(id);
      this.busy = false;
    }
  }

  private async inspect(frame: string, reference: string): Promise<Observation | null> {
    const prompt = "Recognize a real, open physical book with two visible paper pages in the last image. " +
      "Use only the last image for positions. If no reliably visible open book or a hand occludes " +
      "the right page, return {\"found\":false}. Otherwise return valid JSON " +
      "{\"found\":true,\"rightPage\":[[xTL,yTL],[xTR,yTR],[xBL,yBL],[xBR,yBR]],\"page\":\"same|new|uncertain\"}. " +
      "The four pairs are points just INSIDE the right-hand paper page, approximately 5 percent " +
      "inward at each corner, normalized from 0 to 1 from the top-left of the camera image. " +
      "TL and BL are next to the spine. TR and BR are near the outer edge. " +
      (reference ?
      "The first image is the previously confirmed spread. Say new only if the stable visible printed text, " +
      "illustration, or printed page number clearly differs on the right page. Use uncertain if " +
      "still in motion, blank, poorly legible, obstructed, or evidence is ambiguous. Ignore " +
      "perspective, lighting, hands, and background changes. Otherwise say same." :
      "There is no reference image; say same.");
    const image = (data: string) => ({ inlineData: { mimeType: "image/jpeg", data } });
    const request: GoogleGenAITypes.Gemini.Models.GenerateContentRequest = {
      model: "gemini-2.5-flash",
      type: "generateContent",
      body: {
        contents: [{ role: "user", parts: [
          ...(reference ? [image(reference)] : []), image(frame), { text: prompt },
        ] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      },
    };
    const response = await Gemini.models(request);
    const result = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!result) throw new Error("Empty book recognition result");
    const data = JSON.parse(result) as {found: boolean; rightPage: number[][]; page: PageMatch};
    if (!data.found || !Array.isArray(data.rightPage) || data.rightPage.length !== 4) return null;
    const points = data.rightPage;
    if (!points.every(p => Array.isArray(p) && p.length === 2 &&
      p.every(v => Number.isFinite(v) && v >= 0 && v <= 1))) return null;
    const page = data.page === "new" || data.page === "same" ? data.page : "uncertain";
    return {points: points.map(p => new vec2(p[0], p[1])), page};
  }

  private measure(cache: BookPagesDepthCache, id: number, uv: vec2[]): PagePose | null {
    const hits = uv.map(point => cache.backProject(id, point));
    if (hits.some(hit => !hit || (!hit.fromDepth && !global.deviceInfoSystem.isEditor()))) return null;
    const topLeft = hits[0]!.position, topRight = hits[1]!.position;
    const bottomLeft = hits[2]!.position, bottomRight = hits[3]!.position;
    const across = topRight.sub(topLeft).add(bottomRight.sub(bottomLeft)).uniformScale(0.5);
    const up = topLeft.sub(bottomLeft).add(topRight.sub(bottomRight)).uniformScale(0.5);
    const width = across.length / 0.9;
    const height = up.length / 0.9;
    if (width < 5 || width > 44 || height < 7 || height > 60) return null;
    const cross = across.cross(up);
    if (cross.length < 1) return null;
    const position = topLeft.add(topRight).add(bottomLeft).add(bottomRight).uniformScale(0.25);
    let normal = cross.normalize();
    if (normal.dot(this.camera.getTransform().getWorldPosition().sub(position)) < 0) {
      normal = normal.uniformScale(-1);
    }
    return {
      position,
      rotation: quat.lookAt(normal, up.normalize()),
      scale: Math.min(width * 0.92 / 14, height * 0.82 / 9.34),
    };
  }

  private encode(texture: Texture): Promise<string> {
    return new Promise((resolve, reject) => {
      Base64.encodeTextureAsync(texture, resolve, () => reject(new Error("Camera frame encoding failed")),
        CompressionQuality.IntermediateQuality, EncodingType.Jpg);
    });
  }

  private showVolume(index: number): void {
    this.volume = index;
    this.phase = "reading";
    this.revealAt = getTime();
    this.eye.enabled = index % 2 === 0;
    this.bird.enabled = index % 2 === 1;
    this.artworkRoot.enabled = true;
    if (this.simulate) {
      this.showMenu(this.eye.enabled ? "The False Mirror" : "The Great Family", "Next page", false);
    } else {
      this.menu.getSceneObject().enabled = false;
    }
    print("[Painted Book] Opened volume " + (index + 1));
  }

  private snapToTarget(): void {
    if (!this.target) return;
    const t = this.artworkRoot.getTransform();
    t.setWorldPosition(this.target.position);
    t.setWorldRotation(this.target.rotation);
  }

  private showMenu(status: string, action: string, decline: boolean): void {
    this.menu.getSceneObject().enabled = true;
    this.menu.setStatus(status);
    this.menu.setActions(action, decline);
  }

  private async weather(): Promise<void> {
    try {
      const internet: InternetModule = require("LensStudio:InternetModule");
      const url = "https://api.open-meteo.com/v1/forecast?latitude=" + this.latitude +
        "&longitude=" + this.longitude +
        "&current=cloud_cover,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms";
      const response = await internet.fetch(url);
      if (!response.ok) return;
      const data = (await response.json()).current;
      if (![data?.cloud_cover, data?.wind_speed_10m, data?.wind_direction_10m].every(Number.isFinite)) return;
      this.opacity = Math.max(0, Math.min(1, data.cloud_cover / 100));
      const direction = data.wind_direction_10m < 180 ? -1 : 1;
      this.cloudSpeed = direction * Math.min(0.65, Math.max(0, data.wind_speed_10m) * 0.035);
      print("[Painted Book] Brussels cloud cover " + data.cloud_cover + "%");
    } catch (error) {
      print("[Painted Book] Using offline weather: " + error);
    }
  }
}
