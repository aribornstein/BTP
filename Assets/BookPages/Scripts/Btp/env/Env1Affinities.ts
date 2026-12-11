/**
 * Env1Affinities — the surround for spread I. Elective Affinities (the egg in the cage).
 * Owned by the spread 1 art pass. See docs/ENVIRONMENTS.md for the EnvSpec contract.
 *
 * STUB: returns the current Blue Salon look (one continuous panorama strip, no per-wall repeats) so the
 * project compiles. Replace with this spread's own panorama (Assets/BookPages/Textures/Env/1/) and
 * architecture. Suggested direction: 'room' — a closed salon; the cage's daylight egg as a sky window.
 */

import type { EnvSpec } from "../BtpEnvironment";
import { PALETTE, SPREAD_LIGHTS } from "../BtpLightRig";

export function env1Affinities(): EnvSpec {
  const light = SPREAD_LIGHTS[0];
  return {
    id: "env1-affinities",
    panoramaTex: "Assets/Background/Blue Salon/Blue Salon - 360 panorama 2048.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../../Background/Blue Salon/Blue Salon - 360 panorama 2048.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: {
      kind: "room",
      // The old enclosure's 252 deg arc, now one continuous strip.
      segments: [{ fromDeg: -126, toDeg: 126, radius: 0.9, height: 0.55, lift: -0.055, source: "panorama" }],
    },
    palette: {
      wall: new vec4(0.45, 0.45, 0.5, 1),
      trim: new vec4(PALETTE.MAGRITTE_SKY.x * 0.16, PALETTE.MAGRITTE_SKY.y * 0.16, PALETTE.MAGRITTE_SKY.z * 0.16, 1),
      sky: PALETTE.MAGRITTE_SKY,
    },
    fog: { color: PALETTE.MAGRITTE_SKY, density: 0, start: 0.8 },
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.2, strength: 0, brightness: 1, breathe: 0 },
    props: [],
  };
}
