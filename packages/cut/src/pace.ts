import {
  clipFrames,
  type Diagnostic,
  type Edl,
  type EdlInput,
  EdlSchema,
  framesToSeconds,
  type Pass,
  type PassContext,
  profileAt,
  sortedClips,
  styleAt,
  tr,
  type VideoClip,
  type Word,
} from "@cutkiller/core";
import { timelineBeats } from "./beats";
import { zoomSplits } from "./plan";
import { stored } from "./stored";

type ClipInput = EdlInput["video"][number]["clips"][number];
/** A kept stretch of a clip, in frames from its start. */
type Span = [from: number, to: number];

/**
 * Passe « pace » : dans les passages qui coupent plus vite (`styles.<nom>.montage`), les pauses
 * sont resserrées et les plans longs refaits en cadrages alternés. Le reste de la vidéo ne bouge
 * pas. Les temps d'un passage sont ceux du montage sans lui : sa fin suit ce qui est retiré.
 */
export const pacePass: Pass = {
  id: "pace",
  run(edl: Edl, ctx: PassContext) {
    const main = edl.video[0];
    const faster = (frame: number) => {
      const name = styleAt(edl, frame);
      return name === undefined ? undefined : ctx.profile.styles[name]?.montage;
    };
    if (!main || !edl.passages?.some((p) => faster(p.fromFrame)?.maxStaticShotS !== undefined))
      return { edl, diagnostics: [] as Diagnostic[] };
    const fps = edl.output.fps;
    // On music the cuts are on the beat: a pause taken out would move all those after it.
    const beats = timelineBeats(edl, ctx.analysis);
    const clips: ClipInput[] = [];
    const removed: Span[] = [];
    let at = 0;
    let framings = 0;
    let cuts = 0;
    let last: ClipInput | undefined;

    for (const clip of sortedClips(main.clips)) {
      const length = clipFrames(clip, fps);
      const words = (clip.why?.wordIds ?? []).flatMap((id) => {
        const w = ctx.analysis.transcripts?.[clip.source]?.words[id];
        return w ? [{ id, ...w }] : [];
      });
      const frameOf = (s: number) => Math.round((s - clip.in) * fps);
      // The stretches kept: what is left once the long pauses of the passages are out.
      const untouched = edl.sources[clip.source]?.still === true || clip.ramp !== undefined;
      const tighten = !untouched && beats.length === 0 && words.length > 0;
      // The margins the video's cut left before its first word and after its last one.
      const margins = (frame: number) => {
        const [lo, hi] = faster(frame)?.wordMarginMs ?? [];
        return lo === undefined || hi === undefined ? undefined : (lo + hi) / 2000;
      };
      let [start, stop] = [0, length];
      if (tighten) {
        const before = margins(clip.at);
        const after = margins(clip.at + length - 1);
        // Where the sound leads the picture (an L-cut), the head is left as it is.
        if (before !== undefined && !clip.audioSplitFrames)
          start = Math.max(0, frameOf((words[0] as Word).start - before));
        if (after !== undefined) stop = Math.min(length, frameOf((words.at(-1) as Word).end + after));
        if (start > 0) removed.push([clip.at, clip.at + start]);
        if (stop < length) removed.push([clip.at + stop, clip.at + length]);
      }
      const spans: (Span & { silence?: number })[] = [[start, stop]];
      if (tighten)
        for (let k = 1; k < words.length; k++) {
          const [a, b] = [words[k - 1] as Word, words[k] as Word];
          const style = faster(clip.at + frameOf(a.end));
          if (style?.maxSilenceMs === undefined || (b.start - a.end) * 1000 <= style.maxSilenceMs) continue;
          const [lo, hi] = style.wordMarginMs ?? ctx.profile.montage.wordMarginMs;
          const margin = (lo + hi) / 2000;
          const [out, back] = [frameOf(a.end + margin), frameOf(b.start - margin)];
          const span = spans.at(-1) as Span;
          if (back - out < 2 || out <= span[0] || back >= stop) continue;
          span[1] = out;
          spans.push(Object.assign([back, stop] as Span, { silence: b.start - a.end }));
          removed.push([clip.at + out, clip.at + back]);
        }

      const pieces: { from: number; to: number; silence?: number; split: boolean }[] = [];
      let pos = at;
      for (const span of spans) {
        const [from, to] = span;
        const frame = clip.at + from;
        const splits =
          !untouched && faster(frame)?.maxStaticShotS !== undefined
            ? zoomSplits(to - from, pos, beats, profileAt(ctx.profile, edl, frame), fps, (lo, hi, ideal) =>
                pauseNear(words, (s) => frameOf(s) - from, lo, hi, ideal),
              )
            : [];
        const bounds = [from, ...splits.map((s) => from + s), to];
        for (let j = 0; j < bounds.length - 1; j++)
          pieces.push({
            from: bounds[j] as number,
            to: bounds[j + 1] as number,
            ...(j === 0 && span.silence !== undefined ? { silence: span.silence } : {}),
            split: j > 0,
          });
        cuts += splits.length;
        pos += to - from;
      }

      for (const [j, p] of pieces.entries()) {
        const frames = p.to - p.from;
        const style = faster(clip.at + p.from);
        let scale = clip.transform.scale;
        const whole = pieces.length === 1 && p.from === 0 && p.to === length;
        // Every cut made here changes the picture: wide, then tight at a level not just used.
        const same = last?.source === clip.source && (last?.transform?.scale ?? 1) === scale;
        if (style?.zoomCutLevels && last && (j > 0 || same)) {
          const levels = style.zoomCutLevels;
          scale = (last.transform?.scale ?? 1) > 1 ? 1 : (levels[framings++ % levels.length] as number);
        }
        const inS = clip.in + p.from / fps;
        const outS = clip.in + p.to / fps;
        const said = words.filter((w) => w.end > inS && w.start < outS).map((w) => w.id);
        const piece: ClipInput = whole
          ? { ...clip, at }
          : {
              ...clip,
              id: pieces.length > 1 ? `${clip.id}-p${j + 1}` : clip.id,
              ...stored(inS, outS, frames, fps),
              at,
              transform: { ...clip.transform, scale },
              why: {
                ...clip.why,
                kind: p.split ? "zoom-cut" : (clip.why?.kind ?? "speech"),
                ...(words.length > 0 ? { wordIds: said } : {}),
                ...(p.silence === undefined
                  ? {}
                  : {
                      note: tr(
                        `cut before: silence of ${Math.round(p.silence * 1000)} ms`,
                        `coupé avant : silence de ${Math.round(p.silence * 1000)} ms`,
                      ),
                    }),
              },
              ...(j > 0 ? { audioSplitFrames: undefined } : {}),
            };
        clips.push(piece);
        last = piece;
        at += frames;
      }
    }

    // What came after each pause taken out moves earlier, the ends of the passages too.
    const moved = (f: number) =>
      f - removed.reduce((total, [a, b]) => total + Math.max(0, Math.min(f, b) - a), 0);
    const passages = edl.passages.map((p) => ({
      ...p,
      fromFrame: moved(p.fromFrame),
      toFrame: moved(p.toFrame),
    }));
    const totalS = framesToSeconds(at, fps);
    const audio = edl.audio.map((track) => ({
      ...track,
      clips: track.clips
        .filter((c) => c.at < at)
        .map((c) => ({ ...c, out: Math.min(c.out, c.in + totalS - framesToSeconds(c.at, fps)) })),
    }));
    const taken = removed.reduce((total, [a, b]) => total + b - a, 0) / fps;
    const pauses = removed.length;
    return {
      edl: EdlSchema.parse({
        ...edl,
        passages,
        video: [{ ...main, clips: clips as VideoClip[] }, ...edl.video.slice(1)],
        audio,
      }),
      diagnostics: [
        {
          level: "info" as const,
          code: "pace.summary",
          message: tr(
            `faster passages: ${pauses} pause(s) tightened (${taken.toFixed(1)} s), ${cuts} cut(s) added`,
            `passages plus vifs : ${pauses} pause(s) resserrée(s) (${taken.toFixed(1)} s), ${cuts} coupe(s) ajoutée(s)`,
          ),
        },
      ],
    };
  },
};

/** The pause between words nearest to `ideal` within [lo, hi], in frames of the stretch. */
function pauseNear(
  words: readonly Word[],
  frameOf: (s: number) => number,
  lo: number,
  hi: number,
  ideal: number,
): number | undefined {
  const spots = words
    .slice(1)
    .map((b, k) => frameOf(((words[k] as Word).end + b.start) / 2))
    .filter((f) => f >= lo && f <= hi);
  return spots.sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0];
}
