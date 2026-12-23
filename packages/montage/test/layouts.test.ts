import { describe, expect, it } from "vitest";
import { cells, type Layout, layoutsFor } from "../src";

const all: Layout[] = [
  ...([3, 4, 5, 6] as const).flatMap((count): Layout[] => [
    { kind: "columns", count },
    { kind: "rows", count },
  ]),
  { kind: "grid", count: 4 },
];
const names = (l: Layout[]) => l.map((x) => `${x.kind} ${x.count}`);

describe("cells", () => {
  it("tile the frame: the areas add up to 1, nothing overlaps or sticks out", () => {
    for (const layout of all) {
      const boxes = cells(layout);
      expect(boxes).toHaveLength(layout.count);
      expect(boxes.reduce((sum, b) => sum + b.w * b.h, 0)).toBeCloseTo(1, 9);
      for (const [i, a] of boxes.entries()) {
        expect(Math.min(a.x, a.y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(a.x + a.w, a.y + a.h)).toBeLessThanOrEqual(1 + 1e-9);
        for (const b of boxes.slice(i + 1)) {
          const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect(Math.max(0, w) * Math.max(0, h)).toBeLessThan(1e-9);
        }
      }
    }
  });

  it("go left to right, then top to bottom", () => {
    expect(cells({ kind: "grid", count: 4 }).map((b) => [b.x, b.y])).toEqual([
      [0, 0],
      [0.5, 0],
      [0, 0.5],
      [0.5, 0.5],
    ]);
  });
});

describe("layoutsFor", () => {
  const enough = { beats: 8, moments: 8 };

  it("lists the vertical and the wide shapes", () => {
    expect(names(layoutsFor({ wide: false, ...enough }))).toEqual([
      "rows 3",
      "rows 4",
      "rows 5",
      "rows 6",
      "grid 4",
      "columns 3",
    ]);
    expect(names(layoutsFor({ wide: true, ...enough }))).toEqual([
      "columns 3",
      "columns 4",
      "columns 5",
      "columns 6",
      "grid 4",
      "rows 3",
    ]);
  });

  it("never asks for more cells than there are beats or moments", () => {
    expect(names(layoutsFor({ wide: true, beats: 3, moments: 9 }))).toEqual(["columns 3", "rows 3"]);
    expect(names(layoutsFor({ wide: false, beats: 9, moments: 4 }))).toEqual([
      "rows 3",
      "rows 4",
      "grid 4",
      "columns 3",
    ]);
    expect(layoutsFor({ wide: false, beats: 2, moments: 9 })).toEqual([]);
    expect(layoutsFor({ wide: true, beats: 9, moments: 2 })).toEqual([]);
  });
});
