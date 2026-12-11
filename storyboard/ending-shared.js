/* Shared helpers for the Magritte endings. Classic script: no modules, runs under file://. */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var ENDING_IDS = ['pipe', 'window', 'golconda', 'assembly', 'inversion'];
  var ENDING_META = {
    pipe: { title: 'The Treachery of Breath', subtitle: 'Ceci n\u2019est pas une pipe.', reference: 'La Trahison des images (1929)' },
    window: { title: 'The Open Window', subtitle: 'The picture steps out of its frame.', reference: 'La Condition humaine (1933)' },
    golconda: { title: 'Golconda', subtitle: 'A gentle rain of bowler hats.', reference: 'Golconde (1953)' },
    assembly: { title: 'The Assembly', subtitle: 'Every object takes its place.', reference: 'Le Chant de l\u2019orage / Les Valeurs personnelles (1930s)' },
    inversion: { title: 'The Inversion', subtitle: 'Sky below, earth above.', reference: 'L\u2019Empire des lumi\u00e8res (1954)' }
  };
  var CREDITS = {
    title: 'Behind the Painting',
    subtitle: 'Ceci n\u2019est pas une Lens.',
    people: [
      { name: 'Ari Bornstein', handle: '@aribornstein' },
      { name: 'Vincent', handle: '@vincvloo' },
      { name: 'IceFrosst', handle: '@IceFrosst' },
      { name: 'Joy', handle: '' },
      { name: 'Ren\u00e9 Magritte', handle: '(1898\u20131967)' }
    ]
  };
  var PALETTE = {
    gesso: '#F3EDE1', bowler: '#1F2A33', sky: '#9CC4E6', gilt: '#D9B27A', vermilion: '#C8452F',
    night: '#1B2550', apple: '#73B848', ember: '#F28A38', smoke: '#E8F0F8', briar: '#6E3D22',
    briarDark: '#3D2216', cloud: '#F5F8FC'
  };
  var SERIF = '"Baskerville", "Palatino Linotype", Palatino, Georgia, serif';
  var SANS = 'system-ui, sans-serif';

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) { var t = clamp01((x - a) / (b - a || 1)); return t * t * (3 - 2 * t); }
  function cubicBezier2D(p0, p1, p2, p3, t) {
    var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
  }
  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }
  function svgEl(tag, attrs, parent) {
    var el = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] != null) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }

  /* ---------- Bird ---------- */
  var birdCount = 0;
  function createBird(parent) {
    var id = 'btp-bird-' + (++birdCount);
    var root = svgEl('g', { 'pointer-events': 'none' }, parent);
    var defs = svgEl('defs', null, root);
    var bodyD = 'M34 -1 C27 -8 14 -12 0 -11 C-14 -10 -26 -5 -40 1 C-26 5 -14 9 -2 10 C12 11 26 6 34 -1 Z';
    var clip = svgEl('clipPath', { id: id + '-clip' }, defs);
    svgEl('path', { d: bodyD }, clip);
    var grad = svgEl('linearGradient', { id: id + '-g', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    svgEl('stop', { offset: 0, 'stop-color': '#b9d8ef' }, grad);
    svgEl('stop', { offset: 1, 'stop-color': PALETTE.sky }, grad);
    var wingGrad = svgEl('linearGradient', { id: id + '-w', x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
    svgEl('stop', { offset: 0, 'stop-color': '#8bb7dc' }, wingGrad);
    svgEl('stop', { offset: 1, 'stop-color': '#bcdaf0' }, wingGrad);

    var scaleG = svgEl('g', null, root);
    var flip = svgEl('g', null, scaleG);

    var tail = svgEl('g', { transform: 'translate(-36 1)' }, flip);
    [-16, -8, 0, 8, 16].forEach(function (a) {
      svgEl('path', { d: 'M4 0 C-8 -3 -22 -2 -30 0 C-22 3 -8 3 4 0 Z', transform: 'rotate(' + a + ')', fill: '#86b2d8', stroke: '#5f8fbb', 'stroke-width': 0.6, 'stroke-linejoin': 'round' }, tail);
    });

    // far wing sits behind the body
    var farShoulder = svgEl('g', { transform: 'translate(2 -3)', opacity: 0.8 }, flip);
    var farUpper = svgEl('g', null, farShoulder);
    svgEl('path', { d: 'M0 0 C-4 -16 -10 -28 -22 -36 C-14 -22 -6 -10 8 0 Z', fill: '#7fabd2' }, farUpper);
    var farLower = svgEl('g', { transform: 'translate(-20 -34)' }, farUpper);
    svgEl('path', { d: 'M2 2 C-6 -8 -12 -14 -22 -20 C-16 -8 -8 2 2 2 Z', fill: '#6f9ccb' }, farLower);

    svgEl('path', { d: bodyD, fill: 'url(#' + id + '-g)', stroke: '#5f8fbb', 'stroke-width': 0.9, 'stroke-linejoin': 'round' }, flip);
    var inner = svgEl('g', { 'clip-path': 'url(#' + id + '-clip)' }, flip);
    [[-14, -3, 12, 5], [2, 1, 10, 4], [-26, 3, 8, 3.2], [14, -4, 7, 3]].forEach(function (c) {
      svgEl('ellipse', { cx: c[0], cy: c[1], rx: c[2], ry: c[3], fill: PALETTE.cloud, opacity: 0.85 }, inner);
      svgEl('ellipse', { cx: c[0] + 2, cy: c[1] - 2, rx: c[2] * 0.6, ry: c[3] * 0.6, fill: '#fff', opacity: 0.7 }, inner);
    });
    svgEl('path', { d: 'M-38 3 C-20 8 6 10 30 3 C12 13 -20 12 -38 3 Z', fill: '#4f80ad', opacity: 0.35 }, inner);

    // head: eye + beak
    svgEl('path', { d: 'M33 -3 L46 0 L33 3 Z', fill: PALETTE.gilt, stroke: '#a77f45', 'stroke-width': 0.6, 'stroke-linejoin': 'round' }, flip);
    svgEl('path', { d: 'M33 0 L45 0', stroke: '#a77f45', 'stroke-width': 0.5 }, flip);
    svgEl('circle', { cx: 25, cy: -3, r: 2.4, fill: PALETTE.bowler }, flip);
    svgEl('circle', { cx: 25.7, cy: -3.8, r: 0.8, fill: '#fff', opacity: 0.9 }, flip);

    // near wing, articulated
    var shoulder = svgEl('g', { transform: 'translate(4 -5)' }, flip);
    var upper = svgEl('g', null, shoulder);
    svgEl('path', { d: 'M8 0 C-2 -18 -10 -32 -26 -42 C-22 -24 -14 -10 -10 2 Z', fill: 'url(#' + id + '-w)', stroke: '#5f8fbb', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, upper);
    var lower = svgEl('g', { transform: 'translate(-24 -40)' }, upper);
    svgEl('path', { d: 'M3 3 C-6 -8 -14 -16 -28 -24 C-22 -10 -12 2 -2 6 Z', fill: 'url(#' + id + '-w)', stroke: '#5f8fbb', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, lower);
    svgEl('path', { d: 'M-4 -6 C-12 -14 -18 -20 -24 -26 M-8 -2 C-16 -8 -22 -14 -30 -18', fill: 'none', stroke: '#e4f1fb', 'stroke-width': 0.7, opacity: 0.8, 'stroke-linecap': 'round' }, lower);

    var api = {
      group: root,
      setPose: function (x, y, angleDeg, wingPhase, scale) {
        var a = angleDeg || 0, sx = 1;
        a = ((a + 180) % 360 + 360) % 360 - 180;
        if (a > 90 || a < -90) { sx = -1; a = a > 0 ? a - 180 : a + 180; }
        var s = scale == null ? 1 : scale, p = wingPhase || 0;
        root.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + (sx < 0 ? -a : a).toFixed(2) + ') scale(' + (sx * s).toFixed(3) + ' ' + s.toFixed(3) + ')');
        var flap = Math.sin(p), lag = Math.sin(p - 0.9);
        upper.setAttribute('transform', 'rotate(' + (flap * 38 - 8).toFixed(2) + ')');
        lower.setAttribute('transform', 'translate(-24 -40) rotate(' + (lag * 26).toFixed(2) + ')');
        farUpper.setAttribute('transform', 'rotate(' + (flap * 34 - 4).toFixed(2) + ')');
        farLower.setAttribute('transform', 'translate(-20 -34) rotate(' + (lag * 22).toFixed(2) + ')');
        tail.setAttribute('transform', 'translate(-36 1) rotate(' + (Math.sin(p * 0.5) * 4).toFixed(2) + ')');
      },
      flyArc: function (t01, p0, p1, p2, p3, wingPhase, scale) {
        var t = clamp01(t01), pt = cubicBezier2D(p0, p1, p2, p3, t);
        var t2 = Math.min(1, t + 0.012), t1 = t2 === 1 ? t - 0.012 : t;
        var a = cubicBezier2D(p0, p1, p2, p3, t1), b = cubicBezier2D(p0, p1, p2, p3, t2);
        var ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
        api.setPose(pt.x, pt.y, ang * 0.7, wingPhase, scale);
        return pt;
      },
      remove: function () { if (root.parentNode) root.parentNode.removeChild(root); }
    };
    api.setPose(0, 0, 0, 0, 1);
    return api;
  }

  /* ---------- Audio ---------- */
  function createAudio() {
    var ctx = null, noiseBuf = null, master = null;
    function soundOn() {
      try {
        // #sound is the Mute toggle: aria-pressed="true" means muted (game.js), so sound is on
        // unless it is pressed.
        var b = document.getElementById('sound');
        return !b || b.getAttribute('aria-pressed') !== 'true';
      } catch (e) { return false; }
    }
    function get() {
      try {
        if (!soundOn()) return null;
        if (!ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
        return ctx.state === 'closed' ? null : ctx;
      } catch (e) { return null; }
    }
    function noise(c) {
      if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      var s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s;
    }
    function tone(c, freq, start, dur, vol, type, endFreq) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, start);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(master); o.start(start); o.stop(start + dur + 0.05);
    }
    function bell(c, f, start, dur, vol) { tone(c, f, start, dur, vol, 'sine'); tone(c, f * 2, start, dur * 0.7, vol * 0.3, 'sine'); }
    function air(c, start, dur, vol, f0, f1, q) {
      var s = noise(c), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.Q.value = q || 0.8;
      f.frequency.setValueAtTime(f0, start); f.frequency.exponentialRampToValueAtTime(f1, start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol, start + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      s.connect(f); f.connect(g); g.connect(master); s.start(start); s.stop(start + dur + 0.05);
    }
    var N = { D3: 146.83, F3: 174.61, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, A4: 440, C5: 523.25, E5: 659.25, G4: 392, B4: 493.88 };
    var sfx = {
      wing: function (c, t) { air(c, t, 0.22, 0.05, 900, 2400, 1.2); air(c, t + 0.1, 0.2, 0.035, 700, 1800, 1.2); },
      blow: function (c, t) { air(c, t, 0.7, 0.08, 500, 1600, 0.6); },
      chime: function (c, t) { bell(c, 880, t, 1.4, 0.07); bell(c, 1318.5, t + 0.08, 1.1, 0.04); },
      chord: function (c, t) {
        [N.D3, N.F3, N.A3, N.C4, N.E4].forEach(function (f, i) { bell(c, f, t + i * 0.13, 2.2, 0.06); });
        [N.F3, N.A3, N.C4, N.E4, N.A4].forEach(function (f, i) { bell(c, f, t + 0.95 + i * 0.13, 3, 0.06); });
      },
      latch: function (c, t) { tone(c, 180, t, 0.08, 0.08, 'square', 90); tone(c, 420, t + 0.07, 0.06, 0.05, 'triangle'); },
      whoosh: function (c, t) { air(c, t, 0.9, 0.1, 300, 2600, 0.5); },
      hat_tap: function (c, t) { tone(c, 160, t, 0.12, 0.12, 'sine', 70); air(c, t, 0.05, 0.04, 1200, 2000, 1); },
      apple_chime: function (c, t) { bell(c, N.G4 * 2, t, 0.9, 0.06); bell(c, N.B4 * 2, t + 0.09, 1.1, 0.05); },
      click: function (c, t) { tone(c, 640, t, 0.04, 0.05, 'triangle'); },
      bird_call: function (c, t) { tone(c, 1900, t, 0.12, 0.04, 'sine', 2800); tone(c, 2500, t + 0.15, 0.14, 0.04, 'sine', 1800); tone(c, 2200, t + 0.34, 0.1, 0.03, 'sine', 3000); },
      complete: function (c, t) { [N.D4, N.F4, N.A4, N.C5, N.E5].forEach(function (f, i) { bell(c, f, t + i * 0.12, 2.4, 0.055); }); }
    };
    var api = { enabled: soundOn };
    Object.keys(sfx).forEach(function (name) {
      api[name] = function () {
        try { var c = get(); if (c) sfx[name](c, c.currentTime + 0.01); } catch (e) { /* silent */ }
      };
    });
    api.close = function () { try { if (ctx && ctx.close) ctx.close(); } catch (e) {} ctx = null; };
    return api;
  }

  /* ---------- UI styles ---------- */
  var stylesDone = false;
  function ensureStyles() {
    if (stylesDone || typeof document === 'undefined') return;
    stylesDone = true;
    var st = document.createElement('style');
    st.textContent = [
      '.btp-end-ui{position:absolute;left:0;right:0;bottom:10px;display:flex;justify-content:center;gap:12px;align-items:center;pointer-events:none;z-index:5;font-family:' + SERIF + ';flex-wrap:wrap}',
      '.btp-end-ui>*{pointer-events:auto}',
      '.btp-blow{position:relative;overflow:hidden;min-height:48px;padding:0 26px;border:1px solid #81736080;border-radius:999px;background:' + PALETTE.gesso + 'f2;color:' + PALETTE.bowler + ';font:600 15px ' + SERIF + ';letter-spacing:.02em;box-shadow:0 4px 14px #2b211733;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer}',
      '.btp-blow .fill{position:absolute;left:0;top:0;bottom:0;width:0;background:linear-gradient(90deg,#f0d9a8,' + PALETTE.gilt + ');opacity:.85;transition:width .08s linear}',
      '.btp-blow span{position:relative}',
      '.btp-blow:focus-visible,.btp-mic:focus-visible,.btp-choice:focus-visible{outline:2px solid #79502f;outline-offset:3px}',
      '.btp-mic{min-height:44px;padding:0 14px;border:1px solid #81736055;border-radius:999px;background:#f3ede1cc;color:#595952;font:550 12px ' + SANS + '}',
      '.btp-mic[aria-pressed=true]{background:' + PALETTE.bowler + ';color:#fff9eb}',
      '.btp-mic-note{font:12px ' + SANS + ';color:#595952;background:#f3ede1cc;padding:4px 10px;border-radius:999px}',
      '.btp-choice{min-height:48px;padding:0 28px;border-radius:2px;border:1px solid ' + PALETTE.bowler + ';background:' + PALETTE.gesso + ';color:' + PALETTE.bowler + ';font:italic 18px ' + SERIF + ';box-shadow:0 4px 14px #2b211733;transition:background .2s,color .2s}',
      '.btp-choice:hover{background:' + PALETTE.bowler + ';color:' + PALETTE.gesso + '}',
      '.btp-choice.primary{background:' + PALETTE.bowler + ';color:' + PALETTE.gesso + '}',
      '.btp-choice.primary:hover{background:' + PALETTE.vermilion + '}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function h(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------- Breath DSP ---------- */
  var fftCache = {};
  function fftTables(N) {
    if (fftCache[N]) return fftCache[N];
    var win = new Float32Array(N), cos = new Float32Array(N / 2), sin = new Float32Array(N / 2), rev = new Uint16Array(N), bits = Math.round(Math.log(N) / Math.LN2);
    for (var i = 0; i < N; i++) {
      win[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (N - 1)));
      var r = 0; for (var b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      rev[i] = r;
    }
    for (var k = 0; k < N / 2; k++) { cos[k] = Math.cos(2 * Math.PI * k / N); sin[k] = -Math.sin(2 * Math.PI * k / N); }
    return (fftCache[N] = { win: win, cos: cos, sin: sin, rev: rev, re: new Float64Array(N), im: new Float64Array(N) });
  }
  function fftInPlace(T, N) {
    var re = T.re, im = T.im;
    for (var size = 2; size <= N; size <<= 1) {
      var half = size >> 1, step = N / size;
      for (var s = 0; s < N; s += size) {
        for (var j = 0, ti = 0; j < half; j++, ti += step) {
          var a = s + j, c = a + half;
          var tr = re[c] * T.cos[ti] - im[c] * T.sin[ti], tm = re[c] * T.sin[ti] + im[c] * T.cos[ti];
          re[c] = re[a] - tr; im[c] = im[a] - tm; re[a] += tr; im[a] += tm;
        }
      }
    }
  }
  /** Pure breath classifier for one audio frame (uses the newest 256/128/64 samples). */
  function analyzeBreathFrame(samples, count, sampleRate) {
    var out = { rms: 0, spectralFlatness: 0, lowMidRatio: 0, highRatio: 0, peakConcentration: 1, breathScore: 0, isBreathLike: false };
    count = Math.min(count | 0, samples ? samples.length : 0);
    var N = count >= 256 ? 256 : count >= 128 ? 128 : count >= 64 ? 64 : 0;
    sampleRate = sampleRate > 0 ? sampleRate : 44100;
    if (!N) return out;
    var T = fftTables(N), off = count - N, i, mean = 0, sq = 0;
    for (i = 0; i < N; i++) mean += samples[off + i];
    mean /= N;
    for (i = 0; i < N; i++) { var v = samples[off + i] - mean; sq += v * v; }
    // DC removed + Hann window, stored in bit-reversed order for the in-place FFT
    for (i = 0; i < N; i++) { var ri = T.rev[i]; T.re[i] = (samples[off + ri] - mean) * T.win[ri]; T.im[i] = 0; }
    out.rms = Math.sqrt(sq / N);
    fftInPlace(T, N);
    var binHz = sampleRate / N, nyq = sampleRate / 2, half = N / 2;
    var hiTop = Math.min(7500, nyq * 0.95), p = new Float64Array(half + 1);
    var lowMid = 0, sib = 0, k, f;
    for (k = 1; k <= half; k++) {
      p[k] = T.re[k] * T.re[k] + T.im[k] * T.im[k];
      f = k * binHz;
      if (f >= 120 && f <= 1800) lowMid += p[k];
      else if (f >= 3000 && f <= hiTop) sib += p[k];
    }
    var tot = lowMid + sib + 1e-12;
    out.lowMidRatio = lowMid / tot; out.highRatio = sib / tot;
    // spectral flatness 150-3000 Hz
    var logSum = 0, sum = 0, n = 0;
    for (k = 1; k <= half; k++) {
      f = k * binHz;
      if (f < 150 || f > 3000) continue;
      logSum += Math.log(p[k] + 1e-14); sum += p[k]; n++;
    }
    out.spectralFlatness = n > 1 && sum > 1e-12 ? Math.exp(logSum / n) / (sum / n) : 0;
    // top-3 peak concentration 150-2600 Hz
    var t1 = 0, t2 = 0, t3 = 0, bsum = 0;
    for (k = 1; k <= half; k++) {
      f = k * binHz;
      if (f < 150 || f > 2600) continue;
      var q = p[k]; bsum += q;
      if (q > t1) { t3 = t2; t2 = t1; t1 = q; } else if (q > t2) { t3 = t2; t2 = q; } else if (q > t3) t3 = q;
    }
    out.peakConcentration = bsum > 1e-12 ? (t1 + t2 + t3) / bsum : 1;
    var sLow = smoothstep(0.45, 0.8, out.lowMidRatio), sFlat = smoothstep(0.08, 0.35, out.spectralFlatness), sPeak = 1 - smoothstep(0.5, 0.9, out.peakConcentration);
    out.breathScore = clamp01(sLow * 0.4 + sFlat * 0.3 + sPeak * 0.3) * (sLow > 0 && sFlat > 0 && sPeak > 0 ? 1 : 0.5);
    out.isBreathLike = out.rms > 0.003 && out.lowMidRatio > 0.55 && out.spectralFlatness > 0.12 && out.peakConcentration < 0.75 && out.breathScore > 0.5;
    return out;
  }

  /* ---------- Breath controller ---------- */
  function createBreathController(opts) {
    opts = opts || {};
    ensureStyles();
    var host = opts.uiHost, held = false, spaceHeld = false, mic = null, micLevel = 0, micPending = false;
    var strength = 0, sustained = 0, done = false, destroyed = false, listening = true;
    var micState = 'off', micError = '', noiseFloor = 0.01, liveLevel = 0, breathScore = 0;
    var calibT = 0, calibSum = 0, calibN = 0, active = false, onsetT = 0, offT = 0;
    var bar = h('div', 'btp-end-ui', null, host);
    var btn = h('button', 'btp-blow', null, bar);
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Hold to blow, or hold the Space bar');
    var fill = h('i', 'fill', null, btn);
    h('span', null, 'Hold to Blow (or Space)', btn);
    var micBtn = h('button', 'btp-mic', 'Use Mic', bar);
    micBtn.type = 'button'; micBtn.setAttribute('aria-pressed', 'false');
    var note = null;

    function setNote(t) {
      if (!t) { if (note) { note.remove(); note = null; } return; }
      if (!note) note = h('span', 'btp-mic-note', null, bar);
      note.textContent = t;
    }
    function down(e) { if (e.cancelable) e.preventDefault(); held = true; try { btn.setPointerCapture(e.pointerId); } catch (x) {} }
    function up() { held = false; }
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    // Space blows unless another control (Mute, Read again...) has focus and wants the key.
    function kd(e) {
      if (!(e.code === 'Space' || e.key === ' ') || destroyed || !listening) return;
      if (isOtherControl(e.target, btn)) return;
      e.preventDefault(); spaceHeld = true;
    }
    function ku(e) { if (e.code === 'Space' || e.key === ' ') spaceHeld = false; }
    function onBlur() { held = spaceHeld = false; }
    function unlisten() {
      if (!listening) return;
      listening = false; held = spaceHeld = false;
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', onBlur);
    }
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', onBlur);

    function stopMic() {
      if (!mic) return;
      try { mic.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      try { mic.ctx.close(); } catch (e) {}
      mic = null; micLevel = 0; active = false; onsetT = offT = 0; breathScore = 0;
      if (micState !== 'error') micState = 'off';
      micBtn.setAttribute('aria-pressed', 'false');
    }
    function micFail(err) {
      micPending = false;
      try { console.warn('[BTP Ending] Mic failed:', err); } catch (x) {}
      var reason = (err && (err.name || err.message)) || String(err || 'unknown');
      micState = 'error'; micError = reason;
      var msg = 'Mic unavailable (' + reason + ') \u2014 hold Space or button';
      setNote(msg);
      if (opts.onMicStatus) { try { opts.onMicStatus({ state: 'error', error: reason, message: msg }); } catch (x) {} }
    }
    function micStatus(state, msg) {
      micState = state; micError = '';
      setNote(msg);
      if (opts.onMicStatus) { try { opts.onMicStatus({ state: state, error: '', message: msg }); } catch (x) {} }
    }
    micBtn.addEventListener('click', function () {
      if (mic) { stopMic(); micState = 'off'; micError = ''; setNote(''); return; }
      if (micPending) return; // a second quick click must not open a second stream
      micPending = true;
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('getUserMedia missing');
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error('no AudioContext');
        navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          micPending = false;
          if (destroyed || !listening || mic) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
          try {
            var c = new AC(), src = c.createMediaStreamSource(stream), an = c.createAnalyser();
            if (c.state === 'suspended' && c.resume) c.resume().catch(function () {});
            an.fftSize = 512; an.smoothingTimeConstant = 0; src.connect(an);
            var hasFloat = typeof an.getFloatTimeDomainData === 'function';
            mic = { stream: stream, ctx: c, an: an, rate: c.sampleRate || 44100, buf: new Float32Array(an.fftSize),
              bytes: hasFloat ? null : new Uint8Array(an.fftSize), hasFloat: hasFloat };
            calibT = calibSum = calibN = 0; active = false; onsetT = offT = 0;
            micBtn.setAttribute('aria-pressed', 'true');
            micStatus('calibrating', 'Calibrating mic...');
          } catch (e2) {
            try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (x) {}
            micFail(e2);
          }
        }, micFail);
      } catch (e) { micFail(e); }
    });

    var api = {
      get strength() { return strength; },
      get sustainedSec() { return sustained; },
      get complete() { return done; },
      update: function (dt) {
        if (destroyed) return;
        var target = (held || spaceHeld) ? 0.9 : 0;
        var holdTarget = target, micTarget = 0;
        if (mic) {
          var frame = null;
          try {
            if (mic.hasFloat) mic.an.getFloatTimeDomainData(mic.buf);
            else {
              mic.an.getByteTimeDomainData(mic.bytes);
              for (var bi = 0; bi < mic.bytes.length; bi++) mic.buf[bi] = (mic.bytes[bi] - 128) / 128;
            }
            frame = analyzeBreathFrame(mic.buf, mic.buf.length, mic.rate);
          } catch (e) { frame = null; }
          if (frame) {
            var rms = frame.rms;
            breathScore = frame.breathScore;
            if (micState === 'calibrating') {
              calibT += dt; calibSum += rms; calibN++;
              if (calibT >= 1.0) {
                noiseFloor = calibN ? calibSum / calibN : 0.01;
                micStatus('ready', 'Mic ready \u2014 blow gently');
              }
            } else {
              var onsetThresh = Math.max(0.018, noiseFloor * 2.6 + 0.008), releaseThresh = onsetThresh * 0.62;
              if (!active) {
                // adapt the floor slowly while quiet so room hum changes don't trigger
                if (rms < onsetThresh) noiseFloor += (rms - noiseFloor) * Math.min(1, dt * 0.5);
                if (rms > onsetThresh && frame.isBreathLike) {
                  onsetT += dt;
                  if (onsetT >= 0.06) { active = true; offT = 0; }
                } else onsetT = Math.max(0, onsetT - dt * 2);
                micLevel += (clamp01(frame.isBreathLike ? (rms - noiseFloor) / 0.1 * 0.25 : 0) - micLevel) * Math.min(1, dt * 12);
              } else {
                if (rms < releaseThresh || !frame.isBreathLike) offT += dt; else offT = 0;
                if (offT > 0.12) { active = false; onsetT = 0; offT = 0; }
                var lvl = clamp01((rms - releaseThresh) / 0.12 + 0.3);
                micLevel += (lvl - micLevel) * Math.min(1, dt * 10);
              }
              if (!active && micLevel < 0.01) micLevel = 0;
              micTarget = active ? micLevel : 0;
              target = Math.max(target, micTarget);
            }
          }
        }
        var liveTarget = Math.max(holdTarget, mic && micState !== 'calibrating' ? micLevel : 0);
        liveLevel += (liveTarget - liveLevel) * (1 - Math.exp(-dt * (liveTarget > liveLevel ? 14 : 6)));
        if (liveLevel < 0.005) liveLevel = 0;
        var k = 1 - Math.exp(-dt * (target > strength ? 9 : 5));
        strength += (target - strength) * k;
        if (strength < 0.01) strength = 0;
        if (!done) {
          if (strength > 0.3) sustained += dt; else sustained = Math.max(0, sustained - dt * 0.6);
        }
        fill.style.width = (clamp01(done ? 1 : sustained / 1.15) * 100).toFixed(1) + '%';
        if (opts.onStrength) opts.onStrength(strength, { liveLevel: liveLevel, micState: micState, micError: micError, noiseFloor: noiseFloor, breathScore: breathScore, sustainedSec: sustained });
        if (!done && sustained >= 1.15) { done = true; if (opts.onComplete) opts.onComplete(); }
      },
      destroy: function () {
        destroyed = true; stopMic(); unlisten();
        if (bar.parentNode) bar.parentNode.removeChild(bar);
      },
      // Hidden = done listening: the global Space handler and the mic go too, so Space can
      // activate Read again / Close afterwards.
      hide: function () { bar.style.display = 'none'; stopMic(); unlisten(); }
    };
    return api;
  }

  /** True when the key event's target is an interactive control other than `own`. */
  function isOtherControl(target, own) {
    try {
      if (!target || target === own || target === window || target === document || target === document.body) return false;
      var tag = (target.tagName || '').toLowerCase();
      if (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'a') return true;
      var role = target.getAttribute && target.getAttribute('role');
      return role === 'button' || role === 'link' || role === 'checkbox' || role === 'switch' || !!target.isContentEditable;
    } catch (e) { return false; }
  }

  /* ---------- Choice ---------- */
  function clearChoice(uiHost) {
    if (!uiHost) return;
    var old = uiHost.querySelectorAll('.btp-choice-bar');
    for (var i = 0; i < old.length; i++) old[i].remove();
  }
  function showChoice(uiHost, o) {
    ensureStyles(); clearChoice(uiHost);
    o = o || {};
    var bar = h('div', 'btp-end-ui btp-choice-bar', null, uiHost);
    var a = h('button', 'btp-choice primary', 'Read again', bar); a.type = 'button';
    var b = h('button', 'btp-choice', 'Close the book', bar); b.type = 'button';
    a.addEventListener('click', function () { if (o.onReplay) o.onReplay(); });
    b.addEventListener('click', function () { if (o.onClose) o.onClose(); });
    try { a.focus({ preventScroll: true }); } catch (e) {}
    return bar;
  }

  /* ---------- Credits ---------- */
  function createCreditsRunner(layer, opts) {
    opts = opts || {};
    var style = opts.style || 'smoke', cardSec = opts.cardSec || 3.4;
    var cx = opts.x == null ? 450 : opts.x, cy = opts.y == null ? 300 : opts.y;
    var reduced = opts.reducedMotion != null ? opts.reducedMotion : prefersReducedMotion();
    var cards = [{ big: CREDITS.title, small: CREDITS.subtitle, gilt: true }];
    CREDITS.people.forEach(function (p) { cards.push({ big: p.name, small: p.handle }); });
    var root = svgEl('g', { 'pointer-events': 'none', opacity: 0 }, layer);
    var defs = svgEl('defs', null, root);
    var blur = svgEl('filter', { id: 'btp-credit-blur-' + style, x: '-30%', y: '-60%', width: '160%', height: '220%' }, defs);
    svgEl('feGaussianBlur', { stdDeviation: 9 }, blur);
    var deco = svgEl('g', null, root);
    var rx = 190, ry = 52;
    svgEl('ellipse', { cx: cx, cy: cy, rx: rx, ry: ry, fill: PALETTE.bowler, opacity: 0.55, filter: 'url(#btp-credit-blur-' + style + ')' }, deco);
    if (style === 'clouds' || style === 'smoke') {
      [[-120, 8, 40, 16], [-60, -20, 46, 18], [70, -14, 50, 18], [130, 12, 40, 15]].forEach(function (c) {
        svgEl('ellipse', { cx: cx + c[0], cy: cy + c[1], rx: c[2], ry: c[3], fill: style === 'smoke' ? PALETTE.smoke : PALETTE.cloud, opacity: 0.16, filter: 'url(#btp-credit-blur-' + style + ')' }, deco);
      });
    } else if (style === 'orbit') {
      svgEl('ellipse', { cx: cx, cy: cy, rx: rx + 14, ry: ry + 14, fill: 'none', stroke: PALETTE.gilt, 'stroke-width': 0.8, opacity: 0.6, 'stroke-dasharray': '2 6' }, deco);
    } else if (style === 'stars') {
      for (var i = 0; i < 14; i++) {
        var a = i * 2.4, r = 0.45 + (i % 5) * 0.11;
        svgEl('circle', { cx: cx + Math.cos(a) * rx * r * 1.1, cy: cy + Math.sin(a) * ry * r * 1.2, r: 1 + (i % 3) * 0.5, fill: PALETTE.gilt, opacity: 0.8 }, deco);
      }
    } else if (style === 'golconda') {
      for (var j = 0; j < 5; j++) {
        // little bowlers (crown, sky band and a brim) so they read as hats, not stray domes
        var hx = cx - 160 + j * 80, hy = cy - ry - 4 + (j % 2) * 5;
        svgEl('path', { d: 'M' + (hx - 9) + ' ' + hy + 'h18v-7a9 8 0 0 0 -18 0Z', fill: PALETTE.bowler, opacity: 0.85, stroke: PALETTE.gilt, 'stroke-width': 0.5 }, deco);
        svgEl('rect', { x: hx - 9, y: hy - 3, width: 18, height: 2, fill: PALETTE.sky, opacity: 0.85 }, deco);
        svgEl('ellipse', { cx: hx, cy: hy + 0.5, rx: 14, ry: 2.6, fill: PALETTE.bowler, opacity: 0.85, stroke: PALETTE.gilt, 'stroke-width': 0.5 }, deco);
      }
    }
    var text = svgEl('g', { 'text-anchor': 'middle' }, root);
    var big = svgEl('text', { x: cx, y: cy - 2, 'font-family': SERIF, 'font-size': 32, fill: PALETTE.gesso, stroke: PALETTE.bowler, 'stroke-width': 4, 'stroke-opacity': 0.45, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, text);
    var small = svgEl('text', { x: cx, y: cy + 28, 'font-family': SERIF, 'font-style': 'italic', 'font-size': 18, fill: PALETTE.gilt, stroke: PALETTE.bowler, 'stroke-width': 3.5, 'stroke-opacity': 0.45, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, text);
    var t = 0, idx = -1, finished = false, running = false;
    function show(i) {
      var c = cards[i];
      big.textContent = c.big; small.textContent = c.small || '';
      big.setAttribute('fill', c.gilt ? PALETTE.gilt : PALETTE.gesso);
      small.setAttribute('fill', c.gilt ? PALETTE.gesso : PALETTE.gilt);
    }
    var api = {
      group: root,
      get done() { return finished; },
      start: function () { running = true; finished = false; t = 0; idx = -1; },
      update: function (dt) {
        if (!running || finished) return;
        t += dt;
        var i = Math.floor(t / cardSec);
        if (i >= cards.length) { finished = true; root.setAttribute('opacity', 0); if (opts.onDone) opts.onDone(); return; }
        if (i !== idx) { idx = i; show(i); }
        var p = (t - i * cardSec) / cardSec;
        var op = Math.min(smoothstep(0, 0.18, p), 1 - smoothstep(0.82, 1, p));
        var drift = reduced ? 0 : (0.5 - p) * -26;
        root.setAttribute('opacity', op.toFixed(3));
        text.setAttribute('transform', 'translate(0 ' + drift.toFixed(2) + ')');
      },
      stop: function () { running = false; if (root.parentNode) root.parentNode.removeChild(root); }
    };
    return api;
  }

  var api = {
    ENDING_IDS: ENDING_IDS, ENDING_META: ENDING_META, CREDITS: CREDITS, PALETTE: PALETTE, SERIF: SERIF, SANS: SANS,
    svgEl: svgEl, cubicBezier2D: cubicBezier2D, clamp01: clamp01, smoothstep: smoothstep, lerp: lerp,
    prefersReducedMotion: prefersReducedMotion, createBird: createBird, createAudio: createAudio,
    analyzeBreathFrame: analyzeBreathFrame,
    createBreathController: createBreathController, createCreditsRunner: createCreditsRunner,
    showChoice: showChoice, clearChoice: clearChoice, ensureStyles: ensureStyles, isOtherControl: isOtherControl
  };
  if (typeof window !== 'undefined') window.BTPEndingShared = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
