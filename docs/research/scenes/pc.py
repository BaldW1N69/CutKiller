"""Packs a scene into a folder that a Windows computer with a graphics card draws by itself: a double click, a video.

`python3 pc.py <scene>.py folder sound.wav "FFmpeg grading" name=value ...`: the scene's own arguments; files and folders
named there go along. The folder then holds DESSINER.bat, which installs what it needs (uv, Python, Blender as a module) for this user only.
"""
# ruff: noqa
import json,os,shutil,sys
HERE=os.path.dirname(os.path.abspath(__file__))
RUN='''import glob,json,os,subprocess,sys
os.chdir(os.path.dirname(os.path.abspath(__file__))); k=json.load(open('scene.json',encoding='utf-8')); extra=sys.argv[1:]
if subprocess.run([sys.executable,'-W','ignore',k['scene'],*k['args'],*extra]).returncode: sys.exit('Le dessin s est arrete avant la fin. Relance : il reprend ou il en etait.')
import imageio_ffmpeg
g=k['grade'].replace(' ',''); first=int(os.path.basename(sorted(glob.glob('images/*.png'))[0])[:4])
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-framerate','30','-start_number',str(first),'-i','images/%04d.png','-i','son.wav','-vf',g,'-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-shortest','VIDEO.mp4'],check=True)
print('Termine : VIDEO.mp4')
'''
BAT='''@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=%USERPROFILE%\\.local\\bin;%PATH%"
where uv >nul 2>nul || powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
uv run --no-project --python 3.13 --with bpy==5.3.1 --with numpy --with imageio-ffmpeg dessiner.py
if exist VIDEO.mp4 start "" VIDEO.mp4
pause
'''
scene,to,sound,grade,*args=sys.argv[1:]
os.makedirs(to); out=[]
for a in args:
    k,v=a.split('=',1)
    if os.path.isdir(v): shutil.copytree(v,os.path.join(to,k)); v=k
    elif os.path.isfile(v): n=k+os.path.splitext(v)[1]; shutil.copyfile(v,os.path.join(to,n)); v=n
    out.append(f'{k}={v}')
for f in('stage.py',scene): shutil.copyfile(os.path.join(HERE,f),os.path.join(to,f))
shutil.copyfile(sound,os.path.join(to,'son.wav'))
json.dump({'scene':scene,'grade':grade,'args':[*out,'out=images']},open(os.path.join(to,'scene.json'),'w',encoding='utf-8'))
open(os.path.join(to,'dessiner.py'),'w',encoding='utf-8').write(RUN)
open(os.path.join(to,'DESSINER.bat'),'w',encoding='ascii',newline='\r\n').write(BAT)
