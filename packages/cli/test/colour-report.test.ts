import type { ShotColour } from "@cutkiller/analyze";
import { describe, expect, it } from "vitest";
import { findings, reportPage } from "../src/colour-report";

const shot = (over: Partial<ShotColour> = {}): ShotColour => ({
  shot_id: "shot_001",
  from: 0,
  to: 2,
  exposure: {
    status: "balanced",
    severity: 0,
    shadow_clipping: 0,
    highlight_clipping: 0,
    largest_highlight_clipping: 0,
    recommendation: { exposure_compensation: 0, shadow_recovery: 0, highlight_recovery: 0 },
    confidence: 0.8,
  },
  white_balance: {
    status: "neutral",
    kind: "none",
    severity: 0,
    temperature: 0,
    tint: 0,
    shadows: [0, 0],
    highlights: [0, 0],
    neutral_share: 0.5,
    recommendation: { gains: [1, 1, 1], gains_to_neutral: [1, 1, 1] },
    confidence: 0.8,
  },
  saturation: {
    status: "natural",
    severity: 0,
    mean_chroma: 12,
    vivid_chroma: 40,
    colour_clipping: 0,
    dominant: [],
    recommendation: { saturation: 0 },
    confidence: 0.8,
  },
  contrast: { status: "normal", spread: 0.6, dynamic_range_stops: 8, black_level: 0.05, white_level: 0.9 },
  skin: null,
  levels: { p95: 0.8 },
  histogram: [],
  stability: { status: "steady", drift: 0, flicker: 0 },
  ...over,
});
const levels = (s: ShotColour) => findings(s).map((f) => f.level);

describe("what the colour report says", () => {
  it("has nothing to correct on a sound shot", () => {
    expect(levels(shot())).toEqual(["fine", "fine"]);
  });

  it("keeps every fault apart: a good exposure never hides a cast, nor a burnt face", () => {
    const cast = { ...shot().white_balance, status: "green" as const, kind: "accidental" as const };
    const skin = { seen_in: 1, lightness: 80, hue: 50, natural_hue: true, clipping: 0.3, backlit: false };
    expect(levels(shot({ white_balance: cast, skin }))).toEqual(["fine", "fix", "fix"]);
  });

  it("never asks to correct the light of a place", () => {
    for (const kind of ["natural", "artistic", "uncertain"] as const) {
      const w = { ...shot().white_balance, status: "warm" as const, kind };
      expect(levels(shot({ white_balance: w }))).not.toContain("fix");
    }
  });

  it("writes one page that holds its pictures, whatever the name of the film", () => {
    const page = reportPage("<b>&.mp4", [shot(), shot({ from: 62, to: 65.5 })], ["data:a", "data:b"]);
    expect(page).not.toContain("<b>");
    expect(page.match(/<section>/g)).toHaveLength(2);
    expect(page).toContain("1:02.0 – 1:05.5");
    expect(page).toContain('src="data:b"');
  });
});
