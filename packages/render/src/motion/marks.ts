/** Words set where they are asked, names that follow things of the shot, and the lines of a viewfinder. */
import type { FontRef, Graphic } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, clamp01, drawText, ease, strokeReveal, textWidth } from "./kit";

type Of<T extends Graphic["type"]> = Extract<Graphic, { type: T }>;
type Path = { frame: number; x: number; y: number }[];
interface Frame {
  W: number;
  H: number;
}

const SEGMENTS = new Intl.Segmenter("und", { granularity: "grapheme" });
const lettersOf = (text: string) => [...SEGMENTS.segment(text)].map((s) => s.segment);

/** A number between 0 and 1 that is always the same for the same two. */
const chance = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** For each letter, the frame it comes at, from the first of the label. */
function arrivals(count: number, frames: number, scattered: boolean): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  if (scattered) order.sort((a, b) => chance(a, count) - chance(b, count));
  const at = new Array<number>(count);
  for (const [place, i] of order.entries())
    at[i] = frames === 0 ? 0 : Math.max(0, Math.ceil(((place + 1) * frames) / count) - 1);
  return at;
}

const STRIPS = 7;
/** A letter cut in strips, each off its place by its share of `off`. */
function strips(
  ctx: CanvasRenderingContext2D,
  px: number,
  off: number,
  seed: number,
  draw: () => void,
): void {
  for (let k = 0; k < STRIPS; k++) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-px * 2, -px * 1.1 + (k * px * 1.5) / STRIPS, px * 5, (px * 1.5) / STRIPS);
    ctx.clip();
    ctx.translate((chance(seed, k) - 0.5) * 1.6 * px * off, 0);
    draw();
    ctx.restore();
  }
}

function halo(ctx: CanvasRenderingContext2D, strength: number, px: number): void {
  if (strength <= 0) return;
  ctx.shadowColor = `rgba(0, 0, 0, ${strength})`;
  ctx.shadowBlur = 0.3 * px;
}

export function drawLabel(
  ctx: CanvasRenderingContext2D,
  g: Of<"label">,
  t: number,
  { W, H, font }: Frame & { font: FontRef },
): void {
  const px = g.sizeRel * H;
  const lines = g.text.split("\n");
  const count = lines.reduce((n, l) => n + lettersOf(l).length, 0);
  const since = Math.floor(t - g.fromFrame);
  const comes = arrivals(count, g.typedFrames, g.scattered);
  ctx.translate(g.x * W, g.y * H);
  ctx.rotate((g.tilt * Math.PI) / 180);
  halo(ctx, g.shadow, px);
  const style = { font, px, tracking: g.tracking, fill: g.color };
  const wide = lines.map((l) => (g.vertical ? px : textWidth(ctx, l, font, px, g.tracking)));
  const cap = capHeight(ctx, font, px);
  const cut = g.slicedFrames;
  const leaving = cut === 0 ? 0 : clamp01((t - (g.toFrame - cut)) / cut);
  /** One letter, on its line, whole or in strips. */
  const set = (letter: string, i: number, x: number, y: number) => {
    const age = since - (comes[i] as number);
    if (age < 0) return;
    const off = Math.max(leaving, cut === 0 ? 0 : 1 - clamp01((age + 1) / (cut + 1)));
    const draw = () => drawText(ctx, letter, 0, 0, { ...style, tracking: 0 });
    ctx.save();
    ctx.translate(x, y);
    if (off > 0) strips(ctx, px, off, i + 1 + 10 * since, draw);
    else draw();
    ctx.restore();
  };
  let index = 0;
  if (g.vertical) {
    const step = px * (1 + g.tracking);
    const column = px * g.leading;
    const block = column * (lines.length - 1) + px;
    const start = { left: block, middle: block / 2, right: 0 }[g.anchor];
    const tall = Math.max(...lines.map((l) => lettersOf(l).length)) * step;
    for (const [i, line] of lines.entries())
      for (const [j, letter] of lettersOf(line).entries()) {
        const w = textWidth(ctx, letter, font, px, 0);
        set(letter, index++, start - column * i - (px + w) / 2, -tall / 2 + step * j + (step + cap) / 2);
      }
    return;
  }
  const line = px * g.leading;
  // The middle of its capitals, over all the lines, is on `y`.
  const top = -(line * (lines.length - 1)) / 2 + cap / 2;
  for (const [i, text] of lines.entries()) {
    const all = lettersOf(text);
    // Placed as when it is whole: nothing moves while it is being typed.
    const x = { left: 0, middle: -(wide[i] as number) / 2, right: -(wide[i] as number) }[g.anchor];
    const y = top + line * i;
    if (g.scattered || cut > 0) {
      for (const [j, letter] of all.entries()) {
        const before = all.slice(0, j).join("");
        const gap = before ? textWidth(ctx, before, font, px, g.tracking) + g.tracking * px : 0;
        set(letter, index++, x + gap, y);
      }
      continue;
    }
    const shown = all.filter((_, j) => since >= (comes[index + j] as number)).join("");
    index += all.length;
    if (!shown) return;
    drawText(ctx, shown, x, y, style);
  }
}

/** Where a followed point is at a time, between the frames it is known on. */
export function placeAt(path: Path, t: number): { x: number; y: number } {
  const after = path.findIndex((p) => p.frame >= t);
  const b = path[after === -1 ? path.length - 1 : after] as Path[number];
  const a = path[Math.max(0, after === -1 ? path.length - 1 : after - 1)] as Path[number];
  const k = b.frame === a.frame ? 1 : clamp01((t - a.frame) / (b.frame - a.frame));
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function drawTracker(
  ctx: CanvasRenderingContext2D,
  g: Of<"tracker">,
  t: number,
  { W, H, font }: Frame & { font: FontRef },
): void {
  const px = g.sizeRel * H;
  const line = Math.max(1, H / 720);
  // The first frame shows a part of it already: nothing of it is lost on a short shot.
  const drawn = g.drawFrames === 0 ? 1 : ease("ease-out-cubic", (t - g.fromFrame + 1) / g.drawFrames);
  const at = (path: Path) => {
    const p = placeAt(path, t);
    return [p.x * W, p.y * H] as const;
  };
  const style = { font, px, tracking: 0.04, fill: g.color };
  ctx.strokeStyle = g.color;
  ctx.fillStyle = g.color;
  ctx.lineWidth = line;
  halo(ctx, 0.45, px);
  for (const m of g.marks) {
    if (m.as === "web") {
      const all = m.paths.map(at);
      const s = 3.2 * line;
      ctx.beginPath();
      for (const [i, a] of all.entries()) {
        const near = all
          .map((b, j) => ({ b, j, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }))
          .filter(({ j }) => j !== i)
          .sort((p, q) => p.d - q.d)
          .slice(0, 2);
        for (const { b } of near) {
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(a[0] + (b[0] - a[0]) * drawn, a[1] + (b[1] - a[1]) * drawn);
        }
      }
      ctx.stroke();
      for (const [x, y] of all) ctx.strokeRect(x - s, y - s, 2 * s, 2 * s);
      continue;
    }
    const [x, y] = at(m.path);
    if (m.as === "frame") {
      const [w, h] = [m.w * W, m.h * H];
      const corners = [
        [x - w / 2, y - h / 2],
        [x + w / 2, y - h / 2],
        [x + w / 2, y + h / 2],
        [x - w / 2, y + h / 2],
        [x - w / 2, y - h / 2],
      ] as const;
      strokeReveal(ctx, corners, drawn, line * 1.4, g.color);
      if (m.text && drawn > 0.6) drawText(ctx, m.text, x - w / 2, y - h / 2 - 0.45 * px, style);
      continue;
    }
    const side = m.dx < 0 ? -1 : 1;
    const wide = Math.max(
      textWidth(ctx, m.text, font, px, style.tracking),
      m.above ? textWidth(ctx, m.above, font, 0.7 * px, style.tracking) : 0,
    );
    // Its name never leaves the frame: the line bends to where it can stand.
    const edge = 0.02 * W;
    const reach = wide + 0.4 * px;
    const ex = Math.min(
      side > 0 ? W - edge - reach : W - edge,
      Math.max(side > 0 ? edge : edge + reach, x + m.dx * W),
    );
    const ey = Math.min(H - edge - 0.5 * px, Math.max(edge + 2 * px, y + m.dy * H));
    ctx.beginPath();
    ctx.arc(x, y, 2.6 * line, 0, 2 * Math.PI);
    ctx.fill();
    if (m.dashed) ctx.setLineDash([5 * line, 4 * line]);
    const wire = [
      [x, y],
      [ex, ey],
      [ex + side * reach, ey],
    ] as const;
    strokeReveal(ctx, wire, drawn, line, g.color);
    ctx.setLineDash([]);
    if (drawn < 0.5) continue;
    const left = side > 0 ? ex + 0.2 * px : ex - reach + 0.2 * px;
    drawText(ctx, m.text, left, ey - 0.35 * px, style);
    if (m.above) drawText(ctx, m.above, left, ey - 1.35 * px, { ...style, px: 0.7 * px });
  }
}

export function drawViewfinder(ctx: CanvasRenderingContext2D, g: Of<"viewfinder">, { W, H }: Frame): void {
  const box = { x: g.box.x * W, y: g.box.y * H, w: g.box.w * W, h: g.box.h * H };
  const line = Math.max(1, H / 1080);
  // On whole pixels: a line half on two of them is grey and twice as thick.
  const put = (v: number) => Math.round(v) + (Math.round(line) % 2) / 2;
  ctx.globalAlpha *= g.opacity;
  ctx.strokeStyle = g.color;
  ctx.fillStyle = g.color;
  ctx.lineWidth = Math.round(line);
  ctx.beginPath();
  for (let i = 1; i < g.cells; i++) {
    const [x, y] = [put(box.x + (box.w * i) / g.cells), put(box.y + (box.h * i) / g.cells)];
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.h);
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
  }
  ctx.stroke();
  if (g.dots)
    for (let i = 1; i < g.cells; i++)
      for (let j = 1; j < g.cells; j++) {
        ctx.beginPath();
        ctx.arc(box.x + (box.w * i) / g.cells, box.y + (box.h * j) / g.cells, 3 * line, 0, 2 * Math.PI);
        ctx.fill();
      }
  const short = Math.min(box.w, box.h);
  ctx.globalAlpha = Math.min(1, ctx.globalAlpha * 1.6);
  ctx.lineWidth = Math.round(1.6 * line);
  if (g.corners) {
    const [inset, arm] = [0.045 * short, 0.055 * short];
    ctx.beginPath();
    for (const [sx, sy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const x = put(sx ? box.x + box.w - inset : box.x + inset);
      const y = put(sy ? box.y + box.h - inset : box.y + inset);
      ctx.moveTo(x + (sx ? -arm : arm), y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + (sy ? -arm : arm));
    }
    ctx.stroke();
  }
  if (g.crosses) {
    const arm = 0.009 * short;
    ctx.beginPath();
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = put(box.x + box.w / 2 + side * box.w * (0.34 + 0.028 * i));
        const y = put(box.y + box.h / 2);
        ctx.moveTo(x - arm, y);
        ctx.lineTo(x + arm, y);
        ctx.moveTo(x, y - arm);
        ctx.lineTo(x, y + arm);
      }
    ctx.stroke();
  }
}
