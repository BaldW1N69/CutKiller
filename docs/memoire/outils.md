# Outils et archives déjà évalués, anciennes branches

Lire avant d'ajouter un outil ou une bibliothèque.
Les « § » du texte renvoient à l'ancien `MEMOIRE.md` : § 1 → `commandes.md`, § 3 → `references.md`, § 4 et § 5 → `outils.md`, § 6 → `decisions.md`, § 7 → `journal.md`.

## 4. Outils disponibles
- **Skills du dépôt** (`.claude/skills/`, chargés automatiquement) : `yt-script` (accroches notées), `yt-retention` (courbe de rétention),
  `yt-shorts`, `ig-reel` (beat sheet minuté). Fournis par l'utilisateur, MIT. Les autres skills de ses packs (DM, commentaires, SEO…) n'ont pas été gardés.
- **Connecteurs** : Filmit (pilote After Effects, Premiere et DaVinci **sur le PC de l'utilisateur, logiciel ouvert**) ; Higgsfield, ViewMax et vidIQ
  (agrandissement vidéo par IA, payant en crédits).
- **Rétro-ingénierie d'AE, DaVinci ou Premiere : refusée** (interdit par leurs licences et inutile). On passe par leurs interfaces officielles
  (Filmit) ou par des équivalents libres : Blender (suivi 3D), Motion Canvas (motion design), détourage IA.
- **Archives envoyées par l'utilisateur, évaluées le 2026-12-11** (ne pas ré-évaluer) :
  | Outil | Licence | Verdict |
  |---|---|---|
  | **Motion Canvas** | MIT | **Retenu** pour les scènes animées complexes (explainers, schémas, code, maths) rendues avec transparence puis posées en calque. À préférer à Remotion, dont la licence est payante pour les entreprises de plus de 3 personnes. |
  | **pyannote-audio** | MIT (code) ; modèle `community-1` sur Hugging Face à conditions à accepter | **Retenu** : diarisation (qui parle quand) pour podcasts et interviews : recadrage sur la personne qui parle, sous-titres par locuteur. Demande un `HF_TOKEN` (pas encore fourni) et torch ≥ 2.11. |
  | **GSAP** | Licence propriétaire « no charge » (pas open source) | Non copié dans le dépôt : licence incompatible avec un dépôt Apache, et notre moteur d'animation (ressorts, courbes) fait déjà le travail. Ses idées de courbes (back, elastic, bounce) sont réimplémentables. |
  | **onetake** | PolyForm Noncommercial | Non intégré (interdit en usage commercial sans licence Pro à 79 $). Méthodes réutilisables en les réécrivant : continuité entre plans, caméra qui « chasse » le sujet, contrôle de lisibilité, carte de la musique. |
  | **openui** | MIT | Non intégré : framework d'interface générative pour chat, sans usage vidéo direct. |
  | **PySceneDetect** | BSD-3 | **Retenu (paquet pip `scenedetect`, pas de copie du code)** : découpe des rushs en plans (aujourd'hui seul le filtre `scene` de FFmpeg sert, en QA de référence) pour choisir des B-roll sans couper en plein plan et caler les coupes sur le beat. |
  | **OpenCV 5** | Apache-2.0 | Déjà dépendance des workers (`opencv-python-headless`, visages YuNet). À exploiter : suivi d'objet et suivi plan (homographie) pour accrocher texte ou écran à un objet filmé (style khan.ayan9). Pas besoin du code source. |
  | **Agent Reach** (archive envoyée le 2026-12-28) | MIT | Non installé : lit des sites sociaux pour une IA (surtout chinois, YouTube, Reddit). Rien pour monter ni télécharger une vidéo Instagram ; pour les sites à connexion, il reprend la session de son Chrome, et l'auteur prévient que le compte peut être limité. Lu sans être lancé. |
  | **MoviePy** | MIT | Non intégré : bibliothèque de montage Python qui fait doublon avec notre rendu FFmpeg + Cairo, en plus lent. |
  | **Doc Python de Blender 5.3** | Documentation | Référence pour scripter Blender (suivi de caméra 3D, écrans flottants). Gardée hors du dépôt (100 Mo) ; la doc en ligne suffit. |
  | **Theatre.js** (reçu le 2026-12-22) | cœur Apache-2.0, éditeur visuel **AGPL-3.0** | Écarté : son intérêt est l'éditeur ; le cœur double nos courbes et ressorts. |
  | **awesome-motion-animation** (reçu le 2026-12-22) | liste CC BY 4.0 | 47 liens, pas de code. En ressort **Lottie** via `@lottiefiles/dotlottie-web` (MIT, 5,7 Mo) : essayé dans Node, transparent, mêmes images à chaque rendu, 2,7 ms/image en 600×600, sans navigateur. **Retenu** (tâche 11) ; licence de chaque animation à vérifier. |

- **Briques open source évaluées le 2026-12-22** (licences lues à la source ; rien n'est encore installé ni mesuré) :
  | Besoin | À utiliser | Écarté |
  |---|---|---|
  | Motion design | **Notre moteur (décidé, § 6).** Abandonné : HyperFrames (Apache-2.0, `npx hyperframes`, Node 22.19+) : 452 blocs et composants HTML, dont **142 seulement** à contenu modifiable en format libre ou vertical, rendu transparent (`webm`, `mov` ProRes 4444). **415 des 452 utilisent GSAP** : gratuit, usage commercial compris, mais pas open source et interdit dans un éditeur visuel d'animations sans code concurrent de Webflow. Donc ne jamais copier GSAP ni ces blocs dans le dépôt. Télémétrie active par défaut : la couper (`DO_NOT_TRACK`) | Remotion (payant au-delà de 3 personnes), `lottie` Python (AGPL) |
  | Détourage | **BiRefNet_lite** (MIT, 178 Mo), **BEN2** base (MIT, 381 Mo), **SAM 2** (Apache-2.0) pour suivre le même sujet d'une image à l'autre | MatAnyone (licence S-Lab), SAM 3 (licence Meta), CorridorKey (CC BY-NC-SA + conditions) |
  | Suivi de points | OpenCV (déjà là), puis **TAPIR / TAPNext** (Apache-2.0, poids compris) | CoTracker (CC BY-NC) |
  | Ralenti fluide | **Practical-RIFE** ou `rife-ncnn-vulkan` (MIT) | — |
  | Stabilisation, fond vert, égaliseur, dé-esseur | **filtres FFmpeg** `vidstab*`, `chromakey` + `despill`, `equalizer`, `deesser` (présents dans FFmpeg 6.1 d'Ubuntu ; à vérifier sous Windows) | Gyroflow (GPL) |
  | Voix | **DeepFilterNet** (MIT/Apache), sinon ClearerVoice (Apache-2.0) ; **Demucs** (MIT) pour isoler la voix d'une musique | pedalboard, matchering (GPL) |
  | Qui parle à l'image | **LR-ASD** (MIT), sans jeton contrairement à pyannote | — |
  | Couleur | nos looks + `colour-science` (BSD) | color-matcher (GPL) ; packs de LUT « film » : origine des fichiers incertaine |
- DaVinci Resolve 21 (06/2026) et 21.1 (09/2026) : comparaison faite le 2026-12-22, ne pas refaire. Retards : motion design ; absents : détourage,
  suivi, 3D, vitesse variable, stabilisation, fond vert. Le but est d'égaler les **résultats** sur les formats de l'utilisateur, pas le nombre d'outils.

## 5. Branches d'avant la consolidation (archives, ne plus développer dessus)
| Branche | Contenu | Sort |
|---|---|---|
| `eager-faraday-hwmbir` | Produit consolidé (inclut `lucid-knuth` et `upbeat-hypatia`) | **Base de `main`** |
| `lucid-knuth-x7govk`, `upbeat-hypatia-kdm3ic` | Ancêtres d'eager-faraday | Inclus |
| `cool-rubin-n1f0oy` | Grille de review + journal des corrections | Porté → `docs/review/` |
| `modest-faraday-g7t55z` (inclut `zen-clarke`, `modest-maxwell`, `wonderful-ritchie`) | Python : **287 transitions** (xfade + 214 GL, `cutkiller/transitions/`), moteur d'animation (12 préréglages, scripts Python `frame(t)` et pages HTML), banques de sons | Sons portés en TS. **212 transitions GL portées** (les xfade font doublon ; 2 GL à texture écartées). Animations : à porter (§ 6) |
| `jolly-dirac-mo7uxs` | Python + **Remotion** (`studio/src/EditorialReel.tsx`, `MotionDesign.tsx`, `BeatCut.tsx`), tri des rushs, générateur de musique | **À porter pour le motion design** (§ 6) |
| `gifted-darwin-sn0oiy` | Repart de zéro en Python (transcription, retakes, shorts) + 470 fichiers tiers non branchés (`third_party/` : ghost-editor, claude-shorts) | Abandonnée : doublon moins complet. `install.ps1` repris et adapté. Bibliothèque SFX CC0 de ghost-editor : piste si Freesound ne suffit pas |

Lire une archive sans la checkout : `git show origin/claude/<branche>:<chemin>`.
