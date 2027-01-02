/**
 * What a viewer sees at first glance, measured on the delivered picture and never on the
 * plan: light, colours, text over a face, empty areas, framing. The other rules verify that
 * the edit was carried out as intended; an edit carried out to the letter can still show a
 * face in the dark, a caption on a forehead and a third of the screen with nothing in it.
 */
import { CaptionTimeline } from "@cutkiller/captions";
import { clipFrames, type Edl, type Face, type Subjects, tr } from "@cutkiller/core";
import { mediaInput } from "@cutkiller/media";
import type { PresetRegistry } from "@cutkiller/style";
import { streamFrames } from "../decode";
import { type CheckResult, notEvaluated, pass, type Violation } from "../report";
import { renderSubjects } from "./subject";

/** Share of what surrounds a face (down to its chin) that is nearly white, from which it is backlit if dark. */
export const BRIGHT_AROUND = 0.1;
/**
 * Luma the lit parts of a face reach (forehead, nose, cheek: 90th percentile of its box). The
 * highlights and not the average, so that a dark skin in a good light passes. Measured: 0.60 on
 * a well-lit interview, 0.38 on one filmed before a window.
 */
export const FACE_HIGHLIGHT = 0.47;
/** Share of pixels of a pure, saturated colour above which a picture is garish: filmed ones have almost none. */
export const VIVID = 0.3;
/**
 * Height of a band with nothing in it above which the frame looks unfinished. A plain wall over
 * someone's head is usual, a floor of nothing under them is not.
 */
export const EMPTY_BAND = { top: 0.4, bottom: 0.25 };
/** Width of a face, as a share of an upright frame, above which it is cramped. */
export const FACE_WIDTH = 0.7;
/** Share of a caption's box over a face above which it reads as written on it. */
export const ON_FACE = 0.2;

/** Side of the pictures measured: details of a few pixels of the original stay visible. */
const SIDE = 320;

export interface LookSample {
  /** Seconds of the delivered video. */
  t: number;
  vivid: number;
  /** Height of the empty band at the top and at the bottom, 0–1. */
  top: number;
  bottom: number;
  /** The largest face, how bright its lit parts are, and the share of what surrounds it that is nearly white. */
  face?: Face & { highlight: number; around: number };
}

const largest = (faces: Face[]) => faces.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));

/** Measures one picture (rgb24). */
export function lookAt(rgb: Uint8Array, w: number, h: number, faces: Face[] = []): Omit<LookSample, "t"> {
  const luma = new Float32Array(w * h);
  let vivid = 0;
  for (let i = 0; i < w * h; i++) {
    const r = rgb[i * 3] as number;
    const g = rgb[i * 3 + 1] as number;
    const b = rgb[i * 3 + 2] as number;
    const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    luma[i] = y;
    if (Math.max(r, g, b) > 230 && Math.min(r, g, b) < 26) vivid++;
  }
  // A row is empty when next to nothing in it differs from its neighbour: a flat ground, a crushed
  // shadow. Text, a shoulder or a texture is enough to fill it.
  const empty = (y: number) => {
    let edges = 0;
    for (let x = 1; x < w; x++)
      if (Math.abs((luma[y * w + x] as number) - (luma[y * w + x - 1] as number)) > 0.02) edges++;
    return edges < 0.006 * w;
  };
  let top = 0;
  while (top < h && empty(top)) top++;
  let bottom = 0;
  while (bottom < h - top && empty(h - 1 - bottom)) bottom++;
  const out = { vivid: vivid / (w * h), top: top / h, bottom: bottom / h };
  if (faces.length === 0) return out;
  const face = largest(faces);
  const [x0, x1, chin] = [face.x * w, (face.x + face.w) * w, (face.y + face.h) * h];
  const inside: number[] = [];
  let around = 0;
  let bright = 0;
  for (let y = 0; y < Math.min(h, chin); y++)
    for (let x = 0; x < w; x++) {
      const v = luma[y * w + x] as number;
      const column = x >= x0 && x < x1;
      if (column && y >= face.y * h) inside.push(v);
      // The hair over the face is neither the face nor what is behind it.
      else if (!column || y < (face.y - 0.25 * face.h) * h) {
        around++;
        if (v > 0.9) bright++;
      }
    }
  inside.sort((a, b) => a - b);
  return {
    ...out,
    face: {
      ...face,
      highlight: inside[Math.floor(0.9 * inside.length)] ?? 0,
      around: around === 0 ? 0 : bright / around,
    },
  };
}

/** The delivered video, 5 pictures a second, each with its faces. */
export async function lookSamples(video: string, subjects?: Subjects): Promise<LookSample[]> {
  const seen = subjects ?? (await renderSubjects(video));
  const scale = SIDE / Math.max(seen.width, seen.height);
  const w = Math.max(2, Math.round((seen.width * scale) / 2) * 2);
  const h = Math.max(2, Math.round((seen.height * scale) / 2) * 2);
  const out: LookSample[] = [];
  await streamFrames(
    [
      ...mediaInput(video),
      "-map",
      "0:v:0",
      "-vf",
      // Same instants as the face detection (workers/cutkiller_workers/subjects.py).
      `fps=${seen.sampleFps}:start_time=0:round=up,scale=${w}:${h}:flags=area:in_color_matrix=bt709:in_range=tv,format=rgb24`,
      "-f",
      "rawvideo",
      "-",
    ],
    w * h * 3,
    (frame, i) => {
      out.push({ t: i / seen.sampleFps, ...lookAt(frame, w, h, seen.samples[i]?.faces) });
    },
  );
  return out;
}

/** Share of the samples that comply; one violation per stretch of bad ones. */
function judged(
  ruleId: string,
  samples: readonly LookSample[],
  bad: (s: LookSample) => boolean,
  message: (worst: LookSample[], seconds: number) => string,
  fps: number,
  measured: Record<string, unknown>,
): CheckResult {
  const step = samples.length > 1 ? (samples[1] as LookSample).t - (samples[0] as LookSample).t : 0.2;
  const runs: LookSample[][] = [];
  for (const s of samples) {
    if (!bad(s)) continue;
    const last = runs.at(-1);
    if (last && s.t - (last.at(-1) as LookSample).t < 1.5 * step) last.push(s);
    else runs.push([s]);
  }
  // A single sample is a passing frame (a transition, a flash), not something a viewer sees.
  const seen = runs.filter((r) => r.length > 1 || samples.length === 1);
  const count = seen.reduce((n, r) => n + r.length, 0);
  const all = { ...measured, badShare: Math.round((100 * count) / samples.length) / 100 };
  if (count === 0) return pass(ruleId, all);
  const violations: Violation[] = seen.map((r) => ({
    message: message(r, r.length * step),
    frame: Math.round((r[0] as LookSample).t * fps),
  }));
  return { ruleId, status: "fail", score: 1 - count / samples.length, violations, measured: all };
}

const percent = (v: number) => `${Math.round(100 * v)} %`;
const top = (xs: number[]) => (xs.length === 0 ? 0 : Math.round(100 * Math.max(...xs)) / 100);

/** The boxes of the captions on screen at a frame, 0–1. */
function captionBoxes(timeline: CaptionTimeline, frame: number, W: number, H: number) {
  if (timeline.hiddenAt(frame)) return [];
  return timeline.placed
    .filter((p) => frame >= p.caption.fromFrame && frame < p.caption.toFrame)
    .map(({ layout: { box } }) => ({ x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H }));
}

/** From the hairline to the chin: the detector's box starts at mid-forehead. */
const wholeFace = (f: Face) => ({ x: f.x, y: f.y - 0.15 * f.h, w: f.w, h: 1.15 * f.h });

function overlap(a: { x: number; y: number; w: number; h: number }, b: typeof a): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w <= 0 || h <= 0 || a.w * a.h === 0 ? 0 : (w * h) / (a.w * a.h);
}

/** The five rules of the "look" category, from the samples of the delivered video. */
export function judgeLook(
  samples: readonly LookSample[],
  opts: { fps: number; upright: boolean; edl?: Edl; registry?: PresetRegistry },
): CheckResult[] {
  const { fps, edl, registry } = opts;
  if (samples.length === 0)
    return ["light", "colours", "text-on-face", "empty", "framing"].map((r) =>
      notEvaluated(`look.${r}`, tr("no picture", "aucune image")),
    );
  const faces = samples.filter((s) => s.face);
  const noFace = tr("no face in the picture", "aucun visage à l'image");
  const around = (s: LookSample) => s.face?.around ?? 0;
  const results: CheckResult[] = [
    faces.length === 0
      ? notEvaluated("look.light", noFace)
      : judged(
          "look.light",
          faces,
          (s) => around(s) > BRIGHT_AROUND && (s.face?.highlight ?? 1) < FACE_HIGHLIGHT,
          (r, s) =>
            tr(
              `backlit face for ${s.toFixed(1)} s: dark before a background nearly white (${percent(top(r.map(around)))} of what is around it)`,
              `visage à contre-jour pendant ${s.toFixed(1)} s : sombre devant un fond presque blanc (${percent(top(r.map(around)))} de ce qui l'entoure)`,
            ),
          fps,
          { faces: faces.length, brightAround: top(faces.map(around)) },
        ),
    judged(
      "look.colours",
      samples,
      (s) => s.vivid > VIVID,
      (r, s) =>
        tr(
          `garish colours for ${s.toFixed(1)} s (${percent(top(r.map((x) => x.vivid)))} of the picture in pure colours)`,
          `couleurs criardes pendant ${s.toFixed(1)} s (${percent(top(r.map((x) => x.vivid)))} de l'image en couleurs pures)`,
        ),
      fps,
      { vivid: top(samples.map((s) => s.vivid)) },
    ),
  ];
  if (!edl || !registry || edl.captions.length === 0)
    results.push(notEvaluated("look.text-on-face", tr("no captions", "aucun sous-titre")));
  else {
    const timeline = new CaptionTimeline(edl, registry);
    const { width: W, height: H } = edl.output;
    const written = faces.flatMap((s) => {
      const boxes = captionBoxes(timeline, Math.round(s.t * fps), W, H);
      return boxes.length === 0 ? [] : [{ s, boxes }];
    });
    const on = new Set(
      written
        .filter(({ s, boxes }) => boxes.some((b) => overlap(b, wholeFace(s.face as Face)) > ON_FACE))
        .map(({ s }) => s),
    );
    results.push(
      written.length === 0
        ? notEvaluated("look.text-on-face", noFace)
        : judged(
            "look.text-on-face",
            written.map(({ s }) => s),
            (s) => on.has(s),
            (_, s) =>
              tr(
                `caption on a face for ${s.toFixed(1)} s`,
                `sous-titre sur un visage pendant ${s.toFixed(1)} s`,
              ),
            fps,
            { captioned: written.length },
          ),
    );
  }
  /** Under a picture that stands in a window over itself, the blur is meant: only what is emptier than it counts. */
  const ground = (s: LookSample) => {
    const f = Math.round(s.t * fps);
    const shot = edl?.video[0]?.clips.find((c) => f >= c.at && f < c.at + clipFrames(c, fps));
    return shot?.surround && shot.box ? 1 - shot.box.y - shot.box.h + 0.02 : 0;
  };
  const low = (s: LookSample) => Math.max(EMPTY_BAND.bottom, ground(s));
  /** The band furthest over its limit (1 = at the limit). */
  const over = (s: LookSample) => Math.max(s.top / EMPTY_BAND.top, s.bottom / low(s));
  results.push(
    judged(
      "look.empty",
      samples,
      (s) => over(s) > 1,
      (r, s) => {
        const worst = r.reduce((a, b) => (over(a) >= over(b) ? a : b));
        const atFoot = worst.bottom / low(worst) >= worst.top / EMPTY_BAND.top;
        const height = percent(atFoot ? worst.bottom : worst.top);
        return tr(
          `${atFoot ? "bottom" : "top"} of the frame empty for ${s.toFixed(1)} s (${height} of its height)`,
          `${atFoot ? "bas" : "haut"} de l'image vide pendant ${s.toFixed(1)} s (${height} de la hauteur)`,
        );
      },
      fps,
      { top: top(samples.map((s) => s.top)), bottom: top(samples.map((s) => s.bottom)) },
    ),
    !opts.upright || faces.length === 0
      ? notEvaluated("look.framing", faces.length === 0 ? noFace : tr("wide frame", "image horizontale"))
      : judged(
          "look.framing",
          faces,
          (s) => (s.face?.w ?? 0) > FACE_WIDTH,
          (r, s) =>
            tr(
              `cramped face for ${s.toFixed(1)} s (${percent(top(r.map((x) => x.face?.w ?? 0)))} of the width)`,
              `visage trop serré pendant ${s.toFixed(1)} s (${percent(top(r.map((x) => x.face?.w ?? 0)))} de la largeur)`,
            ),
          fps,
          { faceWidth: top(faces.map((s) => s.face?.w ?? 0)) },
        ),
  );
  return results;
}

export async function checkLook(
  video: string,
  edl: Edl | undefined,
  registry: PresetRegistry,
): Promise<CheckResult[]> {
  const subjects = await renderSubjects(video);
  return judgeLook(await lookSamples(video, subjects), {
    fps: edl?.output.fps ?? 30,
    upright: subjects.height > subjects.width,
    ...(edl ? { edl, registry } : {}),
  });
}
