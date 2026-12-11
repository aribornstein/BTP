/* Ending: "Empire of Light, Inverted" (after Magritte's L'Empire des lumieres).
   Daylight sky over a night street; pulling a gilded lamp cord swaps them. Classic script. */
(function () {
  'use strict';
  var D = window.BTPEndingDirector;
  if (!D) return;

  var W = 900, H = 600, TOP = 27, BOT = 580, HORIZON = 300;
  var FLIGHT = 2.8, CANOPY = 3.2, FLIP = 4.0, INVERT = 1.6;
  var CLOUDS = 10, STARS = 28, CORD_X = 450, TASSEL_Y = 335, PULL_PX = 60, IDLE_SEC = 18, CHIME_SEC = 2.2;
  var st = null;

  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  function build(ctx) {
    var S = ctx.shared, P = S.PALETTE, el = S.svgEl, root = ctx.layer;
    var s = { S: S, P: P, el: el, phase: 'flight', phaseT: 0, t: 0, wingTick: 0, chime: 0, pull: 0, dragging: false,
      dragY0: 0, dragDX: 0, orbit: 0, trail: [], clicked: false, resolved: false, credits: null, choice: false,
      uiBar: null, btn: null, cleanup: [], resolvedT: 0 };
    var defs = el('defs', null, root);
    function grad(id, attrs, stops) {
      var g = el(attrs.r != null ? 'radialGradient' : 'linearGradient', attrs, defs);
      stops.forEach(function (o) { el('stop', o, g); });
      g.setAttribute('id', id);
    }
    grad('inv-day', { x1: 0, y1: 0, x2: 0, y2: 1 }, [{ offset: 0, 'stop-color': '#7fb4e6' }, { offset: 1, 'stop-color': '#e3f1fb' }]);
    grad('inv-night', { x1: 0, y1: 0, x2: 0, y2: 1 }, [{ offset: 0, 'stop-color': '#0f1840' }, { offset: 1, 'stop-color': '#2a3d86' }]);
    grad('inv-night2', { x1: 0, y1: 1, x2: 0, y2: 0 }, [{ offset: 0, 'stop-color': '#0f1840' }, { offset: 1, 'stop-color': '#2a3d86' }]);
    grad('inv-day2', { x1: 0, y1: 1, x2: 0, y2: 0 }, [{ offset: 0, 'stop-color': '#9cc4e6' }, { offset: 1, 'stop-color': '#f1f8fd' }]);
    grad('inv-gesso', { cx: 0.5, cy: 0.5, r: 0.7 }, [{ offset: 0, 'stop-color': P.gesso, 'stop-opacity': 0.95 }, { offset: 1, 'stop-color': P.sky, 'stop-opacity': 0.75 }]);
    grad('inv-lamp', { cx: 0.5, cy: 0.5, r: 0.5 }, [{ offset: 0, 'stop-color': '#ffe9b0', 'stop-opacity': 0.95 }, { offset: 0.4, 'stop-color': P.gilt, 'stop-opacity': 0.5 }, { offset: 1, 'stop-color': P.gilt, 'stop-opacity': 0 }]);
    grad('inv-gilt', { x1: 0, y1: 0, x2: 0, y2: 1 }, [{ offset: 0, 'stop-color': '#fff0c2' }, { offset: 0.5, 'stop-color': P.gilt }, { offset: 1, 'stop-color': '#8a6633' }]);
    var blur = el('filter', { id: 'inv-blur', x: '-40%', y: '-60%', width: '180%', height: '220%' }, defs);
    el('feGaussianBlur', { stdDeviation: 6 }, blur);
    var soft = el('filter', { id: 'inv-soft', x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs);
    el('feGaussianBlur', { stdDeviation: 1.6 }, soft);

    s.vig = el('rect', { x: 15, y: TOP, width: 870, height: BOT - TOP, fill: 'url(#inv-gesso)', opacity: 0 }, root);
    s.sky = el('g', { opacity: 0 }, root);
    s.topDay = el('rect', { x: 15, y: TOP, width: 870, height: HORIZON - TOP, fill: 'url(#inv-day)' }, s.sky);
    s.topNight = el('rect', { x: 15, y: TOP, width: 870, height: HORIZON - TOP, fill: 'url(#inv-night)', opacity: 0 }, s.sky);
    s.botNight = el('rect', { x: 15, y: HORIZON, width: 870, height: BOT - HORIZON, fill: 'url(#inv-night2)' }, s.sky);
    s.botDay = el('rect', { x: 15, y: HORIZON, width: 870, height: BOT - HORIZON, fill: 'url(#inv-day2)', opacity: 0 }, s.sky);
    // the single street-lamp glow on the horizon, as in the painting
    s.lamp = el('ellipse', { cx: 170, cy: HORIZON + 6, rx: 70, ry: 36, fill: 'url(#inv-lamp)' }, s.sky);
    s.horizon = el('rect', { x: 15, y: HORIZON - 1.2, width: 870, height: 2.4, fill: P.gilt, opacity: 0.55 }, s.sky);

    // star field: pool below, crown above
    s.stars = el('g', null, root);
    s.starList = [];
    for (var i = 0; i < STARS; i++) {
      var g = el('g', { opacity: 0 }, s.stars);
      var r = 1.6 + (i % 4) * 0.7;
      el('circle', { r: r * 3.2, fill: i % 3 ? P.gesso : P.gilt, opacity: 0.18, filter: 'url(#inv-soft)' }, g);
      el('path', { d: 'M0 ' + (-r * 3) + ' L' + (r * 0.55) + ' ' + (-r * 0.55) + ' L' + (r * 3) + ' 0 L' + (r * 0.55) + ' ' + (r * 0.55) + ' L0 ' + (r * 3) + ' L' + (-r * 0.55) + ' ' + (r * 0.55) + ' L' + (-r * 3) + ' 0 L' + (-r * 0.55) + ' ' + (-r * 0.55) + ' Z', fill: i % 3 ? '#fffaf0' : '#ffe2a0' }, g);
      var a = Math.PI * (0.06 + 0.88 * (i + 0.5) / STARS);
      s.starList.push({
        g: g, tw: hash(i) * 6.28, delay: hash(i + 40) * 0.5,
        px: 60 + hash(i + 3) * 780, py: HORIZON + 50 + hash(i + 9) * 200,
        cx: 450 - Math.cos(a) * 395 + (hash(i + 5) - 0.5) * 40,
        cy: HORIZON - 30 - Math.sin(a) * 215 + (hash(i + 7) - 0.5) * 36
      });
    }

    // clouds
    s.clouds = el('g', null, root);
    s.cloudList = [];
    for (var c = 0; c < CLOUDS; c++) {
      var cg = el('g', { opacity: 0 }, s.clouds);
      var w = 54 + hash(c + 11) * 26;
      el('ellipse', { cx: 0, cy: 10, rx: w * 1.1, ry: 15, fill: P.sky, opacity: 0.55, filter: 'url(#inv-blur)' }, cg);
      [[-0.55, 4, 0.5, 20], [-0.2, -8, 0.6, 26], [0.25, -6, 0.58, 24], [0.62, 4, 0.46, 18], [0.05, 5, 0.9, 16]].forEach(function (p, k) {
        el('ellipse', { cx: p[0] * w, cy: p[1], rx: p[2] * w * 0.9, ry: p[3], fill: k % 2 ? P.cloud : '#ffffff', opacity: 0.96 }, cg);
      });
      el('ellipse', { cx: -w * 0.1, cy: -14, rx: w * 0.35, ry: 8, fill: '#fff', opacity: 0.8, filter: 'url(#inv-soft)' }, cg);
      var col = c % 5, row = Math.floor(c / 5);
      s.cloudList.push({
        g: cg, delay: c / CLOUDS * 0.55,
        x: 110 + col * 170 + (row ? 40 : -10), y: 85 + row * 95 + hash(c) * 25, sc: 0.85 + hash(c + 2) * 0.4,
        bx: 450 + (110 + col * 170 + (row ? 40 : -10) - 450) * 0.72, by: 400 + (c % 3) * 38 + row * 16
      });
    }

    // cord + tassel
    s.cord = el('path', { fill: 'none', stroke: 'url(#inv-gilt)', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.95 }, root);
    s.cordGlow = el('path', { fill: 'none', stroke: P.gilt, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.22, filter: 'url(#inv-soft)' }, root);
    s.trailPath = el('path', { fill: 'none', stroke: P.gilt, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0, filter: 'url(#inv-soft)' }, root);
    s.tassel = el('g', { opacity: 0, style: 'cursor:grab' }, root);
    s.tHalo = el('circle', { cx: 0, cy: 18, r: 34, fill: 'url(#inv-lamp)', opacity: 0.5 }, s.tassel);
    s.tSway = el('g', null, s.tassel);
    el('rect', { x: -3, y: -4, width: 6, height: 9, rx: 2, fill: 'url(#inv-gilt)', stroke: '#7b5a30', 'stroke-width': 0.6 }, s.tSway);
    el('ellipse', { cx: 0, cy: 14, rx: 9, ry: 11, fill: 'url(#inv-gilt)', stroke: '#7b5a30', 'stroke-width': 0.7 }, s.tSway);
    el('ellipse', { cx: -3, cy: 10, rx: 2.6, ry: 4, fill: '#fff6d8', opacity: 0.8 }, s.tSway);
    el('path', { d: 'M-8 26 L8 26 L11 36 L-11 36 Z', fill: 'url(#inv-gilt)', stroke: '#7b5a30', 'stroke-width': 0.6 }, s.tSway);
    for (var f = -2; f <= 2; f++) el('path', { d: 'M' + f * 4 + ' 36 L' + (f * 4.6) + ' 54', stroke: P.gilt, 'stroke-width': 2, 'stroke-linecap': 'round' }, s.tSway);
    s.tHit = el('circle', { cx: 0, cy: 22, r: 40, fill: 'transparent', 'pointer-events': 'all' }, s.tassel);

    s.birdLayer = el('g', null, root);
    s.bird = S.createBird(s.birdLayer);
    s.bird.group.setAttribute('opacity', 0);
    s.creditsLayer = el('g', null, root);
    return s;
  }

  function svgPoint(s, ev) {
    var svg = s.tassel.ownerSVGElement, pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    var m = s.tassel.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: ev.clientX, y: ev.clientY };
  }

  function buildUI(s, ctx) {
    var host = ctx.uiHost;
    var bar = document.createElement('div');
    bar.className = 'btp-end-ui';
    bar.style.cssText = 'position:absolute;left:0;right:0;bottom:10px;display:flex;justify-content:center;pointer-events:none;z-index:5';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Pull the lamp cord';
    btn.setAttribute('aria-label', 'Pull the lamp cord');
    btn.style.cssText = 'pointer-events:auto;min-height:48px;padding:0 26px;border:1px solid #81736080;border-radius:999px;background:#f3ede1f2;color:#1f2a33;font:600 15px ' + s.S.SERIF + ';letter-spacing:.02em;box-shadow:0 4px 14px #2b211733;cursor:pointer';
    btn.addEventListener('focus', function () { btn.style.outline = '2px solid #79502f'; btn.style.outlineOffset = '3px'; });
    btn.addEventListener('blur', function () { btn.style.outline = ''; });
    btn.addEventListener('click', function () { pull(ctx); });
    bar.appendChild(btn);
    host.appendChild(bar);
    s.uiBar = bar; s.btn = btn;
    try { btn.focus({ preventScroll: true }); } catch (e) {}

    function kd(e) {
      if (!st || st.phase !== 'wait') return;
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        if (e.target === btn) return; // the focused button handles its own activation
        if (ctx.shared && ctx.shared.isOtherControl && ctx.shared.isOtherControl(e.target, btn)) return;
        e.preventDefault(); pull(ctx);
      }
    }
    window.addEventListener('keydown', kd);
    s.cleanup.push(function () { window.removeEventListener('keydown', kd); });

    var moved = 0;
    s.tassel.addEventListener('pointerdown', function (e) {
      if (s.phase !== 'wait') return;
      if (e.cancelable) e.preventDefault();
      s.dragging = true; moved = 0; s.dragY0 = svgPoint(s, e).y;
      try { s.tassel.setPointerCapture(e.pointerId); } catch (x) {}
      s.tassel.style.cursor = 'grabbing';
    });
    s.tassel.addEventListener('pointermove', function (e) {
      if (!s.dragging) return;
      var dy = svgPoint(s, e).y - s.dragY0;
      moved = Math.max(moved, Math.abs(dy));
      s.pull = Math.max(0, Math.min(PULL_PX * 1.4, dy));
      if (s.pull >= PULL_PX) { s.dragging = false; pull(ctx); }
    });
    function release() {
      if (!s.dragging) return;
      s.dragging = false; s.tassel.style.cursor = 'grab';
      if (moved < 6) pull(ctx); // a click is enough
    }
    s.tassel.addEventListener('pointerup', release);
    s.tassel.addEventListener('pointercancel', function () { s.dragging = false; });
  }

  function pull(ctx) {
    var s = st;
    if (!s || s.phase !== 'wait') return;
    s.phase = 'flip'; s.phaseT = 0; s.dragging = false;
    if (!s.clicked) { s.clicked = true; ctx.audio.click(); }
    ctx.audio.whoosh();
    ctx.setStatus('Day settles on the page; the stars take the sky.');
    if (s.uiBar) s.uiBar.style.display = 'none';
  }

  function setT(el, x, y, sc) {
    el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')' + (sc == null ? '' : ' scale(' + sc.toFixed(3) + ')'));
  }

  var BIRD_START = { x: 450, y: 470 }, HOVER = { x: 620, y: 140 };

  var plugin = {
    id: 'inversion',
    start: function (ctx) {
      st = build(ctx);
      buildUI(st, ctx);
      ctx.setStatus('A bird lifts a thread of light.');
      ctx.audio.bird_call();
    },
    update: function (dt, ctx) {
      var s = st; if (!s) return;
      var S = s.S, red = ctx.reducedMotion, t = ctx.elapsed, k = red ? 0.35 : 1;
      s.t += dt; s.phaseT += dt;
      var ph = s.phase;
      var ord = { flight: 0, canopy: 1, wait: 2, flip: 3, credits: 4, choice: 5 }[ph];

      // ---- phase transitions
      if (ph === 'flight' && s.phaseT >= FLIGHT * k) {
        s.phase = ph = 'canopy'; s.phaseT = 0; ord = 1;
        ctx.audio.chord();
        ctx.setStatus('Daylight unfolds above; twilight gathers below.');
      } else if (ph === 'canopy' && s.phaseT >= CANOPY * k) {
        s.phase = ph = 'wait'; s.phaseT = 0; ord = 2; s.chime = CHIME_SEC;
        ctx.setStatus('Pull the lamp cord: drag the tassel down, click it, or press Space.');
      }
      var flightK = ord === 0 ? S.clamp01(s.phaseT / (FLIGHT * k)) : 1;
      var canopyK = ord < 1 ? 0 : ord === 1 ? S.clamp01(s.phaseT / (CANOPY * k)) : 1;
      var lowerK = ord < 2 ? 0 : ord === 2 ? S.smoothstep(0, 1.6 * k, s.phaseT) : 1;
      var inv = ord < 3 ? 0 : ord === 3 ? S.smoothstep(0, 1, s.phaseT / (INVERT * (red ? 0.3 : 1))) : 1;

      // ---- backdrop
      s.vig.setAttribute('opacity', (S.smoothstep(0, 1.2 * k, t) * (1 - S.smoothstep(0, 1, canopyK) * 0.0)).toFixed(3));
      s.sky.setAttribute('opacity', S.smoothstep(0.1, 0.9, canopyK).toFixed(3));
      s.topNight.setAttribute('opacity', inv.toFixed(3));
      s.botDay.setAttribute('opacity', inv.toFixed(3));
      s.topDay.setAttribute('opacity', (1 - inv * 0.0).toFixed(3));
      s.lamp.setAttribute('opacity', (1 - inv * 0.6).toFixed(3));
      s.horizon.setAttribute('opacity', (0.45 + 0.3 * (red ? 0 : Math.sin(s.t * 1.5)) * 0.5 + inv * 0.25).toFixed(3));

      // ---- clouds: unfold across the upper half, then settle over the book
      for (var c = 0; c < s.cloudList.length; c++) {
        var cl = s.cloudList[c];
        var unfold = S.smoothstep(cl.delay, cl.delay + 0.45, canopyK);
        var d = S.smoothstep(cl.delay * 0.4, cl.delay * 0.4 + 0.6, inv);
        var bob = red ? 0 : Math.sin(s.t * 0.7 + c) * 4 * (1 - d);
        var spread = S.lerp(0.55, 1, unfold);
        var x = S.lerp(450 + (cl.x - 450) * spread, cl.bx, d);
        var y = S.lerp(cl.y + bob, cl.by, d);
        setT(cl.g, x, y, cl.sc * unfold * S.lerp(1, 0.82, d));
        cl.g.setAttribute('opacity', (unfold * S.lerp(0.97, 0.9, d)).toFixed(3));
      }

      // ---- stars: pool below, then rise to crown the sky
      for (var i = 0; i < s.starList.length; i++) {
        var q = s.starList[i];
        var appear = S.smoothstep(q.delay * 0.8, q.delay * 0.8 + 0.4, canopyK);
        var dd = S.smoothstep(q.delay * 0.5, q.delay * 0.5 + 0.55, inv);
        var sx = S.lerp(q.px, q.cx, dd), sy = S.lerp(q.py, q.cy, dd) - Math.sin(dd * Math.PI) * 24;
        var tw = red ? 0.8 : 0.65 + 0.35 * Math.sin(s.t * 3.1 + q.tw);
        setT(q.g, sx, sy, S.lerp(0.9, 1.35, dd) * (red ? 1 : 0.85 + 0.2 * tw));
        q.g.setAttribute('opacity', (appear * tw).toFixed(3));
      }

      // ---- bird
      var wing = s.t * (ph === 'flip' ? 15 : 12), bx, by, ang = 0;
      s.bird.group.setAttribute('opacity', S.smoothstep(0.05, 0.4, t).toFixed(3));
      if (ord === 0) {
        var kk = S.smoothstep(0, 1, flightK);
        var pp = S.cubicBezier2D(BIRD_START, { x: 380, y: 360 }, { x: 760, y: 340 }, HOVER, kk);
        var pn = S.cubicBezier2D(BIRD_START, { x: 380, y: 360 }, { x: 760, y: 340 }, HOVER, Math.min(1, kk + 0.02));
        bx = pp.x; by = pp.y; ang = Math.atan2(pn.y - pp.y, pn.x - pp.x) * 57.3 * 0.7;
        if (!red && s.t - s.wingTick > 0.3) { s.wingTick = s.t; ctx.audio.wing(); }
      } else if (ord <= 2) {
        bx = HOVER.x + (red ? 0 : Math.sin(s.t * 1.3) * 6); by = HOVER.y + (red ? 0 : Math.sin(s.t * 2.2) * 5);
        ang = -6;
      } else {
        // luminous gilt arc across the crown of stars, then a slow orbit
        var u;
        if (ord === 3) {
          u = S.smoothstep(0, 1, (s.phaseT - 1.0 * k) / (3.0 * k));
        } else { s.orbit += dt * 0.12; u = 1 + s.orbit; }
        var a = Math.PI * (0.1 + 0.8 * (u % 2 > 1 ? 2 - (u % 2) : (u % 2)));
        var a2 = Math.PI * (0.1 + 0.8 * ((u + 0.01) % 2 > 1 ? 2 - ((u + 0.01) % 2) : ((u + 0.01) % 2)));
        var ex = 450 - Math.cos(a) * 340, ey = 175 - Math.sin(a) * 125;
        var ex2 = 450 - Math.cos(a2) * 340, ey2 = 175 - Math.sin(a2) * 125;
        var into = ord === 3 ? S.smoothstep(0, 0.5, u) : 1;
        bx = S.lerp(HOVER.x, ex, into); by = S.lerp(HOVER.y, ey, into);
        ang = Math.atan2(ey2 - ey, ex2 - ex) * 57.3 * 0.7;
        if (!red && s.t - s.wingTick > 0.35) { s.wingTick = s.t; ctx.audio.wing(); }
        if (!red) {
          s.trail.push([bx, by]);
          if (s.trail.length > 26) s.trail.shift();
          var dpath = 'M' + s.trail.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L');
          s.trailPath.setAttribute('d', dpath);
          s.trailPath.setAttribute('opacity', (0.75 * inv).toFixed(3));
        }
        if (ord === 3 && !s.resolved && s.phaseT > 2.2 * k) {
          s.resolved = true; ctx.audio.chord(); ctx.audio.bird_call();
        }
      }
      s.bird.setPose(bx, by, ang, wing, ord === 0 ? 0.8 + 0.5 * flightK : 1.2);

      // ---- cord + tassel
      var cordFade = ord >= 3 ? 1 - S.smoothstep(0.2, 1, inv) : 1;
      var free = { x: S.lerp(BIRD_START.x, CORD_X, lowerK), y: S.lerp(BIRD_START.y, TASSEL_Y + s.pull, lowerK) };
      var swayX = red ? 0 : Math.sin(s.t * 1.3) * 7 * lowerK;
      if (ord === 3) { free.x = S.lerp(free.x, bx, 1 - cordFade); free.y = S.lerp(free.y, by, 1 - cordFade); }
      if (!s.dragging && ord === 2) s.pull *= Math.max(0, 1 - dt * 9);
      var fx = free.x + swayX, fy = free.y;
      var mx = (bx + fx) / 2 + (red ? 0 : Math.sin(s.t * 1.6) * 8), my = (by + fy) / 2 + 28 * lowerK + 12;
      var dc = 'M' + bx.toFixed(1) + ' ' + by.toFixed(1) + ' Q' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + fx.toFixed(1) + ' ' + fy.toFixed(1);
      s.cord.setAttribute('d', dc); s.cordGlow.setAttribute('d', dc);
      s.cord.setAttribute('opacity', (0.95 * cordFade).toFixed(3));
      s.cordGlow.setAttribute('opacity', (0.22 * cordFade).toFixed(3));
      setT(s.tassel, fx, fy, null);
      s.tassel.setAttribute('opacity', (S.smoothstep(0, 0.3, canopyK + (ord === 0 ? 0 : 0)) * cordFade).toFixed(3));
      s.tSway.setAttribute('transform', 'rotate(' + (red ? 0 : (Math.sin(s.t * 1.3 + 0.4) * 6 + Math.max(0, swayX) * 0.0)).toFixed(2) + ')');
      var pulse = ph === 'wait' ? 0.5 + 0.5 * Math.sin((s.chime / CHIME_SEC) * 6.283 - 1.2) : 0.3;
      s.tHalo.setAttribute('opacity', (0.3 + 0.5 * pulse + (s.dragging ? 0.2 : 0)).toFixed(3));

      // ---- wait: chime, idle auto-flip
      if (ph === 'wait') {
        s.chime += dt;
        if (s.chime >= CHIME_SEC) { s.chime -= CHIME_SEC; ctx.audio.chime(); }
        if (s.phaseT >= IDLE_SEC) pull(ctx);
      } else if (ph === 'flip' && s.phaseT >= FLIP * (red ? 0.4 : 1)) {
        s.phase = 'credits'; s.phaseT = 0;
        s.credits = S.createCreditsRunner(s.creditsLayer, { style: 'stars', x: 450, y: 165, cardSec: 3.4, reducedMotion: red });
        s.credits.start();
        ctx.setStatus('Behind the painting: credits.');
      } else if (ph === 'credits' && s.credits) {
        s.credits.update(dt);
        if (s.credits.done && !s.choice) {
          s.choice = true; s.phase = 'choice';
          S.showChoice(ctx.uiHost, { onReplay: ctx.onReplay, onClose: ctx.onClose });
        }
      }
    },
    stop: function (ctx) {
      var s = st; st = null;
      if (!s) return;
      s.cleanup.forEach(function (f) { try { f(); } catch (e) {} });
      if (s.credits) s.credits.stop();
      if (s.bird) s.bird.remove();
      if (s.uiBar && s.uiBar.parentNode) s.uiBar.parentNode.removeChild(s.uiBar);
    }
  };

  D.register(plugin);
})();
