# CutKiller — consignes pour Claude

1. **Lis `MEMOIRE.md` en entier avant toute chose.** Il dit ce qui existe, où, ce que l'utilisateur attend, et la suite.
2. Travaille sur ta branche `claude/…` créée depuis `main` à jour, puis fusionne dans `main` par une PR à la fin de la session.
3. Avant de finir : mets à jour `MEMOIRE.md` (§ 1 si l'outil a changé, § 6 la suite, § 7 une ligne de journal). Court, sans doublon.
4. Ne redemande jamais une clé, un fichier ou une décision déjà notés dans `MEMOIRE.md`.
5. Tests : `pnpm check && pnpm typecheck && xvfb-run -a pnpm test` (installe `espeak-ng` et `xvfb` si absents).
