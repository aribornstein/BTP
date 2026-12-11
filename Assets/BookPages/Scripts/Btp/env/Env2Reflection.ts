/**
 * Env2Reflection — the surround for spread II, The Treachery of Reflection: "The Mirrored Gallery".
 * A long narrow tall gallery whose two side walls reflect each other: day-blue left (bowler hats on pegs,
 * mirror holding blue day sky), dusk-lilac right (same wall reversed, lilac sky in the mirror, no apple),
 * a narrow opening at the far end onto a sea horizon, grey-lilac mist behind the reader.
 * Panorama: Assets/BookPages/Textures/Env/2/panorama.png (4096x2048 equirect, procedurally composed,
 * seamless by construction — it is a ray-cast of the corridor, so no left/right seam exists).
 *
 * Formation (unique to this level): narrow, tall side walls that fall away toward their far ends (corridor
 * perspective) around a deeper, LOWER back wall — not the arc used by the other spreads.
 * Living details (browser parity: storyboard/env/env2-reflection.js): the two mirror skies drift in opposite
 * directions, one left hat rocks (its right twin never moves), the end-opening sea shimmers. In the lens
 * these are the breathing light plus the two sky-window props; the painted detail lives in the panorama.
 */

import type { EnvSpec } from "../BtpEnvironment";
import { SPREAD_LIGHTS } from "../BtpLightRig";

export function env2Reflection(): EnvSpec {
  const light = SPREAD_LIGHTS[1];
  const DAY = new vec4(0.5, 0.65, 0.78, 1); // #7FA6C8
  const LILAC = new vec4(0.66, 0.6, 0.71, 1); // #A99AB4
  const MIST = new vec4(0.79, 0.76, 0.82, 1);
  return {
    id: "env2-reflection",
    panoramaTex: "Assets/BookPages/Textures/Env/2/panorama.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../Textures/Env/2/panorama.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: {
      kind: "corridor",
      segments: [
        // left side wall (day): close, tall, falls toward the far end
        { fromDeg: -140, toDeg: -38, radius: 0.74, height: 0.9, lift: -0.06, taper: 0.3, source: "panorama" },
        // end wall: farther and deliberately lower, so the gallery reads longer
        { fromDeg: -38, toDeg: 38, radius: 1.5, height: 0.8, lift: -0.06, source: "panorama" },
        // right side wall (dusk): the same wall reversed
        { fromDeg: 38, toDeg: 140, radius: 0.74, height: 0.9, lift: -0.06, taper: 0.3, source: "panorama" },
      ],
    },
    palette: { wall: new vec4(0.62, 0.62, 0.66, 1), trim: new vec4(0.8, 0.77, 0.75, 1), sky: DAY },
    fog: { color: MIST, density: 0.35, start: 1.2 },
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.55, strength: 0.15, brightness: 0.55, breathe: 0.12 },
    props: [
      // the two mirrors: day sky on the left, lilac evening on the right
      { name: "MirrorSkyLeft", kind: "sky-window", angleDeg: -40, radius: 0.72, width: 0.1, height: 0.2, lift: 0.14, tint: DAY, brightness: 0.35 },
      { name: "MirrorSkyRight", kind: "sky-window", angleDeg: 40, radius: 0.72, width: 0.1, height: 0.2, lift: 0.14, tint: LILAC, brightness: 0.35 },
    ],
  };
}
