/** Outputs of the Python analysis workers, as stored in `Analysis`. */

export interface Word {
  text: string;
  start: number;
  end: number;
  prob?: number;
  /** "forced": CTC-aligned and refined on the signal; "whisper": raw ASR timestamps. */
  timing: "forced" | "whisper";
  /** Mean CTC confidence of the word's characters (0–1), forced timing only. */
  alignScore?: number;
}

export interface Transcript {
  language: string;
  model: string;
  durationS: number;
  words: Word[];
}

export interface Interval {
  start: number;
  end: number;
}

export interface VoiceActivity {
  durationS: number;
  speech: Interval[];
  noiseFloorDb: number;
  peakDb: number;
  /** Level of loud speech (90th percentile of 10 ms frames), dBFS. */
  speechDb?: number;
  /** Level of the first and last 30 ms of the recording, dBFS. */
  edgeDb?: { start: number; end: number };
}

/** Within this many dB of loud speech, an edge of the recording is still mid-word. */
export const TRUNCATED_EDGE_DB = 15;

/**
 * Whether the recording starts or stops in the middle of a word: its first or
 * last 30 ms are nearly as loud as its speech (a word ending naturally fades
 * 20 dB or more before the file ends). Measured on real rushes: a cut-off
 * « pour… » ends 6 dB under speech, a finished « 6h. » 22 dB under.
 */
export function truncatedEdges(vad: VoiceActivity | undefined): { start: boolean; end: boolean } {
  if (!vad?.edgeDb || vad.speechDb === undefined) return { start: false, end: false };
  const limit = vad.speechDb - TRUNCATED_EDGE_DB;
  return { start: vad.edgeDb.start > limit, end: vad.edgeDb.end > limit };
}

/**
 * Under this CTC confidence, a word touching an edge of the recording is cut off
 * by it even when the edge is quiet (cut in a stop or a fricative): the aligner
 * found no full word to fit. Measured on a LibriVox reading cut in « es|curo »:
 * edge 28 dB under speech, but the word squeezed into 145 ms, score 0.33.
 */
export const TRUNCATED_ALIGN_SCORE = 0.5;

export interface MusicSection {
  /** Seconds, borders on a beat. */
  start: number;
  end: number;
  /** Against the rest of the song. */
  level: "calm" | "medium" | "strong";
  trend: "up" | "flat" | "down";
  loudnessDb: number;
  /** Share of drums in the treble and of bass in the whole (0–1), attacks per second. */
  drums?: number;
  bass?: number;
  attacks?: number;
  /** Index of an earlier part that sounds the same: a chorus coming back. */
  like?: number;
}

export interface BeatGrid {
  tempoBpm: number;
  beats: number[];
  durationS: number;
  /** Beats of the rise before the first of `beats`, where the song can already be heard. */
  lead?: number[];
  /** Beats the song explodes on: its full level at once, `db` louder than what came before. */
  drops?: { t: number; db: number }[];
  /** First beat of each bar (four beats), a subset of `beats`. */
  downbeats?: number[];
  /** Parts covering the song; the quiet ends may hold borders outside `beats`. */
  sections?: MusicSection[];
  /** The whole song sits at one level. */
  steady?: boolean;
}

/** What a song can feel like, and a picture too. */
export const MOODS = ["dark", "sad", "dreamy", "calm", "happy", "epic", "intense"] as const;
export type Moods = Record<(typeof MOODS)[number], number>;

export interface SungWord {
  text: string;
  start: number;
  end: number;
  sure: number;
  /** The thing it names, in English, when a picture could show it. */
  shows?: string;
}

/** What was heard in a stretch of a song, its instruments taken apart. Seconds of the file. */
export interface Heard {
  in: number;
  out: number;
  /** Every kick and snare, on its attack; `force`: 1 for the hardest. */
  hits: { t: number; kind: "kick" | "snare"; force: number }[];
  /** The notes of each quick phrase of a guitar, a keyboard, between two held notes or rests. */
  licks?: number[][];
  /** Every note struck by an instrument, drum or not (the voice left out). */
  strokes?: number[];
  /** Where the song stops for an instant. */
  hushes: [number, number][];
  /** Where someone sings or raps. */
  sung: [number, number][];
  /** Shares that add up to 1. */
  mood: Moods;
  /** The words sung, with how sure each is (0–1). */
  words?: { language: string; words: SungWord[] };
}

/** What a picture feels like at an instant: 0 as any picture, 1 clearly; how much it looks like words. */
export interface Feel {
  t: number;
  mood: Moods;
  words?: Record<string, number>;
}

/** Per-word prosody, aligned with the transcript's words (same indices). */
export interface Prosody {
  words: { rmsDb: number | null; pitchSt: number | null }[];
}

/** A face found in a sample, box as fractions of the frame; `rgb` is the mean skin colour (0–1, gamma-encoded). */
export interface Face {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  rgb: [number, number, number];
}

/** Faces and colours of a video source, sampled on the container timeline. */
export interface Subjects {
  width: number;
  height: number;
  sampleFps: number;
  /** `luma`: 5th, 50th and 95th percentiles of the picture's luma (gamma-encoded, 0–1), when measured. */
  samples: { t: number; faces: Face[]; rgb: [number, number, number]; luma?: [number, number, number] }[];
}

/**
 * Where the picture changes, for screen recordings: per sample, the share of the
 * image that changed since the previous sample and the box around the change
 * (fractions of the frame). No box when nothing changed.
 */
export interface Activity {
  fps: number;
  width: number;
  height: number;
  samples: { t: number; fraction: number; cx?: number; cy?: number; w?: number; h?: number }[];
}

/** What each instant of a shot is worth, for an edit cut on music. */
export interface ShotQuality {
  fps: number;
  /**
   * `sharp`: detail against the median of its shot (1 = typical); `luma` 0–1; `motion`: camera
   * move and `shake`: its jolts over one second, both in frame widths per second;
   * `focus`: what catches the eye apart from faces (fractions of the frame).
   */
  samples: {
    t: number;
    sharp: number;
    luma: number;
    /** Mean colour of the picture (gamma-encoded, 0–1), when measured. */
    rgb?: [number, number, number];
    motion: number;
    shake: number;
    focus: [number, number];
  }[];
  /** Cuts already in the file, seconds. */
  cuts: number[];
}

/** Where the subject the frame follows is, at an instant of a shot (fractions of the picture; x, y: its centre). */
export interface SubjectAt {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Per-source analyzer results, keyed by source id. */
/** What moves on one side of a cut, in picture widths per second (x to the right, y down). */
export interface JoinSide {
  camera: [number, number];
  /** Growth of the picture per second: above 0, it comes closer. */
  zoom: number;
  /** What moves on its own, as seen; where it is, from 0 to 1; its share of the picture. */
  subject: { move: [number, number]; at: [number, number]; share: number } | null;
}

/** The last half second before a cut, the first one after. */
export interface JoinSeen {
  before: JoinSide;
  after: JoinSide;
}

export interface AnalyzerResults {
  subjects?: Record<string, Subjects>;
  activity?: Record<string, Activity>;
  shots?: Record<string, ShotQuality>;
  transcripts?: Record<string, Transcript>;
  prosody?: Record<string, Prosody>;
  vad?: Record<string, VoiceActivity>;
  beats?: Record<string, BeatGrid>;
  heard?: Record<string, Heard>;
  feel?: Record<string, Feel[]>;
  follow?: Record<string, SubjectAt[]>;
}
