"""Models and renders the sleeping cat of the empty list (public/icons/sleeping-cat.webp).

Not part of the build: run it by hand to change the pose, the colours or the light.
  uv venv -p 3.13 .b3d && uv pip install -p .b3d/bin/python bpy==5.3.1 scikit-image pillow
  .b3d/bin/python docs/brand/sleeping-cat.py <out.webp> 1000 64    (width and samples of the render)
"""
import math,os,sys,tempfile
import bpy,numpy as np
from PIL import Image
from skimage.measure import marching_cubes
from mathutils import Vector
DEST=os.path.abspath(sys.argv[1]); OUT=os.path.join(tempfile.mkdtemp(),'cat.png'); RES=int(sys.argv[2]); SPP=int(sys.argv[3])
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
HR=rot('z',-14)@rot('x',-9)@rot('y',-10); HC=V(-.60,-.74,.68)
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
    d=ell(p,(.20,.22,.56),(1.12,.92,.68))
    d=smin(d,ell(p,(.78,-.12,.48),(.60,.62,.52)),.16)     # haunch
    d=smin(d,ell(p,(-.45,-.10,.55),(.55,.60,.52)),.2)     # shoulder
    return d
TAIL=spline([(1.05,.55,.24),(1.42,.05,.19),(1.28,-.62,.18),(.84,-1.10,.165),(.42,-1.32,.155),(.06,-1.40,.145),(-.16,-1.40,.14)],36)
def tail(p): return chain(p,[(t,.185-.07*i/35) for i,t in enumerate(TAIL)])
def paws(p):
    d=chain(p,[(q,r) for q,r in (((-.9,-.6,.2),.19),((-1.06,-1.10,.165),.165),((-1.07,-1.28,.16),.17))])
    e=chain(p,[(q,r) for q,r in (((-.45,-.6,.2),.19),((-.50,-1.14,.165),.165),((-.52,-1.36,.16),.17))])
    return np.minimum(d,e)
def leg(p): return chain(p,[((.95,-.45,.2),.2),((.62,-.86,.15),.16),((.45,-.93,.15),.165)])
def full(p):
    b=smin(body(p),paws(p),.08); b=smin(b,leg(p),.06)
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
def onface(x,z,lift=0):
    p=V(x,-1.2,z)
    for _ in range(120): p[1]+=float(head(p[None])[0])*.7
    p[1]-=lift; return HR@p+HC
# --- scene
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
def mat(name,rgb,rough=.6,sss=0,sheen=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    c=[((x/255+.055)/1.055)**2.4 if x>10 else x/255/12.92 for x in rgb]
    b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=rough
    b.inputs['Subsurface Weight'].default_value=sss; b.inputs['Subsurface Radius'].default_value=(.12,.07,.05); b.inputs['Subsurface Scale'].default_value=.6
    b.inputs['Sheen Weight'].default_value=sheen; b.inputs['Sheen Roughness'].default_value=.4
    return m
FUR=mat('fur',(250,240,226),.62,.25,.35); PINK=mat('pink',(250,172,158),.6,.2,.2); WHISK=mat('whisk',(128,134,138),.6); INK=mat('ink',(22,30,31),.45)
h=.022
B=mesh(full,(-1.5,-1.7,-.06),(1.8,1.4,1.5),h,'body',FUR)
T=mesh(tail,(-.8,-1.6,-.06),(1.8,.9,.6),h*.8,'tail',FUR)
H=mesh(lambda p:head(toH(p)),(-1.75,-1.7,-.05),(.6,.3,1.9),h*.8,'head',FUR)
# inner ears: a pink skin in the hollow
def inner(p):
    q=toH(p); d=9
    for s in(-1,1): 
        f=q-V(s*.385,.04,.44); f=f@rot('y',s*21); f=f*V(1,0,1)
        d=np.minimum(d,np.maximum(np.maximum(head(q)-.007,cone(f,(0,0,.06),(0,0,.27),.135,.035)),q[...,1]-.02))
    return d
mesh(inner,(-1.75,-1.7,.3),(.6,.3,1.9),.012,'inner',PINK)
for s in(-1,1):   # sleeping eyes, brows
    tube([onface(s*.30+.135*math.cos(a),.015-.085*math.sin(a),.004) for a in np.linspace(0.12,math.pi-.12,22)],.020,INK)
ball(onface(0,-.075,-.012),(.062,.045,.042),PINK,HR)
for s in(-1,1): tube([onface(s*.062+.062*math.cos(a),-.175-.05*math.sin(a),.002) for a in np.linspace(0,math.pi,16)],.0125,INK)
for s in(-1,1):
    for z,dz in((-.13,.05),(-.21,-.06)):
        a=onface(s*.47,z,.0); d=HR@V(s*.40,-.10,dz); tube([a+d*t+V(0,0,-.05*t*t) for t in np.linspace(0,1,12)],.0105,WHISK,lambda t:1-.75*t)
# toes
def onbody(f,x,z,y0=-1.9):
    p=V(x,y0,z)
    for _ in range(140): p[1]+=float(f(p[None])[0])*.7
    return p
for x in(-1.12,-1.02,-.57,-.47): tube([onbody(paws,x,z)+V(0,-.002,0) for z in np.linspace(.10,.20,8)],.0115,INK)
# ground that only catches the shadow
bpy.ops.mesh.primitive_plane_add(size=40,location=(0,0,0)); g=bpy.context.object; g.is_shadow_catcher=True
def area(loc,size,e,col=(1,1,1)):
    l=bpy.data.lights.new('a','AREA'); l.size=size; l.energy=e; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc
    o.rotation_euler=(Vector((0,-.2,.5))-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o)
area((-3.2,-3.6,5),2.6,205,(1,.96,.90)); area((4.5,-2.5,2.6),4,38,(.86,.93,1)); area((1.5,4,3.5),2.2,150,(1,.95,.9))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(1,1,1,1); w.node_tree.nodes['Background'].inputs[1].default_value=.30
cam=bpy.data.cameras.new('c'); cam.lens=70; co=bpy.data.objects.new('c',cam); bpy.context.collection.objects.link(co); sc.camera=co
co.location=(-.55,-7.6,3.1); co.rotation_euler=(Vector((.12,-.1,.56))-co.location).to_track_quat('-Z','Y').to_euler()
sc.render.threads_mode='FIXED'; sc.render.threads=4; sc.render.engine='CYCLES'; sc.cycles.samples=SPP; sc.cycles.use_denoising=True; sc.render.film_transparent=True
sc.view_settings.view_transform='Standard'; sc.view_settings.look='None'; sc.view_settings.exposure=.2
sc.render.resolution_x=RES; sc.render.resolution_y=int(RES*.78); sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=OUT
bpy.ops.render.render(write_still=True)
g.hide_render=True; sc.cycles.samples=24; sc.cycles.max_bounces=0; sc.cycles.use_denoising=False; sc.render.filepath=OUT.replace('.png','-cov.png'); bpy.ops.render.render(write_still=True)
# Straight colours, and a shadow that fades out before the edge of the picture.
a=np.asarray(Image.open(OUT)).astype(float)/255; c=np.asarray(Image.open(OUT.replace('.png','-cov.png'))).astype(float)[...,3]/255
hh,ww=c.shape; y,x=np.mgrid[:hh,:ww]; fade=np.clip(1.12-np.hypot((x/ww-.5)/.5,(y/hh-.66)/.30),0,1)**.8*.7
al=a[...,3]; c=np.minimum(c,al); n=c+(al-c)*fade
lin=np.clip(a[...,:3],0,1)**2.2; obj=np.where(c[...,None]>.02,np.clip(lin*(al/np.maximum(c,.02))[...,None],0,1),0)**(1/2.2)
rgb=obj*(c/np.maximum(n,1e-4))[...,None]
im=Image.fromarray((np.dstack([rgb,n]).clip(0,1)*255).round().astype('uint8'))
im=im.crop(im.getchannel('A').point(lambda v:255*(v>2)).getbbox())
im.resize((448,round(im.height*448/im.width)),Image.LANCZOS).save(DEST,quality=88,method=6)
print('size',Image.open(DEST).size)
