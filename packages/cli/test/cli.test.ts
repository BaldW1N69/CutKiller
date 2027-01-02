import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { cli } from "./run";

describe("cutkiller CLI (bout en bout)", () => {
  it("validate rejects a broken EDL with readable diagnostics", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-cli-"));
    const path = join(dir, "bad.json");
    await (await import("node:fs/promises")).writeFile(path, JSON.stringify({ version: "1.0.0" }));
    const run = cli("validate", path);
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/output/);
  });

  it("export: graphics as clips next to the timeline; --no-layers gives the files of before them", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-export-"));
    const edlPath = join(dir, "edit.edl.json");
    await writeFile(edlPath, JSON.stringify(GOLDEN_EDL));
    const portable = (s: string) =>
      s
        .replaceAll(pathToFileURL(dir).href, "file:///proj")
        .replaceAll(pathToFileURL(resolve("/")).href, "file:///")
        .replace(/\r\n/g, "\n");
    for (const ext of ["otio", "xml"]) {
      const out = join(dir, `plain.${ext}`);
      const run = cli("export", edlPath, "-o", out, "--no-layers");
      expect(run.status, run.stderr).toBe(0);
      const before = await readFile(
        resolve(import.meta.dirname, `../../interchange/test/before-layers.${ext}`),
        "utf8",
      );
      expect(portable(await readFile(out, "utf8"))).toBe(before.replace(/\r\n/g, "\n"));
    }
    expect(existsSync(join(dir, "plain-calques"))).toBe(false);
    const run = cli("export", edlPath, "-o", join(dir, "edit.otio"));
    expect(run.status, run.stderr).toBe(0);
    expect(await readdir(join(dir, "edit-calques"))).toEqual(["mot.mov"]);
    expect(await readFile(join(dir, "edit.otio"), "utf8")).toContain(
      pathToFileURL(join(dir, "edit-calques", "mot.mov")).href,
    );
  }, 300_000);
});

/** The edit of `before-layers.*` (written by the code of before the layers), with a graphic. */
const GOLDEN_EDL = {
  version: "1.5.0",
  meta: { title: "Interview" },
  output: {
    format: "short",
    width: 1080,
    height: 1920,
    fps: 30,
    video: { codec: "h264", bitrateMbps: 20, preset: "medium" },
    audio: {},
  },
  sources: {
    talk: { path: "rushes/talk & co.mp4", durationS: 20, fps: 30, width: 1920, height: 1080, hasAudio: true },
    song: { path: "/abs/music.wav", durationS: 60, hasAudio: true },
  },
  video: [
    {
      id: "main",
      clips: [
        { id: "c1", source: "talk", in: 1, out: 3, at: 0 },
        {
          id: "c2",
          source: "talk",
          in: 4,
          out: 6.5,
          at: 60,
          transform: { scale: 1.1, x: 0, y: 0 },
          why: { kind: "speech", note: "cut before: « um » (filler)" },
        },
      ],
    },
  ],
  audio: [
    { id: "music", clips: [{ id: "m1", source: "song", in: 0, out: 4.5, at: 0, gainDb: -6 }] },
    { id: "sfx", clips: [{ id: "fx1", asset: "whoosh@1.0.0", in: 0, out: 0.5, at: 58 }] },
  ],
  graphics: [{ id: "mot", type: "pop", text: "OUI", fromFrame: 10, toFrame: 22 }],
};
