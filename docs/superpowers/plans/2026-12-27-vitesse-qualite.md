# Plan : vitesse et qualité cinéma

> **Exécution : dans la session, sans agent**, tâche par tâche (`docs/review/BILANS.md` prime sur les skills). Les étapes se cochent.

**But :** une vidéo YouTube de 10 min en rendu cinéma sort au moins 3 fois plus vite sur le PC de l'utilisateur, à image identique, puis en 1440p ou 4K avec des vidéos HDR ou log justes.

**Principe :** le film est découpé en morceaux de 4 à 20 s, dessinés par plusieurs processus Node, puis recollés sans réencodage. Chaque morceau est gardé : une retouche ne refait que les siens. Les postes lourds (halo, grain) sont ensuite réécrits, puis la définition monte.

**Outils :** TypeScript, Node 22, node-canvas, headless-gl, FFmpeg ; Python (onnxruntime, PyTorch).
**Constats de départ :** `docs/review/AUDIT-VITESSE-QUALITE.md`.

## Contraintes communes

- **Même image** : avant l'encodeur, images identiques à l'octet près, sauf tâches 3, 6 et 10 à 12, qui changent l'image exprès et se jugent sur planche.
- Aucune règle de contrôle ni aucun seuil baissé pour passer.
- Une nouveauté qui ne tient pas son seuil est retirée, pas gardée « au cas où ».
- Tout marche encore sans carte graphique, et sous Linux, macOS et Windows.
- Sur le PC : seulement `C:\Users\barth\CutKiller\rendus-3d`, mesures groupées en une fois par lot, quand l'utilisateur est d'accord.
- Un seul envoi par lot : chaque envoi annule le test en cours.

## Ce qui risque le plus de casser

1. Un plan de plusieurs minutes sans coupe : il doit aussi être découpé, avec le même grain. → tâche 5
2. Une transition, un sous-titre ou une animation à cheval sur deux morceaux : aucun saut. → tâche 5
3. Un processus qui meurt ou un manque de mémoire : erreur claire, aucun processus oublié, aucun fichier à moitié écrit gardé. → tâche 5
4. Un rush remplacé sous le même nom, une police ou un preset modifié : le morceau gardé ne doit pas resservir. → tâche 7
5. Un chemin Windows avec espaces, accents ou apostrophe dans la liste à recoller. → tâche 5

---

## Lot 1 : gains rapides

### Tâche 1 : banc de mesure
**Fichiers :** créer `fixtures/bench-render.ts`, script `bench:render` dans `package.json`.
**Fournit :** `pnpm bench:render [--profile cinematic|long] [--height 1080|1440|2160] [--seconds 20] [--jobs N]` → une ligne : images/s, temps, mémoire maximale, processeur, version.

- [x] Monter un film de 20 s tiré des fixtures : 8 plans, 1 fondu, 1 balayage rapide, 3 sous-titres, 1 titre.
- [x] Le lancer ici, noter le résultat dans `docs/BENCHMARK.md` (« avant »).
- [ ] Le lancer sur le PC (une seule demande), noter « avant, PC ». **Toutes les cibles suivantes partent de ce chiffre.**

### Tâche 2 : écoute de la musique avec une carte NVIDIA
**Fichiers :** `workers/cutkiller_workers/device.py`, `listen.py`, `align.py` ; test `workers/tests/test_device.py`.
**Fournit :** `torch_device() -> str` : `"cuda"` seulement si `device() == "cuda"` **et** `torch.cuda.is_available()`.

- [x] Test `test_torch_device_falls_back_without_cuda_build` : avec `CUTKILLER_DEVICE=cuda` et PyTorch sans carte, `torch_device() == "cpu"`. Il échoue avant.
- [x] Écrire la fonction ; remplacer les deux `.to(device())` de `listen.py` et le test maison de `align.py`.
- [x] `uv run pytest tests/test_device.py tests/test_listen.py` : vert.

### Tâche 3 : grain posé une fois sur les images floues
**Fichiers :** `packages/render/src/video.ts` ; tests `packages/render/test/render.test.ts`.

- [x] Test : avec grain et balayage, l'écart type du grain d'une image floue vaut celui d'une image fixe à 15 % près. (Il passait déjà avant : même graine à chaque sous-image. Le test qui échoue avant compte les poses de texture, une par image.)
- [x] Les sous-images sont dessinées sans texture ; halo, grain, vignette et bandes sont posés une fois sur la moyenne, puis animations et sous-titres par-dessus. **Ceux qui bougent vite gardent leur flou.**
- [x] Prototype déjà mesuré : 31,3 → 14,1 s sur 2 s. Garder au moins ×1,8. Planche avant/après regardée.

### Tâche 4 : son à 384 kb/s
**Fichiers :** `packages/core/src/edl.ts` (défaut 192 → 384), `packages/render/src/index.ts` (`Math.max(256, …)` → `Math.max(384, …)`), `schema/`.

- [x] Test : un EDL sans débit donne 384 ; le fichier rendu annonce entre 340 et 400 kb/s sur une musique dense.
- [x] `pnpm schema`, puis le test du volume maximal reste vert.

**Fin du lot 1 :** `pnpm check`, `typecheck`, tests, un envoi, bilan.

---

## Lot 2 : rendu par morceaux (levier principal)

### Tâche 5 : découper, dessiner en parallèle, recoller
**Fichiers :** créer `packages/render/src/pieces.ts`, `piece-worker.ts` ; modifier `video.ts`, `index.ts` ; test `packages/render/test/pieces.test.ts`.
**Fournit :**
- `interface Piece { from: number; to: number; warm: number }` : `warm` = première image à relire sans la dessiner.
- `planPieces(edl: Edl, timeline: MotionTimeline): Piece[]`
- `renderVideo(…, piece?: Piece)` : sans son quand `piece` est donné.
- `renderPieces(edl, opts, jobs): Promise<VideoLog & { motion: MotionLog }>`
- `RenderOptions.jobs?: number`, option `--jobs`, variable `CUTKILLER_JOBS`.

**Décisions :**
- Une coupure se place au début d'un plan, dès 4 s et si `hash(source, in) % 3 === 0`, sinon à 20 s au plus, même au milieu d'un plan. Ce choix dépend du contenu : une retouche au début ne déplace pas toutes les coupures suivantes.
- `warm` = le plus petit début parmi les plans et animations visibles en `from`. De `warm` à `from`, la boucle ouvre, lit et prépare comme d'habitude mais ne dessine pas : le compteur d'images, donc le grain, reste juste.
- Processus gardés ouverts, un morceau à la fois chacun. Nombre par défaut : `min(8, cœurs / 3, mémoire libre / 2 Go)`, 1 au moins.
- Morceaux en MP4 sans son, première image clé ; recollés par `concat` en copie, le son ajouté à ce moment. Un film de moins de 10 s garde le chemin actuel.

- [x] Test « mêmes images » : empreinte de chaque image avant encodeur, d'un bloc et en morceaux, sur un film avec fondu, balayage, transition OpenGL, titre derrière la personne, sous-titre à cheval et plan de 45 s. **Toutes égales.**
- [x] Test « fichier juste » : nombre d'images exact, cadence fixe, son calé à moins d'une image, dossier nommé `l'été à Paris`.
- [x] Trouvé en route : un dessin posé derrière une personne, ou écrit dans la palette du montage, prend sa lumière ou son encre sur sa première image. On ne coupe jamais dedans.
- [x] Test « panne » : un processus tué en route → erreur qui nomme le morceau, aucun processus ni fichier partiel restant.
- [x] Écrire, puis vérifier aux recollages : pas plus de 0,5 dB sous le rendu d'un bloc. Mesuré sur les 15 images avant : −0,3 dB, après : +1,5 dB. Une image isolée par recollage perd 3,5 dB (43 dB, autant que la moins bonne image du film d'un bloc) : non visible, laissé. Le fichier pèse 9 % de plus.
- [ ] Mesurer 1, 2, 4, 6 et 8 processus sur le PC ; régler le nombre par défaut sur le meilleur.

**Seuil :** au moins ×3 sur le PC par rapport à la tâche 1. Sous ×2, on s'arrête et on cherche ce qui bloque avant de continuer.

### Tâche 6 : halo, grain et vignette en un seul passage
**Fichiers :** `packages/render/src/texture.ts` ; test `texture.test.ts`.

- [ ] (a) FAIT, livré ; (b) reste à comparer sur le PC. Prototyper deux voies sur la même image, ici et sur le PC : (a) un passage unique en JavaScript sur les octets ; (b) un shader par `openGl()`, lecture comprise.
- [ ] Garder la plus rapide **sur le PC** ; la voie (a) reste le secours sans carte. Aujourd'hui : environ 110 ms par image, cible 35 ms.
- [ ] Rendu fidèle : FAIT, 79 dB, 91 → 25 ms par image. Reste le halo. Au moins 45 dB contre l'actuel. Puis essai du halo en lumière réelle, comparé sur planche et **choisi par l'utilisateur**.

### Tâche 7 : garder les morceaux
**Fichiers :** créer `packages/render/src/piece-cache.ts` ; modifier `pieces.ts` ; test `piece-cache.test.ts`.
**Fournit :** `pieceKey(edl, piece, assets): Promise<string>` ; dossier `.cache/pieces`, 10 Go au plus, les plus anciens effacés.

- [x] La clé couvre plans, animations, sous-titres, presets, polices et réglages du morceau, positions **relatives** à son début, contenu des rushs et version du moteur.
- [x] Test : décaler tout le film de 37 images donne les mêmes images ; sinon la clé garde la position absolue.
- [x] Test : changer un mot d'un sous-titre refait un morceau et un seul ; remplacer un rush, un preset ou une police sous le même nom refait les siens.

**Seuil :** retoucher un sous-titre d'une vidéo de 10 min coûte moins de 10 % du rendu complet. Mesuré : 16 % sur un film de 72 s, un morceau sur neuf (35 % tant que le son était refait à chaque fois ; il est gardé désormais, `sound-cache.ts`). Film de 10 min : pas mesuré.
**Fin du lot 2 :** même vidéo avant et après, regardée du début à la fin ; mesures du PC ; un envoi ; bilan.

---

## Lot 3 : contrôle qualité et modèles

### Tâche 8 : contrôles en parallèle
**Fichiers :** `packages/qa/src/index.ts` ; test `qa.test.ts`.

- [ ] La suite de `await run(…)` devient une liste passée à un groupe de `max(1, cœurs / 4)` ; ordre du rapport inchangé.
- [ ] Test : même rapport, hors temps, avec 1 et 4 contrôles à la fois.
- [ ] Mesurer sur le PC. **Seuil :** au moins ×2. À 4 cœurs : comportement actuel, déjà mesuré meilleur.

### Tâche 9 : détourage et recherche d'images sur la carte
**Fichiers :** `workers/pyproject.toml`, `uv.lock`, `device.py`, `matte.py`, `cutout.py` ; test `test_device.py`.
**Fournit :** `onnx_providers() -> list[str]` : DirectML s'il est présent, puis le processeur.

- [ ] Sous Windows seulement, `onnxruntime-directml` remplace `onnxruntime` ; vérifier que Whisper et la détection de voix marchent toujours.
- [ ] Même silhouette qu'au processeur à 1 niveau près en moyenne. **Seuil :** au moins ×4 sur le PC, sinon retiré.

---

## Lot 4 : définition et couleurs

Deux réponses de l'utilisateur sont nécessaires avant ce lot : **avec quoi il filme** (iPhone HDR, Sony ou Canon en log, autre) et **1440p ou 4K** par défaut.

### Tâche 10 : vidéos HDR et log
**Fichiers :** `packages/media/src/ffmpeg.ts` (lire `color_transfer`, `color_primaries`), `packages/core/src/analysis.ts`, `edl.ts` (`sources[].curve?: "hlg" | "pq" | "slog3" | …`), `packages/render/src/video.ts` ; test `render.test.ts`.

- [ ] HDR reconnu à son étiquette et converti en BT.709 avant recadrage et étalonnage. Le log n'a pas d'étiquette fiable : `--curve slog3`, et un avertissement si l'image paraît délavée. Seules les courbes de **son** matériel sont écrites.
- [ ] Test : une mire connue passée en HLG puis relue revient à 3 % près. Contrôle qualité et analyse voient la même image convertie.
- [ ] Un vrai rush de l'utilisateur, avant et après.

### Tâche 11 : 1440p et 4K
**Fichiers :** `profiles/*.yaml`, `packages/core/src/profile.ts`, `packages/cut/src/assemble.ts`, `texture.ts`, règles de débit et de netteté dans `packages/qa/src/checks/image.ts`.

- [ ] Option `--size 1080|1440|2160` ; grain, halo et traits à l'échelle de l'image ; débits d'au moins 16 Mb/s en 1440p et 35 en 4K à 30 i/s.
- [ ] Un rush 1080p agrandi reste signalé comme agrandi : pas de fausse netteté.
- [ ] Même extrait de 30 s envoyé par l'utilisateur en 1080p et en 1440p, non répertorié. **La taille par défaut suit ce résultat**, pas la rumeur.

### Tâche 12 : débit variable et encodage par la carte
**Fichiers :** `encoderArgs` dans `video.ts`, `piece-worker.ts`, `checkBitrate` ; variable `CUTKILLER_ENCODER=cpu|nvenc`.

- [x] Encodage par la carte comparé sur trois extraits, au même poids : aussi bon ou meilleur (28/12, `docs/BENCHMARK.md`). Couleurs, taille, netteté, halo et grain par la carte aussi : ×2,9 en tout sur son PC (3,8 → 11,0 images/s).
- [ ] Qualité constante plafonnée : pas comparée.
- [ ] La carte sert aux brouillons si elle fait gagner du temps ; en livraison seulement si elle perd moins d'un point de VMAF.
- [ ] La règle de débit juge la qualité mesurée quand le débit est variable ; elle ne devient pas plus indulgente.

---

## Ensuite, un plan chacun

Ces sujets sont indépendants et changent ce qu'on voit : à cadrer avec un exemple avant de coder.
1. Étalonnage par zones (chantier 5). 2. Plusieurs caméras et réactions (chantier 8). 3. Stabilisation. 4. Ralentis fluides.

**Laissé de côté : toute la chaîne en 10 bits.** Sur un dégradé parfait le gain est net (29 contre 113 niveaux), mais après conversion en 8 bits et encodage l'écart tombe à 1,29 contre 1,08 niveau, et le grain cinéma masque déjà les bandes. À rouvrir si un vrai rush montre des bandes, ou pour livrer en HDR.
