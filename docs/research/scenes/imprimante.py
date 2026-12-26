"""A ticket printer drops in beside the person, spits out its slips, prints the long one up to the total, then jams and buries the place in paper.

How to run it: see `stage.py`. Here also: `ticket=long.png` (the long slip, its last lines at the top: it comes out from its foot),
`slips=folder` (small slips that fly), `stop=.30,.62` (how much of the long slip is out at each halt).
195 frames, as many pictures of the person, three takes end to end: 60 where they see it, 85 facing us, 50 where it goes wrong.
`beats=beats.json` (made by `beats.py`): it lands, spits, starts the long slip, reaches its total, jams on the words spoken; the person in one take.
"""
# ruff: noqa
from stage import *
import glob
rnd=np.random.default_rng(5); END=195; NEAR,JAM=61,146
LAND=12; PX=.80; FIRE=[30,34,37,41,44,48,51]                      # the slips it spits out
HALT=[float(v) for v in A.get('stop','.30,.62').split(',')]+[.975]
GO=[(NEAR-6,NEAR+4),(NEAR+34,NEAR+44),(NEAR+58,NEAR+70)]          # when the long slip moves
if 'beats' in A:
    B=json.load(open(A['beats'],encoding='utf-8')); LAND,shot_,roll,total,JAM=(B['beats'][k] for k in('land','fire','roll','total','jam')); END=B['end']
    FIRE=[shot_+int(i*min(3.5,(roll-shot_-1)/6)) for i in range(7)]; NEAR=roll+6; half=(NEAR+total-6)//2; GO=[(roll,roll+10),(half-5,half+5),(total-10,total)]
PW_,PD,PH_=.98,.46,.44                                            # the printer: across, deep, high
AT=Vector((-.60,.10,1.54))

def sheet(path,glow=.35):
    im=bpy.data.images.load(os.path.abspath(path),check_existing=True)
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=im; t.extension='CLIP'; t.interpolation='Cubic'; g=N(nt,'ShaderNodeNewGeometry'); b=N(nt,'ShaderNodeMix',data_type='RGBA'); b.inputs[7].default_value=(.80,.79,.76,1); L(nt,g.outputs['Backfacing'],b.inputs[0]); L(nt,t.outputs[0],b.inputs[6])
        d=N(nt,'ShaderNodeBsdfDiffuse'); tl=N(nt,'ShaderNodeBsdfTranslucent'); e=N(nt,'ShaderNodeEmission'); e.inputs[1].default_value=glow
        for s in(d,tl,e): L(nt,b.outputs[2],s.inputs[0])
        m=N(nt,'ShaderNodeMixShader'); m.inputs[0].default_value=.18; L(nt,d.outputs[0],m.inputs[1]); L(nt,tl.outputs[0],m.inputs[2]); a=N(nt,'ShaderNodeAddShader'); L(nt,m.outputs[0],a.inputs[0]); L(nt,e.outputs[0],a.inputs[1])
        tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,a.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
    return mat('sheet',f),im.size[1]/im.size[0]
def strip(name,w,h,n,m,parent=None,curl=0.):
    """Paper hanging from its middle top, cut in `n` so that it can bend."""
    me=bpy.data.meshes.new(name); v=[]; q=[]
    for i in range(n+1):
        a=curl*(i/n)**2; z=-h*i/n; y=-.5*h*a*(i/n)
        v+=[(-w/2,y,z),(w/2,y,z)]
    q=[(2*i+2,2*i+3,2*i+1,2*i) for i in range(n)]; me.from_pydata(v,[],q); uv=me.uv_layers.new()
    for i in range(n):
        for j,(a,b) in enumerate([(0,1-(i+1)/n),(1,1-(i+1)/n),(1,1-i/n),(0,1-i/n)]): uv.data[4*i+j].uv=(a,b)
    for p in me.polygons: p.use_smooth=True
    me.materials.append(m); return link(bpy.data.objects.new(name,me),parent)

# ---------------------------------------------------------------- the printer
DARK=mat('dark',plain('#1C2226',.34,coat=.5)); DEEP=mat('deep',plain('#0A0D0F',.5)); LAMP=mat('lamp',plain('#38FF6E',.3,emit=16)); BUSY=mat('busy',plain('#FFA42B',.3,emit=16))
prn=empty('printer')
def round_box(name,w,d,h,r,m,parent,at=(0,0,0)):
    """A box with round edges along its length, as moulded plastic."""
    import bmesh
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(w,d,h),verts=bm.verts); me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m); o=link(bpy.data.objects.new(name,me),parent); o.location=at
    b=o.modifiers.new('b','BEVEL'); b.width=r; b.segments=8; b.limit_method='NONE'
    for p in me.polygons: p.use_smooth=True
    return o
round_box('shell',PW_,PD,PH_,.105,DARK,prn,(0,0,PH_/2)); round_box('lid',PW_-.05,PD*.72,.05,.02,DARK,prn,(0,-.05,PH_+.005)); round_box('mouth',PW_-.14,.05,.055,.018,DEEP,prn,(0,-PD/2-.004,.075)); round_box('lip',PW_-.10,.07,.03,.012,DARK,prn,(0,-PD/2-.02,.028)); round_box('side',.012,PD-.1,PH_-.12,.005,DEEP,prn,(PW_/2-.11,-.02,PH_/2))
green=round_box('green',.085,.02,.028,.009,LAMP,prn,(PW_/2-.19,-PD/2-.004,.155)); busy=round_box('busy',.085,.02,.028,.009,BUSY,prn,(PW_/2-.19,-PD/2-.004,.155))
MOUTH=Vector((0,-PD/2-.035,.062))

# ---------------------------------------------------------------- the long slip: it comes out of the mouth, what is still inside is cut away
TM,ratio=sheet(A['ticket']); TW=.74; TH=TW*ratio; hang=empty('hang',prn); hang.location=MOUTH
long_=strip('long',TW,TH,90,TM,hang); long_.modifiers.new('w','WAVE'); W_=long_.modifiers['w']; W_.use_x=False; W_.use_y=True; W_.height=.012; W_.width=.35; W_.narrowness=3; W_.speed=.02
hole=TM.node_tree; g=N(hole,'ShaderNodeTexCoord'); g.object=hang; sp=N(hole,'ShaderNodeSeparateXYZ'); L(hole,g.outputs['Object'],sp.inputs[0]); lt=N(hole,'ShaderNodeMath',operation='LESS_THAN'); lt.inputs[1].default_value=.004; L(hole,sp.outputs['Z'],lt.inputs[0])
last=[n for n in hole.nodes if n.type=='OUTPUT_MATERIAL'][0]; mx=last.inputs[0].links[0].from_node; al=mx.inputs[0].links[0].from_socket; mu=N(hole,'ShaderNodeMath',operation='MULTIPLY'); L(hole,al,mu.inputs[0]); L(hole,lt.outputs[0],mu.inputs[1]); L(hole,mu.outputs[0],mx.inputs[0])
def out_(f):
    """How much of it is out."""
    v=0
    if f<NEAR-6: return .13*smooth((f-LAND-6)/10)*(1 if f<FIRE[0] else 0)
    for (a,b),h in zip(GO,HALT): v=v+(h-v)*smooth((f-a)/(b-a)) if f>=a else v
    return v

# ---------------------------------------------------------------- the slips that fly
SL=[sheet(p) for p in sorted(glob.glob(os.path.abspath(A['slips'])+'/*'))]
def slip(i,f0,end,frm,vel,size,spin):
    m,ra=SL[i%len(SL)]; o=strip('slip',size,size*ra,10,m,None,rnd.uniform(-.35,.35)); p=np.array(frm,float); v=np.array(vel,float); a=np.array([.2,0.,0.])
    for f in range(f0-1,end+1):
        t=(f-f0)/30; on=f0<=f<end or f==end==END; o.hide_render=not on; o.keyframe_insert('hide_render',frame=f)
        if on: v=v+(np.array([.25*sin(3*t+i),0,-3.4])-1.5*v)/30; p=p+v/30; a=a+np.array(spin)*exp(-.9*t)/30
        k=cl(.35+t*6); key(o,'location',f,p); key(o,'rotation_euler',f,tuple(a)); key(o,'scale',f,(k,k,k))
    linear(o); return o

def close(f): return (smooth((f-LAND-10)/10)*.35+smooth((f-NEAR+7)/7)*.65)*(1-smooth((f-JAM)/7))   # wide, in to the slip, out when it goes wrong
for f in range(1,END+1):
    t=(f-LAND)/30; j=(f-JAM)/30
    drop=Vector((-.10*(1-cl((f-3)/(LAND-3))),0,1.7*(1-cl((f-3)/(LAND-3))**1.8))) if t<0 else Vector((0,0,-.16*exp(-6*t)*sin(2*pi*2.2*t)))
    shake=.012*sum(exp(-(f-b)/2.5) for b in FIRE if f>=b)+(.006 if any(a<=f<=b for a,b in GO) else 0)+(.035*cl(j*6) if 0<=j<.75 else 0)
    at=AT+drop+Vector((shake*sin(f*2.9),0,shake*cos(f*3.7))); tilt=.24*(1-cl((f-3)/(LAND-3))) if t<0 else .16*exp(-5*t)*cos(2*pi*2.2*t)
    if j>=0: at+=Vector((-.10*smooth(j*1.4),0,-.12*smooth(j*1.2))); tilt+=.36*back(j*1.6,2.4)+.05*sin(f*1.9)*exp(-j)
    key(prn,'location',f,at); key(prn,'rotation_euler',f,(.0,tilt,.16))
    v=out_(f); key(long_,'location',f,(0,0,TH*(1-v)))
    run=any(a<=f<=b for a,b in GO) or f in range(FIRE[0],FIRE[-1]+4) or j>=0; o=(run and f%4<2)
    green.hide_render=o; busy.hide_render=not o; green.keyframe_insert('hide_render',frame=f); busy.keyframe_insert('hide_render',frame=f)
    k=sum(exp(-6*(f-b)/30)*sin(2*pi*3*(f-b)/30)*w for b,w in[(LAND,.6),(JAM,1)] if f>=b)
    key(person,'location',f,(PX-.12*close(f)+.02*sin(f*.05)+.02*k,-.05,.13-.03*abs(k))); key(person,'rotation_euler',f,(0,.03*k,0)); key(person,'scale',f,(1+.02*k,1,1-.03*k))
for o in(prn,long_,person): linear(o)
M=AT+Vector((0,-PD/2-.04,.06))
def away(s):
    """To the left towards us; to the right behind the head: never before the face."""
    return (rnd.uniform(1.6,3.6),rnd.uniform(1.5,2.6),rnd.uniform(1.6,3.2)) if s>0 else (-rnd.uniform(.2,1.7),-rnd.uniform(1.4,2.9),rnd.uniform(1.2,3.0))
for i,f in enumerate(FIRE):
    s=(-1)**i; slip(i,f,min(f+48,JAM),M+Vector((rnd.uniform(-.2,.2),0,0)),away(s),rnd.uniform(.34,.46),(rnd.uniform(-3,3),rnd.uniform(-2,2),s*rnd.uniform(1,4)))
for i in range(13):
    f=JAM+2+int(i*1.7); s=(-1)**i; slip(i+3,f,END,M+Vector((rnd.uniform(-.3,.3),0,-.05)),away(s),rnd.uniform(.32,.5),(rnd.uniform(-4,4),rnd.uniform(-3,3),s*rnd.uniform(1,5)))

# ---------------------------------------------------------------- the shredded paper that rises: curls of a few shapes, many times
WHITE=mat('shred',plain('#ECEAE4',.6,emit=.12)); curls=[]
for k in range(7):
    n=26; turn=rnd.uniform(1.2,3.2)*pi; r=rnd.uniform(.035,.07); w=.022; me=bpy.data.meshes.new('curl'); v=[]; dx=rnd.uniform(.05,.12)
    for i in range(n+1): a=turn*i/n; q=r*(1-.35*i/n); c=(dx*i/n,q*cos(a),q*sin(a)); v+=[(c[0],c[1],c[2]),(c[0]+w,c[1],c[2])]
    me.from_pydata(v,[],[(2*i,2*i+1,2*i+3,2*i+2) for i in range(n)]); me.materials.append(WHITE)
    for p in me.polygons: p.use_smooth=True
    curls.append(me)
heap=empty('heap')
for i in range(1500):
    x=rnd.uniform(-1.75,1.6); y=rnd.uniform(-1.05,-.35); top=.55+.16*sin(3.1*x+1)+.10*sin(7.3*x); z=top*rnd.random()**.45-.05*(y+.7)
    o=link(bpy.data.objects.new('curl',curls[i%7]),heap); o.location=(x,y,z); o.rotation_euler=rnd.uniform(0,2*pi,3); s=rnd.uniform(.8,1.5); o.scale=(s,s,s)
for f in range(JAM-1,END+1):
    t=(f-JAM-5)/30; key(heap,'location',f,(0,0,-1.0+1.0*back(cl(t/.55),1.4)+.012*sin(f*.7)*exp(-2*max(t,0)))); 
linear(heap)
for o in heap.children:
    o.hide_render=True; o.keyframe_insert('hide_render',frame=JAM-1); o.hide_render=False; o.keyframe_insert('hide_render',frame=JAM)

def shot(f):
    sh=.03*exp(-(f-LAND)/3) if f>=LAND else 0; sh+=.045*exp(-(f-JAM)/9) if f>=JAM else 0
    b=smooth((f-JAM)/7); e=close(f)
    at=Vector((.10,-3.95,1.40)).lerp(Vector((.02,-2.55,1.44)),e); to=Vector((.05,0,1.28)).lerp(Vector((.05,0,1.40)),e); lens=35+4*e+.012*(f-NEAR)*(f>NEAR)*e; roll=1.3*sin(f*.05)-2.2*b*(1-b)*4
    # it ends on the face, fast
    z=cl((f-END+5)/6); lens*=1+2.4*z*z; to=to.lerp(Vector((PX,0,.13+.72*PH)),smooth(2*z))
    at+=Vector((sh*sin(f*2.7),0,sh*cos(f*3.1))); to+=Vector((sh*.7*sin(f*3.3),0,sh*.9*cos(f*2.2)))
    return at,to,roll,lens,(at-Vector((PX,-.05,1.3))).length
film(shot,END,fstop=lambda f:1.5)
draw(END,lambda f:f)
