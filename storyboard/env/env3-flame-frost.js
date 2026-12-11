/* III. Flame & Frost — storyboard surround (twin of Assets/BookPages/Scripts/Btp/env/Env3FlameFrost.ts).
 * "The Divided Balustrade": one seamless 360 panorama (storyboard/media/env/3/panorama.webp) — frozen sea &
 * cerulean sky on the left, sunset sea & flame clouds on the right, a giant baluster window of noon sky ahead,
 * pearl dawn mist behind. Asymmetric split cliff: far/low frost ridge, near/tall flame wall, foreground band. */
(() => {
  'use strict';
  window.BTPEnv.register(2, {
    id: 'env3-flame-frost',
    panoramaTex: 'media/env/3/panorama.webp',
    panoramaMapping: 'equirect',
    panoramaYawDeg: 0,
    horizon: 0.2,
    wallLayout: {
      kind: 'cliff',
      segments: [
        { fromDeg: -100, toDeg: 0, radius: 1.15, height: 0.55, lift: -0.04, source: 'panorama', ridge: 0.1 },
        { fromDeg: 0, toDeg: 100, radius: 0.75, height: 0.85, lift: -0.04, source: 'panorama' },
        { fromDeg: -100, toDeg: 100, radius: 0.65, height: 0.1, lift: -0.05, source: 'panorama', brightness: 0.9 },
      ],
    },
    palette: {
      background: 'linear-gradient(90deg, #9DB8CF 0%, #E6EEF6 40%, #F2B48A 62%, #D9714F 100%)',
      wall: '#9fa4ad',
      trim: '#E8DCC4',
      sky: '#6E9BD6',
    },
    fog: { color: '#EDE6E2', density: 0.25, start: 0.9 },
    lightMood: { sun: '#FFDDA61f', moon: '#9CC4E626', vignette: '#1B255040', sunWeight: 0.5, strength: 0.35, brightness: 0.55 },
    props: [
      { name: 'FrostMoon', kind: 'moon', angleDeg: -52, radius: 1.0, width: 0.07, height: 0.07, lift: 0.28, tint: '#9CC4E6', brightness: 0.55 },
      { name: 'FlameSun', kind: 'sun', angleDeg: 52, radius: 0.68, width: 0.09, height: 0.09, lift: 0.2, tint: '#FFDDA6', brightness: 0.55 },
    ],
    browser: { filter: 'blur(1px) saturate(1)', opacity: 0.85 },
  });
})();
