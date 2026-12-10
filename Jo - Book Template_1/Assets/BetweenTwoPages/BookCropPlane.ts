import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { mapQuad, Point2, Quad, validQuad } from "./LocalBookEdges";

const NAMES = ["Crop top left","Crop top right","Crop bottom left","Crop bottom right"];

export class BookCropPlane {
  private root:SceneObject;
  private handles:SceneObject[]=[];
  private border:MeshBuilder;
  private quad:Quad;
  private initial:Quad;
  private grabbed=-1;
  private owner:InteractorEvent["interactor"]|null=null;

  constructor(parent:SceneObject, source:Material) {
    this.root=global.scene.createSceneObject("Editable book crop");
    this.root.setParent(parent);
    this.root.layer=parent.layer;
    const line=source.clone();
    line.mainPass.baseColor=new vec4(.25,.87,1,1);
    line.mainPass.depthWrite=false;
    const handle=source.clone();
    handle.mainPass.baseColor=new vec4(.76,.97,1,1);
    handle.mainPass.depthWrite=false;
    this.border=this.makeBorder(line);
    for(let i=0;i<4;i++)this.handles.push(this.makeHandle(i,handle,line));
    this.root.enabled=false;
  }

  show(position:vec3, rotation:quat, quad:Quad):void {
    const t=this.root.getTransform();
    t.setWorldPosition(position);
    t.setWorldRotation(rotation);
    this.initial=quad.map(p=>({...p})) as Quad;
    this.quad=quad.map(p=>({...p})) as Quad;
    this.root.enabled=true;
    this.setEditing(true);
    this.draw();
  }

  setEditing(enabled:boolean):void {
    this.release();
    this.handles.forEach(handle=>handle.enabled=enabled);
  }

  hide():void {
    this.release();
    this.root.enabled=false;
  }

  destroy():void {
    this.root.destroy();
  }

  reset():void {
    this.release();
    this.quad=this.initial.map(p=>({...p})) as Quad;
    this.draw();
  }

  getCorners():Quad {
    return this.quad.map(p=>({...p})) as Quad;
  }

  getWorldCorners():vec3[] {
    const matrix=this.root.getTransform().getWorldTransform();
    return this.quad.map(p=>matrix.multiplyPoint(new vec3(p.x,p.y,0)));
  }

  private builder(count:number):MeshBuilder {
    const b=new MeshBuilder([{name:"position",components:3}]);
    b.topology=MeshTopology.Triangles;
    b.indexType=MeshIndexType.UInt16;
    b.appendVerticesInterleaved(new Array(count*12).fill(0));
    const indices:number[]=[];
    for(let i=0;i<count;i++){
      const n=i*4;
      indices.push(n,n+1,n+2,n,n+2,n+3,n+2,n+1,n,n+3,n+2,n);
    }
    b.appendIndices(indices);
    b.updateMesh();
    return b;
  }

  private makeBorder(material:Material):MeshBuilder {
    const visual=this.root.createComponent("Component.RenderMeshVisual");
    const b=this.builder(6);
    visual.mesh=b.getMesh();
    visual.mainMaterial=material;
    visual.setRenderOrder(90);
    return b;
  }

  private makeHandle(index:number,fill:Material,rim:Material):SceneObject {
    const host=global.scene.createSceneObject(NAMES[index]);
    host.setParent(this.root);
    host.layer=this.root.layer;
    this.diamond(host,rim,1.05,91);
    this.diamond(host,fill,.63,92);
    const collider=host.createComponent("Physics.ColliderComponent");
    const shape=Shape.createBoxShape();
    shape.size=new vec3(3.2,3.2,1.8);
    collider.shape=shape;
    collider.intangible=false;
    const target=host.createComponent(Interactable.getTypeName());
    target.allowMultipleInteractors=false;
    target.keepHoverOnTrigger=true;
    target.onTriggerStart.add((event)=>{
      if(event.propagationPhase!=="Target"||this.grabbed>=0)return;
      this.grabbed=index;
      this.owner=event.interactor;
    });
    target.onTriggerUpdate.add((event)=>{
      if(this.grabbed!==index||this.owner!==event.interactor||event.propagationPhase!=="Target")return;
      const p=this.hit(event);
      if(!p)return;
      const next=this.quad.slice() as Quad;
      next[index]={x:Math.max(-34,Math.min(34,p.x)),y:Math.max(-28,Math.min(28,p.y))};
      if(!validQuad(next,7))return;
      this.quad=next;
      this.draw();
    });
    const up=(event:InteractorEvent)=>{
      if(this.grabbed===index&&this.owner===event.interactor) this.release();
    };
    target.onTriggerEnd.add(up);
    target.onTriggerEndOutside.add(up);
    target.onTriggerCanceled.add(up);
    return host;
  }

  private diamond(host:SceneObject,material:Material,r:number,order:number):void {
    const mesh=this.builder(1);
    [[0,-r,.1],[r,0,.1],[0,r,.1],[-r,0,.1]].forEach((v,i)=>mesh.setVertexInterleaved(i,v));
    mesh.updateMesh();
    const part=global.scene.createSceneObject("Corner ink");
    part.setParent(host);
    part.layer=host.layer;
    const visual=part.createComponent("Component.RenderMeshVisual");
    visual.mesh=mesh.getMesh();
    visual.mainMaterial=material;
    visual.setRenderOrder(order);
  }

  private draw():void {
    const q=this.quad;
    const middleTop=mapQuad(q,.5,0), middleBottom=mapQuad(q,.5,1);
    const segments=[
      [q[0],q[1]],[q[1],q[3]],[q[3],q[2]],[q[2],q[0]],
      [middleTop,mapQuad(q,.5,.46)],[mapQuad(q,.5,.54),middleBottom],
    ];
    segments.forEach(([a,b],i)=>{
      const x=b.x-a.x,y=b.y-a.y, length=Math.hypot(x,y);
      const n=.065/Math.max(.001,length);
      const vertices=[
        [a.x+y*n,a.y-x*n,0],[b.x+y*n,b.y-x*n,0],
        [b.x-y*n,b.y+x*n,0],[a.x-y*n,a.y+x*n,0],
      ];
      vertices.forEach((v,k)=>this.border.setVertexInterleaved(i*4+k,v));
    });
    this.border.updateMesh();
    q.forEach((p,i)=>this.handles[i].getTransform().setLocalPosition(new vec3(p.x,p.y,.18)));
  }

  private hit(event:InteractorEvent):Point2|null {
    const inv=this.root.getTransform().getInvertedWorldTransform();
    const origin=event.interactor.startPoint,direction=event.interactor.direction;
    if(origin&&direction){
      const o=inv.multiplyPoint(origin), d=inv.multiplyDirection(direction);
      if(Math.abs(d.z)>.0001){
        const p=o.add(d.uniformScale(-o.z/d.z));
        return {x:p.x,y:p.y};
      }
    }
    const hit=event.interactor.targetHitPosition;
    if(!hit)return null;
    const p=inv.multiplyPoint(hit);
    return {x:p.x,y:p.y};
  }

  private release():void {
    this.grabbed=-1;
    this.owner=null;
  }
}
