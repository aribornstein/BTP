/* Ending: "The Rain of Golconda" — a quiet rain of bowler hats; a green apple hovers over the hero hat
 * (The Son of Man); tip the hat and the sky-bird bursts out. Classic script: no modules, runs under file://.
 * Layer order (back to front): sky, far hats, mid hats, credits, hero hat, bird (behind apple), apple,
 * bird (in front of apple), near hats, UI. So the bird weaves *between* the hat layers.
 */
(function () {
  'use strict';
  var D = window.BTPEndingDirector;
  if (!D) return;

  var W = 900, H = 600;
  var HERO = { x: 450, y: 330, scale: 1.9 };
  var FLIGHT_END = 3.0, HUSH_END = 7.5, GLIDE = 2.4, IDLE_TIP = 15, DESCENT = 1.6, STAGGER = 0.18;
  var APPLE_DY = -100;            // apple centre above the hero brim (px, pre-bob)
  var CIRCLE_RX = 54, CIRCLE_RY = 22;
  var st = null;

  // [x, y, layer]  layer 0 far, 1 mid, 2 near
  var HATS = [
    [120, 110, 0], [300, 55, 0], [600, 60, 0], [780, 120, 0], [60, 340, 0], [840, 360, 0],
    [190, 235, 1], [710, 235, 1], [250, 425, 1], [660, 430, 1], [450, 530, 1],
    [75, 520, 2], [830, 510, 2], [310, 125, 2], [640, 160, 2], [760, 430, 2]
  ];
  var LAYER = [
    { scale: 0.55, opacity: 0.68, sway: 3 },
    { scale: 0.82, opacity: 0.85, sway: 5 },
    { scale: 1.15, opacity: 1, sway: 8 }
  ];

  function build(ctx) {
    var S = ctx.shared, P = S.PALETTE, el = S.svgEl, root = ctx.layer;
    var s = {
      S: S, P: P, el: el, phase: 0, hats: [], t0Hero: HUSH_END, releaseT: -1, choiceT: 0, idleT: 0,
      wingTick: 0, calls: 0, callT: 0, chimed: false, tapCount: 0, bar: null, hasChoice: false,
      credits: null, tilt: 0, bx: 0, by: 0, bAngle: 0, lastBx: 0, lastBy: 0, birdFront: null, tipped: false, cleanup: []
    };
    var defs = el('defs', null, root);
    var sg = el('linearGradient', { id: 'gc-sky', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#9fc9ea' }, sg);
    el('stop', { offset: 0.7, 'stop-color': '#cfe4f4' }, sg);
    el('stop', { offset: 1, 'stop-color': '#eaf1f4' }, sg);
    var ink = el('linearGradient', { id: 'gc-ink', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#3b4c5c' }, ink);
    el('stop', { offset: 0.55, 'stop-color': '#232f39' }, ink);
    el('stop', { offset: 1, 'stop-color': '#151d24' }, ink);
    var band = el('linearGradient', { id: 'gc-band', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#d5ecff' }, band);
    el('stop', { offset: 1, 'stop-color': '#7fb3e0' }, band);
    var gilt = el('linearGradient', { id: 'gc-gilt', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    el('stop', { offset: 0, 'stop-color': '#f4dba0' }, gilt);
    el('stop', { offset: 0.5, 'stop-color': P.gilt }, gilt);
    el('stop', { offset: 1, 'stop-color': '#a47b3f' }, gilt);
    var cav = el('radialGradient', { id: 'gc-cavity', cx: 0.5, cy: 0.5, r: 0.55 }, defs);
    el('stop', { offset: 0, 'stop-color': '#f8fcff' }, cav);
    el('stop', { offset: 1, 'stop-color': '#8fc0ea' }, cav);
    var ap = el('radialGradient', { id: 'gc-apple', cx: 0.36, cy: 0.3, r: 0.85 }, defs);
    el('stop', { offset: 0, 'stop-color': '#cdf59a' }, ap);
    el('stop', { offset: 0.45, 'stop-color': '#7cc247' }, ap);
    el('stop', { offset: 1, 'stop-color': '#2f6a2a' }, ap);
    var glow = el('radialGradient', { id: 'gc-glow' }, defs);
    el('stop', { offset: 0, 'stop-color': '#d7ffb0', 'stop-opacity': 0.55 }, glow);
    el('stop', { offset: 1, 'stop-color': '#d7ffb0', 'stop-opacity': 0 }, glow);
    el('clipPath', { id: 'gc-clip' }, defs).appendChild(el('rect', { x: 15, y: 27, width: 870, height: 553 }));
    root.setAttribute('clip-path', 'url(#gc-clip)');
    var bl = el('filter', { id: 'gc-blur', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 8 }, bl);

    s.sky = el('g', { opacity: 0 }, root);
    el('rect', { x: 15, y: 27, width: 870, height: 553, fill: 'url(#gc-sky)' }, s.sky);
    [[170, 150, 90, 20], [330, 200, 120, 24], [700, 120, 110, 22], [780, 300, 100, 20], [140, 430, 130, 22], [560, 470, 120, 20]].forEach(function (c) {
      el('ellipse', { cx: c[0], cy: c[1], rx: c[2], ry: c[3], fill: '#ffffff', opacity: 0.45, filter: 'url(#gc-blur)' }, s.sky);
    });

    s.layers = [el('g', null, root), el('g', null, root)];
    s.creditsLayer = el('g', null, root);
    s.birdUnder = el('g', null, root);
    s.hero = el('g', { opacity: 0 }, root);
    s.birdBehind = el('g', null, root);
    s.appleG = el('g', { opacity: 0 }, root);
    s.birdFrontLayer = el('g', null, root);
    s.nearLayer = el('g', null, root);
    s.bird = S.createBird(s.birdFrontLayer);
    s.bird.group.setAttribute('opacity', 0);

    // hero hat: cavity, hat (back brim + crown + band), trembling front lip, hit area, focus ring
    s.cavity = el('ellipse', { cx: -6, cy: 5, rx: 40, ry: 9, fill: 'url(#gc-cavity)', opacity: 0 }, s.hero);
    s.heroHat = el('g', null, s.hero);
    s.heroParts = hatParts(s.heroHat, el, '');
    s.hint = el('ellipse', { cx: 0, cy: -10, rx: 62, ry: 38, fill: 'none', stroke: P.gilt, 'stroke-width': 1.2, 'stroke-dasharray': '3 7', opacity: 0 }, s.hero);
    s.focusRing = el('ellipse', { cx: 0, cy: -16, rx: 64, ry: 46, fill: 'none', stroke: '#fff', 'stroke-width': 2.2, opacity: 0 }, s.hero);
    s.hit = el('rect', { x: -58, y: -54, width: 116, height: 70, fill: '#000', 'fill-opacity': 0, 'pointer-events': 'none' }, s.hero);
    // #ending-layer is aria-hidden: the hit area is pointer-only (keyboard users get the
    // "Tip the hat" button and Space/Enter), so it must not be focusable.

    buildApple(s, el);

    HATS.forEach(function (h, i) {
      var L = LAYER[h[2]];
      var parent = h[2] === 2 ? s.nearLayer : s.layers[h[2]];
      var g = el('g', { opacity: 0 }, parent);
      hatParts(g, el, '');
      s.hats.push({ g: g, x: h[0], y: h[1], layer: h[2], sc: L.scale, op: L.opacity, delay: i * STAGGER, ph: i * 1.37, rot: 0, tapped: false, sk: 1 });
    });
    return s;
  }

  /* One bowler in local coords: brim rx 50 at y=0, crown dome to y=-48. Returns {lip}. */
  function hatParts(g, el) {
    // back half of the brim + gilt contour
    el('ellipse', { cx: 0, cy: 0, rx: 50, ry: 9, fill: 'url(#gc-ink)', stroke: 'url(#gc-gilt)', 'stroke-width': 1.8 }, g);
    el('ellipse', { cx: 0, cy: 1.4, rx: 47, ry: 7, fill: 'none', stroke: '#b9d6ee', 'stroke-width': 0.7, opacity: 0.55 }, g);
    // crown (rounded dome)
    el('path', { d: 'M-31 -2 C-34 -30 -20 -49 0 -49 C20 -49 34 -30 31 -2 C18 4 -18 4 -31 -2 Z', fill: 'url(#gc-ink)', stroke: 'url(#gc-gilt)', 'stroke-width': 1.3, 'stroke-linejoin': 'round' }, g);
    el('path', { d: 'M-22 -36 C-18 -44 -8 -47 2 -47', fill: 'none', stroke: '#c9e2f7', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.45 }, g);
    // luminous sky hatband
    el('path', { d: 'M-31.6 -3 C-31.4 -9 -31 -12 -30.6 -15 C-10 -9 10 -9 30.6 -15 C31 -12 31.4 -9 31.6 -3 C18 3 -18 3 -31.6 -3 Z', fill: 'url(#gc-band)', stroke: 'url(#gc-gilt)', 'stroke-width': 0.9 }, g);
    el('path', { d: 'M-28 -9 C-10 -4 10 -4 28 -9', fill: 'none', stroke: '#fff', 'stroke-width': 1, opacity: 0.7, 'stroke-linecap': 'round' }, g);
    // front lip of the brim (crisp gilt rim), trembles on its own
    var lip = el('g', null, g);
    el('path', { d: 'M-50 0 C-40 11 40 11 50 0', fill: 'none', stroke: 'url(#gc-gilt)', 'stroke-width': 2.6, 'stroke-linecap': 'round' }, lip);
    el('path', { d: 'M-46 1.5 C-36 8 36 8 46 1.5', fill: 'none', stroke: '#fff', 'stroke-width': 0.7, opacity: 0.6, 'stroke-linecap': 'round' }, lip);
    return { lip: lip };
  }

  function buildApple(s, el) {
    var P = s.P, g = s.appleG;
    s.appleHalo = el('circle', { cx: 0, cy: 0, r: 58, fill: 'url(#gc-glow)' }, g);
    s.apple = el('g', null, g);
    el('path', { d: 'M0 -26 C-14 -35 -34 -23 -32 2 C-30 26 -14 36 0 31 C14 36 30 26 32 2 C34 -23 14 -35 0 -26 Z', fill: 'url(#gc-apple)', stroke: '#3c7a2e', 'stroke-width': 1.3, 'stroke-linejoin': 'round' }, s.apple);
    el('path', { d: 'M-18 -16 C-24 -6 -24 8 -18 17', fill: 'none', stroke: '#e9ffc6', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.6 }, s.apple);
    el('ellipse', { cx: -12, cy: -12, rx: 6, ry: 9, fill: '#fff', opacity: 0.5, transform: 'rotate(28 -12 -12)' }, s.apple);
    el('path', { d: 'M0 -25 C1 -34 3 -38 7 -42', fill: 'none', stroke: P.gilt, 'stroke-width': 3.2, 'stroke-linecap': 'round' }, s.apple);
    el('path', { d: 'M0 -25 C1 -34 3 -38 7 -42', fill: 'none', stroke: '#fff3c9', 'stroke-width': 1, 'stroke-linecap': 'round', opacity: 0.7 }, s.apple);
    el('path', { d: 'M5 -37 C14 -48 28 -46 33 -40 C26 -32 12 -30 5 -37 Z', fill: '#8fd05a', stroke: P.gilt, 'stroke-width': 1.1, 'stroke-linejoin': 'round' }, s.apple);
    el('path', { d: 'M7 -37 C16 -39 25 -40 31 -40', fill: 'none', stroke: '#e9ffc6', 'stroke-width': 0.8, opacity: 0.8 }, s.apple);
  }

  function heroXform(s, x, y, sc, tilt) {
    var t = 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + sc.toFixed(3) + ')';
    s.hero.setAttribute('transform', t);
    s.heroHat.setAttribute('transform', tilt ? 'rotate(' + (-tilt).toFixed(2) + ' 46 0)' : '');
  }

  function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  var plugin = {
    id: 'golconda',

    start: function (ctx) {
      st = build(ctx);
      var s = st, S = s.S;
      ctx.setStatus('The bird leaves the book, upward.');
      ctx.audio.wing();
      // input: click / Enter / Space on the hat; "Tip the hat" button; global Space/Enter
      function tip() { tipHat(ctx); }
      s.hit.addEventListener('click', tip);
      s.hit.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); tip(); }
      });
      s.hit.addEventListener('focus', function () { s.focusRing.setAttribute('opacity', 0.9); });
      s.hit.addEventListener('blur', function () { s.focusRing.setAttribute('opacity', 0); });
      function gk(e) {
        if (!st || st.phase !== 2 || e.defaultPrevented) return;
        if (S.isOtherControl && S.isOtherControl(e.target, null)) return; // Mute etc. keep their keys
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') { e.preventDefault(); tip(); }
      }
      window.addEventListener('keydown', gk);
      s.cleanup.push(function () { window.removeEventListener('keydown', gk); });
    },

    update: function (dt, ctx) {
      var s = st; if (!s) return;
      var S = s.S, red = ctx.reducedMotion, t = ctx.elapsed;
      s.sky.setAttribute('opacity', S.smoothstep(0, 1.4, t).toFixed(3));

      // ---- flight (0-3 s): the bird sweeps overhead and vanishes upward
      if (s.phase === 0) {
        var k = S.clamp01(t / FLIGHT_END);
        if (red) {
          s.bird.group.setAttribute('opacity', (S.smoothstep(0, 0.3, k) * (1 - S.smoothstep(0.7, 1, k))).toFixed(3));
          s.bird.setPose(450, 150, 0, t * 6, 1.1);
        } else {
          s.bird.group.setAttribute('opacity', (S.smoothstep(0, 0.08, k) * (1 - S.smoothstep(0.93, 1, k))).toFixed(3));
          var p = s.bird.flyArc(S.smoothstep(0, 1, k) * 0.98 + 0.01, { x: 450, y: 410 }, { x: 790, y: 330 }, { x: 230, y: 60 }, { x: 540, y: -130 }, t * 13, 1.0 + 0.45 * k);
          s.bx = p.x; s.by = p.y;
          if (t - s.wingTick > 0.4) { s.wingTick = t; ctx.audio.wing(); }
        }
        if (t >= FLIGHT_END) { s.phase = 1; s.bird.group.setAttribute('opacity', 0); ctx.setStatus('A quiet rain of small gentlemen.'); }
      }

      // ---- hats: descend (hush), then hover and sway with parallax
      var rise = s.phase === 5 ? S.smoothstep(0, 3.2, s.choiceT) * 80 : 0;
      var hushT = t - FLIGHT_END;
      for (var i = 0; i < s.hats.length; i++) {
        var h = s.hats[i], L = LAYER[h.layer];
        var kk = s.phase === 0 ? 0 : S.clamp01((hushT - h.delay) / (red ? 1 : DESCENT));
        if (kk <= 0) { h.g.setAttribute('opacity', 0); continue; }
        var e = S.smoothstep(0, 1, kk);
        if (kk >= 1 && !h.tapped) { h.tapped = true; if (!red) ctx.audio.hat_tap(); else if (!s.tapCount++) ctx.audio.hat_tap(); }
        var sway = red ? 0 : Math.sin(t * 0.55 + h.ph) * L.sway * (kk >= 1 ? 1 : 0.2);
        var bob = red || kk < 1 ? 0 : Math.sin(t * 0.8 + h.ph) * 2;
        var hx = h.x + sway + (red ? 0 : Math.sin(t * 0.21 + h.ph * 2) * L.sway * 0.4);
        var hy = h.y + (red ? 0 : (1 - e) * -330) + bob - rise * (0.6 + 0.2 * h.layer);
        // turn toward the bird once it has been released
        var rot = 0, sk = 1;
        if (!red && s.releaseT >= 0 && s.birdVisible) {
          var dx = s.bx - hx, dy = s.by - hy, d = Math.sqrt(dx * dx + dy * dy);
          var near = S.smoothstep(380, 90, d);
          rot = S.clamp01(Math.abs(dx) / 260) * (dx > 0 ? 1 : -1) * 13 * near;
          sk = 1 - 0.1 * near * S.clamp01(Math.abs(dx) / 200);
        }
        h.rot += (rot - h.rot) * (1 - Math.exp(-dt * 2.5));
        h.sk += (sk - h.sk) * (1 - Math.exp(-dt * 2.5));
        h.g.setAttribute('opacity', (S.smoothstep(0, 0.6, kk) * h.op).toFixed(3));
        h.g.setAttribute('transform', 'translate(' + hx.toFixed(1) + ' ' + hy.toFixed(1) + ') rotate(' + h.rot.toFixed(2) + ') scale(' + (h.sc * h.sk).toFixed(3) + ' ' + h.sc.toFixed(3) + ')');
      }

      if (s.phase === 1 && t >= HUSH_END) {
        s.phase = 2; s.idleT = 0;
        ctx.setStatus('One hat hovers at chest height. Tip the hat (click it, or press Space / Enter).');
        mountButton(ctx);
      }

      // ---- hero hat + apple
      var heroT = t - HUSH_END;
      if (s.phase >= 2) {
        var gk2 = red ? 1 : S.smoothstep(0, 1, S.clamp01(heroT / GLIDE));
        var hy0 = red ? HERO.y : -140 + (HERO.y + 140) * gk2;
        var hxp = HERO.x, hyp = hy0, sc = HERO.scale, ho = S.smoothstep(0, red ? 0.8 : 0.5, heroT / (red ? 1 : GLIDE));
        var retreat = 0;
        if (s.phase >= 4) {
          retreat = S.smoothstep(0, 2, s.creditsT || 0);
          hyp = HERO.y + 130 * retreat; sc = HERO.scale * (1 - 0.35 * retreat); ho = 1 - 0.65 * retreat;
        }
        hyp += red ? 0 : Math.sin(t * 1.1) * 2 - (s.phase === 5 ? S.smoothstep(0, 3.2, s.choiceT) * 70 : 0);
        s.hero.setAttribute('opacity', Math.max(0, ho).toFixed(3));
        s.hit.setAttribute('pointer-events', s.phase === 2 && heroT >= (red ? 1 : GLIDE) ? 'all' : 'none');
        s.hit.style.cursor = s.phase === 2 ? 'pointer' : '';
        // brim tremble (muffled call from beneath) before the tip
        if (s.phase === 2 && !red) {
          var tr = Math.sin(t * 38) * 0.9 + Math.sin(t * 23) * 0.5;
          s.heroParts.lip.setAttribute('transform', 'translate(0 ' + (tr * 0.35).toFixed(2) + ') rotate(' + (tr * 0.35).toFixed(2) + ')');
          s.hint.setAttribute('opacity', (0.25 + 0.2 * Math.sin(t * 2.2)).toFixed(3));
          s.callT -= dt;
          if (heroT > GLIDE && s.callT <= 0) { s.callT = 2.6; ctx.audio.bird_call(); }
        } else {
          s.heroParts.lip.setAttribute('transform', '');
          s.hint.setAttribute('opacity', 0);
        }
        heroXform(s, hxp, hyp, sc, s.tilt);
        s.cavity.setAttribute('opacity', S.clamp01(s.tilt / 14).toFixed(3));
        // apple hovers above the brim
        var ab = red ? 0 : Math.sin(t * 1.3) * 3;
        var ax = hxp, ay = hyp + (APPLE_DY * sc / HERO.scale) + ab - (s.tilt > 0 ? s.tilt * 0.8 : 0);
        s.appleG.setAttribute('opacity', Math.max(0, ho * S.smoothstep(0.35, 1, red ? 1 : gk2 * 1.1)).toFixed(3));
        var asc = sc / HERO.scale;
        s.appleG.setAttribute('transform', 'translate(' + ax.toFixed(1) + ' ' + ay.toFixed(1) + ') scale(' + asc.toFixed(3) + ')');
        s.apple.setAttribute('transform', red ? '' : 'rotate(' + (Math.sin(t * 0.7) * 3).toFixed(2) + ')');
        s.appleHalo.setAttribute('opacity', (0.6 + (red ? 0 : 0.25 * Math.sin(t * 1.9))).toFixed(3));
        s.ax = ax; s.ay = ay;
        s.heroX = hxp; s.heroYp = hyp;
      }

      if (s.phase === 2 && heroT >= (red ? 1 : GLIDE)) {
        s.idleT += dt;
        if (s.idleT >= IDLE_TIP) tipHat(ctx);
      }

      // ---- release / credits / choice: the bird
      if (s.phase >= 3) {
        s.releaseT += dt;
        if (s.phase === 3) s.tilt = red ? 20 : 22 * S.smoothstep(0, 1.0, s.releaseT);
        else if (s.phase === 4 || s.phase === 5) s.tilt = 22;
        updateBird(ctx, s, S, red, t, dt);
        if (s.phase === 3 && s.releaseT >= 4.0) {
          s.phase = 4; s.creditsT = 0;
          ctx.setStatus('Behind the painting: credits.');
          s.credits = S.createCreditsRunner(s.creditsLayer, { style: 'golconda', x: 450, y: 300, cardSec: 3.4, reducedMotion: red });
          s.credits.start();
        }
      }
      if (s.phase === 4) {
        s.creditsT += dt;
        s.credits.update(dt);
        if (s.credits.done) {
          s.phase = 5; s.choiceT = 0;
          ctx.setStatus('');
          S.showChoice(ctx.uiHost, { onReplay: ctx.onReplay, onClose: ctx.onClose });
        }
      } else if (s.phase === 5) {
        s.choiceT += dt;
        s.creditsT += dt;
      }
    },

    stop: function () {
      var s = st; st = null;
      if (!s) return;
      s.cleanup.forEach(function (f) { try { f(); } catch (e) {} });
      if (s.bar && s.bar.parentNode) s.bar.parentNode.removeChild(s.bar);
      var sty = document.getElementById('gc-style');
      if (sty && sty.parentNode) sty.parentNode.removeChild(sty);
      if (s.credits) s.credits.stop();
      s.bird.remove();
    }
  };

  function mountButton(ctx) {
    var s = st; if (!s || s.bar) return;
    if (!document.getElementById('gc-style')) {
      var sty = document.createElement('style');
      sty.id = 'gc-style';
      sty.textContent = [
        '.gc-bar{position:absolute;left:0;right:0;bottom:10px;display:flex;justify-content:center;pointer-events:none;z-index:5}',
        '.gc-tip{pointer-events:auto;min-height:48px;padding:0 30px;border:1px solid #1F2A33;border-radius:2px;background:#F3EDE1;color:#1F2A33;font:italic 18px ' + s.S.SERIF + ';box-shadow:0 4px 14px #2b211733;cursor:pointer}',
        '.gc-tip:hover{background:#1F2A33;color:#F3EDE1}',
        '.gc-tip:focus-visible{outline:2px solid #79502f;outline-offset:3px}'
      ].join('\n');
      document.head.appendChild(sty);
    }
    var bar = document.createElement('div');
    bar.className = 'gc-bar';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'gc-tip'; b.textContent = 'Tip the hat';
    b.setAttribute('aria-label', 'Tip the hat (Space or Enter)');
    b.addEventListener('click', function () { tipHat(ctx); });
    bar.appendChild(b);
    ctx.uiHost.appendChild(bar);
    s.bar = bar;
    try { b.focus({ preventScroll: true }); } catch (e) {}
  }

  function tipHat(ctx) {
    var s = st; if (!s || s.phase !== 2 || s.tipped) return;
    s.tipped = true; s.phase = 3; s.releaseT = 0;
    if (s.bar && s.bar.parentNode) s.bar.parentNode.removeChild(s.bar);
    s.bar = null;
    s.hit.setAttribute('pointer-events', 'none');
    ctx.audio.latch();
    ctx.setStatus('The hat tips open. The bird, the apple, and the sky.');
  }

  function mixPt(a, b, m) { return { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m }; }

  function updateBird(ctx, s, S, red, t, dt) {
    var u = s.releaseT, bird = s.bird, B = S.cubicBezier2D;
    var ax = s.ax, ay = s.ay;
    var under = { x: s.heroX - 38 * HERO.scale * 0.7, y: s.heroYp + 6 };
    var start = { x: ax + CIRCLE_RX, y: ay };
    var pos, ang = 0, depthFront = true, scale = 1.15, wing = t * 14;
    s.birdVisible = u >= 0.6;
    if (red) {
      pos = { x: ax + 70, y: ay - 6 };
      bird.group.setAttribute('opacity', S.smoothstep(0.5, 1.2, u).toFixed(3));
      bird.setPose(pos.x, pos.y, -8, 0.4, 1.1);
      s.bx = pos.x; s.by = pos.y;
      if (!s.chimed && u > 1) { s.chimed = true; ctx.audio.apple_chime(); ctx.audio.chord(); }
      placeBird(s, 'front');
      return;
    }
    bird.group.setAttribute('opacity', S.smoothstep(0.6, 0.85, u).toFixed(3));
    if (u < 0.6) { pos = under; scale = 0.8; }
    else if (u < 1.5) {
      var q = S.smoothstep(0, 1, (u - 0.6) / 0.9);
      pos = B(under, { x: under.x - 40, y: under.y - 80 }, { x: ax + 90, y: ay - 70 }, start, q);
      scale = 0.8 + 0.35 * q;
      var a2 = B(under, { x: under.x - 40, y: under.y - 80 }, { x: ax + 90, y: ay - 70 }, start, Math.min(1, q + 0.03));
      ang = Math.atan2(a2.y - pos.y, a2.x - pos.x) * 57.3 * 0.7;
    } else {
      var circ = function (uu) {
        var qq = S.clamp01((uu - 1.5) / 1.5), a = qq * Math.PI * 2 * 1.25;
        return { x: ax + Math.cos(a) * CIRCLE_RX, y: ay + Math.sin(a) * CIRCLE_RY - qq * 6, z: Math.sin(a), a: a };
      };
      var orbit = function (uu) {
        var w = Math.max(0, uu - 3.0);
        var xx = 450 + (260 + 40 * Math.sin(w * 0.6)) * Math.sin(w * 0.5);
        var yy = S.lerp(ay, 135, S.smoothstep(0, 5, w)) + Math.sin(uu * 1.7) * 16;
        return { x: xx, y: yy };
      };
      var c;
      if (u < 3.0) {
        c = circ(u);
        pos = c; depthFront = c.z >= 0;
        scale = 1.15 + 0.12 * c.z;
        var c2 = circ(u + 0.03);
        ang = Math.atan2(c2.y - c.y, c2.x - c.x) * 57.3 * 0.7;
        if (!s.chimed) { s.chimed = true; ctx.audio.apple_chime(); ctx.audio.chord(); ctx.audio.bird_call(); }
      } else {
        var ce = circ(3.0), m = S.smoothstep(3.0, 3.9, u);
        pos = mixPt(ce, orbit(u), m);
        ang = Math.atan2(orbit(u + 0.05).y - orbit(u).y, orbit(u + 0.05).x - orbit(u).x) * 57.3 * 0.6 * m;
        scale = 1.15 - 0.3 * S.smoothstep(3, 7, u) + 0.08 * Math.sin(u * 1.1);
        depthFront = true;
      }
    }
    if (u >= 0.6 && t - s.wingTick > 0.4) { s.wingTick = t; ctx.audio.wing(); }
    s.bx = pos.x; s.by = pos.y;
    bird.setPose(pos.x, pos.y, ang, wing, scale);
    placeBird(s, u < 1.0 ? 'under' : depthFront ? 'front' : 'behind');
  }

  function placeBird(s, front) {
    var parent = front === 'under' ? s.birdUnder : front === 'behind' ? s.birdBehind : s.birdFrontLayer;
    if (s.bird.group.parentNode !== parent) parent.appendChild(s.bird.group);
  }

  D.register(plugin);
})();
