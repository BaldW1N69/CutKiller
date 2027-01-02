import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Edl,
  FONT_LOOKS,
  fontLookTheme,
  inPalette,
  isFontLook,
  type StyleProfile,
  StyleProfileSchema,
  type ThemeParams,
  ThemeParamsSchema,
  tr,
} from "@cutkiller/core";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const PROFILES_DIR = join(REPO_ROOT, "profiles");
export const PRESETS_DIR = join(REPO_ROOT, "presets");

/** What belongs to the user, outside the repository: keys (`.env`), their own sounds (`sons/`). */
export function userConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return process.platform === "win32" && env.APPDATA
    ? join(env.APPDATA, "cutkiller")
    : join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "cutkiller");
}

/** The user's own sounds made ready for an edit, as presets (written by the command line). */
export function userPresetsDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(userConfigDir(env), "sons", ".presets");
}

/** Loads a profile by id (`short`, `long`) or by path to a YAML/JSON file. */
export async function loadProfile(idOrPath: string): Promise<StyleProfile> {
  const path = existsSync(idOrPath) ? idOrPath : join(PROFILES_DIR, `${idOrPath}.yaml`);
  if (!existsSync(path)) throw new Error(`profil introuvable : ${idOrPath}`);
  const raw = parseYaml(await readFile(path, "utf8")) as Record<string, unknown>;
  // Every profile can lend a passage to any behaviour; its own `styles` win over the shared ones.
  const shared = parseYaml(await readFile(join(PROFILES_DIR, "styles", "motion.yaml"), "utf8")) as object;
  const parsed = StyleProfileSchema.safeParse({ ...raw, styles: { ...shared, ...(raw?.styles as object) } });
  if (!parsed.success) {
    throw new Error(
      `profil invalide (${path}) : ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  }
  return parsed.data;
}

export async function listProfiles(): Promise<string[]> {
  return (await readdir(PROFILES_DIR))
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.replace(/\.yaml$/, ""));
}

const SemVer = z.string().regex(/^\d+\.\d+\.\d+$/);

/** What the measures of a shot say of it, matched against what a look is made for. */
export const LOOK_SCENES = ["day", "night", "dark", "bright", "sunset", "people", "cool", "vivid"] as const;
export type LookScene = (typeof LOOK_SCENES)[number];

export const LookSheetSchema = z.object({
  intent: z.string(),
  /** A few colours it leads to. */
  palette: z.array(z.string().regex(/^#[0-9a-f]{6}$/)).min(3),
  contrast: z.string(),
  saturation: z.string(),
  skin: z.string(),
  shadows: z.string(),
  highlights: z.string(),
  uses: z.string(),
  limits: z.string(),
  suits: z.array(z.enum(LOOK_SCENES)),
  spoils: z.array(z.enum(LOOK_SCENES)),
});
export type LookSheet = z.infer<typeof LookSheetSchema>;

export const PresetSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/),
  version: SemVer,
  kind: z.enum(["motion", "transition", "captions", "sfx", "look", "theme"]),
  description: z.string().optional(),
  params: z.record(z.string(), z.unknown()).default({}),
  /** What a look is for, to choose it and to rebuild it (looks only). */
  sheet: LookSheetSchema.optional(),
});

export type Preset = z.infer<typeof PresetSchema>;

const FILE_RE = /^([a-z0-9-]+)@(\d+\.\d+\.\d+)\.json$/;

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Named, versioned presets. Files are `<kind>/<name>@<x.y.z>.json`; an EDL refers to
 * `name@x` (latest x.*.*), `name@x.y` or an exact `name@x.y.z`. A breaking change to
 * a preset must bump its major version so existing EDLs keep rendering identically.
 */
export class PresetRegistry {
  private readonly byName = new Map<string, Preset[]>();

  static async load(dir = PRESETS_DIR): Promise<PresetRegistry> {
    const registry = new PresetRegistry();
    if (!existsSync(dir)) return registry;
    const glPath = join(dir, GL_CATALOG_FILE);
    if (existsSync(glPath)) for (const preset of glPresets(await loadGlCatalog(glPath))) registry.add(preset);
    await registry.addDir(dir);
    // An edit made with the user's own sounds renders and is checked like any other.
    if (dir === PRESETS_DIR && existsSync(userPresetsDir())) await registry.addDir(userPresetsDir());
    return registry;
  }

  private async addDir(dir: string): Promise<void> {
    for (const kind of await readdir(dir, { withFileTypes: true })) {
      if (!kind.isDirectory()) continue;
      for (const file of await readdir(join(dir, kind.name))) {
        const match = FILE_RE.exec(file);
        if (!match) continue;
        const preset = PresetSchema.parse(JSON.parse(await readFile(join(dir, kind.name, file), "utf8")));
        if (preset.name !== match[1] || preset.version !== match[2] || preset.kind !== kind.name) {
          throw new Error(`preset ${kind.name}/${file} : nom, version ou type incohérent avec le fichier`);
        }
        // A recorded sound names the file next to its preset.
        if (preset.kind === "sfx" && typeof preset.params.file === "string")
          preset.params.file = resolve(dir, kind.name, preset.params.file);
        this.add(preset);
      }
    }
  }

  add(preset: Preset): void {
    const list = this.byName.get(preset.name) ?? [];
    if (list.some((p) => p.version === preset.version))
      throw new Error(`preset dupliqué ${preset.name}@${preset.version}`);
    list.push(preset);
    list.sort((a, b) => compareSemver(a.version, b.version));
    this.byName.set(preset.name, list);
  }

  resolve(ref: string): Preset {
    const [name, range = ""] = ref.split("@");
    const candidates = (name && this.byName.get(name)) || [];
    const parts = range.split(".").filter(Boolean);
    const matching = candidates.filter((p) => parts.every((part, i) => p.version.split(".")[i] === part));
    const found = matching.at(-1);
    if (!found) throw new Error(`preset introuvable : ${ref}`);
    return found;
  }

  all(): Preset[] {
    return [...this.byName.values()].flat();
  }
}

/** Shader transitions (gl-transitions collection, MIT/BSD) in `presets/`; licence beside it. */
export const GL_CATALOG_FILE = "gl-transitions.json";

const GlUniform = z.union([z.number(), z.boolean(), z.array(z.number())]);

export const GlShaderSchema = z.object({
  /** Shader name in the gl-transitions collection (`CrossZoom`). */
  name: z.string().min(1),
  /** Preset name (`gl-cross-zoom`). */
  id: z.string().regex(/^gl-[a-z0-9-]+$/),
  author: z.string().default(""),
  license: z.string().default(""),
  description: z.string().default(""),
  tags: z.array(z.string()).default([]),
  paramsTypes: z.record(z.string(), z.string()).default({}),
  defaultParams: z.record(z.string(), GlUniform).default({}),
  /** GLSL ES 1.0 body defining `vec4 transition(vec2 uv)` with getFromColor/getToColor. */
  glsl: z.string().min(1),
});

export type GlShader = z.infer<typeof GlShaderSchema>;

const glCatalogs = new Map<string, Promise<GlShader[]>>();

/** The shader catalog, read once per file. */
export function loadGlCatalog(path = join(PRESETS_DIR, GL_CATALOG_FILE)): Promise<GlShader[]> {
  let catalog = glCatalogs.get(path);
  if (!catalog) {
    catalog = readFile(path, "utf8").then((raw) => z.array(GlShaderSchema).parse(JSON.parse(raw)));
    glCatalogs.set(path, catalog);
  }
  return catalog;
}

/** Default length of a shader transition: a move, inside every profile's 200–500 ms. */
export const GL_DEFAULT_DURATION_MS = 450;

/** One transition preset per shader (`gl-<name>@1.0.0`), with the shader's default uniforms. */
export function glPresets(catalog: GlShader[]): Preset[] {
  return catalog.map((s) => ({
    name: s.id,
    version: "1.0.0",
    kind: "transition" as const,
    description: `${s.description || s.name} (gl-transitions « ${s.name} », ${s.author}, ${s.license})`,
    params: {
      type: "gl",
      shader: s.name,
      durationMs: GL_DEFAULT_DURATION_MS,
      ease: "ease-in-out",
      uniforms: s.defaultParams,
    },
  }));
}

const LookTextureSchema = z
  .object({
    grain: z.number().min(0).max(0.3),
    vignette: z.number().min(0).max(1),
    halation: z.number().min(0).max(1),
    bloom: z.number().min(0).max(1),
    letterbox: z.number().min(1).max(4),
  })
  .partial();

/**
 * The profile with an image style: its look (`presets/look/`) and the film texture
 * the look comes with (grain, vignette, halation, bloom), the profile's letterbox
 * kept unless the look sets one. Every other threshold is the profile's.
 */
export function withLook(profile: StyleProfile, registry: PresetRegistry, ref: string): StyleProfile {
  const preset = registry.resolve(ref.includes("@") ? ref : `${ref}@1`);
  if (preset.kind !== "look") throw new Error(`${ref} n'est pas un style d'image (presets/look/)`);
  const texture = LookTextureSchema.parse(preset.params.texture ?? {});
  return {
    ...profile,
    color: { ...profile.color, look: `${preset.name}@${preset.version.split(".")[0]}`, lookChosen: true },
    texture: { ...profile.texture, ...texture },
  };
}

/**
 * The profile with what `--look` names, several separated by commas: a pair of fonts
 * (`FONT_LOOKS`), an image style (`presets/look/`), or both when a name is both.
 */
export function applyLooks(
  profile: StyleProfile,
  registry: PresetRegistry,
  names: string | readonly string[],
): StyleProfile {
  const images = listLooks(registry).map((l) => l.ref.replace(/@.*/, ""));
  let out = profile;
  let colour: string | undefined;
  for (const ref of [names].flat().flatMap((n) => n.split(","))) {
    const name = ref.trim().replace(/@.*/, "");
    if (/^#[0-9a-f]{6}$/i.test(name)) {
      const { graphics } = out;
      // A second one is for the strong words of the titles.
      const palette = colour ? `${colour},${name}` : name;
      colour ??= name;
      out = { ...out, graphics: { ...graphics, motion: { ...graphics.motion, palette } } };
      continue;
    }
    if (!isFontLook(name) && !images.includes(name))
      throw new Error(
        tr(
          `unknown look « ${name} ». Fonts: ${FONT_LOOKS.map((l) => l.name).join(", ")}. Colour: #RRGGBB. Image: ${images.join(", ")}`,
          `look inconnu « ${name} ». Polices : ${FONT_LOOKS.map((l) => l.name).join(", ")}. Couleur : #RRGGBB. Image : ${images.join(", ")}`,
        ),
      );
    if (images.includes(name)) out = withLook(out, registry, ref.trim());
    if (isFontLook(name)) out = withFontLook(out, name);
  }
  return out;
}

/** The profile in one of the `FONT_LOOKS`, asked for by name. */
export function withFontLook(profile: StyleProfile, name: string): StyleProfile {
  const g = profile.graphics;
  return {
    ...profile,
    graphics: { ...g, motion: { ...g.motion, theme: fontLookTheme(name) as string, themeChosen: true } },
  };
}

/** The theme of an edit, in its own colours when it has some. */
export const editTheme = (registry: PresetRegistry, edl: Edl): ThemeParams | undefined =>
  edl.output.theme ? inPalette(themeOf(registry, edl.output.theme), edl.output.palette) : undefined;

/** The theme a reference (`output.theme`, `graphics.motion.theme`) names. */
export function themeOf(registry: PresetRegistry, ref: string): ThemeParams {
  const preset = registry.resolve(ref);
  if (preset.kind !== "theme")
    throw new Error(
      tr(`${ref} is not a theme (presets/theme/)`, `${ref} n'est pas un thème (presets/theme/)`),
    );
  return ThemeParamsSchema.parse(preset.params);
}

/** Image styles shipped (look presets), with their description. */
export function listLooks(registry: PresetRegistry): { ref: string; description: string }[] {
  return registry
    .all()
    .filter((p) => p.kind === "look")
    .map((p) => ({ ref: `${p.name}@${p.version.split(".")[0]}`, description: p.description ?? "" }));
}
