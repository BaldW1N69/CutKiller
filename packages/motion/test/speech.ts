/** Edits made by hand for the placement tests: some speech, captions on it, and maybe a face. */
import {
  type Analysis,
  type Box,
  type Edl,
  type EdlInput,
  parseEdl,
  type StyleProfile,
} from "@cutkiller/core";

export const FPS = 30;

export interface Talk {
  /** Sentences and when they start (s); words come at 4 a second. */
  said: readonly (readonly [text: string, atS: number])[];
  seconds: number;
  language?: string;
  /** Face seen all along, in fractions of the frame; none: faces were looked for, nobody is there. */
  face?: Box | "none";
  clips?: EdlInput["video"][number]["clips"];
  overlays?: EdlInput["video"][number]["clips"];
  transitions?: EdlInput["transitions"];
  graphics?: EdlInput["graphics"];
}

export function talk(profile: StyleProfile, o: Talk): { edl: Edl; analysis: Analysis } {
  const { width, height, kind } = profile.format;
  const words = o.said.flatMap(([text, atS]) =>
    text.split(" ").map((t, i) => ({
      text: t,
      fromFrame: Math.round((atS + i / 4) * FPS),
      toFrame: Math.round((atS + i / 4 + 0.2) * FPS),
    })),
  );
  // Captions of 3 words, styled for display, as the captions pass writes them.
  const captions: NonNullable<EdlInput["captions"]> = [];
  let wordId = 0;
  for (const [text] of o.said) {
    const n = text.split(" ").length;
    for (let k = 0; k < n; k += 3) {
      const group = words.slice(wordId + k, Math.min(wordId + n, wordId + k + 3));
      captions.push({
        id: `cap-${captions.length + 1}`,
        style: profile.captions.style,
        fromFrame: group[0]?.fromFrame ?? 0,
        toFrame: group.at(-1)?.toFrame ?? 0,
        words: group.map((w, i) => ({
          ...w,
          text: w.text.toUpperCase().replace(/[.,:!?]/g, "") || w.text,
          source: "s",
          wordId: wordId + k + i,
        })),
      });
    }
    wordId += n;
  }
  const zones = Object.values(profile.captions.safeZones);
  const most = (side: "top" | "bottom" | "left" | "right") => Math.max(0, ...zones.map((z) => z[side]));
  const parsed = parseEdl({
    version: "1.6.0",
    output: {
      format: kind,
      width,
      height,
      fps: FPS,
      video: { bitrateMbps: 16 },
      audio: {},
      captions: {
        safeArea: { top: most("top"), bottom: most("bottom"), left: most("left"), right: most("right") },
        placement: profile.captions.placement,
      },
    },
    sources: {
      s: { path: "s.mp4", durationS: o.seconds, hasAudio: true, width, height },
      b: { path: "b.mp4", durationS: 60, hasAudio: false, width, height, role: "broll" },
    },
    video: [
      { id: "main", clips: o.clips ?? [{ id: "c1", source: "s", in: 0, out: o.seconds, at: 0 }] },
      ...(o.overlays ? [{ id: "broll", clips: o.overlays }] : []),
    ],
    transitions: o.transitions ?? [],
    captions,
    graphics: o.graphics ?? [],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const box = o.face;
  const analysis: Analysis = {
    sources: {},
    ...(words.length > 0 && {
      transcripts: {
        s: {
          language: o.language ?? "fr",
          model: "t",
          durationS: o.seconds,
          words: words.map((w) => ({
            text: w.text,
            start: w.fromFrame / FPS,
            end: w.toFrame / FPS,
            timing: "forced" as const,
          })),
        },
      },
    }),
    ...(box && {
      subjects: {
        s: {
          width,
          height,
          sampleFps: 2,
          samples: Array.from({ length: o.seconds * 2 }, (_, k) => ({
            t: k / 2,
            faces:
              box === "none"
                ? []
                : [{ ...box, score: 0.9, rgb: [0.7, 0.5, 0.4] as [number, number, number] }],
            rgb: [0.4, 0.4, 0.4] as [number, number, number],
          })),
        },
      },
    }),
  };
  return { edl: parsed.edl, analysis };
}

/** In the middle of a vertical frame: nothing fits above it, a little does below. */
export const CENTRE: Box = { x: 0.28, y: 0.2, w: 0.44, h: 0.3 };

export const meet = (a: Box, b: Box) =>
  a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;
