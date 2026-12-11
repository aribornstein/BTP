/* Picks, mounts and drives the post-book ending. Classic script: no modules, runs under file://. */
(function () {
  'use strict';

  var KEY = 'btp.ending.lastId';
  var IDS = ['pipe', 'window', 'golconda', 'assembly', 'inversion'];

  function pickNext(ids, lastId, overrideId, rng) {
    ids = ids || [];
    if (overrideId && ids.indexOf(overrideId) !== -1) return overrideId;
    var pool = ids.filter(function (id) { return id !== lastId; });
    if (!pool.length) pool = ids.slice();
    if (!pool.length) return null;
    var r = typeof rng === 'function' ? rng() : Math.random();
    var i = Math.floor(r * pool.length);
    return pool[Math.min(Math.max(i, 0), pool.length - 1)];
  }

  var pure = { pickNext: pickNext, STORAGE_KEY: KEY };
  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = pure;
    return;
  }

  var plugins = {}, override = null, active = null, raf = 0, startTimer = 0, bar = null, select = null;
  var NAMES = { pipe: 'Pipe', window: 'Window', golconda: 'Golconda', assembly: 'Assembly', inversion: 'Inversion' };

  function shared() { return window.BTPEndingShared; }
  function readLast() { try { return window.localStorage.getItem(KEY); } catch (e) { return null; } }
  function writeLast(id) { try { window.localStorage.setItem(KEY, id); } catch (e) {} }
  function urlOverride() {
    try {
      var v = new URLSearchParams(window.location.search).get('ending');
      return v && IDS.indexOf(v) !== -1 ? v : null;
    } catch (e) { return null; }
  }
  override = urlOverride();

  function setOverride(id) {
    override = id && IDS.indexOf(id) !== -1 ? id : null;
    if (select) select.value = override || '';
  }
  function registered() { return IDS.filter(function (id) { return plugins[id]; }); }
  function setStatus(text) {
    var s = document.getElementById('status');
    if (s) s.textContent = text || '';
  }

  function ensureHosts() {
    var book = document.getElementById('book');
    if (!book) return null;
    var layer = document.getElementById('ending-layer');
    if (!layer) {
      layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      layer.setAttribute('id', 'ending-layer');
      book.appendChild(layer);
    }
    var stage = book.parentNode, uiHost = document.getElementById('ending-ui');
    if (!uiHost) {
      uiHost = document.createElement('div');
      uiHost.id = 'ending-ui';
      uiHost.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:0;z-index:5';
      stage.appendChild(uiHost);
    }
    return { layer: layer, uiHost: uiHost };
  }

  function stop() {
    window.clearTimeout(startTimer); startTimer = 0;
    window.cancelAnimationFrame(raf); raf = 0;
    if (active) {
      var a = active; active = null;
      try { a.plugin.stop && a.plugin.stop(a.ctx); } catch (e) {}
      try { a.ctx.audio.close && a.ctx.audio.close(); } catch (e) {}
      a.ctx.setStatus('');
    }
    var hosts = ensureHosts();
    if (hosts) { hosts.layer.textContent = ''; hosts.uiHost.textContent = ''; }
  }

  function frame(now) {
    if (!active) return;
    var dt = Math.min(0.05, Math.max(0, (now - active.last) / 1000));
    active.last = now;
    active.ctx.elapsed += dt;
    try { active.plugin.update(dt, active.ctx); } catch (e) { if (window.console) console.error(e); }
    if (active) raf = window.requestAnimationFrame(frame);
  }

  function start(id) {
    var plugin = plugins[id], hosts = ensureHosts();
    if (!plugin || !hosts) return false;
    stop();
    var S = shared();
    var ctx = {
      layer: hosts.layer, uiHost: hosts.uiHost, shared: S, audio: S.createAudio(), elapsed: 0,
      reducedMotion: S.prefersReducedMotion(), setStatus: setStatus,
      onReplay: function () {
        stop();
        window.dispatchEvent(new CustomEvent('btp:ending-replay', { detail: { id: id } }));
        window.dispatchEvent(new CustomEvent('btp:request-replay', { detail: { id: id } }));
      },
      onClose: function () {
        stop();
        window.dispatchEvent(new CustomEvent('btp:ending-close', { detail: { id: id } }));
      }
    };
    active = { plugin: plugin, ctx: ctx, last: performance.now() };
    try { plugin.start(ctx); } catch (e) { if (window.console) console.error(e); stop(); return false; }
    raf = window.requestAnimationFrame(frame);
    return true;
  }

  function startAuto() {
    var ids = registered();
    var id = pickNext(ids, readLast(), override, Math.random);
    if (!id) return null;
    writeLast(id);
    start(id);
    return id;
  }

  function register(plugin) {
    if (!plugin || !plugin.id) return;
    plugins[plugin.id] = plugin;
    refreshOptions();
  }

  window.addEventListener('btp:book-complete', function () {
    if (active || startTimer) return;
    startTimer = window.setTimeout(function () { startTimer = 0; startAuto(); }, 1200);
  });
  window.addEventListener('btp:book-reset', stop);

  /* ---------- discreet preview bar ---------- */
  function refreshOptions() {
    if (!select) return;
    var cur = select.value;
    select.textContent = '';
    var o = document.createElement('option'); o.value = ''; o.textContent = 'Auto'; select.appendChild(o);
    IDS.forEach(function (id) {
      var op = document.createElement('option');
      op.value = id; op.textContent = NAMES[id] + (plugins[id] ? '' : ' (soon)');
      op.disabled = !plugins[id];
      select.appendChild(op);
    });
    select.value = override && plugins[override] ? override : (cur && plugins[cur] ? cur : '');
  }
  function mountBar() {
    if (bar || !document.body) return;
    bar = document.createElement('div');
    bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Ending preview');
    bar.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:50;display:flex;gap:6px;align-items:center;' +
      'padding:3px 4px 3px 10px;border:1px solid #81736060;border-radius:999px;background:#eee8dbe6;' +
      'font:550 11px system-ui,sans-serif;color:#595952;box-shadow:0 2px 8px #2b211722';
    var tog = document.createElement('button');
    tog.type = 'button'; tog.textContent = 'Ending'; tog.setAttribute('aria-expanded', 'false');
    tog.style.cssText = 'font:inherit;color:inherit;background:none;border:0;cursor:pointer;min-height:30px;padding:0 4px';
    var body = document.createElement('span');
    body.style.cssText = 'display:none;gap:6px;align-items:center';
    select = document.createElement('select');
    select.setAttribute('aria-label', 'Ending');
    select.style.cssText = 'font:inherit;color:#242f38;background:#f8f2e7;border:1px solid #81736060;border-radius:999px;min-height:30px;padding:0 6px';
    var go = document.createElement('button');
    go.type = 'button'; go.textContent = '\u25B6 Preview';
    go.style.cssText = 'font:inherit;min-height:30px;padding:0 12px;border-radius:999px;background:#242f38;color:#fff9eb;border:0;cursor:pointer';
    body.appendChild(select); body.appendChild(go);
    bar.appendChild(tog); bar.appendChild(body);
    document.body.appendChild(bar);
    refreshOptions();
    var open = false;
    tog.addEventListener('click', function () {
      open = !open;
      body.style.display = open ? 'inline-flex' : 'none';
      tog.setAttribute('aria-expanded', String(open));
      tog.textContent = open ? 'Ending:' : 'Ending';
    });
    select.addEventListener('change', function () { setOverride(select.value); });
    go.addEventListener('click', function () {
      setOverride(select.value);
      var ids = registered(), id = override && plugins[override] ? override : pickNext(ids, readLast(), null, Math.random);
      if (id) start(id);
    });
    if (override) { open = true; body.style.display = 'inline-flex'; tog.textContent = 'Ending:'; tog.setAttribute('aria-expanded', 'true'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountBar);
  else mountBar();

  var director = {
    pickNext: pickNext, register: register, start: start, stop: stop, startAuto: startAuto,
    setOverride: setOverride, getOverride: function () { return override; },
    get active() { return !!active; }, STORAGE_KEY: KEY
  };
  window.BTPEndingDirector = director;
})();
