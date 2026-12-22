# Motion design « tout en maison » — design révisé

> Chantier 1 sur 8 (`MEMOIRE.md` § 6). Statut : **à valider par l'utilisateur**. Aucun code avant son accord.
> Remplace `2026-12-22-motion-design-mixte-design.md`. Plan : `docs/superpowers/plans/2026-12-22-motion-design-maison.md`.
> « Décidé » = dit par l'utilisateur. « Proposé » = choix fait pour lui, qu'il peut corriger.

## 1. Pourquoi cette révision

- **Décidé le 2026-12-22 : tout en maison.** Les mesures (`docs/research/hyperframes-mesures.md`) ont validé la transparence, Windows et le temps,
  mais 3 animations sur 10 étaient à réécrire et les 10 perdaient leur durée.
- La PR #21 a apporté entre-temps des titres mot à mot, un choix de phrases fortes et la lecture des nombres en lettres : l'ancien plan les refaisait.

Le but ne change pas (décidé) : des montages plus professionnels, avec des animations **natives et boostées à l'IA**, qui servent ce qui est dit.
Goût à respecter : `docs/review/CORRECTIONS.md` et `MEMOIRE.md` § 3.

## 2. Ce que l'utilisateur verra

Même usage qu'avant : en parlant à Claude (sans clé), ou par la commande habituelle (les règles posent seules les cas sûrs ; `--ai` laisse Claude choisir).
**Rien à installer, aucun téléchargement.** Les 12 animations du premier design restent toutes disponibles :

| Animation | Quand | Comment | Posée par les règles |
|---|---|---|---|
| Phrase mot à mot | phrase forte, chute | titre existant, **plus une version posée sur l'image**, visage visible | oui |
| Phrase marquée | mot-clé | même titre : souligné, surligné ou entouré à la main | non |
| Nombre | nombre prononcé | compteur existant, avec libellé, au thème, écrit « 1 234,5 » en français | oui |
| Anneau | pourcentage | nouveau `ring` | oui |
| Graphique | au moins 2 valeurs de même unité | nouveau `chart` | oui |
| Liste cochée | énumération de 2 à 5 éléments | nouveau `checklist` | oui |
| Mot qui change | correction, variantes | nouveau `swap` | non |
| Mot annoté | terme à expliquer | nouveau `annotate` | non |
| Citation | citation attribuée | nouveau `quote` | non |
| Bandeau nom | première apparition d'une personne nommée | nouveau `lower-third` | non |
| Grand titre immobile | style cinéma (référence shotbysob) | nouveau `headline` | non |
| Carton de chapitre | changement de sujet, `long` seulement | `headline` avec surtitre | non |

S'y ajoutent la transition « négatif » et les 3 thèmes déjà validés.

**Option proposée (à décider)** : poser une animation **Lottie** toute faite (icône, flèche, coche, logo) fournie par l'utilisateur ou choisie avec
Claude. C'est un format ouvert ; essai fait le 2026-12-22 : transparente, mêmes images à chaque rendu, 2,7 ms par image en 600 × 600, sans navigateur. Cela rend une partie du
catalogue perdu avec HyperFrames. Prix : une dépendance de 5,7 Mo (MIT). La licence de chaque animation reste à vérifier une par une.

## 3. Objectifs et échecs

**Objectifs** : les 12 animations lisibles en 9:16 et 16:9, au style commun ; un choix intelligent ; tout éditable dans le fichier de montage ;
tout exportable vers DaVinci ou Premiere ; `--no-motion` redonne le montage d'aujourd'hui.

**Non-objectifs** : texte derrière la personne (chantier 2), suivi et 3D (7), vitesse (4), éditeur visuel d'animations.

**Échec si** : animation sans lien avec ce qui est dit ; chiffre, nom ou citation non prononcé posé automatiquement ; texte sur un visage ou sur les
sous-titres ; texte illisible sur l'image ; même habillage voyant partout.

## 4. Contraintes

- Aucun code ni bloc HyperFrames ou GSAP. Les idées visuelles de HyperFrames (Apache-2.0) peuvent inspirer ; rien n'est copié.
- Windows, Linux, macOS : mêmes dessins, puisque tout passe par le moteur actuel. Aucune connexion pendant le rendu.
- Le dessin est une fonction pure du temps : même fichier, mêmes images, flou de mouvement compris.
- Passes de planification pures et déterministes. Le texte transcrit reste une donnée.
- `packages/render/src/graphics.ts` fait déjà 927 lignes : les nouveaux dessins vont dans leurs propres fichiers.

## 5. Approches

| Approche | Pour | Contre |
|---|---|---|
| Mixte avec HyperFrames (choix initial, abandonné) | catalogue tout fait | navigateur à installer, GSAP non libre, blocs à corriger, rendu plus lent |
| **Tout maison (décidé)** | rapide, rien à installer, un seul style, un seul moteur | chaque animation à dessiner ; pas de catalogue |
| Piloter DaVinci ou After Effects | très bon rendu | logiciel ouvert sur le PC, plus d'automatisme |

**Archives reçues le 2026-12-22.** *Theatre.js* : écarté ; son intérêt est l'éditeur visuel, sous AGPL, et son cœur (Apache-2.0) double nos courbes et
ressorts. *awesome-motion-animation* : une liste de 47 outils, pas du code ; elle a mené à l'essai Lottie (§ 2) et confirme RIFE pour le chantier 4.

## 6. Comment ça marche

### 6.1 Le choix
- **Moments** trouvés par règles : nombres, pourcentages, séries, énumérations, phrases fortes (choix actuel, seuil inchangé), définitions,
  citations, personnes nommées, changements de sujet.
- **Claude directeur artistique** reçoit transcription numérotée, moments, éléments déjà posés, catalogue et limites ; il rend animation, mots, textes et
  raison. Un élément invalide est retiré, pas le lot. Accès : conversation (serveur MCP, sans clé) ou `--ai` (clé Anthropic, payée par l'utilisateur).
- **Vérité** : à la pose automatique, tout nombre, nom ou citation affiché doit avoir été prononcé. Ajout à la main permis, signalé par la QA sans pénalité.

### 6.2 Placement et rythme
- Une seule animation forte à la fois. Priorité : cold open et `versus` → Claude ou manuel → chiffres et listes dits → images et vidéos → phrases.
  *Changement proposé* : les chiffres passent avant les images, comme aujourd'hui, car ils sont calés sur un mot précis.
- Zone hors visage, sous-titres et interface TikTok/Reels/Shorts. Faute de place : plein cadre à la place de l'orateur, sur le fond du thème ou une image du
  sujet assombrie. `annotate` et `lower-third` sont alors abandonnés. Jamais d'animation posée sur une illustration.
- Les sous-titres déjà écrits par l'animation sont masqués ; ils restent dans le `.srt`.
- Lecture : 3 mots/s, 1,2 s minimum. Densité : `short` 8/min, 3 s d'écart ; `long` 4/min, 6 s ; compteurs, `versus` et titres compris ; jamais deux fois de suite le même modèle.
- Zéro animation vaut mieux qu'une animation sans raison. Pose automatique dans `short` et `long` seulement.

### 6.3 Style
Un thème par profil : `magazine` (`short`, `long`), `minimal` (`tutorial`), `cinema` (`cinematic`, `cinematic-short`). Il règle polices, couleurs,
interlettrage, marqueur et vivacité de **tous** les graphismes, compteurs et titres existants compris. Les références à venir règlent ces thèmes, sans refonte.

Leçons des planches regardées : tout texte posé sur l'image a une ombre ou un fond ; un nombre garde une seule couleur ; surligneur vif ;
note d'annotation sur fond ; aucune proportion inventée.

### 6.4 Son, export, qualité
- Sons par famille qui alternent, 2 au plus par animation (entrée, temps fort).
- Export : chaque graphisme sort comme un clip transparent (ProRes 4444) sur sa piste. *Gain par rapport au premier design* : les graphismes existants aussi.
- QA : 4 règles (donnée non prononcée, placement, lecture, rythme). La note ne monte pas avec le nombre d'animations.

## 7. Réussi quand

1. Interview Hurley, avant/après sur la même source, en Short et en long : moins de trous sans nouvelle image, aucune donnée inventée, aucune collision, QA au moins égale.
2. Planche de chaque animation (9:16 et 16:9, textes courts et longs accentués, image claire et sombre) **regardée**, puis montrée à l'utilisateur.
3. L'utilisateur juge l'avant/après : c'est lui qui décide, pas la note.
4. `--no-motion` : les tests actuels passent sans changement de résultat, hors écriture des nombres dans la langue parlée.
5. Rendu : au plus 1,5 fois le temps d'avant pour un Short de 45 à 60 s ; **attendu** nettement moins, à mesurer.

## 8. Risques

| Risque | Réponse |
|---|---|
| Animations moins riches qu'un catalogue | planche soumise dès la tâche 3, avant le choix automatique ; option Lottie |
| Ombres floues lentes à dessiner | calculées une fois par bloc de texte, pas à chaque image |
| Style qui ne plaît pas | réglages de thème, références, avant/après |
| Polices qui diffèrent selon le système | fichiers de police dans le dépôt, test des accents |
