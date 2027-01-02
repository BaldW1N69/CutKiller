import { expect, it } from "vitest";
import { parseOpen } from "../src/montage";
import { biggestChange } from "../src/reveal";

const SIZE = 12;
const film = (levels: number[]) => Uint8Array.from(levels.flatMap((v) => Array(SIZE).fill(v)));

it("la révélation est le changement qui dure, pas l'éclair ni le passant", () => {
  const levels = Array.from({ length: 80 }, (_, i) => (i === 24 ? 255 : i < 48 ? 20 : 120));
  expect(biggestChange(film(levels), 8, SIZE, 1.4, 8.8)).toBeCloseTo(6);
  expect(biggestChange(film(levels), 8, SIZE, 1.4, 4)).toBeLessThanOrEqual(4);
});

it("un changement progressif : l'instant où il va le plus vite, pas son milieu", () => {
  // Slow from 3 to 5 s, then sudden: a train seen from afar that fills the frame at once.
  const levels = Array.from({ length: 80 }, (_, i) => (i < 24 ? 20 : i < 40 ? 20 + (i - 24) * 3 : 150));
  expect(biggestChange(film(levels), 8, SIZE, 1.4, 8.8)).toBeCloseTo(5);
});

it("lit « plan.mp4@2.5 »", () => {
  expect(parseOpen("a/plan.mp4@2.5")).toEqual({ path: "a/plan.mp4", at: 2.5 });
  expect(parseOpen("a/plan.mp4")).toEqual({ path: "a/plan.mp4" });
  expect(parseOpen("moi@maison.mp4")).toEqual({ path: "moi@maison.mp4" });
});
