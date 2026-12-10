// Node module hooks so Lens TypeScript modules can be imported by `node --test`.
// - Extensionless relative imports ("./LocalBookEdges") resolve to ".ts" files.
// - "InteractionKit.lspkg/..." imports resolve to tiny stubs (the real package is packed).
const STUB = `
export class Interactable { static getTypeName(){ return "Interactable"; } }
export class InteractableManipulation { static getTypeName(){ return "InteractableManipulation"; } }
export class InteractorEvent {}
export const InteractorInputType = { None:0, LeftHand:1, RightHand:2, BothHands:3, Mobile:4, Mouse:32 };
export default {};
`;

export async function resolve(specifier, context, next) {
  if (specifier.startsWith("InteractionKit.lspkg/")) {
    return { url: "data:text/javascript," + encodeURIComponent(STUB), shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[cm]?[jt]s$/.test(specifier)) {
    try {
      return await next(specifier + ".ts", context);
    } catch {
      // fall through to the default resolution
    }
  }
  return next(specifier, context);
}
