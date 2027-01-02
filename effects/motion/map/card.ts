/** Places on a map of the world, each reached as it is said, and the way from one to the next. */
import { card, text, z } from "../fields";
import { locate } from "./atlas";

const place = z
  .object({
    name: text(24),
    in: text(40).optional(),
    at: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
  })
  .superRefine((p, ctx) => {
    const found = locate(p);
    if (typeof found === "string") ctx.addIssue({ code: "custom", message: found });
  });

export default card(
  z.object({
    model: z.literal("map"),
    places: z.array(place).min(1).max(6),
    route: z.boolean().default(false),
  }),
  {
    use: 'where it happens: a globe that turns to each place as it is said: places (1–6, in the order said; name ≤ 24: a town or a country, written as it is said), route (true when the story goes from one to the next: a line joins them). Positions come from an atlas: an unknown place is refused. Same name in two countries: its country in "in". A village the atlas lacks: "in" and "at" ([latitude, longitude], copied from a source, never from memory). Not for a region or a continent, nor a place only mentioned in passing.',
    example: { model: "map", places: [{ name: "Paris" }, { name: "Tokyo" }], route: true },
    sounds: "card",
    shown: (c) => c.places.map((p) => p.name),
    steps: (c) => c.places.map((p) => p.name),
    check: (c, said) => {
      for (const p of c.places) said.verbatim(p.name);
    },
    facts: true,
    room: () => ({ aspect: 1.5, w: 0.6, h: 0.42 }),
  },
);
