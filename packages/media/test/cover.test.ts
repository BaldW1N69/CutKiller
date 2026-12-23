import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ffmpeg, probeSource } from "../src";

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
