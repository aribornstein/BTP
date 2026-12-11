/* Between Two Pages: Magritte losing conditions (pure sidecar; never touches engine state).
 * Mirrors the oracle spec: danger 0..1, warning at >= 0.5, fail at 1. Never timer-based.
 * UMD: module.exports (node --test) and window.BTPFailRules. */
(function expose(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BTPFailRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function failRules() {
  'use strict';

  const REASONS = ['egg_shattered', 'mirror_shattered', 'thermal_shatter', 'smoke_extinguished', 'paradox_collapse'];

  const META = {
    egg_shattered: {
      title: 'Elective Affinities',
      message: 'Ceci n’est pas un œuf. The cage closed before the nest was safe.',
      telegraph: 'The closing door presses against the shell...',
      retryLabel: 'Try spread again'
    },
    mirror_shattered: {
      title: 'The Treachery of Reflection',
      message: 'The mirror breaks into seven empty skies. Without a reflection, the stop stays real.',
      telegraph: 'The glass spiderwebs beneath your fingers. Reflections refuse force.',
      retryLabel: 'Try spread again'
    },
    thermal_shatter: {
      title: 'Flame and Frost',
      message: 'Fire and ice refused to share the ivory. The baluster snaps in two.',
      telegraph: 'Thermal shock splits the ivory baluster...',
      retryLabel: 'Try spread again'
    },
    smoke_extinguished: {
      title: 'The Weight of Smoke',
      message: 'The ember drowned in cold ash, and the clock froze at 12:43.',
      telegraph: 'Cold ash threatens the last ember...',
      retryLabel: 'Try spread again'
    },
    paradox_collapse: {
      title: 'The Empire of Time',
      message: 'Midnight swallowed the noon sky. Only one hour survived.',
      telegraph: 'The bolted hour resists—night and noon are tearing apart...',
      retryLabel: 'Try spread again'
    }
  };
  const SMOKE_TELEGRAPHS = {
    ember: 'Cold ash threatens the last ember...',
    train: 'The locomotive strains against the ceiling...'
  };

  const WARN_AT = 0.5;
  const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));

  function initialFailState() {
    return { danger: 0, strikes: 0, failed: false, failReason: null };
  }

  function failMeta(reason) {
    const m = META[reason];
    if (!m) return null;
    return { reason, title: m.title, message: m.message, telegraph: m.telegraph, retryLabel: m.retryLabel };
  }

  /** Is this action a reckless strike on the spread's fault? Returns a telegraph key or ''. */
  function strike(level, before, after, derived, action) {
    const id = action && action.id;
    const v = Number(action && action.value);
    const hasV = action && action.value !== undefined && !Number.isNaN(v);
    switch (level) {
      case 0:
        if (id !== 'door' || !hasV) return '';
        if (after.unlocked && v > 0.35 && !derived.catchVisible) return 'default';
        if (!before.unlocked && v >= 0.35) return 'default';
        return '';
      case 1:
        if (id === 'latch' && derived.latchVisible) return 'default';
        if (id === 'apple' && hasV && v > 0.55 && !before.stop) return 'default';
        return '';
      case 2:
        if (id === 'ice' && hasV && v >= 0.45 && !derived.loose && !(derived.calm)) return 'default';
        if ((id === 'aim' || id === 'shard') && derived.beam >= 0.85 && !derived.exposed) return 'default';
        if ((id === 'valve' || id === 'tilt' || id === 'aim') && (derived.refreeze || 0) >= 0.85) return 'default';
        return '';
      case 3:
        if (id === 'bird' && action.placed && after.coal !== 'grate') return 'ember';
        if (before.gravity === 0.5 && after.gravity === 1 && !after.hatch && !derived.aligned) return 'train';
        return '';
      case 4:
        // Debounced to the move into the bolted zone so one slide is one strike.
        if (id === 'time' && hasV && v <= 0.15 && !derived.dayOpen && before.time > 0.15) return 'default';
        if (id === 'wedge' && action.placed && !derived.nightOpen) return 'default';
        return '';
      default:
        return '';
    }
  }

  function dangerFor(level, strikes) {
    if (level === 3) return clamp01(strikes * 0.5);
    return strikes >= 3 ? 1 : clamp01(strikes * 0.35);
  }

  function evaluateFail(level, before, after, derivedAfter, action, prevFail, options) {
    const prev = Object.assign(initialFailState(), prevFail || {});
    const reason = REASONS[level] || null;
    const allow = !options || options.allowFail !== false;
    if (!reason) return { fail: prev, justFailed: false, warning: '', failMessage: '' };
    if (prev.failed) {
      return { fail: prev, justFailed: false, warning: '', failMessage: failMeta(prev.failReason || reason).message };
    }
    if (!allow || !before || !after || !derivedAfter) {
      return { fail: prev, justFailed: false, warning: '', failMessage: '' };
    }
    const kind = strike(level, before, after, derivedAfter, action || {});
    if (!kind) {
      const w = prev.danger >= WARN_AT ? META[reason].telegraph : '';
      return { fail: prev, justFailed: false, warning: w, failMessage: '' };
    }
    const strikes = prev.strikes + 1;
    const danger = dangerFor(level, strikes);
    const failed = danger >= 1;
    const fail = { danger, strikes, failed, failReason: failed ? reason : null };
    const telegraph = level === 3 ? SMOKE_TELEGRAPHS[kind] : META[reason].telegraph;
    return {
      fail,
      justFailed: failed,
      warning: !failed && danger >= WARN_AT ? telegraph : '',
      failMessage: failed ? META[reason].message : ''
    };
  }

  return { REASONS, initialFailState, failMeta, evaluateFail };
});
