/** Who encodes the pictures: the graphics card where it can, else the processor. */
import { spawnSync } from "node:child_process";
import type { Edl } from "@cutkiller/core";
import { ffmpegBin } from "@cutkiller/media";

export type Encoder = "nvenc" | "cpu";

/**
 * H.264 on an NVIDIA card. At the same weight it keeps as much of the picture as x264 `faster` or more
 * (docs/BENCHMARK.md), without its adaptive quantisation, which takes from the grain.
 */
export const NVENC_ARGS: readonly string[] = [
  ...["-c:v", "h264_nvenc", "-preset", "p7", "-tune", "hq", "-profile:v", "high"],
  ...["-rc", "cbr", "-multipass", "fullres", "-rc-lookahead", "32", "-bf", "3", "-b_ref_mode", "middle"],
];

/** Whether the card encodes a few pictures with these settings: an old one, or no driver, does not. */
let works: boolean | undefined;
function cardWorks(): boolean {
  works ??=
    spawnSync(
      ffmpegBin(),
      [
        ...["-hide_banner", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=640x360:r=30:d=0.2"],
        ...["-pix_fmt", "yuv420p", ...NVENC_ARGS, "-b:v", "4M", "-maxrate", "4M", "-f", "null", "-"],
      ],
      { stdio: "ignore", timeout: 20_000, windowsHide: true },
    ).status === 0;
  return works;
}

/** `CUTKILLER_ENCODER`: `cpu`, `nvenc`, or the card when it works. H.265 stays on the processor: not compared. */
export function encoderFor({ video }: Edl["output"]): Encoder {
  const asked = process.env.CUTKILLER_ENCODER;
  if (video.codec !== "h264" || asked === "cpu") return "cpu";
  return asked === "nvenc" || cardWorks() ? "nvenc" : "cpu";
}

/** What the encoder or the card says when it stops: the only failure that the processor can make up for. */
export class CardError extends Error {}
