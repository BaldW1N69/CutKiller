import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pictureKey, picturesFound } from "../src/pipeline";

describe("pictures of an earlier run", () => {
  it("are used again for the same words, while every file is there", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-found-"));
    await mkdir(join(dir, "illustrations"));
    const list = join(dir, "illustrations", "found.json");
    const key = pictureKey([{ text: "bateaux" }], [6]);
    const pictures = [{ term: "bateaux", file: "illustrations/01.jpg" }];
    expect(await picturesFound(list, key, dir)).toBeUndefined();
    await writeFile(list, JSON.stringify({ key, pictures }));
    expect(await picturesFound(list, key, dir)).toBeUndefined();
    await writeFile(join(dir, "illustrations", "01.jpg"), "x");
    expect(await picturesFound(list, key, dir)).toEqual(pictures);
    expect(await picturesFound(list, pictureKey([{ text: "avions" }], [6]), dir)).toBeUndefined();
  });
});
