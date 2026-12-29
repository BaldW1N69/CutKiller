import type { CorrectedShot, Corrections } from "@cutkiller/analyze";
import { describe, expect, it } from "vitest";
import { done, verdictOf } from "../src/colour-correct";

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
});
