/**
 * BookPagesSceneContracts — shared, plain-TS surface for the Book Pages experience.
 *
 * Owns: stable scene names, asset paths (as strings, documentation only — no requireAsset),
 * status strings, tuning constants, and the small data types that cross file boundaries
 * (crop rect, world hit, surface quad, page layout).
 * Expects: nothing (no @component, no @input).
 * Must not: touch the scene, require assets, or import any other BookPages file.
 */

/** Stable SceneObject names created by the bootstrap. */
export const BOOK_PAGES_NAMES = {
  mainRoot: "BookPagesMainRoot",
  uiRoot: "BookPagesUIRoot",
  fireEffect: "FirePageEffect",
  iceEffect: "IcePageEffect",
  crystalCluster: "IceCrystalCluster",
};

/** Asset paths (project-relative). Referenced via @input wiring or requireAsset in lifecycle code. */
export const BOOK_PAGES_ASSET_PATHS = {
  firePrefab: "Assets/BookPages/Prefabs/FirePageEffect.prefab",
  icePrefab: "Assets/BookPages/Prefabs/IcePageEffect.prefab",
  fireMaterial: "Assets/BookPages/Materials/BookPagesFireAdditive.mat",
  iceMaterial: "Assets/BookPages/Materials/BookPagesIceAdditive.mat",
  iceCrystalMesh: "Assets/GeneratedMeshes/IceCrystalCluster.glb",
};

/** Status strings pushed to BookPagesUI.setStatus(). Kept short: the status line is one row. */
export const BOOK_PAGES_STATUS = {
  idle: "Pinch both hands to frame the book",
  idleEditor: "Drag a box around the book",
  reframe: "Pinch both hands to frame the book again",
  reframeEditor: "Drag a box around the book again",
  framing: "Release to lock the frame",
  locating: "Finding the pages...",
  placed: "Fire left, ice right. Frame again to move",
  placedSwapped: "Ice left, fire right. Frame again to move",
  placedEstimate: "Table not seen, placed at an estimate. Press Restart to frame it again",
  keptOld: "Kept the old frame",
  tooSmall: "Frame too small, stretch it wider",
  badShape: "That frame is too skewed, frame the open book squarely",
  lost: "Lost your hands, try framing again",
  failed: "Could not place the effects, try again",
};

/** UI action button label with the spreads on: frames the book again and restarts the current spread. */
export const BOOK_PAGES_RESTART_LABEL = "Restart";
/** UI action button label for the fire/ice proof of concept: resets the placement. */
export const BOOK_PAGES_RESET_LABEL = "Reset";

// ---------------------------------------------------------------- crop

/** Minimum crop width and height in normalized screen units (0..1). */
export const CROP_MIN_SIZE_UV = 0.06;
/** Drags smaller than this are treated as clicks (e.g. on the UI button) and ignored silently. */
export const CROP_CLICK_SIZE_UV = 0.02;
/** Seconds a hand may drop tracking mid-crop before the crop is cancelled. */
export const CROP_LOST_GRACE_S = 0.4;

// ---------------------------------------------------------------- outline visual

/** Distance from the camera at which the live crop rectangle is drawn (cm). */
export const OUTLINE_SCREEN_DEPTH_CM = 50;
/** Line thickness of the live crop rectangle (cm at OUTLINE_SCREEN_DEPTH_CM). */
export const OUTLINE_SCREEN_THICKNESS_CM = 0.25;
/** Line thickness of the book outline drawn on the table (cm). */
export const OUTLINE_TABLE_THICKNESS_CM = 0.4;
/** How long the book outline stays visible on the table after placement (s). */
export const OUTLINE_TABLE_SECONDS = 2.5;
/** Outline tint (RGBA). */
export const OUTLINE_COLOR = new vec4(0.75, 0.95, 1.0, 1.0);

// ---------------------------------------------------------------- surface projection

/** Length of each World Query ray from the camera (cm). */
export const HIT_TEST_RAY_CM = 300;
/** Seconds to wait for a World Query result before treating the ray as a miss. */
export const HIT_TEST_TIMEOUT_S = 0.75;
/** Rays that meet the surface plane farther than this are rejected (cm). */
export const MAX_SURFACE_DISTANCE_CM = 250;
/** No surface seen: assume a table this far below the eyes (cm). Matches the authored effect height. */
export const FALLBACK_TABLE_DROP_CM = 35;
/** Last resort: distance along the camera ray when even the assumed table is not hit (cm). */
export const BOOK_PAGES_FALLBACK_DISTANCE_CM = 45;

// ---------------------------------------------------------------- effect sizing

/** Page width (cm) at which the effects render at their authored size. */
export const REFERENCE_PAGE_CM = 14;
export const EFFECT_SCALE_MIN = 0.5;
export const EFFECT_SCALE_MAX = 2.0;

/** IceCrystalCluster target fit size (cm), from the plan's target_size_cm. */
export const ICE_CRYSTAL_TARGET_CM = { x: 6, y: 7, z: 6 };

// ---------------------------------------------------------------- types

/** A crop rectangle in normalized screen space: (0,0) top-left, (1,1) bottom-right. */
export interface BookPagesCropRect {
  min: vec2;
  max: vec2;
}

/** A point on the book surface where an effect is placed. */
export interface BookPagesWorldHit {
  position: vec3;
  /** Unit "up" direction for the effect (page normal, toward the viewer's side). */
  normal: vec3;
  /** true when the position came from a real surface hit, false for an estimate. */
  fromDepth: boolean;
}

/** The crop projected onto the real surface. Corners are ordered TL, TR, BR, BL (as seen in the crop). */
export interface BookPagesSurfaceQuad {
  corners: vec3[];
  /** Unit up direction for the effects. */
  normal: vec3;
  /** Number of the 4 corner rays that hit a real surface. */
  hitCount: number;
}

/** The book split into two pages. */
export interface BookPagesLayout {
  left: BookPagesWorldHit;
  right: BookPagesWorldHit;
  pageWidthCm: number;
  pageHeightCm: number;
}
