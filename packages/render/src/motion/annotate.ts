/** A sentence already there; its key words get circled by hand at the cue, and a note explains them. */
import type { Box } from "@cutkiller/core";
import { hashString } from "../texture";
import { extents, strokeReveal } from "./kit";
import {
  asideScale,
  asideSize,
  balanced,
  draws,
  firstScale,
  goesWith,
  inkOf,
  lay,
  markOver,
  onCard,
  type Placed,
  pieces,
  plain,
  rising,
  type SceneOf,
  type Style,
  smaller,
  sprite,
  trueScale,
  withStops,
} from "./scene";

/** The ellipse, then the line to the note, then the note (s after the cue). */
const CIRCLE_S = 0.55;
const LINE_AT_S = 0.4;
const LINE_S = 0.28;
const NOTE_AT_S = 0.6;

interface Layout {
  text: Placed;
  /** Ink of the words that matter, if there are any. */
  key?: Box;
  note?: { card: Box; text: Placed; line: [number, number][] };
}

export function drawAnnotate(sc: SceneOf<"annotate">): void {
  const { ctx, theme } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const { key, note } = made;
  const since = sc.since(0, note ? NOTE_AT_S + 0.58 : CIRCLE_S);
  lay(ctx, [rising(sc, made.text, sc.hurried(sc.s, 0.58))]);
  if (key) markOver(sc, "circle", key, draws(since, CIRCLE_S), hashString(sc.g.id), theme.accent);
  if (!note) return;
  if (key) {
    const p = draws(since - LINE_AT_S, LINE_S);
    const width = Math.max(2, 0.055 * key.h);
    if (sc.over)
      strokeReveal(
        ctx,
        note.line.map(([x, y]) => [x, y + 0.03 * key.h] as const),
        p,
        width,
        "rgba(0,0,0,0.4)",
      );
    strokeReveal(ctx, note.line, p, width, theme.accent);
  }
  if (since >= NOTE_AT_S)
    // On a backdrop too the note has its card.
    onCard({ ...sc, over: true, s: since - NOTE_AT_S }, note.card, () => lay(ctx, [note.text]));
}

function layout(sc: SceneOf<"annotate">): Layout {
  const { ctx, c, theme, area, base, over, shade } = sc;
  const said: Style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade };
  const aside: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade: 0 };
  const scale = over ? 1 : 1.25;
  const whole = plain(c.text);
  const key = withStops(whole, plain(c.emphasis));
  // Held together on one line: the ellipse goes round all of it.
  const start = Math.max(0, whole.indexOf(key));
  const held = key.replaceAll(" ", "\u00a0");
  const [before, after] = [whole.slice(0, start), whole.slice(start + key.length)];
  // A second space on each side, for the ellipse not to cross out the words next to it.
  const text = `${before.replace(/ $/, " \u00a0")}${held}${after.replace(/^ /, "\u00a0 ")}`;
  const note = plain(c.note);
  for (let k = firstScale(sc, 0.088 * scale * base); ; ) {
    const px = k * scale * base;
    const small = asideScale(k) * scale * base;
    const maxPx = 0.088 * px;
    // Room for the ellipse, should it stand at the end of a line; half of a narrow box at most.
    const side = 0.42 * maxPx;
    if (2 * side > 0.45 * area.w && k > 0.02) {
      k = smaller(k, 2 * side, 0.45 * area.w);
      continue;
    }
    const block = balanced(
      ctx,
      text,
      said,
      { w: area.w - 2 * side, h: area.h },
      {
        maxPx,
        maxLines: 5,
        leading: 1.46,
        worth: 1.08,
        align: "center",
      },
    );
    const real = trueScale(sc, k, block.fontPx, maxPx);
    if (real < k) {
      // The ellipse is smaller as well: the text gets some of its room back.
      k *= Math.min(0.97, Math.sqrt(real / k));
      continue;
    }
    const piece = pieces(ctx, block, text, held, said)[0];
    const l = block.lines[piece?.line ?? 0] as (typeof block.lines)[number];
    const size = extents(ctx, [held], said.font, block.fontPx);
    const [inkTop, inkFoot] = inkOf(ctx, block, said.font);
    const h0 = size.up + Math.max(0, size.down);
    const ring = 0.36 * h0;
    const keyTop = l.baseline - size.up;
    // Above everything the text and its ellipse draw, and under it.
    const top = piece ? Math.min(inkTop, keyTop - ring) : inkTop;
    const foot = piece ? Math.max(inkFoot, keyTop + h0 + ring) : inkFoot;
    const pad = 0.024 * small;
    const words = note
      ? goesWith(
          sc,
          note,
          aside,
          { w: area.w - 2.4 * pad, h: area.h },
          {
            maxPx: asideSize(ctx, aside.font, small),
            maxLines: 2,
            leading: 1.06,
          },
          block.fontPx,
        )
      : undefined;
    const cardH = words ? words.h + 1.1 * pad : 0;
    const reach = words ? 0.055 * px : 0;
    const h = foot - top + reach + cardH;
    if (h > area.h && k > 0.02) {
      k = smaller(k, h, area.h);
      continue;
    }

    // The note goes on the side of the text its words are nearest to.
    const up = words !== undefined && block.lines.length > 1 && piece?.line === 0;
    const y0 = area.y + (area.h - h) / 2 + (up ? cardH + reach : 0) - top;
    const [x, y] = [Math.round(area.x + (area.w - block.w) / 2), Math.round(y0)];
    // The ellipse stays close: it must not touch the words next to it.
    const box = piece && { x: x + piece.x + 0.14 * h0, y: y + keyTop, w: piece.w - 0.28 * h0, h: h0 };
    const made: Layout = { text: { sprite: sprite(block, said), x, y }, ...(box && { key: box }) };
    if (!words) return made;
    const cardW = words.w + 2.4 * pad;
    const centre = box ? box.x + box.w / 2 : area.x + area.w / 2;
    const card = {
      x: Math.round(Math.min(Math.max(centre - cardW / 2, area.x), area.x + area.w - cardW)),
      y: Math.round(up ? y + top - reach - cardH : y + foot + reach),
      w: Math.round(cardW),
      h: Math.round(cardH),
    };
    const last = piece?.line === block.lines.length - 1;
    const edge = 0.27 * h0;
    let line: [number, number][] = [];
    if (!box) {
      // Nothing to join the note to.
    } else if (up || last) {
      const from: [number, number] = [centre, up ? box.y - edge : box.y + h0 + edge];
      const to: [number, number] = [centre + 0.12 * reach, up ? card.y + card.h : card.y];
      line = bend(from, [centre - 0.35 * reach, (from[1] + to[1]) / 2], to);
    } else {
      // Around the lines between them, on the side the words are nearest to.
      const right = centre >= area.x + area.w / 2;
      const side1 = right ? 1 : -1;
      const from: [number, number] = [centre + side1 * (box.w / 2 + 0.36 * h0), box.y + h0 / 2];
      const out = right
        ? Math.min(area.x + area.w - 2, x + block.w + 0.5 * h0)
        : Math.max(area.x + 2, x - 0.5 * h0);
      card.x = Math.round(
        Math.min(Math.max(out - (right ? cardW + 0.3 * h0 : -0.3 * h0), area.x), area.x + area.w - cardW),
      );
      // To the side of the note; onto it when it is too wide to leave room there.
      const end = right ? card.x + card.w : card.x;
      const beside = side1 * (out - end) > 0.2 * h0;
      const to: [number, number] = beside
        ? [end, card.y + card.h / 2]
        : [side1 * Math.min(side1 * out, side1 * end - 0.3 * card.h), card.y];
      const mid = (from[1] + to[1]) / 2;
      line = [...bend(from, [out, from[1]], [out, mid]), ...bend([out, mid], [out, to[1]], to)];
    }
    made.note = {
      card,
      text: {
        sprite: sprite(words, aside),
        x: Math.round(card.x + 1.2 * pad),
        y: Math.round(card.y + (card.h - words.h) / 2),
      },
      line,
    };
    return made;
  }
}

/** A line from a point to another, drawn towards a third. */
const bend = (a: [number, number], c: [number, number], b: [number, number]): [number, number][] =>
  Array.from({ length: 17 }, (_, i) => {
    const u = i / 16;
    const mix = (k: 0 | 1) => (1 - u) ** 2 * a[k] + 2 * (1 - u) * u * c[k] + u * u * b[k];
    return [mix(0), mix(1)];
  });
