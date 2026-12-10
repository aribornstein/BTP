// Skin registry. "baseline" = the existing four modules and stays the default.
import type { FF3DContext, FF3DModule } from "../FF3DTypes";
import type { FF3DSkin } from "./FF3DSkinTypes";
import { Baluster3D } from "../Baluster3D";
import { Women3D } from "../Women3D";
import { Ice3D } from "../Ice3D";
import { Fire3D } from "../Fire3D";
import { popupTheatreSkin } from "./PopupTheatreSkin";
import { magritteSculptureSkin } from "./MagritteSculptureSkin";
import { elementalSpectacleSkin } from "./ElementalSpectacleSkin";
import { celestialOrrerySkin } from "./CelestialOrrerySkin";
import { cathedralShatterSkin } from "./CathedralShatterSkin";
import { origamiSpiritsSkin } from "./OrigamiSpiritsSkin";

export type { FF3DSkin } from "./FF3DSkinTypes";
export const DEFAULT_SKIN_ID = "baseline";

export const baselineSkin: FF3DSkin = {
  id: "baseline",
  name: "Baseline",
  tagline: "Jo's painted spread with paper-relief women, crystal ice and flame",
  build(ctx: FF3DContext): FF3DModule[] {
    const out: FF3DModule[] = [];
    const makers: Array<(c: FF3DContext) => FF3DModule> = [
      c => new Baluster3D(c), c => new Women3D(c), c => new Ice3D(c), c => new Fire3D(c),
    ];
    for (const make of makers) {
      try { out.push(make({ ...ctx, material: ctx.material.clone() })); } catch (error) { print("[FF3D baseline] " + error); }
    }
    return out;
  },
};

const registry: { [id: string]: FF3DSkin } = {
  baseline: baselineSkin,
  [popupTheatreSkin.id]: popupTheatreSkin,
  [magritteSculptureSkin.id]: magritteSculptureSkin,
  [elementalSpectacleSkin.id]: elementalSpectacleSkin,
  [celestialOrrerySkin.id]: celestialOrrerySkin,
  [cathedralShatterSkin.id]: cathedralShatterSkin,
  [origamiSpiritsSkin.id]: origamiSpiritsSkin,
};

export function registerSkin(skin: FF3DSkin): void { registry[skin.id] = skin; }
export function getSkin(id: string): FF3DSkin { return registry[id] || baselineSkin; }
export function listSkins(): FF3DSkin[] { return Object.keys(registry).map(k => registry[k]); }
