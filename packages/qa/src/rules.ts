/**
 * Every rule of <standards_qualite>, with its weight in its category and the phase
 * that implements its check. A rule without a check yet is reported "non évaluée";
 * the report shows the evaluated weight as coverage.
 *
 * How the weights become a score /100 is in `report.ts` (`POINTS`): a clean file, what
 * the viewer sees ("look") and the editorial each bring their share, and a machine never
 * gives the last points.
 */
import { type StyleProfile, tr } from "@cutkiller/core";

export type Category = "montage" | "motion" | "captions" | "audio" | "image" | "look" | "editorial";

/**
 * What a check reads: the delivered file (or the stems the render wrote next to
 * it), the EDL that drove the render, the render log, the preset library.
 * "rendu" is an independent measurement; the others verify the plan the renderer
 * executed exactly (shared code), not the pixels.
 */
export type MeasuredOn = "rendu" | "rendu + EDL" | "EDL" | "journal de rendu" | "presets + EDL";

export interface Rule {
  id: string;
  category: Category;
  titleEn: string;
  titleFr: string;
  weight: number;
  phase: number;
  measuredOn: MeasuredOn;
  /** About something most edits do not have: left out of the totals when not evaluated. */
  optional?: boolean;
}

export const RULES: readonly Rule[] = [
  {
    id: "montage.silences",
    category: "montage",
    titleFr: "Silences > 350 ms supprimés, marges 80–120 ms",
    titleEn: "Silences > 350 ms removed, 80–120 ms margins",
    weight: 3,
    phase: 2,
    measuredOn: "rendu + EDL",
  },
  {
    id: "montage.fillers",
    category: "montage",
    titleFr: "Hésitations et respirations fortes supprimées",
    titleEn: "Hesitations and loud breaths removed",
    weight: 3,
    phase: 2,
    measuredOn: "rendu",
  },
  {
    id: "montage.whole-words",
    category: "montage",
    titleFr: "Aucun mot coupé par une coupe, le début ou la fin",
    titleEn: "No word cut by an edit, the start or the end",
    weight: 2,
    phase: 2,
    measuredOn: "EDL",
  },
  {
    id: "montage.hook",
    category: "montage",
    titleFr: "Accroche : la voix arrive dans les premières secondes",
    titleEn: "Hook: the voice comes in within the first seconds",
    weight: 2,
    phase: 2,
    measuredOn: "rendu",
  },
  {
    id: "montage.tail",
    category: "montage",
    titleFr: "Fin nette : pas de temps mort après le dernier mot",
    titleEn: "Clean ending: no dead air after the last word",
    weight: 2,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "montage.beat-cuts",
    category: "montage",
    titleFr: "Coupes libres calées sur les beats (±1 frame)",
    titleEn: "Free cuts on the beat (±1 frame)",
    weight: 2,
    phase: 2,
    measuredOn: "EDL",
  },
  {
    id: "montage.jl-cuts",
    category: "montage",
    titleFr: "J/L cuts de 4 à 12 frames",
    titleEn: "J/L cuts of 4 to 12 frames",
    weight: 2,
    phase: 1,
    measuredOn: "EDL",
  },
  {
    id: "montage.static-shots",
    category: "montage",
    titleFr: "Aucun plan statique trop long",
    titleEn: "No static shot too long",
    weight: 2,
    phase: 2,
    measuredOn: "EDL",
  },
  {
    id: "montage.punch-ins",
    category: "montage",
    titleFr: "Punch-ins 105–115 %, jamais deux fois au même niveau",
    titleEn: "Punch-ins 105–115 %, never twice at the same level",
    weight: 2,
    phase: 2,
    measuredOn: "EDL",
  },
  {
    id: "montage.music-cues",
    category: "montage",
    titleFr: "Montage en musique : coupes, cases et recouvrements sur le temps (±1 image)",
    titleEn: "Edit cut on music: cuts, cells and landings on the beat (±1 frame)",
    weight: 3,
    phase: 12,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "montage.cell-faces",
    category: "montage",
    titleFr: "Montage en musique : aucun visage coupé par le bord d'une case",
    titleEn: "Edit cut on music: no face cut by the edge of a cell",
    weight: 3,
    phase: 12,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "montage.no-repeat",
    category: "montage",
    titleFr: "Montage en musique : aucun instant montré deux fois",
    titleEn: "Edit cut on music: no instant shown twice",
    weight: 2,
    phase: 12,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "montage.drop",
    category: "montage",
    titleFr: "Montage en musique : l'explosion du morceau se prépare et se voit",
    titleEn: "Edit cut on music: the drop of the song is waited for and seen",
    weight: 2,
    phase: 12,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "montage.variety",
    category: "montage",
    titleFr: "Montage en musique : jamais deux fois de suite le même effet",
    titleEn: "Edit cut on music: never the same effect twice in a row",
    weight: 1,
    phase: 12,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "motion.no-linear",
    category: "motion",
    titleFr: "Aucune interpolation linéaire (position, échelle, opacité)",
    titleEn: "No linear interpolation (position, scale, opacity)",
    weight: 6,
    phase: 1,
    measuredOn: "presets + EDL",
  },
  {
    id: "motion.durations",
    category: "motion",
    titleFr: "Micro-animations 150–300 ms, transitions 200–500 ms (flash négatif ≤ 200 ms)",
    titleEn: "Micro-animations 150–300 ms, transitions 200–500 ms (negative flash ≤ 200 ms)",
    weight: 4,
    phase: 3,
    measuredOn: "presets + EDL",
  },
  {
    id: "motion.blur",
    category: "motion",
    titleFr: "Motion blur au-delà du seuil de vitesse",
    titleEn: "Motion blur above the speed threshold",
    weight: 4,
    phase: 3,
    measuredOn: "journal de rendu",
  },
  {
    id: "motion.overshoot",
    category: "motion",
    titleFr: "Overshoot des pop-ins entre 3 et 8 %",
    titleEn: "Pop-in overshoot between 3 and 8 %",
    weight: 2,
    phase: 3,
    measuredOn: "presets + EDL",
  },
  {
    id: "motion.presets",
    category: "motion",
    titleFr: "Presets nommés, versionnés et conformes",
    titleEn: "Named, versioned and compliant presets",
    weight: 4,
    phase: 3,
    measuredOn: "presets + EDL",
  },
  {
    id: "motion.graphic-placement",
    category: "motion",
    titleFr: "Animations hors des visages, des sous-titres et de l'interface",
    titleEn: "Animations clear of faces, captions and interface",
    weight: 2,
    phase: 11,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "motion.graphic-reading",
    category: "motion",
    titleFr: "Animations lisibles : 3 mots/s au plus, 1,2 s au moins",
    titleEn: "Animations readable: 3 words/s at most, 1.2 s at least",
    weight: 2,
    phase: 11,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "motion.graphic-rhythm",
    category: "motion",
    titleFr: "Animations au rythme du profil, jamais deux fois le même modèle",
    titleEn: "Animations at the profile's rhythm, never the same model twice",
    weight: 1,
    phase: 11,
    measuredOn: "EDL",
    optional: true,
  },
  {
    id: "captions.sync",
    category: "captions",
    titleFr: "Sous-titres synchronisés au mot",
    titleEn: "Captions synced to the word",
    weight: 6,
    phase: 4,
    measuredOn: "rendu",
  },
  {
    id: "captions.density",
    category: "captions",
    titleFr: "Mots par écran / lignes / caractères",
    titleEn: "Words per screen / lines / characters",
    weight: 3,
    phase: 4,
    measuredOn: "EDL",
  },
  {
    id: "captions.reading-time",
    category: "captions",
    titleFr: "Chaque sous-titre reste à l'écran le temps d'être lu",
    titleEn: "Every caption stays on screen long enough to be read",
    weight: 3,
    phase: 4,
    measuredOn: "EDL",
  },
  {
    id: "captions.safe-zones",
    category: "captions",
    titleFr: "Sous-titres hors de l'interface des plateformes, des yeux et de la bouche",
    titleEn: "Captions clear of the platforms' interface, the eyes and the mouth",
    weight: 4,
    phase: 4,
    measuredOn: "EDL",
  },
  {
    id: "captions.contrast",
    category: "captions",
    titleFr: "Contraste WCAG ≥ 4,5:1",
    titleEn: "WCAG contrast ≥ 4.5:1",
    weight: 4,
    phase: 4,
    measuredOn: "rendu + EDL",
  },
  {
    id: "audio.loudness",
    category: "audio",
    titleFr: "-14 LUFS ±1, true peak ≤ -1 dBTP",
    titleEn: "-14 LUFS ±1, true peak ≤ -1 dBTP",
    weight: 4,
    phase: 5,
    measuredOn: "rendu",
  },
  {
    id: "audio.phase",
    category: "audio",
    titleFr: "Son compatible mono : pas d'opposition de phase",
    titleEn: "Mono-safe sound: no left/right anti-phase",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.channel-balance",
    category: "audio",
    titleFr: "Gauche et droite au même niveau (pas de voix d'un seul côté)",
    titleEn: "Left and right at the same level (no one-sided voice)",
    weight: 2,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.clipping",
    category: "audio",
    titleFr: "Aucune crête écrêtée",
    titleEn: "No clipped peaks",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.export-format",
    category: "audio",
    titleFr: "AAC, 44,1 ou 48 kHz, débit suffisant",
    titleEn: "AAC, 44.1 or 48 kHz, enough bitrate",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.dropouts",
    category: "audio",
    titleFr: "Aucun trou de son (silence numérique)",
    titleEn: "No sound dropouts (digital silence)",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.loudness-range",
    category: "audio",
    titleFr: "Plage de loudness maîtrisée (LRA)",
    titleEn: "Controlled loudness range (LRA)",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "audio.dialogue-balance",
    category: "audio",
    titleFr: "Dialogue au même niveau d'un rush à l'autre",
    titleEn: "Dialogue at the same level from rush to rush",
    weight: 2,
    phase: 5,
    measuredOn: "rendu",
  },
  {
    id: "audio.ducking",
    category: "audio",
    titleFr: "Ducking de la musique -12 à -18 dB, sans pompage",
    titleEn: "Music ducked -12 to -18 dB, no pumping",
    weight: 3,
    phase: 5,
    measuredOn: "rendu",
  },
  {
    id: "audio.sfx-sync",
    category: "audio",
    titleFr: "SFX synchronisés (±1 frame)",
    titleEn: "SFX in sync (±1 frame)",
    weight: 2,
    phase: 5,
    measuredOn: "rendu + EDL",
  },
  {
    id: "audio.cut-clicks",
    category: "audio",
    titleFr: "Aucun clic aux coupes (fondus 5–10 ms)",
    titleEn: "No clicks at cuts (5–10 ms fades)",
    weight: 2,
    phase: 1,
    measuredOn: "rendu + EDL",
  },
  {
    id: "image.reframe",
    category: "image",
    titleFr: "Recadrage 9:16 qui suit le sujet sans saccade",
    titleEn: "9:16 reframing follows the subject smoothly",
    weight: 3,
    phase: 6,
    measuredOn: "rendu + EDL",
  },
  {
    id: "image.color",
    category: "image",
    titleFr: "Étalonnage cohérent entre plans",
    titleEn: "Consistent grading between shots",
    weight: 4,
    phase: 6,
    measuredOn: "rendu",
  },
  {
    id: "image.sharpness",
    category: "image",
    titleFr: "Netteté : aucune image agrandie au-delà de la limite",
    titleEn: "Sharpness: no picture enlarged beyond the limit",
    weight: 2,
    phase: 8,
    measuredOn: "EDL",
  },
  {
    id: "image.export-format",
    category: "image",
    titleFr: "H.264/H.265, 30 ou 60 fps constants, bonne résolution",
    titleEn: "H.264/H.265, constant 30 or 60 fps, right resolution",
    weight: 2,
    phase: 1,
    measuredOn: "rendu",
  },
  {
    id: "image.bitrate",
    category: "image",
    titleFr: "Débit vidéo au-dessus du minimum",
    titleEn: "Video bitrate above the minimum",
    weight: 2,
    phase: 1,
    measuredOn: "rendu",
  },
  {
    id: "image.black-frames",
    category: "image",
    titleFr: "Aucune frame noire non prévue",
    titleEn: "No unplanned black frames",
    weight: 2,
    phase: 1,
    measuredOn: "rendu",
  },
  {
    id: "image.duplicate-frames",
    category: "image",
    titleFr: "Aucune frame dupliquée non prévue",
    titleEn: "No unplanned duplicate frames",
    weight: 2,
    phase: 1,
    measuredOn: "rendu",
  },
  {
    id: "image.flashes",
    category: "image",
    titleFr: "Pas plus de 3 flashs par seconde (WCAG 2.3.1)",
    titleEn: "No more than 3 flashes per second (WCAG 2.3.1)",
    weight: 2,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "image.interlace",
    category: "image",
    titleFr: "Image progressive (pas d'entrelacement)",
    titleEn: "Progressive picture (no interlacing)",
    weight: 1,
    phase: 9,
    measuredOn: "rendu",
  },
  {
    id: "look.light",
    category: "look",
    titleFr: "Visage éclairé (pas à contre-jour)",
    titleEn: "Lit face (not backlit)",
    weight: 8,
    phase: 12,
    measuredOn: "rendu",
  },
  {
    id: "look.colours",
    category: "look",
    titleFr: "Couleurs naturelles, pas criardes",
    titleEn: "Natural colours, not garish",
    weight: 10,
    phase: 12,
    measuredOn: "rendu",
  },
  {
    id: "look.text-on-face",
    category: "look",
    titleFr: "Aucun sous-titre sur un visage, front compris",
    titleEn: "No caption on a face, forehead included",
    weight: 5,
    phase: 12,
    measuredOn: "rendu + EDL",
  },
  {
    id: "look.empty",
    category: "look",
    titleFr: "Pas de grande zone vide en haut ou en bas",
    titleEn: "No large empty area at the top or the bottom",
    weight: 5,
    phase: 12,
    measuredOn: "rendu",
  },
  {
    id: "look.framing",
    category: "look",
    titleFr: "Visage qui respire dans le cadre vertical",
    titleEn: "Room around the face in an upright frame",
    weight: 3,
    phase: 12,
    measuredOn: "rendu",
  },
  {
    id: "editorial.visual-rhythm",
    category: "editorial",
    titleFr: "Une nouvelle image régulièrement (illustration, plan de coupe, graphisme)",
    titleEn: "A new picture at regular intervals (illustration, B-roll, graphic)",
    weight: 30,
    phase: 10,
    measuredOn: "EDL",
  },
  {
    id: "editorial.illustrations",
    category: "editorial",
    titleFr: "On montre ce dont on parle (illustrations par minute)",
    titleEn: "What is talked about is shown (illustrations per minute)",
    weight: 25,
    phase: 10,
    measuredOn: "EDL",
  },
  {
    id: "editorial.ending",
    category: "editorial",
    titleFr: "Fin sur la chute (ni question suivante, ni échange technique)",
    titleEn: "Ends on the payoff (no next question, no talk about the recording)",
    weight: 20,
    phase: 10,
    measuredOn: "EDL",
  },
  {
    id: "editorial.hook",
    category: "editorial",
    titleFr: "Accroche forte (question, chiffre, enjeu)",
    titleEn: "Strong opening line (question, number, stake)",
    weight: 15,
    phase: 10,
    measuredOn: "EDL",
  },
  {
    id: "editorial.meta-talk",
    category: "editorial",
    titleFr: "Aucun échange sur l'enregistrement (« tu m'entends ? »)",
    titleEn: "No talk about the recording (« can you hear me? »)",
    weight: 10,
    phase: 10,
    measuredOn: "EDL",
  },
  {
    id: "editorial.motion-truth",
    category: "editorial",
    titleFr: "Aucun nombre, nom ou citation affiché qui n'a pas été dit",
    titleEn: "No number, name or quote on screen that was not said",
    weight: 3,
    phase: 11,
    measuredOn: "EDL",
    optional: true,
  },
];

/** Rule title in the current locale. */
export const ruleTitle = (r: Rule): string => tr(r.titleEn, r.titleFr);

const MEASURED_ON_EN: Record<MeasuredOn, string> = {
  rendu: "render",
  "rendu + EDL": "render + EDL",
  EDL: "EDL",
  "journal de rendu": "render log",
  "presets + EDL": "presets + EDL",
};

/** Where a check measures, in the current locale. */
export const measuredOnLabel = (m: MeasuredOn): string => tr(MEASURED_ON_EN[m], m);

export const RULES_BY_ID = new Map(RULES.map((r) => [r.id, r]));

const pct = (v: number) => `${Math.round(v * 100)} %`;
const range = ([a, b]: readonly [number, number], unit = "") => `${a}–${b}${unit}`;

/** The rule's pass condition with the profile's own values. */
export function ruleThreshold(id: string, p: StyleProfile): string {
  const m = p.montage;
  switch (id) {
    case "montage.silences":
      return tr(
        `pause ≤ ${m.maxSilenceMs} ms; margins ${range(m.wordMarginMs, " ms")}`,
        `pause ≤ ${m.maxSilenceMs} ms ; marges ${range(m.wordMarginMs, " ms")}`,
      );
    case "montage.fillers":
      return tr("no audible hesitation or repetition", "aucune hésitation ni répétition audible");
    case "montage.beat-cuts":
      return tr(
        `free cut within ±${m.beatToleranceFrames} frame of a beat`,
        `coupe libre à ±${m.beatToleranceFrames} frame d'un beat`,
      );
    case "montage.music-cues":
      return tr("within ±1 frame of a beat or half beat", "à ±1 image d'un temps ou demi-temps");
    case "montage.cell-faces":
      return tr("each face whole, or out of the cell", "chaque visage entier, ou hors de la case");
    case "montage.no-repeat":
      return tr("each instant of a shot once", "chaque instant d'un plan une seule fois");
    case "montage.drop":
      return tr(
        "2 s of wait, a picture on the drop, then no shot over 1.8 s on a heavy song",
        "2 s d'attente, une image sur l'explosion, puis aucun plan de plus de 1,8 s sur un morceau violent",
      );
    case "montage.variety":
      return tr(
        "no recipe nor mosaic shape twice in a row (held shots may)",
        "ni recette ni forme de mosaïque deux fois de suite (sauf plans posés)",
      );
    case "montage.jl-cuts":
      return `${range(m.jlCutFrames, " frames")}`;
    case "montage.static-shots":
      return tr(`static shot ≤ ${m.maxStaticShotS} s`, `plan statique ≤ ${m.maxStaticShotS} s`);
    case "montage.punch-ins":
      return tr(
        `${range(m.punchInScale.map((v) => Math.round(v * 100)) as [number, number], " %")}, never twice the same level`,
        `${range(m.punchInScale.map((v) => Math.round(v * 100)) as [number, number], " %")}, jamais 2× le même niveau`,
      );
    case "motion.no-linear":
      return tr(
        "no linear segment (position, scale, opacity)",
        "aucun segment linéaire (position, échelle, opacité)",
      );
    case "motion.durations":
      return tr(
        `micro ${range(p.motion.microDurationMs, " ms")}; transitions ${range(p.motion.transitionDurationMs, " ms")}; negative flash ≤ ${p.motion.transitionDurationMs[0]} ms; dissolves ${range(p.motion.dissolveDurationMs, " ms")}`,
        `micro ${range(p.motion.microDurationMs, " ms")} ; transitions ${range(p.motion.transitionDurationMs, " ms")} ; flash négatif ≤ ${p.motion.transitionDurationMs[0]} ms ; fondus ${range(p.motion.dissolveDurationMs, " ms")}`,
      );
    case "motion.blur":
      return tr(
        `blur above ${p.motion.motionBlurThresholdPxPerFrame} px/frame`,
        `flou au-delà de ${p.motion.motionBlurThresholdPxPerFrame} px/frame`,
      );
    case "motion.overshoot":
      return tr(
        `overshoot ${pct(p.motion.overshoot[0])}–${pct(p.motion.overshoot[1])} (entrances, micro)`,
        `rebond ${pct(p.motion.overshoot[0])}–${pct(p.motion.overshoot[1])} (entrées, micro)`,
      );
    case "motion.presets":
      return tr("named, versioned, compliant", "nommés, versionnés, conformes aux règles");
    case "captions.sync":
      return tr(
        `p95 offset ≤ ${p.captions.maxSyncErrorFrames.p95} frame, max ≤ ${p.captions.maxSyncErrorFrames.max}`,
        `écart p95 ≤ ${p.captions.maxSyncErrorFrames.p95} frame, max ≤ ${p.captions.maxSyncErrorFrames.max}`,
      );
    case "audio.dialogue-balance":
      return tr(
        `speech levels within ${p.audio.dialogueBalance.maxSpreadDb} dB`,
        `niveaux de parole à ${p.audio.dialogueBalance.maxSpreadDb} dB près`,
      );
    case "montage.whole-words":
      return tr("no audio edit inside a word (±20 ms)", "aucune coupe son dans un mot (±20 ms)");
    case "montage.hook":
      return tr(`first word ≤ ${p.montage.hookMaxS} s`, `premier mot ≤ ${p.montage.hookMaxS} s`);
    case "captions.reading-time":
      return tr(
        `≥ ${p.captions.minDurationMs} ms on screen (±1 frame)`,
        `≥ ${p.captions.minDurationMs} ms à l'écran (±1 frame)`,
      );
    case "captions.density":
      return p.captions.wordsPerScreen
        ? tr(
            `${range(p.captions.wordsPerScreen, " words")} per screen`,
            `${range(p.captions.wordsPerScreen, " mots")} par écran`,
          )
        : tr(
            `≤ ${p.captions.maxLines} lines × ${p.captions.maxCharsPerLine} chars`,
            `≤ ${p.captions.maxLines} lignes × ${p.captions.maxCharsPerLine} car.`,
          );
    case "captions.safe-zones":
      return tr(
        `inside ${Object.keys(p.captions.safeZones).join(" ∩ ")}`,
        `dans ${Object.keys(p.captions.safeZones).join(" ∩ ")}`,
      );
    case "captions.contrast":
      return `≥ ${p.captions.minContrast}:1`;
    case "audio.loudness":
      return `${p.audio.integratedLufs} ±${p.audio.lufsTolerance} LUFS ; TP ≤ ${p.audio.truePeakDbtp} dBTP`;
    case "audio.ducking":
      return tr(
        `music ${p.audio.duckingDb[1]} to ${p.audio.duckingDb[0]} dB under the voice, no pumping`,
        `musique ${p.audio.duckingDb[1]} à ${p.audio.duckingDb[0]} dB sous la voix, sans pompage`,
      );
    case "audio.sfx-sync":
      return tr(
        `impact within ±${p.audio.sfxToleranceFrames} frame`,
        `impact à ±${p.audio.sfxToleranceFrames} frame`,
      );
    case "audio.cut-clicks":
      return tr(
        `fades ${range(p.audio.cutFadeMs, " ms")}, no click`,
        `fondus ${range(p.audio.cutFadeMs, " ms")}, aucun clic`,
      );
    case "image.reframe":
      return tr(
        `face ≥ ${pct(p.reframe.minFaceInFrame)} in frame, centre ≤ ${pct(p.reframe.maxFaceOffset)}; acceleration ≤ ${p.reframe.maxAccelPx} px/frame²`,
        `visage ≥ ${pct(p.reframe.minFaceInFrame)} dans l'image, centre ≤ ${pct(p.reframe.maxFaceOffset)} ; accélération ≤ ${p.reframe.maxAccelPx} px/frame²`,
      );
    case "image.color":
      return tr(
        `skin ΔL* ≤ ${p.color.maxSkinDeltaL}, Δa*b* ≤ ${p.color.maxSkinDeltaAb}; one look`,
        `peau ΔL* ≤ ${p.color.maxSkinDeltaL}, Δa*b* ≤ ${p.color.maxSkinDeltaAb} ; un seul look`,
      );
    case "image.sharpness":
      return tr(`enlargement ≤ ×${p.export.maxUpscale}`, `agrandissement ≤ ×${p.export.maxUpscale}`);
    case "image.export-format":
      return tr(
        `H.264/H.265, ${p.export.allowedFps.join(" or ")} fps CFR`,
        `H.264/H.265, ${p.export.allowedFps.join(" ou ")} fps CFR`,
      );
    case "image.bitrate":
      return `≥ ${p.export.minBitrateMbps["30"]} Mbps (≤ 30 fps), ${p.export.minBitrateMbps["60"]} (60 fps)`;
    case "image.black-frames":
      return tr("no unplanned black frame", "aucune frame noire non prévue");
    case "montage.tail":
      return tr(`≤ ${m.tailMaxS} s after the last word`, `≤ ${m.tailMaxS} s après le dernier mot`);
    case "audio.phase":
      return tr("L/R correlation ≥ -0.2 on every 0.5 s", "corrélation G/D ≥ -0,2 sur chaque 0,5 s");
    case "image.flashes":
      return tr(
        "≤ 3 flashes in any second (general flash threshold)",
        "≤ 3 flashs par seconde (seuil de flash général)",
      );
    case "audio.channel-balance":
      return tr("|L − R| ≤ 3 dB", "|G − D| ≤ 3 dB");
    case "audio.clipping":
      return tr("no 3 samples in a row at full scale", "jamais 3 échantillons de suite à pleine échelle");
    case "audio.export-format":
      return `AAC, ${p.export.audioSampleRates.join(" / ")} Hz, ≥ ${p.export.minAudioKbps} kb/s`;
    case "image.interlace":
      return tr("≤ 5 % of frames interlaced (idet)", "≤ 5 % d'images entrelacées (idet)");
    case "audio.dropouts":
      return tr(
        `no digital silence > ${0.1 * 1000} ms inside the sound`,
        `aucun silence numérique > ${0.1 * 1000} ms dans le son`,
      );
    case "audio.loudness-range":
      return `LRA ≤ ${p.audio.maxLoudnessRangeLu} LU`;
    case "image.duplicate-frames":
      return tr("no frozen picture while the source moves", "aucune image figée quand la source bouge");
    case "look.light":
      return tr(
        "never a dark face before a nearly white background",
        "jamais de visage sombre devant un fond presque blanc",
      );
    case "look.colours":
      return tr("≤ 30 % of the picture in pure colours", "≤ 30 % de l'image en couleurs pures");
    case "look.text-on-face":
      return tr("≤ 20 % of a caption over a face", "≤ 20 % d'un sous-titre sur un visage");
    case "look.empty":
      return tr(
        "empty band ≤ 25 % of the height at the bottom, 40 % at the top (the blur under a window is not empty)",
        "bande vide ≤ 25 % de la hauteur en bas, 40 % en haut (le flou sous une fenêtre ne compte pas)",
      );
    case "look.framing":
      return tr("face ≤ 70 % of the width", "visage ≤ 70 % de la largeur");
    case "editorial.visual-rhythm":
      return tr(
        `new picture at least every ${m.maxVisualGapS} s (punch-ins and captions do not count)`,
        `nouvelle image au moins toutes les ${m.maxVisualGapS} s (punch-ins et sous-titres exclus)`,
      );
    case "editorial.illustrations":
      return tr(`≥ ${m.illustrationsPerMin} per minute`, `≥ ${m.illustrationsPerMin} par minute`);
    case "editorial.ending":
      return tr(
        "last sentence complete, not a question, no talk about the recording",
        "dernière phrase complète, pas une question, sans échange technique",
      );
    case "editorial.hook":
      return tr("opening line ≥ 7/10", "première phrase ≥ 7/10");
    case "editorial.meta-talk":
      return tr("none", "aucun");
    case "editorial.motion-truth":
      return tr(
        "shown = said (added by hand: reported only)",
        "affiché = dit (ajout manuel : signalé seulement)",
      );
    case "motion.graphic-placement":
      return tr(
        "inside the frame and safe zones, off faces and visible captions",
        "dans l'image et les zones sûres, hors des visages et des sous-titres visibles",
      );
    case "motion.graphic-reading":
      return tr(
        "≤ 3 words/s, ≥ 1.2 s on screen, last element ≥ 0.4 s, full frame never empty for more than 0.5 s",
        "≤ 3 mots/s, ≥ 1,2 s à l'écran, dernier élément ≥ 0,4 s, plein cadre jamais vide plus de 0,5 s",
      );
    case "motion.graphic-rhythm": {
      const { maxPerMin, minSpacingS } = p.graphics.motion;
      return tr(
        `≤ ${maxPerMin} a minute, ${minSpacingS} s apart, never the same model twice in a row (added by hand: not judged)`,
        `≤ ${maxPerMin} par minute, ${minSpacingS} s d'écart, jamais deux fois de suite le même modèle (ajouts à la main non jugés)`,
      );
    }
    default:
      return "";
  }
}
