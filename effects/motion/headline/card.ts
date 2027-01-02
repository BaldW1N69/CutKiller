/** The title of a chapter: one or two lines, each at its cue. */
import { card, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("headline"),
    lines: z
      .array(z.object({ text: text(40), voice: z.enum(["display", "accent"]) }))
      .min(1)
      .max(2),
    kicker: text(30).optional(),
    caption: text(60).optional(),
    align: z.enum(["center", "bottom-left"]),
  }),
  {
    use: 'the title of a chapter or of a big change of subject: lines (1–2: text ≤ 40, voice "display" or "accent"), align ("center" or "bottom-left"), kicker (≤ 30, never in a Short), caption (≤ 60). Two or three in an edit at most.',
    example: {
      model: "headline",
      lines: [
        { text: "Le jour", voice: "accent" },
        { text: "du départ", voice: "display" },
      ],
      align: "center",
    },
    sounds: "card",
    shown: (c) => [c.kicker, ...c.lines.map((l) => l.text), c.caption],
    steps: (c) => c.lines.map((l) => l.text),
    waits: (c) => !c.kicker,
    check: (c, said) => {
      said.text(c.kicker);
      for (const l of c.lines) said.text(l.text);
      said.text(c.caption);
    },
    room: () => ({ aspect: 1.8, w: 0.6, h: 0.26 }),
    notInShort: (c) => (c.kicker ? "kicker" : undefined),
  },
);
