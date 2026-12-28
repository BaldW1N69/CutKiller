import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/*
 * On Windows, the text library of canvas (Pango 1.56) no longer sees a font a program brings: `registerFont`
 * says nothing, and the text comes out in another font. Its other engine, fontconfig, sees them, but it is
 * chosen from the environment the program was started with: set from inside, it is too late. The command line
 * therefore starts itself again, once. Import this first, and only where a program begins.
 */
const FONTS = resolve(import.meta.dirname, "../../../assets/fonts");
const CACHE = resolve(import.meta.dirname, "../../../.cache/fontconfig");

const xml = (path: string) => path.replaceAll("\\", "/").replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const prefer = (name: string, ...fonts: string[]) =>
  `<alias><family>${name}</family><prefer>${fonts.map((f) => `<family>${f}</family>`).join("")}</prefer></alias>`;

/**
 * Our fonts, then those of the computer. Each folder is named: left to look into subfolders, fontconfig
 * sometimes misreads their paths there, and loses a family at random.
 */
export const fontConfig = (folders: readonly string[], cache = CACHE): string => `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${folders.map((f) => `<dir>${xml(f)}</dir>`).join("\n")}
<dir>WINDOWSFONTDIR</dir><dir>WINDOWSUSERFONTDIR</dir>
<cachedir>${xml(cache)}</cachedir>
<match target="font"><edit name="hintstyle" mode="assign"><const>hintslight</const></edit></match>
${prefer("Sans", "Segoe UI", "Arial")}
${prefer("sans-serif", "Segoe UI", "Arial")}
${prefer("serif", "Times New Roman")}
${prefer("monospace", "Consolas")}
</fontconfig>
`;

export function mustStartAgain(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return platform === "win32" && !env.PANGOCAIRO_BACKEND;
}

/** The environment that shows our fonts. */
export function fontEnv(): Record<string, string> {
  const file = join(CACHE, "fonts.conf");
  const folders = readdirSync(FONTS, { withFileTypes: true }).filter((d) => d.isDirectory());
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, fontConfig(folders.map((d) => join(FONTS, d.name))));
  return { PANGOCAIRO_BACKEND: "fontconfig", FONTCONFIG_FILE: file };
}

if (!process.env.VITEST && mustStartAgain()) {
  const { status, error } = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, ...fontEnv() },
  });
  if (error) throw error;
  process.exit(status ?? 1);
}
