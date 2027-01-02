import { z } from "zod";
import { linearToSrgb, srgbToLinear } from "./lab";

/**
 * Look of the edit, as a 3D LUT generated from a few parameters (no LUT file is
 * shipped): a gentle S-curve around a pivot, a slight black lift, saturation that
 * keeps hues (no skin shift), optional warmth.
 */
export const LookParamsSchema = z.object({
  /** Middle tones: 1 as filmed, above darker, below lighter; black and white stay. */
  gamma: z.number().min(0.5).max(2.5).default(1),
  /** What pure white becomes: cream rather than paper. The nearer to white, the more it shows. */
  white: z.tuple([z.number(), z.number(), z.number()]).default([1, 1, 1]),
  /** S-curve strength (0 = none). */
  contrast: z.number().min(0).max(0.5).default(0),
  /** Level the S-curve turns around (gamma-encoded, 0–1). */
  pivot: z.number().min(0.1).max(0.9).default(0.45),
  /** Black lift (0–1). */
  lift: z.number().min(0).max(0.2).default(0),
  /** Saturation change around the pixel's own luma (−1…1). */
  saturation: z.number().min(-1).max(1).default(0),
  /** Weak colours raised more than strong ones (−1…1), skin held back: rich without being garish. */
  vibrance: z.number().min(-1).max(1).default(0),
  /** The more vivid a colour, the darker, as on film: 0 none, 1 deep. */
  density: z.number().min(0).max(1).default(0),
  /** Saturation of the shadows alone, and of the highlights alone (−1…1). */
  shadowSaturation: z.number().min(-1).max(1).default(0),
  highlightSaturation: z.number().min(-1).max(1).default(0),
  /** Red up / blue down (−0.2…0.2). */
  warmth: z.number().min(-0.2).max(0.2).default(0),
  /**
   * Split toning: colour added to the shadows and to the highlights (bell
   * weights peaking at Y = 1/3 and 2/3, zero at black and white), each without
   * changing luma: cool shadows / warm highlights, the film-print colour contrast.
   */
  shadowTint: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  highlightTint: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /**
   * Selective hue shifts (hue-vs-hue, HSV degrees): colours near `hue` (Gaussian of
   * `width`) turn by `shift`, at constant luma and chroma. The film-print moves:
   * yellows towards orange, greens towards yellow, blues towards cyan.
   */
  hueShifts: z
    .array(z.object({ hue: z.number(), width: z.number().positive(), shift: z.number().min(-45).max(45) }))
    .default([]),
  /** Skin tones (HSV hue 10–40°) keep their hue whatever the shifts: 1 = fully protected. */
  skinProtect: z.number().min(0).max(1).default(1),
  size: z.number().int().min(9).max(65).default(33),
});

export type LookParams = z.infer<typeof LookParamsSchema>;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The look applied to one colour (gamma-encoded RGB, 0–1). */
export function applyLook(p: LookParams, rgb: [number, number, number]): [number, number, number] {
  let [r, g, b] = rgb.map((v) => {
    const lifted = p.lift + (1 - p.lift) * (p.gamma === 1 ? v : v ** p.gamma);
    // Zero change at 0 and 1, slope 1 + contrast at the pivot: monotonic for contrast ≤ 0.5.
    return clamp01(lifted + p.contrast * (lifted - p.pivot) * 4 * lifted * (1 - lifted));
  }) as [number, number, number];
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r = y + (r - y) * (1 + p.saturation);
  g = y + (g - y) * (1 + p.saturation);
  b = y + (b - y) * (1 + p.saturation);
  if (p.vibrance || p.density || p.shadowSaturation || p.highlightSaturation)
    [r, g, b] = enriched(p, [r, g, b], y);
  r *= 1 + p.warmth;
  b *= 1 - p.warmth;
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Bell-shaped weights (peaks at 1/3 and 2/3): pure black and pure white stay neutral.
  const t = clamp01(l);
  const ws = 6.75 * t * (1 - t) ** 2;
  const wh = 6.75 * t ** 2 * (1 - t);
  const tone = (c: number) =>
    ws * ((p.shadowTint[c] as number) - luma(p.shadowTint)) +
    wh * ((p.highlightTint[c] as number) - luma(p.highlightTint));
  const toned: [number, number, number] = [r + tone(0), g + tone(1), b + tone(2)];
  const shifted = (p.hueShifts.length > 0 ? shiftHues(p, toned) : toned).map(clamp01);
  return shifted.map((v, c) => v * (1 - (1 - (p.white[c] as number)) * t * t)) as [number, number, number];
}

/** Bell weights of the shadows and of the highlights: nothing at pure black nor at pure white. */
const bells = (t: number): [number, number] => [6.75 * t * (1 - t) ** 2, 6.75 * t ** 2 * (1 - t)];
/** 1 on a skin hue, 0 far from it. */
const skinness = (h: number | undefined) =>
  h === undefined ? 0 : Math.exp(-((hueDistance(h, 25) / 15) ** 2));

function enriched(p: LookParams, rgb: [number, number, number], y: number): [number, number, number] {
  const max = Math.max(...rgb);
  if (max <= 0) return rgb;
  const vivid = clamp01((max - Math.min(...rgb)) / max);
  const held = 1 - 0.6 * p.skinProtect * skinness(hsvHue(rgb));
  const [ws, wh] = bells(clamp01(y));
  const more =
    (1 + p.vibrance * (1 - vivid) * held) * (1 + p.shadowSaturation * ws + p.highlightSaturation * wh);
  const deep = 1 - 0.3 * p.density * vivid * held;
  return rgb.map((v) => clamp01((y + (v - y) * more) * deep)) as [number, number, number];
}

/** HSV hue of a colour, degrees [0, 360); undefined for a grey. */
function hsvHue([r, g, b]: [number, number, number]): number | undefined {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d < 1e-6) return undefined;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const hueDistance = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Hue-vs-hue: rotates the colour's chroma about the grey axis of the same luma
 * (Rodrigues), by the weighted sum of the shifts near its hue; skin hues are held.
 */
function shiftHues(p: LookParams, rgb: [number, number, number]): [number, number, number] {
  const h = hsvHue(rgb);
  if (h === undefined) return rgb;
  let deg = 0;
  for (const s of p.hueShifts) deg += s.shift * Math.exp(-((hueDistance(h, s.hue) / s.width) ** 2));
  const skin = Math.exp(-((hueDistance(h, 25) / 15) ** 2));
  deg *= 1 - p.skinProtect * skin;
  return turned(rgb, deg);
}

/** A colour turned by `deg` about the grey axis, at its own luma. */
function turned(rgb: [number, number, number], deg: number): [number, number, number] {
  if (Math.abs(deg) < 1e-6) return rgb;
  // Rotation about the grey axis (1,1,1)/√3 keeps the chroma; the luma is restored after.
  const y0 = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const m = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const v = rgb.map((c) => c - m) as [number, number, number];
  const a = (deg * Math.PI) / 180;
  const k = 1 / Math.sqrt(3);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // k × v (axis (1,1,1)/√3)
  const cross: [number, number, number] = [k * (v[2] - v[1]), k * (v[0] - v[2]), k * (v[1] - v[0])];
  const out = v.map((c, i) => m + c * cos + (cross[i] as number) * sin) as [number, number, number];
  const y1 = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  return out.map((c) => c + (y0 - y1)) as [number, number, number];
}

const luma = (v: readonly number[]) => 0.2126 * (v[0] ?? 0) + 0.7152 * (v[1] ?? 0) + 0.0722 * (v[2] ?? 0);

/** Adobe/Resolve `.cube` text of the look (red varies fastest), at this strength (1: the whole look). */
export function lookCube(p: LookParams, title = "CutKiller look", strength = 1): string {
  const n = p.size;
  const lines = [`TITLE "${title}"`, `LUT_3D_SIZE ${n}`, "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 1 1 1"];
  for (let bi = 0; bi < n; bi++)
    for (let gi = 0; gi < n; gi++)
      for (let ri = 0; ri < n; ri++) {
        const from: [number, number, number] = [ri / (n - 1), gi / (n - 1), bi / (n - 1)];
        const to = applyLook(p, from);
        const [r, g, b] = to.map((v, c) => (from[c] as number) * (1 - strength) + v * strength) as typeof to;
        lines.push(`${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`);
      }
  return `${lines.join("\n")}\n`;
}

/**
 * Highlight shoulder for a gain `top` > 1 (largest channel gain): linear values up
 * to `knee` are kept, the rest of [knee, top] rolls off smoothly into [knee, 1]
 * (same slope at the knee, white reaches exactly 1) instead of clipping.
 */
export function shoulder(m: number, top: number, knee = 0.5): number {
  if (top <= 1 || m <= knee) return m;
  const p = (top - knee) / (1 - knee);
  const u = Math.min(1, (m - knee) / (top - knee));
  return knee + (1 - knee) * (1 - (1 - u) ** p);
}

/** What a face filmed against the light needs, besides the gains of its shot. */
export interface FaceFix {
  relightEv?: number | undefined;
  skin?: { turn: number; saturation: number } | undefined;
}

/** Linear colour with its shadows lifted by `ev` stops: black and white stay, its hue too. */
export function relit(rgb: [number, number, number], ev = 0): [number, number, number] {
  if (ev <= 0) return rgb;
  const g = 2 ** ev;
  const k = g / (1 + (g - 1) * clamp01(Math.max(...rgb)));
  return rgb.map((v) => v * k) as [number, number, number];
}

/** Hue (HSV) of a skin in the shade, and how far around it a colour is taken for skin. */
const SHADED_SKIN = { hue: 12, width: 22 };

/** Skin hues turned and calmed at the same luma; the greys, the blues and the greens are left alone. */
export function fixSkin(rgb: [number, number, number], fix: FaceFix["skin"]): [number, number, number] {
  const h = fix && hsvHue(rgb);
  if (!fix || h === undefined) return rgb;
  const vivid = clamp01((Math.max(...rgb) - Math.min(...rgb)) / 0.06);
  const w = Math.exp(-((hueDistance(h, SHADED_SKIN.hue) / SHADED_SKIN.width) ** 2)) * vivid;
  const y = luma(rgb);
  const k = 1 + (fix.saturation - 1) * w;
  return turned(rgb, fix.turn * w).map((v) => clamp01(y + (v - y) * k)) as [number, number, number];
}

/** Grade of a clip: linear-light gains (exposure × balance) with a highlight shoulder, its face, then the look. */
export function gradeCube(
  look: LookParams | undefined,
  gains: [number, number, number],
  title: string,
  face: FaceFix = {},
): string {
  const n = look?.size ?? 33;
  const top = Math.max(...gains);
  const lines = [`TITLE "${title}"`, `LUT_3D_SIZE ${n}`, "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 1 1 1"];
  for (let bi = 0; bi < n; bi++)
    for (let gi = 0; gi < n; gi++)
      for (let ri = 0; ri < n; ri++) {
        const lin = [ri, gi, bi].map((i, c) => srgbToLinear(i / (n - 1)) * (gains[c] as number));
        const m = Math.max(...lin);
        const k = m > 0 ? shoulder(m, top) / m : 1;
        const bright = relit(lin.map((v) => v * k) as [number, number, number], face.relightEv);
        const graded = fixSkin(
          bright.map((v) => clamp01(linearToSrgb(v))) as [number, number, number],
          face.skin,
        );
        const [r, g, b] = look ? applyLook(look, graded) : graded;
        lines.push(`${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`);
      }
  return `${lines.join("\n")}\n`;
}

/** Key of a clip's grade (same key, same LUT). */
export const gradeKey = (c: {
  exposureEv: number;
  balance: number[];
  look?: string | undefined;
  contrast?: number | undefined;
  relightEv?: number | undefined;
  skin?: FaceFix["skin"];
}) =>
  `${c.look ?? "-"}|${c.exposureEv}|${c.balance.join(",")}${c.contrast ? `|${c.contrast}` : ""}${c.relightEv || c.skin ? `|face ${c.relightEv ?? 0} ${c.skin?.turn ?? 0} ${c.skin?.saturation ?? 1}` : ""}`;

/** The look with a scene's contrast adjustment (clamped to the S-curve's monotonic range). */
export function sceneLook(look: LookParams, contrast = 0): LookParams {
  return contrast === 0 ? look : { ...look, contrast: Math.max(0, Math.min(0.5, look.contrast + contrast)) };
}
