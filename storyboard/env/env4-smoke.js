/* IV. Smoke - storyboard surround (twin of Assets/BookPages/Scripts/Btp/env/Env4Smoke.ts).
 * Paris salon completed all the way round; one seamless 360 panorama (media/env/4/panorama.webp). */
(() => {
  "use strict";
  window.BTPEnv.register(3, {
    id: "env4-smoke",
    panoramaTex: "media/env/4/panorama.webp",
    panoramaMapping: "equirect",
    panoramaYawDeg: 0,
    horizon: 0.22,
    wallLayout: {
      kind: "room",
      segments: [{ fromDeg: -135, toDeg: 135, radius: 0.95, height: 1.0, lift: 0.02, source: "panorama" }],
    },
    palette: {
      background: "linear-gradient(180deg, #b9c3cc 0%, #a9b7c2 55%, #b07a4a 100%)",
      wall: "#A9B7C2",
      trim: "#D9B27A",
      sky: "#7FA4D8",
    },
    fog: { color: "#9A98A0", density: 0, start: 0.8 },
    lightMood: { sun: "#FFCF9033", moon: "#7FA4D826", vignette: "#1B255060", sunWeight: 0.6, strength: 0.15, brightness: 0.55 },
    props: [],
    browser: { filter: "saturate(.95)", opacity: 0.75 },
  });
})();
