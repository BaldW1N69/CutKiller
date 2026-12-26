/**
 * API keys (FREESOUND_API_KEY, JAMENDO_CLIENT_ID, PEXELS_API_KEY,
 * PIXABAY_API_KEY…) are written once in a `.env` file and found by every run:
 * first `./.env` (the project), then the user's config folder
 * (`%APPDATA%\cutkiller\.env` on Windows, `~/.config/cutkiller/.env`
 * elsewhere). A variable already set in the environment always wins.
 * `.env` is git-ignored: keys never reach the repository.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { userConfigDir } from "@cutkiller/style";

export function userEnvFiles(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string[] {
  return [join(cwd, ".env"), join(userConfigDir(env), ".env")];
}

/** KEY=value lines; `#` comments, optional `export `, optional quotes. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m?.[1]) continue;
    let value = (m[2] ?? "").trim();
    const quoted = /^(["'])(.*)\1$/.exec(value);
    value = quoted ? (quoted[2] ?? "") : value.replace(/\s+#.*$/, "");
    out[m[1]] = value;
  }
  return out;
}

/** Fills `env` from the .env files, never overwriting a variable that is already set. Returns the files read. */
export function loadUserEnv(env: NodeJS.ProcessEnv = process.env, files = userEnvFiles(env)): string[] {
  const read: string[] = [];
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const [k, v] of Object.entries(parseEnv(readFileSync(file, "utf8"))))
      if (env[k] === undefined) env[k] = v;
    read.push(file);
  }
  return read;
}
