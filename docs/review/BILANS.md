# Bilans : ce qu'on apprend de chaque réalisation

Mode d'emploi : `CLAUDE.md`, « Bilan à chaque réalisation ». Les défauts d'un montage vont dans `CORRECTIONS.md`, la méthode ici.

## Règles en vigueur (10 au plus)

1. Montrer un rendu à l'utilisateur toutes les 2 à 3 tâches : c'est lui qui juge, pas la note.
2. Regarder une vraie vidéo dès le premier dessin, à la taille d'un téléphone, avant de polir le code.
3. Un agent à la fois, neuf à chaque tâche, consigne d'une page ; jamais relancé avec un long historique.
4. Une relecture et un tour de correction par tâche ; ne bloque que ce qui se voit ou fait perdre du travail, le reste est noté pour plus tard.
5. Modèle le moins coûteux par défaut, le plus capable seulement pour un vrai jugement.
6. Vérifier la branche principale au début de chaque journée : d'autres sessions y fusionnent.
7. Une nouvelle règle automatique ne doit jamais faire moins bien que l'ancienne version sur la même vidéo : rejouer le placement (1 s) avant de rendre.
8. Quand l'utilisateur envoie une banque ou des modèles, tout analyser, même ce qui semble hors sujet, puis proposer un choix à voir ou à écouter.
9. Avant de dire « terminé » pour ce qui se voit : planche image par image à côté des modèles de l'utilisateur, un verdict par critère.

## Bilans (le plus récent en haut)

| Date | Réalisation | Conforme à la demande ? | Mieux ou plus vite | Avec moins | Structure retenue |
|---|---|---|---|---|---|
| 2026-12-23 | Montages « Loser » et Starship sur ses musiques, sans bruitage | Oui sur les mesures et les planches : zéro bruitage, décollage calé sur l'explosion du morceau. Avis de l'utilisateur attendu | Essayer ses vraies musiques plus tôt : l'extrait ratait la montée sur 5 morceaux sur 8, corrigé | Chercher d'abord à la source (NASA) : Wikimedia bloque les téléchargements automatiques, 15 min perdues | Demander le récit à Claude (déroulé écrit à la main) et laisser l'outil caler |
| 2026-12-23 | Montage en musique terminé (tâches 9 à 13), rythme selon le type de musique | Oui sur les mesures et les planches : cordes = 9 changements de plan dont 3 fondus, guitare folk = 20, batterie = 40, sur les mêmes plans ; « Rythme validé » dit l'utilisateur. Le genre n'est pas reconnu, seulement mesuré | Essayer tout de suite sur six vraies musiques : elles ont montré trois défauts que 300 cas au hasard ne voyaient pas (retour aux plans simples, même passage servi deux fois, souffles inaudibles) | Planifier sans rendre (5 s) pour juger un déroulé ; ne rendre qu'une fois le code figé : 5 rendus jetés faute de l'avoir fait | Rejouer le planificateur sur les analyses gardées (432 déroulés en 1 min), puis un seul lot de rendus |
| 2026-12-23 | Montage en musique, premiers montages complets (tâches 1 à 8 sur 13) | En partie : l'outil choisit seul un déroulé qui raconte (pas de tir, équipage, décollage, Terre), coupes calées, aucun flash ; avis de l'utilisateur attendu, pas encore de bruitages ni de teinte commune | Rendre dès la première version : la planche a montré en une fois cinq défauts que les tests ne voyaient pas (tête coupée par les bandes noires, saut de couleur, ouverture faible) | Tâches 5 à 8 faites sans agent : moins cher et plus rapide que les tâches 1, 3 et 4 déléguées | 300 cas au hasard pour la validité, un vrai rendu pour le goût |
| 2026-12-23 | Polices accordées, sous-titres sans répétition, verdict et plan du motion design | En partie : il a vu lui-même trois polices sur un écran et un sous-titre qui répétait le titre ; corrigé. Le niveau pro n'est pas atteint : plan à valider | Comparer aux modèles aurait montré « la diapositive » dès le premier dessin, avant 12 tâches | Maquette à la main d'un seul moment avant tout code ; l'agent des polices a dépassé son budget (300k au lieu de 100k) : tâche à couper en deux | Planche côte à côte, maquette, plan, puis code |
| 2026-12-23 | Bruitages : moments forts, vrais sons, dossier personnel | En partie : 15 sons ramenés à 6, tous calés ; jugement à l'oreille de l'utilisateur attendu. Première sélection trop étroite : une soixantaine de ses fichiers mesurés d'après leur nom, il voulait tout passer au crible | Mesurer toute la banque d'un coup (602 sons en 1 min) avant de trier ; mesurer aussi le volume contre la voix : c'était un vrai défaut, invisible dans la note | Ne refaire que le son d'un montage : 13 s contre 4 min de rendu | Règle 8 |
| 2026-12-23 | Motion design, fin : avant/après du Short Hurley | Oui, « Après est mieux » dit l'utilisateur, avec les animations choisies par Claude. Le mode automatique, lui, faisait moins bien que l'ancienne version ; corrigé avant de finir | Comparer à l'ancienne version sur la même vidéo dès qu'une règle de placement change : deux règles justes sur le papier avaient supprimé un titre | Rejouer le placement sur un montage enregistré prend 1 s, contre 5 min pour un rendu complet : chercher ainsi, ne rendre qu'une fois à la fin | Règle 7 |
| 2026-12-23 | Motion design, étape intermédiaire (11 tâches sur 12) | En partie : tout fonctionne, mais aucune vidéo finie n'a été montrée ; le premier vrai rendu a révélé en fin de parcours un écran vide et des textes trop petits, que 1 119 tests ne voyaient pas | Rendre le Short Hurley dès les premiers dessins | 4 agents gardés trop longtemps ont pris environ 36 % de la consommation, 25 relectures 16 % | Règles 1 à 6 |
