# Licences — CutKiller

Ce fichier recense la licence de chaque source auditée, de chaque fichier tiers copié dans ce repo et de chaque dépendance. **Règle** : aucun code n'est copié avant que sa licence soit inscrite ici. Tout fichier copié conserve son en-tête de copyright d'origine.

Colonne « Vérifiée » : ✅ = lue dans le fichier de licence de la source (2026-09-30) ; 🔎 = connue, à re-vérifier au moment de l'ajout de la dépendance.

## 1. Licence du projet

| Élément | Licence | Note |
|---|---|---|
| CutKiller (ce repo) | **Apache-2.0** (fichier `LICENSE`, depuis la phase 1 ; CC0 auparavant) | Compatible avec l'inclusion de code MIT, à condition de conserver les notices ; octroie une licence de brevet |
| Transitions `presets/gl-transitions.json` | MIT (210 shaders) ; BSD-3 (InvertedPageCurl, Hewlett-Packard) ; BSD-2 (StereoViewer, Ted Schundler) | Collection gl-transitions ; auteur et licence conservés par shader, notice MIT dans `presets/GL_TRANSITIONS_LICENSE` |
| `gl` (headless-gl, dépendance optionnelle) | BSD-2 | Contexte WebGL sans écran pour les transitions GL et la 3D |
| `three` 0.162.0 (dernière à accepter WebGL 1) | MIT, © Three.js authors | Animations 3D ; embarque opentype.js 1.3.4 (MIT, © Frederik De Bleser), qui lit les contours des polices |

## 2. Sources auditées (phase 0)

| Source | Version auditée | Licence | Vérifiée | Code dépendant de CapCut/ByteDance ? |
|---|---|---|---|---|
| OpenCut (réécriture, zip `OpenCut-main`) | snapshot fourni le 2026-09-30 | MIT, © 2026 OpenCut | ✅ | Non |
| opencut-classic (`github.com/opencut-app/opencut-classic`) | commit `cf5e79e` (2026-05-17) | MIT, © 2025-2026 OpenCut | ✅ | Non |
| claude-code-video-toolkit (zip, présenté comme « CapCut AI toolkit ») | v0.20.1 | MIT, © 2024 Digital Samba | ✅ | Non (grep `capcut|bytedance|jianying|douyin` : 0 résultat) |
| youtube-agent-skill / instagram-agent-skill (zips fournis le 2026-12-11) | `main` | MIT, © 2026 Jake Schincariol | ✅ | Non. Skills `yt-script`, `yt-retention`, `yt-shorts`, `ig-reel` copiés tels quels dans `.claude/skills/` avec leur `LICENSE` |

Le toolkit s'appuie sur des API propriétaires : ElevenLabs, Ideogram, et du GPU cloud via Modal ou RunPod. **Aucune de ces briques n'est reprise.**

## 3. Code tiers copié ou prévu dans ce repo

*Aucun fichier copié à ce stade.* Fichiers candidats, validés dans l'audit :

| Fichier source | Destination prévue | Licence | Phase |
|---|---|---|---|
| opencut-classic `apps/web/src/subtitles/ass.ts` (parseur) | `packages/captions/src/io/ass.ts` | MIT © 2025-2026 OpenCut | import ASS, non planifié |
| toolkit `templates/concept-explainer-short/gen_captions.py` (fonction `align`) | `workers/cutkiller_workers/script_align.py` | MIT © 2024 Digital Samba | 2 |

Idées **réimplémentées sans copie**, attribuées par courtoisie :
- `MediaTime` à 120 000 ticks/s (opencut-classic `rust/crates/time`) ;
- l'épinglage FFmpeg par sha256 (OpenCut `crates/media/setup`) ;
- le test render-baseline A/B (toolkit `tests/render-baseline`).

Phase 5 (audio) : aucun code tiers et aucun fichier audio tiers.
- Les effets sonores d'origine sont **synthétisés** par le dépôt (`packages/audio/src/sfx.ts` : bruit pseudo-aléatoire, filtre à variables d'état, enveloppes) à partir des presets `presets/sfx/`.
- Les 12 sons enregistrés `presets/sfx/*.flac` sont tous **CC0 1.0** (domaine public, redistribution permise, licence lue sur chaque page le 2026-12-23), coupés et remis au même niveau :
  - opengameart.org : `air-short`, `air-quick` (« 18 random video game sound effects »), `slide-pop` (« A slide pop sound »), `pop` (« 3 pop sounds »), `soft-click`, `soft-toggle`, `soft-drop` (Kenney, « Interface Sounds ») ;
  - freesound.org : `air-reverse` (SlavicMagic, 446010), `paper-flip` (gynation, 82379), `deep-boom` (Za-Games, 539968), `rise-short` (syntheffects, 685256), `glitch-hit` (h0p1r4e7o, 673773).
- La mesure de loudness et le limiteur sont ceux de FFmpeg (`ebur128`, `alimiter`), utilisé comme exécutable externe, comme ailleurs.

Phase 8 (profils cinématiques) : aucun code tiers et aucun asset tiers.
- Les techniques viennent de l'étude de 24 vidéos et 9 articles publics (`docs/research/cinematic.md`), lus en transcription, en résumé ou en description, sans téléchargement de vidéo. Seuls des faits et des chiffres sont repris : aucun extrait, aucune LUT, aucun son, aucun preset de logiciel.
- Le grain est un bruit gaussien généré par le dépôt (mulberry32 + Box–Muller). Le split toning, la vignette, le letterbox et les fondus sont écrits pour ce dépôt.

Phase 7 (QA) : aucun code tiers. Le banc de calibration, le format de rapport et la lecture des étiquettes Audacity (format texte documenté, sans code repris) sont écrits pour ce dépôt.

Phase 6 (image) : aucun code tiers. La caméra virtuelle (filtre médian, zone morte, glissement posé sur le déplacement du sujet, borne d'accélération), l'égalisation sur la peau, l'épaulement des hautes lumières, la génération des LUT `.cube` et la conversion CIELAB (formules CIE publiques) sont écrits pour ce dépôt. MediaPipe, prévu à l'audit, n'a pas été retenu : YuNet (OpenCV) fournit visages et points du visage avec une seule dépendance déjà prévue, et un modèle MIT de 230 Ko.

Phase 4 (sous-titres) : aucun code tiers. L'export SRT (`packages/captions/src/srt.ts`) est un writer d'une vingtaine de lignes écrit pour ce dépôt : le parseur SRT d'opencut-classic, prévu à l'audit, n'a pas été nécessaire (pas d'import de sous-titres). Le découpage remplace `chunk()` du toolkit, réécrit comme prévu. Le ratio de contraste suit la définition WCAG 2.x (luminance relative sRGB).

Phase 3 (motion) : aucun code tiers. Le solveur cubic-bezier suit la définition CSS (W3C *CSS Easing Functions*) et les ressorts suivent l'équation de l'oscillateur amorti. Les transitions (whip-pan, smooth-slide, glitch-cut) et le flou de mouvement sont écrits pour ce dépôt. Les transitions du toolkit, qui dépendent de Remotion, n'ont pas été reprises.

## 4. Dépendances prévues

| Dépendance | Usage | Licence | Mode | Vérifiée |
|---|---|---|---|---|
| FFmpeg (build Ubuntu 24.04, 6.1.1) | décodage, encodage x264/x265, loudnorm, ebur128, lut3d, blackdetect | GPL-2.0+ (build avec x264/x265) | exécutable externe, non lié, non redistribué | 🔎 |
| canvas (node-canvas) 3.2.3 | compositeur 2D | MIT ; binaires précompilés embarquant Cairo (LGPL-2.1 / MPL-1.1), Pango (LGPL-2.1) et leurs dépendances, liés dynamiquement | npm | ✅ (npm) |
| `@lottiefiles/dotlottie-web` 0.84.0 | dessin des animations Lottie (sans navigateur ; module WASM lu dans le paquet, jamais téléchargé) | MIT, © 2023 LottieFiles.com ; le module WASM embarque ThorVG (MIT) et libwebp (BSD-3-Clause) | npm | ✅ (npm) |
| zod 4 | schémas EDL / profils | MIT | npm | ✅ (npm) |
| yaml 2 | lecture des profils | ISC | npm | ✅ (npm) |
| typescript 7, vitest 5, tsx, @biomejs/biome | build, tests, lint | Apache-2.0 / MIT / MIT / MIT-Apache-2.0 | dev | 🔎 |
| pytest, ruff, uv | tests et lint des workers | MIT / MIT / MIT-Apache-2.0 | dev | 🔎 |
| faster-whisper 1.2 + CTranslate2 4.8 | transcription au mot | MIT / MIT | pip | 🔎 |
| Poids Whisper `large-v3-turbo` (OpenAI, conversion Systran) | modèle ASR | MIT | téléchargés à l'exécution depuis HuggingFace, non commités | 🔎 |
| torch 2.14 (CPU) / torchaudio 2.11 | inférence, alignement forcé CTC (`forced_align`) | BSD-3-Clause / BSD-2-Clause | pip | 🔎 |
| transformers | chargement du modèle wav2vec2 | Apache-2.0 | pip | 🔎 |
| `jonatasgrosman/wav2vec2-large-xlsr-53-french` | modèle d'alignement FR | Apache-2.0 | téléchargé à l'exécution | ✅ (carte du modèle, phase 2) |
| silero-vad 6 | détection de parole | MIT | pip (modèle inclus) | 🔎 |
| librosa 0.11, soundfile, numpy | beats, onsets | ISC / BSD-3-Clause / BSD-3-Clause | pip | 🔎 |
| opencolorio 2.6 | log vers Rec.709 (configuration ACES incluse) | BSD-3-Clause | pip | ✅ (fichier LICENSE) |
| scenedetect-headless 0.7 (avec click, platformdirs, tqdm) | coupes d'une vidéo, pour le rapport de couleur | BSD-3-Clause ; BSD-3-Clause, MIT, MPL-2.0 et MIT | pip | ✅ (PyPI) |
| opencv-python-headless 5.0 | détection de visages (`FaceDetectorYN`) | Apache-2.0 ; la wheel embarque FFmpeg (LGPL-2.1+) et d'autres bibliothèques sous licences permissives | pip | ✅ (PyPI, phase 6) |
| Modèle YuNet `face_detection_yunet_2023mar.onnx` (opencv_zoo) | détecteur de visages et 5 points (yeux, nez, bouche) | **MIT**, © 2020 Shiqi Yu (`models/face_detection_yunet/LICENSE`) | téléchargé à l'exécution (sha256 épinglé), non commité | ✅ (fichier LICENSE, phase 6) |
| Modèle MODNet (`Xenova/modnet`, ONNX, 25 Mo) | détourage de la personne, pour les titres et animations dans le plan (tâche `matte`) | **Apache-2.0** | téléchargé à l'exécution (sha256 épinglé), non commité | ✅ |
| Modèle U-2-Net du ciel (`JianyuanWang/skyseg`, ONNX, 176 Mo, d'après `xiongzhu666/Sky-Segmentation-and-Post-processing`) | détourage du ciel, pour en mettre un autre (tâche `sky`) | **MIT** | téléchargé à l'exécution (sha256 épinglé), non commité | ✅ |
| SAM 2.1 tiny (`facebook/sam2.1-hiera-tiny`, 156 Mo) | détourage d'un objet sans la main qui le tient (tâche `thing`) | **Apache 2.0** | téléchargé à l'exécution (révision épinglée), non commité | ✅ |
| Depth Anything V2 **Small** (`depth-anything/Depth-Anything-V2-Small-hf`, 99 Mo) | distance de chaque point, pour bouger la caméra d'un plan fixe (tâche `camera`). Les versions Base et Large sont non commerciales : ne pas les employer | **Apache 2.0** | téléchargé à l'exécution (révision épinglée), non commité | ✅ |
| Modèle BiRefNet lite (ONNX) | détourage d'un objet sur sa photo (tâche `cutout`) | **MIT** | téléchargé à l'exécution (sha256 épinglé), non commité | ✅ |
| Objaverse 1.0 (Allen AI), sous-ensemble LVIS | objets 3D des gags (`find_object`) | jeu ODC-By 1.0 ; **chaque modèle a la sienne**, lue sur Sketchfab : seuls CC BY 4.0 et CC0 sont proposés, crédit écrit dans `credits.txt` | téléchargé à la demande, non commité | ✅ |
| Blender (`bpy`) | prototype de scènes 3D (`docs/research/scenes/`) | **GPL-3.0** | outil externe lancé à part, ni dépendance ni livré | ✅ |
| Modèle RT-DETR (`PekingU/rtdetr_r18vd`, 80 Mo) | suivi de ce qui bouge dans un montage d'action (tâche `follow`) | **Apache-2.0** | téléchargé à l'exécution (révision épinglée), non commité | ✅ (carte du modèle) |
| `laion/CLIP-ViT-B-32-laion2B-s34B-b79K` | vérifie que chaque image montre ce qui est dit (tâche `look`) | **MIT** | téléchargé à l'exécution (révision épinglée), non commité | ✅ (carte du modèle) |
| `laion/clap-htsat-unfused` | dit l'ambiance d'un morceau (tâche `listen`) | **Apache-2.0** | téléchargé à l'exécution (révision épinglée), non commité | ✅ (carte du modèle) |
| Hybrid Demucs (`HDEMUCS_HIGH_MUSDB_PLUS` de torchaudio, Meta) | sépare batterie, basses, voix et reste d'un morceau (tâche `listen`) | code et modèles publiés sous **MIT** ; entraîné sur MUSDB18-HQ, jeu de données réservé à la recherche | téléchargé à l'exécution, non commité | 🔎 (dépôt `facebookresearch/demucs` ; portée du jeu d'entraînement à faire confirmer avant un usage commercial sensible) |
| `Helsinki-NLP/opus-mt-fr-en` | traduit les mots-clés français pour chercher et vérifier les images (tâche `translate`) | **Apache-2.0** | téléchargé à l'exécution (révision épinglée), non commité | ✅ (carte du modèle) |
| espeak-ng | génération de fixtures de test uniquement | GPL-3.0 | outil de dev, non redistribué | 🔎 |
| OpenTimelineIO (optionnel) | export vers Resolve / Premiere | Apache-2.0 | pip | 🔎 |

Assets :
- polices sous **SIL OFL 1.1** uniquement. Commitées dans `assets/fonts/`, avec leur `OFL.txt` (l'OFL autorise la redistribution avec le logiciel) :

  | Police | Fichiers | Source | Licence | sha256 |
  |---|---|---|---|---|
  | Poppins | `Poppins-ExtraBold.ttf`, `Poppins-SemiBold.ttf` | `github.com/google/fonts` (`ofl/poppins`) | SIL OFL 1.1, © 2020 The Poppins Project Authors | `f2ab17c1…f958e1`, `d3bf1bda…a0286` |
  | Inter | `Inter-Medium.ttf`, `Inter-Bold.ttf`, `Inter-ExtraBold.ttf` | npm `@expo-google-fonts/inter` 0.4.3 (fichiers copiés, pas de dépendance) | SIL OFL 1.1, © 2020 The Inter Project Authors | `f1738576…9f9cd5`, `fbe825cb…e3bc3e`, `1b9fab96…f803c2` |
  | Instrument Serif | `InstrumentSerif-Regular.ttf`, `InstrumentSerif-Italic.ttf` | npm `@expo-google-fonts/instrument-serif` 0.4.1 (idem) | SIL OFL 1.1, © 2022 The Instrument Serif Project Authors | `56ac3be0…2f8c99`, `9c86e4d5…6f046e` |
  | Instrument Sans | `InstrumentSans-Medium.ttf` | npm `@expo-google-fonts/instrument-sans` 0.4.2 (idem) | SIL OFL 1.1, © 2022 The Instrument Sans Project Authors | `55c9b7e8…cb4e13` |
  | Geist, Manrope, IBM Plex Sans (graisses fines des sous-titres) | `Geist-Medium.ttf`, `Manrope-SemiBold.ttf`, `IBMPlexSans-Medium.ttf` | npm `@expo-google-fonts/geist` 0.4.2, `manrope` 0.4.3, `ibm-plex-sans` 0.4.1 (idem) | SIL OFL 1.1, © 2024 The Geist Project Authors, © 2019 The Manrope Project Authors, © 2019 IBM Corp. | `c9a02ce9…1bba192`, `7efdba6b…d08024c`, `0ebb5ad4…f4a294` |
  | Bebas Neue | `BebasNeue-Regular.ttf` | npm `@expo-google-fonts/bebas-neue` 0.4.1 (idem) | SIL OFL 1.1, © 2010 Dharma Type | `830ea186…193f04` |
  | Pinyon Script (écriture à la main des étiquettes) | `PinyonScript-Regular.ttf` | npm `@expo-google-fonts/pinyon-script` 0.4.1 (idem) | SIL OFL 1.1, © 2024 The Pinyon Project Authors | `0f816f50…5cdb0e` |

- atlas et relief du modèle `map` (`effects/motion/map/atlas.json.gz`, `relief.jpg`) : Natural Earth 1:50m et 1:10m, **domaine public** ; réduits par `fixtures/atlas.py` ;
- texture de la Terre `assets/3d/earth.jpg` (sha256 `86afca72…0cb6e3`) : « Blue Marble », NASA Earth Observatory, **domaine public** ; copiée du paquet npm `three-globe` (MIT, © Vasco Asturiano), réduite à 2048 × 1024. Les autres objets en 3D sont construits par le code du dépôt ;
- SFX **générés procéduralement** par le repo ;
- LUT **générées** par le repo, aucun pack commercial ;
- animation Lottie `fixtures/lottie/check.json` (coche) : écrite à la main pour ce dépôt. Les animations Lottie de l'utilisateur gardent leur propre licence, à vérifier une par une (`credit`).

## 5. Médias de test (jamais commités)

Téléchargés dans `.cache/rushes` par `pnpm rushes`, d'après [`fixtures/rushes.json`](fixtures/rushes.json). Aucune vidéo produite à partir d'eux n'est publiée ; toute publication devrait reprendre l'attribution.

| Média | Licence | Attribution |
|---|---|---|
| Entretien « Pierre Vallee, Trois-Rivières » (Global Lives Project), extraits de 60 et 180 s | CC BY 3.0 | Global Lives Project — K. Vanderborght, D. Fabrega, M. Dietlin, R. Leeuwenkroon, M. Ploska, C. Genest |
| « Thunder (hip-hop instrumental) » — Cely Grande | CC0 1.0 | — |
| Voix synthétique française (espeak-ng) et mires FFmpeg | générées par le repo | — |
| Portrait d'Eileen Collins (`astronaut.png` de scikit-image 0.24, sha256 épinglé), composé par FFmpeg dans les fixtures de visage | domaine public (NASA Great Images ; « no known copyright restrictions ») | NASA |

Des témoignages de Wikimania Paris 2026 sous CC BY 4.0 (Wikimedia France) avaient été retenus, mais `upload.wikimedia.org` refuse les téléchargements depuis l'IP de sortie de l'environnement cloud (HTTP 429).

## 6. Écartés pour raison de licence

| Brique | Licence | Motif |
|---|---|---|
| Remotion (`remotion`, `@remotion/*`) | Remotion License (source-available) | Gratuit seulement pour les particuliers et les structures de ≤ 3 salariés ; interdiction de revendre un dérivé. **Ce n'est pas de l'open source au sens OSI.** Les templates et transitions du toolkit en dépendent |
| essentia | AGPL-3.0 | Contamination réseau/distribution |
| madmom (modèles) | CC BY-NC-SA 4.0 | Usage non commercial uniquement |
| torchaudio `MMS_FA` (poids) | CC BY-NC 4.0 | Usage non commercial uniquement |
| CrisperWhisper | CC BY-NC 4.0 | Usage non commercial uniquement |
| aubio | GPL-3.0 | Évitable : librosa couvre le besoin |
| Toute API, SDK ou asset CapCut / ByteDance | propriétaire | Interdit par les contraintes du projet |

## 5. Multilingue et image Docker (consolidation, 2026-11-19)

| Élément | Usage | Licence | Mode | Vérifiée |
|---|---|---|---|---|
| `jonatasgrosman/wav2vec2-large-xlsr-53-{english,spanish,german,italian,portuguese,dutch}` | alignement forcé par langue | Apache-2.0 (fiche du modèle) | téléchargé au premier usage, non redistribué | 🔎 |
| num2words 0.5 | nombres → mots pour l'aligneur (hors français) | LGPL-2.1 | dépendance Python importée, non modifiée | 🔎 |
| espeak-ng (voix de test anglaises) | fixtures de test uniquement | GPL-3.0 | outil de test, rien n'est livré | ✅ |
| Image Docker `ghcr.io/baldw1n69/cutkiller` | distribution | contient FFmpeg (GPL-2.0+), Node.js (MIT), Python (PSF) et les paquets Debian bookworm, sous leurs licences | les sources de chaque paquet Debian sont disponibles via `apt-get source` / snapshot.debian.org | 🔎 |

Les modèles de parole (Whisper, aligneurs) ne sont **pas** inclus dans l'image : ils sont téléchargés dans `/models` au premier usage.

## 6. Démo du README

`docs/media/demo.webp` : extrait de 10 s de l'entretien Global Lives Project « Pierre Vallee, Trois-Rivières » (CC BY 3.0, Karen Vanderborght, David Fabrega, Marie Dietlin, Rafi Leeuwenkroon, Marianne Ploska, Catherine Genest), à gauche brut, à droite monté par CutKiller (recadré, étalonné, sous-titré). Attribution reprise à la fin du README.
`docs/media/filters.webp` : « Chateau Frontenac illuminated at night in Quebec City », Wilfredo Rodríguez (Wilfredor), CC0, Wikimedia Commons, passé dans onze filtres de CutKiller. `docs/media/animations.webp` : dessiné par CutKiller (`fixtures/motion-board.ts --readme`).
