import type { CorrectedShot, Corrections } from "@cutkiller/analyze";
import { describe, expect, it } from "vitest";
import { done, matchSaid, verdictOf } from "../src/colour-correct";

const none: Corrections = {
  exposure: 0,
  temperature: 0,
  tint: 0,
  black_point: 0,
  white_point: 1,
  shadows: 0,
  contrast: 1,
  saturation: 1,
};
const shot = (quality_report: CorrectedShot["quality_report"]) => ({ quality_report }) as CorrectedShot;

describe("what the correction says of itself", () => {
  it("says nothing of a shot left alone, and names each thing done", () => {
    expect(done(none)).toEqual([]);
    expect(done({ ...none, exposure: 1.5, tint: 0.4 })).toHaveLength(2);
    expect(done({ ...none, black_point: 0.05, white_point: 0.9 })).toHaveLength(1);
  });

  it("is not accepted when a single measure of a single shot fails", () => {
    const good = shot({ exposure: "pass", white_balance: "pass" });
    expect(verdictOf([good])).toEqual({ status: "accepted", next_action: "none" });
    expect(verdictOf([good, shot({ exposure: "pass", white_balance: "warning" })]).next_action).toBe("look");
    expect(verdictOf([good, good, shot({ highlight_clipping: "fail" })]).status).toBe("needs_revision");
  });

  it("says which shot the others were brought towards, and nothing of a shot alone in its scene", () => {
    const match = { scene: "scene_02", reference: "shot_003", base: none };
    const said = (shot_id: string, moved?: boolean, alone = false) =>
      matchSaid({ shot_id, match: { ...match, ...(moved === undefined ? {} : { moved }) } }, alone);
    expect(said("shot_003")[0]?.text).toMatch(/2.*r[ée]f[ée]rence/);
    expect(said("shot_004", true)[0]).toMatchObject({ level: "done", text: expect.stringMatching(/2.*3/) });
    expect(said("shot_005", false)[0]?.level).toBe("fine");
    expect(said("shot_003", undefined, true)).toEqual([]);
    expect(matchSaid({ shot_id: "shot_001" }, false)).toEqual([]);
  });
});
