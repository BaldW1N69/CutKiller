# Récolte : briques réutilisables pour CutKiller

Source : 5 archives open source (toutes sous licence MIT), importées dans `third_party/` **telles quelles**, licences et copyrights conservés.
Le noyau `cutkiller/` reprend déjà : transcription (claude-shorts), calage des bornes (claude-shorts), suppression des pauses (ghost-editor `autocut.py`), presets d'export (claude-shorts). Le reste est une base de travail à intégrer.

## Vue d'ensemble

| Dossier | Origine | Valeur pour CutKiller | Priorité |
|---|---|---|---|
| `third_party/claude-shorts/` | claude-shorts (Daniel Agrici) | Pipeline complet vidéo longue → clips verticaux : transcription, scoring des segments, coupe propre, recadrage, sous-titres animés, export | **Cœur** |
| `third_party/ghost-editor/` | ghost-editor (kurbaitaev) | Montage de prises brutes : meilleure prise par phrase, suppression des pauses, suivi du visage, 19 styles, SFX, QA automatique | **Cœur** |
| `third_party/social-research-skills/` | ScrapeCreators | Trouver *quoi* couper : posts surperformants, hooks, analyse de transcriptions et de commentaires | Utile (clé API payante) |
| `third_party/animated-shorts/` | claude-animated-shorts (Mr omi) | Formule de script courte (hook → escalade → chute), mixage audio avec ducking et loudness | Secondaire |
| `third_party/motion-skills/` | iart.ai | README seul : index de 19 packs de skills motion design (dépôts séparés) | Référence |

## Le pipeline CutKiller, brique par brique

| Étape | Fichiers à reprendre |
|---|---|
| **1. Préparation** (validation, normalisation, GPU) | `claude-shorts/scripts/preflight.sh`, `detect_gpu.sh` · `ghost-editor/scripts/prep.sh` (1080x1920, 30 fps, voix à -16 LUFS), `doctor.sh` |
| **2. Transcription** mot à mot | `claude-shorts/scripts/transcribe.py` (faster-whisper, CUDA) · `ghost-editor/scripts/transcribe.py` |
| **3. Type de contenu** | `claude-shorts/scripts/detect_content.py` (talking head / écran / podcast) |
| **4. Choix des segments** (vidéo longue) | `claude-shorts/references/scoring-rubric.md` (5 critères : hook, cohérence, émotion, densité, chute) · `social-research-skills/skills/transcript-intelligence`, `content-repurposing` |
| **4 bis. Choix des prises** (rush avec retakes) | `ghost-editor/references/take-selection.md` + `scripts/rawcut_prep.sh` → `vad_pauses.py` → `islands_tx.py` → `facescan.py` → `takes.py` → `plan_cut.py` → `subcheck.py` |
| **5. Coupe propre** | `claude-shorts/scripts/snap_boundaries.py` (jamais au milieu d'un mot, cale sur silences) · `ghost-editor/scripts/autocut.py`, `voice_smooth.py`, `qa_cut.py`, `open_pause.py` |
| **6. Recadrage 9:16** | `claude-shorts/scripts/compute_reframe.py` (suivi du curseur pour les captures d'écran) · `ghost-editor/scripts/face_track.py`, `headpose.py`, `lib/safezone.mjs` |
| **7. Sous-titres animés** | `claude-shorts/remotion/` (styles Bold, Bounce, Clean ; karaoké mot à mot, hook, barre de progression) · `claude-shorts/references/caption-styles.md` · `ghost-editor/scripts/lib/caption-templates.mjs`, `kinetic.mjs` |
| **8. Habillage / styles** | `ghost-editor/styles/*.json` (7 presets : clean, editorial, meme, cinematic, launch, kinetic, pop) · `ghost-editor/recipes/` (19 styles nommés) · `ghost-editor/references/styles.md` |
| **9. Son** | `ghost-editor/library/sfx/` (SFX CC0) · `ghost-editor/references/sound-and-memes.md`, `scripts/hf_mix_pcm.sh`, `voice_enhance.py`, `denoise.sh` · `animated-shorts/templates/audio/mix.py` (ducking, loudness) |
| **10. B-roll** | `ghost-editor/references/broll.md`, `scripts/broll_fetch.py`, `insert_prep.py`, `broll_qa.py` |
| **11. QA et export** | `ghost-editor/scripts/qa.py`, `framecheck.py`, `allframes_qa.py`, `approval_sheet.py` (planche de validation avant rendu) · `claude-shorts/scripts/export.sh` + `references/platform-specs.md` (YouTube Shorts, TikTok, Reels) |

Le pipeline complet de ghost-editor est décrit dans `third_party/ghost-editor/SKILL.md`, celui de claude-shorts dans `third_party/claude-shorts/SKILL.md`.

## Moteur de transcription (Whisper)

Le code source d'OpenAI Whisper (`openai-whisper` 20250625, MIT) n'est **pas** copié dans le dépôt : c'est exactement la version que ghost-editor épingle déjà, et elle s'installe avec `pip install openai-whisper==20250625`. Les trois moteurs déjà utilisés par les briques importées :

| Moteur | Utilisé par | Cible |
|---|---|---|
| `faster-whisper` | claude-shorts | GPU NVIDIA (CUDA), repli CPU ; le plus rapide hors Mac |
| `mlx-whisper` | ghost-editor | Mac Apple Silicon |
| `openai-whisper` | ghost-editor (repli) | Référence, plus lent |

Recommandation : faster-whisper comme moteur par défaut, mlx-whisper sur Mac, derrière une même interface qui produit un `words.json` mot à mot.

## Ce qui a été volontairement exclu

- **ghost-editor** : `docs/media` et `docs/img` (16 Mo de GIF de démo) ; `library/models/face_landmarker.task` (3,7 Mo, modèle MediaPipe Apache-2.0, à télécharger) :
  `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task` → à placer dans `third_party/ghost-editor/library/models/`.
- **animated-shorts** : `references/frames` et `references/sheets` (18 Mo d'images d'une chaîne tierce, marquées « étude privée, ne pas publier » par l'auteur).
- **claude-shorts** : `.github/`, image d'en-tête, CODE_OF_CONDUCT, CONTRIBUTING.
- **motion-skills** : l'archive ne contenait que la vitrine (GIF, HTML) ; seuls README et LICENSE sont gardés.

## Points d'attention

- **Chemins en dur** : plusieurs scripts ghost-editor pointent vers `~/.claude/skills/ghost-editor/` (ex. `scripts/headangle.py`). À rendre relatifs lors de l'intégration.
- **Plateforme** : ghost-editor est optimisé Mac (MLX, VideoToolbox) ; claude-shorts vise NVIDIA (CUDA, NVENC) avec repli CPU. Choisir la cible de CutKiller avant d'intégrer.
- **Dépendances lourdes** : FFmpeg, Python 3.10+, Node 18+, Remotion ; ghost-editor ajoute Gemini (B-roll), ElevenLabs (TTS, optionnel), Pexels.
- **Licences** : tout est MIT ; le code tiers embarqué par ghost-editor est MIT/Apache-2.0/BSD (voir `ghost-editor/docs/THIRD_PARTY/`), SFX en CC0, polices sous OFL. Garder les fichiers LICENSE si du code est copié ailleurs dans le dépôt.
- **Code non audité** : importé tel quel, ni exécuté ni relu ligne à ligne.

## Prochaines étapes proposées

1. Définir le périmètre de CutKiller : vidéo longue → shorts (base claude-shorts) ou rush talking head → reel (base ghost-editor), ou les deux.
2. Reprendre le squelette de claude-shorts comme pipeline principal.
3. Y greffer depuis ghost-editor : sélection des prises, suivi du visage, styles, SFX, QA.
4. Unifier transcription et format de données (un seul `words.json` mot à mot).
