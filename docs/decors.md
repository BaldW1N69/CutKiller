# Décors et gags autour d'une personne

Une personne filmée est détourée puis replacée dans un autre lieu, avec des gags posés sur les mots choisis.
**Jamais fait par l'outil de lui-même** : seulement ce qui est demandé, gag par gag.

> **État (2026-12-25) : le détourage, les lieux filmés et la recherche d'objets servent ; le rendu des gags en 3D est provisoire.**
> Posés autour d'une personne fixe, ils ont été jugés trop loin des vidéos modèles. La suite est une scène entière,
> caméra comprise, calculée par Blender : voir « Scènes » plus bas.

## Commandes

| Besoin | Commande | En conversation |
|---|---|---|
| Chercher un objet 3D libre | `cutkiller object "piggy bank"` : planche de 8 objets, puis `cutkiller object <id>` | `find_object` |
| Poser les décors | `cutkiller decor edit.edl.json decors.json`, puis `render` | `place_decor` |

`decors.json` est une liste ; chaque appel remplace les décors du précédent, une liste vide les retire.

```json
[
  {
    "fromWord": 0,
    "toWord": 14,
    "src": "garage.mp4",
    "enter": "lift",
    "credit": "Pexels, vidéo 1234",
    "gags": [
      { "fromWord": 4, "as": "model", "src": "voiture.glb", "side": "right", "size": "large", "enter": "drop", "burst": "dust" },
      { "fromWord": 9, "as": "words", "text": "PLAGE", "side": "top" }
    ]
  }
]
```

- `fromWord`, `toWord` : numéros des mots du montage, à partir de 0.
- `as` : `model` (objet 3D), `panel` (image sur une plaque), `words` (lettres épaisses), `photo` (objet détouré de sa photo).
- `enter` d'un gag : `rise`, `side`, `pop`, `fly`, `drop`. `burst` : `confetti`, `sparks`, `dust`.

## Ce qui est garanti

- Un gag ne couvre jamais le visage ni les sous-titres ; sans place, il est refusé avec la raison.
- Un mot écrit en grand n'est pas répété par le sous-titre.
- Les objets viennent d'Objaverse, CC BY ou CC0 seulement ; leur crédit est écrit dans `credits.txt` et doit accompagner la vidéo.

## Scènes (prototype)

Dans `docs/research/scenes/` ; mode d'emploi et réglages communs (lieu, lumière, personne, caméra, calcul) en tête de `stage.py`.

- `cadeau.py` : 4,4 s, une boîte tombe, tremble, s'ouvre, la personne en jaillit, la caméra plonge puis recule, un mot sort sur un ressort.
  Avec `beats=`, la personne reste entre les parois de la boîte : la scène mesure ses épaules et limite son pas de côté, ou dit que la boîte la coupe.
  **Les chocs peuvent tomber sur les mots prononcés** (`beats=`, voir plus bas).
- `voiture.py` : 3,6 s, un objet traverse le lieu, cogne les bords de l'image (étincelles, secousse), passe derrière la tête et retombe dans la poussière.
  L'objet est au choix (`thing=`, un modèle 3D trouvé par `find_object`). Filmer la personne **en largeur, bras entiers**, avec un geste à chaque choc.

- `calendrier.py` : 6 s, un calendrier tombe à côté de la personne et rebondit, une case s'ouvre en gros plan, une image sort de sa case vers nous,
  puis toutes les cases s'ouvrent en vague. Au choix : le fond (`face=`), les images des cases (`pics=`), le titre (`title=`).
- `imprimante.py` : 6,5 s, une imprimante à tickets tombe, crache des tickets, imprime le long jusqu'au total, se bloque et noie la scène sous le papier.
  Au choix : le long ticket (`ticket=`) et les petits (`slips=`). Rien ne passe devant le visage.
- `anneau.py` : 4,7 s, un trait de lumière fait le tour de la personne, des objets en sortent et tournent autour d'elle, devant puis derrière.
  Les objets sont une liste (`things.json`) : boules avec leur peau (planètes) ou images détourées ; soleil derrière au choix (`sun=`).
  Avec un soleil, l'orbite fait le tour du soleil et de la personne. La scène vérifie avant de calculer que rien ne traverse rien (objets, ligne, soleil, personne).
- `ruban.py` : 5,4 s, un ruban de papier monte autour de la personne et avance d'un cran sec à chaque mot (liste, dates, étapes).
  Le ruban se fabrique avec `ribbon.cjs` à partir d'une liste de mots et d'images (11 panneaux). **Il ne traverse jamais le corps** : il est plus large que l'image de la personne,
  ses côtés restent hors du cadre, et la scène dit au départ si une image fait exception.
- `portique.py` : 4,2 s, un portique d'autoroute tombe derrière la personne, chaque panneau bascule sur son mot, le bandeau lumineux change sur les suivants,
  puis la caméra passe au ras du sol et regarde vers les panneaux. `gantry.cjs` dessine les panneaux à partir des mots ; un globe au choix (`globe=`).
- `icones.py` : 8 s, une question s'ouvre dans une fenêtre et la flèche clique la réponse, puis des icônes arrivent une à une, puis toutes ensemble, et partent se ranger dans un casier éclairé ;
  une dernière en ressort (`hero=`). La scène cherche seule des vols où aucune icône n'en touche une autre, ni la personne, et le dit avant de calculer.
- `telephone.py` : 7 s, un écran s'allume derrière la personne, un mot en néon tombe et bascule, un téléphone tombe et se penche ; la caméra plonge sur son écran, qui défile puis s'arrête sur le mot,
  et des pastilles en sortent une à une. La personne peut disparaître de l'image pendant la plongée : une prise de 3 s suffit.
  `ecrans.cjs` dessine pour les deux la fenêtre, la flèche, les pastilles et l'écran image par image.
- `ecran.cjs` : sans personne ni Blender, 8 s calculées en 30 s ; une équation en images se construit sur les mots (« hydrogène + gravité = énergie »),
  puis tout se rassemble en une seule grande image. Rien n'y est écrit qui ne soit dit.
- `chiffre.cjs` : sans 3D non plus, 4,6 s ; une chose arrive sur son nom, un chiffre géant défile et s'arrête sur son dernier mot, son unité, puis une flèche qui le mesure.
  `carte.cjs` : ce que les écrans dessinés partagent (carte penchée, lettres épaisses, toile nue, calcul des images).
- `geant.py` : 2,4 s, d'énormes mots de métal claquent à côté de la personne, le dernier bien plus gros, et tout explose derrière lui. Un à trois mots courts (`words=`).
- `fiche.py` : 6,1 s, une fiche arrive avec une question, une boule en relief se lève et gonfle dans sa fenêtre, un surligneur passe sur les mots, un tampon frappe la réponse,
  une horloge tombe et s'emballe. `fiche.cjs` dessine la fiche et le tampon à partir des mots.
- **Pastiches**, sans Blender, moins d'une minute de calcul chacun, tout calé sur les mots :
  `titre.cjs` écran-titre de vieux jeu vidéo ; `papier.cjs` monde en papier découpé (nuage, avion, voiture, bateau) dont les choses rétrécissent vers l'horizon, sauf une ;
  `annonce.cjs` bande-annonce de cinéma sur des images du rush ; `site.cjs` page web de l'an 2000, la question s'y tape et la réponse sort en fenêtres d'erreur.
  `trajet.cjs` carte de vieux jeu : une petite voiture suit une route pointillée d'un monde à l'autre, sans en toucher un, pendant que les années défilent.
  Le mode d'emploi et le fichier à écrire sont en tête de chacun.
- `incruste.cjs` : ce qui se pose sur les images du rush : `board` tableau de course dont les lignes sont éliminées une à une, `tags` étiquettes cochées qui tombent puis se rangent,
  `word` mot géant qui se déforme, `ticker` bandeau défilant, `big` mots plein écran,
  `notes` notifications de téléphone, `stack` typographie empilée à échos de couleur, `photos` photos jetées sur la table et loupe. Les plans du rush (`plate`) se choisissent sans aucun habillage.
- `beats.py` calcule les temps d'une scène d'après les mots. L'objet part avant le mot et frappe dessus ; seules les attentes s'allongent.
  Phrase trop courte : refus, avec la raison. Les temps à donner, un mot chacun :

  | Scène | Temps | Phrase la plus courte |
  |---|---|---|
  | `cadeau` | `hit` touche le sol, `shake` tremble, `open` s'ouvre, `word` le mot sort | 3,4 s |
  | `voiture` | `right`, `left`, `top` cognent un bord, `land` retombe | 3,3 s |
  | `calendrier` | `land` touche le sol, `door` une case en gros plan, `all` toutes les cases | 3,6 s |
  | `anneau` | `open` la vue s'ouvre, `draw` le trait part, `all` le dernier objet est là | 2,7 s |
  | `ruban` | `1`, `2`, `3`… un cran par mot | à fixer à la main |
  | `portique` | `gantry` tombe, `s1` à `s3` un panneau chacun, `b1`… le bandeau, `view` la caméra plonge | à fixer à la main |
  | `imprimante` | `land` tombe et s'arrête net, `fire` crache, `roll` le long ticket sort, `total` le total est lu, `jam` se bloque | 4,6 s |
- `cues.py`, plus fin, règle le calendrier entier (la fusée sort de sa case) : chaque événement prend l'instant du mot choisi (`land=calendrier open=jupiter fly=fusée all=tout`).
  Dans les deux cas, prendre les instants du calage précis (`align.py`) : ceux de Whisper avaient 0,3 s d'avance sur un mot.
- `person.py` détoure la personne, 30 images par seconde, en phase avec la voix ; `quick` pour un brouillon. Devant un mur blanc, une image sur quatre passe par le modèle, le mur donne
  le contour des autres ; pendant un geste rapide, le modèle voit toutes les images.
- `pc.py` range une scène dans un dossier à **double-cliquer sur un PC Windows** (`DESSINER.bat`) : la carte graphique calcule, la vidéo sort montée avec ses sons.
  Il se sert du Blender déjà installé (5.0 ou plus récent) ; sinon il télécharge le sien (environ 340 Mo).

Une scène sur une phrase, dans l'ordre :

1. transcrire le rush (`transcribe`), choisir les mots avec l'utilisateur ;
2. `python3 beats.py cadeau mots.json hit=1 shake=2 open=4 word=8 > beats.json` (numéros des mots, à partir de 0) ;
3. `person.py rush.mp4 inputs/person <start> <count> quick`, avec le `start` et le `count` donnés sous `person` ; `chair=.45` retire un dossier noir ;
4. `cadeau.py … beats=beats.json word=GRAVITY tall=1.5 face=.71 mid=.43`, en petit d'abord (`w=640 spp=5`) ;
5. la voix à partir du `start` de `beats.json`, un woosh sur les moments forts, puis le calcul final.

Lumière du décor sur la personne, dans les scènes 3D :

- `shade=.45,35` : un côté éclairé, l'autre dans l'ombre (force ; d'où vient la lumière en degrés : 0 = droite, 90 = au-dessus, 180 = gauche). C'est le réglage qui fait entrer la personne dans le lieu.
- `edge=#FFD9A0,.5,.022,40` : un filet de lumière sur son contour, du même côté (couleur, force, profondeur, direction). Devant un soleil : `edge=#FFA850,1.6,.06,90`.
- `tint=.96,1,.96` : la couleur de la peau (rouge, vert, bleu) ; par défaut `1.10,1,.90`, trop rouge pour un visage déjà rose.

Qualité finale (1080p, rien d'agrandi) :

- scènes 3D : `w=1920 spp=14 prefilter=ACCURATE` ; 48 passes ne montrent rien de plus et coûtent trois fois le temps. Compter 25 à 50 s par image sans carte graphique ;
- scènes dessinées : `"sharp": 1.5` dans leur fichier `.json` ; tout est redessiné plus fin, une à trois minutes par film.
- comparer la durée au brouillon : `site`, `trajet` et `papier` font un dessin par image, les autres quatre.

Les huit scènes 3D d'un coup sur un PC avec carte graphique : `pc_tout.py <commit> try film`, dans un dossier à part. Il télécharge tout de sources publiques, refait les découpes des personnes
sur place (jamais par le dépôt), dessine, sonorise, range dans `videos/`, écrit `journal.txt` et reprend où il en était. Découpage : plusieurs minutes par personne, sans rien afficher.

Produit inventé (« Lunorbe », veilleuse et sa boîte), pour les modèles qui vendent quelque chose :

- `boite.cjs` dessine les faces de la boîte, `produit.py` calcule la boîte qui tourne et s'ouvre et les trois veilleuses, sur fond transparent ;
- `pub.cjs` en fait six scènes : boîte (08), choix (21), prix (23), coches (25), catalogue (28), carte de fin (07). `cuts` coupe les phrases, `at` donne l'instant de chaque chose ;
- `appli.cjs` en montre l'application (22 s) : verre brisé, recherche et chiffres (17), carte du monde (22), ordinateur et téléphone, sans et avec, titres épais (24) ; `espace.cjs` : ce que les deux films partagent ;
- voix d'essai : Kokoro (Apache 2.0, voix `ff_siwis`), installée à part. Le QR code ne mène nulle part, il dit « produit inventé, démo ».

Sons : `son.py film.mp4 rush.mp4 <s> beats.json sons.json sortie.mp4` refait la bande son sans toucher aux images. Un bruit par chose (carton, papier, souffle), au mot près ;
il signale tout son que la voix couvre. Exemples et licences (CC0) : `sons/`.

Détourage : `person.py … room` quand la caméra ne bouge pas. La pièce vide est reconstruite d'après le plan, et tout ce qui en diffère est la personne : doigts retrouvés, trous bouchés, main rapide transparente juste ce qu'il faut. Marche avec `quick`.

Contour dentelé ou miettes grises le long d'une joue : `lisse.py person person-lisse 4 .10`, une minute. Pas pour de longs cheveux, il enlève les mèches.

La personne doit rester à l'écran sans coupe ni volet animé pendant toute la scène (pour le cadeau : de l'ouverture à la fin).
Bras qui sortent de l'image : `voiture.py at=0,.02 tall=2.3 land=1.55`, aussi large que l'écran ; l'objet retombe du côté libre.

Images d'essai à créditer si une vidéo sort : planètes « Solar System Scope » (CC BY 4.0), pictogrammes « Fluent Emoji » de Microsoft (MIT).

Tout est dans une seule scène 3D (lumière, ombres, reflets, flou de vitesse et de profondeur). Blender est un outil externe (GPL),
installé à part et jamais livré avec CutKiller.
