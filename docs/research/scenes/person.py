"""Cuts the person out of a clip for a 3D scene: a clean outline, a thin warm light along it.

`workers/.venv/bin/python docs/research/scenes/person.py clip.mp4 inputs/person start count [wall]`:
one picture of the clip per frame of the scene. `wall`: filmed before a white wall, which then tells where the person
ends and how transparent a hand moving fast is; the model, 10 s and 12 GB a picture, then looks at one picture in four,
and at every one while something moves fast.
"""
# ruff: noqa
import sys,os,glob,subprocess,tempfile
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../workers'))
import cv2,numpy as np
from cutkiller_workers.cutout import object_alpha
def between(im,a,b):
    """The outline of a picture that comes between two whose outlines are known: sure inside both, nothing far from both, the wall tells the rest."""
    x=im.astype(np.float32)/255; disc=lambda n:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(n,n)); far=cv2.dilate(np.maximum(a,b),disc(91))
    # the wall as it is around here: lighter behind the head, darker in the corners
    q=lambda v:cv2.resize(v,None,fx=.125,fy=.125,interpolation=cv2.INTER_AREA); o=(q(far)<.05).astype(np.float32); g=lambda v:cv2.GaussianBlur(v,(0,0),14); wall=cv2.resize(g(q(x)*o[...,None])/np.maximum(g(o),1e-4)[...,None],x.shape[1::-1])
    c=np.clip((cv2.GaussianBlur(np.max(wall-x,-1),(0,0),.8)-.07)/.22,0,1)
    c=np.maximum(c,cv2.morphologyEx((c>.6).astype(np.float32),cv2.MORPH_CLOSE,disc(9))*(c>.25))
    c=np.maximum(c,cv2.erode(np.minimum(a,b),disc(3))); c[far<.1]=0
    # a shine on the skin is as white as the wall: a hole is shut when the model saw the person there, a gap between arm and body stays
    n,lab,st,_=cv2.connectedComponentsWithStats((c<.75).astype(np.uint8)); sure=np.bincount(lab.ravel(),np.minimum(a,b).ravel(),n)/st[:,cv2.CC_STAT_AREA]
    c[np.isin(lab,[i for i in range(1,n) if sure[i]>.6 and st[i,cv2.CC_STAT_AREA]<9000])]=1
    # a shine that reaches the edge of a hand is a notch, not a hole: filled where the model saw the person just before or just after
    c=np.maximum(c,cv2.morphologyEx(c,cv2.MORPH_CLOSE,disc(27))*(np.maximum(a,b)>.9))
    return c
def one(f,o,wall,a):
    im=cv2.imread(f); rgb=im.astype(np.float32)/255
    # what moves fast lets the white wall through: below the face, near the outline, the wall says how much
    if wall:
        h=a.shape[0]; wall=np.median(np.concatenate([rgb[:h//2,:200].reshape(-1,3),rgb[:h//2,-200:].reshape(-1,3)]),0)
        d=cv2.GaussianBlur(np.max(wall-rgb,-1),(0,0),1.2); key=np.clip((d-.06)/.26,0,1)
        near=cv2.dilate((a<.5).astype(np.uint8),np.ones((111,111)))>0; near[:int(.52*h)]=False
        # only along the outline: deeper than that, what is as light as the wall is a shine on the skin
        near&=~(cv2.erode(a,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(19,19)))>.9); key=np.maximum(key,cv2.morphologyEx(key,cv2.MORPH_CLOSE,np.ones((13,13)))*(a>.9))
        a=np.where(near,np.minimum(a,key),a)
    core=(cv2.erode(a,np.ones((7,7)))>.97).astype(np.float32); fill=rgb*core[...,None]; known=core.copy(); acc=fill.copy()
    for r in(3,6,12,30):
        n=cv2.GaussianBlur(acc,(0,0),r); m=cv2.GaussianBlur(core,(0,0),r); ok=(m>.06)&(known<.5); fill[ok]=(n/np.maximum(m,1e-3)[...,None])[ok]; known[ok]=1
    fill[known<.5]=np.float32([.45,.5,.65])
    s=np.clip((cv2.GaussianBlur(cv2.erode(a,np.ones((3,3))),(0,0),.9)-.25)/.6,0,1); k=cv2.GaussianBlur(core,(0,0),1.5)[...,None]
    c=rgb*k+fill*(1-k)
    b=cv2.GaussianBlur(np.pad(s,((0,40),(0,0)),mode='edge'),(0,0),5)[:s.shape[0]]; e=np.clip((1-b)*1.9,0,1)**1.5*np.clip(1.3-np.linspace(0,1,s.shape[0]),0,1)[:,None]
    c=1-(1-c)*(1-e[...,None]*np.array([.5,.82,1])*.5)
    cv2.imwrite(o,(np.dstack([c,s])*255).clip(0,255).astype(np.uint8))
clip,out,start,count=sys.argv[1:5]; os.makedirs(out,exist_ok=True)
with tempfile.TemporaryDirectory() as t:
    subprocess.run(['ffmpeg','-v','error','-ss',start,'-i',clip,'-vf',"scale='min(1920,iw)':-2",'-frames:v',count,t+'/%04d.png'],check=True)
    files=sorted(glob.glob(t+'/*.png')); wall='wall' in sys.argv[5:]; step=4 if wall else 1
    # what the model sees is kept beside the pictures: it is the slow part
    seen={}; os.makedirs(out+'.seen',exist_ok=True)
    def look(i):
        k=f'{out}.seen/{i+1:04d}.png'
        if not os.path.exists(k): cv2.imwrite(k,(object_alpha(cv2.imread(files[i]))*255).round().astype(np.uint8))
        seen[i]=cv2.imread(k,0).astype(np.float32)/255
    first=sorted({*range(0,len(files),step),len(files)-1}); small=lambda i:cv2.resize(seen[i],(480,270),interpolation=cv2.INTER_AREA)
    for i in first: look(i)
    # a hand that moves fast is not where its neighbours say: the model sees every picture there
    for i,j in zip(first,first[1:]):
        if cv2.erode((np.abs(small(i)-small(j))>.5).astype(np.uint8),np.ones((3,3))).sum()>200:
            for m in range(i+1,j): look(m)
    for i,f in enumerate(files):
        a=seen.get(i)
        if a is None: k=i-i%step; a=between(cv2.imread(f),seen[k],seen[min(k+step,len(files)-1)])
        one(f,os.path.join(out,os.path.basename(f)),wall,a)
