# Scènes 3D pilotées par les mots — design

> Statut : **validé par l'utilisateur le 2026-12-26**. Plan : `docs/superpowers/plans/2026-12-26-scenes-par-les-mots.md`.

**Intention.** La personne parle ; chaque choc de la scène 3D tombe pile sur le mot choisi, au niveau du cadeau et de la voiture déjà validés.

**Exemple.** « J'ai reçu un *colis* » : la boîte touche le sol. « *Dedans*… » : elle tremble. « …mon *premier*… » : elle s'ouvre, la personne en
jaillit. « …*CLIENT* ! » : le mot sort sur son ressort.

## Approches

1. **Scènes réglables (retenue)** : les quatre scènes existantes, avec mots, objet, images et texte au choix.
2. Briques à assembler : risque d'« objets posés », déjà refusé.
3. Sur mesure à chaque vidéo : le plus long.

## Décidé

- Claude propose la phrase, la scène et les mots ; rien n'est posé sans l'accord de l'utilisateur.
- L'objet part avant le mot et frappe dessus. La chute garde sa vitesse, seules les attentes s'allongent. Phrase trop courte : le dire, ne pas bâcler.
- La personne : une prise continue, lèvres calées sur la voix.
- Pas de sous-titre quand le mot est en 3D. Un simple woosh, aux moments forts seulement.
- Un brouillon d'abord, pour juger le calage ; le calcul final ensuite.
- Cadeau d'abord, sur un rush libre où quelqu'un parle ; après son avis : voiture, calendrier, imprimante. Horizontal d'abord, puis vertical.
- Une phrase à lui remplace l'exemple. Son Blender, sur son PC, sert au calcul s'il réserve un dossier au projet : aucun autre n'est ouvert.

## Pas maintenant

Intégration à la commande et au MCP de CutKiller ; format vertical ; les trois autres scènes. Blender reste un outil externe, jamais livré.

## À la charge du constructeur

Durées minimales entre deux chocs, forme du fichier des temps, modèle de détourage du brouillon.
