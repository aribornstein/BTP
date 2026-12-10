/**
 * BookPagesSceneContracts — shared, plain-TS surface for the Book Pages experience.
 *
 * Owns: stable scene names, asset paths (as strings, documentation only — no requireAsset),
 * default status strings, the default Gemini prompt/model, and the small data types that
 * cross file boundaries (detection result, world hit).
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

/** Asset paths (project-relative). Referenced via @input wiring, never requireAsset. */
export const BOOK_PAGES_ASSET_PATHS = {
  firePrefab: "Assets/BookPages/Prefabs/FirePageEffect.prefab",
  icePrefab: "Assets/BookPages/Prefabs/IcePageEffect.prefab",
  fireMaterial: "Assets/BookPages/Materials/BookPagesFireAdditive.mat",
  iceMaterial: "Assets/BookPages/Materials/BookPagesIceAdditive.mat",
  iceCrystalMesh: "Assets/GeneratedMeshes/IceCrystalCluster.glb",
  fireLoopSfx: "Assets/BookPages/Audio/FireCrackleLoop.wav",
  iceShimmerSfx: "Assets/BookPages/Audio/IceShimmer.wav",
  detectChimeSfx: "Assets/BookPages/Audio/DetectChime.wav",
};

/** Status strings pushed to BookPagesUI.setStatus(). */
export const BOOK_PAGES_STATUS = {
  idle: "Point at an open book, then tap Detect",
  detecting: "Detecting pages...",
  found: "Book found: fire on left, ice on right",
  foundSwapped: "Book found: ice on left, fire on right",
  notFound: "No book found, try again",
  tokenMissing: "Gemini token missing: set the Google token on RemoteServiceGatewayCredentials",
  requestFailed: "Detection failed, check sign-in and connection, then try again",
  cameraNotReady: "Camera not ready yet, try again in a moment",
  placementFailed: "Book seen but pages could not be located in 3D, try again",
};

export const BOOK_PAGES_DEFAULT_MODEL = "gemini-2.5-flash";

export const BOOK_PAGES_DEFAULT_PROMPT =
  "You are looking at a camera image from smart glasses. Decide whether an open book (two facing pages) is visible. " +
  "If it is, return the center point of the LEFT page and the center point of the RIGHT page, where left and right are " +
  "from the viewer's perspective (left = smaller x in the image). Points are [y, x] normalized to 0-1000 with [0,0] at " +
  "the top-left of the image. Respond with JSON only, no prose: " +
  '{"found": true, "left": [y, x], "right": [y, x]} or {"found": false}.';

/** Distance used to place effects along the camera ray when no depth is available (Lens Studio preview). */
export const BOOK_PAGES_FALLBACK_DISTANCE_CM = 45;

/** IceCrystalCluster target fit size (cm), from the plan's target_size_cm. */
export const ICE_CRYSTAL_TARGET_CM = { x: 6, y: 7, z: 6 };

/** Outcome of one Gemini detection. UVs are normalized 0..1, origin top-left of the snapshot image. */
export interface BookPagesDetection {
  outcome: "found" | "notFound" | "error";
  leftUv: vec2 | null;
  rightUv: vec2 | null;
  message: string;
}

/** A back-projected point on the book surface. */
export interface BookPagesWorldHit {
  position: vec3;
  /** Unit surface normal, oriented toward the camera side. */
  normal: vec3;
  /** true when the position came from real depth, false for the fixed-distance fallback. */
  fromDepth: boolean;
}
