import { type Analysis, clipFrames, type EdlInput, rampOffsets, type SubjectAt } from "@cutkiller/core";
import type { CueSheet } from "./music";
import { frameAt } from "./music";
import type { Moment } from "./shots";
import { checkStoryboard, placements, type Shot, type Storyboard } from "./storyboard";

type Clip = EdlInput["video"][number]["clips"][number];

/** How far from the instant chosen a better one is looked for, and what a second of it costs. */
const SEARCH = { s: 1.2, cost: 0.05 };
/** A ramp reads up to this much further than it lasts. */
const RUN_ON = 1.6;
/** Wider than this, the subject is too cut by the frame to gain from being bigger. */
const WIDEST = 0.8;
/** A shorter shot goes by at its own speed. */
const RAMP_MIN_S = 0.6;
const RUSH = 2.6;
const SLOW = 0.5;
/** From this rate on, half speed still shows a new picture every time. */
const SLOW_FPS = 48;
/** The frame glides after the subject, over about this long, seconds. */
const GLIDE_S = 0.2;
/** A moment whose subject is there less than this share of it is one without. */
const THERE = 0.5;
/** What a shot of nothing but smoke or road loses, against one with its subject. */
const EMPTY = 0.6;

/** The moments worth by what races in them: how big it is, how long it stays. Those of a face are left as they are. */
export function pursued(usable: readonly Moment[], follow: Analysis["follow"], fps: number): Moment[] {
  return usable.map((m) => {
    if (m.face || m.still || !follow?.[m.source]) return m;
    const seen = (follow[m.source] ?? []).filter((s) => s.t >= m.in - 1e-6 && s.t <= m.out);
    if (seen.length < Math.max(1, THERE * (m.out - m.in) * fps))
      return { ...m, score: m.score - EMPTY, power: 0 };
    const size = seen.reduce((sum, s) => sum + Math.min(WIDEST, s.w), 0) / seen.length;
    // Kept from where it comes in to where it goes out.
    const from = Math.max(m.in, (seen[0] as SubjectAt).t - 0.5 / fps);
    const to = Math.min(m.out, (seen.at(-1) as SubjectAt).t + 0.5 / fps);
    return { ...m, in: from, out: to, score: m.score + size, power: Math.max(m.power ?? 0, size) };
  });
}

/** The stretches of each file where the subject has to be known, for a storyboard cut for action. */
export function followSpans(
  board: Storyboard,
  sheet: CueSheet,
  analysis: Analysis,
  usable: readonly Moment[],
): Map<string, [number, number][]> {
  const spans = new Map<string, [number, number][]>();
  for (const p of placements(board, sheet)) {
    const probe = analysis.sources[p.source];
    if (p.frozen || probe?.still || !probe?.hasVideo) continue;
    const length = ((p.to - p.from) / sheet.fps) * RUN_ON;
    const home = usable.find((m) => m.source === p.source && p.in >= m.in - 0.05 && p.in <= m.out);
    const from = Math.max(home?.in ?? 0, p.in - SEARCH.s, 0);
    const to = Math.min(
      probe.durationS,
      Math.max(p.in + length, Math.min(home?.out ?? 0, p.in + SEARCH.s + length)),
    );
    spans.set(p.source, [...(spans.get(p.source) ?? []), [from, to]]);
  }
  for (const [source, all] of spans) {
    const merged: [number, number][] = [];
    for (const [a, b] of all.sort((x, y) => x[0] - y[0])) {
      const last = merged.at(-1);
      if (last && a <= last[1] + 0.5) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    spans.set(
      source,
      merged.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]),
    );
  }
  return spans;
}

/** Every shot moved to the instant where its subject is there, and big, as long as it shows. */
export function bestInstants(
  board: Storyboard,
  sheet: CueSheet,
  analysis: Analysis,
  usable: readonly Moment[],
): Storyboard {
  let best = board;
  for (const p of placements(board, sheet)) {
    const seen = analysis.follow?.[p.source];
    const step = board.steps[p.step];
    if (!seen?.length || !step || p.shot < 0 || p.role === "cover" || p.frozen) continue;
    const length = (p.to - p.from) / sheet.fps;
    const home = usable.find((m) => m.source === p.source && p.in >= m.in - 0.05 && p.in <= m.out);
    if (!home) continue;
    const worth = (at: number) => {
      let sum = 0;
      const every = 1 / 6;
      const n = Math.max(2, Math.round((length * 1.3) / every));
      for (let i = 0; i < n; i++) {
        const near = seen.find((s) => Math.abs(s.t - at - i * every) <= every / 2 + 1e-6);
        sum += near ? Math.min(WIDEST, near.w) : 0;
      }
      return sum / n - SEARCH.cost * Math.abs(at - p.in);
    };
    const tries: number[] = [];
    for (
      let at = Math.max(home.in, p.in - SEARCH.s);
      at <= Math.min(home.out - length, p.in + SEARCH.s);
      at += 0.1
    )
      tries.push(at);
    const ranked = [p.in, ...tries].map((at) => ({ at, worth: worth(at) })).sort((a, b) => b.worth - a.worth);
    for (const { at } of ranked.slice(0, 6)) {
      if (at === p.in) break;
      const moved: Shot = { source: p.source, in: Math.round(at * 1000) / 1000 };
      const next: Storyboard = {
        ...best,
        steps: best.steps.map((s, i) => (i === p.step ? { ...s, shots: s.shots.with(p.shot, moved) } : s)),
      };
      if (checkStoryboard(next, sheet, analysis).some((d) => d.level === "error")) continue;
      best = next;
      break;
    }
  }
  return best;
}

/** Shots of the main track that arrive and leave by a cut rush through both, once the song has hit. */
export function rush(
  main: Clip[],
  sheet: CueSheet,
  analysis: Analysis,
  joined: (frame: number) => boolean,
): void {
  main.forEach((clip, i) => {
    const probe = analysis.sources[clip.source];
    const [before, next] = [main[i - 1], main[i + 1]];
    const end = clip.at + clipFrames(clip, sheet.fps);
    const strong =
      sheet.drop !== undefined
        ? clip.at >= frameAt(sheet, sheet.drop) - 1
        : sheet.sections.some(
            (s) =>
              s.level !== "calm" &&
              clip.at >= frameAt(sheet, s.fromBeat) - 1 &&
              clip.at < frameAt(sheet, s.toBeat),
          );
    if (!strong || clip.freeze || probe?.still || clip.out - clip.in < RAMP_MIN_S) return;
    // Its last picture is held, or goes on elsewhere: it must be the one expected.
    const goesOn = !next || next.freeze || next.source === clip.source;
    const enter = !before || before.source === clip.source || joined(clip.at) ? 1 : RUSH;
    const leave = goesOn || joined(end) ? 1 : RUSH;
    if (enter === 1 && leave === 1) return;
    const hold = (probe?.fps ?? 0) >= SLOW_FPS ? SLOW : 1;
    const ramp = { enter, hold, leave };
    const read = rampOffsets({ in: clip.in, out: clip.out, ramp }, sheet.fps).at(-1) as number;
    if (clip.in + read <= (probe?.durationS ?? 0) - 0.05) clip.ramp = ramp;
  });
}

/** The crop's centre, a key every other frame, that keeps the subject in the middle. Undefined: not seen. */
export function followKeys(
  clip: Pick<Clip, "source" | "in" | "out" | "at" | "ramp">,
  axis: "x" | "y",
  seen: readonly SubjectAt[] | undefined,
  fps: number,
): { frame: number; value: number; ease?: "linear" }[] | undefined {
  const ramp = clip.ramp && { enter: 1, hold: 1, leave: 1, ...clip.ramp };
  const offsets = rampOffsets({ in: clip.in, out: clip.out, ramp }, fps);
  const until = clip.in + (offsets.at(-1) as number);
  const near = (seen ?? []).filter((s) => s.t >= clip.in - 1 && s.t <= until + 1);
  // Lost for half of the shot: a frame that wanders after it would be worse than a still one.
  if (near.filter((s) => s.t >= clip.in && s.t <= until).length < 3 * (until - clip.in)) return undefined;
  const speed = (offsets[1] as number) - (offsets[0] as number);
  /** Where the subject is at a frame, those just outside of the clip included. */
  const raw = (f: number) => {
    const inside = Math.min(Math.max(f, 0), offsets.length - 1);
    const t = clip.in + (offsets[inside] as number) + (f - inside) * (f < 0 ? speed : 1 / fps);
    const k = near.findIndex((s) => s.t >= t);
    if (k <= 0) return (k === 0 ? near[0] : near.at(-1))?.[axis] as number;
    const [a, b] = [near[k - 1] as SubjectAt, near[k] as SubjectAt];
    return a[axis] + ((b[axis] - a[axis]) * (t - a.t)) / Math.max(1e-6, b.t - a.t);
  };
  const sigma = GLIDE_S * fps;
  const reach = Math.ceil(2.5 * sigma);
  const at = (f: number) => {
    let [sum, weights] = [0, 0];
    for (let d = -reach; d <= reach; d++) {
      const k = Math.exp(-0.5 * (d / sigma) ** 2);
      sum += k * raw(f + d);
      weights += k;
    }
    return Math.round((sum / weights) * 1e4) / 1e4;
  };
  const last = offsets.length - 1;
  const frames = [...Array(Math.ceil(last / 2)).keys()].map((i) => 2 * i);
  return [...frames, last].map((f, i) => ({
    frame: clip.at + f,
    value: at(f),
    ...(i > 0 ? { ease: "linear" as const } : {}),
  }));
}
