/**
 * First pictures of the mosaics of a travel montage, on real clips and real music: over a
 * full-frame clip, one cell per beat (hard cut, each cell keeps playing), then a full-frame
 * clip slides over everything and lands on a beat. Three films and a contact sheet.
 *
 *   pnpm tsx fixtures/montage-board.ts <folder of clips> <music file> <output folder>
 */
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runWorker } from "../packages/analyze/src";
import { type BeatGrid, type EdlInput, parseEdl } from "../packages/core/src";
import { ffmpeg } from "../packages/media/src";
import { cells, type Layout } from "../packages/montage/src";
import { render } from "../packages/render/src";

const FPS = 30;
const SLIDE_FRAMES = 8;
/** Beat of the song the films start on, and their length in beats. */
const FIRST_BEAT = 16;
const BEATS = 11;

/**
 * A moment chosen by hand: the clip (its number in the folder), the second it starts at,
 * where its subject is (centre of the crop, fraction of the source's width or, in rows,
 * height) and a punch-in (1.08 cuts off the black lines some NASA clips carry).
 */
type Shot = [clip: string, from: number, centre: number, scale?: number];

interface Film {
  name: string;
  wide: boolean;
  layout: Layout;
  before: Shot;
  inCells: Shot[];
  after: Shot;
  /** Edge the last clip comes in from. */
  slide: "x" | "y";
}

const FILMS: Film[] = [
  {
    name: "colonnes-16x9",
    wide: true,
    layout: { kind: "columns", count: 6 },
    before: ["06-casque", 3.1, 0.5],
    inCells: [
      ["08-orange", 0, 0.6],
      ["19-terre-ocean", 0, 0.66, 1.08],
      ["12-ecran", 0.5, 0.45, 1.02],
      ["14-allumage", 3, 0.52, 1.5],
      ["10-combinaison", 4.2, 0.465, 1.08],
      ["17-terre-desert", 0, 0.45, 1.08],
    ],
    after: ["15-decollage", 2, 0.45],
    slide: "x",
  },
  {
    name: "bandes-9x16",
    wide: false,
    layout: { kind: "rows", count: 4 },
    before: ["06-casque", 3.1, 0.46],
    inCells: [
      ["08-orange", 4.1, 0.42],
      ["19-terre-ocean", 0, 0.5, 1.08],
      ["12-ecran", 0.5, 0.36, 1.02],
      ["14-allumage", 3, 0.52, 1.7],
    ],
    after: ["10-combinaison", 4.2, 0.46, 1.08],
    slide: "y",
  },
  {
    name: "grille-9x16",
    wide: false,
    layout: { kind: "grid", count: 4 },
    before: ["17-terre-desert", 0, 0.45, 1.08],
    inCells: [
      ["08-orange", 0, 0.53],
      ["19-terre-ocean", 1, 0.66, 1.08],
      ["14-allumage", 4, 0.52, 1.4],
      ["12-ecran", 1, 0.37, 1.02],
    ],
    after: ["15-decollage", 2, 0.36],
    slide: "x",
  },
];

function edlOf(film: Film, music: string, beats: number[]): EdlInput {
  const start = beats[FIRST_BEAT] as number;
  const frameOf = (beat: number) => Math.round(((beats[FIRST_BEAT + beat] as number) - start) * FPS);
  const end = frameOf(BEATS);
  // The last clip has landed two beats after the mosaic is full.
  const landed = frameOf(film.layout.count + 3);
  const slideFrom = landed - SLIDE_FRAMES;
  const [W, H] = film.wide ? [1920, 1080] : [1080, 1920];
  const sources: EdlInput["sources"] = { music: { path: music } };

  const clip = (
    id: string,
    [name, from, centre, scale = 1]: Shot,
    at: number,
    to: number,
    axis: "x" | "y",
  ) => {
    sources[name] = { path: `${name}.mp4`, width: 1920, height: 1080, hasAudio: false };
    return {
      id,
      source: name,
      in: from,
      out: from + (to - at) / FPS,
      at,
      transform: { scale },
      reframe: { axis, keys: [{ frame: at, value: centre }] },
    };
  };
  const full = (id: string, shot: Shot, at: number, to: number) =>
    clip(id, shot, at, to, film.wide ? "y" : "x");
  // A full 16:9 frame keeps the whole source: no crop to place.
  const frame = (id: string, shot: Shot, at: number, to: number) => {
    const { reframe, ...rest } = full(id, shot, at, to);
    return film.wide ? rest : { ...rest, reframe };
  };

  const boxes = cells(film.layout);
  return {
    version: "1.7.0",
    meta: { title: film.name, kind: "music-montage" },
    output: {
      format: film.wide ? "long" : "short",
      width: W,
      height: H,
      fps: FPS,
      video: { bitrateMbps: 14 },
      audio: {},
    },
    sources,
    video: [
      { id: "v1", clips: [frame("before", film.before, 0, end)] },
      ...film.inCells.map((shot, i) => ({
        id: `v${i + 2}`,
        clips: [
          {
            ...clip(`cell${i}`, shot, frameOf(i + 1), landed, film.layout.kind === "rows" ? "y" : "x"),
            box: boxes[i],
          },
        ],
      })),
      { id: "top", clips: [frame("after", film.after, slideFrom, end)] },
    ],
    audio: [
      {
        id: "music",
        clips: [{ id: "song", source: "music", in: start, out: start + end / FPS, at: 0, fadeOutMs: 250 }],
      },
    ],
    keyframes: [
      {
        target: `after.${film.slide}`,
        keys: [
          { frame: slideFrom, value: 1 },
          { frame: landed, value: 0, ease: "ease-out-cubic" },
        ],
      },
    ],
    markers: { beats: Array.from({ length: BEATS }, (_, i) => frameOf(i)) },
  };
}

/** Six moments of a film, in time order: first cell, half the cells, one short, full, sliding, landed. */
function moments(film: Film, beats: number[]): number[] {
  const start = beats[FIRST_BEAT] as number;
  const at = (beat: number) => Math.round(((beats[FIRST_BEAT + beat] as number) - start) * FPS);
  const n = film.layout.count;
  const landed = at(n + 3);
  return [at(1) + 5, at(Math.ceil(n / 2)) + 5, at(n - 1) + 5, at(n) + 8, landed - 6, landed + 15];
}

const [clips, music, out] = process.argv.slice(2).map((p) => resolve(p));
if (!clips || !music || !out) {
  console.error("usage: montage-board.ts <folder of clips> <music file> <output folder>");
  process.exit(1);
}
await mkdir(out, { recursive: true });
await copyFile(join(clips, "credits.txt"), join(out, "credits.txt"));
const { beats } = await runWorker<BeatGrid>("beats", { path: music });
const work = await mkdtemp(join(tmpdir(), "montage-board-"));
try {
  const rows: string[] = [];
  for (const film of FILMS) {
    const t0 = performance.now();
    const path = join(out, `${film.name}.mp4`);
    const parsed = parseEdl(edlOf(film, music, beats));
    if (!parsed.ok) throw new Error(`${film.name}: ${parsed.diagnostics.map((d) => d.message).join(" ; ")}`);
    for (const d of parsed.diagnostics) console.log(`${film.name}: ${d.level} ${d.code} ${d.message}`);
    await render(parsed.edl, { baseDir: clips, outPath: path });
    console.log(`${film.name}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    const picks = moments(film, beats)
      .map((f) => `eq(n\\,${f})`)
      .join("+");
    const row = join(work, `${film.name}.png`);
    await ffmpeg([
      ...["-v", "error", "-y", "-i", path, "-vf"],
      `select='${picks}',scale=-2:480:flags=lanczos,tile=6x1:padding=8:color=white`,
      ...["-frames:v", "1", row],
    ]);
    rows.push(row);
  }
  // The rows are as wide as their format: centred on the widest one.
  const widest = 854 * 6 + 40;
  const stack = rows.map((_, i) => `[${i}]pad=${widest}:496:(ow-iw)/2:8:white[r${i}]`).join(";");
  await ffmpeg([
    "-v",
    "error",
    "-y",
    ...rows.flatMap((r) => ["-i", r]),
    "-filter_complex",
    `${stack};${rows.map((_, i) => `[r${i}]`).join("")}vstack=inputs=${rows.length}`,
    ...["-frames:v", "1", "-q:v", "3", join(out, "planche.jpg")],
  ]);
} finally {
  await rm(work, { recursive: true, force: true });
}
