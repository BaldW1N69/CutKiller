"""A ribbon of paper rises around the person and turns one notch on each word: a list, dates, steps.

How to run it: see `stage.py`. `ribbon.png` in `in=`: the whole way round, `panels=6` parts of the same width, the first is read first;
the parts that nobody says are filled with small drawings (`ribbon.cjs` makes it from a list of words and pictures).
`beats=beats.json` (made by `beats.py`): `1`, `2`, `3`... one word for each notch. `inside=#2F5BFF`: the back of the paper. `high=.86`: height of its middle, `wide=1.25`: its radius.
"""
# ruff: noqa
from stage import *
END=163; AT=[16,48,75,137]
if 'beats' in A:
    B=json.load(open(A['beats'],encoding='utf-8')); AT=[v for _,v in sorted(B['beats'].items(),key=lambda x:int(x[0]))]; END=B['end']
PANELS=int(A.get('panels',6)); R=float(A.get('wide',1.25)); HIGH=float(A.get('high',.86)); PX,PZ=(float(v) for v in A.get('at','0,.05').split(',')); HEAD=float(A.get('head',.63)); COUNT=len([p for p in os.listdir(IN+'/person') if p.endswith('.png')]); FIRST=int(A.get('first',1))
im=bpy.data.images.load(IN+'/ribbon.png'); TALL=2*pi*R*im.size[1]/im.size[0]; STEP=2*pi/PANELS

n=256; vs=[]; 
for i in range(n+1):
    t=2*pi*i/n-STEP/2
    for z in(0,1): vs.append((R*sin(t),-R*cos(t),(z-.5)*TALL))
me=bpy.data.meshes.new('ribbon'); me.from_pydata(vs,[],[(2*i,2*i+2,2*i+3,2*i+1) for i in range(n)]); uv=me.uv_layers.new()
for p in me.polygons:
    p.use_smooth=True
    for li in p.loop_indices: v=me.loops[li].vertex_index; uv.data[li].uv=(v//2/n,v%2)
def paper(nt,out):
    t=N(nt,'ShaderNodeTexImage'); t.image=im; g=N(nt,'ShaderNodeNewGeometry'); m=N(nt,'ShaderNodeMix',data_type='RGBA'); L(nt,g.outputs['Backfacing'],m.inputs[0]); L(nt,t.outputs[0],m.inputs[6]); m.inputs[7].default_value=rgb(A.get('inside','#2F5BFF'))
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.38; p.inputs['Coat Weight'].default_value=.35; p.inputs['Coat Roughness'].default_value=.2; L(nt,m.outputs[2],p.inputs['Base Color']); L(nt,m.outputs[2],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.22; L(nt,p.outputs[0],out.inputs[0])
me.materials.append(mat('paper',paper)); rib=link(bpy.data.objects.new('ribbon',me))
def turned(f):
    """How many notches it has turned: each one is quick, goes a little too far and comes back; it lands on its word."""
    s=0
    for w in AT[1:]:
        t=(f-w+6)/6; s+=smooth(t) if t<1 else 1+.09*wob((f-w)/30,3.2,8)
    return s
for f in range(1,END+1):
    up=back((f-AT[0]+11)/11,1.3); gone=cl((f-END+9)/9)**2; hop=sum(.05*wob((f-w)/30,3,7) for w in AT)
    key(rib,'location',f,(PX,0,HIGH-(HIGH+TALL)*(1-up)-(HIGH+TALL)*gone+hop)); key(rib,'rotation_euler',f,(.035*sin(f*.05),.03+.02*cos(f*.04),-STEP*turned(f)-.9*(1-smooth((f-AT[0]+11)/12))-1.2*gone)); s=1-.10*(1-cl(up)); key(rib,'scale',f,(s,s,1)); rib.hide_render=f<AT[0]-11; rib.keyframe_insert('hide_render',frame=f)
    j=sum(exp(-7*(f-w)/30)*sin(2*pi*3*(f-w)/30) for w in AT if f>=w); key(person,'location',f,(PX,0,PZ)); key(person,'scale',f,(1+.012*j,1,1-.018*j))
linear(rib); linear(person)
FACE=Vector((PX,0,PZ+HEAD*PH))
def shot(f):
    o=out3((f-AT[0]+13)/12); hit=sum(exp(-(f-w)/3) for w in AT if f>=w); near=FACE+Vector((.05,-2.15,.02)); g=f/END
    far=Vector((PX+.16-.32*g,-4.05+.25*g-.05*hit,1.62)); at=near.lerp(far,o); to=FACE.lerp(Vector((PX,0,1.24)),o); whip=1-smooth((f-1)/6); to+=Vector((1.2*whip,0,0))
    z=cl((f-END+5)/6); lens=(50-15*o)*(1+1.9*z*z); to=to.lerp(FACE,smooth(2*z)); at+=Vector((.012*hit*sin(f*2.7),0,.02*hit*cos(f*3.1)))
    return at,to,1.2*sin(f*.04)-5*whip,lens,(at-Vector((PX,-.5*o,1.3))).length
film(shot,END,fstop=lambda f:1.4)
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
