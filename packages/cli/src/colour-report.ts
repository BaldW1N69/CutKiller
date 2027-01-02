/** `cutkiller colour-report film.mp4 -o report.html`: what each shot measures, in words, figures and scopes. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { colourOf, colourReport, type ShotColour, toRec709 } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import { sourceSpace } from "./colour";

export interface Finding {
  /** `fix`: a fault; `look`: only an eye can tell; `fine`: said for the record; `done`: corrected. */
  level: "fix" | "look" | "fine" | "done";
  text: string;
}

const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)} %`;
const sure = (v: number) => tr(`${Math.round(v * 100)} % sure`, `sûr à ${Math.round(v * 100)} %`);

function exposureOf(shot: ShotColour): Finding {
  const e = shot.exposure;
  const stops = e.recommendation.exposure_compensation;
  const by = `${stops > 0 ? "+" : ""}${stops.toFixed(1).replace(".", tr(".", ","))}`;
  switch (e.status) {
    case "underexposed":
      return {
        level: "fix",
        text: tr(
          `underexposed: ${by} stops (${sure(e.confidence)})`,
          `sous-exposé : ${by} diaph. (${sure(e.confidence)})`,
        ),
      };
    case "overexposed":
      return {
        level: "fix",
        text: tr(
          `overexposed: ${by} stops, ${pct(e.highlight_clipping)} of the picture burnt for good`,
          `surexposé : ${by} diaph., ${pct(e.highlight_clipping)} de l'image brûlée, irrécupérable`,
        ),
      };
    case "high_contrast":
      return {
        level: "look",
        text: tr(
          `burnt and dark at once (${pct(e.highlight_clipping)} burnt): window or lamp, choose which to keep`,
          `brûlé et sombre à la fois (${pct(e.highlight_clipping)} brûlé) : fenêtre ou lampe, choisir quoi garder`,
        ),
      };
    case "low_key":
      if (shot.levels.p95 !== undefined && shot.levels.p95 < 0.25)
        return {
          level: "look",
          text: tr(
            "very dark around its lights: on purpose?",
            "très sombre autour de ses lumières : voulu ?",
          ),
        };
      return {
        level: "fine",
        text: tr("dark on purpose: lights are in place", "sombre voulu : les lumières sont en place"),
      };
    case "high_key":
      return {
        level: "fine",
        text: tr("very bright, nothing serious lost", "très clair, rien de grave perdu"),
      };
    default:
      return { level: "fine", text: tr("exposure in place", "exposition en place") };
  }
}

const CAST: Record<ShotColour["white_balance"]["status"], () => string> = {
  neutral: () => tr("neutral", "neutre"),
  warm: () => tr("warm", "chaude"),
  cool: () => tr("cool", "froide"),
  green: () => tr("green", "verte"),
  magenta: () => tr("magenta", "magenta"),
};

function balanceOf({ white_balance: w }: ShotColour): Finding {
  const cast = CAST[w.status]();
  switch (w.kind) {
    case "none":
      return { level: "fine", text: tr("greys are grey", "les gris sont gris") };
    case "accidental":
      return {
        level: "fix",
        text: tr(
          `${cast} cast to correct (${sure(w.confidence)})`,
          `dominante ${cast} à corriger (${sure(w.confidence)})`,
        ),
      };
    case "natural":
      return {
        level: "fine",
        text: tr(`${cast} light of the place: keep it`, `lumière ${cast} du lieu : à garder`),
      };
    case "artistic":
      return {
        level: "fine",
        text: tr(
          "shadows and highlights of opposite colours: a look, keep it",
          "ombres et lumières de couleurs opposées : un style, à garder",
        ),
      };
    default:
      return {
        level: "look",
        text: tr(
          `${cast} light: the place or the camera? To be looked at`,
          `lumière ${cast} : le lieu ou la caméra ? À regarder`,
        ),
      };
  }
}

/** What there is to say of a shot, exposure and white balance first, then only what stands out. */
export function findings(shot: ShotColour): Finding[] {
  const said = [exposureOf(shot), balanceOf(shot)];
  const { saturation, contrast, skin, stability } = shot;
  const say = (level: Finding["level"], en: string, fr: string) => said.push({ level, text: tr(en, fr) });
  if (saturation.status === "excessive")
    say(
      "look",
      `colours at their limit on ${pct(saturation.colour_clipping)} of the picture`,
      `couleurs à leur limite sur ${pct(saturation.colour_clipping)} de l'image`,
    );
  if (saturation.status === "muted") say("fine", "few colours", "peu de couleurs");
  if (saturation.status === "black_and_white") say("fine", "black and white", "noir et blanc");
  if (contrast.status === "flat" && !["underexposed", "low_key"].includes(shot.exposure.status))
    say("look", "little contrast", "peu de contraste");
  if (skin?.clipping && skin.clipping > 0.05)
    say(
      "fix",
      `skin burnt on ${pct(skin.clipping)} of the face`,
      `peau brûlée sur ${pct(skin.clipping)} du visage`,
    );
  if (skin?.backlit) say("look", "face against the light", "visage à contre-jour");
  if (stability.status === "flicker") say("look", "the light flickers", "la lumière scintille");
  if (stability.status === "light_change")
    say("look", "the light changes within the shot", "la lumière change dans le plan");
  return said;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export const tags = (said: readonly Finding[]): string =>
  `<ul>${said.map((f) => `<li class="${f.level}">${escaped(f.text)}</li>`).join("")}</ul>`;

export const heading = (i: number, shot: { from: number; to: number }): string =>
  `<h2>${i + 1} <small>${clock(shot.from)} – ${clock(shot.to)}</small></h2>`;

export const sheetKey = (): string =>
  tr(
    "Picture · lost zones (red: burnt white, blue: blocked black) · red, green, blue levels · colours (between the two lines: skin). Red: to correct. Yellow: to look at.",
    "Image · zones perdues (rouge : blanc brûlé, bleu : noir bouché) · niveaux rouge, vert, bleu · couleurs (entre les deux traits : la peau). Rouge : à corriger. Jaune : à regarder.",
  );

/** One page, its pictures inside. The ground is a neutral grey: a tinted one fools the eye. */
export function page(title: string, key: string, cards: readonly string[]): string {
  return `<!doctype html><html lang="${tr("en", "fr")}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escaped(title)}</title><style>
body{margin:0 auto;padding:24px;max-width:1240px;background:#262626;color:#eee;font:16px/1.45 system-ui,sans-serif}
h1{font-size:26px;font-weight:600;margin:0 0 4px}h2{font-size:19px;margin:0 0 10px}small{color:#aaa;font-weight:400;margin-left:8px}
.key{color:#bbb;margin:0 0 20px}section{background:#1c1c1c;border-radius:10px;padding:16px;margin:0 0 16px}
img{width:100%;border-radius:4px;display:block}ul{list-style:none;display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:12px 0}
li{padding:4px 12px;border-radius:16px;background:#333}li.fix{background:#a3322b}li.look{background:#80601a}li.done{background:#2b6b41}
dl{display:flex;flex-wrap:wrap;gap:6px 26px;margin:0;color:#bbb;font-size:14px}dt,dd{display:inline;margin:0}dd{color:#fff;margin-left:6px}
</style><h1>${escaped(title)}</h1><p class="key">${key}</p>
${cards.join("\n")}</html>\n`;
}

export function reportPage(title: string, shots: readonly ShotColour[], sheets: readonly string[]): string {
  const cards = shots.map((shot, i) => {
    const { exposure: e, white_balance: w, saturation: c, contrast } = shot;
    const figures = [
      [tr("white lost", "blanc perdu"), pct(e.highlight_clipping)],
      [tr("black lost", "noir perdu"), pct(e.shadow_clipping)],
      [tr("warm/cool", "chaud/froid"), String(Math.round(w.temperature) || 0)],
      [tr("magenta/green", "magenta/vert"), String(Math.round(w.tint) || 0)],
      [tr("colour", "couleur"), c.mean_chroma.toFixed(0)],
      [tr("range", "étendue"), `${contrast.dynamic_range_stops.toFixed(0)} ${tr("stops", "diaph.")}`],
    ]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
      .join("");
    return `<section>${heading(i, shot)}
<img src="${sheets[i]}" alt="">
${tags(findings(shot))}<dl>${figures}</dl></section>`;
  });
  return page(title, sheetKey(), cards);
}

export const inlined = async (sheet: string): Promise<string> =>
  `data:image/jpeg;base64,${(await readFile(sheet)).toString("base64")}`;

/** The film to measure: figures mean nothing on a log or HDR picture, brought to Rec.709 first. */
export async function measurable(
  film: string,
  ask: { from?: string | undefined; force?: boolean | undefined },
) {
  const path = confinePath(film);
  const seen = await colourOf(path);
  const converted = ask.from !== undefined || seen.space !== "rec709";
  const pale =
    seen.flat && !converted
      ? tr(
          "\nPale picture: if it is log, start again with « --from slog3 »",
          "\nImage pâle : si c'est du log, recommencer avec « --from slog3 »",
        )
      : "";
  if (!converted) return { path, seen, space: "rec709", pale };
  const space = sourceSpace(seen, ask.from, ask.force);
  return { path: await toRec709(path, space, resolve(".cache/colour")), seen, space, pale };
}

/** Writes the page, and the figures next to it (`.json`); says what was found in a few lines. */
export async function colourReportText(
  film: string,
  ask: { from?: string | undefined; out?: string | undefined; force?: boolean | undefined },
): Promise<string> {
  const { path, seen, pale } = await measurable(film, ask);
  const out = resolve(ask.out ?? "couleur.html");
  const dir = await mkdtemp(join(tmpdir(), "cutkiller-colour-"));
  try {
    const { shots } = await colourReport(path, dir);
    const sheets = await Promise.all(shots.map((s) => inlined(s.scopes as string)));
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, reportPage(basename(film), shots, sheets));
    const figures = {
      version: 1,
      source: basename(film),
      input: seen,
      shots: shots.map(({ scopes: _, ...s }) => s),
    };
    await writeFile(out.replace(/(\.html?)?$/i, ".json"), `${JSON.stringify(figures, null, 2)}\n`);
    const of = (level: Finding["level"]) =>
      shots.filter((s) => findings(s).some((f) => f.level === level)).length;
    return `${tr(
      `${shots.length} shot(s): ${of("fix")} to correct, ${of("look")} to look at`,
      `${shots.length} plan(s) : ${of("fix")} à corriger, ${of("look")} à regarder`,
    )}\n${out}${pale}`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
