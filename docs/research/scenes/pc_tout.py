"""Makes the eight 3D scenes of the demo in true 1080p on a Windows computer with a graphics card, from public files only.

`uv run --no-project --python 3.13 --with ... python pc_tout.py <commit> [try] [film] [only=cadeau,ruban] [spp=32]`, inside the folder that will hold everything (`rendus-3d`).
It never leaves that folder: the code comes from the public repository at that commit, the clips from NASA, places from Poly Haven, planets from Solar System Scope,
the microscope from Objaverse; the people are cut out again there. `try`: one small picture and one large per scene, with the time each takes, before the films. Stopped, it goes on where it was; `journal.txt` says where it is.
Films: `videos/`. Needs `ffmpeg`, and Blender 5 (the newest installed, or the one named in `BLENDER`).
"""
# ruff: noqa
import glob,json,os,re,shutil,subprocess,sys,time,urllib.parse,urllib.request
os.chdir(os.path.dirname(os.path.abspath(__file__))); sha=sys.argv[1]; TRY='try' in sys.argv[2:]; O=dict(a.split('=',1) for a in sys.argv[2:] if '=' in a)
open('journal.txt','w').close(); LOW=getattr(subprocess,'BELOW_NORMAL_PRIORITY_CLASS',0); T0=time.time(); 
def say(*a):
    """In the window, and in `journal.txt`."""
    t=f'[{(time.time()-T0)/60:5.1f} min] '+' '.join(map(str,a)); print(t,flush=True)
    with open('journal.txt','a',encoding='utf-8') as f: f.write(t+'\n')
def failed(kind,e,where):
    import traceback; say('ARRET',''.join(traceback.format_exception(kind,e,where))[-1800:])
sys.excepthook=failed
def stop(t): say('ARRET',t); sys.exit(1)
def run(*a,low=LOW):
    p=subprocess.run([str(x) for x in a],creationflags=low,stderr=subprocess.PIPE,text=True,errors='replace')
    if p.returncode: stop(f'{a[0]} {a[1]}\n'+p.stderr[-1500:])
def get(url,to):
    """One file, whole or not at all."""
    if os.path.exists(to): return to
    os.makedirs(os.path.dirname(to) or '.',exist_ok=True); q=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
    for n in range(4):
        try:
            with urllib.request.urlopen(q,timeout=60) as r,open(to+'.part','wb') as f:
                shutil.copyfileobj(r,f,1<<20); size=r.headers.get('Content-Length')
            if size and int(size)!=os.path.getsize(to+'.part'): raise OSError('cut short')
            os.replace(to+'.part',to); return to
        except OSError as e:
            say('nouvel essai',url.rsplit('/',1)[-1],e); time.sleep(3*(n+1))
    stop('telechargement impossible : '+url)
# ---------------------------------------------------------------- what the scenes are made of
CODE=f'code-{sha[:8]}/'; SC=CODE+'docs/research/scenes/'; RAW=f'https://raw.githubusercontent.com/BaldW1N69/CutKiller/{sha}/'
NASA=lambda n:'https://images-assets.nasa.gov/video/'+urllib.parse.quote(n)+'/'+urllib.parse.quote(n)+'~orig.mp4'
CLIPS={'gravity':'How Do We Do Research in Zero Gravity','big':'How Big is Space','where':'Where Does Space Begin_ - Horizontal Video','moon':'Why Does the Moon Look Larger at the Horizo'}
PLACE={'hangar':'small_hangar_01','snow':'dikhololo_night','shop':'artist_workshop'}; SSS='https://www.solarsystemscope.com/textures/download/'
# the person: clip, first second, pictures, how, height kept (what is under it is a caption of the clip)
PEOPLE={'gift':('gravity',68.3467,104,['room','quick','chair=.45'],0),'air':('gravity',105.4,163,['room','quick','chair=.45'],0),'big':('big',5.65,125,['quick'],758),'where':('where',5.9,126,['quick'],834),'moon':('moon',68.7133,167,['quick'],0)}
ROOM=['skin=1.35','tint=1.06,1.01,.94','shade=.40,30','edge=#FFD9A0,.5,.022,35']; WARM='eq=contrast=1.13:saturation=1.16:gamma=.97,vignette=a=PI/7'; CALM='eq=contrast=1.10:saturation=1.12:gamma=.98,vignette=a=PI/7'
b=lambda start,end,**k:{'start':start,'end':end,'beats':{n.strip('_'):v for n,v in k.items()}}
# scene: file, person, place, words, arguments, colours, clip of the voice, its second, pictures kept, voice cut at, sounds, pictures to try
SCENES={
'cadeau':('cadeau.py','gift','hangar',b(1.7133,153,hit=15,shake=24,open=53,word=113),['word=GRAVITY','tall=1.5','face=.71','mid=.43',*ROOM],WARM,'gravity',65,153,None,'cadeau',118),
'ruban':('ruban.py','air','hangar',b(1.4,163,_1=16,_2=48,_3=75,_4=137),['tall=2.3',*ROOM],WARM,'gravity',104,163,None,'ruban',98),
'microscope':('voiture.py','air','hangar',b(1.4,163,right=16,left=48,top=75,land=137),['thing=microscope.glb','long=.8','at=0,.02','tall=2.3','land=1.55','rolls=90,180'],WARM,'gravity',103.995,153,5.04,'microscope',60),
'imprimante':('imprimante.py','moon','hangar',b(1.7133,167,land=12,fire=23,roll=41,total=96,jam=122),['ticket=ticket.png','slips=slips','stop=.36,.66','tall=1.8'],WARM,'moon',66.995,160,5.29,'imprimante',100),
'portique':('portique.py','where','hangar',b(5.9,126,gantry=25,s1=25,s2=34,s3=44,b1=80,b2=93,view=93),['tall=1.32','globe=earth.jpg','tint=.96,1,.96','shade=.45,35','edge=#FFD9A0,.5,.022,40'],WARM,'where',0,126,3.61,'portique',60),
'anneau':('anneau.py','big','stars',b(5.217,122,open=45,draw=76,all=104),['tall=1.45','space=1','sun=2k_sun.jpg','first=14','head=.62','tint=1.06,1.01,.94','skin=1.35','edge=#FFA850,1.6,.06,90'],WARM,'big',0,122,3.95,'anneau',104),
'geant':('geant.py','big','snow',b(5.217,72,_1=31,_2=44),['tall=1.55','first=14','head=.62','world=1.0','turn=200','edge=#FF9A48,1.6,.05,170','tint=1.0,1,.98'],CALM,'big',0,72,None,'geant',50),
'fiche':('fiche.py','moon','shop',b(1.7133,184,card=12,m1=24,m2=36,stamp=96,clock=142,**{'in':149}),['tall=1.30','world=.6','shade=.35,150','edge=#FFE2B0,.4,.022,140','tint=.97,1,.95'],CALM,'moon',67,184,None,'fiche',112)}
only=O['only'].split(',') if 'only' in O else list(SCENES)
PLANETS=['2k_mercury','2k_venus_atmosphere','2k_mars','2k_jupiter','2k_saturn','2k_uranus','2k_neptune','2k_sun','2k_moon']
def sources():
    for f in ['stage.py','person.py','son.py',*(SCENES[s][0] for s in SCENES),*('sons/'+SCENES[s][10]+'.json' for s in SCENES)]: get(RAW+'docs/research/scenes/'+f,SC+f)
    for f in ('carton','choc-sourd','cuir','glisse-1','glisse-2','glisse-4','ouverture','plop','pose-1','pose-3','tissu-1','tissu-3'): get(RAW+f'docs/research/scenes/sons/{f}.flac',SC+f'sons/{f}.flac')
    for f in ('air-quick','air-short','deep-boom','paper-flip','soft-click'): get(RAW+f'presets/sfx/{f}.flac',CODE+f'presets/sfx/{f}.flac')
    for f in ('poppins/Poppins-SemiBold','bebas-neue/BebasNeue-Regular'): get(RAW+f'assets/fonts/{f}.ttf',CODE+f'assets/fonts/{f}.ttf')
    for f in ('__init__','audio','cutout','device','languages','matte','subjects','transcribe'): get(RAW+f'workers/cutkiller_workers/{f}.py',CODE+f'workers/cutkiller_workers/{f}.py')
    import cv2
    for f in ('ribbon','sign-1','sign-2','sign-3','board-1','board-2','board-3','card','dial','hills','mark-1','mark-2','sky','stamp','ticket','slip-0','slip-1','slip-2','slip-3'):
        if not os.path.exists(p:=SC+f'pc/{f}.png'): cv2.imwrite(p,cv2.imread(get(RAW+f'docs/research/scenes/pc/{f}.webp',SC+f'pc/{f}.webp'),-1))
    for k in {SCENES[s][2] for s in only}-{'stars'}: get(f'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/{PLACE[k]}_2k.hdr',f'sources/{k}.hdr')
    if 'anneau' in only: get(SSS+'8k_stars_milky_way.jpg','sources/stars.hdr'); get(SSS+'2k_saturn_ring_alpha.png','sources/2k_saturn_ring_alpha.png')
    if {'anneau','portique','fiche'}&set(only):
        get(SSS+'2k_earth_daymap.jpg','sources/earth.jpg')
        for p in PLANETS: get(SSS+p+'.jpg',f'sources/{p}.jpg')
    if 'microscope' in only: get('https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-058/9562226299a045bab13c3d66f8593208.glb','sources/microscope.glb')
    say('sources pretes, sauf les videos')
def clip(k):
    old='gravity/rush.mp4'   # already there from the first test
    return old if k=='gravity' and os.path.exists(old) else get(NASA(CLIPS[k]),f'sources/{k}.mp4')
def person(k):
    """The pictures of the person, cut out of the clip; done once for the scenes that share them."""
    c,at,n,how,high=PEOPLE[k]; to=f'personnes/{k}'
    if len(glob.glob(to+'/*.png'))==n: return to
    shutil.rmtree(to,ignore_errors=True); src,start=clip(c),at; say('decoupe de la personne',k,f'({n} images, plusieurs minutes)')
    if high: src=f'sources/{c}-haut.mp4'; start=.45; os.path.exists(src) or run('ffmpeg','-v','error','-y','-ss',at-.45,'-t',n/30+1,'-i',clip(c),'-vf',f'crop=1920:{high}:0:0','-an','-c:v','libx264','-crf','10',src)
    run(sys.executable,SC+'person.py',src,to,start,n,*how,low=0)
    if (m:=len(glob.glob(to+'/*.png')))!=n: stop(f'{k}: {m} images de la personne au lieu de {n}')
    return to
def blender():
    found=[os.environ['BLENDER']] if os.environ.get('BLENDER') else glob.glob(os.path.join(os.environ.get('ProgramFiles','/nowhere'),'Blender Foundation','*','blender.exe')); known=[]
    for p in found:
        m=re.search(r'Blender (\d+)\.(\d+)',subprocess.run([p,'--version'],capture_output=True,text=True,errors='replace').stdout); known+=[((int(m[1]),int(m[2])),p)] if m else []
    best=max(known,default=None)
    if not best or best[0]<(5,0): stop('Blender 5 introuvable')
    return best[1]
def wall(d):
    """`air`: a piece of the pale wall stays against the cheek for twelve pictures."""
    import cv2,numpy as np
    for n in range(41,53):
        p=f'{d}/{n:04d}.png'; im=cv2.imread(p,-1); c=im[...,:3].astype(int); box=np.zeros(im.shape[:2],bool); box[380:612,700:870]=1
        pale=cv2.morphologyEx(((c.min(-1)>112)&(c.max(-1)-c.min(-1)<48)&(im[...,3]>8)&box).astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
        k,lab,st,_=cv2.connectedComponentsWithStats(pale); out=cv2.dilate((im[...,3]<20).astype(np.uint8),np.ones((9,9)))
        gone=np.isin(lab,[i for i in range(1,k) if st[i,4]>60 and out[lab==i].any()]).astype(np.uint8)
        gone=cv2.GaussianBlur(cv2.dilate(gone,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11))).astype(np.float32),(0,0),2.5); im[...,3]=(im[...,3]*(1-np.clip(gone*1.6-.3,0,1))).astype(np.uint8); cv2.imwrite(p,im)
def folder(s):
    """Everything one scene reads, side by side, as it expects it."""
    f,who,place,beats,args,*_=SCENES[s]; d=f'scenes/{s}'; os.makedirs(d,exist_ok=True); put=lambda a,b:os.path.exists(d+'/'+b) or shutil.copyfile(a,d+'/'+b)
    json.dump(beats,open(d+'/beats.json','w')); put(f'sources/{place}.hdr','place.hdr')
    src=person(who)
    if not os.path.isdir(d+'/person'): shutil.copytree(src,d+'/person.part',dirs_exist_ok=True); who=='air' and wall(d+'/person.part'); os.replace(d+'/person.part',d+'/person')
    if s=='ruban': put(SC+'pc/ribbon.png','ribbon.png')
    if s=='microscope': put('sources/microscope.glb','microscope.glb')
    if s=='imprimante': put(SC+'pc/ticket.png','ticket.png'); os.makedirs(d+'/slips',exist_ok=True); [put(SC+f'pc/slip-{i}.png',f'slips/{i}.png') for i in range(4)]
    if s=='portique': [put(SC+f'pc/{k}-{i}.png',f'{k}-{i}.png') for k in('sign','board') for i in(1,2,3)]
    if s=='fiche': [put(SC+f'pc/{k}.png',k+'.png') for k in('card','dial','hills','mark-1','mark-2','sky','stamp')]
    if s in('portique','anneau'): put('sources/earth.jpg','earth.jpg')
    if s in('anneau','fiche'): [put(f'sources/{p}.jpg',p+'.jpg') for p in PLANETS]
    if s=='anneau':
        put('sources/2k_saturn_ring_alpha.png','2k_saturn_ring_alpha.png'); size=dict(zip(['2k_mercury','2k_venus_atmosphere','earth','2k_mars','2k_jupiter','2k_saturn','2k_uranus','2k_neptune'],[.13,.20,.23,.17,.48,.34,.27,.26]))
        json.dump([{'map':p+'.jpg','size':z,**({'ring':'2k_saturn_ring_alpha.png'} if p=='2k_saturn' else {})} for p,z in size.items()],open(d+'/things.json','w'))
    return d
LAUNCH=SC+'lancer.py'
def draw(s,out,**more):
    """Blender, without its own settings; its long talk goes to a file, the pictures are counted here."""
    d=folder(s); f,_,_,_,args,*_=SCENES[s]; here=lambda a:(lambda k,v:f'{k}={d}/{v}' if k in('thing','ticket','slips') else a)(*a.split('=',1))
    log=f'{d}/{os.path.basename(out)}.log'
    with open(log,'w',encoding='utf-8') as l: r=subprocess.run([EXE,'-b','--factory-startup','--python-exit-code','1','-P',LAUNCH,'--',os.path.abspath(SC+f),f'in={d}',f'beats={d}/beats.json',f'out={out}',*map(here,args),*(f'{k}={v}' for k,v in more.items())],stdout=l,stderr=subprocess.STDOUT,creationflags=LOW)
    t=open(log,encoding='utf-8',errors='replace').read()
    if r.returncode: stop(f'{s}: le dessin s est arrete\n'+t[-1500:])
    return re.findall(r'^drawn by.*|^frame.*',t,re.M)
def whole(p):
    with open(p,'rb') as f: f.seek(max(0,os.path.getsize(p)-12)); return b'IEND' in f.read()
def film(s):
    out=f'videos/{s}-1080p.mp4'
    if os.path.exists(out): say(s,'deja fait'); return
    end,(_,_,_,beats,_,look,voice,off,keep,mute,sounds,_)=SCENES[s][3]['end'],SCENES[s]; im=f'scenes/{s}/images'
    for p in glob.glob(im+'/*.png'):
        if not whole(p): os.remove(p)   # stopped while it was being written
    say(s,'dessin, '+str(end)+' images'); draw(s,im,w=1920,spp=O.get('spp',32),prefilter='ACCURATE')
    if (n:=len(glob.glob(im+'/*.png')))!=end: stop(f'{s}: {n} images au lieu de {end}')
    os.makedirs('videos',exist_ok=True); mute_=f'scenes/{s}/muet.mp4'
    run('ffmpeg','-v','error','-y','-framerate','30','-i',im+'/%04d.png','-frames:v',keep,'-vf',look+',setsar=1,format=yuv420p','-c:v','libx264','-preset','slow','-crf','15',mute_)
    run(sys.executable,SC+'son.py',mute_,clip(voice),off,f'scenes/{s}/beats.json',SC+f'sons/{sounds}.json',f'scenes/{s}/fini.mp4',*([f'mute={mute}'] if mute else []))
    run('ffmpeg','-v','error','-y','-i',f'scenes/{s}/fini.mp4','-vf',f'fps=16/{keep/30},scale=480:-2,tile=4x4','-frames:v','1','-update','1',f'videos/{s}-planche.jpg'); os.replace(f'scenes/{s}/fini.mp4',out); say(s,'TERMINE',out)
EXE=blender(); say(EXE); sources()
open(LAUNCH,'w',encoding='utf-8').write("import os,runpy,sys\nsys.argv=sys.argv[sys.argv.index('--')+1:]; sys.path.insert(0,os.path.dirname(sys.argv[0]))\nrunpy.run_path(sys.argv[0],run_name='__main__')\n")
if TRY:
    os.makedirs('essais',exist_ok=True)
    for s in only:
        f=SCENES[s][11]; small=draw(s,f'scenes/{s}/petit',w=640,spp=4,f=f,again=1); big=draw(s,f'scenes/{s}/grand',w=1920,spp=O.get('spp',32),prefilter='ACCURATE',f=f'{f},{f+1}',again=1)
        shutil.copyfile(f'scenes/{s}/grand/{f:04d}.png',f'essais/{s}.png'); say(s,small[-1],'|',*big)
    names=[f'essais/{s}.png' for s in only]; run('ffmpeg','-v','error','-y',*(x for p in names for x in('-i',p)),'-filter_complex',''.join(f'[{i}]scale=640:360[v{i}];' for i in range(len(names)))+''.join(f'[v{i}]' for i in range(len(names)))+(f'xstack=inputs={len(names)}:fill=black:layout='+'|'.join(f'{i%3*640}_{i//3*360}' for i in range(len(names))) if len(names)>1 else 'null'),'-frames:v','1','-update','1','essais/planche.jpg'); say('ESSAI FINI')
if 'film' in sys.argv[2:] or not TRY:
    for s in only: film(s)
    say('TOUT EST FINI : dossier videos')
