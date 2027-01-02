/** Who is on screen. */
import { card, text, z } from "../fields";

export default card(
  z.object({ model: z.literal("lower-third"), name: text(40), role: text(50).optional() }),
  {
    use: "who is on screen, when they are introduced: name (≤ 40, as said), role (≤ 50). Once per person. Drawn over the shot only.",
    example: { model: "lower-third", name: "Marie Curie", role: "Physicienne" },
    sounds: "card",
    shown: (c) => [c.name, c.role],
    steps: () => [],
    check: (c, said) => {
      said.verbatim(c.name);
      said.text(c.role);
    },
    facts: true,
    anywhere: true,
    room: () => ({ aspect: 3, w: 0.5, h: 0.12 }),
    overOnly: true,
    low: true,
  },
);
