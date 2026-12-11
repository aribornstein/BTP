/**
 * BtpDiorama — plain TS helper (not a @component).
 *
 * Owns: the paper-theatre staging around a spread: multi-depth parallax backdrop planes,
 * gilt/gesso proscenium wings and frame, cutout masks (paint over painted figures as 3D rises),
 * Magritte "daylight inside the object" sky portals, and the Blue Salon panorama enclosure.
 * Must not: read input or touch UI.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import { BOOK_W, BOOK_H } from "./BtpBookFrame";
import type { Level } from "./BtpEngine";
import { PALETTE, SPREAD_LIGHTS } from "./BtpLightRig";
import { dim, forgetGlow, glowMaterial, meshObject, setGlow, unitQuad } from "./BtpPrims";

export interface DioramaLayerSpec {
  name: string;
  depthCm: number;
  widthFrac: number;
  heightFrac: number;
  offsetX?: number;
  offsetY?: number;
  tint: vec4;
  alpha?: number;
  texLoader?: () => Asset | null;
  parallaxGain?: number;
}

interface Piece {
  tr: Transform;
  mat: Material | null;
  spec: DioramaLayerSpec;
  /** Fades with reveal rather than staying lit. */
  mask: boolean;
  /** Mask shows an inpainted clean-plate texture (white-tinted) rather than a flat tint. */
  plate?: boolean;
}

/** Load the shared textured additive page material (a clone), optionally with a texture. */
function texturedMaterial(tex: (() => Asset | null) | undefined): Material | null {
  try {
    const base = requireAsset("../../Materials/BtpPageArt.mat") as Material;
    const m = base.clone();
    if (tex) {
      const t = tex();
      if (t) m.mainPass.baseTex = t as Texture;
    }
    return m;
  } catch (e) {
    return null;
  }
}

/** Unit quad (same orientation as unitQuad) whose UVs cover the given fractions of the page art. */
function cropQuad(u0: number, u1: number, v0: number, v1: number): RenderMesh | null {
  try {
    const b = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "normal", components: 3, normalized: true },
      { name: "texture0", components: 2 },
    ]);
    b.topology = MeshTopology.Triangles;
    b.indexType = MeshIndexType.UInt16;
    const tv0 = 1 - v0;
    const tv1 = 1 - v1;
    b.appendVerticesInterleaved([
      -0.5, 0, -0.5, 0, 1, 0, u0, tv0,
      0.5, 0, -0.5, 0, 1, 0, u1, tv0,
      0.5, 0, 0.5, 0, 1, 0, u1, tv1,
      -0.5, 0, 0.5, 0, 1, 0, u0, tv1,
    ]);
    b.appendIndices([0, 2, 1, 0, 3, 2]);
    b.updateMesh();
    return b.getMesh();
  } catch (e) {
    return null;
  }
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Rotation standing a unitQuad upright on the page, its face toward the reader. */
function uprightRot(f: BtpBookFrame): quat {
  return quat.angleAxis(Math.PI / 2, f.right).multiply(f.flatRot);
}

export class PaperTheatreStage {
  private root: SceneObject;
  private glowBase: Material | null;
  private layers: Piece[] = [];
  private frameBars: Piece[] = [];
  private mats: (Material | null)[] = [];
  private danger = 0;
  private time = 0;
  private reveal = 0;

  constructor(parent: SceneObject, glowBase: Material | null, specs: DioramaLayerSpec[] = []) {
    this.glowBase = glowBase;
    this.root = global.scene.createSceneObject("BtpPaperTheatre");
    this.root.setParent(parent);
    for (const s of specs) this.addLayer(s);
    this.buildProscenium();
  }

  private track(m: Material | null): Material | null {
    this.mats.push(m);
    return m;
  }

  /** A backdrop plane at `spec.depthCm` behind the page plane (textured, or a plain tint). */
  addLayer(spec: DioramaLayerSpec): void {
    const m = spec.texLoader ? texturedMaterial(spec.texLoader) : null;
    const mat = this.track(m ? m : glowMaterial(this.glowBase, dim(spec.tint, spec.alpha === undefined ? 0.5 : spec.alpha)));
    const obj = meshObject(spec.name, this.root, unitQuad(), mat);
    this.layers.push({ tr: obj.getTransform(), mat: mat, spec: spec, mask: false });
  }

  /**
   * Paper cut to the page's tone, laid over a painted figure; fades out as its 3D version rises.
   * Optional `cleanPlateTex`: an inpainted full-page plate (see Tools/inpaint-cutouts.py); when it
   * loads, the mask shows that plate's matching region instead of a flat tint. Omit for old behaviour.
   */
  addCutoutMask(name: string, bookX: number, bookY: number, widthFrac: number, heightFrac: number, tint: vec4 = PALETTE.GESSO, cleanPlateTex?: () => Asset | null): void {
    let plate: Material | null = null;
    if (cleanPlateTex) plate = texturedMaterial(cleanPlateTex);
    if (plate && !plate.mainPass.baseTex) plate = null;
    const mat = this.track(plate ? plate : glowMaterial(this.glowBase, dim(tint, 0.6)));
    let mesh = unitQuad();
    if (plate) {
      const m = cropQuad(bookX / BOOK_W - widthFrac / 2, bookX / BOOK_W + widthFrac / 2, bookY / BOOK_H - heightFrac / 2, bookY / BOOK_H + heightFrac / 2);
      if (m) mesh = m;
    }
    const obj = meshObject(name, this.root, mesh, mat);
    this.layers.push({
      tr: obj.getTransform(),
      mat: mat,
      mask: true,
      plate: !!plate,
      spec: { name: name, depthCm: -0.05, widthFrac: widthFrac, heightFrac: heightFrac, offsetX: bookX / BOOK_W - 0.5, offsetY: bookY / BOOK_H - 0.5, tint: tint, parallaxGain: 0 },
    });
  }

  /** A Magritte sky window: "daylight inside the object", set into the stage. */
  addSkyPortal(name: string, offsetX: number, offsetY: number, widthFrac: number, heightFrac: number, depthCm = 1.5): void {
    const mat = this.track(glowMaterial(this.glowBase, dim(PALETTE.MAGRITTE_SKY, 0.4)));
    const obj = meshObject(name, this.root, unitQuad(), mat);
    this.layers.push({
      tr: obj.getTransform(),
      mat: mat,
      mask: false,
      spec: { name: name, depthCm: depthCm, widthFrac: widthFrac, heightFrac: heightFrac, offsetX: offsetX, offsetY: offsetY, tint: PALETTE.MAGRITTE_SKY, alpha: 0.4, parallaxGain: 0.5 },
    });
  }

  private buildProscenium(): void {
    // Gilt top bar and left/right wings with a gesso inner edge.
    const bars: [string, number, number, number, number, vec4][] = [
      ["Lintel", 0, -0.5, 1.04, 0.05, PALETTE.GILT],
      ["WingL", -0.52, 0, 0.05, 1.04, PALETTE.GILT],
      ["WingR", 0.52, 0, 0.05, 1.04, PALETTE.GILT],
      ["WingEdgeL", -0.49, 0, 0.012, 1.0, PALETTE.GESSO],
      ["WingEdgeR", 0.49, 0, 0.012, 1.0, PALETTE.GESSO],
    ];
    for (const b of bars) {
      const mat = this.track(glowMaterial(this.glowBase, dim(b[5], 0.35)));
      const obj = meshObject(b[0], this.root, unitQuad(), mat);
      this.frameBars.push({
        tr: obj.getTransform(),
        mat: mat,
        mask: false,
        spec: { name: b[0], depthCm: 0.8, widthFrac: b[3], heightFrac: b[4], offsetX: b[1], offsetY: b[2], tint: b[5], parallaxGain: 0.2 },
      });
    }
  }

  private pose(f: BtpBookFrame, p: Piece, tx: number, ty: number, rot: quat, gain: number): void {
    const s = p.spec;
    const wCm = f.across.length * s.widthFrac;
    const hCm = f.down.length * s.heightFrac;
    // Layers sit upright at the far edge of the pages, deeper layers further back.
    const farY = -0.5 * f.down.length;
    const backCm = s.depthCm * f.propScale;
    const pg = (s.parallaxGain === undefined ? 1 : s.parallaxGain) * gain;
    const origin = f.toWorld(BOOK_W / 2, 0, 0);
    const up = f.normal;
    const pos = origin
      .add(f.right.uniformScale((s.offsetX || 0) * f.across.length + tx * backCm * pg))
      .add(f.towardReader.uniformScale(-backCm))
      .add(up.uniformScale(hCm * 0.5 + (s.offsetY || 0) * f.down.length + ty * backCm * pg));
    void farY;
    p.tr.setWorldPosition(pos);
    p.tr.setWorldRotation(rot);
    // unitQuad local X runs with width, local Z with height.
    p.tr.setWorldScale(new vec3(wCm, 1, hCm));
  }

  /** `reveal` 0..1.2 (3D rises); tiltX/tiltY (-1..1): viewer's offset, drives parallax. */
  layout(frame: BtpBookFrame, reveal: number, tiltX = 0, tiltY = 0): void {
    this.reveal = reveal;
    if (!frame.valid) return;
    const rot = uprightRot(frame);
    const k = clamp01(reveal / 1.2);
    for (const p of this.layers) {
      if (p.mask) {
        // Mask lies flat over the page art, fading out as the 3D figure takes over.
        const s = p.spec;
        const at = frame.toWorld(BOOK_W * (0.5 + (s.offsetX || 0)), BOOK_H * (0.5 + (s.offsetY || 0)), 0.05 * frame.propScale);
        p.tr.setWorldPosition(at);
        p.tr.setWorldRotation(frame.flatRot);
        p.tr.setWorldScale(new vec3(frame.across.length * s.widthFrac, 1, frame.down.length * s.heightFrac));
        const mk = 0.6 * k;
        setGlow(p.mat, p.plate ? new vec4(mk, mk, mk, 1) : dim(s.tint, mk));
        continue;
      }
      this.pose(frame, p, tiltX, tiltY, rot, 1);
      const a = p.spec.alpha === undefined ? 0.5 : p.spec.alpha;
      const lit = a * (0.4 + 0.6 * k) * (1 - 0.1 * Math.max(0, p.spec.depthCm) / 10);
      setGlow(p.mat, p.spec.texLoader ? new vec4(lit, lit, lit, 1) : dim(p.spec.tint, lit));
    }
    for (const p of this.frameBars) {
      this.pose(frame, p, tiltX, tiltY, rot, 1);
      setGlow(p.mat, dim(p.spec.tint, 0.35 * (0.5 + 0.5 * k)));
    }
  }

  /** Vermilion rim shiver on the proscenium when danger >= 0.6. */
  setPeril(danger: number, time: number): void {
    this.danger = danger;
    this.time = time;
    const hot = danger >= 0.6;
    const shiver = hot ? 0.5 + 0.5 * Math.sin(time * 18) : 0;
    const k = clamp01((danger - 0.6) / 0.4) * shiver;
    for (const p of this.frameBars) {
      const base = p.spec.tint;
      const c = new vec4(
        base.x + (PALETTE.VERMILION.x - base.x) * k,
        base.y + (PALETTE.VERMILION.y - base.y) * k,
        base.z + (PALETTE.VERMILION.z - base.z) * k,
        1,
      );
      setGlow(p.mat, dim(c, 0.35 * (0.5 + 0.5 * clamp01(this.reveal / 1.2)) + 0.25 * k));
    }
  }

  setVisible(on: boolean): void {
    this.root.enabled = on;
  }

  destroy(): void {
    for (const m of this.mats) forgetGlow(m);
    this.mats.length = 0;
    this.layers.length = 0;
    this.frameBars.length = 0;
    try {
      this.root.destroy();
    } catch (e) {
      // already gone
    }
  }
}

const SALON_SEGMENTS = 9;

/** A curved paper-theatre panorama of the Blue Salon around the open book. */
export class BlueSalonEnclosure {
  private root: SceneObject;
  private segs: { tr: Transform; ang: number }[] = [];
  private mat: Material | null = null;
  private fallback = false;
  private levelTint = PALETTE.MAGRITTE_SKY;
  private visible = true;

  constructor(parent: SceneObject, glowBase: Material | null) {
    this.root = global.scene.createSceneObject("BtpBlueSalon");
    this.root.setParent(parent);
    // requireAsset needs a literal path (resolved at build time); fall back to a salon-wall tint.
    let m: Material | null = null;
    try {
      m = texturedMaterial(() => requireAsset("../../../Background/Blue Salon/Blue Salon - 360 panorama 2048.png") as Asset);
      if (m && !m.mainPass.baseTex) m = null;
    } catch (e) {
      m = null;
    }
    if (!m) {
      this.fallback = true;
      m = glowMaterial(glowBase, dim(PALETTE.MAGRITTE_SKY, 0.18));
    }
    this.mat = m;
    for (let i = 0; i < SALON_SEGMENTS; i++) {
      const obj = meshObject("Salon" + i, this.root, unitQuad(), m);
      this.segs.push({ tr: obj.getTransform(), ang: ((i + 0.5) / SALON_SEGMENTS - 0.5) * Math.PI * 1.4 });
    }
  }

  update(frame: BtpBookFrame | null, level: Level, dt: number): void {
    void dt;
    if (!frame || !frame.valid || !this.visible) return;
    const pr = SPREAD_LIGHTS[level];
    this.levelTint = lerpTint(pr.sun, pr.moon);
    const radius = frame.across.length * 0.9;
    const hCm = frame.across.length * 0.55;
    const segW = (radius * Math.PI * 1.4) / SALON_SEGMENTS * 1.05;
    const c = frame.toWorld(BOOK_W / 2, BOOK_H / 2, 0);
    const base = uprightRot(frame);
    for (const s of this.segs) {
      // Place each panel on an arc facing the book, swept about the page normal.
      const dir = frame.towardReader.uniformScale(-Math.cos(s.ang)).add(frame.right.uniformScale(Math.sin(s.ang)));
      const pos = c.add(dir.uniformScale(radius)).add(frame.normal.uniformScale(hCm * 0.4));
      s.tr.setWorldPosition(pos);
      s.tr.setWorldRotation(quat.angleAxis(-s.ang, frame.normal).multiply(base));
      s.tr.setWorldScale(new vec3(segW, 1, hCm));
    }
    if (this.fallback) setGlow(this.mat, dim(this.levelTint, 0.16));
    else setGlow(this.mat, new vec4(0.45, 0.45, 0.5, 1));
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.enabled = v;
  }

  destroy(): void {
    forgetGlow(this.mat);
    this.segs.length = 0;
    try {
      this.root.destroy();
    } catch (e) {
      // already gone
    }
  }
}

function lerpTint(a: vec4, b: vec4): vec4 {
  // Mostly the salon's own blue, warmed a little by the spread's sun.
  return new vec4(b.x * 0.8 + a.x * 0.2, b.y * 0.8 + a.y * 0.2, b.z * 0.8 + a.z * 0.2, 1);
}
