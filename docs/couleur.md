# Couleur : ce qui existe, ce qui vient

Objectif demandé le 2026-12-29 : un moteur d'étalonnage intelligent. L'IA décide **quoi** et **pourquoi** ; des outils exacts, sans génération d'images,
font le **comment**. La technique d'abord, l'artistique ensuite. La qualité passe avant la vitesse. Une étape à la fois.

## Se servir de l'étape 1

```bash
pnpm cutkiller colour plan.mov
pnpm cutkiller colour plan.mov --from slog3 -o plan-709.mov
```

- La première commande dit d'où vient la couleur : HDR écrit dans le fichier, Rec.709, ou image pâle (log, ou lumière très douce).
- La seconde ramène la vidéo en Rec.709 10 bits, son compris, avec sa LUT `.cube` à côté (lisible dans DaVinci Resolve).
- **Un HDR (HLG, PQ) est converti tout seul** au début d'un montage. **Un log ne l'est jamais** : aucun fichier ne le dit de façon sûre, il faut donner `--from`.
- Profils : `hlg`, `pq`, `slog3`, `slog3-sgamut3`, `clog2`, `clog3`, `vlog`, `logc3`, `logc4`, `applelog`, `dlog`.
- Une vidéo déjà en Rec.709 n'est pas convertie (`--force` pour passer outre) ; une vidéo convertie ici ne l'est jamais deux fois, même avec `--force`.

Log : OpenColorIO 2.6, configuration ACES 2.1 livrée avec, rendu « ACES 2.0 SDR 100 nits ». HDR : normes BT.2100, BT.2408 (blanc de page à 203 cd/m²) et BT.2390 (hautes lumières).
Mesuré sur un plan recodé en S-Log3 et en HLG puis ramené : écart de couleur moyen avec l'original 1,3 et 2,0 (15,3 et 11,3 sans conversion).
**Pas encore essayé sur un vrai fichier de caméra.** Le repérage du log se trompe : 30 sur 31 reconnus, 2 vidéos normales sur 31 prises pour du log.

## Les douze parties demandées

| Partie | Aujourd'hui | Manque |
|---|---|---|
| 1. Inspecteur vidéo | ✅ `colour`, `probe` | Images de l'inspection dans un rapport |
| 2. Découpe en plans | 🟡 coupes repérées (`shots.py`) | Comparer à PySceneDetect, garder le meilleur |
| 3. Espaces de couleur | ✅ étape 1 | Vrais fichiers de caméra ; sortie HDR |
| 4. Exposition | 🟡 lumière mesurée par plan | Écrêtage noir et blanc, gravité, conseil, confiance |
| 5. Balance des blancs | 🟡 ramenée sur la peau, ou à mi-chemin en musique | Dominante accidentelle, naturelle ou voulue |
| 6. Correction primaire | 🟡 exposition, balance, épaule des hautes lumières | Lift, gamma, gain, point noir et blanc, courbes par plan |
| 7. Correction secondaire | 🟡 peau protégée, teinte par teinte dans le look | Une zone suivie (ciel, peau, végétation) ; les masques existent déjà |
| 8. Looks | 🟡 9 looks réglables ; grain et halo à part | Fiche complète par look ; looks manquants |
| 9. Raccord des plans | 🟡 par la peau, par la lumière en musique | Plan de référence, raccord par scène |
| 10. Stabilité dans le temps | ✅ un réglage par plan, jamais image par image | Lumière qui change dans un plan |
| 11. Contrôle qualité | 🟡 étalonnage cohérent, peau, éclairs, débit | Écrêtage, saturation, courbes de contrôle, avant/après |
| 12. Rendu | ✅ Rec.709, son, débit | 10 bits, HDR, 4K |

## Étapes

1. **Fondations** : faite (à confirmer sur un vrai plan).
2. **Analyse** : un rapport JSON par plan (exposition, écrêtage, balance, saturation, confiance) et ses courbes de contrôle.
3. **Correction automatique** : primaire complète par plan, avant et après.
4. **Intention artistique** : fiches des looks ; l'IA choisit d'après le rapport et quelques images.
5. **Harmonisation** : plan de référence par scène, raccord des autres.
6. **Validation** : chaque mesure à part, jamais une note unique qui cache un défaut grave ; plans d'essai par genre.
7. **DaVinci Resolve** : LUT et réglages par plan, par son interface officielle.

## Choix

- **Pas de moteur à part.** Le dossier `color_grading_engine` demandé referait ce que `packages/color`, `qa`, `render` et les workers font déjà. Chaque partie reste
  utilisable seule : `colour_in.py` ne dépend ni du montage ni du rendu.
- **Espace de travail** : ACEScct pour les corrections des étapes 3 et 4, si l'essai montre mieux que le calcul linéaire actuel.
- **Bibliothèques** : OpenColorIO ajouté. Les autres (PySceneDetect, colour-science, OpenImageIO) seulement quand une étape montre qu'elles font mieux.
