import type { Analysis, Face } from "@cutkiller/core";

/** A usable stretch of a shot: the edit takes what it needs from it, once. */
export interface Moment {
  /** "beach@12.50" */
  id: string;
  source: string;
  in: number;
  out: number;
  score: number;
  motion: number;
  luma: number;
  /** A clear face is there most of the time. */
  face: boolean;
  /** A face fills much of the picture. */
  close: boolean;
  /** A photo: it lasts as long as wanted. */
  still: boolean;
  /** How much better it goes with the mood of the song than the others, already in `score`. */
  suits?: number;
  /** How strong a picture it is, for the moment the song hits. */
  power?: number;
  /** Rank of its file: by shooting date when every file has one, else as given. */
  order: number;
}

export interface Rejected {
  source: string;
  reason: "blurry" | "dark" | "shaky" | "too-short";
}

export interface Framed {
  /** The one axis the crop slides on, and its centre there (fraction of the source). */
  axis: "x" | "y";
  centre: number;
  /** Width of the faces against the cell's: a face that fills its cell reads badly. 0 without a face. */
  fill: number;
}

const BLURRY = 0.5;
const DARK = 0.08;
const SHAKY = 0.15;
/** What races is filmed by a camera that whips after it, blurred behind the subject, often at night. */
/** Most of the shots darker than this: they were filmed at night, what is dark is not a mistake. */
const NIGHT = 0.2;
const ACTION = { blurry: 0.2, dark: 0.03, shaky: 0.6 };
/** Starting and stopping the camera shakes the first and last instants of a take. */
const TAKE_EDGE_S = 0.3;
/** Cuts are found to about a twelfth of a second. */
const CUT_EDGE_S = 0.15;
/** Long takes are split in moments of about this length. */
const MOMENT_S = 5;
/** Longest an edit may show a photo. */
const PHOTO_S = 60;
const FACE = { score: 0.75, width: 0.03, close: 0.35 };
const MARGIN = 0.05;

const median = (values: number[]): number =>
  values.length === 0
    ? 0
    : ([...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] as number);

/**
 * Every stretch of the shots worth showing, and the files that have none. `action`: what races is
 * judged as such; `night`: a lot mostly filmed at night is.
 */
export function moments(
  a: Analysis,
  o: { minS: number; action?: boolean; night?: boolean },
): { usable: Moment[]; rejected: Rejected[] } {
  const files = Object.entries(a.sources).filter(([, s]) => s.hasVideo);
  const dated = files.every(([, s]) => s.createdAt !== undefined);
  const ranked = dated
    ? [...files].sort(([, s], [, t]) => ((s.createdAt as string) < (t.createdAt as string) ? -1 : 1))
    : files;
  const light = files.map(([id]) => median((a.shots?.[id]?.samples ?? []).map((s) => s.luma)));
  const dark = o.night && median(light) < NIGHT ? ACTION.dark : DARK;
  const limits = o.action ? ACTION : { blurry: BLURRY, dark, shaky: SHAKY };
  const usable: Moment[] = [];
  const rejected: Rejected[] = [];
  ranked.forEach(([source, probe], order) => {
    const still = probe.still === true;
    const quality = a.shots?.[source];
    const samples = quality?.samples ?? [];
    const reasons: Rejected["reason"][] = [];
    const spans: [number, number][] = [];
    if (still) spans.push([0, PHOTO_S]);
    else if (samples.length === 0) spans.push([0, probe.durationS]);
    else {
      const step = 1 / (quality?.fps ?? 6);
      const edge = probe.durationS > 2 ? TAKE_EDGE_S : 0;
      const cuts = [...(quality?.cuts ?? [])];
      const bounds = [0, ...cuts, probe.durationS];
      for (let i = 0; i + 1 < bounds.length; i++) {
        const from = (bounds[i] as number) + (i === 0 ? edge : CUT_EDGE_S);
        const to = (bounds[i + 1] as number) - (i + 2 === bounds.length ? edge : CUT_EDGE_S);
        let open: number | undefined;
        const close = (at: number) => {
          if (open !== undefined && at > open) spans.push([open, at]);
          open = undefined;
        };
        for (const s of samples) {
          if (s.t + step <= from || s.t >= to) continue;
          const reason =
            s.sharp < limits.blurry
              ? "blurry"
              : s.luma < limits.dark
                ? "dark"
                : s.shake > limits.shaky
                  ? "shaky"
                  : undefined;
          if (reason) {
            reasons.push(reason);
            close(s.t);
          } else open ??= Math.max(from, s.t);
        }
        close(to);
      }
    }
    const before = usable.length;
    for (const [from, to] of spans) {
      if (to - from < o.minS - 1e-6) continue;
      const count = still ? 1 : Math.max(1, Math.floor((to - from) / MOMENT_S));
      for (let i = 0; i < count; i++) {
        const [start, end] = [from + ((to - from) * i) / count, from + ((to - from) * (i + 1)) / count];
        usable.push(rate(a, source, order, still, start, end));
      }
    }
    if (usable.length > before) return;
    const count = (r: Rejected["reason"]) => reasons.filter((x) => x === r).length;
    const worst = (["blurry", "dark", "shaky"] as const).reduce((b, r) => (count(r) > count(b) ? r : b));
    // Mostly good, but in pieces too short to show.
    const good = reasons.length * 2 < samples.length;
    rejected.push({ source, reason: good || count(worst) === 0 ? "too-short" : worst });
  });
  return { usable, rejected };
}

function rate(a: Analysis, source: string, order: number, still: boolean, from: number, to: number): Moment {
  const inside = still
    ? (a.shots?.[source]?.samples ?? [])
    : (a.shots?.[source]?.samples ?? []).filter((s) => s.t >= from - 1e-6 && s.t < to);
  const of = (key: "sharp" | "luma" | "motion" | "shake") => median(inside.map((s) => s[key]));
  const seen = facesDuring(a, source, still, from, to) ?? [];
  const withFace = seen.filter((faces) => faces.length > 0);
  const tallest = median(withFace.map((faces) => Math.max(...faces.map((f) => f.h))));
  const clear = seen.length > 0 && withFace.length * 2 >= seen.length;
  const luma = inside.length > 0 ? of("luma") : 0.5;
  const lit = luma >= 0.2 && luma <= 0.8;
  const sharp = inside.length > 0 ? Math.min(1, of("sharp")) : 1;
  return {
    id: `${source}@${from.toFixed(2)}`,
    source,
    in: from,
    out: to,
    score: sharp + (clear ? 0.5 : 0) + (lit ? 0.3 : 0) - of("shake"),
    motion: of("motion"),
    luma,
    face: clear,
    close: clear && tallest > FACE.close,
    still,
    order,
  };
}

/** The faces that count, sample by sample, from `from` to `to`; undefined when faces were not looked for. */
function facesDuring(
  a: Analysis,
  source: string,
  still: boolean,
  from: number,
  to: number,
): Face[][] | undefined {
  const subjects = a.subjects?.[source];
  if (!subjects) return undefined;
  const step = 1 / subjects.sampleFps;
  return subjects.samples
    .filter((s) => still || (s.t > from - step && s.t < to + step))
    .map((s) => s.faces.filter((f) => f.score >= FACE.score && f.w >= FACE.width));
}

/**
 * Where to crop `m` to fill a cell of that shape (width over height) for `durationS`
 * from its start. With faces: all along, each one is whole, with a little air, or out
 * of the cell, never cut, and at least one is there. Without: what catches the eye.
 * Undefined when no crop does it.
 */
export function frameIn(
  m: Pick<Moment, "source" | "in" | "out" | "still">,
  a: Analysis,
  aspect: number,
  durationS: number,
): Framed | undefined {
  const probe = a.sources[m.source];
  if (!probe?.width || !probe.height) return { axis: "x", centre: 0.5, fill: 0 };
  // The largest crop of that shape is as wide or as high as the source: it slides on one axis only.
  const shape = probe.width / probe.height;
  const slidesX = aspect < shape;
  const size = slidesX ? aspect / shape : shape / aspect;
  const end = m.still ? m.out : Math.min(m.out, m.in + durationS);
  const seen = (facesDuring(a, m.source, m.still, m.in, end) ?? []).filter((faces) => faces.length > 0);
  const framed = (centre: number, fill: number): Framed => ({ axis: slidesX ? "x" : "y", centre, fill });
  const clamp = (centre: number) => Math.min(Math.max(centre, size / 2), 1 - size / 2);

  if (seen.length === 0) {
    const near = (a.shots?.[m.source]?.samples ?? []).filter((s) => m.still || (s.t >= m.in && s.t <= end));
    return framed(clamp(near.length > 0 ? median(near.map((s) => s.focus[slidesX ? 0 : 1])) : 0.5), 0);
  }

  const reach = (f: Face): [number, number] => (slidesX ? [f.x, f.x + f.w] : [f.y, f.y + f.h]);
  const all = seen.flat();
  const middle = (Math.min(...all.map((f) => reach(f)[0])) + Math.max(...all.map((f) => reach(f)[1]))) / 2;
  const air = MARGIN * size;
  let best: { centre: number; shown: number; off: number; widest: number } | undefined;
  for (let i = 0; i <= 200; i++) {
    const centre = size / 2 + ((1 - size) * i) / 200;
    const [low, high] = [centre - size / 2 - 1e-9, centre + size / 2 + 1e-9];
    const whole = (f: Face) => {
      const [from, to] = reach(f);
      return low <= Math.max(0, from - air) && high >= Math.min(1, to + air);
    };
    const out = (f: Face) => reach(f)[1] <= low || reach(f)[0] >= high;
    if (!seen.every((faces) => faces.some(whole) && faces.every((f) => whole(f) || out(f)))) continue;
    const inside = all.filter(whole);
    const shown = inside.reduce((sum, f) => sum + f.w, 0);
    // The faces it keeps, in its middle.
    const kept =
      inside.length === all.length
        ? middle
        : inside.reduce((sum, f) => sum + (reach(f)[0] + reach(f)[1]) / 2, 0) / inside.length;
    const off = Math.abs(centre - clamp(kept));
    if (best && (shown < best.shown - 1e-9 || (shown <= best.shown + 1e-9 && off >= best.off))) continue;
    best = { centre, shown, off, widest: Math.max(...inside.map((f) => f.w)) };
  }
  return best && framed(best.centre, best.widest / (slidesX ? size : 1));
}
