import "./preload";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Edl } from "@cutkiller/core";
import { ffmpeg, measureLoudness } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { type AudioMixLog, renderAudio } from "./audio";
import { CardError, type Encoder, encoderFor } from "./encoder";
import { defaultJobs, type PieceCount, planPieces, renderPieces } from "./pieces";
import { gradeFiles } from "./shot";
import { encodedSound, soundOf } from "./sound-cache";
import { type MotionLog, renderVideo, type VideoLog } from "./video";

export {
  type AudioMixLog,
  audioMixArgs,
  audioSegments,
  conformAudio,
  duckEnvelope,
  type StemKind,
} from "./audio";
export { contactSheet, pictureShape } from "./contact-sheet";
export { type FilterAsk, FilterPainter, pictureFile } from "./filters";
export { FrameReader } from "./frames";
export { fragmentSource, glUnavailableReason, ShaderMixer } from "./gl";
export { counterValue, type GraphicPhase, GraphicsPainter, graphicPhase } from "./graphics";
export { type Ink, inkGraphics, type LayerOptions, renderGraphicLayers } from "./layers";
export { LottieFile } from "./lottie";
export { modelShape, objectViews } from "./model";
export { inkOfLine, PERSON_DRIFT } from "./motion/depth";
export { formatCount, formatNumber } from "./motion/kit";
export { rolledText } from "./motion/wordmark";
export { type Piece, planPieces } from "./pieces";

export { letterboxBar, TexturePainter } from "./texture";
export {
  type ClipLog,
  decoderArgs,
  decoderChain,
  encoderArgs,
  gradeFilters,
  type MotionLog,
  shutterSamples,
  type VideoLog,
} from "./video";

export interface RenderOptions {
  /** Directory that relative source paths in the EDL resolve against. */
  baseDir: string;
  outPath: string;
  /** Keep the intermediate audio mix next to the output (`<out>.mix.wav`). */
  keepStems?: boolean;
  onProgress?: (frame: number, total: number) => void;
  /** Presets used by the EDL's transitions (default: the repo's presets/). */
  registry?: PresetRegistry;
  /** Processes that draw at once (default: what the machine can take, or CUTKILLER_JOBS); 1 draws the edit in one go. */
  jobs?: number;
  /**
   * Folder where drawn pieces are kept, so that the next render draws only what changed (default:
   * `.cache/pieces`, or none with CUTKILLER_NO_PIECE_CACHE=1); false: none, and the sound is mixed again.
   */
  pieceCache?: string | false;
}

export interface RenderLog extends VideoLog {
  motion: MotionLog;
  /** Mix measurements: music bed gain, loudness before/after, limiter. */
  audio: AudioMixLog;
  output: string;
  /** Who encoded the pictures. */
  encoder: Encoder;
  /** The pieces the edit was drawn in, unless it was in one go. */
  pieces?: PieceCount;
  /** Kept stems: the full mix and the dialogue alone (main-track audio, no music/SFX). */
  stems: { mix?: string; voice?: string };
}

export async function render(edl: Edl, opts: RenderOptions): Promise<RenderLog> {
  await mkdir(dirname(opts.outPath), { recursive: true });
  const work = await mkdtemp(join(tmpdir(), "cutkiller-"));
  const mix = opts.keepStems ? `${opts.outPath}.mix.wav` : join(work, "mix.wav");
  try {
    const registry = opts.registry ?? (await PresetRegistry.load());
    const { baseDir, outPath, onProgress } = opts;
    const cache =
      opts.pieceCache ?? (process.env.CUTKILLER_NO_PIECE_CACHE === "1" ? false : resolve(".cache/pieces"));
    const mixed = () => renderAudio(edl, baseDir, mix, work, registry, opts.keepStems ? outPath : undefined);
    const kept = cache && opts.keepStems;
    const audio = kept ? await soundOf(edl, outPath, { baseDir, registry }, mixed) : await mixed();
    const voice = `${opts.outPath}.voice.wav`;
    const looks = await gradeFiles(edl, registry, work);
    let encoder = encoderFor(edl.output);
    const jobs = opts.jobs ?? defaultJobs(edl.output, encoder);
    const pieces = jobs > 1 ? planPieces(edl) : [];
    const draw = (encoder: Encoder) =>
      pieces.length > 1
        ? renderPieces(edl, pieces, {
            ...{ baseDir, outPath, audioPath: mix, encoded: kept ? encodedSound(outPath) : undefined, work },
            ...{ registry, looks, jobs, encoder, cache, onProgress },
          })
        : renderVideo(edl, baseDir, mix, outPath, registry, onProgress, looks, { encoder });
    const video = await draw(encoder).catch((e: Error) => {
      if (encoder === "cpu" || !(e instanceof CardError)) throw e;
      // Its memory full, or too many films at once: the processor always can.
      console.error(`⚠ [encoder] ${e.message}`);
      encoder = "cpu";
      return draw(encoder);
    });
    // Delivered true peak: the AAC encode may overshoot the mix's. Over the delivery
    // margin (mix target + 0.5 dB), the audio alone is encoded again at a higher
    // bitrate and a lower bandwidth, the video stream copied as is.
    const encoded = await measureLoudness(opts.outPath);
    const ceiling = edl.output.audio.truePeakDbtp + 0.5;
    let reencoded: { truePeakDbtp: number } | undefined;
    if (encoded.truePeak > ceiling) {
      const fixed = `${opts.outPath}.aac.mp4`;
      await ffmpeg([
        "-v",
        "error",
        "-i",
        opts.outPath,
        "-i",
        mix,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        `${Math.max(384, edl.output.audio.bitrateKbps)}k`,
        "-cutoff",
        "16000",
        "-ar",
        String(edl.output.audio.sampleRate),
        "-movflags",
        "+faststart",
        "-y",
        fixed,
      ]);
      await rename(fixed, opts.outPath);
      reencoded = { truePeakDbtp: (await measureLoudness(opts.outPath)).truePeak };
      video.warnings.push(
        `true peak de l'encodage AAC ${encoded.truePeak.toFixed(1)} dBTP > ${ceiling} : audio réencodé (${reencoded.truePeakDbtp.toFixed(1)} dBTP)`,
      );
    }
    const log: RenderLog = {
      ...video,
      audio: { ...audio, encodedTruePeakDbtp: reencoded?.truePeakDbtp ?? encoded.truePeak },
      output: opts.outPath,
      encoder,
      stems: opts.keepStems ? { mix, voice } : {},
    };
    await writeFile(`${opts.outPath}.render-log.json`, `${JSON.stringify(log, null, 2)}\n`);
    return log;
  } finally {
    // FFmpegs just orphaned may write their last there: tried again until they are gone.
    await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
