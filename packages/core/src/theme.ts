import { z } from "zod";

/**
 * A theme (`presets/theme/`): the type, colours and pace every graphic of an edit
 * shares. The colours an EDL graphic states (`color`, `accent`) win over the theme's.
 */
export const FontRefSchema = z.object({
  /** OFL font file, relative to the repository root. */
  file: z.string().min(1),
  family: z.string().min(1),
  weight: z.number().int().min(100).max(900),
  italic: z.boolean(),
});
export type FontRef = z.infer<typeof FontRefSchema>;

const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const ThemeParamsSchema = z.object({
  /** What is read first: titles, numbers. */
  display: FontRefSchema,
  /** What supports it: labels, notes, credits. */
  accentFont: FontRefSchema,
  text: Hex,
  accent: Hex,
  /** Text on a surface in the accent colour. */
  ink: Hex,
  background: Hex,
  /** Space added between letters of the display font, in em. */
  tracking: z.number().min(-0.2).max(0.5),
  /** Distance between two baselines, in font sizes. */
  leading: z.number().min(0.7).max(2),
  /** Whether what matters is marked by hand (underlined, circled) when nothing says how. */
  marker: z.boolean(),
  /** "lively" springs in, "calm" fades up, "still" is there at once. */
  pace: z.enum(["lively", "calm", "still"]),
});
export type ThemeParams = z.infer<typeof ThemeParamsSchema>;
