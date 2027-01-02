/** Parts in a row, in a column or in a ring; an arrow gets to each as it is said, and the light goes with it. */
import {
  type Box,
  type CanvasRenderingContext2D,
  capHeight,
  centred,
  ease,
  fade,
  lay,
  lineSprite,
  onCard,
  roundRect,
  type SceneOf,
  type Sprite,
  strokeReveal,
  withAlpha,
} from "../kit";

const TRAVEL_S = 0.55;
const LAND_S = 0.35;
/** The last arrow of a ring closes it this long after the last word (s). */
const CLOSE_S = 0.45;

type Point = readonly [number, number];
interface Part {
  box: Box;
  /** The same words waiting or done, and lit. */
  plain: Sprite;
  lit: Sprite;
  /** Of the top left corner of the words. */
  x: number;
  y: number;
}
interface Layout {
  card: Box;
  parts: Part[];
  /** From each part to the next; in a ring, from the last to the first too. */
  arrows: Point[][];
  px: number;
}

export function draw(sc: SceneOf<"diagram">): void {
  const { ctx, theme } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const { parts, arrows, px } = made;
  const still = theme.pace === "still";
  const ring = arrows.length === parts.length;
  const last = parts.length - 1;
  const since = parts.map((_, i) => sc.since(i, i === last && ring ? CLOSE_S + TRAVEL_S + LAND_S : LAND_S));
  const closed = (since[last] as number) - CLOSE_S - TRAVEL_S;
  onCard(sc, made.card, () => {
    arrows.forEach((line, i) => {
      const elapsed = i === last ? closed : (since[i + 1] as number);
      const p = still ? Number(elapsed >= 0) : ease("ease-in-out-cubic", (elapsed + TRAVEL_S) / TRAVEL_S);
      if (p > 0) arrow(ctx, line, p, 0.085 * px, theme.text);
    });
    parts.forEach((part, i) => {
      const elapsed = since[i] as number;
      if (elapsed < 0) return;
      const { box } = part;
      const next = since[i + 1];
      // The light goes on to the next one; round a ring, it comes back to the first.
      const off = next === undefined ? (ring ? fade(theme.pace, closed) : 0) : fade(theme.pace, next + 0.1);
      const back = ring && i === 0 ? fade(theme.pace, closed) : 0;
      const light = Math.max(1 - off, back);
      const p = still ? 1 : ease("ease-out-back", elapsed / LAND_S);
      const whole = ctx.globalAlpha;
      ctx.save();
      ctx.globalAlpha = whole * fade(theme.pace, elapsed);
      ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
      ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p);
      ctx.translate(-box.x - box.w / 2, -box.y - box.h / 2);
      const shape = () => roundRect(ctx, box.x, box.y, box.w, box.h, box.h / 2);
      shape();
      ctx.fillStyle = withAlpha(theme.background, 0.72);
      ctx.fill();
      const inside = ctx.globalAlpha;
      ctx.globalAlpha = inside * light;
      shape();
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.globalAlpha = inside * (1 - light);
      ctx.lineWidth = 0.05 * px;
      ctx.strokeStyle = withAlpha(theme.text, 0.7);
      roundRect(
        ctx,
        box.x + ctx.lineWidth / 2,
        box.y + ctx.lineWidth / 2,
        box.w - ctx.lineWidth,
        box.h - ctx.lineWidth,
        (box.h - ctx.lineWidth) / 2,
      );
      ctx.stroke();
      ctx.globalAlpha = inside;
      lay(ctx, [
        { sprite: part.plain, x: part.x, y: part.y, alpha: 1 - light },
        { sprite: part.lit, x: part.x, y: part.y, alpha: light },
      ]);
      ctx.restore();
    });
  });
}

/** The first `p` of a line, its head at the end of what is drawn. */
function arrow(ctx: CanvasRenderingContext2D, line: Point[], p: number, width: number, color: string): void {
  strokeReveal(ctx, line, p, width, color);
  const at = p * (line.length - 1);
  const k = Math.min(line.length - 2, Math.floor(at));
  const [a, b] = [line[k], line[k + 1]] as [Point, Point];
  const [x, y] = [a[0] + (b[0] - a[0]) * (at - k), a[1] + (b[1] - a[1]) * (at - k)];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const head = 3.6 * width * Math.min(1, 4 * p);
  const side = (turn: number): Point => [
    x - head * Math.cos(angle + turn),
    y - head * Math.sin(angle + turn),
  ];
  strokeReveal(ctx, [side(0.6), [x, y], side(-0.6)], 1, width, color);
}

/** The largest of the shapes it may take. */
function layout(sc: SceneOf<"diagram">): Layout {
  if (sc.c.shape === "cycle" && sc.c.parts.length > 2) return cycle(sc);
  const [row, column] = [line(sc, true), line(sc, false)];
  return row.px >= (sc.area.w > sc.area.h ? 0.55 : 0.9) * column.px ? row : column;
}

/** Of the box around words, for their size. */
const HIGH = 1.8;
/** In a tall picture, one under the other, they may take its width. */
const SIZE = { over: 0.07, full: 0.088, tall: 0.14 };

function boxesOf(sc: SceneOf<"diagram">, px: number) {
  const { ctx, c, theme } = sc;
  const style = { font: theme.display, tracking: theme.tracking, shade: 0 };
  return c.parts.map((text) => {
    const plain = lineSprite(ctx, text, px, { ...style, fill: theme.text });
    const lit = lineSprite(ctx, text, px, { ...style, fill: theme.ink });
    return { plain, lit, w: plain.block.w + 1.5 * px, h: HIGH * px };
  });
}
type Sized = ReturnType<typeof boxesOf>[number];

/** Words in the middle of their box, measured on their capitals. */
function set(sc: SceneOf<"diagram">, one: Sized, cx: number, cy: number, px: number): Part {
  const box = { x: Math.round(cx - one.w / 2), y: Math.round(cy - one.h / 2), w: one.w, h: one.h };
  const cap = capHeight(sc.ctx, sc.theme.display, px);
  const base = one.plain.block.lines[0]?.baseline ?? 0;
  return {
    box,
    plain: one.plain,
    lit: one.lit,
    x: Math.round(cx - one.plain.block.w / 2),
    y: Math.round(cy + cap / 2 - base),
  };
}

function line(sc: SceneOf<"diagram">, level: boolean): Layout {
  const { area, base, over } = sc;
  for (let px = (over ? SIZE.over : !level && area.h > area.w ? SIZE.tall : SIZE.full) * base; ; px *= 0.97) {
    const sizes = boxesOf(sc, Math.max(1, px));
    const pad = over ? 0.8 * px : 0;
    const gap = (level ? 1.9 : 1.1) * px;
    const w = level
      ? sizes.reduce((sum, s) => sum + s.w, 0) + gap * (sizes.length - 1)
      : Math.max(...sizes.map((s) => s.w));
    const h = level ? HIGH * px : sizes.length * HIGH * px + gap * (sizes.length - 1);
    if ((w + 2 * pad > area.w || h + 2 * pad > area.h) && px > 1) continue;
    const card = centred(area, w + 2 * pad, h + 2 * pad);
    let at = (level ? card.x : card.y) + pad;
    const parts = sizes.map((s) => {
      const long = level ? s.w : s.h;
      const middle = at + long / 2;
      at += long + gap;
      return level
        ? set(sc, s, middle, card.y + card.h / 2, px)
        : set(sc, s, card.x + card.w / 2, middle, px);
    });
    const air = 0.28 * px;
    const arrows = parts.slice(1).map((to, i): Point[] => {
      const { box: a } = parts[i] as Part;
      const { box: b } = to;
      return level
        ? [
            [a.x + a.w + air, a.y + a.h / 2],
            [b.x - air, b.y + b.h / 2],
          ]
        : [
            [a.x + a.w / 2, a.y + a.h + air],
            [b.x + b.w / 2, b.y - air],
          ];
    });
    return { card, parts, arrows, px };
  }
}

function cycle(sc: SceneOf<"diagram">): Layout {
  const { area, base, over } = sc;
  for (let px = (over ? SIZE.over : SIZE.full) * base; ; px *= 0.97) {
    const sizes = boxesOf(sc, Math.max(1, px));
    const pad = over ? 0.8 * px : 0;
    const widest = Math.max(...sizes.map((s) => s.w));
    const n = sizes.length;
    const tall = Math.min(area.h - 2 * pad, 0.8 * base);
    const ry = (tall - HIGH * px) / 2;
    const rx = Math.min((area.w - 2 * pad - widest) / 2, 1.5 * ry);
    const angle = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
    const card = centred(area, Math.min(area.w, 2 * rx + widest + 2 * pad), tall + 2 * pad);
    const [cx, cy] = [card.x + card.w / 2, card.y + card.h / 2];
    const on = (a: number): Point => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
    const parts = sizes.map((s, i) => set(sc, s, ...on(angle(i)), px));
    const air = 0.3 * px;
    const near = ([x, y]: Point, { box: b }: Part) =>
      x > b.x - air && x < b.x + b.w + air && y > b.y - air && y < b.y + b.h + air;
    const arrows = parts.map((from, i): Point[] => {
      const to = parts[(i + 1) % n] as Part;
      const all = Array.from({ length: 81 }, (_, k) => on(angle(i) + ((2 * Math.PI) / n) * (k / 80)));
      const free = all.filter((p) => !near(p, from) && !near(p, to));
      return free;
    });
    const fits = rx > 0 && ry > 0 && arrows.every((a) => a.length > 1 && lengthOf(a) > 1.1 * px);
    if (!fits && px > 1) continue;
    const some = arrows.map((a, i): Point[] => (a.length > 1 ? a : [on(angle(i)), on(angle(i + 1))]));
    return { card, parts, arrows: some, px };
  }
}

const lengthOf = (line: readonly Point[]) =>
  line
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p[0] - (line[i] as Point)[0], p[1] - (line[i] as Point)[1]), 0);
