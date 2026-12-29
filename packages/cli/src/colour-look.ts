/**
 * The artistic side of `colour-correct --look`: which look suits each corrected shot, and how much of it.
 * What is written here is a proposal, made from the measures; the agent looks at the pictures and changes it.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ShotColour } from "@cutkiller/analyze";
import { type LookParams, LookParamsSchema, lookCube, sceneLook } from "@cutkiller/color";
import { tr } from "@cutkiller/core";
import type { LookScene, LookSheet, PresetRegistry } from "@cutkiller/style";
import { z } from "zod";

export const CreativeSchema = z.strictObject({
  /** A look of `presets/look/`; null: the shot stays as corrected. */
  look: z.string().nullable(),
  /** 0: as corrected; 1: the whole look. */
  strength: z.number().min(0).max(1).default(1),
  /** Settings of the look changed for this shot. */
  params: LookParamsSchema.partial().optional(),
  why: z.string().optional(),
  /** Other looks the measures allow, to choose from: only read. */
  options: z.array(z.string()).optional(),
});
export type Creative = z.infer<typeof CreativeSchema>;

export interface Look {
  name: string;
  params: Record<string, unknown>;
  sheet: LookSheet;
}

/** Too marked to be proposed, or with nothing to say: only when someone asks for them. */
const ON_DEMAND = new Set(["clean", "natural", "noir", "bleach-grit", "neon-80s", "high-key", "low-key"]);
/** Fits nearly any film: another has to do better to be proposed. */
const FIRST = "film-print";
const SAID: Record<LookScene, () => string> = {
  day: () => tr("day", "jour"),
  night: () => tr("night", "nuit"),
  dark: () => tr("dark", "sombre"),
  bright: () => tr("bright", "clair"),
  sunset: () => tr("low warm sun", "soleil bas"),
  people: () => tr("people", "personnes"),
  cool: () => tr("cool light", "lumière froide"),
  vivid: () => tr("vivid colours", "couleurs vives"),
};
const WARM = new Set(["red", "orange", "yellow"]);

export const looksOf = (registry: PresetRegistry): Look[] =>
  registry
    .all()
    .flatMap((p) =>
      p.kind === "look" && p.sheet ? [{ name: p.name, params: p.params, sheet: p.sheet }] : [],
    );

/** What the measures say is in the picture. */
export function scenesOf(shot: ShotColour): LookScene[] {
  const { exposure, white_balance: w, saturation, skin, levels } = shot;
  const middle = levels.p50 ?? 0.4;
  const night = exposure.status === "low_key";
  const warmShare = saturation.dominant.filter((d) => WARM.has(d.hue)).reduce((a, d) => a + d.share, 0);
  const scenes: LookScene[] = [night ? "night" : "day"];
  if (middle < 0.22) scenes.push("dark");
  if (middle > 0.6) scenes.push("bright");
  if (!night && w.status === "warm" && w.kind !== "none" && warmShare > 0.5) scenes.push("sunset");
  if (skin) scenes.push("people");
  if (w.status === "cool" && w.kind !== "none") scenes.push("cool");
  if (saturation.status === "vivid" || saturation.status === "excessive") scenes.push("vivid");
  return scenes;
}

const spoilt = (sheet: LookSheet, scenes: readonly LookScene[]) =>
  scenes.filter((s) => sheet.spoils.includes(s)).length;
export const suits = (sheet: LookSheet, scenes: readonly LookScene[]) =>
  scenes.filter((s) => sheet.suits.includes(s)).length - 2 * spoilt(sheet, scenes);

/** One look for the film, laid more lightly on the shots it does not suit; softer where contrast is already strong. */
export function propose(shots: readonly ShotColour[], looks: readonly Look[], asked = "auto"): Creative[] {
  const [name, share] = asked.split(":");
  const strength = share === undefined ? 1 : Number(share);
  if (!(strength >= 0 && strength <= 1))
    throw new Error(tr("--look name:0.6 — from 0 to 1", "--look nom:0.6 — de 0 à 1"));
  const seen = shots.map((s) => ({ shot: s, scenes: scenesOf(s) }));
  const offered = looks.filter((l) => !ON_DEMAND.has(l.name));
  const film = (l: Look) =>
    seen.reduce((sum, { shot, scenes }) => sum + (shot.to - shot.from) * suits(l.sheet, scenes), 0);
  const chosen =
    name === "auto"
      ? [...offered].sort(
          (a, b) => film(b) - film(a) || Number(b.name === FIRST) - Number(a.name === FIRST),
        )[0]
      : looks.find((l) => l.name === name);
  if (!chosen)
    throw new Error(
      tr(
        `unknown look « ${name} »: auto, ${looks.map((l) => l.name).join(", ")}`,
        `look inconnu « ${name} » : auto, ${looks.map((l) => l.name).join(", ")}`,
      ),
    );
  const own = LookParamsSchema.parse(chosen.params);
  return seen.map(({ shot, scenes }) => {
    const against = spoilt(chosen.sheet, scenes);
    const strong = shot.contrast.status === "strong";
    return {
      look: chosen.name,
      strength: Number((strength * (against ? 0.5 : 1)).toFixed(2)),
      ...(strong && own.contrast > 0 ? { params: { contrast: Number((own.contrast / 2).toFixed(3)) } } : {}),
      why: [
        scenes.map((s) => SAID[s]()).join(", "),
        ...(against ? [tr("does not suit it: half as strong", "ne lui va pas : moitié moins fort")] : []),
        ...(strong
          ? [tr("already contrasted: half the curve", "déjà contrasté : courbe réduite de moitié")]
          : []),
      ].join(" ; "),
      options: [...offered]
        .sort((a, b) => suits(b.sheet, scenes) - suits(a.sheet, scenes) || a.name.localeCompare(b.name))
        .slice(0, 4)
        .map((l) => l.name),
    };
  });
}

/** The look of a shot, at its strength. */
export function creativeLook(c: Creative, looks: readonly Look[]): LookParams | undefined {
  if (c.look === null || c.strength === 0) return undefined;
  const found = looks.find((l) => l.name === c.look);
  if (!found) throw new Error(tr(`unknown look « ${c.look} »`, `look inconnu « ${c.look} »`));
  return sceneLook(LookParamsSchema.parse({ ...found.params, ...c.params }));
}

/** Writes the `.cube` of each shot that takes a look; a shot without one is not in the answer. */
export async function writeLooks(
  creative: Readonly<Record<string, Creative>>,
  looks: readonly Look[],
  dir: string,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const made = new Map<string, string>();
  for (const [shot, c] of Object.entries(creative)) {
    const params = creativeLook(c, looks);
    if (!params) continue;
    const key = JSON.stringify([params, c.strength]);
    let path = made.get(key);
    if (!path) {
      path = join(dir, `creative-${made.size}.cube`);
      await writeFile(path, lookCube(params, c.look ?? "", c.strength));
      made.set(key, path);
    }
    out[shot] = path;
  }
  return out;
}
