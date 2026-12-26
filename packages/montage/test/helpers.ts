import type { Analysis } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { type CueSheet, type Moment, type PlanOptions, planStoryboard } from "../src";

type Part = CueSheet["sections"][number];

export function sheetOf(
  parts: [number, Part["level"], Part["trend"]?][],
  beatS = 0.5,
  steady = false,
): CueSheet {
  const sections: Part[] = [];
  let beat = 0;
  for (const [length, level, trend = "flat"] of parts) {
    sections.push({ fromBeat: beat, toBeat: beat + length, level, trend });
    beat += length;
  }
  const beats = Array.from({ length: beat + 1 }, (_, i) => Math.round(i * beatS * 30));
  return {
    beats,
    downbeats: beats.map((_, i) => i).filter((i) => i % 4 === 0 && i < beat),
    sections,
    steady,
    fps: 30,
  };
}

export function shots(
  count: number,
  lengthS: number | (() => number) = 6,
): { moments: Moment[]; analysis: Analysis } {
  const lengths = Array.from({ length: count }, () => (typeof lengthS === "number" ? lengthS : lengthS()));
  const moments = Array.from(
    { length: count },
    (_, i): Moment => ({
      id: `p${i}@0.3`,
      source: `p${i}`,
      still: false,
      in: 0.3,
      out: 0.3 + (lengths[i] as number),
      score: 1 + ((i * 7) % 5) / 10,
      motion: ((i * 3) % 4) / 10,
      luma: 0.3 + ((i * 5) % 4) / 10,
      face: i % 3 === 0,
      close: i % 3 === 0,
      order: i,
    }),
  );
  const sources = Object.fromEntries(
    moments.map((m) => [
      m.source,
      {
        path: `${m.source}.mp4`,
        durationS: m.out + 0.3,
        hasVideo: true,
        hasAudio: false,
        width: 1920,
        height: 1080,
        fps: 30,
      },
    ]),
  );
  return { moments, analysis: { sources } as unknown as Analysis };
}

export const options = (
  sheet: CueSheet,
  moments: Moment[],
  more: Partial<PlanOptions> = {},
): PlanOptions => ({
  sheet,
  moments,
  wide: true,
  variant: 0,
  frame: () => ({ axis: "x", centre: 0.5, fill: 0 }),
  ...more,
});
export function plan(o: PlanOptions) {
  const made = planStoryboard(o);
  if (!made) throw new Error("no storyboard");
  return made;
}

/** Songs and lots of shots drawn at random, always the same ones. */
export function randomCases(count: number) {
  const rand = rng(7);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)] as T;
  return Array.from({ length: count }, (_, n) => {
    const beatS = 0.32 + rand() * 0.7;
    const parts: Parameters<typeof sheetOf>[0] = [];
    let total = 0;
    while (total * beatS < 8 || (rand() < 0.75 && total * beatS < 45)) {
      const length = pick([4, 4, 8, 8, 12, 16, 5, 7]);
      parts.push([length, pick(["calm", "medium", "strong"]), pick(["up", "flat", "down"])]);
      total += length;
    }
    const sheet = { ...sheetOf(parts, beatS, rand() < 0.2), drive: rand() };
    const lot = lotOf(rand);
    const where = `cas ${n} (${sheet.drive.toFixed(2)}) : ${JSON.stringify(parts)} ${beatS} ${lot.moments.length}`;
    return { ...lot, sheet, where, wide: rand() < 0.5 };
  });
}

/** Many short shots or a few long ones; some files hold several, as real rushes do. */
function lotOf(rand: () => number) {
  const few = rand() < 0.5;
  const length = few ? 6 + rand() * 14 : 1 + rand() * 11;
  const lot = shots(1 + Math.floor(rand() * (few ? 20 : 45)), () => length * (0.4 + rand() * 0.6));
  const { sources } = lot.analysis;
  lot.moments.forEach((m, i) => {
    const before = lot.moments[i - 1];
    const file = before && sources[before.source];
    if (!before || !file || rand() < 0.6) return;
    const shift = before.out - m.in;
    Object.assign(m, { source: before.source, in: before.out, out: m.out + shift });
    file.durationS = m.out + 0.3;
  });
  return lot;
}
