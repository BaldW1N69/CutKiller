import { describe, expect, it } from "vitest";
import { GAG_IN_S, landing, poseAt } from "../src/motion/solid";

const box = { x: 0.05, y: 0.4, w: 0.3, h: 0.3 };
const ways = Object.keys(GAG_IN_S) as (keyof typeof GAG_IN_S)[];

describe("the way of a gag", () => {
  it.each(ways)("%s comes to rest at its place, whole", (enter) => {
    const p = poseAt({ enter, box }, 2, 2);
    expect(Math.abs(p.x)).toBeLessThan(0.01);
    expect(Math.abs(p.y)).toBeLessThan(0.02);
    expect(p.scale).toBeCloseTo(1, 1);
    expect(p.tall).toBeCloseTo(1, 2);
  });
  it.each(ways)("%s shrinks as it leaves", (enter) => {
    expect(poseAt({ enter, box }, 3, 0.01).scale).toBeLessThan(0.5);
  });
  it("a fall starts above the frame, and gives under its weight as it lands", () => {
    const at = landing({ enter: "drop" });
    expect(box.y + box.h + poseAt({ enter: "drop", box }, 0, 3).y).toBeLessThan(0);
    expect(poseAt({ enter: "drop", box }, at + 0.03, 3).tall).toBeLessThan(0.9);
  });
});
