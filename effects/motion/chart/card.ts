/** Two to six values compared: bars, or a line over time. */
import { card, extra, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("chart"),
    kind: z.enum(["bars", "line"]),
    items: z
      .array(z.object({ label: text(16), value: z.number() }))
      .min(2)
      .max(6),
    unit: extra(16),
    /** Index of the item that matters. */
    emphasize: z.number().int().min(0).max(5).optional(),
  }),
  {
    use: 'two values or more compared: kind ("bars", or "line" for values over time), items (2–6: label ≤ 16, value), unit (≤ 16), emphasize (index of the item that matters). Every value and label is said; only « avant » / « après » ("before" / "after") may be added. Not for a single value: number or ring.',
    example: {
      model: "chart",
      kind: "bars",
      items: [
        { label: "Avant", value: 20 },
        { label: "Après", value: 65 },
      ],
      unit: "%",
      emphasize: 1,
    },
    sounds: "number",
    shown: (c) => [...c.items.flatMap((i) => [i.label, String(i.value)]), c.unit],
    steps: (c) => c.items.map(({ value }) => ({ value, unit: c.unit })),
    check: (c, said) => said.series(c.items, c.unit),
    facts: true,
    room: () => ({ aspect: 1.3, w: 0.55, h: 0.4 }),
    item: (c) => ({ index: c.emphasize, of: c.items.length }),
  },
);
