# MEMOIRE — à lire en premier à chaque session

> Court exprès : lis-le en entier (~3 min), puis travaille. Mets-le à jour **avant** de finir une session.
> Dernière mise à jour : 2026-12-22.

## 0. Règles de travail (demandées par l'utilisateur)
1. **`main` est la seule source de vérité.** On ne développe plus sur des branches qui restent à côté.
   Chaque session part de `main`, travaille sur sa branche `claude/…`, puis **fusionne dans `main` via une PR**
   et ajoute une ligne au journal (§ 7). Une branche non fusionnée = travail perdu pour la session suivante.
2. **Ne jamais redemander ce qui existe déjà** : vérifier d'abord ici, puis `pnpm cutkiller doctor`
   (il liste les clés d'API trouvées), puis le code.
3. Réponses en français, courtes, honnêtes sur les limites. L'utilisateur est sur **Windows**.
4. Quand l'utilisateur corrige un montage, noter sa remarque dans `docs/review/CORRECTIONS.md`.

## 1. Ce qu'est CutKiller aujourd'hui
Monorepo TypeScript (Node 22, pnpm) + workers Python (`workers/`, uv) pour l'analyse (Whisper, alignement au mot, VAD, beats, visages YuNet).
Pipeline : rushes → **EDL JSON éditable** → rendu FFmpeg + compositeur Cairo → **contrôle qualité sur 44 règles** (score /100 :
**moitié technique, moitié éditoriale** — rythme visuel, illustrations/min, fin sur la chute, accroche, aucun échange technique ; `technicalScore`/`editorialScore` dans le rapport, `--min-technical` pour la CI).

| Besoin | Commande |
|---|---|
| Tout d'un coup | `pnpm cutkiller auto rush.mp4 [musique.mp3] -p short -o out [--draft] [--look neon-80s] [--broll-search "…"] [--music "…"]` |
| Vidéo longue → N Shorts classés | `pnpm cutkiller shorts long.mp4 -p short -o out --count 5 [--ai]` |
| Retoucher à la main | `plan` → éditer `edit.edl.json` → `render` → `check` |
| Monter par la transcription (navigateur) | `pnpm cutkiller studio rush.mp4 -p short -o out` |
| Finir dans Premiere / DaVinci | `pnpm cutkiller export out/edit.edl.json -o edit.xml` (ou `.otio`) |
| Musique / effet sonore libres | `pnpm cutkiller music "epic"` · `pnpm cutkiller sfx "whoosh"` |
| Transitions (5 natives + 212 shaders `gl-*`) | `pnpm cutkiller transitions [mot]` ; dans l'EDL : `"preset": "gl-cross-zoom@1"` |
| Animations graphiques | piste `graphics` de l'EDL : `counter`, `pop`, `slide`, `arrow`, `circle`, `cta`, `image` ; posées seules sur les nombres prononcés (profils short/long) |
| Images et vidéos des mots-clés | auto (profils short/long) : mots-clés concrets → **vidéo libre plein cadre à la place de l'orateur** (NASA, Commons ; Pexels/Pixabay si clé ; piste `footage`), sinon image (plein cadre ou carte) ; **chaque image est regardée par CLIP** (tâche worker `look`, ~600 Mo au 1er usage, recherche ≈ 2 min) ; le sujet du montage revient dans les trous ; 3 sons d'entrée qui alternent ; `--no-images` pour couper |
| Ménage d'un montage complet | auto (profil `long`, `montage.cleanup`) : pannes de son coupées en entier, politesses d'ouverture sautées, faux départ de la 1re phrase coupé (« After all of this time, I mean, »), fin sur la conclusion ; `ℹ [editorial.cleanup]` liste chaque coupe |
| Titres animés (typo cinétique) | auto (profils `long` et `short`, `graphics.titles`) : là où aucune image ne convient, une phrase forte s'écrit au mot près (durée qui défile avec des blocs, date, affirmation), en plein cadre à la place de l'orateur ou à côté de lui ; type `title` dans l'EDL ; sous-titres masqués pendant le titre ; en, fr. En vertical : toujours plein cadre, hors des boutons des plateformes, ouvre le Short si un chiffre est dit dans les 4 premières secondes, et la chute a son titre. Phrases choisies par `packages/motion/src/phrases.ts` (**ne pas baisser `MIN_SCORE` pour satisfaire la QA** : cela ressort des phrases creuses) |
| Cold open (vidéo longue ≥ 60 s) | auto (profil `long`, `montage.coldOpen`) : meilleure phrase (> 20 s, note ≥ 7/10) en ouverture, glitch, retour au début ; `ℹ [editorial.cold-open]` dans le journal |
| Écran « A vs B » | auto (profils short/long, `graphics.versus`) : « not X. It's Y », « X instead of Y », « X vs Y », « pas X, c'est Y », « X plutôt que Y » → deux moitiés + badge VS, gagnant en couleur d'accent, perdant barré ; type `versus` dans l'EDL |
| Diagnostic | `pnpm cutkiller doctor` |
| Piloté par Claude | `pnpm cutkiller mcp` (11 outils, dont `find_sound`) |

Profils (`profiles/*.yaml`) : `short`, `long`, `cinematic`, `cinematic-short`, `tutorial`. Looks : film-print, bleach-grit, neon-80s, teal-orange, noir, clean.
Transitions GL : `presets/gl-transitions.json` (collection gl-transitions, MIT/BSD) rendue par headless-gl (`packages/render/src/gl.ts`).
Sous Linux sans écran : `xvfb-run -a` (sinon repli en fondu enchaîné, signalé). `gl` doit être chargé avant `canvas` (`render/preload`).
Docker : affichage lancé par `docker/with-display.sh` (**jamais `xvfb-run` en PID 1 : il bloque**). Sources GLSL passées en ASCII.
Graphismes : dessin Cairo `packages/render/src/graphics.ts` (sous les sous-titres, dans le flou de mouvement), passe `graphics`
`packages/motion/src/graphics.ts` (après `captions`, SFX `audio.sfx.graphic` à l'atterrissage du compteur, `audio.sfx.image` à l'entrée d'une image).
Images : mots-clés `packages/editorial/src/keywords.ts`, recherche/téléchargement `packages/cli/src/illustrate.ts` et `footage.ts` (vidéos ; avant les passes, `PassContext.illustrations`),
placement `placeImages` (motion), dessin `image` (render). QA éditoriale : `packages/qa/src/checks/editorial.ts`. Fin des Shorts : `payoffScore` + `metaTalk` du lexique (en, fr).
Français : mots-clés traduits en anglais sur la machine (tâche worker `translate`, opus-mt-fr-en, ~300 Mo au 1er usage). Images déjà trouvées reprises (`illustrations/found.json`, à supprimer pour chercher de nouveau).
Requêtes vers l'extérieur : nom générique (`USER_AGENT`, `net.ts`), **jamais le pseudo, le dépôt ni l'e-mail de l'utilisateur** ; un contact seulement s'il le règle lui-même (`CUTKILLER_USER_AGENT`).
Bibliothèques libres : Wikimedia limite les requêtes (une à la fois, attente demandée respectée) ; Openverse répond 429 depuis le conteneur cloud, donc moins d'images ici que sur le PC.
Déjà fait, ne pas refaire : **recadrage 9:16 qui suit le visage** (`packages/reframe`), punch-ins sur l'emphase, sous-titres karaoké, ducking, -14 LUFS, L-cuts, 16 langues, export OTIO/XML, Docker, CI Linux/Windows/macOS.
Détails : `README.fr.md`, `ROADMAP.md` (§ 9 = file d'ambitions A1–A12), `docs/`.

Tests : `pnpm check && pnpm typecheck && xvfb-run -a pnpm test` (installer `espeak-ng` et `xvfb` avant : voix de test, contexte OpenGL).
Si l'EDL, le profil ou les règles QA changent : `pnpm schema && pnpm run docs:rules` et versionner `schema/` et `docs/rules.md` (contrôlés en CI).

## 2. Clés d'API (l'utilisateur les a déjà fournies : ne pas les redemander sans vérifier)
| Variable | Sert à | Obtenir |
|---|---|---|
| `FREESOUND_API_KEY` | effets sonores enregistrés (`sfx`, `find_sound`) | freesound.org/apiv2/apply |
| `JAMENDO_CLIENT_ID` | musique (sinon Openverse, sans clé) | devportal.jamendo.com |
| `PEXELS_API_KEY` | plans de coupe | pexels.com/api |
| `PIXABAY_API_KEY` | plans de coupe | pixabay.com/api/docs |

- **Sur le PC Windows** : fichier `%APPDATA%\cutkiller\.env` (créé vide par `install.ps1`) ou `.env` à la racine du dépôt. Lu à chaque lancement, jamais commité.
- **En session cloud** (conteneur neuf à chaque fois) : aucune clé n'est présente. Freesound peut être enregistrée une fois comme secret
  d'environnement pour `freesound.org` (en-tête `Authorization: Token …`, CutKiller l'envoie ainsi). Pexels, Pixabay et Jamendo passent la clé
  autrement : il faut un `.env` local. Ne jamais faire coller une clé dans le chat.

## 3. Ce que l'utilisateur attend (sa barre de qualité)
- Des montages **du niveau d'un monteur pro**, pas « rapides mais plats ». Couper pour accélérer ne suffit pas : il faut **relancer l'attention
  avec du mouvement** (chiffres qui pop, objets qui glissent dans le cadre, typo animée, transitions soignées, SFX calés).
- **Tension narrative** : montée, fausse résolution, relance, puis payoff (comme un livre qu'on lit d'une traite).
- **Pas de zooms gratuits** : un zoom seulement sur un mot fort ou une chute.
- **1080p minimum** en sortie, sans perte de qualité par ré-encodages successifs.
- Animations type MrBeast « raisonnable » (pas d'explosions), pas d'animations basiques.

### Références analysées le 2026-12-11 (ne pas ré-analyser)
| Réf. | Ce qu'elle fait | Faisable |
|---|---|---|
| root.visuals (12 s, 4:3) | Typo cinétique mot à mot : serif italique fin + gras, accent rouge, flou de mouvement ; **texte derrière le sujet** (détourage) ; un changement toutes les ~0,5 s ; macros intercalées ; étalonnage orange et sombre | Typo : oui. Texte derrière le sujet : oui avec détourage IA |
| khan.ayan9 (6 s, 9:16) | Écrans et affiches flottant **en 3D** autour du sujet (suivi de caméra), texte reflété dans les lunettes, whip pan final | Difficile en code → Blender (suivi de caméra) ou After Effects via le connecteur Filmit |
| dan.videoedits « $5 vs $100 edit » (14 s, 9:16) | Typo « magazine » calée sur chaque mot, mot-clé souligné en jaune, **illustration détourée qui apparaît sur le mot** (bourdon), zooms motivés sur le visage | **Oui, le plus proche du besoin** (voix off + rushs) : à faire en premier |
| JAPAN (Sony FX30, 54 s, 16:9) | Montage d'ambiance : plans ciné, étalonnage, titre « JAPAN 日本 », sous-titres bilingues | Exemple de ce que l'utilisateur peut demander |
| « The Power of SIMPLE Editing » (5 min, 16:9, analysée le 2026-12-12) | Tuto ciné face caméra, **11 coupes/min**, plan médian 2,6 s. Ouvre sur une **« shot sequence »** (4–8 plans d'une même action, même durée, raccord dans le mouvement) qui sert d'accroche. Musique choisie au **BPM**, changements de scène sur les **creux** du morceau, 2–3 morceaux par chapitre, 3 chapitres. Étalonnage chaud + vignette, objectif large, plusieurs angles. Typo minimale (mots en minuscules **espacés sur la largeur** : « move · your · story · fwd »), carte SFX étiquetée avec forme d'onde, schémas « plan d'architecte ». **Pas de sous-titres incrustés** | Shot sequence (B-roll sur le temps) : oui. Coupes sur les creux de la musique : oui (analyse d'énergie). Typo minimale : oui |
| « Quantum Computers, explained with MKBHD » (17 min, 16:9, Huge If True) | Explainer-aventure, **26 coupes/min**, plan médian 1,3 s, 38 % < 1 s. **Cold open** sur le moment fort (« this is a quantum computer ») puis montage de titres d'actualité. **Une analogie animée qui revient** tout le long (carte de jeu vidéo : marche → cheval → voiture → bateau → sous-marin) et sert de chute. Schémas animés simples (0/1, ondes constructive/destructive, écran partagé **BITS vs QUBITS**), archives, **objets détourés** sur fond uni, plans voiture. Pas de sous-titres incrustés, « SUBSCRIBE! » final | Cold open (meilleure phrase d'abord) : oui. Écran « A vs B » quand l'orateur oppose deux termes : oui. Analogie récurrente : avec Claude (`--ai`). Objets détourés : avec le détourage |
| « Welcome to MKBHQ! Studio Tour » (30 min, 2:1) | Visite en marchant (gimbal, grand-angle), **3,5 coupes/min**, plan médian 10 s, -19,4 LUFS, aucun graphisme : le **mouvement de caméra** renouvelle l'image | Leçon pour la QA : le rythme dépend du genre ; un plan long qui bouge n'est pas un plan mort |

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
  | **GSAP** | Licence propriétaire « no charge » (pas open source) | Non copié dans le dépôt (en discussion via HyperFrames, voir plus bas) : licence incompatible avec un dépôt Apache, et notre moteur d'animation (ressorts, courbes) fait déjà le travail. Ses idées de courbes (back, elastic, bounce) sont réimplémentables. |
  | **onetake** | PolyForm Noncommercial | Non intégré (interdit en usage commercial sans licence Pro à 79 $). Méthodes réutilisables en les réécrivant : continuité entre plans, caméra qui « chasse » le sujet, contrôle de lisibilité, carte de la musique. |
  | **openui** | MIT | Non intégré : framework d'interface générative pour chat, sans usage vidéo direct. |
  | **PySceneDetect** | BSD-3 | **Retenu (paquet pip `scenedetect`, pas de copie du code)** : découpe des rushs en plans (aujourd'hui seul le filtre `scene` de FFmpeg sert, en QA de référence) pour choisir des B-roll sans couper en plein plan et caler les coupes sur le beat. |
  | **OpenCV 5** | Apache-2.0 | Déjà dépendance des workers (`opencv-python-headless`, visages YuNet). À exploiter : suivi d'objet et suivi plan (homographie) pour accrocher texte ou écran à un objet filmé (style khan.ayan9). Pas besoin du code source. |
  | **MoviePy** | MIT | Non intégré : bibliothèque de montage Python qui fait doublon avec notre rendu FFmpeg + Cairo, en plus lent. |
  | **Doc Python de Blender 5.3** | Documentation | Référence pour scripter Blender (suivi de caméra 3D, écrans flottants). Gardée hors du dépôt (100 Mo) ; la doc en ligne suffit. |

- **Briques open source évaluées le 2026-12-22** (licences lues à la source ; rien n'est encore installé ni mesuré) :
  | Besoin | À utiliser | Écarté |
  |---|---|---|
  | Motion design | **HyperFrames** (Apache-2.0, `npx hyperframes`, Node 22.19+) : 452 blocs et composants HTML, rendu transparent (`webm`, `mov` ProRes 4444). **415 des 452 utilisent GSAP** : gratuit, usage commercial compris, mais pas open source et interdit dans un éditeur visuel d'animations sans code concurrent de Webflow. Donc ne jamais copier GSAP ni ces blocs dans le dépôt. Télémétrie active par défaut : la couper (`DO_NOT_TRACK`) | Remotion (payant au-delà de 3 personnes), `lottie` Python (AGPL) |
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

## 6. Prochaines étapes (ordre d'impact)
> **Demande du 2026-12-22, en discussion (rien de validé, ne pas coder avant l'accord de l'utilisateur)** : mettre à niveau chaque catégorie
> en retard sur DaVinci et améliorer les correctes, avec le plus d'open source possible (§ 4). Ordre proposé : (1) motion design et Claude
> directeur artistique ; (2) détourage ; (3) son ; (4) vitesse, stabilisation, fond vert ; (5) étalonnage ; (6) recadrage sur la personne
> qui parle ; (7) suivi et 3D. Question ouverte : HyperFrames comme moteur d'animation. L'utilisateur enverra des vidéos de référence.

0. **La note QA ne suffit pas : regarder la vidéo.** (Vallée n°10 : 93,9 avec un magasin plein écran et un titre qui changeait le sens ; écarté à l'œil.)
   Prochaine référence = l'avis de l'utilisateur sur les n°9 et n°10, noté dans CORRECTIONS.
   Restes des Shorts : trous de 12 s quand rien de concret n'est dit. Sous-titres descendus sous la bouche (0,66 → 0,715, le plus bas permis par la zone sûre) ; ils la touchent encore quand la personne se penche.
   Restes du n°10 (français) : trous de 22 à 24,5 s quand rien de concret n'est dit, 23,976 → 30 i/s (saccade), pas de carte ni de photo d'archive du lieu.
   Restes du n°9 : bégaiements que la transcription n'entend pas (« it's been, it's been »), « you know » collés au mot suivant.
1. **Images, suite** : image détourée qui sort du cadre (avec le détourage) ; petites bandes noires des vidéos (< 4 %) à rogner.
2. **Détourage IA du sujet** (BiRefNet MIT — archive envoyée le 2026-12-12 : code MIT (468 Ko, sans poids) ; utiliser le paquet/poids Hugging Face `ZhengPeng7/BiRefNet` (MIT) via `transformers`, épinglé en `revision=`, plutôt que copier le code ;
   ou MediaPipe Apache ; **pas** RobustVideoMatting, GPL) : texte derrière le sujet, sujet détouré, découpes animées.
3. **Bandes noires des sources** : `cropdetect` à l'analyse (Hurley : 6 px en haut) puis `crop` en tête de `decoderChain` (render/video.ts).
   « you know » en milieu de phrase encore gardés (8 dans l'entraînement n°1).
4. **Graphismes, suite** : placement qui évite le visage, mots-clés en `pop`, CTA de fin, nombres en toutes lettres, barre de progression.
5. **SFX enregistrés** (Freesound) à la place des SFX synthétisés, calés sur chaque animation.
6. **Courbe de tension** avant le montage (accroche, relances 3–5 s, fausse résolution, payoff) ; zooms motivés seulement (`emphasis.ts`).
7. **Qualité de sortie** : source ≥ 1080p (Hurley = 720p agrandi ×2,7), agrandissement IA en option.
8. **Leçons des 3 références du 2026-12-12** (§ 3), par impact : (a) cold open et (b) écran « A vs B » **faits** (PR #15) ;
   reste : (c) **shot sequence** d'accroche avec les B-roll, coupée sur le temps ; (d) coupes sur les **creux de la musique**, un morceau
   par chapitre ; (e) QA : un plan long où la caméra bouge compte comme image nouvelle (visite, vlog) ; (f) typo minimale espacée.
9. Sécurité : épingler `revision=` des modèles Whisper/wav2vec2 (S7). Puis : transitions GL choisies par l'éditorial, Motion Canvas, pyannote, Blender.

## 7. Journal (une ligne par session, la plus récente en haut)
| Date | Fait | PR |
|---|---|---|
| 2026-12-23 | Sous-titres des Shorts descendus sous la bouche (0,66 → 0,715), réglage choisi sur 10 images des Shorts n°11. | PR suivante |
| 2026-12-23 | **« Teste sur un Short »** : titres animés en 9:16 (hors des boutons ; un chiffre ouvre le Short ; la chute a son titre), compteurs au-dessus des yeux, images toujours plein cadre en vertical (la carte du bas était sous l'interface), mouvement brusque cadré en entier. Entraînement n°11 (Vallée, 2 Shorts de 41 et 20 s) : QA 96 et 97,9, regardés ; la première version avait les mêmes notes avec les compteurs sur les yeux. | PR #23 |
| 2026-12-23 | **« Un autre rush libre »** : interview française à contre-jour (Pierre Vallée, pilote de bateau, Global Lives Project, CC BY 3.0). Corrigé : mots-clés français traduits, images jugées par le récit (ni violence, ni agence, ni magasin, ni régate), sujet mieux illustré et posé là où l'orateur en parle, visage à contre-jour relevé (+1,2 EV), citations entières, « 780 $ », compteurs à côté du visage, images reprises d'un passage à l'autre, en-tête neutre vers l'extérieur (le dépôt y figurait). Entraînement n°10 (long, 3 min 53) : 9 images + 3 vidéos + 6 titres, tous regardés ; plus long trou 46 → 24,5 s ; QA **95,1** (technique 99,5, éditorial 91,1). | PR #22 |
| 2026-12-22 | **« Comble les trous »** : titres animés, ouverture sans faux départ, « you know » entre virgules coupés, « STS-135 » reconnu comme un nom (vidéo du vrai décollage). Entraînement n°9 (Hurley, long, 2 min 28) : 8 titres + 6 vidéos + 6 images, tous regardés ; plus long trou 16,9 → **8,6 s** ; QA **99,8** (n°8 : 95,3). Réserve : environ 2,7 points viennent de la règle d'accroche corrigée (les nombres en lettres et « you've » comptent) ; à règle égale ≈ 97. 333 tests TS. | PR #21 |
| 2026-12-22 | **Retour utilisateur sur le n°7** : images sans rapport, mini-légendes inutiles, même bruitage partout, remplacer l'orateur. Fait : vidéos libres plein cadre, contrôle visuel CLIP (mon « toutes dans le sujet » du n°7 était faux : jugé au titre), légende seulement pour un nom, 3 whooshs qui alternent, le sujet comble les trous. Entraînement n°8 (Hurley, long, 2 min 31) : 5 vidéos + 7 images, toutes regardées et dans le sujet ; QA **95,3** (technique 99,7, éditorial 91,3 ; n°7 : 93,8 / 88,3). 316 tests TS, 42 Python. | PR #19 |
| 2026-12-22 | Point CutKiller / DaVinci 21 et évaluation des briques open source par catégorie (§ 4), ordre des chantiers proposé (§ 6). Aucun code. | PR #18 |
| 2026-12-12 (5) | **Images dans le sujet** : `topicWords` (noms dits ≥ 2 fois, choses ≥ 3 fois) ; un mot courant n'a d'image que si le titre nomme aussi le sujet (« vehicle » → véhicule SpaceX) ; pas d'image pour le nom de l'animateur (`vocatives` : « Hey, Kristen, »), ni pour les expressions figées et mots génériques ; un nom complet n'est plus coupé. Entraînement n°7 (Hurley, long) : 12 images, toutes SpaceX/NASA (avant : bus de Hong Kong, Gavin Newsom, monolithe, F-86) ; QA 93,8 (technique 99,8, éditorial 88,3 ; reste les trous visuels, § 6.0). 305 tests. | PR #17 |
| 2026-12-12 (4) | **Ménage du profil long** (`montage.cleanup`) : pannes de son coupées en entier (« can you hear me » + « louder », « testing », « mic check » autour), politesses d'ouverture sautées jusqu'à la 1re phrase qui accroche, fin sur la conclusion ; passages `tNN` raccordés sans SFX de section. Entraînement n°6 (Hurley, long) : éditorial **58,5 → 89**, QA 94,1 ; reste les images hors sujet (§ 6 point 0). | PR #16 |
| 2026-12-12 (3) | **Cold open** (profil long : meilleure phrase ≥ 7/10 en tête, glitch, retour au début) et **écran « A vs B »** (type `versus` : oppositions en/fr, deux moitiés + badge VS, gagnant en accent, perdant barré, whoosh par moitié). Planche de rendu vérifiée (16:9 et 9:16, corrigé : encre du gagnant floue, libellé qui touchait le badge). Entraînement n°5 (long, Hurley) : ni l'un ni l'autre ne se déclenche, à raison (pas d'opposition, meilleure phrase trop tôt) ; technique 99,5, éditorial 58,5 → § 6 point 0. 296 tests. | PR #15 |
| 2026-12-12 (2) | PR #13 fusionnée. Analyse de 3 vidéos de référence envoyées (SIMPLE Editing, MKBHD quantique, visite du studio MKBHQ) : rythmes de 3,5 à 26 coupes/min selon le genre, leçons rangées au § 6.8. | PR #14 |
| 2026-12-12 | Retour utilisateur Short n°1 : **70/100** (« un mec face cam, il se passe rien »). Ajouts : **images animées sur les mots-clés** (Commons, Openverse, NASA, Pexels ; plein cadre ou carte, whoosh), **QA éditoriale** = moitié de la note (rythme visuel, illustrations, fin, accroche, bavardage technique), note technique séparée (`--min-technical`), Shorts qui finissent sur la chute. Entraînements n°2–4 sur Hurley : 92,8 → **96,1** (technique 97,2 · éditorial 95,1) ; image du sujet sous l’accroche, images trop proches décalées au lieu d’être perdues, cartes sous les sous-titres (le visage reste visible). | PR #13 |
| 2026-12-11 (4) | **Animations graphiques** (compteur qui pop, pop, slide-in, flèche, cercle, CTA) + pose auto sur les nombres prononcés. **Entraînement n°1** (interview NASA, domaine public) : QA 97/100 mais note éditoriale 41/100 (fin ratée), cf. CORRECTIONS. Corrigés : appels réseau sans délai (blocage `--music`), Docker bloqué par `xvfb-run` en PID 1, shader ArrowWipe (source non ASCII). 268 tests. | PR #12 |
| 2026-12-11 (3) | **Audit de sécurité** (`docs/review/SECURITY-2026-12-11.md`) : faille SSRF IPv6 corrigée, 29 avis de dépendances (via `gl`) et 7 de dev supprimés, sortie MCP `render` restreinte, studio durci. Reste ouvert : épingler les révisions des modèles HF (S7). Workers : 38 tests verts. | PR #12 |
| 2026-12-11 (2) | **212 transitions GL** portées dans le compositeur TS (headless-gl, repli en fondu si pas d'OpenGL), commande `transitions`, contrôle `doctor`, CI et Docker sous Xvfb. Évaluation de 10 outils envoyés (§ 4). Plan : piste graphismes puis détourage (§ 6). | PR suivante |
| 2026-12-11 | Consolidation des 11 branches dans `main` (base eager-faraday). Ajouts : Freesound (`sfx`), Jamendo, Pixabay, clés via `.env`, `doctor` liste les clés, outil MCP `find_sound`, `install.ps1` Windows, `docs/review/`, 4 skills de l'utilisateur. Analyse des 4 vidéos de référence (§ 3). 251 tests verts. | [#11](https://github.com/BaldW1N69/CutKiller/pull/11) fusionnée |
