import type { BeatGrid, MusicSection } from "@cutkiller/core";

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
  }[];
  steady: boolean;
  fps: number;
}

/** Times where the level of the song changes. */
function changes(grid: BeatGrid): { at: number; drop: boolean }[] {
  const parts = grid.sections ?? [];
  return parts.flatMap((part, i) => {
    const before = parts[i - 1];
    return before && before.level !== part.level ? [{ at: part.start, drop: part.level === "strong" }] : [];
  });
}

/**
 * The stretch of the song to cut on: from the first beat of a bar to a beat, about
 * `targetS` long, with the moment it gets strong in its middle when it has one.
 * The earliest wins a tie. Undefined when the song has no beat to cut on.
 */
export function excerpt(
  grid: BeatGrid,
  o: { targetS: number; minS: number; maxS: number },
): { in: number; out: number } | undefined {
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
    for (const turn of turns) {
      const place = (turn.at - start) / (out - start);
      if (place <= 0 || place >= 1) continue;
      // Before the middle rather than after: what the build-up promised needs room.
      score += turn.drop && place >= 0.3 && place <= 0.75 ? (place <= 0.55 ? 3 : 2) : 1;
    }
    if (!best || score > best.score + 1e-6) best = { in: start, out, score };
  }
  return best && { in: best.in, out: best.out };
}

/** The beats and the parts of `range`, in output frames counted from its start. */
export function cueSheet(grid: BeatGrid, range: { in: number; out: number }, fps: number): CueSheet {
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
  for (const { start, end, level, trend } of grid.sections ?? []) {
    const [fromBeat, toBeat] = [nearest(start), nearest(end)];
    if (toBeat <= fromBeat) continue;
    const before = sections.at(-1);
    // What the excerpt keeps of a part may be too short to edit on: it goes to its neighbour.
    if (before && (toBeat - fromBeat < 4 || (before.level === level && before.trend === trend)))
      before.toBeat = toBeat;
    else if (before && before.toBeat - before.fromBeat < 4) Object.assign(before, { toBeat, level, trend });
    else sections.push({ fromBeat, toBeat, level, trend });
  }
  if (sections.length === 0) sections.push({ fromBeat: 0, toBeat: last, level: "medium", trend: "flat" });
  return {
    // Each beat is rounded from its own time: the error never adds up.
    beats: times.map((t) => Math.round((t - range.in) * fps)),
    downbeats: (grid.downbeats ?? [])
      .filter((t) => t > range.in - half && t < range.out - half)
      .map(nearest)
      .filter((b, i, all) => b < last && all.indexOf(b) === i),
    sections,
    steady: new Set(sections.map((s) => s.level)).size === 1,
    fps,
  };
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

/** Output frame of a beat, or of a half beat (k.5: midway between two beats). */
export function frameOf(sheet: CueSheet, beat: number): number {
  const [from, to] = [sheet.beats[Math.floor(beat)], sheet.beats[Math.ceil(beat)]];
  if (!Number.isInteger(beat * 2) || from === undefined || to === undefined)
    throw new Error(`temps ${beat} hors de la grille (0 à ${sheet.beats.length - 1}, par demi-temps)`);
  return Math.round((from + to) / 2);
}
