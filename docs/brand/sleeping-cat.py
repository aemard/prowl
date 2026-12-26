"""Models, renders and animates the cat of the empty list: public/icons/sleeping-cat.avif, and
sleeping-cat.webp, its first frame, for people who prefer reduced motion.

Not part of the build: run it by hand to change the poses, the colours, the light or the timing.
  uv venv -p 3.13 .b3d && uv pip install -p .b3d/bin/python bpy==5.3.1 scikit-image pillow
  .b3d/bin/python docs/brand/sleeping-cat.py <frames dir> 0 3    (then 1 3 and 2 3, side by side: the
      77 poses take about 20 minutes; a pose already in the directory is skipped)
  .b3d/bin/python docs/brand/sleeping-cat.py <frames dir>        (assembles public/icons/)
"""
import math,os,sys,tempfile
import bpy,numpy as np
from PIL import Image
from skimage.measure import marching_cubes
from mathutils import Vector
V=lambda *a:np.array(a,float)
# --- signed distance helpers (p: ...x3)
def ell(p,c,r):
    r=V(*r); q=(p-V(*c)); k0=np.linalg.norm(q/r,axis=-1); k1=np.linalg.norm(q/r**2,axis=-1)+1e-9
    return k0*(k0-1)/k1
def cone(p,a,b,ra,rb):
    a=V(*a);b=V(*b);ab=b-a;t=np.clip(((p-a)@ab)/(ab@ab),0,1)
    return np.linalg.norm(p-a-t[...,None]*ab,axis=-1)-(ra+(rb-ra)*t)
def smin(a,b,k):
    h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def chain(p,pts,k=.02):
    d=None
    for (a,ra),(b,rb) in zip(pts,pts[1:]):
        c=cone(p,a,b,ra,rb); d=c if d is None else np.minimum(d,c)
    return d
def spline(pts,n=40):
    P=np.array(pts,float); P=np.vstack([2*P[0]-P[1],P,2*P[-1]-P[-2]]); out=[]
    m=len(P)-3
    for t in np.linspace(0,m-1e-6,n):
        i=int(t);u=t-i;a,b,c,d=P[i:i+4]
        out.append(.5*(2*b+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(3*b-a-3*c+d)*u**3))
    return np.array(out)
def rot(ax,d):
    d=math.radians(d);c,s=math.cos(d),math.sin(d)
    return {'x':np.array([[1,0,0],[0,c,-s],[0,s,c]]),'y':np.array([[c,0,s],[0,1,0],[-s,0,c]]),'z':np.array([[c,-s,0],[s,c,0],[0,0,1]])}[ax]
# --- head, in its own frame: looks towards -y
def pose(up=0,eyes=0,breath=0,sway=0,tilt=0):
    """up: 0 lying, 1 standing. eyes: 0 closed, 1 open. breath, sway: -1..1. tilt: head, degrees."""
    global HR,HC,BODY,FRONT,HIND,TAIL,EYES,FEET
    ease=lambda t:(lambda t:t*t*(3-2*t))(min(1,max(0,t)))
    a=ease(up*1.45); b=ease(up*1.45-.45); EYES=eyes      # the front gets up first, the rear follows
    L=lambda t,p,q:tuple(x+(y-x)*t for x,y in zip(p,q))
    k=1+.022*breath*(1-up)
    HR=rot('z',-14+4*a)@rot('x',-9+7*a)@rot('y',-10+9*a+tilt); HC=V(*L(a,(-.60,-.74,.68+.012*breath*(1-up)),(-.60,-.70,1.40)))
    m=(a+b)/2
    BODY=[(L(m,(.20,.22,.56),(.22,.10,.90)),L(m,(1.12*k,.92*k,.68*k),(.92,.56,.47))),
          (L(b,(.78,-.12,.48),(.80,.05,.90)),L(b,(.60,.62*k,.52*k),(.50,.52,.50))),
          (L(a,(-.45,-.10,.55),(-.42,-.12,.92)),L(a,(.55,.60,.52),(.50,.50,.50)))]
    leg=lambda t,p,q:[(L(t,u[:3],v[:3]),u[3]+(v[3]-u[3])*t) for u,v in zip(p,q)]
    FRONT=[leg(a,((-.9,-.6,.2,.19),(-1.06,-1.10,.165,.165),(-1.07,-1.28,.16,.17)),((-.74,-.26,.80,.21),(-.79,-.42,.40,.175),(-.80,-.56,.165,.185))),
           leg(a,((-.45,-.6,.2,.19),(-.50,-1.14,.165,.165),(-.52,-1.36,.16,.17)),((-.30,-.30,.80,.21),(-.29,-.48,.40,.175),(-.29,-.62,.165,.185)))]
    HIND=[leg(b,((.95,-.45,.2,.2),(.62,-.86,.15,.16),(.45,-.93,.15,.165)),((.80,-.18,.75,.24),(.80,-.26,.40,.185),(.77,-.40,.165,.185))),
          leg(b,((.9,.3,.4,.2),(.9,.3,.3,.18),(.9,.3,.2,.18)),((1.08,.28,.75,.24),(1.12,.26,.40,.185),(1.12,.16,.165,.185)))]
    FEET=[FRONT[0][-1],FRONT[1][-1]]
    w=.16*sway
    lying=[(1.05,.55,.24),(1.42,.05,.19),(1.28,-.62,.18),(.84,-1.10,.165),(.42,-1.32,.155),(.06,-1.40,.145),(-.16,-1.40,.14)]
    trail=[(1.08,.40,.62),(1.42,.20,.42),(1.66,-.12,.26),(1.72,-.46,.20),(1.60,-.78,.18),(1.42,-1.0,.16),(1.27,-1.12,.15)]
    stand=[(1.05,.30,1.0),(1.36,.32,1.10),(1.56+.2*w,.32,1.32),(1.60+.5*w,.30,1.58),(1.54+.9*w,.28,1.82),(1.50+1.3*w,.26,2.02),(1.56+1.7*w,.25,2.16)]
    # It uncurls along the ground, then rises: a curve through the three.
    TAIL=spline([[(1-b)*(1-2*b)*x+4*b*(1-b)*y+b*(2*b-1)*z for x,y,z in zip(*t)] for t in zip(lying,trail,stand)],36)
    TAIL[:,2]=np.maximum(TAIL[:,2],.14)
def ear(p,s,grow=0,fwd=0):
    q=p.copy(); q=q-V(s*.385,.05+fwd,.44); q=q@rot('y',s*21)
    # flattened rounded cone
    q=q*V(1,1.9,1)
    return cone(q,(0,0,-.05),(0,0,.33),.265+grow,.085+grow)/1.5
def head(p):
    d=ell(p,(0,0,0),(.75,.62,.61))
    d=smin(d,ell(p,(-.30,-.20,-.17),(.40,.40,.34)),.12); d=smin(d,ell(p,(.30,-.20,-.17),(.40,.40,.34)),.12)
    d=smin(d,ell(p,(-.09,-.57,-.17),(.13,.12,.10)),.09); d=smin(d,ell(p,(.09,-.57,-.17),(.13,.12,.10)),.09)
    e=smin(ear(p,-1),9+0*d,.01); e=np.minimum(e,ear(p,1))
    d=smin(d,e,.06)
    return d
toH=lambda p:(p-HC)@HR
def body(p):
    d=ell(p,*BODY[0]); d=smin(d,ell(p,*BODY[1]),.16); return smin(d,ell(p,*BODY[2]),.2)
def tail(p): return chain(p,[(t,.185-.07*i/35) for i,t in enumerate(TAIL)])
def paws(p): return np.minimum(chain(p,FRONT[0]),chain(p,FRONT[1]))
def full(p):
    b=smin(body(p),paws(p),.08)
    for l in HIND: b=smin(b,chain(p,l),.06)
    return b
def mesh(f,lo,hi,h,name,mat,floor=0):
    ax=[np.arange(l,u,h) for l,u in zip(lo,hi)]
    G=np.stack(np.meshgrid(*ax,indexing='ij'),-1)
    v,fa,_,_=marching_cubes(f(G).astype(np.float32),0,spacing=(h,)*3)
    v+=V(*lo); v[:,2]=np.maximum(v[:,2],floor)
    m=bpy.data.meshes.new(name); m.from_pydata(v.tolist(),[],fa[:,::-1].tolist()); m.update()
    o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o); m.materials.append(mat)
    m.shade_smooth()
    s=o.modifiers.new('s','SMOOTH'); s.iterations=6; s.factor=.5
    return o
def tube(P,r,mat,taper=None):
    c=bpy.data.curves.new('t','CURVE'); c.dimensions='3D'; c.bevel_depth=r; c.bevel_resolution=6; c.use_fill_caps=True
    s=c.splines.new('POLY'); s.points.add(len(P)-1)
    for i,(pt,q) in enumerate(zip(s.points,P)): pt.co=(*q,1); pt.radius=taper(i/(len(P)-1)) if taper else 1
    o=bpy.data.objects.new('t',c); bpy.context.collection.objects.link(o); c.materials.append(mat)
    if not taper:
        for q in(P[0],P[-1]): ball(q,(r,)*3,mat)
def ball(c,r,mat,R=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=24,location=c); o=bpy.context.object; o.scale=r; bpy.ops.object.shade_smooth()
    if R is not None:
        from mathutils import Matrix; o.rotation_euler=Matrix(R.tolist()).to_euler()
    o.data.materials.append(mat); return o
def onfaces(xz,lift=0):
    p=np.array([(x,-1.2,z) for x,z in xz],float)
    for _ in range(60): p[:,1]+=head(p)*.7
    p[:,1]-=lift; return p@HR.T+HC
def onface(x,z,lift=0): return onfaces([(x,z)],lift)[0]
def lid(x,s):
    """Height of the upper lid across the eye: the sleeping line when closed, the eye's top when open.
    In between it stays round and drops at the outer corner (side s): drowsy, not cross."""
    h=-.07+.25*EYES; a=-.085+.235*min(1,EYES*1.6)
    return h-a*(1-math.sqrt(max(0,1-(x/.15)**2)))-.16*EYES*(1-EYES)*s*x/.15
# --- scene
def mat(name,rgb,rough=.6,sss=0,sheen=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    c=[((x/255+.055)/1.055)**2.4 if x>10 else x/255/12.92 for x in rgb]
    b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=rough
    b.inputs['Subsurface Weight'].default_value=sss; b.inputs['Subsurface Radius'].default_value=(.12,.07,.05); b.inputs['Subsurface Scale'].default_value=.6
    b.inputs['Sheen Weight'].default_value=sheen; b.inputs['Sheen Roughness'].default_value=.4
    return m
# inner ears: a pink skin in the hollow
def inner(p):
    q=toH(p); d=9
    for s in(-1,1): 
        f=q-V(s*.385,.04,.44); f=f@rot('y',s*21); f=f*V(1,0,1)
        d=np.minimum(d,np.maximum(np.maximum(head(q)-.007,cone(f,(0,0,.06),(0,0,.27),.135,.035)),q[...,1]-.02))
    return d
def onbody(f,x,z,y0=-1.9):
    p=V(x,y0,z)
    for _ in range(60): p[1]+=float(f(p[None])[0])*.7
    return p
def area(loc,size,e,col=(1,1,1)):
    l=bpy.data.lights.new('a','AREA'); l.size=size; l.energy=e; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc
    o.rotation_euler=(Vector((0,-.2,.5))-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o)
def decal(ex,cx,cz,rx,rz,lift,m,n=40):
    """A disc that follows the curve of the face, cut by the eyelid (ex: the middle of the eye)."""
    Q=[(cx,cz)]; F=[]
    for k in(1,2,3,4,5,6): Q+=[(cx+rx*k/6*math.cos(t),cz+rz*k/6*math.sin(t)) for t in np.linspace(0,2*math.pi,n,endpoint=False)]
    P=onfaces([(ex+x,min(z,lid(x,1 if ex>0 else -1))) for x,z in Q],lift)
    for j in range(n):
        F.append((0,1+j,1+(j+1)%n))
        for k in range(5): F.append((1+k*n+j,1+k*n+n+j,1+k*n+n+(j+1)%n,1+k*n+(j+1)%n))
    d=bpy.data.meshes.new('d'); d.from_pydata([tuple(p) for p in P],[],F); d.update(); o=bpy.data.objects.new('d',d); bpy.context.collection.objects.link(o); d.materials.append(m); d.shade_smooth()
def render(OUT,RES,SPP):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
    FUR=mat('fur',(250,240,226),.62,.25,.35); PINK=mat('pink',(250,172,158),.6,.2,.2); WHISK=mat('whisk',(128,134,138),.6); INK=mat('ink',(22,30,31),.45); GREEN=mat('green',(150,203,158),.3); WHITE=mat('white',(255,255,255),.3)
    h=.022
    B=mesh(full,(-1.5,-1.7,-.06),(1.8,1.4,1.6),h,'body',FUR)
    T=mesh(tail,tuple(TAIL.min(0)-.25),tuple(TAIL.max(0)+.25),h*.8,'tail',FUR)
    H=mesh(lambda p:head(toH(p)),tuple(HC-1.05),tuple(HC+(1.05,1.05,1.25)),h*.8,'head',FUR)
    mesh(inner,tuple(HC+(-1.05,-1,-.3)),tuple(HC+(1.05,1,1.25)),.012,'inner',PINK)
    for s in(-1,1):
        if EYES>.02:
            for rx,rz,x,z,lift,m in((.150,.150,0,0,.004,INK),(.128,.128,0,0,.009,GREEN),(.080,.092,0,0,.013,INK),(.032,.032,-.035,.045,.018,WHITE)):
                decal(s*.30,x,.03+z,rx,rz,lift,m)
        if EYES<.97: tube(onfaces([(s*.30+x,lid(x,s)) for x in .135*np.cos(np.linspace(.12,math.pi-.12,22))],.006),.020-.006*EYES,INK)
    ball(onface(0,-.075,-.012),(.062,.045,.042),PINK,HR)
    for s in(-1,1): tube([onface(s*.062+.062*math.cos(a),-.175-.05*math.sin(a),.002) for a in np.linspace(0,math.pi,16)],.0125,INK)
    for s in(-1,1):
        for z,dz in((-.13,.05),(-.21,-.06)):
            a=onface(s*.47,z,.0); d=HR@V(s*.40,-.10,dz); tube([a+d*t+V(0,0,-.05*t*t) for t in np.linspace(0,1,12)],.0105,WHISK,lambda t:1-.75*t)
    # toes
    for x in[f[0][0]+d for f in FEET for d in(-.05,.05)]: tube([onbody(paws,x,z)+V(0,-.002,0) for z in np.linspace(.10,.20,8)],.0115,INK)
    # ground that only catches the shadow
    bpy.ops.mesh.primitive_plane_add(size=40,location=(0,0,0)); g=bpy.context.object; g.is_shadow_catcher=True
    area((-3.2,-3.6,5),2.6,205,(1,.96,.90)); area((4.5,-2.5,2.6),4,38,(.86,.93,1)); area((1.5,4,3.5),2.2,150,(1,.95,.9))
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(1,1,1,1); w.node_tree.nodes['Background'].inputs[1].default_value=.30
    cam=bpy.data.cameras.new('c'); cam.lens=70; cam.sensor_fit='HORIZONTAL'; co=bpy.data.objects.new('c',cam); bpy.context.collection.objects.link(co); sc.camera=co
    co.location=(-.55,-7.6,3.1); co.rotation_euler=(Vector((.12,-.1,.88))-co.location).to_track_quat('-Z','Y').to_euler()
    sc.render.threads_mode='FIXED'; sc.render.threads=2; sc.render.engine='CYCLES'; sc.cycles.samples=SPP; sc.cycles.use_denoising=True; sc.render.film_transparent=True
    sc.view_settings.view_transform='Standard'; sc.view_settings.look='None'; sc.view_settings.exposure=.2
    sc.render.resolution_x=RES; sc.render.resolution_y=RES; sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=OUT
    bpy.ops.render.render(write_still=True)
    g.hide_render=True; sc.cycles.samples=24; sc.cycles.max_bounces=0; sc.cycles.use_denoising=False; sc.render.filepath=OUT.replace('.png','-cov.png'); bpy.ops.render.render(write_still=True)
    # Straight colours, and a shadow that fades out before the edge of the picture.
    a=np.asarray(Image.open(OUT)).astype(float)/255; c=np.asarray(Image.open(OUT.replace('.png','-cov.png'))).astype(float)[...,3]/255
    hh,ww=c.shape; y,x=np.mgrid[:hh,:ww]; fade=np.clip(1.12-np.hypot((x/ww-.5)/.5,(y/hh-.74)/.24),0,1)**.8*.7
    al=a[...,3]; c=np.minimum(c,al); n=c+(al-c)*fade
    lin=np.clip(a[...,:3],0,1)**2.2; obj=np.where(c[...,None]>.02,np.clip(lin*(al/np.maximum(c,.02))[...,None],0,1),0)**(1/2.2)
    rgb=obj*(c/np.maximum(n,1e-4))[...,None]
    im=Image.fromarray((np.dstack([rgb,n]).clip(0,1)*255).round().astype('uint8'))
    return im
# --- the loop: (pose, ms) for each frame
S=lambda t:t*t*(3-2*t)
def loop():
    T=[]; add=lambda ms,**k:T.append((tuple(sorted((a,round(v,3)) for a,v in k.items())),ms))
    def breathe(n):
        for _ in range(n):
            for i in range(24): add(170,breath=math.sin(2*math.pi*(i if i<=6 else 12-i if i<=18 else i-24)/24))
    eyes=lambda a,b,n,ms=80,**k:[add(ms,eyes=a+(b-a)*S(i/n),**k) for i in range(1,n+1)]
    breathe(2)
    eyes(0,.65,6); add(800,eyes=.65); eyes(.65,0,6); add(900)          # a sleepy peek
    eyes(0,.65,6); eyes(.65,1,4); add(900,eyes=1)
    N=34
    for i in range(1,N): add(80,eyes=1,up=i/N)
    q=lambda i:math.sin(2*math.pi*i/28)
    for c in range(2):
        for i in range(28):
            j=i if i<=7 else 14-i if i<=21 else i-28
            lid={5:.5,6:0,7:0,8:.5}.get(i,1) if c else 1            # one slow blink
            add(80,eyes=lid,up=1,sway=q(j),tilt=2.5*q(j))
    for i in range(N-1,0,-1): add(90,eyes=1,up=i/N)
    add(700,eyes=1); eyes(1,.65,4); add(600,eyes=.65); eyes(.65,0,6); add(300)
    breathe(1)
    return T

def assemble(files,W=400):
    T=loop(); U={p:Image.open(files(p)).convert('RGBA') for p,_ in T}
    b=np.array([im.getchannel('A').point(lambda v:255*(v>14)).getbbox() for im in U.values()])
    box=(*b[:,:2].min(0).tolist(),*b[:,2:].max(0).tolist()); H=round((box[3]-box[1])*W/(box[2]-box[0])/2)*2
    for p,im in U.items():
        a=np.asarray(im.crop(box).resize((W,H),Image.LANCZOS)).astype(float); y,x=np.mgrid[:H,:W]
        edge=np.clip(np.minimum(np.minimum(x,W-1-x),H-1-y)/(W*.06),0,1)      # the shadow fades out at the border
        a[...,3]=np.where(a[...,3]<200,a[...,3]*edge,a[...,3]); a[a[...,3]<3]=0; U[p]=Image.fromarray(a.round().astype('uint8'))
    F=[U[p] for p,_ in T]; to=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/icons/sleeping-cat')
    F[0].save(to+'.webp',quality=88,method=6)
    F[0].save(to+'.avif',save_all=True,append_images=F[1:],duration=[ms for _,ms in T],loop=0,quality=30,speed=1)

if __name__=='__main__':
    D=os.path.abspath(sys.argv[1]); os.makedirs(D,exist_ok=True)
    files=lambda p:os.path.join(D,'p_'+'_'.join(f'{a}{v:g}' for a,v in p)+'.png')
    if len(sys.argv)<3: assemble(files)
    else:
        for p in sorted({p for p,_ in loop()})[int(sys.argv[2])::int(sys.argv[3])]:
            if not os.path.exists(files(p)):
                pose(**dict(p)); render(os.path.join(tempfile.mkdtemp(),'cat.png'),460,32).save(files(p))
