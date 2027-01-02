# MEMOIRE — à lire en premier à chaque session

> Court exprès : lis-le en entier (~3 min), puis travaille. Mets-le à jour **avant** de finir une session.
> Dernière mise à jour : 2026-12-28.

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
Pipeline : rushes → **EDL JSON éditable** → rendu FFmpeg + compositeur Cairo → **contrôle qualité sur 53 règles** (score /100 :
**moitié technique, moitié éditoriale** — rythme visuel, illustrations/min, fin sur la chute, accroche, aucun échange technique ; `technicalScore`/`editorialScore` dans le rapport, `--min-technical` pour la CI).

| Besoin | Commande |
|---|---|
| Tout d'un coup | `pnpm cutkiller auto rush.mp4 [musique.mp3] -p short -o out [--draft] [--look neon-80s] [--broll-search "…"] [--music "…"]` |
| Vidéo longue → N Shorts classés | `pnpm cutkiller shorts long.mp4 -p short -o out --count 5 [--ai]` |
| Décor et gags autour de la personne, **seulement s'il le demande** (rendu provisoire, § 6) | `cutkiller decor edit.edl.json decors.json`, objets 3D : `cutkiller object "car"` |
| Filtres sur l'image ou la personne (31 : BD, VHS, néon, rouge, négatif, rayons, secousse, personne en blanc, bandes noires… ; **un filtre = un dossier `effects/filter/<nom>/`**), **seulement s'il le demande** | `cutkiller filter video.mp4 --with comic@2.3-4.1 -o sortie.mp4` ; sans `--with` : planche des styles ; aussi sur un `edit.edl.json` ; MCP `place_filters` ; `docs/filtres.md` |
| Objets d'un plan : allumés en blanc un par un, posés seuls sur le plan d'avant, ou qui laissent leurs poses ; points suivis | `cutkiller parts demande.json -o film.mp4`, `cutkiller track demande.json` ; graphismes `label`, `tracker`, `viewfinder` ; `docs/objets-du-plan.md` |
| D'où vient la couleur d'une vidéo (HDR, log, Rec.709), et la ramener en Rec.709 ; **le HDR est ramené tout seul** au début d'un montage, le log jamais (`docs/couleur.md`) | `cutkiller colour plan.mov`, `cutkiller colour plan.mov --from slog3 -o plan-709.mov` |
| Rapport de couleur par plan : exposition, dominante, couleurs, peau, courbes de contrôle ; ne corrige rien | `cutkiller colour-report film.mp4 -o rapport.html` (et `.json`) |
| Correction de couleur plan par plan, avec avant/après et réglages à retoucher ; une vidéo entière, avant ou après montage | `cutkiller colour-correct film.mp4 -o corrige.mp4`, puis `--plan corrige.json` |
| Look posé après la correction, choisi pour le film ou plan par plan (19 looks, une fiche chacun, peau et nuit surveillées) | `cutkiller colour-correct film.mp4 --look auto`, **regarder la page**, changer `creative` dans le `.json`, relancer avec `--plan` ; `docs/couleur.md` |
| Contrôle du film étalonné tel qu'il est écrit, chaque défaut à part, reprise des seuls plans fautifs | `cutkiller colour-check corrige.mp4 --against original.mp4 --plan corrige.json [--fix]`, **regarder la page**, puis `--eye ok` ; `docs/couleur.md` |
| Passage qui bouge autrement (cinéma, dynamique, documentaire, court, récit, entreprise, expérimental) : zooms, raccords, densité d'animations ; `dynamic`, `shorts`, `experimental` coupent aussi plus vite | `cutkiller auto|plan … --passage 12-20=dynamic` (temps de la vidéo montée sans passage) ; `docs/mouvement.md` |
| Braises, neige ou poussière en profondeur 3D (Blender ≥ 5, carte graphique), derrière et devant la personne, visages épargnés | `cutkiller particles video.mp4 --kind embers|snow|dust [--from --to]` ; `docs/mouvement.md` |
| Contrôle du mouvement sur le film rendu (saut, saccade, transition à contre-sens ou sans image, texte coupé, superposé, illisible, parti trop tôt), reprise des seuls fautifs | `cutkiller motion-check edit.edl.json [--video film.mp4] [--fix]`, **regarder le film**, puis `--eye ok` ; `docs/mouvement.md` |
| Carte animée, frise, schéma calés sur la voix | modèles `map`, `timeline`, `diagram` de la piste `graphics` (MCP `place_motion`) ; atlas Natural Earth dans le dépôt ; `docs/mouvement.md` |
| Plans d'une même scène accordés à un plan de référence, choisi seul ou désigné | `cutkiller colour-correct film.mp4 --match`, **regarder la page**, changer `match` dans le `.json`, relancer avec `--match --plan` ; `docs/couleur.md` |
| Plan fixe ou photo mis en mouvement, en relief (parallaxe, travelling, montée, avancée, recul, dolly zoom) | `cutkiller camera plan.mp4 --move parallax -o x.mp4` ; `docs/mouvement.md` |
| Retoucher à la main | `plan` → éditer `edit.edl.json` → `render` → `check` |
| Rendu par morceaux (`pieces.ts`, `piece-cache.ts`) | auto dès 10 s de film : plusieurs processus (`--jobs n`), morceaux gardés dans `.cache/pieces` (10 Go au plus, un quart du disque libre au plus) ; une retouche ne refait que les siens. Le son est repris tel quel s'il n'a pas changé (`sound-cache.ts`, à côté du film ; changer le mixage = augmenter `MIXER`). `CUTKILLER_NO_PIECE_CACHE=1` pour s'en passer. **Carte NVIDIA prise seule quand elle marche** (couleurs, taille, halo, grain, encodage : `grade-gl.ts`, `texture-gl.ts`, `encoder.ts`), sinon processeur ; `CUTKILLER_ENCODER=cpu` pour s'en passer. **Changer un dessin du moteur = augmenter `RENDERER` dans `piece-cache.ts`** |
| Monter par la transcription (navigateur) | `pnpm cutkiller studio rush.mp4 -p short -o out` |
| Finir dans Premiere / DaVinci | `pnpm cutkiller export out/edit.edl.json -o edit.xml` (ou `.otio`) |
| Musique / effet sonore libres | `pnpm cutkiller music "epic"` · `pnpm cutkiller sfx "whoosh"` |
| Transitions (5 natives + 212 shaders `gl-*`) | `pnpm cutkiller transitions [mot]` ; dans l'EDL : `"preset": "gl-cross-zoom@1"` |
| Raccords choisis selon ce qui bouge de part et d'autre de la coupe (sens, vitesse), coupe franche sinon ; **auto** dans `auto` et `plan`, jamais dans un montage en musique | `cutkiller joins edit.edl.json -o autre.edl.json` (dit pourquoi, coupe par coupe) ; `docs/mouvement.md` |
| Animations graphiques | piste `graphics` de l'EDL : `counter`, `pop`, `slide`, `arrow`, `circle`, `cta`, `image` ; posées seules sur les nombres prononcés (profils short/long) |
| Titres et animations dans le plan (EDL 1.7) | auto dès qu'il y a un look : `depth` (mot fort derrière la personne, 1 sur 3) et `aside` (contenu au-dessus de la tête, ou à côté en large). `packages/cli/src/depth.ts` (placement), `packages/render/src/motion/depth.ts` (dessin), worker `matte`, cache `mattes/` |
| Motion design (EDL 1.6) | auto (`short`, `long`) ; `--no-motion` pour s'en passer ; `--ai` ou MCP `motion_brief` → `place_motion` : Claude choisit. 14 modèles `motion` (`map`, `timeline`, `diagram`, `swap, annotate, chart, ring, checklist, quote, lower-third, headline`, et `curve`, `window`, `morph` : texte sur une courbe, vidéo dans les lettres, mot qui se transforme) + phrase et nombre, fichiers `lottie`, thèmes `presets/theme/` (`magazine, minimal, cinema, cinema-bold`), transition `flash-invert`. Moments : `packages/motion/src/moments.ts` ; placement : `choreograph.ts` ; **un modèle = un dossier `effects/motion/<nom>/`** (fiche `card.ts` + dessin `draw.ts`, `docs/modeles.md`), outils de dessin : `packages/render/src/motion/`. **Un faux graphique est pire que rien** : rien qui ne soit dit |
| Animations dans DaVinci / Premiere | `export` écrit chaque graphisme en clip transparent (ProRes 4444) dans `<sortie>-calques/`, pistes « Motion » ; `--no-layers` pour s'en passer |
| Images et vidéos des mots-clés | auto (profils short/long) : mots-clés concrets → **vidéo libre plein cadre à la place de l'orateur** (NASA, Commons ; Pexels/Pixabay si clé ; piste `footage`), sinon image (plein cadre ou carte) ; **chaque image est regardée par CLIP** (tâche worker `look`, ~600 Mo au 1er usage, recherche ≈ 2 min), qui la compare aussi **aux phrases où le mot est dit** (Tesla la voiture, pas l'inventeur) et refuse cartons, graphiques, écrans partagés, noir et blanc, images sombres ou floues ; rien de bon → l'orateur reste ; le sujet du montage revient dans les trous ; 3 sons d'entrée qui alternent ; `--no-images` pour couper |
| Ménage d'un montage complet | auto (profil `long`, `montage.cleanup`) : pannes de son coupées en entier, politesses d'ouverture sautées, faux départ de la 1re phrase coupé (« After all of this time, I mean, »), fin sur la conclusion ; `ℹ [editorial.cleanup]` liste chaque coupe |
| Titres animés (typo cinétique) | auto (profils `long` et `short`, `graphics.titles`) : là où aucune image ne convient, une phrase forte s'écrit au mot près (durée qui défile avec des blocs, date, affirmation), en plein cadre à la place de l'orateur ou à côté de lui ; type `title` dans l'EDL ; sous-titres masqués pendant le titre ; en, fr. En vertical : plein cadre, ou avec un thème par-dessus le plan (`over`) s'il y a la place hors du visage ; hors des boutons des plateformes ; ouvre le Short si un chiffre est dit dans les 4 premières secondes, et la chute a son titre. Phrases choisies par `packages/motion/src/phrases.ts` (**ne pas baisser `MIN_SCORE` pour satisfaire la QA** : cela ressort des phrases creuses) |
| Cold open (vidéo longue ≥ 60 s) | auto (profil `long`, `montage.coldOpen`) : meilleure phrase (> 20 s, note ≥ 7/10) en ouverture, glitch, retour au début ; `ℹ [editorial.cold-open]` dans le journal |
| Couleurs de l'edit | auto (`output.palette`) : la teinte la plus présente dans les images, peau exclue ; claire pour les mots forts et les traits, profonde pour les fonds, encre foncée **sans ombre** pour un titre sur image claire ; 2e couleur vive de l'image pour le mot fort des titres seulement ; contraste 4,5:1 garanti. Imposable : `--look "#RRGGBB"` ou `"#RRGGBB,#RRGGBB"` (`packages/color/src/palette.ts`, `packages/cli/src/palette.ts`) |
| Animations 3D | auto aux moments forts (1 ou 2 par Short), matière satinée : titre en volume ou caméra autour (`depth.space`), écrans flottants à la place d'une illustration qui a ≥ 2 images, objet dit au sens propre (Terre, fusée, pièce, horloge, cœur) derrière la tête (`type: "space"`). Three.js 0.162 : `packages/render/src/{space,objects}.ts`, `motion/around.ts` ; choix `packages/cli/src/{depth,around,things}.ts` ; sans : `graphics.motion.space: false` |
| Écran « A vs B » | auto (profils short/long, `graphics.versus`) : « not X. It's Y », « X instead of Y », « X vs Y », « pas X, c'est Y », « X plutôt que Y » → deux moitiés + badge VS, gagnant en couleur d'accent, perdant barré ; type `versus` dans l'EDL |
| Montage en musique, sans parole | `pnpm cutkiller montage plans… --music morceau.mp3 [--title "A \| B"] [--duration 20] [--variant 1] [--pace soft\|moderate\|driving] [--action] [--open plan.mp4[@4.6]] [--from-start \| --postcards [--sky ciel.mp4]] -p cinematic -o film.mp4` : mosaïques, rafales, plans posés sur les temps ; **rythme choisi selon la batterie, les basses, les notes et le tempo** (`driveOf`, `packages/montage/src/music.ts`) ; **le morceau est écouté** (coups de batterie, silences, explosion, refrain, ambiance, paroles : `heard.ts`, tâches `listen` et `feel` ; `CUTKILLER_NO_LISTEN=1` s'en passe) ; déroulé lisible dans `film.storyboard.json` ; en conversation : MCP `plan_montage` → `edit_montage` ; `export` garde les cases (`.xml`), pas les accélérations. **`--action`** (voitures, sport ; seulement si on le demande) : le cadre suit le sujet (tâche `follow`), les plans accélèrent vers les coupes (`ramp`), chacun garde sa lumière, un plan par temps après l'explosion (`packages/montage/src/action.ts`). **`--open`** (ses modèles du 28/12) : ce plan ouvre en une prise, ce qu'il montre tombe sur la frappe du morceau (instant trouvé par `packages/cli/src/reveal.ts` ou donné après `@`), titre « A \| B \| C » en blocs parti sur la frappe, puis un plan par temps, tous les lieux avant d'en répéter un ; plans de nuit acceptés |
| Diagnostic | `pnpm cutkiller doctor` |
| Piloté par Claude | `pnpm cutkiller mcp` (15 outils, dont `find_sound`, `motion_brief`, `place_motion`, `plan_montage`, `edit_montage`) |

Profils (`profiles/*.yaml`) : `short`, `long`, `cinematic`, `cinematic-short`, `tutorial`. Looks : film-print, bleach-grit, neon-80s, teal-orange, night-blue (ville de nuit), cream (voyage de jour), postcard (montagne, d'office avec `--postcards`), noir, clean.
Transitions GL : `presets/gl-transitions.json` (collection gl-transitions, MIT/BSD) rendue par headless-gl (`packages/render/src/gl.ts`).
Sous Linux sans écran : `xvfb-run -a` (sinon repli en fondu enchaîné, signalé). `gl` doit être chargé avant `canvas` (`render/preload`).
Docker : affichage lancé par `docker/with-display.sh` (**jamais `xvfb-run` en PID 1 : il bloque**). Sources GLSL passées en ASCII.
Graphismes : dessin Cairo `packages/render/src/graphics.ts` (sous les sous-titres, dans le flou de mouvement), passe `graphics`
`packages/motion/src/graphics.ts` (après `captions`, SFX aux moments forts, `docs/SONS.md` ; `audio.sfx.graphic` à l'atterrissage du compteur, `audio.sfx.image` à l'entrée d'une image).
Images : mots-clés `packages/editorial/src/keywords.ts`, recherche/téléchargement `packages/cli/src/illustrate.ts` et `footage.ts` (vidéos ; avant les passes, `PassContext.illustrations`),
placement `placeImages` (motion), dessin `image` (render). QA éditoriale : `packages/qa/src/checks/editorial.ts`. Fin des Shorts : `payoffScore` + `metaTalk` du lexique (en, fr).
Français : mots-clés traduits en anglais sur la machine (tâche worker `translate`, opus-mt-fr-en, ~300 Mo au 1er usage). Images déjà trouvées reprises (`illustrations/found.json`, à supprimer pour chercher de nouveau).
Requêtes vers l'extérieur : nom générique (`USER_AGENT`, `net.ts`), **jamais le pseudo, le dépôt ni l'e-mail de l'utilisateur** ; un contact seulement s'il le règle lui-même (`CUTKILLER_USER_AGENT`).
Bibliothèques libres : Wikimedia limite les requêtes (une à la fois, attente demandée respectée) ; Openverse répond 429 depuis le conteneur cloud, donc moins d'images ici que sur le PC.
Déjà fait, ne pas refaire : **recadrage 9:16 qui suit le visage** (`packages/reframe`), punch-ins sur l'emphase, sous-titres karaoké, ducking, -14 LUFS, L-cuts, 16 langues, export OTIO/XML, Docker, CI Linux/Windows/macOS.
Détails : `README.fr.md`, `ROADMAP.md` (§ 9 = file d'ambitions A1–A12), `docs/`.

Tests : `pnpm check && pnpm typecheck && xvfb-run -a pnpm test` (installer `espeak-ng` et `xvfb` avant : voix de test, contexte OpenGL).
Connu au 29/12, conteneur cloud : `cli.test.ts` « auto sur de la parole » compte 1 hésitation au lieu de 2 (aussi sur la version d'avant ; la CI passait).
Si l'EDL, le profil ou les règles QA changent : `pnpm schema && pnpm run docs:rules` et versionner `schema/` et `docs/rules.md` (contrôlés en CI).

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
| « The Power of SIMPLE Editing » (5 min, 16:9, analysée le 2026-12-12) | Tuto ciné face caméra, **11 coupes/min**, plan médian 2,6 s. Ouvre sur une **« shot sequence »** (4–8 plans d'une même action, même durée, raccord dans le mouvement) qui sert d'accroche. Musique choisie au **BPM**, changements de scène sur les **creux** du morceau, 2–3 morceaux par chapitre, 3 chapitres. Étalonnage chaud + vignette, objectif large, plusieurs angles. Typo minimale (mots en minuscules **espacés sur la largeur** : « move · your · story · fwd »), carte SFX étiquetée avec forme d'onde, schémas « plan d'architecte ». **Pas de sous-titres incrustés** | Shot sequence (B-roll sur le temps) : oui. Coupes sur les creux de la musique : oui (analyse d'énergie). Typo minimale : oui |
| « Quantum Computers, explained with MKBHD » (17 min, 16:9, Huge If True) | Explainer-aventure, **26 coupes/min**, plan médian 1,3 s, 38 % < 1 s. **Cold open** sur le moment fort (« this is a quantum computer ») puis montage de titres d'actualité. **Une analogie animée qui revient** tout le long (carte de jeu vidéo : marche → cheval → voiture → bateau → sous-marin) et sert de chute. Schémas animés simples (0/1, ondes constructive/destructive, écran partagé **BITS vs QUBITS**), archives, **objets détourés** sur fond uni, plans voiture. Pas de sous-titres incrustés, « SUBSCRIBE! » final | Cold open (meilleure phrase d'abord) : oui. Écran « A vs B » quand l'orateur oppose deux termes : oui. Analogie récurrente : avec Claude (`--ai`). Objets détourés : avec le détourage |
| « Welcome to MKBHQ! Studio Tour » (30 min, 2:1) | Visite en marchant (gimbal, grand-angle), **3,5 coupes/min**, plan médian 10 s, -19,4 LUFS, aucun graphisme : le **mouvement de caméra** renouvelle l'image | Leçon pour la QA : le rythme dépend du genre ; un plan long qui bouge n'est pas un plan mort |

### Références analysées le 2026-12-22 (ne pas ré-analyser) : ambiance cinéma, sans parole
| Réf. | Ce qu'elle fait | Suite |
|---|---|---|
| minhmigoi « The art of Color Grading » (17,5 s, 5:3, 24 i/s) | Titre serif + gras en bas à gauche, 2e ligne sur le temps ; image plate → tracés de masques → **étalonnage par zones** (feuilles orange, néons cyan et rose, ciel chaud), coupes surtout sur le temps | Titre : chantier 1 (`title`). Étalonnage : chantier 5 |
| shotbysob « 5 Cinematic Fonts » (11,8 s, 16:9, 24 i/s) | **Titre immobile centré** crème `#F4ECD2`, lettres très serrées, petite légende en bas ; plan toutes les 1,4 s environ ; coupe en **négatif noir et blanc de 2 images**, texte compris ; franges de couleur sur les bords ; fin « Save this for later » | Thème `cinema`, `title`, `flash-invert` (chantier 1, à valider) ; franges : chantier 5 |

### Référence analysée le 2026-12-26 (ne pas ré-analyser) : 29 techniques, placements de Sylvain Lyve
Sa vidéo est un usage privé : **ne jamais republier ni réutiliser ses images, logos ou sons**. Cinq familles ; ✔ = refait comme modèle (`docs/decors.md`).
- **Autour de la personne** (03, 05, 08, 09, 13 ✔, 14, 18, 20, 21, 23) : un trait de lumière part et fait le tour du torse, une douzaine d'icônes en sortent en 0,4 s
  puis tournent lentement, grandes et floues devant, cachées par la personne derrière ; juste avant, très gros plan puis recul d'un coup. 18 ✔ : fiche à lignes surlignées, tampon, horloge.
  05 ✔ photos empilées (et loupe) ; 09 ✔ notifications ; 20 ✔ typographie empilée. 03 ✔ icônes rangées, 14 ✔ néon et téléphone, 08, 21, 23 ✔ (« Lunorbe »).
- **Écran animé** (07, 17, 19, 22, 24, 25, 26 ✔, 28) : carte arrondie penchée qui oscille, fond vif, motif répété pâle, rayons, voiles de lumière, titres épais lettre par lettre,
  couleurs qui clignotent entre deux teintes (19 ✔ : chiffre géant à côté d'un téléphone qui pivote).
- **Grandes scènes 3D** : 06 ✔ ruban qui avance d'un cran par étape ; 04 ✔ portique routier, bandeau qui change à chaque information ; 27 ✔ texte géant.
- **Pastiches** ✔ : 01 carte de jeu rétro, 10 site des années 2000, 11 papier, 12 bande-annonce, 15 écran-titre de jeu. **Incrustations** ✔ : 02 étiquettes et mot plein écran, 16 classement, 29 mot géant et bandeau (téléphone du 02 ✔ avec le 14).

### Référence analysée le 2026-12-22 (ne pas ré-analyser) : émission en plateau
Squeezie, « QUI SUBIRA LA PIRE ÉPREUVE » (72 min, 16:9). Reçu : 20 images fixes, le son (16 kHz mono), une transcription **vide** ; lu en plus :
la transcription YouTube, traduite en anglais, sans minutage. **Pas la vidéo : coupes/min, mouvements et graphismes non mesurés.**
- **Deux mondes de couleur** : plateau blanc froid (saturation ~10 %) contre décors chauds ou sombres (~40 %), noirs profonds partout : on sait où on est sans texte.
- **L'épreuve et la réaction** : les autres regardent et commentent ; écran partagé à **séparation oblique** (un visage à gauche, la scène à droite).
- **Variété d'angles** : plongée verticale, grand-angle embarqué, large en hauteur, gros plan, amorce floue ; teinte rouge sur tout un plan.
- **Son** : -11,8 LUFS, écart 4,6 LU (serré), parole détectée 85 % du temps, 37 trous de plus de 3 s ; hors parole, le niveau reste le même (-12) :
  musique, rires ou effets occupent le vide. Environ **75 creux brefs** (0,1 à 2,6 s sous -30 LUFS), ex. 35:54, 48:09 : cause à vérifier à l'image.
- **Récit** : règles en moins d'une minute, enjeu compté (4 vies par porte), essais ratés puis revanche, boucles laissées ouvertes, réussite finale.
- **Manque à CutKiller** : caler plusieurs caméras sur le son et choisir l'angle, repérer rires et réactions, écran partagé scène + réaction,
  silence gardé avant une chute. C'est le chantier 8 (§ 6).

## 4. Outils disponibles
- **Skills du dépôt** (`.claude/skills/`, chargés automatiquement) : `yt-script` (accroches notées), `yt-retention` (courbe de rétention),
  `yt-shorts`, `ig-reel` (beat sheet minuté). Fournis par l'utilisateur, MIT. Les autres skills de ses packs (DM, commentaires, SEO…) n'ont pas été gardés.
- **Connecteurs** : Filmit (pilote After Effects, Premiere et DaVinci **sur le PC de l'utilisateur, logiciel ouvert**) ; Higgsfield, ViewMax et vidIQ
  (agrandissement vidéo par IA, payant en crédits).
- **Rétro-ingénierie d'AE, DaVinci ou Premiere : refusée** (interdit par leurs licences et inutile). On passe par leurs interfaces officielles
  (Filmit) ou par des équivalents libres : Blender (suivi 3D), Motion Canvas (motion design), détourage IA.
- **Archives envoyées par l'utilisateur, évaluées le 2026-12-11** (ne pas ré-évaluer) :
  | Outil | Licence | Verdict |
  |---|---|---|
  | **Motion Canvas** | MIT | **Retenu** pour les scènes animées complexes (explainers, schémas, code, maths) rendues avec transparence puis posées en calque. À préférer à Remotion, dont la licence est payante pour les entreprises de plus de 3 personnes. |
  | **pyannote-audio** | MIT (code) ; modèle `community-1` sur Hugging Face à conditions à accepter | **Retenu** : diarisation (qui parle quand) pour podcasts et interviews : recadrage sur la personne qui parle, sous-titres par locuteur. Demande un `HF_TOKEN` (pas encore fourni) et torch ≥ 2.11. |
  | **GSAP** | Licence propriétaire « no charge » (pas open source) | Non copié dans le dépôt : licence incompatible avec un dépôt Apache, et notre moteur d'animation (ressorts, courbes) fait déjà le travail. Ses idées de courbes (back, elastic, bounce) sont réimplémentables. |
  | **onetake** | PolyForm Noncommercial | Non intégré (interdit en usage commercial sans licence Pro à 79 $). Méthodes réutilisables en les réécrivant : continuité entre plans, caméra qui « chasse » le sujet, contrôle de lisibilité, carte de la musique. |
  | **openui** | MIT | Non intégré : framework d'interface générative pour chat, sans usage vidéo direct. |
  | **PySceneDetect** | BSD-3 | **Retenu (paquet pip `scenedetect`, pas de copie du code)** : découpe des rushs en plans (aujourd'hui seul le filtre `scene` de FFmpeg sert, en QA de référence) pour choisir des B-roll sans couper en plein plan et caler les coupes sur le beat. |
  | **OpenCV 5** | Apache-2.0 | Déjà dépendance des workers (`opencv-python-headless`, visages YuNet). À exploiter : suivi d'objet et suivi plan (homographie) pour accrocher texte ou écran à un objet filmé (style khan.ayan9). Pas besoin du code source. |
  | **Agent Reach** (archive envoyée le 2026-12-28) | MIT | Non installé : lit des sites sociaux pour une IA (surtout chinois, YouTube, Reddit). Rien pour monter ni télécharger une vidéo Instagram ; pour les sites à connexion, il reprend la session de son Chrome, et l'auteur prévient que le compte peut être limité. Lu sans être lancé. |
  | **MoviePy** | MIT | Non intégré : bibliothèque de montage Python qui fait doublon avec notre rendu FFmpeg + Cairo, en plus lent. |
  | **Doc Python de Blender 5.3** | Documentation | Référence pour scripter Blender (suivi de caméra 3D, écrans flottants). Gardée hors du dépôt (100 Mo) ; la doc en ligne suffit. |
  | **Theatre.js** (reçu le 2026-12-22) | cœur Apache-2.0, éditeur visuel **AGPL-3.0** | Écarté : son intérêt est l'éditeur ; le cœur double nos courbes et ressorts. |
  | **awesome-motion-animation** (reçu le 2026-12-22) | liste CC BY 4.0 | 47 liens, pas de code. En ressort **Lottie** via `@lottiefiles/dotlottie-web` (MIT, 5,7 Mo) : essayé dans Node, transparent, mêmes images à chaque rendu, 2,7 ms/image en 600×600, sans navigateur. **Retenu** (tâche 11) ; licence de chaque animation à vérifier. |

- **Briques open source évaluées le 2026-12-22** (licences lues à la source ; rien n'est encore installé ni mesuré) :
  | Besoin | À utiliser | Écarté |
  |---|---|---|
  | Motion design | **Notre moteur (décidé, § 6).** Abandonné : HyperFrames (Apache-2.0, `npx hyperframes`, Node 22.19+) : 452 blocs et composants HTML, dont **142 seulement** à contenu modifiable en format libre ou vertical, rendu transparent (`webm`, `mov` ProRes 4444). **415 des 452 utilisent GSAP** : gratuit, usage commercial compris, mais pas open source et interdit dans un éditeur visuel d'animations sans code concurrent de Webflow. Donc ne jamais copier GSAP ni ces blocs dans le dépôt. Télémétrie active par défaut : la couper (`DO_NOT_TRACK`) | Remotion (payant au-delà de 3 personnes), `lottie` Python (AGPL) |
  | Détourage | **BiRefNet_lite** (MIT, 178 Mo), **BEN2** base (MIT, 381 Mo), **SAM 2** (Apache-2.0) pour suivre le même sujet d'une image à l'autre | MatAnyone (licence S-Lab), SAM 3 (licence Meta), CorridorKey (CC BY-NC-SA + conditions) |
  | Suivi de points | OpenCV (déjà là), puis **TAPIR / TAPNext** (Apache-2.0, poids compris) | CoTracker (CC BY-NC) |
  | Ralenti fluide | **Practical-RIFE** ou `rife-ncnn-vulkan` (MIT) | — |
  | Stabilisation, fond vert, égaliseur, dé-esseur | **filtres FFmpeg** `vidstab*`, `chromakey` + `despill`, `equalizer`, `deesser` (présents dans FFmpeg 6.1 d'Ubuntu ; à vérifier sous Windows) | Gyroflow (GPL) |
  | Voix | **DeepFilterNet** (MIT/Apache), sinon ClearerVoice (Apache-2.0) ; **Demucs** (MIT) pour isoler la voix d'une musique | pedalboard, matchering (GPL) |
  | Qui parle à l'image | **LR-ASD** (MIT), sans jeton contrairement à pyannote | — |
  | Couleur | nos looks + `colour-science` (BSD) | color-matcher (GPL) ; packs de LUT « film » : origine des fichiers incertaine |
- DaVinci Resolve 21 (06/2026) et 21.1 (09/2026) : comparaison faite le 2026-12-22, ne pas refaire. Retards : motion design ; absents : détourage,
  suivi, 3D, vitesse variable, stabilisation, fond vert. Le but est d'égaler les **résultats** sur les formats de l'utilisateur, pas le nombre d'outils.

## 5. Branches d'avant la consolidation (archives, ne plus développer dessus)
| Branche | Contenu | Sort |
|---|---|---|
| `eager-faraday-hwmbir` | Produit consolidé (inclut `lucid-knuth` et `upbeat-hypatia`) | **Base de `main`** |
| `lucid-knuth-x7govk`, `upbeat-hypatia-kdm3ic` | Ancêtres d'eager-faraday | Inclus |
| `cool-rubin-n1f0oy` | Grille de review + journal des corrections | Porté → `docs/review/` |
| `modest-faraday-g7t55z` (inclut `zen-clarke`, `modest-maxwell`, `wonderful-ritchie`) | Python : **287 transitions** (xfade + 214 GL, `cutkiller/transitions/`), moteur d'animation (12 préréglages, scripts Python `frame(t)` et pages HTML), banques de sons | Sons portés en TS. **212 transitions GL portées** (les xfade font doublon ; 2 GL à texture écartées). Animations : à porter (§ 6) |
| `jolly-dirac-mo7uxs` | Python + **Remotion** (`studio/src/EditorialReel.tsx`, `MotionDesign.tsx`, `BeatCut.tsx`), tri des rushs, générateur de musique | **À porter pour le motion design** (§ 6) |
| `gifted-darwin-sn0oiy` | Repart de zéro en Python (transcription, retakes, shorts) + 470 fichiers tiers non branchés (`third_party/` : ghost-editor, claude-shorts) | Abandonnée : doublon moins complet. `install.ps1` repris et adapté. Bibliothèque SFX CC0 de ghost-editor : piste si Freesound ne suffit pas |

Lire une archive sans la checkout : `git show origin/claude/<branche>:<chemin>`.

## 6. Prochaines étapes (ordre d'impact)
> **Cahier « MotionEngine » reçu le 2026-12-29** : comparé au code dans `docs/mouvement.md`, sept étapes. **Étapes 1 (raccords), 2 (caméra d'un plan fixe) et 3 (trois titres) : FAITES, avis attendu.** Décidé avec lui : sans Motion Canvas, pas de dossier à part. **Étape 4 (cartes et schémas) : FAITE le 29/12**, avis attendu. **Étapes 5 (passages) et 6 (`motion-check`) FAITES le 29/12**, avis attendus. **Étape 7, particules : FAITE le 29/12**, avis attendu. Elles suivent la caméra du plan (tâche `camera-path`). Vérifié sur sa carte : 1 min pour 2 s en 1080p (`rendus-3d\code-15255f9`, à jour par `git fetch`). Reste : particules proches qui défilent plus vite quand la caméra avance, arrivée progressive, son ; caméras 3D, fumée ; et laisser le montage automatique poser lui-même les mouvements de caméra, si les essais lui plaisent.
>
> **Feuille de route reçue le 2026-12-28 (6 phases), Phase 0 faite : `ARCHITECTURE_AUDIT.md`.** « Ne réécris pas tout immédiatement. » 17 critères sur 26 faits, 7 partiels, 2 absents (Blender relié,
> particules). Ordre conseillé : une fiche par effet, bibliothèque d'effets, trois formats d'un projet, couleurs et 4K, pont Blender, interface en dernier. **« Commencer par les effets » (2026-12-28).**
> **Fiche par effet : filtres FAITS** (18 anciens identiques au bit près, 12 neufs tirés de ses vidéos, un dossier chacun). **8 modèles de motion design FAITS** (28/12, images identiques, `docs/modeles.md`). Reste : les recettes de montage.
> **« Viser Himachal » (sa vidéo cible du 2026-12-28) : TOUTE LA STRUCTURE FAITE**, `montage --postcards --open personne.mp4 --title "petits mots | NOM" --sky couchant.mp4 [--sky autre.mp4] --object fleur.mp4` : personne gardée devant les
> colonnes puis effacée en blanc, bandes en 3 à-coups, lettres qui défilent, rafale, puis **ciel remplacé et personnes qui arrivent une à une** (`workers/cutkiller_workers/sky.py`, étape `sky`). **Avis attendu.** **Couleurs FAITES** : style `postcard`,
> réglé sur des mesures de l'original. **Fleur FAITE** (`--object`, tâche `thing`, SAM 2.1 : l'objet sans la main). Reste : personnes qui surgissent dans leur propre décor (deux prises sur trépied), petits mots du titre sur la neige, bleus plus canard, et surtout **SES plans**. Un objet : petit, vif, près de l'objectif, loin des bords haut et bas. Pour ses plans : trépied, personnes debout sur une crête devant le ciel. Rafale à 8 images/s : prévenir pour les flashs.
> **Quatre edits d'après ses 4 vidéos du 28/12 (createee, jason, basil, iso) : FAITS, avis attendu.** Leurs sons d'origine, autorisés par lui, restent hors du dépôt, comme les plans (Adobe Stock gratuit). Notes 87, 83, 85, 91 ; « Tokyo » repris le 29/12 (v3 : 92), avis attendu. Suite possible : une recette par edit, avec SES plans
> (voitures de nuit, un grand mouvement d'ouverture, des plans filmés en bougeant). Les scripts de ces montages étaient temporaires ; les outils sont dans le dépôt.
> **Moteur d'étalonnage intelligent (cahier des charges du 2026-12-29, 12 parties, 7 étapes)** : plan et état dans `docs/couleur.md`. « Progressif, sans développer les douze à la fois. » **Étape 1, fondations : FAITE**
> sur des vidéos recodées, **pas encore sur un vrai fichier de caméra** (lui demander un plan HDR ou log s'il en a). **Étapes 2 (rapport), 3 (correction), 4 (looks) et 5 (accord des plans) : FAITES, avis attendu.** **Étape 6 (validation, `colour-check`) : FAITE le 29/12**, avis attendu. Suite : 7, DaVinci Resolve ; poser l'accord dans le montage automatique. Règles : jamais d'image générée, jamais deux conversions, mesures séparées, pas de note unique, une lumière chaude ou froide n'est jamais neutralisée toute seule.
> Il veut (28/12) : **tout enchaîner, un seul résultat à la fin, le moins de tokens possible**.
> **Contrôle Mac** (son accord du 28/12) : seulement sur `main` et à la demande (Actions > Platforms > Run workflow), faute de Mac libres chez GitHub ; Windows et Linux restent sur chaque PR. Le lancer avant une fusion qui touche l'installation.
> Plans libres de montagne : archive.org, série `Flickr-…` (CC BY / BY-SA) ; Wikimedia Commons refuse vite (429).
> **« Mettre dans l'outil » FAIT : `--from-start`** (`packages/montage/src/intro.ts`). Son avis sur la maquette v2 : **75/100**. Intro sur les percussions « exceptionnelle » : **ne plus y toucher**. Ses règles pour la suite :
> 1 ou 2 mosaïques en 35 s, pas 5 ; moins de répétitions ; plans courts ; après la frappe, **alterner bruit sourd et percussions**, puis un **coup d'accélérateur** quand ça s'endort ; regarder vraiment ses vidéos.
> Version 3 faite selon ces règles (fermeture jusqu'au noir, images empilées, balayage, éclair) ; **avis attendu**.
> **D'abord (2026-12-28, « Partir de ma vidéo »)** : `docs/superpowers/plans/2026-12-28-partir-de-sa-video.md`. Attendu : ses rushs dans `CutKiller\rendus-3d\ma-video`.
> Il a choisi un **montage en musique** et donné son morceau (« will u still be dere », 126 BPM, frappe à 18,96 s ; jamais dans le dépôt). 14 modèles Instagram envoyés, 11 vidéos vues :
> `docs/research/references-montage-musical.md`. Fait : `--open`, titre en blocs, `night-blue`, `cream` ; essai « dernier métro » : « **Bonne direction** ». Il veut en plus : **partir du début du morceau**, plus dynamique sur les percussions, mosaïques et clonage (maquette de 34 s, voir le plan). **Suite, par ce qui revient
> dans ses modèles** : un titre par partie (TOKYO, KYOTO…) avec police qui change à chaque temps ; bandes noires qui se ferment avant une reprise ; grille où chaque case vit ;
> étiquettes fines qui suivent les objets. Défaut connu : une personne de dos ou de profil peut avoir la tête coupée par les bandes (visage non détecté).
> Plans libres en session cloud : `https://assets.mixkit.co/videos/<n°>/<n°>-1080.mp4`. crawl4ai testé hors dépôt : marche avec le Chromium présent (`cdp_url`), sites ouverts seulement.
> **Demande du 2026-12-22** : mettre à niveau chaque catégorie en retard sur DaVinci et améliorer les correctes, avec le plus d'open source
> possible (§ 4). Ordre proposé : (1) motion design et Claude directeur artistique ; (2) détourage ; (3) son ; (4) vitesse, stabilisation,
> fond vert ; (5) étalonnage par zones ; (6) recadrage sur la personne qui parle ; (7) suivi et 3D ;
> (8) émission et réactions.
> **Chantier 1, motion design : FAIT le 2026-12-23** (« tout en maison », sans moteur externe). Avant/après du Short Hurley jugé par
> l'utilisateur : « **Après est mieux** », avec les animations choisies par Claude (`place_motion`). Mesures : `docs/BENCHMARK.md` ; restes :
> `docs/review/MOTION-RESTE.md` (les illustrations sont triées depuis le 24/12). Design et plan : `docs/superpowers/`.
> **Exécution économe demandée par lui** : règles dans `docs/review/BILANS.md`, elles priment sur les skills.
> **Polices et sons, demandé le 2026-12-23** (« edits les plus smooth et engageants possible, sans friction ») ; questions posées avant de coder.
> - Module de choix des polices. Texte : Geist, Satoshi, Manrope, IBM Plex Sans ; titres : Bricolage Grotesque, Clash Display, Instrument Serif,
>   DM Serif Display. Licences lues à la source : six sont sous OFL, copiables dans le dépôt ; **Satoshi et Clash Display non** (licence ITF 2.0 du
>   2026-08-17 : ni dépôt public, ni police proposée au choix dans un outil) ; seule voie : une police que l'utilisateur installe lui-même.
> - Bruitages : « pas 50 à la seconde », pas répétitifs, s'inspirer de ses vidéos. Mesure (Short Hurley, 42 s) : 12 à 15 bruitages, soit 17 à 21 par
>   minute, tirés de 8 sons synthétisés. Banque reçue le 2026-12-23 (voir plus bas).
> - **Ses réponses (2026-12-23)** : paire A par défaut (titres Instrument Serif, sous-titres Geist, remplacé le 24/12 par Instrument Sans) ; une paire par vidéo, **choisie selon le ton**,
>   qu'il peut imposer ; bruitages aux **moments forts seulement** (5 ou 6 pour 40 s) ; sons libres **et** les siens ; lui faire écouter avant d'adopter.
> - Sa banque : 4 archives (« Ultimate », « Random », « My favorite », voix d'anime ; 1 607 fichiers), sans licence, avec des sons Epidemic Sound,
>   Zapsplat et Mixkit, des extraits d'anime et des chansons. **Jamais dans le dépôt** ; lues dans la session cloud, à garder sur son PC.
> - **Bruitages FAITS le 2026-12-23** (`docs/SONS.md`) : `audio.sfx.maxPerMin` + `minSpacingS` (6 sons au lieu de 15 sur Hurley), 12 vrais sons CC0,
>   dossier personnel `%APPDATA%\cutkiller\sons\{passage,titre,detail,montee,chute}`, volume qui suit la voix. Il a demandé de **tout passer au crible,
>   même le hors sujet** (sabres, voix, ambiances : « des choses qui nous différencient ») : écoutes 1 à 71 envoyées, puis trois versions du Short
>   (anciens sons, libres, les siens). « Choisis pour moi » : sons libres par défaut.
> - **Son verdict (2026-12-23)** : préfère **la version avec ses sons**, plus quelques sons libres doux ; **ni métal, ni robot, ni glitch : « juste un
>   woosh »**. Fait : souffles et tissu aux passages et aux titres, clic doux aux listes, son « glitch » retiré des profils.
> - **Polices FAITES le 2026-12-23** : quatre paires (`--look editorial|modern|classic|clean`), éditoriale par défaut, choisie selon le ton, sous-titres de la
>   même famille. Un sous-titre qui répète une animation à moitié ou plus disparaît (il a montré « Selected to fly » + « FLIGHT ABOUT TWO » : « c'est pas beau »).
> **« Est-ce qu'on est au niveau pro ou des noobs ? » (2026-12-23)** : jugé sur planches, exécution propre mais mise en scène débutante (le plan caché
> par un fond flou, comme une diapositive ; aucune profondeur). Plan en 8 tâches, maquette envoyée ; il a choisi « **Musique d'abord** », ce plan vient donc après :
> `docs/superpowers/plans/2026-12-23-motion-design-pro.md`. MODNet (Apache-2.0, 25 Mo) essayé : 0,53 s par image, sans carte graphique.
> **« Lancer le motion design » (2026-12-24)** : tâches 1 à 4 FAITES : détourage (MODNet), titre en profondeur, sous-titres à deux voix, listes et mots
> posés dans le plan au lieu d'une diapositive. Refus connu : contre-jour très serré.
> **« Continuer le motion » (2026-12-24)** : tâches 5 à 7 FAITES : flou de vitesse et dérive lente (rien ne reste figé), titre qui sort d'un trait dessiné (`enter: "stroke"`),
> un mot énorme et le reste petit à côté de la personne, contrôles (même entrée deux fois, ligne trop petite, plus de deux polices). **Écarté après essai : le mot rempli
> par une image**, illisible avec nos polices fines (chez ses modèles, « ICELAND » est en lettres très épaisses). Tâche 8 FAITE : trois Shorts, une version large, planche et notes (dans le plan) ;
> **son avis attendu**. Bon : calage, polices, mouvement, profondeur. Moyen : taille, variété. Faible : couleurs (jaune sur fond clair). Très gros plan : aucun titre n'y entrait.
> **« Corriger les gros plans » (2026-12-24)**, tâche 8 bis FAITE d'après sa maquette : en vertical, l'image glisse dans une fenêtre plus petite qui montre plus
> du rush (`aside.window`), visage entier, titre au-dessus sur fond sombre ; titres en minuscules, ligne forte en italique ; fins de titre pendantes coupées ;
> un sous-titre ne redit pas les mots du titre qui vient de partir ; zoom réduit quand il pousse un sous-titre sur le front. Ne sert pas à un rush déjà vertical (rien de plus large à montrer).
> **« Passer aux couleurs » (2026-12-24)**, tâche 9 FAITE. **Ses réponses** : teinte **prise dans l'image** ; sur fond clair **texte foncé**, image inchangée ;
> même teinte sur **les mots et les fonds**, jamais sur l'image filmée ; pas de couleurs de marque, **l'outil choisit** (une palette par vidéo). Essais : bleu pour les rushs
> français et anglais, bleu-violet pour le plan au fond violet, or, olive ou rose sur ses modèles. « Seulement 4 couleurs ? » : planche de 4 versions, il a choisi
> « **D · Deux teintes vives** » et la 2e aux « **moments forts seulement** » : `second` = mot fort des titres, jamais sous-titres ni listes ; prise dans l'image, même un écusson ;
> un orangé devient or (trop proche de la peau) ; pas de 2e couleur dans l'image (rush français) → une seule teinte vive. Sur fond clair, encre de la 1re teinte. Restes : sous-titres blancs avec ombre
> même sur une fenêtre claire (à cheval sur la veste). Les calques exportés pour DaVinci prennent la même encre que le rendu depuis le 26/12.
> **3D (2026-12-24)**, tâche 10 FAITE. **Ses réponses, sur maquettes** : **les quatre** (écrans, titre en volume, objet, caméra dans le plan), matière « **1 · Satiné** »
> (ni verre ni métal), « **Moments forts** » (1 ou 2 par Short). Extraits envoyés : « **Valider la 3D** ». Restes : gros plans serrés sans objet ni volume (pas de place) ; trois
> écrans, version large et objets autres que la Terre vus sur planche ou en test, pas dans un vrai montage ; environ 2 images/s pendant une scène. Depuis le 26/12, `in3d` (volume, camera, none) dans `place_motion` : une demande prend la place d'un choix automatique, toujours 1 ou 2 par Short.
> Le liseré noir du rush Hurley (6 px en haut) est corrigé : `darkEdge` à l'analyse, cadre juste à l'intérieur (`clean-edges`), vidéos d'illustration comprises.
> **« Trier les illustrations » (2026-12-24)** : FAIT. Chaque image est comparée à la phrase où le mot est dit ; un nom d'un seul mot (Boeing, Tesla, Apple) est jugé sur
> la phrase **sans le nom** ; seuils réglés sur 215 images triées à l'œil. Une image fausse vaut moins que l'orateur : mieux vaut rien. En vertical, chaque vidéo est cadrée sur son sujet (5 cadrages jugés). Reste : un métier dont l'extrait
> ne dit pas le domaine (« pilote » de bateau montré en avion) ; un nom dont la phrase ne dit rien n'a pas d'image.
> **Demandes du 2026-12-24** : (a) « retravaille les fonts pour les sous titres normaux […] c'est **crispant** » (Geist gras) : FAIT, il a choisi
> « **A Instrument Sans** » (éditorial, par défaut), graisse fine dans les trois autres looks ; ne pas revenir au gras. « **Les sous-titres doivent s'adapter au visage et
> aux contraintes des réseaux sociaux** » : FAIT (passe `caption-room`) : très gros plan → image du plan remontée (`raise`), bas fondu dans le noir sous
> l'interface ; sinon le sous-titre bouge (`y`), sous la bouche puis au-dessus des yeux ; contrôlé par `captions.safe-zones`. Rush français : 38 sous-titres
> sur la bouche → 0 ; les trois autres rushs inchangés ; (b) « un module pour le choix
> des **couleurs** […] pour le thème de ton edit » : FAIT ; (c) « un module pour des **animations 3D** » : FAIT.
> **7 modèles reçus le 2026-12-23, « ce que je voudrais atteindre »** : montages de voyage **en musique, sans parole** (mosaïques, sujet détouré sur
> décors changeants, titres révélés, rafales calées sur le son). Analyse, mesures et manques par impact : `docs/research/references-montage-musical.md`.
> C'est un format que CutKiller traite à peine : **chantier « montage en musique », placé en 2e par l'utilisateur
> le 2026-12-23**, juste après le motion design ; les autres suivent dans l'ordre ci-dessus. Approche « recettes musicales » choisie par lui ;
> design **validé par lui le 2026-12-23** : `docs/superpowers/specs/2026-12-23-montage-musical-design.md`. Plan en 13 tâches, **validé par lui le 2026-12-23**, par sous-agents :
> `docs/superpowers/plans/2026-12-23-montage-musical.md`. **FAIT le 2026-12-23**, avec sa demande du même jour : « adapte-toi au type de musique »
> (§ 1 bis du design). Essais sur trois musiques envoyés : « **Rythme validé** ».
> **Aucun bruitage dans un montage en musique** (« c'est la musique qui fait tout », 2026-12-23) : souffles retirés, ne pas en remettre.
> **Mieux juger la musique : FAIT le 2026-12-25** (§ 1 ter du design). Ses choix : ambiance, coups, structure et paroles ; plans qui vont le mieux + une ligne
> d'avertissement ; coups exacts aux moments forts seulement. Limites : ambiance et paroles pas vérifiées à l'oreille ; aucune parole n'a encore amené un plan
> sur ses deux essais ; retour du refrain utile surtout sur les montages longs ; environ 1 Go de modèles téléchargés une fois.
> **Son avis (2026-12-25)** : « Loser » « **c'est top** », le morceau sombre « **je ne ressens rien** » (l'extrait sautait le calme et partait sur l'explosion) : refait, « **Morceau sombre validé** ». Ne plus changer ces deux montages : les rejouer après chaque réglage.
> **« Quand la guitare fait son petit accord, ça accélère : mets plein d'images »**, à la fin aussi, « une petite mosaïque » : FAIT (phrases rapides, § 1 ter). S'inspirer de ses modèles
> (clonage et autres effets sur ces accords) sans cloner là où ça n'a pas d'intérêt. Ensuite : sur une dizaine de ses 37 morceaux, l'explosion tombe à un demi-temps de la
> grille et n'est pas utilisée. **FAIT** : la grille avait un demi-temps d'écart ; elle repart de l'explosion (`through_drops`), 11 morceaux sur 36 retrouvés, « Loser » et le sombre identiques.
> **« Fais-moi un edit de voiture de course » (2026-12-25)** : morceau 36 de sa playlist, 28 photos Unsplash (licence libre) animées par la caméra + un compte-tours Mixkit (« Free »).
> Un morceau sans ambiance nette mais qui explose d'au moins 10 dB est traité comme violent ; l'attente prend les plans sombres et calmes. À corriger : l'accord de lumière entre plans
> assombrit les flammes et éclaircit la nuit, neutralisé à la main ici. Plans libres accessibles en session cloud : Unsplash et Mixkit ; pas DVIDS (compte), ni Commons (429).
> Son avis : « **un peu bâclé** », il veut « des vidéos et **pas juste des images** ». **Refait** avec 35 plans vidéo Pexels, morceau 14 (explosion à 4,51 s), sans effet : avis attendu. **Un edit = de vraies vidéos par défaut.**
> Pexels marche **sans clé** en session cloud : `https://www.pexels.com/download/video/<id>/` ; les identifiants se lisent dans les liens des pages de recherche (Firecrawl).
> Ce qui marchait à la main est passé dans l'outil : mode `--action` (§ 1).
> **Vidéo envoyée le 2026-12-25, « t'es capable de faire ce genre de choses ? »** (sponsor CarVertical d'un vidéaste auto, 1 min 58, 16:9) : personne filmée puis incrustée dans des décors
> qui changent (garage de Noël, cockpit, plage), un gag dessiné par phrase, costumes, fausses fenêtres, séquence du sponsor en motion design (36 à 53 s), secousses et très gros plans.
> Réponse donnée : motion design, détourage, titres, zooms, sons = oui ; décor remplacé, objets ajoutés derrière et devant la personne = à construire ; idées de gags = proposées, à valider par lui.
> **Commencé le 2026-12-25, utilisé dans une vidéo seulement s'il le demande.** Essai de 10 s envoyé, sans fond vert (détourage MODNet, bord net sur 12 s) : A décor filmé (garage flouté, teinte et
> lumière rapprochées, changement calé sur un geste), B collage (contour blanc, trame, voitures découpées, 8 images/s), C fenêtres vidéo derrière et devant. « A décor filmé » dit-il.
> Module écrit (`docs/decors.md` : `place_decor`, `find_object`, objets 3D libres), puis **refusé sur le premier rendu : « ce n'est pas du tout ce que j'attends. Je veux des animations de haut niveau »**, et
> « je ne parlerai pas du même thème mais je veux avoir les mêmes animations et rendus 3D ». Le défaut : des objets posés autour d'une personne fixe, alors que chez son modèle toute la scène est animée.
> **Nouvelle voie : une scène 3D entière par passage, calculée par Blender** (outil externe, `bpy`), chorégraphiée d'après sa vidéo relevée image par image. Premier passage refait : le cadeau
> (`docs/research/scenes/cadeau.py`, 4,4 s, 133 images en 720p : 65 min sur 4 cœurs, tests lancés en même temps ; fumée = le plus lent).
> Deuxième passage : l'objet qui vole, cogne les bords et retombe (`voiture.py`, 3,6 s), réglages communs dans `stage.py`. **« Oui, fais les autres » (2026-12-26) : niveau validé pour ces deux passages.**
> Puis `calendrier.py` (6 s, **« Calendrier validé »**, 2026-12-26) et `imprimante.py` (6,5 s), thème de démonstration : l'espace (photos NASA). **Scènes pilotées par les mots** : essai envoyé le 2026-12-26 avec une voix de synthèse (`cues.py`, calendrier de 11,5 s, deux images d'écart au plus), avis attendu ; pour ses vraies vidéos, 20 à 30 s de lui sur son thème.
> **Scènes pilotées par les mots, « Valide le plan » (2026-12-26)** : `docs/superpowers/specs/2026-12-26-scenes-par-les-mots-design.md`. Quatre scènes réglables ; Claude propose phrase, scène et mots, rien
> sans son accord ; horizontal d'abord. **Les quatre scènes suivent les mots** (`beats.py`, mode d'emploi dans `docs/decors.md`), brouillons horizontaux
> faits pendant son absence (« essaie d'avancer un maximum sans mon autorisation ») : cadeau, microscope qui vole, calendrier, imprimante. **Son avis attendu sur les quatre**, puis calculs finaux et vertical.
> **« voilà d'autres modèles à faire » (2026-12-26)** : sa vidéo de 29 techniques, analysée au § 3. Un modèle par famille d'abord : `anneau.py`, `ruban.py`, `portique.py` (3D), `ecran.cjs` et `chiffre.cjs` (sans 3D, 30 s de calcul),
> brouillons envoyés, **son avis attendu**.
> **Filtres (« un module pour des filtres d'images ou de personnes », 2026-12-26) : FAITS**, planche et deux vidéos envoyées ; il doit choisir ses préférés. Limite : mains très rapides trouées sur les filtres de personne.
> **« Détourage et lumière » (2026-12-26)**, son choix parmi les points faibles notés : `person.py … room` (compare à la pièce vide, caméra fixe) et `shade=`/`edge=`/`tint=` (`docs/decors.md`). Ruban, anneau, portique et cadeau refaits et envoyés (notes 88, 80, 82, 89), **son avis attendu**. Microscope, calendrier et imprimante pilotés par les mots gardent l'ancien détourage.
> **Sa règle (2026-12-26) : « fais en sorte que l'anneau ne traverse aucune partie du corps »** : ce qui entoure une personne passe devant ou derrière elle, jamais au travers, bras tendus compris. Le ruban est élargi en ovale ; l'orbite des planètes la respectait déjà ; la boîte du cadeau coupait l'épaule, corrigé.
> **Test principal de GitHub : 17 min, chaque envoi annule celui en cours** : regrouper les envois, et lire sa conclusion (`cancelled` n'est pas une réussite, la notification ne le dit pas).
> **« Tu fais la correction et ensuite tu fais ton boulot », « avance un maximum sans autorisation » (2026-12-26)** : planètes corrigées, puis treize modèles de sa vidéo refaits et envoyés, **son avis attendu** :
> texte géant, fiche, écran-titre, papier, bande-annonce, site 2000, carte de jeu, classement, étiquettes, mot géant et bandeau, notifications, typographie empilée, photos (`docs/decors.md`, notes dans `BILANS.md`). Les derniers (03, 14, 17, 22, 24, téléphone du 02) : ligne « Faire les 5 modèles » plus bas.
> **« Produit espace inventé » (2026-12-26)** : 07, 08, 21, 23, 25, 28 faits en un film de 25 s, veilleuse « Lunorbe » (`produit.py`, `boite.cjs`, `pub.cjs`), voix Kokoro ; aucune personne filmée n'y paraît (on croirait qu'elle recommande le produit). **« C'est top » (2026-12-27)**, sauf le son des prix, « horrible » : `soft-toggle` (bip aigu) remplacé par un « plop » grave (**« Garder le plop »**), cartes en glissé de tissu ; portique corrigé aussi. Ne plus mettre `soft-toggle` ni `slide-pop` étiré dans ses vidéos. 24 modèles sur 29 faits.
> **Audit vitesse et qualité (2026-12-27, demandé par lui)** : `docs/review/AUDIT-VITESSE-QUALITE.md`. **« Lancer lots 1 et 2 »** : codés le 2026-12-27, ×1,75 mesuré ici ; restent les mesures sur son PC (une demande groupée : `pnpm bench:render --jobs 1, 2, 4, 6, 8`, halo par la carte), puis le nombre de processus par défaut. Lots 3 et 4 **pas lancés**. Plan :
> `docs/superpowers/plans/2026-12-27-vitesse-qualite.md`, 12 tâches en 4 lots (gains rapides ; rendu par morceaux ; contrôle qualité et modèles ; définition et couleurs).
> Avant le lot 4, lui demander avec quoi il filme et s'il veut 1440p ou 4K. Chaîne 10 bits repoussée : gain mesuré faible.
> **« Faire les 5 modèles » (2026-12-27) : les 29 modèles de sa vidéo sont faits.** `appli.cjs` (17, 22, 24 : « Lunorbe, l'appli », 22 s), `icones.py` (03, 8 s), `telephone.py` (14 et téléphone du 02, 7 s), en 1080p avec sons,
> **son avis attendu**. Contours des personnes lissés (`lisse.py`), à passer aussi sur cadeau, ruban et texte géant s'il veut les refaire. Suite : microscope (74) et imprimante (78), les plus faibles, puis versions verticales.
> **« Peux tu augmenter la qualité du rendu » (2026-12-26)** : tout sort désormais en **vrai 1080p** (réglages dans `docs/decors.md`). Onze scènes dessinées envoyées ; calendrier envoyé aussi. Cadeau, microscope, imprimante, anneau, ruban, portique, texte géant et fiche : **« Utiliser mon PC »** ; `rendus-3d/LANCER.bat` les fait dans une fenêtre visible (`pc_tout.py`), films dans `rendus-3d/videos` (1 h 45 pour les huit : 45 min de découpes, puis 3 à 17 min par film). **Finis et regardés le 2026-12-27.**
> **Ses défauts relevés (2026-12-26)** : « ça rentre dans le soleil, c'est pas normal » → **rien ne traverse rien**, objets entre eux compris ; « une transition moche à souhait » → c'était l'habillage de la vidéo NASA :
> **la vidéo finit avec la scène**, et le rush se vérifie image par image à ses deux bouts (cercles, volets, carrés de couleur).
> **« Sons plus variés » (2026-12-26) : « c'est pas mal les sons »**, à étendre aux autres scènes : `docs/research/scenes/son.py` donne à chaque chose son bruit (carton, papier, souffle grave, objet posé), calé sur les mêmes mots, sans refaire les images ;
> il dit si un son est caché par la voix. Woosh gardé pour les grands mouvements, ni métal ni ressort. 12 sons CC0 dans `sons/`. Fait sur cadeau, ruban, anneau, portique les treize nouvelles, microscope, calendrier et imprimante : partout.
> Reste à faire : la même idée de détourage dans les filtres.
> Rushs d'essai NASA (images-api.nasa.gov, ne pas publier : musique de fond pas forcément libre) : « How Do We Do Research in Zero Gravity » (68,0 à 73,8 s ; 105,2 à 111 ; 122,2 à 127,0) et « Why Does the
> Moon Look Larger on the Horizon » (68,3 à 74,3). Prises de 4 à 6 s au plus : des volets animés les coupent, invisibles pour la détection de coupes ; vérifier une prise sur une planche à 10 images/s.
> Microscope : Objaverse 9562226299a045bab13c3d66f8593208, Eugen Vahrushin, CC BY 4.0, crédit à garder avec la vidéo.
> **« Passe sur mon GPU » (2026-12-26)** : pas de carte graphique en session cloud. `stage.py` prend seul la carte de la machine ; `pc.py` range une scène dans un dossier à double-cliquer sous
> Windows (pas encore essayé sous Windows ni sur une vraie carte). **Il a déjà Blender sur son PC** : `pc.py` s'en sert s'il est en 5.0 ou plus, essayé avec de vrais Blender 5.0 et 5.3 sous Linux.
> Son PC « MSI » (Windows, RTX 4060 8 Go, 16 cœurs, 32 Go, **Blender 5.3**) est ouvert aux sessions cloud depuis le 2026-12-26. **Sa règle : ne rien regarder ni toucher hors du projet** : se connecter au seul dossier
> `CutKiller` (jamais Projet fusee, Downloads, Jeu, SkyNet), et n'y travailler que dans le sous-dossier `rendus-3d` ; le reste est sa propre copie du projet. Un rappel programmé bloque la connexion au PC ;
> écrire un fichier ou lancer un programme y affiche une demande d'autorisation : ne pas s'en servir quand il veut être tranquille.
> Appris : une personne filmée en largeur, bras entiers, avec un geste à chaque choc, fait la moitié de l'effet : à lui demander pour ses propres images.
> Pas faisable ainsi : ses costumes et visages transformés (retouche IA de la personne).
> **Ses 8 sons retenus lui sont envoyés (2026-12-25)** en un dossier prêt à glisser dans `%APPDATA%` ; son avis à l'usage attendu. **Petits défauts corrigés le même jour** : la tête ne passe plus devant
> le mot fort d'un titre (le zoom d'une coupe la jetait dessus : le cadre reste fixe sous un titre), ligne du bas placée quand le menton est le plus bas (l'alerte « sur un visage » était à moitié vraie),
> vraie raison d'une image refusée, plage de volume non jugée dans un montage en musique.
> **Relances demandées par lui** : terminées le samedi 26/12 (dernière à 7 h 15, Paris).
> **Titres** : « about 2 years ago reste même pas une seconde » (2026-12-25) : tout titre reste entier au moins 0,7 s avant de partir ; « le reste est vraiment bien ».
> Ses musiques (« Loser », puis 36 extraits d'une playlist d'« edit audios », hors dépôt) ont montré que l'extrait ratait la montée : il part maintenant
> avant la plus grosse explosion, et garde les temps de la montée.
> Montage **Starship** demandé par lui : photos et vidéos NASA animées (vol 2 filmé par l'avion WB-57 : nasa.gov, bibliothèque FOIA ; Wikimedia bloque
> les téléchargements automatiques). Vidéos : NASA seule. Une partie des images fixes,
> publiées par la NASA, est créditée SpaceX : à citer, droits à vérifier avant publication commerciale. **Ensuite** : faire valider le plan
> `2026-12-23-motion-design-pro.md`. Limites connues : genre non reconnu, seulement mesuré ; une personne de dos au premier plan n'est pas vue ;
> bords noirs de certaines vidéos visibles dans les cases (§ 6.3) ; lecture des cases dans DaVinci non essayée ; rendu 2,1 fois plus long qu'un `auto` (objectif 1,5 :
> copies réduites des plans pour les cases, à essayer).
> **Chantier 8 « émission et réactions » : ajouté par l'utilisateur le 2026-12-22, après les 7 autres** (§ 3, référence Squeezie). Périmètre :
> caler plusieurs caméras sur le son et choisir l'angle ; repérer rires et réactions ; écran partagé oblique scène + réaction ; garder le silence
> avant une chute. S'appuie sur « qui parle quand » (chantier 6). Reste : chercher l'open source, puis design à valider avant tout code.
> Extrait vidéo de 1 à 2 min demandé pour mesurer le rythme et les graphismes.
> **Chantier 5, cible donnée par sa référence minhmigoi** : feuillage vert → orange sans toucher au sujet, masques (ellipse, dégradé, contour,
> personne), avant/après calé sur le temps ; aujourd'hui CutKiller n'a que des looks globaux. Dépend en partie du détourage (2).

0. **La note QA ne suffit pas : regarder la vidéo.** (Vallée n°10 : 93,9 avec un magasin plein écran et un titre qui changeait le sens ; écarté à l'œil.)
   Prochaine référence = l'avis de l'utilisateur sur les n°9 et n°10, noté dans CORRECTIONS.
   Restes des Shorts : trous de 12 s quand rien de concret n'est dit. Sous-titres descendus sous la bouche (0,66 → 0,715, le plus bas permis par la zone sûre) ; ils la touchent encore quand la personne se penche.
   Restes du n°10 (français) : trous de 22 à 24,5 s quand rien de concret n'est dit, 23,976 → 30 i/s (saccade), pas de carte ni de photo d'archive du lieu.
   Restes du n°9 : bégaiements que la transcription n'entend pas (« it's been, it's been »), « you know » collés au mot suivant.
1. **Images, suite** : image détourée qui sort du cadre (avec le détourage).
2. **Détourage IA du sujet** (BiRefNet MIT — archive envoyée le 2026-12-12 : code MIT (468 Ko, sans poids) ; utiliser le paquet/poids Hugging Face `ZhengPeng7/BiRefNet` (MIT) via `transformers`, épinglé en `revision=`, plutôt que copier le code ;
   ou MediaPipe Apache ; **pas** RobustVideoMatting, GPL) : texte derrière le sujet, sujet détouré, découpes animées.
3. ~~Bandes noires des sources~~ : fait le 2026-12-25 pour les lignes de 3 % au plus (pas dans les montages en musique : ceux validés ne bougent pas).
   « you know » en milieu de phrase encore gardés (8 dans l'entraînement n°1).
4. **Graphismes, suite** : placement qui évite le visage, mots-clés en `pop`, CTA de fin, nombres en toutes lettres, barre de progression.
5. ~~SFX enregistrés à la place des SFX synthétisés~~ : fait le 2026-12-23.
6. **Courbe de tension** avant le montage (accroche, relances 3–5 s, fausse résolution, payoff) ; zooms motivés seulement (`emphasis.ts`).
7. **Qualité de sortie** : source ≥ 1080p (Hurley = 720p agrandi ×2,7), agrandissement IA en option.
8. **Leçons des 3 références du 2026-12-12** (§ 3), par impact : (a) cold open et (b) écran « A vs B » **faits** (PR #15) ;
   reste : (c) **shot sequence** d'accroche avec les B-roll, coupée sur le temps ; (d) coupes sur les **creux de la musique**, un morceau
   par chapitre ; (e) QA : un plan long où la caméra bouge compte comme image nouvelle (visite, vlog) ; (f) typo minimale espacée.
9. Sécurité : épingler `revision=` des modèles Whisper/wav2vec2 (S7). Puis : transitions GL choisies par l'éditorial, Motion Canvas, pyannote, Blender.

## 7. Journal (une ligne par session, la plus récente en haut)
| Date | Fait | PR |
|---|---|---|
| 2027-01-02 | Les particules **suivent la caméra du plan** ; lignes parasites supprimées (mesuré) ; calcul réparti sur plusieurs Blender ; vérifié sur sa carte. Comparaison montrée. | 27 |
| 2026-12-29 (13) | **Mouvement, étape 7** : `particles` (Blender) : braises, neige, poussière, derrière la personne. Vidéo de 9 s montrée ; rendu sur son PC à faire. | 27 |
| 2026-12-29 (12) | Les passages vifs **coupent plus vite** (étape `pace`). Avant/après montré (4 → 8 plans). | 27 |
| 2026-12-29 (11) | **Mouvement, étape 5** : `--passage` (7 comportements). Comparaison avec et sans montrée. | 27 |
| 2026-12-29 (10) | **Mouvement, étape 6** : `motion-check` (chaque défaut à part, `--fix`). Vidéo avant/après montrée. | 27 |
| 2026-12-29 (9) | **Couleur, étape 6** : `colour-check` (chaque défaut à part, `--fix`, `--eye`), banc `fixtures/colour-faults.py`. **Mouvement, étape 4** : `map`, `timeline`, `diagram`. Vidéo « grande roue » montrée. | 27 |
| 2026-12-29 (8) | **Mouvement, étape 3** : modèles `curve`, `window`, `morph`, champ `lettering`. **Couleur, étape 5** : `colour-correct --match`, un plan de référence par scène. |
| 2026-12-29 (7) | **Mouvement, étape 2** : commande `camera` (Depth Anything V2 Small). **Couleur, étape 4** : `colour-correct --look`, dix looks neufs, une fiche par look, saturation de pellicule. |
| 2026-12-29 (6) | **Mouvement, étape 1** : transitions choisies selon l'image, dans le bon sens, avec leur raison ; commande `joins`. |
| 2026-12-29 (5) | **Cahier « MotionEngine »** comparé au code (`docs/mouvement.md`) ; méthode de Cullen Kelly notée pour l'étape 4 des couleurs. |
| 2026-12-29 (4) | **Couleur, étape 3** : `cutkiller colour-correct`, film corrigé, avant/après, réglages rejouables ; mesuré sur des plans abîmés exprès. |
| 2026-12-29 (3) | **Couleur, étape 2** : `cutkiller colour-report`, page et JSON par plan ; PySceneDetect adopté (5 fausses coupes contre 43), fondus repérés. |
| 2026-12-29 (2) | **Couleur, étape 1** : `cutkiller colour`, HDR ramené tout seul, 9 profils log par OpenColorIO, refus de convertir deux fois. « Tokyo » v3 : étiquettes refaites (92). |
| 2026-12-29 | **Filtre `handheld`** (caméra à l'épaule) et **lettres dans le désordre ou découpées en bandes** (`scattered`, `slicedFrames` du graphisme `label`) ; **`tracker` refait** (coins, courbes, noms tapés, liens, toile), `track` trouve ses points (`find`) ; edit « Tokyo » v2, hors dépôt | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (9) | **`parts` et `track`**, graphismes `label`, `tracker`, `viewfinder`, écriture anglaise Pinyon Script ; quatre edits d'après ses vidéos | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (8) | **Un modèle de motion design = un dossier** (`effects/motion/<nom>/` : fiche + dessin). Les 8 donnent les mêmes images au pixel près (256 images empreintes de 6 instants) ; contrôle « ce qui est écrit est dit » comparé sur 60 000 cas, aucun écart. Un 9e modèle essayé puis retiré : un dossier, deux lignes. Un dessin modifié est refait seul au rendu suivant |
| 2026-12-28 (7) | **`--object`** : un objet du plan suivant arrive seul sur un paysage, déjà en mouvement, puis le reste de son image autour de lui, comme la fleur d'Himachal. La main qui le tient est laissée de côté. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (6) | **Style `postcard`** : nuages crème, bleus canard, verts olive, lumière basse, réglé sur la vidéo Himachal et mis d'office par `--postcards` (`--look` en choisit un autre). Contrôle Mac limité à `main`. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (5) | **`--sky`** : un autre ciel derrière un paysage (il suit la caméra et éclaire le sol), puis des personnes qui arrivent une à une. Modèle du ciel : `JianyuanWang/skyseg` (MIT, 0,25 s par image). L'outil choisit seul le paysage et l'instant. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (4) | **`montage --postcards`** : la première moitié de sa vidéo cible « Himachal » sort seule de plans libres, mêmes instants que l'original (tempo égal). 3 graphismes neufs (`cutout`, `bars`, `wordmark`), étape `black`, options `ahead` et `bars`. 300 montages ordinaires identiques. Contrôle qualité : le noir voulu et les suites régulières au quart de temps ne sont plus des défauts. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 (2) | **`montage --from-start`** : intro coupée sur chaque coup, personne multipliée, puis bruits sourds, batterie et accélérateur qui ferme l'image jusqu'au noir. 300 montages au hasard identiques à `main` sans l'option. **Phase 0 de sa feuille de route** : `ARCHITECTURE_AUDIT.md`. | PR #27 |
| 2026-12-28 | **Un filtre = un dossier** (`effects/filter/<nom>/` : fiche + dessin, trouvé tout seul). 18 anciens identiques au bit près (72 images comparées), 12 neufs. Vidéo « Himachal » analysée : cible de la bibliothèque. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 | « Montage en musique » pour sa première vidéo, son morceau reçu, 14 modèles analysés. `montage --open`, titre en trois blocs, styles `night-blue` et `cream`, règles de qualité et MCP à jour. 300 montages au hasard identiques à `main` sans l'option. | [#27](https://github.com/BaldW1N69/CutKiller/pull/27) |
| 2026-12-28 | **Rendu ×2,9 sur son PC** (3,8 → 11,0 images/s) : la RTX fait les couleurs, la taille, le halo, le grain et l'encodage. Trouvé en passant : `gl@8` n'avait pas de module pour Node 24, donc ni 3D, ni filtres, ni transitions par shader chez lui ; réglé avec `gl@10` (préversion). **Les 18 polices étaient remplacées sous Windows** : réglé (`windows-fonts.ts`), `doctor` et la CI Windows le contrôlent. Avis critique demandé : 58/100 face à l'objectif, faute de vraie vidéo de lui montée de bout en bout ; il a choisi « **Partir de ma vidéo** ». **README refait** (avec `/council`), vraie démo d'aujourd'hui, chiffres vérifiés par un test. Filtres sur une simple photo réparés. | PR #26 |
| 2026-12-27 (3) | **Rendu 1,75 fois plus rapide** ici, mêmes images : halo et grain en un passage, grain posé une fois sur les images floues, film découpé en morceaux gardés d'un rendu à l'autre. Écoute de la musique réparée sur carte NVIDIA (non essayée sur son PC), son à 384 kb/s. Film du téléphone envoyé (86/100). | PR #26, bâtie sur #20 |
| 2026-12-27 (2) | **Audit vitesse et qualité** : rendu cinéma mesuré à 5,9 images/s ici, halo = 45 % du temps de dessin, un seul fil d'images, sortie 8 bits en 1080p ; cinq étapes proposées. | PR #26, bâtie sur #20 |
| 2026-12-27 | **Les 29 modèles de sa vidéo sont faits** : film de l'appli « Lunorbe », icônes qui se rangent, téléphone et néon. Huit scènes 3D en 1080p sur son PC. Son « horrible » des prix remplacé. Contours des personnes lissés. | PR #26, bâtie sur #20 |
| 2026-12-26 (6) | **Publicité pour un produit inventé** (« Lunorbe ») : les six derniers modèles à produit de sa vidéo, en un film de 25 s. **Vrai 1080p** pour les scènes dessinées, réglage trois fois plus rapide pour la 3D. | PR #26, bâtie sur #20 |
| 2026-12-26 (5) | **Planètes et fins de vidéo corrigées** d'après ses deux captures. **Treize autres modèles de sa vidéo refaits** : texte géant, fiche tamponnée, écran-titre de jeu, monde en papier, bande-annonce, site de l'an 2000, carte de jeu, classement, étiquettes, mot géant, notifications, typographie empilée, photos, tous sonorisés et calés sur les mots. | PR #26, bâtie sur #20 |
| 2026-12-26 (4) | **Filtres** d'image et de personne (18 styles, commande `filter`, posés aussi dans un montage). **Cinq modèles tirés de sa vidéo de 29 techniques** : objets qui tournent autour de la personne, ruban, portique routier, équation en images, chiffre géant ; tous calés sur les mots, à juger par lui. | PR #26, bâtie sur #20 |
| 2026-12-26 (3) | **Quatre scènes 3D pilotées par les mots** (cadeau, objet qui vole, calendrier, imprimante), personne en une prise calée sur la voix, à juger par lui ; dossier PC qui se sert du Blender installé. **Début des mots corrigé** quand une musique couvre la voix (jusqu'à 0,6 s de retard, sous-titres et coupes compris). | PR #26, bâtie sur #20 |
| 2026-12-26 (2) | **Autres passages 3D** (« Oui, fais les autres ») : calendrier **validé** ; imprimante envoyée, à juger par lui. Détourage sur mur clair refait (reflets de la peau gardés, creux du bras vidés, masques gardés). Scènes prêtes pour une carte graphique, jamais essayées sur la sienne. Essai calé sur les mots d'une voix de synthèse envoyé, à juger. **Conversation close à sa demande** : reste son avis sur l'imprimante, cet essai et les deux edits voiture ; calcul en 1080p sur son PC s'il le veut (il faut lui envoyer les images, puis ses autorisations). | PR #20 |
| 2026-12-26 | **Petits défauts** : 3D des titres demandée à la main (`in3d`), encre foncée dans les calques DaVinci, sous-titre qui répétait un titre commencé juste après lui, nombres dits en plusieurs mots faux dans les titres (« mille deux cents » → 100200), courbe qui barrait les chiffres d'un graphique. | PR #20 |
| 2026-12-25 (3) | **Décors et gags** : module écrit, premier rendu refusé (« je veux des animations de haut niveau ») ; passages du cadeau puis de l'objet qui vole refaits en scènes 3D entières avec Blender, à juger par lui. | PR #20 |
| 2026-12-25 (2) | **Edit voiture refait en vraies vidéos**, puis mode **action** dans l'outil : cadre qui suit la voiture, accélérations, lumière gardée, un plan par temps ; explosions retrouvées sur 11 morceaux. | PR #20 |
| 2026-12-25 | **Mieux juger la musique** : le montage suit coups, silences, explosion attendue, phrases de guitare, ambiance et paroles ; mêmes plans Starship, deux musiques, deux montages. **Titres** : le temps d'être lus. Tri des illustrations validé (« le reste est vraiment bien »). | PR #20 |
| 2026-12-24 | **Motion design dans le plan filmé** (tâches 1 à 8 bis) : personne détourée, titres derrière elle, listes et mots au-dessus ou à côté, sous-titres mot à mot à deux voix ; flou de vitesse, trait dessiné d'où sort le titre, un mot énorme ; très gros plans : image dans une fenêtre, titre au-dessus ; sous-titres qui s'adaptent au visage. Couleurs de l'edit tirées des images. **Animations 3D** : titre en volume, caméra, écrans flottants, objets. | PR #20 |
| 2026-12-23 | **Montage en musique livré** : commande `montage`, MCP `plan_montage`/`edit_montage`, 4 contrôles, export des cases, et rythme choisi selon la musique (« adapte-toi au type de musique ») : cordes 9 changements de plan (dont 3 fondus), guitare folk 20, batterie 40, sur les mêmes 19 plans NASA. QA 98,5 à 100. | PR #20 |
| 2026-12-23 | **Motion design « maison » livré** : 8 animations, 4 thèmes, choix par Claude (MCP ou `--ai`), Lottie, sons, contrôles de vérité et de lisibilité, export en calques. Avant/après du Short Hurley : 97,6 → 98,3, « Après est mieux ». Références et plan du montage en musique validés ; bilan à chaque réalisation (`CLAUDE.md`). | PR #20 |
| 2026-12-23 | Sous-titres des Shorts descendus sous la bouche (0,66 → 0,715), réglage choisi sur 10 images des Shorts n°11. | PR #24 |
| 2026-12-23 | **« Teste sur un Short »** : titres animés en 9:16 (hors des boutons ; un chiffre ouvre le Short ; la chute a son titre), compteurs au-dessus des yeux, images toujours plein cadre en vertical (la carte du bas était sous l'interface), mouvement brusque cadré en entier. Entraînement n°11 (Vallée, 2 Shorts de 41 et 20 s) : QA 96 et 97,9, regardés ; la première version avait les mêmes notes avec les compteurs sur les yeux. | PR #23 |
| 2026-12-23 | **« Un autre rush libre »** : interview française à contre-jour (Pierre Vallée, pilote de bateau, Global Lives Project, CC BY 3.0). Corrigé : mots-clés français traduits, images jugées par le récit (ni violence, ni agence, ni magasin, ni régate), sujet mieux illustré et posé là où l'orateur en parle, visage à contre-jour relevé (+1,2 EV), citations entières, « 780 $ », compteurs à côté du visage, images reprises d'un passage à l'autre, en-tête neutre vers l'extérieur (le dépôt y figurait). Entraînement n°10 (long, 3 min 53) : 9 images + 3 vidéos + 6 titres, tous regardés ; plus long trou 46 → 24,5 s ; QA **95,1** (technique 99,5, éditorial 91,1). | PR #22 |
| 2026-12-22 (2) | Design du motion design mixte validé ; 3 références analysées (§ 3) ; plan de construction du chantier 1 écrit et validé avec ses 3 ajouts, exécution par sous-agents ; tâche 1 (preuve HyperFrames) mesurée, relue ; « tout en maison » choisi, design et plan révisés ; Theatre.js et liste de 47 outils évalués. Fusion de `main` : les acquis des Shorts et du français (« 780 $ », chiffre d'ouverture, chute, zones) tiennent aussi avec un thème, dans son rythme. | voir la PR de `claude/charming-feynman-fy2440` |
| 2026-12-22 | **« Comble les trous »** : titres animés, ouverture sans faux départ, « you know » entre virgules coupés, « STS-135 » reconnu comme un nom (vidéo du vrai décollage). Entraînement n°9 (Hurley, long, 2 min 28) : 8 titres + 6 vidéos + 6 images, tous regardés ; plus long trou 16,9 → **8,6 s** ; QA **99,8** (n°8 : 95,3). Réserve : environ 2,7 points viennent de la règle d'accroche corrigée (les nombres en lettres et « you've » comptent) ; à règle égale ≈ 97. 333 tests TS. | PR #21 |
| 2026-12-22 | **Retour utilisateur sur le n°7** : images sans rapport, mini-légendes inutiles, même bruitage partout, remplacer l'orateur. Fait : vidéos libres plein cadre, contrôle visuel CLIP (mon « toutes dans le sujet » du n°7 était faux : jugé au titre), légende seulement pour un nom, 3 whooshs qui alternent, le sujet comble les trous. Entraînement n°8 (Hurley, long, 2 min 31) : 5 vidéos + 7 images, toutes regardées et dans le sujet ; QA **95,3** (technique 99,7, éditorial 91,3 ; n°7 : 93,8 / 88,3). 316 tests TS, 42 Python. | PR #19 |
| 2026-12-22 | Point CutKiller / DaVinci 21 et évaluation des briques open source par catégorie (§ 4), ordre des chantiers proposé, moteur mixte choisi. CI réparée (`semver`, `transformers`, macOS 15). Aucun code produit. | PR #18 |
| 2026-12-12 (5) | **Images dans le sujet** : `topicWords` (noms dits ≥ 2 fois, choses ≥ 3 fois) ; un mot courant n'a d'image que si le titre nomme aussi le sujet (« vehicle » → véhicule SpaceX) ; pas d'image pour le nom de l'animateur (`vocatives` : « Hey, Kristen, »), ni pour les expressions figées et mots génériques ; un nom complet n'est plus coupé. Entraînement n°7 (Hurley, long) : 12 images, toutes SpaceX/NASA (avant : bus de Hong Kong, Gavin Newsom, monolithe, F-86) ; QA 93,8 (technique 99,8, éditorial 88,3 ; reste les trous visuels, § 6.0). 305 tests. | PR #17 |
| 2026-12-12 (4) | **Ménage du profil long** (`montage.cleanup`) : pannes de son coupées en entier (« can you hear me » + « louder », « testing », « mic check » autour), politesses d'ouverture sautées jusqu'à la 1re phrase qui accroche, fin sur la conclusion ; passages `tNN` raccordés sans SFX de section. Entraînement n°6 (Hurley, long) : éditorial **58,5 → 89**, QA 94,1 ; reste les images hors sujet (§ 6 point 0). | PR #16 |
| 2026-12-12 (3) | **Cold open** (profil long : meilleure phrase ≥ 7/10 en tête, glitch, retour au début) et **écran « A vs B »** (type `versus` : oppositions en/fr, deux moitiés + badge VS, gagnant en accent, perdant barré, whoosh par moitié). Planche de rendu vérifiée (16:9 et 9:16, corrigé : encre du gagnant floue, libellé qui touchait le badge). Entraînement n°5 (long, Hurley) : ni l'un ni l'autre ne se déclenche, à raison (pas d'opposition, meilleure phrase trop tôt) ; technique 99,5, éditorial 58,5 → § 6 point 0. 296 tests. | PR #15 |
| 2026-12-12 (2) | PR #13 fusionnée. Analyse de 3 vidéos de référence envoyées (SIMPLE Editing, MKBHD quantique, visite du studio MKBHQ) : rythmes de 3,5 à 26 coupes/min selon le genre, leçons rangées au § 6.8. | PR #14 |
| 2026-12-12 | Retour utilisateur Short n°1 : **70/100** (« un mec face cam, il se passe rien »). Ajouts : **images animées sur les mots-clés** (Commons, Openverse, NASA, Pexels ; plein cadre ou carte, whoosh), **QA éditoriale** = moitié de la note (rythme visuel, illustrations, fin, accroche, bavardage technique), note technique séparée (`--min-technical`), Shorts qui finissent sur la chute. Entraînements n°2–4 sur Hurley : 92,8 → **96,1** (technique 97,2 · éditorial 95,1) ; image du sujet sous l’accroche, images trop proches décalées au lieu d’être perdues, cartes sous les sous-titres (le visage reste visible). | PR #13 |
| 2026-12-11 (4) | **Animations graphiques** (compteur qui pop, pop, slide-in, flèche, cercle, CTA) + pose auto sur les nombres prononcés. **Entraînement n°1** (interview NASA, domaine public) : QA 97/100 mais note éditoriale 41/100 (fin ratée), cf. CORRECTIONS. Corrigés : appels réseau sans délai (blocage `--music`), Docker bloqué par `xvfb-run` en PID 1, shader ArrowWipe (source non ASCII). 268 tests. | PR #12 |
| 2026-12-11 (3) | **Audit de sécurité** (`docs/review/SECURITY-2026-12-11.md`) : faille SSRF IPv6 corrigée, 29 avis de dépendances (via `gl`) et 7 de dev supprimés, sortie MCP `render` restreinte, studio durci. Reste ouvert : épingler les révisions des modèles HF (S7). Workers : 38 tests verts. | PR #12 |
| 2026-12-11 (2) | **212 transitions GL** portées dans le compositeur TS (headless-gl, repli en fondu si pas d'OpenGL), commande `transitions`, contrôle `doctor`, CI et Docker sous Xvfb. Évaluation de 10 outils envoyés (§ 4). Plan : piste graphismes puis détourage (§ 6). | PR #12 |
| 2026-12-11 | Consolidation des 11 branches dans `main` (base eager-faraday). Ajouts : Freesound (`sfx`), Jamendo, Pixabay, clés via `.env`, `doctor` liste les clés, outil MCP `find_sound`, `install.ps1` Windows, `docs/review/`, 4 skills de l'utilisateur. Analyse des 4 vidéos de référence (§ 3). 251 tests verts. | [#11](https://github.com/BaldW1N69/CutKiller/pull/11) fusionnée |
