/**
 * Env5Empire — the surround for spread V. Empire of Time ("The Avenue Under Two Skies").
 * Formation: the walls dissolve. One wide sky backdrop (300 deg, r 2.0W, h 1.4W) carrying a formal garden
 * avenue under a noon sky, plus two low night-hedge runs in front, either side of the reader.
 * Panorama: Assets/BookPages/Textures/Env/5/panorama.png (4096x2048 equirect, procedurally composed,
 * seam-blended; avenue vanishes at az 0 behind the book, open gates behind the reader at the wrap).
 * Living details: lamp glow breathing (lightMood.breathe) over a daylight sky, cool moon on the right.
 */

import type { EnvSpec } from "../BtpEnvironment";
import { SPREAD_LIGHTS } from "../BtpLightRig";

export function env5Empire(): EnvSpec {
  const light = SPREAD_LIGHTS[4];
  const hedge = new vec4(0.243, 0.353, 0.431, 1); // #3E5A6E night hedge, lifted
  return {
    id: "env5-empire",
    panoramaTex: "Assets/BookPages/Textures/Env/5/panorama.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../Textures/Env/5/panorama.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.2,
    wallLayout: {
      kind: "open-sky",
      segments: [
        // Sky backdrop: far, tall, almost all the way round (never crosses the +-180 wrap).
        { fromDeg: -150, toDeg: 150, radius: 2.0, height: 1.4, lift: -0.055, source: "panorama", brightness: 1 },
        // Low clipped hedges either side of the avenue (night side, left a touch lighter).
        { fromDeg: -105, toDeg: -35, radius: 0.7, height: 0.14, lift: -0.02, source: "tint", tint: new vec4(0.3, 0.43, 0.5, 1), brightness: 0.55 },
        { fromDeg: 35, toDeg: 105, radius: 0.7, height: 0.14, lift: -0.02, source: "tint", tint: new vec4(0.19, 0.29, 0.48, 1), brightness: 0.55 },
      ],
    },
    palette: {
      wall: hedge,
      trim: new vec4(1.0, 0.835, 0.541, 1), // #FFD58A lamp
      sky: new vec4(0.561, 0.737, 0.902, 1), // #8FBCE6 noon sky
    },
    fog: { color: new vec4(0.561, 0.737, 0.902, 1), density: 0.15, start: 1.2 },
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.55, strength: 0.4, brightness: 0.55, breathe: 0.12 },
    props: [],
  };
}
