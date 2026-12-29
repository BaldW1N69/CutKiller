import type { JoinSeen, JoinSide } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { joinOf } from "../src/joins";

const still: JoinSide = { camera: [0, 0], zoom: 0, subject: null };
const pan = (x: number, y = 0): JoinSide => ({ ...still, camera: [x, y] });
const crossing = (x: number, at: number): JoinSide => ({
  ...still,
  subject: { move: [x, 0], at: [at, 0.5], share: 0.2 },
});
const join = (before: JoinSide, after: JoinSide, zoomed?: [number, number]) =>
  joinOf({ before, after } satisfies JoinSeen, zoomed);

describe("how two shots join", () => {
  it("carries on in the direction both sides share, even slowly", () => {
    expect(join(pan(0.15), pan(0.4))).toMatchObject({ kind: "carry", heading: "right" });
    expect(join(pan(-0.15), pan(-0.4))).toMatchObject({ kind: "carry", heading: "left" });
    expect(join(pan(0.05, -0.3), pan(0, -0.2))).toMatchObject({ kind: "carry", heading: "up" });
  });

  it("never passes between two moves that pull apart", () => {
    expect(join(pan(0.8), pan(-0.8)).kind).toBe("clash");
    expect(join(pan(0.8), pan(0, 0.8)).kind).toBe("clash");
  });

  it("cuts straight when nothing moves, or a lone move is slow", () => {
    expect(join(still, still).kind).toBe("still");
    expect(join(pan(0.2), still).kind).toBe("still");
    expect(join(pan(0.6), still)).toMatchObject({ kind: "carry", heading: "right" });
  });

  it("follows a subject on its way out, not one that has just come in", () => {
    expect(join(crossing(0.5, 0.8), still)).toMatchObject({ kind: "carry", heading: "right" });
    expect(join(crossing(0.5, 0.2), still).kind).toBe("still");
    expect(join(still, crossing(0.5, 0.2))).toMatchObject({ kind: "carry", heading: "right" });
  });

  it("puts the strongest first, and counts a move as large as it is shown", () => {
    const strength = (j: ReturnType<typeof join>) => (j.kind === "carry" ? j.strength : 0);
    expect(strength(join(pan(0.2), pan(0.2)))).toBeGreaterThan(strength(join(pan(0.9), still)));
    // A wide rush cropped to a tall frame: three times larger on screen.
    expect(join(pan(0.15), still, [3.16, 3.16]).kind).toBe("carry");
  });
});
