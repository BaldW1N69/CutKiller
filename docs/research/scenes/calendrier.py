"""A calendar falls beside the person, a door opens in close-up, others follow, a picture leaves its box, then all of them open.

How to run it: see `stage.py`. Here also: `face=painting.jpg`, `pics=folder` (one picture per box, in the order of their names;
the first four are the ones we look at), `title=...`, `font=...ttf`. 180 frames, as many pictures of the person, three takes end to end:
54 where they see it arrive (it lands on the 20th), 44 looking at us, 82 where the hand goes up on the 30th.
On a voice: `cues.py` gives `land= close= open= wide= two= three= fly= back= all= end=`.
`beats=beats.json` (made by `beats.py`): it lands, the door opens in close-up, then all of them, on the words spoken; the person in one take,
no picture leaves its box. `eyes=.80`, `mid=.5`: height of the face in its picture, how far from its left edge: the first frames are on it.
"""
# ruff: noqa
from stage import *
import glob
# when things happen, in frames; `cues.py` sets them on the words of a voice
rnd=np.random.default_rng(3); at_=lambda k,d:int(A.get(k,d)); LAND=at_('land',20); CLOSE,WIDE=at_('close',55),at_('wide',99)   # it lands; first frame of the second and third shots
OPEN,TWO,THREE=at_('open',67),at_('two',104),at_('three',111)     # the first three doors
FLY=at_('fly',128); BACK=at_('back',153); ALL=at_('all',BACK+7); END=at_('end',180)   # the picture leaves its box, goes back; all the others open
RUN=ALL-4                                                           # the camera runs to the boxes
if 'beats' in A:
    B=json.load(open(A['beats'],encoding='utf-8')); LAND,OPEN,ALL=(B['beats'][k] for k in('land','door','all')); END=B['end']; CLOSE,WIDE,RUN=OPEN-12,ALL-6,ALL; FLY=BACK=10**6
COLS,ROWS,CW,CH,HEAD,EDGE=5,4,.44,.372,.27,.05; BW=COLS*CW+2*EDGE; BH=ROWS*CH+HEAD+2*EDGE; DW,DH,DEEP=.355,.285,.10
AT=Vector((-.80,.42,0)); PX=.93

def picture(path,glow,name='pic',coat=.3):
    im=bpy.data.images.load(os.path.abspath(path),check_existing=True)
    def f(nt,out):
        t=N(nt,'ShaderNodeTexImage'); t.image=im; t.extension='EXTEND'; p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.35; p.inputs['Coat Weight'].default_value=coat; p.inputs['Specular IOR Level'].default_value=coat
        L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); a=N(nt,'ShaderNodeAttribute',attribute_type='OBJECT',attribute_name='glow'); m=N(nt,'ShaderNodeMath',operation='ADD'); m.inputs[1].default_value=glow; L(nt,a.outputs['Fac'],m.inputs[0]); L(nt,m.outputs[0],p.inputs['Emission Strength']); L(nt,p.outputs[0],out.inputs[0])
    return mat(name,f),im.size[0]/im.size[1]
def stripes(nt,out):
    c=N(nt,'ShaderNodeTexCoord'); w=N(nt,'ShaderNodeTexWave',bands_direction='DIAGONAL'); w.inputs['Scale'].default_value=9; L(nt,c.outputs['Object'],w.inputs[0]); r=N(nt,'ShaderNodeValToRGB'); r.color_ramp.interpolation='CONSTANT'; r.color_ramp.elements[0].color=rgb('#F6F1E6'); r.color_ramp.elements[1].position=.5; r.color_ramp.elements[1].color=rgb('#C9251E')
    p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.5; L(nt,w.outputs['Fac'],r.inputs[0]); L(nt,r.outputs[0],p.inputs['Base Color']); L(nt,p.outputs[0],out.inputs[0])
RED=mat('red',plain('#B3170F',.32,coat=.6)); GOLD=mat('gold',plain('#FFC24A',.24,metal=.9,emit=.28)); NUMBER=mat('number',plain('#FFE6A0',.3,emit=1.5)); INSIDE=mat('inside',plain('#2A1712',.7)); STRIPE=mat('stripe',stripes); PAPER=mat('paper',plain('#F4F1EA',.55,emit=.25))

def quads(name,faces,mats,parent):
    """Faces of four corners, each with its material and where it reads its picture."""
    me=bpy.data.meshes.new(name); v=[c for q,_,_ in faces for c in q]; me.from_pydata(v,[],[tuple(range(4*i,4*i+4)) for i in range(len(faces))]); uv=me.uv_layers.new()
    for m in mats: me.materials.append(m)
    for i,(_,k,u) in enumerate(faces):
        me.polygons[i].material_index=k
        for j in range(4): uv.data[4*i+j].uv=u[j] if u else (0,0)
    return link(bpy.data.objects.new(name,me),parent)
def box(name,x0,x1,y0,y1,z0,z1,m,parent,bevel=.008):
    p=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)]; me=bpy.data.meshes.new(name); me.from_pydata(p,[],[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]); me.materials.append(m); o=link(bpy.data.objects.new(name,me),parent); b=o.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=3; return o
def words(text,size,at,m,parent,deep=.008,wide=None):
    c=bpy.data.curves.new('t','FONT'); c.body=text; c.font=FONT; c.size=size; c.align_x='CENTER'; c.align_y='CENTER'; c.extrude=deep; c.bevel_depth=.0016; c.resolution_u=4; c.materials.append(m); o=link(bpy.data.objects.new('t',c),parent); o.location=at; o.rotation_euler=(pi/2,0,0)
    if wide:
        bpy.context.view_layer.update(); o.scale=(min(1,wide/o.dimensions.x),)*3
    return o
FONT=bpy.data.fonts.load(os.path.abspath(A['font'])) if 'font' in A else None

# ---------------------------------------------------------------- the calendar: its front is at y=0, its foot at z=0
fall=empty('fall'); FACE,ratio=picture(A['face'],.30,'face'); files=sorted(glob.glob(os.path.abspath(A['pics'])+'/*'))
TOP=BH-EDGE-HEAD; bw,bh=BW-2*EDGE,TOP-EDGE
sx=min(1,(bw/bh)/ratio); sz=min(1,ratio/(bw/bh))                  # the painting covers the front, cut to its shape
U=lambda x,z:(.5+sx*(x/bw),.5+sz*((z-EDGE)/bh-.5))
order=[13,6,18,2,11, 9,16,1,20,4, 3,12,7,15,19, 17,5,14,10,8]
FIRST,SECOND,THIRD,OUT=(1,2),(1,3),(2,0),(2,1)                     # row from the top, column: the boxes we look at
main=[FIRST,OUT,SECOND,THIRD]; rest=[(r,c) for r in range(ROWS) for c in range(COLS) if (r,c) not in main]; which={b:files[i%len(files)] for i,b in enumerate(main+rest)}
opens={FIRST:OPEN,SECOND:TWO,THIRD:THREE,OUT:FLY-10}
far=lambda b:((b[0]-2)**2+(b[1]-1)**2)**.5
for b in rest: opens[b]=int(ALL+3.2*far(b))
if 'beats' in A: opens={b:OPEN if b==FIRST else int(ALL+2.4*far(b)) for b in main+rest}
front=[]; walls=[]; doors={}
for r in range(ROWS):
    for c in range(COLS):
        x=-BW/2+EDGE+CW*(c+.5); z=TOP-CH*(r+.5); X=[x-CW/2,x-DW/2,x+DW/2,x+CW/2]; Z=[z-CH/2,z-DH/2,z+DH/2,z+CH/2]
        for i in range(3):
            for j in range(3):
                if i==j==1: continue
                q=[(X[i],Z[j]),(X[i+1],Z[j]),(X[i+1],Z[j+1]),(X[i],Z[j+1])]; front.append(([(a,0,d) for a,d in q],0,[U(*p) for p in q]))
        x0,x1,z0,z1=X[1],X[2],Z[1],Z[2]; d=DEEP
        walls+=[([(x0,0,z0),(x0,d,z0),(x0,d,z1),(x0,0,z1)],0,None),([(x1,0,z0),(x1,0,z1),(x1,d,z1),(x1,d,z0)],0,None),([(x0,0,z0),(x1,0,z0),(x1,d,z0),(x0,d,z0)],0,None),([(x0,0,z1),(x0,d,z1),(x1,d,z1),(x1,0,z1)],0,None),([(x0,d,z0),(x1,d,z0),(x1,d,z1),(x0,d,z1)],0,None)]
        # the picture in the box
        m,ra=picture(which[(r,c)],.75); k=DW/DH; su,sv=min(1,k/ra),min(1,ra/k); uv=[(.5-su/2,.5-sv/2),(.5+su/2,.5-sv/2),(.5+su/2,.5+sv/2),(.5-su/2,.5+sv/2)]
        o=quads('pic',[([(-DW/2,0,-DH/2),(DW/2,0,-DH/2),(DW/2,0,DH/2),(-DW/2,0,DH/2)],0,uv)],[m],fall); o.location=(x,d-.012,z); o['glow']=0.
        # its door: hinged on the left, the painting outside, stripes inside
        h=empty('hinge',fall); h.location=(x0,-.002,z); g=.003; t=.007; q=[(x0+g,z0+g),(x1-g,z0+g),(x1-g,z1-g),(x0+g,z1-g)]; w=DW-g; e=DH/2-g
        quads('door',[([(g,0,-e),(w,0,-e),(w,0,e),(g,0,e)],0,[U(*p) for p in q]),([(g,t,-e),(g,t,e),(w,t,e),(w,t,-e)],1,None),([(w,0,-e),(w,t,-e),(w,t,e),(w,0,e)],2,None),([(g,0,e),(w,0,e),(w,t,e),(g,t,e)],2,None),([(g,0,-e),(g,t,-e),(w,t,-e),(w,0,-e)],2,None)],[FACE,STRIPE,PAPER],h)
        n=order[r*COLS+c]; words(str(n),.19 if n%3 else .23,(DW/2,-.012,0),NUMBER,h,.005); doors[(r,c)]=(h,o,x,z)
quads('front',front,[FACE],fall); quads('walls',walls,[INSIDE],fall)
box('left',-BW/2,-BW/2+EDGE,-.02,.16,0,BH,RED,fall); box('right',BW/2-EDGE,BW/2,-.02,.16,0,BH,RED,fall); box('foot',-BW/2,BW/2,-.02,.16,0,EDGE,RED,fall); box('head',-BW/2-.03,BW/2+.03,-.05,.17,TOP,BH,RED,fall,.014); box('back',-BW/2+.01,BW/2-.01,DEEP+.004,.15,.01,BH-.02,RED,fall)
words(A.get('title','20 JOURS DANS L’ESPACE'),.17,(0,-.055,TOP+(BH-TOP)/2),GOLD,fall,.012,BW-.24)
for s in(-1,1): box('line',-BW/2-.03,BW/2+.03,-.056,-.04,(TOP+.022 if s<0 else BH-.03),(TOP+.03 if s<0 else BH-.022),GOLD,fall,.002)

flash=bpy.data.lights.new('flash','POINT'); flash.color=(1,.86,.62); flash.shadow_soft_size=.08; fl=link(bpy.data.objects.new('flash',flash),fall)
def swing(f,b):
    t=(f-b)/30
    if t<0: return 0 if t<-.14 else .09*sin((t+.14)/.14*pi*2)**2       # it trembles first
    return 1.80*(1-exp(-9*t)*cos(2*pi*2.1*t))
for f in range(1,END+1):
    t=(f-LAND)/30
    if t<0: z=2.9*(1-((f-4)/(LAND-4))**2) if f>4 else 2.9; tilt=.10*(1-cl((f-4)/(LAND-4))); squash=0
    else: z=.16*abs(sin(2*pi*1.9*t))*exp(-6*t); tilt=-.075*exp(-4.2*t)*sin(2*pi*1.9*t); squash=.07*exp(-9*t)*cos(2*pi*3*t)
    late=sum(.006*exp(-(f-b)/4)*sin((f-b)*1.9) for b in opens.values() if f>=b)
    key(fall,'location',f,AT+Vector((0,0,z))); key(fall,'rotation_euler',f,(-.6*tilt,tilt+late,-.07)); key(fall,'scale',f,(1+.5*squash,1,1-squash))
    for b,(h,o,x,z) in doors.items():
        k=opens[b]
        if f>k-8 or f==1: key(h,'rotation_euler',f,(0,0,-swing(f,k)))
        if f>=k-1 or f==1: o['glow']=5.5*exp(-(f-k)/3.2) if f>=k else 0.; o.keyframe_insert('["glow"]',frame=f)
    last=max((b for b in opens if opens[b]<=f),key=lambda b:opens[b],default=FIRST); h,o,x,z=doors[last]; key(fl,'location',f,(x,-.16,z)); flash.energy=26*exp(-(f-opens[last])/2.6) if f>=opens[last] else 0; flash.keyframe_insert('energy',frame=f)
    # the person: it shakes them when it lands
    j=(exp(-6*t)*sin(2*pi*3*t) if t>=0 else 0); q=(.60,-.12) if CLOSE<=f<WIDE else (PX,-.05)
    key(person,'location',f,(q[0]+.02*sin(f*.05)+.02*j,q[1],.07-.03*abs(j))); key(person,'rotation_euler',f,(0,-.03*j,0)); key(person,'scale',f,(1+.02*j,1,1-.03*j))
for o in [fall,person,flash,fl]+[h for h,*_ in doors.values()]: linear(o)
if person.animation_data:
    for c in [c for l in person.animation_data.action.layers for st in l.strips for b in st.channelbags for c in b.fcurves]:
        for k in c.keyframe_points:
            if int(k.co.x)+1 in(CLOSE,WIDE): k.interpolation='CONSTANT'

# ---------------------------------------------------------------- the picture that leaves its box, on a card edged with light
_,src,x,z=doors[OUT]; card=empty('card'); m,ra=picture(which[OUT],.62,coat=0); w,h=1.0,1.0/1.34; k=1.34; su,sv=min(1,k/ra),min(1,ra/k); uv=[(.5-su/2,.5-sv/2),(.5+su/2,.5-sv/2),(.5+su/2,.5+sv/2),(.5-su/2,.5+sv/2)]
o=quads('photo',[([(-w/2,-.012,-h/2),(w/2,-.012,-h/2),(w/2,-.012,h/2),(-w/2,-.012,h/2)],0,uv)],[m],card); o['glow']=0.
box('edge',-w/2-.022,w/2+.022,-.010,.010,-h/2-.022,h/2+.022,mat('edge',plain('#FFB23E',.4,emit=2.6)),card,.006)
R=Euler((0,0,-.07)).to_matrix(); home=AT+R@Vector((x,DEEP-.03,z)); show=Vector((-.86,-.62,1.18))
for f in range(1,END+1):
    a=(f-FLY)/12; b=(f-BACK)/8; p=back(a,1.3) if f<BACK else 1-smooth(b)**1.2; on=FLY<=f<BACK+8
    s=DW/w*(1-p)+p*1.06; at=home.lerp(show,p); at.z+=.28*sin(pi*cl(p))*(1 if f<BACK else .6)+.012*sin(f*.16)*cl(p); at.x-=.18*sin(pi*cl(p))
    key(card,'location',f,at); key(card,'scale',f,(s,s,s)); key(card,'rotation_euler',f,(.05*cl(p)+.5*sin(pi*cl(p)),.075*cl(p)+.02*sin(f*.13)*cl(p),.16*cl(p)-.07*(1-p)+.7*sin(pi*cl(p))))
    for c in card.children: c.hide_render=not on; c.keyframe_insert('hide_render',frame=f)
    src.hide_render=on; src.keyframe_insert('hide_render',frame=f)
linear(card)

sparks((-1.75,.2,.05),LAND,rnd,(-.8,-.3,1.4),50); sparks((.15,.2,.05),LAND,rnd,(.4,-.3,1.4),50)
for i in range(22):
    o=link(bpy.data.objects.new('puff',pm)); o.visible_shadow=False; u=rnd.uniform(-1,1); far_=rnd.uniform(.3,1.1); big=rnd.uniform(.16,.30)
    for f in range(LAND-1,CLOSE+1):
        t=max(0,(f-LAND)/30); g=1-exp(-4.5*t); key(o,'location',f,(AT.x+u*(1.15+.5*far_*g),AT.y-.15-.45*far_*g,.04+big*.5+.22*t*far_)); s=big*(.5+1.1*g); key(o,'scale',f,(s,s,s*.8)); key(o,'rotation_euler',f,(0,i+.6*t,0))
        o.color=(1,1,1,.32*(1-cl(t/1.0))**1.2*(LAND<=f<CLOSE)); o.keyframe_insert('color',frame=f); o.hide_render=not LAND<=f<CLOSE; o.keyframe_insert('hide_render',frame=f)
    linear(o)

def shot(f):
    sh=.05*exp(-(f-LAND)/3) if f>=LAND else 0; face=Vector((PX+(float(A.get('mid',.5))-.5)*PW,0,.13+float(A.get('eyes',.80))*PH))
    if f<CLOSE:
        # from the face, back fast to the whole place
        z=1-smooth((f-2)/9); at=Vector((.12,-3.95+.15*f/CLOSE,1.42)); to=Vector((.03,0,1.22)).lerp(face,z); lens=35*(1+1.7*z); roll=1.4*sin(f*.05)-3*z*(1-z)*4; focus=(at-Vector((PX,-.05,1.3))).length
    elif f<WIDE:
        # the face and the door that opens
        p=(f-CLOSE)/(WIDE-CLOSE); e=p+.25*(1-exp(-8*p)); at=Vector((.06,-2.42+.22*e,1.30)); to=Vector((.0-.03*e,.2,1.23)); lens=40; roll=-1.5+1.2*p; focus=2.75; sh+=.02*exp(-(f-OPEN)/3) if f>=OPEN else 0
    else:
        # wide again; it drifts in, then runs to the boxes as they all open
        p=(f-WIDE)/(END-WIDE); e=smooth((f-RUN)/16); at=Vector((.10-.10*p,-3.8+.25*p,1.40)).lerp(Vector((-.10,-2.55,1.22)),e); to=Vector((.03,0,1.20)).lerp(Vector((-.13,.3,1.12)),e); lens=35; roll=1.2*sin(f*.05)*(1-e)-2.0*e; focus=(at-Vector((PX,-.05,1.3))).length
    at+=Vector((sh*sin(f*2.7),0,sh*cos(f*3.1))); to+=Vector((sh*.7*sin(f*3.3),0,sh*.9*cos(f*2.2)))
    return at,to,roll,lens,focus
film(shot,END,cuts=(CLOSE,WIDE),fstop=lambda f:1.6 if CLOSE<=f<WIDE else 1.3)
draw(END,lambda f:f)
