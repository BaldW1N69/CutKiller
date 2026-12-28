import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** One folder per effect, `effects/<family>/<name>/`: its card (`effect.json`) and its drawing. */
export const EFFECTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../effects");

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const FilterColoursSchema = z.tuple([Hex, Hex]);

const FilterCardSchema = z.strictObject({
  /** What it does, for whoever chooses one. */
  title: z.string().min(1),
  /** Made with the outline of the person: it has its own place, and cannot be moved to the background. */
  person: z.boolean().default(false),
  /** Its two colours when none are given; left out, it has none to set. */
  colours: FilterColoursSchema.optional(),
  /** Seconds after its start that show it best on a still picture. */
  still: z.number().min(0).default(1),
});

export interface Filter extends z.infer<typeof FilterCardSchema> {
  name: string;
  /** `vec3 drawn(vec2 p, vec3 c, float m)`: the picture at `p`, whose colour is `c` and mask `m`. */
  glsl: string;
}

/** Those over the picture first, then those made with the person. A folder is all it takes to add one. */
export const FILTERS: readonly Filter[] = readdirSync(join(EFFECTS_DIR, "filter"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map(({ name }) => {
    const read = (file: string) => readFileSync(join(EFFECTS_DIR, "filter", name, file), "utf8");
    const card = FilterCardSchema.safeParse(JSON.parse(read("effect.json")));
    if (!card.success) throw new Error(`effects/filter/${name}/effect.json: ${z.prettifyError(card.error)}`);
    return { name, ...card.data, glsl: read("shader.glsl").trimEnd() };
  })
  .sort((a, b) => Number(a.person) - Number(b.person) || (a.name < b.name ? -1 : 1));
