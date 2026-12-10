/* Between Two Pages: presentation-independent puzzle rules. */
(function expose(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BTP = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function rules() {
  'use strict';

  const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
  const meta = [
    {
      title: 'Elective Affinities',
      goal: 'Shelter the egg. Free the bird. Bring them together.',
      hint: [
        'The nest and the perch travel together.',
        'Slide the nest all the way inside the open cage, pull the brass catch, then swing either cage door.',
        'The freed bird waits on its cage. Carry it across the spine to the egg’s cage.'
      ],
      finish: 'The bird keeps watch over the egg. It will follow you into the next page.',
      keepsake: 'bird'
    },
    {
      title: 'The Treachery of Reflection',
      goal: 'Reveal the left face. Conceal the right.',
      hint: [
        'The apples move together, but one is in the way of a face and the other is in the clear.',
        'Slide an apple left until it stops. Swing the small mirror panel to the right.',
        'Your hand cannot enter the mirror, but the bird can. Carry it into the glass, then slide either apple farther left.'
      ],
      finish: 'One man is revealed. The bird flies out of the mirror with a piece of it.',
      keepsake: 'shard'
    },
    {
      title: 'Flame and Frost',
      goal: 'Free both figures from the elements.',
      hint: [
        'Both figures are holding the same baluster.',
        'Slide a collar to open the valve. The baluster alone cannot carry enough heat.',
        'Set the mirror shard on the baluster and turn it until it throws the fire onto the ice. Then pull the casing left.'
      ],
      finish: 'The ice lets go. One ember stays lit inside the shard.',
      keepsake: 'ember'
    },
    {
      title: 'The Empire of Time',
      goal: 'Open both gates. Then bring night into the day.',
      hint: [
        'One gate opens later. The other needs an earlier hour. Look low on the night path.',
        'Set the wedge at the right gate’s brass outline, then bring the sun back to the left.',
        'Carry the ember to the lamp on the day page.'
      ],
      finish: 'Night under a daylight sky. The bird leaves the book.',
      keepsake: null
    }
  ];

  const nestIn = .82;
  const doorLimit = .35;
  const appleStop = .35;
  const mirrorOpen = .78;
  const collarSet = .7;
  const iceLoose = .8;
  const nightHour = .8;
  const dayHour = .2;
  const pipeShare = .55;
  const beamShare = .45;
  const aimTarget = .8;

  // How much of the flame the mirror shard throws onto the ice at a given angle.
  const beamAt = aim => clamp(1 - Math.max(0, Math.abs(aim - aimTarget) - .1) / .2);

  function initial(level) {
    return [
      { nest: 0, unlocked: false, door: 0, bird: 'caged' },
      { apple: 0, mirror: 0, stop: false, bird: 'gutter' },
      { collar: 0, valve: 0, shard: 'gutter', aim: .3, ice: false, icePull: 0 },
      { time: .5, wedge: 'hidden', lamp: false }
    ][level];
  }

  function derive(level, state) {
    switch (level) {
      case 0: {
        const nestInside = state.nest >= nestIn;
        const birdFree = state.door >= .9;
        const eggSafe = birdFree && nestInside;
        const perched = state.bird === 'perched';
        const beats = [nestInside || state.unlocked, state.unlocked, birdFree || perched, perched];
        return { catchVisible: nestInside, eggSafe, birdFree, perched, beats, solved: eggSafe && perched };
      }
      case 1: {
        const faceVisible = state.apple >= .9;
        const latchVisible = state.apple >= .32 && state.mirror >= mirrorOpen;
        return {
          latchVisible,
          faceVisible,
          faceHidden: faceVisible,
          birdInMirror: state.bird === 'mirror',
          beats: [state.apple >= .32 || state.stop, latchVisible || state.stop, state.stop, faceVisible && state.stop],
          solved: faceVisible && state.stop
        };
      }
      case 2: {
        const exposed = state.collar >= collarSet;
        const pipe = exposed ? pipeShare * state.valve : 0;
        const placed = state.shard === 'placed';
        const beam = placed ? beamAt(state.aim) : 0;
        const heat = clamp(pipe + beamShare * beam);
        const loose = heat >= iceLoose;
        const crack = clamp((heat - .12) / .68);
        return {
          exposed,
          placed,
          pipe,
          // Share of the baluster channel in use (0..1): drives the heat stream between the pages.
          flow: pipe / pipeShare,
          beam,
          heat,
          frost: state.ice ? 0 : 1 - .73 * heat,
          fire: state.ice ? 0 : Math.max(.05, 1 - .28 * state.collar - .62 * heat),
          crack,
          // Fracture stages 0..4 for staged crack art and feedback; 4 means the casing is loose.
          crackStage: loose ? 4 : Math.min(3, Math.floor(crack * 4)),
          loose,
          beats: [exposed, placed, beam >= .5, loose || state.ice],
          solved: state.ice
        };
      }
      case 3: {
        const wedged = state.wedge === 'placed';
        const nightOpen = state.time >= nightHour || wedged;
        const dayOpen = state.time <= dayHour && wedged;
        const gatesOpen = nightOpen && dayOpen;
        // The Empire of Light: a lamp lit at night is ordinary; lit under a daylight sky it is impossible.
        const empire = state.lamp && state.time <= .5;
        return {
          nightOpen,
          dayOpen,
          gatesOpen,
          empire,
          wedgeVisible: state.time >= nightHour && state.wedge === 'hidden',
          beats: [state.wedge !== 'hidden', wedged, gatesOpen, state.lamp],
          solved: gatesOpen && state.lamp
        };
      }
    }
  }

  function changeCages(state, derived, id, v) {
    switch (id) {
      case 'nest':
        if (state.door > doorLimit) return 'The door holds the nest in place.';
        state.nest = v;
        if (state.nest >= nestIn && !state.unlocked) return 'The perch has exposed a brass catch.';
        return 'The perch follows the nest.';
      case 'catch':
        if (!derived.catchVisible) return 'The perch still covers the catch.';
        if (v < .65) return '';
        state.unlocked = true;
        return 'Both doors are unlocked.';
      case 'door':
        if (!state.unlocked) return 'The brass catch is holding both doors.';
        state.door = derived.catchVisible ? v : Math.min(v, doorLimit);
        if (!derived.catchVisible && v > doorLimit) return 'The nest blocks the door. Slide it farther inside.';
        if (state.door >= .9 && state.bird === 'caged') return 'The bird steps out onto its cage and looks across the spine.';
        return 'One door opens as its twin closes.';
    }
    return '';
  }

  function moveBird(state, derived, action) {
    if (!derived.birdFree) return 'The bird presses against the bars.';
    if (action.placed) {
      state.bird = 'perched';
      return 'The bird crosses the spine and settles over the egg.';
    }
    if (action.dropped) return 'The bird flutters back to its own cage.';
    return 'The bird rides on your hand.';
  }

  function changeReflection(state, derived, id, v) {
    switch (id) {
      case 'apple':
        state.apple = state.stop ? v : Math.min(v, appleStop);
        if (v > appleStop && !state.stop) return 'The apple has struck the brass stop.';
        return 'The other apple follows.';
      case 'mirror':
        state.mirror = v;
        if (state.stop) return 'The reflected stop has already swung clear.';
        if (v >= mirrorOpen) {
          return state.apple >= .32 ? 'The mirror shows the back of the stop.' : 'The reflected catch is behind the rail.';
        }
        return 'The hinged pane is turning.';
      case 'latch':
        if (!derived.latchVisible) return 'The reflected stop is out of reach.';
        return 'Your fingers meet glass. Only something that can live in a reflection will reach it.';
    }
    return '';
  }

  function moveReflectedBird(state, derived, action) {
    if (state.bird === 'mirror') return '';
    if (action.placed) {
      if (state.mirror < mirrorOpen) return 'The bird meets the back of the hinged pane.';
      if (!derived.latchVisible) return 'The bird’s reflection finds nothing to land on.';
      state.bird = 'mirror';
      state.stop = true;
      return 'The bird flies into the mirror. Its reflection lands on the stop, and the real stop swings clear.';
    }
    if (action.dropped) return 'The bird returns to the spine.';
    return 'The bird rides on your hand.';
  }

  function changeElements(state, derived, id, v) {
    switch (id) {
      case 'collar':
        state.collar = v;
        if (v < collarSet) {
          state.valve = 0;
          state.icePull = 0;
          return 'The warm collar follows the cold one.';
        }
        return 'The collars have opened a channel for heat.';
      case 'valve': {
        if (!derived.exposed) return 'The fire still blocks the valve.';
        state.valve = v;
        const after = derive(2, state);
        if (after.loose) return 'The ice has split. The casing can move.';
        if (v >= .95 && !after.placed) return 'The baluster carries all it can. The ice is cracked, but it holds.';
        return v >= .12 ? 'Heat crosses the spine. Fractures spread through the casing.' : 'Warmth enters the channel.';
      }
      case 'aim': {
        if (!derived.placed) return '';
        state.aim = v;
        const after = derive(2, state);
        if (after.loose) return 'The ice has split. The casing can move.';
        if (after.beam >= .5) return 'The shard throws the fire across the spine onto the ice.';
        return 'Firelight slides across the frost.';
      }
      case 'ice':
        if (!derived.loose) return 'The ice is still bonded to the hand.';
        state.icePull = v;
        if (v < .65) return 'The cracked casing is coming loose.';
        state.ice = true;
        return 'The return channel is open.';
    }
    return '';
  }

  function moveShard(state, derived, action) {
    if (derived.placed) return '';
    if (action.placed) {
      state.shard = 'placed';
      return 'The shard settles on the baluster. It holds a piece of fire.';
    }
    if (action.dropped) return 'The shard slips back into the fold.';
    return 'The shard shows the other page.';
  }

  function changeTime(state, derived, action, v) {
    if (action.id === 'ember') {
      if (state.lamp) return '';
      if (!action.placed) return action.dropped ? 'The ember sinks back into the fold.' : 'The ember is warm in your hand.';
      state.lamp = true;
      return derive(3, state).empire
        ? 'The lamp lights under a daylight sky. Night pools around it.'
        : 'The lamp lights. At night, that seems ordinary.';
    }
    if (action.id === 'time') {
      state.time = v;
      if (state.wedge === 'held' && v < nightHour) return 'The wedge has traveled with you. The night gate has closed.';
      if (state.wedge === 'placed' && derive(3, state).gatesOpen && !state.lamp) return 'Both gates stand open, but each garden still keeps its own hour.';
      if (state.wedge === 'placed') return 'The wedge keeps the night gate open through time.';
      if (v >= nightHour) return 'The night gate opens. Something lies behind it.';
      if (v <= dayHour) return 'The day gate tries to open. The bolt holds it shut.';
      return 'One sky advances as the other turns back.';
    }
    if (action.id !== 'wedge' || (!derived.wedgeVisible && state.wedge !== 'held')) return '';
    if (action.placed && derived.nightOpen) {
      state.wedge = 'placed';
      return 'The wedge props the night gate open and draws back the daylight bolt.';
    }
    state.wedge = 'held';
    if (action.placed) return 'The night gate has to be open to use the wedge.';
    if (action.dropped) return 'The wedge missed the gate foot and waits beside the path.';
    return 'The wedge is free of its original hour.';
  }

  function reduce(level, previous, action) {
    const state = { ...previous };
    const derived = derive(level, state);
    if (derived.solved) return { state, message: '' };
    const v = clamp(action.value);
    let message = '';
    switch (level) {
      case 0: message = action.id === 'bird' ? moveBird(state, derived, action) : changeCages(state, derived, action.id, v); break;
      case 1: message = action.id === 'bird' ? moveReflectedBird(state, derived, action) : changeReflection(state, derived, action.id, v); break;
      case 2: message = action.id === 'shard' ? moveShard(state, derived, action) : changeElements(state, derived, action.id, v); break;
      case 3: message = changeTime(state, derived, action, v); break;
    }
    // A fracture that heals closes any partial pull on the casing.
    if (level === 2 && !derive(2, state).loose) state.icePull = 0;
    return { state, message };
  }

  // Book-level progression: a spread opens once the one before it is solved,
  // and arrives with the previous spread's keepsake.
  const solvedAll = states => states.map((s, i) => derive(i, s).solved);
  function unlocked(states, level) {
    return level === 0 || derive(level - 1, states[level - 1]).solved;
  }
  function carried(level) {
    return level === 0 ? null : meta[level - 1].keepsake;
  }

  return { meta, initial, derive, reduce, clamp, beamAt, unlocked, carried, solvedAll };
});
