/**
 * Title over the shot: the phrase in its frame, over the picture with nothing but a soft
 * shadow behind it, each word coming in as it is said, the line that matters marked by hand.
 */
import {
  type Box,
  type Edl,
  type FontRef,
  type Graphic,
  type Palette,
  type ThemeParams,
  TITLE_MARK,
  titleOverBox,
} from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import type { Space } from "../space";
import { hashString } from "../texture";
import {
  type BlockCache,
  blockAt,
  clipHighlight,
  drawBlock,
  drawLive,
  ease,
  entrance,
  extents,
  formatNumber,
  glide,
  inkOn,
  MARK_ROOM,
  type MarkKind,
  marker,
  textWidth,
} from "./kit";

export type TitleGraphic = Extract<Graphic, { type: "title" }>;
export type TitleWord = TitleGraphic["lines"][number]["words"][number];

/** A quantity counts up over this long (s). */
export const TITLE_COUNT_S = 0.7;
/** Largest sizes, as fractions of the frame's shorter side: the shot stays the subject. */
const ACCENT_REL = 0.17;
const PLAIN_REL = 0.1;
/** Beside its person, who made room for it, a title is the subject. */
const ASIDE_ACCENT_REL = 0.32;
/** Beside its person, the strong line is that much larger than the others. */
const ASIDE_PLAIN = 0.4;
/** Over a window there is nothing else to look at: they are as large as captions, of the shorter side. */
const WINDOW_PLAIN_REL = 0.062;
/** A mark is drawn over this long (s), once its line has been said. */
const MARK_S = 0.4;
/** A line the words come out of is drawn from the start over this long (s), and they over that long. */
export const STROKE_S = 0.35;
export const CLIMB_S = 0.6;
/** Where that line hides what has not come out of it yet, in heights of the text above it. */
export const STROKE_AT = 1.13;

/** What a graphic is drawn with: the frame, the theme, the language, what is kept between frames. */
export interface Stage {
  W: number;
  H: number;
  fps: number;
  theme: ThemeParams;
  language: string | undefined;
  /** What the platforms hide on each side, as fractions of the frame. */
  hidden: Edl["output"]["captions"]["safeArea"];
  cache: BlockCache;
  /** Colours of the edit, when it has its own. */
  palette?: Palette | undefined;
  /** Colour of the strong words of a title, when it is not that of its accent. */
  strong?: string | undefined;
  /** What draws in three dimensions, where there is an OpenGL. */
  space?: Space | undefined;
  /** On a bright picture in dark ink, or on one plain colour: it reads without a shadow. */
  flat?: boolean | undefined;
}

/**
 * What a word shows `s` seconds after its cue: its figure on the way up, then its text. A figure and
 * nothing else is written the same way all along, as its language does (« 8,5 », not « 8.5 »).
 */
export function wordText(w: TitleWord, s: number, language: string | undefined): string {
  if (w.count === undefined || (s >= TITLE_COUNT_S && w.text !== String(w.count))) return w.text;
  const decimals = (String(w.count).split(".")[1] ?? "").length;
  return formatNumber(w.count * ease("ease-out-cubic", Math.min(1, s / TITLE_COUNT_S)), decimals, language);
}

/** A word of a title in the theme's font, `s` seconds after its cue. */
export function drawWord(
  ctx: CanvasRenderingContext2D,
  stage: Stage,
  /** The title it belongs to: what is made for it is kept with that. */
  owner: TitleGraphic,
  w: TitleWord,
  s: number,
  at: { x: number; baseline: number; width: number; px: number },
  o: { fill: string; alpha: number; shadow: boolean; placed?: boolean; font?: FontRef },
): void {
  const { theme, cache } = stage;
  const { x, baseline, width, px } = at;
  // Brought in by something else, it is there from its cue.
  const e = entrance(o.placed ? "still" : theme.pace, s);
  if (e.opacity * o.alpha <= 0) return;
  const { font = theme.display } = o;
  const tracking = o.font ? 0 : theme.tracking;
  const style = { font, px, tracking, fill: o.fill, ...(o.shadow && { shadow: { cache, owner } }) };
  const mid = baseline - 0.35 * px;
  ctx.save();
  ctx.globalAlpha = o.alpha * e.opacity;
  ctx.translate(x + width / 2, mid + e.dy * px);
  ctx.scale(e.scale, e.scale);
  if (w.count === undefined) {
    const block = cache.get(owner, `word|${px}|${o.font ? "second" : ""}|${w.text}`, () =>
      blockAt(ctx, w.text, font, px, tracking),
    );
    drawBlock(ctx, block, -width / 2, baseline - mid - (block.lines[0]?.baseline ?? 0), style);
  } else {
    // Set to the right: the units stay put while the figure grows.
    const text = wordText(w, s, stage.language);
    drawLive(ctx, text, width / 2 - textWidth(ctx, text, font, px, tracking), baseline - mid, style);
  }
  ctx.restore();
}

/** The voice of a line: beside its person, what matters is said in the second one, as behind them. */
const voiceOf = (g: TitleGraphic, theme: ThemeParams, accent: boolean) =>
  g.aside && accent ? theme.accentFont : undefined;

interface Row {
  accent: boolean;
  px: number;
  baseline: number;
  /** The text of the line, in pixels of the frame. */
  box: Box;
  words: { word: TitleWord; x: number; width: number }[];
}

/** Lines stacked and centred in the frame, as large as it allows, room for the mark included. */
function layout(ctx: CanvasRenderingContext2D, g: TitleGraphic, stage: Stage, mark?: MarkKind): Row[] {
  const { W, H, theme } = stage;
  const typeOf = (accent: boolean) => {
    const second = voiceOf(g, theme, accent);
    return { font: second ?? theme.display, tracking: second ? 0 : theme.tracking };
  };
  const frame = titleOverBox(g, stage.hidden);
  const [w, h] = [frame.w * W, frame.h * H];
  const base = Math.min(W, H);
  const roomOf = (accent: boolean) => (accent && mark ? MARK_ROOM[mark] : { side: 0, up: 0, down: 0 });
  const plainest = (largest: number, unit: number) =>
    g.aside?.window
      ? Math.min(0.6 * largest, Math.max(ASIDE_PLAIN * largest, WINDOW_PLAIN_REL * unit))
      : largest * (g.aside ? ASIDE_PLAIN : 0.8);
  for (let k = 1; ; ) {
    // The accent first: the other lines stay smaller than it, however long it is.
    let largest = Number.POSITIVE_INFINITY;
    const sized = g.lines.map(() => ({ px: 0, up: 0, down: 0, width: 0 }));
    for (const accent of [true, false])
      g.lines.forEach((l, i) => {
        if (l.accent !== accent) return;
        const { font, tracking } = typeOf(accent);
        const text = l.words.map((x) => x.text).join(" ");
        let px = Math.min(
          k * base * (accent ? (g.aside ? ASIDE_ACCENT_REL : ACCENT_REL) : PLAIN_REL),
          accent ? Infinity : plainest(largest, k * base),
        );
        const measure = () => {
          const width = textWidth(ctx, text, font, px, tracking);
          const ink = extents(ctx, [text], font, px);
          const [up, down] = [ink.up, Math.max(0, ink.down)];
          return { width, up, down, full: width + 2 * roomOf(accent).side * (up + down) };
        };
        let m = measure();
        while (m.full > w && px > 1) {
          px *= Math.min(0.99, w / m.full);
          m = measure();
        }
        if (accent) largest = Math.min(largest, px);
        sized[i] = { px, up: m.up, down: m.down, width: m.width };
      });
    const gap = (i: number) =>
      i === 0 ? 0 : 0.22 * theme.leading * Math.max(sized[i - 1]?.px ?? 0, sized[i]?.px ?? 0);
    const heights = sized.map((r, i) => {
      const room = roomOf(g.lines[i]?.accent ?? false);
      return (r.up + r.down) * (1 + room.up + room.down);
    });
    const total = heights.reduce((s, x, i) => s + x + gap(i), 0);
    if (total > h && k > 0.01) {
      k *= Math.min(0.98, h / total);
      continue;
    }
    let y = frame.y * H + (h - total) / 2;
    return g.lines.map((l, i) => {
      const r = sized[i] as (typeof sized)[number];
      const room = roomOf(l.accent);
      const [px, tall] = [r.px, r.up + r.down];
      y += gap(i);
      const box = { x: frame.x * W + (w - r.width) / 2, y: y + room.up * tall, w: r.width, h: tall };
      y += heights[i] as number;
      const { font, tracking } = typeOf(l.accent);
      const space = textWidth(ctx, " ", font, px, 0) + 2 * tracking * px;
      let x = box.x;
      const words = l.words.map((word) => {
        const width = textWidth(ctx, word.text, font, px, tracking);
        const placed = { word, x, width };
        x += width + space;
        return placed;
      });
      return { accent: l.accent, px, baseline: box.y + r.up, box, words };
    });
  }
}

export function drawTitleOver(
  ctx: CanvasRenderingContext2D,
  g: TitleGraphic,
  s: number,
  /** Opacity of the whole, on its way out. */
  alpha: number,
  stage: Stage,
): void {
  const { theme, cache, fps } = stage;
  // A theme without a marker says it with size and colour, unless the edit asks for a mark.
  const mark = g.mark ?? (theme.marker ? TITLE_MARK : undefined);
  const rows = cache.get(g, "rows", () => layout(ctx, g, stage, mark));
  const since = (w: TitleWord) => s - (w.fromFrame - g.fromFrame) / fps;
  const grow = (elapsed: number, lengthS: number) =>
    theme.pace === "still" ? Number(elapsed >= 0) : ease("ease-out-cubic", elapsed / lengthS);
  const seed = hashString(g.id);
  const drawMark = (row: Row, p: number) => {
    if (!mark) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // Its own shade, so that a bright stroke holds on a bright picture.
    if (mark !== "highlight" && !stage.flat) {
      const shade = { ...row.box, y: row.box.y + 0.035 * row.box.h };
      marker(ctx, mark, shade, p, seed, "rgba(0,0,0,0.4)");
    }
    marker(ctx, mark, row.box, p, seed, g.accent);
    ctx.restore();
  };
  // Beside its person, one stroke is enough, under the last of the lines that matter.
  const marked = g.aside ? rows.filter((r) => r.accent).at(-1) : undefined;
  // The words come out of the line, up or down from it to their place.
  const out = g.aside?.enter === "stroke" && mark === "underline" ? marked : undefined;
  if (out) {
    const line = out.box.y + STROKE_AT * out.box.h;
    for (const above of [true, false]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, above ? -stage.H : line, stage.W, above ? line + stage.H : 2 * stage.H);
      ctx.clip();
      for (const row of rows) {
        if (row.box.y < line !== above) continue;
        const from = above ? line - row.box.y + 0.1 * row.px : line - row.box.y - 1.2 * row.box.h;
        for (const w of row.words) {
          const elapsed = since(w.word);
          if (elapsed < 0) continue;
          const dy = from * (1 - glide(elapsed, CLIMB_S));
          const at = { x: w.x, baseline: row.baseline + dy, width: w.width, px: row.px };
          const fill = row.accent ? (stage.strong ?? g.accent) : g.color;
          const font = voiceOf(g, theme, row.accent);
          const o = { fill, alpha, shadow: !stage.flat, placed: true, ...(font && { font }) };
          drawWord(ctx, stage, g, w.word, elapsed, at, o);
        }
      }
      ctx.restore();
    }
    drawMark(out, grow(s, STROKE_S));
    return;
  }
  for (const row of rows) {
    const lit = row.accent && mark === "highlight";
    ctx.save();
    if (lit) {
      // The highlighter goes under the words and runs along with them. Their dark ink shows
      // on it alone: it is uncovered as the stroke goes.
      const swept = row.words.reduce((p, w, i) => {
        const next = row.words[i + 1]?.x ?? row.box.x + row.box.w;
        return p + (grow(since(w.word), 0.22) * (next - w.x)) / row.box.w;
      }, 0);
      drawMark(row, swept);
      clipHighlight(ctx, row.box, swept, seed);
    }
    const fill = lit ? inkOn(g.accent) : row.accent ? (stage.strong ?? g.accent) : g.color;
    for (const w of row.words) {
      const at = { x: w.x, baseline: row.baseline, width: w.width, px: row.px };
      const font = voiceOf(g, theme, row.accent);
      drawWord(ctx, stage, g, w.word, since(w.word), at, {
        fill,
        alpha,
        shadow: !lit && !stage.flat,
        ...(font && { font }),
      });
    }
    ctx.restore();
    // A stroke comes over them, once the whole line has been said.
    if (row.accent && !lit && (!marked || row === marked)) {
      const last = Math.min(...row.words.map((w) => since(w.word)));
      drawMark(row, grow(last - 0.2, MARK_S));
    }
  }
}
