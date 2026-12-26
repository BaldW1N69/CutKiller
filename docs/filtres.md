# Filtres d'image et de personne

18 filtres, posés seulement à la demande : sur un fichier fini, ou dans un montage (sous les sous-titres et les titres, qui restent nets).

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
- **Personne** (détourée toute seule) : `sticker` autocollant, `outline` trait lumineux, `aura` halo qui ondule, `color-pop` elle en couleurs et le
  reste en noir et blanc, `portrait` décor flou, `clones` doubles colorés, `silhouette` ombre sur couleur.
- **Deux couleurs réglables** : `neon`, `duotone`, `sticker`, `outline`, `aura`, `clones`, `silhouette`.

Les styles de couleur d'une vidéo entière (film, noir, néon 80…) sont ailleurs : `--look`.

## Limites

- Une main très rapide ou tout près de l'objectif est mal détourée : placer les filtres de personne sur un geste calme.
- Il faut OpenGL ; sous Linux sans écran, lancer avec `xvfb-run -a`.
- Un filtre ne se superpose pas à un autre, ni à un décor (`docs/decors.md`) quand il a besoin de la personne.
- Ajouter un filtre : son nom dans `packages/core/src/edl.ts`, son dessin dans `packages/render/src/filters.ts`.
