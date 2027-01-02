/** `cutkiller colour-correct film.mp4 -o corrected.mp4`: the technical correction of each shot, and its proof. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { type CorrectedShot, type Corrections, correctColour } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { z } from "zod";
import { type Creative, CreativeSchema, looksOf, propose, writeLooks } from "./colour-look";
import { type Finding, findings, heading, inlined, measurable, page, sheetKey, tags } from "./colour-report";

/** What is read back of a plan: its settings alone, the rest was for reading. */
export const PlanSchema = z.object({
  shots: z.array(
    z.object({
      shot_id: z.string(),
      corrections: z.record(z.string(), z.number()),
      creative: CreativeSchema.optional(),
      match: z
        .object({ scene: z.string().min(1), reference: z.string(), base: z.record(z.string(), z.number()) })
        .optional(),
    }),
  ),
});

const signed = (v: number, digits = 1) =>
  `${v > 0 ? "+" : ""}${v.toFixed(digits).replace(".", tr(".", ","))}`;

/** What was done to a shot, in words. */
export function done(c: Corrections): Finding[] {
  const said: string[] = [];
  if (Math.abs(c.exposure) >= 0.05)
    said.push(tr(`exposure ${signed(c.exposure)} stops`, `exposition ${signed(c.exposure)} diaph.`));
  // Said by the way the picture goes: a green cast is taken off by going to magenta.
  if (Math.abs(c.temperature) >= 0.05)
    said.push(c.temperature > 0 ? tr("made warmer", "réchauffé") : tr("made cooler", "refroidi"));
  if (Math.abs(c.tint) >= 0.05)
    said.push(c.tint > 0 ? tr("green taken off", "vert retiré") : tr("magenta taken off", "magenta retiré"));
  if (c.black_point > 0.01 || c.white_point < 0.99)
    said.push(tr("veil lifted: black and white set", "voile retiré : noir et blanc posés"));
  if (c.shadows > 0.01) said.push(tr("shadows opened", "ombres éclaircies"));
  if (Math.abs(c.contrast - 1) > 0.01) said.push(tr(`contrast ×${c.contrast}`, `contraste ×${c.contrast}`));
  if (Math.abs(c.saturation - 1) > 0.01)
    said.push(tr(`colours ×${c.saturation}`, `couleurs ×${c.saturation}`));
  return said.map((text) => ({ level: "done", text }));
}

/** What the agent, or the person, still has to do. */
export function verdictOf(shots: readonly CorrectedShot[]) {
  const all = shots.flatMap((s) => [
    ...Object.values(s.quality_report),
    ...Object.values(s.look_report ?? {}),
  ]);
  return all.includes("fail")
    ? { status: "needs_revision", next_action: "targeted_revision" }
    : all.includes("warning")
      ? { status: "accepted", next_action: "look" }
      : { status: "accepted", next_action: "none" };
}

const SPOILT: Record<string, () => string> = {
  skin_tones: () => tr("the look moves the skin", "le look déplace la peau"),
  highlights: () => tr("the look burns the whites", "le look brûle les blancs"),
  shadows: () => tr("the look fills the blacks", "le look bouche les noirs"),
  legibility: () => tr("too dark to be read with this look", "trop sombre pour être lu avec ce look"),
};

/** The look laid on a shot, why, and what it spoils. */
export function lookSaid(c: Creative, report: CorrectedShot["look_report"]): Finding[] {
  if (c.look === null || c.strength === 0)
    return [{ level: "fine", text: tr("no look on this shot", "pas de look sur ce plan") }];
  const share = c.strength < 1 ? ` ${Math.round(c.strength * 100)} %` : "";
  return [
    { level: "done", text: `look ${c.look}${share}${c.why ? ` (${c.why})` : ""}` },
    ...Object.entries(report ?? {}).flatMap(([k, v]) =>
      v === "pass" ? [] : [{ level: "look" as const, text: SPOILT[k]?.() ?? k }],
    ),
  ];
}

/** Which scene a shot is of, and what was done for it to go with the others. */
export function matchSaid(s: Pick<CorrectedShot, "shot_id" | "match">, alone: boolean): Finding[] {
  const m = s.match;
  if (!m || alone) return [];
  const [scene, to] = [m.scene.replace(/_0*/, " "), m.reference.replace(/^shot_0*/, "")];
  if (m.reference === s.shot_id)
    return [
      {
        level: "fine",
        text: tr(`${scene}: the reference`, `${scene.replace("scene", "scène")} : référence`),
      },
    ];
  const text = m.moved
    ? tr(
        `${scene}: brought towards shot ${to}`,
        `${scene.replace("scene", "scène")} : rapproché du plan ${to}`,
      )
    : tr(`${scene}: left as it is`, `${scene.replace("scene", "scène")} : laissé tel quel`);
  return [{ level: m.moved ? "done" : "fine", text }];
}

export function beforeAfter(
  title: string,
  shots: readonly (CorrectedShot & { creative?: Creative | undefined })[],
): string {
  const cards = shots.map((s, i) => {
    const pictures = [s.scopes?.before, s.scopes?.after].flatMap((src) =>
      src ? [`<img src="${src}" alt="" style="margin-top:8px">`] : [],
    );
    const lost = s.after.exposure.status === "overexposed";
    const left = findings(s.after)
      .slice(lost ? 1 : 0)
      .filter((f) => f.level !== "fine");
    if (lost)
      left.unshift({
        level: "look",
        text: tr(
          "the burnt part is lost: keep the shot, or another take?",
          "la partie brûlée est perdue : garder ce plan, ou une autre prise ?",
        ),
      });
    const did = s.corrected
      ? done(s.corrections)
      : [{ level: "fine" as const, text: tr("not touched", "pas touché") }];
    const alone = shots.filter((o) => o.match?.scene === s.match?.scene).length < 2;
    const drawn = s.creative ? lookSaid(s.creative, s.look_report) : [];
    return `<section>${heading(i, s)}\n${tags(findings(s.before).filter((f) => f.level === "fix"))}${pictures.join("\n")}\n${tags([...matchSaid(s, alone), ...did, ...drawn, ...left])}</section>`;
  });
  return page(
    title,
    `${tr("Above: as filmed. Below: corrected, with its look if any; in green, what was done.", "En haut : tel que filmé. En bas : corrigé, avec son look s'il y en a un ; en vert, ce qui a été fait.")} ${sheetKey()}`,
    cards,
  );
}

/** Writes the film, the page to look at and the plan to change (`--plan`), side by side. */
export async function colourCorrectText(
  film: string,
  ask: {
    from?: string | undefined;
    out?: string | undefined;
    force?: boolean | undefined;
    plan?: string | undefined;
    look?: readonly string[] | undefined;
    match?: boolean | undefined;
  },
): Promise<string> {
  const { path, seen, space, pale } = await measurable(film, ask);
  const out = resolve(ask.out ?? `${basename(film, extname(film))}-corrige.mp4`);
  if (![".mp4", ".mov"].includes(extname(out).toLowerCase()))
    throw new Error(tr("the corrected film is a .mp4 or a .mov", "le film corrigé est un .mp4 ou un .mov"));
  if (out === resolve(film) || out === path)
    throw new Error(tr("the film itself is never written over", "la vidéo d'origine n'est jamais remplacée"));
  const asked = ask.plan
    ? PlanSchema.parse(JSON.parse(await readFile(confinePath(ask.plan), "utf8"))).shots
    : undefined;
  // Matched again, a shot starts from its own settings, not from those it was already brought to.
  const given =
    asked && Object.fromEntries(asked.map((s) => [s.shot_id, (ask.match && s.match?.base) || s.corrections]));
  const match = ask.match
    ? Object.fromEntries(
        (asked ?? []).flatMap((s) =>
          s.match
            ? [[s.shot_id, { scene: s.match.scene, reference: s.match.reference === s.shot_id }] as const]
            : [],
        ),
      )
    : undefined;
  if (ask.look && ask.look.length > 1)
    throw new Error(
      tr(
        "one look for the film; shot by shot, in the plan",
        "un look pour le film ; plan par plan, dans le fichier --plan",
      ),
    );
  const base = out.slice(0, out.length - extname(out).length);
  const dir = await mkdtemp(join(tmpdir(), "cutkiller-colour-"));
  try {
    await mkdir(dirname(out), { recursive: true });
    // The look is chosen on the corrected picture, so the shots are measured before anything is written.
    let creative: Record<string, Creative> | undefined;
    const looks = ask.look || asked?.some((s) => s.creative) ? looksOf(await PresetRegistry.load()) : [];
    if (ask.look) {
      const seen = await correctColour({ path, ...(given ? { given } : {}), ...(match ? { match } : {}) });
      const picked = propose(
        seen.shots.map((s) => s.after),
        looks,
        ask.look[0],
      );
      creative = Object.fromEntries(seen.shots.map((s, i) => [s.shot_id, picked[i] as Creative]));
    } else if (looks.length > 0)
      creative = Object.fromEntries(
        (asked ?? []).flatMap((s) => (s.creative ? [[s.shot_id, s.creative]] : [])),
      );
    const { operations, shots: measured } = await correctColour({
      path,
      out,
      scopes: dir,
      ...(given ? { given } : {}),
      ...(match ? { match } : {}),
      ...(creative ? { looks: await writeLooks(creative, looks, dir) } : {}),
    });
    const shots = measured.map((s) => (creative?.[s.shot_id] ? { ...s, creative: creative[s.shot_id] } : s));
    const shown = await Promise.all(
      shots.map(async (s) => ({
        ...s,
        scopes: {
          before: await inlined(s.scopes?.before as string),
          ...(s.scopes?.after ? { after: await inlined(s.scopes.after) } : {}),
        },
      })),
    );
    await writeFile(`${base}.html`, beforeAfter(basename(film), shown));
    const plan = {
      version: 1,
      project_id: basename(film),
      color_pipeline: {
        input_space: space,
        input: seen,
        working_space: "linear Rec.709",
        output_space: "Rec.709",
        output_gamma: 2.4,
      },
      operations,
      shots: shots.map(({ scopes: _, ...s }) => s),
      ...verdictOf(shots),
    };
    await writeFile(`${base}.json`, `${JSON.stringify(plan, null, 2)}\n`);
    const touched = shots.filter((s) => s.corrected).length;
    const look = shots.filter((s) =>
      Object.values({ ...s.quality_report, ...s.look_report }).some((v) => v !== "pass"),
    ).length;
    return `${tr(
      `${shots.length} shot(s): ${touched} corrected, ${look} to look at`,
      `${shots.length} plan(s) : ${touched} corrigé(s), ${look} à regarder`,
    )}\n${out}\n${base}.html\n${base}.json${pale}`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
