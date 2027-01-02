import { type Analysis, type Diagnostic, tr } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { beatAt } from "./heard";
import { type CueSheet, frameAt, LEAD_S } from "./music";
import type { PlanOptions } from "./plan";
import type { Moment } from "./shots";
import type { Shot, Step, Storyboard } from "./storyboard";

/** A person fit to be multiplied: instants of one file, the calmest first, each lasting `runS`. */
export interface People {
  source: string;
  at: number[];
  runS: number;
}

export interface IntroOptions extends PlanOptions {
  open: NonNullable<PlanOptions["open"]>;
  /** Every note struck, in beats of the sheet. */
  strokes: readonly number[];
  /** How much happens in a file between two instants. */
  lively?: (source: string, from: number, to: number) => number;
  /** Whether the faces stay whole when the shot is seen closer in. */
  closer?: (source: string, from: number, to: number) => boolean;
  people?: People;
}

/** Pictures quicker than this are not seen. */
const SEEN_S = 0.24;
/** Strokes further apart than this carry nothing: the beats do. */
const SPARSE_S = 1;
/** What is left of the opening before the hit: enough to know the place again. */
const BACK_S = { min: 0.3, max: 1 };
/** A title takes this long to be read. */
const READ_S = 2.5;
/** Once the song has hit, the take goes on this long. */
const AFTER_HIT_S = 0.9;
/** From a shot seen whole to the same one closer in: a jump small enough to be the same instant. */
const JUMP_S = { closer: 0.35, same: 1 };
/** Fewer strokes than this are no intro to follow. */
const FEW = 6;
const FULL_CELL = 0.6;

interface Slot {
  from: number;
  to: number;
}

interface Part {
  kind: "pairs" | "single" | "columns" | "pile" | "bands" | "clones" | "close" | "ending" | "passing";
  slots: Slot[];
  /** A mosaic stays full this long past its last cell. */
  to: number;
  enter?: Step["enter"];
  punch?: boolean;
}

/** The strokes far enough from each other to be seen, from `from` to `to`. */
export function apartBy(
  strokes: readonly number[],
  from: number,
  to: number,
  least: (a: number, b: number) => boolean,
): number[] {
  const kept: number[] = [];
  for (const s of strokes) {
    if (s < from - 1e-6 || s > to + 1e-6) continue;
    const last = kept.at(-1);
    if (last === undefined || least(last, s)) kept.push(s);
  }
  return kept;
}

/** Where the effects of the intro go: a mosaic, people, a mosaic, each from the long stroke that opens a phrase. */
function effects(
  gaps: readonly number[],
  wide: boolean,
  people: number,
): Map<number, [Part["kind"], number]> {
  const n = gaps.length;
  const asked: [Part["kind"], number, number][] =
    n >= 30
      ? [
          [wide ? "columns" : "bands", wide ? 5 : 3, 0.26],
          ["clones", people, 0.51],
          ["pile", 5, 0.77],
        ]
      : n >= 18
        ? [
            [wide ? "columns" : "bands", wide ? 5 : 3, 0.3],
            ["clones", people, 0.65],
          ]
        : n >= 10
          ? [["pile", 5, 0.5]]
          : [];
  const at = new Map<number, [Part["kind"], number]>();
  let free = 2;
  for (const [kind, count, share] of asked) {
    if (count < 2) continue;
    const ideal = Math.round(share * n);
    let best: number | undefined;
    for (let i = Math.max(free, ideal - 2); i <= Math.min(n - count, ideal + 2); i++) {
      const value = (k: number) => (gaps[k] as number) - 0.02 * Math.abs(k - ideal);
      if (best === undefined || value(i) > value(best) + 1e-9) best = i;
    }
    if (best === undefined) continue;
    at.set(best, [kind, count]);
    free = best + count + 1;
  }
  return at;
}

/** What happens on which strokes, then on which beats. Undefined when the opening take leaves no room. */
function outline(o: IntroOptions, thin: number) {
  const { sheet, open } = o;
  const sec = (beat: number) => frameAt(sheet, beat) / sheet.fps;
  const last = sheet.beats.length - 1;
  const hitS = sec(open.hit);
  const apart = (a: number, b: number) => sec(b) - sec(a) >= SEEN_S * thin;
  const beats = Array.from({ length: open.hit }, (_, i) => i);
  const struck = apartBy(o.strokes, 0, open.hit - 1e-3, apart);
  const spread =
    struck.length < FEW
      ? Infinity
      : (sec(struck.at(-1) as number) - sec(struck[0] as number)) / (struck.length - 1);
  const strokes = spread > SPARSE_S ? apartBy(beats, 0, open.hit - 1, apart) : struck;
  // The take goes on again a stroke before the hit.
  const back =
    strokes.findLast((s) => hitS - sec(s) >= BACK_S.min && hitS - sec(s) <= BACK_S.max) ??
    beats.findLast((b) => hitS - sec(b) >= BACK_S.min);
  if (back === undefined) return undefined;
  const room = open.in - (hitS - sec(back));
  const waits = o.title ? READ_S : LEAD_S.min;
  const first = strokes.find((s) => sec(s) >= waits && s < back) ?? back;
  // A take too short for the wait stops earlier: places fill it up, two beats each.
  const stops =
    sec(first) <= room + 1e-6
      ? first
      : beats.findLast((b) => sec(b) <= room + 1e-6 && b < first && sec(b) >= 0.8);
  if (stops === undefined) return undefined;
  const between =
    stops === first ? [] : beats.filter((b) => b >= stops && b < first && (b - stops) % 2 === 0);
  const flashes = [...between, ...strokes.filter((s) => s >= first && s < back)];
  const ends = [...flashes.slice(1), back];
  const slots = flashes.map((from, i): Slot => ({ from, to: ends[i] as number }));
  const parts: Part[] = [];
  const at = effects(
    slots.map((s) => sec(s.to) - sec(s.from)),
    o.wide,
    Math.min(5, o.people?.at.length ?? 0),
  );
  const lastEffect = Math.max(-1, ...at.keys());
  for (let i = 0; i < slots.length; ) {
    const effect = at.get(i);
    if (effect) {
      const [kind, count] = effect;
      const taken = slots.slice(i, i + count);
      parts.push({ kind, slots: taken, to: (taken.at(-1) as Slot).to });
      i += count;
      continue;
    }
    const next = [...at.keys()].filter((k) => k > i).sort((a, b) => a - b)[0] ?? slots.length;
    const run = slots.slice(i, next);
    // Closer and closer to the hit, every stroke is another place.
    parts.push({
      kind: i > lastEffect && at.size > 0 ? "single" : "pairs",
      slots: run,
      to: (run.at(-1) as Slot).to,
    });
    i = next;
  }

  const beatS = (sec(last) - hitS) / Math.max(1, last - open.hit);
  const until = open.hit + Math.max(1, Math.floor(AFTER_HIT_S / beatS + 0.35));
  if (last - until < 2) return undefined;
  const after = drive(o, sec, until, thin);
  return { sec, back, stops, until, before: parts, after };
}

/** What leads the cuts of a bar: the thuds alone, all the drums, or an edit that races ahead of them. */
type Gear = "thud" | "drums" | "race";
/** Never two bars alike in a row, and a race before anyone gets used to it. */
const GEARS: readonly Gear[] = ["thud", "drums", "thud", "race"];
const BAR = 4;
const LAST_S = 0.9;
/** Closest two cuts may be, by what leads them. */
const APART_S: Record<Gear, number> = { thud: 0.4, drums: 0.24, race: 0.2 };

/**
 * After the hit, bar by bar: the cuts fall on the thuds, then on all the drums, back to the thuds, then
 * faster than either; the first race closes the picture down to black, and the song hits again out of it.
 */
function drive(o: IntroOptions, sec: (beat: number) => number, until: number, thin: number): Part[] {
  const { sheet, open } = o;
  const last = sheet.beats.length - 1;
  const hits = sheet.struck?.hits ?? [];
  const beats = (from: number, to: number, every: number) =>
    Array.from({ length: Math.ceil((to - from) / every) }, (_, i) => from + i * every);
  const arrivals = (gear: Gear, from: number, to: number): number[] => {
    const least = APART_S[gear] * thin;
    const heard =
      gear === "thud"
        ? hits.filter((h) => h.kind === "kick").map((h) => h.beat)
        : gear === "drums"
          ? hits.map((h) => h.beat)
          : beats(from, to, 0.5);
    const inside = heard.filter((b) => b > from && b < to);
    // Drums that rest leave the beats.
    const kept =
      inside.length >= (gear === "drums" ? 2 : 1) ? inside : beats(from, to, gear === "thud" ? 2 : 1);
    const apart = (a: number, b: number) => sec(b) - sec(a) >= least - 1e-6;
    return apartBy([from, ...kept.filter((b) => b > from)], from, to, apart).filter(
      (b) => b === from || apart(b, to),
    );
  };
  // The last bar settles, out of a race.
  const bars = Math.max(1, Math.floor((last - open.hit) / BAR));
  const gears = Array.from({ length: bars }, (_, i): Gear => GEARS[i % GEARS.length] as Gear);
  if (bars > 3 && gears[bars - 3] !== "race") gears[bars - 2] = "race";
  gears[bars - 1] = "thud";
  const parts: Part[] = [];
  let races = 0;
  let closed = false;
  for (let bar = open.hit, i = 0; bar < last; bar += BAR, i++) {
    const from = Math.max(until, bar);
    // A few beats left over go with the last bar.
    const ends = i >= bars - 1 ? last : bar + BAR;
    if (from >= ends) continue;
    const gear = gears[i] ?? "thud";
    const all = arrivals(gear, from, ends);
    // The last picture has the time to be looked at.
    const on = ends === last ? all.filter((b) => b === from || sec(last) - sec(b) >= LAST_S) : all;
    const slots = on.map((b, k): Slot => ({ from: b, to: on[k + 1] ?? ends }));
    const closes = gear === "race" && races++ === 0 && slots.length >= 5;
    const enter = gear === "drums" && !parts.some((p) => p.enter === "whip") ? "whip" : undefined;
    const flash = gear === "race" && !closes ? "flash" : undefined;
    const effect = enter ?? flash;
    const punch = gear === "thud" && (i === 0 || closed);
    closed = closes;
    if (ends === last) {
      const final = slots.splice(-1);
      const settled = final[0] as Slot;
      if (slots.length > 0)
        parts.push({ kind: "passing", slots, to: settled.from, ...(punch ? { punch } : {}) });
      parts.push({ kind: "ending", slots: final, to: last });
      break;
    }
    parts.push({
      kind: closes ? "close" : "passing",
      slots,
      to: ends,
      ...(effect ? { enter: effect } : {}),
      ...(punch ? { punch } : {}),
    });
  }
  return parts;
}

/**
 * The edit from the first note: the take opens and stops, the strokes of the intro play other places,
 * mosaics and people, then the take goes on where it was and the song hits in it. A picture every beat
 * or two after that. Undefined when the shots cannot carry it.
 */
export function planFromStart(o: IntroOptions): { board: Storyboard; diagnostics: Diagnostic[] } | undefined {
  for (const thin of [1, 1.6, 2.4]) {
    for (const people of o.people ? [o.people, undefined] : [undefined]) {
      const board = cast({ ...o, people }, thin);
      if (!board) continue;
      const diagnostics: Diagnostic[] =
        thin === 1
          ? []
          : [
              {
                level: "warning",
                code: "montage.few-shots",
                message: tr(
                  "few usable shots: not every stroke of the intro gets its picture",
                  "peu de plans utilisables : tous les coups de l'intro n'ont pas leur image",
                ),
              },
            ];
      return { board, diagnostics };
    }
  }
  return undefined;
}

function cast(o: IntroOptions, thin: number): Storyboard | undefined {
  const shape = outline(o, thin);
  if (!shape) return undefined;
  const { sec, back, stops } = shape;
  const rand = rng(1 + o.variant * 7919 + o.moments.length);
  const pool = o.moments.filter((m) => m.source !== o.open.source);
  if (pool.length === 0) return undefined;
  const used = new Map<string, [number, number][]>();
  const take = (source: string, from: number, to: number) =>
    used.set(source, [...(used.get(source) ?? []), [from, to]]);
  const seen = new Map<string, number>();
  const counts = new Map<string, number>();
  let clock = 0;
  let before: Moment | undefined;
  const ranks = Math.max(1, ...pool.map((m) => m.order));
  const full = (o.wide ? 16 / 9 : 9 / 16) / (o.band ?? 1);

  /** The liveliest free stretch of a moment. */
  const stretch = (m: Moment, runS: number): number | undefined => {
    if (m.still) return used.has(m.source) ? undefined : 0;
    const taken = used.get(m.source) ?? [];
    let best: { at: number; value: number } | undefined;
    for (let at = m.in; at + runS <= m.out + 1e-6; at += 0.2) {
      if (taken.some(([a, b]) => at < b + 0.1 && at + runS > a - 0.1)) continue;
      const value = o.lively?.(m.source, at, at + runS) ?? 0;
      if (!best || value > best.value + 1e-9) best = { at, value };
    }
    return best?.at;
  };
  interface Wish {
    aspect?: number;
    /** Where in the edit, 0 to 1: the trip is told in its order. */
    along?: number;
    value?: (m: Moment) => number;
    avoid?: readonly string[];
  }
  const choose = (runS: number, w: Wish = {}): { m: Moment; at: number } | undefined => {
    const ranked = pool
      .filter((m) => !w.avoid?.includes(m.source))
      .map((m) => {
        const since = clock - (seen.get(m.source) ?? -99);
        const value =
          m.score +
          (m.power ?? 0) / 2 -
          3 * (counts.get(m.source) ?? 0) -
          (since <= 4 ? 6 : 0) +
          0.6 * Math.min(0.5, Math.abs(m.luma - (before?.luma ?? m.luma))) -
          (w.along === undefined ? 0 : 0.8 * Math.abs(m.order / ranks - w.along)) +
          0.25 * rand() +
          (w.value?.(m) ?? 0);
        return { m, value };
      })
      .sort((a, b) => b.value - a.value);
    for (const { m } of ranked) {
      const at = stretch(m, runS);
      if (at === undefined) continue;
      const framed = o.frame({ ...m, in: at, out: at + runS }, w.aspect ?? full, runS);
      if (!framed || (w.aspect !== undefined && framed.fill > FULL_CELL)) continue;
      take(m.source, at, at + runS);
      seen.set(m.source, clock++);
      counts.set(m.source, (counts.get(m.source) ?? 0) + 1);
      before = m;
      return { m, at };
    }
    return undefined;
  };
  const ms = (s: number) => Math.round(s * 1000) / 1000;
  const lasts = (s: Slot) => sec(s.to) - sec(s.from);

  // Kept aside first: the instants of the people, and the last picture, a place rather than a face.
  const all = [...shape.before, ...shape.after];
  const clones = all.find((p) => p.kind === "clones");
  const first = clones?.slots[0];
  // A gesture must last as long as the people are seen.
  if (clones && first && sec(clones.to) - sec(first.from) > (o.people?.runS ?? 0)) return undefined;
  if (clones && o.people) for (const at of o.people.at) take(o.people.source, at, at + o.people.runS);
  const closing = choose(lasts((all.at(-1) as Part).slots[0] as Slot), {
    along: 1,
    value: (m) => -(m.face ? 1 : 0) - Math.min(0.5, m.motion),
  });
  if (!closing) return undefined;
  before = undefined;
  seen.clear();

  const steps: Omit<Step, "id">[] = [];
  const burst = (slots: Slot[], shots: Shot[], part: Partial<Part> = {}) => {
    for (let i = 0; i < shots.length; ) {
      // Never one alone at the end of the list.
      const left = shots.length - i;
      const n = left <= 12 ? left : left === 13 ? 11 : 12;
      const own = slots.slice(i, i + n);
      const [fromBeat, toBeat] = [(own[0] as Slot).from, (own.at(-1) as Slot).to];
      steps.push({
        recipe: n === 1 ? "long" : part.kind === "close" ? "close" : "burst",
        fromBeat,
        toBeat,
        shots: shots.slice(i, i + n),
        every: 1,
        enter: i === 0 ? (part.enter ?? "cut") : "cut",
        ...(part.punch ? { punch: true } : {}),
        ...(n === 1 ? {} : { on: own.map((s) => s.from) }),
      });
      i += n;
    }
  };
  const lay = (parts: readonly Part[], told: boolean): boolean => {
    // The last place is not given away before.
    const kept = told ? [closing.m.source] : [];
    const [start, end] = [parts[0]?.slots[0]?.from ?? 0, parts.at(-1)?.to ?? 1];
    for (const [p, part] of parts.entries()) {
      const along = told ? { along: ((part.slots[0] as Slot).from - start) / Math.max(1, end - start) } : {};
      const next = parts[p + 1];
      // Behind a mosaic that fills, the shot before goes on.
      const behind =
        next && ["columns", "pile", "bands"].includes(next.kind)
          ? sec(next.kind === "pile" ? next.to : (next.slots.at(-1) as Slot).from) -
            sec((next.slots[0] as Slot).from)
          : 0;
      const more = (i: number) => (i === part.slots.length - 1 ? behind : 0);
      if (part.kind === "ending") {
        burst(part.slots, [{ source: closing.m.source, in: ms(closing.at) }]);
      } else if (part.kind === "clones" && o.people) {
        const { source, at } = o.people;
        seen.set(source, clock++);
        counts.set(source, (counts.get(source) ?? 0) + 1);
        steps.push({
          recipe: "clones",
          fromBeat: (part.slots[0] as Slot).from,
          toBeat: part.to,
          shots: part.slots.map((_, i) => ({ source, in: at[i] as number })),
          every: 1,
          enter: "cut",
          on: part.slots.map((s) => s.from),
        });
      } else if (part.kind === "columns" || part.kind === "pile" || part.kind === "bands") {
        const n = part.slots.length;
        const cell = part.kind === "columns" ? [1 / n, 1] : part.kind === "bands" ? [1, 1 / n] : [0.44, 0.46];
        const aspect = (full * (cell[0] as number)) / (cell[1] as number);
        const shots: Shot[] = [];
        const inside: string[] = [];
        const light = [...pool].sort((a, b) => a.luma - b.luma)[Math.floor(pool.length / 4)]?.luma ?? 0;
        for (const s of part.slots) {
          const found = choose(sec(part.to) - sec(s.from), {
            aspect,
            ...along,
            avoid: [...inside, ...kept],
            // A small picture must read at once.
            value: (m) => (m.luma < light ? -1 : 0),
          });
          if (!found) return false;
          inside.push(found.m.source);
          shots.push({ source: found.m.source, in: ms(found.at) });
        }
        const layout =
          part.kind === "pile"
            ? ({ kind: "pile", count: n as 3 | 4 | 5 } as const)
            : ({ kind: part.kind === "bands" ? "rows" : "columns", count: n as 3 | 5 } as const);
        steps.push({
          recipe: "mosaic",
          fromBeat: (part.slots[0] as Slot).from,
          toBeat: part.to,
          shots,
          every: 1,
          enter: "cut",
          on: part.slots.map((s) => s.from),
          layout,
        });
      } else {
        const shots: Shot[] = [];
        for (let i = 0; i < part.slots.length; ) {
          const [a, b] = [part.slots[i] as Slot, part.slots[i + 1]];
          const lead =
            i === 0 && p === 0 ? { value: (m: Moment) => (m.face ? 0.6 : 0) + (m.power ?? 0) } : {};
          if (part.kind === "pairs" && b) {
            const whole = lasts(a) + JUMP_S.same + lasts(b) + more(i + 1);
            const pair = choose(whole, { ...along, ...lead, avoid: kept });
            if (pair && !pair.m.still) {
              const { source } = pair.m;
              const second = pair.at + lasts(a) + JUMP_S.closer;
              const tight = o.closer?.(source, second, second + lasts(b) + more(i + 1)) ?? true;
              shots.push(
                { source, in: ms(pair.at) },
                tight
                  ? { source, in: ms(second), tight: true }
                  : { source, in: ms(pair.at + lasts(a) + JUMP_S.same) },
              );
              i += 2;
              continue;
            }
          }
          // Bars and words across a face would hide it.
          const bare: Wish = part.kind === "close" ? { value: (m: Moment) => (m.face ? -4 : 0) } : {};
          // What comes out of the black must strike, even seen once already.
          if (i === 0 && parts[p - 1]?.kind === "close")
            bare.value = (m: Moment) =>
              4 * (m.power ?? 0) + 2 * m.luma + Math.min(0.6, m.motion) + 2 * (counts.get(m.source) ?? 0);
          const one = choose(lasts(a) + more(i), { ...along, ...lead, ...bare, avoid: kept });
          if (!one) return false;
          shots.push({ source: one.m.source, in: ms(one.at) });
          i++;
        }
        burst(part.slots, shots, part);
      }
    }
    return true;
  };

  const waited = sec(o.open.hit) - sec(back);
  const { source } = o.open;
  steps.push({
    recipe: "opening",
    fromBeat: 0,
    toBeat: stops,
    shots: [{ source, in: ms(Math.max(0, o.open.in - waited - sec(stops))) }],
    every: 1,
    enter: "cut",
    ...(o.title ? { title: true } : {}),
  });
  if (!lay(shape.before, false)) return undefined;
  steps.push({
    recipe: "long",
    fromBeat: back,
    toBeat: shape.until,
    shots: [{ source, in: ms(o.open.in - waited) }],
    every: 1,
    enter: "cut",
    hit: o.open.hit,
  });
  if (!lay(shape.after, true)) return undefined;
  return {
    version: 1,
    variant: o.variant,
    open: { source, in: o.open.in, fromStart: true },
    ...(o.title ? { title: o.title } : {}),
    ...(o.music ? { music: o.music } : {}),
    steps: steps.map((s, i) => ({ id: `s${String(i + 1).padStart(2, "0")}`, ...s })),
  };
}

/** The notes heard in a stretch of the song, in beats of its sheet. */
export const strokesOn = (sheet: CueSheet, strokes: readonly number[], from: number): number[] =>
  strokes
    .map((t) => (t - from) * sheet.fps)
    .filter((f) => f >= 0 && f <= (sheet.beats.at(-1) as number))
    .map((f) => Math.round(1000 * beatAt(sheet, f)) / 1000);

const FACE = { score: 0.75, width: 0.05 };
/** Hair goes this far above a face, in heights of the face. */
const HAIR = 0.3;
const GESTURE_S = 0.6;
const SHAKY = 0.07;

/**
 * The files where one person stands alone before a steady camera, their head in the frame, and the
 * instants to multiply them from; the longest first.
 */
export function alone(a: Analysis, moments: readonly Moment[], o: { runS: number; band: number }): People[] {
  const found: { people: People; seconds: number }[] = [];
  for (const [source, { samples }] of Object.entries(a.subjects ?? {})) {
    const own = moments.filter((m) => m.source === source && !m.still);
    const good = samples.flatMap((s) => {
      const faces = s.faces.filter((f) => f.score >= FACE.score && f.w >= FACE.width);
      const [face] = faces;
      const inside = face && face.y - HAIR * face.h >= (1 - o.band) / 2 - 0.01;
      return face && faces.length === 1 && inside ? [{ t: s.t, w: face.w }] : [];
    });
    const shake = (a.shots?.[source]?.samples ?? []).map((s) => s.shake).sort((x, y) => x - y);
    if (good.length < 4 || (shake[shake.length >> 1] ?? 0) > SHAKY) continue;
    const width = good.map((g) => g.w).sort((x, y) => x - y)[good.length >> 1] as number;
    const at: number[] = [];
    // From the end: a person ends a gesture still, and the first one stays the longest.
    for (const { t, w } of [...good].reverse()) {
      if (Math.abs(w / width - 1) > 0.25 || at.some((x) => Math.abs(x - t) < GESTURE_S)) continue;
      if (!own.some((m) => t >= m.in - 1e-6 && t + o.runS <= m.out + 1e-6)) continue;
      at.push(Math.round(t * 1000) / 1000);
    }
    if (at.length >= 3)
      found.push({ people: { source, at: at.slice(0, 5), runS: o.runS }, seconds: good.length });
  }
  return found.sort((x, y) => y.seconds - x.seconds).map((f) => f.people);
}
