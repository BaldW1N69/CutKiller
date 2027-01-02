# Les objets d'un plan : les allumer, les faire arriver seuls, les suivre

Trois effets vus dans ses modèles du 28/12, à la demande seulement (l'outil n'en pose jamais de lui-même).

## `cutkiller parts demande.json -o film.mp4`

Fabrique un film où chaque objet montré du doigt est détouré (SAM 2.1, licence Apache-2.0) puis allumé en blanc, posé seul sur le plan d'avant,
ou laissé en place quand il bouge. Ce film se monte ensuite comme un plan ordinaire.

```json
{
  "path": "lanternes.mp4", "in": 1, "frames": 28, "fps": 24, "size": [1920, 1080],
  "under": { "path": "manege.mp4", "in": 2.9 }, "whole": 12,
  "parts": [
    { "at": [0.11, 0.33], "from": 0, "to": 12, "near": 0.22, "white": 3, "fade": 3 },
    { "at": [0.28, 0.31], "from": 3, "to": 12, "near": 0.22, "white": 3, "fade": 3 }
  ]
}
```

| Champ | Ce qu'il fait |
|---|---|
| `at` | un point sur l'objet, à l'image `from` (fractions de l'image) |
| `from`, `to` | images où il est traité |
| `box`, `near`, `pick` | l'aider à trouver : un cadre autour ; la part de l'image à regarder de près (petit objet : 0,1 à 0,2) ; 0 pour la plus petite lecture, 2 pour la plus grande |
| `white`, `fade` | images où il est blanc, puis où sa couleur revient |
| `scale`, `settle` | il arrive plus grand, puis prend sa taille |
| `keep`, `wait` | sa pose reste là où elle était ; elle ne se voit qu'après tant d'images |
| `under`, `whole` | le plan d'avant, sur lequel les objets arrivent seuls ; à l'image `whole`, tout leur décor |
| `dim`, `centre` | assombrir le reste pendant l'éclat ; milieu du cadrage quand la forme de l'image change |

Durée : environ une seconde par objet et par image sur processeur, sans autre calcul en même temps. Un objet qui se perd plus de trois images
de suite arrête la fabrication avec son numéro : le montrer sur moins d'images, ou donner `box`.

## `cutkiller track demande.json`

Suit des points (`{ path, in, frames, fps, at: [[x, y]…] }`) et rend leur chemin, avec la part d'images où chacun a vraiment été retrouvé.

## Trois graphismes de l'EDL

- `label` : un texte posé où l'on veut (`letters` : `sans`, `heavy`, `poster`, `serif`, `italic`, `display`, `script`), en colonne avec `vertical`,
  lettre après lettre avec `typedFrames` (dans le désordre avec `scattered`), chacune découpée en bandes qui se rejoignent avec `slicedFrames`. Les caractères chinois et japonais sont ceux de la police de l'ordinateur.
- `tracker` : `tag` (des coins rouges qui se referment sur une chose, une courbe en pointillés ou un trait `drop` qui en part, puis son nom tapé lettre
  après lettre, avec `below`, `number`), `link` (une courbe entre deux choses), `frame` (les coins seuls ; `full` : un cadre entier balayé d'une barre), `web`
  (des carrés numérotés reliés entre eux, comme la vue d'une machine). `delay` les fait venir l'un après l'autre. Les chemins viennent de `track` : `at` pour
  des points donnés (leur `size` suit la chose qui s'éloigne), `find` pour en trouver tout seul.
- `viewfinder` : les lignes d'un viseur ou d'une grille (`cells`, `corners`, `crosses`, `dots`), dans toute l'image ou dans une case (`box`).

Une mosaïque où chaque case est un petit montage : une piste vidéo par case, chaque plan avec le même `box`.
