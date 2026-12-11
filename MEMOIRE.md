# MEMOIRE — à lire en premier à chaque session

> Court exprès : lis-le en entier (~3 min), puis travaille. Mets-le à jour **avant** de finir une session.
> Dernière mise à jour : 2026-12-11.

## 0. Règles de travail (demandées par l'utilisateur)
1. **`main` est la seule source de vérité.** On ne développe plus sur des branches qui restent à côté.
   Chaque session part de `main`, travaille sur sa branche `claude/…`, puis **fusionne dans `main` via une PR**
   et ajoute une ligne au journal (§ 7). Une branche non fusionnée = travail perdu pour la session suivante.
2. **Ne jamais redemander ce qui existe déjà** : vérifier d'abord ici, puis `pnpm cutkiller doctor`
   (il liste les clés d'API trouvées), puis le code.
3. Réponses en français, courtes, honnêtes sur les limites. L'utilisateur est sur **Windows**.
4. Quand l'utilisateur corrige un montage, noter sa remarque dans `docs/review/CORRECTIONS.md`.

## 1. Ce qu'est CutKiller aujourd'hui
Monorepo TypeScript (Node 22, pnpm) + workers Python (`workers/`, uv) pour l'analyse (Whisper, alignement au mot, VAD, beats, visages YuNet).
Pipeline : rushes → **EDL JSON éditable** → rendu FFmpeg + compositeur Cairo → **contrôle qualité sur 39 règles** (score /100).

| Besoin | Commande |
|---|---|
| Tout d'un coup | `pnpm cutkiller auto rush.mp4 [musique.mp3] -p short -o out [--draft] [--look neon-80s] [--broll-search "…"] [--music "…"]` |
| Vidéo longue → N Shorts classés | `pnpm cutkiller shorts long.mp4 -p short -o out --count 5 [--ai]` |
| Retoucher à la main | `plan` → éditer `edit.edl.json` → `render` → `check` |
| Monter par la transcription (navigateur) | `pnpm cutkiller studio rush.mp4 -p short -o out` |
| Finir dans Premiere / DaVinci | `pnpm cutkiller export out/edit.edl.json -o edit.xml` (ou `.otio`) |
| Musique / effet sonore libres | `pnpm cutkiller music "epic"` · `pnpm cutkiller sfx "whoosh"` |
| Diagnostic | `pnpm cutkiller doctor` |
| Piloté par Claude | `pnpm cutkiller mcp` (11 outils, dont `find_sound`) |

Profils (`profiles/*.yaml`) : `short`, `long`, `cinematic`, `cinematic-short`, `tutorial`. Looks : film-print, bleach-grit, neon-80s, teal-orange, noir, clean.
Déjà fait, ne pas refaire : **recadrage 9:16 qui suit le visage** (`packages/reframe`), punch-ins sur l'emphase, sous-titres karaoké, ducking, -14 LUFS, L-cuts, 16 langues, export OTIO/XML, Docker, CI Linux/Windows/macOS.
Détails : `README.fr.md`, `ROADMAP.md` (§ 9 = file d'ambitions A1–A12), `docs/`.

Tests : `pnpm check && pnpm typecheck && pnpm test` → **251 verts** le 2026-12-11 (installer `espeak-ng` avant : il génère les voix de test).

## 2. Clés d'API (l'utilisateur les a déjà fournies : ne pas les redemander sans vérifier)
| Variable | Sert à | Obtenir |
|---|---|---|
| `FREESOUND_API_KEY` | effets sonores enregistrés (`sfx`, `find_sound`) | freesound.org/apiv2/apply |
| `JAMENDO_CLIENT_ID` | musique (sinon Openverse, sans clé) | devportal.jamendo.com |
| `PEXELS_API_KEY` | plans de coupe | pexels.com/api |
| `PIXABAY_API_KEY` | plans de coupe | pixabay.com/api/docs |

- **Sur le PC Windows** : fichier `%APPDATA%\cutkiller\.env` (créé vide par `install.ps1`) ou `.env` à la racine du dépôt. Lu à chaque lancement, jamais commité.
- **En session cloud** (conteneur neuf à chaque fois) : aucune clé n'est présente. Freesound peut être enregistrée une fois comme secret
  d'environnement pour `freesound.org` (en-tête `Authorization: Token …`, CutKiller l'envoie ainsi). Pexels, Pixabay et Jamendo passent la clé
  autrement : il faut un `.env` local. Ne jamais faire coller une clé dans le chat.

## 3. Ce que l'utilisateur attend (sa barre de qualité)
- Des montages **du niveau d'un monteur pro**, pas « rapides mais plats ». Couper pour accélérer ne suffit pas : il faut **relancer l'attention
  avec du mouvement** (chiffres qui pop, objets qui glissent dans le cadre, typo animée, transitions soignées, SFX calés).
- **Tension narrative** : montée, fausse résolution, relance, puis payoff (comme un livre qu'on lit d'une traite).
- **Pas de zooms gratuits** : un zoom seulement sur un mot fort ou une chute.
- **1080p minimum** en sortie, sans perte de qualité par ré-encodages successifs.
- Animations type MrBeast « raisonnable » (pas d'explosions), pas d'animations basiques.

### Références analysées le 2026-12-11 (ne pas ré-analyser)
| Réf. | Ce qu'elle fait | Faisable |
|---|---|---|
| root.visuals (12 s, 4:3) | Typo cinétique mot à mot : serif italique fin + gras, accent rouge, flou de mouvement ; **texte derrière le sujet** (détourage) ; un changement toutes les ~0,5 s ; macros intercalées ; étalonnage orange et sombre | Typo : oui. Texte derrière le sujet : oui avec détourage IA |
| khan.ayan9 (6 s, 9:16) | Écrans et affiches flottant **en 3D** autour du sujet (suivi de caméra), texte reflété dans les lunettes, whip pan final | Difficile en code → Blender (suivi de caméra) ou After Effects via le connecteur Filmit |
| dan.videoedits « $5 vs $100 edit » (14 s, 9:16) | Typo « magazine » calée sur chaque mot, mot-clé souligné en jaune, **illustration détourée qui apparaît sur le mot** (bourdon), zooms motivés sur le visage | **Oui, le plus proche du besoin** (voix off + rushs) : à faire en premier |
| JAPAN (Sony FX30, 54 s, 16:9) | Montage d'ambiance : plans ciné, étalonnage, titre « JAPAN 日本 », sous-titres bilingues | Exemple de ce que l'utilisateur peut demander |

## 4. Outils disponibles
- **Skills du dépôt** (`.claude/skills/`, chargés automatiquement) : `yt-script` (accroches notées), `yt-retention` (courbe de rétention),
  `yt-shorts`, `ig-reel` (beat sheet minuté). Fournis par l'utilisateur, MIT. Les autres skills de ses packs (DM, commentaires, SEO…) n'ont pas été gardés.
- **Connecteurs** : Filmit (pilote After Effects, Premiere et DaVinci **sur le PC de l'utilisateur, logiciel ouvert**) ; Higgsfield, ViewMax et vidIQ
  (agrandissement vidéo par IA, payant en crédits).
- **Rétro-ingénierie d'AE, DaVinci ou Premiere : refusée** (interdit par leurs licences et inutile). On passe par leurs interfaces officielles
  (Filmit) ou par des équivalents libres : Blender (suivi 3D), Remotion (motion design), détourage IA.

## 5. Branches d'avant la consolidation (archives, ne plus développer dessus)
| Branche | Contenu | Sort |
|---|---|---|
| `eager-faraday-hwmbir` | Produit consolidé (inclut `lucid-knuth` et `upbeat-hypatia`) | **Base de `main`** |
| `lucid-knuth-x7govk`, `upbeat-hypatia-kdm3ic` | Ancêtres d'eager-faraday | Inclus |
| `cool-rubin-n1f0oy` | Grille de review + journal des corrections | Porté → `docs/review/` |
| `modest-faraday-g7t55z` (inclut `zen-clarke`, `modest-maxwell`, `wonderful-ritchie`) | Python : **287 transitions** (xfade + 214 GL, `cutkiller/transitions/`), moteur d'animation (12 préréglages, scripts Python `frame(t)` et pages HTML), banques de sons | Sons portés en TS. **Transitions et animations : à porter** (§ 6) |
| `jolly-dirac-mo7uxs` | Python + **Remotion** (`studio/src/EditorialReel.tsx`, `MotionDesign.tsx`, `BeatCut.tsx`), tri des rushs, générateur de musique | **À porter pour le motion design** (§ 6) |
| `gifted-darwin-sn0oiy` | Repart de zéro en Python (transcription, retakes, shorts) + 470 fichiers tiers non branchés (`third_party/` : ghost-editor, claude-shorts) | Abandonnée : doublon moins complet. `install.ps1` repris et adapté. Bibliothèque SFX CC0 de ghost-editor : piste si Freesound ne suffit pas |

Lire une archive sans la checkout : `git show origin/claude/<branche>:<chemin>`.

## 6. Prochaines étapes (ordre d'impact)
1. **Moteur de motion design** : partir du Remotion de `jolly-dirac` (`studio/`), le brancher sur l'EDL et les mots horodatés. Bibliothèque
   d'animations soignées et réutilisables : texte qui pop avec rebond, compteur, objet qui glisse, mot-clé souligné, illustration détourée.
   Démo jetable de 10–15 s dans le style dan.videoedits, à faire valider par l'utilisateur **avant** d'intégrer.
2. **SFX enregistrés** (Freesound) dans la passe audio, à la place des SFX synthétisés (`packages/audio/src/sfx.ts`), calés sur chaque animation.
3. **Courbe de tension** avant le montage : accroche, relances toutes les 3–5 s, fausse résolution puis payoff
   (skills `yt-script`, `ig-reel`, grille `docs/review/RUBRIC.md`).
4. **Zooms motivés seulement** : auditer `packages/motion/src/emphasis.ts` contre la remarque « zooms sans sens ».
5. **Qualité de sortie** : vérifier qu'aucune étape ne dégrade (débit, ré-encodages), forcer 1080p ; agrandissement IA en option.
6. Transitions : porter le catalogue de `modest-faraday` (au moins les xfade FFmpeg).
7. Blender pour le suivi de caméra 3D (style khan.ayan9).

## 7. Journal (une ligne par session, la plus récente en haut)
| Date | Fait | PR |
|---|---|---|
| 2026-12-11 | Consolidation des 11 branches dans `main` (base eager-faraday). Ajouts : Freesound (`sfx`), Jamendo, Pixabay, clés via `.env`, `doctor` liste les clés, outil MCP `find_sound`, `install.ps1` Windows, `docs/review/`, 4 skills de l'utilisateur. Analyse des 4 vidéos de référence (§ 3). 251 tests verts. | voir l'historique de `main` |
