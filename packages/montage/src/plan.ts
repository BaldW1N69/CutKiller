import { type Diagnostic, tr } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { onHits, onNotes } from "./heard";
import { cells, type Layout, layoutsFor } from "./layouts";
import { type CueSheet, DRIVING, PACES, SOFT } from "./music";
import type { Framed, Moment } from "./shots";
import { passageFrames, placements, type Shot, SLIDE_FRAMES, type Step, type Storyboard } from "./storyboard";

/** A held shot, seconds, by how much the song drives: about 2 s on drums and bass, 3.5 s on strings. */
const LONG_MAX_S = 5;
const holdS = (drive: number) => ({
  min: 1.75 + 0.7 * (USUAL_DRIVE - drive),
  ideal: 2.4 + 1.9 * (USUAL_DRIVE - drive),
});
const USUAL_DRIVE = 0.75;
const SPARES = [2, 8, 16];
/** Moments a step may look at past its own stretch of the trip, for other places. */
const LOOK_AHEAD = 10;
const places = (moments: Moment[]) => new Set(moments.map((m) => m.source)).size;
/** On a driving song, beats from one burst to the next. */
const BURST_AGAIN = 16;
const BURST_S = { max: 2, shot: 0.2 };
/** Longest burst when it follows a roll of the drums, its first shot waiting for it. */
const ROLL_S = 2.6;
/** Before a drop, how long each picture is looked at. */
const WAIT_SHOT_S = 2.2;
/** Longest held shot once a heavy song has exploded. */
const POUND_S = 1.7;
/** Power of a picture worth showing again after a drop, and the length of its pieces. */
const STRONG = 0.4;
const PIECE_S = 1.3;
const MOSAIC_S = 5.5;
/** A face wider than this share of its cell reads badly: another shot goes first. */
const FULL_CELL = 0.6;

export interface PlanOptions {
  sheet: CueSheet;
  moments: readonly Moment[];
  wide: boolean;
  /** Share of the height left between letterbox bars. */
  band?: number;
  title?: string;
  variant: number;
  music?: Storyboard["music"];
  /** Opens on this shot, in one take: its instant `in` falls on beat `hit`, where the song hits. */
  open?: Shot & { hit: number };
  /** The words sung that some file shows, and the beat each is sung on. */
  sung?: readonly { beat: number; sources: readonly string[] }[];
  /** Crop of a moment in a cell of that shape, or undefined when a face does not fit. */
  frame: (m: Moment, aspect: number, durationS: number) => Framed | undefined;
}

/** How much the shots allow: 3 everything, 2 slower and smaller, 1 no burst, 0 held shots only. */
type Richness = 0 | 1 | 2 | 3;

interface Draft {
  recipe: Step["recipe"];
  from: number;
  to: number;
  every: 0.5 | 1;
  enter: Step["enter"];
  on?: number[];
  /** A mosaic of three or four cells. */
  small?: boolean;
  /** After the drop of a heavy song. */
  pound?: boolean;
}

/** The song cut to its first `last` beats. */
function shorten(sheet: CueSheet, last: number): CueSheet {
  return {
    ...sheet,
    beats: sheet.beats.slice(0, last + 1),
    downbeats: sheet.downbeats.filter((b) => b < last),
    ...(sheet.drop !== undefined && sheet.drop >= last ? { drop: undefined } : {}),
    sections: sheet.sections
      .filter((s) => s.fromBeat < last)
      .map((s) => ({ ...s, toBeat: Math.min(s.toBeat, last) })),
    ...(sheet.struck
      ? {
          struck: {
            ...sheet.struck,
            hits: sheet.struck.hits.filter((h) => h.beat < last),
            fills: sheet.struck.fills.filter(([, to]) => to < last),
            ...(sheet.struck.licks
              ? {
                  licks: sheet.struck.licks
                    .map((notes) => notes.filter((b) => b < last))
                    .filter((notes) => notes.length >= 4),
                }
              : {}),
            hushes: sheet.struck.hushes.filter(([, to]) => to < last),
          },
        }
      : {}),
  };
}

/**
 * Beat of the moment the song hits: where it explodes, else where it gets strong, else where its drums come back
 * after a silence. Undefined when nothing of the sort happens.
 */
export function dropOf(sheet: CueSheet): number | undefined {
  const { sections, struck } = sheet;
  if (sheet.drop !== undefined) return sheet.drop;
  const strong = sections.find(
    (s, i) => i > 0 && s.level === "strong" && sections[i - 1]?.level !== "strong",
  );
  const { back } = struck ?? {};
  // The drums come back a beat or two from where the part was heard to change: they are the hit.
  if (strong && back !== undefined && Math.abs(back - strong.fromBeat) <= 2) return back;
  return strong?.fromBeat ?? back;
}

/** Once the song has hit, the opening goes on this long, and each picture after it lasts at least that. */
const AFTER_HIT_S = 0.9;
const PASSING_S = 0.55;
/** Seconds of the file an opening shot needs after the instant that falls on the hit. */
export const OPEN_AFTER_S = 1.2;

/**
 * One take that the song hits in, then a whole picture on every beat, or every other one when they
 * rush: nothing moves but the places.
 */
function unveiled(sheet: CueSheet, hit: number, richness: Richness): Draft[] {
  const last = sheet.beats.length - 1;
  const beat = (sheet.beats[last] as number) / last / sheet.fps;
  const until = hit + Math.max(1, Math.floor(AFTER_HIT_S / beat + 0.35));
  const unit = Math.max(1, Math.ceil(PASSING_S / beat - 1e-6)) * (richness >= 2 ? 1 : richness === 1 ? 3 : 6);
  const count = Math.floor((last - until) / unit);
  const drafts: Draft[] = [{ recipe: "opening", from: 0, to: until, every: 1, enter: "cut" }];
  if (count < 1) return [];
  const at = (k: number) => until + k * unit;
  // The last picture takes what is left; the others come twelve at a time at most.
  for (let k = 0; k < count - 1; ) {
    const n = Math.min(12, count - 1 - k);
    const [from, to] = [at(k), at(k + n)];
    if (n === 1) drafts.push({ recipe: "long", from, to, every: 1, enter: "cut" });
    else {
      const on = Array.from({ length: n }, (_, i) => from + i * unit);
      drafts.push({ recipe: "burst", from, to, every: 1, enter: "cut", on });
    }
    k += n;
  }
  drafts.push({ recipe: "ending", from: at(count - 1), to: last, every: 1, enter: "cut" });
  return drafts;
}

/** The moments without the stretch the opening shot shows: no instant is seen twice. */
function besides(moments: readonly Moment[], open: Shot | undefined): Moment[] {
  if (!open) return [...moments];
  return moments.filter((m) => m.source !== open.source);
}

/** What happens on which beats, from the shape of the song alone. */
function outline(sheet: CueSheet, richness: Richness, rand: () => number): Draft[] {
  const last = sheet.beats.length - 1;
  const drive = sheet.drive ?? USUAL_DRIVE;
  const [soft, driving] = [drive < SOFT, drive >= DRIVING];
  const held = holdS(drive);
  const beat = (sheet.beats[last] as number) / last / sheet.fps;
  const beatsOf = (s: number, round: (v: number) => number) =>
    round(s / beat + (round === Math.ceil ? -1e-6 : 1e-6));
  const least = Math.max(1, beatsOf(held.min, Math.ceil));
  const most = Math.max(least, beatsOf(LONG_MAX_S, Math.floor));
  const drafts: Draft[] = [];
  const push = (recipe: Draft["recipe"], from: number, to: number, every: Draft["every"] = 1) =>
    drafts.push({ recipe, from, to, every, enter: "cut" });
  const latest = (back = 1) => drafts[drafts.length - back];

  if (last < 8) {
    if (last <= most) push("ending", 0, last);
    else {
      push("opening", 0, Math.ceil(last / 2));
      push("ending", Math.ceil(last / 2), last);
    }
    return drafts;
  }

  /** Held shots from beat to beat; too short a rest is given to the step before. */
  const longs = (from: number, to: number) => {
    const length = to - from;
    if (length <= 0) return;
    const before = latest();
    const room = before?.recipe === "mosaic" ? beatsOf(MOSAIC_S, Math.floor) : most;
    if (length < least && before && before.recipe !== "burst" && to - before.from <= room) {
      before.to = to;
      return;
    }
    // Else the two share the time evenly, rather than a long shot then a blink.
    if (length < least && before?.recipe === "long" && to - before.from >= 2 * least) {
      const middle = before.from + Math.ceil((to - before.from) / 2);
      before.to = middle;
      push("long", middle, to);
      return;
    }
    const ideal = richness === 0 ? LONG_MAX_S : held.ideal;
    const fewest = Math.ceil(length / most);
    const count = Math.max(
      fewest,
      Math.min(Math.round((length * beat) / ideal), Math.floor(length / least)),
      1,
    );
    const edge = (i: number) => from + Math.round((length * i) / count);
    for (let i = 0; i < count; i++) push("long", edge(i), edge(i + 1));
  };
  const halves = beat / 2 >= BURST_S.shot;
  /** Beats a mosaic is worth: its cells, then one or two beats to look at it. */
  const spanOf = (every: number) => Math.min(Math.ceil(5 * every) + 2, beatsOf(MOSAIC_S, Math.floor));
  const mosaicAllowed = () =>
    richness > 0 &&
    !(latest()?.recipe === "mosaic" && latest(2)?.recipe === "mosaic") &&
    // A soft song is watched, not counted: one is enough.
    !(soft && drafts.some((d) => d.recipe === "mosaic"));

  /** A mosaic and held shots in `from`..`to`, the mosaic at the end when a strong part follows. */
  const mosaic = (from: number, to: number, every: Draft["every"], atEnd: boolean) => {
    const length = to - from;
    let span = Math.min(length, spanOf(every));
    const rest = length - span;
    if (rest > 0 && rest < least) span = length * beat <= MOSAIC_S ? length : length - least;
    if (span < 2 * every + 1 || !mosaicAllowed()) longs(from, to);
    else if (atEnd) {
      longs(from, to - span);
      push("mosaic", to - span, to, every);
    } else {
      push("mosaic", from, from + span, every);
      longs(from + span, to);
    }
  };
  const burst = (from: number, to: number): number => {
    const length = Math.min(to - from, Math.max(2, Math.floor(beatsOf(BURST_S.max, Math.floor) / 2) * 2));
    if (soft || latest()?.recipe === "burst") return from;
    if (richness < 2 || length < 2 || length * beat > BURST_S.max + 1e-6) return from;
    const every = richness === 3 && driving && halves && to - from >= 8 ? 0.5 : 1;
    // Two quick shots are a stumble, not a burst.
    if (length / every < 3) return from;
    push("burst", from, from + length, every);
    follow(latest() as Draft);
    return from + length;
  };
  /** The shots of a burst arrive on what the drums strike, when they strike enough. */
  const follow = (d: Draft) => {
    const on = sheet.struck && onHits(sheet, d.from, d.to, d.every, sheet.struck);
    if (on) d.on = on;
  };
  /** The roll that leads to `at`, from the beat it starts in. */
  const rollInto = (at: number): number | undefined => {
    const roll = sheet.struck?.fills.find(([a, b]) => b > at - 1.25 && b <= at + 0.25 && a < at);
    const start = roll && Math.floor(roll[0] + 0.25);
    return start !== undefined && start < at && (at - start) * beat <= ROLL_S ? start : undefined;
  };
  /** Held shots and mosaics in turn, up to `to`. */
  const turns = (
    start: number,
    to: number,
    o: { every: Draft["every"]; hold: boolean; chain: boolean; burstAt?: number },
  ) => {
    let [at, hold, burstAt] = [start, o.hold, o.burstAt];
    while (at < to) {
      if (burstAt !== undefined && at >= burstAt) {
        const after = to - at >= least + 2 ? burst(at, to - least) : at;
        burstAt = driving && after > at ? after + BURST_AGAIN : undefined;
        if (after > at) [at, hold] = [after, true];
      }
      const left = to - at;
      if (hold) {
        const length = Math.max(least, Math.min(beatsOf(held.ideal, Math.round), most));
        if (left < length + 4) return longs(at, to);
        push("long", at, at + length);
        at += length;
      } else {
        // Two mosaics in a row, the second filling over the first.
        const [one, two] = [Math.ceil(5 * o.every) + 1, Math.ceil(4 * o.every) + 2];
        const rest = left - one - two;
        if (o.chain && richness === 3 && (one + two) * beat <= MOSAIC_S && (rest === 0 || rest >= least)) {
          push("mosaic", at, at + one, o.every);
          push("mosaic", at + one, at + one + two, o.every);
          at += one + two;
        } else {
          const end = left - spanOf(o.every) >= least ? at + spanOf(o.every) : to;
          mosaic(at, end, o.every, false);
          at = end;
        }
      }
      hold = !hold;
    }
  };

  const [first] = sheet.sections;
  let open = first?.level === "calm" && first.toBeat >= 8 && 8 * beat <= LONG_MAX_S && last >= 16 ? 8 : 4;
  while (open < least && open + 8 <= last) open += 4;
  const fades = sheet.sections.at(-1);
  const slow = fades?.trend === "down" && fades.toBeat - fades.fromBeat >= 8 && 8 * beat <= LONG_MAX_S;
  const close = (4 < least || slow) && last - open >= 12 ? 8 : 4;
  const end = last - close;
  push("opening", 0, open);
  // Slow songs fill their mosaics on the half beat: six cells would take too long.
  const pace = beat > 0.65 && !soft ? 0.5 : 1;

  if (sheet.heavy && sheet.drop !== undefined && richness > 0 && end - sheet.drop >= 4) {
    drafts.pop();
    pounded(drafts, { drop: sheet.drop, end, beat, richness });
  } else if (sheet.steady) {
    const lively = first?.level === "strong" || (driving && sheet.drive !== undefined);
    const every = lively && halves ? 0.5 : pace;
    if (first?.level === "calm") longs(open, end);
    else turns(open, end, { every, hold: false, chain: lively, burstAt: open + (end - open) / 2 });
  } else {
    let dropped = false;
    sheet.sections.forEach((part, i) => {
      const [from, to] = [Math.max(part.fromBeat, open), Math.min(part.toBeat, end)];
      if (to <= from) return;
      const next = sheet.sections[i + 1];
      if (part.level === "strong") {
        // The picture stops for a beat, then the song hits.
        const before = latest();
        const hush = beat >= 0.45 ? 1 : 2;
        const still = before?.recipe === "long" || before?.recipe === "opening";
        const roll = soft || richness < 2 ? undefined : rollInto(from);
        if (!dropped && before && still && roll !== undefined) {
          // The drums roll into it: quick shots on each stroke, and the best one lands on the hit.
          const whole = before.recipe === "long" && roll - before.from < 2;
          const start = whole ? before.from : roll;
          const rolling: Draft = { recipe: "burst", from: start, to: from, every: 1, enter: "cut" };
          follow(rolling);
          if (rolling.on && start - before.from >= (whole ? 0 : 2) && (from - start) * beat <= ROLL_S) {
            if (whole) drafts.pop();
            else before.to = start;
            drafts.push(rolling);
            dropped = true;
            turns(from, to, { every: driving && halves ? 0.5 : pace, hold: true, chain: driving });
            return;
          }
        }
        if (!dropped && !soft && richness > 0 && before && still && before.to - before.from - hush >= 2) {
          before.to -= hush;
          push("freeze", from - hush, from);
        }
        dropped = true;
        const at = burst(from, to);
        turns(at, to, {
          every: driving && halves ? 0.5 : pace,
          hold: true,
          chain: driving,
          ...(driving && at > from ? { burstAt: at + BURST_AGAIN } : {}),
        });
      } else if (part.level === "calm" || part.trend === "down") longs(from, to);
      else mosaic(from, to, pace, next?.level === "strong" && next.fromBeat < end);
    });
  }
  push("ending", end, last);
  if (sheet.struck && richness > 0 && !drafts.some((d) => d.pound)) {
    const { fills, hushes } = sheet.struck;
    if (!soft && richness >= 2) for (const [a, b] of fills) rolled(drafts, a, b, { least, beat, follow });
    // Quiet before the song hits: its phrases quicken the edit from there on.
    const hit = dropOf(sheet) ?? open;
    const dies = fades?.trend === "down" || fades?.level === "calm";
    if (!soft && richness >= 2)
      for (const notes of sheet.struck.licks ?? [])
        if ((notes[0] as number) >= hit) quickened(drafts, notes, { beat, last, fades: dies });
    for (const [a, b] of hushes) hushed(drafts, a, b, least);
  }

  const borders = new Set(sheet.sections.map((s) => s.fromBeat));
  drafts.forEach((d, i) => {
    const before = drafts[i - 1];
    if (!before || d.recipe === "mosaic") return;
    if (before.recipe === "mosaic") d.enter = "cover";
    else if (soft && richness > 0) d.enter = "fade";
    else if (d.recipe === "long" && before.recipe === "long" && borders.has(d.from) && richness > 0) {
      const draw = rand();
      d.enter = draw < 0.4 ? "center" : draw < 0.55 ? "squares" : "cut";
    }
  });
  return drafts;
}

/**
 * A heavy song: long quiet pictures while it waits, the last one stopped, then its drop. From
 * there every beat brings a whole picture, eight at a time: the first of them holds for two, the
 * last ones come twice as fast.
 */
function pounded(drafts: Draft[], o: { drop: number; end: number; beat: number; richness: Richness }): void {
  const { drop, end, beat, richness } = o;
  const hush = drop < 3 ? 0 : beat >= 0.45 ? 1 : 2;
  const wait = drop - hush;
  const shots = Math.max(1, Math.min(wait >> 1, Math.round((wait * beat) / WAIT_SHOT_S)));
  const edge = (i: number) => Math.round((wait * i) / shots);
  for (let i = 0; i < shots; i++)
    drafts.push({ recipe: i ? "long" : "opening", from: edge(i), to: edge(i + 1), every: 1, enter: "cut" });
  if (hush > 0) drafts.push({ recipe: "freeze", from: wait, to: drop, every: 1, enter: "cut" });
  // A cut on each beat, or on every other one when they rush.
  const unit = (beat < 0.42 ? 2 : 1) * (richness === 1 ? 2 : 1);
  for (let at = drop; at < end; ) {
    const left = end - at;
    const to = left < 12 * unit && left > 8 * unit ? at + 4 * unit : Math.min(end, at + 8 * unit);
    const hold = Math.min(to - at, 2 * unit * beat <= POUND_S ? 2 * unit : unit);
    const from = at + hold;
    const base = { every: 1, enter: "cut", pound: true } as const;
    const on: number[] = [];
    for (let b = from; b < to; b += unit) {
      on.push(b);
      if (richness === 3 && to - at === 8 * unit && b >= to - 2 * unit && (unit * beat) / 2 >= BURST_S.shot)
        on.push(b + unit / 2);
    }
    if (on.length >= 2) {
      drafts.push(
        { ...base, recipe: "long", from: at, to: from },
        { ...base, recipe: "burst", from, to, on },
      );
    } else drafts.push({ ...base, recipe: "long", from: at, to });
    at = to;
  }
}

/** A roll inside a held shot becomes a burst on its strokes, unless another burst is near. */
function rolled(
  drafts: Draft[],
  a: number,
  b: number,
  o: { least: number; beat: number; follow: (d: Draft) => void },
): void {
  const from = Math.floor(a + 0.25);
  const i = drafts.findIndex((d) => d.recipe === "long" && d.from <= from && b <= d.to);
  const d = drafts[i];
  if (!d) return;
  const near = drafts.some((x) => x.recipe === "burst" && x.from < b + 8 && x.to > a - 8);
  const to = Math.ceil(b - 0.25);
  // What is left after it is too short to be a shot: the last stroke holds.
  const until = d.to - to >= o.least ? to : d.to;
  if (near || (from - d.from < o.least && from !== d.from) || (until - from) * o.beat > ROLL_S) return;
  const burst: Draft = { recipe: "burst", from, to: until, every: 1, enter: "cut" };
  o.follow(burst);
  if (!burst.on) return;
  drafts.splice(
    i,
    1,
    ...(from > d.from ? [{ ...d, to: from }] : []),
    burst,
    ...(until < d.to ? [{ ...d, from: until }] : []),
  );
}

/** A held shot is looked at this long before a quick phrase cuts it. */
const BEFORE_LICK_S = 0.9;

/**
 * The melody quickens over a held shot: more pictures, on its notes. A burst, its last shot held
 * with the last note; at the end of the edit, a small mosaic that fills over the last shot.
 */
function quickened(
  drafts: Draft[],
  notes: readonly number[],
  o: { beat: number; last: number; fades: boolean },
): void {
  const [first, end] = [notes[0] as number, notes.at(-1) as number];
  const from = Math.round(2 * first) / 2;
  const i = drafts.findIndex((d) => d.from < from && from < d.to);
  const d = drafts[i];
  if (!d || (d.recipe !== "long" && d.recipe !== "ending")) return;
  if ((from - d.from) * o.beat < BEFORE_LICK_S) return;
  if (d.recipe === "ending") {
    if (o.fades) return;
    // Cells on the half beat or the beat, whichever is nearer to the notes, then a beat to look at it.
    const every = ((end - first) / (notes.length - 1)) * 1.5 < 1 && o.beat / 2 >= 0.15 ? 0.5 : 1;
    const start = every === 1 ? Math.round(first) : from;
    if (o.last - start < 3 * every + 1 || (start - d.from) * o.beat < BEFORE_LICK_S) return;
    d.to = start;
    drafts.push({ recipe: "mosaic", from: start, to: o.last, every, enter: "cut", small: true });
    return;
  }
  const next = drafts[i + 1];
  if (next?.recipe === "burst") return;
  const on = onNotes(notes, from, d.to, o.beat);
  if (!on) return;
  drafts.splice(i + 1, 0, { recipe: "burst", from, to: d.to, every: 1, enter: "cut", on });
  d.to = from;
}

/** Where the song stops the picture stops too, and moves again with it. */
function hushed(drafts: Draft[], a: number, b: number, least: number): void {
  const [from, to] = [Math.round(2 * a) / 2, Math.round(2 * b) / 2];
  if (to - from < 0.5) return;
  const held = (d: Draft | undefined) => d?.recipe === "long" || d?.recipe === "opening";
  const i = drafts.findIndex((d) => d.from < from && from < d.to);
  const d = drafts[i];
  const [before, next] = [drafts[i - 1], drafts[i + 1]];
  if (!d || !held(d) || next?.recipe === "freeze") return;
  const freeze: Draft = { recipe: "freeze", from, to, every: 1, enter: "cut" };
  if (from - d.from < Math.min(2, least)) {
    // Too short a shot before it: the one before that waits for the silence instead.
    if (!before || !held(before) || d.to - to < 2) return;
    before.to = from;
    d.from = to;
    drafts.splice(i, 0, freeze);
    return;
  }
  if (to >= d.to) {
    // It ends in the shot after, which waits for the song.
    if (next && to > d.to) {
      if (!(held(next) || next.recipe === "ending") || next.to - to < 2) return;
      next.from = to;
    }
    d.to = from;
    drafts.splice(i + 1, 0, freeze);
  } else if (d.to - to >= least) {
    drafts.splice(i + 1, 0, freeze, { ...d, recipe: "long", from: to, enter: "cut" });
    d.to = from;
  }
}

/** A strong moment in pieces of a shot each: once the song has exploded, it comes back. */
function inPieces(m: Moment, _: number, all: readonly Moment[]): Moment[] {
  // The two strongest long ones stay whole: the hit takes one of them, the end another.
  const filmed = all
    .filter((x) => !x.still && x.out - x.in >= 2 * PIECE_S)
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0));
  if (filmed.indexOf(m) < 2) return [m];
  const count = m.still || (m.power ?? 0) < STRONG ? 1 : Math.floor((m.out - m.in) / PIECE_S);
  if (count < 2) return [m];
  const edge = (i: number) => m.in + ((m.out - m.in) * i) / count;
  return Array.from({ length: count }, (_, i) => ({
    ...m,
    ...(i ? { id: `${m.source}@${edge(i).toFixed(2)}` } : {}),
    in: edge(i),
    out: edge(i + 1),
  }));
}

/** Splits the longest moments until there are `wanted`, each long enough to be worth a shot. */
function split(moments: readonly Moment[], wanted: number): Moment[] {
  const pool = [...moments];
  for (const least of [2.4, 1.2, 0.6])
    while (pool.length < wanted) {
      const length = (m: Moment) => (m.still ? 0 : m.out - m.in);
      const longest = pool.reduce(
        (best, m, i) => (length(m) > length(pool[best] as Moment) + 1e-9 ? i : best),
        0,
      );
      const m = pool[longest] as Moment;
      if (length(m) < 2 * least) break;
      const middle = (m.in + m.out) / 2;
      pool.splice(
        longest,
        1,
        { ...m, out: middle },
        { ...m, id: `${m.source}@${middle.toFixed(2)}`, in: middle },
      );
    }
  return pool.sort((a, b) => a.order - b.order || a.in - b.in);
}

interface Slot {
  /** Seconds shown before the beat (sliding in) and from it on. */
  lead: number;
  run: number;
  aspect: number;
}

/** Gives every step its shots, or undefined when these moments cannot fill it. */
function cast(
  drafts: Draft[],
  o: PlanOptions,
  sheet: CueSheet,
  rand: () => number,
  /** Moments cut in addition to those needed: more to choose from, but shorter ones. */
  spare: number,
): Step[] | undefined {
  const { fps } = sheet;
  const full = o.wide ? 16 / 9 : 9 / 16;
  let shape: Layout | undefined;
  const steps: Step[] = [];
  for (const [i, d] of drafts.entries()) {
    const step: Step = {
      id: `s${String(i + 1).padStart(2, "0")}`,
      recipe: d.recipe,
      fromBeat: d.from,
      toBeat: d.to,
      shots: [],
      every: d.every,
      enter: d.enter,
      ...(d.on ? { on: d.on } : {}),
    };
    let count = d.recipe === "burst" ? (d.on?.length ?? (d.to - d.from) / d.every) : 1;
    if (d.recipe === "mosaic") {
      const room = Math.floor((d.to - d.from - 1) / d.every) + 1;
      const free = layoutsFor({ wide: o.wide, beats: Math.min(room, 6), moments: o.moments.length }).filter(
        (l) => (l.kind !== shape?.kind || l.count !== shape.count) && (o.moments.length >= 5 || l.count <= 4),
      );
      // Rather a full mosaic than a small one held for long.
      const largest = Math.max(...free.map((l) => l.count));
      const large = Math.max(largest - 2, Math.min(largest, room - 4));
      const choice = free.filter((l) => (d.small ? l.count <= 4 : l.count >= large));
      shape = choice[Math.floor(rand() * choice.length)];
      if (!shape) return undefined;
      step.layout = shape;
      count = shape.count;
    }
    step.shots = Array.from({ length: count }, () => ({ source: "", in: 0 }));
    steps.push(step);
  }

  // How long each shot shows, read from the timeline itself.
  const slots: Slot[][] = steps.map((s) => {
    const cell = s.layout && cells(s.layout)[0];
    const aspect = cell ? (full * cell.w) / cell.h / (o.band ?? 1) : full;
    return s.shots.map(() => ({ lead: 0, run: 0, aspect }));
  });
  const behind = new Map<number, number>();
  for (const p of placements({ version: 1, variant: 0, steps }, sheet)) {
    const length = (p.to - p.from) / fps;
    if (p.role === "hold") continue;
    if (p.shot < 0) behind.set(p.step, length);
    else (slots[p.step]?.[p.shot] as Slot)[p.role === "cover" ? "lead" : "run"] += length;
  }
  steps.forEach((s, i) => {
    const passage = passageFrames(s.enter) / 2 / fps;
    if (passage === 0) return;
    (slots[i]?.[0] as Slot).lead += passage;
    (slots[i - 1]?.at(-1) as Slot).run += passage;
  });

  const wanted = steps.reduce((n, s) => n + (s.recipe === "freeze" ? 0 : s.shots.length), 0);
  const pounding = sheet.heavy === true && sheet.drop !== undefined;
  const pounds = (s: Step) => pounding && s.fromBeat >= (sheet.drop as number);
  // On a heavy song that has exploded, what is strong and moves; the quiet pictures were for the wait.
  const strength = (m: Moment) => 2 * (m.power ?? 0) + Math.min(0.6, m.motion) - Math.max(0, m.suits ?? 0);
  let pool = split(pounding ? o.moments.flatMap(inPieces) : o.moments, wanted + spare);
  // More than enough: those that go least with the song stay out, unless it names them. A heavy
  // song needs them all: the quiet ones for its wait, the strong ones, which may be bright, after.
  if (!pounding && pool.some((m) => m.suits !== undefined)) {
    const keep = Math.max(wanted + 4, Math.ceil(1.25 * wanted));
    const named = new Set((o.sung ?? []).flatMap((w) => w.sources));
    // A picture per beat goes round every place: each keeps the moment that goes best with the song.
    const one = new Map<string, Moment>();
    for (const m of o.open ? pool : []) {
      const kept = one.get(m.source);
      if (!kept || (m.suits ?? 0) > (kept.suits ?? 0)) one.set(m.source, m);
    }
    const out = pool
      .filter((m) => !named.has(m.source) && one.get(m.source) !== m)
      .sort((a, b) => (a.suits ?? 0) - (b.suits ?? 0))
      .slice(0, Math.max(0, pool.length - keep));
    pool = pool.filter((m) => !out.includes(m));
  }
  const fits = (m: Moment, s: Slot, run = s.run): Framed | undefined =>
    m.out - m.in + 1e-6 >= s.lead + run ? o.frame(m, s.aspect, s.lead + run) : undefined;
  /** The best of `from` for a slot; ties go to the first. */
  const best = (from: Moment[], s: Slot, value: (m: Moment, f: Framed) => number, run?: number) => {
    let found: { m: Moment; value: number } | undefined;
    for (const m of from) {
      const framed = fits(m, s, run);
      if (!framed) continue;
      const v = value(m, framed) - Math.max(0, framed.fill - FULL_CELL);
      if (!found || v > found.value + 1e-9) found = { m, value: v };
    }
    return found?.m;
  };
  const take = (step: Step, k: number, m: Moment, s: Slot) => {
    // In a burst, the heart of the moment; elsewhere its start, so that it can run.
    const slack = m.still ? 0 : m.out - m.in - s.lead - s.run;
    // Once a heavy song has exploded, the heart too, and the edit ends on the end of its shot.
    const into = pounding && step.recipe === "ending" ? 1 : step.recipe === "burst" || pounds(step) ? 0.5 : 0;
    const start = m.in + s.lead + Math.max(0, slack) * into;
    step.shots[k] = { source: m.source, in: Math.ceil(start * 1000 - 1e-6) / 1000 };
  };
  /** Shots already chosen, « step:shot ». */
  const given = new Set<string>();
  const give = (i: number, k: number, m: Moment | undefined): boolean => {
    if (!m) return false;
    given.add(`${i}:${k}`);
    take(steps[i] as Step, k, m, slots[i]?.[k] as Slot);
    pool = pool.filter((x) => x !== m);
    return true;
  };

  /**
   * The shot before a mosaic goes on behind it: long enough if one is, else another
   * shot takes its place there.
   */
  const reserve = (
    i: number,
    from: Moment[],
    value: (m: Moment, f: Framed) => number,
  ): Moment | undefined => {
    const slot = slots[i]?.at(-1) as Slot;
    const more = behind.get(i + 1) ?? 0;
    const whole = best(from, slot, value, slot.run + more);
    if (whole || more === 0) return whole;
    return best(from, slot, value);
  };

  /** How many times a file was shown so far. */
  const times = (source: string) =>
    steps.reduce((n, s) => n + s.shots.filter((x) => x?.source === source).length, 0);
  /** What is strong is kept for the drop: shown before it, it spoils it. */
  const waits = (s: Step) => pounding && s.fromBeat < (sheet.drop as number);
  // With no mood to choose them, the pictures of the wait are the dark and quiet ones.
  const early = (s: Step, m: Moment) =>
    waits(s) ? 2 * (m.power ?? 0) + (sheet.vague ? 4 * m.luma + Math.min(0.6, m.motion) : 0) : 0;

  // The best shots go where they count: first, on the hit, last.
  const hit = dropOf(sheet);
  const landing =
    hit === undefined
      ? -1
      : steps.findIndex((s) => s.fromBeat <= hit && hit < s.toBeat && s.recipe !== "freeze");
  // On a roll each shot is a blink: the strongest is the one that holds after it.
  const held = steps[landing]?.on && steps[landing + 1]?.recipe === "long" ? landing + 1 : landing;
  const drop = held > 0 && held < steps.length - 1 ? held : steps.findIndex((s) => s.recipe === "burst");
  // A trip opens and closes on places rather than faces, near its start and its end.
  const latestOrder = Math.max(1, ...o.moments.map((m) => m.order));
  const place = (m: Moment) => m.score - (m.face ? 0.5 : 0);
  const opens = (m: Moment, f: Framed) =>
    place(m) - (0.3 * m.order) / latestOrder - (o.title ? 2 * f.fill : 0) - early(steps[0] as Step, m);
  // It ends as loud as it hit: on something strong too.
  const closes = (m: Moment) =>
    place(m) + (0.3 * m.order) / latestOrder - Math.min(0.3, m.motion) + (pounding ? strength(m) : 0);
  const hits = (m: Moment) =>
    pounding
      ? // After pictures in the dark, the one that lights up.
        strength(m) + Math.min(1, 3 * m.luma)
      : m.score + Math.min(0.1, m.motion / 2) + (m.power ?? 0);
  // A mosaic that fills over the last shot leaves it the last word.
  const end = steps.length - (steps.at(-1)?.recipe === "mosaic" && steps.length > 1 ? 2 : 1);
  if (o.open) {
    const waited = (sheet.beats[o.open.hit] as number) / fps;
    const step = steps[0] as Step;
    step.hit = o.open.hit;
    step.shots = [{ source: o.open.source, in: Math.max(0, Math.round((o.open.in - waited) * 1000) / 1000) }];
    given.add("0:0");
  } else if (!give(0, 0, reserve(0, pool, opens))) return undefined;
  const last = () => end === 0 || give(end, 0, reserve(end, [...pool].reverse(), closes));
  const struck = () => drop <= 0 || give(drop, 0, best(pool, slots[drop]?.[0] as Slot, hits));
  // The hit of a heavy song chooses before its end.
  if (!(pounding ? struck() && last() : last() && struck())) return undefined;

  // A word is sung and a shot shows it: they meet.
  for (const { beat, sources } of o.sung ?? []) {
    const i = steps.findIndex((s) => s.fromBeat <= beat && beat < s.toBeat && s.recipe !== "freeze");
    const step = steps[i];
    if (!step) continue;
    const arrives = (k: number) => step.on?.[k] ?? step.fromBeat + k * step.every;
    const k = step.shots.findLastIndex((_, n) => n === 0 || arrives(n) <= beat + 0.25);
    if (given.has(`${i}:${k}`)) continue;
    const showing = pool.filter((m) => sources.includes(m.source));
    give(
      i,
      k,
      best(showing, slots[i]?.[k] as Slot, (m) => m.score - sources.indexOf(m.source) / 4),
    );
  }

  // What goes best with the song is held, from about there in the trip; the rest only passes.
  if (pool.some((m) => m.suits !== undefined))
    for (const [i, step] of steps.entries()) {
      if (step.recipe !== "long" || given.has(`${i}:0`) || pounds(step)) continue;
      const at = (i / steps.length) * pool.length;
      const reach = Math.max(3, 0.3 * pool.length);
      const near = waits(step) ? pool : pool.filter((_, n) => Math.abs(n + 0.5 - at) <= reach);
      const shown = (m: Moment) => steps.some((s) => s.shots.some((x) => x.source === m.source));
      const value = (m: Moment) =>
        m.score + (m.suits ?? 0) - Math.min(0.4, m.motion) - (shown(m) ? 0.5 : 0) - early(step, m);
      give(i, 0, reserve(i, near, value));
    }

  // The rest tells the trip in order: each step draws from its own stretch of the shots.
  const open = (i: number) =>
    steps[i]?.recipe === "freeze"
      ? []
      : (steps[i] as Step).shots.map((_, k) => k).filter((k) => !given.has(`${i}:${k}`));
  let left = steps.reduce((n, _, i) => n + open(i).length, 0);
  /** Files shown in the part of the song this one brings back. */
  const recalls = (step: Step): Set<string> => {
    const part = sheet.sections.find((s) => s.fromBeat <= step.fromBeat && step.fromBeat < s.toBeat);
    const earlier = part?.like === undefined ? undefined : sheet.sections[part.like];
    if (!earlier) return new Set();
    const there = steps.filter((s) => s.fromBeat >= earlier.fromBeat && s.fromBeat < earlier.toBeat);
    return new Set(there.flatMap((s) => s.shots.map((x) => x.source)).filter(Boolean));
  };
  let from = pool;
  for (const [i, step] of steps.entries()) {
    const free = open(i);
    const count = free.length;
    if (count === 0) continue;
    const again = recalls(step);
    if (from.length < left) return undefined;
    let chosen: Moment[] = [];
    let kept: Moment[] | undefined;
    // A burst flashes the whole trip; the rest follows its order.
    const anywhere = step.recipe === "burst" || pounds(step);
    const most = anywhere ? from.length : from.length - (left - count);
    // Two more than its share, to choose: the next pieces of the same shot are not a choice.
    const share = Math.max(Math.floor((count * from.length) / left), Math.min(count + 2, most));
    for (let size = anywhere ? most : share; ; size++) {
      if (size > most || (kept && size > share + LOOK_AHEAD)) break;
      const window = from.slice(0, Math.max(size, count));
      chosen = [];
      for (const k of free) {
        const before = chosen.at(-1);
        const value = (m: Moment) => {
          const seen =
            chosen.filter((c) => c.source === m.source).length +
            (step.shots.some((x, n) => given.has(`${i}:${n}`) && x.source === m.source) ? 1 : 0) +
            (k === 0 && steps[i - 1]?.shots.at(-1)?.source === m.source ? 1 : 0);
          const contrast = before
            ? (before.close !== m.close ? 0.15 : 0) + Math.abs(before.luma - m.luma) / 2
            : 0;
          const pace =
            step.recipe === "burst" && !o.open ? Math.min(0.4, m.motion) : -Math.min(0.4, m.motion);
          // A chorus that comes back brings its places back.
          const recall = again.has(m.source) ? 0.6 : 0;
          if (pounds(step) && !o.open) {
            // Better a strong place again than a weak new one, but never twice in a row.
            const next = (before ?? (k === 0 ? steps[i - 1]?.shots.at(-1) : undefined))?.source === m.source;
            return m.score - (next ? 3 : 0.5 * seen) + contrast + strength(m) - 0.4 * times(m.source);
          }
          // A picture per beat shows every place before it shows one again.
          const shown = o.open ? 2 * times(m.source) : 0;
          return m.score - 2 * seen - shown + contrast + recall + (step.recipe === "mosaic" ? 0 : pace);
        };
        const others = window.filter((m) => !chosen.includes(m));
        const m =
          k === step.shots.length - 1 && step.recipe !== "mosaic"
            ? reserve(i, others, value)
            : best(others, slots[i]?.[k] as Slot, value);
        if (!m) break;
        chosen.push(m);
      }
      if (chosen.length < count) continue;
      // The same places over and over are dull: look a little further along the trip.
      if (!kept || places(chosen) > places(kept)) kept = chosen;
      if (places(kept) >= Math.ceil(0.75 * count)) break;
    }
    if (!kept) return undefined;
    chosen = kept;
    chosen.forEach((m, n) => {
      take(step, free[n] as number, m, slots[i]?.[free[n] as number] as Slot);
    });
    pool = pool.filter((m) => !chosen.includes(m));
    // What it left is offered to the next steps first: the order holds by large.
    from = from.filter((m) => !chosen.includes(m));
    left -= count;
  }

  // A frozen picture is the last one of the step before.
  for (const [i, step] of steps.entries()) {
    const before = steps[i - 1];
    const shot = before?.shots.at(-1);
    const slot = slots[i - 1]?.at(-1);
    if (step.recipe !== "freeze" || !slot || !shot) continue;
    const frames = Math.round(slot.run * fps) - 1;
    step.shots = [{ source: shot.source, in: Math.round((shot.in + frames / fps) * 1000) / 1000 }];
  }

  // Behind a mosaic: the shot before when its moment lasts, else a free one.
  const lasts = (shot: Shot, s: Slot, more: number) =>
    o.moments.some(
      (m) =>
        m.source === shot.source &&
        shot.in >= m.in - 1e-3 &&
        shot.in + s.run + more <= m.out + 1e-3 &&
        !steps.some((t) =>
          [...t.shots, ...(t.under ? [t.under] : [])].some(
            (u) =>
              u !== shot &&
              u.source === shot.source &&
              u.in > shot.in &&
              u.in < shot.in + s.run + more + SLIDE_FRAMES / fps,
          ),
        ),
    );
  for (const [i, more] of behind) {
    const step = steps[i] as Step;
    const before = steps[i - 1];
    const shot = before?.shots.at(-1);
    if (before?.recipe === "freeze") continue;
    const last = slots[i - 1]?.at(-1) as Slot;
    if (shot && lasts(shot, last, more)) {
      // What goes on behind is no longer free for another mosaic.
      const until = shot.in + last.run + more;
      pool = pool.filter((m) => m.source !== shot.source || m.out <= shot.in || m.in >= until);
      continue;
    }
    const slot = { lead: 0, run: more, aspect: full };
    const m = best(pool, slot, (x) => x.score);
    if (!m) return undefined;
    step.under = { source: m.source, in: Math.ceil(m.in * 1000 - 1e-6) / 1000 };
    pool = pool.filter((x) => x !== m);
  }
  return steps;
}

/** A number drawn from the shots, the song and the variant: same files, same edit. */
function seedOf(o: PlanOptions, draw: number): number {
  let h = 2166136261;
  const text = JSON.stringify([
    o.moments.map((m) => m.id),
    o.sheet.beats,
    o.sheet.sections,
    o.sheet.drive,
    ...(o.sheet.struck ? [o.sheet.struck] : []),
    o.wide,
    draw,
  ]);
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

interface Planned {
  board: Storyboard;
  sheet: CueSheet;
  diagnostics: Diagnostic[];
}

/**
 * The edit, from the song and the shots. When the shots cannot fill the whole song
 * it first does simpler things, then ends earlier, on a beat: `sheet` is what it kept.
 */
export function planStoryboard(asked: PlanOptions): Planned | undefined {
  const o = { ...asked, moments: besides(asked.moments, asked.open) };
  // A variant is another edit than those before it, as long as the draws give one.
  const seen = new Set<string>();
  let made: Planned | undefined;
  for (let draw = 0; draw < 4 * (o.variant + 1); draw++) {
    const next = planOnce(o, draw);
    if (!next) return undefined;
    const steps = JSON.stringify(next.board.steps);
    if (seen.has(steps)) continue;
    seen.add(steps);
    made = next;
    if (seen.size > o.variant) break;
  }
  return made;
}

function planOnce(o: PlanOptions, draw: number): Planned | undefined {
  const rand = rng(seedOf(o, draw));
  const few = o.moments.length < 5;
  const whole = o.sheet.beats.length - 1;
  for (let last = whole; last >= 1; last -= last > 8 ? 4 : 1) {
    const sheet = last === whole ? o.sheet : shorten(o.sheet, last);
    // Before giving up its mosaics, a driving song is cut like a moderate one.
    const calmer =
      (sheet.drive ?? USUAL_DRIVE) >= DRIVING ? [sheet, { ...sheet, drive: PACES.moderate }] : [sheet];
    const levels = few ? [1] : [3, 2, 1];
    const tries = levels.flatMap((richness) => calmer.map((song) => ({ richness, song })));
    // Too few shots to pound with: the edit of any other song, rather than a shorter one.
    const plain = { ...sheet, heavy: undefined };
    if (sheet.heavy) tries.push(...levels.map((richness) => ({ richness, song: plain })));
    for (const { richness, song } of [...tries, { richness: 0, song: plain }])
      for (let attempt = 0; attempt < (richness === 0 ? 1 : 12); attempt++) {
        const spare = SPARES[attempt % SPARES.length] as number;
        const drafts = o.open
          ? unveiled(song, o.open.hit, richness as Richness)
          : outline(song, richness as Richness, rand);
        if (drafts.length === 0) return undefined;
        const steps = cast(drafts, o, { ...sheet, heavy: song.heavy }, rand, spare);
        if (!steps) continue;
        const seconds = (sheet.beats[last] as number) / sheet.fps;
        if (o.title && steps[0]) steps[0].title = true;
        const board: Storyboard = {
          version: 1,
          variant: o.variant,
          ...(o.open ? { open: { source: o.open.source, in: o.open.in } } : {}),
          ...(o.title ? { title: o.title } : {}),
          ...(o.music
            ? { music: { ...o.music, out: last === whole ? o.music.out : o.music.in + seconds } }
            : {}),
          steps,
        };
        const diagnostics: Diagnostic[] = [];
        if (few || last < whole)
          diagnostics.push({
            level: "warning",
            code: "montage.few-shots",
            message: tr(
              `few usable shots (${o.moments.length}): ${last < whole ? `the edit stops at ${seconds.toFixed(1)} s` : "no burst and no large mosaic"}`,
              `peu de plans utilisables (${o.moments.length}) : ${last < whole ? `le montage s'arrête à ${seconds.toFixed(1)} s` : "ni rafale ni grande mosaïque"}`,
            ),
          });
        return { board, sheet, diagnostics };
      }
  }
  return undefined;
}
