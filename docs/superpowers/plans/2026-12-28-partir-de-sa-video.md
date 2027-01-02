# Partir d'une de ses vidéos (2026-12-28)

Demande : « fais un plan pour améliorer l'ensemble du repo », puis son choix : « **Partir de ma vidéo** ».
Constat : 58/100 face à l'objectif « niveau d'un monteur pro », surtout faute d'avoir monté une de ses vraies vidéos de bout en bout.
**Réussi si** : sa vidéo, montée par l'outil, reçoit de lui 80/100 ou plus. Écarté pour l'instant : vitesse et 4K d'abord.

## 1. Réparer ce qui fausserait l'essai
- [x] Polices sous Windows : les 18 étaient remplacées (`windows-fonts.ts`, `doctor`, 84 départs sans perte sur son PC).
- [x] Contrôle automatique Windows et macOS sous Node 24, polices et OpenGL compris.
- [x] PR 26 fusionnée dans `main` le 2026-12-28, avec son accord.

## 2. Monter sa vidéo, telle quelle
Il a choisi un **montage en musique**, sans parole, sur son morceau (reçu).
- [x] Outil mis au niveau de ses modèles : `--open`, titre en blocs, `night-blue`, `cream` ; essai sur des plans libres envoyé.
- [x] « Bonne direction » (28/12) sur l'essai de 20 s, puis : « tu peux commencer l'edit dès le début de la musique », « quelque chose de plus dynamique vu qu'au
      début tu n'as que des percussions », « des effets comme les mosaïques, le clonning ». Lumière des plans rapprochée jusqu'à 1,2 cran avec `--open` (`evenLight`).
- [x] Maquette assemblée à la main (34 s) : prise qui s'interrompt et reprend sur la frappe, un plan par coup de l'intro, trois mosaïques, cinq clones. **75/100** (28/12) : intro « exceptionnelle », la suite manque de rythme et se répète.
- [x] La mettre dans l'outil (`--from-start`) : départ au début du morceau, coups de l'intro trouvés tout seuls (5 toutes les 1,89 s ici, hors des temps),
      plan large puis serré, mosaïques coup par coup, clonage d'une personne (caméra fixe, fond simple, `matte` d'un geste par clone).
- [ ] Il dépose 10 à 20 plans dans `CutKiller\rendus-3d\ma-video` ; ils n'entrent jamais dans le dépôt.
- [ ] `doctor`, puis `montage … --open … --draft` sur son PC, sans aucun réglage à la main : on juge l'outil, pas moi.
- [ ] Je regarde le film en entier (planche toutes les 2 s, plus chaque raccord) et je note mes défauts **avant** de lire les siens.
- [ ] Il note sur 100 et donne ses défauts avec le moment. Tout va dans `CORRECTIONS.md`.

## 3. Corriger les 5 défauts qui coûtent le plus
- [ ] Classer : combien de fois il revient × combien il gêne. Cinq au plus, le reste est noté pour plus tard.
- [ ] Un défaut = un test qui échoue, la correction, le même passage avant et après.
- [ ] Remonter la même vidéo, il renote. Sous 80 : un seul autre tour, puis on en parle.

Déjà connus en montage musical : tête coupée quand la personne est de dos ou de profil, écarts de lumière entre plans.

## 4. Brancher trois scènes 3D dans l'outil
- [ ] Celles que sa vidéo réclame, choisies avec lui ; Blender reste un outil à part, jamais livré.

## 5. Vitesse, 4K et HDR
- [ ] Reste du plan `2026-12-27-vitesse-qualite.md` ; lui demander avant avec quoi il filme. Piste mesurée : lire les vidéos par la carte.

## 6. Ménage
- [x] `MEMOIRE.md` ramené à une page, détail par sujet ; neuf vieilles PR (2 à 10) fermées avec son accord (02/01).
- [ ] Site de documentation : activer GitHub Pages (Settings, Pages, Source : GitHub Actions). Lui seul peut le faire.
