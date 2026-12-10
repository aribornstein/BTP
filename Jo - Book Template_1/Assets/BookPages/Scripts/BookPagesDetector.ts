import { BookPagesDetection } from "./BookPagesSceneContracts";
import { mapQuad } from "../../BetweenTwoPages/LocalBookEdges";
import { LocalFrame } from "../../BetweenTwoPages/LocalFrame";

/** Local edge detector kept compatible with the earlier Book Pages scene. */
export class BookPagesDetector {
  detect(texture:Texture):BookPagesDetection {
    try {
      const corners=new LocalFrame(texture).edges();
      if(corners){
        const left=mapQuad(corners,.25,.5), right=mapQuad(corners,.75,.5);
        return {outcome:"found",leftUv:new vec2(left.x,left.y),rightUv:new vec2(right.x,right.y),message:"Page edges detected"};
      }
      return {outcome:"notFound",leftUv:null,rightUv:null,message:"No reliable page edges"};
    } catch(error) {
      return {outcome:"error",leftUv:null,rightUv:null,message:String(error)};
    }
  }
}
