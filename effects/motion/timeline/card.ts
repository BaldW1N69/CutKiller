/** Dates along a line, each reached as it is said, as far apart as they are in time. */
import { card, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("timeline"),
    items: z
      .array(z.object({ when: text(12), label: text(28) }))
      .min(2)
      .max(5),
  }),
  {
    use: "dates of a story along a line, each reached as it is said: items (2–5, in the order of time: when ≤ 12, a year or « mars 2021 » as it is said; label ≤ 28, what happened then, two or three words are best). Years are set as far apart as they are. Every date is said. Not for the steps of a method: checklist, or diagram when one leads to the next.",
    example: {
      model: "timeline",
      items: [
        { when: "1893", label: "Chicago" },
        { when: "2000", label: "Londres" },
      ],
    },
    sounds: "list",
    shown: (c) => c.items.flatMap((i) => [i.when, i.label]),
    // What happened comes when it is said, not with its date.
    steps: (c) => c.items.flatMap((i) => [i.when, i.label]),
    check: (c, said) => {
      for (const i of c.items) {
        said.text(i.when);
        said.text(i.label);
      }
    },
    facts: true,
    room: (c) => ({ aspect: 1.9, w: Math.min(0.9, 0.3 * c.items.length), h: 0.34 }),
  },
);
