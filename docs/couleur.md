# Couleur : ce qui existe, ce qui vient

Objectif demandé le 2026-12-29 : un moteur d'étalonnage intelligent. L'IA décide **quoi** et **pourquoi** ; des outils exacts, sans génération d'images,
font le **comment**. La technique d'abord, l'artistique ensuite. La qualité passe avant la vitesse. Une étape à la fois.

## Se servir de l'étape 1

```bash
pnpm cutkiller colour plan.mov
pnpm cutkiller colour plan.mov --from slog3 -o plan-709.mov
```

- La première commande dit d'où vient la couleur : HDR écrit dans le fichier, Rec.709, ou image pâle (log, ou lumière très douce).
- La seconde ramène la vidéo en Rec.709 10 bits, son compris, avec sa LUT `.cube` à côté (lisible dans DaVinci Resolve).
- **Un HDR (HLG, PQ) est converti tout seul** au début d'un montage. **Un log ne l'est jamais** : aucun fichier ne le dit de façon sûre, il faut donner `--from`.
- Profils : `hlg`, `pq`, `slog3`, `slog3-sgamut3`, `clog2`, `clog3`, `vlog`, `logc3`, `logc4`, `applelog`, `dlog`.
- Une vidéo déjà en Rec.709 n'est pas convertie (`--force` pour passer outre) ; une vidéo convertie ici ne l'est jamais deux fois, même avec `--force`.

Log : OpenColorIO 2.6, configuration ACES 2.1 livrée avec, rendu « ACES 2.0 SDR 100 nits ». HDR : normes BT.2100, BT.2408 (blanc de page à 203 cd/m²) et BT.2390 (hautes lumières).
Mesuré sur un plan recodé en S-Log3 et en HLG puis ramené : écart de couleur moyen avec l'original 1,3 et 2,0 (15,3 et 11,3 sans conversion).
**Pas encore essayé sur un vrai fichier de caméra.** Le repérage du log se trompe : 30 sur 31 reconnus, 2 vidéos normales sur 31 prises pour du log.

## Se servir de l'étape 2 : le rapport par plan

```bash
pnpm cutkiller colour-report film.mp4 -o rapport.html
```

- `rapport.html` : pour chaque plan, l'image, ses zones perdues, ses niveaux rouge, vert et bleu, ses couleurs, et ce qu'il y a à dire. Rouge : à corriger. Jaune : à regarder.
- `rapport.json` : les mêmes mesures pour l'agent (`exposure`, `white_balance`, `saturation`, `contrast`, `skin`, `stability`, `histogram`), avec gravité, conseil et confiance.
- **Rien n'est corrigé**, et il n'y a **pas de note d'ensemble** : une bonne exposition ne cache pas une dominante.
- Une dominante n'est dite « à corriger » que verte ou magenta de jour, ou si la peau d'un visage n'a plus une teinte de peau. Chaude ou froide, elle est **à regarder** :
  les chiffres ne distinguent pas un couchant d'une balance ratée. La nuit, chaque lampe a sa couleur : on garde.
- La clarté de la peau ne juge jamais l'exposition : elle dépend de la personne. Seule sa teinte sert.
- Un HDR est ramené en Rec.709 d'abord ; un log demande `--from`.

Mesuré sur 44 plans, puis abîmés exprès :

| Défaut posé | Résultat |
|---|---|
| Aucun (44 plans) | 1 dit sous-exposé, 2 dits verts (un filtre turquoise, un tunnel) |
| 2 diaphragmes trop sombre (24 plans) | 22 signalés, conseil médian +1,5 : prudent |
| 1 diaphragme trop sombre | 12 signalés sur 24 |
| 2 diaphragmes trop clair | 18 signalés sur 24 |
| Lumière verte (22 plans) | 7 « à corriger », les autres « à regarder » ou « à garder » ; la correction calculée retombe sur le gris à moins de 1 % |

Coupes, sur 24 coupes et 11 fondus connus puis 29 plans seuls : PySceneDetect voit 24 coupes sur 24 et en invente 5 ; `shots.py` 24 sur 24 et 43 inventées (nuit). Fondus : 9 sur 11, aucun inventé.

## Se servir de l'étape 3 : la correction automatique

```bash
pnpm cutkiller colour-correct film.mp4 -o corrige.mp4
pnpm cutkiller colour-correct film.mp4 --plan corrige.json -o corrige2.mp4
```

- Trois fichiers côte à côte : le film corrigé (`.mp4` à regarder, ou `.mov` 10 bits à remonter), `corrige.html` (avant et après, plan par plan), `corrige.json` (les réglages).
- **Retoucher** : changer `shots[].corrections` dans le `.json`, puis le rejouer avec `--plan`. Chaque opération y donne son espace de travail, son unité et ses limites.
- La vidéo d'origine n'est jamais remplacée. Un réglage par plan, le même du début à la fin, posé à l'image exacte de la coupe ; dans un fondu, il glisse vers le suivant.
- **Corrigé d'office** : sous ou surexposition, dominante sûre, voile (ni noir ni blanc), ombres d'un plan très contrasté. **Seulement proposé** (`suggested`) : lumière chaude ou froide, couleurs trop vives.
  Contraste et saturation se règlent dans le `.json`.
- Chaque plan est remesuré après correction ; si une zone se perd, l'exposition est réduite. `quality_report` juge chaque mesure à part ; un seul échec suffit à refuser (`needs_revision`).
- Un blanc brûlé reste blanc : il ne prend pas la couleur de la correction. Ce qui est brûlé ne revient pas.

Mesuré : de vrais plans de jour abîmés exprès, puis corrigés ; écart de couleur médian avec l'original (0 : identique).

| Défaut posé | Corrigés | Avant | Après |
|---|---|---|---|
| 3 diaphragmes trop sombre | 22 sur 22 | 29,3 | 6,8 |
| 2 diaphragmes trop sombre | 22 sur 22 | 21,8 | 4,8 |
| 1 diaphragme trop sombre | 14 sur 22 | 12,0 | 4,1 |
| 1 diaphragme trop clair | 11 sur 22 | 15,4 | 9,9 (3 plans un peu pires) |
| 2 diaphragmes trop clair | 18 sur 22 | 27,1 | 20,7 : le brûlé est perdu |
| Lumière verte | 13 sur 22 | 15,0 | 5,1 |
| Lumière magenta | 14 sur 22 | 13,3 | 6,1 |
| Voile gris | 22 sur 22 | 14,2 | 5,8 |

Sur les 44 plans non abîmés, 6 sont touchés, légèrement (brume, fumée, tunnel, filtre turquoise).

## Les douze parties demandées

| Partie | Aujourd'hui | Manque |
|---|---|---|
| 1. Inspecteur vidéo | ✅ `colour`, `colour-report` | Ciel, végétation, bruit, lumière naturelle ou artificielle |
| 2. Découpe en plans | ✅ PySceneDetect et fondus, dans le rapport | L'employer aussi pour les montages en musique (`shots.py` invente des coupes la nuit) |
| 3. Espaces de couleur | ✅ étape 1 | Vrais fichiers de caméra ; sortie HDR |
| 4. Exposition | ✅ rapport : état, gravité, zones perdues, conseil, confiance | Un diaphragme d'écart : vu une fois sur deux |
| 5. Balance des blancs | ✅ rapport, et correction des dominantes sûres | L'œil de l'agent sur les cas « à regarder » (étape 4) |
| 6. Correction primaire | ✅ exposition, température, teinte, point noir et blanc, ombres, contraste, saturation, douceur des blancs | Courbes libres ; lift, gamma et gain séparés |
| 7. Correction secondaire | 🟡 peau protégée, teinte par teinte dans le look | Une zone suivie (ciel, peau, végétation) ; les masques existent déjà |
| 8. Looks | 🟡 9 looks réglables ; grain et halo à part | Fiche complète par look ; looks manquants |
| 9. Raccord des plans | 🟡 par la peau, par la lumière en musique | Plan de référence, raccord par scène |
| 10. Stabilité dans le temps | ✅ un réglage par plan ; lumière qui change ou scintille signalée | Corriger une lumière qui change |
| 11. Contrôle qualité | 🟡 remesure de chaque plan corrigé, courbes de contrôle, avant et après ; étalonnage cohérent, peau, éclairs, débit | Plans d'essai par genre ; œil de l'agent |
| 12. Rendu | ✅ Rec.709, son, 8 ou 10 bits | HDR, 4K |

## Étapes

1. **Fondations** : faite (à confirmer sur un vrai plan).
2. **Analyse** : faite (visages : peu de plans d'essai).
3. **Correction automatique** : faite.
4. **Intention artistique** : fiches des looks selon la méthode ci-dessous ; l'IA choisit d'après le rapport et quelques images.
5. **Harmonisation** : plan de référence par scène, raccord des autres.
6. **Validation** : chaque mesure à part, jamais une note unique qui cache un défaut grave ; plans d'essai par genre.
7. **DaVinci Resolve** : LUT et réglages par plan, par son interface officielle.

## Méthode d'étalonneur pour l'étape 4

Tirée des articles publics de Cullen Kelly, étalonneur, sur le blog Frame.io ([contraste](https://blog.frame.io/2023/07/24/how-professional-colorists-look-at-image-contrast-ratio/),
[séparation des couleurs](https://blog.frame.io/2024/10/21/how-a-pro-colorist-maximizes-color-separation/), [saturation](https://blog.frame.io/2023/04/03/cinematic-color-saturation-resolve-hsv/),
[style](https://blog.frame.io/2021/01/11/how-to-develop-your-own-style-as-a-colorist/)). Sa chaîne YouTube n'est pas lisible d'ici. Ces articles ne donnent aucun chiffre : les seuils seront mesurés chez nous.

- **Ordre** : look général, exposition, contraste, balance, saturation en dernier (elle amplifie toute dominante restante).
- **Contraste** : plus la scène a été éclairée contrastée, moins on en ajoute. Un pivot bas agit surtout sur les ombres.
- **Balance** : la peau d'abord, puis l'écart entre les couleurs (hautes lumières chaudes, ombres froides), sans que cela se voie.
- **Saturation** : une couleur plus vive devient plus sombre, jamais plus lumineuse ; monter surtout les couleurs faibles.
- **Pellicule** : noirs jamais tout à fait noirs, hautes lumières arrondies, plus de couleur dans les ombres que dans les hautes lumières.
- **Juger à l'œil**, en comparant avec et sans ; les courbes ne font que confirmer.

## Choix

- **Pas de moteur à part.** Le dossier `color_grading_engine` demandé referait ce que `packages/color`, `qa`, `render` et les workers font déjà. Chaque partie reste
  utilisable seule : `colour_in.py` ne dépend ni du montage ni du rendu.
- **Espace de travail** : exposition et balance en lumière linéaire Rec.709, le reste en valeurs d'écran. ACEScg n'apporterait rien ici : la source est déjà en Rec.709. À revoir avec de vrais fichiers log, corrigés avant conversion.
- **Bibliothèques** : OpenColorIO et PySceneDetect ajoutés. Les autres (colour-science, OpenImageIO) seulement quand une étape montre qu'elles font mieux.
