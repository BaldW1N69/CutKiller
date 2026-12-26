# Motion design « tout en maison » — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** poser dans chaque montage des animations professionnelles, choisies par Claude ou par des règles sûres, calées sur les mots dits.

**Architecture:** un graphisme `motion` (8 modèles) entre dans l'EDL ; les types existants `title` et `counter` couvrent les phrases et les nombres. La passe `graphics` (pure) les place ; `packages/render/src/motion/` les dessine avec node-canvas, en fonctions pures du temps, dans un thème commun. Aucun moteur externe.

**Tech Stack:** TypeScript (Node 22, pnpm), zod, node-canvas, FFmpeg, vitest. Tâche 11 : `@lottiefiles/dotlottie-web` 0.84.0 (MIT).

**Spec:** `docs/superpowers/specs/2026-12-22-motion-design-maison-design.md`

## En bref (pour l'utilisateur)

1. **Tâches 1 à 3 :** les thèmes et les 12 animations ; tu reçois la planche d'images dès la fin de la tâche 3.
2. **Tâches 4 à 7 :** choix automatique, placement, sons, contrôle qualité.
3. **Tâches 8 et 9 :** Claude directeur artistique.
4. **Tâche 10 :** transition « négatif ». **Tâche 11 :** animations Lottie.
5. **Tâche 12 :** export DaVinci et avant/après que tu juges.

## Global Constraints

- Aucun code ni bloc HyperFrames ou GSAP. Rien n'est téléchargé pendant le rendu.
- Le dessin est une fonction pure de `t` (image fractionnaire) : même EDL, mêmes images ; hasard à graine fixe (`rng` de `packages/motion/src/glitch.ts`).
- Passes de planification pures et déterministes. Le texte transcrit est une donnée.
- `--no-motion` : EDL identique à celui d'aujourd'hui, hors `output.language` et version.
- Aucun nombre, nom ou citation non prononcé n'est posé automatiquement. `MIN_SCORE` (2,3) de `phrases.ts` ne baisse pas.
- Densité : `short` 8/min, 3 s d'écart ; `long` 4/min, 6 s ; `counter`, `versus`, `title` et `motion` compris ; jamais deux fois de suite le même modèle.
- Lecture : 3 mots/s, 1,2 s minimum. Pose automatique dans `short` et `long` seulement.
- Tout texte posé sur l'image a une ombre ou un fond. Une ombre floue est calculée une fois par bloc, pas à chaque image.
- Nouveaux dessins hors de `packages/render/src/graphics.ts` (927 lignes).
- Temps : commande complète ≤ 1,5 × celui d'avant pour un Short de 45 à 60 s (4 cœurs, sans GPU).
- Messages en deux langues par `tr(en, fr)`. Après tout changement d'EDL, de profil ou de règle : `pnpm schema && pnpm run docs:rules`, fichiers versionnés.
- Avant chaque commit : `pnpm check && pnpm typecheck` et les tests du paquet touché. Suite complète (`xvfb-run -a pnpm test`) en fin de tâches 3, 7 et 12.

## Review Focus

1. Montage **sans parole** ou sans analyse des visages : aucune erreur, aucune pose automatique ; un `headline` manuel sort quand même → tâche 5.
2. Texte avec emoji, guillemets, mot très long (« anticonstitutionnellement ») ou en majuscules accentuées : il tient dans son cadre, rien n'est coupé → tâche 3.
3. EDL retouché à la main (repère hors de l'animation, modèle inconnu, texte vide) : message qui nomme le graphisme fautif, pas de plantage → tâche 1.
4. Valeurs extrêmes d'un graphique (0, négative, 3 et 3 000 000, toutes égales) : barres justes, à l'échelle, depuis zéro → tâche 3.
5. EDL d'avant (1.5, sans thème ni langue) : rendu inchangé au pixel près → tâche 2.

## Fichiers

| Fichier | Rôle |
|---|---|
| `packages/core/src/motion-graphic.ts` (nouveau) | contenus des 8 modèles, choix, moments (types), fonctions pures associées |
| `packages/core/src/theme.ts` (nouveau), `presets/theme/*.json`, `assets/fonts/*` | thèmes et polices OFL |
| `packages/render/src/motion/kit.ts` (nouveau) | texte ajusté, interlettrage, ombre, fond, tracé progressif, marqueur, nombres |
| `packages/render/src/motion/{swap,annotate,chart,ring,checklist,quote,lower-third,headline}.ts`, `index.ts` (nouveaux) | un dessin par fichier |
| `packages/motion/src/{moments,truth,zone,choreograph}.ts` (nouveaux) | moments, vérité, zone libre, placement et rythme |
| `packages/editorial/src/motion-director.ts` (nouveau) | choix par Claude avec `--ai` |
| `packages/qa/src/checks/motion-graphics.ts` (nouveau) | 4 règles |
| `packages/render/src/layers.ts` (nouveau) | export des graphismes en clips transparents |
| `fixtures/motion-board.ts` (nouveau) | planche de contrôle |

---

### Task 1: Ménage, puis le graphisme `motion` dans l'EDL

**Files:**
- Delete: `packages/hyperframes/`, `.github/workflows/motion-windows.yml`
- Create: `packages/core/src/motion-graphic.ts`
- Modify: `packages/core/src/{edl,validate,index}.ts` (`EDL_VERSION = "1.6.0"`), `packages/cut/src/assemble.ts`, `packages/cli/src/pipeline.ts`, `docs/EDL.md`, `docs/research/hyperframes-mesures.md` (une ligne : décision et retrait de la sonde)
- Test: `packages/core/test/motion-graphic.test.ts`

**Interfaces — Produces:**

```ts
export const MotionContentSchema = z.discriminatedUnion("model", [/* 8 modèles */]);
export type MotionContent = z.infer<typeof MotionContentSchema>;
export type MotionModel = MotionContent["model"];
export interface Box { x: number; y: number; w: number; h: number } // fractions de l'image, coin haut gauche
// nouveau membre de GraphicSchema : id, fromFrame, toFrame, why, plus
{ type: "motion"; content: MotionContent; cues: number[]; zone: "over" | "full"; box: Box;
  background?: string; origin: "rules" | "claude" | "manual"; hides: string[] }
export type MotionGraphic = Extract<Graphic, { type: "motion" }>;
export function motionText(c: MotionContent): string[]; // tout le texte affiché, dans l'ordre
export function cueCount(c: MotionContent): number;
export function peakFrame(g: MotionGraphic): number | undefined; // temps fort : dernier repère, undefined sans repère
export function soundFamily(m: MotionModel): "text" | "number" | "list" | "card";
// OutputSchema : theme?: PresetRef ; language?: string (ISO 639-1)
// counter : label? ≤ 40. title : style gagne "over" ; box?: Box (cadre du mode "over" ; défaut { x: 0.08, y: 0.55, w: 0.84, h: 0.25 }) ; mark: "underline" | "highlight" | "circle" (défaut "underline")
```

| Modèle | Champs | Repères | Son |
|---|---|---|---|
| `swap` | `prefix` ≤ 40, `options` 2 à 5 × 24, `suffix` ≤ 40 | un par option | text |
| `annotate` | `text` ≤ 120, `emphasis` ≤ 40 (contenu dans `text`), `note` ≤ 60 | 1 | text |
| `chart` | `kind`: `bars` \| `line`, `items` 2 à 6 `{label ≤ 16, value}`, `unit` ≤ 16, `emphasize?` (indice) | un par valeur | number |
| `ring` | `percent` 0–100, `label?` ≤ 40 | 1 | number |
| `checklist` | `title?` ≤ 40, `items` 2 à 5 × 40 | un par ligne | list |
| `quote` | `quote` ≤ 200, `name` ≤ 40, `role?` ≤ 40, `emphasis?` ≤ 40 | 0 | card |
| `lower-third` | `name` ≤ 40, `role?` ≤ 50 | 0 | card |
| `headline` | `lines` 1 à 2 `{text ≤ 40, voice: "display" \| "accent"}`, `kicker?` ≤ 30, `caption?` ≤ 60, `align`: `center` \| `bottom-left` | un par ligne | card |

`cues` : images de la timeline, croissantes, dans `[fromFrame, toFrame)`. `hides` : identifiants des sous-titres masqués. `background` : image, chemin relatif à l'EDL.

- [ ] **Step 1:** supprimer la sonde et son job. `git grep -il hyperframes` ne cite plus que `docs/` et `MEMOIRE.md`.
- [ ] **Step 2: tests qui échouent**

```ts
test("un EDL 1.5 se relit sans changement", () => expect(parseEdl(edl15).ok).toBe(true));
test.each(oneOfEach)("%s : aller-retour JSON identique", (g) =>
  expect(GraphicSchema.parse(JSON.parse(JSON.stringify(g)))).toEqual(g));
test("repère hors de l'animation : erreur qui nomme le graphisme", () =>
  expect(validateEdl(withMotion({ id: "m1", fromFrame: 30, toFrame: 60, cues: [90] }))).toContainEqual(
    expect.objectContaining({ level: "error", code: "graphics.cues", message: expect.stringContaining("m1") })));
```

  Mêmes attentes pour : nombre de repères ≠ `cueCount` (`graphics.cues`) ; cadre hors de l'image, `x + w > 1` (`graphics.box`) ; `emphasis` absente de `text` (`graphics.emphasis`). `hides` inconnu : avertissement `graphics.hides`. Modèle inconnu ou texte vide : `parseEdl` renvoie `ok: false` avec le chemin `graphics.0.content`.
- [ ] **Step 3:** `pnpm vitest run packages/core/test/motion-graphic.test.ts` → échec.
- [ ] **Step 4:** écrire schémas, fonctions et contrôles. `plan()` écrit `output.language` avec la langue parlée (option `language` d'`assembleEdl`). Le rendu ignore encore `motion`.
- [ ] **Step 5:** même commande → réussite ; `pnpm schema` ; section « motion » dans `docs/EDL.md`.
- [ ] **Step 6:** commit `feat(core): graphisme motion dans l'EDL (1.6.0)`.

---

### Task 2: Thèmes, et graphismes existants au thème

**Files:**
- Create: `packages/core/src/theme.ts`, `presets/theme/{magazine,minimal,cinema,cinema-bold}@1.0.0.json`, `assets/fonts/{inter,instrument-serif,bebas-neue}/` (fichiers `.ttf` + `OFL.txt`), `packages/render/src/motion/kit.ts`
- Modify: `packages/style/src/index.ts` (`kind: "theme"`), `packages/core/src/profile.ts`, `profiles/*.yaml`, `packages/render/src/{graphics,video,index}.ts`, `LICENSES.md`
- Test: `packages/style/test/theme.test.ts`, `packages/render/test/{kit,graphics}.test.ts`

**Interfaces — Produces:**

```ts
// core/theme.ts
export interface FontRef { file: string; family: string; weight: number; italic: boolean }
export interface ThemeParams { display: FontRef; accentFont: FontRef; text: string; accent: string; ink: string; background: string;
  tracking: number /* em */; leading: number; marker: boolean; pace: "lively" | "calm" | "still" }
// style : themeOf(registry: PresetRegistry, ref: string): ThemeParams
// profil : graphics.motion
{ auto: boolean; theme?: string; maxPerMin: number; minSpacingS: number }
// render/motion/kit.ts
export interface TextBlock { fontPx: number; lines: { text: string; x: number; baseline: number; width: number }[]; w: number; h: number }
export function fitText(ctx, text: string, font: FontRef, area: { w: number; h: number }, o: { maxPx: number; tracking: number; leading: number; maxLines: number }): TextBlock;
export function drawText(ctx, text: string, x: number, baseline: number, o: { font: FontRef; px: number; tracking: number; fill: string }): void;
export function shadowOf(block: TextBlock, font: FontRef): Canvas;   // calculée une fois, mise en cache par le peintre
export function panel(ctx, box: Box, theme: ThemeParams, p: number): void;
export function strokeReveal(ctx, points: readonly [number, number][], p: number, width: number, color: string): void;
export function marker(ctx, kind: "underline" | "highlight" | "circle", box: Box, p: number, seed: number, color: string): void;
export function entrance(pace: ThemeParams["pace"], elapsedS: number): { opacity: number; dy: number; scale: number };
export function formatNumber(v: number, decimals: number, language?: string): string;
```

`drawText` applique l'interlettrage en plaçant chaque graphème à `largeur(préfixe) + i × tracking`, ce qui garde le crénage.

| Thème | Titre / appui | Texte, accent, fond | Lettres, interligne | Marqueur, vivacité | Profils |
|---|---|---|---|---|---|
| `magazine` | Inter ExtraBold / Instrument Serif Italic | `#FFFFFF`, `#FFE14D`, `#111111` | -0,02 ; 1,0 | oui, `lively` | `short`, `long` |
| `minimal` | Inter Medium / Inter Medium | `#FFFFFF`, `#FFFFFF`, `#111111` | 0 ; 1,1 | non, `calm` | `tutorial` |
| `cinema` | Instrument Serif / Inter Bold | `#F4ECD2`, `#F4C95D`, `#0B0B0D` | -0,04 ; 0,9 | non, `still` | `cinematic`, `cinematic-short` |
| `cinema-bold` | Bebas Neue / Inter Bold | comme `cinema` | -0,01 ; 0,9 | non, `still` | au choix |

`graphics.motion` : `short` `{auto: true, maxPerMin: 8, minSpacingS: 3}` ; `long` `{auto: true, 4, 6}` ; les trois autres `auto: false`. Défaut du schéma : `auto: false`, sans thème.

- [ ] **Step 1: tests qui échouent**

```ts
expect(formatNumber(1234.5, 1, "fr")).toBe("1 234,5"); // espace insécable U+00A0, présente dans les 4 polices
expect(formatNumber(1234.5, 1, "en")).toBe("1,234.5");
expect(formatNumber(1234.5, 1)).toBe(formatCount(1234.5, 1)); // sans langue : inchangé
```

  Et : chaque thème se charge ; chaque police dessine « àâäçéèêëîïôöùûüÿœæ€«»’ » sans glyphe manquant (largeur et pixels différents de ceux de U+FFFF) ; chaque dossier de police a son `OFL.txt` ; contraste texte/fond ≥ 4,5 ; `fitText` : le plus long mot tient toujours dans la largeur ; `entrance("still", 0)` vaut déjà `{ opacity: 1, dy: 0, scale: 1 }` ; EDL sans thème ni langue avec `counter`, `title`, `versus` : images identiques au pixel à celles d'avant ; `title` `over` : aucun panneau (coin de l'image inchangé), texte dessiné ; `mark: "circle"` : pixels d'accent autour de la ligne forte.
- [ ] **Step 2:** échec constaté.
- [ ] **Step 3:** polices prises des paquets `@expo-google-fonts/{inter,instrument-serif,bebas-neue}` (copie des `.ttf` et de la licence OFL seulement, sans dépendance). `GraphicsPainter` reçoit le thème de `output.theme` ; s'il existe, tous les graphismes prennent ses polices. `counter` dessine `label` sous le nombre. Le nombre et son unité ont **une seule** couleur.
- [ ] **Step 4:** réussite ; `pnpm schema`. **Step 5:** commit `feat(style): thèmes, et graphismes existants au thème`.

---

### Task 3: Les 8 dessins, regardés un par un

**Files:**
- Create: `packages/render/src/motion/{index,swap,annotate,chart,ring,checklist,quote,lower-third,headline}.ts`, `fixtures/motion-board.ts`
- Modify: `packages/render/src/graphics.ts` (un `case "motion"`), `packages/captions/src/timeline.ts`
- Test: `packages/render/test/motion.test.ts`, `packages/captions/test/captions.test.ts`

**Interfaces:**
- Consumes: tâches 1 et 2.
- Produces:

```ts
export interface MotionDraw { ctx: CanvasRenderingContext2D; g: MotionGraphic; theme: ThemeParams; t: number; W: number; H: number;
  fps: number; language?: string; image?: Image; shadows: Map<string, Canvas> }
export function drawMotion(d: MotionDraw): void; // choisit le dessin selon g.content.model
```

| Modèle | Mouvement |
|---|---|
| `swap` | l'option sort vers le haut, la suivante entre par le bas, à son repère ; `suffix` se décale en douceur |
| `annotate` | `text` déjà là, ellipse à la main tracée au repère, trait, puis `note` sur fond du thème |
| `chart` | barres depuis zéro ou courbe tracée, chaque valeur monte à son repère ; `emphasize` seule en couleur d'accent |
| `ring` | l'arc et le nombre montent ensemble et se posent au repère |
| `checklist` | lignes présentes en retrait, chacune s'éclaire et sa coche se trace à son repère |
| `quote` | grand guillemet, texte par groupes de mots, `emphasis` marqué, puis nom et rôle |
| `lower-third` | trait vertical, puis nom et rôle glissent depuis la gauche ; en bas à gauche, hors interface |
| `headline` | lignes serrées, une par repère ; `kicker` au-dessus, `caption` en bas |

`zone: "full"` : panneau du thème, ou `image` assombrie à 55 %. Sortie commune : 0,25 s. Sans thème dans l'EDL : `magazine`.

- [ ] **Step 1: tests qui échouent**, pour chaque modèle en 1080×1920 et 1920×1080 : rien avant `fromFrame` ni à partir de `toFrame` ; aucun pixel hors de `box` en `over` ; deux dessins du même `t` identiques octet à octet ; état différent juste avant et 0,3 s après chaque repère ; texte le plus long permis, « anticonstitutionnellement », « ÉCŒURÉ », « 🎬 "déjà" » : dans le cadre. Pour `chart` : hauteurs proportionnelles aux valeurs à 2 px près pour `[20, 65]` ; `[0, 5]`, `[-3, 4]`, `[3, 3000000]` et `[7, 7]` se dessinent sans erreur, zéro commun. Pour `hides` : sous-titre non dessiné, toujours dans le `.srt`.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire les 8 dessins et le masquage des sous-titres (`hides`, et tous en `zone: "full"` si leurs mots y figurent).
- [ ] **Step 4:** `pnpm tsx fixtures/motion-board.ts --out out/motion-board` : 12 animations × 9:16 et 16:9 × texte court et long accentué × image claire et sombre, au début, au repère et à la fin. **Regarder toute la planche**, corriger, recommencer jusqu'à : aucun texte coupé, lisible partout, visage de la fixture jamais couvert en `over`.
- [ ] **Step 5:** mesurer le coût par image de chaque dessin (cible : moyenne ≤ 8 ms en 1080×1920) ; suite complète → réussite.
- [ ] **Step 6:** commit `feat(render): 8 animations maison et planche de contrôle`, puis **envoyer la planche à l'utilisateur**. Continuer sans attendre ; ses retours règlent les thèmes.

---

### Task 4: Trouver les moments, vérifier les données

**Files:**
- Create: `packages/motion/src/moments.ts`, `packages/motion/src/truth.ts`
- Modify: `packages/core/src/{motion-graphic,lexicon}.ts` (types ci-dessous ; mots d'énumération, de définition et de citation, fr et en), `packages/motion/src/graphics.ts` (`spokenNumbers` rend aussi `wordFrom`, `wordTo`)
- Test: `packages/motion/test/{moments,truth}.test.ts`

**Interfaces — Produces:**

```ts
// core/motion-graphic.ts (dans core pour éviter une boucle entre paquets)
export const ChoiceContentSchema = z.union([MotionContentSchema,
  z.object({ model: z.literal("phrase"), text: /* ≤ 120 */, emphasis: /* ≤ 40, facultatif */, mark: /* comme title, facultatif */ }),
  z.object({ model: z.literal("number"), value: z.number(), decimals: /* 0–3 */, prefix: /* ≤ 12 */, suffix: /* ≤ 16 */, label: /* ≤ 40, facultatif */ })]);
export type ChoiceContent = z.infer<typeof ChoiceContentSchema>;
export type MomentKind = "number" | "percent" | "series" | "enumeration" | "strong-line" | "definition" | "quote" | "person" | "topic";
export interface Moment { id: string; kind: MomentKind; wordFrom: number; wordTo: number; score: number; suggestion?: ChoiceContent }
export interface MotionChoice { content: ChoiceContent; wordFrom?: number; wordTo?: number; atS?: number; durationS?: number; origin: "claude" | "manual"; note?: string }
// motion
export function findMoments(words: readonly SpokenWord[], language: string | undefined, fps: number): Moment[];
export function cuesFor(c: ChoiceContent, words: readonly SpokenWord[], wordFrom: number, wordTo: number): number[];
export function unspoken(c: ChoiceContent, words: readonly SpokenWord[], language?: string): string[]; // [] = tout a été dit
```

`suggestion` seulement pour `phrase`, `number`, `ring`, `chart`, `checklist`. `strong-line` réutilise `strongPhrases` tel quel ; nombres en lettres par `numberInWords`.

- [ ] **Step 1: tests qui échouent**

```ts
"on est passés de 20 % à 65 %"            → chart, items [20, 65], unit "%"
"12 clients et 40 %"                      → pas de chart (unités différentes)
"d'abord filmer, ensuite monter, enfin publier" → checklist ["Filmer","Monter","Publier"], 3 repères sur les 3 verbes
"three things: price, speed and trust"    → checklist de 3
"80 % des gens abandonnent"               → ring 80
"1 234,5 €"                               → number 1234.5, decimals 1
"en 2019"                                 → aucun moment number (année)
unspoken({model:"number",value:70,…}, "soixante-cinq pour cent") → ["70"]
unspoken({model:"ring",percent:65}, "soixante-cinq pour cent")   → []
unspoken({model:"quote",quote:"la vie est belle",…}, "la vie est dure") → la citation
unspoken({model:"lower-third",name:"Doug Hurley"}, "… Doug Hurley …")   → []
liste de mots vide, ou langue non couverte → [] partout, sans erreur
```

  Les nombres écrits dans tout texte affiché (note d'`annotate`, libellés, surtitres) sont vérifiés aussi. Dans un `chart`, un libellé non prononcé est refusé comme un nombre. Sans libellé dit (« de 20 % à 65 % ») : « avant » et « après », dans la langue parlée, seuls mots ajoutés permis.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire. **Step 4:** réussite. **Step 5:** commit `feat(motion): moments et vérité des données`.

---

### Task 5: Placement et rythme

**Files:**
- Create: `packages/motion/src/{zone,choreograph}.ts`
- Modify: `packages/motion/src/graphics.ts`, `packages/core/src/{pass,framing}.ts`, `packages/captions/src/layout.ts`, `packages/cut/src/assemble.ts` (`output.theme`), `packages/cli/src/{pipeline,main}.ts` (`--no-motion`)
- Test: `packages/motion/test/{zone,choreograph}.test.ts`

**Interfaces:**
- Consumes: tâches 1 et 4 ; `clipFraming` ; `profileSafeArea` et `Margins`, **à déplacer** de `captions/src/layout.ts` vers `core/src/framing.ts` et réexportés par `captions` (`captions` dépend déjà de `motion`).
- Produces:

```ts
// PassContext : motionChoices?: readonly MotionChoice[]; noMotion?: boolean
export function faceBoxes(edl: Edl, analysis: Analysis, from: number, to: number): Box[] | undefined; // undefined : visages non analysés
export function freeBox(edl: Edl, ctx: PassContext, from: number, to: number, aspect: number): Box | undefined;
export function choreograph(edl: Edl, ctx: PassContext, moments: readonly Moment[], taken: readonly Graphic[]): { graphics: Graphic[]; diagnostics: Diagnostic[] };
```

Ordre dans la passe : cold open et `versus` → choix de Claude ou manuels → chiffres et listes dits → images et vidéos → phrases (`placeTitles`). Un choix de Claude qui recouvre un élément automatique le remplace. `phrase` devient un `title`, `number` un `counter`. Identifiants automatiques `auto-motion-001`… ; `origin: "manual"` n'est jamais retiré. Quand `graphics.motion.auto` est vrai, `placeTitles` pose aussi des phrases dans les profils où `titles.enabled` est faux (`short`), et choisit `over` si `freeBox` répond, sinon `full` ou `side` comme aujourd'hui ; `profiles/short.yaml` garde `titles` tel quel, pour que `--no-motion` redonne le montage d'aujourd'hui. Identifiants des choix : `claude-001`…, `manual-001`… ; seuls les `auto-*` peuvent être remplacés.

- [ ] **Step 1: tests qui échouent**
  - `noMotion`, ou profil sans `graphics.motion` : graphismes **strictement égaux** à ceux d'avant, pas d'`output.theme` ;
  - visage au centre d'un 9:16 : `checklist` passe en `full`, une phrase tient sous le visage en `over`, `annotate` et `lower-third` sont retirés avec un diagnostic ;
  - visages non analysés : tout passe en `full` ;
  - aucun cadre ne touche un visage, la zone des sous-titres visibles ou une `safeZone` ;
  - jamais pendant une transition, un `versus`, une image ou une vidéo plein cadre ;
  - 20 moments en 60 s, profil `short` : ≤ 8 graphismes hors images, écarts ≥ 3 s, pas deux modèles identiques de suite ;
  - durée ≥ max(1,2 s ; mots / 3) et fin ≤ fin de la phrase + 0,6 s ; sinon retiré ;
  - à force égale, le moment qui tombe dans un trou plus long que `montage.maxVisualGapS` passe d'abord ; un trou sans moment reste vide ;
  - `full` prend pour `background` l'image du sujet (`Illustration.topic` la plus forte, sans vidéo) si elle existe ;
  - `headline` avec `kicker` venant de Claude dans un profil `short` : refusé ;
  - nombre non prononcé : retiré si `claude`, gardé si `manual` ;
  - **aucune transcription** : pas d'erreur ; un `headline` manuel avec `atS: 0` et `durationS: 2` est posé ;
  - deux passages successifs donnent le même EDL ;
  - `hides` ne contient que des sous-titres dont tous les mots figurent dans le texte affiché.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire. `auto: false` n'arrête que les règles. **Step 4:** réussite ; tests existants de `graphics` inchangés.
- [ ] **Step 5:** monter le Short Hurley, **regarder** chaque animation, noter ce qui cloche. **Step 6:** commit `feat(motion): placement et rythme des animations`.

---

### Task 6: Sons

**Files:** Modify `packages/audio/src/pass.ts`, `packages/core/src/profile.ts`, `profiles/{short,long}.yaml` ; Test `packages/audio/test/audio.test.ts`

**Interfaces:** Consumes `soundFamily`, `peakFrame`. Produces `audio.sfx.motion?: Partial<Record<"text" | "number" | "list" | "card", string[]>>`.

- [ ] **Step 1: tests qui échouent** : au plus 2 sons par animation (entrée, temps fort) ; deux `swap` successifs n'ont pas le même son quand la famille en a 2 ; champ absent : aucun son ajouté et pistes identiques à aujourd'hui ; `syncTo` vaut `graphic:<id>`.
- [ ] **Step 2:** échec. **Step 3:** écrire, avec les sons existants (`whoosh-soft`, `whoosh-swipe`, `punch-tick`). **Step 4:** réussite. **Step 5:** commit `feat(audio): sons alternés des animations`.

---

### Task 7: Contrôle qualité

**Files:** Create `packages/qa/src/checks/motion-graphics.ts` ; Modify `packages/qa/src/{rules,index}.ts`, `packages/qa/src/checks/{editorial,subject}.ts`, `packages/cli/src/calibrate.ts` ; Test `packages/qa/test/motion-graphics.test.ts`

**Interfaces:** Produces `checkMotionTruth`, `checkMotionPlacement`, `checkMotionReading`, `checkMotionRhythm`, de forme `(edl: Edl, profile: StyleProfile, analysis?: Analysis) => CheckResult`.

| Règle | Échoue si | Poids |
|---|---|---|
| `editorial.motion-truth` | donnée non dite, origine automatique (`manual` : signalée, score intact) | 3 |
| `motion.graphic-placement` | cadre sur un visage, un sous-titre visible, l'interface ou hors image | 2 |
| `motion.graphic-reading` | plus de 3 mots/s ou moins de 1,2 s | 2 |
| `motion.graphic-rhythm` | écart, densité ou répétition hors profil | 1 |

La règle de placement contrôle aussi les `title` en mode `over` (leur `box`) ; celle de rythme compte `counter`, `versus`, `title` et `motion`.

- [ ] **Step 1: tests qui échouent** : un bon et un mauvais cas par règle ; sans graphisme `motion` ni `title` `over`, les 4 sont `not-evaluated` et la note d'un montage existant est inchangée ; une animation compte comme image nouvelle à l'entrée, et à la sortie en `full` ; un visage caché par une animation `full` n'est pas compté comme perdu ; 30 animations n'obtiennent pas une meilleure note éditoriale que 8.
- [ ] **Step 2:** échec. **Step 3:** écrire ; `pnpm schema && pnpm run docs:rules` ; un défaut injecté par règle dans `calibrate`. **Step 4:** suite complète → réussite, 48 règles. **Step 5:** commit `feat(qa): 4 règles pour les animations`.

---

### Task 8: Claude directeur artistique, en conversation

**Files:** Modify `packages/core/src/motion-graphic.ts` (`MotionBrief`), `packages/cli/src/{mcp,pipeline,shorts}.ts`, `docs/agents.md` ; Test `packages/cli/test/mcp.test.ts`

**Interfaces — Produces:**

```ts
// core
export interface MotionBrief { words: string; moments: Moment[]; busy: { fromS: number; toS: number; what: string }[]; catalogue: string; limits: string }
// pipeline.ts
export function motionBrief(edlPath: string, profile: StyleProfile): Promise<MotionBrief>;
export function applyMotion(edlPath: string, profile: StyleProfile, choices: readonly MotionChoice[]): Promise<{ edl: Edl; placed: number; refused: { index: number; reason: string }[] }>;
```

Outils MCP : `motion_brief` et `place_motion`. `make_shorts` gagne `render: boolean` (défaut `true`) : à `false`, il s'arrête aux EDL.

- [ ] **Step 1: tests qui échouent** : `motion_brief` rend les mots numérotés ; `place_motion` avec 3 choix dont un nombre non dit → 2 posés, 1 refusé avec sa raison ; deux appels identiques → même EDL, sons compris ; un choix mal formé n'annule pas les autres ; `make_shorts` avec `render: false` ne crée aucun `.mp4` ; chemin hors de l'espace de travail refusé.
- [ ] **Step 2:** échec. **Step 3:** `applyMotion` appelle `choreograph` avec les graphismes déjà présents comme `taken`, puis `audioPass` ; il ne relance pas `graphicsPass`. Les descriptions des outils donnent les consignes : pas d'animation sans raison, montrer ce dont on parle, varier. **Step 4:** réussite.
- [ ] **Step 5:** essai réel : choisir les animations du Short Hurley avec ces deux outils, rendre, **regarder**. **Step 6:** commit `feat(mcp): Claude choisit les animations`.

---

### Task 9: Claude directeur artistique avec `--ai`

**Files:** Create `packages/editorial/src/motion-director.ts` ; Modify `packages/editorial/src/index.ts`, `packages/cli/src/{main,pipeline,shorts}.ts` ; Test `packages/editorial/test/motion-director.test.ts`

**Interfaces:** Consumes `MotionBrief`, `ClaudeLike`, `hasAnthropicCredentials`, `MODEL`. Produces `claudeMotion(brief: MotionBrief, o: { client?: ClaudeLike; log?: (m: string) => void }): Promise<MotionChoice[] | undefined>` (`undefined` = règles seules).

- [ ] **Step 1: tests qui échouent** avec un client factice : réponse valide → choix `origin: "claude"` ; un élément invalide sur 3 → 2 gardés ; refus, réponse coupée, JSON invalide, erreur 429 ou absence d'identifiants → `undefined` et un message ; la transcription est transmise comme donnée délimitée, hors du prompt système.
- [ ] **Step 2:** échec. **Step 3:** écrire sur le modèle de `claudeShorts` (`packages/editorial/src/claude.ts`). **Step 4:** réussite. **Step 5:** commit `feat(editorial): choix des animations avec --ai`.

---

### Task 10: Transition « négatif » (référence shotbysob)

**Files:** Create `presets/transition/flash-invert@1.0.0.json`, `packages/motion/src/invert.ts` ; Modify `packages/motion/src/{presets,timeline}.ts`, `packages/render/src/video.ts` ; Test `packages/motion/test/motion.test.ts`, `packages/render/test/render.test.ts`

**Interfaces:** Produces `{ type: "invert"; durationMs: number }` dans `TransitionParamsSchema` ; `invertAt(f: number): boolean` dans `MotionTimeline` ; `applyInvert(frame: Buffer): void` (gris BT.709, puis 255 − v ; alpha inchangé).

- [ ] **Step 1: tests qui échouent** : `applyInvert` sur blanc, noir et rouge pur (BGRA `0,0,255,255`) donne 0, 255 et 201 ± 1 ; à 24 i/s et `durationMs: 83`, exactement 2 images, la dernière du plan sortant et la première du suivant ; titres et sous-titres inversés aussi ; 3 transitions en 1 s : la règle `image.flashes` se prononce sur le rendu.
- [ ] **Step 2:** échec. **Step 3:** écrire ; l'effet passe en dernier. Jamais posé automatiquement. **Step 4:** réussite, puis comparaison à l'œil avec la référence. **Step 5:** commit `feat(motion): transition flash-invert`.

---

### Task 11: Animations Lottie (option validée par l'utilisateur le 2026-12-22)

**Files:** Create `packages/render/src/lottie.ts` ; Modify `packages/core/src/{edl,motion-graphic,validate}.ts`, `packages/render/src/graphics.ts`, `packages/render/package.json`, `packages/cli/src/mcp.ts` (catalogue), `LICENSES.md`, `docs/EDL.md` ; Test `packages/render/test/lottie.test.ts`, `fixtures/lottie/check.json` (écrit à la main, à nous)

**Interfaces — Produces:** choix `{ model: "lottie"; src }` dans `ChoiceContentSchema` ; graphisme `{ type: "lottie"; src: string; box: Box; speed: number /* 0,1–4, défaut 1 */; loop: boolean /* défaut false : tient la dernière image */; credit?: string }` ; `class LottieLayer { static load(path: string, w: number, h: number): Promise<LottieLayer>; draw(ctx, seconds: number, x: number, y: number): void; close(): void }`.

- [ ] **Step 1: tests qui échouent** : la coche se dessine, fond transparent ; même `t` → mêmes pixels ; `loop: false` tient la dernière image ; fichier corrompu, de plus de 5 Mo ou qui appelle une image distante → avertissement, montage rendu sans lui ; chemin hors de l'espace de travail refusé ; aucun accès réseau (`fetch` remplacé par une erreur, sauf adresse `data:`).
- [ ] **Step 2:** échec. **Step 3:** charger le module WASM depuis le paquet local par `setWasmUrl("data:application/wasm;base64,…")` (sinon il est téléchargé). Jamais posé par les règles. **Step 4:** réussite. **Step 5:** commit `feat(render): animations Lottie`.

---

### Task 12: Export, documentation, avant/après

**Files:** Create `packages/render/src/layers.ts` ; Modify `packages/interchange/src/index.ts`, `packages/cli/src/{main,mcp}.ts`, `docs/{export,getting-started,BENCHMARK}.md`, `README.md`, `README.fr.md`, `MEMOIRE.md` ; Test `packages/render/test/layers.test.ts`, `packages/interchange/test/interchange.test.ts`

**Interfaces:** Produces `renderGraphicLayers(edl: Edl, o: { baseDir: string; outDir: string }): Promise<Map<string, string>>` (identifiant → `.mov` ProRes 4444, alpha droit). `ExportOptions` gagne `layers?: ReadonlyMap<string, string>`. `export` écrit les clips dans `<sortie>-calques/`, sauf avec `--no-layers`.

- [ ] **Step 1: tests qui échouent** : `ffprobe` annonce `yuva444p*` ; coin alpha 0, centre d'une lettre alpha 255 ; durée exacte à l'image ; OTIO et XML ont une piste « Motion » par niveau de recouvrement, chaque clip à la bonne image ; sans calque, fichiers identiques à aujourd'hui.
- [ ] **Step 2:** échec. **Step 3:** écrire : `GraphicsPainter` sur une toile vide, un graphisme à la fois. **Step 4:** réussite.
- [ ] **Step 5: avant/après** sur Hurley (adresse dans `docs/research/hyperframes-mesures.md`), Short et long, même source, version d'avant prise de `main` : trous sans image nouvelle, données non dites (0 attendu), collisions (0 attendu), QA (≥ avant), temps (≤ 1,5 ×). Résultats, bons ou mauvais, dans `docs/BENCHMARK.md`.
- [ ] **Step 6:** un extrait dans l'esprit des 2 références (thème `cinema`, `headline`, `flash-invert`) sur des plans libres de droits.
- [ ] **Step 7:** regarder tous les rendus en entier, puis envoyer à l'utilisateur les avant/après. **C'est lui qui juge** ; ses remarques vont dans `docs/review/CORRECTIONS.md`.
- [ ] **Step 8:** suite complète, `MEMOIRE.md` (§ 1, 3, 6, 7), commit `docs: motion design, mesures et avant/après`.
