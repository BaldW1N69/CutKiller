/** A plain ground with the letters cut out of it. They close on the shot, land on the word, then open. */
import {
  type CanvasRenderingContext2D,
  createCanvas,
  drawBlock,
  ease,
  extents,
  fitted,
  type SceneOf,
  type TextBlock,
} from "../kit";
import { alphaOf, depthOf } from "../shapes";

/** The letters close on the shot over this long at most, and open again over that long (s). */
const CLOSE_S = 0.7;
const OPEN_S = 0.75;
const GROUNDS = { dark: "#0B0B0C", light: "#F4F1EA" };
/** Side of the picture the widest stroke is looked for in (px). */
const LOOKED = 480;

interface Line {
  block: TextBlock;
  x: number;
  y: number;
}
interface Layout {
  lines: Line[];
  /** The middle of the widest stroke, where the letters open. */
  eye: { x: number; y: number };
  /** Scale at which that stroke is all there is in the frame. */
  open: number;
}

export function draw(sc: SceneOf<"window">): void {
  const { ctx, c, theme, s, d } = sc;
  const { w: W, h: H } = sc.frame;
  const { lines, eye, open } = sc.cache.get(sc.g, "layout", () => layout(sc));
  const still = theme.pace === "still";
  // It lands on the word: it was on its way before.
  const cue = Math.max(0, s - sc.since(0));
  const close = Math.min(CLOSE_S, Math.max(cue, 0.3 * d));
  const landed = Math.max(cue, close);
  const opens = Math.min(OPEN_S, Math.max(0, 0.45 * (d - landed)));
  const closed = still ? Number(s >= landed) : ease("ease-out-expo", (s - (landed - close)) / close);
  const opened = still ? 0 : ease("ease-in-cubic", (s - (d - opens)) / opens);
  // By equal ratios: twice as large takes as long from any size.
  const scale = open ** Math.max(1 - closed, opened);
  if (scale >= open * 0.999) return;
  const made = sc.cache.get(sc.g, "sheet", () => createCanvas(Math.ceil(W), Math.ceil(H)));
  const on = made.getContext("2d");
  on.save();
  on.setTransform(1, 0, 0, 1, 0, 0);
  on.globalCompositeOperation = "copy";
  on.fillStyle = GROUNDS[c.ground];
  on.fillRect(0, 0, made.width, made.height);
  on.globalCompositeOperation = "destination-out";
  on.translate(eye.x, eye.y);
  on.scale(scale, scale);
  on.translate(-eye.x, -eye.y);
  write(on, sc, lines);
  on.restore();
  ctx.save();
  // The sheet is the frame: it neither shrinks nor drifts with what is written.
  ctx.setTransform(sc.upright);
  ctx.drawImage(made, 0, 0);
  ctx.restore();
}

const write = (ctx: CanvasRenderingContext2D, sc: SceneOf<"window">, lines: readonly Line[]) => {
  const { display: font, tracking } = sc.theme;
  for (const l of lines) drawBlock(ctx, l.block, l.x, l.y, { font, tracking, fill: "#000" });
};

function layout(sc: SceneOf<"window">): Layout {
  const { ctx, c, theme } = sc;
  const { w: W, h: H } = sc.frame;
  const style = { font: theme.display, tracking: theme.tracking, fill: "#000", shade: 0 };
  const [w, h] = [0.9 * W, (0.74 * H) / c.lines.length];
  const blocks = c.lines.map((l) => fitted(ctx, l, style, { w, h }, { maxPx: 0.9 * H, maxLines: 1 }));
  // By their ink: a line without accents is not hung lower for it.
  const inks = blocks.map((b, i) => extents(ctx, [c.lines[i] as string], theme.display, b.fontPx));
  const gap = 0.07 * H;
  const tall = inks.reduce((sum, i) => sum + i.up + Math.max(0, i.down), 0) + gap * (blocks.length - 1);
  let y = (H - tall) / 2;
  const lines = blocks.map((block, i) => {
    const ink = inks[i] as (typeof inks)[number];
    const line = { block, x: (W - block.w) / 2, y: y + ink.up - (block.lines[0]?.baseline ?? 0) };
    y += ink.up + Math.max(0, ink.down) + gap;
    return line;
  });
  const k = LOOKED / Math.max(W, H);
  const [mw, mh] = [Math.round(W * k), Math.round(H * k)];
  const depth = depthOf(
    alphaOf(mw, mh, (on) => {
      on.scale(k, k);
      write(on, sc, lines);
    }),
    mw,
    mh,
  );
  let [best, at] = [-Infinity, 0];
  for (let i = 0; i < depth.length; i++) {
    const [x, y] = [(i % mw) / mw - 0.5, Math.floor(i / mw) / mh - 0.5];
    // Of two strokes as wide, the one nearer the middle: the frame goes straight in.
    const worth = (depth[i] as number) * (1 - 0.6 * Math.hypot(x, y));
    if (worth > best) [best, at] = [worth, i];
  }
  const eye = { x: ((at % mw) + 0.5) / k, y: (Math.floor(at / mw) + 0.5) / k };
  const reach = Math.hypot(Math.max(eye.x, W - eye.x), Math.max(eye.y, H - eye.y));
  return { lines, eye, open: Math.max(2, (1.25 * reach) / Math.max(1, ((depth[at] as number) - 0.5) / k)) };
}
