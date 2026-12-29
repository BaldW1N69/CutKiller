/** A few words that follow a curve. */
import { card, lettering, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("curve"),
    text: text(24),
    shape: z.enum(["arch", "wave", "ring"]),
    lettering,
  }),
  {
    use: 'a few words set along a curve: text (≤ 24), shape ("arch": over something round or a landscape; "wave": water, music, a journey; "ring": the words go round, for a short motto of 12 letters or more), lettering (left out: that of the theme). For a mood, once in an edit at most; not for information to be read fast: headline.',
    example: { model: "curve", text: "autour du monde", shape: "arch" },
    sounds: "text",
    shown: (c) => [c.text],
    steps: (c) => [c.text],
    waits: () => true,
    check: (c, said) => said.text(c.text),
    room: (c) => (c.shape === "ring" ? { aspect: 1, w: 0.42, h: 0.42 } : { aspect: 2.6, w: 0.6, h: 0.24 }),
  },
);
