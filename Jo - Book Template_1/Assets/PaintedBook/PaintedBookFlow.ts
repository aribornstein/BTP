import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData";
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand";
import { BookPagesUI } from "../BookPages/Scripts/BookPagesUI";
import { BookPagesDepthCache } from "../BookPages/Scripts/BookPagesDepthCache";
import { BetweenPagesPuzzle } from "../BetweenTwoPages/BetweenPagesPuzzle";
import { BookCropPlane } from "../BetweenTwoPages/BookCropPlane";
import { Book3D } from "../BetweenTwoPages/Book3D";
import { LocalFrame } from "../BetweenTwoPages/LocalFrame";
import { mapQuad, Point2, Quad, signatureDistance, validQuad } from "../BetweenTwoPages/LocalBookEdges";

type Phase = "consent"|"armed"|"scanning"|"reading"|"stopped";
type Frame = {position:vec3;rotation:quat};
type Placement = Frame & {corners:Quad};
type Owner = TrackedHand | number;
type Drag = Frame & { owner:Owner; start:Point2; end:Point2 };
const CROP_MIN_WIDTH_CM=6;
const CROP_MIN_HEIGHT_CM=4;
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
  // The 3D book shell sits exactly on the confirmed crop. Its optional rise (scale > 1 or lift > 0)
  // stays off by default so the artwork keeps the crop's size and place.
  @input bookLiftScale:number=1;
  @input bookLiftCm:number=0;

  private phase:Phase="consent";
  private crop:BookCropPlane|null=null;
  private book:Book3D|null=null;
  private measured:Quad|null=null;
  private edgeReads=0;
  private drag:Drag|null=null;
  private releaseHandEvents:(()=>void)[]=[];
  private depth:BookPagesDepthCache|null=null;
  private bookCorners:vec3[]=[];
  private pending:{crop:Placement;world:vec3[]}|null=null;
  private deadline=0;
  private nextCapture=0;
  private editorDemo=false;
  private baseline:Float32Array|null=null;
  private candidate:Float32Array|null=null;

  onAwake():void {
    this.createEvent("OnStartEvent").bind(()=>this.start());
    this.createEvent("OnDestroyEvent").bind(()=>{
      this.depth?.stop();
      this.crop?.destroy();
      this.book?.destroy();
      this.releaseHandEvents.forEach(unsubscribe=>unsubscribe());
    });
  }

  private start():void {
    this.editorDemo=this.simulateBookInPreview&&global.deviceInfoSystem.isEditor();
    this.artworkRoot.enabled=false;
    this.eye.enabled=false;
    this.bird.enabled=false;
    try {
      const rises=this.bookLiftScale>1||this.bookLiftCm>0;
      this.book=new Book3D({
        camera:this.camera,
        artwork:this.artworkRoot,
        material:this.cropMaterial??null,
        liftScale:this.bookLiftScale,
        liftCm:this.bookLiftCm,
        tiltTowardViewer:rises?.3:0,
      });
    } catch(error) {
      print("[Between Two Pages] 3D book unavailable; the art stays on the page: "+error);
      this.book=null;
    }
    this.menu.followGaze=true;
    this.menu.onDetectRequested.add(()=>this.accept());
    this.menu.onDeclined.add(()=>this.decline());
    this.puzzle.setPageTurnHandler(()=>this.nextChapter());
    this.showConsent();
    this.bindCropInput();
    this.createEvent("UpdateEvent").bind(()=>this.update());
  }

  private accept():void {
    switch(this.phase){
      case "stopped":
        this.showConsent();
        return;
      case "consent":
        this.armCrop();
        return;
    }
  }

  private decline():void {
    if(this.phase==="reading"){
      this.releaseCapture();
      this.depth?.stop();
      this.depth=null;
      this.artworkRoot.enabled=false;
      this.book?.hide();
      this.showConsent();
      return;
    }
    this.releaseCapture();
    this.depth?.stop();
    this.depth=null;
    this.phase="stopped";
    this.show("Detection is off","Try again",false);
  }

  private showConsent():void {
    this.phase="consent";
    this.menu.setCompact(false);
    this.menu.verticalOffsetCm=-10;
    this.show("Crop the open book with a pinch.\nEdge detection runs on this device.","OK",true,"Cancel");
  }

  private armCrop():void {
    this.depth?.stop();
    this.depth=null;
    this.pending=null;
    this.baseline=null;
    this.candidate=null;
    this.artworkRoot.enabled=false;
    this.book?.hide();
    this.measured=null;
    this.edgeReads=0;
    this.releaseCapture();
    this.phase="armed";
    this.menu.setCompact(true);
    this.menu.verticalOffsetCm=11;
    this.show(this.editorDemo?"Click a corner. Drag to the opposite corner.":
      "Pinch a corner. Drag to the opposite corner.","",false);
    print("[Between Two Pages] Pinch crop armed. No guide or camera scan until the gesture.");
  }

  private bindCropInput():void {
    if(global.deviceInfoSystem.isEditor()){
      this.createEvent("TouchStartEvent").bind((event:TouchStartEvent)=>{
        if(this.phase==="armed")this.beginCapture(event.getTouchId(),this.touchRay(event.getTouchPosition()));
      });
      this.createEvent("TouchMoveEvent").bind((event:TouchMoveEvent)=>{
        if(this.drag?.owner===event.getTouchId())this.moveCapture(this.touchRay(event.getTouchPosition()));
      });
      this.createEvent("TouchEndEvent").bind((event:TouchEndEvent)=>{
        if(this.drag?.owner!==event.getTouchId())return;
        this.moveCapture(this.touchRay(event.getTouchPosition()));
        this.endCapture(event.getTouchId());
      });
      return;
    }
    const hands=HandInputData.getInstance();
    for(const side of ["left","right"] as const){
      const hand=hands.getHand(side);
      this.releaseHandEvents.push(
        hand.onPinchDown.add(()=>{
          if(this.phase==="armed"&&hand.isTracked())this.beginCapture(hand,this.pinchPoint(hand));
        }),
        hand.onPinchUp.add(()=>this.endCapture(hand)),
        hand.onPinchCancel.add(()=>{
          if(this.drag?.owner===hand)this.retryCapture("Pinch one corner again, then drag.");
        }),
      );
    }
  }

  private touchRay(position:vec2):vec3 {
    return this.camera.getComponent("Component.Camera").screenSpaceToWorldSpace(position,MANUAL_DISTANCE_CM);
  }

  private pinchPoint(hand:TrackedHand):vec3 {
    return hand.thumbTip.position.add(hand.indexTip.position).uniformScale(.5);
  }

  private beginCapture(owner:Owner,through:vec3):void {
    if(this.phase!=="armed"||this.drag)return;
    const camera=this.camera.getTransform();
    const frame={
      position:camera.getWorldPosition().sub(camera.forward.uniformScale(MANUAL_DISTANCE_CM)),
      rotation:camera.getWorldRotation(),
    };
    const start=this.projectPointer(frame,through);
    if(!start)return;
    this.drag={...frame,owner,start,end:start};
    this.menu.getSceneObject().enabled=false;
  }

  private moveCapture(through:vec3):void {
    const drag=this.drag;
    if(!drag)return;
    const end=this.projectPointer(drag,through);
    if(!end)return;
    drag.end=end;
    if(Math.abs(end.x-drag.start.x)<.22||Math.abs(end.y-drag.start.y)<.22){
      this.crop?.hide();
      return;
    }
    if(!this.crop)this.crop=new BookCropPlane(this.getSceneObject(),this.cropMaterial);
    this.crop.show(drag.position,drag.rotation,this.rectangle(drag));
  }

  private endCapture(owner:Owner):void {
    const drag=this.drag;
    if(this.phase!=="armed"||!drag||drag.owner!==owner)return;
    if(Math.abs(drag.end.x-drag.start.x)<CROP_MIN_WIDTH_CM||
       Math.abs(drag.end.y-drag.start.y)<CROP_MIN_HEIGHT_CM){
      this.retryCapture("Crop too small. Start at one corner and drag farther.");
      return;
    }
    this.drag=null;
    this.scanCrop({position:drag.position,rotation:drag.rotation,corners:this.rectangle(drag)});
  }

  private rectangle(drag:Drag):Quad {
    const left=Math.min(drag.start.x,drag.end.x), right=Math.max(drag.start.x,drag.end.x);
    const top=Math.max(drag.start.y,drag.end.y), bottom=Math.min(drag.start.y,drag.end.y);
    return [{x:left,y:top},{x:right,y:top},{x:left,y:bottom},{x:right,y:bottom}];
  }

  private projectPointer(frame:Frame,through:vec3):Point2|null {
    const origin=this.camera.getTransform().getWorldPosition();
    const direction=through.sub(origin);
    const normal=frame.rotation.multiplyVec3(vec3.forward());
    const towardPlane=normal.dot(direction);
    if(towardPlane>=-.001)return null;
    const distance=normal.dot(frame.position.sub(origin))/towardPlane;
    if(distance<=0)return null;
    const point=origin.add(direction.uniformScale(distance)).sub(frame.position);
    return {
      x:point.dot(frame.rotation.multiplyVec3(vec3.right())),
      y:point.dot(frame.rotation.multiplyVec3(vec3.up())),
    };
  }

  private releaseCapture():void {
    this.drag=null;
    this.crop?.hide();
  }

  private retryCapture(message:string):void {
    this.releaseCapture();
    this.phase="armed";
    this.show(message,"",false);
  }

  private scanCrop(crop:Placement):void {
    const world=crop.corners.map(p=>crop.position.add(
      crop.rotation.multiplyVec3(new vec3(p.x,p.y,0))));
    this.pending={crop,world};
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
    if(this.phase==="armed"&&this.drag&&typeof this.drag.owner!=="number"){
      if(this.drag.owner.isTracked())this.moveCapture(this.pinchPoint(this.drag.owner));
      else this.retryCapture("Hand lost. Pinch one corner again.");
      return;
    }
    if(this.phase==="scanning"&&now>=this.nextCapture) {
      this.nextCapture=now+.25;
      this.scan(now);
      return;
    }
    if(this.phase!=="reading")return;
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
          this.pending=null;
          this.retryCapture("Keep both corners in view and pinch again.");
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
    this.pending=null;
    this.depth?.stopDepthTracking();
    this.crop?.hide();
    this.placeArtwork(placement);
    this.bookCorners=placement.corners.map(p=>placement.position.add(
      placement.rotation.multiplyVec3(new vec3(p.x,p.y,0))));
    this.puzzle.setCrop(placement.corners);
    this.phase="reading";
    this.baseline=null;
    this.candidate=null;
    this.nextCapture=getTime()+.3;
    const spread=this.editorDemo?Math.max(0,Math.min(3,Math.round(this.previewStartSpread)-1)):this.puzzle.index;
    this.puzzle.openChapter(spread,this.editorDemo);
    this.menu.getSceneObject().enabled=false;
    print("[Between Two Pages] Artwork mapped to "+(foundEdges?"detected edges inside the crop.":"the confirmed manual crop."));
  }

  /**
   * The artwork lands exactly where the crop puts it. When the 3D book is available the page faces ride on
   * its shell (same pose, the art keeps its .22 cm offset); otherwise the art lies on the page as before.
   */
  private placeArtwork(placement:Placement):void {
    if(this.book){
      try {
        this.book.show(placement.position,placement.rotation,placement.corners);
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
    t.setLocalScale(new vec3(1,1,1));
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
