import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { analyzeSources } from "@cutkiller/analyze";
import { audioPass } from "@cutkiller/audio";
import { colorPass } from "@cutkiller/color";
import { type Analysis, type Diagnostic, type Edl, runPasses, type StyleProfile, tr } from "@cutkiller/core";
import { outputFps } from "@cutkiller/cut";
import { confinePath, probeSource } from "@cutkiller/media";
import {
  buildMontage,
  type CueSheet,
  checkStoryboard,
  cueSheet,
  excerpt,
  frameIn,
  moments,
  planStoryboard,
  type Rejected,
  type Storyboard,
  silentSheet,
  titleLines,
  visibleBand,
} from "@cutkiller/montage";
import { PresetRegistry, withFontLook } from "@cutkiller/style";
import { analysisPath, printDiagnostics, readAnalysis, readEdl, writeEdl } from "./pipeline";
import { userSounds, withUserSounds } from "./sounds";

/** Length of an edit cut on music, seconds. */
export const MONTAGE_S = { default: 20, min: 8, max: 60 };
/** Shortest stretch of a shot worth keeping. */
const MOMENT_MIN_S = 0.6;

export interface MontageOptions {
  /** « A » or « A | B ». */
  title?: string;
  durationS?: number;
  /** Another edit of the same files. */
  variant?: number;
  /** Keep the sound of the shots under the song. */
  keepSound?: boolean;
}

export interface Montage {
  edl: Edl;
  board: Storyboard;
  sheet: CueSheet;
}

/** The storyboard is written next to the EDL, for Claude or anyone to rewrite. */
export const storyboardPath = (edlPath: string) =>
  `${edlPath.replace(/(\.edl)?\.json$/, "")}.storyboard.json`;

/** Fonts of the title: the editorial pair, unless others were asked for. */
const dressed = (profile: StyleProfile): StyleProfile =>
  profile.graphics.motion.themeChosen ? profile : withFontLook(profile, "editorial");

/** Throws on options no edit can follow, before any work. */
export function checkOptions(o: MontageOptions): void {
  const { durationS = MONTAGE_S.default, variant = 0, title } = o;
  if (!(durationS >= MONTAGE_S.min && durationS <= MONTAGE_S.max))
    throw new Error(
      tr(
        `an edit cut on music lasts ${MONTAGE_S.min} to ${MONTAGE_S.max} s`,
        `un montage en musique dure de ${MONTAGE_S.min} à ${MONTAGE_S.max} s`,
      ),
    );
  if (!Number.isInteger(variant) || variant < 0)
    throw new Error(tr("--variant: a whole number, from 0", "--variant : un nombre entier, à partir de 0"));
  if (title !== undefined && !titleLines(title))
    throw new Error(
      tr(
        "title: one line, or two separated by « | », of 40 characters at most",
        "titre : une ligne, ou deux séparées par « | », de 40 caractères au plus",
      ),
    );
}

const REASONS: Record<Rejected["reason"], () => string> = {
  blurry: () => tr("out of focus", "flou"),
  dark: () => tr("too dark", "trop sombre"),
  shaky: () => tr("too shaky", "trop de tremblements"),
  "too-short": () => tr("no stretch long enough", "aucun passage assez long"),
};

/** The beats a storyboard is written on: those of its stretch of the song, else one every half second. */
export function sheetOf(board: Storyboard, analysis: Analysis, fps: number): CueSheet {
  const grid = board.music && analysis.beats?.[board.music.source];
  return board.music && grid && grid.beats.length >= 2
    ? cueSheet(grid, board.music, fps)
    : silentSheet((board.steps.at(-1)?.toBeat ?? 0) / 2, fps);
}

/** The shots and the song of an edit, looked at and listened to. No speech is transcribed. */
export async function analyzeMontage(inputs: readonly string[]): Promise<Analysis> {
  const probes = await Promise.all(
    inputs.map(async (path) => ({ path, video: (await probeSource(confinePath(path))).hasVideo })),
  );
  const songs = probes.filter((p) => !p.video).map((p) => p.path);
  if (songs.length === probes.length)
    throw new Error(tr("no shot: give videos or photos", "aucun plan : donnez des vidéos ou des photos"));
  if (songs.length > 1)
    console.error(
      tr(
        `⚠ [montage.music] ${songs.length} songs: only ${basename(songs[0] as string)} is used`,
        `⚠ [montage.music] ${songs.length} musiques : seule ${basename(songs[0] as string)} sert`,
      ),
    );
  const kept = probes.filter((p) => p.video || p.path === songs[0]).map((p) => p.path);
  return analyzeSources(kept, { deep: true, shots: true, log: (m) => console.error(`… ${m}`) });
}

/** The storyboard the rules choose for these shots and this song. */
export function chooseStoryboard(
  analysis: Analysis,
  profile: StyleProfile,
  o: MontageOptions = {},
): { board: Storyboard; diagnostics: Diagnostic[] } {
  checkOptions(o);
  const diagnostics: Diagnostic[] = [];
  const warn = (code: string, message: string) => diagnostics.push({ level: "warning", code, message });
  const fps = outputFps(analysis, profile);
  const song = Object.entries(analysis.sources).find(([, s]) => !s.hasVideo);
  let durationS = o.durationS ?? MONTAGE_S.default;
  let music: Storyboard["music"];
  let sheet: CueSheet | undefined;
  if (song) {
    const [source, probe] = song;
    const grid = analysis.beats?.[source];
    const range = grid && excerpt(grid, { targetS: durationS, minS: MONTAGE_S.min, maxS: MONTAGE_S.max });
    if (grid && range) {
      music = { source, ...range };
      sheet = cueSheet(grid, range, fps);
    } else {
      durationS = Math.min(durationS, probe.durationS);
      music = { source, in: 0, out: durationS };
      warn(
        "montage.no-beat",
        tr(
          `no beat found in « ${source} »: held shots only`,
          `aucun temps trouvé dans « ${source} » : plans posés seulement`,
        ),
      );
    }
  } else
    warn(
      "montage.no-music",
      tr("no music: held shots only, in silence", "sans musique : plans posés seulement, en silence"),
    );
  const { usable, rejected } = moments(analysis, { minS: MOMENT_MIN_S });
  for (const r of rejected)
    warn(
      "montage.shot-left-out",
      tr(
        `« ${r.source} » left out: ${REASONS[r.reason]()}`,
        `« ${r.source} » écarté : ${REASONS[r.reason]()}`,
      ),
    );
  const planned = planStoryboard({
    sheet: sheet ?? silentSheet(durationS, fps),
    moments: usable,
    wide: profile.format.width > profile.format.height,
    band: visibleBand(profile),
    variant: o.variant ?? 0,
    ...(o.title ? { title: o.title } : {}),
    ...(music ? { music } : {}),
    frame: (m, aspect, s) => frameIn(m, analysis, aspect, s),
  });
  if (!planned)
    throw new Error(tr("no usable shot: nothing to edit", "aucun plan utilisable : rien à monter"));
  return { board: planned.board, diagnostics: [...diagnostics, ...planned.diagnostics] };
}

/** The edit of a storyboard; its errors, each naming its step, are thrown before anything is written. */
async function assemble(
  board: Storyboard,
  analysis: Analysis,
  profile: StyleProfile,
  edlPath: string,
  keepSound: boolean,
): Promise<Montage> {
  const sheet = sheetOf(board, analysis, outputFps(analysis, profile));
  const problems = checkStoryboard(board, sheet, analysis);
  const errors = problems.filter((d) => d.level === "error");
  if (errors.length > 0) throw new Error(errors.map((d) => d.message).join("\n"));
  const ctx = {
    analysis,
    profile: withUserSounds(dressed(profile), await userSounds(), basename(edlPath)),
    presets: await PresetRegistry.load(),
  };
  const built = buildMontage({ board, sheet, ctx, edlDir: dirname(resolve(edlPath)), keepSound });
  const { edl, diagnostics } = runPasses(built.edl, [colorPass, audioPass], ctx);
  printDiagnostics([...problems, ...built.diagnostics, ...diagnostics]);
  return { edl, board, sheet };
}

const saveBoard = (edlPath: string, board: Storyboard) =>
  writeFile(storyboardPath(edlPath), `${JSON.stringify(board, null, 2)}\n`);

/** Shots, a song, a title if any → an edit that follows the song, with its analysis and its storyboard. */
export async function musicMontage(
  inputs: readonly string[],
  profile: StyleProfile,
  edlPath: string,
  o: MontageOptions = {},
): Promise<Montage> {
  checkOptions(o);
  const analysis = await analyzeMontage(inputs);
  const { board, diagnostics } = chooseStoryboard(analysis, profile, o);
  printDiagnostics(diagnostics);
  const montage = await assemble(board, analysis, profile, edlPath, o.keepSound ?? false);
  await mkdir(dirname(resolve(edlPath)), { recursive: true });
  await writeFile(analysisPath(edlPath), `${JSON.stringify(analysis)}\n`);
  await saveBoard(edlPath, board);
  await writeEdl(edlPath, montage.edl);
  return montage;
}

/** The edit made again from a rewritten storyboard. Refused, it leaves the files as they are. */
export async function rebuildMontage(
  edlPath: string,
  board: Storyboard,
  profile: StyleProfile,
): Promise<Montage> {
  const analysis = await readAnalysis(edlPath);
  if (!analysis || !existsSync(edlPath))
    throw new Error(
      tr(
        `${edlPath} or its analysis not found: make the edit first (montage)`,
        `${edlPath} ou son analyse introuvable : faites d'abord le montage (montage)`,
      ),
    );
  const before = await readEdl(edlPath);
  // The sound of the shots was kept when the edit says some of them have one.
  const keepSound = Object.entries(before.sources).some(
    ([id, s]) => s.hasAudio && analysis.sources[id]?.hasVideo,
  );
  const montage = await assemble(board, analysis, profile, edlPath, keepSound);
  await saveBoard(edlPath, board);
  await writeEdl(edlPath, montage.edl);
  return montage;
}

const RECIPES: Record<Storyboard["steps"][number]["recipe"], () => string> = {
  opening: () => tr("opening", "ouverture"),
  mosaic: () => tr("mosaic", "mosaïque"),
  burst: () => tr("burst", "rafale"),
  long: () => tr("held shot", "plan posé"),
  freeze: () => tr("freeze", "image figée"),
  ending: () => tr("ending", "fin"),
};
const LAYOUTS = {
  columns: () => tr("columns", "colonnes"),
  rows: () => tr("rows", "bandes"),
  grid: () => tr("cells", "cases"),
};

/** The storyboard in plain words, a line per step. */
export function storyboardLines(board: Storyboard, sheet: CueSheet): string[] {
  const at = (beat: number) => {
    const [a, b] = [sheet.beats[Math.floor(beat)] ?? 0, sheet.beats[Math.ceil(beat)] ?? 0];
    return ((a + b) / 2 / sheet.fps).toFixed(1).padStart(5);
  };
  return board.steps.map((s) => {
    const shape = s.layout ? ` ${s.layout.count} ${LAYOUTS[s.layout.kind]()}` : "";
    const shots = [...new Set(s.shots.map((x) => x.source))].join(", ");
    return `${at(s.fromBeat)} –${at(s.toBeat)} s  ${`${RECIPES[s.recipe]()}${shape}`.padEnd(20)} ${shots}`;
  });
}
