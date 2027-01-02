import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpeg, probeSource } from "@cutkiller/media";
import { frameOf, StoryboardSchema } from "@cutkiller/montage";
import { MUSIC_RULES } from "@cutkiller/qa";
import { loadProfile } from "@cutkiller/style";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { writeTrack } from "../../../fixtures/music";
import { createServer } from "../src/mcp";
import { editMontage, musicMontage, sheetOf } from "../src/montage";
import { readAnalysis, readEdl } from "../src/pipeline";

let dir: string;
let shots: string[];
let song: string;
beforeAll(async () => {
  // The beats of a synthetic song: what a real one makes listened to closely is in listen.test.ts.
  vi.stubEnv("CUTKILLER_NO_LISTEN", "1");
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

  it("un plan qui ouvre : sa révélation sur la frappe du morceau, gardée quand on refait", async () => {
    // Two seconds and a half of dark, then the place.
    const door = join(dir, "door.mp4");
    const picture = "testsrc=s=640x360:r=30:d=6,drawbox=color=black:t=fill:enable='lt(t,2.5)'";
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", picture, "-pix_fmt", "yuv420p", "-y", door]);
    const at = join(dir, "open.edl.json");
    const o = { open: door, title: "un | deux | trois", durationS: 10 };
    const [{ board, sheet, analysis }] = await said(async () =>
      musicMontage([...shots, song], await profile(), at, o),
    );
    const first = board.steps[0] as (typeof board.steps)[number];
    expect(first.shots).toHaveLength(1);
    expect(first.shots[0]?.source).toBe("door");
    const hitS = frameOf(sheet, first.hit as number) / sheet.fps;
    expect((first.shots[0]?.in as number) + hitS).toBeCloseTo(2.5, 1);
    // The song gets loud after 16 beats, eight seconds.
    expect((board.music?.in as number) + hitS).toBeCloseTo(8, 0);
    expect(Object.keys(analysis.sources)).toContain("door");
    const [again] = await said(async () => editMontage(at, { variant: 1 }));
    expect(again.board.steps[0]).toMatchObject({ hit: first.hit, shots: first.shots });
    await expect(
      musicMontage([...shots, song], await profile(), at, { open: `${door}@5.9` }),
    ).rejects.toThrow(/4\.8 s/);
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
    await said(async () => editMontage(at));
    expect(await files()).toEqual(before);
    const wrong = structuredClone(board);
    (wrong.steps[1] as (typeof wrong.steps)[number]).shots = [{ source: "ailleurs", in: 0 }];
    await expect(editMontage(at, { steps: wrong.steps })).rejects.toThrow(wrong.steps[1]?.id);
    expect(await files()).toEqual(before);
  }, 120_000);

  it("en conversation : proposer, changer une étape, un plan, l'ordre ; refuser sans rien toucher", async () => {
    vi.stubEnv("CUTKILLER_WORKSPACE", dir);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = new Client({ name: "test", version: "0.0.0" });
    const [ours, theirs] = InMemoryTransport.createLinkedPair();
    await Promise.all([createServer().connect(theirs), client.connect(ours)]);
    const call = async (name: string, args: object) => {
      const r = (await client.callTool({ name, arguments: { ...args } })) as {
        content: { text: string }[];
        isError?: boolean;
      };
      return { text: r.content.map((c) => c.text).join("\n"), refused: r.isError === true };
    };
    const edlPath = join(dir, "talk.edl.json");
    const read = async () => {
      const files = [edlPath, join(dir, "talk.storyboard.json"), join(dir, "talk.analysis.json")];
      return Promise.all(files.map((f) => readFile(f, "utf8")));
    };
    const board = async () => StoryboardSchema.parse(JSON.parse((await read())[1] as string));

    const planned = await call("plan_montage", { inputs: [...shots, song], edlPath, look: "modern" });
    expect(planned.refused, planned.text).toBe(false);
    expect(planned.text).toMatch(/calm|strong/);
    expect(planned.text).toContain("place-60");
    const { steps } = await board();
    const long = steps.find((s) => s.recipe === "long");
    if (!long?.shots[0]) throw new Error("aucun plan posé");
    const theme = (await readEdl(edlPath)).output.theme;

    // One step, its shot moved; twice the same call, the same files.
    const moved = { ...long, enter: "center" as const };
    expect((await call("edit_montage", { edlPath, change: [moved] })).refused).toBe(false);
    const once = await read();
    expect((await board()).steps.find((s) => s.id === long.id)?.enter).toBe("center");
    await call("edit_montage", { edlPath, change: [moved] });
    expect(await read()).toEqual(once);

    // The order: the shots of the first and last steps change places.
    const swapped = structuredClone((await board()).steps);
    const [first, last] = [swapped[0], swapped.at(-1)];
    if (!first || !last) throw new Error("montage vide");
    [first.shots, last.shots] = [last.shots, first.shots];
    const reordered = await call("edit_montage", { edlPath, steps: swapped, title: "Ailleurs" });
    expect(reordered.refused, reordered.text).toBe(false);
    const edl = await readEdl(edlPath);
    expect(edl.video[0]?.clips[0]?.source).toBe(first.shots[0]?.source);
    expect(edl.output.theme).toBe(theme);
    expect(edl.graphics).toHaveLength(1);

    // Refused: named, and nothing changes.
    const before = await read();
    for (const [args, why] of [
      [{ change: [{ ...long, shots: [{ source: "ailleurs", in: 0 }] }] }, long.id],
      [{ change: [{ ...long, id: "zz" }] }, "zz"],
      [{ steps: swapped.slice(1) }, swapped[1]?.id as string],
      [{ title: "x".repeat(41) }, "40"],
    ] as const) {
      const r = await call("edit_montage", { edlPath, ...args });
      expect([r.refused, r.text]).toEqual([true, expect.stringContaining(why)]);
    }
    expect(await read()).toEqual(before);

    // Never outside the workspace, links included.
    const outside = await mkdtemp(join(tmpdir(), "ck-outside-"));
    try {
      const away = join(outside, "x.edl.json");
      expect((await call("plan_montage", { inputs: shots, edlPath: away })).text).toMatch(
        /CUTKILLER_WORKSPACE/,
      );
      await writeFile(join(outside, "s.json"), "do-not-leak");
      await rm(join(dir, "talk.storyboard.json"));
      await symlink(join(outside, "s.json"), join(dir, "talk.storyboard.json"));
      const linked = await call("edit_montage", { edlPath, title: "Non" });
      expect(linked.text).toMatch(/CUTKILLER_WORKSPACE/);
      expect(await readFile(join(outside, "s.json"), "utf8")).toBe("do-not-leak");
    } finally {
      await rm(outside, { recursive: true, force: true });
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await client.close();
    }
  }, 180_000);
});
