"""Huge metal words slam in beside the person, the last one far bigger than the others, and the place blows up behind it.

How to run it: see `stage.py`. `words=REALLY,BIG`: one to three short words, each on its own beat (`1`, `2`...); the last one gets the explosion.
`at=.98,0,.14`: where the person stands, beside the words and never under them. `first=14`: frame where the pictures of the person start. `font=`: a heavy one.
It says before drawing if a word reaches the person.
"""
# ruff: noqa
from stage import *
WORDS=A.get('words','REALLY,BIG').split(','); B={'end':72,'beats':{'1':31,'2':44}}
if 'beats' in A: B=json.load(open(A['beats'],encoding='utf-8'))
AT=[B['beats'][str(i+1)] for i in range(len(WORDS))]; END=B['end']; BOOM=AT[-1]
FIRST=int(A.get('first',1)); PICS=sorted(p for p in os.listdir(IN+'/person') if p.endswith('.png')); COUNT=len(PICS)
PX,PY,PZ=(float(v) for v in A.get('at','.98,0,.14').split(',')); HX=float(A.get('headx',0)); HEAD=float(A.get('head',.62)); person.location=(PX,PY,PZ)

# ---------------------------------------------------------------- the metal
def chrome(nt,out):
    tc=N(nt,'ShaderNodeTexCoord'); sp=N(nt,'ShaderNodeSeparateXYZ'); L(nt,tc.outputs['Generated'],sp.inputs[0]); r=N(nt,'ShaderNodeValToRGB'); e=r.color_ramp.elements
    e[0].position=0; e[0].color=(.42,.46,.55,1); e[1].position=1; e[1].color=(1,1,1,1)
    for p,c in((.46,(.86,.89,.95,1)),(.52,(.30,.33,.42,1)),(.62,(.72,.76,.86,1))): q=e.new(p); q.color=c
    L(nt,sp.outputs[1],r.inputs[0]); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Metallic'].default_value=.85; p.inputs['Roughness'].default_value=.16; L(nt,r.outputs[0],p.inputs['Base Color']); L(nt,r.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.42; L(nt,p.outputs[0],out.inputs[0])
FRONT=mat('front',chrome); SIDE=mat('side',plain('#2B3140',.24,metal=1,coat=.4))
def word(text,size,deep):
    cu=bpy.data.curves.new('w','FONT'); cu.body=text; cu.font=bpy.data.fonts.load(A.get('font',H+'/../../../assets/fonts/bebas-neue/BebasNeue-Regular.ttf')); cu.size=size; cu.extrude=deep; cu.offset=size*.012; cu.bevel_depth=size*.012; cu.bevel_resolution=2; cu.align_x='CENTER'; cu.align_y='CENTER'; cu.space_character=1.03
    t=link(bpy.data.objects.new('t',cu)); bpy.context.view_layer.update(); me=bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
    me.materials.clear(); me.materials.append(FRONT); me.materials.append(SIDE)
    for p in me.polygons: p.material_index=0 if p.normal.z>.7 else 1
    o=empty('word'); b=link(bpy.data.objects.new('letters',me),o); b.rotation_euler=(pi/2,0,0); v=np.array([q.co for q in me.vertices]); return o,v
# the words fill the side the person leaves free: the last one takes the most room
X=float(A.get('left',-.80)); WIDE=float(A.get('wide',1.85)); LOW,HIGH=(float(v) for v in A.get('between','.50,2.22').split(',')); YAW=math.radians(float(A.get('yaw',14))); ROLL=math.radians(float(A.get('roll',4)))
made=[]
for i,t in enumerate(WORDS):
    o,v=word(t,1,.12 if i<len(WORDS)-1 else .17); w=np.ptp(v[:,0]); h=np.ptp(v[:,1]); made.append([o,v,WIDE*(.92 if i<len(WORDS)-1 else 1)/w,h])
room=HIGH-LOW-.09*(len(WORDS)-1); last=made[-1]; last[2]=min(last[2],room*(.66 if len(WORDS)>1 else 1)/last[3]); rest=room-last[2]*last[3]
for m in made[:-1]: m[2]=min(m[2],rest/max(1,len(WORDS)-1)/m[3])
z=HIGH; bad=[]
for i,(o,v,k,h) in enumerate(made):
    z-=k*h/2; y=.34 if i<len(made)-1 else .20; end=Vector((X,y,z)); at=AT[i]; start=Vector((X*.55,-3.9,1.35)); mid=(v[:,1].max()+v[:,1].min())/2; o.children[0].location=(0,0,-mid)
    for f in range(1,END+1):
        t=(f-at)/30; p=cl((at-f)/7); key(o,'location',f,end.lerp(start,p**1.25)+Vector((0,.10*wob(t,3.2,8),0))); key(o,'rotation_euler',f,(-.5*p+.05*wob(t,4.1,7),ROLL*(1 if i%2 else -1)+.03*wob(t,3.3,6),YAW+.05*wob(t,2.7,5)-.5*p)); s=k*(1+.05*wob(t,3.5,9)); key(o,'scale',f,(s,s,s)); o.children[0].hide_render=p>=1; o.children[0].keyframe_insert('hide_render',frame=f)
    linear(o); r=X+k*np.abs(v[:,0]).max()*cos(YAW); made[i].append(end); z-=k*h/2+.09
    al=[]
    for q in PICS[::15]:
        im=bpy.data.images.load(f'{IN}/person/{q}'); a,b=im.size; px=np.empty(a*b*4,np.float32); im.pixels.foreach_get(px); on=np.where((px.reshape(b,a,4)[...,3]>.3).any(0))[0]; bpy.data.images.remove(im); al.append(on[0]/a if len(on) else 1)
    if r>PX+(min(al)-.5)*PW and end.y-.3<PY<end.y+.3: bad.append(WORDS[i])
print('REACHES THE PERSON: '+', '.join(bad) if bad else 'no word reaches the person')

# ---------------------------------------------------------------- the explosion, behind the last word
def fire(nt,out):
    tc=N(nt,'ShaderNodeTexCoord'); oi=N(nt,'ShaderNodeObjectInfo'); ln=N(nt,'ShaderNodeVectorMath',operation='LENGTH'); L(nt,tc.outputs['Object'],ln.inputs[0]); n=N(nt,'ShaderNodeTexNoise',noise_dimensions='4D'); n.inputs['Scale'].default_value=1.5; n.inputs['Detail'].default_value=8; n.inputs['Roughness'].default_value=.66; n.inputs['Distortion'].default_value=.5; L(nt,tc.outputs['Object'],n.inputs['Vector']); w=N(nt,'ShaderNodeMath',operation='MULTIPLY'); w.inputs[1].default_value=60; L(nt,oi.outputs['Random'],w.inputs[0]); L(nt,w.outputs[0],n.inputs['W'])
    a=N(nt,'ShaderNodeMath',operation='MULTIPLY_ADD'); a.inputs[1].default_value=1.7; a.inputs[2].default_value=.05; L(nt,n.outputs[0],a.inputs[0]); b=N(nt,'ShaderNodeMath',operation='SUBTRACT'); L(nt,a.outputs[0],b.inputs[0]); L(nt,ln.outputs['Value'],b.inputs[1]); mr=N(nt,'ShaderNodeMapRange',interpolation_type='SMOOTHSTEP'); mr.inputs['From Max'].default_value=.38; L(nt,b.outputs[0],mr.inputs[0]); al=N(nt,'ShaderNodeMath',operation='MULTIPLY'); L(nt,mr.outputs[0],al.inputs[0]); L(nt,oi.outputs['Alpha'],al.inputs[1])
    # hot in the thick of it, red then black at the rim; the colour of the object says how hot it still is
    sep=N(nt,'ShaderNodeSeparateColor'); L(nt,oi.outputs['Color'],sep.inputs[0]); hot=N(nt,'ShaderNodeMath',operation='MULTIPLY_ADD'); hot.inputs[1].default_value=1.0; L(nt,b.outputs[0],hot.inputs[0]); L(nt,sep.outputs[0],hot.inputs[2]); r=N(nt,'ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.12; e[0].color=(.018,.012,.012,1); e[1].position=1; e[1].color=(1,.86,.50,1)
    for p,c in((.34,(.30,.035,.008,1)),(.58,(1,.20,.02,1)),(.80,(1,.52,.10,1))): q=e.new(p); q.color=c
    L(nt,hot.outputs[0],r.inputs[0]); em=N(nt,'ShaderNodeEmission'); em.inputs[1].default_value=2.3; L(nt,r.outputs[0],em.inputs[0]); tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,al.outputs[0],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,em.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
FM=bpy.data.meshes.new('fire'); FM.from_pydata([(-1,0,-1),(1,0,-1),(1,0,1),(-1,0,1)],[],[(0,1,2,3)]); FM.materials.append(mat('fire',fire)); HEART=Vector((X,1.25,LOW+.55*(HIGH-LOW))); rnd=np.random.default_rng(7)
for i in range(34):
    o=link(bpy.data.objects.new('fire',FM)); o.visible_shadow=False; an=rnd.uniform(0,2*pi); far=float(rnd.uniform(.15,1.0))**.7; d=Vector((1.75*cos(an)*far,rnd.uniform(-.25,.9),1.15*sin(an)*far+.15)); big=rnd.uniform(.42,.85); late=int(rnd.integers(0,4)) if i>8 else 0
    for f in range(BOOM-1,END+1):
        t=(f-BOOM-late)/30; o.hide_render=t<0; o.keyframe_insert('hide_render',frame=f); g=1-exp(-9*max(0,t+.03)); key(o,'location',f,HEART+d*g+Vector((0,0,.22*max(0,t)))); s=big*(.25+1.05*g+.25*max(0,t)); key(o,'scale',f,(s,s,s)); key(o,'rotation_euler',f,(0,an+.5*max(0,t),0)); o.color=(.62-1.15*max(0,t)*rnd.uniform(.9,1.1),0,0,cl(1.15-.45*max(0,t))); o.keyframe_insert('color',frame=f)
    linear(o)
sparks(HEART-Vector((0,.5,0)),BOOM,rnd,away=(0,-1.2,1.0),n=130,life=.85,size=.0085)
fl=bpy.data.lights.new('blast','POINT'); fl.color=(1,.52,.18); fl.shadow_soft_size=.6; fo=link(bpy.data.objects.new('blast',fl)); fo.location=HEART+Vector((.35,-.15,.35))
for f in range(1,END+1):
    t=(f-BOOM)/30; e=0 if t<0 else exp(-2.2*t); fl.energy=900*e; fl.keyframe_insert('energy',frame=f); person.color=(1,1,1,e); person.keyframe_insert('color',frame=f)    # its light on their outline (`edge=`)
linear(fl); linear(person)
for i,(o,v,k,h,end) in enumerate(made[:-1]):
    for q in range(7):
        p=link(bpy.data.objects.new('dust',pm)); a=2*pi*q/7
        for f in range(AT[i],min(END,AT[i]+16)+1): t=(f-AT[i])/16; key(p,'location',f,end+Vector((.95*cos(a)*(.7+.5*out3(t)),.25,.28*sin(a)*(.8+.7*out3(t))))); s=.10+.22*out3(t); key(p,'scale',f,(s,s,s)); p.color=(1,1,1,.35*(1-t)**1.5); p.keyframe_insert('color',frame=f)
        for f,hid in((1,True),(AT[i],False),(min(END,AT[i]+17),True)): p.hide_render=hid; p.keyframe_insert('hide_render',frame=f)
        linear(p)

# ---------------------------------------------------------------- the camera: the face, then thrown back by the first word
FACE=Vector((PX+HX*PW,PY,PZ+HEAD*PH)); MID=float(A.get('middle',1.30))
def shot(f):
    o=out3((f-AT[0]+6)/8); g=(f-AT[0])/(END-AT[0]); hit=sum(exp(-(f-a)/3.2)*(1.5 if a==BOOM else .5) for a in AT if f>=a); push=smooth((f-BOOM)/(END-BOOM+1)) if f>BOOM else 0; kick=exp(-(f-BOOM)/5) if f>=BOOM else 0
    near=FACE+Vector((-.10,-1.75+.25*f/AT[0],.02)); far=Vector((.22-.10*g,-3.55-.22*kick+.34*push,1.12)); at=near.lerp(far,o); to=FACE.lerp(Vector((.03,0,MID)),o)
    whip=1-smooth((f-1)/6); to+=Vector((-1.5*whip,0,0)); at+=Vector((.035*hit*sin(f*2.7),0,.05*hit*cos(f*3.1)))
    return at,to,5*whip+1.2*kick*sin(f*1.9)-1.0*o,50-17*o,(at-Vector((PX,PY,1.2))).length
film(shot,END,fstop=lambda f:1.6 if f<AT[0]-4 else 4.5)
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
