/* I. Elective Affinities — storyboard surround "The Two-Coloured Loggia"
 * (twin of Assets/BookPages/Scripts/Btp/env/Env1Affinities.ts; see docs/ENVIRONMENTS.md).
 * One continuous 4096x2048 panorama (media/env/1/panorama.webp), painted procedurally from the spread's
 * palette: turquoise left wall / terracotta right wall split on the spine, round arches onto a calm sea,
 * a blind arch painted with sky and cloud, a linen curtain in the nearest right arch.
 * Living details (CSS, slow, off under prefers-reduced-motion): drifting cumulus, a dove crossing the far
 * right arch, a slow light breath. */
(() => {
  'use strict';
  const R = 0.85, H = 0.75, BR = 1.6;
  const segments = [
    { fromDeg: -108, toDeg: -24, radius: R, height: H, lift: 0, source: 'panorama', arches: 2, archSpring: 0.6 },
    { fromDeg: -24, toDeg: 24, radius: R, height: H, lift: 0, source: 'panorama' },
    { fromDeg: 24, toDeg: 108, radius: R, height: H, lift: 0, source: 'panorama', arches: 2, archSpring: 0.6 },
  ];
  // far sea/sky behind each arch opening (same panorama, same eye)
  [-87, -45, 45, 87].forEach(c => segments.unshift({ fromDeg: c - 13, toDeg: c + 13, radius: BR, height: 1.157, lift: -0.194, source: 'panorama' }));

  // slow living details, scoped to this env's props
  if (!document.getElementById('env1-motion')) {
    const st = document.createElement('style');
    st.id = 'env1-motion';
    st.textContent =
      '@keyframes env1-cloud{0%{transform:translateX(-1.6px)}100%{transform:translateX(1.6px)}}' +
      '@keyframes env1-dove{0%,55%{opacity:0;transform:translateX(-6px)}62%{opacity:.9}90%{opacity:.9}100%{opacity:0;transform:translateX(6px)}}' +
      '@keyframes env1-breath{0%,100%{opacity:1}50%{opacity:.93}}' +
      '@media (prefers-reduced-motion:no-preference){' +
      '[data-env="env1-affinities"] [data-prop="cloud-drift"]{mix-blend-mode:screen;animation:env1-cloud 40s ease-in-out infinite alternate}' +
      '[data-env="env1-affinities"] [data-prop="dove-cross"]{animation:env1-dove 40s linear infinite}' +
      '[data-env="env1-affinities"] .env-world{animation:env1-breath 14s ease-in-out infinite}}' +
      '[data-env="env1-affinities"] [data-prop="cloud-drift"]{mix-blend-mode:screen}';
    document.head.appendChild(st);
  }

  window.BTPEnv.register(0, {
    id: 'env1-affinities',
    panoramaTex: 'media/env/1/panorama.webp',
    panoramaMapping: 'equirect',
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: { kind: 'arcade', segments },
    palette: {
      background: 'linear-gradient(180deg, #a9cbe3 0%, #d9e6ea 55%, #d8cdb8 100%)',
      wall: '#ffffff',
      trim: '#D8CDB8',
      sky: '#A9CBE3',
    },
    fog: { color: '#D9E6EA', density: 0, start: 1.0 },
    lightMood: { sun: '#FFE3B02a', moon: '#9CC4E624', vignette: '#1B255040', sunWeight: 0.55, strength: 0.25, brightness: 0.55 },
    props: [
      { name: 'pilaster-left', kind: 'column', angleDeg: -65, radius: 0.8, width: 0.05, height: 0.8, lift: 0, tint: '#D8CDB8', brightness: 0.8 },
      { name: 'pilaster-right', kind: 'column', angleDeg: 65, radius: 0.8, width: 0.05, height: 0.8, lift: 0, tint: '#D8CDB8', brightness: 0.8 },
      { name: 'cloud-drift', kind: 'cloud', angleDeg: -42, radius: 0.84, width: 0.2, height: 0.075, lift: 0.35, brightness: 0.8, texHref: 'media/env/1/prop-cloud.webp' },
      { name: 'dove-cross', kind: 'custom', angleDeg: 87, radius: 0.84, width: 0.09, height: 0.09, lift: 0.3, brightness: 0.9, texHref: 'media/env/1/prop-dove.webp' },
    ],
    browser: { filter: 'none', opacity: 0.95 },
  });
})();
