import { type Diagnostic, tr } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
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
}

/** The song cut to its first `last` beats. */
function shorten(sheet: CueSheet, last: number): CueSheet {
  return {
    ...sheet,
    beats: sheet.beats.slice(0, last + 1),
    downbeats: sheet.downbeats.filter((b) => b < last),
    sections: sheet.sections
      .filter((s) => s.fromBeat < last)
      .map((s) => ({ ...s, toBeat: Math.min(s.toBeat, last) })),
  };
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
    return from + length;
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

  if (sheet.steady) {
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
    };
    let count = d.recipe === "burst" ? (d.to - d.from) / d.every : 1;
    if (d.recipe === "mosaic") {
      const room = Math.floor((d.to - d.from - 1) / d.every) + 1;
      const free = layoutsFor({ wide: o.wide, beats: Math.min(room, 6), moments: o.moments.length }).filter(
        (l) => (l.kind !== shape?.kind || l.count !== shape.count) && (o.moments.length >= 5 || l.count <= 4),
      );
      // Rather a full mosaic than a small one held for long.
      const largest = Math.max(...free.map((l) => l.count));
      const large = Math.max(largest - 2, Math.min(largest, room - 4));
      const choice = free.filter((l) => l.count >= large);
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
  let pool = split(o.moments, wanted + spare);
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
    const start = m.in + s.lead + (step.recipe === "burst" ? Math.max(0, slack) / 2 : 0);
    step.shots[k] = { source: m.source, in: Math.ceil(start * 1000 - 1e-6) / 1000 };
  };
  const give = (i: number, k: number, m: Moment | undefined): boolean => {
    if (!m) return false;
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

  // The best shots go where they count: first, on the hit, last.
  const drop = steps.findIndex((s) => s.recipe === "burst");
  const heroes = new Set([0, steps.length - 1]);
  // A trip opens and closes on places rather than faces, near its start and its end.
  const latestOrder = Math.max(1, ...o.moments.map((m) => m.order));
  const place = (m: Moment) => m.score - (m.face ? 0.5 : 0);
  const opens = (m: Moment, f: Framed) =>
    place(m) - (0.3 * m.order) / latestOrder - (o.title ? 2 * f.fill : 0);
  const closes = (m: Moment) => place(m) + (0.3 * m.order) / latestOrder - Math.min(0.3, m.motion);
  const hits = (m: Moment) => m.score + Math.min(0.1, m.motion / 2);
  const end = steps.length - 1;
  if (!give(0, 0, reserve(0, pool, opens))) return undefined;
  if (end > 0 && !give(end, 0, reserve(end, [...pool].reverse(), closes))) return undefined;
  if (drop > 0 && !give(drop, 0, best(pool, slots[drop]?.[0] as Slot, hits))) return undefined;

  // The rest tells the trip in order: each step draws from its own stretch of the shots.
  let left = steps.reduce(
    (n, s, i) => n + (s.recipe === "freeze" || heroes.has(i) ? 0 : s.shots.length - (i === drop ? 1 : 0)),
    0,
  );
  let from = pool;
  for (const [i, step] of steps.entries()) {
    if (step.recipe === "freeze" || heroes.has(i)) continue;
    const start = i === drop ? 1 : 0;
    const count = step.shots.length - start;
    if (count === 0) continue;
    if (from.length < left) return undefined;
    let chosen: Moment[] = [];
    let kept: Moment[] | undefined;
    // A burst flashes the whole trip; the rest follows its order.
    const anywhere = step.recipe === "burst";
    const most = anywhere ? from.length : from.length - (left - count);
    // Two more than its share, to choose: the next pieces of the same shot are not a choice.
    const share = Math.max(Math.floor((count * from.length) / left), Math.min(count + 2, most));
    for (let size = anywhere ? most : share; ; size++) {
      if (size > most || (kept && size > share + LOOK_AHEAD)) break;
      const window = from.slice(0, Math.max(size, count));
      chosen = [];
      for (let k = start; k < step.shots.length; k++) {
        const before = chosen.at(-1);
        const value = (m: Moment) => {
          const seen =
            chosen.filter((c) => c.source === m.source).length +
            (start > 0 && step.shots[0]?.source === m.source ? 1 : 0) +
            (k === 0 && steps[i - 1]?.shots.at(-1)?.source === m.source ? 1 : 0);
          const contrast = before
            ? (before.close !== m.close ? 0.15 : 0) + Math.abs(before.luma - m.luma) / 2
            : 0;
          const pace = step.recipe === "burst" ? Math.min(0.4, m.motion) : -Math.min(0.4, m.motion);
          return m.score - 2 * seen + contrast + (step.recipe === "mosaic" ? 0 : pace);
        };
        const free = window.filter((m) => !chosen.includes(m));
        const m =
          k === step.shots.length - 1 && step.recipe !== "mosaic"
            ? reserve(i, free, value)
            : best(free, slots[i]?.[k] as Slot, value);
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
      take(step, start + n, m, slots[i]?.[start + n] as Slot);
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
export function planStoryboard(o: PlanOptions): Planned | undefined {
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
    const tries = (few ? [1] : [3, 2, 1]).flatMap((richness) => calmer.map((song) => ({ richness, song })));
    for (const { richness, song } of [...tries, { richness: 0, song: sheet }])
      for (let attempt = 0; attempt < (richness === 0 ? 1 : 12); attempt++) {
        const spare = SPARES[attempt % SPARES.length] as number;
        const steps = cast(outline(song, richness as Richness, rand), o, sheet, rand, spare);
        if (!steps) continue;
        const seconds = (sheet.beats[last] as number) / sheet.fps;
        if (o.title && steps[0]) steps[0].title = true;
        const board: Storyboard = {
          version: 1,
          variant: o.variant,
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
