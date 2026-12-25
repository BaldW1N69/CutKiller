"""A thing flies through the place, hits the edges of the picture, passes behind the head, and lands.

How to run it: see `stage.py`. Here also: `thing=car.glb` (its credit goes with the video), `long=1.75`
(its length in the scene), `turn=0` (degrees that put its nose to the left). 108 frames, as many pictures of the person: best filmed across,
both arms inside the picture, with `tall=1.8` so that the lower edge of the picture stays out of sight.
"""
# ruff: noqa
from stage import *
rnd=np.random.default_rng(7); END=108
RIGHT,LEFT,TOP,LAND,REST=16,42,62,82,92      # frames of the blows
PX,PZ=.58,.13                                 # where the person stands

# ---------------------------------------------------------------- the thing: whole, at its size, turning about its middle
import addon_utils; addon_utils.enable('io_scene_gltf2')
seen=set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.abspath(A['thing'])); new=[o for o in bpy.data.objects if o not in seen]
bpy.context.view_layer.update()
pts=[o.matrix_world@Vector(c) for o in new if o.type=='MESH' for c in o.bound_box]; lo=Vector([min(p[i] for p in pts) for i in range(3)]); hi=Vector([max(p[i] for p in pts) for i in range(3)])
size=hi-lo; k=float(A.get('long',1.75))/max(size.x,size.y); mid=(lo+hi)/2
fly=empty('fly'); fit=empty('fit',fly); fit.scale=(k,k,k); fit.rotation_euler=(0,0,math.radians(float(A.get('turn',0))+(90 if size.y>size.x else 0)))
hold=empty('hold',fit); hold.location=-mid
for o in new:
    if o.parent is None: o.parent=hold
HALF=size.z*k/2
for m in {m for o in new if o.type=='MESH' for m in o.data.materials if m}:
    for n in m.node_tree.nodes if m.node_tree else []:
        if n.type=='BSDF_PRINCIPLED': n.inputs['Coat Weight'].default_value=.6; n.inputs['Coat Roughness'].default_value=.08

# where it is at each blow: across, away, up; then its yaw, pitch and roll in degrees
stops=[(1,(1.15,.75,3.3),(-40,25,-70)),(RIGHT,(1.42,.55,1.98),(55,-20,-10)),(LEFT,(-1.50,.62,1.72),(165,35,28)),(TOP,(-.72,.70,2.10),(330,-30,-25)),(LAND,(-.98,.95,HALF),(384,0,0)),(REST,(-1.02,.95,HALF),(392,0,0)),(END,(-1.03,.95,HALF),(393,0,0))]
rise=[.10,.34,.30,.12,.17,0]                  # how high it arches between two of them
def way(f):
    i=max(j for j in range(len(stops)-1) if stops[j][0]<=f) if f<END else len(stops)-2
    (a,p,r),(b,q,s)=stops[i],stops[i+1]; t=(f-a)/(b-a); e=t if i!=3 else t**1.35
    at=Vector(p).lerp(Vector(q),e); at.z+=rise[i]*4*t*(1-t); turn=[u+(v-u)*(1-(1-t)**1.5 if i<4 else out3(t)) for u,v in zip(r,s)]
    return at,turn
blows=[(RIGHT,1),(LEFT,1),(TOP,.7),(LAND,1.3)]
for f in range(1,END+1):
    at,(yaw,pitch,roll)=way(f)
    # it gives where it hits
    q=sum(.20*w*exp(-7*(f-b)/30)*cos(2*pi*3.6*(f-b)/30) for b,w in blows if f>=b)
    if f>=LAND: at.z-=HALF*.5*q
    key(fly,'location',f,at); fly.rotation_mode='ZYX'; key(fly,'rotation_euler',f,[math.radians(v) for v in(pitch,roll,yaw)])
    key(fly,'scale',f,(1+.35*q,1+.35*q,1-q) if f>=TOP else (1-q,1+.3*q,1+.3*q))
    # the person: here from the start, starts at the blows, looks for room
    u=(f-1)/30; j=sum(w*exp(-6*(f-b)/30)*sin(2*pi*3*(f-b)/30) for b,w in blows if f>=b)
    key(person,'location',f,(PX+.02*sin(f*.05)-.02*j,-.05,PZ-.03*abs(j))); key(person,'rotation_euler',f,(0,.035*j,0)); key(person,'scale',f,(1+.02*j,1,1-.03*j))
linear(fly); linear(person)

sparks((1.95,.35,2.02),RIGHT,rnd,(-1.6,0,.2)); sparks((-1.98,.35,1.72),LEFT,rnd,(1.6,0,.2)); sparks((-.62,.45,2.46),TOP,rnd,(0,0,-1.2),80); sparks((-.45,.75,.06),LAND,rnd,(.5,-.2,1.6),90)
# the dust it raises
for i in range(46):
    o=link(bpy.data.objects.new('puff',pm)); o.visible_shadow=False; a=2*pi*i/46; far=rnd.uniform(.3,1.1); big=rnd.uniform(.13,.27)
    for f in range(LAND-1,END+1):
        t=max(0,(f-LAND)/30); g=1-exp(-4.5*t); key(o,'location',f,(-.98+cos(a)*(.75+far*g),.95+sin(a)*(.30+.5*far*g),.04+big*.5+.22*t*far)); s=big*(.5+1.1*g); key(o,'scale',f,(s,s,s*.8)); key(o,'rotation_euler',f,(0,i+.6*t,0))
        o.color=(1,1,1,.30*(1-cl(t/1.1))**1.2*(f>=LAND)); o.keyframe_insert('color',frame=f); o.hide_render=f<LAND; o.keyframe_insert('hide_render',frame=f)
    linear(o)

def shot(f):
    sh=sum(.045*w*exp(-(f-b)/3) for b,w in blows if f>=b)
    p=f/END; whip=1-smooth((f-1)/7); at=Vector((.10-.12*p,-3.95+.22*p,1.44)); to=Vector((.04+2.2*whip,0,1.30)); roll=1.6*sin(f*.045)-5*whip; lens=35
    # it ends on the face, fast
    z=cl((f-END+5)/6); lens*=1+2.2*z*z; to=to.lerp(Vector((PX,0,PZ+.63*PH)),smooth(2*z))
    at+=Vector((sh*sin(f*2.7),0,sh*cos(f*3.1))); to+=Vector((sh*.7*sin(f*3.3),0,sh*.9*cos(f*2.2)))
    return at,to,roll,lens,(at-Vector((PX,-.05,1.3))).length
film(shot,END,fstop=lambda f:1.1)
draw(END,lambda f:f)
