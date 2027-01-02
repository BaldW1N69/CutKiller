/**
 * What Claude reads before it chooses the graphics of an edit: each model in a few plain
 * lines, and the rules a choice is held to. In English, like the rest of the MCP server.
 */
import { CARDS, type ChoiceContent, type MotionModel, type StyleProfile } from "@cutkiller/core";

type Entry<C> = { use: string; example: C };

/** What is placed as another graphic than `motion`; the models of that one say it on their card. */
const OTHERS: {
  [M in Exclude<ChoiceContent["model"], MotionModel>]: Entry<ChoiceContent & { model: M }>;
} = {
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
  Object.entries<Entry<ChoiceContent>>({ ...CARDS, ...OTHERS })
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
