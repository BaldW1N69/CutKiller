# CutKiller

Montage vidéo automatique, pensé pour Windows (fonctionne aussi sous Linux/macOS) :
- **Shorts** : une vidéo longue devient des clips verticaux 9:16 calés sur les phrases.
- **Reel** : un rush face caméra perd ses retakes, ses faux départs et ses pauses.

Claude Code choisit les moments et les prises (skill `.claude/skills/cutkiller`), la CLI fait le travail mécanique (FFmpeg, Whisper).

## Installation (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

Le script vérifie Python 3.10+ et FFmpeg (propose `winget install Gyan.FFmpeg`), crée `.venv`, installe CutKiller et, si une carte NVIDIA est présente, les DLL CUDA pour Whisper. Il finit par `cutkiller doctor`.

## Utilisation

```powershell
.\.venv\Scripts\Activate.ps1
cutkiller doctor
cutkiller transcribe video.mp4 -o work\transcript.json --language fr
```

**Reel** (rush → prise propre) :
```powershell
cutkiller reel rush.mp4 --transcript work\transcript.json -o work\reel.mp4 --plan-only   # relire work\reel.plan.json
cutkiller reel rush.mp4 --transcript work\transcript.json -o work\reel.mp4 --platform tiktok
```

**Shorts** (vidéo longue → clips) : écrire `segments.json` (`{"segments": [{"id": 1, "start": 12.3, "end": 48.0}]}`, ou laisser Claude le proposer), puis :
```powershell
cutkiller snap --segments segments.json --transcript work\transcript.json --video long.mp4 -o work\snapped.json
cutkiller shorts --segments work\snapped.json --video long.mp4 --out-dir work\shorts --platform youtube tiktok instagram
```

Dans Claude Code : « fais des shorts de long.mp4 » ou « nettoie ce rush », et le skill déroule ces étapes en te montrant le plan avant chaque rendu.

## Performances
- GPU NVIDIA : transcription CUDA (float16) et encodage NVENC, détectés automatiquement.
- Sans GPU : Whisper en int8 sur CPU (`--model small` pour aller vite) et encodage x264.

## Développement
```powershell
pip install -e ".[dev]"
python -m pytest
```
La CI lance les tests sous Windows et Linux.

## Origine
Logique reprise et adaptée de projets MIT importés dans `third_party/` : voir [docs/HARVEST.md](docs/HARVEST.md).

## Feuille de route
1. Sous-titres animés (rendu Remotion de `third_party/claude-shorts/remotion/`).
2. Recadrage sur le visage (`third_party/ghost-editor/scripts/face_track.py`) et suivi du curseur pour les captures d'écran.
3. Styles, SFX et contrôle qualité issus de ghost-editor.
