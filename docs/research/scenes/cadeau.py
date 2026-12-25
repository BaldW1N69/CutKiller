"""Prototype of a whole scene in 3D: a gift falls, shakes, opens, the person springs out of it.

Blender is an outside tool: `uv venv -p 3.13 v && uv pip install -p v bpy numpy`, then
`v/bin/python cadeau.py in=inputs out=frames w=1280 spp=8 word=SURPRISE [f=30,60]`.
In `in=`: `place.hdr` (a panorama of the place, for instance small_hangar_01 of Poly Haven, CC0) and
`person/0001.png` to `0090.png` (the person cut out, 1080 x 1920, straight alpha, 30 pictures a second).
Then, in FFmpeg: `eq=contrast=1.13:saturation=1.16:gamma=.97,vignette=a=PI/7`.
"""
# ruff: noqa
import bpy, math, random, sys, os, json
from math import sin, cos, pi, exp
from mathutils import Vector, Euler, Matrix
import numpy as np
H=os.path.dirname(os.path.abspath(__file__))
A=dict(a.split('=',1) for a in sys.argv[1:] if '=' in a)
IN=os.path.abspath(A.get('in','.'))
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene; S.render.fps=30; S.frame_start=1; S.frame_end=138
C=S.collection
HIT=15; OPEN=50; WHIP=90; END=133      # frames of the beats
LOW=57                                   # cut to the low close shot
random.seed(4); rnd=np.random.default_rng(4)

def link(o,parent=None):
    C.objects.link(o)
    if parent: o.parent=parent
    return o
def empty(name,parent=None): return link(bpy.data.objects.new(name,None),parent)
def mat(name,build):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear()
    out=nt.nodes.new('ShaderNodeOutputMaterial'); build(nt,out); return m
def N(nt,t,**k):
    n=nt.nodes.new(t)
    for a,v in k.items():
        if a in n.inputs: n.inputs[a].default_value=v
        else: setattr(n,a,v)
    return n
L=lambda nt,a,b: nt.links.new(a,b)
def rgb(h): 
    f=lambda v:(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4); return tuple(f(int(h[i:i+2],16)/255) for i in(1,3,5))+(1,)

def paper(nt,out,color='#9A0815',rough=.34,crease=.9):
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value=rgb(color); p.inputs['Roughness'].default_value=rough
    p.inputs['Coat Weight'].default_value=1; p.inputs['Coat IOR'].default_value=1.9; p.inputs['Coat Roughness'].default_value=.16
    tc=N(nt,'ShaderNodeTexCoord'); a=N(nt,'ShaderNodeTexNoise'); a.inputs['Scale'].default_value=2.2; a.inputs['Detail'].default_value=3
    v=N(nt,'ShaderNodeTexVoronoi'); v.feature='DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value=1.1; v.inputs['Randomness'].default_value=1
    mix=N(nt,'ShaderNodeMath',operation='MULTIPLY_ADD'); mix.inputs[1].default_value=.35
    L(nt,tc.outputs['Object'],a.inputs['Vector']); L(nt,tc.outputs['Object'],v.inputs['Vector'])
    sm=N(nt,'ShaderNodeMapRange'); sm.inputs['From Max'].default_value=.35; L(nt,v.outputs['Distance'],sm.inputs['Value'])
    L(nt,sm.outputs['Result'],mix.inputs[0]); L(nt,a.outputs['Fac'] if 'Fac' in a.outputs else a.outputs[0],mix.inputs[2])
    b=N(nt,'ShaderNodeBump'); b.inputs['Strength'].default_value=crease; b.inputs['Distance'].default_value=.045
    L(nt,mix.outputs[0],b.inputs['Height']); L(nt,b.outputs['Normal'],p.inputs['Normal']); L(nt,b.outputs['Normal'],p.inputs['Coat Normal'])
    L(nt,p.outputs[0],out.inputs[0])
BLUE=mat('blue',lambda n,o:paper(n,o))
INSIDE=mat('inside',lambda n,o:paper(n,o,'#5E0A12',.5,.2))
def satin(nt,out,color='#F6E7C8'):
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value=rgb(color); p.inputs['Roughness'].default_value=.3
    p.inputs['Sheen Weight'].default_value=.3; p.inputs['Anisotropic'].default_value=.5
    tc=N(nt,'ShaderNodeTexCoord'); a=N(nt,'ShaderNodeTexNoise'); a.inputs['Scale'].default_value=5
    b=N(nt,'ShaderNodeBump'); b.inputs['Strength'].default_value=.18; b.inputs['Distance'].default_value=.02
    L(nt,tc.outputs['Object'],a.inputs['Vector']); L(nt,a.outputs[0],b.inputs['Height']); L(nt,b.outputs['Normal'],p.inputs['Normal']); L(nt,p.outputs[0],out.inputs[0])
GOLD=mat('gold',satin)
def plain(color,rough,metal=0,coat=0,emit=0):
    def f(nt,out):
        p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value=rgb(color); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal; p.inputs['Coat Weight'].default_value=coat
        if emit: p.inputs['Emission Color'].default_value=rgb(color); p.inputs['Emission Strength'].default_value=emit
        L(nt,p.outputs[0],out.inputs[0])
    return f

def box(name,size,at,material,parent,bevel=.018):
    x,y,z=[s/2 for s in size]
    me=bpy.data.meshes.new(name); me.from_pydata([(a*x,b*y,c*z) for a in(-1,1) for b in(-1,1) for c in(-1,1)],[],[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)])
    o=bpy.data.objects.new(name,me); o.location=at; me.materials.append(material); link(o,parent)
    if bevel:
        b=o.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=3
        for p in me.polygons: p.use_smooth=True
        o.modifiers.new('w','WEIGHTED_NORMAL')
    return o

# ---------------------------------------------------------------- the place
W=bpy.data.worlds.new('w'); S.world=W; W.use_nodes=True; nt=W.node_tree; nt.nodes.clear()
hdr=bpy.data.images.load(IN+'/place.hdr'); TURN=float(A.get('turn',0))
def env(nt,vec=None):
    e=N(nt,'ShaderNodeTexEnvironment'); e.image=hdr
    if vec is None: vec=N(nt,'ShaderNodeTexCoord').outputs['Generated']
    r=N(nt,'ShaderNodeVectorRotate',rotation_type='Z_AXIS'); r.inputs['Angle'].default_value=math.radians(TURN); L(nt,vec,r.inputs['Vector']); L(nt,r.outputs[0],e.inputs[0]); return e
e=env(nt); bg=N(nt,'ShaderNodeBackground'); bg.inputs['Strength'].default_value=float(A.get('world',.36)); L(nt,e.outputs[0],bg.inputs[0]); wo=N(nt,'ShaderNodeOutputWorld'); L(nt,bg.outputs[0],wo.inputs[0])
EYE=1.7   # height the panorama was taken at
def floor(nt,out):
    g=N(nt,'ShaderNodeNewGeometry'); s=N(nt,'ShaderNodeVectorMath',operation='SUBTRACT'); s.inputs[1].default_value=(0,0,EYE); L(nt,g.outputs['Position'],s.inputs[0])
    n=N(nt,'ShaderNodeVectorMath',operation='NORMALIZE'); L(nt,s.outputs[0],n.inputs[0]); e=env(nt,n.outputs[0])
    k=N(nt,'ShaderNodeVectorMath',operation='SCALE'); k.inputs['Scale'].default_value=float(A.get('floor',.7)); L(nt,e.outputs[0],k.inputs[0])
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.22; p.inputs['Specular IOR Level'].default_value=.6; L(nt,k.outputs[0],p.inputs['Base Color'])
    no=N(nt,'ShaderNodeTexNoise'); no.inputs['Scale'].default_value=3; mr=N(nt,'ShaderNodeMapRange'); mr.inputs['To Min'].default_value=.12; mr.inputs['To Max'].default_value=.42; L(nt,no.outputs[0],mr.inputs[0]); L(nt,mr.outputs[0],p.inputs['Roughness'])
    L(nt,p.outputs[0],out.inputs[0])
me=bpy.data.meshes.new('floor'); r=9; me.from_pydata([(r*cos(a),r*sin(a),0) for a in np.linspace(0,2*pi,96,endpoint=False)],[],[tuple(range(96))]); me.materials.append(mat('floor',floor)); link(bpy.data.objects.new('floor',me))
def lamp(name,at,to,power,size,color):
    l=bpy.data.lights.new(name,'AREA'); l.energy=power; l.size=size; l.color=color; o=link(bpy.data.objects.new(name,l)); o.location=at; o.rotation_euler=(Vector(to)-Vector(at)).to_track_quat('-Z','Y').to_euler(); o.visible_camera=False; return o
lamp('key',(-3.9,-2.1,3.0),(0,-.5,.5),170,.7,(1,.93,.82)); lamp('rim',(2.3,2.0,5.0),(0,0,.9),520,.8,(1,.78,.5)); lamp('fill',(3.2,-3.6,1.6),(0,0,.8),26,2.5,(.6,.75,1))

lamp('back',(-2.5,2.0,5.0),(0,0,.9),380,.8,(.75,.85,1))
lamp('soft',(-2.2,-5.2,1.1),(0,0,.5),75,1.5,(1,.95,.88)); lamp('soft2',(2.9,-4.6,2.6),(0,0,.5),60,1.1,(.85,.92,1))

# ---------------------------------------------------------------- the gift
BX,BY,BZ,T=1.62,1.16,.92,.035
rig=empty('rig'); body=empty('body',rig)
box('front',(BX,T,BZ),(0,-BY/2+T/2,BZ/2),BLUE,body); box('back',(BX,T,BZ),(0,BY/2-T/2,BZ/2),BLUE,body)
for s in(-1,1): box('side',(T,BY,BZ),(s*(BX/2-T/2),0,BZ/2),BLUE,body)
box('bottom',(BX-.05,BY-.05,T),(0,0,T),INSIDE,body)
RW=.27
box('rf',(RW,.012,BZ+.004),(0,-BY/2-.006,BZ/2),GOLD,body,.004); box('rb',(RW,.012,BZ),(0,BY/2+.006,BZ/2),GOLD,body,.004)
box('ri',(RW,.012,.12),(0,-BY/2+T+.006,BZ-.06),GOLD,body,.004)
box('rt',(RW,T+.024,.012),(0,-BY/2+T/2,BZ+.005),GOLD,body,.004)
for s in(-1,1): box('rs',(.012,RW,BZ+.002),(s*(BX/2+.006),0,BZ/2),GOLD,body,.004)
lid=empty('lid',rig); LX,LY,LZ=BX+.1,BY+.1,.24
box('lt',(LX,LY,T),(0,0,LZ-T/2),BLUE,lid,.016)
for s in(-1,1):
    box('lf',(LX,T,LZ),(0,s*(LY/2-T/2),LZ/2),BLUE,lid,.016); box('ls',(T,LY,LZ),(s*(LX/2-T/2),0,LZ/2),BLUE,lid,.016)
    box('lrf',(RW,.012,LZ+.012),(0,s*(LY/2+.006),LZ/2+.004),GOLD,lid,.004); box('lrs',(.012,RW,LZ+.012),(s*(LX/2+.006),0,LZ/2+.004),GOLD,lid,.004)
box('lx',(LX+.02,RW,.012),(0,0,LZ+.004),GOLD,lid,.004); box('ly',(RW,LY+.02,.012),(0,0,LZ+.007),GOLD,lid,.004)

def strip(name,centre,widths,ups,parent,thick=.008):
    """A ribbon along a line: at each point its half width along `ups`."""
    v=[];f=[]
    for c,w,u in zip(centre,widths,ups):
        u=Vector(u).normalized(); c=Vector(c); v+= [tuple(c-u*w),tuple(c-u*w*.33),tuple(c+u*w*.33),tuple(c+u*w)]
    for i in range(len(centre)-1):
        for k in range(3): f.append((4*i+k,4*i+k+1,4*i+k+5,4*i+k+4))
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); me.materials.append(GOLD)
    for p in me.polygons: p.use_smooth=True
    o=link(bpy.data.objects.new(name,me),parent); s=o.modifiers.new('s','SOLIDIFY'); s.thickness=thick; s.offset=0; d=o.modifiers.new('d','SUBSURF'); d.levels=1; d.render_levels=2; return o
bow=empty('bow',lid); bow.location=(0,-.10,LZ+.03); bow.rotation_euler=(math.radians(38),0,0)
for s in(-1,1):
    c=[];w=[];u=[]
    for i in range(49):
        t=i/48; a=2*pi*t; b=sin(pi*t)
        c.append((s*(.03+.50*b**.75),-.02*sin(a),.10+.155*sin(a)*b**.35+.06*b)); w.append(.055+.085*b**.7); u.append((s*.10*cos(a),1,.12*cos(a)))
    strip('loop',c,w,u,bow)
    c=[];w=[];u=[]
    for i in range(25):
        t=i/24; c.append((s*(.03+.50*t),-.10-.12*t+.02*sin(pi*t),.06-.20*t+.035*sin(2*pi*t))); w.append(.05+.06*t**.7); u.append((s*.42,.80,.30))
    o=strip('tail',c,w,u,bow); me=o.data; n=len(me.vertices)
    for k in(n-3,n-2): me.vertices[k].co+=Vector((-s*.09,.02,.03))
kn=box('knot',(.17,.20,.17),(0,-.02,.10),GOLD,bow,.05); 
bow.scale=(1.25,1.25,1.25)

# ---------------------------------------------------------------- the person
PH=2.05; PW=PH*1080/1920
me=bpy.data.meshes.new('person'); me.from_pydata([(-PW/2,0,0),(PW/2,0,0),(PW/2,0,PH),(-PW/2,0,PH)],[],[(0,1,2,3)]); uv=me.uv_layers.new(); 
for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=c
def skin(nt,out):
    t=N(nt,'ShaderNodeTexImage'); im=bpy.data.images.load(IN+'/person/0001.png'); im.name='PERSON'; t.image=im; t.extension='CLIP'
    em=N(nt,'ShaderNodeEmission'); g=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); g.inputs[0].default_value=1; g.inputs[7].default_value=(1.10,1.0,.90,1); L(nt,t.outputs[0],g.inputs[6]); L(nt,g.outputs[2],em.inputs[0]); em.inputs[1].default_value=float(A.get('skin',1.25))
    d=N(nt,'ShaderNodeBsdfDiffuse'); L(nt,g.outputs[2],d.inputs[0]); ad=N(nt,'ShaderNodeMixShader'); ad.inputs[0].default_value=.22; L(nt,em.outputs[0],ad.inputs[1]); L(nt,d.outputs[0],ad.inputs[2])
    tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,ad.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
me.materials.append(mat('person',skin)); person=link(bpy.data.objects.new('person',me)); 

# ---------------------------------------------------------------- rays out of the box
def beam(nt,out):
    u=N(nt,'ShaderNodeTexCoord'); s=N(nt,'ShaderNodeSeparateXYZ'); L(nt,u.outputs['UV'],s.inputs[0])
    m=N(nt,'ShaderNodeMath',operation='SUBTRACT'); m.inputs[1].default_value=.5; L(nt,s.outputs[0],m.inputs[0]); ab=N(nt,'ShaderNodeMath',operation='ABSOLUTE'); L(nt,m.outputs[0],ab.inputs[0])
    r=N(nt,'ShaderNodeValToRGB'); c=r.color_ramp; c.elements[0].position=0; c.elements[0].color=rgb('#FF9500'); c.elements[1].position=.5; c.elements[1].color=rgb('#FFF6CF'); e=c.elements.new(.36); e.color=rgb('#FFA91A'); e=c.elements.new(.45); e.color=rgb('#FFDF70'); L(nt,ab.outputs[0],r.inputs[0])
    em=N(nt,'ShaderNodeEmission'); em.inputs[1].default_value=1.25; L(nt,r.outputs[0],em.inputs[0])
    a=N(nt,'ShaderNodeMapRange'); a.inputs['From Min'].default_value=.02; a.inputs['From Max'].default_value=.95; a.inputs['To Min'].default_value=.96; a.inputs['To Max'].default_value=.55; L(nt,s.outputs[1],a.inputs[0])
    tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,a.outputs[0],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,em.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
BEAM=mat('beam',beam); fan=empty('fan'); fan.location=(0,.42,.62); beams=[]
nb=15
for i in range(nb):
    a=math.radians(-12+204*i/(nb-1)+random.uniform(-2.5,2.5)); l=random.uniform(3.7,5.2); w=random.uniform(.19,.30)
    me=bpy.data.meshes.new('beam'); b=.018; me.from_pydata([(-b,0,.25),(b,0,.25),(w,0,l),(-w,0,l)],[],[(0,1,2,3)]); uv=me.uv_layers.new()
    for k,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[k].uv=c
    me.materials.append(BEAM); o=link(bpy.data.objects.new('beam',me),fan); o.rotation_euler=(random.uniform(-.10,.02),pi/2-a,0); beams.append((o,random.uniform(0,3),random.uniform(-1,1)))
glow=bpy.data.lights.new('glow','POINT'); glow.color=(1,.72,.28); glow.shadow_soft_size=.25; go=link(bpy.data.objects.new('glow',glow)); go.location=(0,.3,.7)

# ---------------------------------------------------------------- word on its spring
FONT=A.get('font',H+'/../../../assets/fonts/poppins/Poppins-SemiBold.ttf')
cu=bpy.data.curves.new('word','FONT'); cu.body=A.get('word','SURPRISE'); cu.font=bpy.data.fonts.load(FONT); cu.size=.34; cu.extrude=.075; cu.bevel_depth=.012; cu.bevel_resolution=3; cu.align_x='CENTER'; cu.align_y='CENTER'; cu.space_character=1.02

def twoface(nt,out):
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.28; p.inputs['Coat Weight'].default_value=.6
    g=N(nt,'ShaderNodeTexCoord'); x=N(nt,'ShaderNodeSeparateXYZ'); L(nt,g.outputs['Normal'],x.inputs[0]); m=N(nt,'ShaderNodeMapRange'); m.inputs['From Min'].default_value=.9; m.inputs['From Max'].default_value=.97; L(nt,x.outputs[2],m.inputs[0])
    c=N(nt,'ShaderNodeMix',data_type='RGBA'); c.inputs[6].default_value=rgb('#8E0B17'); c.inputs[7].default_value=rgb('#FFFFFF'); L(nt,m.outputs[0],c.inputs[0]); L(nt,c.outputs[2],p.inputs['Base Color']); L(nt,c.outputs[2],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.35; L(nt,p.outputs[0],out.inputs[0])
cu.materials.append(mat('word',twoface))
top=empty('top'); word=link(bpy.data.objects.new('word',cu),top); word.rotation_euler=(pi/2,0,0); word.location=(0,0,.12)
CH=mat('chrome',plain('#E8ECF0',.12,1))
sp=bpy.data.curves.new('spring','CURVE'); sp.dimensions='3D'; sp.bevel_depth=.011; sp.bevel_resolution=4; pl=sp.splines.new('POLY'); ns=260; pl.points.add(ns-1)
for i in range(ns): a=2*pi*9*i/(ns-1); pl.points[i].co=(.075*cos(a),.075*sin(a),i/(ns-1),1)
sp.materials.append(CH); spring=link(bpy.data.objects.new('spring',sp))

# ---------------------------------------------------------------- key helpers
def key(o,path,f,v): 
    setattr(o,path,v); o.keyframe_insert(path,frame=f)
def linear(o):
    if o.animation_data and o.animation_data.action:
        act=o.animation_data.action
        curves=[c for l in act.layers for st in l.strips for b in st.channelbags for c in b.fcurves] if hasattr(act,'layers') and act.layers else act.fcurves
        for c in curves:
            for k in c.keyframe_points: k.interpolation='LINEAR'
cl=lambda v:max(0,min(1,v)); smooth=lambda p:cl(p)**2*(3-2*cl(p))
out3=lambda p:1-(1-cl(p))**3
def back(p,o=1.9): x=cl(p)-1; return 1+(o+1)*x**3+o*x**2
def wob(t,freq,damp): return exp(-damp*t)*sin(2*pi*freq*t) if t>0 else 0

for f in range(1,S.frame_end+1):
    s=(f-HIT)/30
    # -- it falls, gives, comes back
    z=0 if f>=HIT else 4.6*(1-((f-1)/(HIT-1))**2) if f>=1 else 4.6
    if f<HIT: z=.5*32*((HIT-f)/30)**2+3.2*((HIT-f)/30)
    q=-.38*exp(-6.5*s)*cos(2*pi*3.1*s) if s>=0 else .16*cl(f/6)
    key(rig,'location',f,(0,0,z)); 
    # -- something inside wants out
    r=smooth((f-34)/9)*(f<OPEN); jig=r*sin(f*1.75)*.115; hop=r*abs(sin(f*1.3))*.07
    sq=q+r*.07*sin(f*2.2)-(.24*smooth((f-OPEN+5)/4) if f<OPEN else 0)+(.13*exp(-10*(f-OPEN)/30)*cos(2*pi*3.2*(f-OPEN)/30) if f>=OPEN else 0)
    rig.location.z+=hop; rig.keyframe_insert('location',frame=f)
    key(rig,'rotation_euler',f,(.3*jig,jig,.35*jig)); key(rig,'scale',f,(1-.45*sq,1-.45*sq,1+sq))
    # -- the lid is thrown past the lens
    t=(f-OPEN)/30
    if t<0: key(lid,'location',f,(0,0,BZ-.2+.10*r*abs(sin(f*1.6)))); key(lid,'rotation_euler',f,(0,.06*r*sin(f*2.1),0))
    else: key(lid,'location',f,(-3.6*t,-6.4*t,BZ-.2+7.2*t-4.9*t*t)); key(lid,'rotation_euler',f,(5.2*t,-4.4*t,2.4*t))
    # -- they spring out of it, then make room
    u=(f-OPEN+1)/30; up=back(u/.30,2.4) if u>0 else 0; side=smooth((f-WHIP+3)/6)
    base=BZ-.37*PH
    st=1+(.22*exp(-7*u)*cos(2*pi*2.6*u) if u>0 else 0)
    key(person,'location',f,(.43*side,.05,base-1.5*(1-up)+.006*sin(f*.21))); key(person,'scale',f,((2-st)*.97 if u>0 else 1,1,st)); key(person,'rotation_euler',f,(0,.03*wob(max(0,u),1.6,3)+.02*side,0))
    person.hide_render=f<OPEN-1; person.keyframe_insert('hide_render',frame=f)
    # -- rays
    g=back((f-OPEN)/9,1.2) if f>=OPEN else 0
    key(fan,'scale',f,(max(g,.001),1,max(g,.001))); key(fan,'rotation_euler',f,(0,.0042*(f-OPEN),0)); fan.location.x=.18*side; fan.keyframe_insert('location',frame=f)
    for o,ph,d in beams:
        v=1+.16*sin(f*.19+ph); key(o,'scale',f,(v,1,1+.05*sin(f*.23+2*ph)))
        o.hide_render=f<OPEN; o.keyframe_insert('hide_render',frame=f)
    glow.energy=0 if f<OPEN-3 else 70*smooth((f-OPEN+3)/3)*(1+.5*exp(-(f-OPEN)/4) if f>=OPEN else 1); glow.keyframe_insert('energy',frame=f)
    # -- the word jumps out on its spring
    w=(f-WHIP-1)/30; h=(1.34*(1-exp(-7.5*w)*cos(2*pi*2.5*w)) if w>0 else 0); lean=.30*wob(w,1.9,2.6)-.05
    bx=(-.50,-.10,.30); hh=max(.02,.95*h)
    key(spring,'location',f,bx); key(spring,'scale',f,(1,1,hh)); key(spring,'rotation_euler',f,(0,lean*.8,0))
    tip=Vector(bx)+Euler((0,lean*.8,0)).to_matrix()@Vector((0,0,hh)); key(top,'location',f,tip); key(top,'rotation_euler',f,(.10*wob(w,2.3,2.2),lean*1.25,-.22+.45*wob(w,1.3,1.9)))
    for o in(spring,word): o.hide_render=w<=0; o.keyframe_insert('hide_render',frame=f)
for o in list(C.objects)+[]: linear(o)
linear(glow)

def shot(f):
    """Where it is, what it looks at, its roll (degrees), its lens (mm), where it is sharp."""
    hit=exp(-(f-HIT)/3.2) if f>=HIT else 0; sh=.07*hit
    if f<LOW:
        p=smooth((f-HIT)/(OPEN-HIT)); y=-3.95+.5*p; at=Vector((.12-.12*p,y+.72,1.60-.12*p)); to=Vector((0,0,.70+.02*p)); lens=28; roll=0
        if f>=OPEN: k=out3((f-OPEN)/5); at.y-=.45*k; to.z+=.62*k; at.z-=.30*k; sh=.06*exp(-(f-OPEN)/3)
        focus=(at-Vector((0,-.6,.6))).length
    elif f<WHIP-3:
        p=(f-LOW)/(WHIP-3-LOW); k=out3((f-LOW)/9)
        at=Vector((-.50+.10*p,-2.30+.35*(1-k)-.12*p,1.16)); to=Vector((.03,.05,1.46)); roll=-5.5+1.2*p; lens=34+7*p; focus=(at-Vector((0,.05,1.5))).length; sh=.02*exp(-(f-LOW)/3)
    else:
        p=(f-WHIP+3)/(END-WHIP+3); k=smooth((f-WHIP+3)/7)
        A1=(Vector((-.40,-2.42,1.16)),Vector((.03,.05,1.46)),-4.3,41); B1=(Vector((-.72+.12*p,-3.02+.12*p,1.62)),Vector((-.02,.0,1.37)),5-1.2*p,33)
        at=A1[0].lerp(B1[0],k); to=A1[1].lerp(B1[1],k); roll=A1[2]+(B1[2]-A1[2])*k; lens=A1[3]+(B1[3]-A1[3])*k
        # the swing of the head between the two
        to.x+=1.1*sin(pi*k)*(1-k)
        z=cl((f-END+4)/6); lens*=1+2.6*z*z; focus=(at-Vector((0,0,1.2))).length
    at+=Vector((sh*sin(f*2.7),0,sh*cos(f*3.1))); to+=Vector((sh*.6*sin(f*3.3),0,sh*.8*cos(f*2.2)))
    return at,to,roll,lens,focus

def hides(path):
    """Whether a piece of paper goes before the face once it can be read."""
    for f,p in path:
        if f<LOW or p[1]>0: continue
        at=shot(f)[0]; d=.05-at.y; near=p[1]-at.y
        if near<=.05: continue
        k=d/near; side=smooth((f-WHIP+3)/6); x=at.x+(p[0]-at.x)*k-.43*side; z=at.z+(p[2]-at.z)*k-(BZ-.37*PH+.62*PH)
        wide=.05*k+.10*max(0,k-1.6)
        if (x/(.20+wide))**2+(z/(.30+wide))**2<1: return True
        if f>WHIP+4 and p[1]<-.05:
            k=(-.15-at.y)/near; x=at.x+(p[0]-at.x)*k+.50; z=at.z+(p[2]-at.z)*k-1.68
            if abs(x)<1.0 and abs(z)<.28: return True
    return False
# ---------------------------------------------------------------- paper in the air
cols=['#F23B3B','#FFC928','#2F7BFF','#FFFFFF','#FFC928','#F23B3B']; cm=[mat('c%d'%i,plain(c,.45,0,.3)) for i,c in enumerate(cols)]
shapes=[]
def sheet(pts,m):
    me=bpy.data.meshes.new('p'); me.from_pydata(pts,[],[tuple(range(len(pts)))]); me.materials.append(m); return me
for m in cm:
    shapes.append(sheet([(-.022,-.03,0),(.022,-.03,0),(.022,.03,0),(-.022,.03,0)],m)); shapes.append(sheet([(.024*cos(a),.024*sin(a),0) for a in np.linspace(0,2*pi,18,endpoint=False)],m)); shapes.append(sheet([(-.009,-.045,0),(.009,-.045,0),(.009,.045,.006),(-.009,.045,0)],m))
for i in range(int(A.get('confetti',430))):
    o=link(bpy.data.objects.new('c',shapes[i%len(shapes)])); 
    th=rnd.uniform(0,2*pi); sp_=rnd.uniform(.3,3.6); v=np.array([cos(th)*sp_,sin(th)*sp_*.95-(1.5 if i%4==0 else 0),rnd.uniform(3.4,8.6)]); p=np.array([rnd.uniform(-.5,.5),rnd.uniform(-.3,.3),.8])
    if i%9==0: v=np.array([rnd.uniform(-2.4,1.6),rnd.uniform(-8.5,-5),rnd.uniform(2.5,5)])
    spin=rnd.uniform(-14,14,3); rot=rnd.uniform(0,6,3); born=OPEN+(0 if i%5 else rnd.integers(0,8)); drag=rnd.uniform(1.9,3.1); k=rnd.uniform(1.25,2.1); o.scale=(k,k,k)
    dt=1/30; path=[]
    for f in range(int(born),S.frame_end+1):
        path.append((f,p.copy(),rot.copy()))
        air=np.array([.35*sin(f*.11+i),.2*cos(f*.13+i*2),-.95]); v=v+((air-v)*drag*(.5+.12*np.linalg.norm(v)))*dt; p=p+v*dt; rot=rot+spin*dt
        if p[2]<.01: p[2]=.01; v[:]=0; spin[:]=0; rot[:2]=0
    if hides([(f,p) for f,p,_ in path]): bpy.data.objects.remove(o); continue
    o.hide_render=True; o.keyframe_insert('hide_render',frame=1); o.hide_render=False; o.keyframe_insert('hide_render',frame=int(born))
    for f,p,rot in path: o.location=p; o.keyframe_insert('location',frame=f); o.rotation_euler=rot; o.keyframe_insert('rotation_euler',frame=f)
    linear(o)

# ---------------------------------------------------------------- dust of the fall
def puff(nt,out):
    tc=N(nt,'ShaderNodeTexCoord'); oi=N(nt,'ShaderNodeObjectInfo'); ln=N(nt,'ShaderNodeVectorMath',operation='LENGTH'); L(nt,tc.outputs['Object'],ln.inputs[0])
    n=N(nt,'ShaderNodeTexNoise',noise_dimensions='4D'); n.inputs['Scale'].default_value=1.15; n.inputs['Detail'].default_value=6; n.inputs['Roughness'].default_value=.62; L(nt,tc.outputs['Object'],n.inputs['Vector']); mw=N(nt,'ShaderNodeMath',operation='MULTIPLY'); mw.inputs[1].default_value=50; L(nt,oi.outputs['Random'],mw.inputs[0]); L(nt,mw.outputs[0],n.inputs['W'])
    a=N(nt,'ShaderNodeMath',operation='MULTIPLY_ADD'); a.inputs[1].default_value=1.25; a.inputs[2].default_value=.22; L(nt,n.outputs[0],a.inputs[0])
    b=N(nt,'ShaderNodeMath',operation='SUBTRACT'); L(nt,a.outputs[0],b.inputs[0]); L(nt,ln.outputs['Value'],b.inputs[1])
    mr=N(nt,'ShaderNodeMapRange',interpolation_type='SMOOTHSTEP'); mr.inputs['From Max'].default_value=.6; L(nt,b.outputs[0],mr.inputs[0])
    f=N(nt,'ShaderNodeMath',operation='MULTIPLY'); L(nt,mr.outputs[0],f.inputs[0]); L(nt,oi.outputs['Alpha'],f.inputs[1])
    d=N(nt,'ShaderNodeBsdfDiffuse'); d.inputs[0].default_value=(.78,.70,.60,1); e=N(nt,'ShaderNodeEmission'); e.inputs[0].default_value=(.75,.62,.48,1); e.inputs[1].default_value=.28; ad=N(nt,'ShaderNodeAddShader'); L(nt,d.outputs[0],ad.inputs[0]); L(nt,e.outputs[0],ad.inputs[1])
    tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,f.outputs[0],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,ad.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
PUFF=mat('puff',puff); pm=bpy.data.meshes.new('puff'); pm.from_pydata([(-1,0,-1),(1,0,-1),(1,0,1),(-1,0,1)],[],[(0,1,2,3)]); pm.materials.append(PUFF)
for i in range(170):
    if -.95<sin(2*pi*i/170)*1 and sin(2*pi*i/170)<-.35 and abs(cos(2*pi*i/170))<.80: continue
    if sin(2*pi*i/170)<=-.95: continue
    o=link(bpy.data.objects.new('puff',pm)); a=2*pi*i/170+rnd.uniform(-.05,.05); ex,ey=BX/2*np.sign(cos(a))*min(1,abs(cos(a))*1.5),BY/2*np.sign(sin(a))*min(1,abs(sin(a))*1.5); far=rnd.uniform(.25,1.9)*(.5+.5*abs(cos(a))); big=rnd.uniform(.20,.42); o.visible_shadow=False
    for f in range(HIT-1,OPEN+12):
        t=max(0,(f-HIT)/30); g=1-exp(-4.2*t); key(o,'location',f,(ex+cos(a)*far*g,ey+sin(a)*far*g*.8,.05+big*.55+.30*t*far+.10*abs(sin(i))*g)); k=big*(.6+1.0*g); key(o,'scale',f,(k,k,k*.8)); key(o,'rotation_euler',f,(0,i+.5*t,0))
        o.color=(1,1,1,.34*(1-cl(t/1.25))**1.2*(f>=HIT)); o.keyframe_insert('color',frame=f)
        o.hide_render=f<HIT or t>1.25; o.keyframe_insert('hide_render',frame=f)
    linear(o)

# ---------------------------------------------------------------- the camera
cam=bpy.data.cameras.new('cam'); co=link(bpy.data.objects.new('cam',cam)); S.camera=co; cam.dof.use_dof=True; cam.sensor_width=36
for f in range(1,S.frame_end+1):
    at,to,roll,lens,focus=shot(f); q=(to-at).to_track_quat('-Z','Y'); q=q@Euler((0,0,math.radians(roll))).to_quaternion()
    co.rotation_mode='QUATERNION'; key(co,'location',f,at); key(co,'rotation_quaternion',f,q); key(cam,'lens',f,lens); cam.dof.focus_distance=focus; cam.dof.keyframe_insert('focus_distance',frame=f); cam.dof.aperture_fstop=1.5 if f<LOW else .62; cam.dof.keyframe_insert('aperture_fstop',frame=f)
linear(co); linear(cam)
# A cut, not a move: nothing in between.
for o in(co,cam):
    act=o.animation_data.action
    for c in [c for l in act.layers for st in l.strips for b in st.channelbags for c in b.fcurves]:
        for k in c.keyframe_points:
            if int(k.co.x)==LOW-1: k.interpolation='CONSTANT'

# ---------------------------------------------------------------- rendering
R=S.render; R.engine='CYCLES'; cy=S.cycles; cy.device='CPU'; cy.samples=int(A.get('spp',16)); cy.use_adaptive_sampling=True; cy.adaptive_threshold=.04; cy.use_denoising=True; cy.denoiser='OPENIMAGEDENOISE'
cy.max_bounces=5; cy.diffuse_bounces=2; cy.glossy_bounces=2; cy.transparent_max_bounces=96; cy.caustics_reflective=False; cy.caustics_refractive=False; cy.sample_clamp_indirect=4
R.resolution_x=int(A.get('w',640)); R.resolution_y=R.resolution_x*9//16; R.use_motion_blur=True; R.motion_blur_shutter=.55; R.motion_blur_position='START'; R.use_persistent_data=True
S.view_settings.view_transform='Khronos PBR Neutral'; S.view_settings.exposure=float(A.get('exp',0)); R.image_settings.file_format='PNG'
o=A.get('out','t'); os.makedirs(o,exist_ok=True)
import time
fr=[int(x) for x in A['f'].split(',')] if 'f' in A else range(int(A.get('from',1)),END+1,int(A.get('step',1)))
for f in fr:
    p=f'{os.path.abspath(o)}/{f:04d}.png'
    if os.path.exists(p) and 'again' not in A: continue
    t=time.time(); im=bpy.data.images['PERSON']; im.filepath=IN+'/person/%04d.png'%max(1,min(90,f-OPEN+4)); im.reload(); S.frame_set(f); R.filepath=p; bpy.ops.render.render(write_still=True); print('frame',f,round(time.time()-t,1),flush=True)
