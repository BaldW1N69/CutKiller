/** Letters that turn into those of the next word: those they share glide, the others change shape. */
import {
  blockAt,
  type Canvas,
  createCanvas,
  ease,
  extents,
  fade,
  graphemes,
  lineSprite,
  type SceneOf,
  type Sprite,
  settle,
  spaced,
  textWidth,
} from "../kit";
import { letterDepth } from "../shapes";

/** A word turns into the next over this long at most, there when it is said (s). */
const TURN_S = 0.6;
/** The last letter leaves this much later than the first, as a share of the turn. */
const WAVE = 0.3;
/** Larger letters are kept as shapes at this size, and drawn larger (px). */
const FINEST = 260;
/** Depth where there is no letter at all. */
const FAR = 1e4;

interface Letter {
  text: string;
  /** Of its pen from the start of the word. */
  x: number;
}
interface Word {
  letters: Letter[];
  x: number;
  shade: Sprite;
}
interface Cell {
  w: number;
  h: number;
  x: number;
  y: number;
}
interface Layout {
  words: Word[];
  px: number;
  baseline: number;
  cell: Cell;
  /** Pixels of the frame in one of a cell. */
  k: number;
  sheet: Canvas;
}
/** One letter on its way: from, to, or only one of them when the words are not as long. */
export type Pair = [from: number | undefined, to: number | undefined];

/** Pairs the letters of two words: the shared ones together, in order; between them, one for one. */
export function paired(a: readonly string[], b: readonly string[]): Pair[] {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (best[i] as number[])[j] =
        a[i] === b[j]
          ? 1 + (best[i + 1]?.[j + 1] ?? 0)
          : Math.max(best[i + 1]?.[j] ?? 0, best[i]?.[j + 1] ?? 0);
  const out: Pair[] = [];
  let [i, j, i0, j0] = [0, 0, 0, 0];
  const between = () => {
    for (let k = 0; k < Math.max(i - i0, j - j0); k++)
      out.push([i0 + k < i ? i0 + k : undefined, j0 + k < j ? j0 + k : undefined]);
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      between();
      out.push([i++, j++]);
      [i0, j0] = [i, j];
    } else if (j >= b.length || (i < a.length && (best[i + 1]?.[j] ?? 0) >= (best[i]?.[j + 1] ?? 0))) i++;
    else j++;
  }
  between();
  return out;
}

export function draw(sc: SceneOf<"morph">): void {
  const { ctx, theme, c } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  // Of each word, seconds since it was said: the one on screen, and the one it turns into.
  const since = c.words.map((_, i) => sc.since(i));
  const first = since[0] as number;
  if (first < 0) return;
  let now = 0;
  for (let i = 1; i < since.length; i++) if ((since[i] as number) >= 0) now = i;
  const ahead = since[now + 1];
  const gap = ahead === undefined ? 0 : (since[now] as number) - ahead;
  const turn = Math.min(TURN_S, 0.7 * gap);
  const p = ahead === undefined || theme.pace === "still" ? 0 : Math.max(0, 1 + ahead / Math.max(turn, 1e-3));
  const rise = 0.42 * made.px * (1 - settle(theme.pace, first, 0.5));
  ctx.save();
  ctx.globalAlpha *= fade(theme.pace, first);
  ctx.translate(0, theme.pace === "calm" ? 0.5 * rise : rise);
  const [from, to] = [made.words[now] as Word, made.words[now + 1]];
  shade(sc, made, from, 1 - p);
  if (to) shade(sc, made, to, p);
  if (p === 0 || !to) word(sc, made, from);
  else turning(sc, made, from, to, p, `${now}`);
  ctx.restore();
}

function shade(sc: SceneOf<"morph">, m: Layout, w: Word, alpha: number): void {
  const { shade: picture, shadePad, block } = w.shade;
  if (!picture || alpha <= 0) return;
  sc.ctx.save();
  sc.ctx.globalAlpha *= alpha;
  sc.ctx.drawImage(picture, w.x - shadePad, m.baseline - (block.lines[0]?.baseline ?? 0) - shadePad);
  sc.ctx.restore();
}

function word(sc: SceneOf<"morph">, m: Layout, w: Word): void {
  const { ink, pad, block } = w.shade;
  sc.ctx.drawImage(ink, w.x - pad, m.baseline - (block.lines[0]?.baseline ?? 0) - pad);
}

function turning(sc: SceneOf<"morph">, m: Layout, from: Word, to: Word, p: number, key: string): void {
  const { ctx, theme } = sc;
  const { cell, k, sheet } = m;
  const pairs = sc.cache.get(sc.g, `pairs|${key}`, () =>
    paired(
      from.letters.map((l) => l.text),
      to.letters.map((l) => l.text),
    ),
  );
  const depth = (letter: string) =>
    sc.cache.get(sc.g, `depth|${letter}`, () => letterDepth(letter, theme.display, m.px / k, cell));
  const on = sheet.getContext("2d");
  const [r, g, b] = rgbOf(theme.text);
  pairs.forEach(([i, j], n) => {
    const late = pairs.length > 1 ? (WAVE * n) / (pairs.length - 1) : 0;
    const q = ease("ease-in-out-cubic", (p - late) / (1 - WAVE));
    const [a, z] = [
      i === undefined ? undefined : from.letters[i],
      j === undefined ? undefined : to.letters[j],
    ];
    const [xa, xz] = [a && from.x + a.x, z && to.x + z.x];
    // A letter with no other one closes, or opens, where its neighbours are.
    const x = (xa ?? (xz as number)) * (1 - q) + (xz ?? (xa as number)) * q;
    const [da, dz] = [a?.text.trim() ? depth(a.text) : undefined, z?.text.trim() ? depth(z.text) : undefined];
    if (!da && !dz) return;
    const image = on.createImageData(cell.w, cell.h);
    const { data } = image;
    const [ta, tz] = [da ? thickest(da) : 0, dz ? thickest(dz) : 0];
    for (let at = 0; at < cell.w * cell.h; at++) {
      const [va, vz] = [da ? (da[at] as number) : -FAR, dz ? (dz[at] as number) : -FAR];
      // What the two letters share stays; a stroke of only one of them thins down, or grows, on its spine.
      const v = Math.max(va * (1 - q) + vz * q, va - ta * q, vz - tz * (1 - q));
      if (v <= -0.5) continue;
      data[at * 4] = r;
      data[at * 4 + 1] = g;
      data[at * 4 + 2] = b;
      data[at * 4 + 3] = v >= 0.5 ? 255 : (v + 0.5) * 255;
    }
    on.putImageData(image, 0, 0);
    ctx.drawImage(sheet, x - cell.x * k, m.baseline - cell.y * k, cell.w * k, cell.h * k);
  });
}

/** How deep the thickest stroke goes: thinned by as much, nothing is left of the letter. */
const thickest = (depth: Float32Array) => depth.reduce((most, d) => Math.max(most, d), 0) + 0.5;

/** « #rrggbb » or « rgb(…) », as a canvas reads it. */
function rgbOf(colour: string): [number, number, number] {
  const ctx = createCanvas(1, 1).getContext("2d");
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function layout(sc: SceneOf<"morph">): Layout {
  const { ctx, c, theme, area, base } = sc;
  const font = theme.display;
  const widest = (px: number) => Math.max(...c.words.map((w) => textWidth(ctx, w, font, px, theme.tracking)));
  let px = Math.min(sc.over ? 0.32 * base : area.h, (area.w / (widest(100) + (sc.over ? 60 : 0))) * 100);
  const ink = () => extents(ctx, [...c.words], font, px);
  while (ink().up + Math.max(0, ink().down) + (sc.over ? 0.4 * px : 0) > area.h && px > 2) px *= 0.96;
  px = blockAt(ctx, c.words[0] as string, font, px, theme.tracking).fontPx;
  const { up, down } = ink();
  const style = { font, tracking: theme.tracking, fill: theme.text, shade: Math.min(1, sc.shade) };
  const words = c.words.map((w): Word => {
    const letters = spaced(w) ? graphemes(ctx, w, font, px, theme.tracking) : [{ text: w, x: 0 }];
    const width = textWidth(ctx, w, font, px, theme.tracking);
    return { letters, x: Math.round(area.x + (area.w - width) / 2), shade: lineSprite(ctx, w, px, style) };
  });
  const k = Math.max(1, px / FINEST);
  const own = px / k;
  const wide = Math.max(...words.flatMap((w) => w.letters.map((l) => textWidth(ctx, l.text, font, own, 0))));
  const pad = Math.ceil(0.25 * own);
  const cell = {
    w: Math.ceil(wide) + 2 * pad,
    h: Math.ceil((up + Math.max(0, down)) / k) + 2 * pad,
    x: pad,
    y: Math.ceil(up / k) + pad,
  };
  const baseline = Math.round(area.y + (area.h - up - Math.max(0, down)) / 2 + up);
  return { words, px, baseline, cell, k, sheet: createCanvas(cell.w, cell.h) };
}
