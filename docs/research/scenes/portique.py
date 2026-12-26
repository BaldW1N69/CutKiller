"""A motorway gantry drops behind the person: each sign swings down on its word, the light board under them changes on the next ones.

How to run it: see `stage.py`. In `in=`: `sign-1.png`... (up to three signs, left to right) and `board-1.png`... (what the board says, one after the other;
`gantry.cjs` draws them from the words). `beats=beats.json`: `gantry` (it lands), `s1`..`s3` (each sign), `b1`..`b9` (each text of the board), `view` (the camera changes its point of view).
`globe=earth.jpg`: a ball with this skin turns under the signs. `at=.62,-1.25,.52`: where the person stands.
"""
# ruff: noqa
from stage import *
B={'start':0,'end':126,'beats':dict(gantry=25,s1=25,s2=34,s3=44,b1=80,b2=93,view=93)}
if 'beats' in A: B=json.load(open(A['beats'],encoding='utf-8'))
T=B['beats']; END=B['end']; LAND=T['gantry']; VIEW=T.get('view',END+50)
FIRST=int(A.get('first',1)); COUNT=len([p for p in os.listdir(IN+'/person') if p.endswith('.png')])
PX,PY,PZ=(float(v) for v in A.get('at','.62,-1.25,.52').split(',')); HX=float(A.get('headx',-.04)); HEAD=float(A.get('head',.62)); person.location=(PX,PY,PZ)
BACK=float(A.get('depth',1.25)); TOP=float(A.get('top',2.72)); X0,X1=-2.75,2.35

# ---------------------------------------------------------------- the gantry
STEEL=mat('steel',plain('#8E979F',.38,metal=.85)); root=empty('gantry'); 
def tube(a,b,r=.028,parent=root):
    a,b=Vector(a),Vector(b); bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=r,depth=(b-a).length); o=bpy.context.object; o.location=(a+b)/2; o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler(); o.data.materials.append(STEEL); o.parent=parent
    for p in o.data.polygons: p.use_smooth=True
    return o
D=.17
for y in(-D,D):
    for z in(TOP,TOP-.36): tube((X0,y,z),(X1,y,z),.032)
n=11
for i in range(n):
    x=X0+(X1-X0)*i/n; x2=X0+(X1-X0)*(i+1)/n; up=i%2
    for y in(-D,D): tube((x,y,TOP-.36*up),(x2,y,TOP-.36*(1-up)),.018)
    tube((x,-D,TOP),(x,D,TOP),.014); tube((x,-D,TOP-.36),(x,D,TOP-.36),.014)
for x in(X0,X1):
    for y in(-D,D): tube((x,y,0),(x,y,TOP+.05),.05)
    for k in range(7): z=.1+k*(TOP-.4)/6.5; tube((x,-D,z),(x,D,z+.33),.014)

def picture(path,glow):
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(path); t.extension='EXTEND'; p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.62; p.inputs['Specular IOR Level'].default_value=.18; L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=glow; L(nt,p.outputs[0],out.inputs[0])
    return f
def board(name,path,w,glow,parent):
    """A plate with this picture on its front, hanging from its top edge; its height follows from the picture."""
    im=bpy.data.images.load(path); h=w*im.size[1]/im.size[0]; r=min(w,h)*.07; pts=[]
    for cx,cz,a0 in((w/2-r,-r,0),(-w/2+r,-r,pi/2),(-w/2+r,-h+r,pi),(w/2-r,-h+r,1.5*pi)):
        for i in range(7): a=a0+pi/2*i/6; pts.append((cx+r*cos(a),cz+r*sin(a)))
    m=len(pts); me=bpy.data.meshes.new(name); me.from_pydata([(x,-.03,z) for x,z in pts]+[(x,.03,z) for x,z in pts],[],[tuple(range(m))[::-1],tuple(range(m,2*m))]+[(i,(i+1)%m,m+(i+1)%m,m+i) for i in range(m)]); uv=me.uv_layers.new()
    for li,l in enumerate(me.loops): x,_,z=me.vertices[l.vertex_index].co; uv.data[li].uv=(x/w+.5,1+z/h)
    me.materials.append(mat(name,picture(path,glow))); me.materials.append(STEEL)
    for i,p in enumerate(me.polygons): p.material_index=0 if i==0 else 1
    me.update(); bm_flip(me); return link(bpy.data.objects.new(name,me),parent),h
def bm_flip(me):
    import bmesh
    b=bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b,faces=b.faces); b.to_mesh(me); b.free()
signs=sorted(p for p in os.listdir(IN) if p.startswith('sign-')); wide=[float(v) for v in A.get('widths','1.35,1.05,1.35').split(',')]; gap=.10; x=float(A.get('left',-2.45)); low=9
for i,p in enumerate(signs):
    w=wide[i%len(wide)]; h=empty('hinge',root); h.location=(x+w/2,-D-.07,TOP+.10); o,tall=board('sign',f'{IN}/{p}',w,.42,h); low=min(low,TOP+.10-tall); x+=w+gap; at=T.get(f's{i+1}',LAND)
    for f in range(1,END+1):
        t=(f-at)/30; a=(1-smooth((f-at+7)/7))*-2.75 if f<at else .30*wob(t,2.1,4.2); b=.16*wob((f-LAND)/30,2.4,3.6); key(h,'rotation_euler',f,(a+b,0,0)); hid=f<at-7 and at>LAND; o.hide_render=hid; o.keyframe_insert('hide_render',frame=f)
    linear(h)
texts=sorted(p for p in os.listdir(IN) if p.startswith('board-')); bw=float(A.get('board',2.05)); bx=float(A.get('boardx',-1.10)); says=[]
for i,p in enumerate(texts):
    h=empty('led',root); h.location=(bx,-D-.07,low-.07); o,tall=board('led',f'{IN}/{p}',bw,2.6,h); says.append((o,h))
starts=[LAND-30]+[T.get(f'b{i}',END+9) for i in range(1,len(texts))]
for i,(o,h) in enumerate(says):
    a=starts[i]; z=starts[i+1] if i+1<len(starts) else END+9
    for f in range(1,END+1):
        blink=a<=f<a+5 and i>0 and (f-a)%2==1   # it flickers as it changes, like a real one
        o.hide_render=not(a<=f<z) or blink; o.keyframe_insert('hide_render',frame=f); key(h,'rotation_euler',f,(.22*wob((f-LAND)/30,2.9,3.2)+(.10*wob((f-a)/30,3.4,6) if i else 0),0,0))
    linear(h)
for f in range(1,END+1):
    d=(LAND-f)/9; key(root,'location',f,(0,BACK,3.6*cl(d)**1.6 if f<LAND else .07*abs(wob((f-LAND)/30,2.2,6)))); root.keyframe_insert('location',frame=f)
linear(root)
if 'globe' in A:
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(f"{IN}/{A['globe']}"); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.35; p.inputs['Coat Weight'].default_value=.5; L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.12; L(nt,p.outputs[0],out.inputs[0])
    R=float(A.get('globesize',.52)); bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=R); g=bpy.context.object; g.data.materials.append(mat('globe',f)); g.rotation_mode='XYZ'
    for p in g.data.polygons: p.use_smooth=True
    for f in range(1,END+1):
        d=cl((LAND+4-f)/11); t=(f-LAND-4)/30; key(g,'location',f,(bx-.1,BACK-.55,R+.02+3.4*d**1.7+.20*abs(sin(pi*min(t,.9)/.3))*exp(-4*t)*(0<t<.9))); key(g,'rotation_euler',f,(.3,.1,1.0*f/30+1.6))
    linear(g)
for k in range(12):
    p=link(bpy.data.objects.new('dust',pm)); random.seed(k); side=X0 if k%2 else X1; dx=random.uniform(-.7,.7)
    for f in range(LAND,min(END,LAND+34)+1):
        t=(f-LAND)/34; key(p,'location',f,(side+dx*(.3+t),BACK-.3-.4*t,.12+.35*t*random.random()**.0)); s=.18+.42*out3(t); key(p,'scale',f,(s,s,s)); p.color=(1,1,1,.55*(1-t)**1.6); p.keyframe_insert('color',frame=f)
    p.hide_render=True; p.keyframe_insert('hide_render',frame=1); p.hide_render=False; p.keyframe_insert('hide_render',frame=LAND); p.hide_render=True; p.keyframe_insert('hide_render',frame=min(END,LAND+35)); linear(p)

# ---------------------------------------------------------------- the camera
FACE=Vector((PX+HX*PW,PY,PZ+HEAD*PH))
def shot(f):
    o=smooth((f-LAND+12)/13); hit=sum(exp(-(f-w)/3)*k for w,k in((LAND,1),*((T.get(f's{i}',0),.35) for i in(1,2,3))) if f>=w>0); g=f/END; v=out3((f-VIEW+2)/9)
    near=FACE+Vector((-.05,-1.75+.1*g,.02)); far=Vector((-.05+.14*g,-4.15+.2*g,1.52)); at=near.lerp(far,o); to=FACE.lerp(Vector((-.10,0,1.60)),o)
    at=at.lerp(Vector((bx+.62,-1.20-.12*g,.30)),v); to=to.lerp(Vector((bx+.60,BACK,1.66)),v); at+=Vector((.03*hit*sin(f*2.7),0,.05*hit*cos(f*3.1)))
    return at,to,1.0*sin(f*.05)-9*v,46-13*o-12*v,(at-Vector((PX,PY,1.1))).length*(1-v)+2.5*v+.6*o
film(shot,END,fstop=lambda f:2.2)
draw(END,lambda f:max(1,min(COUNT,f-FIRST+1)))
