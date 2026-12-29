/** The objects of a take, one by one: lit, laid alone on the shot before, or followed by a name. */
import { mkdir, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { partsFilm, trackPoints } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import { z } from "zod";

const Unit = z.number().min(0).max(1);
const Point = z.tuple([Unit, Unit]);
const Picture = z.number().int().min(0);
const Take = {
  path: z.string().min(1),
  in: z.number().min(0).default(0),
  frames: z.number().int().min(1).max(3000),
  fps: z.number().int().min(1).max(120).default(25),
};
export const PartsAskSchema = z.strictObject({
  ...Take,
  size: z.tuple([z.number().int().positive(), z.number().int().positive()]).default([1920, 1080]),
  parts: z
    .array(
      z.strictObject({
        at: Point,
        from: Picture,
        to: Picture,
        box: z.tuple([Unit, Unit, Unit, Unit]).optional(),
        pick: z.number().int().min(0).max(2).optional(),
        white: Picture.optional(),
        fade: Picture.optional(),
        scale: z.number().min(0.2).max(20).optional(),
        settle: Picture.optional(),
        keep: z.boolean().optional(),
        wait: Picture.optional(),
        near: z.number().min(0.02).max(1).optional(),
      }),
    )
    .min(1)
    .max(60),
  under: z.strictObject({ path: z.string().min(1), in: z.number().min(0).default(0) }).optional(),
  whole: Picture.optional(),
  dim: Unit.optional(),
  centre: Unit.optional(),
});
const TrackAskSchema = z.strictObject({
  ...Take,
  /** Followed from the first picture. */
  at: z.array(Point).max(40).default([]),
  /** So many more, found on their own. */
  find: z.number().int().min(0).max(40).default(0),
  reach: z.number().min(0.005).max(0.3).optional(),
});

/** Reads a request; its files are given from where it is. */
async function read<T extends { path: string }>(file: string, schema: z.ZodType<T>) {
  const asked = schema.safeParse(JSON.parse(await readFile(file, "utf8")));
  if (!asked.success)
    throw new Error(
      tr(
        `${file} not understood: ${z.prettifyError(asked.error)}`,
        `${file} pas compris : ${z.prettifyError(asked.error)}`,
      ),
    );
  const at = (path: string) => confinePath(resolve(dirname(resolve(file)), path));
  return { asked: asked.data, at };
}

/** `cutkiller parts demande.json -o film.mp4` */
export async function makeParts(file: string, out: string): Promise<string> {
  const { asked, at } = await read(file, PartsAskSchema);
  const { under, ...rest } = asked;
  await mkdir(dirname(resolve(out)), { recursive: true });
  const film = await partsFilm(
    {
      ...rest,
      path: at(asked.path),
      ...(under && { under: { ...under, path: at(under.path) } }),
    } as Parameters<typeof partsFilm>[0],
    join(dirname(resolve(out)), basename(out, extname(out))),
  );
  return tr(
    `✔ ${film}: ${asked.parts.length} object(s) over ${asked.frames} pictures`,
    `✔ ${film} : ${asked.parts.length} objet(s) sur ${asked.frames} images`,
  );
}

/** `cutkiller track demande.json`: where the points go, ready for the `path` of a `tracker`, from the frame 0. */
export async function trackText(file: string): Promise<string> {
  const { asked, at } = await read(file, TrackAskSchema);
  if (asked.at.length + asked.find === 0)
    throw new Error(
      tr("give points (at) or how many to find", "donner des points (at) ou combien en trouver (find)"),
    );
  const { paths, sizes, from, held } = await trackPoints({ ...asked, path: at(asked.path) } as Parameters<
    typeof trackPoints
  >[0]);
  return JSON.stringify(
    paths.map((path, i) => ({
      held: held[i],
      path: path.map(([x, y], n) => ({ frame: (from[i] ?? 0) + n, x, y, size: sizes[i]?.[n] ?? 1 })),
    })),
  );
}
