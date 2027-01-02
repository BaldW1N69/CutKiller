/** A word whose letters become those of the next one. */
import { card, lettering, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("morph"),
    words: z.array(text(14)).min(2).max(4),
    lettering,
  }),
  {
    use: "a word whose letters turn into the next one: words (2–4, ≤ 14 letters each, of about the same length), lettering (left out: that of the theme). For one thing that becomes another (« peur » then « force »), each said in turn. Not for several answers to one question: swap.",
    example: { model: "morph", words: ["Doute", "Route"] },
    sounds: "text",
    shown: (c) => c.words,
    steps: (c) => c.words,
    waits: () => true,
    check: (c, said) => {
      for (const w of c.words) said.text(w);
    },
    room: () => ({ aspect: 3, w: 0.6, h: 0.18 }),
  },
);
