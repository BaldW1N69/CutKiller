import type { BeatGrid, Heard, MusicSection } from "@cutkiller/core";
import { type Struck, songMood, struckOn } from "./heard";

/** The song as an edit reads it: beats as output frames, parts as beat indexes. */
export interface CueSheet {
  /** Output frame of each beat; the first is 0, the last is the end of the edit. */
  beats: number[];
  /** Indexes in `beats` of the first beat of each bar. */
  downbeats: number[];
  sections: {
    fromBeat: number;
    toBeat: number;
    level: MusicSection["level"];
    trend: MusicSection["trend"];
    /** Index of an earlier part that sounds the same: a chorus coming back. */
    like?: number;
  }[];
  steady: boolean;
  fps: number;
  /** How much the song drives, 0 (strings, a slow piano) to 1 (drums and bass). Unknown: a pop song. */
  drive?: number;
  /** Beat the song explodes on, out of something quieter. */
  drop?: number;
  /** Violent, and driving: once it has exploded, a whole picture on every beat. */
  heavy?: boolean;
  /** Violent by its drop alone: no mood says which pictures go with its wait. */
  vague?: boolean;
  /** What the drums strike and where the song stops, when it was listened to. */
  struck?: Struck;
}

/** Under it a song is soft: no burst, long shots melting into each other. Over it, it is driving. */
export const SOFT = 0.35;
export const DRIVING = 0.65;
/** A drop this big makes a song violent when nothing says its mood. */
const VIOLENT_DB = 10;

/** A pace asked for, whatever the song: the drive it stands for. */
export const PACES = { soft: 0.2, moderate: 0.5, driving: 0.9 } as const;
export type Pace = keyof typeof PACES;
export const paceOf = (drive: number): Pace =>
  drive < SOFT ? "soft" : drive < DRIVING ? "moderate" : "driving";

const ramp = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * What the instruments and the tempo ask of an edit over a stretch of the song: half from
 * drums and bass playing together, the rest from how many notes are struck and how fast the
 * beat is. The quiet parts do not count when there are others: the edit slows down there anyway.
 */
export function driveOf(grid: BeatGrid, range: { in: number; out: number }): number | undefined {
  const parts = (grid.sections ?? []).flatMap((s) => {
    const seconds = Math.min(s.end, range.out) - Math.max(s.start, range.in);
    if (seconds <= 0 || s.drums === undefined || s.bass === undefined || s.attacks === undefined) return [];
    const band = Math.sqrt(ramp(s.drums, 0.25, 0.85) * ramp(s.bass, 0.1, 0.6));
    return [{ seconds, calm: s.level === "calm", value: 0.5 * band + 0.3 * ramp(s.attacks, 1.5, 4.5) }];
  });
  const lively = parts.filter((p) => !p.calm);
  const heard = lively.length > 0 ? lively : parts;
  const total = heard.reduce((n, p) => n + p.seconds, 0);
  if (total <= 0) return undefined;
  const played = heard.reduce((n, p) => n + p.value * p.seconds, 0) / total;
  return Math.round(100 * (played + 0.2 * ramp(grid.tempoBpm, 80, 150))) / 100;
}

const LEVELS: readonly MusicSection["level"][] = ["calm", "medium", "strong"];

/** A change of level this close to a drop is the same event. */
const NEAR_DROP_S = 3;
/** Seconds of the wait an edit keeps before a drop, when the song is short. */
const WAIT_S = 3;

/** Times where the level of the song changes; `size`, 0 to 1: how much louder or softer it gets. */
function changes(grid: BeatGrid): { at: number; drop: boolean; size: number }[] {
  const parts = grid.sections ?? [];
  const drops = (grid.drops ?? []).map(({ t, db }) => ({ at: t, drop: true, size: ramp(db, 0, 10) }));
  const known = (at: number) => drops.some((d) => Math.abs(d.at - at) <= NEAR_DROP_S);
  const turns = parts.flatMap((part, i) => {
    const before = parts[i - 1];
    if (!before || before.level === part.level || known(part.start)) return [];
    const levels = Math.abs(LEVELS.indexOf(part.level) - LEVELS.indexOf(before.level)) / 2;
    const heard = ramp(Math.abs(part.loudnessDb - before.loudnessDb), 0, 10);
    return [{ at: part.start, drop: part.level === "strong", size: 0.75 * levels + 0.25 * heard }];
  });
  return [...drops, ...turns].sort((a, b) => a.at - b.at);
}

/** The grid with the beats of the rise before the first tracked one. A bar starts where the song gets strong. */
/** The beats, with those of a quiet start the tracker had left out. */
export function withLead(grid: BeatGrid): BeatGrid {
  const { lead = [], ...rest } = grid;
  if (lead.length === 0) return grid;
  const beats = [...lead, ...grid.beats];
  const first = beats.indexOf(grid.downbeats?.[0] ?? (grid.beats[0] as number));
  const hit = changes(grid).find((c) => c.drop && c.at < (beats[first] as number))?.at;
  const near = (t: number) => beats.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  const anchor = hit === undefined ? first : Math.min(first, beats.indexOf(near(hit)));
  const bars = beats.filter((_, i) => i <= anchor && i < first && (anchor - i) % 4 === 0);
  return { ...rest, beats, ...(grid.downbeats ? { downbeats: [...bars, ...grid.downbeats] } : {}) };
}

/**
 * The stretch of the song to cut on: from the first beat of a bar to a beat, about
 * `targetS` long, with the moment it gets strong in its middle when it has one, the biggest first.
 * The earliest wins a tie. Undefined when the song has no beat to cut on.
 */
export function excerpt(
  tracked: BeatGrid,
  o: { targetS: number; minS: number; maxS: number },
): { in: number; out: number } | undefined {
  const grid = withLead(tracked);
  if (grid.beats.length < 2) return undefined;
  if (grid.durationS <= o.minS) return { in: 0, out: grid.durationS };
  const bar = (4 * 60) / grid.tempoBpm;
  const turns = changes(grid);
  const starts = grid.downbeats?.length ? grid.downbeats : grid.beats;
  const fits = starts.flatMap((start) =>
    grid.beats
      .filter((end) => end - start >= o.minS - 1e-6 && end - start <= o.maxS + 1e-6)
      .map((end) => ({ in: start, out: end, off: Math.abs(end - start - o.targetS) })),
  );
  const near = fits.filter((r) => r.off <= bar);
  let best: { in: number; out: number; score: number } | undefined;
  for (const { in: start, out, off } of near.length > 0 ? near : fits) {
    // Counted in whole beats: a few milliseconds must not outweigh starting early.
    let score = -Math.round((4 * off) / bar) / 4;
    let hit = 0;
    let others = 0;
    for (const turn of turns) {
      const place = (turn.at - start) / (out - start);
      if (place <= 0 || place >= 1) continue;
      // Before the middle rather than after: what the build-up promised needs room.
      const waits = grid.drops?.some((d) => d.t === turn.at) && turn.at - start >= WAIT_S;
      if (turn.drop && (place >= 0.3 || waits) && place <= 0.75)
        hit = Math.max(hit, (place <= 0.55 ? 3 : 2) * (0.5 + turn.size));
      else others += 0.5;
    }
    // One big moment is worth more than several small ones.
    score += hit + Math.min(1, others);
    if (!best || score > best.score + 1e-6) best = { in: start, out, score };
  }
  return best && { in: best.in, out: best.out };
}

/** An opening shot is watched this long before the song hits: under it nothing is awaited, over it one waits too much. */
export const LEAD_S = { min: 1.4, ideal: 3.5, max: 6 };

/**
 * The stretch of the song that hits while the first shot goes on: from a beat to a beat, the hit at
 * most `leadS` after its start. The biggest explosion, else where it gets strong, else the first
 * beat of a bar. Undefined when the song has no beat, or none that leaves room on both sides.
 */
export function excerptOnHit(
  tracked: BeatGrid,
  o: { leadS: number; targetS: number; minS: number; maxS: number },
): { in: number; out: number; hit: number } | undefined {
  const grid = withLead(tracked);
  const { beats } = grid;
  if (beats.length < 2) return undefined;
  const near = (t: number, among = beats) =>
    among.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  const most = Math.min(o.leadS, LEAD_S.max);
  const ideal = Math.min(o.leadS, LEAD_S.ideal);
  const from = (hit: number) => {
    const starts = beats.filter((b) => hit - b >= LEAD_S.min - 1e-6 && hit - b <= most + 1e-6);
    if (starts.length === 0) return undefined;
    const start = near(hit - ideal, starts);
    const ends = beats.filter((b) => b - start >= o.minS - 1e-6 && b - start <= o.maxS + 1e-6 && b > hit);
    return ends.length > 0 ? { in: start, out: near(start + o.targetS, ends), hit } : undefined;
  };
  const drops = changes(grid)
    .filter((c) => c.drop)
    .sort((a, b) => b.size - a.size || a.at - b.at)
    .map((c) => near(c.at));
  for (const hit of [...drops, ...(grid.downbeats ?? []), ...beats]) {
    const found = from(hit);
    if (found) return found;
  }
  return undefined;
}

/** From the first note: the song hits after this long at least, this long at most, and goes on after it. */
const INTRO_S = { min: 4, max: 32, after: 15, least: 6 };
/** Beats of a phrase: the edit ends with one. */
const PHRASE = 8;

/**
 * The song from its first note to well after it hits, up to the end of a phrase. Undefined when it hits
 * at once, or too late for what waits before it to be watched. `targetS` 0: as long as it takes.
 */
export function excerptFromStart(
  tracked: BeatGrid,
  o: { targetS: number; maxS: number },
): { in: number; out: number; hit: number } | undefined {
  const grid = withLead(tracked);
  const { beats } = grid;
  if (beats.length < 2 * PHRASE) return undefined;
  // The first beat is a little after the first sound.
  const start = (beats[0] as number) < 30 / grid.tempoBpm ? 0 : (beats[0] as number);
  const drop = changes(grid)
    .filter((c) => c.drop && c.at - start >= INTRO_S.min && c.at - start <= INTRO_S.max)
    .sort((a, b) => b.size - a.size || a.at - b.at)[0];
  if (!drop) return undefined;
  const hit = beats.reduce(
    (k, b, i) => (Math.abs(b - drop.at) < Math.abs((beats[k] as number) - drop.at) ? i : k),
    0,
  );
  const hitS = beats[hit] as number;
  const target = Math.min(
    start + o.maxS,
    Math.max(hitS + INTRO_S.least, o.targetS > 0 ? start + o.targetS : hitS + INTRO_S.after),
  );
  let end: number | undefined;
  for (let i = hit + PHRASE; i < beats.length; i += PHRASE) {
    const at = beats[i] as number;
    if (at - start > o.maxS + 1e-6) break;
    if (end === undefined || Math.abs(at - target) < Math.abs(end - target)) end = at;
  }
  return end === undefined ? undefined : { in: start, out: end, hit: hitS };
}

/** The beats and the parts of `range`, in output frames counted from its start. */
export function cueSheet(
  tracked: BeatGrid,
  range: { in: number; out: number },
  fps: number,
  heard?: Heard,
): CueSheet {
  const grid = withLead(tracked);
  const half = 30 / grid.tempoBpm;
  // A beat less than half a beat away from an edge is that edge.
  const inside = grid.beats.filter((t) => t > range.in + half && t < range.out - half);
  const times = [range.in, ...inside, range.out];
  const nearest = (t: number) =>
    times.reduce(
      (best, time, i) => (Math.abs(time - t) < Math.abs((times[best] as number) - t) ? i : best),
      0,
    );
  const last = times.length - 1;
  const sections: CueSheet["sections"] = [];
  /** Where each part of the song went. */
  const kept = new Map<number, CueSheet["sections"][number]>();
  for (const [i, { start, end, level, trend }] of (grid.sections ?? []).entries()) {
    const [fromBeat, toBeat] = [nearest(start), nearest(end)];
    if (toBeat <= fromBeat) continue;
    const before = sections.at(-1);
    // What the excerpt keeps of a part may be too short to edit on: it goes to its neighbour.
    if (before && (toBeat - fromBeat < 4 || (before.level === level && before.trend === trend)))
      before.toBeat = toBeat;
    else if (before && before.toBeat - before.fromBeat < 4) Object.assign(before, { toBeat, level, trend });
    else sections.push({ fromBeat, toBeat, level, trend });
    kept.set(i, sections.at(-1) as CueSheet["sections"][number]);
    const like = kept.get(grid.sections?.[i]?.like ?? -1);
    const part = sections.at(-1);
    if (like && part && like !== part) part.like = sections.indexOf(like);
  }
  if (sections.length === 0) sections.push({ fromBeat: 0, toBeat: last, level: "medium", trend: "flat" });
  const drive = driveOf(grid, range);
  const sheet: CueSheet = {
    // Each beat is rounded from its own time: the error never adds up.
    beats: times.map((t) => Math.round((t - range.in) * fps)),
    downbeats: (grid.downbeats ?? [])
      .filter((t) => t > range.in - half && t < range.out - half)
      .map(nearest)
      .filter((b, i, all) => b < last && all.indexOf(b) === i),
    sections,
    steady: new Set(sections.map((s) => s.level)).size === 1,
    fps,
    ...(drive !== undefined ? { drive } : {}),
  };
  // The biggest, with something before it.
  const drop = (grid.drops ?? [])
    .filter((d) => d.t > range.in + 3 * half && d.t < range.out - 8 * half)
    .sort((a, b) => b.db - a.db)[0];
  if (drop) sheet.drop = nearest(drop.t);
  const mood = heard && songMood(heard.mood);
  // Dark or tense, or with no mood of its own but a drop that says enough.
  const violent = mood ? mood === "dark" || mood === "intense" : (drop?.db ?? 0) >= VIOLENT_DB;
  if (heard && violent && (drive ?? 0) >= DRIVING) {
    sheet.heavy = true;
    if (!mood) sheet.vague = true;
  }
  // Listened to elsewhere in the song: it says nothing here.
  if (heard && heard.in <= range.in + 0.05 && heard.out >= range.out - 0.05)
    sheet.struck = struckOn(sheet, heard, range.in);
  return sheet;
}

/** Without a song: a beat every half second, one calm part. */
export function silentSheet(durationS: number, fps: number): CueSheet {
  const count = Math.max(1, Math.round(durationS / 0.5));
  const beats = Array.from({ length: count + 1 }, (_, i) => Math.round(i * 0.5 * fps));
  return {
    beats,
    downbeats: beats.map((_, i) => i).filter((i) => i % 4 === 0 && i < count),
    sections: [{ fromBeat: 0, toBeat: count, level: "calm", trend: "flat" }],
    steady: true,
    fps,
  };
}

/** Output frame of any instant between two beats. */
export function frameAt(sheet: Pick<CueSheet, "beats">, beat: number): number {
  const from = sheet.beats[Math.floor(beat)];
  const to = sheet.beats[Math.ceil(beat)];
  if (from === undefined || to === undefined)
    throw new Error(`temps ${beat} hors de la grille (0 à ${sheet.beats.length - 1})`);
  return Math.round(from + (to - from) * (beat - Math.floor(beat)));
}

/** Output frame of a beat, or of a half beat (k.5: midway between two beats). */
export function frameOf(sheet: CueSheet, beat: number): number {
  const [from, to] = [sheet.beats[Math.floor(beat)], sheet.beats[Math.ceil(beat)]];
  if (!Number.isInteger(beat * 2) || from === undefined || to === undefined)
    throw new Error(`temps ${beat} hors de la grille (0 à ${sheet.beats.length - 1}, par demi-temps)`);
  return Math.round((from + to) / 2);
}
