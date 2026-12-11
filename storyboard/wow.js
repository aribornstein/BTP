(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', layer = null, timer = 0;
  var css = '#btp-wow{pointer-events:none}#btp-wow *{pointer-events:none}' +
    '@keyframes wowRise{0%{opacity:0;transform:translateY(40px)}20%{opacity:1}100%{opacity:0;transform:translateY(-320px)}}' +
    '@keyframes wowShim{0%,100%{opacity:0}30%,70%{opacity:.85}50%{opacity:.6}}' +
    '@keyframes wowBloom{0%{opacity:0;transform:scale(.1)}40%{opacity:.9}100%{opacity:0;transform:scale(1.6)}}' +
    '@keyframes wowGlide{0%{opacity:0;transform:translate(0,40px) scale(.4)}25%{opacity:.9}100%{opacity:0;transform:translate(260px,-260px) scale(1)}}' +
    '@keyframes wowCage{0%{opacity:0}12%,80%{opacity:.9}100%{opacity:0}}' +
    '@keyframes wowEgg{0%{opacity:0;transform:scale(.2)}30%{opacity:1;transform:scale(1)}85%{opacity:1}100%{opacity:0;transform:scale(1)}}' +
    '@keyframes wowSeam{0%,100%{opacity:0}30%,70%{opacity:1}}' +
    '@keyframes wowTop{0%{opacity:1;transform:translate(0,0)}100%{opacity:0;transform:translate(10px,-34px) scale(.3)}}' +
    '@keyframes wowBot{0%{opacity:1;transform:translate(0,0)}100%{opacity:0;transform:translate(-6px,18px) scale(.3)}}' +
    '@keyframes wowSky{0%{opacity:0;transform:scale(.15)}35%{opacity:.75;transform:scale(1)}100%{opacity:0;transform:scale(.4)}}' +
    '@keyframes wowBird{0%{opacity:0;transform:translate(0,0) scale(.5)}15%{opacity:1}60%{transform:translate(70px,-60px) rotate(10deg) scale(1)}100%{opacity:0;transform:translate(10px,-250px) rotate(-20deg) scale(.4)}}' +
    '@keyframes wowFlash{0%,100%{opacity:0}30%,60%{opacity:.55}}' +
    '#btp-wow .w{transform-box:fill-box;transform-origin:center;opacity:0;animation-fill-mode:both;animation-timing-function:ease-in-out}';
  function el(n, a, p) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); (p || layer).appendChild(e); return e; }
  function anim(e, name, dur, delay) { e.setAttribute('class', 'w'); e.style.animationName = name; e.style.animationDuration = dur + 's'; e.style.animationDelay = delay + 's'; }
  var beats = [
    function () {
      var g = el('g', {}), cx = 239, cy = 360, i;
      for (i = 0; i < 6; i++) { var bx = cx - 50 + i * 20; el('path', { d: 'M' + bx + ' ' + (cy + 60) + 'L' + bx + ' ' + (cy - 80), stroke: '#ffc766', 'stroke-width': 3, fill: 'none' }, g); }
      el('ellipse', { cx: cx, cy: cy - 80, rx: 54, ry: 10, fill: 'none', stroke: '#ffc766', 'stroke-width': 3 }, g);
      el('ellipse', { cx: cx, cy: cy + 60, rx: 54, ry: 10, fill: 'none', stroke: '#ffc766', 'stroke-width': 3 }, g);
      anim(g, 'wowCage', 3.6, 0);
      var egg = el('g', {}); el('ellipse', { cx: cx, cy: cy - 10, rx: 36, ry: 48, fill: '#ffe6ad' }, egg); el('ellipse', { cx: cx, cy: cy - 10, rx: 46, ry: 58, fill: '#ffb347', opacity: .35 }, egg); anim(egg, 'wowEgg', 1.1, 0);
      var seam = el('g', {}); el('path', { d: 'M' + (cx - 38) + ' ' + (cy - 10) + 'l14-8 12 10 12-12 12 10 14-6', stroke: '#fffbe0', 'stroke-width': 4, fill: 'none' }, seam); anim(seam, 'wowSeam', 1.4, 0.5);
      var top = el('g', {}); el('path', { d: 'M' + (cx - 36) + ' ' + (cy - 10) + 'q0-48 36-48t36 48z', fill: '#ffe6ad' }, top); anim(top, 'wowTop', 1.1, 1.0);
      var bot = el('g', {}); el('path', { d: 'M' + (cx - 36) + ' ' + (cy - 10) + 'q0 48 36 48t36-48z', fill: '#ffe6ad' }, bot); anim(bot, 'wowBot', 1.1, 1.0);
      var sky = el('g', {}); el('ellipse', { cx: cx, cy: cy - 40, rx: 90, ry: 56, fill: '#6aaeff' }, sky);
      el('ellipse', { cx: cx - 36, cy: cy - 50, rx: 24, ry: 9, fill: '#f4f8ff' }, sky); el('ellipse', { cx: cx + 30, cy: cy - 30, rx: 20, ry: 8, fill: '#f4f8ff' }, sky); el('ellipse', { cx: cx + 4, cy: cy - 66, rx: 16, ry: 7, fill: '#f4f8ff' }, sky);
      anim(sky, 'wowSky', 2.4, 1.1);
      var bird = el('g', {}); el('ellipse', { cx: cx, cy: cy - 10, rx: 12, ry: 7, fill: '#d2e6ff' }, bird); el('circle', { cx: cx + 11, cy: cy - 14, r: 5, fill: '#d2e6ff' }, bird); el('path', { d: 'M' + (cx - 14) + ' ' + (cy - 12) + 'q14-26 28 0q-14-8-28 0', fill: '#eaf3ff' }, bird);
      anim(bird, 'wowBird', 1.8, 1.8);
    },
    function () { var g = el('g', {}); el('ellipse', { cx: 450, cy: 330, rx: 70, ry: 90, fill: '#cfe8f0', opacity: .5 }, g); el('ellipse', { cx: 450, cy: 350, rx: 34, ry: 44, fill: '#1c1c24' }, g); el('ellipse', { cx: 450, cy: 300, rx: 46, ry: 7, fill: '#111' }, g); el('rect', { x: 424, y: 262, width: 52, height: 38, rx: 22, fill: '#111' }, g); anim(g, 'wowShim', 3.2, 0); },
    function () { for (var i = 0; i < 8; i++) { var g = el('g', {}), x = 120 + i * 95, y = 380 + (i % 3) * 40; el('path', { d: 'M' + x + ' ' + (y - 30) + 'L' + (x + 8) + ' ' + y + 'L' + x + ' ' + (y + 30) + 'L' + (x - 8) + ' ' + y + 'Z', fill: '#bfe9ff' }, g); for (var p = 0; p < 5; p++) el('ellipse', { cx: x, cy: y - 16, rx: 7, ry: 16, fill: '#ffd36b', transform: 'rotate(' + p * 72 + ' ' + x + ' ' + y + ')' }, g); anim(g, 'wowBloom', 3, i * 0.2); } },
    function () { for (var i = 0; i < 6; i++) { var g = el('g', {}), x = 150 + i * 120; el('path', { d: 'M' + x + ' 480q-20-40 0-80t0-80', stroke: '#ddd', 'stroke-width': 10, fill: 'none', opacity: .5 }, g); el('path', { d: 'M' + (x - 22) + ' 330q22-22 44 0q-22 6-44 0M' + x + ' 330l-14 -14M' + x + ' 330l14 -14', fill: '#fff', stroke: '#fff', 'stroke-width': 3 }, g); anim(g, 'wowGlide', 3.2, i * 0.18); } },
    function () { var g = el('g', {}); el('rect', { x: 0, y: 0, width: 900, height: 300, fill: '#0b1230' }, g); el('rect', { x: 0, y: 300, width: 900, height: 300, fill: '#8fc8ff' }, g); el('circle', { cx: 450, cy: 400, r: 60, fill: '#ffcf70', opacity: .6 }, g); anim(g, 'wowFlash', 3, 0); }
  ];
  function clear() { clearTimeout(timer); if (layer && layer.parentNode) layer.parentNode.removeChild(layer); layer = null; }
  function trigger(level) {
    clear();
    var book = document.getElementById('book'); if (!book || !beats[level]) return;
    if (!document.getElementById('btp-wow-style')) { var s = document.createElement('style'); s.id = 'btp-wow-style'; s.textContent = css; document.head.appendChild(s); }
    layer = document.createElementNS(NS, 'g'); layer.setAttribute('id', 'btp-wow'); layer.setAttribute('aria-hidden', 'true');
    book.appendChild(layer); beats[level](); timer = setTimeout(clear, 4200);
  }
  window.BtpWow = { trigger: trigger, clear: clear };
})();
