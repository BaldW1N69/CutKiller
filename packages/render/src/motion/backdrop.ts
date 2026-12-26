/** What stands behind a drawing that takes the frame. */
import { type Canvas, createCanvas, type Image, type ImageData } from "canvas";
import type { MotionDraw } from "./index";
import { clamp01, ease, withAlpha } from "./kit";

/**
 * What is under a drawing that takes the frame: « shot », the running shot, which it blurs and
 * darkens; « veil », nothing yet, for a layer laid over the shot later: it only darkens, half
 * transparent; « panel », nothing: a plain panel of the theme.
 */
export type Under = "shot" | "veil" | "panel";

/** It comes in over this long (s). */
const COVER_S = 0.45;
/** How much larger than the frame a picture is, to slide behind the drawing. */
const DRIFT = 0.05;
/** How dark a picture is made. */
const DARKEN = 0.55;
/** How much of the theme's panel covers the shot: its own colours keep 4.5:1 over a white one. */
const VEIL = 0.71;
/** How much darker the corners of the shot are. */
const VIGNETTE = 0.45;
/** Cells across the shorter side of the blurred shot, and how many of them it is blurred over. */
const CELLS = 36;
const BLUR = 2;
/** Pixels of the shot read in each cell, along each side. */
const READ = 3;
/** Shorter side of the blurred shot as it is made (px), then laid down in blocks too soft to be seen. */
const COARSE = 180;

/** What a full-frame drawing stands on, without its picture; `g` only owns what is kept for it. */
export type Ground = Pick<MotionDraw, "ctx" | "theme" | "W" | "H" | "under" | "cache"> & { g: object };

/** Reads the shot below, before anything is drawn over it, then lays the ground down when called. */
export function ground(d: Ground): () => void {
  const { ctx, under } = d;
  const shot = under === "shot" ? blurredShot(d) : undefined;
  return () => {
    ctx.save();
    if (shot) {
      ctx.imageSmoothingEnabled = false;
      ctx.scale(blockSide(d), blockSide(d));
      ctx.drawImage(shot, 0, 0);
    } else ctx.drawImage(under === "veil" ? veil(d) : panel(d), 0, 0);
    ctx.restore();
  };
}

export function backdrop(d: MotionDraw, s: number): void {
  const { ctx, theme, W, H, image } = d;
  const lay = image ? () => picture(d, image, s) : ground(d);
  ctx.save();
  if (theme.pace === "calm") ctx.globalAlpha *= clamp01(s / COVER_S);
  if (theme.pace === "lively") {
    // Up over the shot, a strip of the accent colour ahead of it.
    const rise = (1 - ease("ease-out-expo", s / COVER_S)) * H;
    if (rise > 0.5) {
      ctx.fillStyle = theme.accent;
      const top = rise - 0.02 * H;
      ctx.fillRect(0, top, W, Math.ceil(rise) - top);
    }
    if (rise > 0) {
      ctx.beginPath();
      ctx.rect(0, rise, W, H);
      ctx.clip();
    }
  }
  lay();
  ctx.restore();
}

/** The theme's panel, lit from above rather than a flat colour. */
const panel = ({ cache, g, theme, W, H }: Ground): Canvas =>
  cache.get(g, "panel", () => {
    const made = createCanvas(W, H);
    // Opaque: faster to lay down.
    const c = made.getContext("2d", { alpha: false });
    c.fillStyle = theme.background;
    c.fillRect(0, 0, W, H);
    const light = c.createRadialGradient(0.5 * W, 0.3 * H, 0, 0.5 * W, 0.3 * H, 0.75 * Math.max(W, H));
    light.addColorStop(0, withAlpha(theme.text, 0.1));
    light.addColorStop(1, withAlpha(theme.text, 0));
    c.fillStyle = light;
    c.fillRect(0, 0, W, H);
    return made;
  });

/** A darkened picture, larger than the frame and slid behind it: a zoom would scale it every frame. */
function picture({ ctx, cache, g, theme, W, H, fps }: MotionDraw, image: Image, s: number): void {
  const [w, h] = [Math.round(W * (1 + DRIFT)), Math.round(H * (1 + DRIFT))];
  const canvas = cache.get(g, "picture", () => {
    const made = createCanvas(w, h);
    const c = made.getContext("2d", { alpha: false });
    c.fillStyle = theme.background;
    c.fillRect(0, 0, w, h);
    const k = Math.max(w / image.width, h / image.height);
    const [sw, sh] = [w / k, h / k];
    c.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, 0, 0, w, h);
    c.fillStyle = `rgba(0,0,0,${DARKEN})`;
    c.fillRect(0, 0, w, h);
    return made;
  });
  // Along its longer side, never a still: whole pixels, as many each time, for it not to shake.
  const speed = Math.max(w - W, h - H) / (g.toFrame - g.fromFrame);
  const step = speed >= 1 ? 1 : 1 / Math.ceil(1 / speed);
  const slid = Math.floor(s * fps * step + 1e-6);
  const [x, y] = [Math.round((w - W) / 2), Math.round((h - H) / 2)];
  ctx.drawImage(canvas, W > H ? -slid : -x, W > H ? -y : -slid);
}

/** How much of the light is kept at a point of the frame (0 → 1): less towards the corners. */
const vignette = (x: number, y: number): number => {
  const far = Math.hypot(x - 0.5, y - 0.5) / Math.SQRT1_2;
  return 1 - VIGNETTE * ease("ease-in-out", (far - 0.35) / 0.65);
};

/** The panel, half transparent, as dark over a white shot as the blurred one is. */
const veil = ({ cache, g, theme, W, H }: Ground): Canvas =>
  cache.get(g, "veil", () => {
    const made = createCanvas(W, H);
    const c = made.getContext("2d");
    c.fillStyle = withAlpha(theme.background, VEIL);
    c.fillRect(0, 0, W, H);
    // The same darkness in the corners, by what is left to let through.
    c.scale(W, H);
    const dark = c.createRadialGradient(0.5, 0.5, 0, 0.5, 0.5, Math.SQRT1_2);
    for (let i = 0; i <= 12; i++) {
      const kept = vignette(0.5 + (i / 12) * 0.5, 0.5 + (i / 12) * 0.5);
      dark.addColorStop(i / 12, `rgba(0,0,0,${(1 - kept).toFixed(3)})`);
    }
    c.fillStyle = dark;
    c.fillRect(0, 0, 1, 1);
    return made;
  });

/** What the blurred shot is made in, the same for each frame. */
interface Blurred {
  /** Cells across and down. */
  cols: number;
  rows: number;
  /** The frame, `READ` pixels to a cell along each side. */
  read: Canvas;
  /** Red, green and blue of each cell, and as much room to work in. */
  light: Float32Array;
  spare: Float32Array;
  /** How much of its light each cell keeps. */
  kept: Float32Array;
  out: Canvas;
  pixels: ImageData;
  /** For each column of `out`, the first value of the cell on its left, and its distance to it. */
  left: Int32Array;
  away: Float32Array;
  /** What each pixel of `out` is rounded with, from -0.5 to 0.5. */
  dither: Float32Array;
}

/** How many pixels of the frame, along each side, one of the blurred shot covers. */
const blockSide = ({ W, H }: { W: number; H: number }) => Math.max(1, Math.round(Math.min(W, H) / COARSE));

/** Cell before a pixel among `size`, and how far past its middle it is (0 → 1); the ends are held. */
function between(i: number, size: number, cells: number): [cell: number, away: number] {
  const at = Math.min(cells - 1, Math.max(0, ((i + 0.5) * cells) / size - 0.5));
  const cell = Math.min(cells - 2, Math.floor(at));
  return [cell, at - cell];
}

function blurredIn({ W, H }: Ground): Blurred {
  const cell = Math.min(W, H) / CELLS;
  const [cols, rows] = [Math.round(W / cell), Math.round(H / cell)];
  const k = blockSide({ W, H });
  const out = createCanvas(Math.ceil(W / k), Math.ceil(H / k));
  const { width, height } = out;
  const across = Array.from({ length: width }, (_, x) => between(x, width, cols));
  return {
    cols,
    rows,
    read: createCanvas(cols * READ, rows * READ),
    light: new Float32Array(cols * rows * 3),
    spare: new Float32Array(cols * rows * 3),
    kept: Float32Array.from({ length: cols * rows }, (_, i) =>
      vignette(((i % cols) + 0.5) / cols, (Math.floor(i / cols) + 0.5) / rows),
    ),
    out,
    pixels: out.getContext("2d").createImageData(width, height),
    left: Int32Array.from(across, ([c]) => 3 * c),
    away: Float32Array.from(across, ([, a]) => a),
    dither: Float32Array.from({ length: width * height }, (_, i) => {
      const at = 0.06711056 * (i % width) + 0.00583715 * Math.floor(i / width);
      return ((52.9829189 * (at % 1)) % 1) - 0.5;
    }),
  };
}

/**
 * The frame as it is now, blurred, darkened, darker at its corners, `blockSide` times smaller.
 * Made very small, then enlarged: laying it down is most of what it costs.
 */
function blurredShot(d: Ground): Canvas {
  const { ctx, cache, g, theme } = d;
  const b = cache.get(g, "blurred", () => blurredIn(d));
  const { cols, rows, light, spare, out, pixels, left, away, dither } = b;
  const rc = b.read.getContext("2d", { alpha: false });
  rc.patternQuality = "bilinear";
  rc.drawImage(ctx.canvas, 0, 0, b.read.width, b.read.height);
  const wide = b.read.width;
  const px = rc.getImageData(0, 0, wide, b.read.height).data;
  light.fill(0);
  for (let y = 0, from = 0; y < rows * READ; y++) {
    const row = Math.floor(y / READ) * cols;
    for (let x = 0; x < wide; x++, from += 4) {
      const to = (row + Math.floor(x / READ)) * 3;
      for (let c = 0; c < 3; c++) (light[to + c] as number) += px[from + c] as number;
    }
  }
  // Three box blurs one after the other: as soft as a Gaussian one.
  for (let i = 0; i < 3; i++) {
    blurLines(light, spare, cols, rows, 3, 3 * cols);
    blurLines(spare, light, rows, cols, 3 * cols, 3);
  }
  const floor = [1, 3, 5].map((i) => VEIL * (Number.parseInt(theme.background.slice(i, i + 2), 16) || 0));
  for (let i = 0; i < light.length; i++) {
    // As dark as the veil on white, less so on what is dark already: a dark shot stays alive.
    const v = 1 - (light[i] as number) / (READ * READ * 255);
    const seen = (floor[i % 3] as number) + (1 - VEIL) * 255 * (1 - v * v);
    light[i] = seen * (b.kept[Math.floor(i / 3)] as number);
  }
  const row = new Float32Array(3 * cols);
  // Read once: each of these is a call into the canvas library.
  const { data } = pixels;
  const { width, height } = out;
  for (let y = 0, at = 0, to = 0; y < height; y++) {
    const [above, down] = between(y, height, rows);
    for (let i = 0, from = above * 3 * cols; i < row.length; i++, from++) {
      const v = light[from] as number;
      row[i] = v + down * ((light[from + 3 * cols] as number) - v);
    }
    for (let x = 0; x < width; x++, at++, to += 4) {
      const from = left[x] as number;
      const p = away[x] as number;
      const r = row[from] as number;
      const g = row[from + 1] as number;
      const b = row[from + 2] as number;
      // Rounded up here and down there: so soft and dark, it would show steps.
      const n = dither[at] as number;
      data[to] = r + p * ((row[from + 3] as number) - r) + n;
      data[to + 1] = g + p * ((row[from + 4] as number) - g) + n;
      data[to + 2] = b + p * ((row[from + 5] as number) - b) + n;
      data[to + 3] = 255;
    }
  }
  out.getContext("2d", { alpha: false }).putImageData(pixels, 0, 0);
  return out;
}

/** Averages each value with those `BLUR` cells before and after it in its line; the ends are held. */
function blurLines(
  from: Float32Array,
  to: Float32Array,
  length: number,
  lines: number,
  step: number,
  next: number,
): void {
  for (let l = 0; l < lines; l++)
    for (let c = 0; c < 3; c++) {
      const start = l * next + c;
      const end = start + (length - 1) * step;
      const [first, last] = [from[start] as number, from[end] as number];
      let sum = (BLUR + 1) * first;
      for (let i = 1; i <= BLUR; i++) sum += from[start + i * step] as number;
      for (let at = start; at <= end; at += step) {
        to[at] = sum / (2 * BLUR + 1);
        const [enters, leaves] = [at + (BLUR + 1) * step, at - BLUR * step];
        sum += enters > end ? last : (from[enters] as number);
        sum -= leaves < start ? first : (from[leaves] as number);
      }
    }
}
