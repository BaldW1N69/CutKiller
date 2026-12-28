/** Someone's words, and who said them. */
import { card, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("quote"),
    quote: text(200),
    name: text(40),
    role: text(40).optional(),
    emphasis: text(40).optional(),
  }),
  {
    use: "someone's words, exactly as said: quote (≤ 200), name (≤ 40), role (≤ 40), emphasis (≤ 40, copied from quote). Not for the speaker's own line: phrase.",
    example: { model: "quote", quote: "Le temps, c'est de l'argent", name: "Benjamin Franklin" },
    sounds: "card",
    shown: (c) => [c.quote, c.name, c.role],
    steps: () => [],
    check: (c, said) => {
      said.verbatim(c.quote);
      said.verbatim(c.name);
      said.text(c.role);
    },
    facts: true,
    anywhere: true,
    room: () => ({ aspect: 1.5, w: 0.6, h: 0.36 }),
    emphasis: (c) => ({ of: c.quote, part: c.emphasis }),
  },
);
