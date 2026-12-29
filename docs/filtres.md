# Filtres d'image et de personne

31 filtres, posés seulement à la demande : sur un fichier fini, ou dans un montage (sous les sous-titres et les titres, qui restent nets).

## Commandes

| Besoin | Commande | En conversation |
|---|---|---|
| Voir tous les filtres sur mon image | `cutkiller filter video.mp4 --at 12` : planche `video-filtres.png` | |
| Filtrer une image ou une vidéo | `cutkiller filter video.mp4 --with comic@2.3-4.1 --with sticker@4.1-5 -o sortie.mp4` | |
| Filtrer un moment d'un montage | `cutkiller filter edit.edl.json --with comic:person@2.3-4.1`, puis `render` | `place_filters` |

Une demande s'écrit `filtre[:person|background][@début-fin][%force][=#couleur,#couleur]`, temps en secondes :
`vhs:background@3-5%60`, `duotone=#101040,#FFCC55`. Sur un montage, chaque appel remplace les filtres du précédent ;
sans `--with`, il les retire.

## Filtres

- **Image** (`:person` pour la personne seule, `:background` pour son décor) : `comic` bande dessinée, `paint` peinture, `sketch` crayon,
  `print` affiche imprimée, `pixel` jeu rétro, `vhs` cassette, `neon` contours lumineux, `duotone` deux encres, `thermal` caméra thermique,
  `prism` franges de couleur, `dream` lumière douce.
- **Image, vus dans les vidéos de référence** : `negative` négatif sur papier crème, `red` rouge et noir, `ink` noir et blanc sans gris, `accent` seules
  les lumières chaudes gardent leur couleur, `soft-edges` bords flous et sombres.
- **Sur un coup** (frappent à leur arrivée, puis retombent ; les faire commencer sur le temps) : `burst` image brûlée, `rays` rayons, `shake` secousse.
- **Sur toute leur durée** : `bars-open` bandes noires qui s'ouvrent, `bars-close` qui se ferment jusqu'au noir, `lights-on` lumières qui s'allument une à une,
  `handheld` caméra à l'épaule : le plan flotte sans s'arrêter.
- **Personne** (détourée toute seule) : `sticker` autocollant, `outline` trait lumineux, `aura` halo qui ondule, `color-pop` elle en couleurs et le
  reste en noir et blanc, `portrait` décor flou, `clones` doubles colorés, `silhouette` ombre sur couleur, `person-flash`
  elle devient blanche sur le coup, puis revient.
- **Deux couleurs réglables** : `red`, `person-flash`, `neon`, `duotone`, `sticker`, `outline`, `aura`, `clones`, `silhouette`.

Les styles de couleur d'une vidéo entière (film, noir, néon 80…) sont ailleurs : `--look`.

## Limites

- Une main très rapide ou tout près de l'objectif est mal détourée : placer les filtres de personne sur un geste calme.
- Il faut OpenGL, installé avec CutKiller (`doctor` le vérifie).
- Un filtre ne se superpose pas à un autre, ni à un décor (`docs/decors.md`) quand il a besoin de la personne.
- Dans une foule ou une scène très sombre, le détourage bave : `person-flash` et `silhouette` le montrent plus que les autres.

## Ajouter un filtre

Un dossier suffit, `effects/filter/<nom>/` ; la commande, la planche, l'EDL et les outils de Claude le trouvent seuls (`pnpm schema` met le schéma à jour).
- `effect.json` : `title` (ce qu'il fait) ; au besoin `person` (il lui faut la personne), `colours` (ses deux couleurs), `still` (la seconde qui le montre le mieux
  sur une image fixe).
- `shader.glsl` : `vec3 drawn(vec2 p, vec3 c, float m)`, la couleur au point `p` (`c` : celle du plan, `m` : 1 sur la personne). À disposition : `time`, `age`
  (secondes depuis son arrivée), `life` (0 à 1 sur sa durée), `one` et `two` (ses couleurs), `at`, `who`, `luma`, `noise`, `soft`, `near`, `line`…
  (`packages/render/src/filters.ts`).
- Une ligne dans ce fichier : un test le vérifie.
