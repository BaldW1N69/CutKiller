import type { CameraMade } from "@cutkiller/analyze";
import { describe, expect, it } from "vitest";
import { cameraText, cautions, sizeOf } from "../src/camera";

const made: CameraMade = {
  frames: 100,
  amount: 1,
  asked: 1,
  zoom: 1.05,
  enlarged: 1.05,
  moving: 0,
  relief: 0.9,
};

describe("what to know before using a camera move", () => {
  it("says nothing of a clean one, and names each trouble", () => {
    expect(cautions(made)).toEqual([]);
    expect(cautions({ ...made, moving: 0.2 })).toHaveLength(1);
    expect(cautions({ ...made, amount: 0.6 })[0]).toContain("60 %");
    expect(cautions({ ...made, enlarged: 1.4, moving: 0.2 })).toHaveLength(2);
  });

  it("reads a size, and refuses an unknown move before any work", async () => {
    expect(sizeOf("1080x1921")).toEqual([1080, 1922]);
    expect(() => sizeOf("4k")).toThrow(/1920x1080/);
    await expect(cameraText("plan.mp4", { move: "loop" })).rejects.toThrow(/dolly-zoom/);
    await expect(cameraText("plan.mp4", { amount: "9" })).rejects.toThrow(/--amount/);
  });
});
