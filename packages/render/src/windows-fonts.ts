import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/*
 * On Windows, the text library of canvas (Pango 1.56) no longer sees a font a program brings: `registerFont`
 * answers yes, and the text comes out in another font. Its other engine, fontconfig, sees them, but it is
 * chosen from the environment the program was started with: set from inside, it is too late. The command line
 * therefore starts itself again, once. Import this first, and only where a program begins.
 */
export const windowsFonts = {
  PANGOCAIRO_BACKEND: "fontconfig",
  FONTCONFIG_FILE: resolve(import.meta.dirname, "../../../assets/fonts/fonts.conf"),
};

export function startAgain(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return platform === "win32" && !env.PANGOCAIRO_BACKEND;
}

if (!process.env.VITEST && startAgain()) {
  const { status, error } = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, ...windowsFonts },
  });
  if (error) throw error;
  process.exit(status ?? 1);
}
