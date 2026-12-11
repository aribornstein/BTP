(function () {
  'use strict';
  var root = null, timer = 0, active = false, offs = [];
  var CSS = '.btp-open{position:fixed;pointer-events:none;z-index:50;overflow:hidden;perspective:1400px}' +
    '.btp-open *{pointer-events:none;box-sizing:border-box}' +
    '.btp-cover{position:absolute;inset:0 0 0 50%;transform-origin:left center;background:linear-gradient(90deg,#3b2a1e,#6b4a30);border:2px solid #c9a15a;animation:btpCover 2.3s ease-in-out forwards}' +
    '.btp-cur{position:absolute;top:0;bottom:0;width:50%;opacity:0;background:linear-gradient(#7fb0dc,#cfe3f2 60%,#a9c9e4);animation:btpCur 2.8s 1.6s ease-in forwards}' +
    '.btp-cur.l{left:0;--d:-100%}.btp-cur.r{right:0;--d:100%}' +
    '.btp-hat{position:absolute;left:50%;top:0;width:90px;height:60px;margin-left:-45px;opacity:0;background:#15181c;border-radius:45% 45% 6px 6px/70% 70% 6px 6px;box-shadow:0 18px 0 -6px #15181c;animation:btpHat 2.7s 4.3s cubic-bezier(.3,.7,.4,1) forwards}' +
    '.btp-arc{position:absolute;left:12%;top:20%;width:50%;height:40%;border-top:3px solid rgba(255,240,190,.85);border-radius:50%;filter:drop-shadow(0 0 8px #ffe9a8);opacity:0;animation:btpArc 3.2s 6.8s ease-in-out forwards}' +
    '@keyframes btpCover{from{transform:rotateY(0)}to{transform:rotateY(-170deg);opacity:0}}' +
    '@keyframes btpCur{0%{opacity:0;transform:none}12%{opacity:.5;transform:none}75%{opacity:.5}100%{opacity:0;transform:translateX(var(--d))}}' +
    '@keyframes btpHat{0%{opacity:0;transform:translateY(-20px) rotate(-14deg)}15%{opacity:1}100%{opacity:0;transform:translateY(46vh) rotate(0)}}' +
    '@keyframes btpArc{0%{opacity:0;clip-path:inset(0 100% 0 0)}30%{opacity:1}80%{opacity:1;clip-path:inset(0 0 0 0)}100%{opacity:0;clip-path:inset(0 0 0 0)}}';
  function place() {
    var b = document.getElementById('book'); if (!b || !root) return;
    var r = b.getBoundingClientRect();
    root.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
  }
  function dismiss() {
    if (!active) return; active = false; clearTimeout(timer);
    offs.forEach(function (f) { f(); }); offs = [];
    if (root && root.parentNode) root.parentNode.removeChild(root); root = null;
  }
  function start() {
    if (active || !document.getElementById('book')) return;
    if (!document.getElementById('btp-open-style')) {
      var s = document.createElement('style'); s.id = 'btp-open-style'; s.textContent = CSS; document.head.appendChild(s);
    }
    root = document.createElement('div'); root.className = 'btp-open'; root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '<div class="btp-cover"></div><div class="btp-cur l"></div><div class="btp-cur r"></div><div class="btp-hat"></div><div class="btp-arc"></div>';
    document.body.appendChild(root); place(); active = true;
    ['pointerdown', 'keydown'].forEach(function (t) {
      window.addEventListener(t, dismiss, true); offs.push(function () { window.removeEventListener(t, dismiss, true); });
    });
    window.addEventListener('resize', place); offs.push(function () { window.removeEventListener('resize', place); });
    timer = setTimeout(dismiss, 10800);
  }
  window.BtpOpening = { start: start, dismiss: dismiss, isActive: function () { return active; } };
  document.addEventListener('DOMContentLoaded', function () {
    if (navigator.webdriver || /[?&]skipOpening=1/.test(location.search)) return;
    start();
  });
})();
