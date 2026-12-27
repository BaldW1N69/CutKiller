# Audit vitesse et qualité cinéma (2026-12-27)

Demande : « comment accélérer la vitesse de la pipeline tout en gardant la même qualité », avec un rendu cinéma et un montage YouTube de haut niveau.
Rien n'a été modifié dans l'outil. Plan : `docs/superpowers/plans/2026-12-27-vitesse-qualite.md`. **[M]** = mesuré ici, **[L]** = lu dans le code, **[E]** = estimé.
Machine de mesure : 4 cœurs, sans carte graphique. Rien n'a été mesuré sur le PC de l'utilisateur (16 cœurs, RTX 4060).

## En bref

1. **Le rendu n'utilise ni les 16 cœurs ni la carte graphique.** Une seule boucle dessine les images l'une après l'autre.
2. **Le halo des lumières prend 45 % du temps de dessin en cinéma.**
3. **La qualité plafonne à la sortie** : 8 bits, 1080p, son à 192 kb/s, vidéos HDR ou « log » non reconnues.

L'ordre compte : le 4K coûte 3,7 fois le 1080p, il faut donc accélérer avant de monter en définition.

## Où part le temps [M]

Quatre plans de 1 s (vidéos NASA, look `film-print`), sans sous-titre, animation ni son.

| Rendu | Images/s | Pour 10 min de vidéo à 30 i/s [E] |
|---|---|---|
| 1080p simple | 9,1 | 33 min |
| 1080p cinéma (grain, halo, vignette, bandes) | 5,9 | 51 min |
| 1440p cinéma (un seul plan) | 3,3 | 1 h 31 |
| 4K cinéma (un seul plan) | 1,6 | 3 h 07 |

Fil principal du 1080p cinéma : 20,7 s pour 120 images.

| Poste | Temps | Part |
|---|---|---|
| Halo (`glowPass`) | 9,3 s | 45 % |
| Grain, vignette, bandes (`paint`) | 3,7 s | 18 % |
| Attente du décodage et de l'encodage | 3,7 s | 18 % |
| Nettoyage de la mémoire | 1,0 s | 5 % |

À côté, en calcul cumulé sur tous les cœurs pour les mêmes 120 images : encodage x264 `faster` 15,6 s (`medium` 28 s, `veryfast` 11 s) ;
décodage seul 3,2 s, et 13,3 s avec recadrage, étalonnage et passage en RGBA.

## Vitesse : quoi faire, dans l'ordre

| # | Chantier | Gain | Effort | Risque pour l'image |
|---|---|---|---|---|
| 1 | **Rendre par morceaux en parallèle**, coupés aux raccords sans transition, puis recollés | [M] −25 % ici à 2 morceaux, rien de plus à 4 (machine pleine) ; [E] ×3 à ×5 sur 16 cœurs | Moyen | Faible : comparer image par image au rendu d'un bloc |
| 2 | **Ne refaire que les morceaux changés** (découle du 1) | [E] une retouche passe du rendu entier à quelques secondes par morceau | Moyen | Faible |
| 3 | **Halo et grain sur la carte graphique** (OpenGL, déjà là pour filtres et transitions) | [E] ×1,5 à ×2 en cinéma | Moyen | À valider sur planche ; attention à la relecture de l'image |
| 4 | **Flou de mouvement : grain posé une fois**, pas jusqu'à 32 fois par image | [M] passage de 2 s avec un balayage : 31,3 → 14,1 s | Faible | Mouvement et grain identiques (**corrigé** : le grain n'était pas adouci, le test l'a montré ; le gain est de vitesse seulement). Les profils cinéma font des fondus : gain nul sans mouvement rapide |
| 5 | **Encodage par la carte** pour les brouillons, puis en livraison s'il passe la comparaison | [E] libère les cœurs pour le 1 | Faible | À mesurer (VMAF) à débit égal contre x264 |
| 6 | **Modèles sur la carte** : détourage et recherche d'images | [M] 0,53 s par image détourée ici ; [E] ×5 à ×10 | Faible à moyen | Aucun attendu, à vérifier |
| 7 | **Contrôle qualité** : décoder la vidéo une fois pour toutes les règles, et contrôles en parallèle à partir de 8 cœurs | [E] 89 s → 30 à 40 s pour un Short de 54 s | Moyen | Aucun : mêmes règles, mêmes seuils |

Essayé et écarté ici : borner le halo à la zone éclairée (+8 % seulement, image identique) ; un agrandissement « bilinéaire » (pas plus rapide) ;
4 morceaux sur 4 cœurs. Déjà écarté avant : contrôles en parallèle sur 4 cœurs, d'où le seuil de 8.

### Un défaut trouvé
`listen.py` (séparation voix et instruments, ambiance du morceau) envoie son modèle sur la carte dès que CTranslate2 en voit une, alors que
`pyproject.toml` installe PyTorch **sans** carte. Simulé ici : « Torch not compiled with CUDA enabled » [M]. L'erreur est rattrapée par `montage.ts` : le
montage sort quand même, mais **sans l'écoute du morceau**. Sur un PC avec carte NVIDIA et l'installation par défaut, c'est attendu ; pas encore vérifié
sur le sien. `align.py` se protège déjà (`torch.cuda.is_available()`) : reprendre le même test, une ligne.

## Qualité : ce qui sépare d'un rendu cinéma

| # | Manque | Constat | Piste |
|---|---|---|---|
| A | **Précision des couleurs** | [M] dégradé de ciel sombre étalonné : 29 niveaux en 8 bits (bandes jusqu'à 59 px) contre 113 en 10 bits (11 px). Le grain masque une partie des bandes. **Corrigé après coup** : ce dégradé de test était parfait ; ramené en 8 bits puis encodé, l'écart tombe à 1,29 contre 1,08 niveau. Gain faible, chantier repoussé | Étalonner en 10 bits ou plus avant de composer (gain partiel, facile), puis sortie HEVC ou AV1 10 bits |
| B | **Vidéos HDR et « log »** | [L] ni la courbe ni l'espace de couleur du rush ne sont lus : un iPhone en HDR ou un Sony en S-Log sort délavé | Lire l'étiquette, convertir en BT.709 ; log : table choisie ou demandée |
| C | **Définition** | [L] tous les profils sortent en 1080p | Profils 1440p et 4K, une fois 1 et 3 faits |
| D | **Son livré** | [L] AAC à 192 kb/s ; YouTube conseille 384 en stéréo | Une valeur à changer |
| E | **Image tremblée ou bruitée** | [L] ni stabilisation ni réduction de bruit d'image | Stabilisation (vid.stab) et débruitage léger avant étalonnage, seulement si mesurés utiles |
| F | **Ralentis** | [L] mélange d'images voisines, sans images intermédiaires calculées | Interpolation (type RIFE), sur la carte |
| G | **Lumière** | [L] flou, fondus et halo calculés sur les valeurs codées, pas sur la lumière réelle : les lampes filées s'éteignent au lieu de briller | Calcul en lumière linéaire, naturel si 3 passe sur la carte |
| H | **Débit** | [L] débit constant imposé, plans fixes compris ; YouTube indique un débit variable | Qualité constante avec plafond ; adapter la règle de débit |

1440p ou 4K « mieux servi » par YouTube même vu en 1080p : très répandu, mais je n'ai trouvé que des témoignages, aucun test contrôlé. À vérifier avec le même
extrait envoyé deux fois en non répertorié. Débits conseillés à 30 i/s : 8 Mb/s en 1080p, 16 en 1440p, 35 à 45 en 4K
([aide YouTube](https://support.google.com/youtube/answer/1722171)).

## Montage : ce qui manque pour YouTube

- **Plusieurs caméras** calées par le son, avec choix de l'angle : absent (chantier 8 de `MEMOIRE.md`).
- **Étalonnage par zones** (peau, ciel, néons) : absent (chantier 5).
- **Scènes 3D** : le meilleur rendu, mais faites à la main hors de la pipeline, 10 à 40 s par image ici. Les calculer sur son PC avec sa carte est le premier gain.
- **Le jugement** : la note automatique mesure la technique, pas l'émotion ; un montage noté 100 l'a déjà laissé froid. Garder la planche regardée.

## Ordre conseillé

1. **Gains faciles** : défaut de `listen.py`, son à 384 kb/s, grain posé une fois (4).
2. **Rendu par morceaux et reprise des seuls morceaux changés** (1, 2). C'est le levier principal.
3. **Halo, grain et flou sur la carte, en lumière réelle** (3, G).
4. **1440p, 4K et vidéos HDR ou log** (B, C, H), encodage par la carte (5).
5. **Stabilisation, ralentis, étalonnage par zones, plusieurs caméras** (E, F).

Preuve à exiger à chaque étape : même extrait avant et après, comparé image par image, planche regardée, temps relevé sur son PC.
