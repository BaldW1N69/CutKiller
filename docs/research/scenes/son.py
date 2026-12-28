"""The sounds of a scene: each thing has its own, on the picture where it happens, under the voice.

`workers/.venv/bin/python docs/research/scenes/son.py film.mp4 clip.mp4 seconds beats.json sounds.json out.mp4 [mute=3.61]`
`film.mp4`: the scene, its pictures are copied as they are; `clip.mp4`: where the voice comes from, `seconds` into it when `beats.json` counts from 0.
`sounds.json`: `[{"on": "hit", "use": "carton", "db": -6}, ...]`: the loudest point of the sound falls on that beat. As one wishes: `"plus": -3` (pictures later or earlier),
`"rate": .6` (slower and lower), `"pan": [-.6, .6]` (from left to right, -1 to 1), `"for": .8` (seconds kept), `"low": 900` (nothing brighter, in Hz), `"back": true` (played backwards).
`db` is against the voice: every sound is first brought to its level. No metal, no robot, no glitch: soft matters only, and few.
It says how far each sound stands above the voice where it falls, and which ones nobody would hear.
Sounds: `sons/` here, then `presets/sfx/`. All CC0 (`sons/LISEZMOI.md`).
"""
# ruff: noqa
import json, os, subprocess, sys
import numpy as np
H=os.path.dirname(os.path.abspath(__file__)); R=48000
film,clip,off,beats,sounds,out=sys.argv[1:7]; A=dict(a.split('=',1) for a in sys.argv[7:])
def read(*a):
    p=subprocess.run(['ffmpeg','-v','error',*map(str,a),'-ac','2','-ar',str(R),'-f','f32le','-'],capture_output=True,check=True).stdout; return np.frombuffer(p,np.float32).reshape(-1,2).astype(np.float64)
def level(x,w=.1):
    """The loudest tenth of a second."""
    n=min(int(w*R),len(x)); s=np.concatenate([[0],np.cumsum((x**2).mean(1))]); return np.sqrt((s[n:]-s[:-n]).max()/n)+1e-9
def heard(x,v):
    """How far the sound stands above the voice in its best octave, in dB, where it is loud enough to matter: under 0 nobody hears it."""
    F=np.fft.rfftfreq(len(x),1/R); g=lambda y:(np.abs(np.fft.rfft(y.mean(1)*np.hanning(len(y))))**2); X,V=g(x),g(v); b=[(F>=c/1.41)&(F<c*1.41) for c in (125,250,500,1000,2000,4000,8000)]; X,V=(np.array([y[k].sum() for k in b])+1e-9 for y in (X,V))
    return int(round(max(10*np.log10(p/max(q,X.max()*1e-3)) for p,q in zip(X,V) if p>X.max()*.05)))
B=json.load(open(beats)); long=float(subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=duration','-of','csv=p=0',film],capture_output=True,text=True,check=True).stdout); n=int(long*R)
v=read('-ss',float(off)+B['start'],'-t',long,'-i',clip,'-af','loudnorm=I=-15:TP=-2'); v=np.pad(v,((0,max(0,n-len(v))),(0,0)))[:n]
if 'mute' in A: k=int(float(A['mute'])*R); v[k:]=0; v[k-480:k]*=np.linspace(1,0,480)[:,None]
voice=level(v); mix=np.zeros_like(v); said=[]
for s in json.load(open(sounds)):
    f=next(p for d in (H+'/sons',H+'/../../../presets/sfx') for e in ('flac','ogg','wav') if os.path.exists(p:=f"{d}/{s['use']}.{e}")); x=read('-i',f)
    if s.get('back'): x=x[::-1]
    if s.get('rate',1)!=1: i=np.arange(0,len(x)-1,s['rate']); x=np.stack([np.interp(i,np.arange(len(x)),x[:,c]) for c in (0,1)],1)
    if 'low' in s: F=np.fft.rfft(x,axis=0); F*=(1/(1+(np.fft.rfftfreq(len(x),1/R)/s['low'])**4))[:,None]; x=np.fft.irfft(F,len(x),axis=0)
    if 'for' in s: x=x[:int(s['for']*R)].copy(); k=min(len(x)//3,int(.15*R)); x[-k:]*=np.linspace(1,0,k)[:,None]**2
    k=min(240,len(x)//4); x=x.copy(); x[:k]*=np.linspace(0,1,k)[:,None]; x[-k:]*=np.linspace(1,0,k)[:,None]
    if 'pan' in s: p=(np.linspace(*s['pan'],len(x))+1)*np.pi/4; m=x.mean(1); x=np.stack([m*np.cos(p),m*np.sin(p)],1)*1.41
    e=np.convolve((x**2).mean(1),np.ones(480)/480,'same'); top=int(e.argmax()); t=(B['beats'][s['on']]-1+s.get('plus',0))/30; x*=voice/level(x,.05)*10**(s['db']/20)
    a=int(t*R)-top; b=max(0,a); x=x[b-a:]; x=x[:max(0,n-b)]; mix[b:b+len(x)]+=x; c=min(max(0,int(t*R)-2400),n-4800); w=np.zeros((4800,2)); i,j=max(b,c),min(b+len(x),c+4800); w[i-c:j-c]=x[i-b:j-b]; said.append((round(t,2),s['use'],heard(w,v[c:c+4800])))
y=v+mix; peak=np.abs(y).max(); y=np.tanh(y/.84)*.84 if peak>.84 else y; k=int(.12*R); y[-k:]*=np.linspace(1,0,k)[:,None]
subprocess.run(['ffmpeg','-v','error','-y','-i',film,'-f','f32le','-ar',str(R),'-ac','2','-i','-','-map','0:v','-map','1:a','-af','alimiter=limit=.8:level=false:latency=1','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',out],input=y.astype(np.float32).tobytes(),check=True)
print(os.path.basename(out),'; '.join(f'{t} s {u} {d:+} dB'+(' HIDDEN BY THE VOICE' if d<0 else '') for t,u,d in sorted(said)))
