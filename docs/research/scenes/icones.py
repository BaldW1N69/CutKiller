"""A small window asks, an arrow answers, then icons fly in on the words, gather on both sides of the person, and all go to their places in a lit cabinet.

How to run it: see `stage.py`. In `in=`: `window.png`, `window-on.png`, `arrow.png` (drawn by `ecrans.cjs`), and `icons.json`: a list, in the order they come, of
`{"picture": "wave.png", "colour": "#2A7BFF"}` (a picture on nothing, the colour of its tile). The first ones land one by one on `i1`, `i2`..., the others in a burst on `cloud`.
`beats=beats.json`: `window` (it is there), `click`, `out` (it leaves), `i1`..., `cloud`, `near` (the camera comes close), `go` (it swings to the cabinet; the person leaves the picture, the take may end there),
`home` (the last one is in its place), `light` (the cabinet lights up, and the tile number `hero=14` comes out of it). `low=.225`: what is under this height of the picture of the person is never shown.
It says before drawing if a tile goes through another or through the person.
"""
# ruff: noqa
from stage import *
B=json.load(open(A['beats'],encoding='utf-8')); T=B['beats']; END=B['end']; FIRST=int(A.get('first',1)); COUNT=len([p for p in os.listdir(IN+'/person') if p.endswith('.png')])
WIN,CLICK,OUT,CLOUD,NEAR,GO,HOME,LIGHT=(T[k] for k in('window','click','out','cloud','near','go','home','light')); ONES=[T[k] for k in sorted(k for k in T if k[0]=='i' and k[1:].isdigit())]
ICONS=json.load(open(IN+'/icons.json',encoding='utf-8')); K=len(ICONS); LOW=float(A.get('low',.225))*PH; rnd=np.random.default_rng(int(A.get('seed',4)))
PX,PZ=(float(v) for v in A.get('at','0,0').split(',')); person.location=(PX,0,PZ); HX=float(A.get('headx',.03))*PW; bpy.data.objects['floor'].hide_render='floor' not in A
FACE=Vector((PX+HX,0,PZ+float(A.get('head',.62))*PH)); HW,HH=float(A.get('headw',.20))*PW,float(A.get('headh',.40))*PH     # the head: half its width and height, with room around it

def tex(nt,name): t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(f'{IN}/{name}',check_existing=True); t.extension='CLIP'; return t
def drawn(name,k=.25,rough=.45,cut=True,on=None,deep=1):
    """A picture as a satin skin; `on`: another one shown when the alpha of the object is 1; `deep`: richer colours, for one in full light."""
    def f(nt,out):
        t=tex(nt,name); c=t.outputs[0]; p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=rough; p.inputs['Coat Weight'].default_value=.25
        if on: u=tex(nt,on); oi=N(nt,'ShaderNodeObjectInfo'); m=N(nt,'ShaderNodeMix',data_type='RGBA'); L(nt,oi.outputs['Alpha'],m.inputs[0]); L(nt,c,m.inputs[6]); L(nt,u.outputs[0],m.inputs[7]); c=m.outputs[2]
        if deep!=1: gm=N(nt,'ShaderNodeGamma'); gm.inputs[1].default_value=deep; L(nt,c,gm.inputs[0]); c=gm.outputs[0]
        L(nt,c,p.inputs['Base Color']); L(nt,c,p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=k
        if cut: tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,p.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
        else: L(nt,p.outputs[0],out.inputs[0])
    return f
def slab(name,w,h,d,r,front,side,parent=None,bev=.010):
    """A rounded tile, w by h by d, its front toward the camera with the picture on it."""
    n=10; pts=[]
    for cx,cz,a0 in((w/2-r,h/2-r,0),(-w/2+r,h/2-r,pi/2),(-w/2+r,-h/2+r,pi),(w/2-r,-h/2+r,1.5*pi)): pts+=[(cx+r*cos(a0+pi/2*i/n),cz+r*sin(a0+pi/2*i/n)) for i in range(n+1)]
    m=len(pts); vs=[(x,-d/2,z) for x,z in pts]+[(x,d/2,z) for x,z in pts]; fs=[tuple(range(m-1,-1,-1)),tuple(range(m,2*m))]+[(i,(i+1)%m,m+(i+1)%m,m+i) for i in range(m)]
    me=bpy.data.meshes.new(name); me.from_pydata(vs,[],fs); uv=me.uv_layers.new()
    for l in me.loops: v=me.vertices[l.vertex_index].co; uv.data[l.index].uv=(v.x/w+.5,v.z/h+.5)
    me.materials.append(side); me.materials.append(front or side); me.polygons[0].material_index=1 if front else 0
    for p in me.polygons: p.use_smooth=True
    me.update(); o=link(bpy.data.objects.new(name,me),parent); b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=3; b.limit_method='ANGLE'; b.angle_limit=.9; w_=o.modifiers.new('n','WEIGHTED_NORMAL'); w_.keep_sharp=True; return o
def flat(name,w,h,m,parent):
    me=bpy.data.meshes.new(name); me.from_pydata([(-w/2,0,-h/2),(w/2,0,-h/2),(w/2,0,h/2),(-w/2,0,h/2)],[],[(0,1,2,3)]); uv=me.uv_layers.new()
    for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=c
    me.materials.append(m); return link(bpy.data.objects.new(name,me),parent)
def seen(o,f0,f1=None):
    for f,h in((1,f0>1),(f0,False))+(((f1,True),) if f1 else ()): o.hide_render=h; o.keyframe_insert('hide_render',frame=f)

# ---------------------------------------------------------------- the window comes from far behind, on the free side; the arrow presses
WW=float(A.get('winw',.66)); WH=WW*.58; WAT=Vector([float(v) for v in A.get('winat','.78,-.12,.86').split(',')])*1.0; win=empty('window')
body=slab('body',WW,WH,.035,.045,mat('face',drawn('window.png',.05,.5,cut=False,deep=1.6,on='window-on.png')),mat('rim',plain('#CFC9EA',.35,coat=.5)),win,.006)
arrow=empty('arrow',win); a=flat('arrow',.115,.142,mat('arrow',drawn('arrow.png',.5)),arrow); a.location=(.045,0,-.055)
for f in range(1,END+1):
    c=cl((f-WIN+11)/11); o=cl((f-OUT)/7); z=(back(c,1.5) if c>0 else 0)*(1-o)**1.4; press=exp(-abs(f-CLICK)/1.6); far=(1-out3(c))
    key(win,'location',f,WAT+Vector((-.5*far,4.2*far-.5*o,.25*far+.012*sin(f*.11)+.35*o))); key(win,'scale',f,[max(1e-3,z*(1-.035*press))]*3); key(win,'rotation_euler',f,(.05*sin(f*.07)+.5*far,.9*far*.3-.35*o,-.16+.05*sin(f*.09)+1.1*far))
    d=1-smooth((f-CLICK+10)/8); g=smooth((f-CLICK-6)/8); key(arrow,'location',f,(-WW*.235+.34*d+.05*g,-.05-.10*d+.022*press,-WH*.25-.30*d-.05*g))
    body.color=(1,1,1,1 if f>=CLICK else 0); body.keyframe_insert('color',frame=f)
linear(win); linear(arrow); linear(body); [seen(o,max(1,WIN-10),OUT+8) for o in(body,a)]

# ---------------------------------------------------------------- the cabinet: walnut, a light in every box
SIDE=float(A.get('tile',.235)); CEL=SIDE*1.42; COLS=int(A.get('cols',6)); ROWS=(K+COLS-1)//COLS; SHELF=Vector([float(v) for v in A.get('shelf','4.6,1.1,1.05').split(',')]); TH=.026; DP=.24
WALNUT=mat('walnut',plain('#3A2114',.38,coat=.35)); BACKING=mat('back',plain('#241510',.6))
def bar(size,at,m):
    bpy.ops.mesh.primitive_cube_add(size=1); o=bpy.context.object; o.scale=size; o.location=SHELF+Vector(at); o.data.materials.append(m); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); b=o.modifiers.new('b','BEVEL'); b.width=.004; b.segments=2; return o
TW,THH=COLS*CEL,ROWS*CEL
for i in range(COLS+1): bar((TH,DP,THH+TH),(-TW/2+i*CEL,0,0),WALNUT)
for j in range(ROWS+1): bar((TW+TH,DP-.002,TH),(0,0,-THH/2+j*CEL),WALNUT)
bar((TW,.012,THH),(0,DP/2,0),BACKING)
def strip(nt,out): oi=N(nt,'ShaderNodeObjectInfo'); e=N(nt,'ShaderNodeEmission'); L(nt,oi.outputs['Color'],e.inputs[0]); L(nt,oi.outputs['Alpha'],e.inputs[1]); L(nt,e.outputs[0],out.inputs[0])
STRIP=mat('strip',strip); SLOT=[]
for j in range(ROWS):
    for i in range(COLS): SLOT.append(SHELF+Vector((-TW/2+(i+.5)*CEL,-.045,THH/2-(j+.5)*CEL)))
# ---------------------------------------------------------------- the tiles
spots=[]; first=[(-.80,.97,-.05),(.82,1.00,-.02),(-.84,.58,-.16),(.88,.58,-.14)][:len(ONES)]
def free(p): return all((Vector(p)-Vector(q)).length>SIDE*1.32 and (abs(p[0]-q[0])>SIDE*1.02 or abs(p[2]-q[2])>SIDE*1.02) for q in spots) and (abs(p[0]-FACE.x)>HW+SIDE*.62 or abs(p[2]-FACE.z)>HH+SIDE*.6)
for x,z,y in first: spots.append((PX+x,y,PZ+z*PH))
tries=0
while len(spots)<K:
    tries+=1; y=rnd.uniform(-.42,.10); p=(PX+rnd.uniform(-1.32,1.32),y,PZ+rnd.uniform(.36,1.26)*PH)
    if free(p): spots.append(p)
    if tries>60000: sys.exit('no room for so many tiles')
COME=[ONES[i] if i<len(ONES) else CLOUD+int(round((i-len(ONES))*(NEAR-CLOUD-4)/(K-len(ONES)))) for i in range(K)]; FLY=int(A.get('fly',19)); PHASE=rnd.uniform(0,6.28,K); HERO=int(A.get('hero',-1))
def plan(r):
    """Who goes where, when, and how high it passes: it stops before its box, then goes straight in."""
    order=list(r.permutation(K)); turn_=list(r.permutation(K)); return order,[int(round(GO+(HOME-GO)*(.42+.58*(t/(K-1))**.9))) for t in turn_],r.uniform(-.55,.55,K),r.uniform(.35,1.3,K)
def where(i,f,pl):
    """Where tile `i` is at picture `f`, how far it has flown home, how big it is."""
    order,land,up,front=pl; at=Vector(spots[i]); c=cl((f-COME[i]+10)/10); far=1-out3(c); q=smooth((f-land[i]+FLY)/(FLY-5)); push=smooth((f-land[i]+5)/5); t=(f-COME[i])/30; s=1 if at.x>PX else -1
    p=at+Vector((s*.9*far,4.6*far,.5*far*(1 if i%2 else -1)))+Vector((.014*sin(3.8*t+PHASE[i]),0,.022*sin(3*t+PHASE[i])))*(1-q)
    p=p.lerp(SLOT[order[i]]-Vector((0,.42*(1-push),0)),q)+Vector((0,-front[i]*sin(pi*q),up[i]*sin(pi*q))); hero=smooth((f-LIGHT+10)/11) if i==HERO else 0; p-=Vector((0,.03*wob((f-land[i])/30,4,9) if f>=land[i] else 0,0)); m=SHELF+Vector((-.03,-1.12,0)); return Vector((p.x+(m.x-p.x)*hero,p.y+(m.y-p.y)*out3(hero),p.z+(m.z-p.z)*hero)),q,max(1e-3,(back(c,2.2) if c>0 else 0)*(1+.12*wob((f-LIGHT)/30,2.5,5)*(i==HERO))),far,t,s
def clashes(pl):
    bad=[]
    for f in range(1,HOME+2,1):
        on=[(i,w[0]) for i in range(K) for w in [where(i,f,pl)] if w[2]>.5]
        for n,(i,p) in enumerate(on):
            if f<GO+4 and abs(p.y)<.04 and abs(p.x-FACE.x)<HW*.8 and abs(p.z-FACE.z)<HH*.8: bad.append((f,i,'person'))
            for j,q in on[n+1:]:
                if (p-q).length<SIDE*1.02: bad.append((f,i,j))
    return bad
best=min(((clashes(q),q) for q in(plan(np.random.default_rng(n)) for n in range(24))),key=lambda v:len(v[0])); more=np.random.default_rng(1); n=0
while best[0] and n<500:                                                                                   # those that meet change their way, or their turn
    n+=1; f,i,j=best[0][int(more.integers(len(best[0])))]; o,l,u,w=best[1]; l,u,w=list(l),np.array(u),np.array(w); i=i if j=='person' or more.random()<.5 else j; u[i]=more.uniform(-.6,.6); w[i]=more.uniform(.35,1.5)
    if more.random()<.4: k=int(more.integers(K)); l[i],l[k]=l[k],l[i]
    c=clashes((o,l,u,w)); best=(c,(o,l,u,w)) if len(c)<=len(best[0]) else best
bad,PLAN=best; order,LAND=PLAN[:2]; print('GOES THROUGH:' if bad else 'nothing goes through anything',bad[:12],'after',n,'changes',flush=True)
for i,ic in enumerate(ICONS):
    e=empty(f'tile{i}'); t=slab(f't{i}',SIDE,SIDE,.052,.062,None,mat(f'c{i}',plain(ic['colour'],.34,coat=.35)),e,.014); g=flat(f'g{i}',SIDE*.78,SIDE*.78,mat(f'p{i}',drawn(ic['picture'],.04,.45,deep=1.25)),e); g.location=(0,-.052/2-.016,0); land=LAND[i]
    for f in range(1,END+1):
        p,q,z,far,T_,s=where(i,f,PLAN); ph=PHASE[i]; key(e,'location',f,p); key(e,'scale',f,(z,z,z))
        key(e,'rotation_euler',f,((.10*sin(2.6*T_+ph)+1.2*far)*(1-q)+2*pi*q*(1 if i%2 else 0),(.12*wob(T_,2.2,4)+.06*sin(T_*2+ph))*(1-q),(-.26*s*(1 if abs(spots[i][0]-PX)>.5 else .4)+1.6*far*s)*(1-q)+(2*pi*q if i%2==0 else 0)-(.5*sin(pi*smooth((f-LIGHT+10)/14)) if i==HERO else 0)))
    linear(e); [seen(o,max(1,COME[i]-9)) for o in(t,g)]
    st=bar((CEL-TH-.02,.012,.010),tuple(SLOT[order[i]]-SHELF+Vector((0,.045+DP/2-.02,CEL/2-TH/2-.012))),STRIP); st.visible_camera=True; lt=bpy.data.lights.new('box','AREA'); lt.shape='RECTANGLE'; lt.size=CEL*.7; lt.size_y=.05; lt.color=(1,.80,.55); lo=link(bpy.data.objects.new('box',lt)); lo.location=SLOT[order[i]]+Vector((0,-.055,CEL/2-TH/2-.018)); lo.visible_camera=False
    dist=(SLOT[order[i]]-SLOT[0]).length
    for f in range(1,END+1):
        w=f-LIGHT-dist*3.2; k=.35+.9*(f>=land)*(1+1.2*exp(-max(0,f-land)/4))+(3.2*(1+1.6*exp(-w/5)) if w>=0 else 0); st.color=(1,.72,.40,5*k); st.keyframe_insert('color',frame=f); lt.energy=1.5*k; lt.keyframe_insert('energy',frame=f)
    linear(st); linear(lt)

# ---------------------------------------------------------------- the camera
V=float(A.get('view',1.04)); BOTTOM=PZ+LOW                                                                 # how much one sees, in metres, from the lowest line one may show
def shot(f):
    lens=45; d=V/(36/lens*9/16); g=f/END; beat=sum(exp(-(f-a)/3)*k for a,k in [(CLICK,.5)]+[(o,.5) for o in ONES]+[(HOME,1)] if f>=a)
    side=smooth((f-WIN+16)/16)*(1-smooth((f-OUT+2)/16)); wide=.55*smooth((f-ONES[0]+14)/16)+.45*smooth((f-CLOUD+8)/16); near=smooth((f-NEAR+4)/12); go=smooth((f-GO+1)/11)
    v=V*(1+.28*wide)*(1-.40*near); d*=v/V; z=BOTTOM+v/2+.015; to=Vector((PX+HX+(WAT.x-PX-HX)*.36*side,0,z)); at=to+Vector((-.10+.20*g+.22*side,-d,.02))
    if f<9: s=1-smooth((f-1)/8); at=at.lerp(FACE+Vector((.1,-1.25,.02)),s); to=to.lerp(FACE,s)
    st,sa=SHELF,SHELF+Vector((-.34+.30*cl((f-GO)/(END-GO)),-2.62+.16*smooth((f-HOME+6)/20)-.10*cl((f-LIGHT)/30),.10)); at=at.lerp(sa,go); to=to.lerp(st,go); at+=Vector((.010*beat*sin(f*2.7),0,.014*beat*cos(f*3.1)))
    return at,to,1.2*sin(f*.04)-5*sin(pi*go),lens-9*go,(at-Vector((PX,-.1,at.z))).length*(1-go)+(at-SHELF).length*go
film(shot,END,fstop=lambda f:2.2 if f<GO else 3.2)
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
