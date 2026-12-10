/**
 * BtpEngine — Between Two Pages puzzle rules (pure TypeScript, no Lens API).
 *
 * A line-for-line port of the browser storyboard's engine.js
 * (github.com/aribornstein/Between-Two-Pages). Same state shapes, thresholds, messages
 * and progression. Presentation-independent: the 3D spreads read derive() and send
 * actions through reduce(); nothing here knows about meshes, hands or the camera.
 * Tested outside Lens Studio by Tests/BtpEngine.test.ts (node --test).
 */

export type Level = 0 | 1 | 2 | 3;

export interface CagesState {
  nest: number;
  unlocked: boolean;
  door: number;
  bird: "caged" | "perched";
}
export interface ReflectionState {
  apple: number;
  mirror: number;
  stop: boolean;
  bird: "gutter" | "mirror";
}
export interface ElementsState {
  collar: number;
  valve: number;
  shard: "gutter" | "placed";
  aim: number;
  ice: boolean;
  icePull: number;
}
export interface TimeState {
  time: number;
  wedge: "hidden" | "held" | "placed";
  lamp: boolean;
}
export type SpreadState = CagesState | ReflectionState | ElementsState | TimeState;

/** A direct action: an absolute normalized value, or a carried object being moved/dropped. */
/** Every action id the four spreads accept (a typo is a compile error, not a silent no-op). */
export type BtpActionId =
  | "nest" | "catch" | "door" | "bird"
  | "mirror" | "shard" | "aim" | "apple"
  | "ember" | "ice" | "valve" | "latch"
  | "collar" | "time" | "wedge";

export interface BtpAction {
  id: BtpActionId;
  value?: number;
  placed?: boolean;
  dropped?: boolean;
}

export interface SpreadMeta {
  title: string;
  goal: string;
  /** The storyboard's three hints, kept as written (ported data); the page shows stepHint(). */
  hint: string[];
  finish: string;
  keepsake: "bird" | "shard" | "ember" | null;
}

export const clamp = (value: unknown): number => Math.max(0, Math.min(1, Number(value) || 0));

export const meta: SpreadMeta[] = [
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
      "The apples move together, but one is in the way of a face and the other is in the clear.",
      "Slide an apple left until it stops. Swing the small mirror panel to the right.",
      "Your hand cannot enter the mirror, but the bird can. Carry it into the glass, then slide either apple farther left.",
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
export const APPLE_STOP = appleStop;
const mirrorOpen = 0.78;
const collarSet = 0.7;
const iceLoose = 0.8;
const nightHour = 0.8;
const dayHour = 0.2;
const pipeShare = 0.55;
const beamShare = 0.45;
const aimTarget = 0.8;

/** How much of the flame the mirror shard throws onto the ice at a given angle. */
export const beamAt = (aim: number): number => clamp(1 - Math.max(0, Math.abs(aim - aimTarget) - 0.1) / 0.2);

export function initial(level: Level): SpreadState {
  switch (level) {
    case 0:
      return { nest: 0, unlocked: false, door: 0, bird: "caged" } as CagesState;
    case 1:
      return { apple: 0, mirror: 0, stop: false, bird: "gutter" } as ReflectionState;
    case 2:
      return { collar: 0, valve: 0, shard: "gutter", aim: 0.3, ice: false, icePull: 0 } as ElementsState;
    default:
      return { time: 0.5, wedge: "hidden", lamp: false } as TimeState;
  }
}

/** Everything visible is derived from state; the spreads never store their own copies. */
export interface Derived {
  beats: boolean[];
  solved: boolean;
  [key: string]: unknown;
}

export interface CagesDerived extends Derived {
  catchVisible: boolean;
  eggSafe: boolean;
  birdFree: boolean;
  perched: boolean;
}
export interface ReflectionDerived extends Derived {
  latchVisible: boolean;
  faceVisible: boolean;
  faceHidden: boolean;
  birdInMirror: boolean;
}
export interface ElementsDerived extends Derived {
  exposed: boolean;
  placed: boolean;
  pipe: number;
  beam: number;
  heat: number;
  frost: number;
  fire: number;
  crack: number;
  loose: boolean;
}
export interface TimeDerived extends Derived {
  nightOpen: boolean;
  dayOpen: boolean;
  gatesOpen: boolean;
  empire: boolean;
  wedgeVisible: boolean;
}

export function derive(level: Level, state: SpreadState): Derived {
  switch (level) {
    case 0: {
      const s = state as CagesState;
      const nestInside = s.nest >= nestIn;
      const birdFree = s.door >= 0.9;
      const eggSafe = birdFree && nestInside;
      const perched = s.bird === "perched";
      const beats = [nestInside || s.unlocked, s.unlocked, birdFree || perched, perched];
      const d: CagesDerived = { catchVisible: nestInside, eggSafe, birdFree, perched, beats, solved: eggSafe && perched };
      return d;
    }
    case 1: {
      const s = state as ReflectionState;
      const faceVisible = s.apple >= 0.9;
      const latchVisible = s.apple >= 0.32 && s.mirror >= mirrorOpen;
      const d: ReflectionDerived = {
        latchVisible,
        faceVisible,
        faceHidden: faceVisible,
        birdInMirror: s.bird === "mirror",
        beats: [s.apple >= 0.32 || s.stop, latchVisible || s.stop, s.stop, faceVisible && s.stop],
        solved: faceVisible && s.stop,
      };
      return d;
    }
    case 2: {
      const s = state as ElementsState;
      const exposed = s.collar >= collarSet;
      const pipe = exposed ? pipeShare * s.valve : 0;
      const placed = s.shard === "placed";
      const beam = placed ? beamAt(s.aim) : 0;
      const heat = clamp(pipe + beamShare * beam);
      const loose = heat >= iceLoose;
      const d: ElementsDerived = {
        exposed,
        placed,
        pipe,
        beam,
        heat,
        frost: s.ice ? 0 : 1 - 0.73 * heat,
        fire: s.ice ? 0 : Math.max(0.05, 1 - 0.28 * s.collar - 0.62 * heat),
        crack: clamp((heat - 0.12) / 0.68),
        loose,
        beats: [exposed, placed, beam >= 0.5, loose || s.ice],
        solved: s.ice,
      };
      return d;
    }
    default: {
      const s = state as TimeState;
      const wedged = s.wedge === "placed";
      const nightOpen = s.time >= nightHour || wedged;
      const dayOpen = s.time <= dayHour && wedged;
      const gatesOpen = nightOpen && dayOpen;
      // The Empire of Light: a lamp lit at night is ordinary; lit under a daylight sky it is impossible.
      const empire = s.lamp && s.time <= 0.5;
      const d: TimeDerived = {
        nightOpen,
        dayOpen,
        gatesOpen,
        empire,
        wedgeVisible: s.time >= nightHour && s.wedge === "hidden",
        beats: [s.wedge !== "hidden", wedged, gatesOpen, s.lamp],
        solved: gatesOpen && s.lamp,
      };
      return d;
    }
  }
}

function changeCages(state: CagesState, derived: CagesDerived, id: string, v: number): string {
  switch (id) {
    case "nest":
      if (state.door > doorLimit) return "The door holds the nest in place.";
      state.nest = v;
      if (state.nest >= nestIn && !state.unlocked) return "The perch has exposed a brass catch.";
      return "The perch follows the nest.";
    case "catch":
      if (!derived.catchVisible) return "The perch still covers the catch.";
      if (v < 0.65) return "";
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

function moveBird(state: CagesState, derived: CagesDerived, action: BtpAction): string {
  if (!derived.birdFree) return "The bird presses against the bars.";
  if (action.placed) {
    state.bird = "perched";
    return "The bird crosses the spine and settles over the egg.";
  }
  if (action.dropped) return "The bird flutters back to its own cage.";
  return "The bird rides on your hand.";
}

function changeReflection(state: ReflectionState, derived: ReflectionDerived, id: string, v: number): string {
  switch (id) {
    case "apple":
      state.apple = state.stop ? v : Math.min(v, appleStop);
      if (v > appleStop && !state.stop) return "The apple has struck the brass stop.";
      return "The other apple follows.";
    case "mirror":
      state.mirror = v;
      if (state.stop) return "The reflected stop has already swung clear.";
      if (v >= mirrorOpen) {
        return state.apple >= 0.32 ? "The mirror shows the back of the stop." : "The reflected catch is behind the rail.";
      }
      return "The hinged pane is turning.";
    case "latch":
      if (!derived.latchVisible) return "The reflected stop is out of reach.";
      return "Your fingers meet glass. Only something that can live in a reflection will reach it.";
  }
  return "";
}

function moveReflectedBird(state: ReflectionState, derived: ReflectionDerived, action: BtpAction): string {
  if (state.bird === "mirror") return "";
  if (action.placed) {
    if (state.mirror < mirrorOpen) return "The bird meets the back of the hinged pane.";
    if (!derived.latchVisible) return "The bird’s reflection finds nothing to land on.";
    state.bird = "mirror";
    state.stop = true;
    return "The bird flies into the mirror. Its reflection lands on the stop, and the real stop swings clear.";
  }
  if (action.dropped) return "The bird returns to the spine.";
  return "The bird rides on your hand.";
}

function changeElements(state: ElementsState, derived: ElementsDerived, id: string, v: number): string {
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
      const after = derive(2, state) as ElementsDerived;
      if (after.loose) return "The ice has split. The casing can move.";
      if (v >= 0.95 && !after.placed) return "The baluster carries all it can. The ice is cracked, but it holds.";
      return v >= 0.12 ? "Heat crosses the spine. Fractures spread through the casing." : "Warmth enters the channel.";
    }
    case "aim": {
      if (!derived.placed) return "";
      state.aim = v;
      const after = derive(2, state) as ElementsDerived;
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

function moveShard(state: ElementsState, derived: ElementsDerived, action: BtpAction): string {
  if (derived.placed) return "";
  if (action.placed) {
    state.shard = "placed";
    return "The shard settles on the baluster. It holds a piece of fire.";
  }
  if (action.dropped) return "The shard slips back into the fold.";
  return "The shard shows the other page.";
}

function changeTime(state: TimeState, derived: TimeDerived, action: BtpAction, v: number): string {
  if (action.id === "ember") {
    if (state.lamp) return "";
    if (!action.placed) return action.dropped ? "The ember sinks back into the fold." : "The ember is warm in your hand.";
    state.lamp = true;
    return (derive(3, state) as TimeDerived).empire
      ? "The lamp lights under a daylight sky. Night pools around it."
      : "The lamp lights. At night, that seems ordinary.";
  }
  if (action.id === "time") {
    state.time = v;
    if (state.wedge === "held" && v < nightHour) return "The wedge has traveled with you. The night gate has closed.";
    if (state.wedge === "placed" && (derive(3, state) as TimeDerived).gatesOpen && !state.lamp) {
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

export interface ReduceResult {
  state: SpreadState;
  message: string;
}

export function reduce(level: Level, previous: SpreadState, action: BtpAction): ReduceResult {
  const state = { ...previous } as SpreadState;
  const derived = derive(level, state);
  if (derived.solved) return { state, message: "" };
  const v = clamp(action.value);
  let message = "";
  switch (level) {
    case 0:
      message =
        action.id === "bird"
          ? moveBird(state as CagesState, derived as CagesDerived, action)
          : changeCages(state as CagesState, derived as CagesDerived, action.id, v);
      break;
    case 1:
      message =
        action.id === "bird"
          ? moveReflectedBird(state as ReflectionState, derived as ReflectionDerived, action)
          : changeReflection(state as ReflectionState, derived as ReflectionDerived, action.id, v);
      break;
    case 2:
      message =
        action.id === "shard"
          ? moveShard(state as ElementsState, derived as ElementsDerived, action)
          : changeElements(state as ElementsState, derived as ElementsDerived, action.id, v);
      break;
    default:
      message = changeTime(state as TimeState, derived as TimeDerived, action, v);
      break;
  }
  // A fracture that heals closes any partial pull on the casing.
  if (level === 2 && !(derive(2, state) as ElementsDerived).loose) (state as ElementsState).icePull = 0;
  return { state, message };
}

/** Book-level progression: a spread opens once the one before it is solved. */
export const solvedAll = (states: SpreadState[]): boolean[] => states.map((s, i) => derive(i as Level, s).solved);

export function unlocked(states: SpreadState[], level: Level): boolean {
  return level === 0 || derive((level - 1) as Level, states[level - 1]).solved;
}

/** The keepsake a spread arrives with (the previous spread's). */
export function carried(level: Level): SpreadMeta["keepsake"] {
  return level === 0 ? null : meta[level - 1].keepsake;
}

// ---------------------------------------------------------------------------------------------
// Feedback rules from the storyboard's game.js (kept beside the rules so every view agrees).

/** game.js `blocked`: the push is refused by the mechanism (shake + dull rattle). */
export function blocked(level: Level, state: SpreadState, derived: Derived, action: BtpAction): boolean {
  if (action.value === undefined || action.value < 0.02 || derived.solved) return false;
  const s = state as any;
  const d = derived as any;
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
    default:
      return false;
  }
}

export type BtpSound = "unlock" | "click" | "fracture" | "beat" | null;

/** game.js sound choice for a state change (the solve chime is handled separately). */
export function soundFor(before: SpreadState, after: SpreadState, prev: Derived, next: Derived): BtpSound {
  const b = before as any;
  const a = after as any;
  const p = prev as any;
  const n = next as any;
  if ((!b.stop && a.stop) || (a.wedge === "placed" && b.wedge !== a.wedge)) return "unlock";
  if ((!b.unlocked && a.unlocked) || (!p.exposed && n.exposed) || (!p.catchVisible && n.catchVisible) ||
      (!p.nightOpen && n.nightOpen)) return "click";
  if (!p.loose && n.loose) return "fracture";
  const count = (d: Derived) => d.beats.filter((x) => x).length;
  if (count(next) > count(prev)) return "beat";
  return null;
}

/**
 * One short hint per step, naming one gesture and its target. Keyed by the step's cue (the
 * object to try next) so the hint, the cue ring and the ghost always agree. The storyboard's
 * three-per-spread hints (meta[].hint) stay as written; these replace them on the page.
 */
export function stepHint(level: Level, state: SpreadState, derived: Derived): string {
  const cue = nextCue(level, state, derived);
  if (!cue) return "";
  const s = state as any;
  const d = derived as any;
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
      return "Push the small mirror pane to the right. It swings open.";
    case "1:bird":
      return "Your hand cannot enter the mirror, but the bird can. Carry it into the glowing ring on the glass.";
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
      return "The ice has split. Pull the casing left.";
    case "3:sun":
      return s.wedge === "placed" ? "The wedge holds the night gate. Slide the sun back to the left." : "Slide the sun right to bring the night.";
    case "3:wedge":
      return "A wedge waits behind the night gate. Carry it to the glowing ring at the night gate's foot.";
    case "3:ember":
      return "Both gates are open. Carry the ember to the lamp on the day page.";
    default:
      return "";
  }
}

/** game.js `nextCue`: the one object (and the storyboard direction) the player should try next. */
export function nextCue(level: Level, state: SpreadState, derived: Derived): [string, string] | null {
  if (derived.solved) return null;
  const s = state as any;
  const d = derived as any;
  switch (level) {
    case 0:
      if (!d.catchVisible) return ["nest", "right"];
      if (!s.unlocked) return ["catch", "down"];
      if (!d.birdFree) return ["bird-door", "left"];
      return ["bird", "left"];
    case 1:
      if (s.stop || s.apple < 0.32) return ["left-apple", "left"];
      if (!d.latchVisible) return ["mirror", "right"];
      return ["bird", "place"];
    case 2:
      if (!d.exposed) return ["frost-collar", "up"];
      if (s.valve < 0.9) return ["valve", "clockwise"];
      if (!d.placed) return ["shard", "up"];
      // The AR shard is aimed by sliding it sideways (the storyboard turned it).
      if (!d.loose) return ["shard-aim", "sideways"];
      return ["ice", "left"];
    default:
      if (d.gatesOpen) return ["ember", "left"];
      if (s.wedge === "placed") return ["sun", "left"];
      if (d.wedgeVisible || (s.wedge === "held" && d.nightOpen)) return ["wedge", "place"];
      return ["sun", "right"];
  }
}
