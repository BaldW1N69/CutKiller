"""Smooths the outline of cut out pictures: the steps and the grey crumbs along a cheek go. Loose hair goes too: not for long hair.

`workers/.venv/bin/python docs/research/scenes/lisse.py person person-smooth 4 .10`: from, to, how wide (pixels), how much is taken off.
"""
# ruff: noqa
import sys,glob,os
import numpy as np
from PIL import Image, ImageFilter
from concurrent.futures import ProcessPoolExecutor
src,dst,rad,choke=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4]); os.makedirs(dst,exist_ok=True)
def one(p):
    im=Image.open(p); a=im.getchannel('A'); b=np.asarray(a.filter(ImageFilter.GaussianBlur(rad)),np.float32)/255
    n=np.clip((b-.5-choke)/.42+.5,0,1); n=n*n*(3-2*n); im.putalpha(Image.fromarray((n*255).astype('uint8'))); im.save(os.path.join(dst,os.path.basename(p)),compress_level=3)
if __name__=='__main__':
    f=sorted(glob.glob(src+'/*.png')); f=f[:int(sys.argv[5])] if len(sys.argv)>5 else f
    with ProcessPoolExecutor(4) as e: list(e.map(one,f))
