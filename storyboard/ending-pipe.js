/* Ending: "Ceci n'est pas une pipe." — a bird brings the pipe, the reader breathes it into smoke. */
(function () {
  'use strict';
  var D = window.BTPEndingDirector;
  if (!D) return;

  var PX = 560, PY = 345;            // pipe origin
  var RIM = { x: PX - 70, y: PY - 52 }; // smoke source (bowl rim)
  var MAX_RINGS = 36;
  var st = null;

  function build(ctx) {
    var S = ctx.shared, P = S.PALETTE, el = S.svgEl, root = ctx.layer;
    var s = { S: S, P: P, el: el, rings: [], t: 0, phase: 0, flightT: 0, ember: 0.35, emit: 0, wingTick: 0,
      volley: 0, loopT: 0, calls: 0, chord: false };
    var defs = el('defs', null, root);
    var vg = el('radialGradient', { id: 'pp-vig', cx: 0.5, cy: 0.5, r: 0.7 }, defs);
    el('stop', { offset: 0, 'stop-color': P.gesso, 'stop-opacity': 0.9 }, vg);
    el('stop', { offset: 0.65, 'stop-color': '#e7dcc4', 'stop-opacity': 0.88 }, vg);
    el('stop', { offset: 1, 'stop-color': P.sky, 'stop-opacity': 0.7 }, vg);
    var bowlG = el('radialGradient', { id: 'pp-bowl', cx: 0.35, cy: 0.3, r: 0.8 }, defs);
    el('stop', { offset: 0, 'stop-color': '#a8683c' }, bowlG);
    el('stop', { offset: 0.5, 'stop-color': P.briar }, bowlG);
    el('stop', { offset: 1, 'stop-color': P.briarDark }, bowlG);
    var brass = el('linearGradient', { id: 'pp-brass', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#f2d794' }, brass);
    el('stop', { offset: 0.5, 'stop-color': P.gilt }, brass);
    el('stop', { offset: 1, 'stop-color': '#7b5a30' }, brass);
    var emb = el('radialGradient', { id: 'pp-ember' }, defs);
    el('stop', { offset: 0, 'stop-color': '#ffe3a0' }, emb);
    el('stop', { offset: 0.45, 'stop-color': P.ember }, emb);
    el('stop', { offset: 1, 'stop-color': P.vermilion }, emb);
    var halo = el('radialGradient', { id: 'pp-halo' }, defs);
    el('stop', { offset: 0, 'stop-color': P.ember, 'stop-opacity': 0.8 }, halo);
    el('stop', { offset: 1, 'stop-color': P.ember, 'stop-opacity': 0 }, halo);
    var bl = el('filter', { id: 'pp-blur', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 3.2 }, bl);
    var bowlClip = el('clipPath', { id: 'pp-bowlclip' }, defs);
    var bowlD = 'M-108 -50 C-114 -4 -96 30 -66 34 C-36 32 -26 2 -32 -50 Z';
    el('path', { d: bowlD }, bowlClip);

    s.vig = el('rect', { x: 15, y: 27, width: 870, height: 553, fill: 'url(#pp-vig)', opacity: 0 }, root);

    var pipe = s.pipe = el('g', { transform: 'translate(' + PX + ' ' + PY + ')', opacity: 0 }, root);
    el('ellipse', { cx: 30, cy: 70, rx: 150, ry: 12, fill: P.bowler, opacity: 0.12 }, pipe);
    // stem + shank
    el('path', { d: 'M-40 8 C-10 14 30 16 70 26 S130 52 156 50', fill: 'none', stroke: P.bowler, 'stroke-width': 13, 'stroke-linecap': 'round' }, pipe);
    el('path', { d: 'M-40 5 C-10 11 30 13 70 23 S130 49 156 47', fill: 'none', stroke: '#5b6b78', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.7 }, pipe);
    el('path', { d: 'M-44 8 L-6 13', fill: 'none', stroke: P.briarDark, 'stroke-width': 20, 'stroke-linecap': 'round' }, pipe);
    el('path', { d: 'M-44 2 L-8 7', fill: 'none', stroke: '#a8683c', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.6 }, pipe);
    el('rect', { x: -10, y: 0, width: 11, height: 25, rx: 2, fill: 'url(#pp-brass)', stroke: '#6b4c26', 'stroke-width': 0.8, transform: 'rotate(8 -5 12)' }, pipe);
    // bowl
    el('path', { d: bowlD, fill: 'url(#pp-bowl)', stroke: P.briarDark, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }, pipe);
    var grain = el('g', { 'clip-path': 'url(#pp-bowlclip)', fill: 'none', 'stroke-linecap': 'round' }, pipe);
    ['M-100 -40 C-104 -10 -88 20 -68 28', 'M-92 -44 C-96 -14 -80 14 -62 22', 'M-84 -46 C-84 -20 -72 4 -56 12', 'M-50 -44 C-44 -20 -46 -4 -50 8', 'M-104 -20 C-92 -14 -78 -12 -60 -14'].forEach(function (d, i) {
      el('path', { d: d, stroke: i % 2 ? '#c58a56' : '#2b160c', 'stroke-width': i % 2 ? 0.9 : 1.2, opacity: i % 2 ? 0.5 : 0.45 }, grain);
    });
    el('ellipse', { cx: -88, cy: -10, rx: 6, ry: 22, fill: '#e9b883', opacity: 0.22, transform: 'rotate(8 -88 -10)' }, grain);
    // rim and ember bed
    el('ellipse', { cx: -70, cy: -50, rx: 40, ry: 10, fill: P.briarDark, stroke: '#2b160c', 'stroke-width': 1.2 }, pipe);
    el('ellipse', { cx: -70, cy: -50, rx: 40, ry: 10, fill: 'none', stroke: '#c58a56', 'stroke-width': 0.8, opacity: 0.5, 'stroke-dasharray': '30 90' }, pipe);
    el('ellipse', { cx: -70, cy: -50, rx: 31, ry: 6.4, fill: '#1a0e08' }, pipe);
    s.halo = el('ellipse', { cx: -70, cy: -52, rx: 60, ry: 26, fill: 'url(#pp-halo)', opacity: 0.2 }, pipe);
    s.bed = el('ellipse', { cx: -70, cy: -50, rx: 27, ry: 4.6, fill: 'url(#pp-ember)', opacity: 0.6 }, pipe);
    s.sparks = [];
    for (var i = 0; i < 7; i++) s.sparks.push(el('circle', { cx: -88 + i * 6, cy: -50 + (i % 3 - 1) * 1.4, r: 1.4, fill: '#ffe3a0' }, pipe));

    // diegetic breath wisp: layered smoke curling from the bowl rim, driven by liveLevel
    s.wispGlow = el('ellipse', { cx: -70, cy: -52, rx: 34, ry: 9, fill: P.ember, opacity: 0, filter: 'url(#pp-blur)' }, pipe);
    s.wisps = [];
    [{ c: '#c9d6e4', w: 5.5 }, { c: P.smoke, w: 3.6 }, { c: '#ffffff', w: 2 }].forEach(function (cfg, i) {
      s.wisps.push({ p: el('path', { d: '', fill: 'none', stroke: cfg.c, 'stroke-width': cfg.w, 'stroke-linecap': 'round', 'stroke-opacity': 0, filter: i === 0 ? 'url(#pp-blur)' : null }, pipe), ph: i * 2.1, off: (i - 1) * 9 });
    });
    s.live = 0;

    s.caption = el('text', { x: PX - 10, y: PY + 112, 'text-anchor': 'middle', 'font-family': 'Snell Roundhand, "Apple Chancery", "Lucida Calligraphy", "URW Chancery L", cursive, ' + S.SERIF,
      'font-style': 'italic', 'font-size': 34, fill: P.bowler, opacity: 0 }, root);
    s.caption.textContent = 'Ceci n\u2019est pas une pipe.';

    s.smoke = el('g', null, root);
    s.birdLayer = el('g', null, root);
    s.bird = S.createBird(s.birdLayer);
    s.bird.group.setAttribute('opacity', 0);
    s.creditsLayer = el('g', null, root);
    return s;
  }

  function spawnRing(s, strength, big) {
    if (s.rings.length >= MAX_RINGS) { var o = s.rings.shift(); o.g.remove(); }
    var S = s.S, P = s.P, el = s.el;
    var g = el('g', null, s.smoke);
    var halo = el('ellipse', { fill: P.smoke, opacity: 0, filter: 'url(#pp-blur)' }, g);
    var outer = el('ellipse', { fill: 'none', stroke: '#aebfd1', 'stroke-linecap': 'round' }, g);
    var inner = el('ellipse', { fill: 'none', stroke: '#fff', 'stroke-opacity': 0.7 }, g);
    var curl = el('path', { fill: 'none', stroke: P.smoke, 'stroke-linecap': 'round' }, g);
    var sz = 0.6 + strength * 0.7 + (big ? 0.3 : 0);
    s.rings.push({ g: g, halo: halo, outer: outer, inner: inner, curl: curl,
      x: RIM.x + (Math.random() - 0.5) * 8, y: RIM.y - 4, age: 0, life: 3.4 + Math.random() * 1.4,
      r0: 12 * sz, grow: 20 + 16 * sz, vy: -(32 + 24 * strength), vx: (Math.random() - 0.3) * 9,
      wob: Math.random() * 6.28, wobF: 1.6 + Math.random(), sz: sz });
  }

  function updateRings(s, dt, reduced) {
    for (var i = s.rings.length - 1; i >= 0; i--) {
      var r = s.rings[i];
      r.age += dt;
      var p = r.age / r.life;
      if (p >= 1) { r.g.remove(); s.rings.splice(i, 1); continue; }
      r.x += (r.vx + Math.sin(r.age * 1.3 + r.wob) * 7) * dt;
      r.y += r.vy * dt * (1 - p * 0.6);
      var rx = r.r0 + r.grow * Math.pow(r.age, 0.8);
      var wob = reduced ? 0 : Math.sin(r.age * r.wobF * 2 + r.wob) * 0.08;
      var ry = rx * (0.34 + wob + p * 0.08);
      var fade = Math.min(1, r.age / 0.25) * (1 - p * p);
      var tilt = reduced ? 0 : Math.sin(r.age * 0.9 + r.wob) * 6;
      var tf = 'translate(' + r.x.toFixed(1) + ' ' + r.y.toFixed(1) + ') rotate(' + tilt.toFixed(1) + ')';
      r.g.setAttribute('transform', tf);
      var w = Math.max(1.5, 7 * r.sz * (1 - p * 0.7));
      var set = function (e, a) { for (var k in a) e.setAttribute(k, a[k]); };
      set(r.halo, { rx: rx * 1.04, ry: ry * 1.2, opacity: (0.28 * fade).toFixed(3), 'stroke-width': 0 });
      r.halo.setAttribute('fill', 'none'); r.halo.setAttribute('stroke', '#c9d6e4'); r.halo.setAttribute('stroke-width', w * 1.8);
      r.halo.setAttribute('stroke-opacity', (0.35 * fade).toFixed(3));
      set(r.outer, { rx: rx, ry: ry, 'stroke-width': w.toFixed(2), 'stroke-opacity': (0.7 * fade).toFixed(3) });
      set(r.inner, { rx: rx * 0.97, ry: ry * 0.95, 'stroke-width': (w * 0.3).toFixed(2), 'stroke-opacity': (0.7 * fade).toFixed(3) });
      var cx = rx * 0.9, cy = ry * 0.9;
      r.curl.setAttribute('d', 'M' + (-cx * 0.4).toFixed(1) + ' ' + (cy).toFixed(1) + ' C' + (-cx * 0.2).toFixed(1) + ' ' + (cy + 18).toFixed(1) + ' ' + (cx * 0.3).toFixed(1) + ' ' + (cy + 4).toFixed(1) + ' ' + (cx * 0.5).toFixed(1) + ' ' + (cy + 26 + Math.sin(r.age * 2 + r.wob) * 4).toFixed(1));
      r.curl.setAttribute('stroke-width', (w * 0.45).toFixed(2));
      r.curl.setAttribute('stroke-opacity', (0.3 * fade).toFixed(3));
    }
  }

  var START = { x: 395, y: 300 }, C1 = { x: 430, y: 150 }, C2 = { x: 720, y: 360 }, END = { x: 660, y: 190 };

  var plugin = {
    id: 'pipe',
    start: function (ctx) {
      st = build(ctx);
      st.breath = null;
      ctx.setStatus('A bird brings a pipe.');
      ctx.audio.bird_call();
    },
    update: function (dt, ctx) {
      var s = st; if (!s) return;
      var S = s.S, red = ctx.reducedMotion, t = ctx.elapsed;
      s.vig.setAttribute('opacity', S.smoothstep(0, 1.4, t).toFixed(3));
      var flight = red ? 1 : S.clamp01((t - 0.5) / 3.4);
      var arrived = flight >= 1;
      s.pipe.setAttribute('opacity', S.smoothstep(red ? 0.3 : 0.28, red ? 1 : 0.9, flight).toFixed(3));
      s.caption.setAttribute('opacity', (S.smoothstep(0.85, 1, flight) * S.smoothstep(0, 1, s.phase >= 1 ? 1 : (t - 4)) ).toFixed(3));

      // bird
      var phaseWing = t * (s.phase === 2 ? 15 : 12);
      if (s.phase < 2) {
        s.bird.group.setAttribute('opacity', S.smoothstep(0.35, 0.8, t).toFixed(3));
        if (!arrived) {
          s.bird.flyArc(S.smoothstep(0, 1, flight) * 0.98 + 0.01, START, C1, C2, END, phaseWing, 0.8 + 0.5 * flight);
        } else {
          s.bird.setPose(END.x + Math.sin(t * 1.3) * 6, END.y + Math.sin(t * 2.2) * 5, -6 + Math.sin(t * 1.3) * 3, t * 8, 1.3);
        }
        if (!red && t - s.wingTick > 0.3 && !arrived) { s.wingTick = t; ctx.audio.wing(); }
      } else {
        s.loopT += dt;
        var a = s.loopT * 1.5, d = 1 / (1 + Math.sin(a) * Math.sin(a));
        var x = 560 + 190 * Math.cos(a) * d, y = 215 + 120 * Math.sin(a) * Math.cos(a) * d;
        var a2 = a + 0.05, d2 = 1 / (1 + Math.sin(a2) * Math.sin(a2));
        var x2 = 560 + 190 * Math.cos(a2) * d2, y2 = 215 + 120 * Math.sin(a2) * Math.cos(a2) * d2;
        s.bird.setPose(x, y, red ? 0 : Math.atan2(y2 - y, x2 - x) * 57.3, phaseWing, 1.2);
        if (!red && t - s.wingTick > 0.35) { s.wingTick = t; ctx.audio.wing(); }
        if (s.loopT > 1 && s.calls < 3 && s.loopT > 1 + s.calls * 2.4) { s.calls++; ctx.audio.bird_call(); }
      }

      // breath controller appears when bird has arrived
      if (arrived && s.phase === 0) {
        s.phase = 1;
        s.breath = S.createBreathController({
          uiHost: ctx.uiHost,
          onStrength: function (v, info) { s.strength = v; s.liveTarget = info && info.liveLevel != null ? info.liveLevel : v; },
          onComplete: function () { finish(ctx); }
        });
        ctx.setStatus('Hold the button or Space, or use the microphone, and blow across the bowl.');
      }
      if (s.breath) s.breath.update(dt);
      var str = s.phase === 1 ? (s.strength || 0) : (s.phase === 2 ? 0.25 : 0);

      // ember
      var targetEmber = 0.35 + str * 0.65 + (s.phase === 2 ? 0.2 : 0);
      s.ember += (targetEmber - s.ember) * (1 - Math.exp(-dt * 6));
      var fl = red ? 0 : Math.sin(t * 9) * 0.05 + Math.sin(t * 23) * 0.03;
      s.bed.setAttribute('opacity', S.clamp01(0.45 + s.ember * 0.55 + fl).toFixed(3));
      s.halo.setAttribute('opacity', S.clamp01(0.15 + s.ember * 0.85 + fl).toFixed(3));
      s.halo.setAttribute('rx', (55 + s.ember * 45).toFixed(1));
      s.sparks.forEach(function (c, i) {
        c.setAttribute('opacity', S.clamp01(s.ember * (0.5 + 0.5 * Math.sin(t * 7 + i * 1.9))).toFixed(2));
      });

      // bowl wisp: instant visual feedback from the live breath level
      var liveT = s.phase === 1 ? (s.liveTarget != null ? s.liveTarget : str) : (s.phase === 2 ? 0.3 : 0);
      s.live += (liveT - s.live) * (1 - Math.exp(-dt * 10));
      var idleOn = arrived && s.phase < 2 ? 1 : (s.phase === 2 ? 1 : 0);
      var shimmer = red ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.7);
      var lv = S.clamp01(s.live), amb = 0.1 + 0.07 * shimmer;
      var wl = Math.max(lv, amb * idleOn);
      var hgt = 14 + wl * 78, amp = red ? 2 + lv * 4 : 3 + wl * 15;
      s.wisps.forEach(function (w, i) {
        var sw = red ? 0 : Math.sin(t * (1.5 + i * 0.4) + w.ph) * amp, sw2 = red ? 0 : Math.cos(t * (1.1 + i * 0.3) + w.ph) * amp;
        var x0 = -70 + w.off * 0.5, y0 = -52, hh = hgt * (1 - i * 0.15);
        w.p.setAttribute('d', 'M' + x0.toFixed(1) + ' ' + y0 + ' C' + (x0 + sw).toFixed(1) + ' ' + (y0 - hh * 0.35).toFixed(1) + ' ' + (x0 - sw2).toFixed(1) + ' ' + (y0 - hh * 0.65).toFixed(1) + ' ' + (x0 + sw * 0.8 + w.off * 0.4).toFixed(1) + ' ' + (y0 - hh).toFixed(1));
        w.p.setAttribute('stroke-opacity', (idleOn * S.clamp01((0.12 + wl * 0.75) * (1 - i * 0.18))).toFixed(3));
      });
      s.wispGlow.setAttribute('opacity', (idleOn * S.clamp01(0.1 + lv * 0.7 + (red ? 0 : shimmer * 0.06))).toFixed(3));
      s.wispGlow.setAttribute('rx', (30 + lv * 14).toFixed(1));
      s.bed.setAttribute('opacity', S.clamp01(0.45 + s.ember * 0.55 + fl + lv * 0.25).toFixed(3));

      // emission
      if (s.phase === 1 && str > 0.12) {
        s.emit += dt * (0.8 + str * 3.5);
        if (s.emit >= 1) { s.emit -= 1; spawnRing(s, str, false); }
        if (t - (s.blowTick || 0) > 0.55) { s.blowTick = t; ctx.audio.blow(); }
      }
      if (s.phase === 2 && s.volley > 0) {
        s.volleyT = (s.volleyT || 0) + dt;
        if (s.volleyT > 0.22) { s.volleyT = 0; s.volley--; spawnRing(s, 0.6 + Math.random() * 0.4, true); }
      }
      updateRings(s, dt, red);
      if (s.credits) {
        s.credits.update(dt);
        if (s.credits.done && !s.choice) {
          s.choice = true;
          S.showChoice(ctx.uiHost, { onReplay: ctx.onReplay, onClose: ctx.onClose });
        }
      }
    },
    stop: function (ctx) {
      if (st) {
        if (st.breath) st.breath.destroy();
        if (st.credits) st.credits.stop();
        st.bird.remove();
      }
      st = null;
    }
  };

  function finish(ctx) {
    var s = st; if (!s || s.phase === 2) return;
    s.phase = 2; s.volley = 12; s.loopT = 0;
    s.breath.hide();
    ctx.audio.chord(); ctx.audio.complete();
    ctx.setStatus('Ceci n\u2019est pas une pipe. Behind the painting: credits.');
    s.credits = ctx.shared.createCreditsRunner(s.creditsLayer, { style: 'smoke', x: 300, y: 190, cardSec: 3.4, reducedMotion: ctx.reducedMotion });
    s.credits.start();
    // one last, long breath of smoke
    for (var i = 0; i < 3; i++) spawnRing(s, 1, true);
  }

  D.register(plugin);
})();
