"""A card swings in beside the person with a question on it: a ball rises and swells in its window, a marker goes over the words, a rubber stamp gives the answer, then a clock drops and races.

How to run it: see `stage.py`. In `in=`: the pictures `fiche.cjs` draws from the words (`card.png`, `mark-1.png`..., `stamp.png`, `sky.png`, `hills.png`, `dial.png`)
and `ball=2k_moon.jpg`, the skin of what is in the window. `beats=beats.json`: `card` (it lands), `m1`, `m2`... (each stretch goes under the marker, the ball swells on `m1`),
`stamp` (it strikes), `clock` (it drops), `in` (the camera goes into the clock, the person leaves the picture: the take may end there).
`at=-.52,0,.33`: where the person stands. It says before drawing if the card or the clock reaches the person.
"""
# ruff: noqa
from stage import *
B={'end':184,'beats':dict(card=12,m1=24,m2=36,stamp=96,clock=142,**{'in':149})}
if 'beats' in A: B=json.load(open(A['beats'],encoding='utf-8'))
T=B['beats']; END=B['end']; CARD,STAMP,CLOCK,GO=T['card'],T['stamp'],T['clock'],T['in']; M=[T[k] for k in sorted(k for k in T if k[0]=='m' and k[1:].isdigit())]
FIRST=int(A.get('first',1)); PICS=sorted(p for p in os.listdir(IN+'/person') if p.endswith('.png')); COUNT=len(PICS)
PX,PY,PZ=(float(v) for v in A.get('at','-.52,0,.33').split(',')); HX=float(A.get('headx',.03)); HEAD=float(A.get('head',.72)); person.location=(PX,PY,PZ)
def tex(nt,name): t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(f'{IN}/{name}'); t.extension='CLIP'; return t
def plate(name,w,h,m,parent,deep=0):
    """A picture w by h, its centre at the origin, facing the camera; `deep`: its edge."""
    me=bpy.data.meshes.new(name); me.from_pydata([(-w/2,0,-h/2),(w/2,0,-h/2),(w/2,0,h/2),(-w/2,0,h/2)],[],[(0,1,2,3)]); uv=me.uv_layers.new()
    for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=c
    me.materials.append(m); return link(bpy.data.objects.new(name,me),parent)
def seen(o,f0,f1=None):
    for f,h in((1,f0>1),(f0,False))+(((f1,True),) if f1 else ()): o.hide_render=h; o.keyframe_insert('hide_render',frame=f)
def box(size,at,m,parent,round_=.012):
    bpy.ops.mesh.primitive_cube_add(size=1); o=bpy.context.object; o.scale=size; o.location=at; o.data.materials.append(m); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); b=o.modifiers.new('b','BEVEL'); b.width=round_; b.segments=3; o.parent=parent; return o

# ---------------------------------------------------------------- the card: a box with a window, the ball inside
CW=float(A.get('cardw',.87)); CH=CW*1.40; WX,WY,WW,WH=56/1000*CW,56/1000*CW,888/1000*CW,560/1000*CW; DEEP=.40
card=empty('card'); CA=Vector([float(v) for v in A.get('cardat','.80,-.10,1.21').split(',')])
def paper(nt,out):
    c=tex(nt,'card.png'); oi=N(nt,'ShaderNodeObjectInfo'); sep=N(nt,'ShaderNodeSeparateColor'); L(nt,oi.outputs['Color'],sep.inputs[0]); uv=N(nt,'ShaderNodeTexCoord'); su=N(nt,'ShaderNodeSeparateXYZ'); L(nt,uv.outputs['UV'],su.inputs[0]); col=c.outputs[0]
    for i in range(min(2,len(M))):
        # the marker goes from left to right: the colour of the card says how far
        k=tex(nt,f'mark-{i+1}.png'); lt=N(nt,'ShaderNodeMath',operation='LESS_THAN'); L(nt,su.outputs[0],lt.inputs[0]); L(nt,sep.outputs[i],lt.inputs[1]); m=N(nt,'ShaderNodeMath',operation='MULTIPLY'); L(nt,k.outputs[0],m.inputs[0]); L(nt,lt.outputs[0],m.inputs[1]); x=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); L(nt,m.outputs[0],x.inputs[0]); L(nt,col,x.inputs[6]); x.inputs[7].default_value=(1,.80,.02,1); col=x.outputs[2]
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.55; p.inputs['Specular IOR Level'].default_value=.25; L(nt,col,p.inputs['Base Color']); L(nt,col,p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.30; tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,c.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,p.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
front=plate('front',CW,CH,mat('paper',paper),card)
EDGE=mat('edge',plain('#E9E2D2',.6)); cx,cz=0,CH/2-WY-WH/2
for s,at in(((CW-.03,DEEP,.016),(0,DEEP/2+.004,CH/2-.012)),((.016,DEEP,CH-.09),(-CW/2+.012,DEEP/2+.004,0)),((.016,DEEP,CH-.09),(CW/2-.012,DEEP/2+.004,0)),((CW-.03,DEEP,.016),(0,DEEP/2+.004,-CH/2+.012)),((CW-.04,.012,CH-.04),(0,DEEP+.004,0)),((CW-.03,DEEP-.02,.014),(0,DEEP/2,cz-WH/2-.012))): box(s,at,EDGE,card,.005)
def glow(name,k):
    def f(nt,out):
        t=tex(nt,name); e=N(nt,'ShaderNodeEmission'); e.inputs[1].default_value=k; L(nt,t.outputs[0],e.inputs[0]); tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,e.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
    return f
plate('sky',CW-.045,(CW-.045)*.64,mat('sky',glow('sky.png',.95)),card).location=(0,DEEP-.012,cz); plate('hills',CW-.045,(CW-.045)*.64,mat('hills',glow('hills.png',1)),card).location=(0,.035,cz)
def rock(nt,out):
    t=tex(nt,A.get('ball','2k_moon.jpg')); g=N(nt,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); g.inputs[0].default_value=1; g.inputs[7].default_value=(1.5,1.32,1.02,1); L(nt,t.outputs[0],g.inputs[6]); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.8; L(nt,g.outputs[2],p.inputs['Base Color']); L(nt,g.outputs[2],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=1.05; L(nt,p.outputs[0],out.inputs[0])
R0,R1=.085*CW/.87,.150*CW/.87; bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=1); ball=bpy.context.object; ball.data.materials.append(mat('rock',rock)); ball.parent=card
for p in ball.data.polygons: p.use_smooth=True
for f in range(1,END+1):
    t=(f-CARD)/30; up=back((f-CARD-1)/10,1.4); big=back((f-M[0]+3)/9,2.4) if M else 0; r=R0+(R1-R0)*big; r=min(r,R1*1.12); key(ball,'scale',f,(r,r,r)); key(ball,'location',f,(.05,.055+R1*1.12,cz-WH*.55+(WH*.62)*up)); key(ball,'rotation_euler',f,(.1,0,1.2+.25*t))
    a=[cl((f-m+2)/9)*1.02 if i<len(M) else 0 for i,m in enumerate(M[:2])]+[0,0]; front.color=(a[0] if a[0]>0 else -1,a[1] if a[1]>0 else -1,0,1); front.keyframe_insert('color',frame=f)
linear(ball); linear(front)
YAW=math.radians(float(A.get('yaw',-9)))
for f in range(1,END+1):
    t=(f-CARD)/30; d=cl((CARD-f)/9); s=(f-STAMP)/30
    key(card,'location',f,CA+Vector((2.6*d**1.5,-.5*d,.25*d+.012*sin(1.7*t)))+Vector((0,.09*exp(-7*s)*cos(14*s),-.05*exp(-7*s)*cos(14*s)) if s>=0 else (0,0,0))); key(card,'rotation_euler',f,(.03*sin(1.3*t)+(-.12*exp(-6*s)*cos(15*s) if s>=0 else 0),.05*wob(t,2.4,4)+(.045*exp(-5*s)*sin(13*s) if s>=0 else 0)-.5*d,YAW+.10*wob(t,1.9,3.5)+1.1*d))
linear(card)

# ---------------------------------------------------------------- the stamp: wood and rubber, it strikes, leaves its ink and goes
SW=float(A.get('stampw',.70)); SH=SW*380/900; SAT=Vector((.01,0,-.515*CW)); SROLL=math.radians(float(A.get('stamproll',7)))
def ink(nt,out):
    t=tex(nt,'stamp.png'); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.4; L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.35; m=N(nt,'ShaderNodeMath',operation='MULTIPLY'); m.inputs[1].default_value=.94; L(nt,t.outputs[1],m.inputs[0]); tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,m.outputs[0],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,p.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
mark=plate('ink',SW,SH,mat('ink',ink),card); mark.location=SAT+Vector((0,-.004,0)); mark.rotation_euler=(0,-SROLL,0); seen(mark,STAMP)
tool=empty('tool',card); WOOD=mat('wood',plain('#B9763A',.35,coat=.6)); DARK=mat('rubber',plain('#8E1720',.7)); BRASS=mat('brass',plain('#D8A33C',.25,metal=1))
parts=[box((SW+.03,.03,SH+.03),(0,-.022,0),DARK,tool,.008),box((SW+.05,.085,SH+.05),(0,-.082,0),WOOD,tool,.02)]
prof=[(.050,0),(.052,.02),(.034,.05),(.030,.13),(.040,.20),(.066,.26),(.074,.31),(.060,.36),(.030,.385),(0,.39)]; n=40; vs=[(r*cos(2*pi*j/n),-.12-y,r*sin(2*pi*j/n)) for r,y in prof for j in range(n)]; me=bpy.data.meshes.new('grip'); me.from_pydata(vs,[],[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(prof)-1) for j in range(n)]); me.materials.append(WOOD); parts.append(link(bpy.data.objects.new('grip',me),tool))
for p in me.polygons: p.use_smooth=True
for f in range(1,END+1):
    s=f-STAMP; away=cl(-s/10)**1.6 if s<0 else smooth((s-5)/12)**1.3; key(tool,'location',f,SAT+Vector((.75*away,-1.55*away,(-.35 if s<0 else .55)*away))); key(tool,'rotation_euler',f,(.55*away*(1 if s<0 else -1),-SROLL,-.5*away))
linear(tool)
for p in parts: seen(p,STAMP-12,STAMP+20)
for q in range(8):
    p=link(bpy.data.objects.new('dust',pm),card); a=2*pi*q/8
    for f in range(STAMP,STAMP+15): t=(f-STAMP)/14; key(p,'location',f,SAT+Vector((SW*.52*cos(a)*(1+.45*out3(t)),-.05,SH*.55*sin(a)*(1+.6*out3(t))))); k=.05+.13*out3(t); key(p,'scale',f,(k,k,k)); p.color=(1,1,1,.30*(1-t)**1.4); p.keyframe_insert('color',frame=f)
    seen(p,STAMP,STAMP+15); linear(p)

# ---------------------------------------------------------------- the clock
CR=float(A.get('clock',.40)); CC=Vector([float(v) for v in A.get('clockat','-1.62,.30,1.52').split(',')]); hang=empty('hang'); STEEL=mat('steel',plain('#C9CED6',.16,metal=1)); BLACK=mat('black',plain('#15161A',.35,coat=.5)); RED=mat('red',plain('#E0342B',.35,coat=.5)); TOP=1.7
def dial(nt,out):
    t=tex(nt,'dial.png'); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.5; L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.32; tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,p.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
body=empty('clock',hang); body.location=(0,0,-TOP); cp=[plate('dial',2*CR*.95,2*CR*.95,mat('dial',dial),body)]; cp[0].location=(0,-.045,0)
bpy.ops.mesh.primitive_torus_add(major_segments=96,minor_segments=24,major_radius=CR,minor_radius=.042); o=bpy.context.object; o.rotation_euler=(pi/2,0,0); o.location=(0,-.03,0); o.data.materials.append(STEEL); o.parent=body; cp.append(o)
bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=CR,depth=.09); o=bpy.context.object; o.rotation_euler=(pi/2,0,0); o.location=(0,.02,0); o.data.materials.append(STEEL); o.parent=body; cp.append(o)
for x in(-.16,.16): cp.append(box((.014,.014,TOP-CR+.02),(x,0,CR+(TOP-CR)/2-.03),BLACK,body,.004))
hands=[]
for w,l,y,m in((.030,.52,-.060,BLACK),(.020,.80,-.070,BLACK),(.008,.88,-.080,RED)):
    h=empty('hand',body); h.location=(0,y,0); cp.append(box((w,.006,CR*l*1.15),(0,0,CR*l*.425),m,h,.003)); hands.append(h)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.022); o=bpy.context.object; o.location=(0,-.082,0); o.data.materials.append(BLACK); o.parent=body; cp.append(o)
turn=0
for f in range(1,END+1):
    t=(f-CLOCK)/30; d=cl((CLOCK-f)/9); turn+=(.10+.26*smooth((f-CLOCK)/30)) if f>=CLOCK-10 else 0   # a turn of the long hand every second or so, then faster
    key(hang,'location',f,CC+Vector((0,0,TOP+1.9*d**1.6-.07*abs(wob(t,2.3,6))))); key(hang,'rotation_euler',f,(0,.10*wob(t,1.3,2.2),0))
    for h,k in zip(hands,(1/12,1,2.6)): key(h,'rotation_euler',f,(0,k*turn+(5.2 if k<1 else 0),0))
linear(hang)
for h in hands: linear(h)
for o in cp: seen(o,CLOCK-10)

# ---------------------------------------------------------------- nothing reaches the person
lo,hi=1,0
for q in PICS[::15]:
    im=bpy.data.images.load(f'{IN}/person/{q}'); a,b=im.size; px=np.empty(a*b*4,np.float32); im.pixels.foreach_get(px); on=np.where((px.reshape(b,a,4)[...,3]>.3).any(0))[0]; bpy.data.images.remove(im)
    if len(on): lo,hi=min(lo,on[0]/a),max(hi,on[-1]/a)
LEFT,RIGHT=PX+(lo-.5)*PW,PX+(hi-.5)*PW; edge=CA.x-CW/2*cos(YAW)-DEEP*abs(sin(YAW)); bad=[]
if edge<RIGHT and CA.y-.1<PY<CA.y+DEEP+.1: bad.append(f'the card by {RIGHT-edge:.2f} m')
if CC.x+CR+.05>LEFT and abs(CC.y-PY)<.15: bad.append('the clock')
print('REACHES THE PERSON: '+', '.join(bad) if bad else 'nothing reaches the person')

# ---------------------------------------------------------------- the camera
FACE=Vector((PX+HX*PW,PY,PZ+HEAD*PH))
def shot(f):
    o=out3((f-CARD+7)/10); g=f/END; hit=sum(exp(-(f-a)/3)*k for a,k in((CARD,.4),(STAMP,1),(CLOCK,.6)) if f>=a); s=smooth((f-STAMP+16)/14)*(1-smooth((f-STAMP-22)/18)); c=smooth((f-CLOCK+9)/11); i=smooth((f-GO+1)/14)
    near=FACE+Vector((.02,-1.6,.02)); far=Vector((.10-.05*g,-2.95+.12*g,1.22)); at=near.lerp(far,o); to=FACE.lerp(Vector((.10,0,1.20)),o)
    at=at.lerp(Vector((.52,-2.25,1.10)),.55*s); to=to.lerp(Vector((CA.x,CA.y,1.02)),.50*s)
    at=at.lerp(Vector((-.62,-3.0,1.34)),c); to=to.lerp(Vector((-.80,.1,1.36)),c)
    at=at.lerp(CC+Vector((.16,-1.32+.22*cl((f-GO)/(END-GO)),-.05)),i); to=to.lerp(CC,i)
    whip=1-smooth((f-1)/6); to+=Vector((-1.3*whip,0,0)); at+=Vector((.022*hit*sin(f*2.7),0,.034*hit*cos(f*3.1)))
    return at,to,4*whip-3*i+.6*sin(f*.05),48-13*o,(at-Vector((PX,PY,1.2))).length*(1-i)+(at-CC).length*i
film(shot,END,fstop=lambda f:1.4 if f<CARD-4 else 4)
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
