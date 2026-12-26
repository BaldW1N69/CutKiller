import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { darkEdge, ffmpeg, probeSource } from "../src";

it("un morceau avec une pochette reste un morceau", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ck-cover-"));
  try {
    const song = join(dir, "song.mp3");
    const inputs = ["sine=d=2", "color=red:s=64x64:d=0.04"].flatMap((i) => ["-f", "lavfi", "-i", i]);
    const cover = ["-c:v", "mjpeg", "-frames:v", "1", "-disposition:v", "attached_pic"];
    await ffmpeg(["-v", "error", ...inputs, "-map", "0:a", "-map", "1:v", ...cover, "-y", song]);
    expect(await probeSource(song)).toMatchObject({ hasVideo: false, hasAudio: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("la ligne noire qu'un enregistrement garde en haut est mesurée, des bandes de cinéma non", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ck-edge-"));
  try {
    const edgeOf = async (black: number) => {
      const path = join(dir, `${black}.mp4`);
      const picture = `color=gray:s=640x${360 - black}:d=1:r=10,pad=640:360:0:${black}:black`;
      await ffmpeg(["-v", "error", "-f", "lavfi", "-i", picture, "-pix_fmt", "yuv420p", "-y", path]);
      return darkEdge(await probeSource(path));
    };
    expect(await edgeOf(0)).toBe(0);
    expect(await edgeOf(4)).toBeCloseTo(4 / 360, 5);
    expect(await edgeOf(48)).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
