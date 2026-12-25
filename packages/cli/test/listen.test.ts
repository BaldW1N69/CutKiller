import type { Analysis, Feel, Moods } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { shots } from "../../montage/test/helpers";
import { chooseStoryboard, heardLine, type Montage, sheetOf } from "../src/montage";

const NONE: Moods = { dark: 0, sad: 0, dreamy: 0, calm: 0, happy: 0, epic: 0, intense: 0 };

/** Thirty shots, the first `nights` of them dark, and a dark song of 24 s that names the sea. */
function analysisOf(nights: number): Analysis {
  const lot = shots(30, 7);
  const beats = Array.from({ length: 60 }, (_, i) => i * 0.5);
  const feel = Object.fromEntries(
    lot.moments.map((m, i): [string, Feel[]] => [
      m.source,
      [
        {
          t: 2,
          mood: { ...NONE, dark: i < nights ? 1.5 : -1.2, happy: i < nights ? -1 : 1.5 },
          words: { sea: i === 20 ? 0.29 : 0.14 },
        },
      ],
    ]),
  );
  return {
    ...lot.analysis,
    sources: {
      ...lot.analysis.sources,
      song: { path: "song.mp3", durationS: 30, hasVideo: false, hasAudio: true },
    },
    beats: {
      song: {
        tempoBpm: 120,
        durationS: 30,
        beats,
        downbeats: beats.filter((_, i) => i % 4 === 0),
        sections: [
          { start: 0, end: 10, level: "calm", trend: "flat", loudnessDb: -20 },
          { start: 10, end: 30, level: "strong", trend: "flat", loudnessDb: -8 },
        ],
      },
    },
    heard: {
      song: {
        in: 0,
        out: 30,
        hits: beats.map((t) => ({ t, kind: "kick", force: 0.9 })),
        hushes: [],
        sung: [[5, 7]],
        mood: { ...NONE, dark: 0.7, epic: 0.3 },
        words: { language: "en", words: [{ text: "Sea,", start: 5.1, end: 5.5, sure: 0.9, shows: "sea" }] },
      },
    },
    feel,
  } as unknown as Analysis;
}

describe("un montage sur un morceau écouté", async () => {
  const profile = await loadProfile("short");

  it("montre les plans qui vont avec le morceau et celui que dit la parole", () => {
    const analysis = analysisOf(18);
    const { board, diagnostics } = chooseStoryboard(analysis, profile);
    expect(diagnostics.map((d) => d.code)).not.toContain("montage.mood");
    const dark = (source: string | undefined) => (analysis.feel?.[source ?? ""]?.[0]?.mood.dark ?? 0) > 0;
    const held = board.steps.filter((s) => s.shots.length === 1 && s.recipe !== "freeze");
    const nights = held.filter((s) => dark(s.shots[0]?.source));
    expect(nights.length / held.length).toBeGreaterThan(0.6);
    expect(board.steps.flatMap((s) => s.shots.map((x) => x.source))).toContain("p20");
    const line = heardLine({ board, analysis, sheet: sheetOf(board, analysis, 30) } as Montage);
    expect(line).toMatch(/dark|sombre/);
    expect(line).toMatch(/Sea$/);
  });

  it("prévient en une ligne quand les plans disent le contraire, et fait le montage", () => {
    const { board, diagnostics } = chooseStoryboard(analysisOf(0), profile);
    expect(diagnostics.filter((d) => d.code === "montage.mood")).toHaveLength(1);
    expect(board.steps.length).toBeGreaterThan(3);
  });
});
