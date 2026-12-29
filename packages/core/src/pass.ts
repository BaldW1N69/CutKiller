import type { AnalyzerResults, JoinSeen } from "./analysis";
import type { Edl } from "./edl";
import { tr } from "./i18n";
import type { MotionChoice } from "./motion-graphic";
import type { StyleProfile } from "./profile";
import type { Diagnostic } from "./validate";
import { validateEdl } from "./validate";

/**
 * Output of the analysis stage (Python workers + probes). Each analyzer adds its
 * own key in later phases; passes must tolerate missing keys.
 */
export interface Analysis extends AnalyzerResults {
  sources: Record<string, SourceProbe>;
}

export interface SourceProbe {
  /** Written in the file: an HDR picture, to bring to Rec.709 before anything else. */
  hdr?: "hlg" | "pq";
  path: string;
  durationS: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  /** Variable frame rate (typical of phone footage). */
  vfr?: boolean;
  still?: boolean;
  /** Widest black line along an edge of the picture, as a fraction of its size there; absent: none. */
  darkEdge?: number;
  /** When it was shot, as written in the file (ISO 8601). */
  createdAt?: string;
  /** B-roll (cutaways, montage material): not transcribed, never on the speech track. */
  role?: "broll";
}

/** Structural view of the preset registry (implemented by @cutkiller/style). */
export interface PresetResolver {
  resolve(ref: string): { name: string; version: string; kind: string; params: Record<string, unknown> };
}

/** A picture of something said (« shuttle » → a photo of the shuttle), found before planning. */
export interface Illustration {
  /** Keyword as said, lower case: one word or two (« space station »). */
  term: string;
  /** Picture file (absolute, or relative to the EDL). */
  file: string;
  /** Author and licence. */
  credit?: string;
  /**
   * Text shown with the picture, when it adds something (a name, « Crew Dragon »,
   * or a two-word thing); none for a common word (« vehicle »): the picture says it.
   */
  label?: string;
  /**
   * How much the edit is about it (times its words are said, for topic words only);
   * absent for a thing named in passing. Such a picture may open the edit, come in
   * when its subject is named alone (« SpaceX »), or fill a long stretch of face-cam.
   */
  topic?: number;
  /** Words the edit keeps coming back to: near one of them, the picture belongs. */
  about?: string[];
  /** `file` is footage: the window to show, full frame, in place of the speaker. */
  video?: {
    in: number;
    out: number;
    durationS: number;
    width: number;
    height: number;
    fps?: number;
    /** Where the thing is across the picture (0–1), when the frame is narrower than the clip. */
    focus?: number;
    /** See `SourceProbe.darkEdge`. */
    darkEdge?: number;
  };
}

export interface PassContext {
  analysis: Analysis;
  profile: StyleProfile;
  /** Needed by passes that place presets (motion, captions, audio). */
  presets?: PresetResolver;
  /** Pictures of the keywords, for the graphics pass (`graphics.images`). */
  illustrations?: readonly Illustration[];
  /**
   * Animations asked for, by Claude or by hand (`graphics` pass). Their word indices are
   * those of the captions' words, all captions together, in time order.
   */
  motionChoices?: readonly MotionChoice[];
  /** What moves on each side of the cuts, by frame of the cut. Absent: transitions take turns, as listed. */
  joins?: ReadonlyMap<number, JoinSeen>;
  /** No designed animation and no theme, whatever `graphics.motion` says (`--no-motion`). */
  noMotion?: boolean;
}

export interface PassResult {
  edl: Edl;
  diagnostics: Diagnostic[];
}

/** A planning pass: pure and deterministic, EDL in, EDL out. */
export interface Pass {
  id: PassId;
  run(edl: Edl, ctx: PassContext): PassResult;
}

/** Fixed order: faster passages right after the cut, B-roll once the speech is cut; reframe before motion/captions (they depend on the final frame), caption-room once the captions are written (it raises the shots they would hide a mouth in), graphics after them (they read the spoken words), audio last (SFX follow transitions and graphics). */
export const PASS_ORDER = [
  "cut",
  "pace",
  "broll",
  "clean-edges",
  "reframe",
  "screen-zoom",
  "color",
  "motion",
  "captions",
  "caption-room",
  "graphics",
  "covered-transitions",
  "audio",
] as const;
export type PassId = (typeof PASS_ORDER)[number];

export function runPasses(edl: Edl, passes: readonly Pass[], ctx: PassContext): PassResult {
  const byId = new Map(passes.map((p) => [p.id, p]));
  const diagnostics: Diagnostic[] = [];
  let current = edl;
  for (const id of PASS_ORDER) {
    const pass = byId.get(id);
    if (!pass) continue;
    const result = pass.run(current, ctx);
    diagnostics.push(...result.diagnostics);
    const invalid = validateEdl(result.edl).filter((d) => d.level === "error");
    if (invalid.length > 0) {
      throw new Error(
        tr(
          `pass « ${id} » produced an invalid EDL: ${invalid.map((d) => d.message).join("; ")}`,
          `la passe « ${id} » a produit une EDL invalide : ${invalid.map((d) => d.message).join("; ")}`,
        ),
      );
    }
    current = result.edl;
  }
  return { edl: current, diagnostics };
}

/** Identity pass for modules whose phase has not been implemented yet. */
export function identityPass(id: PassId): Pass {
  return { id, run: (edl) => ({ edl, diagnostics: [] }) };
}
