import { dirname, resolve } from "node:path";
import { givenPalette, picturePalette, type Swatch } from "@cutkiller/color";
import { type Edl, type Palette, type PassContext, type StyleProfile, tr } from "@cutkiller/core";
import { confinePath, ffmpeg, mediaInput } from "@cutkiller/media";

/** Pictures looked at: enough for a few rushes, a second or two of work. */
const PICTURES = 12;
/** Their width (px): a badge on a jacket is still there. */
const WIDTH = 192;

/** Instants of the rushes, evenly spread over the edit. */
function instants(edl: Edl): { source: string; t: number }[] {
  const clips = edl.video[0]?.clips ?? [];
  const total = clips.reduce((sum, c) => sum + c.out - c.in, 0);
  return Array.from({ length: total > 0 ? PICTURES : 0 }, (_, i) => {
    let left = ((i + 0.5) / PICTURES) * total;
    const clip = clips.find((c) => {
      const length = c.out - c.in;
      if (left < length) return true;
      left -= length;
      return false;
    });
    return clip ? [{ source: clip.source, t: clip.in + left }] : [];
  }).flat();
}

/** The skin seen in a rush around an instant, that of its largest face. */
function skinAt(ctx: Pick<PassContext, "analysis">, source: string, t: number): Swatch["skin"] {
  const samples = (ctx.analysis.subjects?.[source]?.samples ?? []).filter((s) => s.faces.length > 0);
  const near = samples.reduce<(typeof samples)[number] | undefined>(
    (best, s) => (!best || Math.abs(s.t - t) < Math.abs(best.t - t) ? s : best),
    undefined,
  );
  if (!near || Math.abs(near.t - t) > 5) return undefined;
  return near.faces.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b)).rgb;
}

/**
 * The colours of an edit, as its profile wants them (`graphics.motion.palette`): those of its
 * pictures, one the user gave, or none of its own, its theme's. Rushes that cannot be read leave
 * it the theme's.
 */
export async function editPalette(
  edl: Edl,
  ctx: Pick<PassContext, "analysis">,
  motion: StyleProfile["graphics"]["motion"],
  edlPath: string,
): Promise<Palette | undefined> {
  if (!motion.theme || motion.palette === "theme") return undefined;
  if (motion.palette && motion.palette !== "picture") {
    const [first = "", second] = motion.palette.split(",");
    return givenPalette(first, second);
  }
  const base = dirname(resolve(edlPath));
  // The key picture before: nothing in between to decode, and the same colours.
  const nearest = ["-noaccurate_seek", "-skip_frame", "nokey"];
  try {
    const pictures = await Promise.all(
      instants(edl).map(async ({ source, t }): Promise<Swatch[]> => {
        const path = confinePath(resolve(base, edl.sources[source]?.path ?? ""));
        const frame = [
          "-frames:v",
          "1",
          "-vf",
          `scale=${WIDTH}:-2`,
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "-",
        ];
        const { stdout } = await ffmpeg([
          "-v",
          "error",
          ...nearest,
          "-ss",
          t.toFixed(3),
          ...mediaInput(path),
          ...frame,
        ]);
        return stdout.length > 0 ? [{ pixels: stdout, skin: skinAt(ctx, source, t) }] : [];
      }),
    );
    const seen = pictures.flat();
    return seen.length > 0 ? picturePalette(seen) : undefined;
  } catch (e) {
    const why = (e as Error).message.split("\n")[0];
    console.error(
      tr(
        `⚠ [palette] colours of the theme: the pictures cannot be read (${why})`,
        `⚠ [palette] couleurs du thème : images illisibles (${why})`,
      ),
    );
    return undefined;
  }
}
