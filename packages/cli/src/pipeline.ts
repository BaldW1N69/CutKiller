import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { analyzeSources, runWorker } from "@cutkiller/analyze";
import { audioPass } from "@cutkiller/audio";
import { captionsPass, restyleCaptions, toSrt } from "@cutkiller/captions";
import { colorPass } from "@cutkiller/color";
import {
  type Analysis,
  type Diagnostic,
  dominantLanguage,
  type Edl,
  edlDurationFrames,
  FONT_LOOKS,
  fontLookTheme,
  type Graphic,
  type Illustration,
  type In3d,
  isFontLook,
  lexicon,
  localizeProfile,
  type MotionBrief,
  type MotionChoice,
  motionText,
  type PassContext,
  parseEdl,
  readPassages,
  runPasses,
  type StyleProfile,
  tr,
} from "@cutkiller/core";
import { assembleEdl, brollPass, cutPass, outputFps, pacePass } from "@cutkiller/cut";
import {
  applySelection,
  type ClaudeLike,
  claudeMotion,
  cleanupRanges,
  coldOpenPick,
  type Range,
  sentences,
  toRanges,
} from "@cutkiller/editorial";
import { leftOut, toFcp7Xml, toOtio } from "@cutkiller/interchange";
import { confinePath, ffmpeg, mediaInput } from "@cutkiller/media";
import {
  busySpans,
  captionRoomPass,
  choreograph,
  coveredPass,
  findMoments,
  graphicsPass,
  joinCandidates,
  motionPass,
  type SpokenWord,
  spokenWords,
  withoutChoices,
  withoutCovered,
} from "@cutkiller/motion";
import { parseLabels, qualityCheck, reportMarkdown } from "@cutkiller/qa";
import { cleanEdgesPass, reframePass, screenZoomPass } from "@cutkiller/reframe";
import { render, renderGraphicLayers } from "@cutkiller/render";
import { listProfiles, loadProfile, PresetRegistry, withFontLook } from "@cutkiller/style";
import { type DecorAsk, type DecorResult, setDecors } from "./decor";
import { setInDepth } from "./depth";
import { illustrate } from "./illustrate";
import { lookAcross, rejoin } from "./joins";
import { catalogue, limits } from "./motion-catalogue";
import { editPalette } from "./palette";
import { userSounds, withUserSounds } from "./sounds";

export const PASSES = [
  cutPass,
  pacePass,
  brollPass,
  cleanEdgesPass,
  reframePass,
  screenZoomPass,
  colorPass,
  motionPass,
  captionsPass,
  captionRoomPass,
  graphicsPass,
  coveredPass,
  audioPass,
];

export function printDiagnostics(diagnostics: Diagnostic[]): void {
  const icon = { error: "✖", warning: "⚠", info: "ℹ" } as const;
  for (const d of diagnostics)
    console.error(`${icon[d.level]} [${d.code}] ${d.message}${d.path ? ` — ${d.path}` : ""}`);
}

/** Wall time of a stage, on stderr: where the minutes go (CUTKILLER_TIMINGS=0 to hide). */
function timing(stage: string, since: number): void {
  if (process.env.CUTKILLER_TIMINGS === "0") return;
  console.error(`ℹ [timing] ${stage} ${((performance.now() - since) / 1000).toFixed(1)} s`);
}

/**
 * An EDL from the disk. The error of one that is not valid says where, never what the file holds:
 * it may be any file, and the error goes to whoever asked for it.
 */
export async function readEdl(path: string): Promise<Edl> {
  const content = await readFile(path, "utf8");
  const invalid = (why: string) =>
    new Error(tr(`not a valid EDL: ${path} (${why})`, `EDL non valide : ${path} (${why})`));
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw invalid(tr("not JSON", "pas du JSON"));
  }
  const result = parseEdl(json);
  printDiagnostics(result.diagnostics);
  if (result.ok) return result.edl;
  const errors = result.diagnostics.filter((d) => d.level === "error");
  const where = errors.slice(0, 5).map((d) => (d.path ? `${d.path}: ${d.code}` : d.code));
  throw invalid([...where, ...(errors.length > 5 ? [`+ ${errors.length - 5}`] : [])].join(", "));
}

export async function plan(
  inputs: string[],
  profile: StyleProfile,
  edlPath: string,
  deep: boolean,
  /** Inputs that are B-roll (cutaways, montage material), also listed in `inputs` or not. */
  broll: readonly string[] = [],
  /** Spoken language (ISO 639-1) or "auto". */
  language?: string,
  /** Editorial selection: only these source ranges, in this order (see @cutkiller/editorial). */
  ranges?: readonly Range[],
  /** --ai: Claude chooses the animations of the planned edit. */
  ai = false,
  /** --passage: stretches that behave otherwise (`12-20=dynamic`), in times of the finished video. */
  passages: readonly string[] = [],
): Promise<Edl> {
  // A passage wrongly written is said before the long work, not after.
  readPassages(passages, profile, 30);
  const all = [...inputs, ...broll.filter((b) => !inputs.includes(b))];
  const t0 = performance.now();
  const analysis = await analyzeSources(all, {
    deep,
    log: (m) => console.error(`… ${m}`),
    broll: new Set(broll.map((b) => resolve(b))),
    ...(language ? { language } : {}),
    ...(profile.screenZoom.enabled ? { screen: true } : {}),
  });
  timing("analysis", t0);
  const spoken = dominantLanguage(analysis.transcripts);
  if (spoken) {
    if (!lexicon(spoken).contextualFillers.length)
      console.error(
        `⚠ [language] ${spoken} : no hesitation list for this language yet, only universal fillers are cut`,
      );
    else console.error(`ℹ [language] ${spoken}`);
    profile = localizeProfile(profile, spoken);
  }
  await mkdir(dirname(resolve(edlPath)), { recursive: true });
  await writeFile(analysisPath(edlPath), `${JSON.stringify(analysis)}\n`);
  for (const [id, probe] of Object.entries(analysis.sources)) {
    if (!probe.hasVideo || !probe.width || !probe.height) continue;
    const { width: W, height: H } = profile.format;
    // Full-frame enlargement before any punch-in (cover fit).
    const up = Math.max(W / probe.width, H / probe.height);
    if (up > profile.export.maxUpscale)
      console.error(
        tr(
          `⚠ [source.resolution] ${id} (${probe.width}×${probe.height}) will be enlarged ×${up.toFixed(1)} to ${W}×${H}: soft picture (limit ×${profile.export.maxUpscale}, rule image.sharpness). A source ≥ ${Math.ceil(W / profile.export.maxUpscale)}×${Math.ceil(H / profile.export.maxUpscale)} is needed.`,
          `⚠ [source.resolution] ${id} (${probe.width}×${probe.height}) sera agrandi ×${up.toFixed(1)} en ${W}×${H} : image molle (limite ×${profile.export.maxUpscale}, règle image.sharpness). Une source ≥ ${Math.ceil(W / profile.export.maxUpscale)}×${Math.ceil(H / profile.export.maxUpscale)} est nécessaire.`,
        ),
      );
  }
  const fps = outputFps(analysis, profile);
  if (fps !== profile.format.fps)
    console.error(
      tr(
        `ℹ [output.fps] output at ${fps} fps, the rushes' frame rate`,
        `ℹ [output.fps] sortie à ${fps} fps, la cadence des rushes`,
      ),
    );
  for (const [id, probe] of Object.entries(analysis.sources)) {
    const ratio = probe.fps ? fps / probe.fps : 1;
    if (probe.fps && Math.abs(ratio - Math.round(ratio)) > 0.01)
      console.error(
        probe.fps < fps
          ? tr(
              `⚠ [source.fps] ${id} is at ${probe.fps.toFixed(3)} fps: converting to ${fps} fps repeats frames (pulldown judder)`,
              `⚠ [source.fps] ${id} est à ${probe.fps.toFixed(3)} fps : la conversion en ${fps} fps répète des images (saccade de pulldown)`,
            )
          : tr(
              `⚠ [source.fps] ${id} is at ${probe.fps.toFixed(3)} fps: converting to ${fps} fps drops frames at irregular intervals (less fluid motion)`,
              `⚠ [source.fps] ${id} est à ${probe.fps.toFixed(3)} fps : la conversion en ${fps} fps saute des images à intervalles irréguliers (mouvement moins fluide)`,
            ),
      );
  }
  const edlDir = dirname(resolve(edlPath));
  const noMotion = process.env.CUTKILLER_NO_MOTION === "1";
  const full = assembleEdl(analysis, profile, {
    edlDir: dirname(resolve(edlPath)),
    ...(spoken ? { language: spoken } : {}),
    noMotion,
  });
  const cleaned = ranges && ranges.length > 0 ? undefined : cleanup(full, analysis, profile, spoken);
  const selection =
    ranges && ranges.length > 0 ? ranges : (coldOpen(full, analysis, profile, spoken, cleaned) ?? cleaned);
  const illustrations = await keywordPictures(analysis, profile, edlDir, selection, spoken);
  const tPlan = performance.now();
  const assembled = selection && selection.length > 0 ? applySelection(full, selection) : full;
  const palette = noMotion
    ? undefined
    : await editPalette(assembled, { analysis }, profile.graphics.motion, edlPath);
  const ctx: PassContext = {
    analysis,
    profile: withUserSounds(profile, await userSounds(), basename(edlPath)),
    presets: await PresetRegistry.load(),
    illustrations,
    noMotion,
  };
  // Once it is cut and framed, what moves on each side of its cuts decides how they join.
  const motionAt = PASSES.indexOf(motionPass);
  const styled =
    passages.length > 0
      ? { ...assembled, passages: readPassages(passages, profile, assembled.output.fps) }
      : assembled;
  const framed = runPasses(
    palette ? { ...styled, output: { ...styled.output, palette } } : styled,
    PASSES.slice(0, motionAt),
    ctx,
  );
  if (deep)
    try {
      ctx.joins = await lookAcross(framed.edl, edlDir, joinCandidates(framed.edl, ctx));
    } catch (e) {
      // A look that fails costs the choice of the transitions, never the edit.
      const why = (e as Error).message.split("\n")[0];
      console.error(
        tr(
          `⚠ [joins] cuts not looked at, transitions take turns: ${why}`,
          `⚠ [joins] coupes non regardées, transitions à tour de rôle : ${why}`,
        ),
      );
    }
  const { edl, diagnostics } = runPasses(framed.edl, PASSES.slice(motionAt), ctx);
  printDiagnostics([...framed.diagnostics, ...diagnostics]);
  timing("planning", tPlan);
  await writeEdl(edlPath, edl);
  // Claude may change the titles: they are set in depth once it has.
  return inDepth(ai ? await directMotion(edlPath, profile, edl) : edl, ctx, edlPath);
}

/** The edit with its strongest titles behind the person, written when that changes it. */
async function inDepth(
  edl: Edl,
  ctx: PassContext,
  edlPath: string,
  in3d?: ReadonlyMap<string, In3d>,
): Promise<Edl> {
  const t0 = performance.now();
  const set = await setInDepth(edl, ctx, edlPath, undefined, in3d);
  if (set === edl) return edl;
  await writeEdl(edlPath, set);
  timing("depth", t0);
  return set;
}

/** `applyMotion`, then the titles that can be behind the person. */
export async function placeMotion(...asked: Parameters<typeof applyMotion>): ReturnType<typeof applyMotion> {
  const [edlPath, profile] = asked;
  const result = await applyMotion(...asked);
  const { ctx } = await forMotion(edlPath, profile);
  return { ...result, edl: await inDepth(result.edl, ctx, edlPath, result.in3d) };
}

/** Sets other places around the person, and gags, as asked for: never on the tool's own idea. */
export async function placeDecor(
  edlPath: string,
  profile: StyleProfile | undefined,
  asks: readonly DecorAsk[],
): Promise<DecorResult> {
  const { edl, ctx } = await forMotion(edlPath, profile);
  const result = await setDecors(edl, ctx, edlPath, asks);
  // None of what was asked for can be done: what was there stays.
  if (asks.length === 0 || result.placed.length > 0) await writeEdl(edlPath, result.edl);
  return result;
}

export async function writeEdl(edlPath: string, edl: Edl): Promise<void> {
  await mkdir(dirname(resolve(edlPath)), { recursive: true });
  await writeFile(
    edlPath,
    `${JSON.stringify({ $schema: "https://cutkiller.dev/schema/edl-1.schema.json", ...edl }, null, 2)}\n`,
  );
}

/**
 * Cold open (`montage.coldOpen` of the profile): the strongest line of a long edit
 * first, then the whole edit from the start. Undefined when off, when the edit is
 * too short or when no line is strong enough out of context.
 */
const wholeRanges = (full: Edl): Range[] =>
  [...(full.video[0]?.clips ?? [])]
    .sort((a, b) => a.at - b.at)
    .map((c) => ({ source: c.source, start: c.in, end: c.out }));

/**
 * Clean-up of a full edit (`montage.cleanup` of the profile): breakdowns of the
 * recording cut whole, small talk skipped at the opening, the end on the line that
 * concludes. Undefined when off or when there is nothing to cut.
 */
export function cleanup(
  full: Edl,
  analysis: Analysis,
  profile: StyleProfile,
  language: string | undefined,
): Range[] | undefined {
  const cfg = profile.montage.cleanup;
  if (!cfg.enabled || !analysis.transcripts || !full.video[0]) return undefined;
  const plan = cleanupRanges(wholeRanges(full), sentences(analysis.transcripts), {
    ...(language ? { language } : {}),
    openingS: cfg.openingS,
    breakdownGapS: cfg.breakdownGapS,
    endingS: cfg.endingS,
  });
  if (!plan) return undefined;
  const clock = (t: number) =>
    Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "…";
  const label = {
    opening: tr("small talk at the opening", "politesses d'ouverture"),
    "false-start": tr("abandoned start of the opening line", "faux départ de la phrase d'ouverture"),
    "meta-talk": tr("talk about the recording", "échange technique"),
    ending: tr("after the conclusion", "après la conclusion"),
  };
  for (const c of plan.cuts)
    console.error(
      `ℹ [editorial.cleanup] ${clock(c.start)}–${clock(c.end)} ${label[c.reason]} : « ${c.text}${c.text.length >= 60 ? "…" : ""} »`,
    );
  return plan.ranges;
}

export function coldOpen(
  full: Edl,
  analysis: Analysis,
  profile: StyleProfile,
  language: string | undefined,
  base?: readonly Range[],
): Range[] | undefined {
  const cfg = profile.montage.coldOpen;
  const main = full.video[0];
  if (!cfg.enabled || !main || !analysis.transcripts) return undefined;
  const whole: Range[] = base ? [...base] : wholeRanges(full);
  if (whole.reduce((d, r) => d + (r.end - r.start), 0) < cfg.minVideoS) return undefined;
  // Only a line the edit keeps (not one cut by the clean-up).
  const kept = (s: { source: string; start: number; end: number }) =>
    whole.some((r) => r.source === s.source && s.start >= r.start && s.end <= r.end);
  const all = sentences(analysis.transcripts).filter(kept);
  const line = coldOpenPick(all, {
    ...(language ? { language } : {}),
    durationS: cfg.durationS,
    skipS: cfg.skipS,
  });
  const teaser = line ? toRanges([line], all)[0] : undefined;
  if (!line || !teaser) return undefined;
  const m = Math.floor(line.start / 60);
  const sec = Math.floor(line.start % 60);
  console.error(
    tr(
      `ℹ [editorial.cold-open] « ${line.text} » (${m}:${String(sec).padStart(2, "0")}) opens the edit, then back to the start`,
      `ℹ [editorial.cold-open] « ${line.text} » (${m}:${String(sec).padStart(2, "0")}) ouvre le montage, puis retour au début`,
    ),
  );
  return [{ ...teaser, role: "cold-open" }, ...whole];
}

/**
 * Pictures of the keywords said in the edit (`graphics.images` of the profile),
 * saved in <edl dir>/illustrations with their credits. Off with --no-images or
 * CUTKILLER_NO_IMAGES=1; a network failure only means fewer pictures.
 */
async function keywordPictures(
  analysis: Analysis,
  profile: StyleProfile,
  edlDir: string,
  ranges: readonly Range[] | undefined,
  language: string | undefined,
): Promise<Illustration[]> {
  const g = profile.graphics;
  if (!g.enabled || !g.images.enabled || process.env.CUTKILLER_NO_IMAGES === "1") return [];
  const transcripts = analysis.transcripts ?? {};
  const spans =
    ranges && ranges.length > 0
      ? ranges
      : Object.entries(transcripts).map(([source, t]) => ({ source, start: 0, end: t.durationS }));
  const spoken = spans.flatMap(
    (r) =>
      transcripts[r.source]?.words.filter((w) => w.start >= r.start - 0.05 && w.end <= r.end + 0.05) ?? [],
  );
  if (spoken.length === 0) return [];
  const minutes = spans.reduce((m, r) => m + (r.end - r.start), 0) / 60;
  const max = Math.max(1, Math.min(20, Math.ceil(g.images.maxPerMin * minutes)));
  const list = join(edlDir, "illustrations", "found.json");
  const key = pictureKey(spoken, [max, g.images, profile.format.width > profile.format.height]);
  const kept = await picturesFound(list, key, edlDir);
  if (kept) {
    console.error(
      tr(
        `ℹ [illustrate] ${kept.length} picture(s) of the previous run used again (delete illustrations/found.json to search anew)`,
        `ℹ [illustrate] ${kept.length} image(s) du passage précédent reprises (supprimer illustrations/found.json pour chercher de nouveau)`,
      ),
    );
    return kept;
  }
  const t0 = performance.now();
  const found = await illustrate(spoken, join(edlDir, "illustrations"), {
    max,
    credits: join(edlDir, "credits.txt"),
    log: (m) => console.error(m),
    look: (images, terms, context) => runWorker("look", { images, terms, ...(context ? { context } : {}) }),
    translate: (texts) => runWorker<string[][]>("translate", { texts, language }),
    videos: g.images.videos ? Math.ceil(max / 2) : 0,
    videoS: g.images.videoS,
    wide: profile.format.width > profile.format.height,
    aspect: profile.format.width / profile.format.height,
    ...(language ? { language } : {}),
  });
  timing("illustrations", t0);
  console.error(
    tr(
      `ℹ [illustrate] ${found.length} picture(s) for ${max} wanted`,
      `ℹ [illustrate] ${found.length} image(s) pour ${max} voulues`,
    ),
  );
  const pictures = found.map((i) => ({ ...i, file: relative(edlDir, i.file).replaceAll("\\", "/") }));
  if (pictures.length > 0) await writeFile(list, `${JSON.stringify({ key, pictures }, null, 2)}\n`);
  return pictures;
}

/** What the pictures depend on: the words of the edit, the settings, the libraries with a key. */
export const pictureKey = (spoken: readonly { text: string }[], settings: unknown): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        // Raised when pictures are chosen otherwise: those of an earlier run are searched anew.
        3,
        spoken.map((w) => w.text),
        settings,
        ["PEXELS_API_KEY", "PIXABAY_API_KEY"].map((k) => Boolean(process.env[k])),
      ]),
    )
    .digest("hex");

/** The pictures found by an earlier run for the same words, when every file is still there. */
export async function picturesFound(
  list: string,
  key: string,
  edlDir: string,
): Promise<Illustration[] | undefined> {
  try {
    const saved = JSON.parse(await readFile(list, "utf8")) as { key?: string; pictures?: Illustration[] };
    if (saved.key !== key || !Array.isArray(saved.pictures)) return undefined;
    await Promise.all(saved.pictures.map((p) => access(join(edlDir, p.file))));
    return saved.pictures;
  } catch {
    return undefined;
  }
}

/** Analysis results are written next to the EDL so `check` can reuse them. */
export const analysisPath = (edlPath: string) => `${edlPath.replace(/(\.edl)?\.json$/, "")}.analysis.json`;

export async function readAnalysis(edlPath: string): Promise<Analysis | undefined> {
  const path = analysisPath(edlPath);
  return existsSync(path) ? (JSON.parse(await readFile(path, "utf8")) as Analysis) : undefined;
}

/** Most words given at once to Claude (some 18 minutes of speech), and most on one line. */
const BRIEF_WORDS = 3000;
const LINE_WORDS = 40;
/** A silence this long starts a new line. */
const LINE_PAUSE_S = 0.8;

const isClaude = (g: Graphic) => g.id.startsWith("claude-");
const ids = (graphics: readonly Graphic[]) => graphics.map((g) => g.id).join();
const isOurs = (g: Graphic) => isClaude(g) || g.id.startsWith("manual-");

/** The profile an edit was planned with. The one given must be it, and is needed when it is not built in. */
export async function plannedProfile(edl: Edl, given: StyleProfile | undefined): Promise<StyleProfile> {
  // As `assembleEdl` writes it: « id@version ».
  const id = edl.meta.profile?.replace(/@[^@]*$/, "");
  if (given) {
    if (id === undefined || id === given.id) return given;
    throw new Error(
      tr(
        `this edit was planned with the profile « ${id} », not « ${given.id} »: leave the profile out, or give that one`,
        `ce montage a été planifié avec le profil « ${id} », pas « ${given.id} » : ne donnez pas de profil, ou donnez celui-là`,
      ),
    );
  }
  if (id === undefined) return loadProfile("short");
  // Only a name: a path written in an EDL is never opened.
  if ((await listProfiles()).includes(id)) return loadProfile(id);
  throw new Error(
    tr(
      `this edit was planned with the profile « ${id} », which is not built in: give the path of its .yaml file`,
      `ce montage a été planifié avec le profil « ${id} », qui n'est pas fourni avec CutKiller : donnez le chemin de son fichier .yaml`,
    ),
  );
}

/** A planned edit, the analysis next to it, and its profile (`given`, or its own) in the theme of the edit. */
async function forMotion(
  edlPath: string,
  given: StyleProfile | undefined,
): Promise<{ edl: Edl; ctx: PassContext }> {
  const edl = await readEdl(edlPath);
  const profile = await plannedProfile(edl, given);
  const analysis = await readAnalysis(edlPath).catch((e: unknown) => {
    // Its message quotes the file.
    if (!(e instanceof SyntaxError)) throw e;
    throw new Error(tr(`${analysisPath(edlPath)} is not JSON`, `${analysisPath(edlPath)} n'est pas du JSON`));
  });
  if (!analysis)
    throw new Error(
      tr(
        `${analysisPath(edlPath)} not found: it is written next to the EDL when the edit is planned (plan_edit, auto_edit)`,
        `${analysisPath(edlPath)} introuvable : ce fichier est écrit à côté de l'EDL quand le montage est planifié (plan_edit, auto_edit)`,
      ),
    );
  const unknown = (edl.video[0]?.clips ?? []).find((c) => !analysis.sources?.[c.source])?.source;
  if (unknown !== undefined)
    throw new Error(
      tr(
        `${analysisPath(edlPath)} is not the analysis of this edit: it does not hold the source « ${unknown} »`,
        `${analysisPath(edlPath)} n'est pas l'analyse de ce montage : la source « ${unknown} » n'y est pas`,
      ),
    );
  if (edl.output.format !== profile.format.kind)
    throw new Error(
      tr(
        `this edit is « ${edl.output.format} », the profile « ${profile.id} » is « ${profile.format.kind} »: give the profile the edit was planned with`,
        `ce montage est « ${edl.output.format} », le profil « ${profile.id} » est « ${profile.format.kind} » : donnez le profil avec lequel il a été planifié`,
      ),
    );
  const g = profile.graphics;
  const theme = edl.output.theme ?? g.motion.theme;
  return {
    edl,
    ctx: {
      analysis,
      profile: withUserSounds(
        { ...profile, graphics: { ...g, motion: { ...g.motion, ...(theme ? { theme } : {}) } } },
        await userSounds(),
        basename(edlPath),
      ),
      presets: await PresetRegistry.load(),
      noMotion: process.env.CUTKILLER_NO_MOTION === "1",
    },
  };
}

/** The transitions of a planned edit chosen again from what moves on each side of its cuts, and their sounds. */
export async function rejoinEdit(edlPath: string, out: string, given?: StyleProfile): Promise<string> {
  const { edl, ctx } = await forMotion(edlPath, given);
  if (resolve(dirname(out)) !== resolve(dirname(edlPath)))
    throw new Error(
      tr(
        "write it next to the edit: its paths start there",
        "à écrire à côté du montage : ses chemins partent de là",
      ),
    );
  const joined = await rejoin(edl, ctx, dirname(resolve(edlPath)));
  const { edl: done } = runPasses(joined.edl, [audioPass], ctx);
  await writeEdl(out, done);
  if (resolve(out) !== resolve(edlPath)) await copyFile(analysisPath(edlPath), analysisPath(out));
  return `${joined.said}\n${out}`;
}

/** « 12.4 s  35:On 36:garde … », a line per sentence, and the index of the first word left out. */
function numbered(words: readonly SpokenWord[], from: number, fps: number): { lines: string[]; end: number } {
  const lines: string[] = [];
  let i = from;
  while (i < words.length && i - from < BRIEF_WORDS) {
    const first = i;
    let last: SpokenWord;
    let next: SpokenWord | undefined;
    do {
      last = words[i++] as SpokenWord;
      next = words[i];
    } while (
      next &&
      i - first < LINE_WORDS &&
      !/[.!?…]["»”)]*$/.test(last.text.trim()) &&
      next.fromFrame - last.toFrame <= LINE_PAUSE_S * fps
    );
    const said = words.slice(first, i).map((w, k) => `${first + k}:${w.text.trim().replace(/\s+/g, " ")}`);
    lines.push(`${((words[first] as SpokenWord).fromFrame / fps).toFixed(1)} s  ${said.join(" ")}`);
  }
  return { lines, end: i };
}

/** What a graphic shows, in a few words. */
function describe(g: Graphic): string {
  const shown =
    g.type === "motion"
      ? motionText(g.content).join(" ")
      : g.type === "title"
        ? g.lines.flatMap((l) => l.words.map((w) => w.text)).join(" ")
        : g.type === "counter"
          ? `${g.prefix}${g.to}${g.suffix}`
          : g.type === "versus"
            ? `${g.left} / ${g.right}`
            : "";
  const text = shown.replace(/\s+/g, " ").trim();
  const model = g.type === "motion" ? g.content.model : g.type;
  return `${model} ${g.id}${text ? ` « ${text.length > 60 ? `${text.slice(0, 59)}…` : text} »` : ""}`;
}

/**
 * What Claude needs to choose the graphics of an edit already planned: its words from `fromWord`
 * on (a long edit comes in several parts), what is on screen, the models and the limits.
 */
export async function motionBrief(
  edlPath: string,
  profile?: StyleProfile,
  fromWord = 0,
): Promise<MotionBrief> {
  const { edl, ctx } = await forMotion(edlPath, profile);
  const fps = edl.output.fps;
  // Numbered as `choreograph` counts them.
  const words = spokenWords(
    edl.captions.flatMap((c) => c.words).sort((a, b) => a.fromFrame - b.fromFrame),
    ctx,
  );
  if (fromWord > 0 && fromWord >= words.length)
    throw new Error(
      tr(
        `the edit has ${words.length} words, numbered from 0`,
        `le montage a ${words.length} mots, numérotés à partir de 0`,
      ),
    );
  const { lines, end } = numbered(words, fromWord, fps);
  const next = words[end];
  if (next)
    lines.push(
      `[Cut here: words ${end} to ${words.length - 1}, from ${(next.fromFrame / fps).toFixed(1)} s on, are not shown. Ask again with fromWord ${end}.]`,
    );
  const busy = [
    ...busySpans(edl, ctx),
    ...edl.graphics.filter((g) => !isClaude(g)).map((g) => ({ ...g, what: describe(g) })),
  ].sort((a, b) => a.fromFrame - b.fromFrame);
  return {
    words: lines.join("\n"),
    moments: findMoments(words, dominantLanguage(ctx.analysis.transcripts), fps).filter(
      (m) => m.wordFrom >= fromWord && m.wordFrom < end,
    ),
    busy: busy.map((b) => ({ fromS: b.fromFrame / fps, toS: b.toFrame / fps, what: b.what })),
    catalogue: catalogue(),
    limits: limits(ctx.profile, {
      seconds: edlDurationFrames(edl) / fps,
      facesKnown: (edl.video[0]?.clips ?? []).every((c) => ctx.analysis.subjects?.[c.source]),
    }),
  };
}

/** Whether sounds, music ducking or mix targets that an edit had are no longer there as they were. */
function soundsReplaced(before: Edl, after: Edl): boolean {
  if (before.audio.length === 0) return false;
  const settings = (e: Edl) => [
    JSON.stringify(e.output.audio),
    ...e.audio.flatMap((t) => t.clips.map(({ id: _, ...clip }) => JSON.stringify(clip))),
  ];
  const now = new Set(settings(after));
  return settings(before).some((x) => !now.has(x));
}

/**
 * Places the graphics asked for in an edit already planned, with their sounds, and saves it. They
 * replace those Claude asked for before (`claude-*`); the others stay, except the automatic ones
 * they cover. The same choices again give the same EDL. The audio pass makes the sound effects,
 * the ducking and the mix targets of the whole edit again.
 */
export async function applyMotion(
  edlPath: string,
  profile: StyleProfile | undefined,
  choices: readonly MotionChoice[],
  /** One of the `FONT_LOOKS` for the whole edit: captions, titles and animations. */
  look?: string,
): Promise<{
  edl: Edl;
  placed: number;
  refused: { index: number; reason: string }[];
  /** Sounds already in the edit were replaced. */
  soundsReplaced: boolean;
  /** What was asked of the graphics placed, by their id. */
  in3d: ReadonlyMap<string, In3d>;
}> {
  if (look !== undefined && !isFontLook(look)) {
    const names = FONT_LOOKS.map((l) => l.name).join(", ");
    throw new Error(tr(`unknown look « ${look} »: ${names}`, `look inconnu « ${look} » : ${names}`));
  }
  const planned = await forMotion(edlPath, profile);
  const ctx = look ? { ...planned.ctx, profile: withFontLook(planned.ctx.profile, look) } : planned.ctx;
  let before = planned.edl;
  if (look && !ctx.noMotion && ctx.presets) {
    const theme = fontLookTheme(look) as string;
    before = { ...before, output: { ...before.output, theme } };
    before = restyleCaptions(before, { ...ctx, presets: ctx.presets }, theme);
  }
  const theme = ctx.profile.graphics.motion.theme;
  if (!theme || ctx.noMotion) {
    const reason = theme
      ? tr("animations are off (CUTKILLER_NO_MOTION)", "les animations sont coupées (CUTKILLER_NO_MOTION)")
      : tr(
          `neither the edit nor the profile « ${ctx.profile.id} » has a theme`,
          `ni le montage ni le profil « ${ctx.profile.id} » n'ont de thème`,
        );
    const refused = choices.map((_, index) => ({ index, reason }));
    return { edl: before, placed: 0, refused, soundsReplaced: false, in3d: new Map() };
  }
  const place = (edl: Edl): { graphics: Graphic[]; diagnostics: Diagnostic[] } => {
    let taken = edl.graphics.filter((g) => !isClaude(g));
    // A choice may take the place of an automatic graphic that kept an earlier one out: again
    // without it, so that the same choices, given again, find the same edit.
    for (;;) {
      const result = choreograph(edl, { ...ctx, motionChoices: choices }, [], taken);
      const left = result.graphics.filter((g) => !isClaude(g));
      if (ids(left) === ids(taken)) return result;
      taken = left;
    }
  };
  const { edl, diagnostics } = runPasses(
    before,
    [
      {
        id: "graphics",
        run(edl) {
          const result = place(edl);
          // Without anything new, an edit from before the themes keeps its look.
          const output = result.graphics.some(isOurs) ? { ...edl.output, theme } : edl.output;
          return {
            edl: withoutCovered({ ...edl, output, graphics: result.graphics }, ctx),
            diagnostics: result.diagnostics,
          };
        },
      },
      audioPass,
    ],
    ctx,
  );
  await writeEdl(edlPath, edl);
  const refused = diagnostics.flatMap((d) => {
    const index = /^motionChoices\.(\d+)$/.exec(d.path ?? "")?.[1];
    if (d.code !== "graphics.motion-refused" || index === undefined) return [];
    // Its number and model are the caller's to say.
    return [{ index: Number(index), reason: d.message.replace(/^.*? (not placed: |non posée : )/, "") }];
  });
  // Two choices that come to the same graphic: the second is not one more.
  const off = new Set(refused.map((r) => r.index));
  const given = new Set<string>();
  const in3d = new Map<string, In3d>();
  for (const [index, choice] of choices.entries()) {
    if (off.has(index)) continue;
    const others = withoutChoices(edl, { ...ctx, motionChoices: [choice] }, edl.graphics);
    const own = edl.graphics.filter((g) => !others.includes(g)).map((g) => g.id);
    if (own.length > 0 && own.every((id) => given.has(id)))
      refused.push({
        index,
        reason: tr("the same graphic as an earlier choice", "le même graphisme qu'un choix précédent"),
      });
    for (const id of own) {
      if (choice.in3d && !given.has(id)) in3d.set(id, choice.in3d);
      given.add(id);
    }
  }
  return {
    edl,
    placed: choices.length - refused.length,
    refused,
    soundsReplaced: soundsReplaced(before, edl),
    in3d,
  };
}

/**
 * `--ai`: one call to Claude with the brief of the edit just planned, its choices placed as
 * `place_motion` places them. Whatever goes wrong, the edit of the rules stays as it is.
 */
export async function directMotion(
  edlPath: string,
  profile: StyleProfile,
  planned: Edl,
  o: { client?: ClaudeLike; log?: (m: string) => void } = {},
): Promise<Edl> {
  const log = o.log ?? ((m: string) => console.error(`ℹ ${m}`));
  const theme = planned.output.theme ?? profile.graphics.motion.theme;
  // No words, nothing to illustrate.
  if (!theme || process.env.CUTKILLER_NO_MOTION === "1" || planned.captions.length === 0) return planned;
  const rules = await readFile(edlPath, "utf8");
  let look: string | undefined;
  try {
    const brief = await motionBrief(edlPath, profile);
    if (/^\[Cut here:/m.test(brief.words))
      log(
        tr(
          "[motion] a long edit: Claude only reads its first words",
          "[motion] montage long : Claude n'en lit que les premiers mots",
        ),
      );
    const choices = await claudeMotion(
      { ...brief, catalogue: catalogue({ files: false }) },
      {
        ...o,
        log,
        onLook: (name) => {
          // Not over the user's own.
          if (!profile.graphics.motion.themeChosen && fontLookTheme(name) !== theme) look = name;
        },
      },
    );
    if (!choices) return planned;
    let result = choices.length > 0 || look ? await applyMotion(edlPath, profile, choices, look) : undefined;
    for (const r of result?.refused ?? []) {
      const model = choices[r.index]?.content.model;
      log(tr(`[motion] ${model} refused: ${r.reason}`, `[motion] ${model} refusé : ${r.reason}`));
    }
    if (look && (!result || result.placed === 0)) {
      // Its look holds all the same.
      await writeFile(edlPath, rules);
      result = await applyMotion(edlPath, profile, [], look);
      log(tr(`[motion] look chosen by Claude: ${look}`, `[motion] look choisi par Claude : ${look}`));
      return result.edl;
    }
    if (!result || result.placed === 0) {
      // Placing none still goes over the edit again.
      await writeFile(edlPath, rules);
      log(
        tr(
          "[motion] none of Claude's animations to place; the rules' edit stays",
          "[motion] aucune animation de Claude à poser ; le montage des règles reste",
        ),
      );
      return planned;
    }
    log(
      tr(
        `[motion] ${result.placed} animation(s) chosen by Claude`,
        `[motion] ${result.placed} animation(s) choisie(s) par Claude`,
      ),
    );
    return result.edl;
  } catch (err) {
    await writeFile(edlPath, rules);
    const why = err instanceof Error ? err.message : String(err);
    log(
      tr(
        `[motion] Claude's animations could not be placed (${why}); the rules' edit stays`,
        `[motion] animations de Claude impossibles à poser (${why}) ; le montage des règles reste`,
      ),
    );
    return planned;
  }
}

/** The picture each frozen shot holds, as the render picks it, in the folder of the layers. */
async function freezeFrames(edl: Edl, baseDir: string, folder: string): Promise<Map<string, string>> {
  const stills = new Map<string, string>();
  for (const c of edl.video.flatMap((t) => t.clips)) {
    const source = edl.sources[c.source];
    if (!c.freeze || !source || source.still) continue;
    const file = join(folder, `${c.id}.png`);
    await mkdir(folder, { recursive: true });
    await ffmpeg([
      ...["-v", "error", "-ss", c.in.toFixed(6), ...mediaInput(confinePath(resolve(baseDir, source.path)))],
      ...["-vf", `fps=${edl.output.fps}:start_time=0:round=near`, "-frames:v", "1", "-y", file],
    ]);
    stills.set(c.id, file);
  }
  return stills;
}

export interface TimelineExport {
  /** Folder of the graphic clips, when some were written. */
  folder?: string;
  clips: number;
  /** Shots of the video tracks. */
  shots: number;
  /** Graphics left out or drawn with a reservation. */
  problems: string[];
}

/**
 * Writes the edit as a timeline (.xml: FCP7 XML, else OTIO), each graphic as a transparent clip
 * in `<out without extension>-calques/` unless `layers` is false.
 */
export async function exportTimeline(
  edlPath: string,
  out: string,
  o: { layers: boolean },
): Promise<TimelineExport> {
  const edl = await readEdl(edlPath);
  const baseDir = dirname(resolve(edlPath));
  const folder = resolve(`${out.slice(0, out.length - extname(out).length)}-calques`);
  const problems: string[] = [];
  const layers = o.layers
    ? await renderGraphicLayers(edl, { baseDir, outDir: folder, onProblem: (m) => problems.push(m) })
    : new Map<string, string>();
  const stills = await freezeFrames(edl, baseDir, folder);
  const opts = { baseDir, layers, stills };
  const xml = /\.xml$/i.test(out);
  problems.push(...leftOut(edl, xml ? "xml" : "otio"));
  await writeFile(out, xml ? toFcp7Xml(edl, opts) : toOtio(edl, opts));
  const shots = edl.video.reduce((n, t) => n + t.clips.length, 0);
  return { ...(layers.size > 0 && { folder }), clips: layers.size, shots, problems };
}

export async function doRender(edl: Edl, edlPath: string, out: string, draft: boolean, keepStems: boolean) {
  const target = draft
    ? { ...edl, output: { ...edl.output, video: { ...edl.output.video, preset: "veryfast" as const } } }
    : edl;
  let last = -1;
  const t0 = performance.now();
  const log = await render(target, {
    baseDir: dirname(resolve(edlPath)),
    outPath: out,
    keepStems,
    onProgress: (f, total) => {
      const pct = Math.floor((100 * f) / total);
      if (pct >= last + 10) {
        last = pct;
        process.stderr.write(tr(`\rrender ${pct} %`, `\rrendu ${pct} %`));
      }
    },
  });
  process.stderr.write(
    tr(
      `\rrender 100 % — ${log.frames} frames at ${log.renderFps.toFixed(1)} fps\n`,
      `\rrendu 100 % — ${log.frames} frames à ${log.renderFps.toFixed(1)} fps\n`,
    ),
  );
  // Sidecar subtitles (same cues as the burnt-in captions) for the platforms' own subtitle track.
  if (edl.captions.length > 0)
    await writeFile(`${out.replace(/\.[^./]+$/, "")}.srt`, toSrt(edl.captions, edl.output.fps));
  for (const w of log.warnings) console.error(`⚠ ${w}`);
  timing("render", t0);
  return log;
}

export async function check(
  video: string,
  profile: StyleProfile,
  edlPath: string | undefined,
  opts: { json?: string; md?: string; truth?: string },
) {
  const edl = edlPath ? await readEdl(edlPath) : undefined;
  const analysis = edlPath ? await readAnalysis(edlPath) : undefined;
  // Without the dialogue stem, word timings are measured on the mix: music and
  // effects under the voice make the aligner place words late (false sync errors).
  if (edl && !existsSync(`${video}.voice.wav`) && edl.audio.some((t) => t.clips.length > 0))
    console.warn(
      tr(
        `⚠ ${video}.voice.wav not found: caption sync and fillers are measured on the mix with music, less reliable. Render with this version (stems are kept) and check again.`,
        `⚠ ${video}.voice.wav introuvable : synchro des sous-titres et hésitations mesurées sur le mix avec musique, moins fiable. Refaites le rendu avec cette version (les pistes séparées sont gardées) puis vérifiez.`,
      ),
    );
  const t0 = performance.now();
  const report = await qualityCheck({
    video,
    profile,
    ...(edl ? { edl, edlPath, baseDir: dirname(resolve(edlPath as string)) } : {}),
    ...(analysis ? { analysis } : {}),
    ...(opts.truth ? { truth: parseLabels(await readFile(opts.truth, "utf8")) } : {}),
  });
  timing("quality check", t0);
  const md = reportMarkdown(report);
  if (opts.json) await writeFile(opts.json, `${JSON.stringify(report, null, 2)}\n`);
  if (opts.md) await writeFile(opts.md, md);
  console.log(md);
  return report;
}
