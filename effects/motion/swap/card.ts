/** A sentence with one slot, filled by each option in turn. */
import { card, extra, onlyStops, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("swap"),
    prefix: extra(40),
    options: z.array(text(24)).min(2).max(5),
    suffix: extra(40),
  }),
  {
    use: "one sentence with a slot that changes: prefix and suffix (≤ 40 characters each, may be empty), options (2–5, ≤ 24 each). For several answers said one after the other. Not for a plain list: checklist.",
    example: { model: "swap", prefix: "On filme", options: ["le matin", "le soir"], suffix: "" },
    sounds: "text",
    shown: (c) => [c.prefix, ...c.options, c.suffix],
    steps: (c) => c.options,
    waits: (c) => !c.prefix.trim() && onlyStops(c.suffix),
    check: (c, said) => {
      for (const o of c.options) said.text(`${c.prefix} ${o} ${c.suffix}`);
    },
    room: () => ({ aspect: 2.4, w: 0.6, h: 0.16 }),
  },
);
