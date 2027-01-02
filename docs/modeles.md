# Modèles de motion design

14 modèles, choisis par les règles ou par Claude (`motion_brief`, puis `place_motion`). Leurs champs dans l'EDL : `docs/EDL.md`. Rien ne s'affiche qui ne soit dit.

| Modèle | Ce qu'il montre |
|---|---|
| `swap` | une phrase dont un mot change |
| `annotate` | une phrase, ses mots clés entourés à la main et une note à côté |
| `chart` | deux à six valeurs comparées, en barres ou en courbe |
| `ring` | une part d'un tout |
| `checklist` | des étapes, cochées quand elles sont dites |
| `quote` | les mots de quelqu'un, et son nom |
| `lower-third` | qui est à l'écran |
| `headline` | le titre d'un chapitre |
| `curve` | quelques mots posés sur une courbe : un arc, une vague, un cercle qui tourne |
| `window` | la vidéo vue à travers un ou deux mots géants, qui s'ouvrent ensuite sur elle ; jamais sur un visage |
| `morph` | un mot dont les lettres deviennent celles du suivant |
| `map` | un globe qui tourne jusqu'à chaque lieu quand il est dit, et le trajet de l'un à l'autre |
| `timeline` | des dates le long d'une ligne, écartées comme dans le temps |
| `diagram` | ce qui mène à quoi : une chaîne, ou un cercle qui se referme |

Les voir tous : `pnpm tsx fixtures/motion-board.ts --out out/planche --no-film`.

## Ajouter ou changer un modèle

Un dossier, `effects/motion/<nom>/`, avec deux fichiers :
- `card.ts`, la fiche : ses champs et leurs limites, ce que Claude en lit (`use`, en anglais) et un exemple ; ce qu'il montre (`shown`), ce qui arrive à l'écran l'un
  après l'autre (`steps`), ce qui doit avoir été dit (`check`), ses sons, la place qu'il lui faut (`room`), et ses cas particuliers. Tout est décrit dans
  `packages/core/src/card.ts`.
- `draw.ts`, le dessin : `draw(scene)`, avec les outils de `effects/motion/kit.ts` (lettres, traits, cartes, élans).

Puis une ligne dans `effects/motion/cards.ts` et une dans `draws.ts` : la vérification des types refuse l'une sans l'autre. `pnpm schema` met le schéma à jour, et une
ligne dans ce fichier : un test le vérifie. L'EDL, le placement, le contrôle, le dessin et les outils de Claude suivent seuls. Un dessin modifié est refait au rendu suivant.
