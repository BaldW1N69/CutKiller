# Motion design, moteur mixte — design

> **REMPLACÉ le 2026-12-22** par `2026-12-22-motion-design-maison-design.md` (décision de l'utilisateur : « tout en maison »). Gardé comme trace.

> Chantier 1 sur 7 du plan « niveau DaVinci » (`MEMOIRE.md` § 6). Statut : **validé par l'utilisateur le 2026-12-22**.
> Plan : `docs/superpowers/plans/2026-12-22-motion-design-mixte.md`. Il propose 3 ajouts tirés de ses 2 premières références (thème `cinema`, modèle `title`,
> transition `flash-invert`), **validés avec le plan le 2026-12-22** ; le texte ci-dessous est celui qu'il a approuvé, inchangé.
> « Décidé » = dit par l'utilisateur. « Proposé » = choix fait pour lui, qu'il peut corriger.

## 1. Pourquoi

CutKiller monte seul, mais son motion design est la catégorie la plus en retard sur DaVinci : 8 types d'animations, une seule police,
des entrées et sorties figées. L'utilisateur veut des montages « encore plus professionnels », avec des fonctions de motion design
**natives et boostées à l'IA**, et le **moins de code neuf possible** en s'appuyant sur l'open source (décidé).

Ses retours passés fixent le goût à respecter (`docs/review/CORRECTIONS.md`, `MEMOIRE.md` § 3) :
- pas d'animations basiques ; typo animée, chiffres qui pop, objets qui glissent, sons calés ;
- pas d'effet gratuit : une animation doit servir ce qui est dit ;
- montrer ce dont on parle ; pas d'étiquette inutile ; jamais le même bruitage en boucle ;
- style le plus proche du besoin : la référence « $5 vs $100 edit » (typo « magazine » calée sur chaque mot, mot-clé souligné en jaune) ;
- 1080p minimum, note de qualité honnête.

## 2. Ce que l'utilisateur verra

Deux façons de faire, mêmes animations :
- **en parlant à Claude** (chemin principal, sans clé ni coût en plus) : Claude lit la transcription, choisit les animations, puis lance le rendu ;
- **par la commande habituelle** (`auto` ou `shorts`) : les règles posent seules les 5 modèles sûrs ; avec `--ai`, Claude choisit parmi les 11.

Le montage sort avec, aux bons moments :

```
  « phrase forte »              « 3 chiffres comparés »         « étapes énumérées »
┌──────────────────┐          ┌──────────────────┐           ┌──────────────────┐
│                  │          │  2021 ▇▇         │           │  ✓ Filmer        │
│   (orateur)      │          │  2022 ▇▇▇▇       │           │  ✓ Monter        │
│                  │          │  2023 ▇▇▇▇▇▇▇▇   │           │  ○ Publier       │
│  le vrai         │          │                  │           │                  │
│  P R O B L È M E │          │   (orateur)      │           │   (orateur)      │
│  ═══════════════ │          │                  │           │                  │
└──────────────────┘          └──────────────────┘           └──────────────────┘
 mots posés un à un,           barres qui montent              chaque ligne arrive
 mot-clé souligné              quand le nombre est dit         quand elle est dite
```

### Catalogue v1 (proposé) : 11 modèles

| Modèle | Quand | Point de départ |
|---|---|---|
| `phrase` : typo magazine mot à mot | phrase forte, chute | bloc `per-word-rise` |
| `highlight` : surligné, souligné, entouré à la main | mot-clé dans une phrase courte | `marker-highlight` |
| `annotate` : mot entouré et petite note reliée | terme à expliquer | `vox-annotate` |
| `swap` : un mot en remplace un autre | correction, liste de variantes | `kinetic-type-swap` |
| `number` : grand nombre animé avec unité | nombre prononcé | `count-up` |
| `chart` : barres ou courbe | au moins 2 valeurs comparables prononcées | `chart-story` |
| `ring` : anneau de pourcentage | pourcentage | `conic-progress-ring` |
| `checklist` : lignes qui se cochent | énumération de 2 à 5 éléments | `marker-checklist-card` |
| `chapter` : carton de chapitre | changement de sujet, profil `long` seulement | `titlecard-calm` |
| `quote` : citation avec auteur | citation attribuée dans le discours | `testimonial-proof-card` |
| `lower-third` : bandeau nom et fonction | première apparition d'une personne nommée | modèle à écrire (aucun bloc en format libre) |

Les 8 types actuels restent. `counter` sert de repli à `number`. `versus`, `image`, `cta`, `arrow` et `circle` ne changent pas.
Le modèle `highlight` ne remplace pas les sous-titres : il sert à une phrase affichée en grand.

## 3. Objectifs, non-objectifs, échecs

**Objectifs**
1. Les 11 modèles, lisibles en 9:16 et en 16:9, dans un style commun à tout le montage.
2. Un choix intelligent : Claude décide quoi montrer et quand ; des règles prennent le relais sans lui.
3. Chaque animation reste éditable à la main dans le fichier de montage, et exportable vers DaVinci ou Premiere.
4. Sans HyperFrames installé, un nouveau montage est identique à celui d'aujourd'hui.

**Non-objectifs** (autres chantiers) : texte derrière la personne et objets détourés (2), suivi d'objet et 3D (7), rampes de vitesse (4),
éditeur visuel d'animations, blocs « faux téléphone / fausse application », transitions HyperFrames.

**Ce serait un échec si** : des animations sans lien avec ce qui est dit ; un chiffre affiché que personne n'a prononcé ; du texte sur un
visage ou sur les sous-titres ; un montage qui casse parce que HyperFrames manque ; tous les montages avec le même habillage voyant.

## 4. Contraintes

- **Licence de GSAP.** HyperFrames est en Apache-2.0, mais 415 de ses 452 blocs utilisent GSAP : gratuit, usage commercial compris, pas open
  source, et interdit dans un éditeur visuel d'animations sans code concurrent de Webflow. Donc : ni GSAP ni aucun bloc HyperFrames dans le
  dépôt ou l'image Docker publiée. Ils sont téléchargés sur la machine de l'utilisateur, à sa demande. `LICENSES.md` le dit clairement.
- **Le catalogue est moins prêt qu'annoncé.** Sur 452 blocs, 189 ont un contenu modifiable, dont 132 en format libre et 10 en vertical ;
  les autres ont un texte figé ou n'existent qu'en paysage. D'où un choix court de 11 modèles, et non « tout le catalogue ».
- Windows d'abord (PC de l'utilisateur) ; Linux en CI ; macOS au mieux. HyperFrames demande Node ≥ 22.19, alors que le projet et `install.ps1`
  acceptent tout Node 22 : l'installation du motion design vérifie la version exacte.
- Aucune connexion pendant le rendu : versions figées, fichiers (blocs, GSAP, polices) déjà en cache. Télémétrie de HyperFrames coupée.
- Le texte vient de la transcription, donc d'une source non sûre : il est passé comme donnée, jamais inséré comme HTML ou script.
- Les passes de planification restent pures et déterministes ; le même fichier de montage redonne les mêmes images.
- La branche `claude/picture-feedback` (PR #19) modifie le placement des images et les sons. Ce chantier part de `main` **après** sa fusion,
  ou de cette branche si elle n'est pas fusionnée au démarrage.

## 5. Approches

| Approche | Pour | Contre |
|---|---|---|
| **A. Mixte (choisie par l'utilisateur)** : notre moteur garde montage, sous-titres et graphismes simples ; HyperFrames fabrique les animations en calques transparents | qualité et variété, peu de code | rendu plus lent ; dépend d'un navigateur et de GSAP |
| B. Tout maison (Cairo) | rapide, aucune dépendance | chaque animation à coder |
| C. Piloter DaVinci ou After Effects | très bon rendu | logiciel ouvert sur le PC, plus d'automatisme |

Motion Canvas, retenu plus tôt dans `MEMOIRE.md`, n'a pas été repris : il demande d'écrire chaque scène, là où HyperFrames fournit des blocs.

## 6. Comment ça marche

```
transcription ─► moments possibles ─► choix (Claude, sinon règles) ─► passe « graphics » ─► fichier de montage
                                                                                               │
                       calques transparents en cache ◄─ HyperFrames ◄─ graphismes « motion » ─┘
                                    │
             image ─► texture ─► graphismes (Cairo + calques) ─► sous-titres ─► vidéo
```

### 6.1 Dans le fichier de montage
Un nouveau type de graphisme, `motion`, à côté des 8 existants. Il porte : le nom du modèle, ses textes et valeurs (forme propre à chaque
modèle, validée), les **repères** (l'instant où chaque mot, ligne ou valeur est dit, en images), début, fin, zone à l'écran, et la raison
du choix (`why`), avec les mots prononcés qui la justifient. Aucune référence à HyperFrames : un autre moteur pourrait le dessiner.

### 6.2 Le choix
1. **Moments possibles**, trouvés par règles dans la transcription : nombres et pourcentages, séries de valeurs, énumérations
   (« d'abord, ensuite, enfin », « trois choses »), phrases fortes, définitions, citations, noms présentés, changements de sujet.
2. **Claude directeur artistique** reçoit la transcription numérotée, ces moments, les images et vidéos déjà prévues, le catalogue et les
   limites du profil. Il rend une liste : modèle, mots concernés, textes, raison. Il peut raccourcir une phrase ou écrire la note d'une
   annotation ; il ne peut pas inventer un nombre, un nom ou une citation. Sa réponse est validée ; un élément invalide est retiré, pas le lot.
   Deux accès :
   - **dans une conversation Claude** (Claude Code, serveur MCP), sans clé : un outil donne les moments et le catalogue, un autre pose les choix,
     entre la planification et le rendu, pour un montage comme pour chaque Short d'un lot ;
   - **avec `--ai`**, par l'API, comme pour le choix des Shorts ; demande une clé Anthropic, payée par l'utilisateur.
3. **Sans Claude, ou s'il échoue** : les règles ne posent que les modèles sûrs (`number`, `ring`, `chart`, `checklist`, `phrase`), jamais ceux
   qui demandent du jugement (`annotate`, `quote`, `swap`, `chapter`, `lower-third`).

**Vérité des données.** Tout nombre affiché doit se retrouver dans les mots prononcés du passage, tout nom et toute citation dans la
transcription. À la pose automatique (règles ou Claude), une donnée non prononcée est refusée. Une donnée ajoutée **à la main** par
l'utilisateur est permise : le fichier de montage garde son origine et la QA la signale sans la compter comme une faute.
Un graphique ne compare que des valeurs de même unité.

### 6.3 Placement et rythme (proposé)
- Une seule animation forte à la fois : jamais en même temps qu'une image, une vidéo plein cadre, un `versus` ou une transition.
- Priorité en cas de conflit : cold open et `versus`, puis choix de Claude, puis images et vidéos, puis choix des règles.
- Zone : hors du visage (déjà détecté), des sous-titres et des zones couvertes par l'interface de TikTok, Reels et Shorts (déjà dans le profil).
  Si l'animation n'y tient pas, elle passe **en plein cadre à la place de l'orateur**, sur le fond du thème ou une image du sujet, la voix
  continuant. C'est ce que l'utilisateur a demandé (« tu peux remplacer carrément la personne » par une animation), et ce sera le cas
  courant de `chart`, `checklist`, `quote` et `ring` en 9:16. Seuls `annotate` et `lower-third` sont abandonnés faute de place.
- Les sous-titres des mots déjà écrits par l'animation sont masqués, pour ne pas écrire deux fois la même chose ; les autres restent.
- Durée : au moins le temps de lire (environ 3 mots par seconde), 1,2 s minimum, fin au plus tard à la fin de l'idée.
- Densité par défaut : `short` 8 par minute au plus, espacées d'au moins 3 s ; `long` 4 par minute, 6 s ; pas deux fois de suite le même modèle.
  Compteurs et `versus` compris ; images et vidéos gardent leur propre limite.
- Priorité aux trous sans nouvelle image (plus de 4,5 s en `short`, 8 s en `long`, limites actuelles). Mais **zéro animation vaut mieux qu'une
  animation sans raison** : un trou qui n'a rien à montrer reste, et la QA le signale comme aujourd'hui.
- Désactivé dans `cinematic`, `cinematic-short` et `tutorial` ; activé dans `short` et `long`. Option `--no-motion`.

### 6.4 Style commun (proposé)
Un **thème** par profil : police de titre, police d'accent, couleur du texte, couleur d'accent, fond, vivacité. Tous les modèles lisent ce
thème, et les graphismes Cairo reprennent ses couleurs. Livré avec deux thèmes : `magazine` (gras + serif italique, souligné jaune ; défaut
des profils `short` et `long`) et `minimal` (une police fine, sans marqueur). Polices sous licence OFL, versionnées dans le dépôt,
accents français compris. Les vidéos de référence promises serviront à ajuster ces thèmes : ce sont des réglages, pas du code.

### 6.5 Fabrication des calques
- Avant le rendu final, les graphismes `motion` sont fabriqués à la taille et à la cadence de sortie, avec transparence, puis posés à l'image
  près par notre moteur, sous les sous-titres. Le flou de mouvement vient d'un seul côté, pas des deux.
- **Cache** par contenu (modèle, textes, repères, thème, taille, cadence, versions) : une retouche ne refait que l'animation modifiée.
- Une seule ouverture du navigateur par montage quand c'est possible : elle coûte plus cher que les images elles-mêmes.
- Aperçu `--draft` : mêmes calques, en qualité réduite.
- **Repli par animation** : si un calque échoue, dépasse le délai, ou si un montage qui en contient est rendu sans HyperFrames, un graphisme natif équivalent est dessiné (`number` → `counter`,
  `phrase` → `pop`), sinon l'animation est omise. Un avertissement clair dans les deux cas ; le montage sort toujours.

### 6.6 Installation
Une commande dédiée télécharge HyperFrames, son navigateur, GSAP et les 11 blocs, en versions figées, dans le dossier de cache de
CutKiller. Elle annonce la taille et les licences avant de commencer. `install.ps1` la propose ; `doctor` dit si le motion design est prêt.
Sans elle, aucun graphisme `motion` n'est posé : le montage est le même qu'aujourd'hui, avec une ligne d'information. La présence du moteur
est une donnée d'entrée de la planification, qui reste pure.

### 6.7 Son, export, qualité
- **Son** : chaque modèle a une famille de sons qui alternent, calés sur ses repères, au niveau actuel des graphismes. Pas de son par mot :
  un à l'entrée, un sur le temps fort au plus.
- **Export DaVinci / Premiere** : chaque calque sort comme un clip vidéo transparent (ProRes 4444) sur sa propre piste.
- **QA** : nouvelles règles — donnée automatique affichée mais non prononcée ; texte sur un visage, sur les sous-titres ou hors cadre ; temps de
  lecture trop court ; animations trop serrées ou répétées ; calque manquant. Une animation compte comme un renouvellement d'image.
  Comme les règles actuelles, elles font baisser la note et sont listées ; elles n'empêchent pas le rendu. La note éditoriale ne monte pas avec le nombre d'animations au-delà du rythme voulu.

## 7. Réussi quand

1. Sur les fixtures et l'interview d'entraînement (Doug Hurley, NASA, domaine public ; à retrouver et à référencer, l'adresse n'est pas dans le
   dépôt), montée avant et après avec la même source : moins de trous sans nouvelle image qu'avant, en Short et en long ; aucune donnée
   inventée ; aucune collision avec un visage, les sous-titres ou l'interface ; QA au moins égale à avant.
2. Une planche d'images de chaque modèle, en 9:16 et 16:9, textes courts et longs avec accents, est **regardée** avant livraison, puis montrée
   à l'utilisateur.
3. L'utilisateur juge un avant/après sur le même rush : c'est lui qui décide, pas la note.
4. Sans HyperFrames, les tests actuels passent sans changement de résultat (hors ajouts au schéma).
5. Temps **mesuré** et annoncé : commande complète, modèles vocaux en cache, calques non faits, sur 4 cœurs sans carte graphique.
   Cible : au plus 1,5 fois le temps d'avant pour un Short de 45 à 60 s.

## 8. Ordre de construction (proposé)

0. **Vérification technique, d'abord** : `phrase`, `chart` et `checklist` en 9:16, transparents, au thème et calés sur les mots, posés sur un
   vrai rush ; mesurer temps et taille du téléchargement ; un test Windows dédié en CI (l'actuel saute l'analyse de la parole). Essayer aussi
   les 7 autres blocs, textes longs et accents compris. **Arrêt et retour vers l'utilisateur** si la transparence ou Windows ne tient pas, si
   la cible de temps est manquée, ou si plus de 3 des 10 blocs doivent être réécrits : l'approche mixte perdrait alors son intérêt.
1. Type `motion`, fabrication des calques, cache, repli, installation.
2. Les 11 modèles et les 2 thèmes.
3. Règles de choix, placement, sons, QA.
4. Claude directeur artistique : conversation d'abord, puis `--ai`.
5. Export, documentation, avant/après.

## 9. Laissé au constructeur

Format des calques en cache, assemblage des animations dans un ou plusieurs rendus, noms des commandes et des outils, forme exacte des
paramètres de chaque modèle, choix des polices OFL, seuils de détection des moments, adaptation des blocs (à la volée ou modèle maison
quand un bloc résiste au thème ou au format vertical ; un modèle maison n'utilise pas GSAP et peut être versionné dans le dépôt).

## 10. Risques connus

| Risque | Réponse |
|---|---|
| HyperFrames change vite (créé en mars 2026, encore en 0.x) | versions figées, un seul point de contact dans le code, repli natif |
| Rendu lent sans carte graphique (configuration de l'utilisateur inconnue) | étape 0, cache, un seul navigateur |
| Blocs moins souples que prévu | étape 0 ; modèle maison pour ceux qui résistent |
| La licence de GSAP évolue, ou CutKiller gagne un éditeur visuel | aucun fichier GSAP dans le dépôt ; revoir ce point avant tout éditeur visuel |
| Style qui ne plaît pas | thèmes réglables, validation sur avant/après, vidéos de référence |
