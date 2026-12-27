"""A panel lights up behind the person, a word of neon tips beside them, a telephone falls from above and leans; the camera goes to its screen, which runs and stops; pills come out of it one by one, then it leaves.

How to run it: see `stage.py`. In `in=`: `screen/0001.png`... and `pill-1.png`... (drawn by `ecrans.cjs`), and `sun=2k_sun.jpg`, what the panel shows.
`beats=beats.json`: `panel`, `neon` (the word is there), `phone` (it lands; the person leaves the picture soon after, the take may end there), `dive` (the camera is at the screen),
`stop` (the screen stops), `p1`, `p2`... (each pill), `gone` (it has left). `word=LONG`: what the neon says. `screen0=60`: picture where the screen starts to run.
It says before drawing if something reaches the person.
"""
# ruff: noqa
from stage import *
B=json.load(open(A['beats'],encoding='utf-8')); T=B['beats']; END=B['end']; FIRST=int(A.get('first',1)); COUNT=len([p for p in os.listdir(IN+'/person') if p.endswith('.png')])
PANEL,NEON,PHONE,DIVE,STOP,GONE=(T[k] for k in('panel','neon','phone','dive','stop','gone')); PILLS=[T[k] for k in sorted(k for k in T if k[0]=='p' and k[1:].isdigit())]
PX,PZ=(float(v) for v in A.get('at','0,0').split(',')); person.location=(PX,0,PZ); HX=float(A.get('headx',.02))*PW; FACE=Vector((PX+HX,0,PZ+float(A.get('head',.68))*PH))
FONTS=os.path.join(H,'../../../assets/fonts')
def tex(nt,name,ext='CLIP'): t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(f'{IN}/{name}',check_existing=True); t.extension=ext; return t
def seen(o,f0,f1=None):
    for f,h in((1,f0>1),(f0,False))+(((f1,True),) if f1 else ()): o.hide_render=h; o.keyframe_insert('hide_render',frame=f)
def slab(name,w,h,d,r,front,side,parent=None,bev=.010):
    """A rounded tile, w by h by d, its front toward the camera with the picture on it."""
    n=12; pts=[]
    for cx,cz,a0 in((w/2-r,h/2-r,0),(-w/2+r,h/2-r,pi/2),(-w/2+r,-h/2+r,pi),(w/2-r,-h/2+r,1.5*pi)): pts+=[(cx+r*cos(a0+pi/2*i/n),cz+r*sin(a0+pi/2*i/n)) for i in range(n+1)]
    m=len(pts); vs=[(x,-d/2,z) for x,z in pts]+[(x,d/2,z) for x,z in pts]; fs=[tuple(range(m-1,-1,-1)),tuple(range(m,2*m))]+[(i,(i+1)%m,m+(i+1)%m,m+i) for i in range(m)]
    me=bpy.data.meshes.new(name); me.from_pydata(vs,[],fs); uv=me.uv_layers.new()
    for l in me.loops: v=me.vertices[l.vertex_index].co; uv.data[l.index].uv=(v.x/w+.5,v.z/h+.5)
    me.materials.append(side); me.materials.append(front or side); me.polygons[0].material_index=1 if front else 0
    for p in me.polygons: p.use_smooth=True
    me.update(); o=link(bpy.data.objects.new(name,me),parent); b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=4; b.limit_method='ANGLE'; b.angle_limit=.9; w_=o.modifiers.new('n','WEIGHTED_NORMAL'); w_.keep_sharp=True; return o
def shown(k,rough=.12,make=None,deep=1.35):
    """What a screen shows: it gives light, and the glass over it mirrors the place. The alpha of the object: how bright."""
    def f(nt,out):
        t=make(nt); gm=N(nt,'ShaderNodeGamma'); gm.inputs[1].default_value=deep; L(nt,t,gm.inputs[0]); t=gm.outputs[0]; oi=N(nt,'ShaderNodeObjectInfo'); m=N(nt,'ShaderNodeMath',operation='MULTIPLY'); m.inputs[1].default_value=k; L(nt,oi.outputs['Alpha'],m.inputs[0])
        p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value=(.004,.004,.006,1); p.inputs['Roughness'].default_value=rough; p.inputs['Specular IOR Level'].default_value=.22; L(nt,t,p.inputs['Emission Color']); L(nt,m.outputs[0],p.inputs['Emission Strength']); L(nt,p.outputs[0],out.inputs[0])
    return f
DARK=mat('dark',plain('#17161C',.28,metal=.6,coat=.5)); STEEL=mat('steel',plain('#E8A24A',.22,metal=1))

# ---------------------------------------------------------------- the panel: the sun lives in it
QW,QH=(float(v) for v in A.get('panelsize','1.15,.86').split(',')); QAT=Vector([float(v) for v in A.get('panelat','-.82,.75,1.02').split(',')]); panel=empty('panel')
def sunny(nt):
    tc=N(nt,'ShaderNodeTexCoord'); mp=N(nt,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=(.46,.70,1); L(nt,tc.outputs['UV'],mp.inputs[0]); t=tex(nt,A.get('sun','2k_sun.jpg'),'REPEAT'); L(nt,mp.outputs[0],t.inputs[0])
    for f in(1,END): mp.inputs['Location'].default_value=(.1+.0016*f,.15,0); mp.inputs['Location'].keyframe_insert('default_value',frame=f)
    return t.outputs[0]
q=slab('panel',QW,QH,.05,.05,mat('sunny',shown(1.15,make=sunny,deep=1.5)),DARK,panel,.008); fr=slab('edge',QW+.04,QH+.04,.04,.065,None,STEEL,panel,.008); fr.location=(0,.03,0)
glow=bpy.data.lights.new('glow','AREA'); glow.shape='RECTANGLE'; glow.size=QW; glow.size_y=QH; glow.color=(1,.55,.18); go_=link(bpy.data.objects.new('glow',glow),panel); go_.location=(0,-.05,0); go_.rotation_euler=(pi/2,0,0); go_.visible_camera=False
for f in range(1,END+1):
    t=(f-PANEL)/30; c=cl((f-PANEL+9)/9); on=(1 if t>.02 else 0)*(1+1.4*exp(-max(0,t)*7))*(.35 if 0<t<.10 and f%2 else 1)
    key(panel,'location',f,QAT+Vector((-1.9*(1-out3(c)),.5*(1-out3(c)),.012*sin(f*.08)-.03*wob(t,2.6,5)))); key(panel,'rotation_euler',f,(.03*sin(f*.05),-.04+.05*wob(t,2.2,4),.30-.9*(1-out3(c)))); q.color=(1,1,1,on); q.keyframe_insert('color',frame=f); glow.energy=26*on; glow.keyframe_insert('energy',frame=f)
linear(panel); linear(q); linear(glow); [seen(o,max(1,PANEL-8)) for o in(q,fr)]

# ---------------------------------------------------------------- the word of neon: it falls on its foot, tips, flickers and stays
WORD=A.get('word','LONG'); NEONC=tuple(float(v) for v in A.get('neoncolor','.03,.62,1').split(',')); neon=empty('neon'); NAT=Vector([float(v) for v in A.get('neonat','.34,.42,1.17').split(',')]); NS=float(A.get('neonsize',.54))
fo=bpy.data.fonts.load(os.path.join(FONTS,A.get('neonfont','poppins/Poppins-SemiBold.ttf'))); cu=bpy.data.curves.new('word','FONT'); cu.body=WORD; cu.font=fo; cu.size=NS; cu.fill_mode='NONE'; cu.bevel_depth=NS*.013; cu.bevel_resolution=5; cu.offset=-NS*.022; cu.space_character=1.08
def tube(nt,out): oi=N(nt,'ShaderNodeObjectInfo'); e=N(nt,'ShaderNodeEmission'); L(nt,oi.outputs['Color'],e.inputs[0]); L(nt,oi.outputs['Alpha'],e.inputs[1]); L(nt,e.outputs[0],out.inputs[0])
wo_=link(bpy.data.objects.new('word',cu),neon); wo_.rotation_euler=(pi/2,0,0); cu.materials.append(mat('tube',tube)); 
bc=cu.copy(); bc.fill_mode='BOTH'; bc.extrude=NS*.085; bc.bevel_depth=NS*.012; bc.offset=0; bc.materials.clear(); bc.materials.append(mat('letter',plain(A.get('letter','#101C33'),.30,coat=.7))); wb=link(bpy.data.objects.new('letters',bc),neon); wb.rotation_euler=(pi/2,0,0); wb.location=(0,NS*.112,0); wo_.visible_shadow=False
bpy.context.view_layer.update(); NW=wo_.dimensions.x; NH=wo_.dimensions.y
wl=[]
for x in(.2,.5,.8): l=bpy.data.lights.new('nl','POINT'); l.color=NEONC; l.shadow_soft_size=.08; lo=link(bpy.data.objects.new('nl',l),neon); lo.location=(NW*x,-.10,NH*.5); lo.visible_camera=False; wl.append(l)
for f in range(1,END+1):
    t=(f-NEON)/30; c=cl((f-NEON+9)/9); tip=1-exp(-5.2*max(0,t))*cos(11*max(0,t)) if t>0 else 0; on=0 if t<-.10 else (1 if t>.16 else (1 if (f-NEON)%3 else .15))
    key(neon,'location',f,NAT+Vector((0,0,1.5*(1-c)**1.5))); key(neon,'rotation_euler',f,(0,math.radians(float(A.get('tip',-9)))*-tip*-1,-.16)); wo_.color=(*NEONC,(.12+5*on*(1+.8*exp(-max(0,t)*5)))); wo_.keyframe_insert('color',frame=f)
    for l in wl: l.energy=5.5*on; l.keyframe_insert('energy',frame=f)
linear(neon); linear(wo_); [linear(l) for l in wl]; [seen(o,max(1,NEON-9)) for o in(wo_,wb)]

# ---------------------------------------------------------------- the telephone
FW=float(A.get('phonew',.40)); FH=FW*1560/760; FAT=Vector([float(v) for v in A.get('phoneat','.98,-.34,.74').split(',')]); FAR=Vector([float(v) for v in A.get('phoneto','2.9,-.55,1.12').split(',')]); ph=empty('phone'); S0=int(A.get('screen0',PHONE-8))
def running(nt):
    t=N(nt,'ShaderNodeTexImage'); t.image=bpy.data.images.load(IN+'/screen/0001.png'); t.image.name='SCREEN'; t.extension='EXTEND'; return t.outputs[0]
sc=slab('screen',FW,FH,.006,FW*.135,mat('running',shown(1.0,.08,running)),DARK,ph,.001); sc.location=(0,-.022,0); bo=slab('body',FW+.030,FH+.030,.042,FW*.135+.015,None,DARK,ph,.012); ri=slab('rim',FW+.038,FH+.038,.020,FW*.135+.019,None,STEEL,ph,.008); ri.location=(0,.002,0); fp=[sc,bo,ri]
for x,z,h in((-FW/2-.022,.19*FH/.8,.07),(-FW/2-.022,.08*FH/.8,.07),(FW/2+.022,.13*FH/.8,.11)): b_=slab('key',.010,h,.016,.004,None,STEEL,ph,.002); b_.location=(x,0,z); fp.append(b_)
pl=bpy.data.lights.new('sl','AREA'); pl.shape='RECTANGLE'; pl.size=FW; pl.size_y=FH; pl.color=(1,.62,.42); pl.energy=5; po=link(bpy.data.objects.new('sl',pl),ph); po.location=(0,-.05,0); po.rotation_euler=(pi/2,0,0); po.visible_camera=False
for f in range(1,END+1):
    t=(f-PHONE)/30; c=cl((f-PHONE+10)/10); g=cl((f-GONE+9)/9)**2; turn=smooth((f-PHONE-4)/12)
    m=smooth((f-PHONE-5)/(DIVE-PHONE-3)); key(ph,'location',f,FAT.lerp(FAR,m)+Vector((0,-.25*sin(pi*m),0))+Vector((.03*sin(f*.05)+2.4*g,0,2.0*(1-c**1.7)+.055*wob(t,1.9,3.6)+.010*sin(f*.09)+.5*g))); key(ph,'rotation_euler',f,(math.radians(-5)+.25*(1-c)+.06*wob(t,2.3,3)*0,math.radians(9)*(1-.55*turn)+.42*(1-c)+.17*wob(t,1.7,2.8)+.7*g,math.radians(-15)*(1-.6*turn)-.9*(1-c)+.10*wob(t,1.4,2.4)+.26*sin(max(0,f-DIVE)*.052)*smooth((f-DIVE)/12)*(1-.6*smooth((f-PILLS[0]+20)/20) if PILLS else 1)))
linear(ph); [seen(o,max(1,PHONE-11),GONE+1) for o in fp]

# ---------------------------------------------------------------- the pills: each comes out of the screen, grows and stays in front
for i,f0 in enumerate(PILLS):
    im=bpy.data.images.load(f'{IN}/pill-{i+1}.png'); w0,h0=im.size; PHH=float(A.get('pillh',.150)); PWW=PHH*w0/h0; e=empty(f'pill{i}',ph)
    def face(nt,out,name=f'pill-{i+1}.png'):
        t=tex(nt,name,'EXTEND'); p=N(nt,'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value=.5; p.inputs['Specular IOR Level'].default_value=.2; L(nt,t.outputs[0],p.inputs['Base Color']); L(nt,t.outputs[0],p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value=.04; L(nt,p.outputs[0],out.inputs[0])
    o=slab(f'pl{i}',PWW,PHH,.05,PHH*.46,mat(f'face{i}',face),mat(f'side{i}',plain('#E8791B',.3,coat=.6)),e,.012); at=Vector([(.365,-.10,.195),(.545,-.12,.015),(.475,-.10,-.165)][i%3]) if 'pillat' not in A else Vector([float(v) for v in A['pillat'].split(';')[i].split(',')])
    for f in range(1,END+1):
        t=(f-f0)/30; c=cl((f-f0+7)/7); z=max(1e-3,(.25+.75*back(c,2.2)) if c>0 else 0); key(e,'location',f,Vector((.02,-.09,at.z*.5)).lerp(at,out3(c))+Vector((0,-.10*sin(pi*c)-.02*wob(t,3,6),.006*sin(f*.11+i)))); key(e,'scale',f,(z,z,z)); key(e,'rotation_euler',f,(.5*(1-c),(.05,-.035,.04)[i%3]+.12*wob(t,2.4,4),(-.5 if i%2 else .5)*(1-c)))
    linear(e); seen(o,max(1,f0-6),GONE+1)

# ---------------------------------------------------------------- nothing reaches the person
im=bpy.data.images.load(IN+'/person/0001.png'); a,b=im.size; px=np.empty(a*b*4,np.float32); im.pixels.foreach_get(px); on=np.where((px.reshape(b,a,4)[...,3]>.3).any(0))[0]; LEFT,RIGHT=PX+(on[0]/a-.5)*PW,PX+(on[-1]/a-.5)*PW; bad=[]
if FAT.y+.30>0 and FAT.x-FW/2-.08<RIGHT: bad.append('the telephone')
if QAT.y-QW/2*sin(.95)<.05: bad.append('the panel')
if NAT.y-.05-NW*sin(.16)<.05: bad.append('the word')
print('REACHES THE PERSON: '+', '.join(bad) if bad else 'nothing reaches the person',flush=True)

# ---------------------------------------------------------------- the camera
def shot(f):
    o=out3((f-3)/11); g=f/END; beat=sum(exp(-(f-a)/3)*k for a,k in [(PANEL,.5),(NEON,.8),(PHONE,1.2)]+[(p,.35) for p in PILLS] if f>=a); d=smooth((f-DIVE+13)/14); r=smooth((f-NEON+12)/14)*.6+smooth((f-PHONE+14)/14)*.4
    near=FACE+Vector((.05,-1.15,.03)); far=Vector((.02-.05*g+.20*r,-2.75-.16*r,PZ+.60*PH+.02)); at=near.lerp(far,o); to=FACE.lerp(Vector((.02+.17*r,0,PZ+.60*PH)),o)
    e=cl((f-DIVE)/(END-DIVE)); w=smooth((f-PILLS[0]+14)/16) if PILLS else 0; sa=FAR+Vector((-.16+.10*e+.30*w,-1.62-.14*w+.24*e*(1-w),.03)); at=at.lerp(sa,d); to=to.lerp(FAR+Vector((-.01+.27*w,0,.005)),d); at+=Vector((.012*beat*sin(f*2.7),0,.016*beat*cos(f*3.1)))
    return at,to,1.4*sin(f*.045)+4*(1-o)-4*sin(pi*d),52-10*o-2*d,(at-Vector((PX,0,at.z))).length*(1-d)+(at-FAR).length*d
film(shot,END,fstop=lambda f:2.0 if f<DIVE else 2.8)
MANY=len(os.listdir(IN+'/screen'))
def picture(f): im=bpy.data.images['SCREEN']; im.filepath=IN+'/screen/%04d.png'%max(1,min(MANY,f-S0+1)); im.reload(); return max(1,min(COUNT,f-FIRST+1))
draw(END,picture)
