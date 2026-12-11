/* Between Two Pages: presentation-independent puzzle rules (five spreads, I-V).
 * Mirrors Assets/BookPages/Scripts/Btp/BtpEngine.ts: same state shapes, thresholds, messages.
 * Spread IV (index 3) is "The Weight of Smoke"; The Empire of Time is V (index 4).
 * UMD: module.exports (node --test), window.BTPEngine and window.BTP (storyboard/game.js). */
(function expose(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.BTPEngine = api; root.BTP = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function rules() {
  'use strict';

  // Spread II -> III keepsake payoff (BtpShardPayoff.ts). Resolved from shard-payoff.js: require() under
  // node, window.BTPShardPayoff in the browser when its <script> is loaded first. If neither is
  // available (e.g. Tests/reference/engine.cjs, a verbatim copy living elsewhere) the identical
  // constants below are used; Tests/BtpShardPayoff.test.ts locks all of them together.
  const payoff = (function resolvePayoff() {
    try { if (typeof require === 'function') return require('./shard-payoff.js'); } catch (e) { /* fall through */ }
    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.BTPShardPayoff) return g.BTPShardPayoff;
    const bonus = (has) => has
      ? { initialMelt: 0.12, freezeStartOffset: 0.15, heatMultiplier: 1.25, active: true }
      : { initialMelt: 0, freezeStartOffset: 0, heatMultiplier: 1, active: false };
    return { computeShardElementsBonus: bonus, applyShardHeat: (d, has) => d * bonus(has).heatMultiplier };
  })();
  const { applyShardHeat, computeShardElementsBonus } = payoff;


                                        

                               
                 
                      
                 
                              
   
                                    
                  
                   
                  
                              
   
                                  
                   
                  
                               
                
                 
                    
   
  /**
   * IV. The Weight of Smoke. `gravity` is the gilded mirror's stop, and the left room's gravity:
   * 0 normal (upright), 0.5 weightless (on its side), 1 reversed (upside down). The right room,
   * across the wall, always has the opposite (see otherSide): normal here is reversed there, and
   * weightless is weightless in both. `trainX` is where the floating train has been pushed
   * (0 = resting on the hearth); it lands where it is. The coal travels wagon -> grate: up the
   * stovepipe in the reversed right room, down the chimney in the normal left one.
   */
                               
                    
                   
                   
                            
                 
   
                              
                 
                                        
                  
   
                                                                                                  

  /** A direct action: an absolute normalized value, or a carried object being moved/dropped. */
  /** Every action id the four spreads accept (a typo is a compile error, not a silent no-op). */
                           
                                        
                                          
                                         
                                 
                                  

                              
                    
                   
                     
                      
   

                               
                  
                 
                                                                                                  
                   
                   
                                                
   

  const clamp = (value         )         => Math.max(0, Math.min(1, Number(value) || 0));

  const meta               = [
    {
      title: "Elective Affinities",
      goal: "Shelter the egg. Free the bird. Bring them together.",
      hint: [
        "The nest and the perch travel together.",
        "Slide the nest all the way inside the open cage, pull the brass catch, then swing either cage door.",
        "The freed bird waits on its cage. Carry it across the spine to the egg’s cage.",
      ],
      finish: "The bird keeps watch over the egg. It will follow you into the next page.",
      keepsake: "bird",
    },
    {
      title: "The Treachery of Reflection",
      goal: "Reveal the left face. Conceal the right.",
      hint: [
        "The apples move together, but one is in the way of a face and the other is in the clear. Slide one left until it stops.",
        "Turn the mirror. What it shows depends on where it points: the hat, the stop, the bird at the spine.",
        "Your hand cannot enter the mirror, but the bird lives in reflections. Find it with the mirror, then turn the mirror back to the stop.",
      ],
      finish: "One man is revealed. The bird flies out of the mirror with a piece of it.",
      keepsake: "shard",
    },
    {
      title: "Flame and Frost",
      goal: "Free both figures from the elements.",
      hint: [
        "Both figures are holding the same baluster.",
        "Slide a collar to open the valve. The baluster alone cannot carry enough heat.",
        "Set the mirror shard on the baluster and turn it until it throws the fire onto the ice. Then pull the casing left.",
      ],
      finish: "The ice lets go. One ember stays lit inside the shard.",
      keepsake: "ember",
    },
    {
      title: "The Weight of Smoke",
      goal: "Let the train arrive. Hold it level in both rooms.",
      hint: [
        "Wait for the train to stop. Then pinch the mirror's corner and twist it left: on its side, nothing weighs anything.",
        "Drag the floating train right, slowly, until the dashed line turns gold. Then pinch the wagon's lid and lift it open.",
        "Twist the mirror on to reversed, then back to upright, then fly the dove onto the grate.",
      ],
      finish: "The train hangs still and the clock ticks again. The ember rides the smoke into the next page.",
      keepsake: "ember",
    },
    {
      title: "The Empire of Time",
      goal: "Open both gates. Then bring night into the day.",
      hint: [
        "One gate opens later. The other needs an earlier hour. Look low on the night path.",
        "Set the wedge at the right gate’s brass outline, then bring the sun back to the left.",
        "Carry the ember to the lamp on the day page.",
      ],
      finish: "Night under a daylight sky. The bird leaves the book.",
      keepsake: null,
    },
  ];

  const nestIn = 0.82;
  const doorLimit = 0.35;
  const appleStop = 0.35;
  /** Where the apple halts until the stop swings clear (the AR slide has a detent there). */
  const APPLE_STOP = appleStop;
  /** The things the aimed mirror can show, and the angle (0 shut .. 1) at which it shows each:
   *  the bowler first, the brass stop next, the bird at the spine at the far end of the swing. */
                                                         
  const MIRROR_SIGHTS                                       = [
    { sight: "bowler", at: 0.3 },
    { sight: "stop", at: 0.6 },
    { sight: "gutter", at: 0.92 },
  ];
  /** How far either side of its angle the mirror still shows a thing. */
  const MIRROR_WITHIN = 0.07;
  const mirrorAt = (sight             )         => MIRROR_SIGHTS.find((m) => m.sight === sight) .at;
  const mirrorSight = (v        )                     => {
    for (const m of MIRROR_SIGHTS) if (Math.abs(v - m.at) <= MIRROR_WITHIN) return m.sight;
    return null;
  };
  /** The apple has reached the stop (the catch on its back shows in a mirror aimed at it). */
  const appleAtStop = 0.32;
  const collarSet = 0.7;
  const iceLoose = 0.8;
  const nightHour = 0.8;
  const dayHour = 0.2;
  const pipeShare = 0.55;
  const beamShare = 0.45;
  const aimTarget = 0.8;
  /** Spread II -> III: the carried shard also warms the pipe a little (never enough to free the ice
   *  alone: pipe + warmth tops out at 0.6, below iceLoose). */
  const pipeWarmthShare = 0.05;
  /** Spread V: the sun's zenith is the middle of the day; harmony holds within this half-width,
   *  widened slightly by the carried dove (IV -> V keepsake). */
  const ZENITH_AT = 0.5;
  const ZENITH_HALF = 0.1;
  const DOVE_ZENITH_BONUS = 0.04;
  /** The gilded mirror's three stops, in the order one tap each turns it. */
  const GRAVITY_NORMAL = 0;
  const GRAVITY_WEIGHTLESS = 0.5;
  const GRAVITY_REVERSED = 1;
  const nextGravity = (g        )         =>
    g === GRAVITY_NORMAL ? GRAVITY_WEIGHTLESS : g === GRAVITY_WEIGHTLESS ? GRAVITY_REVERSED : GRAVITY_NORMAL;
  /** A twisted mirror settles on the nearest stop. */
  const nearestGravity = (v        )         =>
    v < 0.25 ? GRAVITY_NORMAL : v < 0.75 ? GRAVITY_WEIGHTLESS : GRAVITY_REVERSED;
  /** The right room's gravity for the left room's `g`: the opposite, and weightless stays weightless. */
  const otherSide = (g        )         => (g === GRAVITY_WEIGHTLESS ? g : GRAVITY_REVERSED - g);
  const gravityName = (g        )         =>
    g === GRAVITY_WEIGHTLESS ? "Weightless" : g === GRAVITY_REVERSED ? "Reversed" : "Gravity normal";
  /** The coal wagon's hatch is under the stovepipe's mouth while trainX is within ALIGN_HALF of this. */
  const TRAIN_ALIGN = 0.52;
  const ALIGN_HALF = 0.06;
  const hatchAligned = (x) => Math.abs(x - TRAIN_ALIGN) <= ALIGN_HALF;
  /** Detent for the train slide: a push within ALIGN_HALF of TRAIN_ALIGN snaps onto it. */
  const TRAIN_SNAPS = [{ to: TRAIN_ALIGN, within: ALIGN_HALF }];

  /** How much of the flame the mirror shard throws onto the ice at a given angle. */
  const beamAt = (aim        )         => clamp(1 - Math.max(0, Math.abs(aim - aimTarget) - 0.1) / 0.2);

  /** A spread's starting state. `hasKeepsake`: the spread arrives with the previous spread's keepsake (III: mirror shard,
   *  IV: ember, V: dove). */
  function initial(level       , hasKeepsake = false)              {
    switch (level) {
      case 0:
        return { nest: 0, unlocked: false, door: 0, bird: "caged" }              ;
      case 1:
        return { apple: 0, mirror: 0, stop: false, bird: "gutter" }                   ;
      case 2:
        return { collar: 0, valve: 0, shard: "gutter", aim: 0.3, ice: false, icePull: 0, shardCarried: hasKeepsake }                 ;
      case 3:
        return { gravity: GRAVITY_NORMAL, trainX: 0, hatch: false, coal: "wagon", lit: false, emberCarried: hasKeepsake }              ;
      default:
        return { time: 0.5, wedge: "hidden", lamp: false, doveCarried: hasKeepsake }             ;
    }
  }

  /** Everything visible is derived from state; the spreads never store their own copies. */
                            
                     
                    
                           
   

                                                 
                          
                     
                      
                     
   
                                                      
                                                                                          
                            
                          
                         
                        
                          
   
                                                    
                     
                    
                 
                 
                 
                  
                 
                  
                   
   
                                                 
                        
                      
                                                                                         
                     
                                                                                      
                       
                                                                
                          
                                                                         
                  
   
                                                
                       
                     
                       
                    
                          
   

  function derive(level       , state             )          {
    switch (level) {
      case 0: {
        const s = state              ;
        const nestInside = s.nest >= nestIn;
        const birdFree = s.door >= 0.9;
        const eggSafe = birdFree && nestInside;
        const perched = s.bird === "perched";
        const beats = [nestInside || s.unlocked, s.unlocked, birdFree || perched, perched];
        const d               = { catchVisible: nestInside, eggSafe, birdFree, perched, beats, solved: eggSafe && perched };
        return d;
      }
      case 1: {
        const s = state                   ;
        const faceVisible = s.apple >= 0.9;
        const aim = mirrorSight(s.mirror);
        const latchVisible = !s.stop && s.apple >= appleAtStop && aim === "stop";
        const d                    = {
          aim,
          latchVisible,
          faceVisible,
          faceHidden: faceVisible,
          birdInMirror: s.bird === "mirror",
          beats: [s.apple >= appleAtStop || s.stop, s.bird === "mirror", s.stop, faceVisible && s.stop],
          solved: faceVisible && s.stop,
        };
        return d;
      }
      case 2: {
        const s = state                 ;
        const exposed = s.collar >= collarSet;
        const pipe = exposed ? pipeShare * s.valve : 0;
        const placed = s.shard === "placed";
        const beam = placed ? beamAt(s.aim) : 0;
        // The carried shard (II's keepsake) throws warm sunlight with the fire: its beam carries more
        // heat (applyShardHeat), so less valve or a rougher aim lets the ice go. The pipe alone never does.
        const shardBonus = s.shardCarried === true;
        const pipeWarmth = shardBonus && exposed ? pipeWarmthShare * s.valve : 0;
        const heat = clamp(pipe + pipeWarmth + applyShardHeat(beamShare * beam, shardBonus));
        const loose = heat >= iceLoose;
        const d                  = {
          exposed,
          placed,
          pipe,
          beam,
          heat,
          frost: s.ice ? 0 : Math.max(0, 1 - 0.73 * heat - computeShardElementsBonus(shardBonus).initialMelt),
          fire: s.ice ? 0 : Math.max(0.05, 1 - 0.28 * s.collar - 0.62 * heat),
          crack: clamp((heat - 0.12) / 0.68),
          loose,
          beats: [exposed, placed, beam >= 0.5, loose || s.ice],
          solved: s.ice,
          shardBonus,
          pipeWarmth,
        };
        return d;
      }
      case 3: {
        const s = state              ;
        const weightless = s.gravity === GRAVITY_WEIGHTLESS;
        const d               = {
          weightless,
          reversed: s.gravity === GRAVITY_REVERSED,
          aligned: hatchAligned(s.trainX),
          trainFree: weightless && !s.hatch && s.coal === "wagon",
          mirrorLocked: s.coal === "grate",
          held: s.lit,
          emberBonus: s.emberCarried === true,
          beats: [hatchAligned(s.trainX) || s.hatch || s.coal !== "wagon", s.hatch || s.coal !== "wagon", s.coal === "grate", s.lit],
          solved: s.lit,
        };
        return d;
      }
      default: {
        const s = state             ;
        const wedged = s.wedge === "placed";
        const nightOpen = s.time >= nightHour || wedged;
        const dayOpen = s.time <= dayHour && wedged;
        const gatesOpen = nightOpen && dayOpen;
        // The Empire of Light: a lamp lit at night is ordinary; lit under a daylight sky it is impossible.
        const empire = s.lamp && s.time <= 0.5;
        const doveBonus = s.doveCarried === true;
        const zenithHalf = ZENITH_HALF + (doveBonus ? DOVE_ZENITH_BONUS : 0);
        const d              = {
          nightOpen,
          dayOpen,
          gatesOpen,
          empire,
          wedgeVisible: s.time >= nightHour && s.wedge === "hidden",
          doveBonus,
          zenithHalf,
          zenithHarmony: Math.abs(s.time - ZENITH_AT) <= zenithHalf,
          beats: [s.wedge !== "hidden", wedged, gatesOpen, s.lamp],
          solved: gatesOpen && s.lamp,
        };
        return d;
      }
    }
  }

  function changeCages(state            , derived              , id        , v        )         {
    switch (id) {
      case "nest":
        if (state.door > doorLimit) return "The door holds the nest in place.";
        state.nest = v;
        if (state.nest >= nestIn && !state.unlocked) return "The perch has exposed a brass catch.";
        return "The perch follows the nest.";
      case "catch":
        if (!derived.catchVisible) return "The perch still covers the catch.";
        if (v < 0.65) return "Pull the brass catch all the way toward you.";
        state.unlocked = true;
        return "Both doors are unlocked.";
      case "door":
        if (!state.unlocked) return "The brass catch is holding both doors.";
        state.door = derived.catchVisible ? v : Math.min(v, doorLimit);
        if (!derived.catchVisible && v > doorLimit) return "The nest blocks the door. Slide it farther inside.";
        if (state.door >= 0.9 && state.bird === "caged") return "The bird steps out onto its cage and looks across the spine.";
        return "One door opens as its twin closes.";
    }
    return "";
  }

  function moveBird(state            , derived              , action           )         {
    if (!derived.birdFree) return "The bird presses against the bars.";
    if (action.placed) {
      state.bird = "perched";
      return "The bird crosses the spine and settles over the egg.";
    }
    if (action.dropped) return "The bird flutters back to its own cage.";
    return "The bird rides on your hand.";
  }

  /** The bird in the glass lands on the reflected stop once the mirror shows its catch. */
  function landBird(state                 )         {
    if (state.stop || state.bird !== "mirror" || mirrorSight(state.mirror) !== "stop") return "";
    if (state.apple < appleAtStop) return "The bird’s reflection finds nothing to land on: the catch is hidden behind the rail.";
    state.stop = true;
    return "The bird’s reflection lands on the stop, and the real stop swings clear.";
  }

  function changeReflection(state                 , derived                   , id        , v        )         {
    switch (id) {
      case "apple": {
        state.apple = state.stop ? v : Math.min(v, appleStop);
        const landed = landBird(state);
        if (landed) return landed;
        if (v > appleStop && !state.stop) return "The apple has struck the brass stop.";
        return "The other apple follows.";
      }
      case "mirror": {
        state.mirror = clamp(v);
        if (state.stop) return "The reflected stop has already swung clear.";
        const sight = mirrorSight(state.mirror);
        if (sight === "gutter" && state.bird === "gutter") {
          state.bird = "mirror";
          return "The mirror finds the bird at the spine. It sees itself in the glass and flies in.";
        }
        const landed = landBird(state);
        if (landed) return landed;
        if (sight === "stop") {
          return state.apple >= appleAtStop ? "The mirror shows the back of the stop, and a catch on it." : "The mirror finds the stop, but its catch is hidden behind the rail.";
        }
        if (sight === "bowler") return "The mirror shows a bowler hat, and no face beneath it.";
        if (sight === "gutter") return "The spine is empty in the glass.";
        return state.bird === "mirror" ? "The bird rides the reflection as the mirror turns." : "The mirror turns on its hinge.";
      }
      case "latch":
        if (!derived.latchVisible) return "The reflected stop is out of reach.";
        return "Your fingers meet glass. Only something that lives in a reflection can reach it.";
    }
    return "";
  }

  /** The bird is no longer carried: it goes where the mirror looks. */
  function moveReflectedBird(state                 , _derived                   , _action           )         {
    if (state.bird === "mirror") return "";
    return "The bird will not leave the spine for a hand. It goes where a mirror looks.";
  }

  function changeElements(state               , derived                 , id        , v        )         {
    switch (id) {
      case "collar":
        state.collar = v;
        if (v < collarSet) {
          state.valve = 0;
          state.icePull = 0;
          return "The warm collar follows the cold one.";
        }
        return "The collars have opened a channel for heat.";
      case "valve": {
        if (!derived.exposed) return "The fire still blocks the valve.";
        state.valve = v;
        const after = derive(2, state)                   ;
        if (after.loose) return "The ice has split. The casing can move.";
        if (v >= 0.95 && !after.placed) return "The baluster carries all it can. The ice is cracked, but it holds.";
        return v >= 0.12 ? "Heat crosses the spine. Fractures spread through the casing." : "Warmth enters the channel.";
      }
      case "aim": {
        if (!derived.placed) return "";
        state.aim = v;
        const after = derive(2, state)                   ;
        if (after.loose) return "The ice has split. The casing can move.";
        if (after.beam >= 0.5) return "The shard throws the fire across the spine onto the ice.";
        return "Firelight slides across the frost.";
      }
      case "ice":
        if (!derived.loose) return "The ice is still bonded to the hand.";
        state.icePull = v;
        if (v < 0.65) return "The cracked casing is coming loose.";
        state.ice = true;
        return "The return channel is open.";
    }
    return "";
  }

  function moveShard(state               , derived                 , action           )         {
    if (derived.placed) return "";
    if (action.placed) {
      state.shard = "placed";
      return "The shard settles on the baluster. It holds a piece of fire.";
    }
    if (action.dropped) return "The shard slips back into the fold.";
    return "The shard shows the other page.";
  }

  /** Gravity changes to `g` here, and to its opposite across the wall (a tap or a twist). The
   *  train lands where it is: on the floor or the ceiling of whichever room it is in. */
  function setGravity(state            , derived              , g        )         {
    if (derived.mirrorLocked) return "The mirror will not turn. The coal has to stay in the grate.";
    if (g === state.gravity) return "";
    state.gravity = g;
    const name = gravityName(g);
    if (g === GRAVITY_WEIGHTLESS) return name + " in both rooms. The plumb lines drift loose and the train floats.";
    if (g === GRAVITY_REVERSED) {
      if (state.hatch && state.coal === "wagon") return name + ". Across the wall gravity is normal: the coal stays in the open wagon.";
      return name + ". Here everything falls to the ceiling; across the wall, to the floor.";
    }
    // Normal here, reversed across the wall: the coal falls up out of the wagon into the stovepipe,
    // crosses the spine, and in this room falls down the chimney into the grate.
    if (state.hatch && state.coal === "wagon") {
      state.coal = "grate";
      return name + ". Across the wall it is reversed: the coal falls up into the stovepipe, crosses the spine and drops into the grate.";
    }
    return name + ". Across the wall gravity is reversed.";
  }

  function pushTrain(state            , derived              , v        )         {
    if (!derived.weightless) return "The train is far too heavy to move.";
    if (!derived.trainFree) return "The open hatch has to stay under the stovepipe.";
    state.trainX = v;
    return hatchAligned(v) ? "The hatch is under the stovepipe." : "The train drifts across the room.";
  }

  function openHatch(state            , derived              )         {
    if (state.hatch) return "";
    if (!derived.weightless) return "The train rests on the hearth, far from the stovepipe.";
    if (!derived.aligned) return "The hatch is not under the stovepipe.";
    state.hatch = true;
    return "The hatch opens. Nothing pours: without gravity the coal just floats.";
  }

  function moveEmber(state            , action           )         {
    if (state.lit) return "";
    if (action.placed) {
      if (state.coal !== "grate") return "The grate is empty. There is nothing for the ember to light.";
      state.lit = true;
      return "The dove sets the ember on the coal and flies to the clock.";
    }
    if (action.dropped) return "The dove returns with the ember.";
    return "The dove carries the ember. Gravity cannot touch it.";
  }

  function changeTime(state           , derived             , action           , v        )         {
    if (action.id === "ember") {
      if (state.lamp) return "";
      if (!action.placed) return action.dropped ? "The ember sinks back into the fold." : "The ember is warm in your hand.";
      if (!derived.gatesOpen) return "The lamp stays dark. Both gates must stand open before the ember can light it.";
      state.lamp = true;
      return (derive(4, state)               ).empire
        ? "The lamp lights under a daylight sky. Night pools around it."
        : "The lamp lights. At night, that seems ordinary.";
    }
    if (action.id === "time") {
      state.time = v;
      if (state.wedge === "held" && v < nightHour) return "The wedge has traveled with you. The night gate has closed.";
      if (state.wedge === "placed" && (derive(4, state)               ).gatesOpen && !state.lamp) {
        return "Both gates stand open, but each garden still keeps its own hour.";
      }
      if (state.wedge === "placed") return "The wedge keeps the night gate open through time.";
      if (v >= nightHour) return "The night gate opens. Something lies behind it.";
      if (v <= dayHour) return "The day gate tries to open. The bolt holds it shut.";
      return "One sky advances as the other turns back.";
    }
    if (action.id !== "wedge" || (!derived.wedgeVisible && state.wedge !== "held")) return "";
    if (action.placed && derived.nightOpen) {
      state.wedge = "placed";
      return "The wedge props the night gate open and draws back the daylight bolt.";
    }
    state.wedge = "held";
    if (action.placed) return "The night gate has to be open to use the wedge.";
    if (action.dropped) return "The wedge missed the gate foot and waits beside the path.";
    return "The wedge is free of its original hour.";
  }

                                 
                       
                    
   

  function reduce(level       , previous             , action           )               {
    const state = { ...previous }               ;
    const derived = derive(level, state);
    if (derived.solved) return { state, message: "" };
    const v = clamp(action.value);
    let message = "";
    switch (level) {
      case 0:
        message =
          action.id === "bird"
            ? moveBird(state              , derived                , action)
            : changeCages(state              , derived                , action.id, v);
        break;
      case 1:
        message =
          action.id === "bird"
            ? moveReflectedBird(state                   , derived                     , action)
            : changeReflection(state                   , derived                     , action.id, v);
        break;
      case 2:
        message =
          action.id === "shard"
            ? moveShard(state                 , derived                   , action)
            : changeElements(state                 , derived                   , action.id, v);
        break;
      case 3: {
        const ss = state              ;
        const sd = derived                ;
        if (action.id === "bird") message = moveEmber(ss, action);
        // A tap turns the mirror one stop; a twist settles it on the nearest stop.
        else if (action.id === "mirror") message = setGravity(ss, sd, nextGravity(ss.gravity));
        else if (action.id === "twist") message = setGravity(ss, sd, nearestGravity(v));
        else if (action.id === "train") message = pushTrain(ss, sd, v);
        // The lid is lifted by hand: it opens once it is raised past halfway.
        else if (action.id === "hatch") message = action.value !== undefined && action.value < 0.5 ? "" : openHatch(ss, sd);
        break;
      }
      default:
        message = changeTime(state             , derived               , action, v);
        break;
    }
    // A fracture that heals closes any partial pull on the casing.
    if (level === 2 && !(derive(2, state)                   ).loose) (state                 ).icePull = 0;
    return { state, message };
  }

  /** Book-level progression: a spread opens once the one before it is solved. */
  const solvedAll = (states               )            => states.map((s, i) => derive(i         , s).solved);

  function unlocked(states               , level       )          {
    return level === 0 || derive((level - 1)         , states[level - 1]).solved;
  }

  /**
   * Spread `level`'s state with the keepsake it arrives with applied: III carries II's mirror shard,
   * IV carries III's ember, V carries IV's dove, each once the previous spread is solved (a skipped
   * spread gives no bonus). Returns the same object when nothing changes.
   */
  function withKeepsake(states               , level       )              {
    const s = states[level];
    if (level < 2 || !s) return s;
    const has = !!states[level - 1] && derive((level - 1)         , states[level - 1]).solved;
    const k = level === 2 ? "shardCarried" : level === 3 ? "emberCarried" : "doveCarried";
    return s[k] === has ? s : ({ ...s, [k]: has });
  }

  /** The keepsake a spread arrives with (the previous spread's). */
  function carried(level       )                         {
    return level === 0 ? null : meta[level - 1].keepsake;
  }

  // ---------------------------------------------------------------------------------------------
  // Feedback rules from the storyboard's game.js (kept beside the rules so every view agrees).

  /** Beats earned in a derived state. */
  function beatCount(d         )         {
    let n = 0;
    for (const b of d.beats) if (b) n++;
    return n;
  }

  /**
   * Would letting a carried object go in its seat now be taken? A drop is taken when it earns a
   * beat (the wedge set in daylight is not: it falls back). The book lights the seat brass or
   * coral from this, and plays the matching sound on release.
   */
  function dropAccepted(level       , state             , id             )          {
    const r = reduce(level, state, { id, placed: true, dropped: true });
    return beatCount(derive(level, r.state)) > beatCount(derive(level, state));
  }

  /**
   * Whether an action would do something: the state changes and the mechanism does not refuse
   * it. A view's probe can be a working tap (spread IV's mirror and hatch) or a "not yet" (a
   * locked door); the controller tells them apart with this rather than by which view offered it.
   */
  function actionTakes(level       , state             , action           )          {
    const r = reduce(level, state, action);
    if (blocked(level, r.state, derive(level, r.state), action)) return false;
    return (Object.keys(r.state)                         ).some((k) => state[k] !== r.state[k]);
  }

  /** game.js `blocked`: the push is refused by the mechanism (shake + dull rattle). */
  function blocked(level       , state             , derived         , action           )          {
    if (level === 3) return blockedSmoke(state              , derived                , action);
    if (action.value === undefined || action.value < 0.02 || derived.solved) return false;
    const s = state       ;
    const d = derived       ;
    switch (action.id) {
      case "door":
        return level === 0 && (!s.unlocked || !d.catchVisible);
      case "apple":
        return !s.stop && action.value > 0.355;
      case "ice":
        return !d.loose;
      case "latch":
        return !!d.latchVisible;
      case "time":
        return !d.dayOpen && s.time <= 0.2;
      case "catch":
        return level === 0 && !s.unlocked && d.catchVisible && action.value < 0.65;
      default:
        return false;
    }
  }

  /** IV: taps (mirror, hatch) and pushes the mechanism refuses. */
  function blockedSmoke(s            , d              , action           )          {
    if (d.solved) return false;
    switch (action.id) {
      // (The mirror is not here: this runs on the state after the tap, where the tap that drops the
      // coal into the grate and a refused later tap look the same. Its message says why.)
      case "train":
        return !d.trainFree && action.value !== undefined && Math.abs(action.value - s.trainX) > 0.02;
      case "hatch":
        return !s.hatch && !(d.weightless && d.aligned);
      default:
        return false;
    }
  }

                                                                         

  /** game.js sound choice for a state change (the solve chime is handled separately). */
  function soundFor(before             , after             , prev         , next         )           {
    const b = before       ;
    const a = after       ;
    const p = prev       ;
    const n = next       ;
    if ((!b.stop && a.stop) || (a.wedge === "placed" && b.wedge !== a.wedge)) return "unlock";
    if ((!b.unlocked && a.unlocked) || (!p.exposed && n.exposed) || (!p.catchVisible && n.catchVisible) ||
        (!p.nightOpen && n.nightOpen)) return "click";
    if (!p.loose && n.loose) return "fracture";
    if (!b.hatch && a.hatch) return "unlock";
    if (b.gravity !== undefined && b.gravity !== a.gravity) return "click";
    const count = (d         ) => d.beats.filter((x) => x).length;
    if (count(next) > count(prev)) return "beat";
    return null;
  }

  /**
   * One short hint per step, naming one gesture and its target. Keyed by the step's cue (the
   * object to try next) so the hint, the cue ring and the ghost always agree. The storyboard's
   * three-per-spread hints (meta[].hint) stay as written; these replace them on the page.
   */
  function stepHint(level       , state             , derived         )         {
    const cue = nextCue(level, state, derived);
    if (!cue) return "";
    const s = state       ;
    const d = derived       ;
    switch (level + ":" + cue[0]) {
      case "0:nest":
        return "Slide the nest right, all the way into the open cage. The perch moves with it.";
      case "0:catch":
        return "The perch uncovered a brass catch. Pull it toward you.";
      case "0:bird-door":
        return "Swing a cage door open by its edge.";
      case "0:bird":
        return "Carry the bird across the spine to the glowing ring by the egg.";
      case "1:left-apple":
        return s.stop ? "The stop has swung clear. Slide an apple farther left." : "Slide an apple left until it stops.";
      case "1:mirror":
        return s.bird === "mirror"
          ? "The bird is in the glass and goes where the mirror looks. Turn the mirror back left, to the stop."
          : "Turn the mirror right, past the hat and the stop, until it finds the bird at the spine.";
      case "2:frost-collar":
        return "Lift the frost collar straight up the baluster.";
      case "2:valve":
        // No direction word: which way reads as clockwise depends on where the player stands, so
        // the hint points at the drawn arc (which turns the way the wheel does).
        return s.valve > 0.1 ? "Keep turning the valve wheel along the glowing arc to its end." : "Turn the valve wheel along the glowing arc.";
      case "2:shard":
        return "The baluster alone is not enough. Carry the mirror shard onto the glowing ring on the baluster.";
      case "2:shard-aim":
        return "Slide the shard sideways until its beam lands on the ice.";
      case "2:ice":
        return "The ice has split. Slide the casing left.";
      case "3:mirror":
        if (s.hatch && s.coal === "wagon")
          return s.gravity === GRAVITY_REVERSED
            ? "Twist the gilded mirror right, back to upright. Across the wall gravity turns over and pulls the coal up."
            : "Twist the gilded mirror left, on to reversed. Watch the coal in the open wagon.";
        return "Pinch the gilded mirror's corner and twist it left. It turns, and the weight goes out of both rooms.";
      case "3:train":
        return s.trainX > TRAIN_ALIGN
          ? "The wagon has passed the stovepipe. Slide the train back left until it sits under it."
          : "The train floats. Slide it right until the wagon sits under the stovepipe.";
      case "3:hatch":
        return "The wagon is under the stovepipe. Pinch its lid and lift it up.";
      case "3:bird":
        return "The coal is in the grate. Carry the dove to the fireplace to light it.";
      case "4:sun":
        return s.wedge === "placed" ? "The wedge holds the night gate. Slide the sun back to the left." : "Slide the sun right to bring the night.";
      case "4:wedge":
        return "A wedge waits behind the night gate. Carry it to the glowing ring at the night gate's foot.";
      case "4:ember":
        return "Both gates are open. Carry the ember to the lamp on the day page.";
      default:
        return "";
    }
  }

  /** game.js `nextCue`: the one object (and the storyboard direction) the player should try next. */
  function nextCue(level       , state             , derived         )                          {
    if (derived.solved) return null;
    const s = state       ;
    const d = derived       ;
    switch (level) {
      case 0:
        if (!d.catchVisible) return ["nest", "right"];
        if (!s.unlocked) return ["catch", "down"];
        if (!d.birdFree) return ["bird-door", "left"];
        return ["bird", "left"];
      case 1:
        if (s.stop || s.apple < appleAtStop) return ["left-apple", "left"];
        return s.bird === "mirror" ? ["mirror", "left"] : ["mirror", "right"];
      case 2:
        if (!d.exposed) return ["frost-collar", "up"];
        if (s.valve < 0.9) return ["valve", "clockwise"];
        if (!d.placed) return ["shard", "up"];
        // The AR shard is aimed by sliding it sideways (the storyboard turned it).
        if (!d.loose) return ["shard-aim", "sideways"];
        return ["ice", "left"];
      case 3:
        if (s.coal === "grate") return ["bird", "place"];
        // The mirror twists left toward reversed and right back toward upright, a stop at a time.
        if (s.hatch) return ["mirror", s.gravity === GRAVITY_REVERSED ? "right" : "left"];
        if (d.weightless && d.aligned) return ["hatch", "up"];
        if (d.weightless) return ["train", s.trainX > TRAIN_ALIGN ? "left" : "right"];
        return ["mirror", "left"];
      default:
        if (d.gatesOpen) return ["ember", "left"];
        if (s.wedge === "placed") return ["sun", "left"];
        if (d.wedgeVisible || (s.wedge === "held" && d.nightOpen)) return ["wedge", "place"];
        return ["sun", "right"];
    }
  }


  return { TRAIN_SNAPS, clamp, meta, APPLE_STOP, MIRROR_SIGHTS, MIRROR_WITHIN, mirrorAt, mirrorSight, GRAVITY_NORMAL, GRAVITY_WEIGHTLESS, GRAVITY_REVERSED, nextGravity, nearestGravity, otherSide, gravityName, TRAIN_ALIGN, ALIGN_HALF, ZENITH_AT, ZENITH_HALF, DOVE_ZENITH_BONUS, hatchAligned, beamAt, initial, derive, reduce, solvedAll, unlocked, withKeepsake, carried, dropAccepted, actionTakes, blocked, soundFor, stepHint, nextCue };
});
