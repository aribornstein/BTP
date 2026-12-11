/**
 * BtpPrims — plain TS helper (not a @component).
 *
 * Owns: the few code-built meshes the spreads need besides the generated GLB props
 * (rails, perch rod, brass catch, spine studs, cue rings), and glow materials made by
 * cloning the project's additive material with a tint. Additive light is what reads
 * best on the Specs display, so every code-built part is a "lit brass" glow.
 * Meshes are unit-sized and shared; scale them with the transform.
 * Must not: read input or touch UI.
 */

const LOG_PREFIX = "[BtpPrims] ";

type Builder = MeshBuilder;

function newBuilder(): Builder {
  const b = new MeshBuilder([
    { name: "position", components: 3 },
    { name: "normal", components: 3, normalized: true },
    { name: "texture0", components: 2 },
  ]);
  b.topology = MeshTopology.Triangles;
  b.indexType = MeshIndexType.UInt16;
  return b;
}

function finish(b: Builder): RenderMesh {
  b.updateMesh();
  return b.getMesh();
}

let boxMesh: RenderMesh | null = null;
let sphereMesh: RenderMesh | null = null;
let cylinderMesh: RenderMesh | null = null;
let ringMesh: RenderMesh | null = null;
let quadMesh: RenderMesh | null = null;

/** Unit cube centered at the origin. */
export function unitBox(): RenderMesh {
  if (boxMesh) return boxMesh;
  const b = newBuilder();
  const faces: number[][] = [
    // normal, u axis, v axis
    [0, 0, 1, 1, 0, 0, 0, 1, 0],
    [0, 0, -1, -1, 0, 0, 0, 1, 0],
    [1, 0, 0, 0, 0, -1, 0, 1, 0],
    [-1, 0, 0, 0, 0, 1, 0, 1, 0],
    [0, 1, 0, 1, 0, 0, 0, 0, -1],
    [0, -1, 0, 1, 0, 0, 0, 0, 1],
  ];
  const verts: number[] = [];
  const idx: number[] = [];
  faces.forEach((f, i) => {
    const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = f;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [cu, cv] of corners) {
      verts.push(
        0.5 * (nx + cu * ux + cv * vx),
        0.5 * (ny + cu * uy + cv * vy),
        0.5 * (nz + cu * uz + cv * vz),
        nx,
        ny,
        nz,
        (cu + 1) / 2,
        (cv + 1) / 2
      );
    }
    const o = i * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  b.appendVerticesInterleaved(verts);
  b.appendIndices(idx);
  boxMesh = finish(b);
  return boxMesh;
}

/** Unit-diameter sphere centered at the origin. */
export function unitSphere(): RenderMesh {
  if (sphereMesh) return sphereMesh;
  const b = newBuilder();
  const rings = 10;
  const segs = 16;
  const verts: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const th = (r / rings) * Math.PI;
    for (let s = 0; s <= segs; s++) {
      const ph = (s / segs) * Math.PI * 2;
      const x = Math.sin(th) * Math.cos(ph);
      const y = Math.cos(th);
      const z = Math.sin(th) * Math.sin(ph);
      verts.push(x * 0.5, y * 0.5, z * 0.5, x, y, z, s / segs, r / rings);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s;
      const c = a + segs + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  b.appendVerticesInterleaved(verts);
  b.appendIndices(idx);
  sphereMesh = finish(b);
  return sphereMesh;
}

/** Unit cylinder: diameter 1 in XZ, from y = -0.5 to y = 0.5. */
export function unitCylinder(): RenderMesh {
  if (cylinderMesh) return cylinderMesh;
  const b = newBuilder();
  const segs = 14;
  const verts: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    verts.push(x * 0.5, -0.5, z * 0.5, x, 0, z, s / segs, 0);
    verts.push(x * 0.5, 0.5, z * 0.5, x, 0, z, s / segs, 1);
  }
  for (let s = 0; s < segs; s++) {
    const o = s * 2;
    idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  // caps
  for (const y of [-0.5, 0.5]) {
    const c = verts.length / 8;
    verts.push(0, y, 0, 0, Math.sign(y), 0, 0.5, 0.5);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      verts.push(Math.cos(a) * 0.5, y, Math.sin(a) * 0.5, 0, Math.sign(y), 0, 0.5, 0.5);
    }
    for (let s = 0; s < segs; s++) {
      if (y > 0) idx.push(c, c + s + 2, c + s + 1);
      else idx.push(c, c + s + 1, c + s + 2);
    }
  }
  b.appendVerticesInterleaved(verts);
  b.appendIndices(idx);
  cylinderMesh = finish(b);
  return cylinderMesh;
}

/** Flat annulus in the XZ plane (facing +Y): outer radius 0.5, inner radius 0.36. */
export function unitRing(): RenderMesh {
  if (ringMesh) return ringMesh;
  const b = newBuilder();
  const segs = 40;
  const inner = 0.36;
  const verts: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    verts.push(x * 0.5, 0, z * 0.5, 0, 1, 0, s / segs, 1);
    verts.push(x * inner, 0, z * inner, 0, 1, 0, s / segs, 0);
  }
  for (let s = 0; s < segs; s++) {
    const o = s * 2;
    idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  b.appendVerticesInterleaved(verts);
  b.appendIndices(idx);
  ringMesh = finish(b);
  return ringMesh;
}

/**
 * Unit square lying in the local XZ plane, facing +Y (both sides drawn by the material).
 * UVs: u runs with +X; v = 1 at local -Z and 0 at local +Z (so with +Z toward the reader the
 * top of an image lies at the far edge, as on a printed page).
 */
export function unitQuad(): RenderMesh {
  if (quadMesh) return quadMesh;
  const b = newBuilder();
  b.appendVerticesInterleaved([
    -0.5, 0, -0.5, 0, 1, 0, 0, 1,
    0.5, 0, -0.5, 0, 1, 0, 1, 1,
    0.5, 0, 0.5, 0, 1, 0, 1, 0,
    -0.5, 0, 0.5, 0, 1, 0, 0, 0,
  ]);
  b.appendIndices([0, 2, 1, 0, 3, 2]);
  quadMesh = finish(b);
  return quadMesh;
}

/** A glow material: a clone of the additive base tinted to `color`. Null if no base. */
export function glowMaterial(base: Material | null, color: vec4): Material | null {
  if (!base) return null;
  try {
    const m = base.clone();
    try {
      m.mainPass.baseColor = color;
    } catch (e) {
      // base without a baseColor parameter keeps its own tint
    }
    try {
      m.mainPass.twoSided = true;
    } catch (e) {
      // optional
    }
    return m;
  } catch (e) {
    print(LOG_PREFIX + "material clone failed: " + e);
    return null;
  }
}

const lastGlow = new Map<Material, vec4>();

/** Set a glow material's tint. Skips the uniform write when the color has not changed. */
export function setGlow(mat: Material | null, color: vec4): void {
  if (!mat) return;
  const prev = lastGlow.get(mat);
  if (
    prev &&
    Math.abs(prev.x - color.x) < 0.004 &&
    Math.abs(prev.y - color.y) < 0.004 &&
    Math.abs(prev.z - color.z) < 0.004 &&
    Math.abs(prev.w - color.w) < 0.004
  ) {
    return;
  }
  // A direct write: setGlowK's record of this material no longer describes it.
  lastGlowK.delete(mat);
  writeGlow(mat, color);
}

function writeGlow(mat: Material, color: vec4): void {
  const prev = lastGlow.get(mat);
  if (
    prev &&
    Math.abs(prev.x - color.x) < 0.004 &&
    Math.abs(prev.y - color.y) < 0.004 &&
    Math.abs(prev.z - color.z) < 0.004 &&
    Math.abs(prev.w - color.w) < 0.004
  ) {
    return;
  }
  lastGlow.set(mat, color);
  try {
    mat.mainPass.baseColor = color;
  } catch (e) {
    // a base without baseColor keeps its own tint
  }
}

/** Forget cached tints (call when materials are destroyed). */
export function forgetGlow(mat: Material | null): void {
  if (!mat) return;
  lastGlow.delete(mat);
  lastGlowK.delete(mat);
}

/** setGlowK's cache: the base color object and intensity last written per material. */
const lastGlowK = new Map<Material, { base: vec4; k: number }>();

/**
 * setGlow(mat, dim(base, k)) without the per-frame allocation: compares the base color and the
 * intensity with the last write first, and builds the color only when it changed.
 */
export function setGlowK(mat: Material | null, base: vec4, k: number): void {
  if (!mat) return;
  const prev = lastGlowK.get(mat);
  if (prev && prev.base === base) {
    const top = Math.max(base.x, base.y, base.z, base.w);
    if (Math.abs(prev.k - k) * top < 0.004) return;
    prev.k = k;
  } else {
    lastGlowK.set(mat, { base: base, k: k });
  }
  writeGlow(mat, dim(base, k));
}

/** Create a child object rendering `mesh` with `mat`. */
export function meshObject(name: string, parent: SceneObject, mesh: RenderMesh, mat: Material | null): SceneObject {
  const obj = global.scene.createSceneObject(name);
  obj.setParent(parent);
  const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
  rmv.mesh = mesh;
  if (mat) rmv.mainMaterial = mat;
  return obj;
}

/**
 * Draws a guidance mark over the props (no depth test, late in the order): a path or seat that
 * a cage or statue stands on must still read. Its material must be its own (glowMaterial clones).
 */
export function overlay(obj: SceneObject, order = 900): void {
  const rmv = obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
  if (!rmv) return;
  rmv.setRenderOrder(order);
  const mat = rmv.mainMaterial;
  if (mat) mat.mainPass.depthTest = false;
}

/** Shared palette. Additive display: brightness is opacity, so cues never go below ~0.3. */
export const BRASS = new vec4(1.0, 0.76, 0.4, 1);
export const CUE = new vec4(1.0, 0.93, 0.76, 1);
export const WARM = new vec4(1.0, 0.82, 0.55, 1);
/** The two pages of a spread contrast: the left page cool, the right page warm (storyboard art). */
// The two pages' identities (cool left, warm right), kept pale and grey enough not to read as
// the cue cyan ("try this") or the brass ("done") that sit on top of them.
export const LEFT_TINT = new vec4(0.74, 0.8, 0.94, 1);
export const RIGHT_TINT = new vec4(0.95, 0.8, 0.66, 1);
/** Ivory for painted props (egg, dove): the storyboard's palette, bright on the additive display. */
export const IVORY = new vec4(1.0, 0.96, 0.88, 1);
/** Things the hand can move: a deep amber, saturated enough to hold its own over white paper. */
export const HANDLE = new vec4(1.0, 0.62, 0.12, 1);

let paintLogged = false;

/**
 * Repaint a generated (GLB) prop for the storyboard look: every material under `obj` is cloned
 * and tinted toward `tint`, and where the shader has an emissive input it gets a light floor
 * (`glowFloor` x tint) so the prop never goes dark on the additive display. Shaders without a
 * given input keep their own value (each write is optional). Returns the cloned materials.
 */
export function paintProp(obj: SceneObject, tint: vec4, glowFloor: number): Material[] {
  const out: Material[] = [];
  const visit = (o: SceneObject) => {
    const rmvs = o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[];
    for (const rmv of rmvs) {
      const n = rmv.getMaterialsCount();
      const clones: Material[] = [];
      for (let i = 0; i < n; i++) {
        const src = rmv.getMaterial(i);
        if (!src) continue;
        const m = src.clone();
        const pass = m.mainPass as any;
        const wrote: string[] = [];
        const tryWrite = (name: string, v: any) => {
          try {
            if (pass[name] === undefined) return;
            pass[name] = v;
            wrote.push(name);
          } catch (e) {
            // this shader has no such input
          }
        };
        tryWrite("baseColor", tint);
        const glow = new vec4(tint.x * glowFloor, tint.y * glowFloor, tint.z * glowFloor, 1);
        tryWrite("emissiveColor", glow);
        tryWrite("emissive", new vec3(glow.x, glow.y, glow.z));
        tryWrite("emissiveFactor", new vec3(glow.x, glow.y, glow.z));
        if (!paintLogged) {
          paintLogged = true;
          print(LOG_PREFIX + "prop paint inputs: " + (wrote.length ? wrote.join(", ") : "none"));
        }
        clones.push(m);
      }
      if (clones.length === 0) continue;
      rmv.clearMaterials();
      for (const m of clones) rmv.addMaterial(m);
      out.push(...clones);
    }
    for (let c = 0; c < o.getChildrenCount(); c++) visit(o.getChild(c));
  };
  try {
    visit(obj);
  } catch (e) {
    print(LOG_PREFIX + "prop paint failed: " + e);
  }
  return out;
}

/** Plain white glow, for setGlowK(mat, WHITE_GLOW, k) = (k, k, k, 1). */
export const WHITE_GLOW = new vec4(1, 1, 1, 1);

/** Scale a glow color's intensity (additive: darker = fainter). */
export function dim(c: vec4, k: number): vec4 {
  return new vec4(c.x * k, c.y * k, c.z * k, c.w);
}

/** PageCurl keyframe spacing (radians, 2.5 degrees). */
const CURL_STEP = (2.5 * Math.PI) / 180;

/**
 * A dog-eared page corner: the triangle cut off a page corner by a diagonal fold, rolled up
 * off the page on a cylinder (a curl), as a real corner lifts when a page wants turning.
 * Local frame: the corner at the origin, the page in XZ facing +Y, its legs running to -X and
 * -Z (length 1). `setCurl(angle)` rebuilds the sheet (radians the tip has rolled through:
 * 0 is flat, PI/2 stands it up, past that it leans back over the page). `rim` is a thin
 * ribbon along the two free edges, for a lit outline.
 *
 * `bind(sheetVisual, rimVisual)` switches it to keyframes: each CURL_STEP of curl is built once
 * (lazily) into its own pair of meshes, and setCurl swaps the visuals' meshes instead of
 * rebuilding and re-uploading, so a pulsing corner costs nothing per frame.
 */
export class PageCurl {
  readonly sheet: RenderMesh;
  readonly rim: RenderMesh;
  private sheetB: Builder;
  private rimB: Builder;
  private lastCurl = -1;
  private readonly rows: number;
  private readonly cols: number;

  constructor(rows = 10, cols = 8) {
    this.rows = rows;
    this.cols = cols;
    this.sheetB = newBuilder();
    this.rimB = newBuilder();
    this.build(0.9, this.sheetB, this.rimB);
    this.sheet = this.sheetB.getMesh();
    this.rim = this.rimB.getMesh();
  }

  private sheetV: RenderMeshVisual | null = null;
  private rimV: RenderMeshVisual | null = null;
  private frames = new Map<number, [RenderMesh, RenderMesh]>();
  private shownFrame = NaN;

  /** Drive these visuals from cached keyframe meshes (see the class comment). */
  bind(sheet: RenderMeshVisual, rim: RenderMeshVisual): void {
    this.sheetV = sheet;
    this.rimV = rim;
  }

  setCurl(angle: number): void {
    if (this.sheetV && this.rimV) {
      const q = Math.round(angle / CURL_STEP);
      if (q === this.shownFrame) return;
      this.shownFrame = q;
      let fr = this.frames.get(q);
      if (!fr) {
        const sb = newBuilder();
        const rb = newBuilder();
        this.build(q * CURL_STEP, sb, rb);
        fr = [sb.getMesh(), rb.getMesh()];
        this.frames.set(q, fr);
      }
      this.sheetV.mesh = fr[0];
      this.rimV.mesh = fr[1];
      return;
    }
    if (Math.abs(angle - this.lastCurl) < 0.01) return;
    this.build(angle, this.sheetB, this.rimB);
  }

  /** Where a flat flap point (fold coordinate a, distance s from the fold) ends up. */
  private place(a: number, s: number, curl: number, dmax: number): { p: vec3; n: vec3 } {
    const r2 = Math.SQRT1_2;
    // Fold from A=(-1,0,0) to B=(0,0,-1); t runs along it, n points from it to the corner.
    const ax = -1 + a * r2;
    const az = -a * r2;
    let along = s;
    let up = 0;
    let nx = 0;
    let ny = 1;
    if (curl > 1e-3) {
      const R = dmax / curl;
      const phi = s / R;
      along = R * Math.sin(phi);
      up = R * (1 - Math.cos(phi));
      // The sheet's normal turns with it: from +Y toward -n as it rolls.
      nx = -Math.sin(phi);
      ny = Math.cos(phi);
    }
    const p = new vec3(ax + along * r2, up, az + along * r2);
    const n = new vec3(nx * r2, ny, nx * r2);
    return { p, n };
  }

  private build(curl: number, sheetB: Builder, rimB: Builder): void {
    this.lastCurl = curl;
    const L = Math.SQRT2;
    const dmax = Math.SQRT1_2;
    const R = this.rows;
    const C = this.cols;
    // Sheet: rows from the fold (s = 0) to the tip (s = dmax); each row narrows to the tip.
    const v: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= R; j++) {
      const s = (j / R) * dmax;
      const width = L * (1 - j / R);
      for (let i = 0; i <= C; i++) {
        const a = L / 2 + (i / C - 0.5) * width;
        const q = this.place(a, s, curl, dmax);
        v.push(q.p.x, q.p.y, q.p.z, q.n.x, q.n.y, q.n.z, i / C, j / R);
      }
    }
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < C; i++) {
        const k = j * (C + 1) + i;
        const k2 = k + C + 1;
        idx.push(k, k2, k + 1, k + 1, k2, k2 + 1);
      }
    }
    this.rewrite(sheetB, v, idx);
    // Rim: a ribbon just inside each free edge (and along the fold, fainter by being thinner).
    const rv: number[] = [];
    const ri: number[] = [];
    const ribbon = (edge: (j: number) => { outer: number; inner: number }): void => {
      const base = rv.length / 8;
      for (let j = 0; j <= R; j++) {
        const s = (j / R) * dmax;
        const e = edge(j);
        for (const a of [e.outer, e.inner]) {
          const q = this.place(a, s, curl, dmax);
          // Lift the rim a hair off the sheet so the two never fight in depth.
          const p = q.p.add(q.n.uniformScale(0.004));
          rv.push(p.x, p.y, p.z, q.n.x, q.n.y, q.n.z, 0, 0);
        }
      }
      for (let j = 0; j < R; j++) {
        const k = base + j * 2;
        ri.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    };
    const w = 0.05;
    ribbon((j) => {
      const half = (L * (1 - j / R)) / 2;
      return { outer: L / 2 - half, inner: L / 2 - Math.max(0, half - w) };
    });
    ribbon((j) => {
      const half = (L * (1 - j / R)) / 2;
      return { outer: L / 2 + half, inner: L / 2 + Math.max(0, half - w) };
    });
    this.rewrite(rimB, rv, ri);
  }

  private rewrite(b: Builder, verts: number[], idx: number[]): void {
    if (b.getVerticesCount() > 0) {
      b.eraseVertices(0, b.getVerticesCount());
      b.eraseIndices(0, b.getIndicesCount());
    }
    b.appendVerticesInterleaved(verts);
    b.appendIndices(idx);
    b.updateMesh();
  }
}

/**
 * A whole page leaf hinged at the spine, for turning by hand. Local frame: the spine runs
 * along +Z from the far edge (z = 0) to the near edge (z = 1); the page lies along +X (width 1)
 * facing +Y. Scale X and Y by the page width and Z by its height. `setTurn(theta)` rebuilds the
 * sheet: theta is how far the leaf has swung over the spine (0 lies flat on the right page,
 * PI flat on the left). Mid-turn the paper bends, its free edge (and most of all the near
 * corner, where it is held) leading the part at the spine, as a real page does.
 */
export class PageLeaf {
  readonly sheet: RenderMesh;
  readonly rim: RenderMesh;
  /** The reverse face of the leaf (opposite winding): the new left page while it turns. */
  readonly back: RenderMesh;
  /** Leaf-local (x, y) of the free edge's middle, where the keepsake rides. */
  tipX = 0;
  tipY = 0;
  private sheetB: Builder;
  private rimB: Builder;
  private backB: Builder;
  private lastTheta = -1;
  private readonly cols = 14;
  private readonly rows = 6;
  private px: number[] = [];
  private py: number[] = [];

  constructor() {
    this.sheetB = newBuilder();
    this.rimB = newBuilder();
    this.backB = newBuilder();
    this.build(0.3);
    this.back = this.backB.getMesh();
    this.sheet = this.sheetB.getMesh();
    this.rim = this.rimB.getMesh();
  }

  /** Cloned art materials (owned; released in destroy()). */
  frontMat: Material | null = null;
  backMat: Material | null = null;
  private frontVis: RenderMeshVisual | null = null;
  private backVis: RenderMeshVisual | null = null;
  private kRoot: SceneObject | null = null;
  private kKind = "none";
  private kMats: Material[] = [];
  private pageW = 1;
  private pageH = 1;
  private progress = 0;

  /** Bind the leaf's visuals and an unscaled parent (the hinge) for the keepsake icon. */
  bindVisuals(front: RenderMeshVisual | null, back: RenderMeshVisual | null, hinge?: SceneObject | null, pageW = 1, pageH = 1): void {
    this.frontVis = front;
    this.backVis = back;
    this.pageW = pageW;
    this.pageH = pageH;
    if (hinge && !this.kRoot) {
      this.kRoot = global.scene.createSceneObject("PageLeafKeepsake");
      this.kRoot.setParent(hinge);
      this.kRoot.enabled = false;
    }
    this.applyArt();
  }

  private artBase(): Material | null {
    try {
      return requireAsset("../../Materials/BtpPageArt.mat") as Material;
    } catch (e) {
      return null;
    }
  }

  /** Reuse an existing cloned material (swap its texture) instead of cloning per call. */
  private artMat(tex: Texture | null, existing: Material | null): Material | null {
    if (!tex) return existing;
    try {
      let m = existing;
      if (!m) {
        const base = this.artBase();
        if (!base) return null;
        m = base.clone();
        try {
          m.mainPass.twoSided = false;
        } catch (e) {
          // optional
        }
      }
      m.mainPass.baseTex = tex;
      // Full-strength white so the art is not tinted to the ivory glow.
      m.mainPass.baseColor = new vec4(1, 1, 1, 1);
      return m;
    } catch (e) {
      return existing;
    }
  }

  /** Smooth alpha for the spread art: front fades out and back fades in around the turn's midpoint. */
  private fadeArt(t: number): void {
    const k = Math.max(0, Math.min(1, t));
    const ss = (a: number, b: number, x: number) => {
      const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return u * u * (3 - 2 * u);
    };
    const fa = 1 - ss(0.55, 1, k);
    const ba = ss(0, 0.45, k);
    if (this.frontMat) this.writeAlpha(this.frontMat, fa);
    if (this.backMat) this.writeAlpha(this.backMat, ba);
  }

  private writeAlpha(m: Material, a: number): void {
    const prev = this.alphaCache.get(m);
    if (prev !== undefined && Math.abs(prev - a) < 0.004) return;
    this.alphaCache.set(m, a);
    try {
      m.mainPass.baseColor = new vec4(1, 1, 1, a);
    } catch (e) {
      // no baseColor on this base
    }
  }
  private alphaCache = new Map<Material, number>();

  private applyArt(): void {
    // Null material = leave the visual's existing ivory material untouched.
    if (this.frontVis && this.frontMat) this.frontVis.mainMaterial = this.frontMat;
    if (this.backVis && this.backMat) this.backVis.mainMaterial = this.backMat;
  }

  /** Spread art on the leaf: front = outgoing right page, back = incoming left page. */
  setArtTextures(frontTex: Texture | null, backTex?: Texture | null): void {
    this.frontMat = this.artMat(frontTex, this.frontMat);
    this.backMat = this.artMat(backTex || frontTex, this.backMat);
    this.alphaCache.clear();
    this.applyArt();
    this.fadeArt(this.progress);
  }

  /** Show a lightweight 3D keepsake on the turning leaf; 'none' hides it. */
  setKeepsakeVisual(kind: "none" | "cage" | "shard" | "valve" | "dove" | "lantern", tint?: vec4): void {
    this.kKind = kind;
    const root = this.kRoot;
    if (!root) return;
    this.clearKeepsake();
    if (kind === "none") {
      root.enabled = false;
      return;
    }
    const base = this.artBase();
    const c = tint || new vec4(1, 0.85, 0.5, 1);
    const part = (mesh: RenderMesh, col: vec4, pos: vec3, scl: vec3, rot?: quat): void => {
      const m = glowMaterial(base, col);
      if (m) this.kMats.push(m);
      const o = meshObject("kp", root, mesh, m);
      const t = o.getTransform();
      t.setLocalPosition(pos);
      t.setLocalScale(scl);
      if (rot) t.setLocalRotation(rot);
    };
    const S = 0.06 * this.pageW;
    const z = (a: number) => quat.angleAxis(a, vec3.forward());
    const white = new vec4(0.96, 0.97, 1, 1);
    if (kind === "cage") {
      for (let i = -2; i <= 2; i++) part(unitCylinder(), c, new vec3(i * S * 0.35, 0, 0), new vec3(S * 0.08, S * 1.4, S * 0.08));
      part(unitRing(), c, new vec3(0, S * 0.7, 0), new vec3(S * 1.6, S * 1.6, S * 1.6), quat.angleAxis(Math.PI / 2, vec3.right()));
      part(unitRing(), c, new vec3(0, -S * 0.7, 0), new vec3(S * 1.6, S * 1.6, S * 1.6), quat.angleAxis(Math.PI / 2, vec3.right()));
    } else if (kind === "shard") {
      part(unitBox(), new vec4(0.78, 0.86, 0.95, 1), new vec3(0, 0, 0), new vec3(S * 0.7, S * 1.6, S * 0.1), z(0.5));
      part(unitBox(), new vec4(0.9, 0.95, 1, 1), new vec3(S * 0.3, S * 0.5, 0), new vec3(S * 0.35, S * 0.7, S * 0.1), z(-0.4));
    } else if (kind === "valve") {
      part(unitRing(), c, new vec3(0, 0, 0), new vec3(S * 1.5, S * 1.5, S * 1.5), quat.angleAxis(Math.PI / 2, vec3.right()));
      part(unitBox(), c, new vec3(0, 0, 0), new vec3(S * 1.5, S * 0.1, S * 0.1));
      part(unitBox(), c, new vec3(0, 0, 0), new vec3(S * 0.1, S * 1.5, S * 0.1));
      part(unitSphere(), c, new vec3(0, 0, 0), new vec3(S * 0.35, S * 0.35, S * 0.35));
    } else if (kind === "dove") {
      part(unitSphere(), white, new vec3(0, 0, 0), new vec3(S * 0.8, S * 0.45, S * 0.45));
      part(unitBox(), white, new vec3(-S * 0.1, S * 0.45, 0), new vec3(S * 0.3, S * 1.1, S * 0.06), z(0.6));
      part(unitSphere(), white, new vec3(S * 0.5, S * 0.2, 0), new vec3(S * 0.28, S * 0.28, S * 0.28));
    } else {
      part(unitSphere(), c, new vec3(0, 0, 0), new vec3(S * 1, S * 1.2, S * 1));
      part(unitCylinder(), c, new vec3(0, S * 0.75, 0), new vec3(S * 0.5, S * 0.2, S * 0.5));
      part(unitRing(), c, new vec3(0, S * 1.05, 0), new vec3(S * 0.5, S * 0.5, S * 0.5));
    }
    this.setProgress(this.progress);
  }

  private clearKeepsake(): void {
    const root = this.kRoot;
    if (root) {
      for (let i = root.getChildrenCount() - 1; i >= 0; i--) {
        try {
          root.getChild(i).destroy();
        } catch (e) {
          // already gone
        }
      }
    }
    for (const m of this.kMats) forgetGlow(m);
    this.kMats.length = 0;
  }

  /** Turn progress 0..1: the keepsake rides the free edge and rises gently at the apex. */
  setProgress(t: number): void {
    this.progress = t;
    this.fadeArt(t);
    const root = this.kRoot;
    if (!root || this.kKind === "none") return;
    const apex = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
    root.enabled = t > 0.02 && t < 0.98;
    root
      .getTransform()
      .setLocalPosition(new vec3(this.tipX * this.pageW * 0.7, this.tipY * this.pageW + 0.02 * this.pageW + apex * 0.06 * this.pageW, this.pageH * 0.5));
  }

  destroy(): void {
    this.clearKeepsake();
    try {
      if (this.kRoot) this.kRoot.destroy();
    } catch (e) {
      // already gone
    }
    this.kRoot = null;
    forgetGlow(this.frontMat);
    forgetGlow(this.backMat);
    this.alphaCache.clear();
    this.frontMat = null;
    this.backMat = null;
    this.frontVis = null;
    this.backVis = null;
  }

  setTurn(theta: number): void {
    this.fadeArt(theta / Math.PI);
    if (Math.abs(theta - this.lastTheta) < 0.004) return;
    this.build(theta);
  }

  /** Row v's cross-section (u = 0..1 from the spine), integrated from the local bend angle. */
  private section(theta: number, v: number): void {
    const C = this.cols;
    const lead = Math.sin(Math.max(0, Math.min(Math.PI, theta))) * 0.95 * (0.35 + 0.65 * v);
    let x = 0;
    let y = 0;
    this.px.length = 0;
    this.py.length = 0;
    this.px.push(0);
    this.py.push(0);
    for (let i = 1; i <= C; i++) {
      const u = (i - 0.5) / C;
      const phi = Math.min(Math.PI - 0.01, theta + lead * u * u);
      x += Math.cos(phi) / C;
      y += Math.sin(phi) / C;
      // A hair above the page so the resting leaf never fights the printed page in depth.
      this.px.push(x);
      this.py.push(Math.max(y, 0.002));
    }
  }

  private build(theta: number): void {
    this.lastTheta = theta;
    const C = this.cols;
    const R = this.rows;
    const v: number[] = [];
    const idx: number[] = [];
    const xs: number[][] = [];
    const ys: number[][] = [];
    for (let j = 0; j <= R; j++) {
      this.section(theta, j / R);
      xs.push(this.px.slice());
      ys.push(this.py.slice());
      for (let i = 0; i <= C; i++) v.push(xs[j][i], ys[j][i], j / R, 0, 1, 0, i / C, 1 - j / R);
    }
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < C; i++) {
        const k = j * (C + 1) + i;
        const k2 = k + C + 1;
        idx.push(k, k2, k + 1, k + 1, k2, k2 + 1);
      }
    }
    this.rewrite(this.sheetB, v, idx);
    // Reverse face: same surface a hair behind, flipped winding and normals, mirrored u.
    const bv: number[] = [];
    for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) bv.push(xs[j][i], ys[j][i] - 0.004, j / R, 0, -1, 0, 1 - i / C, 1 - j / R);
    const bi: number[] = [];
    for (let n = 0; n < idx.length; n += 3) bi.push(idx[n], idx[n + 2], idx[n + 1]);
    this.rewrite(this.backB, bv, bi);
    this.tipX = xs[R >> 1][C];
    this.tipY = ys[R >> 1][C];
    // Rim: the free edge (u = 1) and the near and far edges, as thin lit ribbons.
    const rv: number[] = [];
    const ri: number[] = [];
    const w = 0.012;
    const strip = (pts: number[][]): void => {
      const base = rv.length / 8;
      for (const p of pts) {
        rv.push(p[0], p[1] + 0.003, p[2], 0, 1, 0, 0, 0);
        rv.push(p[3], p[4] + 0.003, p[5], 0, 1, 0, 0, 0);
      }
      for (let n = 0; n < pts.length - 1; n++) {
        const k = base + n * 2;
        ri.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    };
    const free: number[][] = [];
    for (let j = 0; j <= R; j++) {
      const a = xs[j][C - 1];
      const b = ys[j][C - 1];
      const x = xs[j][C];
      const y = ys[j][C];
      const t = Math.min(1, (w * C) / 1);
      free.push([x, y, j / R, x + (a - x) * t, y + (b - y) * t, j / R]);
    }
    strip(free);
    for (const [j, inward] of [
      [0, w * 3],
      [R, 1 - w * 3],
    ]) {
      const edge: number[][] = [];
      for (let i = 0; i <= C; i++) edge.push([xs[j][i], ys[j][i], j / R, xs[j][i], ys[j][i], inward]);
      strip(edge);
    }
    this.rewrite(this.rimB, rv, ri);
  }

  private rewrite(b: Builder, verts: number[], idx: number[]): void {
    if (b.getVerticesCount() > 0) {
      b.eraseVertices(0, b.getVerticesCount());
      b.eraseIndices(0, b.getIndicesCount());
    }
    b.appendVerticesInterleaved(verts);
    b.appendIndices(idx);
    b.updateMesh();
  }
}
