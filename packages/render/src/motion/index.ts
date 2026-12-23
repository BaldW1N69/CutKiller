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
  /** In place of the shot: the band of the frame captions are still written in. */
  keepOff?: Box | undefined;
  /** Layouts, texts and shadows kept while it is on screen; the caller forgets them afterwards. */
  cache: BlockCache;
}

/** Every drawing leaves in the same way, over this long (s). */
const EXIT_S = 0.25;
/** All is in its place this long before it leaves (s). */
const SETTLED_S = 0.05;
/** However late its cue, nothing comes in faster than this (s). */
const FASTEST_S = 0.1;
/** Left free above and below the captions, as a fraction of the frame's height. */
const CAPTION_GAP = 0.015;
/** How much larger than the frame a picture behind a full-frame drawing is, to slide behind it. */
const DRIFT = 0.05;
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
  const area = over ? inset(box, 0.028 * base) : besides(clearOf(box, W, H), d.keepOff, H);
  const roomAfter = (from: number) => length - exitS - SETTLED_S - from;
  const hurried = (elapsed: number, needs: number) => {
    const room = Math.max(FASTEST_S, roomAfter(s - elapsed));
    return elapsed <= 0 || needs <= room ? elapsed : (elapsed * needs) / room;
  };
  const cueS = (i: number) => ((g.cues[i] ?? g.fromFrame) - g.fromFrame) / fps;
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
    since: (i, needs = 0) => hurried(s - cueS(i), needs),
    room: (i) => roomAfter(cueS(i)),
    hurried,
  };
  ctx.save();
  ctx.globalAlpha *= 1 - exit;
  if (over) {
    // Only the far end of a soft shadow gets this far.
    ctx.beginPath();
    ctx.rect(Math.ceil(box.x), Math.ceil(box.y), Math.floor(box.w), Math.floor(box.h));
    ctx.clip();
  } else backdrop(d, s);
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

/** The larger part of an area above or below the captions, all of it when there are none. */
function besides(area: Box, captions: Box | undefined, H: number): Box {
  if (!captions) return area;
  const above = Math.min(area.h, (captions.y - CAPTION_GAP) * H - area.y);
  const from = Math.max(area.y, (captions.y + captions.h + CAPTION_GAP) * H);
  const below = area.y + area.h - from;
  if (Math.max(above, below) <= 0) return area;
  return above >= below ? { ...area, h: above } : { ...area, y: from, h: below };
}

/** What a full-frame drawing stands on, in place of the shot: its picture darkened, or a plain panel. */
function backdrop(d: MotionDraw, s: number): void {
  const { ctx, theme, W, H, image, g } = d;
  // Made once, larger than the frame, and slid behind it: a zoom would scale it again every frame.
  const more = image ? 1 + DRIFT : 1;
  const [w, h] = [Math.round(W * more), Math.round(H * more)];
  const canvas = d.cache.get(g, "backdrop", () => {
    const made = createCanvas(w, h);
    // Opaque: faster to lay down.
    const c = made.getContext("2d", { alpha: false });
    c.fillStyle = theme.background;
    c.fillRect(0, 0, w, h);
    if (image) {
      const k = Math.max(w / image.width, h / image.height);
      const [sw, sh] = [w / k, h / k];
      c.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, 0, 0, w, h);
      c.fillStyle = `rgba(0,0,0,${DARKEN})`;
      c.fillRect(0, 0, w, h);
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
  // Along its longer side, never a still: whole pixels, as many each time, for it not to shake.
  const room = Math.max(w - W, h - H);
  const speed = room / (g.toFrame - g.fromFrame);
  const step = speed >= 1 ? 1 : 1 / Math.ceil(1 / speed);
  const slid = room > 0 ? Math.floor(s * d.fps * step + 1e-6) : 0;
  const [x, y] = [(w - W) / 2, (h - H) / 2];
  ctx.drawImage(canvas, W > H ? -slid : -Math.round(x), W > H ? -Math.round(y) : -slid);
  ctx.restore();
}
