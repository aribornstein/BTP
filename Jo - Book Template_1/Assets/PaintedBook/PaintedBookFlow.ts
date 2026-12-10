import { BookPagesUI } from "../BookPages/Scripts/BookPagesUI";
import { BookPagesDepthCache } from "../BookPages/Scripts/BookPagesDepthCache";
import { BetweenPagesPuzzle } from "../BetweenTwoPages/BetweenPagesPuzzle";
import { BookCropPlane } from "../BetweenTwoPages/BookCropPlane";
import { LocalFrame } from "../BetweenTwoPages/LocalFrame";
import { manualQuad, mapQuad, Quad, signatureDistance, validQuad } from "../BetweenTwoPages/LocalBookEdges";

type Phase = "consent"|"scanning"|"crop"|"reading"|"stopped";
type Placement = {position:vec3;rotation:quat;corners:Quad};
const MANUAL_DISTANCE_CM=64;
const SCAN_DEADLINE_SECONDS=3;

@component
export class PaintedBookFlow extends BaseScriptComponent {
  @input menu:BookPagesUI;
  @input camera:SceneObject;
  @input artworkRoot:SceneObject;
  @input eye:SceneObject;
  @input bird:SceneObject;
  @input puzzle:BetweenPagesPuzzle;
  @input cropMaterial:Material;
  @input simulateBookInPreview:boolean=true;
  @input previewStartSpread:number=1;

  private phase:Phase="consent";
  private crop:BookCropPlane;
  private depth:BookPagesDepthCache|null=null;
  private placement:Placement|null=null;
  private bookCorners:vec3[]=[];
  private deadline=0;
  private nextCapture=0;
  private editorDemo=false;
  private baseline:Float32Array|null=null;
  private candidate:Float32Array|null=null;
  private solvedPrompt=false;

  onAwake():void {
    this.createEvent("OnStartEvent").bind(()=>this.start());
    this.createEvent("OnDestroyEvent").bind(()=>{
      this.depth?.stop();
      this.crop?.destroy();
    });
  }

  private start():void {
    this.editorDemo=this.simulateBookInPreview&&global.deviceInfoSystem.isEditor();
    this.artworkRoot.enabled=false;
    this.eye.enabled=false;
    this.bird.enabled=false;
    this.crop=new BookCropPlane(this.getSceneObject(),this.cropMaterial);
    this.menu.followGaze=true;
    this.menu.onDetectRequested.add(()=>this.accept());
    this.menu.onDeclined.add(()=>this.decline());
    this.show("Do you wish to detect a book?\nEdges are processed on this device.","Yes",true);
    this.createEvent("UpdateEvent").bind(()=>this.update());
  }

  private accept():void {
    switch(this.phase){
      case "stopped":
        this.phase="consent";
        this.show("Do you wish to detect a book?\nEdges are processed on this device.","Yes",true);
        return;
      case "consent":
        this.beginScan();
        return;
      case "crop":
        this.confirmCrop();
        return;
      case "reading":
        if(this.puzzle.solved)this.nextChapter();
        return;
    }
  }

  private decline():void {
    if(this.phase==="crop") {
      this.crop.reset();
      return;
    }
    if(this.phase==="reading") {
      this.beginScan();
      return;
    }
    this.depth?.stop();
    this.depth=null;
    this.phase="stopped";
    this.show("Detection is off","Try again",false);
  }

  private beginScan():void {
    this.depth?.stop();
    this.depth=null;
    this.baseline=null;
    this.candidate=null;
    this.artworkRoot.enabled=false;
    this.crop.hide();
    this.phase="scanning";
    this.menu.setCompact(true);
    this.menu.verticalOffsetCm=16.2;
    this.show(this.editorDemo?"Preparing the editable crop…":"Finding page edges on-device…","",false);
    this.deadline=getTime()+(this.editorDemo ? .35 : SCAN_DEADLINE_SECONDS);
    this.nextCapture=getTime()+.10;
    if(!this.editorDemo){
      this.depth=new BookPagesDepthCache(this.camera.getComponent("Component.Camera"));
      this.depth.start();
    }
  }

  private update():void {
    const now=getTime();
    if(this.phase==="scanning"&&now>=this.nextCapture) {
      this.nextCapture=now+.25;
      this.scan(now);
      return;
    }
    if(this.phase!=="reading")return;
    if(this.puzzle.solved&&!this.solvedPrompt){
      this.solvedPrompt=true;
      this.show(this.puzzle.last?"The book is complete":"Turn the physical page or choose Next",
        this.puzzle.last?"Restart":"Next",true,"Reframe");
    }
    if(this.depth&&now>=this.nextCapture&&(!this.baseline||(this.puzzle.solved&&!this.puzzle.last))){
      this.nextCapture=now+1;
      this.checkPageTurn();
    }
  }

  private scan(now:number):void {
    const cache=this.depth,id=cache?.snapshot()??null;
    if(id===null){
      if(now>=this.deadline)this.openCrop(this.manualPlacement(manualQuad()),false);
      return;
    }
    try {
      const texture=cache!.getSnapshotTexture(id);
      const measured=texture?new LocalFrame(texture).edges():null;
      const selection=measured??manualQuad();
      const depth=this.depthPlacement(cache!,id,selection);
      if(!depth && !global.deviceInfoSystem.isEditor() && now<this.deadline) return;
      this.openCrop(depth??this.manualPlacement(selection),Boolean(measured));
    } catch(error) {
      print("[Between Two Pages] Local edge read failed; using an editable crop: "+error);
      this.openCrop(this.manualPlacement(manualQuad()),false);
    } finally {
      cache!.dispose(id);
    }
  }

  private depthPlacement(cache:BookPagesDepthCache,id:number,quad:Quad):Placement|null {
    const probes=[[.06,.06],[.94,.06],[.06,.94],[.94,.94]];
    const hits=probes.map(([u,v])=>{
      const p=mapQuad(quad,u,v);
      return cache.backProject(id,new vec2(p.x,p.y));
    });
    if(hits.some(p=>!p?.fromDepth))return null;
    const points=hits.map(p=>p!.position);
    const center=points[0].add(points[1]).add(points[2]).add(points[3]).uniformScale(.25);
    const expanded=points.map(point=>center.add(point.sub(center).uniformScale(1/.88)));
    return this.fit(expanded);
  }

  private manualPlacement(quad:Quad):Placement {
    const camera=this.camera.getComponent("Component.Camera");
    const transform=this.camera.getTransform();
    const points=quad.map(p=>camera.screenSpaceToWorldSpace(new vec2(p.x,p.y),MANUAL_DISTANCE_CM));
    const fit=this.fit(points);
    if(fit)return fit;
    return {
      position:transform.getWorldPosition().sub(transform.forward.uniformScale(MANUAL_DISTANCE_CM)),
      rotation:transform.getWorldRotation(),
      corners:[{x:-12,y:8},{x:12,y:8},{x:-12,y:-8},{x:12,y:-8}],
    };
  }

  private fit(points:vec3[]):Placement|null {
    const [tl,tr,bl,br]=points;
    const across=tr.sub(tl).add(br.sub(bl)).uniformScale(.5);
    const up=tl.sub(bl).add(tr.sub(br)).uniformScale(.5);
    if(across.length<7||across.length>61||up.length<5||up.length>44)return null;
    const position=tl.add(tr).add(bl).add(br).uniformScale(.25);
    let normal=across.cross(up);
    if(normal.length<1)return null;
    normal=normal.normalize();
    if(normal.dot(this.camera.getTransform().getWorldPosition().sub(position))<0)normal=normal.uniformScale(-1);
    const rotation=quat.lookAt(normal,up.normalize());
    const right=rotation.multiplyVec3(vec3.right()), vertical=rotation.multiplyVec3(vec3.up());
    const corners=points.map(point=>{
      const delta=point.sub(position);
      return {x:delta.dot(right),y:delta.dot(vertical)};
    }) as Quad;
    return validQuad(corners,9)?{position,rotation,corners}:null;
  }

  private openCrop(placement:Placement, foundEdges:boolean):void {
    this.placement=placement;
    this.phase="crop";
    this.depth?.stopDepthTracking();
    this.crop.show(placement.position,placement.rotation,placement.corners);
    const status=foundEdges?"Edges found. Adjust the corners.":"Drag the corners to fit the book.";
    this.show(status,"OK",true,"Reset");
    print("[Between Two Pages] Editable crop ready ("+(foundEdges?"edge proposal":"manual")+")");
  }

  private confirmCrop():void {
    if(!this.placement)return;
    const corners=this.crop.getCorners();
    this.bookCorners=this.crop.getWorldCorners();
    this.crop.hide();
    const t=this.artworkRoot.getTransform();
    const normal=this.placement.rotation.multiplyVec3(vec3.forward());
    t.setWorldPosition(this.placement.position.add(normal.uniformScale(.22)));
    t.setWorldRotation(this.placement.rotation);
    t.setLocalScale(new vec3(1,1,1));
    this.puzzle.setCrop(corners);
    this.phase="reading";
    this.baseline=null;
    this.candidate=null;
    this.nextCapture=getTime()+.3;
    this.solvedPrompt=false;
    const spread=this.editorDemo?Math.max(0,Math.min(3,Math.round(this.previewStartSpread)-1)):this.puzzle.index;
    this.puzzle.openChapter(spread,this.editorDemo);
    this.menu.getSceneObject().enabled=false;
    print("[Between Two Pages] Crop locked. Artwork follows the four fitted corners.");
  }

  private checkPageTurn():void {
    const cache=this.depth,id=cache?.snapshot()??null;
    if(id===null)return;
    try {
      const texture=cache!.getSnapshotTexture(id);
      if(!texture)return;
      const cam=this.camera.getComponent("Component.Camera");
      const project=(point:vec3)=>{
        const uv=cam.worldSpaceToScreenSpace(point);
        return {x:uv.x,y:uv.y};
      };
      const [tl,tr,bl,br]=this.bookCorners;
      const quad:Quad=[project(tl),project(tr),project(bl),project(br)];
      if(quad.some(p=>p.x<.015||p.x>.985||p.y<.015||p.y>.985)||!validQuad(quad,.012))return;
      const sample=new LocalFrame(texture).signature(quad);
      if(!this.baseline){this.baseline=sample;return;}
      if(signatureDistance(this.baseline,sample)<.19){this.candidate=null;return;}
      if(this.candidate&&signatureDistance(this.candidate,sample)<.09){
        this.nextChapter(sample);
      }else this.candidate=sample;
    } catch(error) {
      print("[Between Two Pages] Local page check unavailable: "+error);
      cache!.stop();
      this.depth=null;
    } finally {
      cache!.dispose(id);
    }
  }

  private nextChapter(newPage:Float32Array|null=null):void {
    if(this.puzzle.last)this.puzzle.resetChapter();
    else if(!this.puzzle.openChapter(this.puzzle.index+1))return;
    this.solvedPrompt=false;
    this.candidate=null;
    this.baseline=newPage;
    this.menu.getSceneObject().enabled=false;
  }

  private show(status:string,label:string,secondary:boolean,secondaryLabel="No"):void {
    this.menu.getSceneObject().enabled=true;
    this.menu.setStatus(status);
    this.menu.setActions(label,secondary,secondaryLabel);
  }
}
