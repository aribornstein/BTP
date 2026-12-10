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
  let hint = -1;
  let cueTimer = 0;
  let cue = null;
  let audio = null;
  let soundOn = false;

  const startCopy = 'Drag an object and watch the facing page.';
  const mathAngle = (p, x, y) => Math.atan2(p.y - y, p.x - x) * 180 / Math.PI;
  const range = (now, started, duration) => engine.clamp((now - started) / duration);
  const isComplete = i => engine.derive(i, states[i]).solved;
  // A chapter stays open once reached, so resetting an earlier spread never locks you out of later ones.
  const reached = new Set([0]);
  const canOpen = i => devUnlock || reached.has(i) || engine.unlocked(states, i);

  function sound(name) {
    if (!soundOn || !audio || audio.state !== 'running') return;
    const notes = {
      blocked: [[132, 0, .13, 'triangle', .12], [184, .035, .085, 'sine', .09]],
      click: [[510, 0, .17, 'triangle', .13], [732, .033, .12, 'sine', .1]],
      unlock: [[329.63, 0, .27, 'triangle', .12], [493.88, .065, .29, 'sine', .12]],
      fracture: [[785, 0, .08, 'triangle', .11], [410, .024, .17, 'sine', .15]],
      solved: [[293.7, 0, .55, 'triangle', .1], [440, .085, .54, 'sine', .13], [587.3, .17, .66, 'sine', .14]],
      turn: [[217, 0, .14, 'sine', .09], [134, .05, .23, 'triangle', .07]]
    };
    for (const [frequency, delay, duration, waveform, volume] of notes[name]) {
      const t = audio.currentTime + delay;
      const voice = audio.createOscillator();
      const gain = audio.createGain();
      voice.type = waveform;
      voice.frequency.value = frequency;
      gain.gain.setValueAtTime(.001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + .022);
      gain.gain.exponentialRampToValueAtTime(.001, t + duration);
      voice.connect(gain).connect(audio.destination);
      voice.start(t);
      voice.stop(t + duration);
    }
  }

  byId('sound').addEventListener('click', async () => {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    audio ||= new Audio();
    soundOn = !soundOn;
    byId('sound').setAttribute('aria-pressed', String(soundOn));
    byId('sound').querySelector('span').textContent = soundOn ? 'Sound on' : 'Sound off';
    if (soundOn) {
      await audio.resume();
      sound('click');
    }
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
    const turnP = turn && motion ? range(now, turn.start, 900) : 1;
    if (turn && turnP >= 1) turn = null;
    const bookDone = level === 3 && states.every((_, i) => isComplete(i));
    const finale = bookDone && motion ? range(now, solvedAt + 600, 2600) : undefined;
    const ui = {
      turn: turn && { ...turn, p: turnP },
      finale,
      drag,
      transient,
      nudge: Math.sin(nudge * 5 * Math.PI) * (1 - nudge) * 5,
      latch: 1 - (1 - latch) ** 3,
      celebrate,
      cue
    };
    // Flame and Frost: the whole book tips with the canonical tilt, so heat visibly climbs toward the ice.
    const stage = document.querySelector('.stage');
    if (stage) stage.style.transform = level === 2 && !reducedMotion.matches ? `rotate(${(14 * (Number(state.tilt) || 0)).toFixed(2)}deg)` : '';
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
    const caption = level < 3 || !derived.solved ? 'Turn page' : final ? 'Read again' : 'Continue';
    turn.firstChild.textContent = `${caption} `;
  }

  function finish(now) {
    solvedAt = now;
    notice(engine.meta[level].finish);
    byId('status').textContent = states.every((_, i) => isComplete(i)) ? 'Book complete' : 'Spread complete';
    syncChapterList();
    sound('solved');
  }

  function apply(action) {
    const now = performance.now();
    const before = state;
    const previous = derived;
    const result = engine.reduce(level, state, action);
    state = result.state;
    states[level] = state;
    derived = engine.derive(level, state);
    const changed = Object.keys(state).some(key => before[key] !== state[key]);
    if (result.message && !derived.solved) notice(result.message);
    if ((!before.stop && state.stop) || (state.wedge === 'placed' && before.wedge !== state.wedge)) {
      latchAt = now;
      sound('unlock');
    } else if ((!before.unlocked && state.unlocked) || (!previous.exposed && derived.exposed) ||
               (!previous.catchVisible && derived.catchVisible) || (!previous.nightOpen && derived.nightOpen)) {
      sound('click');
    } else if (!previous.loose && derived.loose) {
      sound('fracture');
    } else if (beatCount(derived) > beatCount(previous)) {
      latchAt = now;
      sound('click');
    }
    const blocked = action.value !== undefined && action.value >= .02 && !derived.solved && (
      (action.id === 'door' && (!state.unlocked || !derived.catchVisible)) ||
      (action.id === 'apple' && !state.stop && action.value > .355) ||
      (action.id === 'ice' && (!derived.loose || (!derived.calm && action.value >= .65))) ||
      (action.id === 'latch' && derived.latchVisible) ||
      (action.id === 'time' && !derived.dayOpen && state.time <= .2)
    );
    if (blocked && now - nudgeAt > 320) {
      nudgeAt = now;
      sound('blocked');
    }
    if (derived.solved && !previous.solved) finish(now);
    if (changed || blocked || (action.id === 'latch' || action.id === 'catch')) queuePaint();
  }

  function nextCue() {
    switch (level) {
      case 0:
        if (!derived.catchVisible) return ['nest', 'right'];
        if (!state.unlocked) return ['catch', 'down'];
        if (!derived.birdFree) return ['bird-door', 'left'];
        return ['bird', 'left'];
      case 1:
        if (state.stop || state.apple < .32) return ['left-apple', 'left'];
        if (!derived.latchVisible) return ['mirror', 'right'];
        return ['bird', 'place'];
      case 2:
        if (!derived.exposed) return ['frost-collar', 'up'];
        if (state.valve < .9) return ['valve', 'clockwise'];
        if (!derived.loose || derived.water < .6) return ['tilt', derived.refreeze > .3 ? 'left' : 'right'];
        return ['ice', 'left'];
      case 3:
        if (derived.gatesOpen) return ['ember', 'left'];
        if (state.wedge === 'placed') return ['sun', 'left'];
        if (derived.wedgeVisible || (state.wedge === 'held' && derived.nightOpen)) return ['wedge', 'place'];
        return ['sun', 'right'];
    }
  }
  const beatCount = d => (d.beats || []).filter(Boolean).length;

  function scheduleCue(delay = 3500) {
    clearTimeout(cueTimer);
    cue = null;
    if (derived.solved || drag) return;
    cueTimer = setTimeout(() => {
      cue = nextCue();
      queuePaint();
    }, delay);
  }

  function showHint(index) {
    hint = index;
    byId('hint').setAttribute('aria-expanded', String(hint >= 0));
    byId('hint').textContent = hint < 0 ? 'Hint' : 'Hide hint';
    const panel = byId('hint-card');
    panel.hidden = hint < 0;
    if (hint < 0) return;
    const hints = engine.meta[level].hint;
    byId('hint-index').textContent = `Hint ${hint + 1} of ${hints.length}`;
    byId('hint-text').textContent = hints[hint];
    byId('hint-next').disabled = hint >= hints.length - 1;
  }

  function releaseCapture() {
    if (drag && book.hasPointerCapture(drag.pointerId)) book.releasePointerCapture(drag.pointerId);
  }

  function load(index, reset = false, focusHeading = false) {
    releaseCapture();
    book.classList.remove('grabbing');
    drag = null;
    transient = {};
    nudgeAt = latchAt = solvedAt = -Infinity;
    level = index;
    reached.add(index);
    if (reset) states[index] = engine.initial(index);
    state = states[index];
    derived = engine.derive(level, state);
    const meta = engine.meta[level];
    byId('folio').textContent = scene.roman[level];
    byId('title').textContent = meta.title;
    byId('goal').textContent = meta.goal;
    byId('surface').innerHTML = scene.surface(level);
    byId('status').textContent = derived.solved ? 'Spread complete' : '';
    notice(derived.solved ? meta.finish : startCopy);
    syncChapterList();
    showHint(-1);
    scheduleCue(2800);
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
    if (drag || turn || derived.solved || event.button !== 0) return;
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
    book.classList.add('grabbing');
    scheduleCue();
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
    if (finished.moved && !derived.solved) {
      notice(byId('instruction').textContent, true);
    }
    scheduleCue(finished.moved ? 2750 : 1350);
    queuePaint();
  }

  function keyboard(event) {
    const target = event.target.closest('.handle');
    if (!target || derived.solved || drag) return;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const { id, value, axis, sign } = target.dataset;
    const activate = event.key === 'Enter' || event.key === ' ';
    if (id === 'wedge') {
      apply({ id, placed: state.wedge === 'held' });
    } else if (carriable.has(id)) {
      apply({ id, placed: true });
    } else if (id === 'tilt') {
      const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown' || activate;
      apply({ id, value: (Number(state.tilt) || 0) + (positive ? .1 : -.1) });
    } else if (['catch', 'ice', 'latch'].includes(id)) {
      apply({ id, value: 1 });
    } else {
      const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown';
      const factor = axis === 'rotate' ? 1 : Number(sign);
      const step = activate ? .15 : (positive ? 1 : -1) * factor * .125;
      const current = typeof state[id] === 'number' ? state[id] : Number(value);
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
    if (level !== 2 || derived.solved || drag || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest?.('input, textarea, select')) return;
    const key = event.key.toLowerCase();
    if (key !== 'q' && key !== 'e') return;
    event.preventDefault();
    apply({ id: 'tilt', value: (Number(state.tilt) || 0) + (key === 'e' ? .1 : -.1) });
    if (!derived.solved) notice(byId('instruction').textContent, true);
    queuePaint();
  });

  byId('chapters').addEventListener('click', event => {
    const target = event.target.closest('[data-level]');
    if (!target || Number(target.dataset.level) === level || !canOpen(Number(target.dataset.level))) return;
    sound('turn');
    load(Number(target.dataset.level));
  });
  byId('reset').addEventListener('click', () => load(level, true));
  byId('hint').addEventListener('click', () => showHint(hint < 0 ? 0 : -1));
  byId('hint-next').addEventListener('click', () => showHint(Math.min(hint + 1, engine.meta[level].hint.length - 1)));
  byId('next').addEventListener('click', () => {
    if (!derived.solved) return;
    sound('turn');
    if (level < 3) {
      const from = level;
      load(level + 1, false, true);
      turn = { from, to: level, start: performance.now(), keepsake: engine.meta[from].keepsake };
      queuePaint();
      return;
    }
    const unfinished = states.findIndex((_, i) => !isComplete(i));
    if (unfinished >= 0) load(unfinished, false, true);
    else {
      states.forEach((_, i) => { states[i] = engine.initial(i); });
      reached.clear();
      load(0, false, true);
    }
  });

  load(0);
  for (const name of ['reflection', 'flame-frost', 'empire', 'apple', 'nest', 'bird-flight']) {
    const asset = new Image();
    asset.src = `art/${name}.webp`;
  }
})();
