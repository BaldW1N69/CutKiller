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

## Se servir de l'étape 6 : le contrôle

```bash
pnpm cutkiller colour-check corrige.mp4 --against original.mp4 --plan corrige.json -o controle.html
```

- Il relit **le fichier étalonné tel qu'il est écrit**, et compare chaque plan à ce qui a été filmé. `--plan` : les réglages demandés (le rapport `.json` d'un contrôle convient aussi).
- Chaque défaut est donné à part, avec son plan et quoi faire. **Aucune note d'ensemble.** Mesuré : exposition, blancs brûlés, noirs bouchés, dominante, peau, couleurs, contraste,
  écart avec les réglages, scintillement, détail perdu (compression), dégradés en marches, plans d'une même scène trop différents, et le fichier lui-même (espace de couleur, taille, cadence, son, durée).
- Trois réponses : `needs_revision` (un défaut grave vient de l'étalonnage), `to_look_at` (déjà là au tournage, ou à juger), `accepted` **seulement** après `--eye ok`.
  `--eye "2: ciel trop vert"` note ce que l'œil a vu : l'agent regarde la page, les chiffres ne voient pas tout.
- `--fix` refait **les seuls plans fautifs**, d'abord tels que filmés (avec leur accord de scène s'ils en avaient un), deux passes au plus, dans un nouveau fichier.
- Ce qui ne peut pas être mesuré est dit `not_seen`, jamais « réussi ».

Banc de défauts posés exprès sur 12 vrais plans, un sur trois abîmé : `fixtures/colour-faults.py`.

| Défaut posé | Trouvés (3 tours, 12 plans chacun) | Ce qui échappe est alors |
|---|---|---|
| Trop sombre, brûlé, voile, scintillement | 12 sur 12 chacun | |
| Dominante verte, noirs bouchés | 11 sur 12 | « à regarder » ; des noirs juste sous la limite |
| Compression trop forte | 10 sur 12 | « à regarder » une fois, manquée une fois |
| Dominante froide, couleurs criardes, dégradés en marches | 9 sur 12 | « à regarder » ; marches : souvent aucun dégradé où les voir |

Aucune fausse alerte grave sur les plans sains. Environ 1,4 s de calcul par seconde de film.

**Limites** : une dominante chaude ou froide reste « à regarder » si elle peut être voulue ; des marches ne se voient que dans un dégradé ; sans l'original, on ne sait pas qui a abîmé quoi ;
un film avec titres ou zooms n'est pas comparable à ses rushs ; pas essayé sur du HDR ni du log. **Références validées par un étalonneur humain : il n'y en a pas**, et je ne peux pas les fabriquer.

## Les douze parties demandées

| Partie | Aujourd'hui | Manque |
|---|---|---|
| 1. Inspecteur vidéo | ✅ `colour`, `colour-report` | Ciel, végétation, bruit, lumière naturelle ou artificielle |
| 2. Découpe en plans | ✅ PySceneDetect et fondus, dans le rapport | L'employer aussi pour les montages en musique (`shots.py` invente des coupes la nuit) |
| 3. Espaces de couleur | ✅ étape 1 | Vrais fichiers de caméra ; sortie HDR |
| 4. Exposition | ✅ rapport : état, gravité, zones perdues, conseil, confiance | Un diaphragme d'écart : vu une fois sur deux |
| 5. Balance des blancs | ✅ rapport, et correction des dominantes sûres | Reconnaître seul une lumière voulue |
| 6. Correction primaire | ✅ exposition, température, teinte, point noir et blanc, ombres, contraste, saturation, douceur des blancs | Courbes libres ; lift, gamma et gain séparés |
| 7. Correction secondaire | 🟡 peau protégée, teinte par teinte dans le look | Une zone suivie (ciel, peau, végétation) ; les masques existent déjà |
| 8. Looks | ✅ 19 looks réglables, une fiche chacun ; choix par film ou par plan ; grain et halo à part | Partir d'une image de référence |
| 9. Raccord des plans | ✅ plan de référence et accord par scène (`--match`) ; dans un montage : par la peau, par la lumière en musique | Le poser tout seul dans un montage |
| 10. Stabilité dans le temps | ✅ un réglage par plan ; lumière qui change ou scintille signalée | Corriger une lumière qui change |
| 11. Contrôle qualité | ✅ `colour-check` : le fichier relu, chaque défaut à part, reprise des seuls plans fautifs, avis de l'agent sur images | Références d'un étalonneur ; plans d'essai par genre |
| 12. Rendu | ✅ Rec.709, son, 8 ou 10 bits | HDR, 4K |

## Étapes

1. **Fondations** : faite (à confirmer sur un vrai plan).
2. **Analyse** : faite (visages : peu de plans d'essai).
3. **Correction automatique** : faite.
4. **Intention artistique** : faite (choix de l’agent sur images ; partir d’une image de référence reste à faire).
5. **Harmonisation** : faite, en commande ; pas encore dans le montage automatique.
6. **Validation** : faite (`colour-check`) ; plans d'essai par genre et références d'un étalonneur restent à faire.
7. **DaVinci Resolve** : LUT et réglages par plan, par son interface officielle.

## Étape 5 : accorder les plans d'une scène (`colour-correct --match`)

```
cutkiller colour-correct film.mp4 --match -o film-accorde.mp4
cutkiller colour-correct film.mp4 --match --plan film-accorde.json -o film-accorde.mp4
```

Ordre : correction de chaque plan, puis accord, puis look s'il y en a un.

1. **Scènes** : deux plans vont ensemble s'ils montrent la même chose (comparés en gris, sans leurs couleurs, à six plans d'écart au plus) **sous la même lumière**. La nuit et le jour,
   le couchant et midi, le noir et blanc et la couleur ne sont jamais réunis.
2. **Référence** : le plan le moins retouché, le plus neutre et le plus proche des autres.
3. **Accord** : les autres font 70 % du chemin au plus (lumière, couleur de la lumière, contraste, saturation), pas à pas, dans des limites. Chaque pas est remesuré ; ce qui n'a pas rapproché est défait.
   Cohérents, pas identiques.
4. **Peau** : garde-fou, pas guide (la nuit, sa teinte se mesure trop mal). Un pas qui change son teint ou l'éloigne de l'autre visage est refusé. Deux visages d'une même scène reçoivent à peu près la même exposition.
5. **À retoucher** : dans le `.json`, `match.scene` réunit ou sépare des plans, `match.reference` désigne la référence ; relancer avec `--match --plan`. Avec `--plan` seul, les réglages sont rejoués tels quels.
   Chaque écart est donné à part, avant (`apart`) et après (`left`) : pas de note unique.

Essayé sur 12 plans : trois pneus fumants de trois tournages (bleu de 18,7 ramené à 3,1), un homme filmé la nuit dont une prise a été bleuie exprès, des lanternes, des routes de nuit, un couchant laissé seul.
**Limites** : une coupe entre deux plans de nuit très proches peut ne pas être vue, ils sont alors traités comme un seul ; une scène de couleurs vives sans aucun gris est à peine rapprochée ; pas essayé en plein jour avec un visage.

## Étape 4 : le look (`colour-correct --look`)

```
cutkiller colour-correct film.mp4 --look auto -o film-look.mp4
cutkiller colour-correct film.mp4 --plan film-look.json -o film-look.mp4
```

1. Chaque plan est d'abord corrigé (étape 3), puis mesuré. Le look vient après, sur l'image corrigée.
2. `--look auto` propose **un look pour tout le film**, d'après ce que les plans montrent (nuit, soleil bas, personnes…) et la fiche de chaque look. `--look warm:0.6` impose un look et sa force.
3. Un plan auquel il ne va pas le reçoit à moitié. Un plan déjà contrasté reçoit une courbe réduite de moitié.
4. **L'agent regarde la page avant/après et choisit** : dans le `.json`, chaque plan a `creative` (`look`, `strength`, `params`, `why`) et quatre `options`. On relance avec `--plan`.
   C'est aussi là qu'il tranche les lumières « à regarder » : garder, ou écrire `temperature` et `tint` dans `corrections`.
5. Chaque plan est remesuré avec son look (`look_report`) : peau déplacée, blancs brûlés, noirs bouchés, nuit illisible. La page le dit en jaune.

La proposition vient des mesures, pas d'une compréhension de l'histoire : elle sert de point de départ. Le grain, la vignette et les halos d'un look ne sont posés que par le rendu
d'un montage (`--look` de `auto`, `plan`, `shorts`), pas par cette commande.

Réglages ajoutés, neutres par défaut (les neuf looks d'avant rendent la même image) : `density` (plus une couleur est vive, plus elle s'assombrit), `vibrance` (monte surtout les couleurs
faibles, moins la peau), `shadowSaturation` et `highlightSaturation`.

Les fiches complètes (palette, contraste, saturation, peau, ombres, hautes lumières) sont dans `presets/look/*.json`, champ `sheet`.

| Look | Intention | Pour | À éviter |
|---|---|---|---|
| `bleach-grit` | Dur, sale, urbain. | Combat, rue, colère. | Rend une peau malade. |
| `clean` | Rien ne se voit, tout est en ordre. | Tutoriel, vidéo parlée, base de travail. | Sans caractère, c'est voulu. |
| `cold` | La distance, l'attente, le matin d'hiver. | Thriller, ville, hiver, mer. | Éteint un couchant. |
| `commercial` | Tout est net, désirable, sans effort apparent. | Produit, entreprise, présentation. | Trop lisse pour un récit sombre ; éclaircit une nuit pour rien. |
| `cream` | Le récit de voyage : lumière de papier. | Voyage de jour, village, plage. | Jaunit une nuit. |
| `desaturated` | La gravité, sans aller jusqu'au noir et blanc. | Guerre, sport, témoignage, architecture. | Enlève l'intérêt d'un plan qui vit par ses couleurs. |
| `film-print` | Le tirage de cinéma : chaud en haut, froid en bas. | Presque tout récit filmé. | Discret : ne sauve pas un plan sans lumière. |
| `golden-hour` | La dernière heure du jour, quand tout pardonne. | Couchant, voyage, amour, souvenirs. | Ne transforme pas un midi gris en couchant ; il le jaunit. |
| `high-key` | La légèreté : rien ne pèse, rien n'inquiète. | Beauté, enfance, matin, produit clair. | Délave une nuit ; brûle un plan déjà clair si on force. |
| `low-key` | La lumière choisit ce qu'elle montre. | Portrait, objet, scène, suspense. | Exige un sujet éclairé : sinon, l'écran est noir. |
| `moody` | Ce qui compte est dans la lumière, le reste se devine. | Histoire vraie, enquête, solitude. | Bouche un plan déjà sombre. |
| `natural` | On croit ce qu'on voit : le lieu avant le style. | Documentaire, entretien, voyage au présent. | Ne crée aucune ambiance : inutile si le plan en a besoin d'une. |
| `neon-80s` | La nuit électrique des années 80. | Ville, clip, jeu vidéo. | Fatigue vite ; absurde en plein jour. |
| `night-blue` | La ville la nuit : ombres bleues, lampes chaudes. | Route, ville, retour tard. | Pour la nuit seulement. |
| `noir` | Le noir et blanc qui juge. | Témoignage grave, retour en arrière. | Perd un plan dont tout le sens est la couleur. |
| `postcard` | La montagne en fin de journée. | Montagne, neige, nuages. | Trop jaune pour une ville. |
| `teal-orange` | Le film d'action : la peau sort du décor. | Bande-annonce, sport, voiture. | Très vu ; abîme les verts d'une forêt. |
| `vintage` | Une bobine retrouvée au fond d'un tiroir. | Archives, souvenir, mode, musique. | Le voile grise un plan déjà pâle. |
| `warm` | La chaleur d'un souvenir, d'une maison, d'une fin d'été. | Famille, voyage, portrait, cuisine. | Fait jaunir une neige ou un ciel gris. |

`auto` ne propose jamais les looks trop marqués (`noir`, `bleach-grit`, `neon-80s`, `high-key`, `low-key`) ni les deux neutres (`clean`, `natural`) : ils se demandent.
Essayé sur sept vrais plans (visage de nuit, ville, couchant, plage, lanterne) : regardés un par un, visage naturel. Il manque un visage en plein jour et des peaux foncées filmées ; celles-ci
ne sont vérifiées que par le calcul (quatre teintes de peau par look).

## Méthode d'étalonneur suivie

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
