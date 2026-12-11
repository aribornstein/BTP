/* Per-spread environments for the storyboard (browser twin of Assets/BookPages/Scripts/Btp/BtpEnvironment.ts).
 * Each spread registers ONE spec from its own file (storyboard/env/env1-affinities.js ... env5-empire.js).
 * The surround is a single continuous panorama: every wall segment is filled from one userSpaceOnUse
 * pattern covering 360 x 180 degrees, so two segments show different parts of the same image and
 * nothing is tiled. See docs/ENVIRONMENTS.md for the spec contract.
 *
 * Coordinates: x = angle around the book in degrees (0 = behind the book, + = reader's right),
 * y = -elevation in degrees (screen down). Distances in specs are multiples of the spread width,
 * exactly as in the Lens spec, and are projected with the same cylinder math. */
(() => {
  'use strict';

  const DEF = { radius: 0.9, height: 0.55, lift: -0.055, horizon: 0.22 };
  const FADE_MS = 1200;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const specs = [];
  let host = null;
  let current = null; // { level, el }
  let yaw = 0;
  let pitch = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const deg = r => (r * 180) / Math.PI;
  const hash = (i, seed) => { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  const elev = (spec, y, r) => -deg(Math.atan2(y - (spec.horizon ?? DEF.horizon), r));
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  /** Same top-edge rule as the Lens builder (taper for corridors, deterministic ridge for cliffs). */
  function topAt(seg, t, col, seed) {
    let k = 1;
    if (seg.taper) k *= 1 - seg.taper * Math.abs(t - 0.5) * 2;
    if (seg.ridge) k *= 1 - seg.ridge * 0.5 * (0.6 * hash(col, seed) + 0.4 * hash(Math.floor(col / 3), seed + 7));
    return Math.max(0.05, k);
  }

  /** One continuous strip outline (+ arch openings as evenodd holes). */
  function segmentPath(spec, seg, seed) {
    const r = seg.radius ?? DEF.radius, h = seg.height ?? DEF.height, lift = seg.lift ?? DEF.lift;
    const cols = Math.max(4, Math.ceil(Math.abs(seg.toDeg - seg.fromDeg) / 3));
    const top = [], bottom = [];
    for (let c = 0; c <= cols; c++) {
      const t = c / cols, x = seg.fromDeg + (seg.toDeg - seg.fromDeg) * t;
      top.push(`${x.toFixed(2)} ${elev(spec, lift + h * topAt(seg, t, c, seed), r).toFixed(2)}`);
      bottom.push(`${x.toFixed(2)} ${elev(spec, lift, r).toFixed(2)}`);
    }
    let d = `M${top.join('L')}L${bottom.reverse().join('L')}Z`;
    const n = seg.arches || 0;
    if (n > 0) {
      const spring = seg.archSpring ?? 0.6, bay = (seg.toDeg - seg.fromDeg) / n, open = 0.62;
      const yb = elev(spec, lift, r), ys = elev(spec, lift + h * spring, r);
      const headH = elev(spec, lift + h * (spring + (1 - spring) * 0.55), r);
      for (let i = 0; i < n; i++) {
        const cx = seg.fromDeg + bay * (i + 0.5), hw = (bay * open) / 2;
        d += `M${(cx - hw).toFixed(2)} ${yb.toFixed(2)}V${ys.toFixed(2)}A${hw.toFixed(2)} ${Math.abs(ys - headH).toFixed(2)} 0 0 1 ${(cx + hw).toFixed(2)} ${ys.toFixed(2)}V${yb.toFixed(2)}Z`;
      }
    }
    return d;
  }

  function propRect(spec, p) {
    const r = p.radius ?? 0.85, w = p.width ?? 0.12, h = p.height ?? 0.12, lift = p.lift ?? 0.2;
    const half = deg(Math.atan2(w / 2, r));
    const y0 = elev(spec, lift + h, r), y1 = elev(spec, lift, r);
    return { x: p.angleDeg - half, y: y0, w: half * 2, h: y1 - y0 };
  }

  function build(level, spec) {
    const el = document.createElement('div');
    el.className = 'env-layer';
    el.dataset.env = spec.id;
    const pal = spec.palette, mood = spec.lightMood, fog = spec.fog;
    el.style.background = pal.background || `linear-gradient(180deg, ${pal.sky} 0%, ${pal.wall} 100%)`;
    const pid = `env-pano-${esc(spec.id)}`;
    const pano = spec.panoramaTex
      ? `<pattern id="${pid}" patternUnits="userSpaceOnUse" x="-180" y="-90" width="360" height="180">` +
        `<image href="${esc(spec.panoramaTex)}" x="0" y="0" width="360" height="180" preserveAspectRatio="none"/></pattern>`
      : '';
    // Seamless panorama yaw: the image is offset, never repeated; segments stay inside -180..180.
    const yawShift = -(spec.panoramaYawDeg || 0);
    const walls = (spec.wallLayout.segments || []).map((seg, i) => {
      const fill = (seg.source || 'panorama') === 'panorama' && spec.panoramaTex ? `url(#${pid})` : (seg.tint || pal.trim);
      const tint = seg.tint && (seg.source || 'panorama') === 'panorama'
        ? `<path d="${segmentPath(spec, seg, i + 1)}" fill="${seg.tint}" fill-rule="evenodd" style="mix-blend-mode:multiply"/>` : '';
      const fogK = Math.max(0, Math.min(1, ((seg.radius ?? DEF.radius) - (fog.start ?? 0.8)))) * (fog.density || 0);
      const fogPath = fogK > 0 ? `<path d="${segmentPath(spec, seg, i + 1)}" fill="${fog.color}" fill-opacity="${fogK.toFixed(3)}" fill-rule="evenodd"/>` : '';
      return `<g opacity="${(seg.brightness ?? 1).toFixed(3)}"><path d="${segmentPath(spec, seg, i + 1)}" fill="${fill}" fill-rule="evenodd"/>${tint}${fogPath}</g>`;
    }).join('');
    const props = (spec.props || []).map(p => {
      const b = propRect(spec, p);
      const fill = p.tint || (p.kind === 'sky-window' || p.kind === 'cloud' ? pal.sky : pal.trim);
      const shape = p.kind === 'sun' || p.kind === 'moon'
        ? `<ellipse cx="${(b.x + b.w / 2).toFixed(2)}" cy="${(b.y + b.h / 2).toFixed(2)}" rx="${(b.w / 2).toFixed(2)}" ry="${(b.h / 2).toFixed(2)}" fill="${fill}"/>`
        : p.texHref
          ? `<image href="${esc(p.texHref)}" x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" preserveAspectRatio="none"/>`
          : `<rect x="${b.x.toFixed(2)}" y="${b.y.toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" fill="${fill}"/>`;
      return `<g opacity="${(p.brightness ?? 1).toFixed(3)}" data-prop="${esc(p.name)}">${shape}</g>`;
    }).join('');
    const fx = spec.browser || {};
    el.innerHTML =
      `<svg class="env-world" viewBox="-36 -20 72 40" preserveAspectRatio="xMidYMid slice" style="filter:${fx.filter || 'none'};opacity:${fx.opacity ?? 1}">` +
      `<defs>${pano}</defs><g class="env-yaw"><g transform="translate(${yawShift} 0)">${walls}${props}</g></g></svg>` +
      `<div class="env-mood" style="background:radial-gradient(ellipse at 50% 42%, transparent 35%, ${mood.vignette || '#1B255080'} 100%),` +
      `linear-gradient(90deg, ${mood.sun} 0, transparent 30%, transparent 70%, ${mood.moon} 100%)"></div>`;
    return el;
  }

  function pose() {
    if (!current) return;
    const g = current.el.querySelector('.env-yaw');
    if (g) g.setAttribute('transform', `translate(${(-yaw).toFixed(2)} ${(-pitch).toFixed(2)})`);
  }

  /** Show `level`'s environment, cross-fading from the previous one. */
  function apply(level) {
    host = host || document.getElementById('env');
    if (!host) return;
    if (current && current.level === level) return;
    const spec = specs[level] || specs[0];
    if (!spec) return;
    const el = build(level, spec);
    host.appendChild(el);
    const old = current;
    current = { level, el };
    pose();
    // Next frame: fade in the new layer over the old, then drop the old one.
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    if (old) setTimeout(() => old.el.remove(), reduced.matches ? 0 : FADE_MS + 100);
  }

  window.addEventListener('pointermove', e => {
    if (reduced.matches) return;
    yaw = ((e.clientX / Math.max(1, innerWidth)) - 0.5) * 8;
    pitch = ((e.clientY / Math.max(1, innerHeight)) - 0.5) * 2;
    pose();
  }, { passive: true });

  window.BTPEnv = {
    specs,
    /** Called once per spread file: BTPEnv.register(0, spec). */
    register(level, spec) { specs[level] = spec; },
    apply,
    segmentPath,
  };
})();
