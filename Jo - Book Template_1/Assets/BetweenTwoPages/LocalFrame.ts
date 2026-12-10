import { estimatePageEdges, imageGrid, pageSignature, Quad } from "./LocalBookEdges";

export class LocalFrame {
  private width:number;
  private height:number;
  private pixels:Uint8Array;

  constructor(texture:Texture) {
    const readable=ProceduralTextureProvider.createFromTexture(texture);
    this.width=readable.getWidth();
    this.height=readable.getHeight();
    this.pixels=new Uint8Array(this.width*this.height*4);
    (readable.control as ProceduralTextureProvider).getPixels(0,0,this.width,this.height,this.pixels);
  }

  private luma(u:number,v:number):number {
    const x=Math.max(0,Math.min(this.width-1,Math.floor(u*this.width)));
    // Procedural texture rows run upward; camera coordinates run top-down.
    const y=Math.max(0,Math.min(this.height-1,Math.floor((1-v)*this.height)));
    const offset=(y*this.width+x)*4;
    return .2126*this.pixels[offset]+.7152*this.pixels[offset+1]+.0722*this.pixels[offset+2];
  }

  edges():Quad|null {
    const sample=imageGrid(this.width,this.height,(x,y)=>this.luma(x,y));
    return estimatePageEdges(sample.gray,sample.width,sample.height);
  }

  signature(quad:Quad):Float32Array {
    return pageSignature((x,y)=>this.luma(x,y),quad);
  }
}
