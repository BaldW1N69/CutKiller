# Montage en musique, sans parole — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** donner des plans, une musique et un titre facultatif ; recevoir un montage fini qui suit le morceau (calme, montée, temps fort, retombée).

**Architecture:** l'analyse des temps existante lit aussi les parties du morceau ; un nouvel analyseur note la qualité des plans. Un nouveau paquet pur, `@cutkiller/montage`, choisit l'extrait et les moments, écrit un **déroulé** lisible (suite de recettes), puis le transforme en EDL ordinaire. Seuls ajouts à l'EDL : un plan peut occuper un rectangle (`box`) ou rester figé (`freeze`).

**Tech Stack:** TypeScript (Node 22, pnpm), zod, FFmpeg, node-canvas, vitest ; Python : librosa et OpenCV, déjà installés. **Aucune nouvelle dépendance.**

**Spec:** `docs/superpowers/specs/2026-12-23-montage-musical-design.md` (validée par l'utilisateur le 2026-12-23)

**Statut :** plan validé par l'utilisateur le 2026-12-23 ; exécution par sous-agents, après la fin du chantier 1.

**Départ :** après la fin du chantier 1 (motion design). Ses noms et fichiers sont supposés en place (`headline`, `freeBox`, EDL 1.6).

> **Exécution économe (demandée par l'utilisateur le 2026-12-23)** : un seul agent à la fois, neuf à chaque tâche, consigne d'une page ;
> une relecture et un tour de correction par tâche, le reste noté pour plus tard ; un rendu montré à l'utilisateur toutes les 2 à 3 tâches ;
> une seule relecture d'ensemble à la fin.

> **Lancé le 2026-12-23 par l'utilisateur (« Musique d'abord »), avant le plan `2026-12-23-motion-design-pro.md`.** Ajustements tirés de ses retours :
> - Ordre : tâches 3 et 4 d'abord, pour lui montrer une vraie mosaïque au plus tôt ; puis 1, 2, 5, 6 et la suite.
> - Sons (tâche 9) : souffles et tissu seulement (`air-short`, `air-quick`, `air-reverse`, ou son dossier `passage`), jamais les `whoosh*` synthétisés, ni
>   métal, ni robot, ni glitch : « juste un woosh ». Le nombre suit `maxPerMin` et `minSpacingS`.
> - Titres (tâche 8) : police du look choisi (`--look`, éditorial par défaut), posés dans le plan visible, jamais sur un fond flou ; une seule famille à l'écran.
> - Chaque rendu est comparé image par image à ses modèles avant d'être annoncé (règle 9 de `BILANS.md`).
>
> **Après les premières mosaïques (tâche 4), comparées à cal1star et miida.etc** : le remplissage case par case est le bon, mais trois écarts restent.
> - **Vitesse (tâche 7)** : dans une partie `strong`, les cases tombent au demi-temps (si ≥ 0,2 s) et deux mosaïques de formes différentes peuvent s'enchaîner :
>   la seconde se remplit par-dessus la première, sans plan plein entre les deux. Hors partie `strong` : une case par temps, comme prévu.
> - **Teinte commune (tâche 9)** : tous les plans d'un montage ramenés vers une même teinte et un même contraste ; test : l'écart de teinte entre
>   cases voisines baisse d'au moins un tiers, sans virer la peau.
> - **Cadre des cases (tâche 6)** : à note égale, préférer un sujet qui occupe moins de 60 % de la largeur de la case ; un visage plus large que la case est refusé
>   (`frameIn` → `undefined`), le moment va dans une case plus large ou en plein cadre.

## En bref (pour l'utilisateur)

1. **Tâches 1 et 2 :** lire la musique, choisir le bon extrait.
2. **Tâches 3 et 4 :** les cases et mosaïques. **Première image pour toi à la fin de la tâche 4.**
3. **Tâches 5 et 6 :** trouver les meilleurs moments de tes plans.
4. **Tâches 7 à 9 :** les six recettes, le montage, les sons.
5. **Tâches 10 et 11 :** la commande, puis les retouches en conversation avec Claude.
6. **Tâches 12 et 13 :** contrôle qualité, export DaVinci, trois montages d'essai et une comparaison que tu juges.

En parallèle : (1, 2), (3, 4) et (5, 6) ne se gênent pas ; puis 7, 8 ; puis 9, 10 et 12 ensemble ; puis 11 et 13.

## Global Constraints

- Aucune nouvelle dépendance. Paquet `montage` pur : pas de fichier lu, pas d'horloge, pas de `Math.random` (`rng` de `@cutkiller/motion`, graine tirée du morceau, des plans et de la variante).
- Mêmes fichiers, même réglage : même EDL, à l'octet près.
- Montages avec parole : EDL, rendu et note identiques à avant, hors numéro de version. `auto`, `plan` et `shorts` ne changent pas.
- Durée : 20 s par défaut, de 8 à 60 s. L'extrait commence sur un premier temps et finit sur un temps.
- Chaque coupe, case et recouvrement tombe sur un temps ou un demi-temps, à 1 image près.
- Rafale : 0,2 s minimum par plan, 2 s au plus, puis un plan posé. Au plus 3 flashs par seconde.
- Gel : 1 ou 2 temps, au plus une fois. Plan long : 2 à 5 s.
- Moins de 5 moments utilisables : ni mosaïque de 6 ni rafale, et l'outil le dit.
- Titre : seulement celui de l'utilisateur. Sans titre, aucun texte.
- Son des plans coupé par défaut, réactivable. Aucun bruitage sur les cases ni en rafale.
- Jamais deux fois le même instant ; jamais deux mosaïques de même forme de suite.
- Rendu : au plus 1,5 fois le temps d'un montage actuel de même durée.
- Messages en deux langues par `tr(en, fr)`. Après tout changement d'EDL, de profil ou de règle : `pnpm schema && pnpm run docs:rules`, fichiers versionnés.
- Avant chaque commit : `pnpm check && pnpm typecheck` et les tests du paquet touché. Suite complète en fin de tâches 4, 8 et 13.

## Review Focus

1. **Morceau sans temps net, régulier ou à trois temps** : pas de faux temps fort, pas de plantage, montage posé → tâches 1 et 7.
2. **Peu de matière** (1 seule vidéo, 3 photos, plans de 1 s) : montage plus court et avertissement, jamais un instant répété ni du noir → tâches 6 et 7.
3. **Plans mélangés** (vertical et horizontal, photos, 24 et 60 images/s, image tournée par le téléphone) : cases remplies, bon sens, bon calage → tâches 3 et 6.
4. **Déroulé retouché par Claude** (plan inconnu, instant hors du fichier, temps qui se chevauchent, recette inconnue) : refus qui nomme l'étape, ancien montage intact → tâches 7 et 11.
5. **Tous les plans avec un visage au centre** : ni visage coupé par une case, ni titre sur un visage → tâches 6 et 8.

## Fichiers

| Fichier | Rôle |
|---|---|
| `workers/cutkiller_workers/beats.py`, `packages/core/src/analysis.ts` | premiers temps, parties du morceau |
| `workers/cutkiller_workers/shots.py` (nouveau) | netteté, lumière, mouvement, tremblement, coupes déjà présentes |
| `packages/montage/src/music.ts` (nouveau) | extrait et grille des temps en images |
| `packages/montage/src/layouts.ts` (nouveau) | formes des mosaïques |
| `packages/montage/src/shots.ts` (nouveau) | moments utilisables, cadrage dans une case |
| `packages/montage/src/storyboard.ts` (nouveau) | le déroulé : schéma et contrôles |
| `packages/montage/src/plan.ts` (nouveau) | musique + moments → déroulé |
| `packages/montage/src/recipes/{opening,mosaic,burst,long,freeze,ending}.ts`, `index.ts` (nouveaux) | une recette par fichier |
| `packages/montage/src/build.ts` (nouveau) | déroulé → EDL |
| `packages/core/src/{edl,framing,validate}.ts`, `packages/render/src/video.ts`, `packages/motion/src/{timeline,zone}.ts` | `box` et `freeze` |
| `packages/cli/src/montage.ts` (nouveau), `main.ts`, `mcp.ts` | commande et conversation |
| `packages/qa/src/checks/music.ts` (nouveau) | règles du montage musical |
| `fixtures/music.ts` (nouveau) | morceaux et plans d'essai fabriqués, libres de droits |

---

### Task 1: Lire les parties du morceau

**Files:** Modify `workers/cutkiller_workers/beats.py`, `packages/core/src/analysis.ts`, `packages/analyze/src/index.ts` (`beats: "4"`). Create `fixtures/music.ts`. Test `workers/tests/test_music.py`.

**Interfaces — Produces:**
```ts
export interface MusicSection {
  start: number; end: number;                 // secondes, bornes posées sur un temps
  level: "calm" | "medium" | "strong";        // comparé au reste du morceau
  trend: "up" | "flat" | "down";
  loudnessDb: number;
}
export interface BeatGrid { tempoBpm: number; beats: number[]; durationS: number;
  downbeats?: number[]; sections?: MusicSection[]; steady?: boolean }
```
`fixtures/music.ts` : `writeTrack(path, parts: { beats: number; gain: number; bass: boolean; hats: boolean }[], bpm): Promise<void>` (WAV 44,1 kHz par FFmpeg : grosse caisse, basse, charleston ; premier temps plus grave).

- [ ] **Step 1 : tests qui échouent** (`test_music.py`, signaux fabriqués en numpy à 120 BPM)
  - `calm(16 temps) + strong(16) + calm(8)` : 3 parties, bornes à ±1 temps de 8,0 s et 16,0 s, niveaux `calm, strong, calm`, `steady` faux.
  - volume qui monte régulièrement sur 16 temps, puis fort : la première partie a `trend == "up"`.
  - 32 temps identiques : une seule partie, `level == "medium"`, `steady` vrai.
  - bruit sans attaque, et silence : `beats` peut être vide, `sections` couvre `[0, durationS]`, `steady` vrai, aucune exception.
  - premiers temps : grosse caisse sur 1 temps sur 4 en commençant au 3e → `downbeats[0] == beats[2]`.
  - `beats`, `tempoBpm` et `durationS` inchangés sur les signaux des tests existants.
- [ ] **Step 2 :** `cd workers && uv run pytest tests/test_music.py` → FAIL (`KeyError: 'sections'`).
- [ ] **Step 3 : implémenter `sections(y, beats) -> list[dict]` et `downbeats(y, beats) -> list[float]`.**
  - Par temps : volume (RMS dB), part des graves (< 150 Hz), centroïde, densité d'attaques ; chaque série ramenée à z = (x − médiane) / écart interquartile (0 si l'écart est nul).
  - Nouveauté au temps k : norme de l'écart entre la moyenne des 8 temps d'avant et celle des 8 d'après (4 au minimum près des bords). Frontière : maximum local ≥ 1,0, à 8 temps au moins d'une autre, la plus nette d'abord.
  - Niveau : volume moyen de la partie face au 33e et au 66e centile du morceau ; si l'écart entre ces centiles est < 2 dB, tout est `medium`.
  - Sens : pente du volume sur la partie ≥ +3 dB → `up`, ≤ −3 dB → `down`.
  - Premiers temps : mesure à 4 temps ; phase (0 à 3) dont les graves sont les plus forts en moyenne. À trois temps, la phase est fausse mais les coupes restent sur des temps : écrit dans la docstring.
- [ ] **Step 4 :** mêmes tests → PASS ; `uv run ruff check`.
- [ ] **Step 5 : essai sur les extraits du 23/12** (`librosa` : Vibe Ace, Choice, et les 3 modèles avec musique) ; écrire parties et temps dans le rapport.
- [ ] **Step 6 : commit** `feat(analyze): parties et premiers temps d'une musique`

### Task 2: Extrait et grille des temps

**Files:** Create `packages/montage/{package.json,src/index.ts,src/music.ts}`. Test `packages/montage/test/music.test.ts`.

**Interfaces — Consumes:** `BeatGrid`, `MusicSection` (tâche 1). **Produces:**
```ts
export interface CueSheet {
  /** Image de sortie de chaque temps ; beats[0] === 0, le dernier est la fin du montage. */
  beats: number[];
  /** Index des premiers temps dans `beats`. */
  downbeats: number[];
  sections: { fromBeat: number; toBeat: number; level: MusicSection["level"]; trend: MusicSection["trend"] }[];
  steady: boolean; fps: number;
}
export function excerpt(grid: BeatGrid, o: { targetS: number; minS: number; maxS: number }): { in: number; out: number } | undefined;
export function cueSheet(grid: BeatGrid, range: { in: number; out: number }, fps: number): CueSheet;
/** Sans musique : temps fictifs de 0,5 s, une partie `calm`, `steady`. */
export function silentSheet(durationS: number, fps: number): CueSheet;
/** Image d'un temps ou d'un demi-temps (k.5 : milieu des deux temps). */
export function frameOf(sheet: CueSheet, beat: number): number;
```

- [ ] **Step 1 : tests qui échouent**
  - `excerpt` : commence sur un premier temps, finit sur un temps, durée dans [minS, maxS] et à moins d'une mesure de `targetS` ; contient un changement vers `strong` quand le morceau en a un, placé entre 30 % et 75 % de l'extrait ; morceau de 6 s → le morceau entier ; aucun temps → `undefined`.
  - à choix égal, le plus tôt ; deux appels → même résultat.
  - `cueSheet` : `beats[0] === 0` ; à 29,97 images/s et 97 BPM sur 60 s, chaque image est à ≤ 0,5 image du temps réel (pas de dérive).
  - `frameOf(sheet, 3.5)` = arrondi du milieu des temps 3 et 4 ; un temps négatif, au-delà de la fin ou non multiple de 0,5 → erreur qui le nomme.
- [ ] **Step 2 :** `pnpm vitest run packages/montage` → FAIL.
- [ ] **Step 3 : implémenter.** Note d'un extrait : +3 par changement vers `strong` bien placé, +1 par autre changement, −|durée − cible| en mesures.
- [ ] **Step 4 :** PASS. **Step 5 : commit** `feat(montage): extrait et grille des temps`

### Task 3: Un plan dans un rectangle, un plan figé

**Files:** Modify `packages/core/src/{edl,framing,validate}.ts`, `packages/render/src/video.ts`, `packages/motion/src/{timeline,zone}.ts`, `docs/EDL.md`, `schema/`. Test `packages/core/test/box.test.ts`, `packages/render/test/box.test.ts`, `packages/motion/test/zone.test.ts`.

**Interfaces — Produces** (EDL **1.7.0**, tout facultatif) :
```ts
// VideoClipSchema
box: BoxSchema.optional()      // fractions de l'image ; absent = plein cadre
freeze: z.boolean().optional() // montre l'image de `in` pendant toute la durée
// EdlSchema.meta
kind: z.enum(["music-montage"]).optional()
// framing.ts
export function clipRect(edl: Edl, clip: VideoClip): { x: number; y: number; w: number; h: number }; // pixels pairs
```
`transform`, `reframe` et le suréchantillonnage s'appliquent au rectangle, à **sa** forme. Les images-clés `x`/`y` déplacent toujours en fraction de l'image entière ; `scale` agrandit dans la case, coupé à ses bords. `faceBoxes` voit aussi les visages des cases.

- [ ] **Step 1 : tests qui échouent**
  - `clipRect` : 6 colonnes sur 1080 et 1920 px : aucune colonne de pixels vide ni partagée, largeurs paires, somme exacte.
  - `box` hors de l'image, nulle, ou `freeze` avec `audioSplitFrames` : diagnostic qui nomme le plan.
  - décodeur : la commande FFmpeg d'une case de 180×1920 produit du 180×1920, pas du 1080×1920.
  - rendu (couleurs unies) : 3 colonnes rouge, vert, bleu : bonne couleur à 2 px de chaque bord ; une case à `scale` 1,3 ne déborde pas chez la voisine ; `freeze` : première et dernière images identiques, 0 image « tenue faute de source ».
  - source tournée de 90° et source verticale dans une bande horizontale : case remplie, bon sens.
  - EDL 1.6 sans `box` : rendu identique au pixel près (images de référence existantes).
- [ ] **Step 2 :** FAIL. **Step 3 : implémenter.** `decoderChain` reçoit la taille de `clipRect` au lieu de `outW×outH` ; `paint` coupe (`clip()`) au rectangle ; `freeze` : `advance(d, 0)` seulement.
- [ ] **Step 4 :** PASS, puis `pnpm schema`. **Step 5 :** mesurer 6 colonnes de 1080p face à un plan plein cadre, 5 s de rendu ; écrire les temps dans le rapport.
- [ ] **Step 6 : commit** `feat(edl): plans en cases et plans figés`

### Task 4: Formes des mosaïques, première image à montrer

**Files:** Create `packages/montage/src/layouts.ts`, `fixtures/montage-board.ts`. Test `packages/montage/test/layouts.test.ts`.

**Interfaces — Produces:**
```ts
export type Layout = { kind: "columns" | "rows"; count: 3 | 4 | 5 | 6 } | { kind: "grid"; count: 4 };
export function cells(l: Layout): Box[];                               // bord à bord, somme = l'image
export function layoutsFor(o: { wide: boolean; beats: number; moments: number }): Layout[];
```
`layoutsFor` : au plus autant de cases que de temps et de moments ; 9:16 : `rows` 3 à 6, `grid`, `columns` 3 ; 16:9 : `columns` 3 à 6, `grid`, `rows` 3 ; jamais 6 cases avec moins de 5 moments.

- [ ] **Step 1 : tests** : somme des aires = 1, aucun chevauchement, chaque liste ci-dessus ; `beats: 2` → liste vide. **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS.
- [ ] **Step 5 : planche** `pnpm tsx fixtures/montage-board.ts <dossier>` : 3 mosaïques réelles (6 colonnes en 16:9, 4 bandes et grille en 9:16) avec des plans libres de droits (Pexels ou Wikimedia, sources notées dans `credits.txt`), une case par temps, puis un plan qui recouvre. **Regarder les images** : cadrage, joints, netteté.
- [ ] **Step 6 :** suite complète ; commit `feat(montage): mosaïques` ; **le contrôleur envoie la planche et une vidéo de 5 s à l'utilisateur** (non bloquant).

### Task 5: Noter les plans

**Files:** Create `workers/cutkiller_workers/shots.py`. Modify `workers/cutkiller_workers/__main__.py`, `packages/analyze/src/index.ts`, `packages/core/src/{analysis,pass}.ts`, `packages/media/src/ffmpeg.ts`. Test `workers/tests/test_shots.py`, `packages/analyze/test/`.

**Interfaces — Produces:**
```ts
export interface ShotQuality {
  fps: number;
  /** sharp : variance du laplacien / médiane du fichier ; luma 0–1 ; motion et shake : largeur d'image par seconde. */
  samples: { t: number; sharp: number; luma: number; motion: number; shake: number }[];
  /** Coupes déjà présentes dans le fichier (s). */
  cuts: number[];
}
// AnalyzerResults
shots?: Record<string, ShotQuality>;
// AnalyzeOptions
shots?: boolean;              // demandé par le montage musical seulement
// SourceProbe
createdAt?: string;           // date de tournage écrite dans le fichier, si elle existe
```

- [ ] **Step 1 : tests** (vidéos fabriquées par FFmpeg) : flou au milieu → `sharp` y tombe sous 0,5 ; panoramique régulier → `motion` élevé, `shake` faible ; secousses aléatoires → `shake` élevé ; coupe franche à 2,0 s → `cuts` à ±0,15 s, un flash n'en est pas une ; photo → 1 échantillon ; fichier de 0,3 s → pas d'exception.
- [ ] **Step 2 :** FAIL. **Step 3 : implémenter** : 6 images/s, 320 px de large ; déplacement global par `cv2.phaseCorrelate`, tremblement = écart-type de la variation de ce déplacement sur 1 s ; visages : analyse `subjects` existante, inchangée.
- [ ] **Step 4 :** PASS. **Step 5 :** sans `shots`, analyse et cache identiques à avant (test). **Step 6 : commit** `feat(analyze): qualité des plans`

### Task 6: Choisir les moments et les cadrer

**Files:** Create `packages/montage/src/shots.ts`. Test `packages/montage/test/shots.test.ts`.

**Interfaces — Consumes:** `ShotQuality`, `Subjects`, `sources`. **Produces:**
```ts
export interface Moment {
  id: string;                   // "plage@12.50"
  source: string; in: number; out: number;   // le plus long passage utilisable autour de l'instant
  score: number; motion: number; luma: number; close: boolean; still: boolean;
  order: number;                // rang du fichier : date de tournage si tous en ont une, sinon ordre donné
}
export interface Rejected { source: string; reason: "blurry" | "dark" | "shaky" | "too-short" }
export function moments(a: Analysis, o: { minS: number }): { usable: Moment[]; rejected: Rejected[] };
/** Cadrage d'un moment dans une forme donnée ; undefined si un visage ne tient pas. */
export function frameIn(m: Moment, a: Analysis, aspect: number, durationS: number): { scale: number; x: number; y: number } | undefined;
```

- [ ] **Step 1 : tests**
  - écartés : `sharp < 0,5`, `luma < 0,08`, `shake > 0,15`, premières et dernières 0,3 s d'une prise de plus de 2 s ; un moment ne traverse jamais une coupe déjà présente.
  - deux moments ne partagent aucun instant ; un plan de 30 s en donne plusieurs, un de 1 s au plus un.
  - une seule date de tournage manquante → ordre donné pour tous.
  - `frameIn` : visage à gauche dans une colonne étroite → visage entier, marge de 5 % ; deux visages éloignés → `undefined` ; sans visage → centre ; visage qui se déplace pendant `durationS` → entier du début à la fin, sinon `undefined`.
  - visages non analysés : cadrage au centre, `close` faux.
  - une photo : utilisable, durée libre.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter (note = netteté + 0,5 si un visage net + 0,3 si lumière entre 0,2 et 0,8 − tremblement). **Step 4 :** PASS.
- [ ] **Step 5 : commit** `feat(montage): choix des moments`

### Task 7: Le déroulé

**Files:** Create `packages/montage/src/{storyboard,plan}.ts`, `src/recipes/*.ts` (partie « quand et combien »). Test `packages/montage/test/plan.test.ts`.

**Interfaces — Produces:**
```ts
export const StepSchema = z.object({
  id: z.string(),                                  // "s01"
  recipe: z.enum(["opening", "mosaic", "burst", "long", "freeze", "ending"]),
  fromBeat: z.number(), toBeat: z.number(),        // multiples de 0,5
  /** Moments dans l'ordre d'apparition ; `in` : début dans le fichier (s). */
  shots: z.array(z.object({ source: z.string(), in: z.number() })).min(1),
  enter: z.enum(["cut", "cover", "center", "squares"]).default("cut"),
  layout: LayoutSchema.optional(),                 // mosaic, et opening à 3 colonnes
  title: z.boolean().optional(),
});
export const StoryboardSchema = z.object({
  version: z.literal(1), variant: z.number().int().min(0).default(0), title: z.string().max(81).optional(),
  music: z.object({ source: z.string(), in: z.number(), out: z.number() }).optional(),
  steps: z.array(StepSchema).min(1),
});
export function planStoryboard(o: { sheet: CueSheet; moments: Moment[]; wide: boolean; title?: string; variant: number;
  music?: Storyboard["music"]; frame: (m: Moment, aspect: number, s: number) => boolean }): { board: Storyboard; diagnostics: Diagnostic[] };
export function checkStoryboard(b: Storyboard, sheet: CueSheet, a: Analysis): Diagnostic[];
```

Règles de choix (table testée telle quelle) :

| Moment du morceau | Recette |
|---|---|
| 4 premiers temps (8 si une partie calme en dure au moins 8) | `opening` |
| `calm`, ou sens `down` | `long` (2 à 5 s), répétée avec un autre plan |
| `medium`, ou sens `up` | `mosaic`, une case par temps, puis `long` si la partie dure encore 4 temps |
| début d'une partie `strong` | `burst` (au plus 2 s ; demi-temps si ≥ 0,2 s et partie ≥ 8 temps, sinon temps), puis `long`, puis `mosaic` s'il reste 4 temps |
| 1 ou 2 temps avant la première partie `strong` | `freeze`, si l'étape d'avant garde au moins 2 temps |
| 4 derniers temps | `ending` |
| morceau `steady` | `long` et `mosaic` en alternance, un `burst` au plus, au milieu |

- [ ] **Step 1 : tests**
  - les étapes couvrent la grille sans trou ni chevauchement, sur 300 grilles et lots de plans tirés à graine fixe ; aucun instant deux fois ; un `freeze` au plus ; jamais deux mosaïques de même forme de suite ; rafale ≤ 2 s.
  - la table ci-dessus, une ligne par test.
  - ordre des plans : croissant d'une étape à l'autre, sauf ouverture, premier plan du temps fort et fin, choisis à la note.
  - au plus un passage visible (`enter` ≠ `cut`) par changement de partie ; après une mosaïque : `cover`.
  - même entrée → même déroulé ; `variant: 1` → autre déroulé ; deux morceaux différents → suites de recettes différentes.
  - 3 photos ; 1 vidéo de 4 s ; 4 moments : montage plus court si besoin, avertissement `montage.few-shots`, ni rafale ni 6 cases.
  - flashs : plans sombres et clairs alternés en rafale → estimation > 3 par seconde → rafale au temps.
  - `checkStoryboard` : plan inconnu, instant hors fichier, étapes qui se chevauchent, temps hors grille, instant répété : une erreur chacun, avec `path` = l'étape.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS. **Step 5 : commit** `feat(montage): déroulé d'après la musique`

### Task 8: Du déroulé au montage

**Files:** Create `packages/montage/src/build.ts`, compléter `src/recipes/*.ts` (`build`). Test `packages/montage/test/build.test.ts`, `packages/render/test/montage.test.ts`.

**Interfaces — Produces:**
```ts
export function buildMontage(o: { board: Storyboard; sheet: CueSheet; analysis: Analysis; profile: StyleProfile;
  presets: PresetRegistry; edlDir: string; keepSound?: boolean }): { edl: Edl; diagnostics: Diagnostic[] };
```
- `meta.kind: "music-montage"` ; chaque plan porte `why: { kind: "montage-<recette>", note: "<id d'étape>" }`. Piste `main` continue ; cases sur `cell-1`…`cell-6` ; plan qui recouvre sur `cover`.
- **Mosaïque** : dessous, le plan précédent continue (sinon le plus long moment libre) ; chaque case arrive sur son temps par une coupe nette et joue jusqu'à la fin.
- **`cover`** : plan plein cadre sur `cover`, 8 images de glissement (`ease-out-cubic`) qui finissent **sur** le temps, puis le même plan continue sur `main`, sans saut d'image. **`center`** : `gl-circle-open@1` ; **`squares`** : `gl-random-squares@1`.
- **Plan long** : poussée de 1 à 1,06 si `motion < 0,03` ou photo ; sinon rien. **Gel** : `freeze` sur la dernière image de l'étape d'avant.
- **Titre** : graphisme `headline` (une ligne, deux si `|` ; 40 caractères par ligne, sinon erreur), de l'image 0 à la fin de l'étape suivante, dans `freeBox` ; pas de place : autre plan d'ouverture parmi les 5 meilleurs ; sinon avertissement et plan sans visage.
- **Fin** : coupe sur le dernier temps, ou fondu au noir de l'image et du son si la dernière partie est `down`. La musique garde `in`/`out` de l'extrait, fondu de 10 ms au début.
- Son des plans : `hasAudio: false` sur les sources vidéo, ou −20 dB avec `keepSound`.

- [ ] **Step 1 : tests** : une recette par test (positions, durées, pistes) ; `validateEdl` sans erreur sur les 300 déroulés de la tâche 7 ; toute coupe, case ou fin de recouvrement est dans `{frameOf(b)}` ; continuité de `cover` (l'image suivante de `main` est la suivante du même fichier) ; titre sans place, titre absent ; deux appels → même EDL ; rendu réel de 8 s : aucune image noire, aucune image tenue faute de source.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS et suite complète. **Step 5 : regarder** le rendu image par image. **Step 6 : commit** `feat(montage): recettes en images`

### Task 9: Sons et couleurs

**Files:** Modify `packages/audio/src/pass.ts`, `packages/color/src/pass.ts`. Test des deux paquets.

- [ ] **Step 1 : tests** avec `meta.kind: "music-montage"` : un son sur chaque recouvrement et sur la dernière coupe avant une partie `strong` (`whoosh-soft`, `whoosh-swipe`, `whoosh` à tour de rôle, 6 dB sous le niveau habituel) ; aucun sur une case, une rafale ou le titre ; cases étalonnées comme les plans pleins ; niveau général sur les images quand il n'y a aucun visage. Sans `kind` : résultat inchangé.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS. **Step 5 : commit** `feat(audio): sons du montage musical`

### Task 10: La commande

**Files:** Create `packages/cli/src/montage.ts`. Modify `packages/cli/src/main.ts`, `packages/core/src/profile.ts` (section `musicMontage`, valeurs par défaut des contraintes globales), `docs/getting-started.md`. Test `packages/cli/test/montage.test.ts`.

**Interfaces — Produces:**
```ts
export async function musicMontage(inputs: string[], profile: StyleProfile, edlPath: string,
  o: { title?: string; durationS?: number; variant?: number; keepSound?: boolean }): Promise<{ edl: Edl; board: Storyboard }>;
export async function rebuildMontage(edlPath: string, board: Storyboard, profile: StyleProfile): Promise<Edl>;
```
`cutkiller montage <plans…> --music <fichier|recherche> [--title "A | B"] [--duration 20] [--variant 1] [--keep-sound] -p <profil> -o <video.mp4>` écrit la vidéo, `*.edl.json`, `*.analysis.json`, `*.storyboard.json` et affiche le déroulé en clair, une ligne par étape.

- [ ] **Step 1 : tests** : commande complète sur les plans et le morceau de `fixtures/music.ts` ; sans `--music` : plans posés et avertissement ; `--duration 5` ou `90` : refus qui donne 8 à 60 ; titre trop long : refus avant l'analyse ; deux musiques : la première, avec avertissement ; plans qui parlent : aucune transcription lancée.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS. **Step 5 : commit** `feat(cli): commande montage`

### Task 11: En conversation avec Claude

**Files:** Modify `packages/cli/src/mcp.ts`, `docs/agents.md`. Test `packages/cli/test/mcp.test.ts`.

**Interfaces — Produces** : `plan_montage` (plans, musique, titre, durée, variante → moments avec leurs notes, parties du morceau, déroulé ; aucun rendu) et `edit_montage` (`edlPath`, `steps`, `title`, `variant`, `render` → déroulé contrôlé, EDL reconstruit, rendu facultatif).

- [ ] **Step 1 : tests** : changer une recette, un plan, l'ordre ; un déroulé refusé laisse les trois fichiers intacts et nomme l'étape ; chemins hors de l'espace de travail refusés, liens compris ; noms de fichiers rendus comme des données ; retouche deux fois → même résultat.
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter ; la description donne la table des recettes et leurs limites. **Step 4 :** PASS. **Step 5 : essai réel** : Claude propose un déroulé, en change deux étapes, rend ; noter ce qui a gêné. **Step 6 : commit** `feat(mcp): montage en musique en conversation`

### Task 12: Contrôle qualité

**Files:** Create `packages/qa/src/checks/music.ts`. Modify `packages/qa/src/{rules,index,report}.ts`, `packages/cli/src/calibrate.ts`, `docs/rules.md`. Test `packages/qa/test/music.test.ts`.

**Règles** (`optional`, évaluées si `meta.kind === "music-montage"`) : `montage.music-cues` (poids 3 : coupes, cases et recouvrements à 1 image d'un temps ou demi-temps), `montage.cell-faces` (3 : aucun visage coupé), `montage.no-repeat` (2 : aucun instant deux fois, suite de `cover` exceptée), `montage.variety` (1 : ni deux recettes ni deux formes identiques de suite, `long` excepté). `image.flashes` reste, mesurée sur le rendu.

- [ ] **Step 1 : tests** : chaque règle passe sur un montage de la tâche 8 et échoue sur le défaut fabriqué (case décalée de 3 images, visage coupé, instant répété, deux mosaïques égales) ; les règles de parole sortent du total sur un montage musical ; un montage avec parole garde sa note exacte (fichiers de référence).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** PASS ; `pnpm run docs:rules` ; `calibrate --only` sur les 4 règles : chaque défaut est vu. **Step 5 : commit** `feat(qa): règles du montage musical`

### Task 13: Export, trois montages d'essai, comparaison

**Files:** Modify `packages/interchange/src/index.ts`, `docs/{export,EDL,BENCHMARK}.md`, `README.md`, `MEMOIRE.md`. Test `packages/interchange/test/`.

- [ ] **Step 1 : export, tests** : une case devient un plan recadré, mis à l'échelle et placé sur sa piste (FCP7 : `basicmotion` et `crop`) ; un gel, une image fixe de la bonne durée ; ce qui ne passe pas (glissements, passages par shader) est listé à l'écran. **Step 2 :** FAIL, implémenter, PASS ; commit `feat(export): cases et gels vers DaVinci`.
- [ ] **Step 3 : trois montages** : mêmes 12 à 20 plans de voyage libres de droits (ou ceux de l'utilisateur s'il en envoie), trois morceaux libres de caractères différents, 20 s, en 16:9 et 9:16. **Regardés en entier**, image par image aux passages. Vérifier : déroulés différents, 100 % des coupes calées, aucun visage coupé, ≤ 3 flashs par seconde.
- [ ] **Step 4 : temps** : rendu ≤ 1,5 × celui de `auto` avec les mêmes fichiers et la même durée ; chiffres dans `BENCHMARK.md`.
- [ ] **Step 5 : avant et après** : `auto` et `montage` sur les mêmes fichiers, envoyés à l'utilisateur, **qui juge**.
- [ ] **Step 6 :** suite complète, docs, `MEMOIRE.md` (§ 1, § 6, § 7) ; commit `docs: montage en musique`.

---

## Choix faits par Claude, à corriger si besoin

- Mesure à 4 temps supposée ; sur un morceau à trois temps, les coupes restent sur des temps, mais pas toujours sur le premier.
- Sous une mosaïque qui se remplit, on voit le plan précédent, pas du noir.
- Commande à part (`montage`) : `auto` garde son montage actuel, ce qui permet la comparaison.
- Le titre reste sur l'ouverture et l'étape suivante.
