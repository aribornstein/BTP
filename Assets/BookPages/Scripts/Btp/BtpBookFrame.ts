/**
 * BtpBookFrame — plain TS helper (not a @component).
 *
 * Owns: the mapping between the storyboard's book-local space and the world.
 *   Book space is the browser storyboard's SVG viewBox: x 0..900 across the open spread
 *   (spine at x = 450), y 0..600 from the far (top) edge of the pages to the near edge,
 *   plus a height h in cm along the page normal. Every storyboard coordinate (cage at
 *   x 239, nest rail at 91..273, studs on the spine ...) is reused unchanged.
 * Built from the cropped book quad (corners TL, TR, BR, BL as seen in the crop, i.e. TL is
 *   the far-left corner of the spread). The quad is treated as a parallelogram so the
 *   mapping is affine and exactly invertible.
 * Must not: read input, create scene objects, or keep references to them.
 */

import type { BookPagesSurfaceQuad } from "../BookPagesSceneContracts";

/** The viewer's screen axes in world space (camera transform right / up). */
export interface BtpViewBasis {
  right: vec3;
  up: vec3;
}

export const BOOK_W = 900;
export const BOOK_H = 600;
export const SPINE_X = 450;
/** Prop GLBs are authored for a page this wide (cm); see Assets/GeneratedMeshes/Btp*.glb. */
export const PROP_REFERENCE_PAGE_CM = 15;
/**
 * Pop-up: the props stand this much larger than the paper alone would make them (their size,
 * their heights above the page and the pinch targets).
 */
export const POP_UP = 1.6;
/**
 * Extra room: the stage (where things stand, the space between them, the page art) grows this
 * much more than the props do, so the spread is POP_UP x ROOM larger than the paper (2.0) while
 * the props are POP_UP (1.6). The stage keeps the book's near edge and centre line and grows away
 * from the reader and out to the sides. Validity is still judged on the real paper.
 */
export const ROOM = 1.25;
/**
 * The book's words (its title and goal, the step tags, spread IV's gravity readouts) grow only
 * this much: larger than the paper, but closer and smaller than the 2.0 stage would put them.
 */
export const TEXT_SCALE = 1.4;
/** Smallest believable spread: the props shrink to half size at most (a 7.5 cm page), so a
 * spread narrower than two such pages would overflow. Depth and shape limits besides. */
const MIN_SPREAD_W_CM = 2 * PROP_REFERENCE_PAGE_CM * 0.5;
const MIN_SIDE_CM = 6;
const MAX_ASPECT = 5;
/** A measured page plane tilted less than this from level is depth noise: treat it as level.
 * Beyond it the measured tilt is real (a stand, a lap) and props stand on the page itself.
 * Measured on Specs (2026-12-10, a flat table): fits of 0, 9, 18 and 24 deg, even with 4/4
 * corner hits, and one 40 deg outlier. So 35 deg; a genuinely propped book is steeper. */
export const LEVEL_SNAP_DEG = 35;

export class BtpBookFrame {
  /** Center of the spread on the page surface. */
  readonly center: vec3;
  /** Full spread width vector (book x 0 -> 900), in the page plane. */
  readonly across: vec3;
  /** Full spread depth vector (book y 0 -> 600, far edge -> near edge), in the page plane. */
  readonly down: vec3;
  /** Unit page normal (away from the table, toward the viewer's side). */
  readonly normal: vec3;
  /** Unit vectors of the orthonormal page basis. */
  readonly right: vec3;
  readonly towardReader: vec3;
  /** Angle between the measured page normal and world up (degrees), before any snap. */
  readonly tiltDeg: number;
  /** Prop scale: stage page width / the width the props were authored for. */
  readonly propScale: number;
  /** How much larger than the paper the props are (POP_UP unless the spread says). */
  readonly popUp: number;
  /** How much larger than the paper the stage is: popUp x room. */
  readonly stageScale: number;
  /** Text scale: like propScale, but at TEXT_SCALE instead of popUp (see toTextWorld). */
  readonly textScale: number;
  /** How much larger than the paper the text's stage is (TEXT_SCALE). */
  readonly textStage: number;
  /** The real paper's page width in cm (what the frame was measured from). */
  readonly paperPageCm: number;
  /**
   * False when the quad cannot carry a book: narrower than MIN_SPREAD_W_CM or shallower than
   * MIN_SIDE_CM, a spread more
   * than MAX_ASPECT times wider than deep (or the reverse), or corners that are (nearly)
   * collinear in the page plane. Callers must not place a spread on an invalid frame.
   */
  readonly valid: boolean;
  /** Why the frame is not valid (for the status line), or "" when it is. */
  readonly invalidReason: "" | "small" | "shape";

  private readonly textCenter: vec3;
  private readonly textAcross: vec3;
  private readonly textDown: vec3;
  private readonly uu: number;
  private readonly uv: number;
  private readonly vv: number;
  private readonly det: number;
  // Plain-number copies of center/across/down/normal: toWorld and toBook run hundreds of times
  // a frame, and scalar math there allocates one vec3 per call instead of a chain of them.
  private readonly cx: number;
  private readonly cy: number;
  private readonly cz: number;
  private readonly ax: number;
  private readonly ay: number;
  private readonly az: number;
  private readonly dx: number;
  private readonly dy: number;
  private readonly dz: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly nz: number;
  private flatRotCache: quat | null = null;
  private standUpCache: quat | null = null;

  /**
   * `view` (the camera's right/up axes) makes the frame reader-relative whatever order the
   * corners arrive in: the screen's "up", laid onto the page, points at the far edge (book y 0)
   * and the screen's "right" at book x 900. This holds for a table seen at an angle, a table
   * seen straight down and a page facing the viewer alike. Without it (or when the screen
   * axes lie edge-on to the page) the corner order is trusted.
   */
  constructor(quad: BookPagesSurfaceQuad, view: BtpViewBasis | null = null, minScale = 0.5, maxScale = 2.0, popUp = POP_UP, room = ROOM, text = TEXT_SCALE) {
    let n = quad.normal.normalize();
    // A fitted plane within LEVEL_SNAP_DEG of level is noise from the depth hits (page curl,
    // a soft tablecloth), so stand the props on true vertical instead.
    this.tiltDeg = (Math.acos(Math.max(-1, Math.min(1, n.dot(vec3.up())))) * 180) / Math.PI;
    if (this.tiltDeg < LEVEL_SNAP_DEG) n = vec3.up();
    const flat = (v: vec3): vec3 => v.sub(n.uniformScale(v.dot(n)));

    let [tl, tr, br, bl] = quad.corners;
    if (view) {
      const towardFar = flat(view.up);
      const towardRight = flat(view.right);
      if (towardFar.length > 0.2 || towardRight.length > 0.2) {
        // Of the 8 ways to read the quad (4 rotations x mirror), keep the one whose left->right
        // follows the screen's right and whose far edge lies toward the screen's up.
        const ring = [tl, tr, br, bl];
        let best = -Infinity;
        for (let r = 0; r < 4; r++) {
          for (let m = 0; m < 2; m++) {
            let c = [0, 1, 2, 3].map((i) => ring[(i + r) % 4]);
            if (m === 1) c = [c[1], c[0], c[3], c[2]];
            const across = c[1].add(c[2]).sub(c[0].add(c[3]));
            const down = c[3].add(c[2]).sub(c[0].add(c[1]));
            const score = across.dot(towardRight) - down.dot(towardFar);
            if (score > best) {
              best = score;
              [tl, tr, br, bl] = c;
            }
          }
        }
      }
    }
    this.normal = n;
    const paperCenter = tl.add(tr).add(br).add(bl).uniformScale(0.25);
    const paperAcross = flat(tr.sub(tl).add(br.sub(bl)).uniformScale(0.5));
    const paperDown = flat(bl.sub(tl).add(br.sub(tr)).uniformScale(0.5));
    // The stage: the paper grown by popUp x ROOM, its near edge kept where the paper's is.
    this.popUp = popUp;
    this.stageScale = popUp * room;
    this.across = paperAcross.uniformScale(this.stageScale);
    this.down = paperDown.uniformScale(this.stageScale);
    this.center = paperCenter.sub(paperDown.uniformScale(0.5 * (this.stageScale - 1)));
    // The text's own, smaller stage: the paper grown by `text`, near edge kept the same way.
    this.textStage = text;
    this.textAcross = paperAcross.uniformScale(text);
    this.textDown = paperDown.uniformScale(text);
    this.textCenter = paperCenter.sub(paperDown.uniformScale(0.5 * (text - 1)));

    this.right = this.across.length > 1e-4 ? this.across.normalize() : vec3.right();
    // Orthonormal "toward reader" so rotations are clean even if the crop was skewed.
    let tow = this.down.sub(this.right.uniformScale(this.down.dot(this.right)));
    if (tow.length < 1e-4) tow = n.cross(this.right);
    this.towardReader = tow.normalize();

    this.uu = this.across.dot(this.across);
    this.uv = this.across.dot(this.down);
    this.vv = this.down.dot(this.down);
    this.det = this.uu * this.vv - this.uv * this.uv;

    // The paper itself decides whether this is a book.
    const w = paperAcross.length;
    const h = paperDown.length;
    // det = |across|^2 |down|^2 sin^2(angle): compare in that normalized form.
    const sin2 = w > 1e-4 && h > 1e-4 ? this.det / (w * w * h * h) : 0;
    const bigEnough = w >= MIN_SPREAD_W_CM && h >= MIN_SIDE_CM;
    const shapely = w / h <= MAX_ASPECT && h / w <= MAX_ASPECT && sin2 > 0.25;
    this.invalidReason = !bigEnough ? "small" : !shapely ? "shape" : "";
    this.valid = this.invalidReason === "";

    this.cx = this.center.x;
    this.cy = this.center.y;
    this.cz = this.center.z;
    this.ax = this.across.x;
    this.ay = this.across.y;
    this.az = this.across.z;
    this.dx = this.down.x;
    this.dy = this.down.y;
    this.dz = this.down.z;
    this.nx = n.x;
    this.ny = n.y;
    this.nz = n.z;

    this.paperPageCm = paperAcross.length * 0.5;
    const paperScale = Math.min(maxScale, Math.max(minScale, this.paperPageCm / PROP_REFERENCE_PAGE_CM));
    this.propScale = popUp * paperScale;
    this.textScale = text * paperScale;
  }

  /** Stage page width in cm (half the spread, popped up). */
  get pageWidthCm(): number {
    return this.across.length * 0.5;
  }

  /** cm per book unit along x and along y. */
  get cmPerUnitX(): number {
    return this.across.length / BOOK_W;
  }
  get cmPerUnitY(): number {
    return this.down.length / BOOK_H;
  }

  /** Book point (x, y) plus height h (cm, already in world units) -> world position. */
  toWorld(x: number, y: number, h = 0): vec3 {
    const u = x / BOOK_W - 0.5;
    const v = y / BOOK_H - 0.5;
    return new vec3(
      this.cx + this.ax * u + this.dx * v + this.nx * h,
      this.cy + this.ay * u + this.dy * v + this.ny * h,
      this.cz + this.az * u + this.dz * v + this.nz * h,
    );
  }

  /** Like toWorld, but on the text's smaller stage (TEXT_SCALE): where the book's words go. */
  toTextWorld(x: number, y: number, h = 0): vec3 {
    return this.textCenter
      .add(this.textAcross.uniformScale(x / BOOK_W - 0.5))
      .add(this.textDown.uniformScale(y / BOOK_H - 0.5))
      .add(this.normal.uniformScale(h));
  }

  /** cm per book unit along x on the text's stage. */
  get textCmPerUnitX(): number {
    return this.textAcross.length / BOOK_W;
  }

  /** World position -> book point; z is the height above the page in cm. */
  toBook(p: vec3): vec3 {
    const px = p.x - this.cx;
    const py = p.y - this.cy;
    const pz = p.z - this.cz;
    const h = px * this.nx + py * this.ny + pz * this.nz;
    const fx = px - this.nx * h;
    const fy = py - this.ny * h;
    const fz = pz - this.nz * h;
    const du = fx * this.ax + fy * this.ay + fz * this.az;
    const dv = fx * this.dx + fy * this.dy + fz * this.dz;
    let a = 0;
    let b = 0;
    if (Math.abs(this.det) > 1e-8) {
      a = (du * this.vv - dv * this.uv) / this.det;
      b = (dv * this.uu - du * this.uv) / this.det;
    }
    return new vec3((a + 0.5) * BOOK_W, (b + 0.5) * BOOK_H, h);
  }

  /** Distance in cm between two book points, measured on the page. */
  distanceCm(ax: number, ay: number, bx: number, by: number): number {
    const u = (bx - ax) / BOOK_W;
    const v = (by - ay) / BOOK_H;
    const x = this.ax * u + this.dx * v;
    const y = this.ay * u + this.dy * v;
    const z = this.az * u + this.dz * v;
    return Math.sqrt(x * x + y * y + z * z);
  }

  /** quat.lookAt(towardReader, normal), built once per frame object (the frame is immutable). */
  get flatRot(): quat {
    if (!this.flatRotCache) this.flatRotCache = quat.lookAt(this.towardReader, this.normal);
    return this.flatRotCache;
  }

  /** standingRotation(towardReader), built once per frame object. */
  get standUp(): quat {
    if (!this.standUpCache) this.standUpCache = this.standingRotation(this.towardReader);
    return this.standUpCache;
  }

  /**
   * Rotation for a prop standing on the page. `facing` is the direction its front (-Z,
   * the canonical GLB forward) should look, as a page-plane vector.
   */
  standingRotation(facing: vec3): quat {
    let f = facing.sub(this.normal.uniformScale(facing.dot(this.normal)));
    if (f.length < 1e-4) f = this.towardReader;
    // quat.lookAt aligns local +Z with the given forward, so +Z = -facing.
    return quat.lookAt(f.normalize().uniformScale(-1), this.normal);
  }

  /** Unit vector of v projected into the page plane (falls back to `right`). */
  flatten(v: vec3): vec3 {
    const f = v.sub(this.normal.uniformScale(v.dot(this.normal)));
    return f.length > 1e-5 ? f.normalize() : this.right;
  }

  /** Ray (origin, unit dir) -> intersection with the plane lying h cm above the page. */
  intersectRay(origin: vec3, dir: vec3, h = 0): vec3 | null {
    const denom = dir.dot(this.normal);
    if (Math.abs(denom) < 1e-5) return null;
    const planePoint = this.center.add(this.normal.uniformScale(h));
    const t = planePoint.sub(origin).dot(this.normal) / denom;
    if (t <= 0) return null;
    return origin.add(dir.uniformScale(t));
  }
}
