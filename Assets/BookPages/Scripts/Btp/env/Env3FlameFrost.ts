/**
 * Env3FlameFrost — the surround for spread III. Flame & Frost: "The Divided Balustrade".
 * One continuous 360 panorama (Textures/Env/3/panorama.png): a stone terrace on a headland, a balustrade all
 * round. Left = winter (frozen sea, cerulean sky, frost on the balusters); right = fire (sunset sea, flame
 * clouds); straight ahead a giant baluster on the horizon whose body is a window of noon sky and a cloud
 * (daylight inside the object); behind the reader both seasons dissolve into pearl dawn mist.
 * Architecture: an asymmetric split cliff — a far, low, jagged ice ridge on the left (r 1.15) and a near,
 * tall, enveloping flame wall on the right (r 0.75) — plus a low foreground balustrade band.
 * Living details: a cold moon and a warm sun disc breathing on opposite sides, and the light-mood breathing.
 */

import type { EnvSpec } from "../BtpEnvironment";
import { SPREAD_LIGHTS } from "../BtpLightRig";

export function env3FlameFrost(): EnvSpec {
  const light = SPREAD_LIGHTS[2];
  return {
    id: "env3-flame-frost",
    panoramaTex: "Assets/BookPages/Textures/Env/3/panorama.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../Textures/Env/3/panorama.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.2,
    wallLayout: {
      kind: "cliff",
      segments: [
        // Frost half: far, low, jagged ice ridge.
        { fromDeg: -100, toDeg: 0, radius: 1.15, height: 0.55, lift: -0.04, source: "panorama", ridge: 0.1 },
        // Flame half: near, tall, enveloping.
        { fromDeg: 0, toDeg: 100, radius: 0.75, height: 0.85, lift: -0.04, source: "panorama" },
        // Foreground balustrade band, same projected image.
        { fromDeg: -100, toDeg: 100, radius: 0.65, height: 0.1, lift: -0.05, source: "panorama", brightness: 0.9 },
      ],
    },
    palette: {
      wall: new vec4(0.62, 0.64, 0.68, 1),
      trim: new vec4(0.91, 0.86, 0.77, 1), // stone #E8DCC4
      sky: new vec4(0.43, 0.61, 0.84, 1), // cerulean #6E9BD6
    },
    fog: { color: new vec4(0.93, 0.9, 0.89, 1), density: 0.25, start: 0.9 }, // pearl mist
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.5, strength: 0.35, brightness: 0.55, breathe: 0.15 },
    props: [
      { name: "FrostMoon", kind: "moon", angleDeg: -52, radius: 1.0, width: 0.07, height: 0.07, lift: 0.28, tint: new vec4(0.61, 0.77, 0.9, 1), brightness: 0.55 },
      { name: "FlameSun", kind: "sun", angleDeg: 52, radius: 0.68, width: 0.09, height: 0.09, lift: 0.2, tint: new vec4(1, 0.87, 0.65, 1), brightness: 0.55 },
    ],
  };
}
