# CutKiller — consignes pour Claude

1. **Lis `MEMOIRE.md` en entier avant toute chose**, puis le fichier de ton sujet (sa table en tête le donne). Il dit ce qui existe, où, ce que l'utilisateur attend, et la suite.
2. Travaille sur ta branche `claude/…` créée depuis `main` à jour, puis fusionne dans `main` par une PR à la fin de la session.
3. Avant de finir : mets à jour `MEMOIRE.md` (§ 1 si l'outil a changé, § 6 la suite, § 7 une ligne de journal, § 4 une décision de lui).
   20 Ko au plus, contrôlé par un test : le détail et ses mots exacts vont dans `docs/memoire/`.
4. Ne redemande jamais une clé, un fichier ou une décision déjà notés dans `MEMOIRE.md` ou `docs/memoire/`.
5. Tests : `pnpm check && pnpm typecheck && xvfb-run -a pnpm test` (installe `espeak-ng` et `xvfb` si absents).

## Bilan à chaque réalisation (demandé par l'utilisateur le 2026-12-23)

**Cadrer d'abord** (demandé par l'utilisateur le 2026-12-23) : quand un choix de goût, de périmètre ou de priorité n'est pas clair, lui poser les
questions **avant** de démarrer, groupées (4 au plus), avec un exemple à regarder ou à écouter si possible et une option conseillée. Pas de question
dont la réponse est déjà dans `MEMOIRE.md` ou se vérifie dans le code.

**Avant**, en 3 lignes : la demande avec ses mots ; la preuve visible que ce sera réussi ; la structure la plus légère qui suffit
(qui fait quoi, combien d'étapes, quand montrer un résultat). Lis d'abord les règles de `docs/review/BILANS.md`.

**Après**, avant d'annoncer que c'est fini :
1. Est-ce que le résultat correspond à la demande ? Juger sur le résultat (vidéo regardée, commande lancée), pas sur la note ni les tests seuls.
2. Si non : qu'est-ce qui aurait mieux marché ? Corriger, ou le dire.
3. Si oui : comment faire mieux, plus vite ?
4. Comment obtenir le même résultat avec moins (tokens, étapes, code) ?
5. Quelle structure adopter la prochaine fois ?

6. **Une note sur 100 par réalisation** (demandé par l'utilisateur le 2026-12-26), détaillée par critère, avec ce qui la fait baisser et comment gagner des points :
   calage sur les mots 20, intégration de la personne ou qualité du dessin 20, mise en scène 20, lisibilité 15, finition de l'image 15, son 10.
   Note donnée sur des images en grand ; ce qui n'est pas mesuré est dit. C'est mon avis : le sien prime.

Noter la réponse dans `docs/review/BILANS.md` : une ligne par réalisation. Une leçon qui se répète devient une règle ; 10 règles au plus,
une nouvelle en remplace une. Le bilan prend quelques minutes, jamais un agent. Pas de bilan pour une simple réponse ou une retouche.
