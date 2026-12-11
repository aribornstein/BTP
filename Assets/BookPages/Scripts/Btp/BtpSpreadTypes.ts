/**
 * BtpSpreadTypes — shared contracts between the book controller (BtpBook) and a spread's
 * 3D view (e.g. BtpAffinities). Types only.
 */

import type { BtpBookFrame } from "./BtpBookFrame";
import type { BtpActionId, Derived, SpreadState } from "./BtpEngine";

interface HandleBase {
  /** Unique per handle (two handles may drive the same engine id, e.g. nest and perch). */
  key: string;
  /** Engine action id. */
  id: BtpActionId;
  /** Where the player grabs it (world). */
  grab: vec3;
  /** Grab radius (cm, world). */
  radiusCm: number;
  /** The gesture's own words for the tag beside it ("push right"), when the kind's default would mislead. */
  verb?: string;
  /** Current engine value the drag starts from. */
  value: number;
  /**
   * Picking weight: the pointer's distance is multiplied by this (default 1). Above 1 yields
   * to nearby handles, e.g. a perch knob while the catch hanging from it is the live step.
   */
  pickWeight?: number;
}

/** Motion along book x or y: `span` book units for a full 0..1, `sign` its direction. */
export interface BtpSlideHandle extends HandleBase {
  kind: "slide";
  /** Book x or y (span in book units), or z: straight up off the page (span in cm). */
  axis: "x" | "y" | "z";
  span: number;
  sign: number;
  /** Detents: once the value comes within `within` of a stop's `to` (from outside it), it snaps
   *  there and the drag ends, so the hand letting go cannot knock it off again. */
  snaps?: { to: number; within: number }[];
}

/** A door: a pull along the knob's swing around `hinge`, from `closedDir` toward `openDir`. */
export interface BtpHingeHandle extends HandleBase {
  kind: "hinge";
  hinge: vec3;
  closedDir: vec3;
  openDir: vec3;
  maxAngleRad: number;
  /** Handle openness 0..1 -> engine value, and back. */
  toEngine: (openness: number) => number;
  fromEngine: (value: number) => number;
}

/** An object carried by hand and dropped into a seat; `target` is the seat (world). */
export interface BtpCarryHandle extends HandleBase {
  kind: "carry";
  target: vec3;
  /** The seat stands upright facing the reader (in a mirror's glass), not flat on the page. */
  seatUpright?: boolean;
}

/**
 * A dial cranked around `center`: the hand circles the spin axis (by default straight down
 * into the page, so "clockwise" is as seen from above). `turnsPerUnit` full turns move the
 * value by 1; `sign` +1 = clockwise as seen looking along `axis`. The hand only counts once it
 * is `crankCm` / 2 or more off the axis, so it pinches the part and circles it.
 */
export interface BtpDialHandle extends HandleBase {
  kind: "dial";
  center: vec3;
  turnsPerUnit: number;
  sign: number;
  /** Spin axis (world, unit). Default: into the page (-normal). */
  axis?: vec3;
  /** Radius of the crank circle shown to the player (cm). */
  crankCm?: number;
}

export type BtpHandle = BtpSlideHandle | BtpHingeHandle | BtpCarryHandle | BtpDialHandle;
export type BtpHandleKind = BtpHandle["kind"];

/** What the controller tells the view about the live gesture. */
export interface BtpDragView {
  key: string;
  id: BtpActionId;
  moved: boolean;
  /** Pointer on the page (book x, y; z = height cm). */
  book: vec3;
  /** Carried object position (world), for carry handles. */
  carryWorld: vec3 | null;
  /** Live, unclamped value while sliding (for transient motion such as the catch pull). */
  transient: number;
}

export interface BtpSpreadView {
  /** Build (once) and pose for this frame; called again after the book is re-framed. */
  place(frame: BtpBookFrame): void;
  /** Optional: follow a tracking-nudged frame without snapping eases (BtpBook falls back to place()). */
  repose?(frame: BtpBookFrame): void;
  /** Interactive handles this frame (only those the player may grab). */
  handles(state: SpreadState, derived: Derived): BtpHandle[];
  /** Is a carried object dropped at this book point accepted? */
  inSeat(id: BtpActionId, book: vec3): boolean;
  /** Optional: how high (cm above the page) the spread's tallest prop reaches, so the book's
   *  text can float clear of it. */
  propTopCm?(): number;
  /** Optional: how much larger than the page this spread's props stand (default POP_UP). A spread
   *  with many props, or with props that must match page-scaled art, asks for less. */
  popUp?(): number;
  /** Optional: hands near the book this frame (world points; none while something is held). */
  reach?(points: vec3[]): void;
  /** Pose everything from state; dt in seconds. */
  update(state: SpreadState, derived: Derived, drag: BtpDragView | null, dt: number): void;
  /** Visible refusal (the engine said no, or a drop was refused). */
  nudge(key: string): void;
  /** Start the solve celebration. */
  celebrate(): void;
  /** Optional: a step was completed at `world` (its spark's source); the prop there hops. */
  bounceNear?(world: vec3): void;
  /**
   * A pinch that grabbed no handle, near a part with something to say: the action to try (or,
   * with `say`, the line to show instead). The controller asks BtpEngine.actionTakes whether it
   * is a working tap (spread IV's mirror) or a "not yet" (a locked door). Null when nothing is near.
   */
  probe(point: vec3, state: SpreadState, derived: Derived): { key: string; action: { id: BtpActionId; value?: number }; say?: string } | null;
  /**
   * Optional: a handle that was grabbed and let go without moving is a tap on it. Return the
   * action the tap means (e.g. a quarter turn of a mirror that can also be twisted), or null.
   */
  tap?(key: string, state: SpreadState, derived: Derived): { id: BtpActionId; value?: number } | null;
  /** The prop that earned beat i (world), so the controller can send a spark to its stud. */
  beatSource(i: number): vec3 | null;
  /** Back to the opening pose, keeping the built scene (used by Restart). */
  reset(): void;
  /** Optional: peril feedback (danger 0..1; failReason when the spread is failing). */
  setPeril?(danger: number, failReason: string | null): void;
  setVisible(on: boolean): void;
  destroy(): void;
}

/** Builds a spread's view under `parent`. One per spread in BtpSpreads.ts. */
export type BtpSpreadViewFactory = (parent: SceneObject, glowBase: Material | null) => BtpSpreadView;
