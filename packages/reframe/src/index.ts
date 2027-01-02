import {
  type Box,
  cleanScale,
  clipFrames,
  clipRect,
  cubicBezierAt,
  type Diagnostic,
  type Ease,
  EaseSchema,
  type Edl,
  EdlSchema,
  NAMED_EASES,
  type Pass,
  type PassContext,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { planCamera, subjectTrack } from "./plan";

export { type CameraKey, type CameraSettings, planCamera, subjectTrack } from "./plan";
export { screenZoomPass } from "./screen";

/**
 * Peak of |d²y/dx²| of an easing curve over [0, 1]: a move of D pixels over T frames
 * accelerates at most peak·D/T² px/frame². Infinite for curves that are not
 * cubic-béziers (springs, holds): those cannot be bounded this way.
 */
export function easePeakAcceleration(ease: Ease): number {
  const bezier =
    typeof ease === "string" && ease !== "hold"
      ? NAMED_EASES[ease]
      : typeof ease === "object" && "cubicBezier" in ease
        ? ease.cubicBezier
        : undefined;
  if (!bezier) return Number.POSITIVE_INFINITY;
  const n = 1000;
  const y = (i: number) => cubicBezierAt(bezier, i / n);
  let peak = 0;
  for (let i = 1; i < n; i++) peak = Math.max(peak, Math.abs(y(i + 1) - 2 * y(i) + y(i - 1)) * n * n);
  return peak;
}

/**
 * Rushes that keep a black line along an edge (`darkEdge`) are framed just inside it: a full-frame
 * shot of them is never wider than that.
 */
export const cleanEdgesPass: Pass = {
  id: "clean-edges",
  run(edl: Edl, ctx) {
    const inside = (clip: VideoClip): VideoClip => {
      const scale = cleanScale(ctx.analysis.sources[clip.source]?.darkEdge);
      if (clip.fit !== "cover" || clip.transform.scale >= scale) return clip;
      return { ...clip, transform: { ...clip.transform, scale } };
    };
    const video = edl.video.map((t) => ({ ...t, clips: t.clips.map(inside) }));
    return { edl: { ...edl, video }, diagnostics: [] };
  },
};

/** Window of a face filmed too close: its top, its largest and smallest heights, what is kept over the captions. */
const WINDOW = { top: 0.09, most: 0.62, least: 0.45, overCaptions: 0.035 };

/** Left out on each side of the rush, of its width. */
const RUSH_EDGE = 0.025;

/**
 * Rushes whose face would fill a tall frame, and the window their picture stands in instead: as
 * wide as the frame, over the captions. One per rush: the framing does not change at each cut.
 */
function windows(edl: Edl, ctx: PassContext): Map<string, Box> {
  const out = new Map<string, Box>();
  const { width: W, height: H } = edl.output;
  const { tightFace } = ctx.profile.reframe;
  if (W >= H || edl.meta.kind === "music-montage") return out;
  const { placement } = ctx.profile.captions;
  const under = placement.anchor === "center" ? placement.y : 1;
  const h = Math.min(WINDOW.most, under - WINDOW.overCaptions - WINDOW.top);
  if (h < WINDOW.least) return out;
  const clips = (edl.video[0]?.clips ?? []).filter((c) => c.why?.kind !== "broll");
  for (const id of new Set(clips.map((c) => c.source))) {
    const source = edl.sources[id];
    if (!source?.width || !source.height || source.still) continue;
    const kept = clips.filter((c) => c.source === id);
    const faces = (ctx.analysis.subjects?.[id]?.samples ?? [])
      .filter((s) => s.faces.length > 0 && kept.some((c) => s.t >= c.in && s.t <= c.out))
      .map((s) => Math.max(...s.faces.map((f) => f.w)))
      .sort((a, b) => a - b);
    const wide = faces[Math.floor(faces.length / 2)];
    // Width of the crops, as fractions of the rush: filling the frame, and in the window.
    const full = (source.height * W) / H / source.width;
    if (wide === undefined || full >= 1 || full / h > 1 || wide / full <= tightFace) continue;
    out.set(id, { x: 0, y: WINDOW.top, w: 1, h: Math.round(h * 1000) / 1000 });
  }
  return out;
}

/**
 * Passe « reframe » : quand le rush n'a pas le format de sortie (16:9 → 9:16), le
 * cadre de chaque plan suit le visage du sujet comme une caméra posée — immobile
 * tant que le sujet reste dans la zone morte, glissement en douceur sinon — et se
 * recale librement à chaque coupe.
 */
export const reframePass: Pass = {
  id: "reframe",
  run(edl: Edl, ctx) {
    const cfg = ctx.profile.reframe;
    const diagnostics: Diagnostic[] = [];
    if (!cfg.enabled) return { edl, diagnostics };
    const { fps } = edl.output;
    const framed = windows(edl, ctx);
    const ease = EaseSchema.parse(cfg.ease) as Ease;
    // Moves are slowed down until their acceleration stays under the QA bound
    // (with a margin for key frames rounded to whole frames).
    const peak = easePeakAcceleration(ease);
    const accel = 0.85 * ctx.profile.reframe.maxAccelPx;
    let reframed = 0;
    let moves = 0;
    const video = edl.video.map((track, t) => ({
      ...track,
      clips: track.clips.map((clip): VideoClip => {
        // Overlays keep their framing, except B-roll cutaways: full-frame shots whose
        // subject the 9:16 crop follows like the speaker's.
        if (t > 0 && clip.why?.kind !== "broll") return clip;
        const source = edl.sources[clip.source];
        const subjects = ctx.analysis.subjects?.[clip.source];
        if (!source?.width || !source.height || !subjects || source.still || clip.fit !== "cover")
          return clip;
        const box = clip.box ?? (t === 0 && clip.why?.kind !== "broll" ? framed.get(clip.source) : undefined);
        const { w: W, h: H } = clipRect(edl, { ...clip, box });
        const srcAspect = source.width / source.height;
        if (Math.abs(srcAspect - W / H) / (W / H) < 0.05) return clip;
        const axis = srcAspect > W / H ? "x" : "y";
        // Crop size along the axis, as a fraction of the source.
        const ch = Math.min(source.height, (source.width * H) / W) / clip.transform.scale;
        const crop = axis === "x" ? (ch * W) / H / source.width : ch / source.height;
        const frames = clipFrames(clip, fps);
        const duration = frames / fps;
        // Output pixels per unit of source fraction along the axis.
        const pxPerUnit = (axis === "x" ? W : H) / crop;
        const camera = planCamera(subjectTrack(subjects, axis, clip.in, clip.out), crop, duration, {
          ...cfg,
          minMoveS: (distance) => Math.sqrt((peak * distance * pxPerUnit) / accel) / fps,
        });
        if (!camera) return clip;
        reframed++;
        moves += Math.max(0, camera.length - 1) / 2;
        // A window shows more of the rush, but not its very edge: a frame, a stand, a lamp.
        const keep = !clip.box && box && crop < 1 - 2 * RUSH_EDGE ? crop / 2 + RUSH_EDGE : 0;
        const keys: NonNullable<VideoClip["reframe"]>["keys"] = [];
        for (const k of camera) {
          const frame = clip.at + Math.min(frames, Math.round(k.t * fps));
          const value = Math.round(Math.min(1 - keep, Math.max(keep, k.value)) * 1e4) / 1e4;
          const last = keys.at(-1);
          if (last && frame <= last.frame) continue;
          keys.push(keys.length === 0 ? { frame, value } : { frame, value, ease });
        }
        return {
          ...clip,
          ...(!clip.box && box && { box, surround: "blur" as const }),
          transform: { ...clip.transform, x: 0, y: 0 },
          reframe: { axis, keys, why: { kind: "subject", note: `visage suivi, ${keys.length} clé(s)` } },
        };
      }),
    }));
    diagnostics.push({
      level: "info",
      code: "reframe.summary",
      message: tr(
        `${reframed} shot(s) reframed on the face, ${Math.round(moves)} camera move(s)`,
        `${reframed} plan(s) recadré(s) sur le visage, ${Math.round(moves)} mouvement(s) de caméra`,
      ),
    });
    if (framed.size > 0)
      diagnostics.push({
        level: "info",
        code: "reframe.window",
        message: tr(
          `${framed.size} rush(es) with a face too close for a tall frame: shown in a window, over themselves out of focus`,
          `${framed.size} rush(s) au visage trop près pour le vertical : montrés dans une fenêtre, sur leur propre image floue`,
        ),
      });
    return { edl: EdlSchema.parse({ ...edl, video }), diagnostics };
  },
};
