/**
 * Env4Smoke - the surround for spread IV, "The Weight of Smoke": the painting's Paris salon completed
 * all the way round (Magritte: daylight inside the object). Closed boiserie box; mirror and ceiling rose
 * hold daytime sky; low warm sun through left French windows, cool dusk + viaduct smoke on the right,
 * double doors ajar behind onto receding lit rooms. No fireplace/train/clock/doves (those are 3D props).
 * Panorama: Assets/BookPages/Textures/Env/4/panorama.png (4096x2048 equirect, procedural; generator in
 * storyboard/media/env/4/gen_panorama.py). Baked box: walls +-0.9W, back -1.0W, eye 0.2W above the floor.
 */

import type { EnvSpec } from "../BtpEnvironment";
import { SPREAD_LIGHTS } from "../BtpLightRig";

export function env4Smoke(): EnvSpec {
  const light = SPREAD_LIGHTS[3];
  return {
    id: "env4-smoke",
    panoramaTex: "Assets/BookPages/Textures/Env/4/panorama.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../Textures/Env/4/panorama.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.22, // eye height above the page; baked floor sits 0.2W below the eye
    wallLayout: {
      kind: "room",
      segments: [
        // closed box read as one tall panelled shell wrapping past the reader's shoulders
        { fromDeg: -135, toDeg: 135, radius: 0.95, height: 1.0, lift: 0.02, source: "panorama" },
      ],
    },
    palette: {
      wall: new vec4(0.66, 0.72, 0.76, 1),
      trim: new vec4(0.85, 0.7, 0.48, 1),
      sky: new vec4(0.5, 0.64, 0.85, 1),
    },
    fog: { color: new vec4(0.6, 0.6, 0.63, 1), density: 0, start: 0.8 },
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.6, strength: 0.15, brightness: 0.55, breathe: 0.12 },
    props: [
      // warm sun glow at the left windows (breathes slowly with lightMood)
      { name: "SalonSunPatch", kind: "sun", angleDeg: -78, radius: 0.88, width: 0.3, height: 0.5, lift: 0.3, tint: new vec4(1.0, 0.81, 0.56, 1), brightness: 0.25 },
      // cool dusk glow at the right windows
      { name: "SalonDuskWindow", kind: "moon", angleDeg: 78, radius: 0.88, width: 0.3, height: 0.5, lift: 0.3, tint: new vec4(0.5, 0.64, 0.85, 1), brightness: 0.2 },
      // thin smoke plume beyond the right windows
      { name: "SalonSmokePlume", kind: "cloud", angleDeg: 100, radius: 0.86, width: 0.18, height: 0.3, lift: 0.4, tint: new vec4(0.85, 0.85, 0.88, 1), brightness: 0.18 },
    ],
  };
}
