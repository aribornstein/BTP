/**
 * Env1Affinities — the surround for spread I. Elective Affinities: "The Two-Coloured Loggia".
 * A loggia of two walls (turquoise left, terracotta right, split exactly on the spine) with tall round
 * arches open to a calm sea. One arch is blind: its flat wall is painted with daytime sky and a cloud
 * (daylight inside the object). A white linen curtain hangs in the nearest right arch.
 * One continuous 4096x2048 equirect panorama (Textures/Env/1/panorama.png) — no repeated image.
 * Formation: open arc, -108..+108 deg, r 0.85W, h 0.75W; arches differ left/right; behind the reader is
 * left open (the real room shows through). Panorama is painted for horizon = 0.22, radius 0.85.
 * Living details: breathing light, drifting cumulus in the left arch, a dove crossing the far right arch.
 * Twin: storyboard/env/env1-affinities.js
 */

import type { EnvSpec, WallSegment, EnvProp } from "../BtpEnvironment";
import { SPREAD_LIGHTS } from "../BtpLightRig";

function hex(s: string, a: number = 1): vec4 {
  return new vec4(parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255, a);
}

export function env1Affinities(): EnvSpec {
  const light = SPREAD_LIGHTS[0];
  const R = 0.85;
  const H = 0.75;
  const segs: WallSegment[] = [
    // left: turquoise, arches centred -87 (blind, painted sky) and -45 (open sea)
    { fromDeg: -108, toDeg: -24, radius: R, height: H, lift: 0, source: "panorama", arches: 2, archSpring: 0.6 },
    // spine wall straight behind the book: plain, quiet zone
    { fromDeg: -24, toDeg: 24, radius: R, height: H, lift: 0, source: "panorama" },
    // right: terracotta, arches centred +45 (linen curtain) and +87
    { fromDeg: 24, toDeg: 108, radius: R, height: H, lift: 0, source: "panorama", arches: 2, archSpring: 0.6 },
  ];
  // Far sea/sky seen through each arch: same panorama, same eye, farther cylinder (arch openings show it).
  const BR = 1.6;
  for (const c of [-87, -45, 45, 87]) {
    segs.push({ fromDeg: c - 13, toDeg: c + 13, radius: BR, height: 1.157, lift: -0.194, source: "panorama" });
  }
  const props: EnvProp[] = [
    { name: "pilaster-left", kind: "column", angleDeg: -65, radius: 0.8, width: 0.05, height: 0.8, lift: 0, tint: hex("#D8CDB8"), brightness: 0.8 },
    { name: "pilaster-right", kind: "column", angleDeg: 65, radius: 0.8, width: 0.05, height: 0.8, lift: 0, tint: hex("#D8CDB8"), brightness: 0.8 },
    {
      name: "cloud-drift", kind: "cloud", angleDeg: -42, radius: 0.84, width: 0.2, height: 0.075, lift: 0.35, brightness: 0.8,
      loadTex: () => requireAsset("../../../Textures/Env/1/prop-cloud.png") as Asset,
    },
    {
      name: "dove-cross", kind: "custom", angleDeg: 87, radius: 0.84, width: 0.09, height: 0.09, lift: 0.3, brightness: 0.9,
      loadTex: () => requireAsset("../../../Textures/Joy/01_Affinities/Elements/original-painted-dove-in-flight.png") as Asset,
    },
  ];
  return {
    id: "env1-affinities",
    panoramaTex: "Assets/BookPages/Textures/Env/1/panorama.png",
    // requireAsset needs a literal path (resolved at build time), relative to this file.
    loadPanorama: () => requireAsset("../../../Textures/Env/1/panorama.png") as Asset,
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: { kind: "arcade", segments: segs },
    palette: {
      // wall is multiplied with the panorama: keep it white so the painted colours show as made.
      wall: new vec4(1, 1, 1, 1),
      trim: hex("#D8CDB8"),
      sky: hex("#A9CBE3"),
    },
    fog: { color: hex("#D9E6EA"), density: 0, start: 1.0 },
    lightMood: { sun: light.sun, moon: light.moon, sunWeight: 0.55, strength: 0.25, brightness: 0.55, breathe: 0.12 },
    props: props,
  };
}
