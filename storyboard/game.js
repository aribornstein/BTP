/* Browser adapter: input, feedback, and time-based presentation. */
(() => {
  'use strict';

  const engine = window.BTP;
  const scene = window.BTPScene;
  const byId = id => document.getElementById(id);
  const book = byId('book');
  const figures = byId('figures');
  const spread = document.querySelector('.spread');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const states = engine.meta.map((_, i) => engine.initial(i));

  let level = 0;
  let state = states[0];
  let derived = engine.derive(level, state);
  let frame = 0;
  let drag = null;
  let nudgeAt = -Infinity;
  let latchAt = -Infinity;
  let solvedAt = -Infinity;
  let turn = null;
  const devUnlock = new URLSearchParams(location.search).has('dev');
  const carriable = new Set(['wedge', 'bird', 'shard', 'ember']);
  let transient = {};
  let cueTimer = 0;
  let cue = null;
  let audio = null;
  let master = null;
  let muted = false;
  let tilt = 0;
  let struck = false;
  let missed = false;
  let misses = 0;
  let whisperOn = false;
  let lastCreak = -Infinity;
  const F = window.BTPFailRules;
  const failStates = engine.meta.map(() => F.initialFailState());
  const IDLE_MS = 10000;
  const LAST = engine.meta.length - 1;
  const shortHints = {
    '0:nest': 'Slide the nest right', '0:catch': 'Pull the brass catch', '0:bird-door': 'Swing a door open', '0:bird': 'Carry the bird across',
    '1:left-apple': 'Slide an apple left', '1:mirror': 'Turn the mirror', '2:frost-collar': 'Lift the frost collar',
    '2:valve': 'Turn the valve wheel', '2:shard': 'Carry the shard up', '2:shard-aim': 'Slide the shard sideways',
    '2:ice': 'Slide the casing left', '3:mirror': 'Twist the gilded mirror', '3:train': 'Push the train sideways',
    '3:hatch': 'Lift the wagon lid', '3:bird': 'Carry the dove across', '4:sun': 'Slide the sun', '4:wedge': 'Carry the wedge',
    '4:ember': 'Light the lamp'
  };

  const startCopy = 'Drag an object and watch the facing page.';
  const mathAngle = (p, x, y) => Math.atan2(p.y - y, p.x - x) * 180 / Math.PI;
  const range = (now, started, duration) => engine.clamp((now - started) / duration);
  const isComplete = i => engine.derive(i, states[i]).solved;
  // A chapter stays open once reached, so resetting an earlier spread never locks you out of later ones.
  const reached = new Set([0]);
  const canOpen = i => devUnlock || reached.has(i) || engine.unlocked(states, i);

  // Adaptive score (audio.js): every call is guarded so a missing/failed audio.js never throws.
  const BA = () => window.BTPAudio || null;
  const safeAudio = fn => { const a = BA(); if (!a) return; try { fn(a); } catch (e) { /* audio is optional */ } };
  const scoreLive = () => { const a = BA(); try { return !!a && !muted && a.getState().unlocked; } catch (e) { return false; } };
  const dangerNow = () => (failStates[level].failed ? 1 : failStates[level].danger);
  function syncAudio() {
    safeAudio(a => a.syncState(level, a.deriveProgress(level, derived, state), derived.solved, engine.carried(level), dangerNow()));
  }
  // The score starts on the first user gesture, alongside the SFX context (and follows the Mute toggle).
  function startScore() {
    if (muted) return;
    safeAudio(a => { if (a.unlock()) { a.setMuted(false); a.start(); syncAudio(); } });
  }
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, startScore, { passive: true });

  // Audio: one context, created and resumed on the first user gesture; every voice disconnects when it ends.
  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audio) {
      audio = new Ctx();
      master = audio.createGain();
      master.gain.value = muted ? 0 : .9;
      master.connect(audio.destination);
    }
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  }
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, ensureAudio, { passive: true });

  // [frequency, delay, duration, waveform, volume, endFrequency?, lowpass?]
  const notes = {
    blocked: [[132, 0, .13, 'triangle', .12], [184, .035, .085, 'sine', .09]],
    click: [[510, 0, .17, 'triangle', .13], [732, .033, .12, 'sine', .1]],
    unlock: [[329.63, 0, .27, 'triangle', .12], [493.88, .065, .29, 'sine', .12]],
    fracture: [[785, 0, .08, 'triangle', .11], [410, .024, .17, 'sine', .15]],
    creak: [[92, 0, .42, 'sawtooth', .07, 150, 420], [97, .03, .38, 'sawtooth', .05, 138, 380]],
    peril: [[110, 0, .5, 'sine', .12], [116.5, 0, .5, 'sine', .12], [110, .55, .5, 'sine', .12], [116.5, .55, .5, 'sine', .12]],
    fail: [[392, 0, .3, 'triangle', .13, 196], [293.7, .22, .35, 'triangle', .13, 130], [98, .5, .7, 'sawtooth', .09, 55, 500]],
    solved: [[293.7, 0, .55, 'triangle', .1], [440, .085, .54, 'sine', .13], [587.3, .17, .66, 'sine', .14], [880, .34, .9, 'sine', .1]],
    turn: [[360, 0, .38, 'sine', .08, 150], [196, .1, .42, 'triangle', .06, 90, 700]]
  };

  // Spatial prop SFX: [x -1..1 left->right page, y height, z depth]. Music stays a plain stereo bed (BTPAudio).
  const PROP_POS = {
    cage: [-.6, .1, .2], egg: [-.3, 0, .3], mirror: [.5, .3, -.2], valve: [-.5, -.1, .1], ember: [-.2, -.2, .3],
    train: [.7, -.1, .4], dove: [.3, .8, -.3], sun: [.6, .9, -.5], moon: [-.6, .9, -.5], turn: [0, 0, 0]
  };
  const propPos = id => PROP_POS[id] || (typeof id === 'string' && PROP_POS[id.split(/[-_:]/)[0]]) || null;
  function spatialOut(pos) {
    if (!pos) return master;
    const [x, y, z] = [Math.max(-1, Math.min(1, +pos[0] || 0)), +pos[1] || 0, +pos[2] || 0];
    try {
      if (audio.createPanner) {
        const p = audio.createPanner();
        p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
        p.refDistance = 1; p.rolloffFactor = 1;
        if (p.positionX) { p.positionX.value = x * 2; p.positionY.value = y * 2; p.positionZ.value = -1 - z; }
        else p.setPosition(x * 2, y * 2, -1 - z);
        p.connect(master);
        return p;
      }
      if (audio.createStereoPanner) {
        const p = audio.createStereoPanner(); p.pan.value = x; p.connect(master); return p;
      }
    } catch (e) { /* fall back to unpanned */ }
    return master;
  }

  function sound(name, pos) {
    // 'solved' is voiced by the adaptive score (BTPAudio.syncState); playing it here would double the chime.
    if (name === 'solved' && scoreLive()) return;
    if (muted || !audio || audio.state !== 'running' || !notes[name]) return;
    const out = spatialOut(pos);
    const ownsOut = out !== master;
    if (ownsOut) setTimeout(() => { try { out.disconnect(); } catch (e) { /* noop */ } }, 2500);
    for (const [frequency, delay, duration, waveform, volume, end, cutoff] of notes[name]) {
      const t = audio.currentTime + delay;
      const voice = audio.createOscillator();
      const gain = audio.createGain();
      const chain = [voice, gain];
      voice.type = waveform;
      voice.frequency.setValueAtTime(frequency, t);
      if (end) voice.frequency.exponentialRampToValueAtTime(end, t + duration);
      gain.gain.setValueAtTime(.001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + .022);
      gain.gain.exponentialRampToValueAtTime(.001, t + duration);
      voice.connect(gain);
      if (cutoff) {
        const filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        gain.connect(filter).connect(out);
        chain.push(filter);
      } else gain.connect(out);
      voice.onended = () => chain.forEach(node => node.disconnect());
      voice.start(t);
      voice.stop(t + duration + .05);
    }
  }

  byId('sound').addEventListener('click', () => {
    ensureAudio();
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : .9;
    byId('sound').setAttribute('aria-pressed', String(muted));
    byId('sound').setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    byId('sound').querySelector('span').textContent = muted ? 'Unmute' : 'Mute';
    if (!muted) setTimeout(() => sound('click'), 30);
    safeAudio(a => a.setMuted(muted));
    startScore();
  });

  function notice(message, announce = false) {
    if (message && byId('instruction').textContent !== message) {
      byId('instruction').textContent = message;
    }
    if (announce && message && byId('status').textContent !== message) {
      byId('status').textContent = message;
    }
  }

  function paint(now) {
    frame = 0;
    const motion = !reducedMotion.matches;
    const nudge = motion ? range(now, nudgeAt, 260) : 1;
    const latch = motion ? range(now, latchAt, 540) : 1;
    const celebrate = motion ? range(now, solvedAt, 1070) : 1;
    const turnP = turn && motion ? range(now, turn.start, 1100) : 1;
    if (turn && turnP >= 1) turn = null;
    const bookDone = level === LAST && states.every((_, i) => isComplete(i));
    const finale = bookDone && motion ? range(now, solvedAt + 600, 2600) : undefined;
    const ui = {
      turn: turn && { ...turn, p: turnP },
      finale,
      drag,
      transient,
      tilt,
      now: Date.now(),
      failed: failStates[level].failed,
      nudge: Math.sin(nudge * 5 * Math.PI) * (1 - nudge) * 5,
      latch: 1 - (1 - latch) ** 3,
      celebrate,
      cue
    };
    // Flame and Frost: the whole book tips (a view-only flourish; never part of the engine state).
    const stage = document.querySelector('.stage');
    if (stage) stage.style.transform = level === 2 && !reducedMotion.matches ? `rotate(${(8 * tilt).toFixed(2)}deg)` : '';
    const focused = document.activeElement;
    const key = figures.contains(focused) ? focused.dataset.key : null;
    figures.innerHTML = scene.render(level, state, derived, ui);
    if (key && !drag) {
      const target = figures.querySelector(`[data-key="${key}"]`) || figures.querySelector('.handle');
      target?.focus({ preventScroll: true });
    }
    if (nudge < 1 || latch < 1 || celebrate < 1 || turn || (finale !== undefined && finale < 1)) queuePaint();
  }

  function queuePaint() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function syncChapterList() {
    const nav = byId('chapters');
    if (!nav.childElementCount) {
      engine.meta.forEach((meta, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.level = i;
        button.textContent = scene.roman[i];
        nav.append(button);
      });
    }
    Array.from(nav.children).forEach((button, i) => {
      button.classList.toggle('done', isComplete(i));
      button.disabled = !canOpen(i);
      button.setAttribute('aria-label', `${engine.meta[i].title}${isComplete(i) ? ', complete' : ''}`);
      button.textContent = isComplete(i) && i !== level ? `${scene.roman[i]} ✓` : scene.roman[i];
      if (i === level) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    const final = states.every((_, i) => isComplete(i));
    const turn = byId('next');
    turn.disabled = !derived.solved;
    spread.classList.toggle('is-solved', derived.solved);
    const caption = level < LAST || !derived.solved ? 'Turn page' : final ? 'Read again' : 'Continue';
    turn.firstChild.textContent = `${caption} `;
  }

  function finish(now) {
    solvedAt = now;
    hideWhisper();
    syncDanger();
    notice(engine.meta[level].finish);
    const bookComplete = states.every((_, i) => isComplete(i));
    byId('status').textContent = bookComplete ? 'Book complete' : 'Spread complete';
    syncChapterList();
    sound('solved');
    window.BtpWow && window.BtpWow.trigger(level);
    if (bookComplete) window.dispatchEvent(new CustomEvent('btp:book-complete', { detail: { level, states } }));
  }

  function apply(action) {
    const now = performance.now();
    if (action.id === 'tilt') {
      tilt = Math.max(-1, Math.min(1, Number(action.value) || 0));
      queuePaint();
      return;
    }
    if (failStates[level].failed) return;
    const before = state;
    const previous = derived;
    const result = engine.reduce(level, state, action);
    state = result.state;
    states[level] = state;
    derived = engine.derive(level, state);
    syncAudio(); // fires the solve cue itself on the unsolved -> solved edge
    const changed = Object.keys(state).some(key => before[key] !== state[key]);
    if (result.message && !derived.solved) notice(result.message);
    const heard = engine.soundFor(before, state, previous, derived);
    if (heard) {
      if (heard === 'unlock') latchAt = now;
      if (heard === 'beat') latchAt = now;
      sound(heard === 'beat' ? 'click' : heard, propPos(action.id));
    }
    const blocked = engine.blocked(level, state, derived, action);
    if (blocked && now - nudgeAt > 320) {
      nudgeAt = now;
      sound('blocked', propPos(action.id));
    }
    if (blocked && !missed) { missed = true; misses += 1; }
    if (changed && beatCount(derived) > beatCount(previous)) { misses = 0; hideWhisper(); }
    if (!derived.solved) judge(before, action);
    if (derived.solved && !previous.solved) finish(now);
    if (changed || blocked || (action.id === 'latch' || action.id === 'catch')) queuePaint();
  }

  // Magritte losing conditions: a reckless strike raises danger; at 1 the spread breaks (this spread only).
  function judge(before, action) {
    const prev = failStates[level];
    const verdict = F.evaluateFail(level, before, state, derived, action, prev);
    if (verdict.fail.strikes <= prev.strikes) return;
    if (struck) return; // one gesture, one strike
    struck = true;
    failStates[level] = verdict.fail;
    if (verdict.justFailed) {
      sound('fail');
      byId('fail-text').textContent = verdict.failMessage;
      byId('fail-retry').textContent = F.failMeta(verdict.fail.failReason)?.retryLabel || 'Try spread again';
      byId('fail-card').hidden = false;
      releaseCapture();
      drag = null;
      book.classList.remove('grabbing');
      transient = {};
      notice(verdict.failMessage, true);
      setTimeout(() => byId('fail-retry').focus({ preventScroll: true }), 0);
    } else {
      if (verdict.fail.danger >= .6 && prev.danger < .6) sound('peril');
      if (verdict.warning) notice(verdict.warning, true);
    }
    syncDanger();
    queuePaint();
  }

  function syncDanger() {
    const f = failStates[level];
    const meter = byId('danger');
    meter.hidden = f.danger <= 0 && !f.failed;
    meter.style.setProperty('--danger', String(f.danger));
    meter.setAttribute('aria-valuenow', f.danger.toFixed(2));
    spread.classList.toggle('shiver', f.danger >= .6 && !derived.solved);
    safeAudio(a => a.setDanger(dangerNow()));
  }

  const beatCount = d => (d.beats || []).filter(Boolean).length;

  // Hints are quiet: five words, only after two failed attempts or ten idle seconds.
  function hideWhisper() {
    whisperOn = false;
    cue = null;
    byId('whisper').textContent = '';
    queuePaint();
  }

  function showWhisper() {
    if (derived.solved || failStates[level].failed || drag || turn) return;
    const next = engine.nextCue(level, state, derived);
    if (!next) return;
    const text = shortHints[`${level}:${next[0]}`];
    if (!text) return;
    whisperOn = true;
    cue = next;
    byId('whisper').textContent = text;
    queuePaint();
  }

  function armIdle() {
    clearTimeout(cueTimer);
    if (derived.solved || failStates[level].failed) return;
    cueTimer = setTimeout(showWhisper, IDLE_MS);
  }

  function scheduleCue() {
    if (misses < 2) hideWhisper();
    else showWhisper();
    armIdle();
  }

  function releaseCapture() {
    if (drag && book.hasPointerCapture(drag.pointerId)) book.releasePointerCapture(drag.pointerId);
  }

  function load(index, reset = false, focusHeading = false) {
    window.dispatchEvent(new CustomEvent('btp:book-reset'));
    window.BtpWow && window.BtpWow.clear();
    releaseCapture();
    book.classList.remove('grabbing');
    drag = null;
    transient = {};
    nudgeAt = latchAt = solvedAt = -Infinity;
    level = index;
    reached.add(index);
    if (reset) {
      states[index] = engine.initial(index);
      failStates[index] = F.initialFailState();
      if (index === 2) tilt = 0;
    }
    // Spread III arrives with spread II's mirror shard (once II is solved): its sunlight boosts the heat.
    states[index] = engine.withKeepsake(states, index);
    byId('fail-card').hidden = !failStates[index].failed;
    state = states[index];
    derived = engine.derive(level, state);
    misses = 0;
    struck = false;
    const meta = engine.meta[level];
    byId('folio').textContent = scene.roman[level];
    byId('title').textContent = meta.title;
    byId('goal').textContent = meta.goal;
    byId('surface').innerHTML = scene.surface(level);
    if (window.BTPEnv) window.BTPEnv.apply(level);
    byId('status').textContent = derived.solved ? 'Spread complete' : '';
    notice(derived.solved ? meta.finish : startCopy);
    byId('tilt-note').hidden = level !== 2;
    spread.classList.toggle('tilting', level === 2);
    syncAudio();
    syncChapterList();
    syncDanger();
    hideWhisper();
    armIdle();
    book.classList.remove('book-turn');
    void book.getBoundingClientRect();
    book.classList.add('book-turn');
    if (focusHeading) {
      byId('title').tabIndex = -1;
      byId('title').focus({ preventScroll: true });
    }
    paint(performance.now());
  }

  function bookPoint(event) {
    const matrix = book.getScreenCTM();
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

  function startPointer(event) {
    if (drag || turn || derived.solved || failStates[level].failed || event.button !== 0) return;
    const handle = event.target.closest('.handle');
    if (!handle) return;
    event.preventDefault();
    const p = bookPoint(event);
    const data = handle.dataset;
    const pivotX = Number(data.pivotX);
    const pivotY = Number(data.pivotY);
    drag = {
      id: data.id, key: data.key, axis: data.axis, sign: Number(data.sign),
      start: Number(data.value), span: Number(data.span), origin: p,
      pointerId: event.pointerId, point: p, moved: false,
      pivotX, pivotY, lastAngle: mathAngle(p, pivotX, pivotY), angle: 0,
      onRim: Math.hypot(p.x - pivotX, p.y - pivotY) > 15
    };
    transient = {};
    struck = false;
    missed = false;
    if (!whisperOn) hideWhisper();
    clearTimeout(cueTimer);
    book.classList.add('grabbing');
    book.setPointerCapture(event.pointerId);
    queuePaint();
  }

  function valueAt(point) {
    const dx = point.x - drag.origin.x;
    const dy = point.y - drag.origin.y;
    if (drag.axis === 'rotate') {
      if (!drag.onRim) return drag.start + dx / 115;
      const angle = mathAngle(point, drag.pivotX, drag.pivotY);
      const delta = (angle - drag.lastAngle + 540) % 360 - 180;
      drag.lastAngle = angle;
      if (Math.hypot(point.x - drag.pivotX, point.y - drag.pivotY) > 11) drag.angle += delta;
      return drag.start + drag.angle / drag.span;
    }
    const delta = drag.axis === 'y' ? dy : dx;
    return drag.start + delta * drag.sign / drag.span;
  }

  function movePointer(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = bookPoint(event);
    if (!drag.moved && Math.hypot(point.x - drag.origin.x, point.y - drag.origin.y) < 3) return;
    if (carriable.has(drag.id) && !drag.moved) apply({ id: drag.id });
    drag.moved = true;
    drag.point = point;
    if (['door', 'hatch', 'twist', 'train', 'nest', 'catch'].includes(drag.id) && performance.now() - lastCreak > 700) {
      lastCreak = performance.now();
      sound('creak', propPos(drag.id));
    }
    if (drag.axis === 'free') {
      queuePaint();
      return;
    }
    const value = valueAt(point);
    transient[drag.id] = engine.clamp(value);
    apply({ id: drag.id, value });
  }

  function endPointer(event, cancelled = false) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const finished = drag;
    const drop = carriable.has(finished.id) && finished.moved && !cancelled;
    releaseCapture();
    drag = null;
    transient = {};
    book.classList.remove('grabbing');
    if (drop) apply({ id: finished.id, placed: scene.inSeat(level, finished.id, bookPoint(event)), dropped: true });
    else if (!finished.moved && !cancelled && finished.id === 'twist') apply({ id: 'mirror' });
    else if (!finished.moved && !cancelled && finished.id === 'hatch') apply({ id: 'hatch' });
    if (finished.moved && !derived.solved) {
      notice(byId('instruction').textContent, true);
    }
    scheduleCue();
    queuePaint();
  }

  function keyboard(event) {
    const target = event.target.closest('.handle');
    if (!target || derived.solved || drag || failStates[level].failed) return;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    struck = false;
    missed = false;
    const { id, value, axis, sign } = target.dataset;
    const activate = event.key === 'Enter' || event.key === ' ';
    if (id === 'wedge') {
      apply({ id, placed: state.wedge === 'held' });
    } else if (carriable.has(id)) {
      apply({ id, placed: true });
    } else if (id === 'twist') {
      apply({ id: 'mirror' });
    } else if (id === 'hatch') {
      apply({ id, value: 1 });
    } else if (id === 'tilt') {
      const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown' || activate;
      apply({ id, value: tilt + (positive ? .1 : -.1) });
    } else if (['catch', 'ice', 'latch'].includes(id)) {
      apply({ id, value: 1 });
    } else {
      const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown';
      const factor = axis === 'rotate' ? 1 : Number(sign);
      const step = activate ? .15 : (positive ? 1 : -1) * factor * .125;
      const key = id === 'train' ? 'trainX' : id;
      const current = typeof state[key] === 'number' ? state[key] : Number(value);
      apply({ id, value: current + step });
    }
    if (!derived.solved) notice(byId('instruction').textContent, true);
    scheduleCue();
    queuePaint();
  }

  book.addEventListener('pointerdown', startPointer);
  book.addEventListener('pointermove', movePointer);
  book.addEventListener('pointerup', event => endPointer(event));
  book.addEventListener('pointercancel', event => endPointer(event, true));
  book.addEventListener('lostpointercapture', event => endPointer(event, true));
  book.addEventListener('keydown', keyboard);
  // Tip the book from anywhere on Flame and Frost: Q raises the flame page, E lowers it.
  document.addEventListener('keydown', event => {
    if (level !== 2 || drag || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select')) return;
    const key = event.key.toLowerCase();
    if (key !== 'q' && key !== 'e') return;
    event.preventDefault();
    apply({ id: 'tilt', value: tilt + (key === 'e' ? .1 : -.1) });
  });

  byId('chapters').addEventListener('click', event => {
    const target = event.target.closest('[data-level]');
    if (!target || Number(target.dataset.level) === level || !canOpen(Number(target.dataset.level))) return;
    sound('turn');
    load(Number(target.dataset.level));
  });
  byId('reset').addEventListener('click', () => {
    safeAudio(a => { if (!muted) a.playFailReset(); });
    load(level, true);
  });
  byId('fail-retry').addEventListener('click', () => {
    safeAudio(a => { if (!muted) a.playFailReset(); });
    load(level, true);
  });
  byId('next').addEventListener('click', () => {
    if (!derived.solved) return;
    sound('turn', PROP_POS.turn);
    if (level < LAST) {
      const from = level;
      load(level + 1, false, true);
      // The keepsake the engine says the new spread arrives with rides the turning leaf.
      turn = { from, to: level, start: performance.now(), keepsake: engine.carried(level) };
      safeAudio(a => { if (!muted) a.onPageTurn(from, level, engine.carried(level)); });
      queuePaint();
      return;
    }
    safeAudio(a => { if (!muted) a.pageSting(); });
    const unfinished = states.findIndex((_, i) => !isComplete(i));
    if (unfinished >= 0) load(unfinished, false, true);
    else {
      states.forEach((_, i) => { states[i] = engine.initial(i); failStates[i] = F.initialFailState(); });
      reached.clear();
      tilt = 0;
      load(0, false, true);
    }
  });

  // Paper-theatre depth: layers drift against the pointer; motes cross the spine from sun to moon.
  const layers = Array.from(document.querySelectorAll('.depth-layers [data-depth]'));
  document.addEventListener('pointermove', event => {
    if (reducedMotion.matches) return;
    const px = event.clientX / innerWidth - .5;
    const py = event.clientY / innerHeight - .5;
    for (const layer of layers) {
      const depth = Number(layer.dataset.depth);
      layer.style.transform = `translate(${(px * depth * 2).toFixed(2)}px, ${(py * depth).toFixed(2)}px)`;
    }
  }, { passive: true });
  const motes = byId('motes');
  for (let i = 0; i < 24; i++) {
    const mote = document.createElement('i');
    mote.className = 'mote';
    const rnd = k => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
    mote.style.cssText = `--x:${(34 + rnd(1) * 32).toFixed(1)}%;--y:${(8 + rnd(2) * 84).toFixed(1)}%;--s:${(2 + rnd(3) * 4).toFixed(1)}px;` +
      `--dur:${(9 + rnd(4) * 9).toFixed(1)}s;--delay:${(-rnd(5) * 14).toFixed(1)}s;--dy:${((rnd(6) - .5) * 70).toFixed(0)}px`;
    motes.append(mote);
  }
  setInterval(() => { if (level === 3 && state.lit && !document.hidden) queuePaint(); }, 1000);
  window.addEventListener('btp:request-replay', () => {
    // Same reset as the final "Read again" page turn: every spread, its fail state and the tilt.
    states.forEach((_, i) => { states[i] = engine.initial(i); failStates[i] = F.initialFailState(); });
    reached.clear();
    tilt = 0;
    load(0, false, true);
  });

  load(0);
  for (const name of ['reflection.webp', 'flame-frost.webp', 'spread4.png', 'empire.webp', 'apple.webp', 'nest.webp', 'bird-flight.webp']) {
    const asset = new Image();
    asset.src = `art/${name}`;
  }
})();
