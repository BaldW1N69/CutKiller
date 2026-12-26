import { type Feel, type Heard, MOODS, type Moods } from "@cutkiller/core";
import type { CueSheet } from "./music";
import type { Moment } from "./shots";

/** The hits of a stretch of the song, placed on its beats (fractions of a beat allowed). */
export interface Struck {
  hits: { beat: number; kind: "kick" | "snare"; force: number }[];
  /** Drum rolls and fills: hits coming faster than the song usually strikes. */
  fills: [number, number][];
  /** The notes of each quick phrase of the melody (a guitar, a keyboard): the edit quickens with them. */
  licks?: number[][];
  /** Where the song stops for an instant. */
  hushes: [number, number][];
  /** Beat the drums come back on after a silence of theirs, the longest silence first. */
  back?: number;
}

/** A hit weaker than this does not call for a cut. */
const FIRM = 0.5;
/** Quickest cuts on a roll: five frames at 30 a second. */
const QUICK_S = 0.16;
const FILL = { hits: 4, gapS: 0.3, share: 0.62, longestS: 2.6 };
/** More stops than this in 20 s are the groove breathing, not the song stopping. */
const STOPS = 2;
/** Drums silent for this many beats: their return is an event. */
const DRUMS_OUT = 3.5;

const median = (values: number[]): number =>
  values.length === 0 ? 0 : ([...values].sort((a, b) => a - b)[values.length >> 1] as number);

/** Beat of a frame, between two of them if need be. */
export function beatAt(sheet: Pick<CueSheet, "beats">, frame: number): number {
  const { beats } = sheet;
  const next = beats.findIndex((b) => b > frame);
  if (next <= 0) return next === 0 ? 0 : beats.length - 1;
  const [a, b] = [beats[next - 1] as number, beats[next] as number];
  return next - 1 + (frame - a) / (b - a);
}

/** What was heard from `from` seconds of the song on, on the beats of the sheet. */
export function struckOn(sheet: CueSheet, heard: Heard, from: number): Struck {
  const beat = (t: number) => Math.round(1000 * beatAt(sheet, (t - from) * sheet.fps)) / 1000;
  const total = (sheet.beats.at(-1) as number) / sheet.fps;
  const inside = heard.hits.filter((h) => h.t >= from && h.t < from + total);
  const firm = inside.filter((h) => h.force >= FIRM);
  const gaps = firm.slice(1).map((h, i) => h.t - (firm[i] as { t: number }).t);
  const beatS = total / (sheet.beats.length - 1);
  const quick = Math.min(FILL.gapS, FILL.share * median(gaps), FILL.share * beatS);
  const fills: [number, number][] = [];
  for (let i = 0; i < gaps.length; i++) {
    let j = i;
    while (j < gaps.length && (gaps[j] as number) <= quick) j++;
    const [a, b] = [firm[i]?.t as number, firm[j]?.t as number];
    if (j - i + 1 >= FILL.hits && b - a <= FILL.longestS) fills.push([beat(a), beat(b)]);
    i = Math.max(i, j);
  }
  const heardDrums = inside.filter((h) => h.force >= 0.35).map((h) => beat(h.t));
  let back: { at: number; out: number } | undefined;
  heardDrums.forEach((at, i) => {
    const out = at - (heardDrums[i - 1] ?? 0);
    if (out >= DRUMS_OUT && out > (back?.out ?? 0)) back = { at: Math.round(at), out };
  });
  const licks = (heard.licks ?? [])
    .map((notes) => notes.filter((t) => t >= from && t < from + total - 0.1).map(beat))
    .filter((notes) => notes.length >= 4);
  const stops = heard.hushes.filter(([a, b]) => a > from + beatS && b < from + total);
  return {
    hits: inside.map((h) => ({ beat: beat(h.t), kind: h.kind, force: h.force })),
    fills,
    ...(licks.length > 0 ? { licks } : {}),
    hushes: (stops.length > Math.max(1, (STOPS * total) / 20) ? [] : stops).map(([a, b]) => [
      beat(a),
      beat(b),
    ]),
    ...(back ? { back: back.at } : {}),
  };
}

/**
 * The beats the shots of a burst arrive on when it follows what is struck, rather than the grid:
 * the first on `from`, each hit after it that leaves the shot before time to be seen. Undefined
 * when too little is struck there.
 */
export function onHits(
  sheet: CueSheet,
  from: number,
  to: number,
  every: number,
  struck: Struck,
): number[] | undefined {
  const [a, b] = [sheet.beats[Math.floor(from)], sheet.beats[Math.ceil(to)]];
  if (a === undefined || b === undefined || to <= from) return undefined;
  const beatS = (b - a) / sheet.fps / (Math.ceil(to) - Math.floor(from));
  const roll = struck.fills.some(([f, t]) => t > from && f < to);
  const least = roll ? QUICK_S / beatS : 0.7 * every;
  const firm = struck.hits.filter((h) => h.force >= FIRM).map((h) => h.beat);
  return apart(firm, from, to, least);
}

/** The first on `from`, then those that leave the shot before time to be seen. */
function apart(beats: readonly number[], from: number, to: number, least: number): number[] | undefined {
  const at = [from];
  for (const b of beats) {
    if (b <= from || to - b < least) continue;
    if (b - (at.at(-1) as number) >= least && at.length < 12) at.push(b);
  }
  return at.length >= 3 ? at : undefined;
}

/** The beats the shots of a burst arrive on when it follows the notes of a quick phrase. */
export const onNotes = (notes: readonly number[], from: number, to: number, beatS: number) =>
  apart(notes, from, to, QUICK_S / beatS);

/** How much the mood of the song weighs against how good a shot is. */
const WEIGHT = 1.2;
const LEAST = -1.5;
const MOST = 2.5;
const clamp = (v: number) => Math.min(MOST, Math.max(LEAST, v));

/** The mood of a moment: that of its instants. Undefined when it was not looked at. */
function moodOf(m: Moment, feel: Record<string, Feel[]>): Moods | undefined {
  const all = feel[m.source] ?? [];
  const within = all.filter((f) => m.still || (f.t >= m.in - 1e-3 && f.t <= m.out + 1e-3));
  const middle = (m.in + m.out) / 2;
  const nearest = [...all].sort((a, b) => Math.abs(a.t - middle) - Math.abs(b.t - middle)).slice(0, 1);
  const seen = within.length > 0 ? within : nearest;
  if (seen.length === 0) return undefined;
  return Object.fromEntries(
    MOODS.map((k) => [k, seen.reduce((sum, f) => sum + f.mood[k], 0) / seen.length]),
  ) as Moods;
}

/** A night shot is rated under a lit one: not on a song that asks for the night. */
const NIGHT = { luma: 0.2, bonus: 0.3 };

/** How well a picture goes with the song: a song with no mood of its own has no preference. */
const goesWith = (song: Moods, picture: Moods): number =>
  MOODS.reduce((sum, k) => sum + (song[k] - 1 / MOODS.length) * clamp(picture[k]), 0);

/**
 * The moments with what the song makes of them: `score` rises for those that go with its mood,
 * `suits` says by how much, `power` how strong a picture is, for the moment the song hits.
 */
export function suited(moments: readonly Moment[], song: Moods, feel: Record<string, Feel[]>): Moment[] {
  const known = moments.map((m) => ({ m, mood: moodOf(m, feel) }));
  const values = known.map(({ mood }) => (mood ? goesWith(song, mood) : undefined));
  const some = values.filter((v) => v !== undefined);
  const mean = some.length > 0 ? some.reduce((a, b) => a + b, 0) / some.length : 0;
  const night = songMood(song) === "dark";
  return known.map(({ m, mood }, i) => {
    const value = values[i];
    if (!mood || value === undefined) return { ...m };
    const suits = Math.round(100 * WEIGHT * (value - mean)) / 100;
    const power =
      Math.round(100 * Math.max(0, 0.1 * clamp(mood.epic) + 0.2 * Math.min(5, mood.intense))) / 100;
    const lit = night && m.luma < NIGHT.luma ? NIGHT.bonus : 0;
    return { ...m, score: m.score + lit + suits, suits, power };
  });
}

/** The mood a song clearly has. */
export function songMood(song: Moods): (typeof MOODS)[number] | undefined {
  const best = MOODS.reduce((a, b) => (song[b] > song[a] ? b : a));
  return song[best] >= 0.28 ? best : undefined;
}

/** When the shots do not have the mood of the song: the mood it has and the one they have. */
export function clash(
  shown: readonly Moment[],
  song: Moods,
  feel: Record<string, Feel[]>,
): { song: keyof Moods; shots: keyof Moods } | undefined {
  const wanted = songMood(song);
  const seen = shown.map((m) => moodOf(m, feel)).filter((m) => m !== undefined);
  if (!wanted || seen.length === 0) return undefined;
  if (seen.filter((m) => goesWith(song, m) > 0).length * 3 >= seen.length) return undefined;
  const sum = (k: keyof Moods) => seen.reduce((n, m) => n + m[k], 0);
  const shots = MOODS.reduce((a, b) => (sum(b) > sum(a) ? b : a));
  return shots === wanted ? undefined : { song: wanted, shots };
}

/** A picture shows a word from this likeness on, and this much over the other shots. */
const SHOWS = { least: 0.235, over: 0.05 };

/** The words sung that some shot shows: the beat each is sung on, and the files that show it. */
export function shownWords(
  sheet: CueSheet,
  from: number,
  words: readonly { word: string; start: number }[],
  feel: Record<string, Feel[]>,
): { word: string; beat: number; sources: string[] }[] {
  const best = (source: string, word: string) =>
    Math.max(...(feel[source] ?? []).map((f) => f.words?.[word] ?? 0), 0);
  const last = sheet.beats.length - 1;
  return words.flatMap(({ word, start }) => {
    const all = Object.keys(feel).map((source) => ({ source, like: best(source, word) }));
    const mean = all.reduce((n, a) => n + a.like, 0) / Math.max(1, all.length);
    const sources = all
      .filter((a) => a.like >= SHOWS.least && a.like >= mean + SHOWS.over)
      .sort((a, b) => b.like - a.like)
      .map((a) => a.source);
    const beat = beatAt(sheet, (start - from) * sheet.fps);
    return sources.length > 0 && beat < last ? [{ word, beat, sources }] : [];
  });
}
