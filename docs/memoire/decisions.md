# Ses décisions et ses avis, avec ses mots

Lire la partie du sujet **avant** d'y toucher. Ce qui est en vigueur est résumé dans `MEMOIRE.md` § 4 ; ici, le détail et l'historique.
Les « § » du texte renvoient à l'ancien `MEMOIRE.md` : § 1 → `commandes.md`, § 3 → `references.md`, § 4 et § 5 → `outils.md`, § 6 → `decisions.md`, § 7 → `journal.md`.

## Priorités, façon de travailler
Il veut (28/12) : **tout enchaîner, un seul résultat à la fin, le moins de tokens possible**.

**D'abord (2026-12-28, « Partir de ma vidéo »)** : `docs/superpowers/plans/2026-12-28-partir-de-sa-video.md`. Attendu : ses rushs dans `CutKiller\rendus-3d\ma-video`.

**Demande du 2026-12-22** : mettre à niveau chaque catégorie en retard sur DaVinci et améliorer les correctes, avec le plus d'open source
possible (§ 4). Ordre proposé : (1) motion design et Claude directeur artistique ; (2) détourage ; (3) son ; (4) vitesse, stabilisation,
fond vert ; (5) étalonnage par zones ; (6) recadrage sur la personne qui parle ; (7) suivi et 3D ;
(8) émission et réactions.

**Exécution économe demandée par lui** : règles dans `docs/review/BILANS.md`, elles priment sur les skills.

**Test principal de GitHub : 17 min, chaque envoi annule celui en cours** : regrouper les envois, et lire sa conclusion (`cancelled` n'est pas une réussite, la notification ne le dit pas).

**Contrôle Mac** (son accord du 28/12) : seulement sur `main` et à la demande (Actions > Platforms > Run workflow), faute de Mac libres chez GitHub ; Windows et Linux restent sur chaque PR. Le lancer avant une fusion qui touche l'installation.

**Relances demandées par lui** : terminées le samedi 26/12 (dernière à 7 h 15, Paris).

## Feuille de route, cahiers des charges
**Cahier « MotionEngine » reçu le 2026-12-29** : comparé au code dans `docs/mouvement.md`, sept étapes. **Étapes 1 (raccords), 2 (caméra d'un plan fixe) et 3 (trois titres) : FAITES, avis attendu.** Décidé avec lui : sans Motion Canvas, pas de dossier à part. **Étape 4 (cartes et schémas) : FAITE le 29/12**, avis attendu. **Étapes 5 (passages) et 6 (`motion-check`) FAITES le 29/12**, avis attendus. **Étape 7, particules : FAITE le 29/12**, avis attendu. Elles suivent la caméra du plan (tâche `camera-path`). Vérifié sur sa carte : 1 min pour 2 s en 1080p (`rendus-3d\code-15255f9`, à jour par `git fetch`). Reste : particules proches qui défilent plus vite quand la caméra avance, arrivée progressive, son ; caméras 3D, fumée ; et laisser le montage automatique poser lui-même les mouvements de caméra, si les essais lui plaisent.

**Feuille de route reçue le 2026-12-28 (6 phases), Phase 0 faite : `ARCHITECTURE_AUDIT.md`.** « Ne réécris pas tout immédiatement. » 17 critères sur 26 faits, 7 partiels, 2 absents (Blender relié,
particules). Ordre conseillé : une fiche par effet, bibliothèque d'effets, trois formats d'un projet, couleurs et 4K, pont Blender, interface en dernier. **« Commencer par les effets » (2026-12-28).**
**Fiche par effet : filtres FAITS** (18 anciens identiques au bit près, 12 neufs tirés de ses vidéos, un dossier chacun). **8 modèles de motion design FAITS** (28/12, images identiques, `docs/modeles.md`). Reste : les recettes de montage.

## Montage en musique
**But premier de l'outil (02/01)** : « faire des edits avec de la musique pour instagram », d'après les vidéos et liens déjà envoyés. Entre recettes, copie d'une référence et « mes plans d'abord », il a choisi
« **Recettes par style** ». Ordre proposé : « Tokyo », puis « Voyage », « Parc », « Nuit en Chine ». Il propose d'ouvrir un compte TikTok pour montrer ce qu'il aime : pas de compte ni de mot de passe, des fichiers.

Il a choisi un **montage en musique** et donné son morceau (« will u still be dere », 126 BPM, frappe à 18,96 s ; jamais dans le dépôt). 14 modèles Instagram envoyés, 11 vidéos vues :
`docs/research/references-montage-musical.md`. Fait : `--open`, titre en blocs, `night-blue`, `cream` ; essai « dernier métro » : « **Bonne direction** ». Il veut en plus : **partir du début du morceau**, plus dynamique sur les percussions, mosaïques et clonage (maquette de 34 s, voir le plan). **Suite, par ce qui revient
dans ses modèles** : un titre par partie (TOKYO, KYOTO…) avec police qui change à chaque temps ; bandes noires qui se ferment avant une reprise ; grille où chaque case vit ;
étiquettes fines qui suivent les objets. Défaut connu : une personne de dos ou de profil peut avoir la tête coupée par les bandes (visage non détecté).
Plans libres en session cloud : `https://assets.mixkit.co/videos/<n°>/<n°>-1080.mp4`. crawl4ai testé hors dépôt : marche avec le Chromium présent (`cdp_url`), sites ouverts seulement.

**« Mettre dans l'outil » FAIT : `--from-start`** (`packages/montage/src/intro.ts`). Son avis sur la maquette v2 : **75/100**. Intro sur les percussions « exceptionnelle » : **ne plus y toucher**. Ses règles pour la suite :
1 ou 2 mosaïques en 35 s, pas 5 ; moins de répétitions ; plans courts ; après la frappe, **alterner bruit sourd et percussions**, puis un **coup d'accélérateur** quand ça s'endort ; regarder vraiment ses vidéos.
Version 3 faite selon ces règles (fermeture jusqu'au noir, images empilées, balayage, éclair) ; **avis attendu**.

**« Viser Himachal » (sa vidéo cible du 2026-12-28) : TOUTE LA STRUCTURE FAITE**, `montage --postcards --open personne.mp4 --title "petits mots | NOM" --sky couchant.mp4 [--sky autre.mp4] --object fleur.mp4` : personne gardée devant les
colonnes puis effacée en blanc, bandes en 3 à-coups, lettres qui défilent, rafale, puis **ciel remplacé et personnes qui arrivent une à une** (`workers/cutkiller_workers/sky.py`, étape `sky`). **Avis attendu.** **Couleurs FAITES** : style `postcard`,
réglé sur des mesures de l'original. **Fleur FAITE** (`--object`, tâche `thing`, SAM 2.1 : l'objet sans la main). Reste : personnes qui surgissent dans leur propre décor (deux prises sur trépied), petits mots du titre sur la neige, bleus plus canard, et surtout **SES plans**. Un objet : petit, vif, près de l'objectif, loin des bords haut et bas. Pour ses plans : trépied, personnes debout sur une crête devant le ciel. Rafale à 8 images/s : prévenir pour les flashs.
**Quatre edits d'après ses 4 vidéos du 28/12 (createee, jason, basil, iso) : FAITS, avis attendu.** Leurs sons d'origine, autorisés par lui, restent hors du dépôt, comme les plans (Adobe Stock gratuit). Notes 87, 83, 85, 91 ; « Tokyo » repris le 29/12 (v3 : 92), avis attendu. Suite possible : une recette par edit, avec SES plans
(voitures de nuit, un grand mouvement d'ouverture, des plans filmés en bougeant). Les scripts de ces montages étaient temporaires ; les outils sont dans le dépôt.

Plans libres de montagne : archive.org, série `Flickr-…` (CC BY / BY-SA) ; Wikimedia Commons refuse vite (429).

**7 modèles reçus le 2026-12-23, « ce que je voudrais atteindre »** : montages de voyage **en musique, sans parole** (mosaïques, sujet détouré sur
décors changeants, titres révélés, rafales calées sur le son). Analyse, mesures et manques par impact : `docs/research/references-montage-musical.md`.
C'est un format que CutKiller traite à peine : **chantier « montage en musique », placé en 2e par l'utilisateur
le 2026-12-23**, juste après le motion design ; les autres suivent dans l'ordre ci-dessus. Approche « recettes musicales » choisie par lui ;
design **validé par lui le 2026-12-23** : `docs/superpowers/specs/2026-12-23-montage-musical-design.md`. Plan en 13 tâches, **validé par lui le 2026-12-23**, par sous-agents :
`docs/superpowers/plans/2026-12-23-montage-musical.md`. **FAIT le 2026-12-23**, avec sa demande du même jour : « adapte-toi au type de musique »
(§ 1 bis du design). Essais sur trois musiques envoyés : « **Rythme validé** ».
**Aucun bruitage dans un montage en musique** (« c'est la musique qui fait tout », 2026-12-23) : souffles retirés, ne pas en remettre.
**Mieux juger la musique : FAIT le 2026-12-25** (§ 1 ter du design). Ses choix : ambiance, coups, structure et paroles ; plans qui vont le mieux + une ligne
d'avertissement ; coups exacts aux moments forts seulement. Limites : ambiance et paroles pas vérifiées à l'oreille ; aucune parole n'a encore amené un plan
sur ses deux essais ; retour du refrain utile surtout sur les montages longs ; environ 1 Go de modèles téléchargés une fois.
**Son avis (2026-12-25)** : « Loser » « **c'est top** », le morceau sombre « **je ne ressens rien** » (l'extrait sautait le calme et partait sur l'explosion) : refait, « **Morceau sombre validé** ». Ne plus changer ces deux montages : les rejouer après chaque réglage.
**« Quand la guitare fait son petit accord, ça accélère : mets plein d'images »**, à la fin aussi, « une petite mosaïque » : FAIT (phrases rapides, § 1 ter). S'inspirer de ses modèles
(clonage et autres effets sur ces accords) sans cloner là où ça n'a pas d'intérêt. Ensuite : sur une dizaine de ses 37 morceaux, l'explosion tombe à un demi-temps de la
grille et n'est pas utilisée. **FAIT** : la grille avait un demi-temps d'écart ; elle repart de l'explosion (`through_drops`), 11 morceaux sur 36 retrouvés, « Loser » et le sombre identiques.
**« Fais-moi un edit de voiture de course » (2026-12-25)** : morceau 36 de sa playlist, 28 photos Unsplash (licence libre) animées par la caméra + un compte-tours Mixkit (« Free »).
Un morceau sans ambiance nette mais qui explose d'au moins 10 dB est traité comme violent ; l'attente prend les plans sombres et calmes. À corriger : l'accord de lumière entre plans
assombrit les flammes et éclaircit la nuit, neutralisé à la main ici. Plans libres accessibles en session cloud : Unsplash et Mixkit ; pas DVIDS (compte), ni Commons (429).
Son avis : « **un peu bâclé** », il veut « des vidéos et **pas juste des images** ». **Refait** avec 35 plans vidéo Pexels, morceau 14 (explosion à 4,51 s), sans effet : avis attendu. **Un edit = de vraies vidéos par défaut.**
Pexels marche **sans clé** en session cloud : `https://www.pexels.com/download/video/<id>/` ; les identifiants se lisent dans les liens des pages de recherche (Firecrawl).
Ce qui marchait à la main est passé dans l'outil : mode `--action` (§ 1).

Ses musiques (« Loser », puis 36 extraits d'une playlist d'« edit audios », hors dépôt) ont montré que l'extrait ratait la montée : il part maintenant
avant la plus grosse explosion, et garde les temps de la montée.
Montage **Starship** demandé par lui : photos et vidéos NASA animées (vol 2 filmé par l'avion WB-57 : nasa.gov, bibliothèque FOIA ; Wikimedia bloque
les téléchargements automatiques). Vidéos : NASA seule. Une partie des images fixes,
publiées par la NASA, est créditée SpaceX : à citer, droits à vérifier avant publication commerciale. **Ensuite** : faire valider le plan
`2026-12-23-motion-design-pro.md`. Limites connues : genre non reconnu, seulement mesuré ; une personne de dos au premier plan n'est pas vue ;
bords noirs de certaines vidéos visibles dans les cases (§ 6.3) ; lecture des cases dans DaVinci non essayée ; rendu 2,1 fois plus long qu'un `auto` (objectif 1,5 :
copies réduites des plans pour les cases, à essayer).

## Polices et bruitages
**Polices et sons, demandé le 2026-12-23** (« edits les plus smooth et engageants possible, sans friction ») ; questions posées avant de coder.
- Module de choix des polices. Texte : Geist, Satoshi, Manrope, IBM Plex Sans ; titres : Bricolage Grotesque, Clash Display, Instrument Serif,
  DM Serif Display. Licences lues à la source : six sont sous OFL, copiables dans le dépôt ; **Satoshi et Clash Display non** (licence ITF 2.0 du
  2026-08-17 : ni dépôt public, ni police proposée au choix dans un outil) ; seule voie : une police que l'utilisateur installe lui-même.
- Bruitages : « pas 50 à la seconde », pas répétitifs, s'inspirer de ses vidéos. Mesure (Short Hurley, 42 s) : 12 à 15 bruitages, soit 17 à 21 par
  minute, tirés de 8 sons synthétisés. Banque reçue le 2026-12-23 (voir plus bas).
- **Ses réponses (2026-12-23)** : paire A par défaut (titres Instrument Serif, sous-titres Geist, remplacé le 24/12 par Instrument Sans) ; une paire par vidéo, **choisie selon le ton**,
  qu'il peut imposer ; bruitages aux **moments forts seulement** (5 ou 6 pour 40 s) ; sons libres **et** les siens ; lui faire écouter avant d'adopter.
- Sa banque : 4 archives (« Ultimate », « Random », « My favorite », voix d'anime ; 1 607 fichiers), sans licence, avec des sons Epidemic Sound,
  Zapsplat et Mixkit, des extraits d'anime et des chansons. **Jamais dans le dépôt** ; lues dans la session cloud, à garder sur son PC.
- **Bruitages FAITS le 2026-12-23** (`docs/SONS.md`) : `audio.sfx.maxPerMin` + `minSpacingS` (6 sons au lieu de 15 sur Hurley), 12 vrais sons CC0,
  dossier personnel `%APPDATA%\cutkiller\sons\{passage,titre,detail,montee,chute}`, volume qui suit la voix. Il a demandé de **tout passer au crible,
  même le hors sujet** (sabres, voix, ambiances : « des choses qui nous différencient ») : écoutes 1 à 71 envoyées, puis trois versions du Short
  (anciens sons, libres, les siens). « Choisis pour moi » : sons libres par défaut.
- **Son verdict (2026-12-23)** : préfère **la version avec ses sons**, plus quelques sons libres doux ; **ni métal, ni robot, ni glitch : « juste un
  woosh »**. Fait : souffles et tissu aux passages et aux titres, clic doux aux listes, son « glitch » retiré des profils.
- **Polices FAITES le 2026-12-23** : quatre paires (`--look editorial|modern|classic|clean`), éditoriale par défaut, choisie selon le ton, sous-titres de la
  même famille. Un sous-titre qui répète une animation à moitié ou plus disparaît (il a montré « Selected to fly » + « FLIGHT ABOUT TWO » : « c'est pas beau »).

**« Sons plus variés » (2026-12-26) : « c'est pas mal les sons »**, à étendre aux autres scènes : `docs/research/scenes/son.py` donne à chaque chose son bruit (carton, papier, souffle grave, objet posé), calé sur les mêmes mots, sans refaire les images ;
il dit si un son est caché par la voix. Woosh gardé pour les grands mouvements, ni métal ni ressort. 12 sons CC0 dans `sons/`. Fait sur cadeau, ruban, anneau, portique les treize nouvelles, microscope, calendrier et imprimante : partout.

**Ses 8 sons retenus lui sont envoyés (2026-12-25)** en un dossier prêt à glisser dans `%APPDATA%` ; son avis à l'usage attendu. **Petits défauts corrigés le même jour** : la tête ne passe plus devant
le mot fort d'un titre (le zoom d'une coupe la jetait dessus : le cadre reste fixe sous un titre), ligne du bas placée quand le menton est le plus bas (l'alerte « sur un visage » était à moitié vraie),
vraie raison d'une image refusée, plage de volume non jugée dans un montage en musique.

## Titres, sous-titres, motion design
**Chantier 1, motion design : FAIT le 2026-12-23** (« tout en maison », sans moteur externe). Avant/après du Short Hurley jugé par
l'utilisateur : « **Après est mieux** », avec les animations choisies par Claude (`place_motion`). Mesures : `docs/BENCHMARK.md` ; restes :
`docs/review/MOTION-RESTE.md` (les illustrations sont triées depuis le 24/12). Design et plan : `docs/superpowers/`.

**« Est-ce qu'on est au niveau pro ou des noobs ? » (2026-12-23)** : jugé sur planches, exécution propre mais mise en scène débutante (le plan caché
par un fond flou, comme une diapositive ; aucune profondeur). Plan en 8 tâches, maquette envoyée ; il a choisi « **Musique d'abord** », ce plan vient donc après :
`docs/superpowers/plans/2026-12-23-motion-design-pro.md`. MODNet (Apache-2.0, 25 Mo) essayé : 0,53 s par image, sans carte graphique.
**« Lancer le motion design » (2026-12-24)** : tâches 1 à 4 FAITES : détourage (MODNet), titre en profondeur, sous-titres à deux voix, listes et mots
posés dans le plan au lieu d'une diapositive. Refus connu : contre-jour très serré.
**« Continuer le motion » (2026-12-24)** : tâches 5 à 7 FAITES : flou de vitesse et dérive lente (rien ne reste figé), titre qui sort d'un trait dessiné (`enter: "stroke"`),
un mot énorme et le reste petit à côté de la personne, contrôles (même entrée deux fois, ligne trop petite, plus de deux polices). **Écarté après essai : le mot rempli
par une image**, illisible avec nos polices fines (chez ses modèles, « ICELAND » est en lettres très épaisses). Tâche 8 FAITE : trois Shorts, une version large, planche et notes (dans le plan) ;
**son avis attendu**. Bon : calage, polices, mouvement, profondeur. Moyen : taille, variété. Faible : couleurs (jaune sur fond clair). Très gros plan : aucun titre n'y entrait.
**« Corriger les gros plans » (2026-12-24)**, tâche 8 bis FAITE d'après sa maquette : en vertical, l'image glisse dans une fenêtre plus petite qui montre plus
du rush (`aside.window`), visage entier, titre au-dessus sur fond sombre ; titres en minuscules, ligne forte en italique ; fins de titre pendantes coupées ;
un sous-titre ne redit pas les mots du titre qui vient de partir ; zoom réduit quand il pousse un sous-titre sur le front. Ne sert pas à un rush déjà vertical (rien de plus large à montrer).

**« Corriger couleurs, cadre » (2027-01-02)** : maquettes montrées (A fenêtre sur fond uni, B fenêtre sur fond flou, C plein écran sans zoom). À « Quand le visage est filmé trop près pour le vertical,
quel cadrage veux-tu ? », il a choisi « **B. Fenêtre, fond flou** » : même cadrage que A, l'image elle-même floue derrière, les autres plans plein écran. FAIT (`surround`, `reframe.tightFace` 62 %) :
une fenêtre par rush, sous-titre juste dessous. Dans une fenêtre, pas de nombre posé sur le front ; un titre garde la fenêtre sombre du 24/12. Ne pas reposer la question.

**Demandes du 2026-12-24** : (a) « retravaille les fonts pour les sous titres normaux […] c'est **crispant** » (Geist gras) : FAIT, il a choisi
« **A Instrument Sans** » (éditorial, par défaut), graisse fine dans les trois autres looks ; ne pas revenir au gras. « **Les sous-titres doivent s'adapter au visage et
aux contraintes des réseaux sociaux** » : FAIT (passe `caption-room`) : très gros plan → image du plan remontée (`raise`), bas fondu dans le noir sous
l'interface ; sinon le sous-titre bouge (`y`), sous la bouche puis au-dessus des yeux ; contrôlé par `captions.safe-zones`. Rush français : 38 sous-titres
sur la bouche → 0 ; les trois autres rushs inchangés ; (b) « un module pour le choix
des **couleurs** […] pour le thème de ton edit » : FAIT ; (c) « un module pour des **animations 3D** » : FAIT.

**Titres** : « about 2 years ago reste même pas une seconde » (2026-12-25) : tout titre reste entier au moins 0,7 s avant de partir ; « le reste est vraiment bien ».

## Couleurs
**« Passer aux couleurs » (2026-12-24)**, tâche 9 FAITE. **Ses réponses** : teinte **prise dans l'image** ; sur fond clair **texte foncé**, image inchangée ;
même teinte sur **les mots et les fonds**, jamais sur l'image filmée ; pas de couleurs de marque, **l'outil choisit** (une palette par vidéo). Essais : bleu pour les rushs
français et anglais, bleu-violet pour le plan au fond violet, or, olive ou rose sur ses modèles. « Seulement 4 couleurs ? » : planche de 4 versions, il a choisi
« **D · Deux teintes vives** » et la 2e aux « **moments forts seulement** » : `second` = mot fort des titres, jamais sous-titres ni listes ; prise dans l'image, même un écusson ;
un orangé devient or (trop proche de la peau) ; pas de 2e couleur dans l'image (rush français) → une seule teinte vive. Sur fond clair, encre de la 1re teinte. Restes : sous-titres blancs avec ombre
même sur une fenêtre claire (à cheval sur la veste). Les calques exportés pour DaVinci prennent la même encre que le rendu depuis le 26/12.

**Moteur d'étalonnage intelligent (cahier des charges du 2026-12-29, 12 parties, 7 étapes)** : plan et état dans `docs/couleur.md`. « Progressif, sans développer les douze à la fois. » **Étape 1, fondations : FAITE**
sur des vidéos recodées, **pas encore sur un vrai fichier de caméra** (lui demander un plan HDR ou log s'il en a). **Étapes 2 (rapport), 3 (correction), 4 (looks) et 5 (accord des plans) : FAITES, avis attendu.** **Étape 6 (validation, `colour-check`) : FAITE le 29/12**, avis attendu. Suite : 7, DaVinci Resolve ; poser l'accord dans le montage automatique. Règles : jamais d'image générée, jamais deux conversions, mesures séparées, pas de note unique, une lumière chaude ou froide n'est jamais neutralisée toute seule.

**Chantier 5, cible donnée par sa référence minhmigoi** : feuillage vert → orange sans toucher au sujet, masques (ellipse, dégradé, contour,
personne), avant/après calé sur le temps ; aujourd'hui CutKiller n'a que des looks globaux. Dépend en partie du détourage (2).

## 3D dans le plan
**3D (2026-12-24)**, tâche 10 FAITE. **Ses réponses, sur maquettes** : **les quatre** (écrans, titre en volume, objet, caméra dans le plan), matière « **1 · Satiné** »
(ni verre ni métal), « **Moments forts** » (1 ou 2 par Short). Extraits envoyés : « **Valider la 3D** ». Restes : gros plans serrés sans objet ni volume (pas de place) ; trois
écrans, version large et objets autres que la Terre vus sur planche ou en test, pas dans un vrai montage ; environ 2 images/s pendant une scène. Depuis le 26/12, `in3d` (volume, camera, none) dans `place_motion` : une demande prend la place d'un choix automatique, toujours 1 ou 2 par Short.
Le liseré noir du rush Hurley (6 px en haut) est corrigé : `darkEdge` à l'analyse, cadre juste à l'intérieur (`clean-edges`), vidéos d'illustration comprises.

## Images d'illustration
**« Trier les illustrations » (2026-12-24)** : FAIT. Chaque image est comparée à la phrase où le mot est dit ; un nom d'un seul mot (Boeing, Tesla, Apple) est jugé sur
la phrase **sans le nom** ; seuils réglés sur 215 images triées à l'œil. Une image fausse vaut moins que l'orateur : mieux vaut rien. En vertical, chaque vidéo est cadrée sur son sujet (5 cadrages jugés). Reste : un métier dont l'extrait
ne dit pas le domaine (« pilote » de bateau montré en avion) ; un nom dont la phrase ne dit rien n'a pas d'image.

## Scènes 3D, décors, filtres, modèles de ses vidéos
**Vidéo envoyée le 2026-12-25, « t'es capable de faire ce genre de choses ? »** (sponsor CarVertical d'un vidéaste auto, 1 min 58, 16:9) : personne filmée puis incrustée dans des décors
qui changent (garage de Noël, cockpit, plage), un gag dessiné par phrase, costumes, fausses fenêtres, séquence du sponsor en motion design (36 à 53 s), secousses et très gros plans.
Réponse donnée : motion design, détourage, titres, zooms, sons = oui ; décor remplacé, objets ajoutés derrière et devant la personne = à construire ; idées de gags = proposées, à valider par lui.
**Commencé le 2026-12-25, utilisé dans une vidéo seulement s'il le demande.** Essai de 10 s envoyé, sans fond vert (détourage MODNet, bord net sur 12 s) : A décor filmé (garage flouté, teinte et
lumière rapprochées, changement calé sur un geste), B collage (contour blanc, trame, voitures découpées, 8 images/s), C fenêtres vidéo derrière et devant. « A décor filmé » dit-il.
Module écrit (`docs/decors.md` : `place_decor`, `find_object`, objets 3D libres), puis **refusé sur le premier rendu : « ce n'est pas du tout ce que j'attends. Je veux des animations de haut niveau »**, et
« je ne parlerai pas du même thème mais je veux avoir les mêmes animations et rendus 3D ». Le défaut : des objets posés autour d'une personne fixe, alors que chez son modèle toute la scène est animée.
**Nouvelle voie : une scène 3D entière par passage, calculée par Blender** (outil externe, `bpy`), chorégraphiée d'après sa vidéo relevée image par image. Premier passage refait : le cadeau
(`docs/research/scenes/cadeau.py`, 4,4 s, 133 images en 720p : 65 min sur 4 cœurs, tests lancés en même temps ; fumée = le plus lent).
Deuxième passage : l'objet qui vole, cogne les bords et retombe (`voiture.py`, 3,6 s), réglages communs dans `stage.py`. **« Oui, fais les autres » (2026-12-26) : niveau validé pour ces deux passages.**
Puis `calendrier.py` (6 s, **« Calendrier validé »**, 2026-12-26) et `imprimante.py` (6,5 s), thème de démonstration : l'espace (photos NASA). **Scènes pilotées par les mots** : essai envoyé le 2026-12-26 avec une voix de synthèse (`cues.py`, calendrier de 11,5 s, deux images d'écart au plus), avis attendu ; pour ses vraies vidéos, 20 à 30 s de lui sur son thème.
**Scènes pilotées par les mots, « Valide le plan » (2026-12-26)** : `docs/superpowers/specs/2026-12-26-scenes-par-les-mots-design.md`. Quatre scènes réglables ; Claude propose phrase, scène et mots, rien
sans son accord ; horizontal d'abord. **Les quatre scènes suivent les mots** (`beats.py`, mode d'emploi dans `docs/decors.md`), brouillons horizontaux
faits pendant son absence (« essaie d'avancer un maximum sans mon autorisation ») : cadeau, microscope qui vole, calendrier, imprimante. **Son avis attendu sur les quatre**, puis calculs finaux et vertical.
**« voilà d'autres modèles à faire » (2026-12-26)** : sa vidéo de 29 techniques, analysée au § 3. Un modèle par famille d'abord : `anneau.py`, `ruban.py`, `portique.py` (3D), `ecran.cjs` et `chiffre.cjs` (sans 3D, 30 s de calcul),
brouillons envoyés, **son avis attendu**.
**Filtres (« un module pour des filtres d'images ou de personnes », 2026-12-26) : FAITS**, planche et deux vidéos envoyées ; il doit choisir ses préférés. Limite : mains très rapides trouées sur les filtres de personne.
**« Détourage et lumière » (2026-12-26)**, son choix parmi les points faibles notés : `person.py … room` (compare à la pièce vide, caméra fixe) et `shade=`/`edge=`/`tint=` (`docs/decors.md`). Ruban, anneau, portique et cadeau refaits et envoyés (notes 88, 80, 82, 89), **son avis attendu**. Microscope, calendrier et imprimante pilotés par les mots gardent l'ancien détourage.
**Sa règle (2026-12-26) : « fais en sorte que l'anneau ne traverse aucune partie du corps »** : ce qui entoure une personne passe devant ou derrière elle, jamais au travers, bras tendus compris. Le ruban est élargi en ovale ; l'orbite des planètes la respectait déjà ; la boîte du cadeau coupait l'épaule, corrigé.

**« Tu fais la correction et ensuite tu fais ton boulot », « avance un maximum sans autorisation » (2026-12-26)** : planètes corrigées, puis treize modèles de sa vidéo refaits et envoyés, **son avis attendu** :
texte géant, fiche, écran-titre, papier, bande-annonce, site 2000, carte de jeu, classement, étiquettes, mot géant et bandeau, notifications, typographie empilée, photos (`docs/decors.md`, notes dans `BILANS.md`). Les derniers (03, 14, 17, 22, 24, téléphone du 02) : ligne « Faire les 5 modèles » plus bas.
**« Produit espace inventé » (2026-12-26)** : 07, 08, 21, 23, 25, 28 faits en un film de 25 s, veilleuse « Lunorbe » (`produit.py`, `boite.cjs`, `pub.cjs`), voix Kokoro ; aucune personne filmée n'y paraît (on croirait qu'elle recommande le produit). **« C'est top » (2026-12-27)**, sauf le son des prix, « horrible » : `soft-toggle` (bip aigu) remplacé par un « plop » grave (**« Garder le plop »**), cartes en glissé de tissu ; portique corrigé aussi. Ne plus mettre `soft-toggle` ni `slide-pop` étiré dans ses vidéos. 24 modèles sur 29 faits.

**« Faire les 5 modèles » (2026-12-27) : les 29 modèles de sa vidéo sont faits.** `appli.cjs` (17, 22, 24 : « Lunorbe, l'appli », 22 s), `icones.py` (03, 8 s), `telephone.py` (14 et téléphone du 02, 7 s), en 1080p avec sons,
**son avis attendu**. Contours des personnes lissés (`lisse.py`), à passer aussi sur cadeau, ruban et texte géant s'il veut les refaire. Suite : microscope (74) et imprimante (78), les plus faibles, puis versions verticales.
**« Peux tu augmenter la qualité du rendu » (2026-12-26)** : tout sort désormais en **vrai 1080p** (réglages dans `docs/decors.md`). Onze scènes dessinées envoyées ; calendrier envoyé aussi. Cadeau, microscope, imprimante, anneau, ruban, portique, texte géant et fiche : **« Utiliser mon PC »** ; `rendus-3d/LANCER.bat` les fait dans une fenêtre visible (`pc_tout.py`), films dans `rendus-3d/videos` (1 h 45 pour les huit : 45 min de découpes, puis 3 à 17 min par film). **Finis et regardés le 2026-12-27.**
**Ses défauts relevés (2026-12-26)** : « ça rentre dans le soleil, c'est pas normal » → **rien ne traverse rien**, objets entre eux compris ; « une transition moche à souhait » → c'était l'habillage de la vidéo NASA :
**la vidéo finit avec la scène**, et le rush se vérifie image par image à ses deux bouts (cercles, volets, carrés de couleur).

Reste à faire : la même idée de détourage dans les filtres.
Rushs d'essai NASA (images-api.nasa.gov, ne pas publier : musique de fond pas forcément libre) : « How Do We Do Research in Zero Gravity » (68,0 à 73,8 s ; 105,2 à 111 ; 122,2 à 127,0) et « Why Does the
Moon Look Larger on the Horizon » (68,3 à 74,3). Prises de 4 à 6 s au plus : des volets animés les coupent, invisibles pour la détection de coupes ; vérifier une prise sur une planche à 10 images/s.
Microscope : Objaverse 9562226299a045bab13c3d66f8593208, Eugen Vahrushin, CC BY 4.0, crédit à garder avec la vidéo.

Appris : une personne filmée en largeur, bras entiers, avec un geste à chaque choc, fait la moitié de l'effet : à lui demander pour ses propres images.
Pas faisable ainsi : ses costumes et visages transformés (retouche IA de la personne).

## Son PC, vitesse et qualité du rendu
**« Passe sur mon GPU » (2026-12-26)** : pas de carte graphique en session cloud. `stage.py` prend seul la carte de la machine ; `pc.py` range une scène dans un dossier à double-cliquer sous
Windows (pas encore essayé sous Windows ni sur une vraie carte). **Il a déjà Blender sur son PC** : `pc.py` s'en sert s'il est en 5.0 ou plus, essayé avec de vrais Blender 5.0 et 5.3 sous Linux.
Son PC « MSI » (Windows, RTX 4060 8 Go, 16 cœurs, 32 Go, **Blender 5.3**) est ouvert aux sessions cloud depuis le 2026-12-26. **Sa règle : ne rien regarder ni toucher hors du projet** : se connecter au seul dossier
`CutKiller` (jamais Projet fusee, Downloads, Jeu, SkyNet), et n'y travailler que dans le sous-dossier `rendus-3d` ; le reste est sa propre copie du projet. Un rappel programmé bloque la connexion au PC ;
écrire un fichier ou lancer un programme y affiche une demande d'autorisation : ne pas s'en servir quand il veut être tranquille.

**Audit vitesse et qualité (2026-12-27, demandé par lui)** : `docs/review/AUDIT-VITESSE-QUALITE.md`. **« Lancer lots 1 et 2 »** : codés le 2026-12-27, ×1,75 mesuré ici ; restent les mesures sur son PC (une demande groupée : `pnpm bench:render --jobs 1, 2, 4, 6, 8`, halo par la carte), puis le nombre de processus par défaut. Lots 3 et 4 **pas lancés**. Plan :
`docs/superpowers/plans/2026-12-27-vitesse-qualite.md`, 12 tâches en 4 lots (gains rapides ; rendu par morceaux ; contrôle qualité et modèles ; définition et couleurs).
Avant le lot 4, lui demander avec quoi il filme et s'il veut 1440p ou 4K. Chaîne 10 bits repoussée : gain mesuré faible.

## Émission et réactions
**Chantier 8 « émission et réactions » : ajouté par l'utilisateur le 2026-12-22, après les 7 autres** (§ 3, référence Squeezie). Périmètre :
caler plusieurs caméras sur le son et choisir l'angle ; repérer rires et réactions ; écran partagé oblique scène + réaction ; garder le silence
avant une chute. S'appuie sur « qui parle quand » (chantier 6). Reste : chercher l'open source, puis design à valider avant tout code.
Extrait vidéo de 1 à 2 min demandé pour mesurer le rythme et les graphismes.

## File d'attente d'avant le 2026-12-22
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
