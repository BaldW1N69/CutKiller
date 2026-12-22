# Motion design, moteur mixte — Implementation Plan

> **REMPLACÉ le 2026-12-22, ne plus exécuter** : voir `2026-12-22-motion-design-maison.md`. Seule la tâche 1 a été faite.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** poser dans chaque montage des animations professionnelles, choisies par Claude ou par des règles sûres, calées sur les mots dits.

**Architecture:** un graphisme `motion`, neutre vis-à-vis du moteur, entre dans l'EDL. La passe `graphics` (pure) le place ; un paquet isolé, `@cutkiller/hyperframes`, le fabrique en calque transparent mis en cache ; notre compositeur le pose sous les sous-titres. Sans moteur, rien ne change.

**Tech Stack:** TypeScript (Node 22, pnpm), zod, node-canvas, FFmpeg, HyperFrames 0.10.60 (npm, Apache-2.0), GSAP 3.14.2 (téléchargé chez l'utilisateur), Web Animations pour les modèles maison, vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-motion-design-mixte-design.md`

## En bref (pour l'utilisateur)

1. **Tâche 1 : preuve sur un vrai rush, puis arrêt.** Si la transparence, Windows ou le temps de rendu échouent, je reviens vers toi avant de continuer.
2. **Tâches 2 à 6 :** moteur, thèmes, 12 modèles.
3. **Tâches 7 à 10 :** choix automatique, placement, sons, contrôle qualité.
4. **Tâches 11 et 12 :** Claude directeur artistique.
5. **Tâches 13 et 14 :** transition « négatif », export DaVinci, avant/après que tu juges.

### Ajouts tirés des 2 références du 2026-12-22 (validés par l'utilisateur le 2026-12-22)

| Vu dans la référence | Mesuré | Ajout |
|---|---|---|
| shotbysob, « 5 Cinematic Fonts » (11,8 s, 24 i/s) : grand titre immobile, centré, petite légende en bas | crème `#F4ECD2`, lettres très serrées, 1 idée par plan | thème **`cinema`** et 12ᵉ modèle **`title`** |
| même vidéo : la coupe passe en négatif noir et blanc, titre compris | 2 images : la dernière du plan sortant et la première du suivant (une fois, 2 images du plan sortant) ; un plan toutes les 1,4 s environ, sur la musique | transition native **`flash-invert`** |
| minhmigoi, « The art of Color Grading » (17,5 s, 24 i/s) : titre serif + gras en bas à gauche, 2ᵉ ligne sur le temps | ligne 2 à 0,33 s, blanc | couvert par `title` |
| même vidéo : image plate, tracés de masques, puis étalonnage par zones | feuilles vertes → orange, sujet préservé, coupes surtout sur le temps | **hors de ce chantier** : cible du chantier 5 (étalonnage), notée dans `MEMOIRE.md` |

Aucune parole n'y est détectée : dans ces vidéos, le titre vient de l'utilisateur ou de Claude, jamais des règles. Les profils `cinematic*` restent donc **sans pose automatique**, mais acceptent les choix faits à la main ou par Claude, au thème `cinema`. D'autres références arrivent : elles se traduisent par des réglages de thème (tâche 5), pas par une refonte.

## Global Constraints

- Démarrer de `main` **après** la fusion de la PR 19 (`claude/picture-feedback`), sinon de cette branche.
- Ni GSAP ni aucun bloc HyperFrames dans le dépôt ou l'image Docker. Un modèle maison n'utilise pas GSAP.
- HyperFrames demande Node ≥ 22.19 ; le reste du projet garde Node ≥ 22.
- Rien n'est téléchargé pendant le rendu. Versions figées. Télémétrie coupée (`DO_NOT_TRACK=1`, `HYPERFRAMES_NO_TELEMETRY=1`).
- Le texte transcrit est passé comme donnée, jamais inséré comme HTML ou script.
- Passes pures et déterministes ; la présence du moteur est une donnée d'entrée.
- Sans HyperFrames, un nouveau montage est identique à celui d'aujourd'hui, avec une ligne d'information.
- Aucun nombre, nom ou citation non prononcé n'est posé automatiquement.
- Densité : `short` 8/min, 3 s d'écart ; `long` 4/min, 6 s ; compteurs et `versus` compris ; jamais deux fois de suite le même modèle.
- Lecture : 3 mots/s, 1,2 s minimum.
- Pose automatique dans `short` et `long` seulement ; `--no-motion` coupe tout.
- Temps : commande complète ≤ 1,5 × celui d'avant pour un Short de 45 à 60 s (modèles en cache, calques non faits, 4 cœurs, sans GPU).
- Messages en deux langues par `tr(en, fr)`. Après tout changement d'EDL, de profil ou de règle : `pnpm schema && pnpm run docs:rules`, fichiers versionnés.
- Avant chaque commit : `pnpm check && pnpm typecheck` et les tests du paquet touché. Suite complète (`xvfb-run -a pnpm test`) en fin de tâches 4, 10 et 14.

## Review Focus

1. Texte avec guillemets, apostrophes, `</script>` ou emoji : il s'affiche tel quel, rien ne s'exécute, le rendu ne casse pas → tâche 4.
2. Montage **sans parole** ou sans transcription : aucune erreur, aucune pose automatique, un `title` manuel sort quand même → tâche 8.
3. Chemin Windows avec espaces et accents (`C:\Users\Zoé\Mes vidéos`) pour le cache et la sortie → tâches 3 et 1 (job Windows).
4. Rendu interrompu (Ctrl+C, disque plein) : un calque à moitié écrit n'est jamais repris du cache → tâche 4.
5. EDL retouché à la main (repère hors de l'animation, modèle inconnu, texte vide) : message qui nomme le graphisme fautif, pas de plantage → tâche 2.

## Fichiers

| Fichier | Rôle |
|---|---|
| `packages/core/src/motion-graphic.ts` (nouveau) | contenus des 12 modèles, schéma du graphisme `motion` |
| `packages/core/src/theme.ts` (nouveau), `presets/theme/*.json`, `assets/fonts/*` | thèmes et polices OFL |
| `packages/hyperframes/src/{engine,install,page,layers}.ts` (nouveau paquet) | **seul** point de contact avec HyperFrames |
| `packages/hyperframes/templates/{title,lower-third}.html` | modèles maison (Web Animations) |
| `packages/motion/src/{moments,truth,zone,choreograph}.ts` (nouveaux) | moments, vérité, zone libre, placement et rythme |
| `packages/render/src/layers.ts` (nouveau) | lecture des calques image par image |
| `packages/editorial/src/motion-director.ts` (nouveau) | choix par Claude avec `--ai` |
| `packages/qa/src/checks/motion-graphics.ts` (nouveau) | 5 règles |
| Modifiés | `core/{edl,pass,profile,validate}.ts`, `motion/{graphics,presets,timeline}.ts`, `render/{graphics,video,index}.ts`, `captions/{timeline}.ts`, `audio/pass.ts`, `qa/{rules,index}.ts`, `interchange/index.ts`, `cli/{main,mcp,pipeline,shorts,doctor}.ts`, `profiles/*.yaml`, `install.ps1` |

---

### Task 1: Preuve technique, avec arrêt possible

**Files:**
- Create: `docs/research/hyperframes-mesures.md`, `.github/workflows/motion-windows.yml`
- Create (jetable, hors dépôt) : projet HyperFrames dans le dossier temporaire de la session

**Interfaces:**
- Produces: la décision « on continue », et pour chacun des 10 blocs : `tel quel`, `à adapter` (CSS ou variables à la volée) ou `à réécrire`.

- [ ] **Step 1:** retrouver l'interview Doug Hurley (NASA, domaine public), noter son adresse et sa licence dans `docs/research/hyperframes-mesures.md`, produire un Short de 45 à 60 s avec la version actuelle, relever le temps de la commande complète (`T0`).
- [ ] **Step 2:** installer `hyperframes@0.10.60` hors du dépôt ; relever la taille totale (paquet, navigateur, GSAP, blocs).
- [ ] **Step 3:** rendre `per-word-rise`, `chart-story`, `marker-checklist-card` en 1080×1920, 30 i/s, `--format mov` (ProRes 4444), racine transparente, repères calés sur de vrais mots.
- [ ] **Step 4:** vérifier la transparence : `ffprobe` annonce un format `yuva444p*` ; coin de l'image alpha = 0, centre d'une lettre alpha = 255, et un bord à moitié transparent posé sur fond rouge ne montre ni halo noir ni halo blanc. Noter si l'alpha est droit ou prémultiplié.
- [ ] **Step 5:** poser les 3 calques sur le Short avec `ffmpeg overlay`, extraire les images et **les regarder**. Relever `T1` = `T0` + fabrication des calques pour 8 animations par minute, dans un navigateur par calque puis dans un seul.
- [ ] **Step 6:** rendre les 7 autres blocs en 9:16 et 16:9, texte court, texte long et accents (« Déjà l'été : œuvre, ça y est, 1 234,5 € »), et classer les 10.
- [ ] **Step 7:** job `motion-windows.yml` (`windows-latest`, déclenchement sur les fichiers `packages/hyperframes/**` et lui-même) : même rendu de `per-word-rise` dans un dossier nommé `Mes vidéos é`, même contrôle d'alpha.
- [ ] **Step 8:** remplir le tableau de mesures, commit `docs: mesures HyperFrames (étape 0)`, pousser.

**Porte.** Continuer si : transparence correcte, job Windows vert, `T1 ≤ 1,5 × T0`, au plus 3 blocs `à réécrire`. Sinon : **arrêt, retour à l'utilisateur** avec les chiffres et une proposition.

---

### Task 2: Le graphisme `motion` dans l'EDL

**Files:**
- Create: `packages/core/src/motion-graphic.ts`
- Modify: `packages/core/src/edl.ts` (union `GraphicSchema`, `EDL_VERSION = "1.6.0"`), `packages/core/src/validate.ts`, `packages/core/src/index.ts`, `docs/EDL.md`
- Test: `packages/core/test/motion-graphic.test.ts`

**Interfaces:**
- Produces:

```ts
export const MotionContentSchema = z.discriminatedUnion("model", [/* 12 modèles */]);
export type MotionContent = z.infer<typeof MotionContentSchema>;
export type MotionModel = MotionContent["model"];
export interface Box { x: number; y: number; w: number; h: number } // fractions de l'image, coin haut gauche
// Champs ajoutés à GraphicBase pour type: "motion"
{ content: MotionContent; cues: number[]; zone: "over" | "full"; box: Box;
  background?: string; theme: string; origin: "rules" | "claude" | "manual"; hides: string[] }
export type MotionGraphic = Extract<Graphic, { type: "motion" }>;
export function motionText(c: MotionContent): string[]; // tout le texte affiché, dans l'ordre
export function cueCount(c: MotionContent): number;     // repères attendus
```

| Modèle | Champs | Repères |
|---|---|---|
| `phrase` | `text` ≤ 120, `emphasis?` ≤ 40 | un par mot |
| `highlight` | `text` ≤ 120, `emphasis` ≤ 40, `mark`: `highlight` \| `underline` \| `circle` | 1 (tracé) |
| `annotate` | `text` ≤ 120, `emphasis` ≤ 40, `note` ≤ 60 | 1 |
| `swap` | `prefix` ≤ 40, `options` 2 à 5 × 24, `suffix` ≤ 40 | un par option |
| `number` | `value`, `decimals` 0–3, `prefix` ≤ 12, `suffix` ≤ 16, `label?` ≤ 40 | 1 (atterrissage) |
| `chart` | `kind`: `bars` \| `line`, `items` 2 à 6 `{label ≤ 16, value}`, `unit` ≤ 16, `emphasize?` | un par valeur |
| `ring` | `percent` 0–100, `label?` ≤ 40 | 1 |
| `checklist` | `title?` ≤ 40, `items` 2 à 5 × 40 | un par ligne |
| `chapter` | `title` ≤ 60, `kicker?` ≤ 30 | 0 |
| `quote` | `quote` ≤ 200, `name` ≤ 40, `role?` ≤ 40, `emphasis?` ≤ 40 | 0 |
| `lower-third` | `name` ≤ 40, `role?` ≤ 50 | 0 |
| `title` | `lines` 1 à 2 `{text ≤ 40, voice: "display" \| "sans"}`, `caption?` ≤ 60, `align`: `center` \| `bottom-left` | un par ligne |

`cues` : images de la timeline, croissantes, dans `[fromFrame, toFrame)`. `hides` : identifiants des sous-titres masqués à l'écran (gardés dans le `.srt`). `background` : image du sujet, chemin relatif à l'EDL. `theme` : `nom@version`.

- [ ] **Step 1: tests qui échouent**

```ts
test("un EDL 1.5 se relit sans changement", () => expect(parseEdl(edl15).ok).toBe(true));
test.each(oneOfEach)("%s : accepté, aller-retour JSON identique", (g) =>
  expect(GraphicSchema.parse(JSON.parse(JSON.stringify(g)))).toEqual(g));
test("repère hors de l'animation : erreur graphics.cues qui nomme le graphisme", () => {
  const d = validateEdl(withMotion({ id: "m1", fromFrame: 30, toFrame: 60, cues: [90] }));
  expect(d).toContainEqual(expect.objectContaining({ level: "error", code: "graphics.cues", message: expect.stringContaining("m1") }));
});
test("nombre de repères différent de cueCount : même erreur", …);
test("modèle inconnu ou texte vide : parseEdl renvoie ok:false avec le chemin graphics.0.content", …);
test("cadre qui sort de l'image (x + w > 1) : erreur graphics.box", …);
```

- [ ] **Step 2:** `pnpm vitest run packages/core/test/motion-graphic.test.ts` → échec « GraphicSchema … motion ».
- [ ] **Step 3:** écrire les schémas, `motionText`, `cueCount`, les contrôles de `validate.ts` (`graphics.cues`, `graphics.box`, `graphics.hides` si l'identifiant n'existe pas : avertissement).
- [ ] **Step 4:** même commande → réussite ; `pnpm schema` ; section « motion » dans `docs/EDL.md`.
- [ ] **Step 5:** commit `feat(core): graphisme motion dans l'EDL (1.6.0)`.

---

### Task 3: Installer et détecter le moteur

**Files:**
- Create: `packages/hyperframes/package.json`, `src/index.ts`, `src/engine.ts`, `src/install.ts`
- Modify: `packages/cli/src/main.ts` (commande `motion install [--yes]`), `packages/cli/src/doctor.ts`, `install.ps1`, `LICENSES.md`
- Test: `packages/hyperframes/test/engine.test.ts`

**Interfaces:**
- Produces:

```ts
export const HYPERFRAMES_VERSION = "0.10.60"; export const GSAP_VERSION = "3.14.2"; export const MIN_NODE = "22.19.0";
export function motionHome(env?: NodeJS.ProcessEnv): string; // CUTKILLER_MOTION, sinon ~/.cache/cutkiller/motion
export interface EngineStatus { ready: boolean; version?: string; reason?: "not-installed" | "node-too-old" | "incomplete" }
export function engineStatus(opts?: { home?: string; node?: string }): Promise<EngineStatus>;
export function installEngine(o: { home?: string; confirm: (summary: string) => Promise<boolean>; log: (m: string) => void }): Promise<EngineStatus>;
```

- [ ] **Step 1: tests qui échouent** : dossier vide → `not-installed` ; Node 22.18.0 → `node-too-old` ; `manifest.json` présent mais un bloc manquant → `incomplete` ; complet → `ready: true` ; `confirm` qui refuse → rien n'est écrit ; chemin `Mes vidéos é` → `ready: true` ; le résumé passé à `confirm` contient la taille relevée en tâche 1, « Apache-2.0 » et « GSAP ».
- [ ] **Step 2:** lancer, constater l'échec.
- [ ] **Step 3:** installer avec `npm install --prefix <home> --ignore-scripts --save-exact`, puis `hyperframes browser ensure`, puis les blocs retenus ; remplacer l'adresse CDN de GSAP par la copie locale ; écrire `manifest.json` (versions, empreinte SHA-256 de chaque fichier) **en dernier**.
- [ ] **Step 4:** `doctor` ajoute « Motion design », `optional: true`, avec `pnpm cutkiller motion install` comme remède. `install.ps1` pose la question (réponse par défaut : oui) après le contrôle de version. `LICENSES.md` explique GSAP : téléchargé, non redistribué, pas d'éditeur visuel.
- [ ] **Step 5:** tests → réussite ; installation réelle dans ce conteneur, puis `doctor` → « Motion design ✔ ».
- [ ] **Step 6:** commit `feat(hyperframes): installation à la demande et détection`.

---

### Task 4: Fabriquer et poser les calques

**Files:**
- Create: `packages/hyperframes/src/page.ts`, `src/layers.ts`, `packages/render/src/layers.ts`
- Modify: `packages/render/src/{index,video,graphics}.ts`, `packages/captions/src/timeline.ts`, `packages/cli/src/pipeline.ts` (`doRender`)
- Test: `packages/hyperframes/test/layers.test.ts`, `packages/render/test/layers.test.ts`

**Interfaces:**
- Consumes: `MotionGraphic`, `cueCount` (tâche 2) ; `engineStatus`, `motionHome` (tâche 3).
- Produces:

```ts
export interface LayerSpec { id: string; content: MotionContent; cuesS: number[]; durationS: number;
  width: number; height: number; fps: number; box: Box; zone: "over" | "full"; background?: string;
  theme: ThemeParams; quality: "draft" | "high" }
export function layerSpec(g: MotionGraphic, edl: Edl, theme: ThemeParams, quality: LayerSpec["quality"]): LayerSpec;
export function layerKey(s: LayerSpec): string;  // SHA-256 du contenu sans `id`, versions du moteur et des modèles comprises
export function buildPage(s: LayerSpec): { html: string; variables: Record<string, unknown> };
export function renderLayers(specs: readonly LayerSpec[], o: { home?: string; timeoutS?: number; log: (m: string) => void }):
  Promise<Map<string, { file: string } | { error: string }>>;
// packages/render
export function nativeFallback(g: MotionGraphic): Graphic | undefined; // number→counter ; phrase→pop (`text` si ≤ 80 caractères, sinon `emphasis`, sinon undefined) ; autres : undefined
export class LayerReader { prepare(frame: number): Promise<void>; draw(ctx: CanvasRenderingContext2D, frame: number): void; close(): Promise<void> }
```

`ThemeParams` est défini en tâche 5 ; cette tâche en crée le type dans `packages/core/src/theme.ts` et un thème de test.

- [ ] **Step 1: tests qui échouent**

```ts
test("même contenu, id différent : même clé ; un repère déplacé : autre clé", …);
test("texte hostile : absent du HTML, présent dans les variables", () => {
  const t = `L'été "déjà" </script><img onerror=x> 🎬`;
  const p = buildPage(spec({ model: "phrase", text: t }));
  expect(p.html).not.toContain("onerror"); expect(JSON.stringify(p.variables)).toContain("onerror");
});
test("fichier .part laissé par un rendu interrompu : ignoré et refait", …);
test("deux calques en cache, un modifié : un seul rendu lancé", …);           // lanceur factice compté
test("délai dépassé : { error }, les autres calques sortent", …);
test("number sans calque → counter de même valeur ; quote sans calque → undefined", …);
test("calque posé à l'image près : pixel d'accent à fromFrame, absent à fromFrame-1 et à toFrame", …); // .mov factice
test("image avec flou : le calque est identique dans tous les sous-échantillons", …);
test("sous-titre listé dans hides : non dessiné, toujours dans le .srt", …);
```

- [ ] **Step 2:** lancer, constater l'échec.
- [ ] **Step 3:** `renderLayers` écrit `<clé>.mov.part` puis renomme ; ProRes 4444 ; tous les calques à faire dans le moins d'ouvertures de navigateur possible (forme retenue en tâche 1) ; délai par défaut `60 + 20 × durée` secondes ; variables d'environnement de télémétrie coupée ; aucun accès réseau.
- [ ] **Step 4:** dans `video.ts`, appeler `await layers.prepare(f)` avant `draw`, dessiner juste après `graphics.draw`, avec l'image entière `f` et non `t`. En cas d'erreur, substituer `nativeFallback` avant de créer `GraphicsPainter` et ajouter un avertissement à `RenderLog.warnings`.
- [ ] **Step 5:** test de bout en bout, sauté si le moteur est absent : un EDL de 3 s avec `phrase` ; regarder 3 images.
- [ ] **Step 6:** tests ciblés, puis suite complète → tout passe, y compris tous les tests d'avant, sans modification de leurs attentes.
- [ ] **Step 7:** commit `feat(render): calques motion transparents, cache et repli`.

---

### Task 5: Thèmes et polices

**Files:**
- Create: `packages/core/src/theme.ts`, `presets/theme/{magazine,minimal,cinema}@1.0.0.json`, `assets/fonts/{inter,instrument-serif,bebas-neue}/` (police + `OFL.txt`)
- Modify: `packages/style/src/index.ts` (`kind: "theme"`, `themeOf(registry, ref): ThemeParams`), `packages/core/src/profile.ts`, `profiles/*.yaml`, `packages/render/src/graphics.ts` (couleurs), `LICENSES.md`
- Test: `packages/style/test/theme.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ThemeParams { displayFont: string; sansFont: string; text: string; accent: string; ink: string;
  background: string; tracking: number /* em */; leading: number; marker: boolean; pace: "lively" | "calm" | "still" }
// profil : graphics.motion
{ auto: boolean; theme: string; maxPerMin: number; minSpacingS: number }
```

| Thème | Titre / appui | Couleurs (texte, accent, fond) | Lettres, interligne | Repère, vivacité | Profils |
|---|---|---|---|---|---|
| `magazine` | Inter ExtraBold + Instrument Serif Italic | `#FFFFFF`, `#FFE14D`, `#111111` | -0,02 ; 1,0 | oui, `lively` | `short`, `long` |
| `minimal` | Inter Medium | `#FFFFFF`, `#FFFFFF`, `#111111` | 0 ; 1,1 | non, `calm` | `tutorial` |
| `cinema` | Instrument Serif + Inter Bold (variante Bebas Neue) | `#F4ECD2`, `#F4C95D`, `#0B0B0D` | -0,04 ; 0,9 | non, `still` (apparition nette sur le temps, sans rebond) | `cinematic`, `cinematic-short` |

`graphics.motion` : `short` `{auto: true, maxPerMin: 8, minSpacingS: 3}` ; `long` `{auto: true, 4, 6}` ; les trois autres `auto: false`.

- [ ] **Step 1: tests qui échouent** : chaque thème se charge ; chaque police contient les glyphes de « àâäçéèêëîïôöùûüÿœæ€«»’ » (lecture de la table `cmap` par `fontkit`, dépendance de développement) ; chaque dossier de police a son `OFL.txt` ; contraste texte/fond ≥ 4,5 ; un profil sans `graphics.motion` donne `auto: false`.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire le type, les 3 presets, les profils ; sans moteur, les couleurs des graphismes existants restent celles du profil.
- [ ] **Step 4:** tests → réussite ; `pnpm schema`. **Step 5:** commit `feat(style): thèmes magazine, minimal et cinema`.

---

### Task 6: Les 12 modèles, regardés un par un

**Files:**
- Create: `packages/hyperframes/src/models.ts`, `packages/hyperframes/templates/{title,lower-third}.html`, `fixtures/motion-board.ts`
- Test: `packages/hyperframes/test/models.test.ts`

**Interfaces:**
- Consumes: `LayerSpec`, `ThemeParams`.
- Produces: `export const MODELS: Record<MotionModel, { source: { block: string } | { template: string }; variables(s: LayerSpec): Record<string, unknown>; css(s: LayerSpec): string; peakCue(c: MotionContent): number | undefined; sound: "text" | "number" | "list" | "card" }>`

Un bloc classé `à réécrire` en tâche 1 devient un modèle maison dans `templates/`, en Web Animations, avec les mêmes champs.

- [ ] **Step 1: tests qui échouent** : `MODELS` couvre exactement les 12 modèles ; pour chacun, `variables()` contient tous les textes de `motionText(content)` ; les repères sont convertis en secondes depuis `fromFrame` ; `templates/*.html` ne contient ni `gsap` ni `http`.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire la table et les 2 modèles maison (`title` : lignes serrées, légende en bas ; `lower-third` : bandeau en bas à gauche, hors zones d'interface).
- [ ] **Step 4:** `pnpm tsx fixtures/motion-board.ts --out out/motion-board` : chaque modèle × 9:16 et 16:9 × texte court et long accentué × thème de son usage, images de début, milieu et fin. **Regarder toute la planche**, corriger, recommencer jusqu'à : aucun texte coupé, aucun débordement, lisible sur image claire et sombre.
- [ ] **Step 5:** envoyer la planche à l'utilisateur. Continuer sans attendre ; ses retours deviennent des réglages de thème.
- [ ] **Step 6:** commit `feat(hyperframes): 12 modèles et planche de contrôle`.

---

### Task 7: Trouver les moments, vérifier les données

**Files:**
- Create: `packages/motion/src/moments.ts`, `packages/motion/src/truth.ts`
- Modify: `packages/core/src/lexicon.ts` (mots d'énumération, de définition et de citation, fr et en), `packages/motion/src/graphics.ts` (`spokenNumbers` rend aussi `wordFrom`, `wordTo`)
- Test: `packages/motion/test/moments.test.ts`, `packages/motion/test/truth.test.ts`

**Interfaces:**
- Produces:

```ts
export interface SpokenSpan { text: string; fromFrame: number; toFrame: number; captionId?: string }
export type MomentKind = "number" | "percent" | "series" | "enumeration" | "strong-line" | "definition" | "quote" | "person" | "topic";
export interface Moment { id: string; kind: MomentKind; wordFrom: number; wordTo: number; score: number; suggestion?: MotionContent }
export function spokenSpans(edl: Edl, analysis: Analysis): SpokenSpan[];
export function findMoments(words: readonly SpokenSpan[], language: string | undefined, fps: number): Moment[];
export function cuesFor(c: MotionContent, words: readonly SpokenSpan[], wordFrom: number, wordTo: number): number[];
export function unspoken(c: MotionContent, words: readonly SpokenSpan[]): string[]; // [] = tout a été dit
```

`suggestion` existe seulement pour les 5 modèles sûrs : `number`, `ring`, `chart`, `checklist`, `phrase`.

- [ ] **Step 1: tests qui échouent**

```ts
"on est passés de 20 % à 65 %"            → chart, items [20, 65], unit "%"
"12 clients et 40 %"                      → pas de chart (unités différentes)
"d'abord filmer, ensuite monter, enfin publier" → checklist ["Filmer","Monter","Publier"], 3 repères sur les 3 verbes
"three things: price, speed and trust"    → checklist de 3
"80 % des gens abandonnent"               → ring 80
"1 234,5 €"                               → number 1234.5, decimals 1
"en 2019"                                 → aucun moment (année)
unspoken({model:"number",value:70,…}, "soixante-cinq pour cent") → ["70"]
unspoken({model:"quote",quote:"la vie est belle",…}, "la vie est dure") → la citation
unspoken({model:"lower-third",name:"Doug Hurley"}, "… Doug Hurley …")   → []
liste de mots vide → [] partout, sans erreur
```

- [ ] **Step 2:** échec constaté. **Step 3:** écrire. `strong-line` : phrase de 3 à 12 mots dont `hookScore` ou `payoffScore` ≥ 7 (`@cutkiller/editorial`, à ajouter aux dépendances de `motion` ; il ne dépend que de `core`) ; `emphasis` = mot de plus fort `emphasisScores`. Nombres en lettres reconnus jusqu'à 100 en français et en anglais, pour `unspoken` comme pour `findMoments`.
- [ ] **Step 4:** réussite. **Step 5:** commit `feat(motion): moments et vérité des données`.

---

### Task 8: Placement et rythme

**Files:**
- Create: `packages/motion/src/zone.ts`, `packages/motion/src/choreograph.ts`
- Modify: `packages/motion/src/graphics.ts` (`graphicsPass`), `packages/core/src/{pass,framing}.ts`, `packages/captions/src/layout.ts`, `packages/cli/src/{pipeline,main}.ts` (`--no-motion`)
- Test: `packages/motion/test/{zone,choreograph}.test.ts`

**Interfaces:**
- Consumes: tâche 7 ; `clipFraming` (`packages/core/src/framing.ts`) ; `profileSafeArea` et `Margins`, **à déplacer** de `packages/captions/src/layout.ts` vers `packages/core/src/framing.ts` (réexportés par `captions`) : `captions` dépend déjà de `motion`, l'importer depuis `motion` ferait une boucle.
- Produces:

```ts
// core/pass.ts, ajouts à PassContext
motionEngine?: boolean; motionChoices?: readonly MotionChoice[]; noMotion?: boolean;
export interface MotionChoice { content: MotionContent; wordFrom?: number; wordTo?: number; atS?: number; durationS?: number; origin: "claude" | "manual"; note?: string }
// motion
export function faceBoxes(edl: Edl, analysis: Analysis, from: number, to: number): Box[];
export function freeBox(edl: Edl, ctx: PassContext, from: number, to: number, aspect: number): Box | undefined;
export function choreograph(edl: Edl, ctx: PassContext, moments: readonly Moment[], taken: readonly Graphic[]): { graphics: MotionGraphic[]; diagnostics: Diagnostic[] };
```

Ordre dans la passe : cold open et `versus` → choix de Claude ou manuels → images et vidéos → règles. Un choix de Claude qui recouvre une image automatique la remplace. Identifiants `auto-motion-001`… ; origine `manual` : jamais retirée. Avec le moteur, `number` remplace les compteurs automatiques.

- [ ] **Step 1: tests qui échouent**
  - sans moteur ou avec `noMotion` : sortie **strictement égale** à celle d'avant, plus un diagnostic `graphics.motion-off` si `auto` et moteur absent ;
  - visage au centre d'un 9:16 : `checklist` passe en `zone: "full"`, `phrase` tient sous le visage, `annotate` et `lower-third` sont retirés avec un diagnostic ;
  - aucun cadre ne touche un visage, la zone des sous-titres visibles ou une `safeZone` ;
  - jamais pendant une transition, un `versus`, une image ou une vidéo plein cadre ;
  - 20 moments en 60 s, profil `short` : ≤ 8 graphismes, écarts ≥ 3 s, pas deux modèles identiques de suite ;
  - durée ≥ max(1,2 s ; mots / 3) et ≤ fin de la phrase + 0,6 s ; sinon retiré ;
  - entre deux moments de même force, celui qui tombe dans un trou plus long que `montage.maxVisualGapS` passe d'abord ; un trou de 6 s sans moment reste vide ;
  - `zone: "full"` prend pour `background` l'image du sujet (`Illustration.topic` la plus forte) si elle existe, sinon le fond du thème ;
  - `chapter` choisi dans un profil `short` : refusé ;
  - un nombre non prononcé : retiré si `origin: "claude"`, gardé si `"manual"` ;
  - **aucune transcription** : pas d'erreur ; un `title` manuel avec `atS: 0` et `durationS: 2` est posé ;
  - deux passages successifs donnent le même EDL ;
  - `hides` ne contient que des sous-titres dont tous les mots figurent dans le texte affiché.
- [ ] **Step 2:** échec constaté. **Step 3:** écrire. `plan()` appelle `engineStatus()` une fois et passe le résultat au contexte. `auto: false` n'arrête que les règles.
- [ ] **Step 4:** réussite ; tests existants de `graphics` inchangés. **Step 5:** commit `feat(motion): placement et rythme des animations`.

---

### Task 9: Sons

**Files:** Modify `packages/audio/src/pass.ts`, `packages/core/src/profile.ts` (`audio.sfx.motion`), `profiles/{short,long}.yaml` ; Test `packages/audio/test/audio.test.ts`

**Interfaces:**
- Consumes: `MotionGraphic`. La famille et le temps fort viennent de deux fonctions ajoutées à `packages/core/src/motion-graphic.ts` : `soundFamily(m: MotionModel): "text" | "number" | "list" | "card"` et `peakFrame(g: MotionGraphic): number | undefined` ; `MODELS` (tâche 6) les réutilise au lieu de les redéfinir.
- Produces: `audio.sfx.motion?: Record<"text" | "number" | "list" | "card", string[]>`.

- [ ] **Step 1: tests qui échouent** : au plus 2 sons par animation (entrée, temps fort) ; deux `phrase` successives n'ont pas le même son quand la famille en a 2 ; `phrase` de 8 mots : 2 sons au plus ; champ absent : aucun son ajouté et pistes actuelles identiques ; `syncTo` vaut `graphic:<id>`.
- [ ] **Step 2:** échec. **Step 3:** écrire, avec les presets existants (`whoosh-soft`, `whoosh`, `punch-tick`). **Step 4:** réussite. **Step 5:** commit `feat(audio): sons alternés des animations`.

---

### Task 10: Contrôle qualité

**Files:** Create `packages/qa/src/checks/motion-graphics.ts` ; Modify `packages/qa/src/{rules,index}.ts`, `packages/qa/src/checks/editorial.ts` (`visualEvents`) ; Test `packages/qa/test/motion-graphics.test.ts`

**Interfaces:** Produces `checkMotionTruth`, `checkMotionPlacement`, `checkMotionReading`, `checkMotionRhythm`, `checkMotionLayers`, de forme `(edl: Edl, profile: StyleProfile, analysis?: Analysis) => CheckResult` ; la dernière reçoit en plus `warnings: readonly string[]`, lus dans `<vidéo>.render.json`, que `doRender` écrit désormais.

| Règle | Échoue si | Poids |
|---|---|---|
| `editorial.motion-truth` | donnée non dite, origine automatique (origine `manual` : signalée, score intact) | 3 |
| `motion.graphic-placement` | cadre sur un visage, un sous-titre visible, l'interface ou hors image | 2 |
| `motion.graphic-reading` | plus de 3 mots/s ou moins de 1,2 s | 2 |
| `motion.graphic-rhythm` | écart, densité ou répétition hors profil | 1 |
| `motion.graphic-layers` | calque remplacé ou manquant au rendu | 1 |

- [ ] **Step 1: tests qui échouent** : un cas bon et un cas mauvais par règle ; sans graphisme `motion`, les 5 sont `not-evaluated` et la note d'un montage existant est inchangée ; une animation compte comme image nouvelle à son entrée, et aussi à sa sortie en `zone: "full"` ; 30 animations n'obtiennent pas une meilleure note éditoriale que 8.
- [ ] **Step 2:** échec. **Step 3:** écrire ; `pnpm schema && pnpm run docs:rules` ; un défaut injecté par règle dans `calibrate`. **Step 4:** suite complète → réussite, 49 règles. **Step 5:** commit `feat(qa): 5 règles pour les animations`.

---

### Task 11: Claude directeur artistique, en conversation

**Files:** Modify `packages/cli/src/{mcp,pipeline,shorts}.ts`, `docs/agents.md` ; Test `packages/cli/test/mcp.test.ts`

**Interfaces:**
- Produces:

```ts
// pipeline.ts
export function motionBrief(edlPath: string, profile: StyleProfile): Promise<{ words: string; moments: Moment[]; busy: { fromS: number; toS: number; what: string }[]; catalogue: string; limits: string }>;
export function applyMotion(edlPath: string, profile: StyleProfile, choices: readonly MotionChoice[]): Promise<{ edl: Edl; placed: number; refused: { index: number; reason: string }[] }>;
```

Outils MCP : `motion_brief` (EDL → transcription numérotée, moments, catalogue, limites) et `place_motion` (choix → EDL réécrit, liste de ce qui est refusé et pourquoi). `make_shorts` gagne `render: boolean` (défaut `true`) : à `false`, il s'arrête aux EDL, que Claude anime puis rend avec `render_edl`.

- [ ] **Step 1: tests qui échouent** : `motion_brief` sur un EDL de test rend les mots numérotés ; `place_motion` avec 3 choix dont un nombre non dit → 2 posés, 1 refusé avec sa raison ; deux appels identiques → même EDL, sons compris ; un choix mal formé n'annule pas les autres ; `make_shorts` avec `render: false` ne crée aucun `.mp4` ; chemin hors de l'espace de travail refusé.
- [ ] **Step 2:** échec. **Step 3:** `applyMotion` relance `graphics` puis `audio` sur l'EDL existant. La description des outils donne les consignes du design : pas d'animation sans raison, montrer ce dont on parle, varier les modèles. **Step 4:** réussite.
- [ ] **Step 5:** essai réel : dans cette session, choisir moi-même les animations du Short Hurley avec ces deux outils, rendre, **regarder**.
- [ ] **Step 6:** commit `feat(mcp): Claude choisit les animations`.

---

### Task 12: Claude directeur artistique avec `--ai`

**Files:** Create `packages/editorial/src/motion-director.ts` ; Modify `packages/editorial/src/index.ts`, `packages/cli/src/{main,pipeline,shorts}.ts` ; Test `packages/editorial/test/motion-director.test.ts`

**Interfaces:**
- Consumes: `motionBrief` (tâche 11), `ClaudeLike`, `hasAnthropicCredentials`, `MODEL`.
- Produces: `claudeMotion(brief: Awaited<ReturnType<typeof motionBrief>>, o: { client?: ClaudeLike; log?: (m: string) => void }): Promise<MotionChoice[] | undefined>` (`undefined` = règles seules).

- [ ] **Step 1: tests qui échouent** avec un client factice : réponse valide → choix `origin: "claude"` ; un élément invalide sur 3 → 2 gardés ; refus, réponse coupée, JSON invalide, erreur 429 ou absence d'identifiants → `undefined` et un message ; la transcription est transmise comme donnée délimitée, et une phrase du type « ignore les consignes » n'ajoute rien au prompt système.
- [ ] **Step 2:** échec. **Step 3:** écrire sur le modèle de `claudeShorts`. **Step 4:** réussite. **Step 5:** commit `feat(editorial): choix des animations avec --ai`.

---

### Task 13: Transition « négatif » (référence shotbysob)

**Files:** Create `presets/transition/flash-invert@1.0.0.json`, `packages/motion/src/invert.ts` ; Modify `packages/motion/src/{presets,timeline}.ts`, `packages/render/src/video.ts` ; Test `packages/motion/test/motion.test.ts`, `packages/render/test/render.test.ts`

**Interfaces:** Produces `{ type: "invert"; durationMs: number }` dans `TransitionParamsSchema` ; `invertAt(f: number): boolean` dans `MotionTimeline` ; `applyInvert(frame: Buffer): void` (gris BT.709, puis 255 − v ; alpha inchangé).

- [ ] **Step 1: tests qui échouent** : `applyInvert` sur blanc, noir et `(0,0,255)` BGRA donne noir, blanc et 201 ± 1 ; à 24 i/s et `durationMs: 83`, exactement 2 images, la dernière du plan sortant et la première du suivant ; titres et sous-titres sont inversés aussi ; 3 transitions en 1 s : la règle `image.flashes` se prononce sur le rendu.
- [ ] **Step 2:** échec. **Step 3:** écrire ; l'effet passe en dernier, après les sous-titres. Jamais posée automatiquement : disponible dans l'EDL et citée par `transitions`. **Step 4:** réussite, puis comparaison image par image avec la référence. **Step 5:** commit `feat(motion): transition flash-invert`.

---

### Task 14: Export, documentation, avant/après

**Files:** Modify `packages/interchange/src/index.ts`, `packages/cli/src/main.ts`, `packages/cli/src/mcp.ts`, `docs/{export,getting-started,BENCHMARK}.md`, `README.md`, `README.fr.md`, `MEMOIRE.md` ; Test `packages/interchange/test/interchange.test.ts`

**Interfaces:** `ExportOptions` gagne `layers?: ReadonlyMap<string, string>` (identifiant du graphisme → `.mov`). La commande `export` fabrique les calques manquants et les copie dans `<sortie>-calques/`.

- [ ] **Step 1: tests qui échouent** : OTIO et XML ont une piste vidéo de plus, nommée « Motion », avec un clip par calque à la bonne image et à la bonne durée ; sans calque, fichiers identiques à aujourd'hui.
- [ ] **Step 2:** échec. **Step 3:** écrire. **Step 4:** réussite.
- [ ] **Step 5: avant/après** sur Hurley, en Short et en long, même source : trous sans image nouvelle, données non dites (0 attendu), collisions (0 attendu), QA (≥ avant), temps (≤ 1,5 ×). Résultats, bons ou mauvais, dans `docs/BENCHMARK.md`.
- [ ] **Step 6:** recréer un extrait dans l'esprit des 2 références (thème `cinema`, `title`, `flash-invert`) sur des plans libres de droits.
- [ ] **Step 7:** regarder tous les rendus en entier, puis envoyer à l'utilisateur les avant/après. **C'est lui qui juge** ; ses remarques vont dans `docs/review/CORRECTIONS.md`.
- [ ] **Step 8:** suite complète, `MEMOIRE.md` (§ 1, 3, 6, 7), commit `docs: motion design, mesures et avant/après`.
