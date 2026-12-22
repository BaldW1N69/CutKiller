# HyperFrames : mesures (étape 0)

Mesuré le 22 décembre 2026 avec `hyperframes` 0.10.60 et `gsap` 3.14.2. Machine : conteneur Linux, 4 cœurs, 15 Go, sans carte graphique, Node 22.24, FFmpeg 6.1.
Sonde rejouable : `node packages/hyperframes/probe/probe.mjs "Mes vidéos é"` (code de sortie ≠ 0 si la transparence est fausse).

## Décision

| Critère | Résultat | Verdict |
|---|---|---|
| Transparence correcte | alpha droit, bords à 0,8/255 en moyenne | ✅ |
| Windows | `.github/workflows/motion-windows.yml` | ⏳ pas encore lancé |
| `T1 ≤ 1,5 × T0` | 1,07 (1,13 si les analyses sont déjà en cache) | ✅ |
| Au plus 3 blocs `à réécrire` | 3 : `count-up`, `chart-story`, `marker-checklist-card` | ⚠ **tenu sous condition, sans marge** |

**La condition.** Le compte de 3 suppose une ligne de script ajoutée devant celui de chaque bloc pour lui donner sa durée (voir « Ce qui n'a pas marché »). Ce n'est ni du CSS ni une variable HyperFrames. **Au sens strict du plan, ce critère échoue** : sans cette ligne, les repères tardifs de `per-word-rise` et de `marker-highlight` sont faux (mesuré), et `vox-annotate` a la même limite dans son code, soit 5 ou 6 blocs. À trancher avant la tâche 2.

## Rush

Entretien de Douglas Hurley, NASA/JSC, 1ᵉʳ mai 2020 : <https://images.nasa.gov/details/iss063m261221939-NASA_SpaceX_Demo2_Douglas_Hurley_Interviews_2020_0501_1326197>.
Média produit par la NASA, en règle générale sans droit d'auteur aux États-Unis ([règles de la NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/)) ; ne pas laisser croire que la NASA ou l'astronaute approuve le résultat. Extrait de 254 s (0:06 → 4:20), 1280×720. Aucune vidéo dans le dépôt.

## Tailles

| Élément | Sur le disque |
|---|---|
| Paquets npm (HyperFrames, GSAP, dépendances) | 120 Mo |
| Navigateur (Chrome Headless Shell 158) | 295 Mo (téléchargement : 132 Mo sous Linux, 129 Mo sous Windows) |
| GSAP seul (`gsap.min.js`) | 73 Ko |
| Les 10 blocs, avec les 2 polices de la carte à cocher | 0,2 Mo |
| **Total** | **≈ 415 Mo** |

`npm install --ignore-scripts` suffit. Installation : 7 s, puis 4 s pour le navigateur (connexion rapide).
Un calque ProRes 4444 de 3 s en 1080×1920 pèse 8 à 12 Mo ; une carte opaque de 4,5 s, 90 Mo.

## Temps

Commande : `cutkiller shorts hurley.mp4 -p short --count 1 --min 45 --max 60`, modèles déjà téléchargés. Short obtenu : 42,5 s (45 s avant la coupe des hésitations). À 8 animations par minute : 6 calques, 20,2 s d'animation.

| `T0` | Temps |
|---|---|
| Commande complète, analyses comprises | **476 s** |
| Même commande, analyses du rush en cache | 277 s |

`T0` contient 45 à 60 s de recherche d'images sur internet, variable d'un essai à l'autre.

| Fabrication des 6 calques | Temps | `T1` / `T0` complet | `T1` / `T0` en cache |
|---|---|---|---|
| Un navigateur par calque, réglages par défaut | 34,7 s (2 essais) | **1,07** | **1,13** |
| Un seul navigateur, réglages par défaut (1 processus) | 25,5 et 24,9 s | 1,05 | 1,09 |
| Un seul navigateur, `--workers 2` | **16,2 s** | 1,03 | 1,06 |
| Capture par copie d'écran, un navigateur par calque | 60,7 s | 1,13 | 1,22 |
| Capture par copie d'écran, un seul navigateur | 59,3 s (36,9 s avec `--workers 2`) | 1,12 | 1,21 |

Navigateur : toujours celui de HyperFrames. **Sous Windows, HyperFrames utilise par défaut la copie d'écran** : les deux dernières lignes en sont l'indice, pas la mesure.
Poser les 6 calques avec `ffmpeg overlay` ajoute 4 s (54,7 s contre 50,4 s pour un simple réencodage) ; non compté ci-dessus.

| Option (un seul navigateur) | Effet |
|---|---|
| `--workers 2` | −35 % ; 3 et 4 n'apportent rien de plus |
| `--quality draft`, `--page-motion-blur off` | aucun |
| `png-sequence` | −7 %, mais un fichier par image (606 ici) |
| `webm` | presque deux fois plus lent (47,6 s), 74 fois plus léger que le `.mov` |

**Forme conseillée : une seule page, animations bout à bout, `--workers 2`.** Le même bloc peut y figurer plusieurs fois.

## Transparence

| Contrôle | Résultat |
|---|---|
| Format | ProRes 4444, `yuva444p12le` |
| Coins / intérieur des lettres | alpha 0 / alpha 255 |
| Bords à demi transparents posés sur du rouge (3 530 pixels) | écart moyen 0,8, 99ᵉ centile 1,7 (sur 255) : ni halo noir ni halo blanc |
| Type d'alpha | **droit** : ce qu'attend `overlay` sans réglage |
| Première image | entièrement transparente |

Seuils fixés avant la mesure (6 et 24). Le contrôle refuse bien un calque prémultiplié, opaque, à 90 %, ou aux bords assombris ou éclaircis.
Rendu **sans réseau** : identique au pixel près. Guillemets, apostrophes, accents et `<` s'affichent tels quels.

## Les 10 blocs

Texte court et texte long (« Déjà l'été : œuvre, ça y est, 1 234,5 € … »), avec les limites du plan. Verdict identique en 9:16 et en 16:9, sauf mention.

| Bloc | 9:16 | 16:9 | Pourquoi |
|---|---|---|---|
| `per-word-rise` | à adapter | à adapter | Une seule ligne : trop petite au-delà de 25 signes, illisible à 100. Avec du CSS (taille, retour à la ligne, mot fort en couleur), bon à 100 signes (essayé) |
| `marker-highlight` | à adapter | à adapter | Lisible. Le passage marqué ne se coupe jamais : à 40 signes entourés, le cercle touche les bords de l'image (taille à réduire en CSS). Surligneur terne (opacité 50 %) |
| `vox-annotate` | à adapter | à adapter | Note minuscule et coupée au bord. CSS : note plus grande, sur plusieurs lignes. Le trait de liaison doit être caché si le mot n'est pas sur la première ligne, sinon il traverse le texte |
| `kinetic-type-swap` | à adapter | à adapter | Une seule ligne, minuscule. CSS : retour à la ligne. Une virgule dans une option la coupe en deux : la remplacer par `‚` (U+201A) |
| `count-up` | **à réécrire** | **à réécrire** | **Affiche « 1,235 » pour 1 234,5** : arrondi et format américain écrits dans le script |
| `chart-story` | **à réécrire** | **à réécrire** | Aucun repère par valeur, « 1234.5 » au lieu de « 1 234,5 », étiquettes superposées à 6 barres, valeur principale invisible sur fond transparent |
| `conic-progress-ring` | à adapter | à adapter | Un texte de plus de 7 signes déborde sur l'anneau : corrigé en CSS, ainsi que l'apparition. Arrivée fixe à 1,4 s : décaler le début |
| `marker-checklist-card` | **à réécrire** | **à réécrire** | 3 lignes imposées, textes tronqués à 9 signes sans prévenir, titre qui sort de la carte, « OF ONE FILE » si un champ est vide, couleurs et temps fixes. Cercle déformé en 9:16 |
| `titlecard-calm` | à adapter | tel quel | Titre long sur 7 lignes, nombre coupé : taille en CSS, espaces insécables |
| `testimonial-proof-card` | tel quel | tel quel | Propre. Nom et fonction petits (31 et 26 px) |

Communs à tous : fond `--bg: transparent`, couleurs et polices du thème, GSAP local, durée (ci-dessous).

## Ce qui n'a pas marché

- **Durée des blocs.** HyperFrames retire `data-duration` de la racine d'un bloc monté : le bloc croit toujours durer 3 à 5 s. Sans correction, un mot prévu à 5,9 s arrive vers 3 s, un trait prévu à 5 s est déjà tracé à 3,4 s, et certains calques se vident avant la fin. Remède vérifié sur `per-word-rise`, `marker-highlight`, `conic-progress-ring` et `titlecard-calm` : `document.getElementById("root").dataset.duration = "7"` avant le script du bloc, et la même valeur dans ses attributs `data-duration`.
- **45 s perdues au hasard** sur 2 calques sur 6 (attente d'une animation de la page). Remède : `data-no-timeline` sur la racine de la page.
- **Espaces insécables.** `per-word-rise` coupe aussi dessus : « 1 234,5 € » compte pour trois mots, donc trois repères.
- `hyperframes add` prend les blocs sur `main`, version non figée : les prendre sur l'étiquette `v0.10.60` et vérifier leur empreinte.
- HyperFrames suit d'abord `PUPPETEER_EXECUTABLE_PATH`, `CHROME_PATH` et `CHROME_BIN` : les retirer pour utiliser le navigateur figé.
- Le nombre de processus change légèrement le lissage des lettres (invisible à l'œil) : le fixer pour des rendus identiques.

## Suite proposée

1. Attendre le job Windows et y lire le temps du calque.
2. Réécrire en modèles maison `number`, `chart` et `checklist`. Pour `number`, le compteur natif de CutKiller existe déjà.
3. Accepter la ligne de durée : une ligne identique pour tous les blocs, posée à la fabrication de la page, sans toucher à leur script. Sinon, limiter ces animations à 3 s ou réécrire aussi `phrase`, `highlight` et `annotate`.
