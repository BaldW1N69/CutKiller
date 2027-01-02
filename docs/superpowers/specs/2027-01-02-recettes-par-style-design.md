# Recettes par style : « Tokyo » d'abord

**État : proposé le 2027-01-02, à valider par l'utilisateur. Aucun code avant son accord.**

## Pourquoi
Sa demande (02/01) : « faire des edits avec de la musique pour instagram ». Son choix : « Recettes par style ».
« Tokyo », « Voyage », « Parc » et « Nuit en Chine » ont été montés avec des scripts jetables : ils ne peuvent pas être refaits avec d'autres plans.

**Réussi si** : une seule commande, sans réglage à la main, sort un edit dans ce style avec des plans jamais vus par l'outil, et il lui donne 80/100 ou plus.

## Ce qu'il fait
```
cutkiller montage plans/* --music morceau.mp3 --recipe tokyo --title "petits mots | NOM" -p cinematic -o film.mp4
```

Déroulé visé, environ 16 s et 40 plans. Il vient de nos notes : **l'ordre exact est à relever sur l'original** (`jason_cavan`), qui n'est plus sur la machine.

| Moment | À l'écran |
|---|---|
| Ouverture | un plan de nuit, le titre en deux écritures |
| Calme | plans d'un temps ou deux ; des coins rouges se ferment sur un objet, une courbe en part, son nom se tape |
| Première rafale | plans très courts, caméra qui tremble |
| Reprise | un ou deux objets nommés, puis une fois la toile de points numérotés |
| Seconde rafale | plus serrée, sur la partie la plus forte du morceau |
| Fin | le plan le plus fort, tenu |

Partout : nuit sombre, un seul accent chaud. Aucun bruitage. Jamais deux fois le même effet de suite.

## Règles
- **Étiquettes** : 4 à 6 par edit, seulement sur un objet reconnu sûrement et suivi pendant tout le plan. Sinon le plan passe sans étiquette : un nom faux est pire que rien.
- **Noms** : trouvés tout seuls, en anglais, parmi les objets courants (voiture, moto, feu, bus, personne…). L'outil ne reconnaît pas un modèle de voiture :
  `--label "plan3.mp4=Skyline R34"` donne le vrai nom.
- **Trop peu de plans**, morceau trop court ou sans temps : un message dit quoi ajouter, avant tout calcul long.
- **Plans de jour** : écartés s'il reste assez de plans de nuit, sinon gardés avec un avertissement ; jamais assombris de force.
- Sans `--recipe`, rien ne change : « Loser », le morceau sombre et l'intro sur les percussions restent identiques.

## Approches
| | Avantage | Limite |
|---|---|---|
| **1. Un planificateur par recette**, comme `--postcards` (choisie) | prouvé sur « Himachal » ; chaque style garde son caractère | un fichier de plus par style |
| 2. Un fichier de réglages commun à tous les styles | ajouter un style sans code | un seul style connu en détail : on devinerait les réglages des autres |
| 3. Copier une vidéo de référence | le plus puissant | reconnaître les effets d'une vidéo reste peu fiable |

Il a choisi les recettes plutôt que 3 et « mes plans d'abord ». Entre 1 et 2, c'est mon choix.

## Construction
- `packages/montage/src/tokyo.ts` : le déroulé (temps, rafales, plans choisis), sur le modèle de `postcards.ts`.
- `packages/montage/src/build.ts` : pose les graphismes `tracker` et `label`, le filtre `handheld` et le style `night-blue`, qui existent déjà.
- `packages/cli/src/montage.ts` : `--recipe`, `--label` ; objets trouvés par RT-DETR (`follow.py`, qui nomme déjà les objets), chemins par `track`.
- `--postcards` reste ; `--recipe himachal` en devient un autre nom.

## Hors de ce lot
Les trois autres styles, la copie d'une référence, la reconnaissance des modèles de voiture, toute interface.

## Étapes
1. Relever l'original image par image, refaire **4 s** et les lui montrer.
2. Le déroulé complet, avec ses tests.
3. Étiquettes automatiques.
4. Deux essais sur des plans libres différents, un horizontal et un vertical, côte à côte avec l'original.
5. Son avis ; puis « Voyage ».

## Risques
- Petits objets de nuit : la reconnaissance peut en manquer. À mesurer sur dix plans à l'étape 1 ; si moins de la moitié a une étiquette juste, en parler avant de continuer.
- Plans libres sans flammes ni voitures de course : l'edit aura la structure du modèle, pas sa force. Ses plans restent nécessaires.
