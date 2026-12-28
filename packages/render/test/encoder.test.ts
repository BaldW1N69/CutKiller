import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, parseEdl } from "@cutkiller/core";
import { ffmpeg, ffprobe } from "@cutkiller/media";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { encoderFor } from "../src/encoder";
import { encoderArgs, render } from "../src/index";

let dir: string;
/** A film too small for any card (NVENC starts at 145 pixels): it refuses, whatever the machine. */
const film = (seconds: number): Edl => {
  const parsed = parseEdl({
    version: "1.6.0",
    output: { format: "long", width: 64, height: 36, fps: 30, video: { bitrateMbps: 1 }, audio: {} },
    sources: { a: { path: "a.mp4", durationS: 24, width: 64, height: 36, hasAudio: true } },
    video: [
      {
        id: "main",
        clips: [0, 1, 2, 3].map((i) => ({
          ...{ id: `c${i}`, source: "a", at: (i * seconds * 30) / 4 },
          ...{ in: i * 0.5, out: i * 0.5 + seconds / 4 },
        })),
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-encoder-"));
  await ffmpeg([
    ...["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x36:r=30:d=24", "-f", "lavfi", "-i", "sine=d=24"],
    ...["-pix_fmt", "yuv420p", "-y", join(dir, "a.mp4")],
  ]);
});
afterEach(() => vi.unstubAllEnvs());

describe("encodage par la carte graphique", () => {
  it.each([
    ["d'un bloc", 2],
    ["en morceaux", 24],
  ])("la carte refuse, %s : le processeur refait tout le film", async (_, seconds) => {
    vi.stubEnv("CUTKILLER_ENCODER", "nvenc");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const outPath = join(dir, `film-${seconds}.mp4`);
    const log = await render(film(seconds), { baseDir: dir, outPath, jobs: 2, pieceCache: false });
    expect(log.encoder).toBe("cpu");
    expect(log.pieces?.total ?? 1).toBeGreaterThanOrEqual(seconds > 10 ? 2 : 1);
    expect(said.mock.calls.flat().join("\n")).toContain("[encoder]");
    const { streams } = await ffprobe(outPath);
    expect(streams.find((s) => s.codec_type === "video")?.nb_frames).toBe(String(seconds * 30));
    said.mockRestore();
  });

  it("se choisit et se refuse ; le H.265 reste au processeur", () => {
    const { output } = film(2);
    vi.stubEnv("CUTKILLER_ENCODER", "nvenc");
    expect(encoderFor(output)).toBe("nvenc");
    expect(encoderFor({ ...output, video: { ...output.video, codec: "h265" } })).toBe("cpu");
    vi.stubEnv("CUTKILLER_ENCODER", "cpu");
    expect(encoderFor(output)).toBe("cpu");
    const args = encoderArgs(film(2), undefined, "x.mp4", undefined, "nvenc");
    expect(args).toContain("h264_nvenc");
    expect(args).not.toContain("libx264");
    expect(args.filter((a) => a === "-preset")).toHaveLength(1);
  });
});
