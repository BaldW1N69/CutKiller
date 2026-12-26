import type { Palette } from "@cutkiller/core";
import { linearToSrgb, lumaLinear, type Rgb, srgbToLinear } from "./lab";

/** Lightness 0–1, chroma, hue in degrees: the same hue stays the same hue as it gets lighter (OKLCH). */
type Lch = [l: number, c: number, h: number];

function toLch(rgb: Rgb): Lch {
  const [r, g, b] = rgb.map(srgbToLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(y, a) * 180) / Math.PI;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, y), (h + 360) % 360];
}

/** Linear light of a colour; outside 0–1, no screen shows it. */
function linearOf([L, c, h]: Lch): Rgb {
  const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** #RRGGBB of a colour, as vivid as a screen can show it. */
function hexOf([l, c, h]: Lch): string {
  let chroma = c;
  while (chroma > 0 && linearOf([l, chroma, h]).some((v) => v < -1e-4 || v > 1.0001)) chroma -= 0.002;
  return `#${linearOf([l, Math.max(0, chroma), h])
    .map((v) =>
      Math.round(255 * Math.min(1, linearToSrgb(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
}

const rgbOf = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

/** Contrast of two #RRGGBB colours (WCAG, 1 to 21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((c) => lumaLinear(rgbOf(c).map(srgbToLinear) as Rgb)) as [number, number];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What a small text needs over its ground (WCAG AA). */
export const READABLE = 4.5;
/** The darkest of the bright pictures dark ink is written on. */
export const BRIGHT = "#D6D6D6";

/** Pictures without a colour of their own: sand, which goes with skin and with grey. */
const NEUTRAL = { h: 80, c: 0.075 };

/** Lightness at which an accent of this hue is vivid over the dark: a yellow is light, a red is not. */
function lit(h: number): number {
  const near = (at: number) => Math.cos(((h - at) * Math.PI) / 180);
  return 0.8 + 0.05 * near(90) - 0.09 * Math.max(0, near(20)) ** 2;
}

/** The hue its deep shades take: a light blue going dark turns to green for the eye. */
const deep = (h: number) => (h > 210 && h < 250 ? h + 12 : h);

/** Every colour of an edit, from one hue. `c`: how vivid its accent is. */
function paletteOf(h: number, c: number): Palette {
  const accent = hexOf([lit(h), c, h]);
  // As light as reading allows, for the colour to be seen.
  const darkened = (from: number, vivid: number, against: string, least: number) => {
    let l = from;
    while (contrast(hexOf([l, vivid, deep(h)]), against) < least) l -= 0.01;
    return hexOf([l, vivid, deep(h)]);
  };
  return {
    text: hexOf([0.98, 0.01, h]),
    accent,
    ink: hexOf([0.2, 0.03, h]),
    background: darkened(0.35, 0.6 * c, accent, READABLE + 0.5),
    onLight: { text: hexOf([0.23, 0.03, h]), accent: darkened(0.44, c, BRIGHT, READABLE) },
  };
}

/** A picture of the edit: its pixels (RGB, 0–255) and the skin seen in it. */
export interface Swatch {
  pixels: Uint8Array;
  skin?: Rgb | undefined;
}

const BINS = 72;
/** A colour this vivid counts whole; paler, in proportion, so that a pale sky fills more than it colours. */
const VIVID = 0.1;
/** Below, a pixel is grey: what hue it has is noise. */
const GREY = 0.012;
/** Pixels this near the hue of the skin (degrees) are taken for skin. */
const SKIN = 22;
/** Mean colour under which pictures have none of their own. */
const COLOURLESS = 0.03;
const SPREAD = 4;
/** How vivid what stands out is. */
const ACCENT = 0.14;

/** A second colour is this vivid at least, neither in the shade nor grey, */
const SECOND = { c: 0.08, l: 0.3 };
/** this far from the first (degrees), */
const APART = 75;
/** and on this share of the pictures: a badge is enough, the noise of a sensor is not. */
const SEEN = 0.0005;
/** An orange, near the hues of skin, is written in gold: words in the colour of a face look dull. */
const ORANGE = { from: 40, gold: 85 };

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** The mean hue of some bins, `at` in the middle. */
function meanHue(bins: Float64Array, at: number, spread: number): number {
  let [x, y] = [0, 0];
  for (let k = -spread; k <= spread; k++) {
    const angle = ((at + k + 0.5) / BINS) * 2 * Math.PI;
    const weight = bins[(at + k + BINS) % BINS] as number;
    x += weight * Math.cos(angle);
    y += weight * Math.sin(angle);
  }
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** The hue most seen: with its neighbours, a sky is not one shade. */
function peak(bins: Float64Array): number {
  const near = Array.from(bins, (_, i) => {
    let sum = 0;
    for (let k = -SPREAD; k <= SPREAD; k++)
      sum += (bins[(i + k + BINS) % BINS] as number) * (1 - Math.abs(k) / (SPREAD + 1));
    return sum;
  });
  const most = near.reduce((best, v, i) => (v > (near[best] as number) ? i : best), 0);
  return meanHue(bins, most, SPREAD);
}

/** The second colour of the pictures, far from the first; undefined when they have none. */
function secondHue(vivid: Float64Array, first: number): number | undefined {
  const others = vivid.map((v, i) => (apart(((i + 0.5) / BINS) * 360, first) < APART ? 0 : v));
  if (others.reduce((a, v) => a + v, 0) < SEEN) return undefined;
  const h = peak(others);
  return h >= ORANGE.from ? Math.max(h, ORANGE.gold) : h;
}

/**
 * The palette of an edit: the hue its pictures show most, the skin apart, lighter or deeper as
 * each use asks, and a second one, however small, when they have one. A colour in one picture
 * alone weighs that picture alone.
 */
export function picturePalette(pictures: readonly Swatch[]): Palette {
  const bins = new Float64Array(BINS);
  const vivid = new Float64Array(BINS);
  for (const { pixels, skin } of pictures) {
    const flesh = skin && toLch(skin)[2];
    const n = pixels.length / 3;
    for (let i = 0; i < pixels.length; i += 3) {
      const [l, c, h] = toLch([0, 1, 2].map((k) => (pixels[i + k] as number) / 255) as Rgb);
      if (c < GREY || l < 0.12) continue;
      if (flesh !== undefined && apart(h, flesh) < SKIN) continue;
      const bin = Math.floor((h / 360) * BINS) % BINS;
      bins[bin] = (bins[bin] as number) + Math.min(1, c / VIVID) / n / pictures.length;
      if (c > SECOND.c && l > SECOND.l) vivid[bin] = (vivid[bin] as number) + 1 / n / pictures.length;
    }
  }
  if (bins.reduce((a, v) => a + v, 0) < COLOURLESS) return paletteOf(NEUTRAL.h, NEUTRAL.c);
  const first = peak(bins);
  const second = secondHue(vivid, first);
  return {
    ...paletteOf(first, ACCENT),
    ...(second !== undefined && { second: hexOf([lit(second), ACCENT + 0.02, second]) }),
  };
}

/**
 * The palette of a colour the user gives. It is used as it is wherever it can be read: over dark
 * grounds when it is light, over bright ones when it is deep; elsewhere, its hue lighter or deeper.
 * `strong`: a second one, for the strong words of the titles.
 */
export function givenPalette(hex: string, strong?: string): Palette {
  const [, c, h] = toLch(rgbOf(hex));
  const given = hex.toUpperCase();
  const all = c < 0.02 ? paletteOf(h, 0) : paletteOf(h, Math.min(0.16, Math.max(0.06, c)));
  const accent = contrast(given, all.background) >= READABLE ? given : all.accent;
  const dark = contrast(given, BRIGHT) >= READABLE ? given : all.onLight.accent;
  const second = strong && { second: givenPalette(strong).accent };
  return { ...all, accent, ...second, onLight: { ...all.onLight, accent: dark } };
}
