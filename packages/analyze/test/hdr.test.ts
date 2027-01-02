import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeSource } from "@cutkiller/media";
import { expect, it } from "vitest";
import { analyzeSources } from "../src/index";

it("brings an HDR film to Rec.709 before anything else, and leaves the others alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cutkiller-hdr-"));
  const film = (name: string, tags: string[]) => {
    const path = join(dir, name);
    const made = ["-f", "lavfi", "-i", "testsrc2=s=320x180:r=10:d=1", "-pix_fmt", "yuv420p10le"];
    execFileSync("ffmpeg", ["-v", "error", ...made, "-c:v", "libx264", ...tags, path]);
    return path;
  };
  const hdr = film("a.mp4", [
    "-color_trc",
    "arib-std-b67",
    "-color_primaries",
    "bt2020",
    "-colorspace",
    "bt2020nc",
  ]);
  const sdr = film("b.mp4", ["-color_trc", "bt709", "-color_primaries", "bt709", "-colorspace", "bt709"]);
  const from = process.cwd();
  process.chdir(dir);
  try {
    const { sources } = await analyzeSources([hdr, sdr]);
    const [a, b] = Object.values(sources);
    expect(a?.path).toMatch(/colour.a-[0-9a-f]{8}\.mov$/);
    expect(a?.hdr).toBeUndefined();
    expect(a?.durationS).toBeCloseTo(1, 1);
    expect((await probeSource(a?.path as string)).hdr).toBeUndefined();
    expect(b?.path).toBe(sdr);
  } finally {
    process.chdir(from);
  }
}, 60_000);
