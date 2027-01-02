/** A share of a whole. */
import { card, text, z } from "../fields";

export default card(
  z.object({ model: z.literal("ring"), percent: z.number().min(0).max(100), label: text(40).optional() }),
  {
    use: "a share of a whole: percent (0–100), label (≤ 40). Not for a rise or a fall (« +20 % »): number.",
    example: { model: "ring", percent: 65, label: "clients fidèles" },
    sounds: "number",
    shown: (c) => [`${c.percent} %`, c.label],
    steps: (c) => [{ value: c.percent, unit: "" }],
    check: (c, said) => {
      said.percent(c.percent);
      said.text(c.label);
    },
    facts: true,
    room: () => ({ aspect: 1, w: 0.35, h: 0.35 }),
  },
);
