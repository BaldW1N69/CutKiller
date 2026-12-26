"""Cuts the person out of a clip for a 3D scene: a clean outline, a thin warm light along it.

`workers/.venv/bin/python docs/research/scenes/person.py clip.mp4 inputs/person start count [room] [wall|quick] [chair=.45]`:
one picture of the clip per frame of the scene, 30 a second, in step with the voice. `room`: the camera does not move; the empty place is rebuilt from the whole
shot, and what differs from it is the person: lost fingers come back, a hand moving fast stays see-through. `quick`: for a draft, a light model and a rougher outline. `chair`: below this
height (0 at the top), something black that touches the outline and never moves is the back of a chair, not them. `wall`: filmed before a white wall, which then tells where the person
ends and how transparent a hand moving fast is; the model, 10 s and 12 GB a picture, then looks at one picture in four,
and at every one while something moves fast.
"""
# ruff: noqa
import sys,os,glob,subprocess,tempfile
from multiprocessing import get_context
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../workers'))
import cv2,numpy as np
from cutkiller_workers.cutout import object_alpha
def soft(v,r):
    """A blur; a wide one is made small, where nothing is lost."""
    if r<10: return cv2.GaussianBlur(v,(0,0),r)
    z=4 if r<24 else 8; return cv2.resize(cv2.GaussianBlur(cv2.resize(v,(v.shape[1]//z,v.shape[0]//z),interpolation=cv2.INTER_AREA),(0,0),r/z),v.shape[1::-1])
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
        n=soft(acc,r); m=soft(core,r); ok=(m>.06)&(known<.5); fill[ok]=(n/np.maximum(m,1e-3)[...,None])[ok]; known[ok]=1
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
disc=lambda n:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(n,n))
def empty(clip,start,count,out,most=64):
    """The place without the person, from the shot around the scene: its picture, where it is known, and where the person is all the time."""
    a=max(0,start-6); mid=int((start+count/60-a)*6)
    subprocess.run(['ffmpeg','-v','error','-ss',f'{a}','-t',f'{start+count/30+6-a}','-i',clip,'-vf',"fps=6,scale='min(1920,iw)':-2",out+'/room%03d.bmp'],check=True)
    with ThreadPoolExecutor(3) as ex: I=list(ex.map(cv2.imread,sorted(glob.glob(out+'/room*.bmp'))))
    # at a cut, the lines of the place are no longer where they were
    line=[cv2.Canny(cv2.GaussianBlur(cv2.resize(i,(480,270),interpolation=cv2.INTER_AREA),(0,0),1),40,90)>0 for i in I]
    same=lambda i,j:(line[i]&(cv2.dilate(line[j].astype(np.uint8),np.ones((3,3)))>0)).sum()>.3*line[i].sum()
    lo=hi=min(mid,len(I)-1)
    while lo>0 and same(lo-1,lo): lo-=1
    while hi<len(I)-1 and same(hi,hi+1): hi+=1
    keep=list(range(lo+1,hi)) if hi-lo>8 else list(range(lo,hi+1)); I=np.stack([I[i] for i in keep[::max(1,-(-len(keep)//most))]])
    A=[light(i) for i in I]; free=np.stack([cv2.dilate(x,np.ones((21,21)))<.1 for x in A]); always=np.mean([cv2.morphologyEx((x>.5).astype(np.uint8),cv2.MORPH_CLOSE,disc(31)) for x in A],0)>.97
    def strip(y):
        X=np.sort(np.where(free[:,y:y+60,:,None],I[:,y:y+60].astype(np.float32),np.nan),0); n=free[:,y:y+60].sum(0); take=lambda q:np.take_along_axis(X,np.clip((n*q).astype(int),0,len(X)-1)[None,...,None],0)[0]
        return np.nan_to_num(take(.5)),(n>=3)&((take(.8)-take(.2)).max(-1)<20)
    with ThreadPoolExecutor(3) as ex: R=list(ex.map(strip,range(0,I.shape[1],60)))
    known=np.concatenate([k for _,k in R]); B=np.concatenate([b for b,_ in R])
    # where it was never seen, it goes on like what is beside
    k=cv2.erode(known.astype(np.float32),disc(9)); q=lambda v:cv2.resize(v,None,fx=.125,fy=.125,interpolation=cv2.INTER_AREA); kb,kk=q(B*k[...,None]),q(k); fill=np.zeros_like(kb); done=np.zeros_like(kk)
    for z in(2,5,12,30,80):
        m=cv2.GaussianBlur(kk,(0,0),z); on=(m>.05)&(done<.5); fill[on]=(cv2.GaussianBlur(kb,(0,0),z)/np.maximum(m,1e-4)[...,None])[on]; done[on]=1
    B=np.where(k[...,None]>0,B,cv2.resize(cv2.GaussianBlur(fill,(0,0),1),B.shape[1::-1])); return B,cv2.erode(known.astype(np.float32),disc(5)),cv2.erode((always&~known).astype(np.float32),disc(81))
def against(im,a,B,K,always):
    """The outline `a` of the model corrected by the empty place."""
    x=im.astype(np.float32); G=soft
    # the camera makes the whole picture a little lighter or darker as they move
    q=lambda v:cv2.resize(v,None,fx=.125,fy=.125,interpolation=cv2.INTER_AREA); free=((cv2.dilate(a,np.ones((61,61)))<.05)&(K>0)&(np.abs(x-B).max(-1)<18)).astype(np.float32); f=G(q(free),20)
    # all of it at first, then what is left around here
    on=free[::8,::8]>0; b=B*(np.median(np.maximum(x[::8,::8][on],1)/np.maximum(B[::8,::8][on],1),0) if on.sum()>500 else 1); b+=cv2.resize(G(q((x-b)*free[...,None]),20)/(f+.02)[...,None],x.shape[1::-1]); far=np.minimum(G(np.abs(x-b).max(-1),1.2),G(np.abs(x-B).max(-1),1.2))
    # their shadow on the wall keeps the colour of the wall
    z=G(x,2)/np.maximum(G(b,2),8); shade=(z.max(-1)-z.min(-1)<np.where(b.min(-1)>140,.17,.09))&(z.min(-1)>.68)&(z.max(-1)<1.3)&(b.min(-1)>70); d=far*K*~shade; a=np.maximum(a,always*(cv2.morphologyEx((far>18).astype(np.uint8),cv2.MORPH_CLOSE,disc(15))>0))
    # what the model missed: it touches what it saw, or comes in from a side; where the place was never seen, only what is thick
    thick=(cv2.morphologyEx(((far>45)|(a>.5)).astype(np.uint8),cv2.MORPH_OPEN,disc(71))>0)&(far>45)&(K==0)
    new=cv2.morphologyEx(cv2.morphologyEx(((d>16)|(a>.5)|thick).astype(np.uint8),cv2.MORPH_OPEN,disc(23))|(a>.5),cv2.MORPH_CLOSE,disc(15)); n,lab,st,_=cv2.connectedComponentsWithStats(new); sure=np.bincount(lab.ravel(),(a>.9).ravel(),n)
    s=np.maximum(a,np.isin(lab,[i for i in range(1,n) if sure[i]>400 or (st[i,4]>6000 and (st[i,0]==0 or st[i,0]+st[i,2]>=x.shape[1]))]).astype(np.float32)); s=np.maximum(a,np.clip((cv2.GaussianBlur(s,(0,0),4)-.3)/.4,0,1))
    n,lab,st,_=cv2.connectedComponentsWithStats((s>.1).astype(np.uint8)); s=s*~np.isin(lab,[i for i in range(1,n) if st[i,4]<2500])
    # a hole where the place was never seen is a miss of the model
    n,lab,st,_=cv2.connectedComponentsWithStats((s<.5).astype(np.uint8)); seen=np.bincount(lab.ravel(),K.ravel(),n)/st[:,4]; s=np.maximum(s,np.isin(lab,[i for i in range(1,n) if seen[i]<.25 and st[i,4]<40000 and np.median(far[lab==i])>18]).astype(np.float32))
    # along the outline: how far each point has gone from the empty place to their own colour beside it
    core=(cv2.erode(s,disc(23))>.9).astype(np.float32); m=G(core,14); v=G(x*core[...,None],14)/np.maximum(m,1e-3)[...,None]-b; l=(v*v).sum(-1); t=np.clip(((x-b)*v).sum(-1)/np.maximum(l,1),0,1)
    band=(core<.5)&(cv2.dilate(s,disc(21))>.1)&(m>.02); trust=np.clip((np.sqrt(l)-45)/50,0,1)*K; t=np.maximum(t,np.clip((d-14)/40,0,1)*(s>a+.3))
    # before something brown, the colour tells a hand better than how light it is
    t=np.maximum(t,np.clip((z.max(-1)-z.min(-1)-.08)/.12,0,1)*(d>8)*(b.min(-1)<140)*(b.min(-1)>60))
    return np.where(band,s*(1-trust)+t*trust,s).astype(np.float32)
def finish(job):
    f,o,wall,a,place,chair=job; cv2.setNumThreads(1)
    if place: z=np.load(place); a=against(cv2.imread(f),a,z['b'],z['k'],z['w'])
    if chair: a=unseat(cv2.imread(f),a,*chair)
    one(f,o,wall,a)
if __name__=='__main__':
    clip,out,start,count=sys.argv[1:5]; os.makedirs(out,exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(['ffmpeg','-v','error','-ss',start,'-i',clip,'-vf',"fps=30,scale='min(1920,iw)':-2",'-frames:v',count,t+'/%04d.png'],check=True)
        files=sorted(glob.glob(t+'/*.png')); wall='wall' in sys.argv[5:]; step=4 if wall else 1; alpha=light if 'quick' in sys.argv[5:] else object_alpha; chair=next((float(x[6:]) for x in sys.argv[5:] if x.startswith('chair=')),0)
        if len(files)<int(count): sys.exit(f'the clip stops after {len(files)} pictures of {count}')
        place=out+'.room.npz' if 'room' in sys.argv[5:] else ''
        if place and not os.path.exists(place): np.savez(place,**dict(zip('bkw',empty(clip,float(start),int(count),t))))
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
                yield f,os.path.join(out,os.path.basename(f)),wall,a,place,(chair,still) if chair else None
        with get_context("spawn").Pool(min(4,os.cpu_count() or 1)) as pool:   # a fork would hang on the threads of the model
            for _ in pool.imap_unordered(finish,jobs()): pass
