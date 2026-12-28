import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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

/** Our fonts, then those of the computer. */
export const fontConfig = (fonts = FONTS, cache = CACHE): string => `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
<dir>${xml(fonts)}</dir><dir>WINDOWSFONTDIR</dir><dir>WINDOWSUSERFONTDIR</dir>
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

/**
 * The environment that shows our fonts, ready to use. Fontconfig reads the folders in two threads the first
 * time and may lose a family: its cache is made here, by a process that checks every font, until none is missing.
 */
export function fontEnv(): Record<string, string> {
  const file = join(CACHE, "fonts.conf");
  const env = { PANGOCAIRO_BACKEND: "fontconfig", FONTCONFIG_FILE: file };
  const folders = readdirSync(FONTS).map((d) => `${d} ${statSync(join(FONTS, d)).mtimeMs}`);
  const wanted = `${fontConfig()}${folders.join("\n")}`;
  const ready = join(CACHE, "ready.txt");
  try {
    if (readFileSync(ready, "utf8") === wanted) return env;
  } catch {
    // First time here.
  }
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, fontConfig());
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const check = fileURLToPath(new URL("./check-fonts.ts", import.meta.url));
  for (let i = 0; i < 4; i++) {
    const { status } = spawnSync(process.execPath, ["--import", tsx, check], {
      env: { ...process.env, ...env },
    });
    if (status !== 0) continue;
    writeFileSync(ready, wanted);
    return env;
  }
  console.error("CutKiller: some fonts do not load, titles may change: see `cutkiller doctor`");
  return env;
}

if (!process.env.VITEST && mustStartAgain()) {
  const { status, error } = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, ...fontEnv() },
  });
  if (error) throw error;
  process.exit(status ?? 1);
}
