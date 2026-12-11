/* II. Not to Be Reproduced — storyboard surround (twin of Assets/BookPages/Scripts/Btp/env/Env2*.ts).
 * Owned by the spread 2 art pass; see docs/ENVIRONMENTS.md.
 * STUB: the current Blue Salon look as ONE continuous panorama strip (no tiled walls, no repeating panels).
 * Replace panoramaTex with storyboard/media/env/2/panorama.webp and give the spread its own wallLayout. */
(() => {
  'use strict';
  window.BTPEnv.register(1, {
    id: 'env2-reflection',
    panoramaTex: '../Assets/Background/Blue%20Salon/Blue%20Salon%20-%20360%20panorama%202048.png',
    panoramaMapping: 'equirect',
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: {
      kind: 'room',
      segments: [{ fromDeg: -126, toDeg: 126, radius: 0.9, height: 0.55, lift: -0.055, source: 'panorama' }],
    },
    palette: {
      background: 'linear-gradient(180deg, #6f9fd6 0%, #7fa9dc 55%, #5d86bb 100%)',
      wall: '#5d86bb',
      trim: '#7fa9dc',
      sky: '#9CC4E6',
    },
    fog: { color: '#9CC4E6', density: 0, start: 0.8 },
    lightMood: { sun: '#FFE3B01f', moon: '#7BA7D226', vignette: '#1B255080', sunWeight: 0.2, strength: 0, brightness: 1 },
    props: [],
    browser: { filter: 'blur(2.5px) saturate(.9)', opacity: 0.5 },
  });
})();
