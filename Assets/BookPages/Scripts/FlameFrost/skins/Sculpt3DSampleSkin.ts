// Reference / smoke skin for Sculpt3DHelpers (not registered in index.ts). Render with:
//   node tools/ff-preview/render-variant.mjs Assets/BookPages/Scripts/FlameFrost/skins/Sculpt3DSampleSkin.ts --side
import type { FF3DSkin, FF3DContext, FF3DModule, FF3DState } from "./FF3DSkinTypes";
import { MeshAcc3D, addSculptedWoman3D, addTorusRing, addFacetedCrystal, addHexColumn, addOrigamiWing, addBookBase3D, addLathe, spawn3D } from "./Sculpt3DHelpers";
import type { WomanPose } from "./Sculpt3DHelpers";

const skin: FF3DSkin = {
  id: "sculpt3d-sample", name: "Sculpt3D Sample", tagline: "Reference pure-3D skin: two sculpted women, armillary ring, crystal + basalt, origami wing.", pure3d: true,
  build(ctx: FF3DContext): FF3DModule[] {
    const root = global.scene.createSceneObject("sculpt3d sample"); root.setParent(ctx.parent); root.layer = ctx.parent.layer;
    const mk = (pose: WomanPose, x: number, temp: number, style: "crystal" | "brass") => {
      const a = new MeshAcc3D(); a.temp = temp;
      addSculptedWoman3D(a, { pose, base: [x, 0, 0.1], height: 9, hair: x < 0 ? "long" : "crown", yaw: x < 0 ? 0.3 : -0.3 });
      return spawn3D(ctx, root, "woman " + pose, a, style, { order: 10 });
    };
    const frost = mk("bound", -6, 0, "crystal"), flame = mk("kneeling", 6, 1, "brass");
    const free = [mk("triumphant", -3, 0.15, "crystal"), mk("reaching", 3, 0.85, "brass")];
    const deco = new MeshAcc3D(); deco.temp = 0.5;
    addTorusRing(deco, 4.2, 0.18, 40, 6, { pos: [0, 0, 6], rotX: 1.1 });
    addTorusRing(deco, 3.2, 0.14, 36, 6, { pos: [0, 0, 6], rotY: 0.9 });
    addLathe(deco, [[0.7, 0], [0.4, 0.8], [0.3, 2], [0.5, 3.2], [0.9, 4]], 10, { pos: [0, 0.5, 0.1] });
    const D = spawn3D(ctx, root, "deco", deco, "plasma", { order: 12 });
    const cr = new MeshAcc3D(); cr.tempAt = p => (p[0] < 0 ? 0 : 1);
    addFacetedCrystal(cr, [-10, 4, 0.1], [-10, 4, 5], 1.1, 6); addFacetedCrystal(cr, [-8.6, 5.5, 0.1], [-8.2, 5.2, 3], 0.7, 5);
    for (let i = 0; i < 4; i++) addHexColumn(cr, [8.5 + (i % 2) * 1.5, 4 - i * 0.9, 0.1], 2 + i * 0.8, 0.7, 0.05 * i);
    const C = spawn3D(ctx, root, "spires", cr, "crystal", { order: 11 });
    const wing = new MeshAcc3D(); wing.temp = 0.8;
    addOrigamiWing(wing, [0, 1, 7], [4, 0, 1.5], 2.2, 5); addOrigamiWing(wing, [0, 1, 7], [-4, 0, 1.5], 2.2, 5);
    const W = spawn3D(ctx, root, "wing", wing, "paper", { order: 13 });
    const book = new MeshAcc3D(); addBookBase3D(book, ctx.layout);
    const B = spawn3D(ctx, root, "book base", book, "plasma", { order: 9, tint: 0.35 });
    const all = [frost, flame, free[0], free[1], D, C, W, B];
    return [{
      update(s: FF3DState, dt: number) { frost.object.enabled = !s.freed; flame.object.enabled = !s.freed; free[0].object.enabled = !!s.freed; free[1].object.enabled = !!s.freed; },
      setVisible(v: boolean) { root.enabled = v; },
      destroy() { root.destroy(); },
    }];
  },
};
export default skin;
