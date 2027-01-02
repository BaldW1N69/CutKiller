/**
 * Filters over a picture or a person, only on request: on a file, or in an edit, where the captions
 * and the graphics stay as they are.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { runWorker } from "@cutkiller/analyze";
import {
  clipEnd,
  type Edl,
  FILTERS,
  FilterColoursSchema,
  FilterNameSchema,
  FilterOnSchema,
  type Graphic,
  needsPerson,
  tr,
} from "@cutkiller/core";
import { confinePath, ffmpegBin, mediaInput, probeSource, waitFor } from "@cutkiller/media";
import { matteName } from "@cutkiller/motion";
import { FilterPainter, FrameReader, glUnavailableReason, pictureFile } from "@cutkiller/render";
import { z } from "zod";
import { freeShot } from "./decor";
import { cutPerson, kept, type Matte, without } from "./depth";
import { readEdl, writeEdl } from "./pipeline";

/** A filter as it is asked for. Times are seconds of the video, or of the edit. */
export const FilterAskSchema = z.strictObject({
  filter: FilterNameSchema.describe(
    [false, true]
      .map((person) => {
        const those = FILTERS.filter((f) => f.person === person).map((f) => `${f.name} (${f.title})`);
        return `${person ? "Made with the outline of the person" : "Over the picture"}: ${those.join("; ")}`;
      })
      .join(". "),
  ),
  on: FilterOnSchema.default("all").describe(
    "For those over the picture: all of it, the person only, or only what is around them",
  ),
  fromS: z.number().min(0).optional().describe("Left out: from the start"),
  toS: z.number().positive().optional().describe("Left out: to the end"),
  amount: z.number().min(0).max(1).default(1).describe("Strength"),
  colours: FilterColoursSchema.optional().describe(
    `Two colours, ["#RRGGBB", "#RRGGBB"], for: ${FILTERS.filter((f) => f.colours)
      .map((f) => f.name)
      .join(", ")}`,
  ),
});
export type FilterAsk = z.infer<typeof FilterAskSchema>;
type FilterGraphic = Extract<Graphic, { type: "filter" }>;

const ID = "asked-filter-";
/** Less of the frame than this is nobody. */
const SOMEBODY = 0.02;
/** Shorter side of what comes out, at most. */
const LARGEST = 1080;
const STILLS = new Set([".png", ".jpg", ".jpeg"]);

const FORM =
  /^([a-z-]+)(?::(all|person|background))?(?:@([\d.]+)?-([\d.]+)?)?(?:%(\d+))?(?:=(#\w{6}),(#\w{6}))?$/;

/** `comic:person@2.3-4.1`, `neon`, `duotone=#101040,#FFCC55`, `vhs%60`: the command line's way to ask. */
export function readFilterAsks(texts: readonly string[]): FilterAsk[] {
  return texts.map((text) => {
    const m = FORM.exec(text);
    const known = m && FilterNameSchema.safeParse(m[1]).success;
    if (!m || !known)
      throw new Error(
        tr(
          `filter « ${text} » not understood. Example: comic:person@2.3-4.1. Filters: ${FILTERS.map((f) => f.name).join(", ")}`,
          `filtre « ${text} » pas compris. Exemple : comic:person@2.3-4.1. Filtres : ${FILTERS.map((f) => f.name).join(", ")}`,
        ),
      );
    const [, filter, on, from, to, amount, one, two] = m;
    return FilterAskSchema.parse({
      filter,
      ...(on && { on }),
      ...(from && { fromS: Number(from) }),
      ...(to && { toS: Number(to) }),
      ...(amount && { amount: Number(amount) / 100 }),
      ...(one && { colours: [one, two] }),
    });
  });
}

type Work = <T>(task: string, request: unknown) => Promise<T>;
const worker: Work = (task, request) => runWorker(task as "matte", request);

const nobody = () => tr("nobody can be cut out there", "personne à détourer à cet endroit");

export interface FilterResult {
  edl: Edl;
  placed: FilterGraphic[];
  refused: string[];
  /** Drawings taken out or set flat: they showed the person again, without the filter. */
  changed: string[];
}

/** Sets the filters asked for in an edit, in place of those of the call before. */
export async function setFilters(
  before: Edl,
  edlPath: string,
  asks: readonly FilterAsk[],
  work: Work = worker,
): Promise<FilterResult> {
  const base = dirname(resolve(edlPath));
  const { fps } = before.output;
  let edl = before.graphics
    .filter((g) => g.type === "filter" && g.id.startsWith(ID))
    .reduce((e, g) => without(e, g.id), before);
  const last = Math.max(0, ...(edl.video[0]?.clips ?? []).map((c) => clipEnd(c, fps)));
  const placed: FilterGraphic[] = [];
  const refused: string[] = [];
  const changed: string[] = [];
  for (const [i, ask] of asks.entries()) {
    const id = `${ID}${String(i + 1).padStart(2, "0")}`;
    const no = (why: string) => refused.push(`${id} (${ask.filter}) : ${why}`);
    const span = {
      fromFrame: Math.round((ask.fromS ?? 0) * fps),
      toFrame: Math.min(last, ask.toS === undefined ? last : Math.round(ask.toS * fps)),
    };
    if (span.toFrame <= span.fromFrame) {
      no(tr(`the edit lasts ${(last / fps).toFixed(1)} s`, `le montage dure ${(last / fps).toFixed(1)} s`));
      continue;
    }
    if (placed.some((p) => p.fromFrame < span.toFrame && span.fromFrame < p.toFrame)) {
      no(tr("another filter is there", "un autre filtre est déjà là"));
      continue;
    }
    let stand: FilterGraphic["stand"];
    if (needsPerson(ask.filter, ask.on)) {
      const name = matteName(edl, span.fromFrame, span.toFrame);
      const elsewhere = edl.graphics.some(
        (g) => g.type === "decor" && g.fromFrame < span.toFrame && span.fromFrame < g.toFrame,
      );
      if (!name || elsewhere) {
        no(
          tr(
            "the person is not in their own shot, whole, all that time",
            "la personne n'est pas dans son plan, en entier, tout ce temps",
          ),
        );
        continue;
      }
      try {
        console.error(tr(`… cutting the person out for ${id}`, `… détourage pour ${id}`));
        const matte = await cutPerson(edl, span, join(base, "mattes", name), base, (r) => work("matte", r));
        if (typeof matte === "string" || matte.cover < SOMEBODY) {
          no(typeof matte === "string" ? matte : nobody());
          continue;
        }
      } catch (e) {
        no((e as Error).message.split("\n")[0] ?? "");
        continue;
      }
      stand = { matte: `mattes/${name}`, shift: 0, scale: 1, x: 0 };
    }
    const g: FilterGraphic = {
      id,
      type: "filter",
      ...span,
      filter: ask.filter,
      on: ask.on,
      amount: ask.amount,
      ...(ask.colours && { colours: ask.colours }),
      ...(stand && { stand }),
      why: { kind: "asked" },
    };
    const freed = freeShot(edl, span);
    changed.push(...freed.changed);
    edl = {
      ...freed.edl,
      graphics: [...freed.edl.graphics, g].sort((a, b) => a.fromFrame - b.fromFrame),
    };
    placed.push(g);
  }
  return { edl, placed, refused, changed };
}

/** `setFilters` on the file of an edit; nothing is written when none of what was asked for can be done. */
export async function placeFilters(edlPath: string, asks: readonly FilterAsk[]): Promise<FilterResult> {
  const result = await setFilters(await readEdl(edlPath), edlPath, asks);
  if (asks.length === 0 || result.placed.length > 0) await writeEdl(edlPath, result.edl);
  return result;
}

export function filterText({ edl, placed, refused, changed }: FilterResult, path: string): string {
  const s = (f: number) => (f / edl.output.fps).toFixed(1);
  return [
    `${placed.length} filter(s) in ${path}`,
    ...placed.map((g) => `- ${g.id} ${s(g.fromFrame)}–${s(g.toFrame)} s, ${g.filter} (${g.on})`),
    ...(changed.length > 0
      ? [`Taken out, or drawn flat when made by hand (they had their own cut-out): ${changed.join(", ")}`]
      : []),
    ...(refused.length > 0 ? ["Refused:", ...refused.map((r) => `- ${r}`)] : []),
  ].join("\n");
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
const pictures = (args: string[], w: number, h: number) => {
  const child = spawn(
    ffmpegBin(),
    ["-v", "error", "-nostdin", ...args, "-f", "rawvideo", "-pix_fmt", "rgba", "-"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  return { child, reader: new FrameReader(child.stdout, w * h * 4), done: waitFor(child, "ffmpeg") };
};
/** The grey of a mask, where the painter reads it. */
const asAlpha = (mask: Uint8Array) => {
  for (let i = 0; i < mask.length; i += 4) mask[i + 3] = mask[i] as number;
  return mask;
};

function open(w: number, h: number): FilterPainter {
  const painter = FilterPainter.open(w, h);
  if (!painter) throw new Error(glUnavailableReason() ?? "OpenGL");
  return painter;
}

/**
 * A picture or a video through filters, each over its own seconds, the sound kept. Without any, a
 * board of them all, on the picture or on the video at `at` seconds.
 */
export async function filterFile(
  input: string,
  asks: readonly FilterAsk[],
  { out, at = 0 }: { out?: string | undefined; at?: number } = {},
  work: Work = worker,
): Promise<string> {
  const path = confinePath(resolve(input));
  if (!existsSync(path)) throw new Error(tr(`file not found: ${input}`, `fichier introuvable : ${input}`));
  const probe = await probeSource(path);
  if (!probe.width || !probe.height) throw new Error(tr("no picture in it", "pas d'image dedans"));
  const still = probe.still || STILLS.has(extname(path).toLowerCase());
  const all = asks.length === 0;
  const one = still || all;
  const k = Math.min(1, LARGEST / Math.min(probe.width, probe.height));
  const [w, h] = [even(probe.width * k), even(probe.height * k)];
  const fps = one ? 25 : Math.min(60, Math.round((probe.fps ?? 30) * 1000) / 1000);
  const total = one ? 1 : Math.max(1, Math.floor(probe.durationS * fps));
  const target = confinePath(
    resolve(
      out ??
        `${path.slice(0, -extname(path).length)}-${asks[0]?.filter ?? "filtres"}${one ? ".png" : ".mp4"}`,
    ),
  );
  if (target === path)
    throw new Error(
      tr(
        "the output would replace the input: choose another name",
        "la sortie remplacerait l'entrée : choisir un autre nom",
      ),
    );
  const spans = asks.map((ask) => ({
    ask,
    from: one ? 0 : Math.round((ask.fromS ?? 0) * fps),
    to: one ? 1 : Math.min(total, ask.toS === undefined ? total : Math.round(ask.toS * fps)),
  }));
  for (const { ask, from, to } of spans)
    if (to <= from)
      throw new Error(
        tr(
          `« ${ask.filter} »: the video lasts ${probe.durationS.toFixed(1)} s`,
          `« ${ask.filter} » : la vidéo dure ${probe.durationS.toFixed(1)} s`,
        ),
      );
  await mkdir(dirname(target), { recursive: true });
  const scale = `scale=${w}:${h}:flags=lanczos`;
  const startS = still ? 0 : one ? at : 0;

  const cut = spans.filter(({ ask }) => needsPerson(ask.filter, ask.on));
  let mask: { from: number; to: number; file: string } | undefined;
  if (all || cut.length > 0) {
    const from = all ? 0 : Math.min(...cut.map((s) => s.from));
    const to = all ? 1 : Math.max(...cut.map((s) => s.to));
    const { mtimeMs, size } = await stat(path);
    const key = createHash("sha256")
      .update(JSON.stringify([path, mtimeMs, size, startS, from, to, fps]))
      .digest("hex");
    const file = join(dirname(target), "mattes", `${key.slice(0, 16)}.mkv`);
    console.error(tr("… cutting the person out", "… détourage de la personne"));
    const matte = await kept(file, () =>
      work<Matte>("matte", {
        spans: [{ path, start: startS + from / fps, frames: to - from }],
        fps,
        out: file,
      }),
    );
    if (matte.cover >= SOMEBODY) mask = { from, to, file };
    else if (!all) throw new Error(nobody());
  }

  const source = pictures(
    [
      ...(startS > 0 ? ["-ss", startS.toFixed(6)] : []),
      ...mediaInput(path),
      ...["-map", "0:v:0", "-frames:v", String(total)],
      ...["-vf", one ? scale : `fps=${fps}:start_time=0:round=near,${scale}`],
    ],
    w,
    h,
  );
  const person = mask && pictures([...mediaInput(mask.file), "-vf", `${scale},format=gray`], w, h);
  if (one) {
    const [picture, grey] = [await source.reader.next(), await person?.reader.next()];
    if (!picture) throw new Error(tr("no picture there", "pas d'image à cet endroit"));
    const cutOut = grey ? asAlpha(grey) : undefined;
    const painter = open(w, h);
    if (all) await writeFile(target, painter.board(picture, cutOut));
    else {
      let made: Uint8Array = picture;
      for (const { ask } of spans) made = painter.paint(made, { ...ask, time: 1 }, cutOut);
      await writeFile(target, pictureFile(made, w, h, /\.jpe?g$/i.test(target)));
    }
    painter.close();
    return target;
  }

  const dir = await mkdtemp(join(tmpdir(), "cutkiller-"));
  const part = join(dir, "out.mp4");
  const painter = open(w, h);
  const encoder = spawn(
    ffmpegBin(),
    [
      ...["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`],
      ...["-framerate", String(fps), "-i", "pipe:0", ...mediaInput(path)],
      ...["-map", "0:v:0", "-map", "1:a:0?", "-t", (total / fps).toFixed(6)],
      ...["-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuv420p"],
      ...["-c:v", "libx264", "-preset", "faster", "-crf", "16"],
      ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"],
      ...["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-y", part],
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  const encoded = waitFor(encoder, "encodeur");
  // Awaited below: a failure before that must not end the program on its own.
  encoded.catch(() => {});
  source.done.catch(() => {});
  person?.done.catch(() => {});
  try {
    let grey: Uint8Array | undefined;
    for (let f = 0; f < total; f++) {
      const picture = await source.reader.next();
      if (!picture) break;
      if (mask && person && f >= mask.from && f < mask.to) {
        const read = await person.reader.next();
        if (read) grey = asAlpha(read);
      }
      let made: Uint8Array = picture;
      for (const { ask, from, to } of spans)
        if (f >= from && f < to)
          made = painter.paint(
            made,
            { ...ask, time: f / fps, age: (f - from) / fps, life: (f - from) / (to - from) },
            grey,
          );
      if (!encoder.stdin.write(made))
        await Promise.race([new Promise((r) => encoder.stdin.once("drain", r)), encoded]);
    }
    encoder.stdin.end();
    await encoded;
    // Not one rename: the temporary folder may be on another disk.
    await copyFile(part, `${target}.part`);
    await rename(`${target}.part`, target);
  } finally {
    painter.close();
    for (const p of [source.child, person?.child, encoder]) if (p?.exitCode === null) p.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true });
  }
  return target;
}
