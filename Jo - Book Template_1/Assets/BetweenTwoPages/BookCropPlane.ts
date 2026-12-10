import { mapQuad, Quad } from "./LocalBookEdges";

/** A passive trace, built only once a crop gesture has drawn an area. */
export class BookCropPlane {
  private root:SceneObject;
  private border:MeshBuilder;

  constructor(parent:SceneObject,source:Material) {
    this.root=global.scene.createSceneObject("Pinch crop trace");
    this.root.setParent(parent);
    this.root.layer=parent.layer;
    const material=source.clone();
    material.mainPass.baseColor=new vec4(.25,.87,1,1);
    material.mainPass.depthWrite=false;

    const border=new MeshBuilder([{name:"position",components:3}]);
    border.topology=MeshTopology.Triangles;
    border.indexType=MeshIndexType.UInt16;
    border.appendVerticesInterleaved(new Array(6*4*3).fill(0));
    const triangles:number[]=[];
    for(let i=0;i<6;i++){
      const n=i*4;
      triangles.push(n,n+1,n+2,n,n+2,n+3,n+2,n+1,n,n+3,n+2,n);
    }
    border.appendIndices(triangles);
    border.updateMesh();
    this.border=border;

    const visual=this.root.createComponent("Component.RenderMeshVisual");
    visual.mesh=border.getMesh();
    visual.mainMaterial=material;
    visual.setRenderOrder(90);
    this.root.enabled=false;
  }

  show(position:vec3,rotation:quat,q:Quad):void {
    const t=this.root.getTransform();
    t.setWorldPosition(position);
    t.setWorldRotation(rotation);
    const segments=[
      [q[0],q[1]],[q[1],q[3]],[q[3],q[2]],[q[2],q[0]],
      [mapQuad(q,.5,0),mapQuad(q,.5,.46)],[mapQuad(q,.5,.54),mapQuad(q,.5,1)],
    ];
    segments.forEach(([a,b],i)=>{
      const x=b.x-a.x,y=b.y-a.y,length=Math.hypot(x,y);
      const n=.065/Math.max(.001,length);
      const vertices=[
        [a.x+y*n,a.y-x*n,0],[b.x+y*n,b.y-x*n,0],
        [b.x-y*n,b.y+x*n,0],[a.x-y*n,a.y+x*n,0],
      ];
      vertices.forEach((v,k)=>this.border.setVertexInterleaved(i*4+k,v));
    });
    this.border.updateMesh();
    this.root.enabled=true;
  }

  hide():void {
    this.root.enabled=false;
  }

  destroy():void {
    this.root.destroy();
  }
}
