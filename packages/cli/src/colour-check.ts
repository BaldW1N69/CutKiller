/** `cutkiller colour-check graded.mp4 --against original.mp4`: the graded film as it was written, each fault on its own. */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  type CheckedShot,
  type ColourIssue,
  type Corrections,
  checkColour,
  correctColour,
  type Mark,
} from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { done, PlanSchema } from "./colour-correct";
import { type Creative, looksOf, writeLooks } from "./colour-look";
import { type Finding, heading, inlined, page, sheetKey, tags } from "./colour-report";

/** Times the faulty shots are redone before it is left to someone. */
const ROUNDS = 2;

/** What someone saw on the picture: `ok`, or what is wrong with a shot. */
export interface Eye {
  verdict: "ok" | "to_change";
  notes: { shot_id: string | null; text: string }[];
}

/** `ok`, or `2: sky too green`. */
export function eyeOf(said: readonly string[] | undefined): Eye | undefined {
  if (!said?.length) return undefined;
  if (said.length === 1 && said[0]?.trim().toLowerCase() === "ok") return { verdict: "ok", notes: [] };
  return {
    verdict: "to_change",
    notes: said.map((one) => {
      const [, shot, text] = /^\s*(\d+)\s*:\s*(.+)$/s.exec(one) ?? [];
      return shot && text
        ? { shot_id: `shot_${shot.padStart(3, "0")}`, text }
        : { shot_id: null, text: one.trim() };
    }),
  };
}

/** Figures alone never accept a film: without a fault, it is still to be looked at. */
export function checkVerdict(issues: readonly Pick<ColourIssue, "severity">[], eye: Eye | undefined) {
  if (issues.some((i) => i.severity === "high") || eye?.verdict === "to_change")
    return { status: "needs_revision", next_action: "targeted_revision" };
  return eye ? { status: "accepted", next_action: "none" } : { status: "to_look_at", next_action: "look" };
}

const n = (v: Mark["value"]) =>
  typeof v === "number"
    ? String(Number(v.toFixed(Math.abs(v) < 1 ? 2 : 1))).replace(".", tr(".", ","))
    : String(v);
const pct = (v: Mark["value"]) => `${n(Number(v) * 100)} %`;

type Say = (m: Mark, spoilt: boolean) => string;
const APART: Record<string, () => string> = {
  exposure: () => tr("brightness", "lumière"),
  colour: () => tr("tint", "teinte"),
  contrast: () => tr("contrast", "contraste"),
  saturation: () => tr("colours", "couleurs"),
};
/** Each fault in words; `spoilt`: the grade made it, or a delivery fault. */
const SAID: Record<string, Say> = {
  exposure: (m) =>
    m.what === "moved"
      ? Number(m.value) < 0
        ? tr(`darkened by the grade: ${n(m.value)} stops`, `assombri par l'étalonnage : ${n(m.value)} diaph.`)
        : tr(
            `brightened by the grade: +${n(m.value)} stops`,
            `éclairci par l'étalonnage : +${n(m.value)} diaph.`,
          )
      : Number(m.value) > 0
        ? tr(`exposure off by ${n(m.value)} stops`, `exposition à reprendre de ${n(m.value)} diaph.`)
        : tr("very dark, or burnt and dark at once", "très sombre, ou brûlé et sombre à la fois"),
  highlight_clipping: (m, spoilt) =>
    spoilt
      ? tr(`whites burnt by the grade: ${pct(m.value)}`, `blancs brûlés par l'étalonnage : ${pct(m.value)}`)
      : tr(`whites burnt: ${pct(m.value)}`, `blancs brûlés : ${pct(m.value)}`),
  shadow_clipping: (m, spoilt) =>
    spoilt
      ? tr(`blacks filled by the grade: ${pct(m.value)}`, `noirs bouchés par l'étalonnage : ${pct(m.value)}`)
      : tr(`blacks filled: ${pct(m.value)}`, `noirs bouchés : ${pct(m.value)}`),
  white_balance: (_, spoilt) =>
    spoilt
      ? tr("colour cast", "dominante de couleur")
      : tr("tinted light: wanted?", "lumière teintée : voulue ?"),
  skin_tones: (_, spoilt) =>
    spoilt
      ? tr("the skin is no longer natural", "la peau n'est plus naturelle")
      : tr("the skin: to be looked at", "la peau : à regarder"),
  saturation: () => tr("colours too strong, or gone", "couleurs trop fortes, ou perdues"),
  contrast: () => tr("washed out: contrast lost", "délavé : contraste perdu"),
  consistency: (m) => {
    const [what, to] = [APART[m.what ?? ""]?.() ?? "", Number(m.reference?.replace(/\D/g, "") ?? 0)];
    return tr(
      `${what} unlike shot ${to}, which looks like the same scene`,
      `${what} : loin du plan ${to}, qui semble de la même scène`,
    );
  },
  temporal_stability: () => tr("the light flickers", "la lumière scintille"),
  fidelity: () =>
    tr("the file is not what was decided", "l'image du fichier n'est pas celle qui était décidée"),
  detail: (m) =>
    tr(
      `detail lost in the export: ${pct(m.value)} left`,
      `détail perdu à l'export : il en reste ${pct(m.value)}`,
    ),
  banding: () => tr("steps in the gradients", "des marches dans les dégradés"),
  colour_tags: (m) => tr(`colour tags: ${m.value}`, `étiquettes de couleur : ${m.value}`),
  range: () =>
    tr("full range: too contrasted on some players", "plage complète : trop contrasté sur certains lecteurs"),
  pixels: (m) => tr(`${m.value}: not read everywhere`, `${m.value} : pas lu partout`),
  size: (m) => tr(`size ${m.value} instead of ${m.limit}`, `taille ${m.value} au lieu de ${m.limit}`),
  fps: (m) => tr(`${n(m.value)} fps instead of ${n(m.limit)}`, `${n(m.value)} i/s au lieu de ${n(m.limit)}`),
  sound: () => tr("the sound is not the same file", "le son n'est plus le même"),
  duration: (m) => tr(`${n(m.value)} s instead of ${n(m.limit)}`, `${n(m.value)} s au lieu de ${n(m.limit)}`),
};

/** What a shot was redone for: the fault alone, its figures are gone. */
const FOR: Record<string, () => string> = {
  exposure: () => tr("exposure", "exposition"),
  highlight_clipping: () => tr("burnt whites", "blancs brûlés"),
  shadow_clipping: () => tr("filled blacks", "noirs bouchés"),
  white_balance: () => tr("colour cast", "dominante de couleur"),
  skin_tones: () => tr("skin", "peau"),
  saturation: () => tr("colours", "couleurs"),
  contrast: () => tr("contrast", "contraste"),
  consistency: () => tr("its scene", "accord avec sa scène"),
};

/** What answers for a fault, in words. */
export function advice(issue: ColourIssue): string {
  switch (issue.type) {
    case "detail":
    case "banding":
    case "temporal_stability":
    case "colour_tags":
    case "range":
    case "pixels":
      return tr("write the film again from the original", "réécrire le film depuis l'original");
    case "fidelity":
      return tr("write the film again with its plan", "réécrire le film avec son plan");
    case "size":
    case "fps":
    case "sound":
    case "duration":
      return tr("export with the settings of the original", "exporter avec les réglages de l'original");
    default: {
      const set = { ...NEUTRAL, ...issue.correction };
      const words = done(set).map((f) => f.text);
      return words.length > 0
        ? words.join(", ")
        : tr("redo the grade of this shot", "refaire l'étalonnage de ce plan");
    }
  }
}
const FAILED: Mark = { status: "fail", value: 0, limit: 0 };
const NEUTRAL: Corrections = {
  exposure: 0,
  temperature: 0,
  tint: 0,
  black_point: 0,
  white_point: 1,
  shadows: 0,
  contrast: 1,
  saturation: 1,
};

const inWords = (i: Mark & { type: string; severity: string }): Finding => ({
  level: i.severity === "high" ? "fix" : "look",
  text: SAID[i.type]?.(i, i.severity === "high") ?? i.type,
});

export interface Revision {
  shot_id: string;
  /** The faults it was redone for. */
  because: string[];
  corrections: Corrections;
}

export function checkPage(
  title: string,
  shots: readonly CheckedShot[],
  issues: readonly ColourIssue[],
  revised: readonly Revision[],
  eye: Eye | undefined,
): string {
  const file = issues.filter((i) => i.shot_id === null).map(inWords);
  const about = (id: string | null): Finding[] =>
    (eye?.notes ?? []).filter((o) => o.shot_id === id).map((o) => ({ level: "fix", text: o.text }));
  const whole = [...file, ...about(null)];
  const cards = shots.map((s, i) => {
    const own = issues.filter((o) => o.shot_id === s.shot_id);
    const again = revised.filter((r) => r.shot_id === s.shot_id);
    const said: Finding[] = [
      ...again.flatMap((r) => [
        {
          level: "done" as const,
          text: `${tr("redone", "repris")} : ${r.because.map((t) => FOR[t]?.() ?? SAID[t]?.(FAILED, true) ?? t).join(", ")}`,
        },
        ...done(r.corrections),
      ]),
      ...own.map(inWords),
      ...about(s.shot_id),
    ];
    if (said.length === 0) said.push({ level: "fine", text: tr("no fault measured", "aucun défaut mesuré") });
    const pictures = [s.scopes?.before, s.scopes?.after].flatMap((src) =>
      src ? [`<img src="${src}" alt="" style="margin-top:8px">`] : [],
    );
    return `<section>${heading(i, s)}\n${pictures.join("\n")}\n${tags(said)}</section>`;
  });
  if (whole.length > 0)
    cards.unshift(`<section><h2>${tr("The file", "Le fichier")}</h2>${tags(whole)}</section>`);
  return page(
    title,
    `${tr("Above: as filmed. Below: the graded film, read from its file. No fault measured is not a verdict: look at each shot.", "En haut : tel que filmé. En bas : le film étalonné, lu dans son fichier. Aucun défaut mesuré ne vaut pas accord : regarder chaque plan.")} ${sheetKey()}`,
    cards,
  );
}

/** Checks the film; with `fix`, redoes its faulty shots alone, and checks again. */
export async function colourCheckText(
  film: string,
  ask: {
    against?: string | undefined;
    plan?: string | undefined;
    out?: string | undefined;
    fix?: boolean | undefined;
    eye?: readonly string[] | undefined;
  },
): Promise<string> {
  const path = confinePath(film);
  const source = ask.against ? confinePath(ask.against) : undefined;
  if (source === path)
    throw new Error(tr("a film is not checked against itself", "un film ne se compare pas à lui-même"));
  if (ask.plan && !source)
    throw new Error(
      tr("--plan needs --against: the film before the grade", "--plan demande --against : le film d'avant"),
    );
  const eye = eyeOf(ask.eye);
  const base = resolve(
    ask.out ?? join(dirname(film), `${basename(film, extname(film))}-controle.html`),
  ).replace(/\.html?$/i, "");
  const plan = ask.plan
    ? PlanSchema.parse(JSON.parse(await readFile(confinePath(ask.plan), "utf8"))).shots
    : undefined;
  let given: Record<string, Record<string, number>> | undefined =
    plan && Object.fromEntries(plan.map((s) => [s.shot_id, s.corrections]));
  const creative: Record<string, Creative> = Object.fromEntries(
    (plan ?? []).flatMap((s) => (s.creative ? [[s.shot_id, s.creative]] : [])),
  );
  const scenes = Object.fromEntries(
    (plan ?? []).flatMap((s) =>
      s.match
        ? [[s.shot_id, { scene: s.match.scene, reference: s.match.reference === s.shot_id }] as const]
        : [],
    ),
  );
  const dir = await mkdtemp(join(tmpdir(), "cutkiller-check-"));
  try {
    await mkdir(dirname(base), { recursive: true });
    const looks = Object.keys(creative).length > 0 ? looksOf(await PresetRegistry.load()) : [];
    const cubes = async () => (looks.length > 0 ? await writeLooks(creative, looks, dir) : undefined);
    const look = async (at: string) => {
      const laid = await cubes();
      return checkColour({
        path: at,
        scopes: dir,
        ...(source ? { source } : {}),
        ...(given ? { given } : {}),
        ...(laid ? { looks: laid } : {}),
      });
    };
    let seen = await look(path);
    let at = path;
    const revised: Revision[] = [];
    const fixed = `${base}-repris${extname(film)}`;
    for (let round = 0; ask.fix && round < ROUNDS; round++) {
      const bad = seen.issues.filter((i) => i.severity === "high");
      if (bad.length === 0) break;
      // The file is at fault, not the settings: written again, no setting is touched.
      const only = [...new Set(bad.flatMap((i) => (i.shot_id && !ON_FILE.has(i.type) ? [i.shot_id] : [])))];
      const why = (id: string) => bad.filter((i) => i.shot_id === id).map((i) => i.type);
      // Its look is what moves it: half of it, then none.
      for (const id of only) {
        const c = creative[id];
        if (c?.look && c.strength > 0)
          creative[id] = { ...c, strength: round === 0 ? Number((c.strength / 2).toFixed(2)) : 0 };
      }
      // From the original when its plan is known; otherwise the film itself, so that the rest of its grade is kept.
      const from = source && given ? source : at;
      // What a file lost is not found again in that file.
      if (only.length === 0 && from === at) break;
      const kept = Object.fromEntries(Object.entries(given ?? {}).filter(([id]) => !only.includes(id)));
      const laid = await cubes();
      const next = `${base}-repris-${round}${extname(film)}`;
      const { shots } = await correctColour({
        path: from,
        out: next,
        only,
        given: kept,
        // As it was filmed, then with its scene only where its plan had matched them.
        ...(Object.keys(scenes).length > 0 ? { match: scenes } : {}),
        ...(laid ? { looks: laid } : {}),
      });
      if (round > 0) await rm(at, { force: true });
      at = next;
      if (given) given = Object.fromEntries(shots.map((s) => [s.shot_id, { ...s.corrections }]));
      for (const s of shots)
        if (only.includes(s.shot_id))
          revised.push({ shot_id: s.shot_id, because: why(s.shot_id), corrections: s.corrections });
      seen = await look(at);
    }
    if (at !== path) {
      await rename(at, fixed);
      at = fixed;
    }
    const shown = await Promise.all(
      seen.shots.map(async (s) => ({
        ...s,
        scopes: {
          after: await inlined(s.scopes?.after as string),
          ...(s.scopes?.before ? { before: await inlined(s.scopes.before) } : {}),
        },
      })),
    );
    await writeFile(`${base}.html`, checkPage(basename(at), shown, seen.issues, revised, eye));
    const verdict = checkVerdict(seen.issues, eye);
    const report = {
      version: 1,
      film: basename(at),
      ...(source ? { against: basename(source) } : {}),
      ...verdict,
      issues: seen.issues.map((i) => ({ ...i, recommendation: advice(i) })),
      output: seen.output,
      shots: seen.shots.map(({ scopes: _, seen: measures, ...s }) => ({
        ...s,
        measures,
        // This report is a plan too: `--plan` takes it.
        ...(given ? { corrections: given[s.shot_id] } : {}),
        ...(creative[s.shot_id] ? { creative: creative[s.shot_id] } : {}),
      })),
      ...(revised.length > 0 ? { revised } : {}),
      ...(eye ? { eye } : {}),
    };
    await writeFile(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
    const words = (severity: string) =>
      seen.issues
        .filter((i) => i.severity === severity)
        .map((i) => {
          const where = i.shot_id
            ? `${tr("shot", "plan")} ${Number(i.shot_id.replace(/\D/g, ""))}`
            : tr("file", "fichier");
          return `  ${where} : ${inWords(i).text} → ${advice(i)}`;
        });
    const [high, medium] = [words("high"), words("medium")];
    const again = [...new Set(revised.map((r) => Number(r.shot_id.replace(/\D/g, ""))))];
    return [
      {
        needs_revision: tr("To be revised", "À reprendre"),
        to_look_at: tr(
          "No serious fault measured: look at it, then --eye ok",
          "Aucun défaut grave mesuré : le regarder, puis --eye ok",
        ),
        accepted: tr("Accepted", "Accepté"),
      }[verdict.status],
      ...(again.length > 0
        ? [tr(`Redone: shots ${again.join(", ")}`, `Repris : plans ${again.join(", ")}`)]
        : []),
      ...(high.length > 0 ? [tr("Faults:", "Défauts :"), ...high] : []),
      ...(medium.length > 0 ? [tr("To look at:", "À regarder :"), ...medium] : []),
      ...(at !== path ? [at] : []),
      `${base}.html`,
    ].join("\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
    for (let round = 0; round < ROUNDS; round++) {
      const left = `${base}-repris-${round}${extname(film)}`;
      if (existsSync(left)) await rm(left, { force: true });
    }
  }
}

/** Faults of the file, not of the settings. */
const ON_FILE = new Set(["detail", "banding", "temporal_stability", "fidelity"]);
