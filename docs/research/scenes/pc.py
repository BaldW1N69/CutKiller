"""Packs a scene into a folder that a Windows computer with a graphics card draws by itself: a double click, a video.

`python3 pc.py <scene>.py folder sound.wav "FFmpeg grading" name=value ...`: the scene's own arguments; files and folders
named there go along. The folder then holds DESSINER.bat. It draws with the Blender of that computer (5.0 or later) when it finds one,
or with the one named in `BLENDER`; otherwise it installs what it needs (uv, Python, Blender as a module) for this user only.
"""
# ruff: noqa
import json,os,shutil,sys
HERE=os.path.dirname(os.path.abspath(__file__))
RUN='''import glob,json,os,re,shutil,subprocess,sys
os.chdir(os.path.dirname(os.path.abspath(__file__))); k=json.load(open('scene.json',encoding='utf-8')); extra=sys.argv[1:]
def version(exe):
    try: m=re.search(r'Blender (\\d+)\\.(\\d+)',subprocess.run([exe,'--version'],capture_output=True,text=True,errors='replace',timeout=120).stdout)
    except (OSError,subprocess.TimeoutExpired): return (0,0)
    return (int(m[1]),int(m[2])) if m else (0,0)
def installed():
    'The latest Blender of this computer the scenes can use, or nothing.'
    if os.environ.get('BLENDER'): found=[os.environ['BLENDER']]
    else:
        found=[shutil.which('blender')]
        for v in('ProgramFiles','ProgramW6432','LOCALAPPDATA','ProgramFiles(x86)'):
            r=os.environ.get(v)
            if r: found+=[p for d in('Blender Foundation/*/','Programs/Blender Foundation/*/','Steam/steamapps/common/Blender/') for p in glob.glob(os.path.join(glob.escape(r),d,'blender.exe'))]
    known=[(version(p),p) for p in dict.fromkeys(filter(None,found))]
    for v,p in known: print('Blender trouve : %d.%d  %s'%(*v,p),flush=True)
    return max((x for x in known if x[0]>=(5,0)),default=(None,None))[1]
exe=installed(); args=[*k['args'],*extra]
if exe: call=[exe,'-b','--factory-startup','--python-exit-code','1','-P','lancer.py','--',k['scene'],*args]
else:
    print('Pas de Blender 5 sur ce PC : telechargement (environ 340 Mo, une seule fois).',flush=True)
    call=[shutil.which('uv') or 'uv','run','--no-project','--python','3.13','--with','bpy==5.3.1','--with','numpy','python','-W','ignore',k['scene'],*args]
if subprocess.run(call).returncode: sys.exit('Le dessin s est arrete avant la fin : la raison est au-dessus. Une fois reglee, relance : il reprend ou il en etait.')
import imageio_ffmpeg
g=k['grade'].replace(' ',''); first=int(os.path.basename(sorted(glob.glob('images/*.png'))[0])[:4])
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-framerate','30','-start_number',str(first),'-i','images/%04d.png','-i','son.wav','-vf',g,'-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-shortest','VIDEO.mp4'],check=True)
print('Termine : VIDEO.mp4')
'''
# Blender runs a script without its folder in the path, and keeps its own arguments before `--`
LAUNCH='''import os,runpy,sys
here=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,here); sys.argv=sys.argv[sys.argv.index('--')+1:]
runpy.run_path(os.path.join(here,sys.argv[0]),run_name='__main__')
'''
BAT='''@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist scene.json echo Sors d'abord le dossier du .zip : clic droit, Extraire tout. & pause & exit /b
set "PATH=%USERPROFILE%\\.local\\bin;%PATH%"
where uv >nul 2>nul || powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
uv run --no-project --python 3.13 --with imageio-ffmpeg dessiner.py
if exist VIDEO.mp4 start "" VIDEO.mp4
pause
'''
scene,to,sound,grade,*args=sys.argv[1:]
os.makedirs(to); out=[]
if '/poppins/' in open(os.path.join(HERE,scene),encoding='utf-8').read() and not any(a.startswith('font=') for a in args):
    args.append('font='+os.path.join(HERE,'../../../assets/fonts/poppins/Poppins-SemiBold.ttf'))   # the folder leaves without the repository
for a in args:
    k,v=a.split('=',1)
    if os.path.isdir(v): shutil.copytree(v,os.path.join(to,k)); v=k
    elif os.path.isfile(v): n=k+os.path.splitext(v)[1]; shutil.copyfile(v,os.path.join(to,n)); v=n
    out.append(f'{k}={v}')
for f in('stage.py',scene): shutil.copyfile(os.path.join(HERE,f),os.path.join(to,f))
shutil.copyfile(sound,os.path.join(to,'son.wav'))
json.dump({'scene':scene,'grade':grade,'args':[*out,'out=images']},open(os.path.join(to,'scene.json'),'w',encoding='utf-8'))
open(os.path.join(to,'dessiner.py'),'w',encoding='utf-8').write(RUN)
open(os.path.join(to,'lancer.py'),'w',encoding='utf-8').write(LAUNCH)
open(os.path.join(to,'DESSINER.bat'),'w',encoding='ascii',newline='\r\n').write(BAT)
