/** A phrase with its `emphasis` marked, and a short note beside it. */
import { card, extra, text, z } from "../fields";

export default card(
  z.object({ model: z.literal("annotate"), text: text(120), emphasis: text(40), note: extra(60) }),
  {
    use: "a phrase with its key words marked by hand and a short note beside it: text (≤ 120), emphasis (≤ 40, copied from text), note (≤ 60, may be empty). To comment on what the speaker says or shows. Drawn over the shot only: in a tight shot, use phrase.",
    example: { model: "annotate", text: "Trois mois de travail", emphasis: "Trois mois", note: "sans pause" },
    sounds: "text",
    shown: (c) => [c.text, c.note],
    steps: (c) => [c.emphasis],
    check: (c, said) => {
      said.text(c.text);
      said.text(c.note);
    },
    room: () => ({ aspect: 2, w: 0.6, h: 0.25 }),
    overOnly: true,
    emphasis: (c) => ({ of: c.text, part: c.emphasis }),
  },
);
