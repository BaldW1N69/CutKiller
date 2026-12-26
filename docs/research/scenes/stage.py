"""What the scenes share: the place and its light, the person set in it, the camera, the rendering.

Blender is an outside tool: `uv venv -p 3.13 v && uv pip install -p v bpy numpy`, then
`v/bin/python <scene>.py in=inputs out=frames w=1280 [h=720] spp=7 [f=30,60] [from=1 step=2] [again=1]`.
A graphics card is used when there is one (NVIDIA, AMD, Intel, Apple). `pc.py` packs a scene to run on another computer.
In `in=`: `place.hdr` (a panorama of the place, for instance small_hangar_01 of Poly Haven, CC0) and
`person/0001.png`... (the person cut out, straight alpha, 30 pictures a second); `tall=2.05`: height
of that picture in the scene, in metres. `person.py` makes them.
Then, in FFmpeg: `eq=contrast=1.13:saturation=1.16:gamma=.97,vignette=a=PI/7`.
"""
# ruff: noqa
import bpy, math, random, sys, os, json, time
from math import sin, cos, pi, exp
from mathutils import Vector, Euler, Matrix
import numpy as np
H=os.path.dirname(os.path.abspath(__file__))
A=dict(a.split('=',1) for a in sys.argv[1:] if '=' in a)
IN=os.path.abspath(A.get('in','.'))
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene; S.render.fps=30; S.frame_start=1
C=S.collection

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

def plain(color,rough,metal=0,coat=0,emit=0):
    def f(nt,out):
        p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value=rgb(color); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal; p.inputs['Coat Weight'].default_value=coat
        if emit: p.inputs['Emission Color'].default_value=rgb(color); p.inputs['Emission Strength'].default_value=emit
        L(nt,p.outputs[0],out.inputs[0])
    return f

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

# ---------------------------------------------------------------- the person
_p=bpy.data.images.load(IN+'/person/0001.png'); _p.name='PERSON'
PH=float(A.get('tall',2.05)); PW=PH*_p.size[0]/_p.size[1]
me=bpy.data.meshes.new('person'); me.from_pydata([(-PW/2,0,0),(PW/2,0,0),(PW/2,0,PH),(-PW/2,0,PH)],[],[(0,1,2,3)]); uv=me.uv_layers.new(); 
for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=c
def skin(nt,out):
    t=N(nt,'ShaderNodeTexImage'); t.image=_p; t.extension='CLIP'
    em=N(nt,'ShaderNodeEmission'); g=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); g.inputs[0].default_value=1; g.inputs[7].default_value=(*[float(v) for v in A.get('tint','1.10,1,.90').split(',')],1); L(nt,t.outputs[0],g.inputs[6]); face=g.outputs[2]
    if 'shade' in A:
        # one side of them toward the light, the other in the shade: `shade=.4,35`: how much, where the light comes from (degrees)
        k,side=(A['shade']+',90').split(',')[:2]; k=float(k); side=math.radians(float(side)); tc=N(nt,'ShaderNodeTexCoord'); dt=N(nt,'ShaderNodeVectorMath',operation='DOT_PRODUCT'); dt.inputs[1].default_value=(cos(side)*_p.size[0]/_p.size[1],sin(side),0); L(nt,tc.outputs['UV'],dt.inputs[0])
        mid=.5*cos(side)*_p.size[0]/_p.size[1]+.55*sin(side); mr=N(nt,'ShaderNodeMapRange',interpolation_type='SMOOTHSTEP'); mr.inputs['From Min'].default_value=mid-.42; mr.inputs['From Max'].default_value=mid+.42; L(nt,dt.outputs['Value'],mr.inputs[0])
        lm=N(nt,'ShaderNodeMix',data_type='RGBA'); lm.inputs[6].default_value=(1-k,1-.92*k,1-.78*k,1); lm.inputs[7].default_value=(1+.22*k,1+.16*k,1+.05*k,1); L(nt,mr.outputs[0],lm.inputs[0]); g2=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); g2.inputs[0].default_value=1; L(nt,face,g2.inputs[6]); L(nt,lm.outputs[2],g2.inputs[7]); face=g2.outputs[2]
    L(nt,face,em.inputs[0]); em.inputs[1].default_value=float(A.get('skin',1.25))
    d=N(nt,'ShaderNodeBsdfDiffuse'); L(nt,face,d.inputs[0]); ad=N(nt,'ShaderNodeMixShader'); ad.inputs[0].default_value=.22; L(nt,em.outputs[0],ad.inputs[1]); L(nt,d.outputs[0],ad.inputs[2])
    lit=ad.outputs[0]
    if 'edge' in A:
        # the light of the place on the outline: where the picture, moved a little, is no longer the person. `edge=#FFB060,1,.04,60`: colour, strength, how deep, where it comes from (degrees, 90 is above)
        c,k,w,side=(A['edge'].split(',')+['1','.04','90'][len(A['edge'].split(','))-1:])[:4]; side=math.radians(float(side)); tc=N(nt,'ShaderNodeTexCoord'); tot=None; w=float(w)
        for i in range(12):
            r=w*(.25,.5,.75,1)[i%4]; an=side+math.radians((-42,0,42)[i//4]); mp=N(nt,'ShaderNodeVectorMath',operation='ADD'); mp.inputs[1].default_value=(r*cos(an)*_p.size[1]/_p.size[0],r*sin(an),0); L(nt,tc.outputs['UV'],mp.inputs[0]); q=N(nt,'ShaderNodeTexImage'); q.image=_p; q.extension='EXTEND'; L(nt,mp.outputs[0],q.inputs[0])
            if tot is None: tot=q.outputs[1]
            else: ma=N(nt,'ShaderNodeMath',operation='ADD'); L(nt,tot,ma.inputs[0]); L(nt,q.outputs[1],ma.inputs[1]); tot=ma.outputs[0]
        mr=N(nt,'ShaderNodeMapRange',interpolation_type='SMOOTHSTEP'); mr.inputs['From Min'].default_value=12; mr.inputs['From Max'].default_value=1; L(nt,tot,mr.inputs[0])
        # hair and cloth take it by their own colour, a little of it stays its own
        mc=N(nt,'ShaderNodeMix',data_type='RGBA'); mc.inputs[0].default_value=.12; L(nt,t.outputs[0],mc.inputs[6]); mc.inputs[7].default_value=(.5,.5,.5,1); mu=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); mu.inputs[0].default_value=1; L(nt,mc.outputs[2],mu.inputs[6]); mu.inputs[7].default_value=rgb(c)
        oi=N(nt,'ShaderNodeObjectInfo'); st=N(nt,'ShaderNodeMath',operation='MULTIPLY'); st.inputs[1].default_value=6*float(k); L(nt,mr.outputs[0],st.inputs[0]); s2=N(nt,'ShaderNodeMath',operation='MULTIPLY'); L(nt,st.outputs[0],s2.inputs[0]); L(nt,oi.outputs['Alpha'],s2.inputs[1])
        ge=N(nt,'ShaderNodeEmission'); L(nt,mu.outputs[2],ge.inputs[0]); L(nt,s2.outputs[0],ge.inputs[1]); ag=N(nt,'ShaderNodeAddShader'); L(nt,lit,ag.inputs[0]); L(nt,ge.outputs[0],ag.inputs[1]); lit=ag.outputs[0]
    tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,lit,mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
me.materials.append(mat('person',skin)); person=link(bpy.data.objects.new('person',me)); 

# ---------------------------------------------------------------- dust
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

# ---------------------------------------------------------------- sparks
SPARK=mat('spark',plain('#FFD35A',.5,emit=14)); sm=bpy.data.meshes.new('spark')
sm.from_pydata([(1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)],[],[(0,2,4),(2,1,4),(1,3,4),(3,0,4),(2,0,5),(1,2,5),(3,1,5),(0,3,5)]); sm.materials.append(SPARK)
def sparks(at,f0,rnd,away=(0,0,0),n=120,life=.75,size=.0062):
    """A shower where something hits, and its flash."""
    for i in range(n):
        o=link(bpy.data.objects.new('spark',sm)); o.visible_shadow=False
        d=rnd.normal(size=3); d/=np.linalg.norm(d); v=d*rnd.uniform(.6,4.2)+np.array(away)*rnd.uniform(.4,1.6); p=np.array(at,float); k=size*rnd.uniform(.6,1.7); end=life*rnd.uniform(.45,1)
        for f in range(f0-1,f0+int(30*end)+2):
            t=(f-f0)/30; o.hide_render=t<0 or t>=end; o.keyframe_insert('hide_render',frame=f)
            key(o,'location',f,p); s=k*max(.02,1-t/end)**.6 if t>=0 else k; key(o,'scale',f,(s,s,s))
            if t>=0: v=v+(np.array([0,0,-6.5])-1.6*v)/30; p=p+v/30
        linear(o)
    l=bpy.data.lights.new('flash','POINT'); l.color=(1,.75,.35); l.shadow_soft_size=.1; o=link(bpy.data.objects.new('flash',l)); o.location=at
    for f in range(f0-1,f0+8): l.energy=0 if f<f0 else 90*exp(-(f-f0)/1.8); l.keyframe_insert('energy',frame=f)
    linear(l)

# ---------------------------------------------------------------- the camera
def film(shot,last,cuts=(),fstop=lambda f:.62):
    """The camera along `shot(f)` -> where it is, what it looks at, roll (degrees), lens (mm), where it is sharp.
    `cuts`: first frame of each new shot, nothing drawn in between."""
    S.frame_end=last
    cam=bpy.data.cameras.new('cam'); co=link(bpy.data.objects.new('cam',cam)); S.camera=co; cam.dof.use_dof=True; cam.sensor_width=36
    for f in range(1,last+1):
        at,to,roll,lens,focus=shot(f); q=(to-at).to_track_quat('-Z','Y'); q=q@Euler((0,0,math.radians(roll))).to_quaternion()
        co.rotation_mode='QUATERNION'; key(co,'location',f,at); key(co,'rotation_quaternion',f,q); key(cam,'lens',f,lens); cam.dof.focus_distance=focus; cam.dof.keyframe_insert('focus_distance',frame=f); cam.dof.aperture_fstop=fstop(f); cam.dof.keyframe_insert('aperture_fstop',frame=f)
    linear(co); linear(cam)
    for o in(co,cam):
        act=o.animation_data.action
        for c in [c for l in act.layers for st in l.strips for b in st.channelbags for c in b.fcurves]:
            for k in c.keyframe_points:
                if int(k.co.x)+1 in cuts: k.interpolation='CONSTANT'

# ---------------------------------------------------------------- rendering
def fastest(cy):
    """The graphics card when there is one ; `device=cpu` does without, `device=gpu` stops if there is none."""
    if A.get('device')=='cpu': cy.device='CPU'; return 'cpu'
    p=bpy.context.preferences.addons['cycles'].preferences
    for kind in('OPTIX','CUDA','HIP','ONEAPI','METAL'):
        try: p.compute_device_type=kind
        except TypeError: continue
        p.refresh_devices(); cards=[d for d in p.devices if d.type==kind]
        if cards:
            for d in p.devices: d.use=d in cards
            cy.device='GPU'; cy.denoising_use_gpu=True; return f'{kind}: '+', '.join(d.name for d in cards)
    if A.get('device')=='gpu': sys.exit('no graphics card that Cycles can use')
    cy.device='CPU'; return 'cpu'
def draw(end,picture):
    """Every frame up to `end`; `picture(f)`: number of the picture of the person there."""
    R=S.render; R.engine='CYCLES'; cy=S.cycles; print('drawn by',fastest(cy),flush=True); cy.samples=int(A.get('spp',16)); cy.use_adaptive_sampling=True; cy.adaptive_threshold=.04; cy.use_denoising=True; cy.denoiser='OPENIMAGEDENOISE'
    cy.denoising_input_passes='RGB_ALBEDO_NORMAL'; cy.denoising_prefilter=A.get('prefilter','FAST')   # ACCURATE keeps the drawing of the textures: for the final
    cy.max_bounces=5; cy.diffuse_bounces=2; cy.glossy_bounces=2; cy.transparent_max_bounces=96; cy.caustics_reflective=False; cy.caustics_refractive=False; cy.sample_clamp_indirect=4
    R.resolution_x=int(A.get('w',640)); R.resolution_y=int(A.get('h',R.resolution_x*9//16)); R.use_motion_blur=True; R.motion_blur_shutter=.55; R.motion_blur_position='START'; R.use_persistent_data=True
    S.view_settings.view_transform='Khronos PBR Neutral'; S.view_settings.exposure=float(A.get('exp',0)); R.image_settings.file_format='PNG'
    o=A.get('out','t'); os.makedirs(o,exist_ok=True)
    fr=[int(x) for x in A['f'].split(',')] if 'f' in A else range(int(A.get('from',1)),end+1,int(A.get('step',1)))
    for f in fr:
        p=f'{os.path.abspath(o)}/{f:04d}.png'
        if os.path.exists(p) and 'again' not in A: continue
        t=time.time(); im=bpy.data.images['PERSON']; im.filepath=IN+'/person/%04d.png'%picture(f); im.reload(); S.frame_set(f); R.filepath=p; bpy.ops.render.render(write_still=True); print('frame',f,round(time.time()-t,1),flush=True)
