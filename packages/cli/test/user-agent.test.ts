import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { USER_AGENT } from "../src/net";

describe("name given to outside services", () => {
  it("tells nothing about the user or the project", () => {
    expect(USER_AGENT).toBe("video-editor/1.0");
  });

  it("is set in one place", async () => {
    const src = join(import.meta.dirname, "../src");
    for (const f of (await readdir(src)).filter((x) => x.endsWith(".ts")))
      expect(await readFile(join(src, f), "utf8"), f).not.toMatch(/"User-Agent": "/);
  });
});
