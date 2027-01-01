"""The rooftops behind the full page's header (src/assets/rooftops-<mode>.avif), in Blender.

  uv venv --python 3.13 .b3d && uv pip install -p .b3d/bin/python bpy pillow
  .b3d/bin/python docs/brand/rooftops.py day /tmp/day.png      (or night)

Renders 2160 x 300, which repeats sideways, then writes the strip the header shows, at 2x.
"""
import bpy,sys,math,random
from mathutils import Vector
mode,out=sys.argv[1:3]; SPP=48
night=mode=='night'; R=random.Random(23)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
lin=lambda c:tuple(((x/255+.055)/1.055)**2.4 if x>10 else x/255/12.92 for x in c)
HAZE=(30,60,64) if night else (232,221,206)
cache={}
def mat(c,haze=0,rough=.62,emit=0):
    k=(c,haze,emit)
    if k in cache:return cache[k]
    m=bpy.data.materials.new('m');m.use_nodes=True;n=m.node_tree;b=n.nodes['Principled BSDF'];L=lin(c);H=lin(HAZE)
    b.inputs['Base Color'].default_value=(*L,1);b.inputs['Roughness'].default_value=rough;b.inputs['Sheen Weight'].default_value=.2
    b.inputs['Subsurface Weight'].default_value=.08
    if emit:b.inputs['Emission Color'].default_value=(*L,1);b.inputs['Emission Strength'].default_value=emit
    if haze:
        e=n.nodes.new('ShaderNodeEmission');e.inputs[0].default_value=(*H,1);e.inputs[1].default_value=.55 if night else .95
        x=n.nodes.new('ShaderNodeMixShader');x.inputs[0].default_value=haze;o=n.nodes['Material Output'];n.links.new(b.outputs[0],x.inputs[1]);n.links.new(e.outputs[0],x.inputs[2]);n.links.new(x.outputs[0],o.inputs[0])
    cache[k]=m;return m
def finish(o,m,bev,seg=3):
    o.data.materials.append(m)
    if bev:
        b=o.modifiers.new('b','BEVEL');b.width=bev;b.segments=seg;b.limit_method='ANGLE'
    o.data.shade_smooth()
    w=o.modifiers.new('w','WEIGHTED_NORMAL');w.keep_sharp=False
    return o
import bmesh
link=lambda o:(bpy.context.collection.objects.link(o),o)[1]
def box(x,y,z,w,d,h,m,bev=.06,rot=None):
    bm=bmesh.new();bmesh.ops.create_cube(bm,size=1);bmesh.ops.scale(bm,vec=(w,d,h),verts=bm.verts);me=bpy.data.meshes.new('b');bm.to_mesh(me);bm.free()
    o=link(bpy.data.objects.new('b',me));o.location=(x,y,z)
    if rot:o.rotation_euler=rot
    return finish(o,m,bev)
def prism(x,y,z,w,d,h,m):     # a gable facing the camera
    v=[(-w/2,-d/2,0),(w/2,-d/2,0),(0,-d/2,h),(-w/2,d/2,0),(w/2,d/2,0),(0,d/2,h)]
    me=bpy.data.meshes.new('p');me.from_pydata(v,[],[(0,1,2),(5,4,3),(0,3,4,1),(1,4,5,2),(2,5,3,0)]);me.update();o=bpy.data.objects.new('p',me);o.location=(x,y,z);bpy.context.collection.objects.link(o);return finish(o,m,.03)
balls={}
def ball(x,y,z,r,m,s=(1,1,1)):
    if m not in balls:
        bm=bmesh.new();bmesh.ops.create_uvsphere(bm,u_segments=28,v_segments=14,radius=1);me=bpy.data.meshes.new('s');bm.to_mesh(me);bm.free();me.materials.append(m);me.shade_smooth();balls[m]=me
    o=link(bpy.data.objects.new('s',balls[m]));o.location=(x,y,z);o.scale=[r*k for k in s];return o
def cyl(x,y,z,r,h,m,rot=(0,0,0),bev=.02):
    bm=bmesh.new();bmesh.ops.create_cone(bm,cap_ends=True,segments=36,radius1=r,radius2=r,depth=h);me=bpy.data.meshes.new('c');bm.to_mesh(me);bm.free()
    o=link(bpy.data.objects.new('c',me));o.location=(x,y,z);o.rotation_euler=rot;return finish(o,m,bev)
IV=(250,241,228);SA=(233,158,140);TE=(208,124,106);SG=(150,190,168);DK=(58,92,82);INK=(34,56,50);PE=(240,208,188);AM=(255,196,104)
def window(x,y,z,w,h,haze,lit):
    fr=mat(IV if R.random()<.8 else SG,haze);box(x,y,z,w+.13,.09,h+.13,fr,.04)
    g=mat(AM,haze*.35,.4,5.5) if lit and night else mat((255,226,170) if lit else (62,92,92),haze,.25)
    box(x,y-.04,z,w,.06,h,g,.03);box(x,y-.075,z,.035,.03,h,fr,.008);box(x,y-.075,z,w,.03,.035,fr,.008);box(x,y-.08,z-h/2-.09,w+.2,.14,.06,fr,.025)
def house(x,y,w,h,haze,kind):
    wall=mat(R.choice([IV,IV,PE,SG,(226,228,212)]),haze);rc=R.choice([SA,TE,TE,DK,INK,(190,110,98)]);roof=mat(rc,haze);d=1.7
    box(x,y,h/2-1,w,d,h+2,wall,.07);f=y-d/2
    rh=w*(.42 if kind=='g' else .36)
    if kind=='g':                                    # pignon de face
        prism(x,y,h,w*.98,d*.96,rh,wall);a=math.atan2(rh,w/2);L=math.hypot(rh,w/2)+.22
        for s in(-1,1):
            for k in range(4):
                t=(k+.5)/4;cx=x+s*(w/2+.12)*(1-t);cz=h+rh*t-.02+.07;box(cx,y,cz,L/4+.07,d+.34,.1,roof,.035,(0,s*a-s*.07,0))
        ball(x,f-.03,h+rh*.38,.15,(lambda q:mat(AM if night and q else (70,100,98),haze*.5,.3,5 if night and q else 0))(R.random()<.4),(1,.3,1)) if R.random()<.7 else None
    elif kind=='s':                                  # a slope facing the camera, rows of tiles
        a=math.radians(40);n=5
        for k in range(n):
            t=(k+.5)/n;yy=f-.2+t*(d/2+.2);zz=h+t*(d/2+.2)*math.tan(a)*.9+.05;q=.18
            m2=int((w+.3)/q)
            for i in range(m2): ball(x-(w+.3)/2+q*(i+.5)+(k%2)*q/2-q/4,yy,zz,.115,roof,(1,1.75,.62)).rotation_euler=(a*.8,0,0)
        cyl(x,y,h+(d/2+.2)*math.tan(a)*.9+.08,.11,w+.3,roof,(0,math.pi/2,0),.05);box(x,y+.25,h+.35,w*.98,d*.45,.75,roof,.05)
    else:                                            # toit plat
        box(x,y,h+.06,w+.24,d+.24,.16,roof,.05);box(x,y,h+.17,w*.7,d*.5,.1,wall,.04)
        if R.random()<.6: cyl(x+w*.18,y,h+.62,.3,.55,mat(SA,haze),bev=.05);cyl(x+w*.18,y,h+.95,.34,.1,mat(TE,haze),bev=.04)
    if kind!='f' and R.random()<.75:
        cx=x+R.choice([-1,1])*w*.27;cz=h+rh*.75;box(cx,y+.1,cz,.26,.3,.75,mat(R.choice([IV,TE]),haze),.03);box(cx,y+.1,cz+.39,.36,.4,.1,roof,.03)
    n=max(1,int(w/.72));rows=max(1,int(h/.85))
    for j in range(rows):
        for i in range(n):
            if R.random()<.9: window(x+(i-(n-1)/2)*w/n*.92,f-.01,h-.52-j*.85,.25,.36,haze,R.random()<(.6 if night else .15))
def tree(x,y,s,haze):
    c=mat(R.choice([(96,142,118),(122,166,138),(74,116,98)]),haze);cyl(x,y,.3*s-.4,.07*s,1.2*s,mat((120,84,70),haze))
    for dx,dz,r in((0,.95,.42),(-.26,.68,.33),(.27,.7,.34)): ball(x+dx*s,y-.1*abs(dx),dz*s,r*s,c)
def light(kind,rot,e,col,ang=.15):
    l=bpy.data.lights.new('l','SUN');l.energy=e;l.color=col;l.angle=ang;o=bpy.data.objects.new('l',l);o.rotation_euler=[math.radians(a) for a in rot];bpy.context.collection.objects.link(o)
def setup(w,hh,ow,tilt,cz):
    cam=bpy.data.cameras.new('c');cam.type='ORTHO';cam.ortho_scale=ow;co=bpy.data.objects.new('c',cam);bpy.context.collection.objects.link(co);sc.camera=co
    a=math.radians(tilt);co.location=(0,-40*math.cos(a),cz+40*math.sin(a));co.rotation_euler=(math.pi/2-a,0,0);cam.clip_end=200
    wd=bpy.data.worlds.new('w');sc.world=wd;wd.use_nodes=True;bg=wd.node_tree.nodes['Background'];bg.inputs[0].default_value=(*(lin((96,140,150)) if night else lin((255,238,226))),1);bg.inputs[1].default_value=.3 if night else .55
    if night: light('s',(50,0,38),.8,(.62,.82,1),.12)
    else: light('s',(52,0,-42),2.5,(1,.92,.84),.2);light('s',(60,0,60),.5,(.75,.9,1),.5)
    sc.render.engine='CYCLES';sc.cycles.samples=SPP;sc.cycles.use_denoising=True;sc.render.film_transparent=True;sc.render.threads_mode='FIXED';sc.render.threads=2
    sc.view_settings.view_transform='Standard';sc.render.resolution_x=w;sc.render.resolution_y=hh;sc.render.image_settings.color_mode='RGBA';sc.render.filepath=out;bpy.ops.render.render(write_still=True)
low=lambda x:.55 if -12<x<3 else 1            # lower roofs, more sky on the left
for y,hz,a,b,step in((9,.74,1.5,2.5,1.5),(4.5,.4,.9,1.7,1.75),(0,0,.35,.95,2.1)):
    x=-21
    while x<21:
        w=step*R.uniform(.8,1.25)
        if R.random()<.14 and y<10: tree(x+.4,y-.4,R.uniform(.9,1.4),hz);x+=.9;continue
        house(x+w/2,y+R.uniform(-.5,.5),w,R.uniform(a,b)*low(x),hz,R.choice('ggssf'))
        x+=w+R.choice([0,.02,.1,.35])
        if R.random()<.25 and y==0: tree(x+.2,y-1,R.uniform(.7,1.05),hz);x+=.5
setup(2160,300,36,6,2.0)

from PIL import Image
im=Image.open(out).convert('RGBA');im=im.resize((1440,200),Image.LANCZOS).crop((0,0,1440,120))
im.save(f'src/assets/rooftops-{mode}.avif',quality=45,speed=2)
