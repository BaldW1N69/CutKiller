/**
 * `cutkiller shorts`: one long recording → N vertical Shorts, chosen by the
 * editorial director (offline heuristic, or Claude with --ai), each edited,
 * rendered and scored, then ranked in shorts.md.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { analyzeSources } from "@cutkiller/analyze";
import { dominantLanguage, type StyleProfile, tr } from "@cutkiller/core";
import {
  claudeShorts,
  hasAnthropicCredentials,
  heuristicCutdown,
  heuristicShorts,
  type Range,
  type ShortPlan,
  sentences,
} from "@cutkiller/editorial";
import type { Report } from "@cutkiller/qa";
import { check, doRender, plan } from "./pipeline";

export interface ShortsRun {
  dir: string;
  count: number;
  minS: number;
  maxS: number;
  ai: boolean;
  draft: boolean;
  language?: string;
  /** false: stop at the EDLs, to choose their animations before rendering (default true). */
  render?: boolean;
}

export interface ShortResult {
  rank: number;
  plan: ShortPlan;
  edl: string;
  /** Absent when nothing was rendered. */
  rendered?: { video: string; report: Report };
}

export async function makeShorts(
  inputs: string[],
  profile: StyleProfile,
  run: ShortsRun,
): Promise<ShortResult[]> {
  const log = (m: string) => console.error(`… ${m}`);
  const analysis = await analyzeSources(inputs, {
    deep: true,
    log,
    ...(run.language ? { language: run.language } : {}),
  });
  const all = sentences(analysis.transcripts ?? {});
  if (all.length === 0)
    throw new Error(tr("shorts: no speech found in the inputs", "shorts : aucune parole dans les entrées"));
  const language = dominantLanguage(analysis.transcripts);
  const opts = { count: run.count, minS: run.minS, maxS: run.maxS, ...(language ? { language } : {}) };
  if (!run.ai && hasAnthropicCredentials())
    console.error(
      tr(
        "ℹ [editorial] Anthropic credentials found: add --ai to let Claude choose the clips",
        "ℹ [editorial] identifiants Anthropic trouvés : ajoutez --ai pour que Claude choisisse les extraits",
      ),
    );
  const plans = run.ai
    ? await claudeShorts(all, { ...opts, log: (m) => console.error(`⚠ ${m}`) })
    : heuristicShorts(all, opts);
  if (plans.length === 0)
    throw new Error(
      tr(
        `shorts: no passage of ${run.minS}–${run.maxS} s found; try --min/--max`,
        `shorts : aucun passage de ${run.minS} à ${run.maxS} s ; essayez --min/--max`,
      ),
    );
  console.error(`ℹ [editorial] ${plans.length} short(s), planner ${plans[0]?.planner}`);
  const results: ShortResult[] = [];
  for (const [i, p] of plans.entries()) {
    const dir = join(run.dir, `short-${String(i + 1).padStart(2, "0")}`);
    await mkdir(dir, { recursive: true });
    console.error(`▶ ${i + 1}/${plans.length} « ${p.title} » (${p.durationS} s)`);
    const edlPath = join(dir, "edit.edl.json");
    const video = join(dir, "final.mp4");
    const edl = await plan(inputs, profile, edlPath, true, [], run.language, p.ranges, run.ai);
    if (run.render === false) {
      results.push({ rank: i + 1, plan: p, edl: edlPath });
      continue;
    }
    await doRender(edl, edlPath, video, run.draft, true);
    const report = await check(video, profile, edlPath, {
      json: join(dir, "quality.json"),
      md: join(dir, "quality.md"),
    });
    results.push({ rank: i + 1, plan: p, edl: edlPath, rendered: { video, report } });
  }
  await writeFile(
    join(run.dir, "shorts.json"),
    `${JSON.stringify(
      results.map(({ rendered, edl, ...r }) => ({
        ...r,
        ...(rendered ? { video: rendered.video, score: rendered.report.score } : { edl }),
      })),
      null,
      2,
    )}\n`,
  );
  await writeFile(join(run.dir, "shorts.md"), shortsMarkdown(results));
  return results;
}

export function shortsMarkdown(results: readonly ShortResult[]): string {
  const lines = [
    `# Shorts — ${results.length}`,
    "",
    "| # | Title | Duration | Hook | Retention | Clarity | Quality | File |",
    "|---|---|---|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.rank} | ${r.plan.title.replaceAll("|", "/")} | ${r.plan.durationS} s | ${r.plan.scores.hook} | ${r.plan.scores.retention} | ${r.plan.scores.clarity} | ${r.rendered ? `${r.rendered.report.score}/100` : "—"} | \`${r.rendered?.video ?? r.edl}\` |`,
    ),
    "",
    ...results.flatMap((r) => [
      `## ${r.rank}. ${r.plan.title}`,
      "",
      `> ${r.plan.hook}`,
      "",
      `${r.plan.why} (${r.plan.planner})`,
      "",
    ]),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * Ranges of a cut-down to `targetS` seconds (`auto --target 60`): the strongest
 * sentences, strongest hook first. With `ai`, Claude chooses them as one clip of
 * that length (offline fallback when unavailable).
 */
export async function cutdownRanges(
  inputs: string[],
  targetS: number,
  opts: { ai: boolean; language?: string },
): Promise<Range[]> {
  const analysis = await analyzeSources(inputs, {
    deep: true,
    log: (m) => console.error(`… ${m}`),
    ...(opts.language ? { language: opts.language } : {}),
  });
  const all = sentences(analysis.transcripts ?? {});
  const language = dominantLanguage(analysis.transcripts);
  const plan = opts.ai
    ? (
        await claudeShorts(all, {
          count: 1,
          minS: targetS * 0.8,
          maxS: targetS,
          ...(language ? { language } : {}),
          log: (m) => console.error(`⚠ ${m}`),
        })
      )[0]
    : heuristicCutdown(all, targetS, language ? { language } : {});
  if (!plan || plan.ranges.length === 0) return [];
  console.error(
    `ℹ [editorial] cut-down: ${plan.sentenceIds.length} sentence(s), ${plan.durationS} s of speech (${plan.planner})`,
  );
  return plan.ranges;
}
