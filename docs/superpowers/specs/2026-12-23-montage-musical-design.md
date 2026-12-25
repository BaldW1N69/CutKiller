# Montage en musique, sans parole : design

Statut : **validé par l'utilisateur le 2026-12-23**. Plan : `docs/superpowers/plans/2026-12-23-montage-musical.md`. Aucun code avant la fin du chantier 1 (motion design).
« Mon choix » = décidé par Claude, à corriger si besoin.

## Pourquoi
L'utilisateur a envoyé 7 vidéos en disant : « mes modèles dans ce que je voudrais atteindre » (`docs/research/references-montage-musical.md`). Toutes sont
des montages de voyage ou d'ambiance menés par la musique, sans personne qui parle. CutKiller sait seulement poser un plan plein cadre toutes les
4 pulsations : pas de mosaïque, pas de montée, pas de temps fort.

## Ce qu'on veut
- Donner des plans, une musique et, si on veut, un titre ; recevoir un montage fini en 9:16 ou 16:9.
- Un montage qui suit le morceau : calme, montée, temps fort, retombée.
- Deux morceaux différents sur les mêmes plans donnent deux montages différents. Mêmes fichiers, même réglage : même résultat.

## Ce qu'on ne veut pas
- Un montage qui sent le modèle tout fait : toujours les mêmes effets dans le même ordre.
- Un texte inventé : le titre vient de l'utilisateur, sinon il n'y en a pas.
- Des flashs dangereux : la limite de 3 par seconde reste, même en rafale. Certains modèles enchaînent plus vite que nous ne le ferons.

## Hors de ce chantier
Détourage (sujet fixe, texte derrière la personne, enseignes qui s'allument), copie du rythme d'une vidéo modèle, ralentis et accélérations, couleurs par
zone, fausse table de montage. Les trois premiers réutiliseront les recettes d'ici.

## Façons de faire envisagées
| Façon | Pour | Contre |
|---|---|---|
| **Recettes musicales (choisie par l'utilisateur le 2026-12-23)** | automatique, répétable, Claude peut retoucher | variété limitée au nombre de recettes |
| Copier un modèle | plus fidèle à une vidéo donnée | tempo proche obligatoire, mosaïques mal lues ; pourra s'ajouter ensuite |
| Claude décide chaque plan | très souple | plus lent, résultat variable |

## Ce que voit l'utilisateur
```
cutkiller montage plage.mp4 ville.mp4 photo.jpg … --music morceau.mp3 --title "Lisbonne" -p cinematic -o lisbonne.mp4
```
Le même service existe en conversation : Claude lit la liste des plans et la structure du morceau, propose un déroulé, puis change une recette, un plan
ou l'ordre à la demande.

Exemple de 12 s :
```
Musique  calme      montée              temps fort     retombée
Image    1 plan     6 colonnes, une     7 plans en     1 plan long,
         + titre    par temps           rafale         lente poussée
```

## Règles

### 1. Lire la musique
- Temps, premiers temps de mesure et **parties** : un changement net entre les 8 temps d'avant et les 8 d'après (volume, graves, aigus, attaques).
- Chaque partie reçoit un niveau (calme, moyen, fort) et un sens (monte, stable, retombe), comparés au reste du morceau.
- Durée : 20 s par défaut, de 8 à 60 s (mon choix). L'extrait gardé contient un vrai changement de partie, commence sur un premier temps et finit sur un temps.
- Essai fait le 2026-12-23 sur 5 extraits, avec l'outil déjà installé : un changement trouvé à 3,4 s sur le modèle miida.etc, là où son titre apparaît ;
  montée trouvée à 1,9 s puis 7,5 s sur « Vibe Ace ». Sur un morceau régulier (« Choice »), presque aucun contraste. L'analyse mesure par mesure, essayée
  d'abord, est trop instable : écartée. Justesse non vérifiée à l'oreille.
- Morceau régulier ou sans temps net : pas de faux temps fort. On alterne plans posés et mosaïques, une rafale au plus, au milieu.
- Sans musique : plans posés seulement, avec un avertissement.

### 1 bis. S'adapter au type de musique (demandé par l'utilisateur le 2026-12-23)
« Apprends aussi à t'adapter au type de musique pour faire des edits plus ou moins rapides en fonction des instruments, du style et du rythme. »
- Mesuré dans chaque partie : part de la batterie dans les aigus, part des basses, notes jouées par seconde ; plus le tempo. Une note de 0 à 1 :
  moitié batterie et basses ensemble, 30 % notes, 20 % tempo. Réglée sur 12 extraits : cordes 0,18, boîte à musique 0,19, valse au piano 0,30, guitare folk
  0,44, batterie et basses 0,91.
- Doux (< 0,35) : plans de 3 à 4 s qui fondent l'un dans l'autre, une mosaïque au plus, ni rafale ni gel. Modéré : une case ou un plan par temps, une
  rafale. Entraînant (≥ 0,65) : cases au demi-temps, mosaïques qui se suivent, rafales.
- L'outil ne reconnaît pas le genre (« house », « jazz ») : il juge ce qu'il entend. `--pace soft|moderate|driving` corrige.

### 1 ter. Juger la musique (demandé par l'utilisateur le 2026-12-25)
« Apprends aussi à mieux juger la musique pour que les edits à musique soient encore plus pertinents. » Ses choix : entendre l'ambiance, les coups précis, la
structure et les paroles ; en cas de désaccord, prendre les plans qui vont le mieux, monter quand même et prévenir en une ligne ; garder le rythme actuel, seuls les
moments forts suivent les coups exacts, un silence tient le plan.
- L'extrait choisi est écouté instrument par instrument (tâche `listen` : Demucs hybride) : coups de batterie avec leur force, silences, voix ; ambiance (CLAP), corrigée
  de la réponse moyenne du modèle sur 37 musiques, sinon tout paraît « joyeux » ou « sombre » ; paroles transcrites sur la voix seule.
- **Coups** : une rafale coupe sur chaque coup fort ; un roulement (4 coups au moins, plus vite que le morceau) devient une rafale, et s'il mène à l'explosion, le plan le
  plus fort y tombe et tient. **Silence** : image figée, puis on repart avec le son. Plus de 2 trous en 20 s : c'est le morceau qui respire, on n'y touche pas.
- **Structure** : explosion = passage fort, ou retour de la batterie après 3,5 temps ; une partie qui rejoue les mêmes notes ramène les lieux de la première.
- **Ambiance** : chaque plan est comparé à 7 ambiances (tâche `feel`, CLIP). Ceux qui vont avec le morceau sont tenus, les autres ne font que passer ou restent dehors.
  Moins d'un tiers des plans dans l'ambiance : avertissement.
- **Paroles** : un mot sûr (70 %), qui nomme une chose et qu'un plan montre nettement, amène ce plan au moment où il est chanté. Le plus incertain des quatre.
- **Explosion attendue** (« le morceau sombre : je ne ressens rien », 2026-12-25) : elle est datée là où le niveau saute, l'extrait garde au moins 3 s de calme avant elle.
  Morceau sombre ou tendu qui frappe fort : plans calmes et tenus (rien de fort montré d'avance), arrêt, plan le plus fort et lumineux dessus, puis une image entière par
  temps, sans mosaïque ; les plans forts reviennent, la fin est un plan fort. Trop peu de plans : montage habituel. Contrôle : `montage.drop`.
- **Phrase rapide** d'une guitare ou d'un clavier (4 notes au moins, entre deux notes tenues) : après l'explosion, un plan tenu laisse place à des images sur les notes ;
  à la fin, une petite mosaïque. Demande : « la guitare fait un petit accord, ça accélère le rythme, tu pourrais mettre plein d'images ». Une mélodie qui ne s'arrête jamais ne compte pas.
- `CUTKILLER_NO_LISTEN=1` s'en passe (modèles : environ 1 Go téléchargé une fois).

### 2. Choisir les plans
- Écarter les moments flous, trop sombres, qui tremblent fort, et le début et la fin de chaque prise. Jamais deux fois le même instant.
- Garder l'ordre de tournage par grandes parties (un voyage se raconte) ; à l'intérieur, alterner large et serré, clair et sombre.
- Meilleurs plans pour l'ouverture, le premier plan du temps fort et la fin. Plans qui bougent en rafale, plans calmes pour les longs.
- Dans une colonne ou une bande, cadrer le visage ou le sujet ; s'il ne tient pas, le plan va ailleurs.
- Moins de 5 moments utilisables : ni mosaïque de 6 ni rafale, et l'outil le dit.
- Son des plans coupé par défaut (mon choix), réactivable.

### 3. Recettes
| Recette | Quand | Contenu |
|---|---|---|
| Ouverture | début | 1 plan, ou 3 colonnes ; titre s'il existe, qui peut rester sur les plans suivants |
| Mosaïque | montée, moyen | 3 à 6 colonnes, 3 à 6 bandes, ou grille 2×2 ; une case par temps ; à la fin un plan la recouvre en glissant |
| Rafale | temps fort | 1 plan par temps ou demi-temps, 0,2 s minimum, 2 s au plus, puis un plan posé |
| Plan long | calme, retombée | 2 à 5 s, poussée lente si le plan est fixe |
| Gel | juste avant un temps fort | image arrêtée 1 ou 2 temps, au plus une fois par montage |
| Fin | fin | plus beau plan restant, coupé net sur un temps ou fondu si la musique s'éteint |

Passages entre recettes : coupe nette par défaut ; sinon plan qui recouvre en glissant, ouverture depuis le centre, ou gros carrés. Au plus un passage
visible par changement de partie. Jamais deux fois la même mosaïque de suite ; la forme change d'une fois à l'autre selon le morceau et les plans.
Une option « variante » donne un autre montage avec les mêmes fichiers.

### 4. Sons et couleurs
- Aucun bruitage : « juste quand tu fais des edits musique pas besoin de vfx, c'est la musique qui fait tout » (utilisateur, 2026-12-23 ; les souffles
  de la première version sont retirés).
- Mise au même niveau des plans, puis l'ambiance de couleur du profil, comme aujourd'hui.

### 5. Contrôles qualité (nouveaux ou étendus)
- Chaque coupe, case et recouvrement tombe sur un temps ou un demi-temps, à 1 image près.
- Au plus 3 flashs par seconde, mesurés sur la vidéo finie ; une rafale trop violente est remplacée par des coupes plus espacées.
- Aucun visage coupé par le bord d'une case ; aucun moment répété ; pas deux recettes identiques de suite.
- Les règles qui ne concernent que la parole ne comptent pas dans la note d'un montage musical.
- Les montages avec parole gardent exactement leur résultat et leur note actuels.

## Construction (laissé au constructeur, avec ces repères)
- **Lecture de la musique** : ajoutée à l'analyse des temps existante (librosa, déjà là). Aucune nouvelle dépendance.
- **Déroulé** : une suite de recettes avec leurs temps, écrite dans un petit objet lisible que Claude peut modifier ; puis transformé en montage ordinaire.
- **Cases** : un plan du montage peut occuper un rectangle de l'image au lieu du plein cadre. Il est décodé à la taille de la case, sinon 6 colonnes
  coûteraient 6 plans entiers. Ajout compatible : sans rectangle, rien ne change.
- **Recettes** : une par fichier, sans hasard caché.
- **Titres** : ceux du chantier 1.
- **Vers DaVinci** : les cases sont exportées comme plans recadrés sur leurs pistes ; ce qui ne passe pas est annoncé.

## Réussi si
1. Trois montages à partir des mêmes plans libres de droits et de trois morceaux ont des déroulés différents, regardés en entier par Claude avant envoi.
2. 100 % des coupes calées à 1 image près sur les temps détectés ; aucun visage coupé ; au plus 3 flashs par seconde.
3. Le rendu prend au plus 1,5 fois le temps d'un montage actuel de même durée.
4. L'utilisateur, qui juge, préfère le nouveau au montage actuel fait avec les mêmes fichiers.

## Ordre de construction
1. Lire la musique. 2. Cases et mosaïques. 3. Choix des plans. 4. Recettes et déroulé. 5. Commande et conversation avec Claude. 6. Contrôles.
7. Export, trois montages d'essai, comparaison avant et après.

Première image à montrer à l'utilisateur : une mosaïque réelle, dès la fin de l'étape 2.
