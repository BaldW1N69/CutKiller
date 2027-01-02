/** What leads to what: each part comes when it is said, and an arrow joins it to the one before. */
import { card, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("diagram"),
    shape: z.enum(["chain", "cycle"]),
    parts: z.array(text(22)).min(2).max(5),
  }),
  {
    use: 'how something works, one part leading to the next: parts (2–5, ≤ 22 each, one or two words, in the order said), shape ("chain" from a first to a last; "cycle", 3 parts at least, when the last leads back to the first and it is said). Not for a list whose items do not lead to one another (checklist), nor for dates (timeline).',
    example: { model: "diagram", shape: "chain", parts: ["Le moteur", "La roue", "Les cabines"] },
    sounds: "list",
    shown: (c) => c.parts,
    steps: (c) => c.parts,
    check: (c, said) => {
      for (const p of c.parts) said.text(p);
    },
    room: (c) =>
      c.shape === "cycle"
        ? { aspect: 1.3, w: 0.6, h: 0.5 }
        : { aspect: 0.9 * c.parts.length, w: 0.6, h: 0.2 },
  },
);
