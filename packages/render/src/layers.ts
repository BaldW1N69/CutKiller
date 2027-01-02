/**
 * The graphics of an edit as clips on their own, for a professional editor's timeline: ProRes 4444
 * with a straight alpha, drawn by the painter of the final render on a transparent picture, one
 * graphic at a time.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, rename, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { CaptionTimeline } from "@cutkiller/captions";
import { type Edl, type Graphic, graphicKeys, tr } from "@cutkiller/core";
import { confinePath, ffmpegBin, waitFor } from "@cutkiller/media";
import { MotionTimeline, resolveTransitions } from "@cutkiller/motion";
import { editTheme, PresetRegistry } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas } from "canvas";
import { GraphicsPainter } from "./graphics";
import { drawShot, gradeFiles } from "./shot";

/** Folders clips are written in before they are moved into place. */
const WORK_PREFIX = ".tmp-cutkiller-";

export interface LayerOptions {
  /** Directory the EDL's relative paths are relative to. */
  baseDir: string;
  /** Folder of the clips, made when there is one to write. */
  outDir: string;
  registry?: PresetRegistry;
  /** A graphic left out, or drawn with a reservation. */
  onProblem?: (message: string) => void;
}

/** Cairo's pictures are BGRA with the colours multiplied by their alpha: editors want them apart. */
function straighten(px: Buffer): Buffer {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] as number;
    if (a === 0 || a === 255) continue;
    for (let c = i; c < i + 3; c++) px[c] = Math.min(255, (((px[c] as number) * 255 + (a >> 1)) / a) | 0);
  }
  return px;
}

/** ProRes 4444, converted and tagged as the final render is. */
const encoderArgs = (edl: Edl, out: string) => {
  const { width, height, fps } = edl.output;
  return [
    ...["-hide_banner", "-nostdin", "-v", "error"],
    ...["-f", "rawvideo", "-pix_fmt", "bgra", "-s", `${width}x${height}`],
    ...["-framerate", String(fps), "-i", "pipe:0"],
    ...["-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuva444p10le"],
    ...["-c:v", "prores_ks", "-profile:v", "4444", "-vendor", "apl0"],
    ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"],
    ...["-f", "mov", "-y", out],
  ];
};

/** Names Windows keeps for its devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** A file name made of the graphic's id, which no other graphic has, whatever the file system. */
function fileName(id: string, taken: Set<string>): string {
  const plain =
    id
      .replace(/[^A-Za-z0-9_.-]+/g, "_")
      .slice(0, 100)
      .replace(/^\.+|[. ]+$/g, "") || "graphic";
  const safe = RESERVED.test(plain) ? `_${plain}` : plain;
  let name = safe;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${safe}-${n}`;
  taken.add(name.toLowerCase());
  return `${name}.mov`;
}

/**
 * Writes one graphic to `out`, `toFrame - fromFrame` pictures long. False when it cannot be drawn
 * (the reason is given to `warn`); a failure of the encoder throws.
 */
async function writeLayer(
  edl: Edl,
  g: Graphic,
  painter: GraphicsPainter,
  ctx: CanvasRenderingContext2D,
  out: string,
  warn: (m: string) => void,
): Promise<boolean> {
  const { width: W, height: H } = edl.output;
  const child = spawn(ffmpegBin(), encoderArgs(edl, out), { stdio: ["pipe", "ignore", "pipe"] });
  const encoded = waitFor(child, `calque ${g.id}`);
  encoded.catch(() => {});
  const stdin = child.stdin as NonNullable<typeof child.stdin>;
  // A dead encoder is told by `encoded`, with its own words.
  stdin.on("error", () => {});
  let drawn = false;
  try {
    for (let f = g.fromFrame; f < g.toFrame; f++) {
      let picture: Buffer;
      try {
        ctx.clearRect(0, 0, W, H);
        painter.draw(ctx, f, g);
        // An animation may give up on the way: the painter has said why.
        if (!painter.canDraw(g)) return false;
        picture = straighten(ctx.canvas.toBuffer("raw"));
      } catch (e) {
        const why = (e as Error).message;
        warn(tr(`graphic « ${g.id} » left out: ${why}`, `graphisme « ${g.id} » laissé de côté : ${why}`));
        return false;
      }
      await new Promise<void>((done, fail) => stdin.write(picture, (e) => (e ? fail(e) : done()))).catch(
        () => encoded,
      );
      // node-canvas only frees its memory when the event loop turns.
      await nextTurn();
    }
    stdin.end();
    await encoded;
    // `waitFor` lets a SIGTERM pass: here it is someone else's, and the clip is cut short.
    if (child.signalCode) throw new Error(`calque ${g.id} : ${child.signalCode}`);
    drawn = true;
    return true;
  } finally {
    painter.release(g);
    if (!drawn) {
      child.kill("SIGKILL");
      await encoded.catch(() => {});
    }
  }
}

/** Removes what runs that were killed left in the folder. */
async function sweep(outDir: string): Promise<void> {
  for (const e of await readdir(outDir, { withFileTypes: true }))
    if (e.isDirectory() && e.name.startsWith(WORK_PREFIX))
      await rm(join(outDir, e.name), { recursive: true, force: true });
}

/**
 * One transparent clip per graphic in `outDir`: graphic key (its id, see `graphicKeys`) → file.
 * The clips replace those of the same name only once all are written.
 */
export async function renderGraphicLayers(edl: Edl, o: LayerOptions): Promise<Map<string, string>> {
  const layers = new Map<string, string>();
  if (edl.graphics.length === 0) return layers;
  const { width: W, height: H } = edl.output;
  const warn = o.onProblem ?? ((m: string) => console.error(`⚠ [graphics.layers] ${m}`));
  const outDir = confinePath(o.outDir);
  // As the final render makes them, in its order: the painter registers its fonts before any canvas.
  const registry = o.registry ?? (await PresetRegistry.load());
  const captions = new CaptionTimeline(edl, registry);
  const theme = editTheme(registry, edl);
  const painter = new GraphicsPainter(edl, W, H, theme, captions, "veil");
  let work: string | undefined;
  const written: [key: string, name: string][] = [];
  const picture = () => {
    const ctx = createCanvas(W, H).getContext("2d") as CanvasRenderingContext2D;
    ctx.quality = "good";
    return ctx;
  };
  try {
    await painter.load(o.baseDir, warn);
    let ctx = picture();
    await mkdir(outDir, { recursive: true });
    await sweep(outDir);
    // Written aside then moved: never half an export, nor a write through a link already there.
    work = await mkdtemp(join(outDir, WORK_PREFIX));
    const names = new Set<string>();
    // On a bright shot words are in dark ink: the shot is looked at as the render does.
    const timeline = new MotionTimeline(edl, resolveTransitions(edl, registry));
    const looks = edl.graphics.some((g) => painter.readsShot(g))
      ? await gradeFiles(edl, registry, work)
      : new Map<string, string>();
    for (const [g, key] of graphicKeys(edl.graphics)) {
      if (!painter.canDraw(g)) {
        // An animation has already been told of.
        if (g.type === "image")
          warn(
            tr(
              `graphic « ${g.id} » left out: its picture cannot be read (${g.src})`,
              `graphisme « ${g.id} » laissé de côté : son image est illisible (${g.src})`,
            ),
          );
        if (g.type === "filter")
          warn(
            tr(
              `filter « ${g.id} » left out: it changes the shot, it has no layer of its own`,
              `filtre « ${g.id} » laissé de côté : il change le plan, il n'a pas de calque à lui`,
            ),
          );
        if (g.type === "space" || g.type === "decor" || g.type === "cutout")
          warn(
            tr(
              `graphic « ${g.id} » left out: it is around the person, it has no layer of its own`,
              `graphisme « ${g.id} » laissé de côté : il entoure la personne, il n'a pas de calque à lui`,
            ),
          );
        continue;
      }
      if (painter.readsShot(g))
        try {
          const shot = picture();
          await drawShot(shot, edl, timeline, g.fromFrame, { baseDir: o.baseDir, looks });
          painter.readShot(shot, g);
        } catch (e) {
          const why = (e as Error).message.split("\n")[0];
          warn(
            tr(
              `graphic « ${g.id} » in light ink: the shot under it cannot be read (${why})`,
              `graphisme « ${g.id} » en encre claire : le plan dessous est illisible (${why})`,
            ),
          );
        }
      // The key, so that a repeated id is named after its rank whether the others are drawn or not.
      const name = fileName(key.replace("#", "_"), names);
      if (await writeLayer(edl, g, painter, ctx, join(work, name), warn)) written.push([key, name]);
      // A drawing that threw may have left saves open: nothing of them for the next one.
      else ctx = picture();
    }
    for (const [key, name] of written) {
      await rename(join(work, name), join(outDir, name));
      layers.set(key, join(outDir, name));
    }
  } finally {
    painter.close();
    if (work) await rm(work, { recursive: true, force: true });
    // Nothing could be drawn: no empty folder is left behind (one with files in it stays).
    if (layers.size === 0) await rmdir(outDir).catch(() => {});
  }
  return layers;
}

/** What a graphic lays on the frame at one instant: its own pixels alone, at a small size (RGBA, not multiplied). */
export interface Ink {
  graphic: Graphic;
  frame: number;
  data: Uint8ClampedArray;
}

/** Each graphic drawn alone at the asked frames, as the render draws it: for checking, nothing is written. */
export async function inkGraphics(
  edl: Edl,
  o: { baseDir: string; registry?: PresetRegistry; width: number; frames: (g: Graphic) => number[] },
  visit: (ink: Ink) => void,
): Promise<{ width: number; height: number }> {
  const { width: W, height: H } = edl.output;
  const size = { width: o.width, height: Math.round((H * o.width) / W) };
  const registry = o.registry ?? (await PresetRegistry.load());
  const captions = new CaptionTimeline(edl, registry);
  const painter = new GraphicsPainter(edl, W, H, editTheme(registry, edl), captions, "veil");
  try {
    await painter.load(o.baseDir, () => {});
    const full = createCanvas(W, H).getContext("2d") as CanvasRenderingContext2D;
    const small = createCanvas(size.width, size.height).getContext("2d") as CanvasRenderingContext2D;
    full.quality = "good";
    for (const g of edl.graphics) {
      if (!painter.canDraw(g)) continue;
      for (const frame of o.frames(g)) {
        full.clearRect(0, 0, W, H);
        painter.draw(full, frame, g);
        if (!painter.canDraw(g)) break;
        small.clearRect(0, 0, size.width, size.height);
        small.drawImage(full.canvas as never, 0, 0, size.width, size.height);
        visit({ graphic: g, frame, data: small.getImageData(0, 0, size.width, size.height).data });
        await nextTurn();
      }
      painter.release(g);
    }
  } finally {
    painter.close();
  }
  return size;
}
