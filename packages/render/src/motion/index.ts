/** The `motion` graphics (8 models): one drawing per file, a pure function of the timeline time. */
import type { Box, MotionGraphic, ThemeParams } from "@cutkiller/core";
import { type CanvasRenderingContext2D, createCanvas, type Image } from "canvas";
import { drawAnnotate } from "./annotate";
import { drawChart } from "./chart";
import { drawChecklist } from "./checklist";
import { drawHeadline } from "./headline";
import { type BlockCache, clamp01, ease, withAlpha } from "./kit";
import { drawLowerThird } from "./lower-third";
import { drawQuote } from "./quote";
import { drawRing } from "./ring";
import type { Scene } from "./scene";
import { drawSwap } from "./swap";

export interface MotionDraw {
  ctx: CanvasRenderingContext2D;
  g: MotionGraphic;
  theme: ThemeParams;
  /** Timeline time, in (fractional) frames. */
  t: number;
  W: number;
  H: number;
  fps: number;
  language?: string | undefined;
  /** Its `background`, loaded. */
  image?: Image;
  /** Layouts, texts and shadows kept while it is on screen; the caller forgets them afterwards. */
  cache: BlockCache;
}

/** Every drawing leaves in the same way, over this long (s). */
const EXIT_S = 0.25;
/** A backdrop comes in over this long (s). */
const COVER_S = 0.45;
/** How dark the picture behind a full-frame drawing is made. */
const DARKEN = 0.55;

export function drawMotion(d: MotionDraw): void {
  const { ctx, g, theme, t, W, H, fps } = d;
  if (t < g.fromFrame || t >= g.toFrame) return;
  const s = (t - g.fromFrame) / fps;
  const length = (g.toFrame - g.fromFrame) / fps;
  const exitS = Math.min(EXIT_S, length / 3);
  const exit = ease("ease-in-cubic", (s - (length - exitS)) / exitS);
  const base = Math.min(W, H);
  const over = g.zone === "over";
  const box = { x: g.box.x * W, y: g.box.y * H, w: g.box.w * W, h: g.box.h * H };
  const area = over ? inset(box, 0.028 * base) : clearOf(box, W, H);
  const scene: Scene = {
    ctx,
    g,
    theme,
    language: d.language,
    cache: d.cache,
    base,
    area,
    over,
    shade: over ? 2 : d.image ? 1 : 0,
    s,
    d: length,
    since: (i) => (t - (g.cues[i] ?? g.fromFrame)) / fps,
  };
  ctx.save();
  ctx.globalAlpha *= 1 - exit;
  if (over) {
    // Only the far end of a soft shadow gets this far.
    ctx.beginPath();
    ctx.rect(Math.ceil(box.x), Math.ceil(box.y), Math.floor(box.w), Math.floor(box.h));
    ctx.clip();
  } else backdrop(d, s, length);
  if (theme.pace === "lively") {
    const k = 1 - 0.04 * exit;
    ctx.translate(area.x + area.w / 2, area.y + area.h / 2);
    ctx.scale(k, k);
    ctx.translate(-area.x - area.w / 2, -area.y - area.h / 2);
  }
  const { content: c } = g;
  switch (c.model) {
    case "swap":
      drawSwap({ ...scene, c });
      break;
    case "annotate":
      drawAnnotate({ ...scene, c });
      break;
    case "chart":
      drawChart({ ...scene, c });
      break;
    case "ring":
      drawRing({ ...scene, c });
      break;
    case "checklist":
      drawChecklist({ ...scene, c });
      break;
    case "quote":
      drawQuote({ ...scene, c });
      break;
    case "lower-third":
      drawLowerThird({ ...scene, c });
      break;
    case "headline":
      drawHeadline({ ...scene, c });
      break;
  }
  ctx.restore();
}

/** Room for soft shadows, inside a box over the shot. */
function inset(box: Box, by: number): Box {
  const [x, y] = [Math.min(by, 0.08 * box.w), Math.min(by, 0.08 * box.h)];
  return { x: box.x + x, y: box.y + y, w: box.w - 2 * x, h: box.h - 2 * y };
}

/** The part of a box clear of the edges of the frame, and of the interface of a vertical player. */
function clearOf(box: Box, W: number, H: number): Box {
  const [side, top, bottom] = W < H ? [0.09, 0.14, 0.2] : [0.1, 0.12, 0.12];
  const [x0, y0] = [Math.max(box.x, side * W), Math.max(box.y, top * H)];
  const [x1, y1] = [Math.min(box.x + box.w, (1 - side) * W), Math.min(box.y + box.h, (1 - bottom) * H)];
  // A box wholly in those margins was put there on purpose.
  return x1 - x0 < 0.2 * W || y1 - y0 < 0.1 * H ? box : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** What a full-frame drawing stands on, in place of the shot: its picture darkened, or a plain panel. */
function backdrop(d: MotionDraw, s: number, length: number): void {
  const { ctx, theme, W, H, image, g } = d;
  const canvas = d.cache.get(g, "backdrop", () => {
    const made = createCanvas(W, H);
    // Opaque: scaled every frame, that is twice as fast.
    const c = made.getContext("2d", { alpha: false });
    c.fillStyle = theme.background;
    c.fillRect(0, 0, W, H);
    if (image) {
      const k = Math.max(W / image.width, H / image.height);
      const [sw, sh] = [W / k, H / k];
      c.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, 0, 0, W, H);
      c.fillStyle = `rgba(0,0,0,${DARKEN})`;
      c.fillRect(0, 0, W, H);
    } else {
      // Light from above rather than a flat colour.
      const light = c.createRadialGradient(0.5 * W, 0.3 * H, 0, 0.5 * W, 0.3 * H, 0.75 * Math.max(W, H));
      light.addColorStop(0, withAlpha(theme.text, 0.1));
      light.addColorStop(1, withAlpha(theme.text, 0));
      c.fillStyle = light;
      c.fillRect(0, 0, W, H);
    }
    return made;
  });
  const { pace } = theme;
  ctx.save();
  if (pace === "calm") ctx.globalAlpha *= clamp01(s / COVER_S);
  if (pace === "lively") {
    // Up over the shot, a strip of the accent colour ahead of it.
    const rise = (1 - ease("ease-out-expo", s / COVER_S)) * H;
    if (rise > 0.5) {
      ctx.fillStyle = theme.accent;
      ctx.fillRect(0, rise - 0.02 * H, W, H);
    }
    ctx.beginPath();
    ctx.rect(0, rise, W, H);
    ctx.clip();
  }
  if (image) {
    // A slow push in: never a still.
    const k = 1 + 0.05 * (s / length);
    ctx.translate(W / 2, H / 2);
    ctx.scale(k, k);
    ctx.translate(-W / 2, -H / 2);
  }
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
}
