# EDL v1 — référence

L'EDL (*edit decision list*) est le contrat entre la planification et le rendu. Elle se modifie à la main entre `cutkiller plan` et `cutkiller render`, et `cutkiller validate` la vérifie. Le schéma machine est dans [`schema/edl-1.schema.json`](https://github.com/BaldW1N69/CutKiller/blob/main/schema/edl-1.schema.json), généré depuis `packages/core/src/edl.ts`.

## Unités

| Champ | Unité | Pourquoi |
|---|---|---|
| `at`, `frame`, `audioSplitFrames` | frames entières à `output.fps` | Coupes à la frame près, sortie en CFR |
| `in`, `out` (sources) | secondes (3 décimales) | Les rushes peuvent être en VFR ou dans un autre fps |
| `cutFadeMs`, `fadeInMs`, `fadeOutMs` | millisecondes | — |

Un clip dure `round((out - in) × fps)` frames. Le moteur de rendu consomme exactement ce nombre de frames, et l'audio s'arrête au même point quantifié (`in + frames / fps`) : ainsi, l'audio et l'image ne dérivent pas d'une coupe à l'autre.

## Pistes

- `video[0]` est la **piste principale** : elle doit être continue, du début à la fin et sans trou (un trou donnerait des frames noires). Les pistes suivantes sont des calques superposés.
- `audio[]` contient les pistes additionnelles (musique, SFX). L'audio des clips vidéo de la piste principale est mixé automatiquement.

## J-cut / L-cut

`audioSplitFrames` décale le **point de montage audio** situé au début du clip, par rapport à sa coupe image :

- **négatif (J-cut)** : l'audio du clip commence avant son image, sous les dernières frames du clip précédent ;
- **positif (L-cut)** : l'audio du clip précédent se prolonge sous les premières frames de ce clip.

Un J/L cut exige un clip précédent contigu. Les sources doivent aussi contenir assez de matière avant ou après les points in/out (sinon `source.range`). La plage admise (4 à 12 frames) vient du profil de style et est contrôlée par `quality-check`.

## Cadrage statique

`transform: { scale, x, y }` sur un clip : `scale` > 1 resserre le cadre (punch-in / zoom-cut), `x` et `y` décalent le centre du cadrage d'une fraction de l'image (-0,5 à 0,5). Le recadrage est appliqué **au décodage** (crop dans la source puis mise à l'échelle), donc un punch-in à 110 % garde la pleine résolution de la source au lieu d'agrandir une image déjà réduite.

## Cases et plans figés (EDL 1.7)

- `box: { x, y, w, h }` sur un clip : le rectangle qu'il remplit, en fractions de l'image (absent : plein cadre). Les mosaïques empilent une piste vidéo par case. Les bords sont arrondis au pixel pair par la même fonction (`clipRect`) pour deux cases voisines : ni colonne ni ligne vide ou en double. `fit`, `transform`, `reframe` et le suréchantillonnage s'appliquent au rectangle, à **sa** forme, et la source est décodée à sa taille. Les images-clés `x`/`y` déplacent toujours en fraction de l'image entière ; `scale` agrandit dans la case, coupé à ses bords. Pas de transition sur la coupe d'un plan en case.
- `surround: "blur"` avec `box` : autour de la case, la même image remplit le cadre, floue et assombrie (un sous-titre blanc s'y lit). La passe `reframe` le pose seule, en vertical, sur un rush dont le visage prendrait plus de `tightFace` (62 %) de la largeur : la fenêtre, au-dessus des sous-titres, montre environ 1,7 fois plus du rush, et le visage retombe vers la moitié de la largeur. Une fenêtre par rush, la même à chaque coupe ; ni pour un rush déjà vertical, ni pour un montage en musique.
- `freeze: true` : l'image de `in` reste à l'écran pendant toute la durée du plan (`out - in`), le son continue. Incompatible avec `audioSplitFrames`.
- `meta.kind: "music-montage"` : montage coupé sur un morceau, sans parole.

## Recadrage dynamique (9:16)

`reframe: { axis, keys: [{ frame, value, ease? }], why? }` sur un clip de la piste principale dont la source n'a pas le format de sortie (16:9 → 9:16 : `axis: "x"` ; 9:16 → 16:9 : `axis: "y"`).

- `value` est la position du **centre du cadre** dans la source, en fraction de sa largeur (`x`) ou de sa hauteur (`y`), de 0 à 1. Les clés sont des frames de la timeline, à l'intérieur du clip ; entre deux clés, l'easing de la seconde s'applique (jamais linéaire, comme pour toute animation spatiale).
- La taille du cadre reste celle du cadrage statique (`transform.scale`) ; le cadre est maintenu dans la source.
- **Au décodage**, seule la bande de la source que le cadre parcourt est extraite, en pixels entiers ; le compositeur la fait glisser frame par frame. La QA relit la même géométrie (`clipFraming`).
- La passe `reframe` pose une **caméra virtuelle** par plan : immobile tant que le visage reste dans la zone morte (`deadZone` du profil, en fraction du cadre), puis un glissement **posé sur le déplacement du sujet** (même milieu, même durée), allongé si besoin pour que l'accélération du cadre ne dépasse pas `maxAccelPx` px/frame². À chaque coupe, le cadre repart de la position du visage.

## Étalonnage

`color: { exposureEv, balance: [r, g, b], relightEv?, skin?, look?, why? }` sur un clip.

- `exposureEv` (-3 à 3) et `balance` (gains par canal, de luminance neutre sur la peau) s'appliquent **en lumière linéaire** ; au-delà du blanc, les hautes lumières sont compressées par un épaulement (pas d'écrêtage).
- `relightEv` (0 à 4) relève **les ombres seules**, après les gains : noir et blanc ne bougent pas, la fenêtre garde son détail. `skin: { turn, saturation }` tourne vers le jaune et calme les seules teintes de peau, à luminance constante : une peau sortie de l'ombre est plus rouge qu'on ne l'a vue.
- `look` désigne un preset `look/` (`clean@1`, `film-print@1`) : courbe en S autour d'un pivot, léger relevé des noirs, saturation, chaleur, et *split toning* facultatif (`shadowTint`, `highlightTint` : couleur ajoutée aux ombres et aux hautes lumières, à luminance constante, nulle au noir et au blanc). La LUT est **générée** au rendu, aucun fichier LUT n'est livré.
- Le rendu cuit l'étalonnage complet d'un plan (exposition, balance, épaulement, look) dans **une seule LUT 3D** (`lut3d`, interpolation tétraédrique) par combinaison distincte, appliquée avant la mise à l'échelle quand c'est moins coûteux.
- La passe `color` mesure la peau de chaque source (joues et nez du plus grand visage, médiane) sur les passages conservés et la ramène sur la **référence** du montage : la médiane des sources, pondérée par la durée. Tous les plans d'une même source reçoivent la même correction (pas de scintillement entre deux jump-cuts), sauf un plan dont la peau s'écarte de celle de sa source de plus de `shotMatchDeltaE` (ΔE 4 : lumière qui change, tête tournée vers la fenêtre), raccordé isolément. Une référence plus sombre que `minSkinLightness` (L\* 25 : visage à contre-jour, quelle que soit la carnation) est relevée, dans la limite de `maxExposureEv` ; devant un fond lumineux (fenêtre), ce sont les ombres seules qui montent (`relightEv`, au plus `maxRelightEv`), jusqu'à `backlitSkinLightness` (L\* 36), et jusqu'à `shadedSkinLightness` (L\* 52) pour un visage perdu dans l'ombre (L\* 21 ou moins à l'image) : entre les deux, le plancher glisse, pour ne jamais éclaircir une peau foncée qui est éclairée, et la teinte de la peau est ramenée vers celle d'une peau éclairée. Le plancher est tenu après le look, dont le contraste assombrit la peau.

## Zoom-cuts

Deux clips consécutifs de la même source dont les points se touchent (`out` du premier = `in` du second, à 2 ms près) forment un **zoom-cut** : l'image change (en général de cadrage), l'audio continue sans aucune coupe ni fondu. C'est ce que la passe `cut` utilise pour qu'aucun plan ne reste statique au-delà de la limite du profil.

## Animations

`keyframes[]` : `{ target: "<clipId>.<propriété>", keys: [{ frame, value, ease? }], role?, preset?, why? }`.

**Valeurs** :
- `frame` est une frame de la timeline ;
- `scale` multiplie le cadrage statique du clip (1 = inchangé) ;
- `x` / `y` déplacent l'image d'une fraction de la largeur ou de la hauteur de sortie ;
- `opacity` va de 0 à 1 ;
- `rotation` est en degrés.

Avant la première clé et après la dernière, la valeur la plus proche est tenue.

**Courbes** : le champ `ease` d'une clé décrit la courbe qui y mène depuis la clé précédente :

- un nom : `ease-out`, `ease-in`, `ease-in-out`, `ease-out-cubic`, `ease-in-out-expo`, `ease-out-back`… ;
- `{ "cubicBezier": [x1, y1, x2, y2] }` (convention CSS) ;
- `{ "spring": { "stiffness", "damping", "mass" } }` : ressort amorti évalué en temps réel, posé exactement sur la valeur cible à la fin du segment. Son dépassement vaut `exp(-ζπ/√(1-ζ²))` ;
- `"hold"`.

**Toute interpolation linéaire sur `x`, `y`, `scale` ou `opacity` est refusée par le validateur**, y compris un `ease` absent ou un `cubicBezier` équivalent au linéaire.

**Rôles**, contrôlés par `quality-check` :

| Rôle | Durée | Forme de courbe | Dépassement |
|---|---|---|---|
| `entry` | 150–300 ms | décélérée (ease-out) | 0, ou entre 3 et 8 % |
| `exit` | 150–300 ms | accélérée (ease-in) | aucun |
| `micro` (punch-in…) | 150–300 ms | libre | 0, ou entre 3 et 8 % |
| `move` (mouvement long) | non contrôlée | libre | aucun |

Une animation peut aussi porter `preset` (`zoom-punch@1`…) : la QA vérifie alors qu'elle correspond toujours à son preset.

Le moteur de rendu décode un clip qui zoome avec la marge nécessaire (jusqu'à ×1,5), pour que le punch-in reste net.

## Transitions

`transitions[]` : `{ id, atFrame, preset, durationFrames, direction?, why? }`. `direction` (`left`, `right`, `up`, `down`) remplace celle du preset pour un `push` ou un `slide`. `atFrame` est une coupe de la piste principale ; la géométrie vient du preset :

| Type | Fenêtre | Ce qui se passe |
|---|---|---|
| `push` (whip-pan) | à cheval sur la coupe | Les deux images se déplacent ensemble. Avant la coupe, le plan entrant montre sa première image figée ; après, le plan sortant garde sa dernière image figée. Le flou de mouvement masque ces images figées |
| `slide` (smooth-slide) | à partir de la coupe | Le plan entrant glisse par-dessus la dernière image du plan sortant |
| `glitch` (glitch-cut) | à cheval sur la coupe | Séparation RVB et bandes décalées, déterministes (graine fixe), au maximum sur la coupe |
| `invert` (flash-invert) | à cheval sur la coupe | Toute l'image (graphismes et sous-titres compris) en négatif gris BT.709, sans mouvement ; jamais posé automatiquement |
| `dissolve`, `via: direct` (cross-dissolve) | à cheval sur la coupe | Le plan entrant apparaît en fondu par-dessus le plan sortant, sans mouvement. Comme pour `push`, chaque plan montre une image figée de l'autre côté de la coupe |
| `dissolve`, `via: black` (dip-to-black) | à cheval sur la coupe | Le plan sortant s'éteint sur la première moitié, le plan entrant s'allume sur la seconde, avec 15 % de la durée tenus au noir autour de la coupe. `image.black-frames` ne compte pas ce noir voulu |

L'audio n'est pas modifié par une transition : la coupe son reste à `atFrame`.

## Texture film

`output.texture: { grain, vignette, letterbox? }` (EDL 1.5, facultatif, copié du profil). Elle est peinte par le compositeur sur les images, **sous les sous-titres** :

- **grain** (0–0,3) : bruit de luminance gaussien un peu plus gros qu'un pixel, mélangé en *overlay* (σ ≈ 55 × grain niveaux sur un gris moyen, nul sur le noir et le blanc). Le motif change à chaque nouvelle image source, et seulement alors : une image répétée par le décodeur garde son grain, donc `image.duplicate-frames` la voit toujours ;
- **vignette** (0–1) : assombrissement radial des coins (jusqu'à 65 % × vignette) ;
- **letterbox** : bandes noires jusqu'à ce ratio (2,39 pour du 2,39:1). La zone sûre des sous-titres s'étend aux bandes, plus 2 % : les sous-titres restent sur l'image.

## Flou de mouvement

`output.motionBlur: { thresholdPxPerFrame, shutterAngle, stepPx, maxSamples }`. Pour chaque frame, le moteur de rendu calcule la vitesse à l'écran : le plus grand déplacement d'un coin de calque entre t−½ et t+½.

Au-delà du seuil (12 px/frame par défaut, réglable dans le profil), la frame devient la moyenne exacte de *n* sous-échantillons répartis sur l'obturateur (180° par défaut). *n* est choisi pour espacer les échantillons de `stepPx` pixels au plus, dans la limite de `maxSamples`.

Le journal de rendu (`<vidéo>.render-log.json`, champ `motion`) liste la vitesse et le nombre d'échantillons de chaque frame en mouvement : c'est ce que vérifie la règle `motion.blur`.

## Sous-titres

`captions[]` : `{ id, style, fromFrame, toFrame, words[], why? }`. Un sous-titre est un écran de quelques mots. Les sous-titres sont rangés dans l'ordre et ne se chevauchent jamais.

- `style` : preset `captions/` (`karaoke-pop@1`, `subtitle-clean@1`). Il fixe la police (fichier OFL du dépôt), la taille (fraction de la hauteur), la casse, la ponctuation, les couleurs (texte, mot actif, contour), l'ombre et l'animation d'entrée (preset `motion/` de rôle `entry`).
- `words[]` : `{ text, fromFrame, toFrame, line, source?, wordId? }`.
  - `text` est le texte affiché, après application du style.
  - `fromFrame` est l'attaque du mot sur la timeline : le mot passe à la couleur active à cette frame et la garde jusqu'au début du mot suivant (karaoké).
  - `line` vaut 0 ou 1.
  - `source` et `wordId` renvoient au mot du transcript.

Placement : `output.captions: { safeArea, placement }`.
- `safeArea` donne les marges (fractions de l'image) cachées par l'interface des plateformes. La passe y écrit l'intersection des zones du profil.
- `placement` vaut `{ anchor: center | bottom, y }`.

Le bloc est centré sur l'image et ramené dans la zone sûre, rebond de l'animation compris. La police est réduite si une ligne est trop large. La QA vérifie les sous-titres contre les zones **du profil**, pas contre ce réglage : une EDL retouchée qui sort de la zone est donc signalée.

Au rendu :
- les sous-titres passent au-dessus des images, y compris pendant un glitch ;
- l'entrée animée est floutée comme le reste au-delà du seuil de vitesse.

`render` écrit aussi `<vidéo>.srt` avec les mêmes écrans.

## Animations « motion » (EDL 1.6)

Un graphisme `graphics[]` de `type: "motion"` est une animation dessinée par le moteur de rendu, dans le thème du profil.

`{ id, type: "motion", fromFrame, toFrame, content, cues, zone, box, background?, origin, hides, why? }`

- `content` : le modèle (`model`) et ses textes, voir le tableau.
- `cues` : images de la timeline, strictement croissantes, dans `[fromFrame, toFrame)` ; leur nombre dépend du modèle.
- `zone` : `over` (sur l'image) ou `full` (à sa place). `box` : `{ x, y, w, h }`, en fractions de l'image depuis le coin haut gauche.
- `background` : image de fond, chemin relatif à l'EDL. `origin` : `rules`, `claude` ou `manual`. `hides` : identifiants des sous-titres masqués.

| `model` | Champs (longueurs maximales) | Repères |
|---|---|---|
| `swap` | `prefix?` 40, `options` 2 à 5 × 24, `suffix?` 40 | un par option |
| `annotate` | `text` 120, `emphasis` 40 (contenu dans `text`), `note?` 60 | 1 |
| `chart` | `kind` : `bars` ou `line`, `items` 2 à 6 `{ label 16, value }`, `unit?` 16, `emphasize?` (indice) | un par valeur |
| `ring` | `percent` 0 à 100, `label?` 40 | 1 |
| `checklist` | `title?` 40, `items` 2 à 5 × 40 | un par ligne |
| `quote` | `quote` 200, `name` 40, `role?` 40, `emphasis?` 40 (contenu dans `quote`) | 0 |
| `lower-third` | `name` 40, `role?` 50 | 0 |
| `headline` | `lines` 1 à 2 `{ text 40, voice: "display" ou "accent" }`, `kicker?` 30, `caption?` 60, `align` : `center` ou `bottom-left` | un par ligne |
| `curve` | `text` 24, `shape` : `arch`, `wave` ou `ring`, `lettering?` | 1 |
| `window` | `lines` 1 à 2 × 14, `ground` : `dark` ou `light` (le fond autour des lettres), `lettering?` | 1, quand le mot est lisible |
| `morph` | `words` 2 à 4 × 14, `lettering?` | un par mot |
| `map` | `places` 1 à 6 `{ name 24, in? 40 (le pays), at? [latitude, longitude] }`, `route` (faux) | un par lieu |
| `timeline` | `items` 2 à 5 `{ when 12, label 28 }`, dans l'ordre du temps | deux par date : la date, puis ce qui s'est passé |
| `diagram` | `shape` : `chain` ou `cycle`, `parts` 2 à 5 × 22 | un par partie |

`lettering` choisit les lettres, à la place de celles du thème : `poster`, `serif`, `sans`, `italic`, `heavy` ou `display`.

Autres champs de l'EDL 1.6, tous facultatifs :
- `output.theme` (preset `theme/`) et `output.language` (langue parlée, ISO 639-1, écrite par `plan`) ;
- `output.palette` : les couleurs de ce montage, à la place de celles du thème : `text`, `accent`, `ink` (sur l'accent), `background` (cartes, tour d'une image réduite), `second?` (mot fort des titres seulement, quand les images ont une deuxième couleur, même un simple écusson) et `onLight` `{ text, accent }`, l'encre foncée que prennent, sans ombre, les titres écrits sur une image claire. `plan` la tire des images (la teinte la plus présente, peau exclue) ou des couleurs données (`--look "#RRGGBB"` ou `"#RRGGBB,#RRGGBB"`, ou `graphics.motion.palette` du profil : `picture`, `theme` ou `#RRGGBB`). Un graphisme qui a sa propre `color` ou `accent` la garde ;
- `counter.label` (40) ;
- `title` : `style: "over"` (sur l'image), `box` (défaut `{ x: 0.08, y: 0.55, w: 0.84, h: 0.25 }`), `mark` : `underline` (défaut, sauf dans un thème sans marqueur), `highlight` ou `circle`.

### Place des sous-titres (EDL 1.7)

Écrits par `plan` quand un sous-titre tomberait sur les yeux ou la bouche ; tous facultatifs.

- `raise` (sur un plan, 0 à 0,25 de la hauteur) : l'image est montrée plus haut, pour que le sous-titre tienne sous la bouche d'un très gros plan. Le bas laissé vide, là où se trouve l'interface de la plateforme, reçoit le reflet de l'image, flou et sombre.
- `y` (sur un sous-titre, 0 à 1) : milieu du bloc, à la place de `output.captions.placement`. Il reste dans la zone sûre.

### Dans la profondeur du plan (EDL 1.7)

Posés par `plan` quand le montage a un look de polices et que la personne se détoure bien ; tous facultatifs. Un détourage illisible au rendu donne la mise en page ordinaire.

- `title.depth` : le titre passe derrière la personne. `aside` (sur `title` et `motion`) : le contenu d'un graphisme plein cadre est posé dans le plan, au-dessus de la tête ou à côté, au lieu de le remplacer.
- Champs communs : `matte` (détourage, chemin relatif à l'EDL, dans `mattes/`), `shift` (la personne descend, -0,2 à 0,5 de la hauteur), `scale` (elle recule, 0,4 à 1,2), `leave?` (sortie dans le sens de la transition qui suit).
- `aside` : `x` (elle se décale, -0,4 à 0,4 de la largeur), `box` (cadre du contenu), `enter` : `rise` (de derrière elle), `side` (par le côté) ou `depth` (de loin), ou `stroke` (`title` seulement : les mots sortent d'un trait dessiné à la main, qui les souligne ensuite). `depth.enter: "stroke"` fait la même chose derrière la personne. `window?` (`{ box, view }`) : pour un visage qui remplit une image verticale, l'image rétrécit jusqu'à `box` (fractions de l'image) et montre la partie `view` du rush (fractions de la source), plus large que le recadrage ; `shift` = 0, `scale` = 1 et `x` = 0. Un titre en `aside` garde une seule grande ligne, la dernière des lignes `accent` ; les autres sont petites autour.

### En trois dimensions (EDL 1.7)

Posé par `plan` aux moments forts : un par Short de moins de 38 s, deux jusqu'à une minute, puis un par minute. `graphics.motion.space: false` dans le profil pour s'en passer. Demande un OpenGL (sous Linux sans écran : `xvfb-run -a`) ; sinon les titres restent plats et le reste est laissé de côté, avec un avertissement.

- `depth.space` : `volume` (lettres épaisses qui tournent en place) ou `camera` (la vue passe d'un côté à l'autre du titre et de la personne).
- `type: "space"` : une scène autour de la personne. `stand` (`matte`, `shift`, `scale`, `x`, `leave?`, comme ci-dessus) la place dans le plan ; `scene` dit ce qui l'entoure :
  - `{ "model": "screens", "panels": [...] }` : 1 à 4 écrans, chacun avec `src` (image ou film), `in?` (le film commence là, en secondes), `box` (fractions de l'image), `front` (devant la personne au lieu de derrière) et `credit?`. Posés à la place d'une illustration plein cadre dont on a au moins deux images.
  - `{ "model": "object", "object": "earth", "box": {...} }` : un objet derrière la tête : `earth` (la Terre et son orbite), `rocket`, `coin` (`sign` : `€`, `$`…), `clock` ou `heart`. Posé quand le mot est dit au sens propre, une fois par montage.
- Une scène n'a pas de calque transparent à l'export : elle entoure la personne, un avertissement le dit.

### Animations Lottie

Un graphisme `graphics[]` de `type: "lottie"` pose une animation toute faite (coche, flèche, icône, logo) par-dessus l'image, sur fond transparent. Aucune règle n'en pose : seulement Claude (choix `{ model: "lottie", src }`) ou toi.

`{ id, type: "lottie", fromFrame, toFrame, src, box, speed?, loop?, credit?, why? }`

- `src` : fichier Lottie **JSON** (pas `.lottie`), chemin relatif à l'EDL. `credit` : auteur et licence, à vérifier fichier par fichier.
- `box` : `{ x, y, w, h }`, en fractions de l'image. L'animation y est centrée, sans déformation.
- `speed` : 0,1 à 4 (défaut 1). `loop` : recommence à la fin ; par défaut (`false`), la dernière image reste. Elle s'efface sur les 0,25 dernières secondes.

Rien n'est téléchargé au rendu. Un fichier est refusé, avec un avertissement et sans arrêter le rendu, s'il est illisible, hors de l'espace de travail, de plus de 5 Mo ou de 18 000 images, trop lourd ou trop long à dessiner, ou s'il contient une expression (du code), appelle une image ou une police externe, ou contient des images autres que PNG, JPEG ou WebP non animé, mal formées, ou de plus de 4096 × 4096 pixels en tout. Toutes les images que le montage montrera sont dessinées une fois avant le rendu, dans un fil séparé (celles d'une boucle, à chaque passage) : 1 s au plus pour une image, et en tout 5 s, ou 0,1 s par image si c'est plus. Un texte dont la police n'est pas dans le fichier est dessiné avec une autre, avec un avertissement.

## Audio

Le mix est construit à partir de trois stems :
- **voix** : l'audio de la piste principale, avec ses coupes et ses J/L cuts ;
- **musique** : tous les clips `audio[]` qui ont une `source` ;
- **effets** : les clips `audio[]` qui ont un `asset`.

Les règles de mixage sont décrites ci-dessous.

- **Niveau de la musique** (`output.audio.musicBedLu`) : le moteur de rendu mesure la loudness de la voix et celle de la musique, puis place la musique `musicBedLu` LU sous la voix. Le `gainDb` d'un clip s'ajoute ensuite comme correction manuelle.
- **Ducking** : `duck[]` d'un clip de musique, au format `{ fromFrame, toFrame, depthDb, attackMs, releaseMs }`.
  - La musique atteint `depthDb` à `fromFrame`, après une rampe en cosinus surélevé de `attackMs`.
  - Elle reste à ce niveau jusqu'à `toFrame`, puis remonte en `releaseMs`. Il n'y a jamais de marche.
  - La passe `audio` pose un duck sur chaque phrase du montage. Les pauses plus courtes que `mergeGapMs` (profil) sont fusionnées, pour éviter le pompage.
- **Effets sonores** : un clip de type `{ id, asset: "whoosh@1", in, out, at, syncTo: "transition:t001" }`.
  - L'asset est un preset `sfx/` **synthétisé** au rendu (bruit filtré, rafales, impact) : le dépôt ne contient aucun fichier audio.
  - Chaque son commence par 50 ms de silence. `in` en retire juste assez pour que l'**impact** du son (son instant le plus fort) tombe exactement sur l'événement de `syncTo`, qui peut être une coupe de transition ou le début d'un punch-in (`keyframes:<cible>`).
- **Loudness** : `output.audio.targetLufs` (intégrée, EBU R128) et `output.audio.truePeakDbtp`.
  - Le mix est d'abord mesuré, puis amené à la cible par un gain et un limiteur à anticipation.
  - Il est remesuré et corrigé jusqu'à ce que les deux contraintes tiennent.
  - Le plafond du rendu, à -1,5 dBTP, laisse 0,5 dB de marge à l'encodeur AAC sous la limite de livraison de -1 dBTP.

`render` écrit aussi `<vidéo>.voice.wav`, `.music.wav` (avec ducking), `.music-dry.wav` (même musique sans ducking) et `.sfx.wav`. La QA s'en sert pour mesurer le ducking et la synchronisation des effets.

## Traçabilité

Chaque clip porte un champ `why: { kind, note?, wordIds? }` qui explique pourquoi il existe, pour qu'un humain puisse auditer et corriger les décisions automatiques :

- `kind` : `speech` (passage de parole conservé), `zoom-cut` (changement de cadrage sur audio continu), `assemble` ; sur `reframe`, `subject` (visage suivi) ; sur `color`, `skin-match` (peau ramenée sur la référence) ou `look-only` (aucun visage mesuré) ;
- `wordIds` : indices des mots du transcript (`<edl>.analysis.json`) contenus dans le clip ;
- `note` : ce qui a été coupé juste avant, par exemple `coupé avant : « euh, » (filler), silence de 685 ms`.

## Diagnostics du validateur

| Code | Sens |
|---|---|
| `schema.*` | Structure ou type invalide (avec le chemin du champ) |
| `id.duplicate` | Identifiant de clip réutilisé |
| `source.unknown` / `source.range` | Source absente / point hors de la durée de la source |
| `clip.empty` | `out ≤ in` ou clip plus court qu'une frame |
| `track.overlap` / `track.gap` | Chevauchement sur une piste / trou sur la piste principale |
| `split.orphan` / `split.range` | J/L cut sans clip précédent contigu / plus long que le clip |
| `clip.box` / `clip.freeze` | Case hors de l'image ou sans pixel / plan figé avec un J/L cut |
| `transition.box` | Transition sur la coupe d'un plan en case |
| `keyframes.target` / `keyframes.order` | Cible inconnue / frames non croissantes |
| `motion.linear` | Interpolation linéaire sur une propriété spatiale ou un recadrage |
| `reframe.range` | Clé de recadrage hors du clip ou position hors de la source (0–1) |
| `captions.range` / `captions.overlap` | Sous-titre vide / qui chevauche le précédent |
| `captions.word-range` / `captions.word-order` | Mot hors de son sous-titre / mots dans le désordre |
| `captions.lines` | Lignes qui ne commencent pas à 0 ou sautent une ligne |
| `graphics.range` | Graphisme vide, au-delà de la timeline, ou mot hors du graphisme |
| `graphics.cues` | Repères d'une animation : mauvais nombre, désordre ou hors de l'animation |
| `graphics.box` / `graphics.emphasis` | Cadre hors de l'image / mot mis en valeur absent du texte, ou indice `emphasize` hors du graphique |
| `graphics.hides` | Avertissement : sous-titre masqué inconnu |
| `audio.source` | Clip audio sans source ni asset, ou avec les deux |
| `audio.duck` | Zone de ducking à l'envers (`toFrame < fromFrame`) |
