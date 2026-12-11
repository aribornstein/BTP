/* V. Empire of Time — storyboard surround (twin of Assets/BookPages/Scripts/Btp/env/Env5Empire.ts).
 * "The Avenue Under Two Skies": walls dissolve into a formal garden avenue — noon sky above, night hedges and
 * lamps below, pale daytime moon on the right. Panorama composed procedurally (seamless 360 equirect). */
(() => {
  'use strict';
  window.BTPEnv.register(4, {
    id: 'env5-empire',
    panoramaTex: 'media/env/5/panorama.webp',
    panoramaMapping: 'equirect',
    panoramaYawDeg: 0,
    horizon: 0.2,
    wallLayout: {
      kind: 'open-sky',
      segments: [
        { fromDeg: -150, toDeg: 150, radius: 2.0, height: 1.4, lift: -0.055, source: 'panorama', brightness: 1 },
        { fromDeg: -105, toDeg: -35, radius: 0.7, height: 0.14, lift: -0.02, source: 'tint', tint: '#4D6E80', brightness: 0.55 },
        { fromDeg: 35, toDeg: 105, radius: 0.7, height: 0.14, lift: -0.02, source: 'tint', tint: '#30497A', brightness: 0.55 },
      ],
    },
    palette: {
      background: 'linear-gradient(180deg, #8FBCE6 0%, #A9CBEA 45%, #3E5A6E 100%)',
      wall: '#3E5A6E',
      trim: '#FFD58A',
      sky: '#8FBCE6',
    },
    fog: { color: '#8FBCE6', density: 0.15, start: 1.2 },
    lightMood: { sun: '#FFE3B01f', moon: '#B4D2EE26', vignette: '#2E4A7A40', sunWeight: 0.55, strength: 0.4, brightness: 0.55, breathe: 0.12 },
    props: [],
    browser: { filter: 'saturate(.95)', opacity: 0.85 },
  });
})();
