/* Ending: "La Condition humaine" — a gilded easel-window stands up from the book, the bird taps its
   vermilion latch, and the painted sky spills out into the room. Classic script, no modules. */
(function () {
  'use strict';
  var D = window.BTPEndingDirector;
  if (!D) return;

  var CX = 450;
  var OX0 = 345, OX1 = 555, OY0 = 110, OY1 = 390;     // window opening
  var OMID = (OY0 + OY1) / 2;                          // 250 (latch height)
  var HALF = (OX1 - OX0) / 2;
  var FLIGHT_START = 0.4, FLIGHT_SEC = 3.2;
  var SPILL_SEC = 6, AUTO_OPEN = 18, DRAG_OPEN = 40, CLOUDS = 14;
  var PERCH = { x: CX, y: 76 };
  var st = null;

  function seeded(i) { var s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function ease(k) { k = k < 0 ? 0 : k > 1 ? 1 : k; return k * k * (3 - 2 * k); }
  function f1(n) { return n.toFixed(1); }

  function build(ctx) {
    var S = ctx.shared, P = S.PALETTE, el = S.svgEl, root = ctx.layer;
    var s = { S: S, P: P, el: el, t: 0, phase: 0, phaseT: 0, wingTick: 0, taps: 0, tapPulse: 0,
      grab: 0, crack: 0, open: 0, dragging: false, dragId: null, dragStartX: 0, dragMoved: 0, lx: 0,
      cues: 0, clouds: [], opened: false };

    var defs = el('defs', null, root);
    var skyG = el('linearGradient', { id: 'wn-sky', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#27509a' }, skyG);
    el('stop', { offset: 0.18, 'stop-color': '#3f84cf' }, skyG);
    el('stop', { offset: 0.6, 'stop-color': P.sky }, skyG);
    el('stop', { offset: 1, 'stop-color': '#e6f0f9' }, skyG);
    var paintG = el('linearGradient', { id: 'wn-paint', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#7fb0dc' }, paintG);
    el('stop', { offset: 1, 'stop-color': '#cfe2f2' }, paintG);
    var giltG = el('linearGradient', { id: 'wn-gilt', x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#f2d794' }, giltG);
    el('stop', { offset: 0.5, 'stop-color': P.gilt }, giltG);
    el('stop', { offset: 1, 'stop-color': '#7b5a30' }, giltG);
    var cloudG = el('radialGradient', { id: 'wn-cloud', cx: 0.4, cy: 0.35, r: 0.75 }, defs);
    el('stop', { offset: 0, 'stop-color': '#ffffff' }, cloudG);
    el('stop', { offset: 0.65, 'stop-color': P.cloud }, cloudG);
    el('stop', { offset: 1, 'stop-color': '#cfdeee' }, cloudG);
    var latchG = el('radialGradient', { id: 'wn-latch', cx: 0.35, cy: 0.3, r: 0.8 }, defs);
    el('stop', { offset: 0, 'stop-color': '#ff9a7e' }, latchG);
    el('stop', { offset: 0.5, 'stop-color': P.vermilion }, latchG);
    el('stop', { offset: 1, 'stop-color': '#7d2113' }, latchG);
    var haloG = el('radialGradient', { id: 'wn-halo' }, defs);
    el('stop', { offset: 0, 'stop-color': P.vermilion, 'stop-opacity': 0.7 }, haloG);
    el('stop', { offset: 1, 'stop-color': P.vermilion, 'stop-opacity': 0 }, haloG);
    var seamG = el('linearGradient', { id: 'wn-seam', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#fff1c9', 'stop-opacity': 0 }, seamG);
    el('stop', { offset: 0.5, 'stop-color': '#fff1c9', 'stop-opacity': 1 }, seamG);
    el('stop', { offset: 1, 'stop-color': '#fff1c9', 'stop-opacity': 0 }, seamG);
    var blur = el('filter', { id: 'wn-blur', x: '-40%', y: '-40%', width: '180%', height: '180%' }, defs);
    el('feGaussianBlur', { stdDeviation: 5 }, blur);
    var clip = el('clipPath', { id: 'wn-open' }, defs);
    el('rect', { x: OX0, y: OY0, width: OX1 - OX0, height: OY1 - OY0 }, clip);

    // warm gesso wash so the room reads as an interior
    var wash = el('radialGradient', { id: 'wn-wash', cx: 0.5, cy: 0.45, r: 0.7 }, defs);
    el('stop', { offset: 0, 'stop-color': P.gesso, 'stop-opacity': 0.9 }, wash);
    el('stop', { offset: 1, 'stop-color': '#e7dcc4', 'stop-opacity': 0.82 }, wash);
    s.wash = el('rect', { x: 15, y: 27, width: 870, height: 553, fill: 'url(#wn-wash)', opacity: 0 }, root);

    // ---- easel + window (rises as one group) ----
    var easel = s.easel = el('g', { opacity: 0 }, root);
    el('ellipse', { cx: CX, cy: 505, rx: 190, ry: 12, fill: P.bowler, opacity: 0.12 }, easel);
    var leg = function (x1, y1, x2, y2, w) {
      el('line', { x1: x1, y1: y1, x2: x2, y2: y2, stroke: '#7b5a30', 'stroke-width': w + 3, 'stroke-linecap': 'round' }, easel);
      el('line', { x1: x1, y1: y1, x2: x2, y2: y2, stroke: 'url(#wn-gilt)', 'stroke-width': w, 'stroke-linecap': 'round' }, easel);
    };
    leg(CX, 405, CX, 480, 7);
    leg(350, 400, 292, 502, 9);
    leg(550, 400, 608, 502, 9);
    el('rect', { x: 300, y: 405, width: 300, height: 16, rx: 4, fill: 'url(#wn-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, easel);

    var win = s.win = el('g', null, easel);
    // sky behind the shutters (clipped to the opening)
    var back = el('g', { 'clip-path': 'url(#wn-open)' }, win);
    s.sky = el('g', { opacity: 0 }, back);
    el('rect', { x: OX0, y: OY0, width: OX1 - OX0, height: OY1 - OY0, fill: 'url(#wn-sky)' }, s.sky);
    [[400, 330, 54, 17], [500, 292, 46, 14], [450, 226, 38, 11], [392, 190, 30, 9], [505, 160, 34, 10], [460, 372, 70, 16]].forEach(function (c, i) {
      el('ellipse', { cx: c[0], cy: c[1], rx: c[2], ry: c[3], fill: 'url(#wn-cloud)', opacity: 0.85 - (i % 3) * 0.1 }, s.sky);
    });
    // painted sky that continues the view behind the shutters, as in La Condition humaine
    s.panel = el('g', { opacity: 1 }, win);
    s.shutL = shutter(el, P, s.panel, 'L');
    s.shutR = shutter(el, P, s.panel, 'R');
    s.seam = el('rect', { x: CX - 1.6, y: OY0 + 4, width: 3.2, height: OY1 - OY0 - 8, fill: 'url(#wn-seam)', opacity: 0.2 }, win);
    s.seamHalo = el('rect', { x: CX - 6, y: OY0 + 4, width: 12, height: OY1 - OY0 - 8, fill: 'url(#wn-seam)', opacity: 0.1, filter: 'url(#wn-blur)' }, win);

    // gilt frame rails
    var rails = el('g', null, win);
    [[OX0 - 20, OY0 - 20, OX1 - OX0 + 40, 20], [OX0 - 20, OY1, OX1 - OX0 + 40, 20], [OX0 - 20, OY0, 20, OY1 - OY0], [OX1, OY0, 20, OY1 - OY0]].forEach(function (r) {
      el('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'url(#wn-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, rails);
    });
    el('rect', { x: OX0 - 3, y: OY0 - 3, width: OX1 - OX0 + 6, height: OY1 - OY0 + 6, fill: 'none', stroke: '#fff1c9', 'stroke-width': 1.4, opacity: 0.7 }, rails);
    el('rect', { x: OX0 - 20, y: OY0 - 20, width: OX1 - OX0 + 40, height: OY1 - OY0 + 40, fill: 'none', stroke: '#6b4c26', 'stroke-width': 1.6 }, rails);
    [[OX0 - 10, OY0 - 10], [OX1 + 10, OY0 - 10], [OX0 - 10, OY1 + 10], [OX1 + 10, OY1 + 10]].forEach(function (c) {
      el('circle', { cx: c[0], cy: c[1], r: 7, fill: 'url(#wn-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, rails);
    });

    // latch (interactive)
    var latch = s.latch = el('g', { transform: 'translate(0 0)', style: 'cursor:grab;touch-action:none' }, win);
    s.latchHalo = el('circle', { cx: CX, cy: OMID, r: 34, fill: 'url(#wn-halo)', opacity: 0.5 }, latch);
    s.latchRing = el('circle', { cx: CX, cy: OMID, r: 17, fill: 'none', stroke: P.gilt, 'stroke-width': 2, opacity: 0 }, latch);
    el('rect', { x: CX - 9, y: OMID - 25, width: 18, height: 50, rx: 8, fill: 'url(#wn-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, latch);
    el('circle', { cx: CX, cy: OMID, r: 11, fill: 'url(#wn-latch)', stroke: '#5a1a0e', 'stroke-width': 1.2 }, latch);
    el('ellipse', { cx: CX - 3, cy: OMID - 4, rx: 3.6, ry: 2.4, fill: '#fff', opacity: 0.6 }, latch);
    // generous hit area over the opening: drag the shutters apart or just click
    s.hit = el('rect', { x: OX0, y: OY0, width: OX1 - OX0, height: OY1 - OY0, fill: '#fff', opacity: 0.001, style: 'cursor:grab;touch-action:none', 'pointer-events': 'all' }, win);
    latch.setAttribute('pointer-events', 'all');

    s.cloudsBack = el('g', null, root);
    s.birdLayer = el('g', null, root);
    s.bird = S.createBird(s.birdLayer);
    s.bird.group.setAttribute('opacity', 0);
    s.cloudsFront = el('g', null, root);
    s.creditsLayer = el('g', null, root);

    // spill clouds: three depth layers, soft multi-puff cumulus
    for (var i = 0; i < CLOUDS; i++) {
      var layer = i % 3;
      var g = el('g', { opacity: 0 }, layer === 2 ? s.cloudsFront : s.cloudsBack);
      var size = (0.8 + seeded(i + 91) * 0.7) * (0.8 + layer * 0.22);
      var shade = el('ellipse', { cx: 0, cy: 18, rx: 74, ry: 13, fill: '#8fb1d3', opacity: 0.28, filter: 'url(#wn-blur)' }, g);
      var n = 5 + (i % 3);
      for (var p = 0; p < n; p++) {
        var a = p / n * 6.283 + seeded(i * 7 + p);
        var rx = 22 + seeded(i * 17 + p) * 20, rad = p === 0 ? 0 : 20 + seeded(i * 13 + p) * 28;
        el('ellipse', { cx: Math.cos(a) * rad, cy: -Math.abs(Math.sin(a)) * 14 + 4, rx: rx, ry: rx * 0.72, fill: 'url(#wn-cloud)' }, g);
      }
      el('ellipse', { cx: 0, cy: 10, rx: 66, ry: 14, fill: 'url(#wn-cloud)' }, g);
      s.clouds.push({
        g: g, shade: shade, size: size, layer: layer,
        tx: 70 + seeded(i + 1) * 760, ty: 150 + seeded(i + 31) * 380 - (layer === 0 ? 60 : 0),
        delay: i * 0.28, ph: seeded(i + 5) * 6.28, sp: 0.18 + seeded(i + 9) * 0.25,
        base: 0.55 + layer * 0.22
      });
    }
    return s;
  }

  // one painted shutter (side 'L' hinged at OX0, 'R' hinged at OX1) in a group scaled about its hinge
  function shutter(el, P, parent, side) {
    var hinge = side === 'L' ? OX0 : OX1;
    var x0 = side === 'L' ? OX0 : CX, w = HALF;
    var g = el('g', { 'data-hinge': hinge }, parent);
    el('rect', { x: x0, y: OY0, width: w, height: OY1 - OY0, fill: P.gesso, stroke: '#a89c80', 'stroke-width': 1 }, g);
    el('rect', { x: x0 + 8, y: OY0 + 8, width: w - 16, height: OY1 - OY0 - 16, fill: 'url(#wn-paint)', stroke: P.bowler, 'stroke-width': 3 }, g);
    var m = side === 'L' ? 1 : -1;
    // the painted view: cloud bands that continue across the seam
    [[CX - m * 58, 330, 46, 13], [CX - m * 34, 262, 36, 10], [CX - m * 70, 196, 34, 9], [CX - m * 20, 150, 30, 8], [CX - m * 82, 372, 50, 11]].forEach(function (c, i) {
      el('ellipse', { cx: c[0], cy: c[1], rx: c[2], ry: c[3], fill: i % 2 ? P.gesso : P.cloud, opacity: 0.92 }, g);
    });
    el('rect', { x: x0 + 8, y: OY0 + 8, width: w - 16, height: 20, fill: P.bowler, opacity: 0.25 }, g);
    // hinge hardware and free-edge gilt lip
    var hx = side === 'L' ? OX0 : OX1 - 6;
    [OY0 + 40, OMID, OY1 - 40].forEach(function (y) {
      el('rect', { x: hx, y: y - 10, width: 6, height: 20, rx: 2, fill: 'url(#wn-gilt)', stroke: '#6b4c26', 'stroke-width': 0.8 }, g);
    });
    el('rect', { x: side === 'L' ? CX - 3 : CX, y: OY0, width: 3, height: OY1 - OY0, fill: 'url(#wn-gilt)', opacity: 0.9 }, g);
    return g;
  }

  function setShutter(g, side, k, reduced) {
    var hinge = side === 'L' ? OX0 : OX1;
    if (reduced) { g.setAttribute('transform', ''); g.setAttribute('opacity', (1 - k).toFixed(3)); return; }
    var sc = Math.max(0.04, 1 - k * 0.96);
    g.setAttribute('transform', 'translate(' + hinge + ' 0) scale(' + sc.toFixed(3) + ' 1) translate(' + (-hinge) + ' 0)');
    g.setAttribute('opacity', (1 - ease((k - 0.7) / 0.3)).toFixed(3));
  }

  function svgPoint(layer, e) {
    var svg = layer.ownerSVGElement;
    if (!svg || !layer.getScreenCTM) return null;
    var pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    var m = layer.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : null;
  }

  function wire(ctx, s) {
    var S = s.S;
    // inject shared UI styles (private to ending-shared), then clear the throwaway bar
    S.showChoice(ctx.uiHost, {}); S.clearChoice(ctx.uiHost);
    var bar = document.createElement('div');
    bar.className = 'btp-end-ui btp-window-ui';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btp-choice primary';
    btn.textContent = 'Open the painting';
    btn.setAttribute('aria-label', 'Open the painting');
    bar.appendChild(btn);
    ctx.uiHost.appendChild(bar);
    s.bar = bar; s.btn = btn;
    s.onKey = function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'Enter' || k === ' ' || e.code === 'Space') {
        e.preventDefault();
        openWindow(ctx);
      }
    };
    btn.addEventListener('keydown', s.onKey);
    btn.addEventListener('click', function () { openWindow(ctx); });

    function down(e) {
      if (s.phase !== 1 || s.dragging) return;
      var p = svgPoint(ctx.layer, e); if (!p) return;
      s.dragging = true; s.dragId = e.pointerId; s.dragStartX = p.x; s.dragMoved = 0;
      try { e.target.setPointerCapture(e.pointerId); } catch (x) {}
      if (e.cancelable) e.preventDefault();
    }
    function move(e) {
      if (!s.dragging || e.pointerId !== s.dragId) return;
      var p = svgPoint(ctx.layer, e); if (!p) return;
      s.grab = p.x - s.dragStartX;
      s.dragMoved = Math.max(s.dragMoved, Math.abs(s.grab));
      if (Math.abs(s.grab) >= DRAG_OPEN) { s.dragging = false; openWindow(ctx); }
    }
    function up(e) {
      if (!s.dragging || e.pointerId !== s.dragId) return;
      s.dragging = false;
      if (s.dragMoved < 4) openWindow(ctx);     // a plain click on the latch also opens
    }
    [s.latch, s.hit].forEach(function (t) {
      t.addEventListener('pointerdown', down);
      t.addEventListener('pointermove', move);
      t.addEventListener('pointerup', up);
      t.addEventListener('pointercancel', up);
    });
  }

  function openWindow(ctx) {
    var s = st; if (!s || s.phase !== 1 || s.opened) return;
    s.opened = true; s.dragging = false;
    s.phase = 2; s.phaseT = 0; s.cues = 0;
    if (s.bar) { s.bar.remove(); s.bar = null; }
    ctx.audio.whoosh();
    ctx.setStatus('The sky spills out.');
  }

  var plugin = {
    id: 'window',
    start: function (ctx) {
      st = build(ctx);
      ctx.setStatus('The bird leaves the book.');
      ctx.audio.wing();
    },
    update: function (dt, ctx) {
      var s = st; if (!s) return;
      var S = s.S, red = ctx.reducedMotion, t = ctx.elapsed;
      s.t = t; s.phaseT += dt;
      s.wash.setAttribute('opacity', S.smoothstep(0, 1.4, t).toFixed(3));

      // easel rises: stands up from the book (scaleY) with a lift
      var rise = red ? S.smoothstep(0.2, 1, t) : S.smoothstep(0.5, 3, t);
      if (red) s.easel.setAttribute('transform', '');
      else {
        var sy = 0.1 + 0.9 * ease(rise);
        s.easel.setAttribute('transform', 'translate(' + CX + ' 420) scale(1 ' + sy.toFixed(3) + ') translate(' + (-CX) + ' -420)');
      }
      s.easel.setAttribute('opacity', Math.min(1, rise * 1.6).toFixed(3));

      var flight = red ? 1 : S.clamp01((t - FLIGHT_START) / FLIGHT_SEC);
      var wingPhase = t * 13;
      var pulse = 0.5 + 0.5 * Math.sin(t * 3.1);

      if (s.phase === 0) {
        s.bird.group.setAttribute('opacity', S.smoothstep(0.1, 0.6, t).toFixed(3));
        if (red) s.bird.setPose(PERCH.x, PERCH.y, 0, 0, 1.15);
        else {
          var k = S.smoothstep(0, 1, flight);
          var sc = 0.8 + 0.5 * Math.sin(Math.PI * k) + 0.3 * k;
          s.bird.flyArc(k * 0.98 + 0.01, { x: 330, y: 340 }, { x: 250, y: 40 }, { x: 760, y: 430 }, PERCH, wingPhase, sc);
          if (t - s.wingTick > 0.3) { s.wingTick = t; ctx.audio.wing(); }
        }
        if (flight >= 1) {
          s.phase = 1; s.phaseT = 0;
          wire(ctx, s);
          try { s.btn.focus({ preventScroll: true }); } catch (e) {}
          ctx.audio.chime();
          ctx.setStatus('The painting waits. Drag the latch, or press the "Open the painting" button.');
        }
      } else if (s.phase === 1) {
        // bird taps the vermilion latch twice
        var taps = [0.9, 1.7];
        if (s.taps < 2 && s.phaseT >= taps[s.taps]) { s.taps++; s.tapPulse = 1; ctx.audio.latch(); }
        s.tapPulse = Math.max(0, s.tapPulse - dt * 4);
        var nod = Math.sin(s.tapPulse * Math.PI);
        s.bird.setPose(PERCH.x + Math.sin(t * 0.9) * 1.5, PERCH.y + (red ? 0 : nod * 6 + Math.sin(t * 2.2) * 0.8), (red ? 0 : 10 * nod + Math.sin(t * 0.9) * 3), 0, 1.15);
        s.latchRing.setAttribute('opacity', (nod * 0.9).toFixed(3));
        s.latchRing.setAttribute('r', (17 + (1 - s.tapPulse) * 22).toFixed(1));
        // drag feedback
        var dragK = S.clamp01(Math.abs(s.grab) / DRAG_OPEN);
        if (!s.dragging) s.grab *= Math.exp(-dt * 7);
        s.lx = Math.max(-16, Math.min(16, s.grab * 0.4));
        s.latch.setAttribute('transform', 'translate(' + f1(s.lx) + ' 0)');
        s.crack += (dragK - s.crack) * (1 - Math.exp(-dt * 12));
        if (!red) { setShutter(s.shutL, 'L', s.crack * 0.06, false); setShutter(s.shutR, 'R', s.crack * 0.06, false); }
        s.seam.setAttribute('opacity', (0.35 + 0.55 * pulse + s.crack * 0.3).toFixed(3));
        s.seamHalo.setAttribute('opacity', (0.15 + 0.4 * pulse).toFixed(3));
        s.latchHalo.setAttribute('opacity', (0.45 + 0.3 * pulse + nod * 0.4).toFixed(3));
        if (s.phaseT > AUTO_OPEN) openWindow(ctx);
      } else if (s.phase >= 2) {
        var sp = s.phase === 2 ? s.phaseT : SPILL_SEC + s.phaseT;
        if (s.phase === 2) {
          var k2 = S.clamp01(sp / 2.4);
          var e2 = ease(k2);
          setShutter(s.shutL, 'L', e2, red);
          setShutter(s.shutR, 'R', e2, red);
          s.sky.setAttribute('opacity', S.smoothstep(0, 1.4, sp).toFixed(3));
          s.seam.setAttribute('opacity', (0.9 * (1 - S.smoothstep(0, 1, sp))).toFixed(3));
          s.seamHalo.setAttribute('opacity', (0.5 * (1 - S.smoothstep(0, 1, sp))).toFixed(3));
          s.latch.setAttribute('opacity', (1 - S.smoothstep(0, 0.8, sp)).toFixed(3));
          s.latchRing.setAttribute('opacity', 0);
          if (s.cues < 1 && sp > 0.5) { s.cues = 1; ctx.audio.chord(); }
          if (s.cues < 2 && sp > 1.1) { s.cues = 2; ctx.audio.bird_call(); }
          if (s.cues < 3 && sp > 2.6) { s.cues = 3; ctx.audio.whoosh(); }
          if (s.cues < 4 && sp > 4) { s.cues = 4; ctx.audio.bird_call(); }
          if (sp >= SPILL_SEC) {
            s.phase = 3; s.phaseT = 0;
            s.credits = S.createCreditsRunner(s.creditsLayer, { style: 'clouds', x: CX, y: 290, cardSec: 3.4, reducedMotion: red });
            s.credits.start();
            ctx.audio.complete();
            ctx.setStatus('Behind the painting: credits.');
          }
        }
        // bird leaves its perch and glides through the sky
        var blend = red ? 1 : S.smoothstep(0, 1.6, sp);
        var a = sp * 0.55 + 0.2, a2 = a + 0.05;
        var gx = CX + 290 * Math.sin(a), gy = 250 + 120 * Math.sin(a * 1.3 + 0.5);
        var gx2 = CX + 290 * Math.sin(a2), gy2 = 250 + 120 * Math.sin(a2 * 1.3 + 0.5);
        var bx = PERCH.x + (gx - PERCH.x) * blend, by = PERCH.y + (gy - PERCH.y) * blend;
        var ang = red ? 0 : Math.atan2(gy2 - gy, gx2 - gx) * 57.3 * blend;
        s.bird.setPose(bx, by, ang, t * 11, 1.1 + 0.2 * Math.sin(a));
        if (!red && t - s.wingTick > 0.4) { s.wingTick = t; ctx.audio.wing(); }

        // clouds pour out of the window and drift over the book
        for (var i = 0; i < s.clouds.length; i++) {
          var c = s.clouds[i];
          var ck = S.clamp01((sp - 0.3 - c.delay) / 3.2);
          if (ck <= 0) { c.g.setAttribute('opacity', 0); continue; }
          var ce = ease(ck);
          var dx = red ? 0 : Math.sin(t * c.sp + c.ph) * 16, dy = red ? 0 : Math.sin(t * c.sp * 1.3 + c.ph * 2) * 6;
          var px, py, scl;
          if (red) { px = c.tx; py = c.ty; scl = c.size; }
          else {
            px = CX + (c.tx - CX) * ce + dx * ce; py = OMID + (c.ty - OMID) * ce + dy * ce;
            scl = c.size * (0.15 + 0.85 * ce);
          }
          c.g.setAttribute('transform', 'translate(' + f1(px) + ' ' + f1(py) + ') scale(' + scl.toFixed(3) + ')');
          c.g.setAttribute('opacity', (c.base * S.smoothstep(0, 0.6, ck)).toFixed(3));
        }
        if (s.credits) {
          s.credits.update(dt);
          if (s.credits.done && !s.choiceShown) {
            s.choiceShown = true; s.phase = 4;
            S.showChoice(ctx.uiHost, { onReplay: ctx.onReplay, onClose: ctx.onClose });
          }
        }
      }
    },
    stop: function (ctx) {
      var s = st;
      if (s) {
        if (s.btn && s.onKey) s.btn.removeEventListener('keydown', s.onKey);
        if (s.bar) s.bar.remove();
        if (s.credits) s.credits.stop();
        s.bird.remove();
        s.dragging = false;
      }
      st = null;
    }
  };

  D.register(plugin);
})();
