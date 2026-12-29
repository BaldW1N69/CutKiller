# Mouvement et transitions : ce qui existe, ce qui manque

Cahier des charges « MotionEngine » reçu le 2026-12-29, comparé au code. Principe gardé : **l'IA décide de l'intention, le moteur choisit la technique, un contrôle vérifie.**

## Le constat

- La base demandée existe : une seule timeline, un plan en JSON (l'EDL, `docs/EDL.md`), des images clés, des courbes, le calage sur les mots et sur la musique, un contrôle avant livraison.
- **Le plus gros manque : le choix du raccord.** Les transitions d'une vidéo parlée sont prises à tour de rôle dans une liste (`packages/motion/src/pass.ts`),
  et le panoramique fouetté part toujours à gauche. L'analyse calcule la direction du mouvement, mais n'en garde que la force (`workers/cutkiller_workers/shots.py`).

## Les huit parties demandées

✅ fait · 🟡 partiel · ❌ absent. « Fait » veut dire : marche et testé, pas « au niveau d'un monteur professionnel ».

| Partie | Aujourd'hui | Manque |
|---|---|---|
| TransitionEngine | 🟡 5 transitions maison, `flash-invert`, 212 shaders GL Transitions ; durée et image de coupe réglables | **Choix selon le raccord** ; direction ; formes et masques tirés de l'image |
| KineticTypography | ✅ titres mot à mot, sous-titres, bandeaux, mots derrière la personne, titres en volume | Texte qui suit une courbe, lettres qui se transforment, vidéo dans les lettres |
| MotionGraphics | 🟡 8 modèles (graphique, anneau, liste, citation…), compteurs, flèches, écran « A vs B » | Cartes géographiques, schémas à étapes, interfaces |
| CameraMotion | 🟡 zooms sur l'emphase, poussée lente, recadrage qui suit le visage, accélérations, caméra à l'épaule | Parallaxe 2,5D, dolly zoom, travelling simulé |
| ObjectAnimation | ✅ objets détourés, suivis, posés, clonés ; quelques objets 3D | Trajectoires libres |
| ParticleEngine | 🟡 confettis, étincelles, poussière à l'arrivée d'un objet | Fumée, poussière d'ambiance, simulations (Blender) |
| MotionSync | ✅ temps, mesures et énergie de la musique ; mots au centième ; pauses ; coupes | Qui parle ; mouvement de l'image comme repère |
| MotionQualityControl | 🟡 53 règles, dont durée, lisibilité, rythme, zones sûres, agrandissement, flashs | Raccord contrarié (deux mouvements opposés), saut de position ou de vitesse mesuré sur l'image rendue |

## Les bibliothèques conseillées

| Outil | Avis |
|---|---|
| FFmpeg, GL Transitions, librosa, OpenTimelineIO | **Déjà là** (OpenTimelineIO en export) |
| WhisperX | Calage au mot déjà fait ; utile seulement pour savoir qui parle |
| Blender | À relier, lancé à part, jamais livré avec l'outil |
| Motion Canvas | **À trancher.** Il ferait doublon avec notre dessin 2D, qui partage déjà la timeline, le flou, les polices et le contrôle. Utile seulement pour des schémas explicatifs complexes |
| Natron, Editly | Non : le compositing et l'assemblage sont déjà faits |
| Remotion | Non, licence (même avis que le cahier) |

## MotionPlan

Le contrat demandé correspond à l'EDL. Un second format créerait deux vérités à tenir d'accord. **On ajoute à l'EDL ce qui lui manque** : direction et repli d'une transition, raison du choix, moteur à utiliser.

## Étapes proposées, une à la fois

| # | Étape | Preuve |
|---|---|---|
| 1 | **Raccords** : lire direction, vitesse et position du sujet de chaque côté de la coupe ; coupe franche par défaut, transition seulement si elle est motivée, dans le bon sens, avec sa raison écrite | Sur de vrais plans : le sens suit l'image, aucun raccord contrarié, avant et après regardés |
| 2 | **Caméra** : parallaxe 2,5D, dolly zoom, travelling, sans perte visible de définition | Trois plans fixes animés |
| 3 | **Texte** : trajectoire, vidéo dans les lettres, transformation | Une fiche par effet, comme les 39 déjà faites |
| 4 | **Cartes et schémas** | Un passage de documentaire |
| 5 | **Profils combinables** (un vlog cinéma avec un passage dynamique) | Une vidéo, deux styles, une identité |
| 6 | **Contrôle sur l'image rendue**, puis correction ciblée | Défauts posés exprès, tous trouvés |
| 7 | **Blender** : particules, caméras 3D | Une scène calculée sur son PC |

## Pas de dossier `motion-engine/` à part

Il referait `packages/motion`, `render`, `montage`, `qa` et les workers. L'indépendance demandée se garde autrement : chaque effet est un dossier dans `effects/`, chaque analyse une tâche seule.
