import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ffmpeg, probeSource, shootingDate } from "@cutkiller/media";
import { describe, expect, it } from "vitest";
import { analyzeSources } from "../src";

describe("qualité des plans", () => {
  it("n'est mesurée que sur demande, et ne change rien d'autre", async () => {
    const dir = await mkdtemp(join(tmpdir(), "shots-"));
    const video = join(dir, "plage.mp4");
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=320x180:d=2", "-pix_fmt", "yuv420p", "-y", video]);
    const cacheDir = join(dir, "cache");
    const plain = await analyzeSources([video], { deep: true, cacheDir });
    const files = await readdir(cacheDir);
    expect(plain).not.toHaveProperty("shots");
    const { shots, ...rest } = await analyzeSources([video], { deep: true, cacheDir, shots: true });
    expect(rest).toEqual(plain);
    expect(shots?.plage?.samples.length).toBeGreaterThanOrEqual(12);
    const added = (await readdir(cacheDir)).filter((f) => !files.includes(f));
    expect(added).toHaveLength(1);
    expect(added[0]).toContain(".shots-");
  }, 60_000);

  it("lit la date de tournage du fichier, pas une horloge jamais réglée", async () => {
    expect(shootingDate({ creation_time: "2026-07-14T09:30:00.000000Z" })).toBe("2026-07-14T09:30:00.000Z");
    expect(
      shootingDate({
        creation_time: "2026-08-01T00:00:00Z",
        "com.apple.quicktime.creationdate": "2026-07-14T11:30:00+0200",
      }),
    ).toBe("2026-07-14T09:30:00.000Z");
    for (const time of ["1904-01-01T00:00:00Z", "1970-01-01T00:00:00Z", "hier"])
      expect(shootingDate({ creation_time: time })).toBeUndefined();
    expect(shootingDate(undefined)).toBeUndefined();
    const dir = await mkdtemp(join(tmpdir(), "date-"));
    const video = join(dir, "a.mp4");
    const date = ["-metadata", "creation_time=2026-07-14T09:30:00Z"];
    await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=64x64:d=0.2", ...date, "-y", video]);
    expect((await probeSource(video)).createdAt).toBe("2026-07-14T09:30:00.000Z");
  }, 30_000);
});
