// Swappable Flame & Frost 3D skin. A skin replaces the whole baseline set (Baluster3D, Women3D, Ice3D, Fire3D)
// with its own modules. Uses only the frozen FF3DContext / FF3DModule / FF3DState contract (see ../FF3DTypes.ts).
import type { FF3DContext, FF3DModule, FF3DState, FF3DLayout } from "../FF3DTypes";

export type { FF3DContext, FF3DModule, FF3DState, FF3DLayout };

export interface FF3DSkin {
  id: string;       // registry key, lower-case, e.g. "baseline", "crystal-cathedral"
  name: string;     // human title
  tagline: string;  // one line pitch
  /** Optional: true = 100% volumetric 3D, no atlas sprites. The preview renders it over a 3D book silhouette (see CONTRACT_3D.md). */
  pure3d?: boolean;
  /** Builds every module for the spread. Parent all SceneObjects under ctx.parent. May throw; the host retires the skin. */
  build(ctx: FF3DContext): FF3DModule[];
}
