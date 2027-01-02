/** The shot seen through the letters, then the letters open and it takes the frame back. */
import { card, lettering, text, z } from "../fields";

export default card(
  z.object({
    model: z.literal("window"),
    lines: z.array(text(14)).min(1).max(2),
    ground: z.enum(["dark", "light"]),
    lettering,
  }),
  {
    use: 'one or two short words as large as the frame, the running shot seen through their letters; they then open onto it: lines (1–2, ≤ 14 each; under 8 letters is best), ground ("dark" around a bright shot, "light" around a dark one), lettering ("heavy" or "poster" show the most of the shot). To open a video or a chapter on a beautiful shot with movement. Once in an edit. Never over someone who is speaking to the camera.',
    example: { model: "window", lines: ["Tokyo"], ground: "dark" },
    sounds: "card",
    shown: (c) => c.lines,
    steps: (c) => [c.lines.join(" ")],
    check: (c, said) => said.text(c.lines.join(" ")),
    room: () => ({ aspect: 1.8, w: 0.9, h: 0.5 }),
    ownGround: true,
  },
);
