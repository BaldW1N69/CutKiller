import { z } from "zod";

/**
 * Contents of the `motion` graphic (8 models) and the pure questions asked about
 * them. Drawing lives in the renderer; nothing here depends on a theme.
 */

const text = (max: number) => z.string().min(1).max(max);
/** A part of a phrase or a caption that may be left empty. */
const extra = (max: number) => z.string().max(max).default("");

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
