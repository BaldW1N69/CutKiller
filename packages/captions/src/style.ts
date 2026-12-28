import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { type Edl, type PresetResolver, tr } from "@cutkiller/core";
import { createCanvas, registerFont } from "canvas";
import { z } from "zod";

/** Repository root: font files in caption presets are relative to it. */
export const ASSETS_ROOT = resolve(import.meta.dirname, "../../..");

const Color = z.string().min(1);

const CaptionFont = z.object({
  /** OFL font file, relative to the repository root. */
  file: z.string(),
  family: z.string(),
  weight: z.string().default("400"),
  italic: z.boolean().default(false),
});

export const CaptionStyleSchema = z.object({
  font: CaptionFont,
  /** Second voice, that of the titles, for the word the sentence leans on. */
  strong: z.object({ font: CaptionFont, scale: z.number().positive().max(2), fill: Color }).optional(),
  /** `word`: each word comes when it is said, and stays; else the whole screen at once. */
  reveal: z.enum(["screen", "word"]).default("screen"),
  /** Soft shade under the letters in place of an outline, as dark as the picture behind asks for. */
  halo: z.object({ color: Color }).optional(),
  /** Font size as a fraction of the output height. */
  sizeRel: z.number().positive().max(0.2),
  lineHeight: z.number().positive().default(1.2),
  uppercase: z.boolean().default(false),
  /** Short-form look: no punctuation on screen. */
  stripPunctuation: z.boolean().default(false),
  fill: Color,
  /** Colour of the word being spoken (karaoke highlight). */
  activeFill: Color,
  stroke: z.object({
    color: Color,
    /** Outline width as a fraction of the font size (drawn centred on the glyph edge). */
    widthRel: z.number().nonnegative(),
  }),
  shadow: z
    .object({ color: Color, blurRel: z.number().nonnegative(), offsetYRel: z.number().default(0) })
    .optional(),
  /** Motion preset played when the caption appears. */
  entry: z.string().optional(),
});

export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

export function captionStyle(presets: PresetResolver, ref: string): CaptionStyle {
  const preset = presets.resolve(ref);
  if (preset.kind !== "captions") throw new Error(`${ref} n'est pas un style de sous-titres`);
  return CaptionStyleSchema.parse(preset.params);
}

/**
 * The caption style of an edit. The one its theme brings takes the colours of the edit, when it
 * has some: what is white and what stands out; a style the user chose keeps its own.
 */
export function editCaptionStyle(presets: PresetResolver, ref: string, output: Edl["output"]): CaptionStyle {
  const style = captionStyle(presets, ref);
  const { theme, palette } = output;
  const own = theme && palette && (presets.resolve(theme).params as { captions?: string }).captions;
  if (!own || presets.resolve(own).name !== presets.resolve(ref).name) return style;
  const { text: fill, accent } = palette;
  return {
    ...style,
    fill,
    activeFill: style.activeFill === style.fill ? fill : accent,
    ...(style.strong && { strong: { ...style.strong, fill: accent } }),
  };
}

/** How the canvas knows a font file. */
export interface FontFace {
  family: string;
  weight: string;
  style: "normal" | "italic";
}
const faces = new Map<string, FontFace>();

/** Where a font of the program is on this computer. */
export const fontPath = (file: string): string => resolve(ASSETS_ROOT, file);

/**
 * Makes a font file known to the canvas, once for captions, titles and animations alike:
 * a second name for the same file moves the text drawn with the first. The first caller
 * names it.
 */
export function fontFace(file: string, wanted: FontFace): FontFace {
  const path = fontPath(file);
  const known = faces.get(path);
  if (known) return known;
  if (!existsSync(path)) throw new Error(tr(`font not found: ${file}`, `police introuvable : ${file}`));
  registerFont(path, { ...wanted });
  faces.set(path, wanted);
  return wanted;
}

/** Width of "Hamburgefonstiv 0123" at 48 px in each font of the program: the same on every system. */
export const FONT_WIDTHS: Readonly<Record<string, number>> = {
  "bebas-neue/BebasNeue-Regular": 363,
  "bricolage-grotesque/BricolageGrotesque-ExtraBold": 479.9,
  "dm-serif-display/DMSerifDisplay-Regular": 471.9,
  "geist/Geist-Bold": 533.6,
  "geist/Geist-ExtraBold": 545.8,
  "geist/Geist-Medium": 508.8,
  "ibm-plex-sans/IBMPlexSans-Bold": 515.7,
  "ibm-plex-sans/IBMPlexSans-Medium": 504.5,
  "instrument-sans/InstrumentSans-Medium": 504.8,
  "instrument-serif/InstrumentSerif-Italic": 378.1,
  "instrument-serif/InstrumentSerif-Regular": 363.1,
  "inter/Inter-Bold": 534.3,
  "inter/Inter-ExtraBold": 543.1,
  "inter/Inter-Medium": 519.8,
  "manrope/Manrope-ExtraBold": 533.9,
  "manrope/Manrope-SemiBold": 514.3,
  "pinyon-script/PinyonScript-Regular": 414.3,
  "poppins/Poppins-ExtraBold": 559.4,
  "poppins/Poppins-SemiBold": 545,
};

/** The fonts of the program that this computer draws in another one: `registerFont` never says so. */
export function replacedFonts(): string[] {
  const faces = Object.keys(FONT_WIDTHS).map((name) =>
    fontFace(`assets/fonts/${name}.ttf`, { family: `CK ${basename(name)}`, weight: "400", style: "normal" }),
  );
  const ctx = createCanvas(1, 1).getContext("2d");
  return Object.entries(FONT_WIDTHS).flatMap(([name, width], i) => {
    const { style, weight, family } = faces[i] as FontFace;
    ctx.font = `${style} ${weight} 48px "${family}"`;
    return Math.abs(ctx.measureText("Hamburgefonstiv 0123").width - width) < 1 ? [] : [basename(name)];
  });
}

/** CSS font shorthand for a size in pixels, in the first voice of the style or its second. */
export function fontCss(style: CaptionStyle, px: number, font = style.font): string {
  const { file, family, weight, italic } = font;
  const name = `CK ${family} ${weight}${italic ? " italic" : ""}`;
  const face = fontFace(file, {
    family: name,
    weight: String(weight),
    style: italic ? "italic" : "normal",
  });
  return `${face.style} ${face.weight} ${px.toFixed(2)}px "${face.family}"`;
}

const STRONG = /[.?!…]["»”)]*$/;
const WEAK = /[,;:]["»”)]*$/;

/** End-of-word punctuation, from the transcript text (before the style strips it). */
export function punctuationAfter(text: string): "strong" | "weak" | undefined {
  if (STRONG.test(text)) return "strong";
  if (WEAK.test(text)) return "weak";
  return undefined;
}

/** Text as the style shows it ("" when nothing is left, e.g. a lone punctuation mark). */
export function displayText(style: CaptionStyle, text: string): string {
  let out = text.replace(/’/g, "'").trim();
  if (style.stripPunctuation) out = out.replace(/[^\p{L}\p{N}'-]+/gu, "").replace(/^['-]+|['-]+$/g, "");
  if (style.uppercase) out = out.toLocaleUpperCase("fr-FR");
  return out;
}

export const hasLetters = (text: string) => /[\p{L}\p{N}]/u.test(text);
