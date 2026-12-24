# Motion design : du « correct » au niveau des modèles

**Statut : lancé par l'utilisateur le 2026-12-24 (« Lancer le motion design ») ; tâches 1 à 4 d'abord, puis son avis.** Demande du 2026-12-23 : dire franchement si le niveau est pro, sinon un plan pour atteindre
celui de ses vidéos (§ 3 de `MEMOIRE.md`, `docs/research/references-montage-musical.md`).

**But :** un Short parlé dont les titres font partie du plan filmé, au lieu de l'interrompre.

## Verdict (planches image par image, Short Hurley contre 6 de ses modèles)

| Critère | Ses modèles | Nous le 23/12 | Niveau |
|---|---|---|---|
| Texte calé sur la voix | Au mot ou au temps | Au mot | Bon |
| Titre dans l'image | L'image vit derrière, le sujet passe devant ou à côté | Plan caché par un fond flou sombre : une diapositive | Amateur |
| Une seule famille visuelle | Deux polices accordées, partout | Trois polices, sous-titre qui répète le titre | Amateur (corrigé, voir tâche 0) |
| Taille et hiérarchie | Un mot énorme, le reste minuscule | Tailles proches, petites, centrées | Faible |
| Mouvement | Flou de vitesse, dérive lente pendant la tenue, sortie liée à la coupe | Entrée propre, puis image figée 2 à 3 s | Faible |
| Variété | Une idée par moment | Même volet jaune et même fond pour les trois animations | Faible |
| Profondeur, détourage | Texte derrière la personne, décor qui change | Rien | Absent |

En bref : l'exécution est propre, la mise en scène est débutante.

## Preuve faite avant ce plan
Maquette du moment « Selected to fly » : personne détourée par **MODNet** (Apache-2.0, 25 Mo, moins d'une seconde par image sur 3 cœurs, sans carte
graphique), « Selected » derrière la tête, « to fly » devant, fond vivant, sous-titres dans les deux polices du titre. Réglée **à la main** pour ce
plan : le travail est de la rendre automatique et sûre. Contour parfois liseré sur fond clair : comparer BiRefNet_lite (MIT) à la tâche 1.

## Règles communes
- Le plan filmé reste visible. Le fond flou plein cadre devient le dernier recours.
- Deux polices par vidéo (le look), sous-titres compris. Un mot n'est jamais écrit deux fois en même temps.
- Yeux et bouche jamais couverts. Un mot en partie caché reste lisible : 25 % de sa surface cachée au plus.
- Pas de détourage possible (modèle absent, contour douteux, personne trop grande) : mise en page sans profondeur, jamais d'erreur.
- Un moment fort sur trois au plus en profondeur ; jamais deux fois de suite la même entrée.
- Sans thème, `--no-motion` ou ancien montage : rendu identique à aujourd'hui.

## Tâches (par impact)
- [x] **0. Coordination** : quatre paires de polices, sous-titres de la même famille ; un sous-titre qui répète l'animation à moitié ou plus disparaît.
- [x] **1. Détourage** : worker `matte` (images → transparence, lissée dans le temps), modèle téléchargé une fois, révision et empreinte fixées, résultat
  en cache par passage. Test : contour stable (écart moyen entre images voisines) et personne entière sur 3 rushs, dont un contre-jour. **Planche envoyée.**
- [x] **2. Titre en profondeur** : mise en page `depth` de `headline` et `title`. Mesure la tête, descend le cadre pour faire de la place, mot fort derrière,
  suite devant, sous les lèvres. Refuse si moins de 75 % du mot reste visible. **Vidéo envoyée, avant/après sur 3 rushs.**
- [x] **3. Sous-titres à deux voix** : apparition mot à mot ; le mot fort de la phrase (accentuation déjà mesurée) dans la police du titre ; ombre douce au
  lieu du contour épais, contour gardé si le contraste mesuré ne suffit pas.
- [x] **4. Fin de la diapositive** : `swap`, `checklist`, `quote`, `number`, `chart` posés dans le plan (personne décalée et cadre élargi, ou bande basse) ;
  trois entrées au choix, sortie qui part dans le sens de la coupe suivante. **Vidéo envoyée.**
- [x] **5. Mouvement** : flou de vitesse sur lettres et cadre, dérive lente pendant la tenue, courbes communes au texte et à la caméra.
- [x] **6. Révélations** : trait dessiné à la main d'où sort le titre, titre qui tient par-dessus plusieurs plans. **Mot rempli par une image : écarté** après essai avec les vraies illustrations (lettres trop fines : l'image brute camoufle le mot, éclaircie elle ne donne que du gris) ; à reprendre avec une police épaisse.
- [x] **7. Garde-fous** : contrôle qualité qui refuse visage couvert, mot illisible, trois polices, entrée répétée, animation figée plus de 1,5 s (rendu impossible par la dérive lente, vérifié par un test du rendu plutôt que par la note).
- [x] **8. Verdict** (2026-12-24) : trois Shorts et une version large, regardés image par image à côté des modèles. **Avis de l'utilisateur attendu.**

  | Critère | Le 24/12 | Niveau |
  |---|---|---|
  | Texte calé sur la voix | Au mot | Bon |
  | Titre dans l'image | Oui si la personne a de la place ; **aucun titre dans les deux Shorts français**, visage plein cadre | Bon / absent |
  | Une seule famille visuelle | Titres et sous-titres accordés, contrôlé | Bon |
  | Taille et hiérarchie | « Selected » énorme ; mots qui changent et listes encore petits ; lettres fines, celles des modèles sont très épaisses | Moyen |
  | Mouvement | Flou de vitesse, dérive, sortie sur la coupe | Bon |
  | Variété | Quatre entrées qui alternent, mais même jaune et même fond assombri | Moyen |
  | Profondeur, détourage | Personne devant le titre | Bon |
  | Couleurs et lisibilité | Jaune et blanc sur fond clair : se lit mal ; sous-titre sur un écusson brodé aussi | Faible |
- [x] **8 bis. Très gros plans** : image entière un peu plus petite (1080 × 1215 environ), titre au-dessus, comme les vidéos 4:3 des modèles. Maquette envoyée.
  Le visage y est aussi bien mieux cadré. Au passage : juger la place avant de détourer (152 s perdues sur le deuxième Short français). Ce cadrage réglerait
  aussi le sous-titre posé sur le front (un plan du deuxième Short français). Mot de liaison mis en valeur à tort : « Lors ».

### Ajoutés par l'utilisateur le 2026-12-24, après la tâche 4
Ses mots : « un module pour des animations 3D et un module pour le choix des couleurs que tu utilises pour le thème de ton edit ».
Questions groupées, avec exemples à regarder, **avant** de coder.
- [x] **0 bis. Police des sous-titres** (le 24/12 : « c'est crispant » sur le Geist gras) : planche de 5 polices envoyée, il a choisi A, Instrument Sans.
- [x] **9. Couleurs de l'edit** : une palette par vidéo, tirée des images (couleurs dominantes, peau exclue) et du ton, au lieu du jaune unique d'aujourd'hui ;
  imposable par lui, comme les polices ; textes toujours lisibles (4,5:1). Proposition à lui montrer : trois palettes sur le même Short.
- [x] **10. Animations 3D** : les quatre qu'il a choisis (écrans flottants, titre en volume, objet, caméra dans le plan), matière satinée, moments forts
  seulement. Three.js sur headless-gl, sans carte graphique.

Hors de ce plan : écrans en 3D accrochés à la caméra (chantier 7), étalonnage par zones (chantier 5), mosaïques en musique (chantier 2, qui
réutilise les tâches 1 et 6).

## Exécution
Règles de `docs/review/BILANS.md`. Sans agent, comme les tâches 5 à 13 du montage en musique ; une relecture, un tour de correction. Tâches 1 à 4 d'abord : elles font
l'essentiel de l'écart visible.
