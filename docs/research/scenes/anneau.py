"""Things turn around the person: a line of light goes round them, and each thing comes out of it.

How to run it: see `stage.py`. `things.json` in `in=`: a list, in the order they come, of
`{"map": "mars.jpg", "size": .1}` (a ball with this skin), with `"ring": "ring.png"` for one like Saturn's (from the inside out),
or `{"picture": "rocket.png", "size": .3}` (a picture on nothing, that faces the camera). Sizes in metres across.
`beats=beats.json` (made by `beats.py`): `open`, the view opens at once from the face to the whole; `draw`, the line starts; `all`, the last thing is there.
`sun=sun.jpg`: a sun lights up behind them on `draw`; the things then go round it and the person (`sunsize=.7`, `sunback=1.35`, `round=1.6,1.8`: half the width and depth of the way). `space=1`: no ground, the place is a sky. `first=14`: frame where the pictures of the person start.
It says before drawing if two things would go through each other, the sun and the person included.
"""
# ruff: noqa
from stage import *
END=139; OPEN,DRAW,ALL=45,95,104
if 'beats' in A:
    B=json.load(open(A['beats'],encoding='utf-8')); OPEN,DRAW,ALL=(B['beats'][k] for k in('open','draw','all')); END=B['end']
FIRST=int(A.get('first',1)); COUNT=len([p for p in os.listdir(IN+'/person') if p.endswith('.png')])
PX,PZ=(float(v) for v in A.get('at','0,0').split(',')); HEAD=float(A.get('head',.66)); HX=float(A.get('headx',0))   # where the eyes are in the picture of the person: how high, how far from its middle
if 'space' in A: bpy.data.objects['floor'].hide_render=True; bg.inputs['Strength'].default_value=float(A.get('world',3.2))
person.location=(PX,0,PZ)

# ---------------------------------------------------------------- the way round
SUN='sun' in A; R=float(A.get('sunsize',.70)); SY=float(A.get('sunback',1.35))   # the sun: half its width, how far behind the person
RX,RY=(float(v) for v in A.get('round','1.60,1.80' if SUN else '1.40,1.05').split(',')); MID=Vector((PX+HX*PW,RY-1.05 if SUN else 0,PZ+float(A.get('waist',.52 if SUN else .45))*PH)); TILT=math.radians(float(A.get('tilt',7))); LEAN=math.radians(float(A.get('lean',-5)))
SLOPE=Euler((TILT,LEAN,0)).to_matrix()
def place(a): return MID+SLOPE@Vector((RX*cos(a),RY*sin(a),0))
TURN_S=float(A.get('speed',34)); START=math.radians(float(A.get('start',-170 if SUN else -150)))     # degrees a second; where the line leaves from
GAPS=[]     # the line stops short of each thing: it never runs into one
def light(nt,out):
    oi=N(nt,'ShaderNodeObjectInfo'); em=N(nt,'ShaderNodeEmission'); L(nt,oi.outputs['Color'],em.inputs[0]); m=N(nt,'ShaderNodeMath',operation='MULTIPLY'); m.inputs[1].default_value=30; L(nt,oi.outputs['Alpha'],m.inputs[0]); L(nt,m.outputs[0],em.inputs[1]); L(nt,em.outputs[0],out.inputs[0]); GAPS.append((nt,em,out))
LIGHT=mat('light',light); TINT=rgb(A.get('line','#FFD9A0'))[:3]
def line(name,thick,power):
    cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; cu.bevel_depth=thick; sp=cu.splines.new('POLY'); n=240; sp.points.add(n)
    for i in range(n+1): sp.points[i].co=(*place(START+2*pi*i/n),1)
    cu.materials.append(LIGHT); o=link(bpy.data.objects.new(name,cu)); o.visible_shadow=False
    for f in range(DRAW-5,END+1):
        t=(f-DRAW+4)/(ALL-DRAW+5); cu.bevel_factor_end=cl(smooth(t)); cu.keyframe_insert('bevel_factor_end',frame=f); o.hide_render=t<=0; o.keyframe_insert('hide_render',frame=f)
        o.color=(*TINT,power(max(0,f-ALL))); o.keyframe_insert('color',frame=f)
    linear(cu); linear(o)
line('line',.0045,lambda t:.09+.6*exp(-t/7)); 
tip=bpy.data.lights.new('tip','POINT'); tip.color=TINT; tip.shadow_soft_size=.08; to=link(bpy.data.objects.new('tip',tip))
for f in range(DRAW-5,ALL+9):
    t=smooth((f-DRAW+4)/(ALL-DRAW+5)); key(to,'location',f,place(START+2*pi*t)); tip.energy=26*(t>0)*(1 if t<1 else exp(-(f-ALL)/2.5)); tip.keyframe_insert('energy',frame=f)
linear(to); linear(tip)

# ---------------------------------------------------------------- the things
def skin_of(path,rough=.55):
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(path); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=rough; p.inputs['Coat Weight'].default_value=.25; L(nt,t.outputs[0],p.inputs['Base Color'])
        L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.10; L(nt,p.outputs[0],out.inputs[0])
    return f
def cutout_of(path,lit=1.0):
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(path); t.extension='CLIP'; em=N(nt,'ShaderNodeEmission'); em.inputs[1].default_value=lit; L(nt,t.outputs[0],em.inputs[0]); tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,em.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
    return f
def ball(name,r,m,parent):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=r); o=bpy.context.object; o.name=name; o.data.materials.append(m); o.parent=parent
    for p in o.data.polygons: p.use_smooth=True
    return o
def band(r0,r1,path,parent):
    n=128; vs=[(r*cos(2*pi*i/n),r*sin(2*pi*i/n),0) for i in range(n+1) for r in(r0,r1)]; me=bpy.data.meshes.new('band'); me.from_pydata(vs,[],[(2*i,2*i+1,2*i+3,2*i+2) for i in range(n)]); uv=me.uv_layers.new()
    for p in me.polygons:
        for li in p.loop_indices: uv.data[li].uv=(me.loops[li].vertex_index%2,.5)
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(path); d=N(nt,'ShaderNodeBsdfDiffuse'); L(nt,t.outputs[0],d.inputs[0]); e=N(nt,'ShaderNodeEmission'); e.inputs[1].default_value=.35; L(nt,t.outputs[0],e.inputs[0]); ad=N(nt,'ShaderNodeAddShader'); L(nt,d.outputs[0],ad.inputs[0]); L(nt,e.outputs[0],ad.inputs[1]); tr=N(nt,'ShaderNodeBsdfTransparent'); mx=N(nt,'ShaderNodeMixShader'); L(nt,t.outputs[1],mx.inputs[0]); L(nt,tr.outputs[0],mx.inputs[1]); L(nt,ad.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
    me.materials.append(mat('band',f)); return link(bpy.data.objects.new('band',me),parent)
things=json.load(open(IN+'/things.json',encoding='utf-8')); n=len(things); WAY=[]
def gap(h,far):    # seen from the camera, not in depth: else the end of the line lies on the front of the ball
    nt,em,out=GAPS[0]; tc=N(nt,'ShaderNodeTexCoord'); tc.object=h; gm=N(nt,'ShaderNodeNewGeometry'); cr=N(nt,'ShaderNodeVectorMath',operation='CROSS_PRODUCT'); L(nt,tc.outputs['Object'],cr.inputs[0]); L(nt,gm.outputs['Incoming'],cr.inputs[1]); ln=N(nt,'ShaderNodeVectorMath',operation='LENGTH'); L(nt,cr.outputs[0],ln.inputs[0]); lt=N(nt,'ShaderNodeMath',operation='LESS_THAN'); lt.inputs[1].default_value=far; L(nt,ln.outputs['Value'],lt.inputs[0])
    mx=N(nt,'ShaderNodeMixShader'); tr=N(nt,'ShaderNodeBsdfTransparent'); was=out.inputs[0].links[0].from_socket; L(nt,lt.outputs[0],mx.inputs[0]); L(nt,was,mx.inputs[1]); L(nt,tr.outputs[0],mx.inputs[2]); L(nt,mx.outputs[0],out.inputs[0])
for i,th in enumerate(things):
    h=empty('thing'); r=th['size']/2; body=empty('body',h); full=r*(2.25 if 'ring' in th else 1); WAY.append((th.get('map',th.get('picture')),full,{})); gap(h,full+.02)
    if 'map' in th:
        ball('ball',r,mat('skin',skin_of(f"{IN}/{th['map']}")),body)
        if 'ring' in th: band(r*1.25,r*2.25,f"{IN}/{th['ring']}",body)
        body.rotation_mode='XYZ'
    else:
        me=bpy.data.meshes.new('icon'); me.from_pydata([(-r,0,-r),(r,0,-r),(r,0,r),(-r,0,r)],[],[(0,1,2,3)]); uv=me.uv_layers.new()
        for j,c in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[j].uv=c
        me.materials.append(mat('icon',cutout_of(f"{IN}/{th['picture']}"))); link(bpy.data.objects.new('icon',me),body)
    born=round(DRAW+(ALL-DRAW)*i/max(1,n-1))-2
    for f in range(born-1,END+1):
        t=(f-born)/30; a=START+2*pi*(i+.5)/n+math.radians(TURN_S)*(f-DRAW)/30; k=0 if t<0 else back(t/.30,2.6); WAY[-1][2].update({f:place(a)} if t>=0 else {})
        key(h,'location',f,place(a)); key(h,'scale',f,(max(.001,k),)*3); h.hide_render=body.hide_render=t<0
        for o in body.children: o.hide_render=t<0; o.keyframe_insert('hide_render',frame=f)
        key(body,'rotation_euler',f,(.35,.25,1.1*t+i) if 'map' in th else (0,.10*sin(1.7*t+i),.22*sin(1.3*t+2*i)))
    linear(h); linear(body)
# nothing goes through anything: neither the things and the line through the sun or the person, nor one thing through the next
CORE=Vector((PX+HX*PW,SY,PZ+HEAD*PH+.06)); bad=set(); SIDES=[1,0]
for q in sorted(os.listdir(IN+'/person'))[::12]:
    if q.endswith('.png'):
        im=bpy.data.images.load(f'{IN}/person/{q}'); wide,high=im.size; al=np.empty(wide*high*4,np.float32); im.pixels.foreach_get(al); on=np.where((al.reshape(high,wide,4)[...,3]>.3).any(0))[0]; bpy.data.images.remove(im)
        if len(on): SIDES=[min(SIDES[0],on[0]/wide),max(SIDES[1],on[-1]/wide)]
LEFT,RIGHT=(PX+(v-.5)*PW for v in SIDES)
if SUN and min((place(i*pi/360)-CORE).length for i in range(720))<R*1.08+.02: bad.add('the line and the sun')
for i,(a,ra,wa) in enumerate(WAY):
    for f,p in wa.items():
        if SUN and (p-CORE).length<R*1.08+ra: bad.add(a+' and the sun')
        if LEFT-ra<p.x<RIGHT+ra and abs(p.y)<.12+ra: bad.add(a+' and the person')
        for b,rb,wb in WAY[i+1:]:
            if f in wb and (p-wb[f]).length<ra+rb: bad.add(f'{a} and {b}')
print('TOUCHING: '+', '.join(sorted(bad)) if bad else 'nothing goes through anything')
if SUN:
    def fire(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(f"{IN}/{A['sun']}"); e=N(nt,'ShaderNodeEmission'); e.inputs[1].default_value=1.9; L(nt,t.outputs[0],e.inputs[0]); L(nt,e.outputs[0],out.inputs[0])
    at=CORE; h=empty('sun'); h.location=at; b=ball('fire',R,mat('fire',fire),h); b.visible_shadow=False
    # its glow, a picture of light around it
    def halo(nt,out):
        tc=N(nt,'ShaderNodeTexCoord'); ln=N(nt,'ShaderNodeVectorMath',operation='LENGTH'); L(nt,tc.outputs['Object'],ln.inputs[0]); mr=N(nt,'ShaderNodeMapRange'); mr.inputs['From Min'].default_value=.32; mr.inputs['From Max'].default_value=1; mr.inputs['To Min'].default_value=1; mr.inputs['To Max'].default_value=0; L(nt,ln.outputs['Value'],mr.inputs[0]); p=N(nt,'ShaderNodeMath',operation='POWER'); p.inputs[1].default_value=3.4; L(nt,mr.outputs[0],p.inputs[0]); m=N(nt,'ShaderNodeMath',operation='MULTIPLY'); m.inputs[1].default_value=.75; L(nt,p.outputs[0],m.inputs[0]); e=N(nt,'ShaderNodeEmission'); e.inputs[0].default_value=(1,.42,.10,1); L(nt,m.outputs[0],e.inputs[1]); tr=N(nt,'ShaderNodeBsdfTransparent'); ad=N(nt,'ShaderNodeAddShader'); L(nt,e.outputs[0],ad.inputs[0]); L(nt,tr.outputs[0],ad.inputs[1]); L(nt,ad.outputs[0],out.inputs[0])
    hm=bpy.data.meshes.new('halo'); hm.from_pydata([(-1,0,-1),(1,0,-1),(1,0,1),(-1,0,1)],[],[(0,1,2,3)]); hm.materials.append(mat('halo',halo)); g=link(bpy.data.objects.new('halo',hm),h); g.scale=(R*3.1,)*3; g.location=(0,.05,0); g.visible_shadow=False
    warm=bpy.data.lights.new('warm','POINT'); warm.color=(1,.62,.28); warm.shadow_soft_size=R; wo=link(bpy.data.objects.new('warm',warm)); wo.location=at
    for f in range(DRAW-7,END+1):
        t=(f-DRAW+5)/30; k=0 if t<0 else back(t/.36,1.5)*(1+.012*sin(5*t)); key(h,'scale',f,(max(.001,k),)*3); key(b,'rotation_euler',f,(0,0,.25*t)); warm.energy=150*cl(k); warm.keyframe_insert('energy',frame=f); person.color=(1,1,1,cl(k)); person.keyframe_insert('color',frame=f)   # its light on their outline (`edge=`)
        for o in(b,g): o.hide_render=t<0; o.keyframe_insert('hide_render',frame=f)
    linear(h); linear(b); linear(warm); linear(person)

# ---------------------------------------------------------------- the camera: the face, then all of it at once
FACE=Vector((PX+HX*PW,0,PZ+HEAD*PH)); WIDE=PZ+float(A.get('middle',.70))*PH
def shot(f):
    p=(f-1)/(OPEN-1); o=out3((f-OPEN+3)/11); g=(f-OPEN)/(END-OPEN); hit=exp(-(f-ALL)/4) if f>=ALL else 0
    near=FACE+Vector((.06-.05*p,-2.3+.25*p,.03)); far=Vector((MID.x+.34-.68*smooth(g),-3.42+.22*g,WIDE+.10-.06*g)); at=near.lerp(far,o); to=FACE.lerp(Vector((MID.x,0,WIDE)),o)
    whip=1-smooth((f-1)/7); at+=Vector((.02*hit*sin(f*2.7),0,.02*hit*cos(f*3.1))); to+=Vector((1.6*whip,0,0))
    return at,to,-6*whip+1.5*sin(f*.03)*o,60-25*o,(at-Vector((PX,0,at.z))).length
film(shot,END,fstop=lambda f:.7 if f<OPEN else .7+1.5*smooth((f-OPEN)/8))
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
