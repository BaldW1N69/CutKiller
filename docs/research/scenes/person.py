"""Cuts the person out of a clip for a 3D scene: a clean outline, a thin warm light along it.

`workers/.venv/bin/python docs/research/scenes/person.py clip.mp4 inputs/person start count [wall|quick] [chair=.45]`:
one picture of the clip per frame of the scene, 30 a second, in step with the voice. `quick`: for a draft, a light model and a rougher outline. `chair`: below this
height (0 at the top), something black that touches the outline and never moves is the back of a chair, not them. `wall`: filmed before a white wall, which then tells where the person
ends and how transparent a hand moving fast is; the model, 10 s and 12 GB a picture, then looks at one picture in four,
and at every one while something moves fast.
"""
# ruff: noqa
import sys,os,glob,subprocess,tempfile
from multiprocessing import get_context
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../workers'))
import cv2,numpy as np
from cutkiller_workers.cutout import object_alpha
def light(im):
    from cutkiller_workers.matte import on_edges,silhouette,without_specks
    return on_edges(without_specks(silhouette(im)),cv2.cvtColor(im,cv2.COLOR_BGR2GRAY).astype(np.float32)/255).astype(np.float32)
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
def black(im): return cv2.GaussianBlur(im,(0,0),2).max(-1)<62
def unseat(im,a,top,still):
    """The outline without the black back of a chair behind the shoulders. `still`: where it is black in much of the take; the strap of a watch moves."""
    dark=black(im)&(a>.1)&still; dark[:int(top*a.shape[0])]=False
    dark=cv2.morphologyEx(dark.astype(np.uint8),cv2.MORPH_OPEN,np.ones((9,9))); out=cv2.dilate((a<.1).astype(np.uint8),np.ones((15,15)))>0
    n,lab,st,_=cv2.connectedComponentsWithStats(dark); gone=np.isin(lab,[i for i in range(1,n) if st[i,cv2.CC_STAT_AREA]>600 and out[lab==i].any()]).astype(np.float32)
    return a*(1-np.clip(cv2.GaussianBlur(cv2.dilate(gone,np.ones((13,13))),(0,0),1.5),0,1))
def finish(job): cv2.setNumThreads(1); one(*job)
if __name__=='__main__':
    clip,out,start,count=sys.argv[1:5]; os.makedirs(out,exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(['ffmpeg','-v','error','-ss',start,'-i',clip,'-vf',"fps=30,scale='min(1920,iw)':-2",'-frames:v',count,t+'/%04d.png'],check=True)
        files=sorted(glob.glob(t+'/*.png')); wall='wall' in sys.argv[5:]; step=4 if wall else 1; alpha=light if 'quick' in sys.argv[5:] else object_alpha; chair=next((float(x[6:]) for x in sys.argv[5:] if x.startswith('chair=')),0)
        if len(files)<int(count): sys.exit(f'the clip stops after {len(files)} pictures of {count}')
        # what the slow model sees is kept beside the pictures
        kept='' if 'quick' in sys.argv[5:] else out+'.seen'; seen={}
        if kept: os.makedirs(kept,exist_ok=True)
        def look(i):
            k=f'{kept}/{i+1:04d}.png'
            if kept and os.path.exists(k): seen[i]=cv2.imread(k,0).astype(np.float32)/255; return
            seen[i]=alpha(cv2.imread(files[i]))
            if kept: cv2.imwrite(k,(seen[i]*255).round().astype(np.uint8)); seen[i]=cv2.imread(k,0).astype(np.float32)/255
        first=sorted({*range(0,len(files),step),len(files)-1}); small=lambda i:cv2.resize(seen[i],(480,270),interpolation=cv2.INTER_AREA)
        for i in first: look(i)
        # a hand that moves is not where its neighbours say: the model sees every picture there
        for i,j in zip(first,first[1:]):
            if j>i+1 and cv2.erode((np.abs(small(i)-small(j))>.5).astype(np.uint8),np.ones((3,3))).sum()>40:
                for m in range(i+1,j): look(m)
        if chair: some=files[::max(1,len(files)//20)]; still=cv2.dilate((np.mean([black(cv2.imread(f)) for f in some],0)>.3).astype(np.uint8),np.ones((25,25)))>0
        def jobs():
            for i,f in enumerate(files):
                a=seen.get(i)
                if a is None: k=i-i%step; a=between(cv2.imread(f),seen[k],seen[min(k+step,len(files)-1)])
                if chair: a=unseat(cv2.imread(f),a,chair,still)
                yield f,os.path.join(out,os.path.basename(f)),wall,a
        with get_context("spawn").Pool(min(4,os.cpu_count() or 1)) as pool:   # a fork would hang on the threads of the model
            for _ in pool.imap_unordered(finish,jobs()): pass
