# HyperFrames : mesures (étape 0)

Mesuré le 22 décembre 2026 avec `hyperframes` 0.10.60 et `gsap` 3.14.2. Machine : conteneur Linux, 4 cœurs, 15 Go, sans carte graphique, Node 22.24, FFmpeg 6.1.
**Suite (22 décembre 2026) : tout est dessiné en natif. La sonde `packages/hyperframes/` et son job Windows sont retirés (ils restent dans l'historique Git).**

## Décision

| Critère | Résultat | Verdict |
|---|---|---|
| Transparence correcte | alpha droit, bords à 0,8/255 en moyenne | ✅ |
| Windows | calque transparent sans halo, dossier avec accents et espace ([job](https://github.com/BaldW1N69/CutKiller/actions/runs/51054829996)) | ✅ |
| `T1 ≤ 1,5 × T0` | 1,07 (1,13 si les analyses sont déjà en cache) | ✅ |
| Au plus 3 blocs `à réécrire` | **3** avec la ligne de durée ; **10 sur 10** sans elle | ⚠ **tenu sous condition, sans marge** |

**La condition.** Les 3 blocs sont `count-up`, `chart-story` et `marker-checklist-card`. Les 7 autres ne marchent à la durée voulue qu'avec une ligne de script ajoutée devant le leur (voir « Durée des blocs »). Ce n'est ni du CSS ni une variable du bloc. **Au sens strict du plan, ce critère échoue : 10 blocs sur 10.** À trancher avant la tâche 2.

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

Commande : `cutkiller shorts hurley.mp4 -p short --count 1 --min 45 --max 60`, modèles déjà téléchargés. Short obtenu : **42,5 s, hors des 45 à 60 s demandées** (45 s avant la coupe des hésitations). À 8 animations par minute : 6 calques, 20,2 s d'animation.

| `T0` | Temps |
|---|---|
| Commande complète, analyses comprises | **476 s** |
| Même commande, analyses du rush en cache | 277 s |

`T0` contient 45 à 60 s de recherche d'images sur internet, variable d'un essai à l'autre.

| Fabrication des 6 calques | Temps | `T1` / `T0` complet | `T1` / `T0` en cache |
|---|---|---|---|
| Un navigateur par calque, réglages par défaut | 34,7 s (2 essais) | **1,07** | **1,13** |
| Un seul navigateur, réglages par défaut (1 processus) | 25,5 et 24,9 s | 1,05 | 1,09 |
| **Le même, avec durée et CSS corrigés** | 23,4 et 23,6 s | 1,05 | 1,08 à 1,09 |
| Un seul navigateur, `--workers 2` | 16,2 s | 1,03 | 1,06 |
| **Le même, avec durée et CSS corrigés** | **15,9 et 16,2 s** | **1,03** | **1,06** |
| Capture par copie d'écran, un navigateur par calque | 60,7 s | 1,13 | 1,22 |
| Capture par copie d'écran, un seul navigateur | 59,3 s (36,9 s avec `--workers 2`) | 1,12 | 1,21 |

Les lignes sans la mention « corrigés » portent sur des **blocs bruts**. La correction ne coûte rien : page brute remesurée le même jour, en alternance, 22,8 s et 15,7 à 16,2 s (31,9 s au tout premier essai, machine froide). Dans la page corrigée, le CSS ne touche que `per-word-rise` et `marker-highlight` ; les trois blocs à réécrire y sont encore.

Navigateur : toujours celui de HyperFrames. **Sous Windows, il capture par copie d'écran** (mesuré). Machine Windows de GitHub, calque de 2,5 s : installation 10,6 s, navigateur 3 s, calque **15,2 s** (6,5 s de capture), bords à 0,7/255 en moyenne. Les 6 calques n'y ont pas été mesurés ; les deux lignes « copie d'écran » en donnent l'ordre de grandeur sous Linux.
Poser les 6 calques avec `ffmpeg overlay` ajoute 4 s (54,7 s contre 50,4 s pour un simple réencodage) ; non compté ci-dessus.

| Option (un seul navigateur) | Effet |
|---|---|
| `--workers 2` | −35 % ; 3 et 4 n'apportent rien de plus |
| `--quality draft`, `--page-motion-blur off` | aucun |
| `png-sequence` | −7 %, mais un fichier par image (606 ici) |
| `webm` | presque deux fois plus lent (47,6 s), 74 fois plus léger que le `.mov` |

**Forme conseillée : une seule page, animations bout à bout, `--workers 2`.** Le même bloc peut y figurer plusieurs fois, à des durées différentes (vérifié, voir « Durée des blocs »).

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
| `vox-annotate` | à adapter | à adapter | Note minuscule ; en 16:9, une note longue sort par le bord droit. CSS : note plus grande, sur plusieurs lignes ; une fois adaptée, elle reste entière mais monte jusqu'à 46 px du haut en 16:9. Le trait de liaison doit être caché si le mot n'est pas sur la première ligne, sinon il traverse le texte |
| `kinetic-type-swap` | à adapter | à adapter | Une seule ligne, minuscule. CSS : retour à la ligne. Une virgule dans une option la coupe en deux : la remplacer par `‚` (U+201A) |
| `count-up` | **à réécrire** | **à réécrire** | **Affiche « 1,235 » pour 1 234,5** : arrondi et format américain écrits dans le script |
| `chart-story` | **à réécrire** | **à réécrire** | Aucun repère par valeur, « 1234.5 » au lieu de « 1 234,5 », étiquettes superposées à 6 barres, valeur principale invisible sur fond transparent |
| `conic-progress-ring` | à adapter | à adapter | Un texte de plus de 7 signes déborde sur l'anneau : corrigé en CSS, ainsi que l'apparition. Arrivée fixe à 1,4 s : décaler le début |
| `marker-checklist-card` | **à réécrire** | **à réécrire** | 3 lignes imposées, textes tronqués à 9 signes sans prévenir, titre qui sort de la carte, « OF ONE FILE » si un champ est vide, couleurs et temps fixes. Cercle déformé en 9:16 |
| `titlecard-calm` | à adapter | à adapter | Titre long sur 7 lignes, nombre coupé en 9:16 : taille en CSS, espaces insécables. En 16:9, seule la durée est à corriger : la carte sort toujours à 3,45 s |
| `testimonial-proof-card` | à adapter | à adapter | Propre, rendu à 7 s et à 3 s en 9:16. Seule la durée est à corriger. Nom et fonction petits (31 et 26 px) |

Communs à tous : fond `--bg: transparent`, couleurs et polices du thème, GSAP local, durée (ci-dessous). **Aucun bloc n'est `tel quel`.**

## Ce qui n'a pas marché

- **Durée des blocs** : section suivante.
- **45 s perdues au hasard** sur 2 calques sur 6 (attente d'une animation de la page). Remède : `data-no-timeline` sur la racine de la page.
- **Espaces insécables.** `per-word-rise` coupe aussi dessus : « 1 234,5 € » compte pour trois mots, donc trois repères.
- `hyperframes add` prend les blocs sur `main`, version non figée : les prendre sur l'étiquette `v0.10.60` et vérifier leur empreinte.
- HyperFrames suit d'abord `PUPPETEER_EXECUTABLE_PATH`, `CHROME_PATH` et `CHROME_BIN` : les retirer pour utiliser le navigateur figé.
- **Rendu pas toujours identique au bit près.** Le nombre de processus change légèrement le lissage des lettres. Avec 2 processus, deux rendus de la même page diffèrent sur 7 images de 1 722 (2 % d'opacité au plus, invisible) : ne pas comparer les calques par empreinte.

## Durée des blocs

HyperFrames retire `data-duration` de la racine d'un bloc monté : le bloc croit toujours durer sa valeur par défaut (3 à 5 s). Neuf blocs sur dix lisent cette durée ; seul `marker-checklist-card` a des temps fixes. Sans correction, **tous les blocs essayés disparaissent à leur durée par défaut**, et :

| Bloc | Ce qui est faux sans la ligne |
|---|---|
| `per-word-rise`, `marker-highlight`, `vox-annotate` | les repères tardifs arrivent trop tôt : mot prévu à 5,9 s posé vers 3 s, trait prévu à 5 s déjà tracé à 3,4 s |
| `kinetic-type-swap` | le script ramène tout échange à 3,36 s au plus (2,91 s avec une sortie) : prévu à 5,5 s, il a lieu à 2,9 s ; plusieurs repères tardifs s'empilent au même instant. La sortie part à 3,55 s |
| `conic-progress-ring`, `titlecard-calm` | la sortie, impossible à désactiver, part à 3,5 s |
| `testimonial-proof-card` | la sortie demandée part à 4,05 s |

Un calque plus court que la durée par défaut perd sa sortie : il est coupé net. Sans sortie et sans dépasser la durée par défaut, les cinq blocs dont la sortie est facultative sont justes.

**Remède vérifié.** Un seul fichier par bloc, quel que soit le nombre de poses. Trois choses changent :

1. La page donne la durée de chaque pose dans ses variables : `data-variable-values='{…, "layer_s": 7}'`. Le bloc ne déclare pas cette variable ; la version 0.10.60 l'accepte sans avertissement.
2. Une ligne, la même pour tous les blocs, est insérée devant leur script. Elle corrige la racine **et** les éléments intérieurs ; corriger la racine seule ne suffit pas (le bloc disparaît quand même) :

```html
<script>(function () { var r = document.getElementById("root"), d = String(window.__hyperframes.getVariables().layer_s); r.dataset.duration = d; r.querySelectorAll("[data-duration]").forEach(function (e) { e.dataset.duration = d; }); })();</script>
```

3. Le CSS d'adaptation va dans la page, limité à chaque pose (`#layer-3 .mh-text { … }`), car il dépend du texte.

Essayé en 9:16 sur une seule page de 10 poses : `per-word-rise` à 7, 5 et 2,4 s, `testimonial-proof-card` à 7 et 3 s, puis `vox-annotate`, `kinetic-type-swap`, `marker-highlight` à 7 s, `conic-progress-ring` et `titlecard-calm` à 6 s. Repères et sorties justes partout ; Même résultat qu'avec un fichier modifié par pose : 1 715 images sur 1 722 identiques au bit près, les 7 autres varient aussi entre deux rendus de la même page. Pas essayé en 16:9. Les attributs des blocs peuvent changer d'une version à l'autre : figer la version et garder ce rendu comme test.

## Ce que montrent les calques posés sur le vrai Short

Blocs **bruts**, au centre de l'image, sur de vrais mots. Le résultat n'est pas publiable :

- la carte à cocher cache le visage, son titre sort de la carte et de l'image, « INNOVATIVE » est coupé en « INNOVATIV », et le cercle devient une tache qui masque le mot ;
- le graphique a des étiquettes illisibles, et la valeur de la barre principale ne se voit pas ;
- le compteur passe par « 1 years ago » ;
- la phrase mot à mot est minuscule, en jaune sur une image claire ;
- le texte des calques répète les sous-titres juste au-dessus d'eux, et se bat avec les images d'illustration.

Le CSS corrige la taille. Restent à régler : l'emplacement (sous le visage), les sous-titres à masquer pendant l'animation, et ne rien poser sur une illustration.

Après adaptation, sur une vraie image de l'entretien et à hauteur des sous-titres : visage dégagé et textes grands, mais **sans ombre ni contour ils se perdent sur les écussons** ; la note de `vox-annotate` est peu lisible sur la peau ; le surligneur reste terne (le soulignement est net). La citation, avec son fond, est la plus lisible.

## Face aux titres natifs

Même phrase, mêmes repères, même plan, 1,8 s, dessins par défaut. Phrases : le meilleur énoncé et la meilleure durée selon le choix automatique natif.

- **Natif** : plus fort et toujours lisible, compte la durée (8,5, avec ses cases) ; mais il cache l'orateur, et en 9:16 il n'a que ce mode. Coût : **+0,6 à +1,2 s** par titre.
- **HyperFrames** : garde le visage, arrivée des mots plus douce ; mais texte sur le menton, sans fond, et aucun comptage. Coût : **4,3 à 5,0 s** par calque rendu seul, environ 1,4 s sur une page commune à 2 processus, pose non comprise.
- **Sans équivalent natif** : `kinetic-type-swap`, `conic-progress-ring`, `testimonial-proof-card`, `vox-annotate` (le cercle et la flèche natifs ne suivent pas un mot et n'ont pas de note).
- **Doublons** : `titlecard-calm` et, en plein écran, `per-word-rise` ; `marker-highlight` l'est en partie (le titre natif souligne, mais pas sur l'image).

## Suite proposée

1. Faire juger l'aspect par l'utilisateur, puis trancher : garder HyperFrames pour les blocs sans équivalent natif, ou les dessiner aussi en natif.
2. Si HyperFrames reste : accepter la ligne de durée ci-dessus. Sans elle, le critère échoue et les 10 blocs sont à réécrire.
3. Ajouter à l'adaptation une ombre ou un fond, l'emplacement sous le visage et le masquage des sous-titres.
4. Pour `number`, le compteur natif existe. `chart` et `checklist` sont à écrire en modèles maison.
5. Mesurer les 6 calques sous Windows.
