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
  /** Caption style (`presets/captions/`) that goes with the theme; without one, the profile's. */
  captions: z.string().optional(),
});
export type ThemeParams = z.infer<typeof ThemeParamsSchema>;

/** The colours of one edit, in place of its theme's: a hue or two, taken from its pictures or given by the user. */
export const PaletteSchema = z.object({
  text: Hex,
  accent: Hex,
  ink: Hex,
  background: Hex,
  /** The strong words of the titles alone, when the pictures have a second colour; else in `accent`. */
  second: Hex.optional(),
  /** What `text` and `accent` become over a bright picture, without a shadow. */
  onLight: z.object({ text: Hex, accent: Hex }),
});
export type Palette = z.infer<typeof PaletteSchema>;

/** A theme in the colours of an edit, when it has its own. */
export function inPalette<T extends Pick<ThemeParams, "text" | "accent" | "ink" | "background">>(
  theme: T,
  palette: Palette | undefined,
): T {
  if (!palette) return theme;
  const { text, accent, ink, background } = palette;
  return { ...theme, text, accent, ink, background };
}

/**
 * The looks: themes that bring their captions, one pair of fonts per video. A preset name is
 * unique across kinds, and « clean » is already an image style: its theme is `clean-type`.
 */
export const FONT_LOOKS = [
  { name: "editorial", theme: "editorial@1", for: "story, interview, travel, premium" },
  { name: "modern", theme: "modern@1", for: "tech, business, energetic" },
  { name: "classic", theme: "classic@1", for: "history, culture, long read" },
  { name: "clean", theme: "clean-type@1", for: "product, tutorial" },
] as const;

export const isFontLook = (name: string): boolean => FONT_LOOKS.some((l) => l.name === name);

/** The theme preset of a look. */
export const fontLookTheme = (name: string): string | undefined =>
  FONT_LOOKS.find((l) => l.name === name)?.theme;

/** « - editorial: story, interview… », a line per look, for whoever chooses one. */
export const fontLookLines = (): string[] => FONT_LOOKS.map((l) => `- ${l.name}: ${l.for}`);
