(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', layer = null, timer = 0;
  var css = '#btp-wow{pointer-events:none}#btp-wow *{pointer-events:none}' +
    '@keyframes wowRise{0%{opacity:0;transform:translateY(40px)}20%{opacity:1}100%{opacity:0;transform:translateY(-320px)}}' +
    '@keyframes wowShim{0%,100%{opacity:0}30%,70%{opacity:.85}50%{opacity:.6}}' +
    '@keyframes wowBloom{0%{opacity:0;transform:scale(.1)}40%{opacity:.9}100%{opacity:0;transform:scale(1.6)}}' +
    '@keyframes wowGlide{0%{opacity:0;transform:translate(0,40px) scale(.4)}25%{opacity:.9}100%{opacity:0;transform:translate(260px,-260px) scale(1)}}' +
    '@keyframes wowFlash{0%,100%{opacity:0}30%,60%{opacity:.55}}' +
    '#btp-wow .w{transform-box:fill-box;transform-origin:center;opacity:0;animation-fill-mode:both;animation-timing-function:ease-in-out}';
  function el(n, a, p) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); (p || layer).appendChild(e); return e; }
  function anim(e, name, dur, delay) { e.setAttribute('class', 'w'); e.style.animationName = name; e.style.animationDuration = dur + 's'; e.style.animationDelay = delay + 's'; }
  var beats = [
    function () { for (var i = 0; i < 9; i++) { var g = el('g', {}); el('circle', { cx: 80 + i * 90, cy: 520, r: 16, fill: '#7fbf4a', stroke: '#3d7a22', 'stroke-width': 2 }, g); el('path', { d: 'M' + (80 + i * 90) + ' 504q6-10 12-12', stroke: '#4a2f1a', 'stroke-width': 2, fill: 'none' }, g); anim(g, 'wowRise', 3.6, i * 0.15); } },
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
