/* II. The Treachery of Reflection — storyboard surround "The Mirrored Gallery"
 * (twin of Assets/BookPages/Scripts/Btp/env/Env2Reflection.ts). One seamless 360 panorama
 * (media/env/2/panorama.webp) ray-cast from a narrow gallery: day-blue left wall, dusk-lilac right wall,
 * mirrors that hold sky, bowler hats on pegs, one apple only on the left. Walls: tall narrow sides
 * falling away + a lower, deeper end wall. */
(() => {
  'use strict';
  window.BTPEnv.register(1, {
    id: 'env2-reflection',
    panoramaTex: 'media/env/2/panorama.webp',
    panoramaMapping: 'equirect',
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: {
      kind: 'corridor',
      segments: [
        { fromDeg: -140, toDeg: -38, radius: 0.74, height: 0.9, lift: -0.06, taper: 0.3, source: 'panorama' },
        { fromDeg: -38, toDeg: 38, radius: 1.5, height: 0.8, lift: -0.06, source: 'panorama' },
        { fromDeg: 38, toDeg: 140, radius: 0.74, height: 0.9, lift: -0.06, taper: 0.3, source: 'panorama' },
      ],
    },
    palette: {
      background: 'linear-gradient(180deg, #d4cfe0 0%, #c9c2d2 60%, #b8b4bf 100%)',
      wall: '#a9b4c8',
      trim: '#cfc6b8',
      sky: '#7FA6C8',
    },
    fog: { color: '#C9C2D2', density: 0.35, start: 1.2 },
    lightMood: { sun: '#FFD89826', moon: '#8AB4DC1f', vignette: '#6B687033', sunWeight: 0.55, strength: 0.15, brightness: 0.55 },
    props: [
      { name: 'MirrorSkyLeft', kind: 'sky-window', angleDeg: -40, radius: 0.72, width: 0.1, height: 0.2, lift: 0.14, tint: '#7FA6C8', brightness: 0.35 },
      { name: 'MirrorSkyRight', kind: 'sky-window', angleDeg: 40, radius: 0.72, width: 0.1, height: 0.2, lift: 0.14, tint: '#A99AB4', brightness: 0.35 },
    ],
    browser: { filter: 'saturate(.95)', opacity: 0.85 },
  });
})();
