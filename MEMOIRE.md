# MEMOIRE — à lire en premier à chaque session

> Lis cette page en entier (3 min), puis **le fichier de ton sujet**. 20 Ko au plus, contrôlé par un test : le détail va dans `docs/memoire/`.
> Dernière mise à jour : 2027-01-02.

| Avant de toucher à… | Lire |
|---|---|
| titres, sous-titres, polices, bruitages, couleurs, musique, 3D, scènes, filtres, images | sa partie dans `docs/memoire/decisions.md` (ses réponses et ses avis, avec ses mots) |
| une commande ou un automatisme | sa ligne dans `docs/memoire/commandes.md` |
| un outil, une bibliothèque, une archive, une vieille branche | `docs/memoire/outils.md` (déjà évalués : ne pas refaire) |
| une vidéo qu'il donne en exemple | `docs/memoire/references.md`, `docs/research/references-montage-musical.md` (déjà analysées) |
| un montage qu'il a corrigé | `docs/review/CORRECTIONS.md` |
| la façon de travailler | `docs/review/BILANS.md` : ses règles priment sur les skills |
| l'histoire d'un choix | `docs/memoire/journal.md` |

## 0. Règles de travail (demandées par l'utilisateur)
1. **`main` est la seule source de vérité.** Chaque session part de `main`, travaille sur sa branche `claude/…`, puis **fusionne dans `main` via une PR**
   et ajoute une ligne au journal (§ 7). Une branche non fusionnée = travail perdu pour la session suivante.
2. **Ne jamais redemander ce qui existe déjà** : vérifier ici, puis dans `docs/memoire/`, puis `pnpm cutkiller doctor` (il liste les clés trouvées), puis le code.
3. Réponses en français, courtes, honnêtes sur les limites. L'utilisateur est sur **Windows**.
4. Quand il corrige un montage, noter sa remarque dans `docs/review/CORRECTIONS.md`.
5. Il veut **tout enchaîner, un seul résultat à la fin, le moins de tokens possible** (28/12).
6. **La note QA ne suffit pas : regarder la vidéo.** Son avis prime sur la note.

## 1. Ce qu'est CutKiller aujourd'hui
Monorepo TypeScript (Node 22, pnpm) + workers Python (`workers/`, uv) pour l'analyse (Whisper, alignement au mot, VAD, beats, visages).
Rushes → **EDL JSON éditable** → rendu FFmpeg + compositeur Cairo → **contrôle qualité sur 58 règles** (**80 au plus** : fichier propre 20, ce qu'on voit 35, éditorial 25).

Toutes commencent par `pnpm cutkiller` ; options et limites dans `docs/memoire/commandes.md`.

| Besoin | Commande |
|---|---|
| Tout d'un coup | `auto rush.mp4 [musique.mp3] -p short -o out [--draft] [--look …] [--ai] [--passage 12-20=dynamic]` |
| Vidéo longue → Shorts classés | `shorts long.mp4 -p short -o out --count 5` |
| Montage en musique, sans parole | `montage plans… --music m.mp3 -p cinematic -o film.mp4 [--title "A \| B"] [--open plan.mp4] [--from-start] [--postcards] [--action]` |
| Retoucher, rendre, contrôler | `plan` → éditer `edit.edl.json` → `render` → `check` ; `studio rush.mp4` (par la transcription) |
| Premiere, DaVinci | `export edit.edl.json -o edit.xml` (ou `.otio`), calques transparents compris |
| Couleur : source, rapport, correction, look, accord, contrôle | `colour`, `colour-report`, `colour-correct [--look auto] [--match] [--plan x.json]`, `colour-check [--fix]` ; `docs/couleur.md` |
| Mouvement : plan fixe animé, raccords, particules, contrôle | `camera --move parallax`, `joins`, `particles --kind embers`, `motion-check [--fix]` ; `docs/mouvement.md` |
| Objets d'un plan, suivi de points | `parts`, `track` ; `docs/objets-du-plan.md` |
| **Seulement s'il le demande** : filtres, décor, objets 3D | `filter video.mp4 --with comic@2.3-4.1` (`docs/filtres.md`), `decor`, `object` (`docs/decors.md`) |
| Musique, bruitages, transitions libres | `music "epic"`, `sfx "whoosh"`, `transitions [mot]` |
| Diagnostic, Claude | `doctor`, `mcp` (15 outils, dont `place_motion`, `plan_montage`, `edit_montage`, `place_filters`) |

**Automatique dans `auto`** (profils short/long) : hésitations et silences coupés, sous-titres au mot, recadrage sur le visage (fenêtre sur fond flou s'il est trop près), visage à contre-jour éclairé, titres animés, motion design,
images et vidéos libres triées, couleurs prises dans l'image, 3D aux moments forts, écran « A vs B », cold open, bruitages, -14 LUFS, HDR ramené en Rec.709.

Profils : `short`, `long`, `cinematic`, `cinematic-short`, `tutorial`. Looks : film-print, bleach-grit, neon-80s, teal-orange, night-blue, cream, postcard, noir, clean.

**Où ajouter** : un filtre = un dossier `effects/filter/<nom>/` ; un modèle de motion design = un dossier `effects/motion/<nom>/` (`docs/modeles.md`).

**Pièges du code**
- Changer un dessin du moteur = augmenter `RENDERER` (`piece-cache.ts`) ; changer le mixage = augmenter `MIXER` (`sound-cache.ts`).
- EDL, profil ou règles QA modifiés : `pnpm schema && pnpm run docs:rules`, et versionner `schema/` et `docs/rules.md` (contrôlés en CI).
- `gl` se charge avant `canvas` (`render/preload`). Sous Linux sans écran : `xvfb-run -a`. Dans Docker : jamais `xvfb-run` en PID 1, il bloque.
- Ne pas baisser `MIN_SCORE` (`phrases.ts`) pour satisfaire la QA : des phrases creuses ressortent.
- Requêtes vers l'extérieur : nom générique (`USER_AGENT`, `net.ts`), **jamais le pseudo, le dépôt ni l'e-mail de l'utilisateur**.

**Tests** : `pnpm check && pnpm typecheck && xvfb-run -a pnpm test` (installer `espeak-ng` et `xvfb` avant). Sur GitHub, trois machines en parallèle
(`render`, `rest`, `python`), et `test` réunit les trois. Vitest répartit les fichiers, jamais les tests d'un fichier : **couper un fichier de tests qui dépasse 2 min**,
et l'ajouter à `LONGEST` (`vitest.config.ts`) pour qu'il parte en premier.
Chaque envoi annule le contrôle en cours : regrouper les envois ; `cancelled` n'est pas une réussite. Mac : sur `main` et à la demande seulement (Actions > Platforms).
Détails : `README.fr.md`, `ROADMAP.md`, `docs/`.

## 2. Clés d'API (l'utilisateur les a déjà fournies : ne pas les redemander sans vérifier)
| Variable | Sert à | Obtenir |
|---|---|---|
| `FREESOUND_API_KEY` | effets sonores enregistrés (`sfx`, `find_sound`) | freesound.org/apiv2/apply |
| `JAMENDO_CLIENT_ID` | musique (sinon Openverse, sans clé) | devportal.jamendo.com |
| `PEXELS_API_KEY` | plans de coupe | pexels.com/api |
| `PIXABAY_API_KEY` | plans de coupe | pixabay.com/api/docs |

- **Sur le PC Windows** : `%APPDATA%\cutkiller\.env` (créé vide par `install.ps1`) ou `.env` à la racine du dépôt. Jamais commité.
- **En session cloud** : aucune clé. Freesound peut être un secret d'environnement pour `freesound.org` (en-tête `Authorization: Token …`) ; les trois autres
  demandent un `.env` local. **Ne jamais faire coller une clé dans le chat.**
- Plans libres sans clé en session cloud : Mixkit, Pexels (`https://www.pexels.com/download/video/<id>/`), Unsplash, archive.org ; Wikimedia et Openverse refusent vite (429).

## 3. Ce que l'utilisateur attend (sa barre de qualité)
- Des montages **du niveau d'un monteur pro**, pas « rapides mais plats ». Couper pour accélérer ne suffit pas : il faut **relancer l'attention
  avec du mouvement** (chiffres qui pop, objets qui glissent dans le cadre, typo animée, transitions soignées, SFX calés).
- **Tension narrative** : montée, fausse résolution, relance, puis payoff (comme un livre qu'on lit d'une traite).
- **Pas de zooms gratuits** : un zoom seulement sur un mot fort ou une chute.
- **1080p minimum** en sortie, sans perte de qualité par ré-encodages successifs.
- Animations type MrBeast « raisonnable » (pas d'explosions), pas d'animations basiques.

## 4. Ses décisions en vigueur (détail et contexte : `docs/memoire/decisions.md`)
**Images.** Un edit = **de vraies vidéos** par défaut, « pas juste des images ». Une image fausse vaut moins que l'orateur : mieux vaut rien. Rien d'affiché qui ne soit dit.

**Titres et sous-titres.** Quatre paires de polices, éditoriale par défaut, choisie selon le ton, imposable. Sous-titres en **Instrument Sans**, fins : ne pas
revenir au gras (« crispant »). Ils évitent le visage et les boutons des réseaux. Un sous-titre qui répète une animation disparaît. Un titre reste entier au moins 0,7 s.
Satoshi et Clash Display : licence interdite dans le dépôt.

**Couleurs.** Teinte **prise dans l'image**, une palette par vidéo, sur les mots et les fonds, jamais sur l'image filmée ; texte foncé sur fond clair ; deux teintes vives,
la 2e aux **moments forts seulement**. Étalonnage : jamais d'image générée, jamais deux conversions, pas de note unique, une lumière chaude ou froide n'est jamais neutralisée toute seule.

**Cadre.** Visage filmé trop près pour le vertical : « **B. Fenêtre, fond flou** » (02/01) ; les autres plans restent plein écran.

**Bruitages.** Moments forts seulement (5 ou 6 pour 40 s), « pas 50 à la seconde ». **Ni métal, ni robot, ni glitch : « juste un woosh »** ; souffles et tissu,
clic doux aux listes. Jamais `soft-toggle` ni `slide-pop` étiré. Il préfère la version avec ses sons. **Aucun bruitage dans un montage en musique.**

**Montage en musique.** S'adapter au type de musique. 1 ou 2 mosaïques en 35 s, pas 5 ; plans courts, peu de répétitions ; après la frappe, alterner bruit sourd
et percussions, puis un coup d'accélérateur ; beaucoup d'images sur les phrases rapides de guitare. **Validés, ne plus changer** : « Loser », le morceau sombre,
l'intro sur les percussions (« exceptionnelle ») ; les rejouer après chaque réglage.

**3D et scènes.** Matière **satinée**, ni verre ni métal, 1 ou 2 moments par Short. Une **scène entière animée**, pas des objets posés autour d'une personne fixe.
**Rien ne traverse rien** : ni le corps (bras compris), ni les objets entre eux. La vidéo finit avec la scène ; vérifier les deux bouts du rush image par image.
Rien sans son accord dans ses vraies vidéos ; horizontal d'abord. Validés : cadeau, objet qui vole, calendrier, « Lunorbe » (garder le « plop »).

**Moteur.** Motion design « tout en maison » : ni Motion Canvas, ni HyperFrames, ni GSAP, ni Remotion. « Ne réécris pas tout immédiatement » ; avancer étape par étape.
Pas de rétro-ingénierie d'After Effects, DaVinci ou Premiere.

## 5. Son PC et ses fichiers
- « MSI », Windows, RTX 4060 8 Go, 16 cœurs, 32 Go, **Blender 5.3**. Pas de carte graphique en session cloud.
- **Sa règle : ne rien regarder ni toucher hors du projet** : se connecter au seul dossier `CutKiller` (jamais Projet fusee, Downloads, Jeu, SkyNet), et n'y travailler
  que dans le sous-dossier `rendus-3d` ; le reste est sa propre copie. Chaque action y affiche une demande d'autorisation : s'en abstenir quand il veut être tranquille.
- Sa banque de sons (1 607 fichiers), ses musiques et les vidéos qu'il envoie : **jamais dans le dépôt**, jamais republiées ni réutilisées (images, logos, sons).
- Plans NASA d'essai : ne pas publier. Microscope 3D : Eugen Vahrushin, CC BY 4.0, crédit à garder avec la vidéo.

## 6. Prochaines étapes (ordre d'impact)
0. **Recettes par style** (02/01) : il veut « faire des edits avec de la musique pour instagram » et a choisi « Recettes par style », « Tokyo » d'abord. Design **à valider avant tout code** :
   `docs/superpowers/specs/2027-01-02-recettes-par-style-design.md`.
1. **« Partir de ma vidéo »** (28/12) : `docs/superpowers/plans/2026-12-28-partir-de-sa-video.md`. Montage en musique sur son morceau. **Attendu de lui** : 10 à 20 plans dans
   `CutKiller\rendus-3d\ma-video`. Réussi si l'outil seul obtient 80/100 de lui.
2. **Corriger ce que la note montre maintenant** (dépôt noté **60/100** face au rendu professionnel, 02/01) : contre-jour et gros plans verticaux **faits le 02/01**. Reste : **rythme d'images**
   (11 s sans rien de neuf, 4,5 illustrations par minute pour 8 visées), fins en milieu de phrase (les deux interviews), accroches faibles ; accord des plans d'étape 5 dans `auto`.
   Note : calée sur **deux** notes de lui seulement ; chaque nouvelle note va dans `docs/review/CORRECTIONS.md`, puis recaler `POINTS` (`packages/qa/src/report.ts`). Pas encore vu : trop de mosaïques, images hors sujet.
3. **Son avis est attendu** sur : intro `--from-start` v3, Himachal, quatre edits du 28/12 et « Tokyo » v3, voiture de course (version vidéo), couleur (étapes 2 à 6), mouvement (étapes 1 à 7), filtres préférés,
   quatre scènes pilotées par les mots, modèles de sa vidéo de 29 techniques (sauf « Lunorbe »), motion design des trois Shorts, références n°9 et n°10.
4. **Étalonnage** (`docs/couleur.md`) : étape 7, DaVinci ; essai sur un vrai fichier HDR ou log (lui en demander un).
5. **Mouvement** (`docs/mouvement.md`) : caméra posée par `auto` si les essais lui plaisent ; particules : arrivée progressive, son, défilement plus vif de près ; caméras 3D, fumée.
6. **Himachal** : personnes qui surgissent dans leur propre décor, petits mots du titre sur la neige, bleus plus canard, SES plans (trépied, crête devant le ciel).
7. **Feuille de route du 28/12** (`ARCHITECTURE_AUDIT.md`), effets d'abord : recettes de montage, puis trois formats d'un projet, 4K, pont Blender, interface en dernier.
8. **Vitesse et qualité** (`docs/superpowers/plans/2026-12-27-vitesse-qualite.md`) : mesures groupées sur son PC ; lots 3 et 4 pas lancés, lui demander avant avec quoi il filme et s'il veut 1440p ou 4K.
9. **Scènes 3D** : microscope (74) et imprimante (78), les plus faibles, puis versions verticales.
10. **Égaler DaVinci** (22/12), dans l'ordre : détourage, son, vitesse et stabilisation, étalonnage par zones, recadrage sur qui parle, suivi et 3D, émission et réactions. Design à valider avant tout code.
11. **Restes** : trous de 12 à 24 s quand rien de concret n'est dit ; tête coupée de dos ou de profil ; courbe de tension ; shot sequence d'accroche ; épingler `revision=` des modèles (sécurité).
    GitHub Pages : lui seul peut l'activer (Settings > Pages > GitHub Actions).

## 7. Journal (cinq lignes ; la sixième descend dans `docs/memoire/journal.md`)
| Date | Fait | PR |
|---|---|---|
| 2027-01-02 (4) | **Visage à contre-jour et gros plans** (« Corriger couleurs, cadre ») : ombres relevées sans brûler la fenêtre, peau moins rouge, fenêtre sur fond flou quand le visage est trop près. Interview à contre-jour 37 → 66 ; interview NASA identique. | 30 |
| 2027-01-02 (3) | **Note automatique honnête** (« Corriger la note auto ») : 80 au plus, cinq règles sur ce qu'on voit, un défaut flagrant n'est plus noyé. Mire 98 → 44, interview à contre-jour 80 → 37, Short qu'il notait 70 : 60. | 29 |
| 2027-01-02 (2) | **Boucle de travail** : contrôle GitHub sur trois machines (25 → 12 min), mémoire ramenée à une page et rangée par sujet, PR 27 fusionnée, PR 2 à 10 fermées (branches gardées). | 28 |
| 2027-01-02 | Les particules **suivent la caméra du plan** ; lignes parasites supprimées (mesuré) ; calcul réparti sur plusieurs Blender ; vérifié sur sa carte. Comparaison montrée. | 27 |
| 2026-12-29 (13) | **Mouvement, étape 7** : `particles` (Blender) : braises, neige, poussière, derrière la personne. Vidéo de 9 s montrée ; rendu sur son PC à faire. | 27 |
