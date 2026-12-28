import type { BeatGrid } from "@cutkiller/core";
import { excerptFromStart, frameAt, withLead } from "./music";
import type { PlanOptions } from "./plan";
import type { Moment } from "./shots";
import { MELT_S, type Shot, type Step, type Storyboard } from "./storyboard";

export interface PostcardOptions extends Omit<PlanOptions, "open"> {
  /** The shot of someone alone, and the instant it starts on. */
  person: Shot;
  title: string;
  /** Beat the last place comes on: where the song hits. */
  hit: number;
  /**
   * After the rush, a landscape under another sky, then people who come one by one before a second one.
   * Each is a take, and the sky put behind it.
   */
  skies?: { land: SkyShot; people: SkyShot };
  /** The take of an object, laid alone over the last place before the end, then in its own picture. */
  object?: Shot;
}

export interface SkyShot {
  take: Shot;
  sky: Shot;
}

/**
 * Moving postcards, in beats of the song: someone stands before columns that come up behind them, turns
 * white and melts away; bars close in three jerks; on black a name is found letter by letter; bars open
 * on a rush of places under it; then a place a beat, faster into the hit of the song, a few struck by it, and
 * the strongest one, that lasts.
 */
const AT = {
  wall: 0.5,
  gone: 2.5,
  close: [5, 6, 7],
  black: 8,
  rolls: [9, 11],
  rush: 12,
  places: 28,
} as const;
/** The last piece of the wall lands on this beat, however many there are. */
const WALL_UP = 2;
/** The skies, right after the rush: what is seen from which beat, and the beat the places start on after them. */
const SKIES = {
  land: { show: ["own", "all", "sky"], on: [28, 30, 31] },
  people: { show: ["sky", "first", "all", "own"], on: [32, 33, 33.5, 34] },
  to: 35,
} as const;
/** Changes of the letters, six a beat. */
const ROLL = 1 / 6;
/** A picture of the rush is seen this long at least: under it, it is no longer a place but a flicker. */
const FLASH_S = 0.11;
/** Fewer pictures than this do not make a rush, and one shot is not seen again closer than this in its file. */
const FEW = 16;
const APART_S = 0.5;
/** Places, one a beat, when the song never hits; beats struck after the hit, then what goes on (s). */
const PLACES = 12;
const END = { struck: 4, mostS: 4.2, leastS: 1.4 };
/** The object, in beats after the hit: the place it is laid on, itself alone, the rest of its picture. */
const OBJECT = { place: 2, on: [3, 3.5] } as const;
/** Beats before the hit where there are two places a beat. */
const FASTER = 2;

/** Undefined when the song is too short or the shots too few. */
export function planPostcards(o: PostcardOptions): Storyboard | undefined {
  const { sheet, person, hit } = o;
  const sec = (beat: number) => frameAt(sheet, beat) / sheet.fps;
  const last = sheet.beats.length - 1;
  if (hit < AT.places + 2 || last <= hit) return undefined;
  // No room for the skies before the hit: the places go on as usual.
  const skies = o.skies && hit >= SKIES.to + FASTER ? o.skies : undefined;
  const first = skies ? SKIES.to : AT.places;

  const taken: { source: string; from: number; to: number }[] = [
    { source: person.source, from: person.in, to: person.in + sec(AT.gone) + MELT_S },
  ];
  if (skies)
    for (const [{ take }, from, to] of [
      [skies.land, SKIES.land.on[0], SKIES.people.on[0]],
      [skies.people, SKIES.people.on[0], SKIES.to],
    ] as const)
      taken.push({ source: take.source, from: take.in, to: take.in + sec(to) - sec(from) });
  const behind = [
    ...(skies ? [skies.land.sky.source, skies.people.sky.source] : []),
    ...(o.object ? [o.object.source] : []),
  ];
  const free = (source: string, from: number, to: number) =>
    taken.every((t) => t.source !== source || to + 0.1 <= t.from || from >= t.to + 0.1);
  const take = (source: string, from: number, lastsS: number): Shot => {
    taken.push({ source, from, to: from + lastsS });
    return { source, in: Math.round(from * 1000) / 1000 };
  };
  const ranked = o.moments
    .filter((m) => !behind.includes(m.source))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const turned = [
    ...ranked.slice(o.variant % ranked.length || 0),
    ...ranked.slice(0, o.variant % ranked.length || 0),
  ];
  const byPower = [...ranked].sort((a, b) => (b.power ?? b.score) - (a.power ?? a.score));
  /** Good moments that last `s`, a file each while there are files left. */
  const pick = (
    n: number,
    s: (k: number) => number,
    fits: (m: Moment, s: number) => boolean,
    { from = turned, not = [] }: { from?: readonly Moment[]; not?: readonly string[] } = {},
  ): Shot[] => {
    const out: Shot[] = [];
    const seen = new Set(not);
    for (let k = 0; k < n; k++) {
      const lastsS = s(k) + 0.1;
      const start = (m: Moment) => {
        for (let t = m.in; t + lastsS <= m.out + 1e-6 || m.still; t += APART_S) {
          if (free(m.source, t, t + lastsS)) return t;
          if (m.still) return undefined;
        }
        return undefined;
      };
      const can = from.filter((m) => start(m) !== undefined && fits(m, lastsS));
      const best =
        can.find((m) => !seen.has(m.source)) ?? can.find((m) => m.source !== out.at(-1)?.source) ?? can[0];
      if (!best) break;
      if (can.every((m) => seen.has(m.source)))
        for (const m of can) if (m.source !== not[0]) seen.delete(m.source);
      seen.add(best.source);
      out.push(take(best.source, start(best) as number, lastsS));
    }
    return out;
  };

  const struck = Array.from({ length: END.struck }, (_, k) => hit + k).filter(
    (b) => sec(last) - sec(b + 1) >= END.leastS,
  );
  const settles = hit + struck.length;
  // The object takes the last two beats struck, when they are all there.
  const object = struck.length === END.struck ? o.object : undefined;
  if (object) struck.length = OBJECT.place;
  // First: it is the strongest, and seen nowhere before when the files are enough.
  const [ending] = pick(
    1,
    () => sec(last) - sec(settles),
    () => true,
    { from: byPower },
  );
  const cells = ([6, 5, 4, 3] as const).flatMap((count) => {
    const before = taken.length;
    const every = (WALL_UP - AT.wall) / (count - 1);
    const aspect = o.wide ? 16 / 9 / count : (9 / 16) * count;
    const shots = pick(
      count,
      (k) => sec(AT.black) - sec(AT.wall + k * every),
      (m, s) => m.source !== person.source && o.frame(m, aspect, s) !== undefined,
      { not: ending ? [ending.source] : [] },
    );
    if (shots.length === count) return [{ shots, every, count }];
    taken.length = before;
    return [];
  })[0];
  if (!cells || !ending) return undefined;
  const ons = Array.from({ length: hit - first }, (_, k) => first + k).flatMap((b) =>
    b >= hit - FASTER ? [b, b + 0.5] : [b],
  );
  const arrivals = [...ons, ...struck, ...(object ? [hit + OBJECT.place] : []), settles];
  const lasts = (k: number) => sec(arrivals[k + 1] as number) - sec(arrivals[k] as number);
  const shown = [ending.source, ...cells.shots.map((x) => x.source)];
  const needed = arrivals.length - 1;
  const places = pick(needed, lasts, () => true, { not: shown });
  if (places.length < needed) return undefined;
  const hits = places.slice(ons.length, ons.length + struck.length);

  // The rush takes all that is left, a file after the other: no place twice in a row.
  const lengthS = sec(AT.places) - sec(AT.rush);
  const most = Math.min(64, Math.floor(lengthS / FLASH_S));
  const files = [...new Set(turned.map((m) => m.source))];
  const queues = files
    .filter((x) => files.length <= FEW || x !== ending.source)
    .map((source) =>
      turned
        .filter((m) => m.source === source)
        .flatMap((m) =>
          m.still
            ? [m.in]
            : Array.from({ length: Math.floor((m.out - m.in) / APART_S) }, (_, i) => m.in + i * APART_S),
        )
        .filter((t) => free(source, t, t + APART_S - 0.1))
        // Far from the one before it in the file: another place, not the same one a little later.
        .sort((a, b) => spread(a) - spread(b) || a - b)
        .map((t): Shot => ({ source, in: Math.round(t * 1000) / 1000 })),
    );
  const rush: Shot[] = [];
  while (rush.length < most && queues.some((q) => q.length > 0))
    for (const q of queues) {
      const next = q.shift();
      if (next && rush.length < most) rush.push(next);
    }
  // On the beat and its parts: 4, 2 or 1 to the beat.
  const beats = AT.places - AT.rush;
  const per = [4, 3, 2, 1].find((n) => n * beats <= rush.length);
  if (!per || per * beats < FEW) return undefined;
  rush.length = per * beats;
  // Nor from the rush to the place after it: its last picture changes places with one that may end it.
  const end = rush.length - 1;
  const next = skies?.land.take.source ?? places[0]?.source;
  const at = (k: number) => rush[k]?.source;
  if (at(end) === next) {
    const k = rush.findIndex(
      (x, i) =>
        i < end - 1 &&
        x.source !== next &&
        x.source !== at(end - 1) &&
        at(i - 1) !== next &&
        at(i + 1) !== next,
    );
    if (k >= 0) [rush[k], rush[end]] = [rush[end] as Shot, rush[k] as Shot];
  }

  const step = (
    id: string,
    recipe: Step["recipe"],
    fromBeat: number,
    toBeat: number,
    shots: Shot[],
  ): Step => ({ id, recipe, fromBeat, toBeat, shots, every: 1, enter: "cut" });
  const rolls = Math.round((AT.rolls[1] - AT.rolls[0]) / ROLL);
  const steps: Step[] = [
    step("person", "opening", 0, AT.wall, [person]),
    {
      ...step("wall", "mosaic", AT.wall, AT.black, cells.shots),
      on: cells.shots.map((_, k) => Math.round(1000 * (AT.wall + k * cells.every)) / 1000),
      layout: { kind: o.wide ? "columns" : "rows", count: cells.count },
      ahead: { gone: AT.gone },
      bars: { way: "close", on: [...AT.close] },
    },
    {
      ...step("name", "black", AT.black, AT.rush, [person]),
      on: [AT.black, ...Array.from({ length: rolls + 1 }, (_, k) => AT.rolls[0] + k * ROLL)],
    },
    {
      ...step("rush", "burst", AT.rush, AT.places, rush),
      on: Array.from({ length: per * beats }, (_, k) => AT.rush + k / per),
      bars: { way: "open" },
      title: true,
    },
    ...(skies
      ? [
          {
            ...step("land", "sky", AT.places, SKIES.people.on[0], [skies.land.take, skies.land.sky]),
            on: [...SKIES.land.on],
            show: [...SKIES.land.show],
          },
          {
            ...step("people", "sky", SKIES.people.on[0], SKIES.to, [skies.people.take, skies.people.sky]),
            on: [...SKIES.people.on],
            show: [...SKIES.people.show],
          },
        ]
      : []),
    { ...step("places", "burst", first, hit, places.slice(0, ons.length)), on: ons },
    ...(struck.length > 1
      ? [{ ...step("struck", "burst", hit, hit + struck.length, hits), on: struck, punch: true }]
      : struck.length === 1
        ? [step("struck", "long", hit, settles, hits)]
        : []),
    ...(object
      ? [
          {
            ...step("object", "object", hit + OBJECT.place, settles, [places.at(-1) as Shot, object]),
            on: OBJECT.on.map((b) => hit + b),
          },
        ]
      : []),
    step("last", "ending", settles, last, [ending]),
  ];
  return {
    version: 1,
    variant: o.variant,
    model: "postcards",
    title: o.title,
    ...(o.music ? { music: o.music } : {}),
    open: { ...person, fromStart: true },
    steps,
  };
}

/** The order in which instants of a file are taken: 0, then far from it, then between. */
function spread(t: number): number {
  let [n, half, out] = [Math.round(t / APART_S), 0.5, 0];
  for (; n > 0; n >>= 1, half /= 2) if (n & 1) out += half;
  return out;
}

/** The stretch of the song they are cut on, from its first note, and where it hits (s of the song). */
export function postcardRange(
  tracked: BeatGrid,
  songS: number,
): { in: number; out: number; hit: number } | undefined {
  const { beats, tempoBpm } = withLead(tracked);
  const whole = excerptFromStart(tracked, { targetS: 0, maxS: 60 });
  const first = beats[0] ?? 0;
  const start = whole?.in ?? (first < 30 / tempoBpm ? 0 : first);
  const usual = beats[AT.places + PLACES];
  // Hit too soon, the places would have no room: they go past it.
  const after = beats.find((b) => b >= start + ((AT.places + 2) * 60) / tempoBpm);
  const hit = whole && after !== undefined && whole.hit >= after ? whole.hit : usual;
  if (hit === undefined) return undefined;
  const out = beats.findLast((b) => b <= Math.min(songS, hit + END.mostS) + 1e-6);
  return out === undefined || out <= hit ? undefined : { in: start, out, hit };
}
