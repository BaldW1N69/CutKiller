import { timelineWords } from "@cutkiller/captions";
import {
  clipEnd,
  counterLandS,
  type Diagnostic,
  type Duck,
  type Edl,
  type EdlInput,
  EdlSchema,
  edlDurationFrames,
  type Pass,
  type PassContext,
  peakFrame,
  soundFamily,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { TransitionParamsSchema } from "@cutkiller/motion";
import { SfxParamsSchema, sfxTiming } from "./sfx";

type AudioClipInput = EdlInput["audio"] extends (infer T)[] | undefined
  ? T extends { clips: (infer C)[] }
    ? C
    : never
  : never;

/** Speech on the timeline, in frames: words of the edit, pauses shorter than `gap` merged. */
export function speechRegions(edl: Edl, ctx: PassContext, gapFrames: number): [number, number][] {
  const regions: [number, number][] = [];
  for (const w of timelineWords(edl, ctx.analysis.transcripts)) {
    if (!/[\p{L}\p{N}]/u.test(w.text)) continue;
    const last = regions.at(-1);
    if (last && w.fromFrame - last[1] <= gapFrames) last[1] = Math.max(last[1], w.toFrame);
    else regions.push([w.fromFrame, w.toFrame]);
  }
  return regions;
}

/** A sound effect whose hit lands exactly on `syncFrame` (the sound is trimmed rather than shifted). */
function sfxClip(
  id: string,
  ref: string,
  ctx: PassContext,
  syncFrame: number,
  syncTo: string,
  fps: number,
  total: number,
  gainDb: number,
): AudioClipInput | undefined {
  const preset = ctx.presets?.resolve(ref);
  if (!preset) return undefined;
  const { hitS, lengthS } = sfxTiming(SfxParamsSchema.parse(preset.params));
  const at = Math.max(0, Math.ceil(syncFrame - hitS * fps - 1e-9));
  const inS = hitS - (syncFrame - at) / fps;
  const outS = Math.min(lengthS, inS + (total - at) / fps);
  if (inS < 0 || outS - inS < 1 / fps) return undefined;
  return {
    id,
    asset: `${preset.name}@${preset.version}`,
    in: Math.round(inS * 1e6) / 1e6,
    out: Math.round(outS * 1e6) / 1e6,
    at,
    gainDb,
    syncTo,
    why: { kind: "sfx", note: `impact sur la frame ${syncFrame}` },
  };
}

/** Dialogue loudness the profiles' effect gains are written for. */
const SFX_VOICE_LUFS = -20;

/** Song-led edits: soft air under the music, never on a mosaic's cells nor in a burst. */
const MONTAGE_AIRS = ["air-short@1", "air-reverse@1", "air-quick@1"];
/**
 * A breath at the usual level is as loud as a song at this one (dB); it follows the song from there,
 * within limits: a fixed level was lost under a guitar and stood out of the strings.
 */
const MONTAGE_AIR = { songDb: -20.5, min: -8, max: 5 };

/** What slides over the picture, and the hit of the song: one breath each, landing on the beat. */
function montageEvents(edl: Edl, refs: readonly string[]): SoundEvent[] {
  const main = edl.video[0]?.clips ?? [];
  const landings = new Set(
    edl.video.find((t) => t.id === "cover")?.clips.map((c) => clipEnd(c, edl.output.fps)),
  );
  const bursts = (c: VideoClip | undefined) => c?.why?.kind === "montage-burst";
  return main
    .filter((c, i) => landings.has(c.at) || (bursts(c) && !bursts(main[i - 1])))
    .map((c, i) => ({ ref: refs[i % refs.length] as string, frame: c.at, syncTo: `cut:${c.id}` }));
}

/** What a breath gains or loses to stay under the song without being lost in it. */
function airGain(edl: Edl, ctx: PassContext, frame: number): number {
  const song = edl.audio.find((t) => t.id === "music")?.clips[0];
  const at = (song?.in ?? 0) + frame / edl.output.fps - 0.2;
  const parts = song?.source ? ctx.analysis.beats?.[song.source]?.sections : undefined;
  const loud = parts?.find((p) => at >= p.start && at < p.end)?.loudnessDb;
  if (loud === undefined) return -6;
  const gain = loud + (song?.gainDb ?? 0) - MONTAGE_AIR.songDb;
  return Math.round(Math.min(MONTAGE_AIR.max, Math.max(MONTAGE_AIR.min, gain)));
}

interface SoundEvent {
  ref: string;
  frame: number;
  syncTo: string;
  /** First or second sound of a `motion` graphic. */
  motion?: "entry" | "peak";
}

/** Seconds at both ends of an edit where a sound carries the hook, or the last words. */
const HOOK_S = 3;
const ENDING_S = 6;

/**
 * The moments worth a sound, `most` of them, `apart` frames from each other: what tells something
 * (an animation, a title, a figure, a new section), first of all in the hook and at the end; then
 * the moves of the picture. Sounds that land together (a riser and its impact) are one moment.
 */
export function strongMoments(
  events: readonly SoundEvent[],
  { most, apart, last, fps }: { most: number; apart: number; last: number; fps: number },
): SoundEvent[] {
  const weight = (e: SoundEvent) => {
    const kind = e.syncTo.split(":")[0];
    const tells = kind === "graphic" ? 4 : kind === "cut" ? 3 : kind === "transition" ? 2 : 0;
    const end = e.frame <= HOOK_S * fps || e.frame >= last - ENDING_S * fps;
    return (e.motion === "peak" ? 1 : tells) + (end ? 2 : 0);
  };
  const kept: number[] = [];
  for (const e of [...events].sort((x, y) => weight(y) - weight(x) || x.frame - y.frame)) {
    if (kept.length >= most) break;
    if (kept.every((f) => Math.abs(f - e.frame) >= Math.max(1, apart))) kept.push(e.frame);
  }
  return events.filter((e) => kept.includes(e.frame));
}

/**
 * Passe « audio » :
 * - cibles de mixage dans l'EDL (loudness intégrée, true peak, niveau de la musique sous la voix) ;
 * - ducking de chaque musique sous la parole, rampes douces, pauses courtes fusionnées ;
 * - effets sonores procéduraux calés à l'impact sur les transitions et les punch-ins.
 */
export const audioPass: Pass = {
  id: "audio",
  run(edl: Edl, ctx: PassContext) {
    const a = ctx.profile.audio;
    const fps = edl.output.fps;
    const total = edlDurationFrames(edl);
    const diagnostics: Diagnostic[] = [];
    const output = {
      ...edl.output,
      audio: {
        ...edl.output.audio,
        targetLufs: a.integratedLufs,
        truePeakDbtp: a.renderTruePeakDbtp,
        musicBedLu: a.musicBedLu,
        sfxVoiceLufs: SFX_VOICE_LUFS,
        voiceCompression: a.voiceCompression,
        voiceCleanup: a.voiceCleanup,
      },
    };

    const balanced = balanceDialogue(edl, ctx);
    for (const [source, g] of balanced)
      diagnostics.push({
        level: "info",
        code: "audio.dialogue-balance",
        message: tr(
          `dialogue of « ${source} » ${g > 0 ? "+" : ""}${g.toFixed(1)} dB to match the other rushes`,
          `dialogue de « ${source} » ${g > 0 ? "+" : ""}${g.toFixed(1)} dB pour égaler les autres rushes`,
        ),
      });
    const video = edl.video.map((track, t) =>
      t === 0
        ? {
            ...track,
            clips: track.clips.map((c) =>
              balanced.has(c.source) && c.gainDb === 0
                ? { ...c, gainDb: balanced.get(c.source) as number }
                : c,
            ),
          }
        : track,
    );

    // Ducking: every source clip of the audio tracks (music) goes down under speech.
    const regions = speechRegions(edl, ctx, Math.round((a.duck.mergeGapMs / 1000) * fps));
    const hold = Math.round((a.duck.holdMs / 1000) * fps);
    let ducks = 0;
    const audio: EdlInput["audio"] = edl.audio.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        if (clip.source === undefined) return clip;
        const start = clip.at;
        const end = clip.at + Math.round((clip.out - clip.in) * fps);
        const duck: Duck[] = regions
          .filter(([from, to]) => to + hold > start && from < end)
          .map(([from, to]) => ({
            fromFrame: Math.max(start, from),
            toFrame: Math.min(end, to + hold),
            depthDb: a.duck.depthDb,
            attackMs: a.duck.attackMs,
            releaseMs: a.duck.releaseMs,
          }));
        ducks += duck.length;
        return { ...clip, duck };
      }),
    }));

    // Sound effects, on as many tracks as needed so that none overlaps.
    // `peak`: the second sound of an animation, dropped when it would run into its first.
    const montage = edl.meta.kind === "music-montage";
    let events: SoundEvent[] = [];
    for (const t of edl.transitions) {
      const preset = ctx.presets?.resolve(t.preset);
      const type = preset ? TransitionParamsSchema.parse(preset.params).type : undefined;
      const ref = type ? a.sfx.transitions[type] : undefined;
      if (ref) events.push({ ref, frame: t.atFrame, syncTo: `transition:${t.id}` });
    }
    if (a.sfx.punchIn)
      for (const k of edl.keyframes)
        if (k.role === "micro" && k.why?.kind === "emphasis" && k.keys[0])
          events.push({ ref: a.sfx.punchIn, frame: k.keys[0].frame, syncTo: `keyframes:${k.target}` });
    // Graphics: a counter lands on its final value, a word pops in.
    const sweeps = a.sfx.image === undefined ? [] : [a.sfx.image].flat();
    for (const g of edl.graphics) {
      if (g.type === "motion") continue;
      // A picture, a title or a half of an « A vs B » screen sweeps in: its own sound (a whoosh),
      // else the graphics one; the second half of a versus has its own whoosh, on its word.
      const sweep = g.type === "image" || g.type === "versus" || g.type === "title";
      const ref = sweep ? (sweeps[0] ?? a.sfx.graphic) : a.sfx.graphic;
      if (!ref) continue;
      {
        const at =
          g.type === "counter"
            ? g.fromFrame + Math.round(counterLandS((g.toFrame - g.fromFrame) / fps) * fps)
            : g.fromFrame;
        if (at < g.toFrame) events.push({ ref, frame: at, syncTo: `graphic:${g.id}` });
      }
      if (g.type === "versus" && g.rightFrame !== undefined && g.rightFrame > g.fromFrame)
        events.push({ ref, frame: g.rightFrame, syncTo: `graphic:${g.id}#right` });
    }
    // Animations have their own sounds, taking turns per family in timeline order.
    const turns = new Map<string, number>();
    for (const g of [...edl.graphics].sort((x, y) => x.fromFrame - y.fromFrame)) {
      if (g.type !== "motion") continue;
      const family = soundFamily(g.content.model);
      const refs = a.sfx.motion?.[family];
      if (!refs) continue;
      const turn = turns.get(family) ?? 0;
      turns.set(family, turn + 1);
      const ref = (k: number) => refs[k % refs.length] as string;
      const syncTo = `graphic:${g.id}`;
      events.push({ ref: ref(turn), frame: g.fromFrame, syncTo, motion: "entry" });
      const peak = peakFrame(g);
      if (peak !== undefined && peak > g.fromFrame && peak < g.toFrame)
        events.push({ ref: ref(turn + 1), frame: peak, syncTo, motion: "peak" });
    }
    // Footage that replaces the speaker on a keyword sweeps in as a picture does.
    if (sweeps[0])
      for (const c of edl.video.find((t) => t.id === "footage")?.clips ?? [])
        events.push({ ref: sweeps[0], frame: c.at, syncTo: `cut:${c.id}` });
    // Changes of section: the first shot of each editorial selection after the first. After a
    // cold open, the rest is the whole edit in order: only the return to the start is one.
    // Passages kept by the clean-up (`tNN`) join with plain cuts.
    const mainClips = [...(edl.video[0]?.clips ?? [])].sort((x, y) => x.at - y.at);
    const teaser = (id: string) => id === "cold-open" || id.startsWith("cold-open-");
    const back = mainClips.findIndex((c, k) => k > 0 && teaser(mainClips[k - 1]?.id ?? "") && !teaser(c.id));
    if (a.sfx.sectionChange.length > 0)
      for (const [k, c] of mainClips.entries()) {
        const m = /^s(\d+)-001$/.exec(c.id);
        const section = back >= 0 ? k === back : m !== null && Number(m[1]) > 1;
        if (section)
          for (const ref of a.sfx.sectionChange) events.push({ ref, frame: c.at, syncTo: `cut:${c.id}` });
      }
    if (montage) events = montageEvents(edl, sweeps.length > 0 ? sweeps : MONTAGE_AIRS);
    events.sort((x, y) => x.frame - y.frame);
    if (!montage && a.sfx.maxPerMin !== undefined)
      events = strongMoments(events, {
        most: Math.max(1, Math.round((a.sfx.maxPerMin * total) / fps / 60)),
        apart: a.sfx.minSpacingS * fps,
        last: total,
        fps,
      });
    // Every whoosh of the edit (pictures, and transitions that use one of the same sounds)
    // takes turns over the image sounds: the same whoosh every time wears the ear out.
    if (sweeps.length > 1) {
      let turn = 0;
      for (const e of events) {
        if (e.motion || !sweeps.includes(e.ref)) continue;
        // The second half of an « A vs B » screen keeps the sound of its first half.
        const k = e.syncTo.endsWith("#right") ? Math.max(0, turn - 1) : turn++;
        e.ref = sweeps[k % sweeps.length] as string;
      }
    }
    // So few sounds are all heard: one heard a moment ago (among the last three) gives way to
    // another of its family, and never plays twice in a row when it has one.
    if (a.sfx.maxPerMin !== undefined)
      for (const [k, e] of events.entries()) {
        const [last, ...older] = [1, 2, 3].map((n) => events[k - n]?.ref);
        if (e.syncTo.endsWith("#right") || ![last, ...older].includes(e.ref)) continue;
        const family = [sweeps, ...Object.values(a.sfx.motion ?? {})].find((f) => f.includes(e.ref)) ?? [];
        e.ref =
          family.find((x) => x !== last && !older.includes(x)) ??
          (e.ref === last ? family.find((x) => x !== last) : undefined) ??
          e.ref;
      }
    const sfxTracks: { id: string; clips: AudioClipInput[]; end: number }[] = [];
    const entryEnds = new Map<string, number>();
    let n = 0;
    for (const e of events) {
      const clip = sfxClip(
        `fx${String(++n).padStart(3, "0")}`,
        e.ref,
        ctx,
        e.frame,
        e.syncTo,
        fps,
        total,
        a.sfx.gainDb + (montage ? airGain(edl, ctx, e.frame) : 0),
      );
      if (!clip) continue;
      const end = clip.at + Math.round((clip.out - clip.in) * fps);
      if (e.motion === "peak" && clip.at < (entryEnds.get(e.syncTo) ?? 0)) continue;
      if (e.motion === "entry") entryEnds.set(e.syncTo, end);
      let track = sfxTracks.find((t) => t.end <= clip.at);
      if (!track) {
        track = { id: `sfx${sfxTracks.length + 1}`, clips: [], end: 0 };
        sfxTracks.push(track);
      }
      track.clips.push(clip);
      track.end = end;
    }
    const kept = audio.filter((t) => !/^sfx\d+$/.test(t.id));
    for (const t of sfxTracks) kept.push({ id: t.id, clips: t.clips });

    diagnostics.push({
      level: "info",
      code: "audio.summary",
      message: tr(
        `${ducks} ducking zone(s), ${sfxTracks.reduce((s, t) => s + t.clips.length, 0)} SFX, target ${a.integratedLufs} LUFS`,
        `${ducks} zone(s) de ducking, ${sfxTracks.reduce((s, t) => s + t.clips.length, 0)} SFX, cible ${a.integratedLufs} LUFS`,
      ),
    });
    return { edl: EdlSchema.parse({ ...edl, output, video, audio: kept }), diagnostics };
  },
};

/**
 * Gain per rush that brings each one's speech level (analysis: 90th percentile
 * of 10 ms frames) to the median of the rushes speaking on the main track.
 * Only gains of 1 dB or more, at most the profile's maximum.
 */
export function balanceDialogue(edl: Edl, ctx: PassContext): Map<string, number> {
  const cfg = ctx.profile.audio.dialogueBalance;
  const out = new Map<string, number>();
  if (!cfg.enabled) return out;
  const sources = [...new Set((edl.video[0]?.clips ?? []).map((c) => c.source))].filter(
    (s) =>
      (ctx.analysis.transcripts?.[s]?.words.length ?? 0) > 0 && ctx.analysis.vad?.[s]?.speechDb !== undefined,
  );
  if (sources.length < 2) return out;
  const levels = sources.map((s) => ctx.analysis.vad?.[s]?.speechDb as number);
  const sorted = [...levels].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const median =
    sorted.length % 2
      ? (sorted[Math.floor(mid)] as number)
      : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  sources.forEach((s, i) => {
    const g = Math.max(-cfg.maxGainDb, Math.min(cfg.maxGainDb, median - (levels[i] as number)));
    if (Math.abs(g) >= 1) out.set(s, Math.round(g * 10) / 10);
  });
  return out;
}
