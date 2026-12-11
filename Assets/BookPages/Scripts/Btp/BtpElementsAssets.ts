/**
 * Optional Flame & Frost GLB dressing for Spread III. Every load is guarded: a missing or
 * non-prefab asset is skipped and the procedural FlameFrost3D geometry stands alone.
 * Props are in the canonical (z-up) frame under the pose root, so Y-up GLBs are tilted +90 deg about X.
 */
import { FRAME_H, FRAME_W } from "../FlameFrost/FlameFrost3D";

const tryPrefab = (load: () => Asset): ObjectPrefab | null => {
  try {
    const a = load() as any;
    if (a && typeof a.instantiate === "function") return a as ObjectPrefab;
  } catch (e) {
    print("[BtpElementsAssets] missing prop: " + e);
  }
  return null;
};

const place = (pf: ObjectPrefab | null, parent: SceneObject, x: number, y: number, s: number): SceneObject | null => {
  if (!pf) return null;
  try {
    const o = pf.instantiate(parent);
    const t = o.getTransform();
    t.setLocalPosition(new vec3(x, y, 0));
    t.setLocalRotation(quat.angleAxis(Math.PI / 2, vec3.right()));
    t.setLocalScale(new vec3(s, s, s));
    return o;
  } catch (e) {
    print("[BtpElementsAssets] prop failed: " + e);
    return null;
  }
};

/** Low relief figures flanking the wings and a sculpted fire at the warm side. Returns the objects placed. */
export function attachFlameFrostAssets(parent: SceneObject): SceneObject[] {
  const out: SceneObject[] = [];
  const add = (o: SceneObject | null) => { if (o) out.push(o); };
  add(place(tryPrefab(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/frost-woman-relief.glb")), parent, -FRAME_W * 0.46, -FRAME_H * 0.3, 0.3));
  add(place(tryPrefab(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/flame-woman-relief.glb")), parent, FRAME_W * 0.46, -FRAME_H * 0.3, 0.3));
  add(place(tryPrefab(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/sculpted-fire.glb")), parent, FRAME_W * 0.3, -FRAME_H * 0.3, 0.8));
  return out;
}

export type MovingPropKey = "baluster" | "valve" | "casing";

export interface MovingPropDef {
  key: MovingPropKey;
  name: string;
  /** Size relative to Jo's page scale (J). */
  scale: number;
  /** Light floor passed to lightJoProp. */
  floor: number;
  prefab: ObjectPrefab | null;
}

/** The props that follow the baluster, valve and ice casing; the view poses them each frame.
 *  A null prefab (missing GLB) means the procedural geometry stands alone. */
export function loadMovingProps(): MovingPropDef[] {
  const dir = (load: () => Asset) => tryPrefab(load);
  return [
    { key: "baluster", name: "IvoryBaluster", scale: 0.5, floor: 0.35, prefab: dir(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/ivory-baluster.glb")) },
    { key: "valve", name: "BrassHeatValve", scale: 0.45, floor: 0.4, prefab: dir(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/brass-heat-valve.glb")) },
    { key: "casing", name: "GlacialCasing", scale: 0.6, floor: 0.4, prefab: dir(() => requireAsset("../../3D_assets_2-4/3 - Flame and Frost/glacial-casing.glb")) },
  ];
}
