import type { Box } from "@cutkiller/core";

/** The shape of a mosaic: cells side by side, stacked, or a 2 x 2 grid. */
export type Layout = { kind: "columns" | "rows"; count: 3 | 4 | 5 | 6 } | { kind: "grid"; count: 4 };

/** The cells, edge to edge, left to right then top to bottom: together they are the frame. */
export function cells(l: Layout): Box[] {
  const across = l.kind === "columns" ? l.count : l.kind === "grid" ? 2 : 1;
  const down = l.count / across;
  // A size is the difference of the two edges, so neighbours share exactly the same edge.
  return Array.from({ length: l.count }, (_, i) => {
    const column = i % across;
    const row = Math.floor(i / across);
    return {
      x: column / across,
      y: row / down,
      w: (column + 1) / across - column / across,
      h: (row + 1) / down - row / down,
    };
  });
}

const counts = [3, 4, 5, 6] as const;
const VERTICAL: Layout[] = [
  ...counts.map((count): Layout => ({ kind: "rows", count })),
  { kind: "grid", count: 4 },
  { kind: "columns", count: 3 },
];
const WIDE: Layout[] = [
  ...counts.map((count): Layout => ({ kind: "columns", count })),
  { kind: "grid", count: 4 },
  { kind: "rows", count: 3 },
];

/** The shapes a mosaic may take: one cell per beat, each with its own moment. */
export function layoutsFor(o: { wide: boolean; beats: number; moments: number }): Layout[] {
  const most = Math.min(o.beats, o.moments);
  return (o.wide ? WIDE : VERTICAL).filter((l) => l.count <= most);
}
