# Audit de l'architecture (Phase 0) — 2026-12-28

Demande : recenser l'existant avant toute réécriture, et dire quoi garder, améliorer ou remplacer.
Rien n'a été réécrit pour cet audit. **[M]** = mesuré, **[L]** = lu dans le code, **[A]** = avis.

## En bref

1. **Ne pas refaire les phases 1 à 3 : elles existent et marchent.** Sur les 26 critères de la liste finale : **17 faits, 7 partiels, 2 absents** (détail plus bas).
2. **Le vrai plafond n'est pas technique.** Des montages notés près de 100 par l'outil ont reçu 75/100 de l'utilisateur. Le levier est la variété et le goût des effets, pas un nouveau moteur.
3. **Le frein à « des centaines d'animations » est le coût d'ajout** : un modèle d'animation touche 7 fichiers dans 5 paquets [L]. À corriger avant d'en ajouter beaucoup.
4. **Deux trous réels** : Blender n'est pas relié à l'outil ; il n'y a pas de vraie simulation de particules.

## Langages et architecture

| Couche | Technique | Rôle |
|---|---|---|
| Cœur | TypeScript, Node 22, pnpm, 16 paquets (≈ 51 000 lignes, 24 000 de tests) | projet, montage, dessin, contrôle |
| Analyse | Python 3.11+, uv (≈ 3 400 lignes) | parole, musique, visages, détourage |
| Vidéo | FFmpeg | décodage, son, encodage |
| Dessin | Cairo (`canvas`), OpenGL sans écran (`gl`), Three.js 0.162 | images, transitions, 3D |

Chemin d'une vidéo : rushs → analyse → **EDL JSON modifiable** → rendu par morceaux → contrôle sur 53 règles.
Les paquets dépendent les uns des autres sans boucle, tous partent de `core` [L].

**Bibliothèques**, toutes utilisées [L] :
- Node : `zod`, `canvas`, `three`, `gl`, `@lottiefiles/dotlottie-web`, `yaml`, SDK Claude et MCP.
- Python : `faster-whisper`, `silero-vad`, `librosa`, `torch`, `torchaudio`, `transformers`, `opencv`, `soundfile`, `num2words`, `sentencepiece`.

## Ce qui marche, phase par phase

| Phase demandée | État | Ce qui existe | Ce qui manque |
|---|---|---|---|
| **1. Noyau** | ✅ | Schéma du projet, timeline multipiste, FFmpeg, rendu en plusieurs processus, cache des analyses, des morceaux et du son, 5 profils | Format carré ; plusieurs formats en une commande |
| **2. Motion design** | ✅ | Images clés, courbes et ressorts, 218 transitions, 14 types d'animation dont 11 modèles de motion design, 12 styles de sous-titres, 8 looks, 30 filtres, flou de mouvement | Façon simple d'ajouter et de combiner des effets |
| **3. Audio et IA** | ✅ sauf un point | Tempo, temps, coups de batterie, refrain, ambiance ; mots alignés à environ 20 ms ; sous-titres ; musique baissée sous la voix ; montage calé sur les coups | **Qui parle** (plusieurs voix) |
| **4. 3D et effets** | 🟡 | Titres et objets 3D dans le plan, caméra autour, détourage, étalonnage, grain et halo | Blender relié, particules, vidéos HDR ou « log », gestion des couleurs de bout en bout |
| **5. Performance** | ✅ en grande partie | Carte NVIDIA détectée seule, sinon processeur ; morceaux repris ; mesures ; tests Linux, Windows et macOS | Cartes AMD, Intel et Apple ; copies légères des rushs |
| **6. Interface et plugins** | 🟡 | Studio dans le navigateur (montage par le texte), serveur MCP pour Claude, export Premiere et DaVinci | Application de bureau, bibliothèque visible, plugins, API stable |

## Performances mesurées [M]

| Cas | Résultat |
|---|---|
| Rendu 1080p cinéma, 4 cœurs sans carte | 9,6 images/s (5,5 avant le chantier vitesse) |
| Même type de rendu, PC de l'utilisateur, carte RTX 4060 | 11,0 images/s (3,8 avant) |
| Retouche d'un mot sur 72 s de vidéo | 12 s au lieu de 76 s |
| Rien de changé | 1,4 s |
| Contrôle qualité d'un Short de 54 s | 89 s : le poste le plus lent qui reste |

Détails : [`docs/BENCHMARK.md`](docs/BENCHMARK.md).
Pas expliqué à ce jour : le processeur du portable ralentit fortement quand plusieurs programmes calculent ensemble.

## Doublons et fragilités trouvés

| Constat | Gravité | Piste |
|---|---|---|
| `onnxruntime`, `ctranslate2` et `huggingface_hub` sont utilisés mais **non déclarés** : ils arrivent par `faster-whisper` [L] | Moyenne : une mise à jour peut casser le détourage | Les déclarer dans `workers/pyproject.toml` |
| Trois moteurs d'IA côte à côte (torch, onnxruntime, ctranslate2), 1,9 Go installés [M] | Faible | Garder : chacun sert à un modèle précis. Rendre les gros modèles facultatifs |
| `packages/cli/src/_smoke.ts` : vieil essai, utilisé nulle part [L] | Faible | **Supprimé** avec cet audit |
| Listes d'effets écrites à la main à plusieurs endroits (dessin, choix, contrôle, aide de Claude) [L] | **Forte** pour la suite | Une fiche unique par effet, voir plus bas. **Fait pour les filtres et les 8 modèles de motion design** ; restent les recettes de montage |
| Gros fichiers : `graphics.ts` 1 465 lignes, `motion/depth.ts` 1 051, `montage/plan.ts` 987 [L] | Moyenne | Découper quand on y touche, pas avant |
| Three.js bloqué en 0.162 : les versions suivantes demandent WebGL 2, absent d'OpenGL sans écran | Moyenne | Garder ; Blender pour la 3D réaliste |

Aucune dépendance Node en double ni inutilisée [L].

## Garder, améliorer, remplacer

| Garder tel quel | Améliorer | Remplacer ou ajouter |
|---|---|---|
| EDL JSON et son schéma | **Ajout d'un effet** : 1 dossier au lieu de 7 fichiers | Pont Blender (nouveau) |
| FFmpeg et rendu par morceaux | Contrôle qualité : plus rapide, en parallèle | Particules (nouveau) |
| Analyse de la parole et de la musique | Couleurs : HDR, « log », 1440p, 4K | Qui parle (nouveau) |
| Contrôle qualité sur 53 règles | Formats : 16:9, 9:16 et 1:1 d'un seul projet | |
| Cache et reprise après interruption | Cartes graphiques autres que NVIDIA | |
| Export Premiere et DaVinci | Studio : aperçu et bibliothèque d'effets | |

## Les 26 critères du résultat final

✅ fait · 🟡 partiel · ❌ absent. « Fait » veut dire : marche et testé, **pas** « au niveau d'un monteur professionnel ».

| Production | Motion design | Audio et IA | 3D et effets | Performance |
|---|---|---|---|---|
| ✅ Multipiste | ✅ Transitions réglables | ✅ Tempo et temps | ❌ Blender automatisé | ✅ Sans carte graphique |
| 🟡 Formats (carré absent) | ✅ Images clés et courbes | ✅ Transcription au mot | 🟡 Scènes 3D intégrées | ✅ Carte en option |
| ✅ Modèles cinéma et YouTube | ✅ Typographie animée | ✅ Sous-titres animés | 🟡 Caméra 3D | ✅ Cache et rendu partiel |
| 🟡 Shorts, Reels (publicité absente) | 🟡 Animations procédurales | ✅ Mixage automatique | ❌ Particules et simulations | ✅ Reprise après interruption |
| 🟡 Plusieurs déclinaisons | ✅ Flou de mouvement | ✅ Voix, musique, animations | 🟡 Couleurs de bout en bout | ✅ Tests et mesures |
| | | | | 🟡 Windows, macOS, Linux (suite complète sous Linux seulement) |

## Les projets à étudier

| Projet | Avis [A] |
|---|---|
| FFmpeg, faster-whisper, librosa | Déjà au cœur de l'outil |
| WhisperX | Inutile pour l'alignement (déjà fait) ; **à étudier pour savoir qui parle** |
| OpenTimelineIO | Déjà en export ; l'import serait le complément |
| Blender | **À relier** : lancé à part, en arrière-plan, jamais livré avec l'outil |
| OpenColorIO | À étudier avec le HDR et le « log » |
| Motion Canvas | S'inspirer de sa façon de décrire une animation ; ne pas l'intégrer |
| Three.js | Déjà là, pour les objets simples et rapides |
| whisper.cpp | Seulement si l'installation doit s'alléger |
| Natron | Ne pas intégrer : le compositing se fait déjà dans l'outil. Son activité actuelle n'a pas été vérifiée |

## Ordre conseillé [A]

Différent de l'ordre reçu, parce que ses trois premières priorités sont déjà couvertes.

| # | Chantier | Preuve de réussite |
|---|---|---|
| 1 | **Une fiche par effet** : réglages, dessin, contrôle et aperçu au même endroit. Les effets actuels y passent un par un | Même image, au bit près, sur les montages validés ; un effet neuf = un dossier |
| 2 | **Bibliothèque** : 30 effets tirés des vidéos de référence, puis davantage | Montage sans réglage noté 80/100 ou plus **par l'utilisateur** |
| 3 | **Un projet, trois formats** : 16:9, 9:16 et 1:1 | Une commande, trois fichiers, aucun texte ni visage coupé |
| 4 | **Couleurs et définition** : HDR, « log », 1440p, 4K | Un vrai rush de l'utilisateur, avant et après |
| 5 | **Pont Blender** et particules | Une scène réglée par une commande, calculée sur son PC |
| 6 | **Qui parle**, contrôle qualité plus rapide, autres cartes graphiques | Mesures avant et après |
| 7 | **Interface et plugins** | Seulement quand 1 et 2 tiennent : l'interface montre la bibliothèque |

**À ne pas faire maintenant** : marketplace, application de bureau, réécriture du moteur. Beaucoup de travail, aucun effet sur la qualité des vidéos.

## Limites de cet audit

- Les mesures datent du 19 novembre au 28 décembre 2026 ; elles n'ont pas été refaites aujourd'hui.
- « Un modèle touche 7 fichiers » est compté sur un exemple (`lower-third`).
- macOS et Windows : seuls l'installation, un montage court et une partie des tests y tournent.
