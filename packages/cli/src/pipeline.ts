import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { analyzeSources, runWorker } from "@cutkiller/analyze";
import { audioPass } from "@cutkiller/audio";
import { captionsPass, toSrt } from "@cutkiller/captions";
import { colorPass } from "@cutkiller/color";
import {
  type Analysis,
  type Diagnostic,
  dominantLanguage,
  type Edl,
  type Illustration,
  lexicon,
  localizeProfile,
  parseEdl,
  runPasses,
  type StyleProfile,
  tr,
} from "@cutkiller/core";
import { assembleEdl, brollPass, cutPass, outputFps } from "@cutkiller/cut";
import {
  applySelection,
  cleanupRanges,
  coldOpenPick,
  type Range,
  sentences,
  toRanges,
} from "@cutkiller/editorial";
import { graphicsPass, motionPass } from "@cutkiller/motion";
import { parseLabels, qualityCheck, reportMarkdown } from "@cutkiller/qa";
import { reframePass, screenZoomPass } from "@cutkiller/reframe";
import { render } from "@cutkiller/render";
import { PresetRegistry } from "@cutkiller/style";
import { illustrate } from "./illustrate";

export const PASSES = [
  cutPass,
  brollPass,
  reframePass,
  screenZoomPass,
  colorPass,
  motionPass,
  captionsPass,
  graphicsPass,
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

export async function readEdl(path: string): Promise<Edl> {
  const result = parseEdl(JSON.parse(await readFile(path, "utf8")));
  printDiagnostics(result.diagnostics);
  if (!result.ok) throw new Error(tr(`invalid EDL: ${path}`, `EDL invalide : ${path}`));
  return result.edl;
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
): Promise<Edl> {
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
  const full = assembleEdl(analysis, profile, { edlDir: dirname(resolve(edlPath)) });
  const cleaned = ranges && ranges.length > 0 ? undefined : cleanup(full, analysis, profile, spoken);
  const selection =
    ranges && ranges.length > 0 ? ranges : (coldOpen(full, analysis, profile, spoken, cleaned) ?? cleaned);
  const illustrations = await keywordPictures(analysis, profile, edlDir, selection, spoken);
  const tPlan = performance.now();
  const assembled = selection && selection.length > 0 ? applySelection(full, selection) : full;
  const { edl, diagnostics } = runPasses(assembled, PASSES, {
    analysis,
    profile,
    presets: await PresetRegistry.load(),
    illustrations,
  });
  printDiagnostics(diagnostics);
  timing("planning", tPlan);
  await mkdir(dirname(resolve(edlPath)), { recursive: true });
  await writeFile(
    edlPath,
    `${JSON.stringify({ $schema: "https://cutkiller.dev/schema/edl-1.schema.json", ...edl }, null, 2)}\n`,
  );
  return edl;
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
    look: (images, terms) => runWorker("look", { images, terms }),
    translate: (texts) => runWorker<string[][]>("translate", { texts, language }),
    videos: g.images.videos ? Math.ceil(max / 2) : 0,
    videoS: g.images.videoS,
    wide: profile.format.width > profile.format.height,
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
