/** Words set where they are asked, names that follow things of the shot, and the lines of a viewfinder. */
import type { FontRef, Graphic } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, clamp01, drawText, ease, strokeReveal, textWidth } from "./kit";

type Of<T extends Graphic["type"]> = Extract<Graphic, { type: T }>;
type Path = { frame: number; x: number; y: number; size: number }[];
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

/** Where a followed thing is at a time, and its size, between the frames it is known on. */
export function placeAt(path: Path, t: number): { x: number; y: number; size: number } {
  const after = path.findIndex((p) => p.frame >= t);
  const b = path[after === -1 ? path.length - 1 : after] as Path[number];
  const a = path[Math.max(0, after === -1 ? path.length - 1 : after - 1)] as Path[number];
  const k = b.frame === a.frame ? 1 : clamp01((t - a.frame) / (b.frame - a.frame));
  const mix = (of: "x" | "y" | "size") => a[of] + (b[of] - a[of]) * k;
  return { x: mix("x"), y: mix("y"), size: mix("size") };
}

type Spot = readonly [number, number];
/** A curve from `a` to `b` pulled towards `c`, as short straight lines: it can be drawn little by little. */
const curve = (a: Spot, c: Spot, b: Spot): Spot[] =>
  Array.from({ length: 25 }, (_, i) => {
    const u = i / 24;
    const [p, q, r] = [(1 - u) ** 2, 2 * u * (1 - u), u * u];
    return [p * a[0] + q * c[0] + r * b[0], p * a[1] + q * c[1] + r * b[1]];
  });

/** The four corners of a box. */
function corners(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
): void {
  const [ax, ay] = [Math.min(arm, w * 0.45), Math.min(arm, h * 0.45)];
  ctx.beginPath();
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const [cx, cy] = [x + (sx * w) / 2, y + (sy * h) / 2];
      ctx.moveTo(cx - sx * ax, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy - sy * ay);
    }
  ctx.stroke();
}

/** Frames the corners take to close on a thing. */
const LOCK = 4;
/** Letters that come at each frame. */
const TYPED = 2.5;

export function drawTracker(
  ctx: CanvasRenderingContext2D,
  g: Of<"tracker">,
  t: number,
  { W, H, font }: Frame & { font: FontRef },
): void {
  const px = g.sizeRel * H;
  const line = Math.max(1, H / 600);
  const dot = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  const at = (path: Path, when = t) => {
    const p = placeAt(path, when);
    return { x: p.x * W, y: p.y * H, size: p.size };
  };
  /** The corners come from wide, blink once, white, then stay in their colour. */
  const lock = (x: number, y: number, w: number, h: number, age: number) => {
    if (age < 0 || age === 1) return;
    const wide = 1 + 0.9 * (1 - ease("ease-out-cubic", clamp01(age / LOCK)));
    ctx.strokeStyle = age < 3 ? g.color : g.accent;
    ctx.lineWidth = 1.5 * line;
    corners(ctx, x, y, w * wide, h * wide, 0.28 * Math.min(w, h) + 5 * line);
  };
  halo(ctx, 0.5, px);
  for (const m of g.marks) {
    if (m.as === "web") {
      drawWeb(ctx, m.paths, t, g, { W, H, font });
      continue;
    }
    const age = Math.floor(t - g.fromFrame - m.delay);
    if (age < 0) continue;
    if (m.as === "link") {
      const [a, b] = [at(m.paths[0]), at(m.paths[1])];
      const over = m.bend * Math.hypot(b.x - a.x, b.y - a.y);
      const way = curve([a.x, a.y], [(a.x + b.x) / 2, (a.y + b.y) / 2 - 2 * over], [b.x, b.y]);
      ctx.setLineDash([5 * line, 4 * line]);
      strokeReveal(ctx, way, g.drawFrames === 0 ? 1 : (age + 1) / g.drawFrames, line, g.color);
      ctx.setLineDash([]);
      continue;
    }
    const { x, y, size } = at(m.path);
    if (m.as === "frame") {
      const [w, h] = [m.w * W * size, m.h * H * size];
      if (!m.full) {
        lock(x, y, w, h, age);
        continue;
      }
      const p = g.drawFrames === 0 ? 1 : ease("ease-out-cubic", clamp01((age + 1) / g.drawFrames));
      const [l, r, u, d] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2];
      // From two opposite corners at once.
      strokeReveal(
        ctx,
        [
          [l, u],
          [r, u],
          [r, d],
        ],
        p,
        1.4 * line,
        g.color,
      );
      strokeReveal(
        ctx,
        [
          [r, d],
          [l, d],
          [l, u],
        ],
        p,
        1.4 * line,
        g.color,
      );
      const sweep = (age - 2) / Math.max(1, 2 * g.drawFrames);
      if (sweep > 0 && sweep < 1) {
        const bar = l + w * ease("ease-in-out-cubic", sweep);
        strokeReveal(
          ctx,
          [
            [bar, u - 0.12 * h],
            [bar, d + 0.12 * h],
          ],
          1,
          1.2 * line,
          g.color,
        );
      }
      continue;
    }
    const [w, h] = m.box ? [m.box.w * W * size, m.box.h * H * size] : [0, 0];
    if (m.box) lock(x, y, w, h, age);
    // Its name comes after it, a little late, as if on a spring.
    const trail = [0, 1, 2, 3, 4].map((n) => at(m.path, Math.max(g.fromFrame, t - n)));
    const late = (of: "x" | "y") => trail.reduce((s, p) => s + p[of], 0) / trail.length;
    const side = m.dx < 0 ? -1 : 1;
    const up = m.dy < 0 ? -1 : 1;
    const small = 0.58 * px;
    const looks = { font, px, tracking: 0.05, fill: g.color };
    const little = { ...looks, px: small };
    const wide = textWidth(ctx, m.text, font, px, looks.tracking);
    const mark = m.number ? textWidth(ctx, m.number, font, small, little.tracking) + 0.35 * px : 0;
    const under = m.below ? textWidth(ctx, m.below, font, small, little.tracking) : 0;
    const reach = Math.max(wide, under);
    // It never leaves the frame: the line goes to where it can stand.
    const edge = 0.02 * W;
    const [lo, hi] = [edge + (side < 0 ? reach + mark : 0), W - edge - (side > 0 ? reach + mark : 0)];
    const ex = Math.min(hi, Math.max(lo, late("x") + m.dx * W));
    const ey = Math.min(H - edge - 1.2 * px, Math.max(edge + 1.4 * px, late("y") + m.dy * H));
    const from: Spot = [x, y + (up * h) / 2];
    const begin = m.box ? 2 : 0;
    if (age >= begin) {
      dot(from[0], from[1], (m.box ? 1.8 : 2.6) * line, m.box ? g.accent : g.color);
      const ring = (age - begin) / 9;
      if (!m.box && ring < 1) {
        ctx.save();
        ctx.globalAlpha *= 1 - ring;
        ctx.strokeStyle = g.color;
        ctx.lineWidth = line;
        ctx.beginPath();
        ctx.arc(from[0], from[1], (3 + 13 * ring) * line, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.restore();
      }
    }
    const [run, rise] = [Math.abs(ex - from[0]), Math.abs(ey - from[1])];
    const bulge = 0.35 * Math.max(0, rise - run);
    const elbow = Math.min(run, rise);
    const way: Spot[] =
      m.line === "drop"
        ? [from, [from[0], ey - up * elbow], [from[0] + Math.sign(ex - from[0]) * elbow, ey], [ex, ey]]
        : curve(from, [from[0] - side * bulge, ey + (from[1] - ey) * (bulge > 0 ? 0.3 : 0)], [ex, ey]);
    way.push([ex + side * reach, ey]);
    const p = g.drawFrames === 0 ? 1 : (age - begin + 1) / g.drawFrames;
    if (m.dashed) ctx.setLineDash([5 * line, 3.5 * line]);
    strokeReveal(ctx, way, ease("ease-out-cubic", clamp01(p)), line, g.color);
    ctx.setLineDash([]);
    // Letters once the line is under them, then the smaller ones.
    const left = side > 0 ? ex : ex - reach;
    const words = age - begin - Math.round(0.6 * g.drawFrames);
    const shown = (text: string, since: number) =>
      lettersOf(text)
        .slice(0, Math.max(0, Math.floor((since + 1) * TYPED)))
        .join("");
    const put = (text: string, since: number, tx: number, ty: number, look: typeof looks) => {
      const some = shown(text, since);
      if (some) drawText(ctx, some, tx, ty, look);
    };
    const own = side > 0 ? left : left + reach - wide;
    put(m.text, words, own, ey - 0.3 * px, looks);
    if (m.below)
      put(m.below, words - 3, side > 0 ? left : left + reach - under, ey + 0.3 * px + 0.72 * small, little);
    const last = words - Math.ceil(m.text.length / TYPED);
    if (m.number && last >= 0 && last !== 1)
      drawText(ctx, m.number, side > 0 ? own + wide + 0.35 * px : own - mark, ey - 0.3 * px, little);
  }
}

/** What a machine sees: squares on all it follows, each with its number, wired to the next and to one of them in turn. */
function drawWeb(
  ctx: CanvasRenderingContext2D,
  paths: readonly Path[],
  t: number,
  g: Of<"tracker">,
  { W, H, font }: Frame & { font: FontRef },
): void {
  const line = Math.max(1, H / 1080);
  const birth = (p: Path) => Math.max(g.fromFrame, p[0]?.frame ?? 0);
  const end = (p: Path) => p.at(-1)?.frame ?? 0;
  // A path of one place is there for good.
  const lives = (p: Path, when: number) => when >= birth(p) && (p.length === 1 || when <= end(p));
  const all = paths.flatMap((path, i) => {
    if (!lives(path, t)) return [];
    const p = placeAt(path, t);
    return [{ i, path, x: p.x * W, y: p.y * H, age: Math.floor(t - birth(path)) }];
  });
  ctx.lineWidth = line;
  ctx.strokeStyle = g.color;
  // Another one holds the wires every ten frames.
  const turn = Math.floor((t - g.fromFrame) / 10);
  const since = (t - g.fromFrame) % 10;
  const start = g.fromFrame + 10 * turn;
  const held = paths
    .map((p, i) => ({ i, worth: Math.min(10, end(p) - start) + 4 * chance(i, turn) }))
    .filter(({ i }) => lives(paths[i] as Path, start) || turn === 0)
    .sort((a, b) => b.worth - a.worth)[0]?.i;
  const hub = all.find((n) => n.i === held);
  ctx.beginPath();
  if (hub)
    for (const n of all) {
      if (n === hub || chance(n.i, 50 + turn) > 0.45) continue;
      const u = ease("ease-out-cubic", clamp01((since + 1 - 2 * chance(n.i, 90)) / 5));
      ctx.moveTo(hub.x, hub.y);
      ctx.lineTo(hub.x + (n.x - hub.x) * u, hub.y + (n.y - hub.y) * u);
    }
  for (const a of all) {
    const b = all
      .filter((n) => n !== a)
      .sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0];
    const u = clamp01((a.age - 1) / 4);
    if (!b || u === 0) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
  }
  ctx.stroke();
  const small = Math.max(8, 0.0115 * H);
  const look = { font, px: small, tracking: 0.02, fill: g.color };
  for (const n of all) {
    // It blinks as it is found.
    if (n.age === 1 || n.age === 3) continue;
    const kind = chance(n.i, 1);
    const half = (kind < 0.45 ? 9 : kind < 0.75 ? 16 : 30) * line * (1 + 0.6 * Math.max(0, 1 - n.age / 4));
    const red = chance(n.i, 2) < 0.2;
    ctx.strokeStyle = red ? g.accent : g.color;
    ctx.fillStyle = g.color;
    ctx.lineWidth = (kind > 0.75 ? 2 : 1.3) * line;
    if (kind > 0.75) corners(ctx, n.x, n.y, 2 * half, 2 * half, 0.45 * half);
    else ctx.strokeRect(n.x - half, n.y - half * 0.85, 2 * half, 1.7 * half);
    ctx.fillRect(n.x - 1.5 * line, n.y - 1.5 * line, 3 * line, 3 * line);
    const [tx, ty] = [n.x + half + 5 * line, n.y - half * 0.85 + 0.8 * small];
    if (chance(n.i, 3) < 0.4) {
      drawText(ctx, `X:${n.x.toFixed(1)} Y:${n.y.toFixed(1)}`, tx, ty, look);
      drawText(ctx, `TRK ${100 + Math.floor(900 * chance(n.i, 4))}`, tx, ty + 1.25 * small, look);
    } else drawText(ctx, String(18000 + Math.floor(1300 * chance(n.i, 5))), tx, ty, look);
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
