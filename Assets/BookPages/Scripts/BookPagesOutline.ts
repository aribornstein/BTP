/**
 * BookPagesOutline — plain TS helper (not a @component).
 *
 * Owns: a 4-edge glowing rectangle built from one shared unit quad mesh (MeshBuilder) and a
 *   tinted clone of the ice additive material. Used two ways:
 *   - showScreenRect(): the live crop rectangle, drawn in a camera-facing plane while framing.
 *   - showQuad(): the locked book outline, drawn flat on the table after placement.
 * Expects: a Material (may be null: the outline is then silently disabled).
 * Must not: read input, touch UI, or create meshes/materials after construction.
 */

import { BookPagesCropRect, OUTLINE_COLOR } from "./BookPagesSceneContracts";

const LOG_PREFIX = "[BookPagesOutline] ";

interface Edge {
  obj: SceneObject;
  tr: Transform;
}

export class BookPagesOutline {
  private root: SceneObject | null = null;
  private edges: Edge[] = [];

  constructor(material: Material | null) {
    if (!material) {
      print(LOG_PREFIX + "no material, outline disabled");
      return;
    }
    try {
      const mat = material.clone();
      try {
        mat.mainPass.baseColor = OUTLINE_COLOR;
      } catch (e) {
        // material without baseColor: keep its own tint
      }
      try {
        mat.mainPass.twoSided = true;
      } catch (e) {
        // optional
      }
      const mesh = BookPagesOutline.buildQuadMesh();
      this.root = global.scene.createSceneObject("BookPagesOutline");
      for (let i = 0; i < 4; i++) {
        const obj = global.scene.createSceneObject("OutlineEdge_" + i);
        obj.setParent(this.root);
        const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
        rmv.mesh = mesh;
        rmv.mainMaterial = mat;
        this.edges.push({ obj: obj, tr: obj.getTransform() });
      }
      this.root.enabled = false;
    } catch (e) {
      print(LOG_PREFIX + "build failed: " + e);
      this.root = null;
      this.edges = [];
    }
  }

  /** Draw a screen-space rect at a fixed distance in front of the camera, facing it. */
  showScreenRect(camera: Camera, rect: BookPagesCropRect, depthCm: number, thicknessCm: number): void {
    if (!this.root) return;
    const corners = [
      camera.screenSpaceToWorldSpace(new vec2(rect.min.x, rect.min.y), depthCm),
      camera.screenSpaceToWorldSpace(new vec2(rect.max.x, rect.min.y), depthCm),
      camera.screenSpaceToWorldSpace(new vec2(rect.max.x, rect.max.y), depthCm),
      camera.screenSpaceToWorldSpace(new vec2(rect.min.x, rect.max.y), depthCm),
    ];
    this.showQuad(corners, camera.getTransform().getWorldPosition(), thicknessCm);
  }

  /** Draw the closed loop corners[0..3], each edge facing the viewer position. */
  showQuad(corners: vec3[], viewerPos: vec3, thicknessCm: number): void {
    if (!this.root || corners.length !== 4) return;
    for (let i = 0; i < 4; i++) {
      this.placeEdge(this.edges[i], corners[i], corners[(i + 1) % 4], viewerPos, thicknessCm);
    }
    this.root.enabled = true;
  }

  hide(): void {
    if (this.root) this.root.enabled = false;
  }

  private placeEdge(edge: Edge, a: vec3, b: vec3, viewerPos: vec3, thickness: number): void {
    const d = b.sub(a);
    const len = d.length;
    if (len < 1e-3) {
      edge.obj.enabled = false;
      return;
    }
    edge.obj.enabled = true;
    const x = d.uniformScale(1 / len);
    const mid = a.add(b).uniformScale(0.5);
    // Quad faces +Z: point it at the viewer, made perpendicular to the edge.
    let z = viewerPos.sub(mid);
    z = z.sub(x.uniformScale(z.dot(x)));
    if (z.length < 1e-4) {
      z = Math.abs(x.y) < 0.9 ? vec3.up().cross(x) : vec3.right().cross(x);
    }
    z = z.normalize();
    const y = z.cross(x);
    edge.tr.setWorldPosition(mid);
    edge.tr.setWorldRotation(quat.lookAt(z, y));
    edge.tr.setWorldScale(new vec3(len + thickness, thickness, 1));
  }

  private static buildQuadMesh(): RenderMesh {
    const builder = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "normal", components: 3, normalized: true },
      { name: "texture0", components: 2 },
    ]);
    builder.topology = MeshTopology.Triangles;
    builder.indexType = MeshIndexType.UInt16;
    // 1x1 quad centered at origin, facing +Z.
    builder.appendVerticesInterleaved([
      -0.5, -0.5, 0, 0, 0, 1, 0, 0,
      0.5, -0.5, 0, 0, 0, 1, 1, 0,
      0.5, 0.5, 0, 0, 0, 1, 1, 1,
      -0.5, 0.5, 0, 0, 0, 1, 0, 1,
    ]);
    builder.appendIndices([0, 1, 2, 0, 2, 3]);
    builder.updateMesh();
    return builder.getMesh();
  }
}
