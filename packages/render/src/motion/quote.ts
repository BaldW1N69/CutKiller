/** Somebody's words: a large quotation mark, the text a few words at a time, then who said it. */
import type { Box } from "@cutkiller/core";
import { hashString } from "../texture";
import { clipHighlight, extents, inkOn, marker, sizeForXHeight, type TextBlock, withAlpha } from "./kit";
import {
  asideScale,
  asideSize,
  balanced,
  capsHeight,
  capsTop,
  centred,
  climbs,
  draws,
  firstScale,
  goesWith,
  inkOf,
  lay,
  lineSprite,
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
  wordsOf,
} from "./scene";

/** Words that come in together, and the time from a group to the next (s). */
const GROUP = 3;
const GROUP_S: [number, number] = [0.1, 0.3];
/** A text is in its place this long after its moment (s), at any pace. */
const LANDS_S = 0.58;
/** How present the rest of the text is once the part that matters is said, without a marker. */
const REST = 0.7;

interface Layout {
  card: Box;
  mark: Placed;
  words: (Placed & { group: number; key: boolean })[];
  groups: number;
  /** The part that matters: one box per line, and its words in the ink of the highlighter. */
  marked: { box: Box; ink: Placed }[];
  /** Group the part that matters ends with. */
  said: number;
  rule: Box;
  name: Placed;
  role?: Placed;
}

export function drawQuote(sc: SceneOf<"quote">): void {
  const { ctx, theme, d } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const still = theme.pace === "still";
  const start = still ? 0 : 0.2;
  // All said by the middle of the time it has, for the rest to be read.
  const every = Math.min(GROUP_S[1], Math.max(GROUP_S[0], (0.42 * d) / made.groups));
  const at = (group: number) => start + group * every;
  const markAt = at(made.said) + 0.35;
  const signed = Math.max(at(made.groups - 1), made.marked.length > 0 ? markAt : 0) + (still ? 0 : 0.35);
  // On for a second or so, all of it goes faster: it must be read, and known who said it.
  const signedBy = signed + (still ? 0 : 0.16 + LANDS_S);
  const markedBy = made.marked.length > 0 ? markAt + 0.3 * (made.marked.length - 1) + 0.4 : 0;
  const s = sc.hurried(sc.s, Math.max(signedBy, markedBy) + Math.min(0.3, 0.2 * d));
  onCard({ ...sc, s }, made.card, () => {
    lay(ctx, [rising(sc, made.mark, s)]);
    const dimmed = theme.marker || made.marked.length === 0 ? 1 : 1 - (1 - REST) * draws(s - markAt, 0.4);
    lay(
      ctx,
      made.words.map((w) => {
        const p = rising(sc, w, s - at(w.group));
        return { ...p, alpha: (p.alpha ?? 1) * (w.key ? 1 : dimmed) };
      }),
    );
    made.marked.forEach(({ box, ink }, i) => {
      const p = draws(s - markAt - 0.3 * i, 0.4);
      if (p <= 0) return;
      ctx.save();
      if (theme.marker) {
        const seed = hashString(sc.g.id) + i;
        marker(ctx, "highlight", box, p, seed, theme.accent);
        clipHighlight(ctx, box, p, seed);
      } else ctx.globalAlpha *= p;
      lay(ctx, [ink]);
      ctx.restore();
    });
    const { rule } = made;
    ctx.fillStyle = theme.accent;
    ctx.fillRect(rule.x, rule.y, rule.w * (still ? Number(s >= signed) : climbs(s - signed, 0.4)), rule.h);
    lay(
      ctx,
      [made.name, ...(made.role ? [made.role] : [])].map((p, i) =>
        rising(sc, p, s - signed - (still ? 0 : 0.08 + 0.08 * i)),
      ),
    );
  });
}

function layout(sc: SceneOf<"quote">): Layout {
  const { ctx, c, theme, area, base, over } = sc;
  const scale = over ? 1 : 1.3;
  const shade = over ? 0 : sc.shade;
  // An italic is made for other people's words.
  const own = theme.accentFont.italic;
  const voice: Style = {
    font: own ? theme.accentFont : theme.display,
    tracking: own ? 0 : theme.tracking,
    fill: theme.text,
    shade,
  };
  const by: Style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade };
  const as: Style = { font: theme.accentFont, tracking: 0, fill: withAlpha(theme.text, 0.85), shade };
  const text = plain(c.quote);
  // In a wide box the mark hangs in the margin: the height it took goes to the words.
  const wide = area.w > 1.3 * area.h;
  const usual = sizeForXHeight(ctx, voice.font, (own ? 0.052 : 0.046) * scale * base);
  for (let k = firstScale(sc, usual); ; ) {
    const px = k * scale * base;
    // What signs it shrinks less than what is said: it must still be read.
    const small = asideScale(k) * scale * base;
    const pad = over ? Math.min(0.05 * k * base, 0.09 * area.w) : 0;
    const mark = lineSprite(ctx, "“", wide ? 0.27 * px : Math.min(0.3 * px, 0.6 * area.w), {
      font: theme.display,
      tracking: 0,
      fill: theme.accent,
      shade,
    });
    const [markTop, markFoot] = inkOf(ctx, mark.block, theme.display);
    // Its ink, not the room around it, stands on the margin.
    const edge = extents(ctx, ["“"], theme.display, mark.block.fontPx).left;
    const hang = wide ? mark.block.w - 2 * edge + 0.03 * px : 0;
    // Margins leave more than half of a narrow box to the words.
    const taken = 2 * pad + hang;
    if (taken > 0.45 * area.w && k > 0.02) {
      k = smaller(k, taken, 0.45 * area.w);
      continue;
    }
    const room = area.w - taken;
    const maxPx = sizeForXHeight(ctx, voice.font, (own ? 0.052 : 0.046) * px);
    const quote = balanced(
      ctx,
      text,
      voice,
      { w: room, h: area.h },
      {
        maxPx,
        maxLines: over ? 7 : 9,
        leading: own ? 1.08 : 1.18,
        worth: 1.08,
      },
    );
    const real = trueScale(sc, k, quote.fontPx, maxPx);
    if (real < k) {
      k = real;
      continue;
    }
    const name = goesWith(
      sc,
      c.name,
      by,
      { w: room, h: area.h },
      { maxPx: Math.max(0.056 * small, sizeForXHeight(ctx, by.font, 0.03 * small)), maxLines: 1 },
      quote.fontPx,
    );
    const role = c.role
      ? goesWith(
          sc,
          c.role,
          as,
          { w: room, h: area.h },
          {
            maxPx: 0.94 * asideSize(ctx, as.font, small),
            maxLines: 1,
          },
          quote.fontPx,
        )
      : undefined;
    const heights = {
      mark: wide ? 0 : markFoot - markTop + 0.045 * small,
      quote: capsHeight(ctx, quote, voice),
      rule: 0.066 * small,
      name: 0.034 * small + capsHeight(ctx, name, by),
      role: role ? 0.026 * small + capsHeight(ctx, role, as) : 0,
    };
    // The last line has tails, unlike capitals.
    const tail = 0.012 * small;
    const h = 2 * pad + Object.values(heights).reduce((sum, x) => sum + x, 0) + tail;
    if (h > area.h && k > 0.02) {
      k = smaller(k, h, area.h);
      continue;
    }
    const w = Math.max(quote.w, name.w, role?.w ?? 0, Math.min(0.3 * k * base, room)) + hang + 2 * pad;
    const card = centred(area, w, h);
    const x = card.x + pad + hang;
    let y = card.y + pad;
    const at = (s: Placed["sprite"], top: number): Placed => ({
      sprite: s,
      x: Math.round(x),
      y: Math.round(top),
    });
    const markPlace = { ...at(mark, y - markTop), x: Math.round(card.x + pad - edge) };
    y += heights.mark;
    const top = Math.round(y - capsTop(ctx, quote, voice));
    y += heights.quote;
    const found = pieces(ctx, quote, text, withStops(text, plain(c.emphasis ?? "")), voice);
    const words = wordsOf(ctx, quote, voice);
    const inPart = (word: (typeof words)[number]) =>
      found.some(
        (p) => p.line === word.line && word.x + word.sprite.block.w > p.x + 1 && word.x < p.x + p.w - 1,
      );
    const placed = words.map((word, i) => ({
      ...word,
      x: Math.round(x + word.x),
      y: Math.round(top + word.y),
      group: Math.floor(i / GROUP),
      key: inPart(word),
    }));
    const lit: Style = { ...voice, fill: theme.marker ? inkOn(theme.accent) : theme.accent, shade: 0 };
    const marked = found.map((p) => {
      const l = quote.lines[p.line] as TextBlock["lines"][number];
      const part = l.text.slice(p.from, p.to).trim();
      const ink = lineSprite(ctx, part, quote.fontPx, lit);
      const size = extents(ctx, [part], voice.font, quote.fontPx);
      const baseline = top + l.baseline;
      const h = size.up + Math.max(0, size.down);
      // Tighter than a marker usually is: it stands in a sentence.
      return {
        box: { x: x + p.x + 0.1 * h, y: baseline - size.up, w: p.w - 0.2 * h, h },
        ink: { sprite: ink, x: Math.round(x + p.x), y: baseline - (ink.block.lines[0]?.baseline ?? 0) },
      };
    });
    y += heights.rule;
    const rule = { x, y: Math.round(y - 0.004 * px), w: 0.08 * px, h: Math.max(2, Math.round(0.005 * px)) };
    y += 0.034 * small;
    const namePlace = at(sprite(name, by), y - capsTop(ctx, name, by));
    y += capsHeight(ctx, name, by) + 0.026 * small;
    return {
      card,
      mark: markPlace,
      words: placed,
      groups: Math.ceil(words.length / GROUP),
      marked,
      said: placed.findLast((word) => word.key)?.group ?? 0,
      rule,
      name: namePlace,
      ...(role && { role: at(sprite(role, as), y - capsTop(ctx, role, as)) }),
    };
  }
}
