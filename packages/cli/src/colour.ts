/** `cutkiller colour film.mp4`: where its colour comes from, and the same film in Rec.709 when asked. */
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { COLOUR_SPACES, type ColourOf, colourOf, toRec709 } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";

/** What to convert from, or why nothing is converted: never a film that is already in Rec.709. */
export function sourceSpace(seen: ColourOf, given: string | undefined, force = false): string {
  if (given && !(COLOUR_SPACES as readonly string[]).includes(given))
    throw new Error(
      tr(
        `unknown colour space « ${given} » (${COLOUR_SPACES.join(", ")})`,
        `espace de couleur inconnu « ${given} » (${COLOUR_SPACES.join(", ")})`,
      ),
    );
  if (seen.made)
    throw new Error(
      tr("this film was already brought to Rec.709 here", "cette vidéo a déjà été ramenée en Rec.709 ici"),
    );
  if (seen.space !== "rec709") {
    if (given && given !== seen.space && !force)
      throw new Error(
        tr(
          `the file says ${seen.space}, not ${given} (--force to go on)`,
          `le fichier dit ${seen.space}, pas ${given} (--force pour passer outre)`,
        ),
      );
    return given ?? seen.space;
  }
  if (!given)
    throw new Error(
      seen.flat
        ? tr(
            "this film is pale: if it was shot in log, give its profile (« --from slog3 »); if not, it is ready",
            "cette vidéo est pâle : si elle est filmée en log, donner son profil (« --from slog3 ») ; sinon, elle est prête",
          )
        : tr(
            "this film is already in Rec.709: nothing to convert",
            "cette vidéo est déjà en Rec.709 : rien à convertir",
          ),
    );
  if (!seen.flat && !force)
    throw new Error(
      tr(
        `this film has the blacks and whites of Rec.709: ${given} would spoil it (--force to go on)`,
        `cette vidéo a les noirs et les blancs du Rec.709 : ${given} l'abîmerait (--force pour passer outre)`,
      ),
    );
  return given;
}

function told(seen: ColourOf): string {
  const what =
    seen.space !== "rec709"
      ? tr(
          `HDR ${seen.space.toUpperCase()}, written in the file`,
          `HDR ${seen.space.toUpperCase()}, écrit dans le fichier`,
        )
      : seen.flat
        ? tr(
            "log, or a soft light: no file tells, to be confirmed",
            "log ou lumière très douce : le fichier ne le dit pas, à confirmer",
          )
        : seen.sure
          ? tr("Rec.709, written in the file", "Rec.709, écrit dans le fichier")
          : tr("Rec.709 supposed: the file says nothing", "Rec.709 supposé : le fichier ne dit rien");
  return `${what} (${seen.bits} bits, ${seen.primaries}, ${seen.transfer}, ${seen.range})`;
}

export async function colourText(
  film: string,
  ask: { from?: string | undefined; out?: string | undefined; force?: boolean | undefined },
): Promise<string> {
  const path = confinePath(film);
  const seen = await colourOf(path);
  if (!ask.out) return told(seen);
  const space = sourceSpace(seen, ask.from, ask.force);
  const made = await toRec709(path, space, resolve(".cache/colour"));
  const out = resolve(ask.out);
  await mkdir(dirname(out), { recursive: true });
  await copyFile(made, out);
  await copyFile(made.replace(/\.mov$/, ".cube"), `${out.slice(0, out.length - extname(out).length)}.cube`);
  return `${told(seen)}\n${space} → Rec.709 : ${out}`;
}
