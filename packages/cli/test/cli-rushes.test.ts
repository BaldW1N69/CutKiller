import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateFixtures } from "@cutkiller/fixtures";
import { describe, expect, it } from "vitest";
import { cli } from "./run";

describe("cutkiller CLI (bout en bout)", () => {
  it("auto: rushes → EDL éditable → rendu → quality-check ≥ 90", async () => {
    const fx = await generateFixtures();
    const dir = await mkdtemp(join(tmpdir(), "ck-cli-"));
    const run = cli(
      "auto",
      fx.cam9x16,
      fx.phoneVfr,
      fx.still,
      fx.music,
      "-p",
      "short",
      "-o",
      dir,
      "--draft",
      "--fast",
      "--min-technical",
      "90",
    );
    expect(run.status, run.stderr).toBe(0);
    const report = JSON.parse(await readFile(join(dir, "quality.json"), "utf8"));
    expect(report.technicalScore ?? report.score).toBeGreaterThanOrEqual(90);
    const edl = JSON.parse(await readFile(join(dir, "edit.edl.json"), "utf8"));
    // 4 s + 5 s + 3 s of footage without speech: the 5 s VFR rush gets a zoom cut (limit 4 s).
    expect(edl.video[0].clips.map((c: { source: string }) => c.source)).toEqual([
      "cam-9x16",
      "phone-vfr",
      "phone-vfr",
      "still",
    ]);
    expect(edl.audio[0].clips[0].source).toBe("music-120bpm");
    // The EDL on disk is the contract: a hand-edited copy must still validate.
    expect(cli("validate", join(dir, "edit.edl.json")).status).toBe(0);
  }, 600_000);
});
