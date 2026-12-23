import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpeg, probeSource } from "@cutkiller/media";
import { frameOf, StoryboardSchema } from "@cutkiller/montage";
import { MUSIC_RULES } from "@cutkiller/qa";
import { loadProfile } from "@cutkiller/style";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { writeTrack } from "../../../fixtures/music";
import { musicMontage, rebuildMontage, sheetOf } from "../src/montage";
import { readAnalysis, readEdl } from "../src/pipeline";

let dir: string;
let shots: string[];
let song: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-montage-"));
  song = join(dir, "song.wav");
  // Quiet, then loud: 120 bpm.
  await writeTrack(
    song,
    [
      { beats: 16, gain: 0.25, bass: false, hats: false },
      { beats: 24, gain: 1, bass: true, hats: true },
    ],
    120,
  );
  // Six places, with someone talking over them.
  shots = await Promise.all(
    [0, 60, 120, 180, 240, 300].map(async (hue) => {
      const path = join(dir, `place-${hue}.mp4`);
      const picture = `testsrc=s=640x360:r=30:d=5,hue=h=${hue}`;
      const inputs = [picture, "sine=f=300:d=5"].flatMap((i) => ["-f", "lavfi", "-i", i]);
      await ffmpeg(["-v", "error", ...inputs, "-pix_fmt", "yuv420p", "-y", path]);
      return path;
    }),
  );
}, 120_000);
afterAll(() => rm(dir, { recursive: true, force: true }));

const profile = () => loadProfile("cinematic");
/** What an edit says while it is made. */
async function said<T>(run: () => Promise<T>): Promise<[T, string]> {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    return [await run(), ""].map((x, i) => (i ? spy.mock.calls.flat().join("\n") : x)) as [T, string];
  } finally {
    spy.mockRestore();
  }
}

describe("commande montage", () => {
  it("plans et musique : la vidéo, son montage, son analyse et son déroulé, coupés sur les temps", async () => {
    const out = join(dir, "film.mp4");
    const run = spawnSync(
      "npx",
      [
        "tsx",
        resolve(import.meta.dirname, "../src/main.ts"),
        ...["montage", ...shots, "--music", song, "--title", "Un | deux", "--duration", "8"],
        ...["-p", "cinematic", "-o", out, "--draft"],
      ],
      { encoding: "utf8", cwd: resolve(import.meta.dirname, "../../..") },
    );
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).not.toMatch(/transcri/);
    const edlPath = join(dir, "film.edl.json");
    const board = StoryboardSchema.parse(
      JSON.parse(await readFile(join(dir, "film.storyboard.json"), "utf8")),
    );
    expect(run.stdout.match(/^ *[\d.]+ – *[\d.]+ s /gm)).toHaveLength(board.steps.length);
    const report = JSON.parse(await readFile(join(dir, "film.quality.json"), "utf8"));
    const music = report.results.filter((r: { ruleId: string }) => MUSIC_RULES.has(r.ruleId));
    expect(music.filter((r: { status: string }) => r.status === "fail")).toEqual([]);
    expect(music.find((r: { ruleId: string }) => r.ruleId === "montage.music-cues").status).toBe("pass");
    const edl = await readEdl(edlPath);
    const analysis = await readAnalysis(edlPath);
    if (!analysis) throw new Error("analyse absente");
    const sheet = sheetOf(board, analysis, edl.output.fps);
    const beats = new Set(
      sheet.beats.flatMap((b, i) => (i + 1 < sheet.beats.length ? [b, frameOf(sheet, i + 0.5)] : [b])),
    );
    for (const c of edl.video[0]?.clips ?? []) expect(beats.has(c.at), c.id).toBe(true);
    expect(edl.graphics).toHaveLength(1);
    expect((await probeSource(out)).durationS).toBeCloseTo((sheet.beats.at(-1) as number) / sheet.fps, 0);
  }, 300_000);

  it("sans musique : plans posés, et un avertissement", async () => {
    const [{ board, edl }, log] = await said(async () =>
      musicMontage(shots, await profile(), join(dir, "silent.edl.json")),
    );
    expect(log).toContain("montage.no-music");
    expect(new Set(board.steps.map((s) => s.recipe))).toEqual(new Set(["opening", "long", "ending"]));
    expect(edl.audio.flatMap((t) => t.clips).filter((c) => c.source)).toEqual([]);
  }, 120_000);

  it("deux musiques : la première sert, avec un avertissement", async () => {
    const second = join(dir, "second.wav");
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "sine=d=30", "-y", second]);
    const [{ board }, log] = await said(async () =>
      musicMontage([...shots, song, second], await profile(), join(dir, "two.edl.json"), { keepSound: true }),
    );
    expect(log).toContain("montage.music");
    expect(board.music?.source).toBe("song");
  }, 120_000);

  it("refuse avant l'analyse une durée, un titre ou une variante impossibles", async () => {
    const at = join(dir, "never.edl.json");
    const make = async (o: object) => musicMontage(["introuvable.mp4"], await profile(), at, o);
    for (const durationS of [5, 90, Number.NaN])
      await expect(make({ durationS })).rejects.toThrow(/8 .*60 s/);
    await expect(make({ title: "x".repeat(41) })).rejects.toThrow(/40/);
    await expect(make({ title: "a | b | c" })).rejects.toThrow(/40/);
    await expect(make({ variant: -1 })).rejects.toThrow(/variant/);
    expect(existsSync(at)).toBe(false);
  });

  it("refait à partir du déroulé : même montage ; un déroulé refusé ne touche à rien", async () => {
    const at = join(dir, "two.edl.json");
    const files = () =>
      Promise.all([at, join(dir, "two.storyboard.json")].map((path) => readFile(path, "utf8")));
    const before = await files();
    const board = StoryboardSchema.parse(JSON.parse(before[1] as string));
    await said(async () => rebuildMontage(at, board, await profile()));
    expect(await files()).toEqual(before);
    const wrong = structuredClone(board);
    (wrong.steps[1] as (typeof wrong.steps)[number]).shots = [{ source: "ailleurs", in: 0 }];
    await expect(rebuildMontage(at, wrong, await profile())).rejects.toThrow(wrong.steps[1]?.id);
    expect(await files()).toEqual(before);
  }, 120_000);
});
