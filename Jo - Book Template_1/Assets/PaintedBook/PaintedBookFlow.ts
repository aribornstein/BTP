import { BookPagesUI } from "../BookPages/Scripts/BookPagesUI";
import { BookPagesDepthCache } from "../BookPages/Scripts/BookPagesDepthCache";
import { BetweenPagesPuzzle } from "../BetweenTwoPages/BetweenPagesPuzzle";
import { BookCropPlane } from "../BetweenTwoPages/BookCropPlane";
import { Book3D } from "../BetweenTwoPages/Book3D";
import { LocalFrame } from "../BetweenTwoPages/LocalFrame";
import { manualQuad, mapQuad, Quad, signatureDistance, validQuad } from "../BetweenTwoPages/LocalBookEdges";

type Phase = "consent"|"scanning"|"crop"|"reading"|"stopped";
type Placement = {position:vec3;rotation:quat;corners:Quad};
const MANUAL_DISTANCE_CM=64;
const SCAN_DEADLINE_SECONDS=3;
// Camera pixels are read at most a few times per scan, a second apart, and only with depth ready.
const EDGE_READS_PER_SCAN=3;
const EDGE_READ_INTERVAL_SECONDS=1;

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
  @input bookLiftScale:number=1.6;
  @input bookLiftCm:number=7;

  private phase:Phase="consent";
  private crop:BookCropPlane;
  private book:Book3D|null=null;
  private measured:Quad|null=null;
  private edgeReads=0;
  private depth:BookPagesDepthCache|null=null;
  private placement:Placement|null=null;
  private bookCorners:vec3[]=[];
  private pending:{crop:Placement;world:vec3[]}|null=null;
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
      this.book?.destroy();
    });
  }

  private start():void {
    this.editorDemo=this.simulateBookInPreview&&global.deviceInfoSystem.isEditor();
    this.artworkRoot.enabled=false;
    this.eye.enabled=false;
    this.bird.enabled=false;
    this.crop=new BookCropPlane(this.getSceneObject(),this.cropMaterial);
    try {
      this.book=new Book3D({
        camera:this.camera,
        artwork:this.artworkRoot,
        material:this.cropMaterial??null,
        liftScale:this.bookLiftScale,
        liftCm:this.bookLiftCm,
      });
    } catch(error) {
      print("[Between Two Pages] 3D book unavailable; the art stays on the page: "+error);
      this.book=null;
    }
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
        this.beginCrop();
        return;
      case "crop":
        this.scanCrop();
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
      this.beginCrop(true);
      return;
    }
    this.depth?.stop();
    this.depth=null;
    this.phase="stopped";
    this.show("Detection is off","Try again",false);
  }

  private beginCrop(reuse=false):void {
    this.depth?.stop();
    this.depth=null;
    this.pending=null;
    this.baseline=null;
    this.candidate=null;
    this.artworkRoot.enabled=false;
    this.book?.hide();
    this.measured=null;
    this.edgeReads=0;
    const placement=reuse&&this.placement?this.placement:this.manualPlacement(manualQuad());
    this.placement=placement;
    this.phase="crop";
    this.menu.setCompact(true);
    this.menu.verticalOffsetCm=16.2;
    this.crop.show(placement.position,placement.rotation,placement.corners);
    this.show("Fit the four corners to the book.","OK",true,"Reset");
    print("[Between Two Pages] Manual crop ready; camera scan has not started.");
  }

  private scanCrop():void {
    if(!this.placement)return;
    const crop={...this.placement,corners:this.crop.getCorners()};
    this.pending={crop,world:this.crop.getWorldCorners()};
    this.crop.setEditing(false);
    this.measured=null;
    this.edgeReads=0;
    this.phase="scanning";
    this.show("Checking edges inside your crop…","",false);
    this.deadline=getTime()+(this.editorDemo ? .35 : SCAN_DEADLINE_SECONDS);
    this.nextCapture=getTime()+.1;
    if(!this.editorDemo){
      this.depth=new BookPagesDepthCache(this.camera.getComponent("Component.Camera"));
      this.depth.start();
    }
  }

  private update():void {
    const now=getTime();
    this.book?.update();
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
    const pending=this.pending;
    if(!pending)return;
    const cache=this.depth, editor=global.deviceInfoSystem.isEditor(), late=now>=this.deadline;
    // On device, wait for a paired depth frame before spending a camera pixel read.
    if(cache&&!editor&&!late&&!cache.isDepthAvailable())return;
    const id=cache?.snapshot()??null;
    if(id===null){
      if(late)this.place(pending.crop,false);
      return;
    }
    try {
      const points=pending.world.map(p=>cache!.worldToColorUv(id,p));
      if(points.some(p=>!p||p.x<.012||p.x>.988||p.y<.012||p.y>.988)) {
        if(late){
          this.depth?.stop();
          this.depth=null;
          this.phase="crop";
          this.crop.setEditing(true);
          this.show("Keep all four crop corners in view.","OK",true,"Reset");
        }
        return;
      }
      const roi=points.map(p=>({x:p!.x,y:p!.y})) as Quad;
      // Camera pixels are read only a few times per scan; the crop-relative result is reused.
      if(this.edgeReads<EDGE_READS_PER_SCAN){
        this.edgeReads++;
        this.nextCapture=now+EDGE_READ_INTERVAL_SECONDS;
        const texture=cache!.getSnapshotTexture(id);
        const read=texture&&validQuad(roi,.009)?new LocalFrame(texture).edges(roi):null;
        if(read)this.measured=read;
      }
      const detected=this.measured;
      const refinedUV=detected?.map(p=>mapQuad(roi,p.x,p.y)) as Quad|undefined;
      const depth=this.depthPlacement(cache!,id,refinedUV??roi,true);
      if(!depth && !editor && !late) return;
      const fallback=detected?{...pending.crop,
        corners:detected.map(p=>mapQuad(pending.crop.corners,p.x,p.y)) as Quad}:pending.crop;
      this.place(depth??fallback,Boolean(detected));
    } catch(error) {
      print("[Between Two Pages] Edge read unavailable; retaining the manual crop: "+error);
      this.place(pending.crop,false);
    } finally {
      cache!.dispose(id);
    }
  }

  private depthPlacement(cache:BookPagesDepthCache,id:number,quad:Quad,requireDepth:boolean):Placement|null {
    const probes=[[.06,.06],[.94,.06],[.06,.94],[.94,.94]];
    const hits=probes.map(([u,v])=>{
      const p=mapQuad(quad,u,v);
      return cache.backProject(id,new vec2(p.x,p.y));
    });
    if(hits.some(p=>!p||(requireDepth&&!p.fromDepth)))return null;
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

  private place(placement:Placement, foundEdges:boolean):void {
    this.placement=placement;
    this.pending=null;
    this.depth?.stopDepthTracking();
    this.crop.hide();
    // Book3D hooks in here: the confirmed/refined crop becomes the lifted 3D book (flat overlay fallback).
    this.placeArtwork(placement.corners);
    this.bookCorners=placement.corners.map(p=>placement.position.add(
      placement.rotation.multiplyVec3(new vec3(p.x,p.y,0))));
    this.puzzle.setCrop(placement.corners);
    this.phase="reading";
    this.baseline=null;
    this.candidate=null;
    this.nextCapture=getTime()+.3;
    this.solvedPrompt=false;
    const spread=this.editorDemo?Math.max(0,Math.min(3,Math.round(this.previewStartSpread)-1)):this.puzzle.index;
    this.puzzle.openChapter(spread,this.editorDemo);
    this.menu.getSceneObject().enabled=false;
    print("[Between Two Pages] Artwork mapped to "+(foundEdges?"detected edges inside the crop.":"the confirmed manual crop."));
  }

  /** The page faces ride on the 3D book when it is available; otherwise they lie on the real page. */
  private placeArtwork(corners:Quad):void {
    const placement=this.placement!;
    if(this.book){
      try {
        this.book.show(placement.position,placement.rotation,corners);
        return;
      } catch(error) {
        print("[Between Two Pages] 3D book failed; keeping the flat overlay: "+error);
        try { this.book.hide(); } catch(_) { /* already reported */ }
        this.book=null;
      }
    }
    const t=this.artworkRoot.getTransform();
    const normal=placement.rotation.multiplyVec3(vec3.forward());
    t.setWorldPosition(placement.position.add(normal.uniformScale(.22)));
    t.setWorldRotation(placement.rotation);
    t.setWorldScale(new vec3(1,1,1));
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
