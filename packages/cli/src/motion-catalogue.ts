/**
 * What Claude reads before it chooses the graphics of an edit: each model in a few plain
 * lines, and the rules a choice is held to. In English, like the rest of the MCP server.
 */
import type { ChoiceContent, StyleProfile } from "@cutkiller/core";

/**
 * One entry per model: what it is for, its fields and their limits, when not to use it, and
 * one valid example.
 *
 * TO ADD A MODEL: add it to `ChoiceContentSchema` (core), then one entry here; the
 * type check fails until it is described.
 */
const CATALOGUE: { [M in ChoiceContent["model"]]: { use: string; example: ChoiceContent & { model: M } } } = {
  swap: {
    use: "one sentence with a slot that changes: prefix and suffix (≤ 40 characters each, may be empty), options (2–5, ≤ 24 each). For several answers said one after the other. Not for a plain list: checklist.",
    example: { model: "swap", prefix: "On filme", options: ["le matin", "le soir"], suffix: "" },
  },
  annotate: {
    use: "a phrase with its key words marked by hand and a short note beside it: text (≤ 120), emphasis (≤ 40, copied from text), note (≤ 60, may be empty). To comment on what the speaker says or shows. Drawn over the shot only: in a tight shot, use phrase.",
    example: { model: "annotate", text: "Trois mois de travail", emphasis: "Trois mois", note: "sans pause" },
  },
  chart: {
    use: 'two values or more compared: kind ("bars", or "line" for values over time), items (2–6: label ≤ 16, value), unit (≤ 16), emphasize (index of the item that matters). Every value and label is said; only « avant » / « après » ("before" / "after") may be added. Not for a single value: number or ring.',
    example: {
      model: "chart",
      kind: "bars",
      items: [
        { label: "Avant", value: 20 },
        { label: "Après", value: 65 },
      ],
      unit: "%",
      emphasize: 1,
    },
  },
  ring: {
    use: "a share of a whole: percent (0–100), label (≤ 40). Not for a rise or a fall (« +20 % »): number.",
    example: { model: "ring", percent: 65, label: "clients fidèles" },
  },
  checklist: {
    use: "steps or items, each ticked as it is said: items (2–5, ≤ 40 each, in the order said), title (≤ 40). Not for items the speaker does not name.",
    example: { model: "checklist", items: ["Filmer", "Monter", "Publier"] },
  },
  quote: {
    use: "someone's words, exactly as said: quote (≤ 200), name (≤ 40), role (≤ 40), emphasis (≤ 40, copied from quote). Not for the speaker's own line: phrase.",
    example: { model: "quote", quote: "Le temps, c'est de l'argent", name: "Benjamin Franklin" },
  },
  "lower-third": {
    use: "who is on screen, when they are introduced: name (≤ 40, as said), role (≤ 50). Once per person. Drawn over the shot only.",
    example: { model: "lower-third", name: "Marie Curie", role: "Physicienne" },
  },
  headline: {
    use: 'the title of a chapter or of a big change of subject: lines (1–2: text ≤ 40, voice "display" or "accent"), align ("center" or "bottom-left"), kicker (≤ 30, never in a Short), caption (≤ 60). Two or three in an edit at most.',
    example: {
      model: "headline",
      lines: [
        { text: "Le jour", voice: "accent" },
        { text: "du départ", voice: "display" },
      ],
      align: "center",
    },
  },
  phrase: {
    use: 'a strong line of the speaker, each word coming in as it is said: text (≤ 120, 20 words at most, as said), emphasis (≤ 40, copied from text), mark ("underline", "highlight" or "circle"). Not for a sentence that means little on its own.',
    example: { model: "phrase", text: "Personne n'y croyait", emphasis: "Personne", mark: "underline" },
  },
  number: {
    use: "one figure that counts up: value, decimals (0–3), prefix (≤ 12), suffix (≤ 16, the unit), label (≤ 40, what is counted). Not for a date or a rank.",
    example: { model: "number", value: 5000, decimals: 0, prefix: "", suffix: " €" },
  },
  lottie: {
    use: "a ready-made Lottie animation (JSON file: check mark, arrow, icon, logo) over the shot, on a transparent background: src, a path relative to the EDL, inside the workspace. Only a file the user gave, or whose licence you checked; no external picture or font, no expression, 5 MB at most. Needs a free box beside the face. It plays once at its own speed, holds its last picture if it stays longer, and is cut if it stays less: durationS sets how long (place_motion says how long the file lasts). Without it, it leaves with the words it goes with, or 2 s after atS.",
    example: { model: "lottie", src: "check.json" },
  },
};

/** `files`: whether animations made of a file of the user are offered. */
export const catalogue = ({ files = true } = {}): string =>
  Object.entries(CATALOGUE)
    .filter(([model]) => files || model !== "lottie")
    .map(([model, { use, example }]) => `- ${model}: ${use}\n  e.g. ${JSON.stringify(example)}`)
    .join("\n");

/** The rules `place_motion` holds a choice to, with the numbers of the profile. */
export function limits(profile: StyleProfile, o: { seconds: number; facesKnown: boolean }): string {
  const { maxPerMin, minSpacingS } = profile.graphics.motion;
  return [
    `Edit of ${o.seconds.toFixed(1)} s, ${profile.format.kind === "short" ? "vertical Short" : "wide video"}.`,
    `At most ${maxPerMin} graphics per minute, ${minSpacingS} s apart at least, never the same model twice in a row; counters, titles and « A vs B » screens already there count.`,
    "Every figure, chart label, name and quote shown is said: figures and labels in the sentences of the chosen words, names and quotes anywhere in the edit.",
    "It stays long enough to be read (3 words a second, 1.2 s at least) and is gone 0.6 s after the end of its sentence: few words, on words said early enough.",
    "Never over a transition, footage, the teaser, or a graphic drawn by hand. A choice that covers an automatic graphic (auto-…) takes its place for good; one merely too close to it is refused.",
    ...(o.facesKnown ? [] : ["Faces were not analysed: annotate and lower-third will be refused."]),
  ]
    .map((l) => `- ${l}`)
    .join("\n");
}
