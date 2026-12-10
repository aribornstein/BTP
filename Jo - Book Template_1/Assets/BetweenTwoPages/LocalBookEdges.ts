export type Point2 = { x: number; y: number };
export type Quad = [Point2, Point2, Point2, Point2];
type Vote = { intercept: number; slope: number; score: number };

export function manualQuad(): Quad {
  return [{x:.25,y:.31},{x:.75,y:.31},{x:.25,y:.69},{x:.75,y:.69}];
}

export function imageGrid(width: number, height: number, sample: (x: number, y: number) => number):
    { gray: Float32Array; width: number; height: number } {
  const w = 144, h = Math.max(50, Math.min(144, Math.round(height * w / width)));
  const gray = new Float32Array(w*h);
  for (let y=0;y<h;y++) {
    for (let x=0;x<w;x++) {
      const px = (x + .5) / w, py = (y + .5) / h;
      gray[y*w+x] = (sample(px,py) + sample(px+.18/w,py+.18/h) +
                    sample(px-.18/w,py-.18/h)) / 3;
    }
  }
  return {gray,width:w,height:h};
}

export function estimatePageEdges(gray: Float32Array, width: number, height: number, scoped = false): Quad | null {
  const angles = [-.52,-.39,-.26,-.13,0,.13,.26,.39,.52];
  const bins = 100;
  const border=scoped?3:8;
  const horizontal = new Float32Array(angles.length*bins);
  const vertical = new Float32Array(angles.length*bins);
  for (let y=2;y<height-2;y++) {
    for (let x=2;x<width-2;x++) {
      const index=y*width+x;
      const gx = (gray[index+1]-gray[index-1])*2 +
        gray[index+width+1]-gray[index+width-1]+gray[index-width+1]-gray[index-width-1];
      const gy = (gray[index+width]-gray[index-width])*2 +
        gray[index+width+1]-gray[index-width+1]+gray[index+width-1]-gray[index-width-1];
      const px=x/(width-1), py=y/(height-1);
      const magnitude=Math.hypot(gx,gy);
      if (magnitude < 65) continue;
      for (let step=0;step<angles.length;step++) {
        const slope=angles[step];
        const rise=slope*width/height;
        const run=slope*height/width;
        const horizontalAlignment=Math.abs(gy-gx*slope)/Math.hypot(1,slope)/magnitude;
        const verticalAlignment=Math.abs(gx-gy*slope)/Math.hypot(1,slope)/magnitude;
        if (px>.12 && px<.88 && horizontalAlignment>.94) {
          const bucket=Math.round((py-rise*(px-.5))*bins);
          if(bucket>border && bucket<100-border) horizontal[step*bins+bucket]+=Math.min(260,magnitude);
        }
        if (py>.12 && py<.88 && verticalAlignment>.94) {
          const bucket=Math.round((px-run*(py-.5))*bins);
          if(bucket>border && bucket<100-border) vertical[step*bins+bucket]+=Math.min(260,magnitude);
        }
      }
    }
  }

  function best(votes:Float32Array, min:number, max:number, slopeScale:number, length:number): Vote | null {
    let line:Vote|null=null;
    for(let i=0;i<angles.length;i++){
      for(let j=min;j<=max;j++){
        const at=i*bins+j;
        const score=(votes[at]+.36*(votes[at-1]+votes[at+1]))*(1-.18*Math.abs(angles[i]));
        if(!line || score>line.score) line={intercept:j/bins,slope:angles[i]*slopeScale,score};
      }
    }
    return line && line.score/length>=10 ? line : null;
  }

  // A user crop is already a strong prior. Prefer edges close to its perimeter
  // so lines of text near the spine do not replace the selected book outline.
  const top=best(horizontal,scoped?4:10,scoped?27:46,width/height,width);
  const bottom=best(horizontal,scoped?73:54,scoped?96:90,width/height,width);
  const left=best(vertical,scoped?4:10,scoped?27:45,height/width,height);
  const right=best(vertical,scoped?73:55,scoped?96:90,height/width,height);
  if (!top || !bottom || !left || !right) return null;
  if (bottom.intercept-top.intercept<.19 || right.intercept-left.intercept<.22) return null;

  function cross(h:Vote,v:Vote):Point2 {
    const x=(v.intercept+v.slope*(h.intercept-.5-h.slope*.5))/(1-v.slope*h.slope);
    return {x,y:h.intercept+h.slope*(x-.5)};
  }
  const quad:Quad=[cross(top,left),cross(top,right),cross(bottom,left),cross(bottom,right)];
  if (quad.some(p=>p.x<.025||p.x>.975||p.y<.025||p.y>.975) || !validQuad(quad,.015)) return null;
  if(scoped&&quadArea(quad)<.48)return null;
  return quad;
}

function quadArea(q:Quad):number {
  const ring=[q[0],q[1],q[3],q[2]];
  return Math.abs(ring.reduce((area,p,i)=>{
    const next=ring[(i+1)%ring.length];
    return area+p.x*next.y-next.x*p.y;
  },0))*.5;
}

export function mapQuad(q: Quad, u: number, v: number): Point2 {
  return {
    x:(q[0].x*(1-u)+q[1].x*u)*(1-v)+(q[2].x*(1-u)+q[3].x*u)*v,
    y:(q[0].y*(1-u)+q[1].y*u)*(1-v)+(q[2].y*(1-u)+q[3].y*u)*v,
  };
}

export function unmapQuad(q: Quad, p: Point2): Point2 {
  let u=.5,v=.5;
  for(let i=0;i<5;i++){
    const m=mapQuad(q,u,v);
    const dx=p.x-m.x,dy=p.y-m.y;
    const ux=(q[1].x-q[0].x)*(1-v)+(q[3].x-q[2].x)*v;
    const uy=(q[1].y-q[0].y)*(1-v)+(q[3].y-q[2].y)*v;
    const vx=(q[2].x-q[0].x)*(1-u)+(q[3].x-q[1].x)*u;
    const vy=(q[2].y-q[0].y)*(1-u)+(q[3].y-q[1].y)*u;
    const det=ux*vy-uy*vx;
    if(Math.abs(det)<.00001) break;
    u+=(dx*vy-dy*vx)/det;
    v+=(ux*dy-uy*dx)/det;
  }
  return {x:u,y:v};
}

export function validQuad(q: Quad, minimumCross: number): boolean {
  const ring=[q[0],q[1],q[3],q[2]];
  let direction=0;
  for(let i=0;i<4;i++){
    const a=ring[i],b=ring[(i+1)%4],c=ring[(i+2)%4];
    const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
    if(Math.abs(cross)<minimumCross || (direction!==0 && Math.sign(cross)!==direction))return false;
    direction=Math.sign(cross);
  }
  return true;
}

export function pageSignature(sample:(u:number,v:number)=>number, q:Quad):Float32Array {
  // Coarse local contrast on the right page. Remove exposure and lighting shifts.
  const signature=new Float32Array(12*14);
  let index=0;
  for(let y=0;y<14;y++){
    for(let x=0;x<12;x++){
      const u=.55+(x+.5)*.39/12,v=.13+(y+.5)*.74/14;
      const points=[[u,v],[u,v-.011],[u,v+.011],[u-.015,v],[u+.015,v]]
        .map(([px,py])=>mapQuad(q,px,py));
      const [centre,top,bottom,left,right]=points.map(p=>sample(p.x,p.y));
      const contrast=Math.max(Math.abs(top-bottom),Math.abs(left-right),
        Math.abs(2*centre-top-bottom)*.55,Math.abs(2*centre-left-right)*.55);
      signature[index++]=Math.min(1,contrast/85);
    }
  }
  return signature;
}

export function signatureDistance(a:Float32Array,b:Float32Array):number {
  let difference=0;
  for(let i=0;i<a.length;i++) difference+=Math.abs(a[i]-b[i]);
  return difference/a.length;
}
