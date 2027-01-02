import type { Box } from "@cutkiller/core";

/** The shape of a mosaic: cells side by side, stacked, a 2 x 2 grid, or pictures dropped one on the other. */
export type Layout =
  | { kind: "columns" | "rows"; count: 3 | 4 | 5 | 6 }
  | { kind: "grid"; count: 4 }
  | { kind: "pile"; count: 3 | 4 | 5 };

/** Pictures piled up, the last one over the others: never two on the same edge, the shot behind stays in sight. */
const PILE: Box[] = [
  { x: 0.05, y: 0.07, w: 0.44, h: 0.46 },
  { x: 0.53, y: 0.13, w: 0.42, h: 0.44 },
  { x: 0.09, y: 0.47, w: 0.42, h: 0.44 },
  { x: 0.5, y: 0.5, w: 0.44, h: 0.46 },
  { x: 0.27, y: 0.25, w: 0.46, h: 0.48 },
];

/** The cells, edge to edge, left to right then top to bottom: together they are the frame, but for a pile. */
export function cells(l: Layout): Box[] {
  if (l.kind === "pile") return PILE.slice(0, l.count);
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
