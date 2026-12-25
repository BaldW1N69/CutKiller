"""Cuts the person out of a clip for a 3D scene: a clean outline, a thin warm light along it.

`workers/.venv/bin/python docs/research/scenes/person.py clip.mp4 inputs/person start count [wall]`:
one picture of the clip per frame of the scene, about 7 s each. `wall`: filmed before a white wall,
which then tells how transparent a hand moving fast is.
"""
# ruff: noqa
import sys,os,glob,subprocess,tempfile
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../workers'))
import cv2,numpy as np
from cutkiller_workers.cutout import object_alpha
def one(f,o,wall):
    im=cv2.imread(f); a=object_alpha(im); rgb=im.astype(np.float32)/255
    # what moves fast lets the white wall through: below the face, near the outline, the wall says how much
    if wall:
        h=a.shape[0]; wall=np.median(np.concatenate([rgb[:h//2,:200].reshape(-1,3),rgb[:h//2,-200:].reshape(-1,3)]),0)
        d=cv2.GaussianBlur(np.max(wall-rgb,-1),(0,0),1.2); key=np.clip((d-.06)/.26,0,1)
        near=cv2.dilate((a<.5).astype(np.uint8),np.ones((111,111)))>0; near[:int(.52*h)]=False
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
    subprocess.run(['ffmpeg','-v','error','-ss',start,'-i',clip,'-frames:v',count,t+'/%04d.png'],check=True)
    for f in sorted(glob.glob(t+'/*.png')): one(f,os.path.join(out,os.path.basename(f)),'wall' in sys.argv[5:])
