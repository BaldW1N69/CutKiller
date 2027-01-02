import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ffmpeg } from "@cutkiller/media";
import { describe, expect, it } from "vitest";
import { blenderPlaces, faceHoles, particleGraph, shares } from "../src/particles";

describe("particles", () => {
  it("runs the Blender the user names, and no other", async () => {
    expect(await blenderPlaces({ CUTKILLER_BLENDER: "/x/blender" }, "linux")).toEqual(["/x/blender"]);
    expect(await blenderPlaces({}, "linux")).toEqual(["blender"]);
    expect((await blenderPlaces({}, "darwin")).at(-1)).toContain("Blender.app");
  });

  it("shares the pictures between several Blenders, each picture once", () => {
    for (const [frames, cores, runs] of [
      [90, 4, 4],
      [90, 16, 6],
      [1, 16, 2],
      [5, 1, 2],
    ] as const) {
      const all = shares(frames, cores);
      expect(all.length).toBe(runs);
      for (const layer of ["back", "front"]) {
        const seen = all.filter((s) => s.layer === layer).flatMap((s) => s.pictures);
        expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: frames }, (_, i) => i + 1));
      }
    }
  });

  it("leaves a hole over each face, where it is at that moment", () => {
    const samples = [
      { t: 0, faces: [{ x: 0.1, y: 0.2, w: 0.2, h: 0.3, score: 0.9 }] },
      { t: 1, faces: [{ x: 0.7, y: 0.2, w: 0.2, h: 0.3, score: 0.9 }] },
    ];
    const size = { from: 0, fps: 10, width: 640, height: 320 };
    const holes = faceHoles(samples, { ...size, frames: 11 });
    if (!holes) throw new Error("no holes");
    const at = (frame: number, x: number, y: number) =>
      holes.data[
        (frame * holes.height + Math.floor(y * holes.height)) * holes.width + Math.floor(x * holes.width)
      ];
    expect([at(0, 0.2, 0.35), at(0, 0.8, 0.35), at(10, 0.8, 0.35), at(10, 0.2, 0.35)]).toEqual([
      0, 255, 0, 255,
    ]);
    expect(faceHoles([{ t: 0, faces: [] }], { ...size, frames: 1 })).toBeUndefined();
  });

  it("shows dust where the picture is lit, hardly in the dark", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dust-"));
    const colour = (c: string, out: string, vf = "null") =>
      ffmpeg([
        ...["-v", "error", "-y", "-f", "lavfi", "-i", `color=${c}:s=160x40:r=10`],
        ...["-vf", vf, "-frames:v", "2", join(dir, out)],
      ]);
    // Dark on the left, grey on the right; particles everywhere.
    await colour("black", "video.mkv", "format=gbrp,drawbox=x=80:w=80:h=40:color=0x808080:t=fill");
    await colour("0xC0C0C0", "far%04d.png");
    await colour("black", "near%04d.png");
    const out = join(dir, "out.rgb");
    await ffmpeg([
      ...["-v", "error", "-y", "-i", join(dir, "video.mkv")],
      ...["-framerate", "10", "-i", join(dir, "far%04d.png")],
      ...["-framerate", "10", "-i", join(dir, "near%04d.png")],
      "-filter_complex",
      particleGraph({ width: 160, height: 40, fps: 10, first: 0, person: false, glow: false, lit: true }),
      ...["-map", "[out]", "-f", "rawvideo", "-pix_fmt", "rgb24", out],
    ]);
    const data = await readFile(out);
    const at = (x: number) => data[(20 * 160 + x) * 3] as number;
    expect(at(10)).toBeLessThan(45);
    expect(at(150)).toBeGreaterThan(200);
  });

  it("hides the far particles behind the person, not the near ones, and only in the stretch", async () => {
    const dir = await mkdtemp(join(tmpdir(), "particles-"));
    const colour = (c: string, out: string, frames: number, vf = "null") =>
      ffmpeg([
        ...["-v", "error", "-y", "-f", "lavfi", "-i", `color=${c}:s=64x32:r=10`],
        ...["-vf", vf, "-frames:v", String(frames), join(dir, out)],
      ]);
    // Grey video; far particles everywhere in red; near ones green on the top half; the person on the left.
    await colour("0x404040", "video.mkv", 6, "format=gbrp");
    await colour("0xC00000", "far%04d.png", 4);
    await colour("black", "near%04d.png", 4, "drawbox=w=64:h=16:color=0x00C000:t=fill");
    await colour("black", "matte.mkv", 4, "format=gray,drawbox=w=32:h=32:color=white:t=fill");
    // A face at the top right: no near particle there.
    await colour("white", "faces.mkv", 4, "format=gray,drawbox=x=48:y=0:w=16:h=8:color=black:t=fill");
    const out = join(dir, "out.rgb");
    await ffmpeg([
      ...["-v", "error", "-y", "-i", join(dir, "video.mkv")],
      ...["-framerate", "10", "-i", join(dir, "far%04d.png")],
      ...["-framerate", "10", "-i", join(dir, "near%04d.png")],
      ...["-i", join(dir, "matte.mkv"), "-i", join(dir, "faces.mkv")],
      "-filter_complex",
      particleGraph({ width: 64, height: 32, fps: 10, first: 1, person: true, faces: true }),
      ...["-map", "[out]", "-f", "rawvideo", "-pix_fmt", "rgb24", out],
    ]);
    const data = await readFile(out);
    expect(data.length).toBe(6 * 64 * 32 * 3);
    const at = (frame: number, x: number, y: number) =>
      [...data.subarray((frame * 64 * 32 + y * 64 + x) * 3).subarray(0, 3)] as [number, number, number];
    const close = (got: number[], want: number[]) => {
      for (const [k, v] of got.entries()) expect(Math.abs(v - (want[k] as number))).toBeLessThan(14);
    };
    // Before and after the stretch: the video, untouched.
    close(at(0, 8, 24), [64, 64, 64]);
    close(at(5, 40, 24), [64, 64, 64]);
    // On the person, the far red is hidden; beside them it shows; the near green is on both.
    close(at(2, 8, 24), [64, 64, 64]);
    expect(at(2, 56, 24)[0]).toBeGreaterThan(180);
    expect(at(2, 8, 6)[1]).toBeGreaterThan(180);
    expect(at(2, 40, 6)[1]).toBeGreaterThan(180);
    expect(at(2, 56, 4)[1]).toBeLessThan(80);
  });
});
