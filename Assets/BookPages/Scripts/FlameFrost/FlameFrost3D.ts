// FlameFrost3D: glue between spread III's rules (engine.js) and the real-3D modules (fire, ice, baluster, women).
//
// Layout: the modules work in a canonical page frame (24 x 16 local units, 1 unit = 1 cm, origin at the spread centre,
// +Z out of the page). That frame sits on a root SceneObject under the art pose root which is fitted to Jo's current
// crop quad every frame, so painted sprites (mapQuad on the 900 x 600 canvas) and the 3D line up whatever the book size.
// Page coords: u = x / 900, v = 1 - y / 600 (v up).
import type { FF3DContext, FF3DLayout, FF3DModule, FF3DState } from "./FF3DTypes";
import { Baluster3D } from "./Baluster3D";
import { Fire3D } from "./Fire3D";
import { Ice3D } from "./Ice3D";
import { Women3D } from "./Women3D";
import { DEFAULT_SKIN_ID, getSkin } from "./skins/index";

type Pt = { x: number; y: number };
export type Corners = [Pt, Pt, Pt, Pt]; // top-left, top-right, bottom-left, bottom-right (Jo's crop order)
type Bag = Record<string, number | boolean | string | boolean[]>;

/** Canonical frame: a 900 x 600 spread painted on 24 x 16 cm. */
export const FRAME_W = 24;
export const FRAME_H = 16;

function px(x: number, y: number): { u: number; v: number } {
  return { u: x / 900, v: 1 - y / 600 };
}

export function makeLayout(): FF3DLayout {
  return {
    toLocal: (u: number, v: number, h: number) => new vec3((u - 0.5) * FRAME_W, (v - 0.5) * FRAME_H, h),
    cm: 1,
    pageWidth: FRAME_W / 2,
    pageHeight: FRAME_H,
    anchors: {
      fire: px(740, 160),                          // red sky above the flame woman, where Jo's flame descends
      ice: px(404, 346),                           // Jo's ice casing at rest
      baluster: { u: 0.5, v0: px(450, 556).v, v1: px(450, 175).v }, // painted column on the spine
      frostWoman: px(200, 330),
      flameWoman: px(730, 330),
      hands: px(450, 320),
    },
  };
}

function n(x: unknown, d = 0): number {
  return typeof x === "number" && isFinite(x) ? x : d;
}
function c01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }

const SMOOTH_RATE = 6;
const SMOOTHED = ["valve", "tilt", "heat", "flow", "fire", "frost", "crack", "melt", "water", "icicles", "icePull"] as const;

/** Pure mapping engine state + derived -> FF3DState (no smoothing). */
export function mapState(t: number, s: Bag, d: Bag): FF3DState {
  const freed = Boolean(d.solved);
  const exposed = Boolean(d.exposed);
  return {
    t,
    valve: exposed ? c01(n(s.valve)) : 0,
    tilt: Math.max(-1, Math.min(1, n(s.tilt))),
    heat: freed ? 0 : c01(n(d.heat)),
    flow: freed ? 0 : c01(n(d.flow)),
    fire: Math.max(0.05, c01(n(d.fire, 1))),
    frost: c01(n(d.frost)),
    crack: freed ? 1 : c01(n(d.crack)),
    crackStage: freed ? 4 : Math.max(0, Math.min(4, Math.round(n(d.crackStage)))),
    melt: freed ? 0 : c01(n(d.melt)),
    water: freed ? 0 : c01(n(d.water)),
    icicles: freed ? 0 : c01(n(d.icicles)),
    calm: Boolean(d.calm) || freed,
    icePull: freed ? 1 : c01(n(s.icePull)),
    freed,
  };
}

type Slot = { name: string; module: FF3DModule | null; scratch?: FF3DState };

export class FlameFrost3D {
  private root: SceneObject;
  readonly slots: Slot[] = [];
  private t = 0;
  private smooth: FF3DState | null = null;
  private freedLatched = false;
  private warned = new Set<string>();
  private destroyed = false;

  constructor(pose: SceneObject, artMaterial: Material, atlas: Texture, crop: Corners, skinId: string = DEFAULT_SKIN_ID) {
    this.root = global.scene.createSceneObject("Flame and Frost 3D");
    this.root.setParent(pose);
    this.root.layer = pose.layer;
    this.setCrop(crop);
    const layout = makeLayout();
    const build = (name: string, make: (ctx: FF3DContext) => FF3DModule): void => {
      let module: FF3DModule | null = null;
      try {
        module = make({ parent: this.root, material: artMaterial.clone(), atlas, layout });
      } catch (error) {
        this.warn(name, "build", error);
      }
      this.slots.push({ name, module });
    };
    if (skinId !== DEFAULT_SKIN_ID) {
      const skin = getSkin(skinId);
      let modules: FF3DModule[] = [];
      try {
        modules = skin.build({ parent: this.root, material: artMaterial.clone(), atlas, layout });
      } catch (error) {
        this.warn(skin.id, "build", error);
      }
      modules.forEach((m, i) => this.slots.push({ name: skin.id + "#" + i, module: m }));
      return;
    }
    // Draw/tween order is irrelevant; the baluster goes first so the others can read the same layout.
    build("Baluster3D", ctx => new Baluster3D(ctx));
    build("Women3D", ctx => new Women3D(ctx));
    build("Ice3D", ctx => new Ice3D(ctx));
    build("Fire3D", ctx => new Fire3D(ctx));
  }

  /** True when at least one module is alive (otherwise Jo's flat art must stay visible). */
  get active(): boolean {
    return !this.destroyed && this.slots.some(slot => slot.module !== null);
  }

  /** Fits the canonical frame onto the crop quad: centre, rotation, and scale along the page axes. */
  setCrop(q: Corners): void {
    try {
      const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
      const ax = (q[1].x - q[0].x + q[3].x - q[2].x) / 2, ay = (q[1].y - q[0].y + q[3].y - q[2].y) / 2;
      const bx = (q[0].x - q[2].x + q[1].x - q[3].x) / 2, by = (q[0].y - q[2].y + q[1].y - q[3].y) / 2;
      const sx = Math.hypot(ax, ay) / FRAME_W, sy = Math.hypot(bx, by) / FRAME_H;
      const tr = this.root.getTransform();
      tr.setLocalPosition(new vec3(cx, cy, 0));
      tr.setLocalRotation(quat.angleAxis(Math.atan2(ay, ax), new vec3(0, 0, 1)));
      tr.setLocalScale(new vec3(sx, sy, (sx + sy) / 2));
    } catch (error) {
      this.warn("FlameFrost3D", "crop", error);
    }
  }

  /** Drives every module from the rules' state. Never throws. */
  update(s: Bag, d: Bag, dt: number): void {
    if (this.destroyed) return;
    dt = Math.max(0, Math.min(0.1, n(dt)));
    this.t += dt;
    let state: FF3DState;
    try {
      const target = mapState(this.t, s, d);
      if (target.freed) this.freedLatched = true;
      const mixed = { ...target } as FF3DState;
      if (this.smooth) {
        const k = 1 - Math.exp(-SMOOTH_RATE * dt);
        for (const key of SMOOTHED) {
          const from = this.smooth[key], to = target[key];
          (mixed as Record<string, unknown>)[key] = Math.abs(to - from) < 0.002 ? to : from + (to - from) * k;
        }
      }
      mixed.freed = this.freedLatched;
      this.smooth = mixed;
      state = mixed;
    } catch (error) {
      this.warn("FlameFrost3D", "state", error);
      return;
    }
    for (const slot of this.slots) {
      if (!slot.module) continue;
      try {
        // Each module gets its own copy (a module may write to it), reused frame to frame.
        // Modules must only overwrite FF3DState's own keys, never add new ones (they would persist).
        const own = slot.scratch || (slot.scratch = {} as FF3DState);
        Object.assign(own, state);
        slot.module.update(own, dt);
      } catch (error) {
        this.warn(slot.name, "update", error);
        try { slot.module.setVisible(false); } catch (_) { /* ignore */ }
        slot.module = null; // a broken module is retired, never retried
      }
    }
  }

  setVisible(visible: boolean): void {
    for (const slot of this.slots) {
      try { slot.module?.setVisible(visible); } catch (error) { this.warn(slot.name, "visible", error); }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const slot of this.slots) {
      try { slot.module?.destroy(); } catch (error) { this.warn(slot.name, "destroy", error); }
      slot.module = null;
    }
    try { this.root.destroy(); } catch (_) { /* ignore */ }
  }

  private warn(name: string, phase: string, error: unknown): void {
    const key = name + ":" + phase;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    print("[Between Two Pages] Flame & Frost 3D " + name + " " + phase + " failed: " + error);
  }
}
