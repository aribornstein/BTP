/** Thin brass affordances and an actual paper support between the page and the raised piece. */
export class PopupCue {
  private ring:RenderMeshVisual;
  private ringObject:SceneObject;
  private footObject:SceneObject;
  private supportObject:SceneObject;

  constructor(host:SceneObject, ringMesh:RenderMesh, footMesh:RenderMesh, supportMesh:RenderMesh,
      idle:Material, paper:Material) {
    this.ringObject=this.part(host,"Pinch outline",ringMesh,idle,61);
    this.ring=this.ringObject.getComponent("Component.RenderMeshVisual");
    this.footObject=this.part(host,"Page attachment",footMesh,paper,30);
    this.supportObject=this.part(host,"Folded paper support",supportMesh,paper,31);
  }

  update(radius:number,height:number,material:Material,carried:boolean):void {
    this.ring.mainMaterial=material;
    this.ringObject.getTransform().setLocalPosition(new vec3(0,0,.38));
    this.ringObject.getTransform().setLocalScale(new vec3(radius,radius,1));

    this.footObject.enabled=!carried&&height>.35;
    this.supportObject.enabled=this.footObject.enabled;
    this.footObject.getTransform().setLocalPosition(new vec3(0,0,.15-height));
    this.footObject.getTransform().setLocalScale(new vec3(radius*.7,radius*.46,1));
    this.supportObject.getTransform().setLocalPosition(new vec3(0,0,.18-height));
    this.supportObject.getTransform().setLocalScale(
      new vec3(radius*.46,radius*.32,Math.max(.05,height-.40)));
  }

  private part(host:SceneObject,name:string,mesh:RenderMesh,material:Material,order:number):SceneObject {
    const object=global.scene.createSceneObject(name);
    object.setParent(host);
    object.layer=host.layer;
    const visual=object.createComponent("Component.RenderMeshVisual");
    visual.mesh=mesh;
    visual.mainMaterial=material;
    visual.setRenderOrder(order);
    return object;
  }
}

function mesh(vertices:number[], triangles:number[]):RenderMesh {
  const builder=new MeshBuilder([{name:"position",components:3}]);
  builder.topology=MeshTopology.Triangles;
  builder.indexType=MeshIndexType.UInt16;
  builder.appendVerticesInterleaved(vertices);
  const twoSided:number[]=[];
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
    twoSided.push(a,b,c,c,b,a);
  }
  builder.appendIndices(twoSided);
  builder.updateMesh();
  return builder.getMesh();
}

export function popupCueMeshes():{ring:RenderMesh;foot:RenderMesh;support:RenderMesh} {
  const vertices:number[]=[];
  const triangles:number[]=[];
  // Four engraved arcs rather than a solid button disc over the drawing.
  for(let quadrant=0;quadrant<4;quadrant++){
    const offset=vertices.length/3;
    for(let i=0;i<=6;i++){
      const a=quadrant*Math.PI/2+.24+i*.15;
      vertices.push(.88*Math.cos(a),.88*Math.sin(a),0,Math.cos(a),Math.sin(a),0);
      if(i){
        const n=offset+2*i;
        triangles.push(n-2,n-1,n+1,n-2,n+1,n);
      }
    }
  }
  const foot=mesh([-.8,-.25,0,.8,-.25,0,1,.25,0,-1,.25,0],[0,1,2,0,2,3]);
  // Creased, triangular paper strut. Its base stays attached to the book.
  const support=mesh(
    [-1,-.7,0,1,-.7,0,.66,.55,0,-.66,.55,0,0,-.17,1,0,.25,.68],
    [0,1,4,0,4,5,0,5,3,1,2,5,1,5,4,2,3,5]
  );
  return {ring:mesh(vertices,triangles),foot,support};
}
