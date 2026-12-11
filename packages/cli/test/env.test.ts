import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadUserEnv, parseEnv } from "../src/env";

describe("API keys from .env", () => {
  it("reads KEY=value lines, comments, export and quotes", () => {
    expect(
      parseEnv(
        "# keys\nFREESOUND_API_KEY=abc123\nexport PEXELS_API_KEY=\"p q\"\nPIXABAY_API_KEY='x' \nJAMENDO_CLIENT_ID=j # note\n\nbad line\n",
      ),
    ).toEqual({
      FREESOUND_API_KEY: "abc123",
      PEXELS_API_KEY: "p q",
      PIXABAY_API_KEY: "x",
      JAMENDO_CLIENT_ID: "j",
    });
  });

  it("never overwrites a variable already set; the project file wins over the user file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-env-"));
    const project = join(dir, "project.env");
    const user = join(dir, "user.env");
    await writeFile(project, "FREESOUND_API_KEY=from-project\nPEXELS_API_KEY=from-project\n");
    await writeFile(user, "FREESOUND_API_KEY=from-user\nJAMENDO_CLIENT_ID=from-user\n");
    const env: NodeJS.ProcessEnv = { PEXELS_API_KEY: "already-set" };
    const read = loadUserEnv(env, [project, user, join(dir, "missing.env")]);
    expect(read).toEqual([project, user]);
    expect(env).toEqual({
      PEXELS_API_KEY: "already-set",
      FREESOUND_API_KEY: "from-project",
      JAMENDO_CLIENT_ID: "from-user",
    });
  });
});

describe("doctor: API keys", () => {
  it("lists keys found and missing, never their values", async () => {
    const { apiKeysCheck } = await import("../src/doctor");
    const c = apiKeysCheck({ FREESOUND_API_KEY: "secret-value", PEXELS_API_KEY: " " });
    expect(c.ok).toBe(false);
    expect(c.optional).toBe(true);
    expect(c.detail).toBe("found: FREESOUND_API_KEY");
    expect(c.fix).toContain("JAMENDO_CLIENT_ID, PEXELS_API_KEY, PIXABAY_API_KEY");
    expect(JSON.stringify(c)).not.toContain("secret-value");
  });
});
