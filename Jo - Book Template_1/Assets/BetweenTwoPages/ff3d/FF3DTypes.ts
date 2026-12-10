// Frozen contract for the Flame & Frost real-3D layer. Do not change signatures without the integrator.
// All modules build plain runtime SceneObjects + RenderMeshVisual/MeshBuilder; no Scene.scene edits.

/** Per-frame state, mapped by FlameFrost3D from engine.js derived Flame & Frost state. All 0..1 unless noted. */
export type FF3DState = {
  t: number;            // seconds since spread opened
  valve: number;        // valve opening
  tilt: number;         // signed -1..1; >0 = flame page lower, ice page above
  heat: number;         // heat reaching the ice
  flow: number;         // share of baluster channel carrying heat (drives the climbing heat ribbon)
  fire: number;         // flame intensity (0.05..1); drops as meltwater calms it
  frost: number;        // frost coverage on the frost page
  crack: number;        // continuous crack amount
  crackStage: number;   // latched 0..4 (4 = casing loose)
  melt: number;         // meltwater production at the ice
  water: number;        // meltwater actually reaching the fire
  icicles: number;      // refreezing drips (too much heat stream)
  calm: boolean;        // fire calmed by meltwater
  icePull: number;      // 0..1 how far the ice casing is pulled free
  freed: boolean;       // WIN: both women freed together (latches true)
};

/**
 * Layout in the art pose root's local space (same space Jo's sprites use).
 * Page coords: u 0..1 left->right across the whole spread (frost page u<0.5, flame page u>0.5, spine u=0.5),
 * v 0..1 bottom->top. toLocal(u, v, h) returns local position; h = height above the page in the same
 * units as cm (h=cm means 1 cm off the paper). +Z of local space points out of the page toward the viewer.
 */
export type FF3DLayout = {
  toLocal(u: number, v: number, h: number): vec3;
  cm: number;                 // local units per real centimetre
  pageWidth: number;          // local units, one page
  pageHeight: number;         // local units
  anchors: {
    fire: { u: number; v: number };      // flame source on the flame page
    ice: { u: number; v: number };       // the ice block held by the frost woman
    baluster: { u: number; v0: number; v1: number }; // column on the spine, bottom..top
    frostWoman: { u: number; v: number }; // figure centre
    flameWoman: { u: number; v: number };
    hands: { u: number; v: number };     // where the two women's hands meet when freed
  };
};

export type FF3DContext = {
  parent: SceneObject;   // create all objects under this (already positioned on the book pose)
  material: Material;    // base material to clone (unlit, has mainPass.baseTex & baseColor) — clone per visual
  atlas: Texture;        // FlameFrostAtlas.png (Jo's painted sprites)
  layout: FF3DLayout;
};

export interface FF3DModule {
  update(s: FF3DState, dt: number): void; // called every frame while spread III is open
  setVisible(v: boolean): void;
  destroy(): void;
}
