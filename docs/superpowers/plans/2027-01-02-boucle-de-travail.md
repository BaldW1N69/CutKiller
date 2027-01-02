# Boucle de travail plus rapide (2027-01-02)

Demande : « lance un plan d'optimisation du repo », puis son choix : « **Boucle de travail** ».
**But :** moins d'attente à chaque envoi, moins de lecture au début de chaque session, un seul `main` à jour.
**Réussi si**, mesuré avant et après :

| | Avant | Cible |
|---|---|---|
| Contrôle GitHub complet (`ci.yml`) | 25 min (essai 53287579003) | 12 min au plus ; environ 9 attendues |
| `MEMOIRE.md`, lu en entier à chaque session | 68 Ko dans `main`, 84 Ko dans la PR 27 | 20 Ko au plus |
| Travail fini hors de `main` | PR 27, 20 666 lignes | 0 |
| PR ouvertes abandonnées | 9 | 0 |

**Résultat, le 2027-01-02** (validé par lui : « Valider tout le plan ») : contrôle à **12 min** au premier essai complet (53296450781) ; `MEMOIRE.md` à **14 Ko** ; PR 27 fusionnée ;
PR 2 à 10 fermées, branches gardées. 1 781 tests avant, les mêmes après, plus deux nouveaux. Trouvé en route :
- Les vidéos de test étaient refaites à chaque envoi (80 s) : gardées en cache.
- Sans historique, Vitest lance d'abord les plus **gros** fichiers : les fichiers coupés, courts à lire et longs à exécuter, partaient en dernier (8 min 20 au lieu de 5 min 20
  simulées). Ils partent en premier (`vitest.config.ts`, `LONGEST`) ; durée suivante notée dans la PR 28.
- La démo tourne avec `python`, mieux équilibré qu'avec `rest`. Un cinquième fichier, `commandes.md`, garde le détail des commandes.

**Interdit :** supprimer, sauter ou alléger un test ; perdre une de ses décisions ou de ses citations ; toucher aux images produites.
**Hors du plan :** vitesse de rendu (lot 3 du 27/12) et qualité des vidéos (« Partir de ma vidéo », la suite juste après).

## Ce que les mesures montrent

- L'étape des tests dure 16 min, dont **15 min 37 pour un seul fichier**, `packages/render/test/motion.test.ts`. Vitest répartit les fichiers sur les
  cœurs, jamais l'intérieur d'un fichier : ajouter des machines sans le couper ne gagne rien.
- Ensuite viennent `cli.test.ts` (8 min 44, cinq tests indépendants) et `studio.test.ts` (3 min 48, un seul test).
- `setup-uv` passe **2 min 04** à fouiller `node_modules` pour retrouver deux fichiers de `workers/`.
- Les tests Python (2 min 17) et la démo (1 min 18) attendent leur tour au lieu de tourner à côté.

## Approches

| | Idée | Verdict |
|---|---|---|
| **1. Couper et répartir** | Gros fichiers découpés, trois machines en parallèle | **Retenue** : mêmes tests, aucun code du moteur touché |
| 2. Accélérer le dessin des textes | Mémoriser la largeur des textes (75 % du temps des tests les plus lents) | Écartée après essai : 69,6 → 51,8 s, soit 26 %, pour un changement du moteur |
| 3. Suite complète sur `main` seulement | Tests courts sur les PR | Écartée : les erreurs se verraient après la fusion |

Le dépôt est public : les machines GitHub supplémentaires sont gratuites.

## Étapes

### 1. Fusionner la PR 27 (avec son accord)
Elle passe d'abord : elle modifie `motion.test.ts`, `MEMOIRE.md` et la CI. Une autre session y travaille encore.
- [x] Sa session n'a plus rien à envoyer ; son dernier contrôle est vert (`success`, pas `cancelled`) ; toujours sans conflit avec `main`.
- [x] La sortir de l'état brouillon, la fusionner, vérifier que `main` est vert, repartir de `main`.

### 2. CI : 25 → environ 9 min
**Fichiers :** `.github/workflows/ci.yml`, `platforms.yml`, `packages/render/test/motion*.test.ts`, `packages/cli/test/cli*.test.ts`.
- [x] `cache-dependency-glob: workers/uv.lock` pour `setup-uv`, dans les deux fichiers de CI.
- [x] `motion.test.ts` → cinq fichiers et un fichier d'outils communs (`motion-kit.ts`) : petites boîtes (483 s) en deux, vertical (167 s), horizontal (155 s), le reste.
- [x] `cli.test.ts` → un fichier pour chacun des trois longs montages, un pour les deux tests courts.
- [x] Trois tâches en parallèle : `render` (`packages/render`) ; `reste` (tout **sauf** `packages/render`, puis la démo) ; `python` (tests Python, audit, lint, types, schémas).
  « Tout sauf » : un nouveau paquet est testé sans que personne n'ait à y penser.
- [x] Une tâche finale `test` réussit seulement si les trois réussissent : même nom qu'aujourd'hui.
- [x] **Preuve :** la liste des noms de tests est la même avant et après (1 781 aujourd'hui, TypeScript) ; 227 tests Python ; durée relevée sur deux envois.

Simulé avec les durées réelles, sur 4 cœurs : `render` 6,2 min et `reste` 5,3 min de tests, plus environ 2 min 30 de préparation, et la démo pour `reste`.

### 3. Mémoire : 84 → 20 Ko au plus
Rien n'est effacé : le détail est **déplacé mot pour mot**, et lu seulement quand le sujet vient.

| Fichier | Contenu | Lu |
|---|---|---|
| `MEMOIRE.md` | Règles, commandes (une ligne chacune), clés, sa barre de qualité, décisions en vigueur, 10 prochaines étapes, 5 dernières lignes de journal | Toujours |
| `docs/memoire/decisions.md` | Ses réponses et ses avis, avec ses mots, par sujet (titres, sons, couleurs, musique, 3D…) | Avant de toucher au sujet |
| `docs/memoire/references.md` | Vidéos déjà analysées | Avant d'analyser une vidéo |
| `docs/memoire/outils.md` | Outils évalués, retenus ou écartés, anciennes branches | Avant d'ajouter un outil |
| `docs/memoire/journal.md` | Journal complet | Au besoin |

- [x] Chaque ligne déplacée se retrouve dans un des cinq fichiers, vérifié par script ; ce qui est résumé garde son original.
- [x] En tête de `MEMOIRE.md` : « sujet → fichier à lire », pour ne jamais redemander une décision déjà prise.
- [x] Un test refuse un `MEMOIRE.md` de plus de 20 Ko : sans lui, il regrossira (68 → 84 Ko en cinq jours).
- [x] `CLAUDE.md`, règles 1 et 3 : lire `MEMOIRE.md` **et le fichier du sujet** ; écrire le détail dans `docs/memoire/`.

### 4. Vieilles PR (avec son accord)
- [x] Fermer les PR 2 à 10, sans commentaire. **Les branches restent** : `MEMOIRE.md` y renvoie comme archives.

### 5. Finir
- [x] `pnpm check`, `typecheck`, tests ; mesures avant et après notées ici ; bilan dans `BILANS.md` ; une ligne de journal ; PR.

## Risques

| Risque | Parade |
|---|---|
| Un test oublié par le découpage | Comparaison des listes de noms, étape 2 |
| Une décision à lui perdue de vue | Table « sujet → fichier » en tête ; les décisions en vigueur restent dans `MEMOIRE.md` |
| L'autre session envoie pendant la fusion | On attend sa fin ; rien n'est envoyé sur sa branche |
| La machine GitHub plus lente un jour | Cible fixée à 12 min, pas à 9 |

**À faire par lui, une fois :** lancer ses sessions sur l'environnement « CutKiller » plutôt que « Default ». Celui-ci n'a aucun script
d'installation : tout y est à réinstaller, et l'outil CutKiller de Claude n'a pas démarré aujourd'hui.
