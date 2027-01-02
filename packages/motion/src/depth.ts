/**
 * Titles set in the depth of the shot: which of their words stand behind the person, and the
 * pictures of the rushes the person is cut out of.
 */
import { createHash } from "node:crypto";
import { clipEnd, type Edl, type Graphic, motionText, sortedClips, type VideoClip } from "@cutkiller/core";

export type DepthGraphic = Extract<Graphic, { type: "title" | "motion" }>;

export interface DepthWord {
  text: string;
  /** Frame it comes in. */
  fromFrame: number;
  /** A quantity, which counts up to this value. */
  count?: number | undefined;
}
export interface DepthLine {
  words: DepthWord[];
  text: string;
}

/** Longest lines, in letters: past that they would be too small beside a person. */
const HERO_MAX = 14;
const LINE_MAX = 26;
/** A view that moves around the person: how much nearer they come, and how far they go sideways (of the width). */
export const CAMERA = { near: 0.07, side: 0.03 };
/** Words of one line follow each other this closely (s), when only the line has its cue. */
const STEP_S = 0.07;

export const isDepthGraphic = (g: Graphic): g is DepthGraphic =>
  g.type === "title" || (g.type === "motion" && g.content.model === "headline");

/**
 * What a title says on each of its three planes: `hero` behind the person, `lead` above it, said
 * before, `tail` in front, said after. Undefined when nothing stands out, or a line is too long.
 */
export function depthLines(
  g: DepthGraphic,
  fps: number,
): { lead?: DepthLine; hero: DepthLine; tail?: DepthLine } | undefined {
  const line = (words: DepthWord[]): DepthLine | undefined =>
    words.length > 0 ? { words, text: words.map((w) => w.text).join(" ") } : undefined;
  let rows: DepthWord[][];
  let strong: number;
  if (g.type === "title") {
    rows = g.lines.map((l) => l.words);
    strong = g.lines.findIndex((l) => l.accent);
  } else {
    const c = g.content;
    if (c.model !== "headline") return undefined;
    const at = (text: string, from: number) =>
      text
        .split(/\s+/)
        .filter(Boolean)
        .map((t, i) => ({ text: t, fromFrame: Math.round(from + i * STEP_S * fps) }));
    rows = c.lines.map((l, i) => at(l.text, g.cues[i] ?? g.fromFrame));
    strong = Math.max(
      0,
      c.lines.findIndex((l) => l.voice === "accent"),
    );
    if (c.kicker && strong === 0) {
      rows.unshift(at(c.kicker, g.fromFrame));
      strong = 1;
    }
  }
  // Too long to stand large: its first words do, the others go on in front.
  const said = rows[strong] ?? [];
  let n = said.length;
  while (n > 1 && (line(said.slice(0, n))?.text.length ?? 0) > HERO_MAX) n--;
  const hero = line(said.slice(0, n));
  const lead = line(rows.slice(0, Math.max(0, strong)).flat());
  const tail = line([...said.slice(n), ...rows.slice(strong + 1).flat()]);
  if (!hero || hero.text.length > HERO_MAX) return undefined;
  if ((lead?.text.length ?? 0) > LINE_MAX || (tail?.text.length ?? 0) > LINE_MAX) return undefined;
  return { hero, ...(lead && { lead }), ...(tail && { tail }) };
}

/**
 * How much nearer the person has come when the line in front of them arrives, in a view that moves
 * around them. Growing from the foot of the frame lifts their chin: that is when it is the lowest.
 */
export function nearAtTail(g: DepthGraphic, fps: number): number {
  const said = depthLines(g, fps)?.tail?.words[0]?.fromFrame ?? g.toFrame;
  const p = Math.min(1, Math.max(0, (said - g.fromFrame) / Math.max(1, g.toFrame - g.fromFrame)));
  return CAMERA.near * p * p * (3 - 2 * p);
}

/** What an animation writes on screen: of a headline in depth, its lines without the small one. */
export function writtenBy(g: Extract<Graphic, { type: "motion" }>): string[] {
  const lines = g.depth ? depthLines(g, 1) : undefined;
  if (!lines) return motionText(g.content);
  return [lines.lead, lines.hero, lines.tail].flatMap((l) => (l ? [l.text] : []));
}

export interface DepthSpan {
  clip: VideoClip;
  /** Frames of the edit it lasts, from `from`. */
  from: number;
  frames: number;
  /** Time of its first picture in the rush (s). */
  start: number;
}

/** The shots of the main track from one frame to another; undefined when they do not fill it. */
type TitleLine = Extract<Graphic, { type: "title" }>["lines"][number];
/** A small line holds this many letters before the next one starts. */
const SMALL_LINE = 26;

/**
 * The lines of a title set beside a person: one strong line, the last of those that matter, the
 * others small around it, together when they are short.
 */
export function asideLines(lines: readonly TitleLine[]): TitleLine[] {
  const strong = lines.findLastIndex((l) => l.accent);
  if (strong < 0) return [...lines];
  const small = (some: readonly TitleLine[]) =>
    some.reduce<TitleLine[]>((rows, l) => {
      const last = rows.at(-1);
      const words = [...(last?.words ?? []), ...l.words];
      if (last && words.map((w) => w.text).join(" ").length <= SMALL_LINE)
        rows[rows.length - 1] = { accent: false, words };
      else rows.push({ accent: false, words: l.words });
      return rows;
    }, []);
  return [...small(lines.slice(0, strong)), lines[strong] as TitleLine, ...small(lines.slice(strong + 1))];
}

export function depthSpans(edl: Edl, from: number, to: number): DepthSpan[] | undefined {
  const { fps } = edl.output;
  const spans: DepthSpan[] = [];
  let f = from;
  for (const clip of sortedClips(edl.video[0]?.clips ?? [])) {
    const end = Math.min(to, clipEnd(clip, fps));
    if (f >= to || end <= f) continue;
    if (clip.at > f || (clip.box && !clip.surround)) return undefined;
    const start = clip.in + (clip.freeze ? 0 : (f - clip.at) / fps);
    spans.push({ clip, from: f, frames: end - f, start });
    f = end;
  }
  return f >= to && spans.length > 0 ? spans : undefined;
}

/** Name of the matte of these frames: another cut, rush or speed has another one. */
export function matteName(edl: Edl, from: number, to: number): string | undefined {
  const spans = depthSpans(edl, from, to);
  if (!spans) return undefined;
  const what = spans.map((s) => [
    edl.sources[s.clip.source]?.path,
    s.start.toFixed(4),
    s.frames,
    s.clip.freeze ? 1 : 0,
  ]);
  const key = createHash("sha256")
    .update(JSON.stringify([1, edl.output.fps, what]))
    .digest("hex");
  return `${key.slice(0, 16)}.mkv`;
}
