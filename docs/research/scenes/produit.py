"""A product that exists only here: a night light (a ball on its gold stand) and its box, on nothing, for the drawn scenes of `pub.cjs`.

`v/bin/python produit.py out=sprites front=front.png side=side.png moon=2k_moon.jpg saturn=2k_saturn.jpg ring=2k_saturn_ring_alpha.png galaxy=galaxy.jpg w=900 spp=24 [only=box] [f=0,12]`
Gives `box-00.png`... (0 to 23: it turns to face us; 24 to 39: the lid opens on the light), and `moon-00.png`, `saturn-00.png`, `galaxy-00.png`... (24 pictures of the ball turning).
"""
# ruff: noqa
import bpy,math,os,sys,time
from math import cos,pi,sin
from mathutils import Vector
A=dict(a.split('=',1) for a in sys.argv[1:] if '=' in a); OUT=os.path.abspath(A.get('out','sprites')); os.makedirs(OUT,exist_ok=True)
def rgb(h):
    f=lambda v:(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4); return tuple(f(int(h[i:i+2],16)/255) for i in(1,3,5))+(1,)
def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; R=S.render; R.engine='CYCLES'; c=S.cycles; c.samples=int(A.get('spp',24)); c.adaptive_threshold=.03; c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.denoising_input_passes='RGB_ALBEDO_NORMAL'; c.denoising_prefilter='ACCURATE'; c.max_bounces=6
    R.resolution_x=R.resolution_y=int(A.get('w',900)); R.film_transparent=True; R.use_persistent_data=True; R.image_settings.file_format='PNG'; R.image_settings.color_mode='RGBA'; S.view_settings.view_transform='Khronos PBR Neutral'
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.10,.13,.26,1); w.node_tree.nodes['Background'].inputs[1].default_value=.9
    for at,power,size,color in(((-3,-3.2,3.4),260,2.2,(1,.95,.88)),((3.4,-1.6,1.6),170,1.4,(.62,.72,1)),((.6,3.2,2.8),240,1.8,(.75,.6,1))):
        l=bpy.data.lights.new('l','AREA'); l.energy=power; l.size=size; l.color=color; o=bpy.data.objects.new('l',l); S.collection.objects.link(o); o.location=at; o.rotation_euler=(-Vector(at)).to_track_quat('-Z','Y').to_euler()
    return S
def look(S,at,to,lens):
    c=bpy.data.cameras.new('c'); c.lens=lens; o=bpy.data.objects.new('c',c); S.collection.objects.link(o); o.location=at; o.rotation_euler=(Vector(to)-Vector(at)).to_track_quat('-Z','Y').to_euler(); S.camera=o
def paint(color='#ffffff',rough=.4,metal=0,coat=0,image=None,glow=0,alpha=False):
    m=bpy.data.materials.new('m'); m.use_nodes=True; n=m.node_tree; p=n.nodes['Principled BSDF']; p.inputs['Base Color'].default_value=rgb(color); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal; p.inputs['Coat Weight'].default_value=coat
    if image:
        t=n.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(os.path.abspath(image)); n.links.new(t.outputs[0],p.inputs['Base Color'])
        if glow: n.links.new(t.outputs[0],p.inputs['Emission Color'])
        if alpha: n.links.new(t.outputs[1],p.inputs['Alpha'])
    elif glow: p.inputs['Emission Color'].default_value=rgb(color)
    p.inputs['Emission Strength'].default_value=glow; return m
def mesh(S,name,v,f,mats,uv=None,parent=None,which=None):
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); [me.materials.append(m) for m in mats]
    if uv:
        u=me.uv_layers.new(); [setattr(u.data[i],'uv',q) for i,q in enumerate(q for face in uv for q in face)]
    for i,p in enumerate(me.polygons): p.material_index=which[i] if which else 0
    o=bpy.data.objects.new(name,me); S.collection.objects.link(o); o.parent=parent; return o
def shoot(S,name): S.render.filepath=f'{OUT}/{name}.png'; t=time.time(); bpy.ops.render.render(write_still=True); print('drawn',name,round(time.time()-t,1),flush=True)
only=A.get('only','box,moon,saturn,galaxy').split(','); pick=[int(x) for x in A['f'].split(',')] if 'f' in A else None

def box():
    S=fresh(); look(S,(0,-6.4,2.15),(0,0,.80),62); top=bpy.data.objects.new('t',None); S.collection.objects.link(top); a,b,h,e=.72,.50,1.34,.018
    art,edge,navy,gold=paint(image=A['front'],rough=.32,coat=.6),paint(image=A['side'],rough=.32,coat=.6),paint('#1a1450',.32,coat=.6),paint('#ffcf6b',.4,glow=5)
    F=[(0,0),(1,0),(1,1),(0,1)]
    # four walls with their thickness, the bottom lit from inside
    v=[(-a,-b,0),(a,-b,0),(a,-b,h),(-a,-b,h),(a,b,0),(a,b,h),(-a,b,0),(-a,b,h)]; q=[(x*(1-e/a),y*(1-e/b),z) for x,y,z in v]
    o=mesh(S,'box',v+q,[(0,1,2,3),(1,4,5,2),(4,6,7,5),(6,0,3,7),(9,8,11,10),(12,9,10,13),(14,12,13,15),(8,14,15,11),(3,2,10,11),(2,5,13,10),(5,7,15,13),(7,3,11,15)],[art,edge,navy,gold],[F]*12,top,[0,1,0,1,3,3,3,3,2,2,2,2])
    mesh(S,'light',[(-a*.97,-b*.96,h*.5),(a*.97,-b*.96,h*.5),(a*.97,b*.96,h*.5),(-a*.97,b*.96,h*.5)],[(0,1,2,3)],[paint('#ffd98a',glow=14)],parent=top)
    hinge=bpy.data.objects.new('h',None); S.collection.objects.link(hinge); hinge.parent=top; hinge.location=(0,b+.012,h+.006); k=.012; d=.17
    lid=[(x,y,z) for z in(.012,-d) for x,y in((-a-k,-2*b-2*k),(a+k,-2*b-2*k),(a+k,k*0),(-a-k,k*0))]
    mesh(S,'lid',lid,[(0,1,2,3),(4,5,1,0),(5,6,2,1),(6,7,3,2),(7,4,0,3)],[navy,paint('#ffc94d',.25,metal=1)],parent=hinge,which=[0,0,0,0,0])
    s=bpy.data.lights.new('in','POINT'); s.energy=0; s.color=(1,.8,.45); s.shadow_soft_size=.2; so=bpy.data.objects.new('in',s); S.collection.objects.link(so); so.parent=top; so.location=(0,0,h+.25); so.visible_camera=False; so.visible_glossy=False
    for i in pick or range(40):
        t=min(1,i/23); t=1-(1-t)**2; top.rotation_euler=(0,0,math.radians(-118+94*t)); u=max(0,(i-23)/16); u=1-(1-u)**2.2; hinge.rotation_euler=(math.radians(-112*u),0,0); s.energy=55*u; shoot(S,f'box-{i:02d}')

def lamp(kind):
    S=fresh(); look(S,(0,-6.4,1.55),(0,0,.86),98); gold=paint('#e8b04a',.22,metal=1); dark=paint('#1a1450',.3,coat=.7)
    def ball(r,at,m,parent=None,flat=1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=48,radius=r,location=at); o=bpy.context.object; o.scale[2]=flat; o.data.materials.append(m); bpy.ops.object.shade_smooth(); o.parent=parent; return o
    for r,z,h,m in((.46,.04,.08,dark),(.40,.095,.03,gold),(.05,.20,.20,gold)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=h,location=(0,0,z)); o=bpy.context.object; o.data.materials.append(m); b=o.modifiers.new('b','BEVEL'); b.width=.012; b.segments=3; bpy.ops.object.shade_smooth()
    LEAN=.36; R=.56 if kind!='saturn' else .47; at=(0,0,1.0)
    c=bpy.data.curves.new('arm','CURVE'); c.dimensions='3D'; c.bevel_depth=.022; c.bevel_resolution=6; p=c.splines.new('POLY'); n=40; p.points.add(n); q=.70   # half a circle that holds the ball by its two ends
    for i in range(n+1): g=-pi/2-LEAN+pi*i/n; p.points[i].co=(q*cos(g),.0,1.0+q*sin(g),1)
    o=bpy.data.objects.new('arm',c); S.collection.objects.link(o); c.materials.append(gold); o.rotation_euler=(0,0,.0)
    tilt=bpy.data.objects.new('tilt',None); S.collection.objects.link(tilt); tilt.location=at; tilt.rotation_euler=(.34,.30,0) if kind=='saturn' else (0,LEAN,0)
    b=ball(R,(0,0,0),paint(image=A[kind],rough=.55,glow={'moon':.62,'saturn':.55,'galaxy':3.4}[kind],coat=.35 if kind=='galaxy' else 0),tilt,.92 if kind=='saturn' else 1)
    if kind=='saturn':   # the ring stays inside the arm: nothing goes through anything
        o.hide_render=True; n=128; v=[(r*cos(2*pi*i/n),r*sin(2*pi*i/n),0) for r in(.58,.98) for i in range(n)]
        mesh(S,'ring',v,[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)],[paint(image=A['ring'],rough=.7,glow=.5,alpha=True)],[[(0,.5),(0,.5),(1,.5),(1,.5)]]*n,tilt)
        bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=.028,depth=.36,location=(0,0,.40)); bpy.context.object.data.materials.append(gold)
    else:   # the two pins the ball turns on, and the foot of the arm
        for z in(-.63,.63): bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=.020,depth=.17,location=(0,0,z)); q=bpy.context.object; q.data.materials.append(gold); q.parent=tilt
        bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=.03,depth=.14,location=(0,0,.24)); bpy.context.object.data.materials.append(gold)
    for i in pick or range(24): b.rotation_euler=(0,0,{'moon':2.9,'galaxy':3.1}.get(kind,2.2)+math.radians(3.2)*i); shoot(S,f'{kind}-{i:02d}')
for k in only: box() if k=='box' else lamp(k)
