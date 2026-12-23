/**
 * The graphics of an edit as clips on their own, for a professional editor's timeline: ProRes 4444
 * with a straight alpha, drawn by the painter of the final render on a transparent picture, one
 * graphic at a time.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { CaptionTimeline } from "@cutkiller/captions";
import { type Edl, type Graphic, tr } from "@cutkiller/core";
import { confinePath, ffmpegBin, waitFor } from "@cutkiller/media";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas } from "canvas";
import { GraphicsPainter } from "./graphics";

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

/** A file name made of the graphic's id, which no other graphic has, whatever the file system. */
function fileName(id: string, taken: Set<string>): string {
  const safe =
    id
      .replace(/[^A-Za-z0-9_.-]+/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 100) || "graphic";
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

/** One transparent clip per graphic in `outDir`: graphic id → file. */
export async function renderGraphicLayers(edl: Edl, o: LayerOptions): Promise<Map<string, string>> {
  const layers = new Map<string, string>();
  if (edl.graphics.length === 0) return layers;
  const { width: W, height: H } = edl.output;
  const warn = o.onProblem ?? ((m: string) => console.error(`⚠ [graphics.layers] ${m}`));
  const outDir = confinePath(o.outDir);
  // As the final render makes them, in its order: the painter registers its fonts before any canvas.
  const registry = o.registry ?? (await PresetRegistry.load());
  const captions = new CaptionTimeline(edl, registry);
  const theme = edl.output.theme ? themeOf(registry, edl.output.theme) : undefined;
  const painter = new GraphicsPainter(edl, W, H, theme, captions);
  let work: string | undefined;
  try {
    await painter.load(o.baseDir, warn);
    const ctx = createCanvas(W, H).getContext("2d") as CanvasRenderingContext2D;
    ctx.quality = "good";
    await mkdir(outDir, { recursive: true });
    // Written aside then moved: never half a clip, nor a write through a link already there.
    work = await mkdtemp(join(outDir, ".tmp-"));
    const names = new Set<string>();
    for (const g of edl.graphics) {
      if (layers.has(g.id)) {
        warn(
          tr(
            `graphic « ${g.id} » left out: another one has the same id`,
            `graphisme « ${g.id} » laissé de côté : un autre porte le même identifiant`,
          ),
        );
        continue;
      }
      if (!painter.canDraw(g)) {
        // An animation has already been told of.
        if (g.type === "image")
          warn(
            tr(
              `graphic « ${g.id} » left out: its picture cannot be read (${g.src})`,
              `graphisme « ${g.id} » laissé de côté : son image est illisible (${g.src})`,
            ),
          );
        continue;
      }
      const name = fileName(g.id, names);
      const part = join(work, name);
      if (!(await writeLayer(edl, g, painter, ctx, part, warn))) continue;
      await rename(part, join(outDir, name));
      layers.set(g.id, join(outDir, name));
    }
  } finally {
    painter.close();
    if (work) await rm(work, { recursive: true, force: true });
    // Nothing could be drawn: no empty folder is left behind (one with files in it stays).
    if (layers.size === 0) await rmdir(outDir).catch(() => {});
  }
  return layers;
}
