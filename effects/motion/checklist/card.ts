/** Steps or items, each ticked as it is said. */
import { card, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("checklist"),
    title: text(40).optional(),
    items: z.array(text(40)).min(2).max(5),
  }),
  {
    use: "steps or items, each ticked as it is said: items (2–5, ≤ 40 each, in the order said), title (≤ 40). Not for items the speaker does not name.",
    example: { model: "checklist", items: ["Filmer", "Monter", "Publier"] },
    sounds: "list",
    shown: (c) => [c.title, ...c.items],
    steps: (c) => c.items,
    check: (c, said) => {
      said.text(c.title);
      for (const i of c.items) said.text(i);
    },
    room: (c) => {
      const rows = c.items.length + (c.title ? 1 : 0);
      return { aspect: Math.max(1, 3.6 / rows), w: 0.5, h: 0.09 * rows };
    },
  },
);
