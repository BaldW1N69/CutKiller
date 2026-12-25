import { keysValue } from "./animation";
import type { Edl, VideoClip } from "./edl";
import type { StyleProfile } from "./profile";

/**
 * Geometry of a moving (reframed) crop: the band of the source the decoder keeps
 * (every crop position the clip will use), and the shift that brings the crop
 * centre of a given frame to the middle of the picture. Shared by the decoder
 * (band), the compositor and the motion analysis (shift), and the QA (crop path).
 */
export interface Framing {
  axis: "x" | "y";
  /** Source pixels decoded: the union of every crop of the clip. */
  band: { x: number; y: number; w: number; h: number };
  /** Output pixels per source pixel, at the static framing (transform.scale) and no animation. */
  outPerSrc: number;
  /** Crop centre along the axis at a timeline frame, in source pixels (clamped inside the source). */
  centreAt(frame: number): number;
  /** Shift (output pixels, before animation scale) that puts the crop centre of `frame` mid-picture. */
  shiftAt(frame: number): [number, number];
}

/**
 * The rectangle a clip fills, in pixels: its `box`, else the whole frame. Both edges of a
 * box go through the same rounding to an even pixel, so neighbouring boxes share their
 * edge: never an empty nor a doubled column or row.
 */
export function clipRect(edl: Edl, clip: VideoClip): { x: number; y: number; w: number; h: number } {
  const { width: W, height: H } = edl.output;
  const box = clip.box;
  if (!box) return { x: 0, y: 0, w: W, h: H };
  // The epsilon makes 1/8 + 1/8 and 2/8 round alike.
  const edge = (f: number, size: number) => Math.min(size, 2 * Math.round((f * size) / 2 + 1e-6));
  const [x, y] = [edge(box.x, W), edge(box.y, H)];
  return { x, y, w: edge(box.x + box.w, W) - x, h: edge(box.y + box.h, H) - y };
}

export function clipFraming(edl: Edl, clip: VideoClip): Framing | undefined {
  const reframe = clip.reframe;
  const source = edl.sources[clip.source];
  if (!reframe || !source?.width || !source.height) return undefined;
  const { fps } = edl.output;
  const { w: W, h: H } = clipRect(edl, clip);
  const sw = source.width;
  const sh = source.height;
  const s = clip.transform.scale;
  // Crop of the static framing ("cover"), then narrowed by the static punch-in;
  // whole source pixels across the axis, so the decoder crops exactly this.
  const exactH = Math.min(sh, (sw * H) / W) / s;
  const exactW = (exactH * W) / H;
  const ch = reframe.axis === "x" ? Math.round(exactH) : exactH;
  const cw = reframe.axis === "y" ? Math.round(exactW) : exactW;
  const outPerSrc = reframe.axis === "x" ? H / ch : W / cw;
  const along = reframe.axis === "x" ? sw : sh;
  const size = reframe.axis === "x" ? cw : ch;
  const clamp = (c: number) => Math.min(along - size / 2, Math.max(size / 2, c));
  const centreAt = (frame: number) => clamp(keysValue(reframe.keys, frame, fps) * along);
  // The band covers every crop position the keys reach (eased curves stay between keys, overshoot aside).
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  const first = reframe.keys[0]?.frame ?? clip.at;
  const last = reframe.keys.at(-1)?.frame ?? clip.at;
  for (let f = first; f <= last; f += 0.5) {
    const c = centreAt(f);
    lo = Math.min(lo, c);
    hi = Math.max(hi, c);
  }
  const a0 = Math.max(0, Math.floor(lo - size / 2));
  const a1 = Math.min(along, Math.ceil(hi + size / 2));
  const band =
    reframe.axis === "x"
      ? { x: a0, y: Math.round((sh - ch) / 2), w: a1 - a0, h: ch }
      : { x: Math.round((sw - cw) / 2), y: a0, w: cw, h: a1 - a0 };
  const mid = (a0 + a1) / 2;
  return {
    axis: reframe.axis,
    band,
    outPerSrc,
    centreAt,
    shiftAt(frame) {
      const d = (mid - centreAt(frame)) * outPerSrc;
      return reframe.axis === "x" ? [d, 0] : [0, d];
    },
  };
}

/**
 * Enlargement of a clip's picture: output pixels per source pixel, at its static
 * framing (fit, punch-in) and at its largest animated scale (`maxScale`). Above
 * ~2, the picture is visibly soft whatever the sharpening: a 640×360 rush shown
 * full-screen in 1080×1920 is enlarged ×5.3. Undefined when the source size is unknown.
 */
export function clipUpscale(edl: Edl, clip: VideoClip, maxScale = 1): number | undefined {
  const source = edl.sources[clip.source];
  if (!source?.width || !source.height) return undefined;
  const { w: W, h: H } = clipRect(edl, clip);
  const framing = clipFraming(edl, clip);
  if (framing) return framing.outPerSrc * maxScale;
  const fit = clip.fit === "contain" ? Math.min : Math.max;
  return fit(W / source.width, H / source.height) * clip.transform.scale * maxScale;
}

/** Hides a little more than the black line: its last row is often half grey. */
const EDGE_AIR = 1.25;

/** Static scale from which a full-frame shot hides the black line its rush keeps along an edge (1: none). */
export const cleanScale = (darkEdge = 0): number => Math.ceil(1e3 / (1 - 2 * EDGE_AIR * darkEdge)) / 1e3;

/** Fractions of the frame left on each side. */
export interface Margins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Intersection of every platform's safe area listed in the profile (fractions
 * hidden on each side), and the picture left between letterbox bars, with a 2 %
 * margin: captions and graphics stay on the picture, not on the bars.
 */
export function profileSafeArea(profile: StyleProfile): Margins {
  const zones = Object.values(profile.captions.safeZones);
  const { width, height } = profile.format;
  const ratio = profile.texture.letterbox;
  const bar = ratio && width / ratio < height ? (1 - width / ratio / height) / 2 + 0.02 : 0;
  return {
    top: Math.max(bar, ...zones.map((z) => z.top)),
    bottom: Math.max(bar, ...zones.map((z) => z.bottom)),
    left: Math.max(0, ...zones.map((z) => z.left)),
    right: Math.max(0, ...zones.map((z) => z.right)),
  };
}
