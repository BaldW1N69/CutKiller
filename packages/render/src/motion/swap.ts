/** A sentence with one word that changes: each option leaves upwards as the next one comes from below. */
import { type Box, onlyStops } from "@cutkiller/core";
import { hashString } from "../texture";
import { ease, extents, graphemes, spaced, type TextBlock, textWidth } from "./kit";
import {
  capsHeight,
  capsTop,
  climbs,
  draws,
  goesWith,
  lay,
  lineSprite,
  mainSize,
  markOver,
  type Placed,
  plain,
  rising,
  type SceneOf,
  type Style,
  settle,
  smaller,
  sprite,
} from "./scene";

/** An option takes this long (s) to come in, pushing the one before out. */
const TURN_S = 0.5;
/** From the first letter to one a whole line further (s). */
const SPREAD_S = 0.2;
/** What a turn moves by, in font sizes: more than a letter is tall, for none to cross another. */
const TURN = 1.15;
/** Share of the option's size the words around it are set at, on lines of their own. */
const ASIDE = 0.6;
/** Same, in place of the shot: the sentence is read as one. */
const ASIDE_FULL = 0.8;

interface Option {
  letters: Placed[];
  w: number;
  /** Its ink, from the left of the slot. */
  ink: Box;
}

interface Layout {
  /** The size of an option. */
  px: number;
  /** Letters fade in and out over this much, below and above their line. */
  rise: number;
  leave: number;
  options: Option[];
  /** Before and after the slot, on its line; x from its start and from its end. */
  before?: Placed;
  after?: Placed;
  /** Lines of their own above and under it. */
  above?: Placed;
  under?: Placed;
}

export function drawSwap(sc: SceneOf<"swap">): void {
  const { ctx, theme, area } = sc;
  const { pace } = theme;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const n = made.options.length;
  const s = sc.hurried(sc.s, 0.68);
  // Each one is there, and the last one underlined, before all of it leaves.
  const sinceTurn = (i: number) => sc.since(i, 0.88);
  // The slot goes from the width of an option to that of the next, and already has that of the first.
  let slot = made.options[0]?.w ?? 0;
  let moving = false;
  made.options.forEach((o, i) => {
    // Quick to make room, slower to close up: the letters leaving have to be gone.
    const t = sinceTurn(i);
    const p = o.w > slot ? climbs(t, 0.4) : draws(t - 0.22, 0.4);
    slot += (o.w - slot) * p;
    if (p > 0 && p < 1) moving = true;
  });
  const beside = (made.before?.sprite.block.w ?? 0) + (made.before?.x ?? 0);
  const total = beside + slot + (made.after ? made.after.x + made.after.sprite.block.w : 0);
  const free = area.x + (area.w - total) / 2;
  const left = moving ? free : Math.round(free);
  const items: Placed[] = [];
  if (made.above) items.push(rising(sc, made.above, s));
  if (made.under) items.push(rising(sc, made.under, s - (pace === "still" ? 0 : 0.1)));
  if (made.before) items.push(rising(sc, { ...made.before, x: left }, s));
  if (made.after) {
    const x = left + beside + slot + made.after.x;
    items.push(rising(sc, { ...made.after, x }, s - (pace === "still" ? 0 : 0.1)));
  }
  // On its own line an option stays in the middle.
  const alone = !made.before && !made.after;
  const startOf = (o: Option) => (alone ? Math.round(area.x + (area.w - o.w) / 2) : left + beside);
  // It turns even in a theme that is still: the change is what is said.
  const turned = (t: number) => settle(pace === "still" ? "calm" : pace, t, TURN_S);
  const { px, rise, leave } = made;
  made.options.forEach((o, i) => {
    const [before, after] = [made.options[i - 1], made.options[i + 1]];
    const [since, next] = [sinceTurn(i), after ? sinceTurn(i + 1) : -1];
    if (since < 0 || next > TURN_S + SPREAD_S) return;
    const x = startOf(o);
    // Later further right, whichever option it is of: what is above another stays above it.
    const late = (at: number, other: Option | undefined) =>
      (SPREAD_S * (at - Math.min(x, other ? startOf(other) : x))) / area.w;
    for (const letter of o.letters) {
      const at = x + letter.x;
      const come = 1 - turned(since - late(at, before));
      const gone = turned(next - late(at, after));
      const dy = (before ? TURN * px : rise) * come - TURN * px * gone;
      const alpha = 1 - ease("ease-in-out", Math.abs(dy) / (dy > 0 ? rise : leave));
      if (alpha > 0) items.push({ ...letter, x: at, y: letter.y + dy, alpha });
    }
  });
  lay(ctx, items);
  const last = made.options[n - 1];
  if (theme.marker && last) {
    const box = { ...last.ink, x: left + beside + last.ink.x };
    markOver(sc, "underline", box, draws(sinceTurn(n - 1) - 0.45, 0.4), hashString(sc.g.id), theme.accent);
  }
}

function layout(sc: SceneOf<"swap">): Layout {
  const { ctx, c, theme, area, base, over, shade } = sc;
  const { display: font, tracking } = theme;
  const said: Style = { font, tracking, fill: theme.text, shade };
  const key: Style = { font, tracking, fill: theme.accent, shade };
  // A full stop alone goes with each option: on its own it would wander along the line.
  const [prefix, rest] = [plain(c.prefix), plain(c.suffix)];
  const stop = onlyStops(rest) ? rest : "";
  const suffix = stop ? "" : rest;
  const options = c.options.map((o) => plain(o) + stop);
  // « l'idée », « idée. »: nothing between them.
  const [glued, stuck] = [/['’(«“-]$/.test(prefix), /^[.,…)’'»”-]/.test(suffix)];
  const scale = over ? 1 : 1.25;
  const width = (text: string, px: number) => textWidth(ctx, text, font, px, tracking);
  const space = (px: number) => 0.26 * px;
  const widest = (px: number) => Math.max(...options.map((o) => width(o, px)));
  const mark = theme.marker ? 0.2 : 0;

  /** The largest size a line of the slot and what stands beside it can be set at. */
  const across = (before: string, after: string, max: number) => {
    let px = max;
    for (;;) {
      const w =
        (before ? width(before, px) + (glued ? 0 : space(px)) : 0) +
        widest(px) +
        (after ? width(after, px) + (stuck ? 0 : space(px)) : 0);
      if (w <= area.w || px <= 1) return px;
      px *= Math.min(0.99, area.w / w);
    }
  };
  const most = { alone: mainSize(sc, 0.125 * base * scale), inline: mainSize(sc, 0.1 * base * scale) };
  const alone = across("", "", most.alone);
  const whole = across(prefix, suffix, most.inline);
  const inline = whole >= (over ? 0.072 * base : 1.5 * sc.least) || (whole >= 0.8 * alone && whole > 0);
  // Otherwise the option has its own line, and keeps what follows it if there is room.
  const follows = suffix !== "" && !inline && (stuck || across("", suffix, alone) >= 0.92 * alone);
  const [before, after] = [inline ? prefix : "", inline || follows ? suffix : ""];
  const [over1, under1] = [inline ? "" : prefix, inline || follows ? "" : suffix];

  for (let k = 1; ; ) {
    const px = k * across(before, after, inline ? most.inline : most.alone);
    const aside = (text: string) =>
      text === ""
        ? undefined
        : goesWith(
            sc,
            text,
            said,
            { w: area.w, h: area.h },
            {
              maxPx: (over ? ASIDE : ASIDE_FULL) * px,
              maxLines: 2,
              leading: 1.05,
              align: "center",
            },
            px,
          );
    const [a, b] = [aside(over1), aside(under1)];
    const inks = options.map((o) => extents(ctx, [o], font, px));
    const up = Math.max(...inks.map((i) => i.up));
    const down = Math.max(...inks.map((i) => i.down), 0);
    const gap = 0.3 * px;
    const tall = (x: TextBlock | undefined) => (x ? capsHeight(ctx, x, said) + 0.2 * x.fontPx + gap : 0);
    // Room for an option on its way in and out.
    const line = Math.max(up + down + mark * px, 1.1 * px);
    const h = tall(a) + line + tall(b);
    if (h > area.h && k > 0.02) {
      k = smaller(k, h, area.h);
      continue;
    }
    let y = area.y + (area.h - h) / 2;
    const middle = (x: TextBlock) => Math.round(area.x + (area.w - x.w) / 2);
    const made: Layout = { px, rise: 0, leave: 0, options: [] };
    if (a) {
      made.above = { sprite: sprite(a, said), x: middle(a), y: Math.round(y - capsTop(ctx, a, said)) };
      y += tall(a);
    }
    const baseline = Math.round(y + up);
    // Never out of its area on the way.
    made.leave = Math.min(0.62 * px, Math.max(0.1 * px, baseline - up - area.y));
    made.rise = Math.min(0.62 * px, Math.max(0.1 * px, area.y + area.h - baseline - down));
    const onLine = (text: string, x: number): Placed => {
      const s = lineSprite(ctx, text, px, said);
      return { sprite: s, x, y: baseline - (s.block.lines[0]?.baseline ?? 0) };
    };
    if (before) made.before = onLine(before, glued ? 0 : space(px));
    if (after) made.after = onLine(after, stuck ? 0 : space(px));
    made.options = options.map((text, i) => {
      const parts = spaced(text) ? graphemes(ctx, text, font, px, tracking) : [{ text, x: 0 }];
      const w = width(text, px);
      const bare = width(text.slice(0, text.length - stop.length), px);
      const ink = inks[i] ?? { up: 0, down: 0 };
      return {
        w,
        ink: { x: 0, y: baseline - ink.up, w: bare, h: ink.up + 0.12 * px },
        letters: parts
          .filter((p) => p.text.trim() !== "")
          .map((p) => {
            const s = lineSprite(ctx, p.text, px, key);
            return { sprite: s, x: p.x, y: baseline - (s.block.lines[0]?.baseline ?? 0) };
          }),
      };
    });
    y += line + gap;
    if (b) made.under = { sprite: sprite(b, said), x: middle(b), y: Math.round(y - capsTop(ctx, b, said)) };
    return made;
  }
}
