import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EdlInput, parseEdl } from "@cutkiller/core";
import { generateFixtures } from "@cutkiller/fixtures";
import { decodeMono, ffmpeg, ffprobe, parseRate } from "@cutkiller/media";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { checkFlashes } from "../../qa/src/checks/flashes";
import { type RenderLog, render, TexturePainter } from "../src";

/** Dominant frequency of a mono signal window, from its zero-crossing rate. */
export function zeroCrossingHz(samples: Float32Array, fromS: number, toS: number, rate = 48_000): number {
  let crossings = 0;
  const a = Math.round(fromS * rate);
  const b = Math.round(toS * rate);
  for (let i = a + 1; i < b; i++)
    if ((samples[i - 1] as number) < 0 !== (samples[i] as number) < 0) crossings++;
  return crossings / 2 / (toS - fromS);
}

describe("render (intégration FFmpeg)", () => {
  let log: RenderLog;
  let out: string;

  beforeAll(async () => {
    const fx = await generateFixtures();
    const edl: EdlInput = {
      version: "1.0.0",
      output: {
        format: "short",
        width: 540,
        height: 960,
        fps: 30,
        video: { bitrateMbps: 6, preset: "veryfast" },
        audio: {},
      },
      sources: {
        a: { path: fx.cam16x9, durationS: 6 },
        b: { path: fx.cam9x16, durationS: 4 },
        v: { path: fx.phoneVfr, durationS: 5 },
        s: { path: fx.still, still: true, hasAudio: false },
      },
      video: [
        {
          id: "main",
          clips: [
            { id: "c1", source: "a", in: 0.5, out: 2.5, at: 0 },
            { id: "c2", source: "b", in: 1, out: 3, at: 60, audioSplitFrames: -6 },
            { id: "c3", source: "v", in: 1, out: 2, at: 120 },
            { id: "c4", source: "s", in: 0, out: 1, at: 150 },
          ],
        },
      ],
    };
    const parsed = parseEdl(edl);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    out = join(await mkdtemp(join(tmpdir(), "ck-render-")), "out.mp4");
    log = await render(parsed.edl, { baseDir: fx.dir, outPath: out });
  });

  it("writes exactly the timeline's frames, constant rate, without holding any frame", async () => {
    expect(log.frames).toBe(180);
    expect(log.heldFrames).toBe(0);
    expect(log.warnings).toEqual([]);
    const info = await ffprobe(out);
    const v = info.streams.find((s) => s.codec_type === "video");
    const a = info.streams.find((s) => s.codec_type === "audio");
    expect(v).toMatchObject({
      codec_name: "h264",
      width: 540,
      height: 960,
      nb_frames: "180",
      pix_fmt: "yuv420p",
    });
    expect(parseRate(v?.avg_frame_rate)).toBe(30);
    expect(a?.codec_name).toBe("aac");
    expect(parseRate(v?.r_frame_rate)).toBe(30);
    expect(Number(a?.duration)).toBeCloseTo(6, 1);
  });

  it("places each clip's audio on the timeline, J-cut included", async () => {
    const pcm = await decodeMono(out);
    // c1 (220 Hz) until the J-cut edit point at frame 54, then c2's audio (330 Hz) under c1's last frames.
    expect(zeroCrossingHz(pcm, 0.5, 1.7)).toBeCloseTo(220, -1);
    expect(zeroCrossingHz(pcm, 1.83, 1.98)).toBeCloseTo(330, -1);
    expect(zeroCrossingHz(pcm, 2.2, 3.8)).toBeCloseTo(330, -1);
    // c3: phone VFR footage (440 Hz), conformed to CFR.
    expect(zeroCrossingHz(pcm, 4.1, 4.9)).toBeCloseTo(440, -1);
    // c4: still image, no audio.
    expect(zeroCrossingHz(pcm, 5.2, 5.9)).toBe(0);
  });
});

describe("synchro audio/vidéo avec des flux décalés", () => {
  it("garde le flash et le bip ensemble quand la vidéo démarre après l'audio", async () => {
    const fx = await generateFixtures();
    const parsed = parseEdl({
      version: "1.0.0",
      output: {
        format: "long",
        width: 320,
        height: 180,
        fps: 30,
        video: { bitrateMbps: 4, preset: "veryfast" },
        audio: {},
      },
      sources: { o: { path: fx.avOffset, durationS: 5 } },
      // Clip 1 starts before the video stream exists (0.2 s < 1 s); clip 2 contains the flash + beep at 2.0 s.
      video: [
        {
          id: "main",
          clips: [
            { id: "a", source: "o", in: 0.2, out: 0.7, at: 0 },
            { id: "b", source: "o", in: 1.5, out: 3.5, at: 15 },
          ],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const out = join(await mkdtemp(join(tmpdir(), "ck-av-")), "av.mp4");
    const log = await render(parsed.edl, { baseDir: fx.dir, outPath: out });
    expect(log.frames).toBe(75);

    // Flash: brightest frame. Expected at 15 + (2.0 - 1.5) × 30 = 30.
    const { stdout } = await ffmpeg(["-v", "error", "-i", out, "-vf", "format=gray", "-f", "rawvideo", "-"]);
    const size = 320 * 180;
    const means = Array.from({ length: stdout.length / size }, (_, f) => {
      let s = 0;
      for (let i = f * size; i < (f + 1) * size; i++) s += stdout[i] as number;
      return s / size;
    });
    const flash = means.indexOf(Math.max(...means));
    expect(flash).toBe(30);

    // Beep: first loud sample, expected at 1.0 s (frame 30) on the output timeline.
    const pcm = await decodeMono(out);
    const onset = pcm.findIndex((v) => Math.abs(v) > 0.2) / 48_000;
    expect(Math.abs(onset - flash / 30)).toBeLessThanOrEqual(1 / 30);
  });
});

describe("animations, transitions et flou de mouvement", () => {
  /**
   * Mean squared horizontal luma gradient of one frame. Blur spreads a step over
   * n pixels: the summed |gradient| stays the same, its energy drops by n.
   */
  async function edgeEnergy(video: string, frame: number, w: number, h: number): Promise<number> {
    const { stdout } = await ffmpeg([
      "-v",
      "error",
      "-i",
      video,
      "-vf",
      `select='eq(n,${frame})',format=gray`,
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-",
    ]);
    let sum = 0;
    for (let y = 0; y < h; y++)
      for (let x = 1; x < w; x++)
        sum += ((stdout[y * w + x] as number) - (stdout[y * w + x - 1] as number)) ** 2;
    return sum / (w * h);
  }

  async function renderDemo(shutterAngle: number) {
    const fx = await generateFixtures();
    const parsed = parseEdl({
      version: "1.1.0",
      output: {
        format: "short",
        width: 270,
        height: 480,
        fps: 30,
        video: { bitrateMbps: 6, preset: "veryfast" },
        audio: {},
        motionBlur: { shutterAngle },
      },
      sources: { a: { path: fx.cam16x9, durationS: 6 }, b: { path: fx.cam9x16, durationS: 4 } },
      video: [
        {
          id: "main",
          clips: [
            { id: "c1", source: "a", in: 0, out: 2, at: 0 },
            { id: "c2", source: "b", in: 0, out: 2, at: 60 },
            { id: "c3", source: "a", in: 3, out: 4, at: 120 },
          ],
        },
      ],
      keyframes: [
        {
          target: "c1.scale",
          role: "micro",
          preset: "zoom-punch@1",
          keys: [
            { frame: 20, value: 1 },
            { frame: 26, value: 1.1, ease: { spring: { stiffness: 1310, damping: 50, mass: 1 } } },
          ],
          why: { kind: "emphasis", wordIds: [0] },
        },
      ],
      transitions: [
        { id: "t1", atFrame: 60, preset: "whip-pan@1", durationFrames: 9 },
        { id: "t2", atFrame: 120, preset: "glitch-cut@1", durationFrames: 6 },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const out = join(await mkdtemp(join(tmpdir(), "ck-motion-")), "m.mp4");
    const log = await render(parsed.edl, { baseDir: fx.dir, outPath: out });
    return { out, log };
  }

  it("rend les presets, floute les frames rapides et glitche la coupe", async () => {
    const blurred = await renderDemo(180);
    expect(blurred.log.frames).toBe(150);
    expect(blurred.log.motion.glitchFrames).toBe(6);
    const whip = blurred.log.motion.frames.find(([f]) => f === 60);
    expect(whip?.[1]).toBeGreaterThan(50);
    expect(whip?.[2]).toBeGreaterThanOrEqual(8);
    const punch = blurred.log.motion.frames.filter(([f]) => f >= 20 && f <= 26);
    expect(punch.some(([, v, n]) => v > 12 && n >= 2)).toBe(true);

    const sharp = await renderDemo(0);
    expect(sharp.log.motion.blurredFrames).toBe(0);
    // Same picture, same motion: only the blur differs. It must smear the vertical edges.
    const withBlur = await edgeEnergy(blurred.out, 60, 270, 480);
    const without = await edgeEnergy(sharp.out, 60, 270, 480);
    expect(withBlur).toBeLessThan(without * 0.6);
    // A frame that does not move is identical in both renders' sharpness.
    const still = await edgeEnergy(blurred.out, 40, 270, 480);
    expect(still).toBeGreaterThan(without * 0.6);
  });

  it("pose le grain une fois sur une image floue : aussi net que sur une image fixe", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-grain-"));
    await ffmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=0x808080:s=540x960:r=30:d=3",
      "-y",
      join(dir, "g.mp4"),
    ]);
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 540,
        height: 960,
        fps: 30,
        video: { bitrateMbps: 40, preset: "veryfast" },
        audio: {},
        texture: { grain: 0.2 },
      },
      sources: { g: { path: "g.mp4", durationS: 3, hasAudio: false } },
      video: [
        {
          id: "main",
          clips: [
            { id: "c1", source: "g", in: 0, out: 1, at: 0 },
            { id: "c2", source: "g", in: 1, out: 2, at: 30 },
          ],
        },
      ],
      transitions: [{ id: "t1", atFrame: 30, preset: "whip-pan@1", durationFrames: 9 }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const out = join(dir, "o.mp4");
    const paint = vi.spyOn(TexturePainter.prototype, "paint");
    const log = await render(parsed.edl, { baseDir: dir, outPath: out });
    expect(log.motion.blurredFrames).toBeGreaterThan(3);
    // Once a frame, not once an instant of the shutter: it is the dearest part of a film look.
    expect(paint).toHaveBeenCalledTimes(log.frames);
    paint.mockRestore();
    /** Spread of the greys in the middle of a frame. */
    const grain = async (frame: number) => {
      const { stdout } = await ffmpeg([
        ...["-v", "error", "-i", out, "-vf", `select=eq(n\\,${frame}),crop=200:200,format=gray`],
        ...["-frames:v", "1", "-f", "rawvideo", "-"],
      ]);
      const mean = stdout.reduce((a, b) => a + b, 0) / stdout.length;
      return Math.sqrt(stdout.reduce((a, b) => a + (b - mean) ** 2, 0) / stdout.length);
    };
    const [still, blurred] = [await grain(10), await grain(28)];
    expect(still).toBeGreaterThan(3);
    expect(Math.abs(blurred / still - 1)).toBeLessThan(0.15);
  });

  it.each(["sous-titres", "titre plein cadre d'un thème"])(
    "garde intact par-dessus un glitch : %s",
    async (what) => {
      const word = { text: "GLITCH", fromFrame: 45, toFrame: 80 };
      const titled = what !== "sous-titres";
      const fx = await generateFixtures();
      const parsed = parseEdl({
        version: "1.2.0",
        output: {
          format: "short",
          width: 540,
          height: 960,
          fps: 30,
          video: { bitrateMbps: 8, preset: "veryfast" },
          audio: {},
          ...(titled && { theme: "magazine@1" }),
        },
        sources: { a: { path: fx.cam16x9, durationS: 6 }, b: { path: fx.cam9x16, durationS: 4 } },
        video: [
          {
            id: "main",
            clips: [
              { id: "c1", source: "a", in: 0, out: 2, at: 0 },
              { id: "c2", source: "b", in: 0, out: 1, at: 60 },
            ],
          },
        ],
        transitions: [{ id: "t1", atFrame: 60, preset: "glitch-cut@1", durationFrames: 6 }],
        ...(titled
          ? {
              graphics: [
                {
                  id: "g1",
                  type: "title",
                  style: "full",
                  lines: [{ accent: true, words: [word] }],
                  fromFrame: 40,
                  toFrame: 85,
                },
              ],
            }
          : { captions: [{ id: "k1", style: "karaoke-pop@1", fromFrame: 45, toFrame: 80, words: [word] }] }),
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const out = join(await mkdtemp(join(tmpdir(), "ck-captions-")), "c.mp4");
      const log = await render(parsed.edl, { baseDir: fx.dir, outPath: out });
      expect(log.motion.glitchFrames).toBe(6);
      expect(log.motion.captionFrames).toBe(titled ? 0 : 35);
      // Highlight yellow pixels of the spoken word: same on the glitch's peak (60) as after it (70).
      const yellow = async (frame: number) => {
        const { stdout } = await ffmpeg([
          "-v",
          "error",
          "-i",
          out,
          "-vf",
          `select='eq(n,${frame})',format=rgb24`,
          "-frames:v",
          "1",
          "-f",
          "rawvideo",
          "-",
        ]);
        let n = 0;
        for (let i = 0; i < stdout.length; i += 3)
          if (
            (stdout[i] as number) > 200 &&
            (stdout[i + 1] as number) > 180 &&
            (stdout[i + 2] as number) < 140
          )
            n++;
        return n;
      };
      const during = await yellow(60);
      const after = await yellow(70);
      expect(after).toBeGreaterThan(300);
      expect(during / after).toBeGreaterThan(0.85);
      expect(during / after).toBeLessThan(1.15);
    },
  );
});

describe("transition négatif (flash-invert)", () => {
  const [W, H] = [270, 480];
  let plain: Buffer;
  let flashed: Buffer;
  let plainOut: string;
  let out: string;

  let naked: Buffer;

  async function renderCuts(transitions: EdlInput["transitions"], overlays = true) {
    const fx = await generateFixtures();
    const clip = (id: string, source: string, at: number, frames: number) => ({
      id,
      source,
      in: at / 24,
      out: (at + frames) / 24,
      at,
    });
    const parsed = parseEdl({
      version: "1.6.0",
      output: {
        format: "short",
        width: W,
        height: H,
        fps: 24,
        video: { bitrateMbps: 8, preset: "veryfast" },
        audio: {},
      },
      sources: { a: { path: fx.cam16x9, durationS: 6 }, b: { path: fx.cam9x16, durationS: 4 } },
      video: [
        {
          id: "main",
          clips: [
            clip("c1", "a", 0, 24),
            clip("c2", "b", 24, 8),
            clip("c3", "a", 32, 8),
            clip("c4", "b", 40, 24),
          ],
        },
      ],
      transitions,
      // A title over the first cut, a caption over the last one.
      graphics: !overlays
        ? []
        : [
            {
              id: "g1",
              type: "title",
              style: "over",
              fromFrame: 8,
              toFrame: 30,
              lines: [{ accent: true, words: [{ text: "NEGATIF", fromFrame: 8 }] }],
            },
          ],
      captions: !overlays
        ? []
        : [
            {
              id: "k1",
              style: "karaoke-pop@1",
              fromFrame: 32,
              toFrame: 56,
              words: [{ text: "NEGATIF", fromFrame: 32, toFrame: 56 }],
            },
          ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const path = join(await mkdtemp(join(tmpdir(), "ck-invert-")), "i.mp4");
    await render(parsed.edl, { baseDir: fx.dir, outPath: path });
    const { stdout } = await ffmpeg(["-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    return { path, pixels: stdout };
  }

  beforeAll(async () => {
    const bare = await renderCuts([]);
    plain = bare.pixels;
    plainOut = bare.path;
    const made = await renderCuts(
      [24, 32, 40].map((atFrame, i) => ({
        id: `t${i}`,
        atFrame,
        preset: "flash-invert@1",
        durationFrames: 2,
      })),
    );
    flashed = made.pixels;
    out = made.path;
    naked = (await renderCuts([], false)).pixels;
  });

  const gray = (p: Buffer, i: number) =>
    0.2126 * (p[i] as number) + 0.7152 * (p[i + 1] as number) + 0.0722 * (p[i + 2] as number);

  it("le sous-titre ne bouge pas d'un rendu à l'autre, un titre dans la même police ou non", () => {
    // The last caption's frames, away from the cuts: the first render of the process against the second.
    const size = W * H * 3;
    for (const f of [36, 44, 50]) {
      let off = 0;
      for (let i = f * size; i < (f + 1) * size; i += 3)
        if (Math.abs(gray(flashed, i) - gray(plain, i)) > 40) off++;
      expect(off, `image ${f}`).toBeLessThan(20);
    }
  });

  it("inverse les 2 images autour de chaque coupe, titres et sous-titres compris, et elles seules", () => {
    const size = W * H * 3;
    expect(flashed.length).toBe(64 * size);
    const hit = new Set([23, 24, 31, 32, 39, 40]);
    for (let f = 0; f < 64; f++) {
      let off = 0;
      let coloured = 0;
      for (let i = f * size; i < (f + 1) * size; i += 3) {
        const want = hit.has(f) ? 255 - gray(plain, i) : gray(plain, i);
        if (Math.abs(gray(flashed, i) - want) > 40) off++;
        const [r, g, b] = flashed.subarray(i, i + 3);
        if (
          Math.max(r as number, g as number, b as number) - Math.min(r as number, g as number, b as number) >
          40
        )
          coloured++;
      }
      expect(off / (W * H), `image ${f}`).toBeLessThan(0.01);
      if (hit.has(f)) expect(coloured / (W * H), `image ${f} grise`).toBeLessThan(0.001);
    }
  });

  it("le titre et le sous-titre sont bien dessinés sur les images inversées", () => {
    const size = W * H * 3;
    // The title is on around the first cut, the caption around the last one.
    for (const f of [23, 24, 39, 40]) {
      let drawn = 0;
      for (let i = f * size; i < (f + 1) * size; i += 3)
        if (Math.abs(gray(flashed, i) - (255 - gray(naked, i))) > 40) drawn++;
      expect(drawn / (W * H), `image ${f}`).toBeGreaterThan(0.005);
    }
  });

  it("3 transitions en 1 s : image.flashes le signale sur le rendu (les coupes seules passent)", async () => {
    expect((await checkFlashes(plainOut)).status).toBe("pass");
    const r = await checkFlashes(out);
    expect(r.status).toBe("fail");
    expect(r.violations[0]?.message).toMatch(/4 flashs en une seconde/);
  });
});
