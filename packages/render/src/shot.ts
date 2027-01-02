/** The filmed picture at one instant of an edit, graded, without anything drawn over it. */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gradeCube, gradeKey, LookParamsSchema, sceneLook } from "@cutkiller/color";
import { clipFrames, type Edl, type VideoClip } from "@cutkiller/core";
import { ffmpegBin, waitFor } from "@cutkiller/media";
import type { LayerPlan, MotionTimeline } from "@cutkiller/motion";
import type { PresetRegistry } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas } from "canvas";
import { FrameReader } from "./frames";
import { decoderArgs, decoderChain, paintLayer } from "./video";

/** Grades (exposure × balance, then the look) baked into one LUT per distinct grade, in folder `work`. */
export async function gradeFiles(
  edl: Edl,
  registry: PresetRegistry,
  work: string,
): Promise<Map<string, string>> {
  const looks = new Map<string, string>();
  for (const { color: c } of edl.video.flatMap((t) => t.clips)) {
    if (!c) continue;
    const key = gradeKey(c);
    if (looks.has(key)) continue;
    const preset = c.look ? registry.resolve(c.look) : undefined;
    const gains = c.balance.map((b) => 2 ** c.exposureEv * b) as [number, number, number];
    const cube = join(work, `grade-${looks.size}.cube`);
    await writeFile(
      cube,
      gradeCube(
        preset ? sceneLook(LookParamsSchema.parse(preset.params), c.contrast) : undefined,
        gains,
        preset?.name ?? "grade",
        c,
      ),
    );
    looks.set(key, cube);
  }
  return looks;
}

/** Picture `index` of a clip as the render has it, the last one there is when the source runs out. */
async function pictureOf(
  edl: Edl,
  clip: VideoClip,
  index: number,
  baseDir: string,
  looks: Map<string, string>,
) {
  const { width, height } = decoderChain(edl, clip, baseDir, 1, looks);
  const child = spawn(ffmpegBin(), decoderArgs(edl, clip, baseDir, 1, looks), {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const done = waitFor(child, `décodeur ${clip.id}`);
  done.catch(() => {});
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(width, height);
  try {
    const reader = new FrameReader(child.stdout, width * height * 4);
    let seen = false;
    for (let i = 0; i <= index; i++) {
      const frame = await reader.next();
      if (!frame) break;
      pixels.data.set(frame);
      seen = true;
    }
    if (!seen) {
      await done;
      throw new Error(`aucune image dans ${clip.id}`);
    }
    ctx.putImageData(pixels, 0, 0);
    return { canvas, width, height, k: 1 };
  } finally {
    child.kill("SIGKILL");
  }
}

/** Draws on `target` what is filmed at frame `f`: in a transition, the picture that comes in. */
export async function drawShot(
  target: CanvasRenderingContext2D,
  edl: Edl,
  timeline: MotionTimeline,
  f: number,
  o: { baseDir: string; looks: Map<string, string> },
): Promise<void> {
  const { width, height, fps } = edl.output;
  target.fillStyle = "#000";
  target.fillRect(0, 0, width, height);
  const at = (l: LayerPlan) =>
    l.image === "first" ? 0 : Math.min(clipFrames(l.clip, fps) - 1, Math.max(0, f - l.clip.at));
  for (const layer of timeline.layersAt(f).filter((l) => l.side !== "from"))
    paintLayer(target, edl, layer, await pictureOf(edl, layer.clip, at(layer), o.baseDir, o.looks), f);
}
