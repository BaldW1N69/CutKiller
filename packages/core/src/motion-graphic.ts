import { z } from "zod";

/**
 * Contents of the `motion` graphic (8 models) and the pure questions asked about
 * them. Drawing lives in the renderer; nothing here depends on a theme.
 */

/** Never blank: what is made of spaces only would hold a place, and the time to come in, for nothing. */
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim() !== "", "blank text");
/** A part of a phrase or a caption that may be left empty. */
const extra = (max: number) => z.string().max(max).default("");

/** How the accent of a title is drawn. */
export const TitleMarkSchema = z.enum(["underline", "highlight", "circle"]);

/** Letters a headline may change to while it stays, whatever the theme. */
export const LETTERINGS = ["poster", "serif", "sans", "italic", "heavy", "display"] as const;
export const LetteringSchema = z.enum(LETTERINGS);
export type Lettering = z.infer<typeof LetteringSchema>;

export const MotionContentSchema = z.discriminatedUnion("model", [
  /** A sentence with one slot, filled by each option in turn. */
  z.object({
    model: z.literal("swap"),
    prefix: extra(40),
    options: z.array(text(24)).min(2).max(5),
    suffix: extra(40),
  }),
  /** A phrase with its `emphasis` marked, and a short note beside it. */
  z.object({ model: z.literal("annotate"), text: text(120), emphasis: text(40), note: extra(60) }),
  z.object({
    model: z.literal("chart"),
    kind: z.enum(["bars", "line"]),
    items: z
      .array(z.object({ label: text(16), value: z.number() }))
      .min(2)
      .max(6),
    unit: extra(16),
    /** Index of the item that matters. */
    emphasize: z.number().int().min(0).max(5).optional(),
  }),
  z.object({ model: z.literal("ring"), percent: z.number().min(0).max(100), label: text(40).optional() }),
  z.object({
    model: z.literal("checklist"),
    title: text(40).optional(),
    items: z.array(text(40)).min(2).max(5),
  }),
  z.object({
    model: z.literal("quote"),
    quote: text(200),
    name: text(40),
    role: text(40).optional(),
    emphasis: text(40).optional(),
  }),
  z.object({ model: z.literal("lower-third"), name: text(40), role: text(50).optional() }),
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
]);

export type MotionContent = z.infer<typeof MotionContentSchema>;
export type MotionModel = MotionContent["model"];

/** A rectangle in fractions of the frame, from its top left corner. */
export const BoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().positive().max(1),
  h: z.number().positive().max(1),
});
export type Box = z.infer<typeof BoxSchema>;

/** All the text a motion graphic shows, in reading order. */
export function motionText(c: MotionContent): string[] {
  const all = (): (string | undefined)[] => {
    switch (c.model) {
      case "swap":
        return [c.prefix, ...c.options, c.suffix];
      case "annotate":
        return [c.text, c.note];
      case "chart":
        return [...c.items.flatMap((i) => [i.label, String(i.value)]), c.unit];
      case "ring":
        return [`${c.percent} %`, c.label];
      case "checklist":
        return [c.title, ...c.items];
      case "quote":
        return [c.quote, c.name, c.role];
      case "lower-third":
        return [c.name, c.role];
      case "headline":
        return [c.kicker, ...c.lines.map((l) => l.text), c.caption];
    }
  };
  return all().filter((s): s is string => !!s);
}

/** How many cues (moments something happens on screen) a content expects. */
export function cueCount(c: MotionContent): number {
  switch (c.model) {
    case "swap":
      return c.options.length;
    case "chart":
    case "checklist":
      return c.items.length;
    case "headline":
      return c.lines.length;
    case "annotate":
    case "ring":
      return 1;
    case "quote":
    case "lower-third":
      return 0;
  }
}

/** Nothing but punctuation, or nothing at all: a swap draws such a suffix with each option. */
export const onlyStops = (suffix: string): boolean => /^[.,;:!?…)»”\s]*$/.test(suffix);

/**
 * Frame the first thing of a content is drawn: as soon as it comes in, or at its first cue when
 * it has nothing to show before (a headline without a line above, a swap without its sentence).
 */
export function firstDrawn(c: MotionContent, fromFrame: number, cues: readonly number[]): number {
  const waits =
    (c.model === "headline" && !c.kicker) || (c.model === "swap" && !c.prefix.trim() && onlyStops(c.suffix));
  return waits ? (cues[0] ?? fromFrame) : fromFrame;
}

const SOUND_FAMILIES: Record<MotionModel, "text" | "number" | "list" | "card"> = {
  swap: "text",
  annotate: "text",
  chart: "number",
  ring: "number",
  checklist: "list",
  quote: "card",
  "lower-third": "card",
  headline: "card",
};

export const soundFamily = (m: MotionModel) => SOUND_FAMILIES[m];

/**
 * What can be chosen to go with some words: a motion graphic, a phrase (placed as a
 * `title`), a number (placed as a `counter`) or a Lottie file (placed as a `lottie`).
 */
export const ChoiceContentSchema = z.discriminatedUnion("model", [
  MotionContentSchema,
  z.object({
    model: z.literal("phrase"),
    text: text(120),
    emphasis: text(40).optional(),
    mark: TitleMarkSchema.optional(),
  }),
  z.object({
    model: z.literal("number"),
    value: z.number(),
    decimals: z.number().int().min(0).max(3).default(0),
    prefix: extra(12),
    suffix: extra(16),
    label: text(40).optional(),
  }),
  /** A ready-made animation (Lottie JSON file), placed as a `lottie`: it shows no text of the edit. */
  z.object({ model: z.literal("lottie"), src: z.string().min(1).max(1024) }),
]);
export type ChoiceContent = z.infer<typeof ChoiceContentSchema>;

export type MomentKind =
  | "number"
  | "percent"
  | "series"
  | "enumeration"
  | "strong-line"
  | "definition"
  | "quote"
  | "person"
  | "topic";

/** A stretch of speech worth a graphic. */
export interface Moment {
  id: string;
  kind: MomentKind;
  /** Range of the words, `wordTo` excluded. */
  wordFrom: number;
  wordTo: number;
  /** How much it is worth, on the scale of the strong phrases (2.3 and up are worth a graphic). */
  score: number;
  /** Only when the words leave no doubt; without it, the moment is for Claude to judge. */
  suggestion?: ChoiceContent;
}

/** How a title asked for is to stand in the shot: in thick letters, in a view that moves, or without 3D. */
export const In3dSchema = z.enum(["volume", "camera", "none"]);
export type In3d = z.infer<typeof In3dSchema>;

/** A graphic asked for by Claude or by hand, on a range of words (`wordTo` excluded) or at a time. */
export interface MotionChoice {
  content: ChoiceContent;
  wordFrom?: number;
  wordTo?: number;
  atS?: number;
  durationS?: number;
  in3d?: In3d;
  origin: "claude" | "manual";
  note?: string;
}

/** What Claude gives for each graphic it asks for (`origin` is not its to say). */
export const ClaudeChoiceSchema = z.object({
  content: ChoiceContentSchema,
  wordFrom: z.number().int().min(0).optional(),
  wordTo: z.number().int().min(1).optional(),
  atS: z.number().min(0).optional(),
  durationS: z.number().positive().optional(),
  in3d: In3dSchema.optional(),
  /** Kept in the EDL: a few words, not an essay. */
  note: z
    .string()
    .transform((s) => s.slice(0, 200))
    .optional(),
});

/** A choice as Claude gave it, or why it cannot be read: one bad choice never costs the others. */
export function parseClaudeChoice(input: unknown): MotionChoice | { invalid: string } {
  const parsed = ClaudeChoiceSchema.safeParse(input);
  if (parsed.success) return { ...parsed.data, origin: "claude" };
  return {
    invalid: parsed.error.issues
      .slice(0, 3)
      .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; "),
  };
}

/** All Claude needs to choose the graphics of an edit. The words, and what is quoted from them, are data. */
export interface MotionBrief {
  /** The words said, numbered: `wordFrom` and `wordTo` of a choice are these numbers. */
  words: string;
  /** What the rules found worth a graphic, in the words given. */
  moments: Moment[];
  /** What is on screen already. */
  busy: { fromS: number; toS: number; what: string }[];
  /** The models, their fields, and when to use each. */
  catalogue: string;
  limits: string;
}
