/**
 * A title in the depth of the shot. The person is cut out of the whole picture of the rush
 * (`depth.matte`), steps back and comes down to make room; the shot behind them is filled in and
 * goes slightly out of focus; the strong words rise between the two, the others stand in front.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import {
  type Aside,
  type Box,
  clipEnd,
  clipRect,
  type Depth,
  type Edl,
  type FontRef,
  type Graphic,
  type Palette,
  type Stand,
  sortedClips,
  type ThemeParams,
  tr,
} from "@cutkiller/core";
import { confinePath, ffmpegBin, mediaInput } from "@cutkiller/media";
import {
  CAMERA,
  type DepthGraphic,
  type DepthLine,
  type DepthSpan,
  depthLines,
  depthSpans,
  isDepthGraphic,
  matteName,
  placeIn,
  placeOf,
} from "@cutkiller/motion";
import { type Canvas, type CanvasRenderingContext2D, createCanvas } from "canvas";
import { FrameReader } from "../frames";
import { settle, TURN_S } from "../space";
import { paintSurround } from "../surround";
import { hashString } from "../texture";
import {
  blockAt,
  clamp01,
  drawText,
  ease,
  extents,
  GLIDE_S,
  glide,
  graphemes,
  hold,
  marker,
  SHADOW_PAD,
  shadowOf,
  spaced,
  textWidth,
  withAlpha,
} from "./kit";
import { CLIMB_S, STROKE_AT, STROKE_S, type Stage, wordText } from "./title-over";

/** The person goes back over this long (s). */
const OUT_S = 0.3;
/** How much nearer the person comes, slowly over the whole title. */
export const PERSON_DRIFT = 0.03;
/** The place behind them is this much larger, then less so, and goes the other way. */
const PLACE = { large: 0.16, less: 0.05, side: -0.036 };
/** Between two thick letters (s). */
const TURN_STEP_S = 0.06;
/** The words come nearer too, those in front faster than those behind. */
const HERO_DRIFT = 0.03;
const TAIL_DRIFT = 0.045;
/** Height over which the foot of someone who came up goes dark. */
const FOOT = 0.2;
/** The same, in a shot raised to clear its captions. */
const RAISED_FOOT = 0.22;
/** A letter rises over this long (s), each a little after the one before. */
const LETTER_S = 0.45;
const LETTER_STEP_S = 0.035;
/** Pictures a moving letter is the sum of, and how far apart they are (s). */
const TRAIL = 9;
const TRAIL_S = 0.0038;
/** The matte is read at this size at most (shorter side), and the shot behind is made that much smaller. */
const MATTE_SIDE = 1080;
const SMALL = 6;

const smooth = (p: number) => ease("ease-in-out", p);

/** Width and height of the ink of a line, for letters of 1 px. */
export function inkOfLine(text: string, font: FontRef, tracking: number): { w: number; h: number } {
  const ctx = createCanvas(8, 8).getContext("2d");
  const ink = extents(ctx, [text], font, 200);
  return { w: textWidth(ctx, text, font, 200, tracking) / 200, h: (ink.up + Math.max(0, ink.down)) / 200 };
}

/** FFmpeg arguments giving the graded pictures of a shot whole, at this size, as raw RGBA. */
export type Decode = (span: DepthSpan, size: { w: number; h: number }) => string[];

/** How the person of a drawing set in the shot stands. */
export const standOf = (g: Graphic): Depth | Aside | Stand | undefined =>
  g.type === "space" || g.type === "decor" || g.type === "filter" || g.type === "cutout"
    ? g.stand
    : g.type === "title" || g.type === "motion"
      ? (g.depth ?? g.aside)
      : undefined;

interface Film {
  g: Graphic;
  spans: DepthSpan[];
  path: string;
  size: { w: number; h: number };
  matte?: Reading;
  /** The shot being read. */
  shot?: Reading & { span: DepthSpan };
  /** Frames read. */
  read: number;
  /** The person at the frame read last, on nothing. */
  person: Canvas;
  /** The same picture whole, for a drawing whose shot shrinks to a window. */
  whole?: Canvas;
  /** Something was read. */
  seen: boolean;
}
interface Reading {
  process: ChildProcess;
  reader: FrameReader;
}

const read = (args: string[], size: number): Reading => {
  const process = spawn(ffmpegBin(), args, { stdio: ["ignore", "pipe", "ignore"] });
  // It then gives no picture: the title is drawn otherwise.
  process.on("error", () => {});
  return { process, reader: new FrameReader(process.stdout as NonNullable<ChildProcess["stdout"]>, size) };
};
const stop = (r: Reading | undefined) => {
  if (r?.process.exitCode === null) r.process.kill("SIGTERM");
};

/** The people the titles of an edit stand behind, read along with its frames. */
export class DepthFilms {
  private readonly films = new Map<Graphic, Film>();

  constructor(
    private readonly edl: Edl,
    baseDir: string,
    private readonly decode: Decode,
    /** Told of a title drawn without its depth. */
    warn: (m: string) => void,
  ) {
    for (const g of edl.graphics) {
      const set = standOf(g);
      if (!set) continue;
      const flat =
        g.type === "space" || g.type === "decor" || g.type === "filter" || g.type === "cutout"
          ? { en: "left out", fr: "laissé de côté" }
          : { en: "set flat", fr: "posé à plat" };
      const path = confinePath(resolve(baseDir, set.matte));
      const spans = depthSpans(edl, g.fromFrame, g.toFrame);
      const source = edl.sources[spans?.[0]?.clip.source ?? ""];
      const name = matteName(edl, g.fromFrame, g.toFrame);
      if (!spans || !source?.width || !source.height || basename(path) !== name)
        warn(
          tr(
            `« ${g.id} »: the edit has changed since its person was cut out, ${flat.en}`,
            `« ${g.id} » : le montage a changé depuis le détourage, ${flat.fr}`,
          ),
        );
      else if (!existsSync(path))
        warn(
          tr(
            `« ${g.id} »: ${set.matte} not found, ${flat.en}`,
            `« ${g.id} » : ${set.matte} introuvable, ${flat.fr}`,
          ),
        );
      else {
        const k = Math.min(1, MATTE_SIDE / Math.min(source.width, source.height));
        const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
        const size = { w: even(source.width), h: even(source.height) };
        this.films.set(g, {
          g,
          spans,
          path,
          size,
          read: 0,
          person: createCanvas(size.w, size.h),
          ...("window" in set && set.window && { whole: createCanvas(size.w, size.h) }),
          seen: false,
        });
      }
    }
  }

  /** Reads what the titles on screen at frame `f` need, in time order. */
  async prepare(
    f: number,
    /** Gains of the colours (red, green, blue) of a person who stands in another light. */
    lit: (g: Graphic) => readonly number[] | undefined = () => undefined,
  ): Promise<void> {
    for (const film of this.films.values()) {
      const { g, size, spans } = film;
      if (f >= g.toFrame) this.stop(film);
      if (f < g.fromFrame || f >= g.toFrame) continue;
      if (!film.matte) {
        const args = ["-v", "error", "-nostdin", ...mediaInput(film.path)];
        args.push("-vf", `scale=${size.w}:${size.h}`, "-pix_fmt", "gray", "-f", "rawvideo", "-");
        film.matte = read(args, size.w * size.h);
      }
      let grey: Buffer | null = null;
      let picture: Buffer | null = null;
      for (; film.read <= f - g.fromFrame; film.read++) {
        const at = g.fromFrame + film.read;
        const span = spans.find((s) => at >= s.from && at < s.from + s.frames) as DepthSpan;
        if (film.shot?.span !== span) {
          stop(film.shot);
          film.shot = { span, ...read(this.decode(span, size), 4 * size.w * size.h) };
        }
        grey = (await film.matte.reader.next()) ?? grey;
        picture = (await film.shot.reader.next()) ?? picture;
      }
      // Past the end of the rush, its last picture stays, as in the shot.
      if (!grey || !picture) continue;
      const ctx = film.person.getContext("2d");
      const data = ctx.createImageData(size.w, size.h);
      data.data.set(picture);
      film.whole?.getContext("2d").putImageData(data, 0, 0);
      // The faint part of the edge holds more of what was behind than of the person.
      const gains = lit(g);
      if (gains)
        for (let i = 0; i < data.data.length; i += 4)
          for (const k of [0, 1, 2])
            data.data[i + k] = Math.min(255, (data.data[i + k] as number) * (gains[k] as number));
      for (let i = 0; i < grey.length; i++)
        data.data[4 * i + 3] = Math.min(255, Math.max(0, ((grey[i] as number) - 72) * 1.6));
      ctx.putImageData(data, 0, 0);
      film.seen = true;
    }
  }

  /** How far the shot on screen was raised to clear its captions, as a fraction of the height. */
  raise(g: Graphic): number {
    const clip = this.films.get(g)?.shot?.span.clip;
    return clip?.fit === "cover" ? (clip.raise ?? 0) : 0;
  }

  /** How to draw the person of a title where they are in the shot, when they could be read. */
  of(g: Graphic): ((ctx: CanvasRenderingContext2D, t: number) => void) | undefined {
    const film = this.films.get(g);
    const clip = film?.shot?.span.clip;
    if (!film?.seen || !clip) return undefined;
    return (ctx, t) => {
      const f = g.fromFrame + film.read - 1;
      const { width: W, height: H } = this.edl.output;
      const place = placeOf(this.edl, clip, f, t);
      const [[x0, y0], [x1, y1]] = [place(0, 0), place(1, 1)];
      const { w, h } = film.size;
      ctx.save();
      if (clip.box) {
        const r = clipRect(this.edl, clip);
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
      }
      ctx.drawImage(film.person, 0, 0, w, h, x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H);
      ctx.restore();
    };
  }

  /** How to draw the shot of a title on its way to its window, and the person who comes out of it. */
  window(g: Graphic): Windowed | undefined {
    const film = this.films.get(g);
    const clip = film?.shot?.span.clip;
    const set = standOf(g);
    const window = set && "box" in set ? set.window : undefined;
    if (!film?.seen || !film.whole || !clip || !window) return undefined;
    const { whole, person, size } = film;
    // From where the shot stands: the whole frame, or a window already.
    const stood = clip.box ?? { x: 0, y: 0, w: 1, h: 1 };
    const draw: Windowed = (ctx, t, q, grown, only) => {
      const { width: W, height: H } = this.edl.output;
      const { box } = window;
      const from = placeOf(this.edl, clip, g.fromFrame + film.read - 1, t);
      const to = placeIn(window);
      const between = (a: number, b: number) => a + (b - a) * q;
      const at = (x: number, y: number) => {
        const [[ax, ay], [bx, by]] = [from(x, y), to(x, y)];
        // Slowly nearer, from the middle of the foot: the head comes up a little more.
        const [nx, ny] = [0.5 + (bx - 0.5) * grown, box.y + box.h + (by - box.y - box.h) * grown];
        return [between(ax, nx) * W, between(ay, ny) * H] as const;
      };
      const [[x0, y0], [x1, y1]] = [at(0, 0), at(1, 1)];
      const edge = {
        y: between(stood.y, box.y) * H,
        bottom: between(stood.y + stood.h, box.y + box.h) * H,
      };
      ctx.save();
      ctx.beginPath();
      if (only) ctx.rect(0, 0, W, edge.y);
      else ctx.rect(0, edge.y, W, edge.bottom - edge.y);
      ctx.clip();
      ctx.drawImage(only ? person : whole, 0, 0, size.w, size.h, x0, y0, x1 - x0, y1 - y0);
      ctx.restore();
      return { top: edge.y, foot: Math.min(edge.bottom, y1) };
    };
    if (clip.surround)
      draw.around = (ctx, t) => {
        const { width: W, height: H } = this.edl.output;
        const place = placeOf(this.edl, clip, g.fromFrame + film.read - 1, t);
        const [[x0, y0], [x1, y1]] = [place(0, 0), place(1, 1)];
        // The part of the rush seen in the window.
        const part = {
          x: ((stood.x - x0) / (x1 - x0)) * size.w,
          y: ((stood.y - y0) / (y1 - y0)) * size.h,
          w: (stood.w / (x1 - x0)) * size.w,
          h: (stood.h / (y1 - y0)) * size.h,
        };
        paintSurround(ctx, whole, part, W, H);
      };
    return draw;
  }

  /** Whether the title leaves with its shot: the cut takes it away, nothing else has to. */
  cut(g: Graphic): boolean {
    const clips = sortedClips(this.edl.video[0]?.clips ?? []);
    return clips.some((c) => clipEnd(c, this.edl.output.fps) === g.toFrame);
  }

  private stop(film: Film): void {
    stop(film.matte);
    stop(film.shot);
  }

  close(): void {
    for (const film of this.films.values()) this.stop(film);
  }
}

/**
 * Draws a shot `q` of the way to its window, `grown` times as large there: the picture, or `only`
 * the person where they come out of it. Gives where its picture starts and ends (px).
 */
interface Windowed {
  (
    ctx: CanvasRenderingContext2D,
    t: number,
    q: number,
    grown: number,
    only?: boolean,
  ): { top: number; foot: number };
  /** What was around the shot, when it stood in a window before. */
  around?: (ctx: CanvasRenderingContext2D, t: number) => void;
}

/** Letters of a line at their size, and where each starts. */
interface Letters {
  px: number;
  baseline: number;
  /** Middle of the line, from which it grows. */
  mid: { x: number; y: number };
  font: FontRef;
  fill: string;
  /** Letters, and their rank among those of the line. */
  words: {
    x: number;
    w: number;
    text: string;
    count?: number | undefined;
    at: number;
    letters: { text: string; x: number }[];
  }[];
  shadow: Canvas;
  pad: number;
  left: number;
}

function letters(
  ctx: CanvasRenderingContext2D,
  line: DepthLine,
  box: Box,
  font: FontRef,
  fill: string,
  { W, H, theme, fps }: Stage,
  from: number,
): Letters {
  const { tracking } = theme;
  const one = inkOfLine(line.text, font, tracking);
  const px = Math.min((box.w * W) / one.w, (box.h * H) / one.h);
  const ink = extents(ctx, [line.text], font, px);
  const baseline = (box.y + box.h) * H - Math.max(0, ink.down);
  const width = one.w * px;
  const left = (box.x + box.w / 2) * W - width / 2;
  const space = textWidth(ctx, " ", font, px, 0) + 2 * tracking * px;
  let x = left;
  const words = line.words.map((w) => {
    const wide = textWidth(ctx, w.text, font, px, tracking);
    const apart = w.count === undefined && spaced(w.text);
    const placed = {
      x,
      w: wide,
      text: w.text,
      count: w.count,
      at: (w.fromFrame - from) / fps,
      letters: apart ? graphemes(ctx, w.text, font, px, tracking) : [{ text: w.text, x: 0 }],
    };
    x += wide + space;
    return placed;
  });
  const block = blockAt(ctx, line.text, font, px, tracking);
  return {
    px,
    baseline,
    mid: { x: left + width / 2, y: baseline - ink.up / 2 },
    font,
    fill,
    words,
    shadow: shadowOf(block, font, tracking),
    pad: Math.ceil(SHADOW_PAD * px),
    left,
  };
}

function drawShadow(ctx: CanvasRenderingContext2D, l: Letters, tracking: number, alpha: number): void {
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  const text = l.words.map((w) => w.text).join(" ");
  const up = blockAt(ctx, text, l.font, l.px, tracking).lines[0]?.baseline ?? 0;
  ctx.drawImage(l.shadow, l.left - l.pad, l.baseline - up - l.pad);
}

/** A line, its letters rising one after the other, blurred along their way. */
function drawLetters(
  ctx: CanvasRenderingContext2D,
  l: Letters,
  s: number,
  stage: Stage,
  o: { grow: number; alpha: number; aside: number; away: number; shade: number },
): void {
  const { pace, tracking } = stage.theme;
  const step = pace === "still" ? 0 : LETTER_STEP_S;
  const style = { font: l.font, px: l.px, tracking: 0, fill: l.fill };
  ctx.save();
  ctx.translate(l.mid.x + o.aside, l.mid.y + o.away);
  ctx.scale(o.grow, o.grow);
  ctx.translate(-l.mid.x, -l.mid.y);
  // Its shadow comes under the line once the last letter is about there.
  const landed = clamp01((s - Math.max(...l.words.map((w) => w.at + w.letters.length * step)) - 0.12) / 0.35);
  drawShadow(ctx, l, tracking, o.alpha * landed * o.shade);
  for (const w of l.words) {
    if (s < w.at) continue;
    if (w.count !== undefined) {
      const text = wordText({ text: w.text, fromFrame: 0, count: w.count }, s - w.at, stage.language);
      ctx.globalAlpha = o.alpha * clamp01((s - w.at) / 0.1);
      const x = w.x + w.w - textWidth(ctx, text, l.font, l.px, tracking);
      drawText(ctx, text, x, l.baseline, { ...style, tracking });
      continue;
    }
    w.letters.forEach((c, k) => {
      const at = w.at + k * step;
      const p = (back: number) =>
        pace === "still" ? Number(s >= at) : ease("ease-out-expo", (s - back - at) / LETTER_S);
      if (p(0) > 0.995) {
        ctx.globalAlpha = o.alpha;
        drawText(ctx, c.text, w.x + c.x, l.baseline, style);
        return;
      }
      for (let i = 0; i < TRAIL; i++) {
        const q = p(i * TRAIL_S);
        if (q <= 0) continue;
        ctx.globalAlpha = o.alpha * 0.22 * clamp01((s - at) / 0.1);
        drawText(ctx, c.text, w.x + c.x, l.baseline + 0.85 * l.px * (1 - q), style);
      }
    });
  }
  ctx.restore();
}

interface Level {
  w: number;
  h: number;
  /** Red, green and blue, multiplied by what is seen (`a`) until they are filled in. */
  c: Float32Array[];
  a: Float32Array;
}
const levelOf = (w: number, h: number): Level => ({
  w,
  h,
  c: [0, 1, 2].map(() => new Float32Array(w * h)),
  a: new Float32Array(w * h),
});

/**
 * The shot without the person, small: every pixel they hide takes the colour of what is around
 * them (averages at coarser and coarser scales), softer the further it is from what is seen.
 */
export function withoutPerson(
  shot: Uint8ClampedArray,
  alpha: Float32Array,
  w: number,
  h: number,
): Float32Array[] {
  const first = levelOf(w, h);
  for (let i = 0; i < w * h; i++) {
    const seen = 1 - (alpha[i] as number);
    first.a[i] = seen;
    for (let k = 0; k < 3; k++) (first.c[k] as Float32Array)[i] = (shot[4 * i + k] as number) * seen;
  }
  const planesOf = (l: Level) => [l.a, ...l.c];
  const levels = [first];
  for (let l = first; l.w > 1 || l.h > 1; ) {
    const next = levelOf(Math.ceil(l.w / 2), Math.ceil(l.h / 2));
    for (const [k, from] of planesOf(l).entries()) {
      const to = planesOf(next)[k] as Float32Array;
      for (let y = 0; y < l.h; y++)
        for (let x = 0; x < l.w; x++) {
          const j = (y >> 1) * next.w + (x >> 1);
          to[j] = (to[j] as number) + (from[y * l.w + x] as number) / 4;
        }
    }
    // What little is seen counts for the whole of a cell: a hole takes the colours next to it.
    for (let j = 0; j < next.a.length; j++) {
      const a = next.a[j] as number;
      const k = a > 0 ? Math.min(1, 4 * a) / a : 0;
      for (const p of planesOf(next)) p[j] = (p[j] as number) * k;
    }
    levels.push(next);
    l = next;
  }
  // Back up: what is missing at a scale comes from the coarser one, blended between its cells.
  let coarser: Level | undefined;
  for (const l of levels.reverse()) {
    for (let k = 0; k < 3; k++) {
      const c = l.c[k] as Float32Array;
      if (!coarser) {
        c[0] = (c[0] as number) / Math.max(1e-4, l.a[0] as number);
        continue;
      }
      const [from, bw, bh] = [coarser.c[k] as Float32Array, coarser.w, coarser.h];
      for (let y = 0; y < l.h; y++) {
        const fy = Math.max(0, y / 2 - 0.25);
        const y0 = Math.min(bh - 1, Math.floor(fy));
        const y1 = Math.min(bh - 1, y0 + 1);
        const v = fy - y0;
        for (let x = 0; x < l.w; x++) {
          const i = y * l.w + x;
          const missing = 1 - (l.a[i] as number);
          if (missing <= 0) continue;
          const fx = Math.max(0, x / 2 - 0.25);
          const x0 = Math.min(bw - 1, Math.floor(fx));
          const x1 = Math.min(bw - 1, x0 + 1);
          const u = fx - x0;
          const up = (1 - u) * (from[y0 * bw + x0] as number) + u * (from[y0 * bw + x1] as number);
          const low = (1 - u) * (from[y1 * bw + x0] as number) + u * (from[y1 * bw + x1] as number);
          c[i] = (c[i] as number) + missing * ((1 - v) * up + v * low);
        }
      }
    }
    coarser = l;
  }
  return first.c;
}

/** One box blur along lines of `n` cells `step` apart, `m` of them `line` apart. */
function blurLines(
  p: Float32Array,
  n: number,
  m: number,
  step: number,
  line: number,
  r: number,
): Float32Array {
  const to = new Float32Array(p.length);
  for (let j = 0; j < m; j++) {
    const start = j * line;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += p[start + Math.min(n - 1, Math.max(0, i)) * step] as number;
    for (let i = 0; i < n; i++) {
      to[start + i * step] = sum / (2 * r + 1);
      sum += p[start + Math.min(n - 1, i + r + 1) * step] as number;
      sum -= p[start + Math.max(0, i - r) * step] as number;
    }
  }
  return to;
}
/** A plane blurred `r` cells around, `times` over. */
export function blurred(p: Float32Array, w: number, h: number, r: number, times = 1): Float32Array {
  let out = p;
  for (let i = 0; i < times; i++) out = blurLines(blurLines(out, w, h, 1, w, r), h, w, w, 1, r);
  return out;
}

/** What is behind the person, their shadow and the colour of the night around them, for one frame. */
export interface Behind {
  /** The shot without them: as it is, transparent where it is seen anyway. */
  near: CanvasRenderingContext2D;
  /** The same, out of focus. */
  far: CanvasRenderingContext2D;
  shadow: CanvasRenderingContext2D;
  /** Where they are laid together. */
  mix: CanvasRenderingContext2D;
  /** The whole place, for a view that moves in it. */
  place?: Canvas;
  /** Frame they were made for. */
  made?: { g: Graphic; f: number };
}
export function behindOf(W: number, H: number): Behind {
  const of = () => createCanvas(Math.ceil(W / SMALL), Math.ceil(H / SMALL)).getContext("2d");
  return { near: of(), far: of(), shadow: of(), mix: of() };
}

export function fillBehind(
  ctx: CanvasRenderingContext2D,
  person: (ctx: CanvasRenderingContext2D) => void,
  b: Behind,
): void {
  const { near, far, shadow } = b;
  const { width: W, height: H } = ctx.canvas;
  const { width: w, height: h } = near.canvas;
  near.drawImage(ctx.canvas as Canvas, 0, 0, w, h);
  shadow.clearRect(0, 0, w, h);
  shadow.save();
  shadow.scale(w / W, h / H);
  person(shadow);
  shadow.restore();
  const shot = near.getImageData(0, 0, w, h);
  const cut = shadow.getImageData(0, 0, w, h);
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = (cut.data[4 * i + 3] as number) / 255;
  // A little around them too: their edge is in the colours next to it.
  const around = blurred(alpha, w, h, 3);
  for (let i = 0; i < around.length; i++) around[i] = Math.min(1, (around[i] as number) * 8);
  const filled = withoutPerson(shot.data, around, w, h);
  const soft = filled.map((p) => blurred(p, w, h, 7, 3));
  const dark = blurred(alpha, w, h, 5, 2);
  const out = far.createImageData(w, h);
  for (let i = 0; i < alpha.length; i++) {
    for (let k = 0; k < 3; k++) {
      shot.data[4 * i + k] = (filled[k] as Float32Array)[i] as number;
      out.data[4 * i + k] = (soft[k] as Float32Array)[i] as number;
      cut.data[4 * i + k] = 0;
    }
    shot.data[4 * i + 3] = 255 * (around[i] as number);
    out.data[4 * i + 3] = 255;
    cut.data[4 * i + 3] = 255 * (dark[i] as number);
  }
  near.putImageData(shot, 0, 0);
  far.putImageData(out, 0, 0);
  shadow.putImageData(cut, 0, 0);
}

/** The colour of a shot, as it would be at night: the words stand out and the light stays its own. */
function nightOf(far: CanvasRenderingContext2D): string {
  const { width: w, height: h } = far.canvas;
  const { data } = far.getImageData(0, 0, w, h);
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4)
    for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + (data[i + k] as number);
  const mean = sum.map((v) => v / (w * h));
  const grey = mean.reduce((a, v) => a + v, 0) / 3;
  const hex = mean.map((v) => {
    const deep = Math.max(0, grey + 1.7 * (v - grey)) * Math.min(1, 26 / Math.max(1, grey));
    return Math.round(Math.min(60, deep)).toString(16).padStart(2, "0");
  });
  return `#${hex.join("")}`;
}

/** What a drawing set in the shot has around it. */
interface Setting {
  /** Seconds since it appeared. */
  s: number;
  /** How far the person has stepped back (0 → 1 → 0). */
  q: number;
  /** Of the whole of it, how much is past. */
  drift: number;
  /** How far it is on its way out. */
  leaving: number;
  night: string;
  /** What is written there is over a bright picture, left as it is. */
  bright: boolean;
  /** Draws the person, in front of what was drawn so far. */
  stand: () => void;
}

/** How far a drawing set in the shot is on its way at a time. */
function progress(g: Graphic, t: number, fps: number, theme: ThemeParams, cut: boolean, beside: boolean) {
  const s = (t - g.fromFrame) / fps;
  const d = (g.toFrame - g.fromFrame) / fps;
  const still = theme.pace === "still";
  const leaving = cut || still ? 0 : clamp01((s - (d - OUT_S)) / OUT_S);
  // What stands beside them is gone before they come back over its place.
  const back = beside ? clamp01((leaving - 0.25) / 0.75) : leaving;
  const q = still ? 1 : glide(s, Math.min(GLIDE_S, d / 3)) * (1 - smooth(back));
  return { s, d, leaving, q, drift: still ? 0 : clamp01(s / d) };
}

/** Where a drawing is from its place, in fractions of the frame, and its scale. */
function wayOf(aside: Aside, s: number, leaving: number, still: boolean) {
  const late = still ? 0 : 1 - glide(s);
  const [gx, gy] = goneBy(aside.leave, ease("ease-in-cubic", leaving));
  return {
    x: gx + (aside.enter === "side" ? (aside.x < 0 ? 1 : -1) * 0.9 * late : 0),
    y: gy + (aside.enter === "rise" ? 0.8 * aside.box.h * late : 0),
    scale: aside.enter === "depth" ? 1 - 0.35 * late : 1,
  };
}

/** How fast the quickest part of a drawing set in the shot goes at frame `f`, person included (px a frame). */
export function setSpeed(
  g: Graphic,
  f: number,
  stage: Pick<Stage, "W" | "H" | "fps" | "theme">,
  cut: boolean,
) {
  const set = standOf(g);
  if (!set) return 0;
  const { W, H, fps, theme } = stage;
  const aside = "box" in set ? set : undefined;
  const [a, b] = [f - 0.5, f + 0.5].map((t) =>
    progress(g, Math.max(g.fromFrame, t), fps, theme, cut, !!aside),
  ) as [ReturnType<typeof progress>, ReturnType<typeof progress>];
  const lines =
    "space" in set && set.space === "volume" && isDepthGraphic(g) ? depthLines(g, fps) : undefined;
  if (lines && theme.pace !== "still") {
    // Their letters turn about themselves: what is at their edge goes by the height of the word.
    const turns = lines.hero.words.map(({ fromFrame: at }) => {
      const [p, n] = [f - 0.5, f + 0.5].map((x) => settle((x - at) / fps / TURN_S)) as [number, number];
      return Math.abs(n - p);
    });
    const letters = 0.9 * (set as Depth).hero.h * H * Math.max(...turns);
    return Math.max(letters, Math.abs(set.shift) * H * Math.abs(b.q - a.q));
  }
  const reach = aside?.window
    ? WINDOW_REACH * H
    : Math.hypot((aside?.x ?? 0) * W, Math.abs(set.shift) * H + Math.abs(set.scale - 1) * H);
  const person = reach * Math.abs(b.q - a.q);
  if (!aside) return person;
  const still = theme.pace === "still";
  const [from, to] = [wayOf(aside, a.s, a.leaving, still), wayOf(aside, b.s, b.leaving, still)];
  if (aside.enter === "stroke" && g.type === "title") {
    // Each word climbs from the line at most over the height of the whole.
    const climbs = g.lines.flatMap((l) =>
      l.words.map(({ fromFrame: at }) =>
        f < at ? 0 : glide((f + 0.5 - at) / fps, CLIMB_S) - glide((f - 0.5 - at) / fps, CLIMB_S),
      ),
    );
    return Math.max(person, 0.7 * aside.box.h * H * Math.max(...climbs));
  }
  const grown = (Math.abs(to.scale - from.scale) * Math.max(aside.box.w * W, aside.box.h * H)) / 2;
  return Math.max(person, Math.hypot((to.x - from.x) * W, (to.y - from.y) * H) + grown);
}

/** Lays the shot without its person, out of focus, darker around `light` than there. */
export function setting(
  ctx: CanvasRenderingContext2D,
  g: Graphic,
  t: number,
  stage: Stage,
  person: NonNullable<ReturnType<DepthFilms["of"]>>,
  made: Behind,
  cut: boolean,
  o: Pick<Depth, "shift" | "scale" | "space"> & {
    x?: number;
    box?: Box;
    hero?: Box;
    raise?: number;
    calm?: boolean;
  },
): Setting {
  const { W, H, fps, theme, cache } = stage;
  const { s, leaving, q, drift } = progress(g, t, fps, theme, cut, !!o.box);

  const f = Math.round(t);
  if (made.made?.g !== g || made.made.f !== f) {
    fillBehind(ctx, (c) => person(c, t), made);
    made.made = { g, f };
  }
  // Behind them as filled in; the shot around goes a little out of focus, and darker towards the
  // edges, so that the words hold whatever it is. Laid together small, then over the frame once.
  const night = cache.get(g, "night", () => nightOf(made.far));
  const written = o.box ?? o.hero;
  const bright = !!stage.palette && !!written && cache.get(g, "bright", () => isBright(made.far, written));
  const { mix } = made;
  const { width: w, height: h } = mix.canvas;
  mix.clearRect(0, 0, w, h);
  mix.drawImage(made.near.canvas, 0, 0);
  // Small texts want nothing to read behind them, a sign on the wall least of all.
  mix.globalAlpha = (o.box ? 0.96 : 0.75) * q;
  mix.drawImage(made.far.canvas, 0, 0);
  mix.globalAlpha = 1;
  const base = Math.max(w, h);
  const { box } = o;
  const [cx, cy] = box ? [(box.x + box.w / 2) * w, (box.y + box.h / 2) * h] : [w / 2, 0.43 * h];
  // Dark ink reads on a bright picture: it keeps its light.
  const dim = bright ? 0 : box ? cache.get(g, "dim", () => dimFor(made.far, box)) : 0.3;
  const fall = mix.createRadialGradient(cx, cy, 0.1 * base, cx, cy, 0.72 * base);
  fall.addColorStop(0, withAlpha(night, (o.calm ? 0.12 : dim) * q));
  fall.addColorStop(1, withAlpha(night, (bright ? 0 : o.calm ? 0.55 : Math.max(0.82, dim)) * q));
  mix.fillStyle = fall;
  mix.fillRect(0, 0, w, h);
  ctx.drawImage(mix.canvas, 0, 0, W, H);
  // The view goes from one side to the other: what is near and what is far part.
  const way = o.space === "camera" ? smooth(drift) : undefined;
  if (way !== undefined) {
    made.place ??= createCanvas(W, H);
    made.place.getContext("2d").drawImage(ctx.canvas as Canvas, 0, 0, W, H);
    const large = 1 + (PLACE.large - PLACE.less * way) * q;
    const x = (2 * way - 1) * PLACE.side * W * q;
    ctx.drawImage(made.place, W / 2 - (W * large) / 2 + x, (H - H * large) / 2, W * large, H * large);
  }

  const stand = () => {
    // The person, over their soft shadow.
    const near = 1 + PERSON_DRIFT * drift + (way ?? 0) * CAMERA.near;
    const aside = (o.x ?? 0) + (way === undefined ? 0 : (2 * way - 1) * CAMERA.side);
    const scale = 1 + (o.scale * near - 1) * q;
    ctx.save();
    ctx.translate(W / 2 + aside * W * q, H + o.shift * H * q);
    ctx.scale(scale, scale);
    ctx.translate(-W / 2, -H);
    ctx.save();
    ctx.globalAlpha *= 0.5 * q;
    ctx.drawImage(made.shadow.canvas, 0, 0.008 * H, W, H);
    ctx.restore();
    person(ctx, t);
    ctx.restore();
    if (o.raise) {
      // As the shot they were taken from, dark towards where it ends.
      const edge = H * (1 + o.shift * q - o.raise * scale);
      const foot = ctx.createLinearGradient(0, edge - RAISED_FOOT * H, 0, edge);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) foot.addColorStop(k, `rgba(5,7,10,${0.93 * smooth(k)})`);
      ctx.fillStyle = foot;
      ctx.fillRect(0, edge - RAISED_FOOT * H, W, H);
    }
    if (o.shift < (o.raise ?? 0) * scale && q > 0) {
      // They came up: where the shot ends under them is lost in the dark.
      const edge = H * (1 + o.shift * q - (o.raise ?? 0) * scale);
      const from = edge - FOOT * H * q;
      const foot = ctx.createLinearGradient(0, from, 0, edge);
      foot.addColorStop(0, withAlpha(night, 0));
      foot.addColorStop(1, night);
      ctx.fillStyle = foot;
      ctx.fillRect(0, from, W, H - from);
    }
  };
  return { s, q, drift, leaving, night, bright, stand };
}

/** Height over which the bottom of a window goes dark, of the frame. */
const SILL = 0.1;
/** How far the points of a picture go on their way to a window, at most, of the frame's height. */
const WINDOW_REACH = 0.35;

/** What is around a window, without colours of the edit: as dark as the foot of a shot raised for its captions. */
const NIGHT = "#0B0E12";

/** The night around a window on its way: it takes the colour of the edit as the picture gets smaller. */
function nightAround(palette: Palette | undefined, q: number): string {
  if (!palette) return NIGHT;
  const part = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  const mixed = [1, 3, 5].map((i) => part(NIGHT, i) + (part(palette.background, i) - part(NIGHT, i)) * q);
  return `#${mixed.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** The shot in its window, on the night; the person's head comes out of it last. */
function shrunk(
  ctx: CanvasRenderingContext2D,
  g: Graphic,
  t: number,
  { W, H, fps, theme, palette }: Stage,
  cut: boolean,
  windowed: Windowed,
  raise: number,
): Pick<Setting, "s" | "leaving" | "drift" | "stand"> & { top: number } {
  const { s, leaving, q, drift } = progress(g, t, fps, theme, cut, true);
  const grown = 1 + PERSON_DRIFT * drift;
  const night = nightAround(palette, clamp01(q));
  ctx.save();
  if (windowed.around) {
    windowed.around(ctx, t);
    ctx.globalAlpha *= clamp01(q);
  }
  ctx.fillStyle = night;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const { top, foot } = windowed(ctx, t, q, grown);
  // Where the picture ends, it is lost in the dark, as in a shot raised for its captions.
  const from = foot - (RAISED_FOOT + (SILL - RAISED_FOOT) * q) * H;
  const dark = ctx.createLinearGradient(0, from, 0, foot);
  for (const k of [0, 0.25, 0.5, 0.75, 1]) dark.addColorStop(k, withAlpha(night, smooth(k)));
  ctx.save();
  // A shot that filled the frame had none: it comes with the window.
  if (!raise) ctx.globalAlpha *= q;
  ctx.fillStyle = dark;
  ctx.fillRect(0, from, W, H - from);
  ctx.restore();
  return { s, leaving, drift, top, stand: () => void windowed(ctx, t, q, grown, true) };
}

/** Light left behind small texts (0 → 255): white and the accents of the themes read on it. */
const LIT = 78;

/** Light (0 → 255) of a part of a picture, from its darkest point to its brightest; undefined where nothing is drawn. */
function lightsIn(far: CanvasRenderingContext2D, box: Box): number[] | undefined {
  const { width: w, height: h } = far.canvas;
  const at = [Math.floor(box.x * w), Math.floor(box.y * h)] as const;
  const { data } = far.getImageData(
    ...at,
    Math.max(1, Math.ceil(box.w * w)),
    Math.max(1, Math.ceil(box.h * h)),
  );
  const light: number[] = [];
  // A few thousand points say as much as all of them.
  const step = 4 * Math.max(1, Math.floor(data.length / 4 / 20_000));
  for (let i = 0; i < data.length; i += step) {
    if ((data[i + 3] as number) < 255) return undefined;
    light.push(
      0.2126 * (data[i] as number) + 0.7152 * (data[i + 1] as number) + 0.0722 * (data[i + 2] as number),
    );
  }
  return light.sort((a, b) => a - b);
}

/** What a drawing stands on: a picture, one bright enough for dark ink, or a plain colour. */
export type Ground = "picture" | "bright" | "plain";

/** Dark ink in the colour of the edit reads (4.5:1) on a picture this light. */
const BRIGHT = 214;

/** Whether nearly all of a part of a picture is bright enough to be written on in dark ink. */
export function isBright(far: CanvasRenderingContext2D, box: Box): boolean {
  const light = lightsIn(far, box);
  return !!light && (light[Math.floor(0.08 * light.length)] ?? 0) >= BRIGHT;
}

/** How much of the night goes over what is behind a box, for its texts to read on it. */
function dimFor(far: CanvasRenderingContext2D, box: Box): number {
  const light = lightsIn(far, box) ?? [];
  const bright = light[Math.floor(0.9 * light.length)] ?? 255;
  return Math.min(0.85, Math.max(0.3, 1 - LIT / Math.max(1, bright)));
}

/** Words that leave go this way, `out` (0 → 1) of the frame further. */
const goneBy = (way: Depth["leave"], out: number): [x: number, y: number] => {
  const [x, y] = way ? { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[way] : [0, 0];
  return [(x as number) * out, (y as number) * out];
};

/** A drawing in the room its person makes for it: `draw` draws it, in a box (px), without anything under. */
export function drawAside(
  ctx: CanvasRenderingContext2D,
  g: Graphic & { aside?: Aside | undefined },
  t: number,
  stage: Stage,
  person: NonNullable<ReturnType<DepthFilms["of"]>>,
  made: Behind,
  cut: boolean,
  draw: (area: Box, ground: Ground) => void,
  raise = 0,
  windowed?: Windowed,
): void {
  const { aside } = g;
  if (!aside) return;
  const { W, H, theme } = stage;
  const { s, leaving, drift, stand, top, bright } = windowed
    ? { ...shrunk(ctx, g, t, stage, cut, windowed, raise), bright: false }
    : { ...setting(ctx, g, t, stage, person, made, cut, { ...aside, raise }), top: undefined };
  const { box } = aside;
  const area = { x: box.x * W, y: box.y * H, w: box.w * W, h: box.h * H };
  const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
  const still = theme.pace === "still";
  const way = wayOf(aside, s, leaving, still);
  ctx.save();
  if (top !== undefined) {
    // Nothing is written over the face while the picture is on its way.
    ctx.beginPath();
    ctx.rect(0, 0, W, top);
    ctx.clip();
  }
  ctx.globalAlpha *=
    (1 - clamp01(leaving / 0.4)) *
    (aside.enter === "side" || aside.enter === "stroke" ? 1 : clamp01(s / 0.25));
  ctx.translate(way.x * W + cx, way.y * H + cy);
  ctx.scale(way.scale, way.scale);
  ctx.translate(-cx, -cy);
  if (!still) hold(ctx, area, drift);
  draw(area, windowed ? "plain" : bright ? "bright" : "picture");
  ctx.restore();
  stand();
}

/** The strong words in three dimensions; undefined when they cannot be: they are then written flat. */
function solidOf(hero: Letters, { space: as, hero: box }: Depth, { space, W, H, theme }: Stage) {
  if (!space || !as || theme.pace === "still" || hero.words.some((w) => w.count !== undefined))
    return undefined;
  const step = as === "volume" ? TURN_STEP_S : LETTER_STEP_S;
  const placed = hero.words.flatMap((w) =>
    w.letters.map((c, k) => ({ text: c.text, x: w.x + c.x, at: w.at + k * step })),
  );
  return space.word(placed, {
    font: hero.font,
    px: hero.px,
    baseline: hero.baseline,
    box: { x: box.x * W, y: box.y * H, w: box.w * W, h: box.h * H },
    fill: hero.fill,
    as,
  });
}

export function drawDepth(
  ctx: CanvasRenderingContext2D,
  g: DepthGraphic,
  t: number,
  stage: Stage,
  person: NonNullable<ReturnType<DepthFilms["of"]>>,
  made: Behind,
  /** The next cut takes it away. */
  cut: boolean,
  raise = 0,
): void {
  const { H, W, fps, theme, cache } = stage;
  const { depth } = g;
  const lines = depthLines(g, fps);
  if (!depth || !lines) return;
  const { s, q, drift, leaving, night, bright, stand } = setting(ctx, g, t, stage, person, made, cut, {
    ...depth,
    raise,
  });
  const over = bright && stage.palette ? stage.palette.onLight : theme;
  const text = cache.get(g, "depth", () => {
    const set = (line: DepthLine, box: Box, font: FontRef, fill: string) =>
      letters(ctx, line, box, font, fill, stage, g.fromFrame);
    return {
      hero: set(lines.hero, depth.hero, theme.accentFont, (!bright && stage.strong) || over.accent),
      lead: lines.lead && depth.lead && set(lines.lead, depth.lead, theme.display, over.text),
      tail: lines.tail && depth.tail && set(lines.tail, depth.tail, theme.display, theme.text),
    };
  });
  const solid = depth.space && cache.get(g, "solid", () => solidOf(text.hero, depth, stage));
  const out = ease("ease-in-cubic", leaving);
  const [gx, gy] = goneBy(depth.leave, out);
  const behind = {
    grow: 1 + HERO_DRIFT * drift,
    alpha: 1 - out,
    aside: gx * W,
    away: depth.leave ? gy * H : -0.12 * H * out,
  };
  if (text.lead) drawLetters(ctx, text.lead, s, stage, { ...behind, shade: bright ? 0 : 0.8 });
  if (depth.enter === "stroke") {
    // A line is drawn by hand just before they are said; they come out of it, and it stays under them.
    const said = Math.min(...text.hero.words.map((w) => w.at));
    const at = { x: depth.hero.x * W, y: depth.hero.y * H, w: depth.hero.w * W, h: depth.hero.h * H };
    ctx.save();
    ctx.globalAlpha *= behind.alpha;
    ctx.translate(behind.aside, behind.away);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-W, -H, 3 * W, H + at.y + STROKE_AT * at.h);
    ctx.clip();
    drawLetters(ctx, text.hero, s, stage, { ...behind, aside: 0, away: 0, shade: bright ? 0 : 0.45 });
    ctx.restore();
    const p = ease("ease-out-cubic", (s - Math.max(0, said - 0.7 * STROKE_S)) / STROKE_S);
    marker(ctx, "underline", at, p, hashString(g.id), over.accent);
    ctx.restore();
  } else if (solid && depth.space) {
    ctx.save();
    ctx.translate(behind.aside, behind.away);
    // Flat, it would not follow a word seen from the side.
    const shade = bright || depth.space === "camera" ? 0 : 0.4;
    const landed = clamp01((s - Math.max(...solid.letters.map((l) => l.at)) - 0.35) / 0.35);
    ctx.save();
    drawShadow(ctx, text.hero, theme.tracking, behind.alpha * landed * shade);
    ctx.restore();
    stage.space?.drawWord(ctx, solid, depth.space, s, smooth(drift), behind);
    ctx.restore();
  } else drawLetters(ctx, text.hero, s, stage, { ...behind, shade: bright ? 0 : 0.45 });

  stand();

  if (!text.tail) return;
  const top = (depth.tail?.y ?? 1) - 0.08;
  const shade = ctx.createLinearGradient(0, top * H, 0, H);
  shade.addColorStop(0, withAlpha(night, 0));
  shade.addColorStop(0.45, withAlpha(night, 0.6 * q));
  shade.addColorStop(1, withAlpha(night, 0.75 * q));
  ctx.fillStyle = shade;
  ctx.fillRect(0, top * H, W, H - top * H);
  drawLetters(ctx, text.tail, s, stage, {
    grow: 1 + TAIL_DRIFT * drift,
    alpha: 1 - out,
    aside: gx * W,
    away: depth.leave ? gy * H : 0.1 * H * out,
    shade: 1,
  });
}
