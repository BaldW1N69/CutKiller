# Mouvement et transitions : ce qui existe, ce qui manque

Cahier des charges « MotionEngine » reçu le 2026-12-29, comparé au code. Principe gardé : **l'IA décide de l'intention, le moteur choisit la technique, un contrôle vérifie.**

## Le constat

- La base demandée existe : une seule timeline, un plan en JSON (l'EDL, `docs/EDL.md`), des images clés, des courbes, le calage sur les mots et sur la musique, un contrôle avant livraison.
- Le plus gros manque était le choix du raccord : des transitions prises à tour de rôle, un panoramique fouetté toujours vers la gauche. **Étape 1, faite le 2026-12-29.**

## Les raccords (étape 1)

Automatique dans `auto` et `plan`. Sur un montage déjà planifié, pour toutes ses coupes, avec la raison de chacune :

```bash
pnpm cutkiller joins out/edit.edl.json -o out/autre.edl.json
```

La tâche `joins` regarde une demi-seconde avant et une demi-seconde après la coupe : le mouvement de la caméra, sinon celui du sujet qui sort ou qui entre. Un tremblement ne compte pas.

| De part et d'autre | Raccord |
|---|---|
| Même direction | Panoramique fouetté dans cette direction |
| Un seul côté bouge, vite | Panoramique fouetté dans sa direction |
| Directions opposées ou croisées | Coupe franche, toujours |
| Rien, ou trop lent | Coupe franche ; les profils cinéma gardent leur fondu aux changements de séquence |

- Trop proches, seules les transitions les plus motivées restent. Le retour après l'accroche garde sa transition.
- Dans l'EDL : `direction` (gauche, droite, haut, bas) et la raison dans `why`. Une transition posée à la main n'est jamais touchée, ni un montage en musique.
- Un « sujet » est ce qui bouge autrement que l'ensemble de l'image : la mesure ne sait pas s'il s'agit d'une personne ou du décor.

## Les huit parties demandées

✅ fait · 🟡 partiel · ❌ absent. « Fait » veut dire : marche et testé, pas « au niveau d'un monteur professionnel ».

| Partie | Aujourd'hui | Manque |
|---|---|---|
| TransitionEngine | 🟡 5 transitions maison, `flash-invert`, 212 shaders GL Transitions ; durée réglable ; **choix et direction selon le raccord** | Formes et masques tirés de l'image |
| KineticTypography | ✅ titres mot à mot, sous-titres, bandeaux, mots derrière la personne, titres en volume | Texte sur une courbe, vidéo dans les lettres, mot qui se transforme : faits (étape 3) |
| MotionGraphics | 🟡 14 modèles (graphique, anneau, liste, citation, **carte, frise, schéma**…), compteurs, flèches, écran « A vs B » | Interfaces |
| CameraMotion | ✅ parallaxe, travelling, montée, avancée, recul et dolly zoom en relief (`camera`) ; zooms sur l'emphase, poussée lente, recadrage qui suit le visage, accélérations, caméra à l'épaule | Posés tout seuls par le montage automatique |
| ObjectAnimation | ✅ objets détourés, suivis, posés, clonés ; quelques objets 3D | Trajectoires libres |
| ParticleEngine | 🟡 confettis, étincelles, poussière ; braises, neige et poussière d'ambiance en 3D (Blender) | Fumée, simulations |
| MotionSync | ✅ temps, mesures et énergie de la musique ; mots au centième ; pauses ; coupes | Qui parle ; mouvement de l'image comme repère |
| MotionQualityControl | ✅ 58 règles, et `motion-check` sur l'image rendue : sauts, saccades, raccords, textes | Comparaison à une prévisualisation de référence |

## Les bibliothèques conseillées

| Outil | Avis |
|---|---|
| FFmpeg, GL Transitions, librosa, OpenTimelineIO | **Déjà là** (OpenTimelineIO en export) |
| WhisperX | Calage au mot déjà fait ; utile seulement pour savoir qui parle |
| Blender | À relier, lancé à part, jamais livré avec l'outil |
| Motion Canvas | **À trancher.** Il ferait doublon avec notre dessin 2D, qui partage déjà la timeline, le flou, les polices et le contrôle. Utile seulement pour des schémas explicatifs complexes |
| Natron, Editly | Non : le compositing et l'assemblage sont déjà faits |
| Remotion | Non, licence (même avis que le cahier) |

## MotionPlan

Le contrat demandé correspond à l'EDL. Un second format créerait deux vérités à tenir d'accord. **On ajoute à l'EDL ce qui lui manque** : direction et repli d'une transition, raison du choix, moteur à utiliser.

## Mettre un plan fixe en mouvement (étape 2)

```
cutkiller camera plan.mp4 --move parallax --at 1 --duration 4 -o plan-bouge.mp4
```

| Mouvement | Effet | Quand |
|---|---|---|
| `parallax` | Le sujet reste, le fond glisse derrière | Portrait, objet : donner du relief |
| `travel-right`, `travel-left` | La caméra se déplace de côté | Paysage, rue |
| `crane-up` | La caméra monte | Ouverture |
| `push-in`, `pull-out` | On avance ou on recule dans la scène, le premier plan plus vite | Se rapprocher d'une idée, finir |
| `dolly-zoom` | Le sujet garde sa taille, le fond s'éloigne derrière lui | Un déclic, un vertige ; une fois par vidéo |

- Un seul calcul pour tous : la distance de chaque point est estimée (Depth Anything V2 Small, Apache-2.0), puis l'image est revue depuis une caméra qui se déplace. Aucune image inventée.
- Autour d'un objet proche, la distance descend en pente : **c'est le fond qui s'étire, pas le sujet**. Sans cela, son bord était lu deux fois.
- L'image est agrandie juste ce qu'il faut pour ne jamais montrer un bord : 5 % en général, 16 % au plus. Au-delà, le mouvement est réduit, et c'est dit. Une source plus grande que la vidéo en permet davantage.
- La commande prévient si le plan bouge déjà. Le son est gardé. Une photo marche aussi.
- **Limites** : des câbles très fins devant le ciel ondulent un peu ; un fond très marqué tout contre le sujet (carrelage, barreaux) peut se courber. Environ 26 s de calcul pour 4 s en 1080p, sur 4 cœurs.

## Trois titres (étape 3)

Trois modèles de plus, choisis comme les autres (`docs/modeles.md`), chacun dans son dossier `effects/motion/` :

| Modèle | Ce qu'on voit | Quand |
|---|---|---|
| `window` | La vidéo dans un ou deux mots géants, qui se referment sur elle au moment où le mot est dit, puis s'ouvrent | Ouvrir une vidéo ou un chapitre sur un beau plan qui bouge |
| `curve` | Quelques mots sur un arc, une vague qui bouge ou un cercle qui tourne ; les lettres arrivent une à une sans jamais se toucher | Une ambiance, une forme ronde dans le plan |
| `morph` | Les lettres d'un mot deviennent celles du suivant : les communes glissent, les autres maigrissent et repoussent | Une chose qui en devient une autre |

- `window` est **refusé dès qu'un visage est à l'écran** ou que les visages n'ont pas été analysés, et le contrôle le signale dans un montage fait à la main.
- `lettering` choisit les lettres. Pour `window`, `poster` ou `heavy` : des lettres fines ne montrent presque rien du plan.
- Fond `dark` autour d'un plan clair, `light` autour d'un plan sombre : c'est à l'agent de le choisir en regardant le plan.
- **Limites** : pendant la transformation, quatre ou cinq images montrent des traits un peu irréguliers ; 24 lettres au plus sur une courbe, au-delà elles seraient trop petites.

## Cartes et schémas (étape 4)

Trois modèles de plus dans la piste `graphics` (`model: "map" | "timeline" | "diagram"`, détails dans `docs/modeles.md`) :

- **Carte** : un globe qui part de loin, vole jusqu'à chaque lieu quand il est dit, trace le trajet et pose le nom. Données Natural Earth (domaine public) dans le dépôt, sans réseau.
  **Un lieu absent de l'atlas est refusé**, jamais placé au hasard.
- **Frise** : 2 à 5 dates à leur vraie distance ; la date puis son libellé, chacun à son mot.
- **Schéma** : 2 à 5 parties en chaîne ou en cycle ; la lumière passe à la partie dite.

En plein cadre ou posés en bas sur le plan (`over`). Une image de carte se dessine en 0,2 à 0,4 s. Pas encore : cartes de ville ou de rue, interfaces, et le montage automatique ne les choisit que par Claude (`place_motion`).

## Contrôle du mouvement (étape 6)

```bash
pnpm cutkiller motion-check out/edit.edl.json --video out/film.mp4 --fix
```

- Sans `--video`, le montage est rendu d'abord. Chaque défaut est donné à part, avec son instant : **aucune note d'ensemble**. `accepted` seulement après `--eye ok`.
- Mesuré sur le film : **saut** d'image et **saccade** dans un plan. Ce que le rush fait déjà est « à regarder », pas un défaut du montage (un zoom demandé avec sa raison est voulu).
- Sur le montage : transition qui **balaie à contre-sens** du mouvement, transition **sans image à fondre**, élément **parti trop tôt** après son dernier mot.
- Sur les calques, chaque texte ou carte dessiné seul : **coupé par le bord**, **l'un sur l'autre**, **illisible** sur l'image.
- `--fix` reprend **les seuls fautifs**, dans un nouveau montage (`…-repris.edl.json`), trois passes au plus, et recontrôle.

Essais : sept défauts posés dans un montage, sept trouvés et réparés ; trois montages sains, aucune faute grave.
Sur 12 vrais plans isolés, aucune fausse alerte ; sauts trouvés 10 sur 12, zooms d'un coup 10 sur 12, images répétées 10 sur 12.

**Limites** : un plan où tout bouge en tous sens, ou presque noir, ne se suit pas ; une image répétée sur un plan immobile ne se voit pas et n'est pas signalée ;
la lisibilité d'une carte plein cadre n'est pas mesurée ; les éléments autour d'une personne (décors, objets) ne sont pas regardés.

## Profils combinables (étape 5)

```bash
pnpm cutkiller auto rush.mp4 -p cinematic -o out --passage 0:12-0:20=dynamic
```

- La vidéo garde **son profil** (format, couleurs, son, sous-titres). Un passage change **les zooms, les raccords et la densité des animations**.
- `dynamic`, `shorts` et `experimental` **coupent aussi plus vite** : pauses resserrées autour des mots, plans longs refaits en cadrages alternés (1,4 s, 1,1 s, 2,5 s au plus). Aucun mot n'est rogné. Les autres gardent les coupes de la vidéo.
- Temps de la vidéo montée **sans passage** : monter une fois, regarder, puis relancer avec `--passage` ; un passage plus vif se raccourcit, ce qui suit avance. Répétable ; deux passages ne se chevauchent pas.
- Styles : `cinematic`, `dynamic`, `documentary`, `shorts`, `storytelling`, `corporate`, `experimental` (réglages dans `profiles/styles/motion.yaml`).
- Le contrôle de qualité juge chaque passage avec ses propres limites. Par le serveur MCP : champ `passages`.

**Limites** : un zoom demande un mot marqué au milieu d'un plan large (une voix plate en donne peu) ; `experimental` n'a ni déformation ni morphing ;
`documentary` ne pose pas de carte tout seul ; le profil n'active pas les animations s'il les a coupées ; sur une musique, les pauses ne sont pas resserrées (les coupes restent sur le temps) ;
un plan refait en cadrages courts laisse moins de place aux zooms animés ; le montage en musique (`montage`) n'a pas de passages.

## Particules en 3D (étape 7, avec Blender)

```bash
pnpm cutkiller particles video.mp4 --kind embers --from 4 --to 9
```

- Braises (`embers`), neige (`snow`) ou poussière (`dust`), dans une vraie profondeur : flou des proches, caméra qui avance, flou de mouvement.
- La personne est détourée : les particules lointaines passent **derrière** elle, les proches devant. Posées comme de la lumière : le noir ne change rien. Aucune particule proche ne tombe sur un visage. La poussière ne se voit que là où le plan est éclairé ; la neige tombe en traînées.
- **Blender 5.0 ou plus**, lancé à part (jamais livré avec l'outil) ; trouvé seul, ou par `CUTKILLER_BLENDER`. Carte graphique utilisée s'il y en a une :
  1 min pour 2 s en 1080p sur une RTX 4060, une dizaine de minutes pour 3 s en 720p sur 4 cœurs sans carte.
- **Elles suivent la caméra du plan** : le mouvement du décor (glissé, zoom, rotation) est lu image par image, sans compter la personne,
  et appliqué aux particules. Sur un plan qui ne bouge pas, rien ne change. `--no-follow` pour s'en passer.
- `--amount 0.5` pour en mettre moitié moins ; `-o` pour le nom du film.

**Limites** : le suivi déplace toutes les particules comme le décor (une caméra qui marche devrait faire défiler les proches plus vite) ;
un plan flou ou sans détail ne se lit pas (la commande le dit) ; elles n'éclairent pas la scène et ne se posent sur rien ; un détourage raté
(personne de dos lointaine, foule) se voit sur les particules du fond ; pas de fumée ni de simulation (l'autre moitié de l'étape, à la demande).

## Étapes proposées, une à la fois

| # | Étape | Preuve |
|---|---|---|
| 1 | **Raccords** : FAIT, voir plus haut | Six vrais plans montés avant et après, sens vérifié image par image |
| 2 | **Caméra** : FAIT, voir « Mettre un plan fixe en mouvement » | Trois plans fixes animés, regardés en grand |
| 3 | **Texte** : trajectoire, vidéo dans les lettres, transformation | Une fiche par effet, comme les 39 déjà faites |
| 4 | **Cartes et schémas** : FAIT, voir plus bas | Un passage de documentaire : carte, frise et schéma calés sur la voix |
| 5 | **Profils combinables** (un vlog cinéma avec un passage dynamique) : FAIT, voir plus haut | Une vidéo, deux styles, une identité |
| 6 | **Contrôle sur l'image rendue** : FAIT, voir plus haut | Défauts posés exprès, tous trouvés |
| 7 | **Blender** : particules (FAIT, voir plus haut), caméras 3D | Une scène calculée sur son PC |

## Pas de dossier `motion-engine/` à part

Il referait `packages/motion`, `render`, `montage`, `qa` et les workers. L'indépendance demandée se garde autrement : chaque effet est un dossier dans `effects/`, chaque analyse une tâche seule.
