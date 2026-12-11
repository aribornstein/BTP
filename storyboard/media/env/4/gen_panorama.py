import numpy as np
from PIL import Image, ImageFilter
W,H=4096,2048
def hx(s): return np.array([int(s[i:i+2],16) for i in (1,3,5)],float)/255
BOIS=hx("#A9B7C2");GILT=hx("#D9B27A");PARQ=hx("#B07A4A");WARM=hx("#FFCF90");COOL=hx("#7FA4D8");SMOKE=hx("#9A98A0");CREAM=hx("#E8E0D0")
rng=np.random.default_rng(4)
def smooth_noise(x,y,seed,sc):
    g=np.random.default_rng(seed).random((64,64))
    xs=(x*sc)%64;ys=(y*sc)%64
    x0=np.floor(xs).astype(int);y0=np.floor(ys).astype(int);fx=xs-x0;fy=ys-y0
    fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy)
    x1=(x0+1)%64;y1=(y0+1)%64;x0%=64;y0%=64
    return (g[y0,x0]*(1-fx)+g[y0,x1]*fx)*(1-fy)+(g[y1,x0]*(1-fx)+g[y1,x1]*fx)*fy
def mix(a,b,t): t=np.clip(t,0,1)[...,None]; return a*(1-t)+b*t
def box(x,lo,hi,soft=0.004): return np.clip((x-lo)/soft,0,1)*np.clip((hi-x)/soft,0,1)
def sky(x,y,seed,top,bot,t):
    s=mix(top,bot,t)
    c=smooth_noise(x,y*2.2,seed,5)-0.55
    return mix(s,hx("#F6EFE2"),np.clip(c*5,0,0.9)*(0.4+0.6*(1-t)))
j,i=np.meshgrid(np.arange(W),np.arange(H))
az=((j+0.5)/W-0.5)*2*np.pi; el=(0.5-(i+0.5)/H)*np.pi
dx=np.sin(az)*np.cos(el);dy=np.sin(el);dz=-np.cos(az)*np.cos(el)
HX,HZ,YF,YC=0.9,1.0,-0.2,0.8
eps=1e-9
def tpos(d,p): return np.where(np.abs(d)>eps,p/np.where(np.abs(d)>eps,d,1),1e9)
cands=[("R",tpos(dx,HX)),("L",tpos(dx,-HX)),("B",tpos(dz,-HZ)),("F",tpos(dz,HZ)),("C",tpos(dy,YC)),("G",tpos(dy,YF))]
T=np.stack([np.where(t>0,t,1e9) for _,t in cands]);idx=T.argmin(0);t=T.min(0)
X=dx*t;Y=dy*t;Z=dz*t
img=np.zeros((H,W,3))
def panelwall(s,y,base):
    # boiserie: panels with gilt mouldings
    pu=(s*3.2)%1;pv=((y-YF)*2.2)%1
    col=np.broadcast_to(base,s.shape+(3,)).copy()
    edge=(np.minimum(np.minimum(pu,1-pu),np.minimum(pv,1-pv)))
    col=mix(col,base*1.06,box(edge,0.07,1,0.02)*0.8)
    col=mix(col,GILT,np.clip(1-np.abs(edge-0.07)/0.012,0,1)*0.9)
    # dado rail
    col=mix(col,GILT,box(y,0.0,0.015,0.003)*0.0)
    col=mix(col,base*0.88,box(y,YF,YF+0.05,0.004))
    col=mix(col,GILT,box(y,YF+0.05,YF+0.058,0.002))
    return col
def window(col,s,y,c,w,y0,y1,skyfn,frame=GILT):
    inside=box(s,c-w/2,c+w/2,0.003)*box(y,y0,y1,0.003)
    fr=box(s,c-w/2-0.025,c+w/2+0.025,0.003)*box(y,y0-0.025,y1+0.025,0.003)
    col=mix(col,frame,fr)
    # mullions
    mull=1-np.clip(np.abs(s-c)/0.006,0,1)*0+0
    sc=skyfn(s,y)
    m=np.maximum(np.clip(1-np.abs(s-c)/0.006,0,1),np.clip(1-np.abs(y-(y0+0.55*(y1-y0)))/0.006,0,1))
    sc=mix(sc,frame,m)
    return mix(col,sc,inside),inside
# --- back wall
m=idx==2
s=X[m];y=Y[m]
col=panelwall(s,y,BOIS)
mirror=lambda s_,y_:sky(s_*1.0+3,y_,11,hx("#7FB2E6"),hx("#D5E6F4"),(0.72-y_)/0.6)
c0=col
mf=box(s,-0.34,0.34,0.003)*box(y,0.18,0.74,0.003)
col=mix(col,GILT,box(s,-0.38,0.38,0.003)*box(y,0.14,0.78,0.003))
col=mix(col,mix(CREAM*0.95,GILT,0.5),box(s,-0.355,0.355,0.003)*box(y,0.165,0.755,0.003))
col=mix(col,mirror(s,y),mf)
# mantel plain slab
col=mix(col,CREAM,box(s,-0.42,0.42,0.003)*box(y,-0.01,0.03,0.002)*0.85)
col*= (1.0-0.12*np.clip(np.abs(s)/0.9,0,1))[:,None]
img[m]=col
# --- left wall (warm sun)  s=z
m=idx==1;s=Z[m];y=Y[m]
col=panelwall(s,y,BOIS*np.array([1.03,1.0,0.93]))
def fac(s_,y_):
    base=mix(hx("#9CC4E6"),hx("#F2DDBA"),(0.15-y_)/0.5)
    bld=mix(hx("#EBD9B8"),hx("#D6BE98"),smooth_noise(s_*8,y_*8,3,3))
    top=0.12+0.08*np.sin(s_*30)*0.5+0.1*smooth_noise(s_*3,0*s_,5,4)
    base=mix(base,bld,box(y_,-1,top,0.01))
    wnd=box(((s_*14)%1),0.25,0.7,0.05)*box(((y_*9)%1),0.2,0.7,0.05)*box(y_,-1,top-0.05,0.01)
    return mix(base,hx("#9AA6B2"),wnd*0.7)
for c in (-0.5,0.12):
    col,_=window(col,s,y,c,0.32,-0.12,0.68,fac)
col*=np.array([1.04,1.0,0.92]); img[m]=col
# --- right wall (cool dusk) 
m=idx==0;s=Z[m];y=Y[m]
col=panelwall(s,y,BOIS*np.array([0.93,0.98,1.06]))
def dusk(s_,y_):
    b=mix(hx("#8FB0E0"),hx("#D8D2DC"),(0.1-y_)/0.4)
    b=mix(b,hx("#F6EFE2"),np.clip((smooth_noise(s_*2,y_*3,9,5)-0.62)*4,0,0.7))
    # viaduct on horizon band y in -0.12..-0.04
    via=box(y_,-0.12,-0.075,0.004)*(1-box(((s_*11)%1),0.2,0.8,0.02)*box(y_,-0.12,-0.095,0.004)*0.0)
    arch=box(((s_*11)%1),0.2,0.8,0.05)*box(y_,-0.12,-0.095,0.004)
    via=via*(1-arch)
    b=mix(b,hx("#8F8FA2"),via)
    # smoke plume
    px=s_*1.0-0.02*np.exp(0)+ (y_+0.07)*0.6
    pl=np.exp(-((s_-0.0-(y_+0.075)*0.9)**2)/0.0012)*box(y_,-0.075,0.18,0.01)*np.exp(-(y_+0.075)*5)*0.8
    b=mix(b,hx("#F0EEF2"),pl*0.7)
    return b
cols=col
for c in (-0.5,0.12):
    cols,ins=window(cols,s,y,c,0.32,-0.12,0.68,dusk)
# white curtain at window 0.12
cur=box(s,0.12-0.19,0.12-0.07,0.01)*box(y,-0.14,0.72,0.004)
fold=0.88+0.12*np.sin(s*160)
cols=mix(cols,np.array([0.93,0.93,0.95])[None,:]*fold[:,None],cur*0.95)
img[m]=cols*np.array([0.95,0.98,1.05])
# --- front wall (behind): double doors ajar onto receding rooms
m=idx==3;s=-X[m];y=Y[m]
col=panelwall(s,y,BOIS)
op=box(s,-0.3,0.3,0.003)*box(y,YF,0.6,0.003)
col=mix(col,GILT,box(s,-0.34,0.34,0.003)*box(y,YF,0.64,0.003))
r=np.zeros_like(s)+0.0
rc=np.broadcast_to(hx("#F0D9A8"),s.shape+(3,)).copy()
for k in range(1,6):
    f=1-0.16*k
    inner=box(s,-0.3*f,0.3*f,0.002)*box(y,YF+0.0,YF+0.8*f,0.002)
    rc=mix(rc,mix(hx("#F4E2B4"),hx("#E0C48E"),k/6.0),inner)
    rc=mix(rc,GILT,np.clip(1-np.abs(s+0.3*f)/0.004,0,1)*box(y,YF,YF+0.8*f,0.002)*0.0)
col=mix(col,rc,op)
# ajar leaves
col=mix(col,BOIS*1.08,box(s,0.2,0.3,0.003)*box(y,YF,0.6,0.003)*0.9)
col=mix(col,BOIS*1.08,box(s,-0.3,-0.2,0.003)*box(y,YF,0.6,0.003)*0.9)
img[m]=col
# --- ceiling cove + rose with sky
m=idx==4;x=X[m];z=Z[m]
col=np.broadcast_to(CREAM*1.0,x.shape+(3,)).copy()
q=np.maximum(np.abs(x)/HX,np.abs(z)/HZ)
col=mix(col,CREAM*0.88,box(q,0.8,1.0,0.01)*0.6)
col=mix(col,GILT,np.clip(1-np.abs(q-0.8)/0.012,0,1)*0.9)
rr=np.hypot(x,z)
col=mix(col,GILT,np.clip(1-np.abs(rr-0.36)/0.014,0,1))
col=mix(col,sky(x*1.0,z*1.0,21,hx("#6FA8E4"),hx("#CFE2F2"),rr/0.36),box(0.35-rr,0,1,0.005)*(1))
img[m]=col
# --- floor herringbone + light shafts
m=idx==5;x=X[m];z=Z[m]
a=(x+z)*18;b=(x-z)*18
pa=np.floor(a);pb=np.floor(b)
par=((pa+pb)%2)
fa=(a%1);fb=(b%1)
tone=0.9+0.1*par+0.05*(smooth_noise(pa*3.1,pb*2.7,2,1)-0.5)*4
col=PARQ[None,:]*tone[:,None]
col=mix(col,PARQ*0.8,np.clip(1-np.minimum(np.minimum(fa,1-fa),np.minimum(fb,1-fb))/0.04,0,1)*0.5)
col=mix(col,CREAM*0.9,box(np.maximum(np.abs(x)/HX,np.abs(z)/HZ),0.97,2,0.01)*0.4)
sh=0
for c in (-0.5,0.12):
    # warm shaft from left window projected across floor (low sun, slants toward +z? straight lines slope to right)
    u=(z-c)-0.18*(x+HX)
    sh=np.maximum(sh,box(u,-0.16,0.16,0.03)*np.clip(1-(x+HX)/2.1,0,1)*box(x,-HX,HX*0.95,0.01))
col=mix(col,mix(col,WARM,0.75)*1.15,sh*0.7)
img[m]=col
# ambient: soften floor near zenith/nadir poles
img=np.clip(img,0,1)
# distance falloff slight, floor darkening around nadir
pole=np.clip((np.abs(el)-1.25)/0.3,0,1)[...,None]
img=img*(1-0.12*pole)+hx("#9A98A0")*0.12*pole
# lift: min 40/255, max 235/255
img=0.17+img*(0.92-0.17)
img=np.clip(img,0.17,0.92)
im=Image.fromarray((img*255).astype(np.uint8))
# wrap blur
pad=Image.new("RGB",(W+64,H));pad.paste(im.crop((W-32,0,W,H)),(0,0));pad.paste(im,(32,0));pad.paste(im.crop((0,0,32,H)),(W+32,0))
pad=pad.filter(ImageFilter.GaussianBlur(1.0));im=pad.crop((32,0,W+32,H))
im.save("/tmp/env4/panorama.png",optimize=True)
im.save("/tmp/env4/panorama.webp",quality=82)
im.resize((1024,512)).save("/tmp/env4/prev.png")
a=np.asarray(im).astype(float);print("seam diff",np.abs(a[:,0]-a[:,-1]).mean(),"col step",np.abs(a[:,1]-a[:,0]).mean())
