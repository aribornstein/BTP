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
  lastGlow.set(mat, color);
  try {
    mat.mainPass.baseColor = color;
  } catch (e) {
    // a base without baseColor keeps its own tint
  }
}

/** Forget cached tints (call when materials are destroyed). */
export function forgetGlow(mat: Material | null): void {
  if (mat) lastGlow.delete(mat);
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

/** Shared palette. Additive display: brightness is opacity, so cues never go below ~0.3. */
export const BRASS = new vec4(1.0, 0.76, 0.4, 1);
export const CUE = new vec4(1.0, 0.93, 0.76, 1);
export const WARM = new vec4(1.0, 0.82, 0.55, 1);
/** The two pages of a spread contrast: the left page cool, the right page warm (storyboard art). */
export const LEFT_TINT = new vec4(0.72, 0.87, 1.0, 1);
export const RIGHT_TINT = new vec4(1.0, 0.7, 0.4, 1);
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

/** Scale a glow color's intensity (additive: darker = fainter). */
export function dim(c: vec4, k: number): vec4 {
  return new vec4(c.x * k, c.y * k, c.z * k, c.w);
}
