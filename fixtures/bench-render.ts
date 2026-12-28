/**
 * Render bench: how many pictures a second an edit is drawn at, on an edit made here (no download):
 * eight shots, a dissolve, a fast transition, captions and a title, with the film look or without.
 *
 *   pnpm bench:render [--look cinematic|plain] [--height 1080|1440|2160] [--seconds 20] [--shots 8] [--jobs n]
 *                     [--out film.mp4]
 *
 * With many processes, take a longer film with more shots (96 s, 32 shots): it is divided at the shots.
 * CUTKILLER_ENCODER=cpu or nvenc says who encodes. One line comes out, to paste in docs/BENCHMARK.md. Close other programs first.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { cpus, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ffmpeg } from "@cutkiller/media";
import { parseEdl } from "../packages/core/src/index";
import { render } from "../packages/render/src/index";

const { values } = parseArgs({
  options: {
    look: { type: "string", default: "cinematic" },
    height: { type: "string", default: "1080" },
    seconds: { type: "string", default: "20" },
    shots: { type: "string", default: "8" },
    jobs: { type: "string" },
    out: { type: "string" },
  },
});

const FPS = 30;
const SHOTS = Number(values.shots);
const height = Number(values.height);
const width = Math.round((height * 16) / 9 / 2) * 2;
const each = Math.round((Number(values.seconds) * FPS) / SHOTS);
const rushes = resolve(".cache/bench-render");
await mkdir(rushes, { recursive: true });

/** A moving picture as heavy to read as a camera's: noise all over, 20 Mb/s. */
const rush = async (name: string, look: string) => {
  const path = join(rushes, `${name}.mp4`);
  if (existsSync(path)) return path;
  await ffmpeg([
    ...[
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=s=1920x1080:r=${FPS}:d=30,${look},noise=alls=10:allf=t`,
    ],
    ...["-c:v", "libx264", "-preset", "veryfast", "-b:v", "20M", "-pix_fmt", "yuv420p", "-y", path],
  ]);
  return path;
};
const sources = {
  a: { path: await rush("a", "gblur=sigma=6"), width: 1920, height: 1080, durationS: 30, hasAudio: false },
  b: {
    path: await rush("b", "gblur=sigma=3,hue=h=120"),
    width: 1920,
    height: 1080,
    durationS: 30,
    hasAudio: false,
  },
};
const word = (text: string, fromFrame: number, toFrame: number) => ({ text, fromFrame, toFrame });
const parsed = parseEdl({
  version: "1.6.0",
  output: {
    format: "long",
    width,
    height,
    fps: FPS,
    video: { bitrateMbps: Math.round(24 * (height / 1080) ** 1.5) },
    audio: {},
    ...(values.look === "cinematic" && {
      texture: { grain: 0.07, vignette: 0.35, halation: 0.35, letterbox: 2.39 },
    }),
  },
  sources,
  video: [
    {
      id: "main",
      clips: Array.from({ length: SHOTS }, (_, i) => ({
        id: `c${i}`,
        source: i % 2 ? "b" : "a",
        in: 1 + (i % 8) * 0.5,
        out: 1 + (i % 8) * 0.5 + each / FPS,
        at: i * each,
        color: { look: "film-print@1.0.0", why: { kind: "look-only" } },
      })),
    },
  ],
  transitions: [
    { id: "t1", atFrame: 2 * each, preset: "cross-dissolve@1", durationFrames: 20 },
    { id: "t2", atFrame: 5 * each, preset: "whip-pan@1", durationFrames: 9 },
  ],
  graphics: [
    {
      id: "g1",
      type: "title",
      style: "over",
      fromFrame: 10,
      toFrame: 60,
      lines: [{ accent: true, words: [{ text: "BENCH", fromFrame: 10 }] }],
    },
  ],
  captions: [1, 3, 6].map((i) => ({
    id: `k${i}`,
    style: "karaoke-pop@1",
    fromFrame: i * each + 10,
    toFrame: i * each + 55,
    words: [word("ONE", i * each + 10, i * each + 30), word("TWO", i * each + 30, i * each + 55)],
  })),
});
if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));

const dir = await mkdtemp(join(tmpdir(), "ck-bench-"));
try {
  const started = performance.now();
  const log = await render(parsed.edl, {
    baseDir: dir,
    outPath: resolve(values.out ?? join(dir, "bench.mp4")),
    pieceCache: false,
    ...(values.jobs && { jobs: Number(values.jobs) }),
  });
  const wall = (performance.now() - started) / 1000;
  const git = (...a: string[]) => spawnSync("git", a, { encoding: "utf8" }).stdout.trim();
  const commit = `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain", "packages") ? "+" : ""}`;
  const machine = `${cpus()[0]?.model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB`;
  console.log(
    `| ${commit} | ${values.look} ${height}p | ${values.jobs ?? "auto"} ${log.encoder ?? "cpu"} | ${log.frames} | ${wall.toFixed(1)} s | **${(log.frames / wall).toFixed(1)}** | ${machine} |`,
  );
  for (const w of log.warnings) console.error(`⚠ ${w}`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
