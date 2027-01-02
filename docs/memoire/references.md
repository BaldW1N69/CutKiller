# Vidéos déjà analysées (ne pas ré-analyser)

Les « § » du texte renvoient à l'ancien `MEMOIRE.md` : § 1 → `commandes.md`, § 3 → `references.md`, § 4 et § 5 → `outils.md`, § 6 → `decisions.md`, § 7 → `journal.md`.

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
