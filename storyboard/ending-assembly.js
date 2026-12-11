/* Ending: "The Returned Keepsakes (The Final Canvas)" — after Magritte's The Key to Dreams (1930)
   and Personal Values (1952). The bird lifts a gilt thread out of the book, four keepsakes rise
   along it into a slow orbit (the front one swells, labelled with a calm wrong name), the reader
   places a gilt feather in the centre ring, the thread pulls taut and a gallery frame blooms.
   Phases: flight -> callback -> orbit -> wait -> tableau -> credits -> choice. */
(function () {
  'use strict';
  var D = window.BTPEndingDirector;
  if (!D) return;

  var CX = 450, CY = 300;                       // orbit / tableau centre
  var RX = 230, RY = 62;                        // projected orbit ellipse
  var ANCHOR = { x: 450, y: 512 };              // thread root at the book
  var HOVER = { x: 650, y: 120 };               // bird hover
  var PERCH = { x: 450, y: 104 };               // bird perch on the frame
  var START = { x: 520, y: 430 };
  var FLIGHT = 2.8, RISE_START = 2.8, RISE_GAP = 1.1, RISE_DUR = 1.5, CALLBACK_END = 7.6, ORBIT_SEC = 2.4;
  var TABLEAU_SEC = 2.8, IDLE_LOCK = 18, PERIOD = 20, TAU = Math.PI * 2, RING_R = 48, FRAME_HW = 250, FRAME_HH = 165;
  var NOTES = [523.25, 659.25, 783.99, 987.77];           // ascending chimes
  var LABELS = ['The Dawn', 'The Snow', 'The Sky', 'The Moon'];
  var PAGES = [{ x: 320, y: 500 }, { x: 410, y: 500 }, { x: 500, y: 500 }, { x: 590, y: 500 }];
  var TABLEAU = [{ x: -150, y: -10 }, { x: -55, y: 35 }, { x: 55, y: -35 }, { x: 150, y: 10 }];
  var IVORY = '#FFF6DC';
  var st = null;

  function f(n) { return n.toFixed(2); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ---------- private chimes (pitched; shared audio only has one fixed chime) ---------- */
  function createPitch() {
    var ac = null, master = null;
    function get() {
      try {
        var b = document.getElementById('sound');
        // #sound is the Mute toggle (aria-pressed="true" = muted): chime unless muted.
        if (b && b.getAttribute('aria-pressed') === 'true') return null;
        if (!ac) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ac = new AC(); master = ac.createGain(); master.gain.value = 0.7; master.connect(ac.destination);
        }
        if (ac.state === 'suspended' && ac.resume) ac.resume().catch(function () {});
        return ac.state === 'closed' ? null : ac;
      } catch (e) { return null; }
    }
    function tone(c, fr, t0, dur, vol) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(fr, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
    }
    return {
      chime: function (fr) {
        try { var c = get(); if (!c) return; var t = c.currentTime + 0.01; tone(c, fr, t, 1.5, 0.07); tone(c, fr * 2, t, 1.0, 0.025); tone(c, fr * 1.5, t + 0.09, 1.1, 0.03); } catch (e) {}
      },
      close: function () { try { if (ac && ac.close) ac.close(); } catch (e) {} ac = null; }
    };
  }

  /* ---------- keepsake art (centred on the origin, about 90 px tall) ---------- */
  function artCage(el, P, g) {
    el('circle', { r: 58, fill: 'url(#as-halo-ivory)' }, g);
    var cage = el('g', null, g);
    el('ellipse', { rx: 17, ry: 23, fill: 'url(#as-egg)', stroke: '#e8d8b0', 'stroke-width': 0.8 }, cage);
    el('ellipse', { cx: -5, cy: -9, rx: 4.5, ry: 8, fill: '#fff', opacity: 0.7, transform: 'rotate(18 -5 -9)' }, cage);
    [-1, -0.5, 0, 0.5, 1].forEach(function (u) {
      el('path', { d: 'M' + (u * 14) + ' -40 Q' + (u * 46) + ' 0 ' + (u * 14) + ' 40', fill: 'none', stroke: P.gilt, 'stroke-width': 2.6, 'stroke-linecap': 'round' }, cage);
    });
    el('ellipse', { cy: -40, rx: 16, ry: 4, fill: P.gilt, stroke: '#8a6a3a', 'stroke-width': 0.8 }, cage);
    el('ellipse', { cy: 40, rx: 16, ry: 4, fill: P.gilt, stroke: '#8a6a3a', 'stroke-width': 0.8 }, cage);
    el('path', { d: 'M-7 -43 C-8 -60 8 -60 7 -43', fill: 'none', stroke: P.gilt, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, cage);
    return null;
  }
  function artShard(el, P, g) {
    el('circle', { r: 58, fill: 'url(#as-halo-sky)' }, g);
    el('polygon', { points: '-14,-44 18,-30 24,10 4,46 -22,20', fill: 'url(#as-shard)', stroke: P.gilt, 'stroke-width': 3.2, 'stroke-linejoin': 'round' }, g);
    el('polygon', { points: '-14,-44 2,-6 -22,20', fill: '#fff', opacity: 0.28 }, g);
    el('polygon', { points: '18,-30 24,10 2,-6', fill: '#5f9bd4', opacity: 0.35 }, g);
    el('polygon', { points: '2,-6 24,10 4,46', fill: '#fff', opacity: 0.14 }, g);
    el('path', { d: 'M-14 -44 L2 -6 L-22 20 M18 -30 L2 -6 L24 10 M2 -6 L4 46', fill: 'none', stroke: IVORY, 'stroke-width': 0.9, opacity: 0.8 }, g);
    el('polygon', { points: '-10,-38 14,-27 19,7 3,38 -17,17', fill: 'none', stroke: '#f7e3b0', 'stroke-width': 0.8, opacity: 0.8 }, g);
    return null;
  }
  function artEmber(el, P, g) {
    var halo = el('circle', { r: 64, fill: 'url(#as-halo-ember)' }, g);
    el('polygon', { points: '0,-40 30,-18 34,14 8,40 -26,28 -36,-6', fill: P.vermilion, stroke: '#7a2412', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }, g);
    [['0,-40 30,-18 0,0', '#ff9a4a'], ['30,-18 34,14 0,0', '#d6401f'], ['34,14 8,40 0,0', '#ffbf5a'],
     ['8,40 -26,28 0,0', '#c8452f'], ['-26,28 -36,-6 0,0', '#ff7a33'], ['-36,-6 0,-40 0,0', '#ffd98a']].forEach(function (p) {
      el('polygon', { points: p[0], fill: p[1], stroke: '#7a2412', 'stroke-width': 0.6, 'stroke-linejoin': 'round' }, g);
    });
    var core = el('circle', { r: 11, fill: '#fff1c2', opacity: 0.85 }, g);
    var sp = el('circle', { cx: 18, cy: -50, r: 2.2, fill: IVORY }, g);
    return { halo: halo, core: core, spark: sp };
  }
  function artLamp(el, P, g) {
    var halo = el('circle', { cy: 2, r: 62, fill: 'url(#as-halo-amber)' }, g);
    el('path', { d: 'M-22 -22 L-12 -34 L12 -34 L22 -22 Z', fill: 'url(#as-brass)', stroke: '#6b4c26', 'stroke-width': 1 }, g);
    el('path', { d: 'M-27 -34 L0 -52 L27 -34 Z', fill: 'url(#as-brass)', stroke: '#6b4c26', 'stroke-width': 1 }, g);
    el('circle', { cy: -55, r: 3.5, fill: P.gilt }, g);
    el('rect', { x: -20, y: -22, width: 40, height: 44, fill: '#ffe2a8', opacity: 0.16 }, g);
    var flame = el('g', null, g);
    el('path', { d: 'M0 -20 C11 -4 13 8 0 18 C-13 8 -11 -4 0 -20 Z', fill: 'url(#as-flame)' }, flame);
    el('path', { d: 'M0 -4 C5 3 6 8 0 13 C-6 8 -5 3 0 -4 Z', fill: IVORY, opacity: 0.9 }, flame);
    [-20, -7, 7, 20].forEach(function (x) { el('line', { x1: x, y1: -22, x2: x, y2: 22, stroke: P.gilt, 'stroke-width': 2.2 }, g); });
    el('path', { d: 'M-22 22 L22 22 L27 34 L-27 34 Z', fill: 'url(#as-brass)', stroke: '#6b4c26', 'stroke-width': 1 }, g);
    return { halo: halo, flame: flame };
  }

  function build(ctx) {
    var S = ctx.shared, P = S.PALETTE, el = S.svgEl, root = ctx.layer;
    var s = { S: S, P: P, el: el, t: 0, phase: 'flight', phaseT: 0, waitT: 0, tabT: 0, taut: 0, ang: 0,
      wingTick: 0, locked: false, auto: false, autoT: 0, autoFrom: null, dragging: false, ready: false,
      feather: { x: START.x, y: START.y }, keeps: [], order: [0, 1, 2, 3], pitch: createPitch(), choice: false };

    var defs = el('defs', null, root);
    function rad(id, stops, o) {
      var g = el('radialGradient', { id: id, cx: 0.5, cy: 0.5, r: 0.5 }, defs);
      stops.forEach(function (x) { el('stop', { offset: x[0], 'stop-color': x[1], 'stop-opacity': x[2] }, g); });
    }
    function lin(id, stops) {
      var g = el('linearGradient', { id: id, x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
      stops.forEach(function (x) { el('stop', { offset: x[0], 'stop-color': x[1] }, g); });
    }
    rad('as-halo-ivory', [[0, IVORY, 0.7], [1, IVORY, 0]]);
    rad('as-halo-sky', [[0, P.sky, 0.6], [1, P.sky, 0]]);
    rad('as-halo-ember', [[0, P.ember, 0.8], [0.5, P.vermilion, 0.3], [1, P.vermilion, 0]]);
    rad('as-halo-amber', [[0, '#ffd27a', 0.7], [1, '#ffd27a', 0]]);
    rad('as-egg', [[0, '#ffffff', 1], [0.6, IVORY, 1], [1, '#ecd9a8', 1]]);
    rad('as-flame', [[0, '#fff0b8', 1], [0.55, '#ffb347', 1], [1, P.ember, 1]]);
    lin('as-shard', [[0, '#e8f4ff'], [0.5, P.sky], [1, '#5a95cc']]);
    lin('as-brass', [[0, '#f2d794'], [0.5, '#b98f4f'], [1, '#6b4c26']]);
    lin('as-gilt', [[0, '#f7e3b0'], [0.5, P.gilt], [1, '#8a6a3a']]);
    var blur = el('filter', { id: 'as-blur', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: 4 }, blur);

    s.night = el('rect', { x: 0, y: 0, width: 900, height: 600, fill: P.night, opacity: 0 }, root);
    s.sky = el('rect', { x: 0, y: 0, width: 900, height: 600, fill: P.sky, opacity: 0 }, root);

    s.threadGlow = el('path', { fill: 'none', stroke: P.gilt, 'stroke-width': 8, opacity: 0.25, 'stroke-linecap': 'round', filter: 'url(#as-blur)' }, root);
    s.thread = el('path', { fill: 'none', stroke: P.gilt, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, root);

    // frame (hidden until the lock)
    s.frame = el('g', { opacity: 0 }, root);
    var fr = el('g', null, s.frame);
    el('rect', { x: -FRAME_HW, y: -FRAME_HH, width: FRAME_HW * 2, height: FRAME_HH * 2, rx: 6, fill: 'none', stroke: 'url(#as-gilt)', 'stroke-width': 16, 'stroke-linejoin': 'round' }, fr);
    el('rect', { x: -FRAME_HW + 12, y: -FRAME_HH + 12, width: FRAME_HW * 2 - 24, height: FRAME_HH * 2 - 24, fill: 'none', stroke: IVORY, 'stroke-width': 1.6, opacity: 0.9 }, fr);
    el('rect', { x: -FRAME_HW - 9, y: -FRAME_HH - 9, width: FRAME_HW * 2 + 18, height: FRAME_HH * 2 + 18, rx: 8, fill: 'none', stroke: '#6b4c26', 'stroke-width': 1, opacity: 0.7 }, fr);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      var x = c[0] * FRAME_HW, y = c[1] * FRAME_HH;
      el('circle', { cx: x, cy: y, r: 15, fill: 'url(#as-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, fr);
      el('circle', { cx: x, cy: y, r: 6, fill: IVORY, opacity: 0.85 }, fr);
      el('path', { d: 'M' + x + ' ' + y + ' q' + (-c[0] * 26) + ' ' + (c[1] * 4) + ' ' + (-c[0] * 34) + ' ' + (c[1] * -10), fill: 'none', stroke: P.gilt, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, fr);
      el('path', { d: 'M' + x + ' ' + y + ' q' + (c[0] * -4) + ' ' + (-c[1] * 26) + ' ' + (c[0] * 10) + ' ' + (-c[1] * 34), fill: 'none', stroke: P.gilt, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, fr);
    });
    el('path', { d: 'M-34 ' + (-FRAME_HH - 6) + ' Q-20 ' + (-FRAME_HH - 30) + ' 0 ' + (-FRAME_HH - 30) + ' Q20 ' + (-FRAME_HH - 30) + ' 34 ' + (-FRAME_HH - 6) + ' Z', fill: 'url(#as-gilt)', stroke: '#6b4c26', 'stroke-width': 1 }, fr);
    el('circle', { cx: 0, cy: -FRAME_HH - 16, r: 5, fill: IVORY }, fr);
    s.frameGlow = el('rect', { x: -FRAME_HW, y: -FRAME_HH, width: FRAME_HW * 2, height: FRAME_HH * 2, fill: 'none', stroke: P.gilt, 'stroke-width': 24, opacity: 0.3, filter: 'url(#as-blur)' }, s.frame);

    // centre ring
    s.ring = el('g', { opacity: 0, style: 'cursor:pointer' }, root);
    el('ellipse', { cx: CX, cy: CY, rx: RING_R + 10, ry: RING_R * 0.35 + 8, fill: 'url(#as-halo-ivory)', opacity: 0.5 }, s.ring);
    s.ringEl = el('ellipse', { cx: CX, cy: CY, rx: RING_R, ry: RING_R * 0.35, fill: 'rgba(255,246,220,0.01)', stroke: P.gilt, 'stroke-width': 3 }, s.ring);
    el('ellipse', { cx: CX, cy: CY, rx: RING_R - 7, ry: RING_R * 0.35 - 3, fill: 'none', stroke: IVORY, 'stroke-width': 1, opacity: 0.8, 'stroke-dasharray': '3 7' }, s.ring);

    // keepsakes
    var arts = [artCage, artShard, artEmber, artLamp];
    for (var i = 0; i < 4; i++) {
      var g = el('g', { opacity: 0 }, root);
      var inner = el('g', null, g);
      var fx = arts[i](el, P, inner);
      var lab = el('text', { 'text-anchor': 'middle', 'font-family': S.SERIF, 'font-style': 'italic', 'font-size': 18, fill: IVORY,
        stroke: P.bowler, 'stroke-width': 3.6, 'stroke-opacity': 0.7, 'paint-order': 'stroke', 'stroke-linejoin': 'round', opacity: 0 }, root);
      lab.textContent = LABELS[i];
      s.keeps.push({ g: g, inner: inner, fx: fx, lab: lab, phase0: (i / 4) * TAU, x: PAGES[i].x, y: PAGES[i].y, sc: 0.2, front: 0, chimed: false });
    }

    // feather
    var fg = s.featherG = el('g', { opacity: 0, style: 'cursor:grab;touch-action:none' }, root);
    el('circle', { r: 46, fill: 'rgba(255,246,220,0.01)' }, fg);
    el('circle', { r: 34, fill: 'url(#as-halo-amber)', opacity: 0.8 }, fg);
    var fi = s.featherI = el('g', null, fg);
    el('path', { d: 'M-34 10 C-20 -14 14 -26 40 -22 C26 -10 4 8 -34 10 Z', fill: 'url(#as-gilt)', stroke: '#8a6a3a', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, fi);
    el('path', { d: 'M-40 14 L36 -22', stroke: IVORY, 'stroke-width': 1.6, 'stroke-linecap': 'round', fill: 'none' }, fi);
    el('path', { d: 'M-22 8 L-14 -6 M-10 6 L0 -10 M2 3 L10 -12 M14 -2 L22 -16', stroke: '#8a6a3a', 'stroke-width': 0.8, opacity: 0.7, fill: 'none' }, fi);

    s.birdLayer = el('g', null, root);
    s.bird = S.createBird(s.birdLayer);
    s.bird.group.setAttribute('opacity', 0);
    s.creditsLayer = el('g', null, root);
    return s;
  }

  /* ---------- geometry ---------- */
  function orbitPoint(th) { return { x: CX + Math.cos(th) * RX, y: CY + Math.sin(th) * RY - Math.sin(th) * 4 }; }
  function threadCtrl(s, birdP) {
    var mx = (ANCHOR.x + birdP.x) / 2, my = (ANCHOR.y + birdP.y) / 2;
    var sag = 70 * (1 - s.taut), wave = Math.sin(s.t * 2) * 8 * (1 - s.taut);
    return { x: mx - sag * 0.8 + wave, y: my + sag * 0.5 };
  }
  function qpt(a, c, b, t) {
    var u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  }
  function toLocal(s, e) {
    var svg = s.featherG.ownerSVGElement, p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    var m = s.featherG.parentNode.getScreenCTM();
    return m ? p.matrixTransform(m.inverse()) : { x: p.x, y: p.y };
  }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  /* ---------- state changes ---------- */
  function beginWait(ctx, s) {
    s.phase = 'wait'; s.phaseT = 0; s.waitT = 0;
    s.feather = { x: s.birdP.x, y: s.birdP.y };
    ctx.audio.bird_call();
    ctx.setStatus('A gilt feather drifts down. Drag it into the ring \u2014 or press Space.');
    mountControls(ctx, s);
  }
  function beginAuto(s) {
    if (s.auto || s.locked || s.phase !== 'wait') return;
    s.auto = true; s.autoT = 0; s.autoFrom = { x: s.feather.x, y: s.feather.y }; s.dragging = false;
  }
  function lock(ctx, s) {
    if (s.locked) return;
    s.locked = true; s.auto = false; s.dragging = false;
    s.phase = 'tableau'; s.phaseT = 0; s.tabT = 0;
    if (s.ui) { s.ui.remove(); s.ui = null; }
    ctx.audio.chord(); ctx.audio.bird_call();
    ctx.setStatus('The keepsakes hold together.');
  }
  function mountControls(ctx, s) {
    var host = ctx.uiHost;
    s.ui = document.createElement('div');
    s.ui.className = 'btp-end-ui';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btp-choice primary'; b.textContent = 'Place the feather';
    b.setAttribute('aria-label', 'Place the feather in the ring');
    b.addEventListener('click', function () { beginAuto(s); });
    s.ui.appendChild(b); host.appendChild(s.ui);
    try { b.focus({ preventScroll: true }); } catch (e) {}
    s.kd = function (e) {
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        // the focused button activates itself; other controls (Mute...) keep their keys
        if (e.target === b || e.defaultPrevented || (ctx.shared && ctx.shared.isOtherControl && ctx.shared.isOtherControl(e.target, null))) return;
        if (s.phase === 'wait') { e.preventDefault(); beginAuto(s); }
      }
    };
    window.addEventListener('keydown', s.kd);
    s.ring.addEventListener('pointerdown', function (e) { e.preventDefault(); beginAuto(s); });
    s.featherG.addEventListener('pointerdown', function (e) {
      if (s.phase !== 'wait' || s.auto || s.locked) return;
      e.preventDefault(); s.dragging = true; s.moved = 0; s.last = toLocal(s, e);
      s.featherG.style.cursor = 'grabbing';
      s.mv = function (ev) {
        if (!s.dragging) return;
        var p = toLocal(s, ev);
        s.moved += dist(p, s.last); s.last = p;
        s.feather.x = p.x; s.feather.y = p.y;
        if (dist(p, { x: CX, y: CY }) < RING_R * 0.7) lock(ctx, s);
      };
      s.up = function () {
        window.removeEventListener('pointermove', s.mv); window.removeEventListener('pointerup', s.up); window.removeEventListener('pointercancel', s.up);
        s.featherG.style.cursor = 'grab';
        if (s.dragging && !s.locked) { s.dragging = false; beginAuto(s); }   // tap or a short drag: it flies in itself
      };
      window.addEventListener('pointermove', s.mv); window.addEventListener('pointerup', s.up); window.addEventListener('pointercancel', s.up);
    });
  }

  /* ---------- per-frame ---------- */
  function updateBird(s, ctx, red) {
    var S = s.S, t = s.t, p;
    var wing = t * 12;
    if (s.phase === 'flight') {
      var k = red ? 1 : S.clamp01(t / FLIGHT);
      s.bird.group.setAttribute('opacity', S.smoothstep(0, 0.4, t + (red ? 1 : 0)).toFixed(3));
      p = s.bird.flyArc(S.smoothstep(0, 1, k) * 0.98 + 0.01, START, { x: 470, y: 250 }, { x: 560, y: 90 }, HOVER, wing, 0.9 + 0.3 * k);
      if (!red && t - s.wingTick > 0.3) { s.wingTick = t; ctx.audio.wing(); }
    } else {
      var wob = red ? 0 : Math.sin(t * 1.4) * 6;
      p = { x: HOVER.x, y: HOVER.y + wob };
      var ang = -6 + Math.sin(t * 1.3) * 3;
      if (s.taut > 0) {
        p = { x: lerp(p.x, PERCH.x, s.taut), y: lerp(p.y, PERCH.y, s.taut) };
        ang = lerp(ang, 0, s.taut);
      }
      s.bird.setPose(p.x, p.y, 180 + ang, red ? 0 : wing * 0.8, 1.2);
      if (!red && t - s.wingTick > 0.4 && s.taut < 0.9) { s.wingTick = t; ctx.audio.wing(); }
    }
    s.birdP = p;
  }

  function updateKeeps(s, ctx, red) {
    var S = s.S, tabbing = s.phase === 'tableau' || s.phase === 'credits' || s.phase === 'choice';
    var tabK = tabbing ? S.smoothstep(0.3, 2.3, s.tabT) : 0;
    var c = threadCtrl(s, s.birdP);
    for (var n = 0; n < 4; n++) {
      var k = s.keeps[n], riseT = s.t - (RISE_START + n * RISE_GAP);
      if (riseT < 0) continue;
      if (!k.chimed) { k.chimed = true; s.pitch.chime(NOTES[n]); }
      var e = red ? 1 : S.smoothstep(0, RISE_DUR, riseT);
      var th = s.ang + k.phase0, slot = orbitPoint(th), sn = Math.sin(th);
      k.front = sn;
      var x = lerp(PAGES[n].x, slot.x, e), y = lerp(PAGES[n].y, slot.y, e);
      if (e < 1) {
        var tp = qpt(ANCHOR, c, s.birdP, S.clamp01(e * 0.6)), w = 0.45 * Math.sin(Math.PI * e);
        x = lerp(x, tp.x, w); y = lerp(y, tp.y, w) - Math.sin(Math.PI * e) * 24;
      }
      var depth = 0.8 + 0.2 * (sn + 1) / 2;                 // nearer = a touch larger
      var swell = 1 + 0.5 * S.smoothstep(0.35, 1, sn);       // Personal Values: the front one swells to 1.5x
      var sc = lerp(0.2, 1, e) * depth * (e >= 1 ? swell : lerp(1, swell, e)) * 0.95;
      if (tabK > 0) {
        x = lerp(x, CX + TABLEAU[n].x, tabK); y = lerp(y, CY + TABLEAU[n].y, tabK);
        sc = lerp(sc, 1.1, tabK);
      }
      k.x = x; k.y = y; k.sc = sc;
      var sway = red ? 0 : Math.sin(s.t * 1.1 + n) * 3;
      k.g.setAttribute('transform', 'translate(' + f(x) + ' ' + f(y) + ') scale(' + f(sc) + ') rotate(' + f(sway) + ')');
      k.g.setAttribute('opacity', S.smoothstep(0, 0.4, riseT).toFixed(3));
      var lt = S.smoothstep(0, 1, riseT - 1.4);
      k.lab.setAttribute('transform', 'translate(' + f(x) + ' ' + f(y + 54 * sc + 12) + ') scale(' + f(Math.max(0.9, sc * 0.92)) + ')');
      k.lab.setAttribute('opacity', (lt * (0.6 + 0.4 * S.smoothstep(-0.2, 1, sn))).toFixed(3));
      // glints
      var pulse = red ? 0.5 : 0.5 + 0.5 * Math.sin(s.t * (2 + n) + n);
      if (k.fx && k.fx.halo) k.fx.halo.setAttribute('opacity', (0.65 + 0.35 * pulse).toFixed(3));
      if (k.fx && k.fx.core) k.fx.core.setAttribute('opacity', (0.6 + 0.4 * pulse).toFixed(3));
      if (k.fx && k.fx.flame) k.fx.flame.setAttribute('transform', 'translate(0 ' + f(18) + ') scale(' + f(1 + 0.06 * pulse) + ' ' + f(1 + 0.12 * pulse) + ') translate(0 -18)');
    }
    // depth order: back to front
    var ord = [0, 1, 2, 3].sort(function (a, b) { return s.keeps[a].front - s.keeps[b].front; });
    if (ord.join() !== s.order.join()) {
      s.order = ord;
      // keepsakes back to front, then every caption above all of them (never hidden by a gem)
      ord.forEach(function (i) { s.keeps[i].g.parentNode.appendChild(s.keeps[i].g); });
      ord.forEach(function (i) { s.keeps[i].lab.parentNode.appendChild(s.keeps[i].lab); });
      s.birdLayer.parentNode.appendChild(s.birdLayer);
      s.creditsLayer.parentNode.appendChild(s.creditsLayer);
    }
  }

  function updateInvitation(s, ctx, dt, red) {
    var S = s.S, t = s.t;
    var rp = red ? 0 : 0.05 * Math.sin(t * 3.1);
    s.ring.setAttribute('opacity', S.smoothstep(0, 1.2, s.waitT).toFixed(3));
    s.ringEl.setAttribute('rx', f(RING_R * (1 + rp)));
    s.ringEl.setAttribute('ry', f(RING_R * 0.35 * (1 + rp)));
    s.ringEl.setAttribute('stroke-opacity', (0.7 + 0.3 * Math.sin(t * 3.1)).toFixed(3));
    if (!s.locked) {
      if (s.auto) {
        s.autoT += dt;
        var k = S.smoothstep(0, 0.9, s.autoT);
        s.feather.x = lerp(s.autoFrom.x, CX, k); s.feather.y = lerp(s.autoFrom.y, CY, k);
        if (s.autoT >= 0.9) lock(ctx, s);
      } else if (!s.dragging) {
        var home = { x: CX + 300 + (red ? 0 : Math.sin(t * 1.7) * 3), y: CY - 40 + (red ? 0 : Math.sin(t * 1.3) * 6) };
        var kk = red ? 1 : 1 - Math.exp(-dt * 1.6);
        s.feather.x = lerp(s.feather.x, home.x, kk); s.feather.y = lerp(s.feather.y, home.y, kk);
        if (s.waitT >= IDLE_LOCK) beginAuto(s);
      }
    }
    poseFeather(s, red);
  }
  function poseFeather(s, red) {
    var roll = red ? -12 : Math.sin(s.t * 1.3) * 14 - 12;
    s.featherG.setAttribute('transform', 'translate(' + f(s.feather.x) + ' ' + f(s.feather.y) + ')');
    s.featherI.setAttribute('transform', 'rotate(' + f(roll) + ')');
  }

  function updateTableau(s, ctx, red) {
    var S = s.S, bloom = S.smoothstep(0.4, 2.4, s.tabT), fs = red ? 1 : lerp(0.72, 1, bloom);
    s.frame.setAttribute('opacity', bloom.toFixed(3));
    s.frame.setAttribute('transform', 'translate(' + CX + ' ' + CY + ') scale(' + f(fs) + ')');
    var gone = 1 - S.smoothstep(0, 1, s.tabT);
    s.ring.setAttribute('opacity', gone.toFixed(3));
    s.featherG.setAttribute('opacity', (gone * (1 - 0.3 * s.tabT)).toFixed(3));
    if (gone > 0) {
      var q = lerp(1, 0.2, 1 - gone);
      s.featherG.setAttribute('transform', 'translate(' + CX + ' ' + CY + ') scale(' + f(q) + ')');
    }
    // night ultramarine -> Magritte sky
    var sky = S.smoothstep(0.2, 2.6, s.tabT);
    s.night.setAttribute('opacity', (0.42 * (1 - sky)).toFixed(3));
    s.sky.setAttribute('opacity', (0.5 * sky).toFixed(3));
    s.threadGlow.setAttribute('opacity', (0.25 + 0.2 * s.taut).toFixed(3));
  }

  var plugin = {
    id: 'assembly',
    start: function (ctx) {
      st = build(ctx);
      st.birdP = { x: START.x, y: START.y };
      ctx.setStatus('A bird lifts a gilt thread out of the book.');
      ctx.audio.bird_call();
    },
    update: function (dt, ctx) {
      var s = st; if (!s) return;
      var S = s.S, red = ctx.reducedMotion;
      s.t += dt; s.phaseT += dt;
      var tabbing = s.phase === 'tableau' || s.phase === 'credits' || s.phase === 'choice';
      if (tabbing) s.tabT += dt;
      var speed = tabbing ? 1 - S.smoothstep(0, 1.2, s.tabT) : 1;
      if (!red) s.ang += dt * TAU * speed / PERIOD;
      else s.ang = 0.6;
      s.taut = tabbing ? S.smoothstep(0, 1.4, s.tabT) : 0;

      updateBird(s, ctx, red);
      var c = threadCtrl(s, s.birdP);
      var d = 'M' + ANCHOR.x + ' ' + ANCHOR.y + ' Q' + f(c.x) + ' ' + f(c.y) + ' ' + f(s.birdP.x) + ' ' + f(s.birdP.y);
      s.thread.setAttribute('d', d); s.threadGlow.setAttribute('d', d);
      updateKeeps(s, ctx, red);

      if (s.phase === 'flight') {
        if (s.t >= FLIGHT) { s.phase = 'callback'; s.phaseT = 0; }
      } else if (s.phase === 'callback') {
        if (s.t >= CALLBACK_END) { s.phase = 'orbit'; s.phaseT = 0; ctx.setStatus('The Key to Dreams: every object, a calm wrong name.'); }
      } else if (s.phase === 'orbit') {
        s.night.setAttribute('opacity', (0.42 * S.smoothstep(0, 1.5, s.phaseT)).toFixed(3));
        if (s.phaseT >= ORBIT_SEC) beginWait(ctx, s);
      } else if (s.phase === 'wait') {
        s.waitT += dt;
        s.featherG.setAttribute('opacity', S.smoothstep(0, 1, s.waitT).toFixed(3));
        updateInvitation(s, ctx, dt, red);
      } else if (tabbing) {
        updateTableau(s, ctx, red);
        if (s.phase === 'tableau' && s.phaseT >= TABLEAU_SEC) {
          s.phase = 'credits'; s.phaseT = 0;
          s.credits = S.createCreditsRunner(s.creditsLayer, { style: 'orbit', x: 450, y: 524, cardSec: 3.4, reducedMotion: red });
          s.credits.start();
          ctx.setStatus('Ceci n\u2019est pas une Lens.');
        }
        if (s.credits) {
          s.credits.update(dt);
          if (s.credits.done && !s.choice) {
            s.choice = true; s.phase = 'choice'; s.phaseT = 0;
            S.showChoice(ctx.uiHost, { onReplay: ctx.onReplay, onClose: ctx.onClose });
          }
        }
      }
    },
    stop: function (ctx) {
      var s = st; st = null;
      if (!s) return;
      if (s.kd) window.removeEventListener('keydown', s.kd);
      if (s.mv) window.removeEventListener('pointermove', s.mv);
      if (s.up) { window.removeEventListener('pointerup', s.up); window.removeEventListener('pointercancel', s.up); }
      if (s.ui && s.ui.parentNode) s.ui.parentNode.removeChild(s.ui);
      if (s.credits) s.credits.stop();
      s.pitch.close();
      s.bird.remove();
    }
  };

  D.register(plugin);
})();
