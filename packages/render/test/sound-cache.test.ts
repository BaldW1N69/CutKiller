import { mkdtemp, readFile, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type AudioMixLog, renderAudio } from "../src/audio";
import { soundOf } from "../src/sound-cache";

let dir: string;
let film: string;
let registry: PresetRegistry;
let edl: Edl;
const tone = (hz: number) =>
  ffmpeg([
    ...[
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `sine=f=${hz}:d=3`,
      "-f",
      "lavfi",
      "-i",
      "color=red:s=64x36:r=30:d=3",
    ],
    ...["-y", join(dir, "a.mp4")],
  ]);
const make = vi.fn(async (): Promise<AudioMixLog> => {
  const work = await mkdtemp(join(dir, "work-"));
  return renderAudio(edl, dir, `${film}.mix.wav`, work, registry, film);
});
/** Whether the sound of the edit had to be made. */
const made = async (e: Edl) => {
  make.mockClear();
  await soundOf(e, film, { baseDir: dir, registry }, make);
  return make.mock.calls.length === 1;
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-sound-"));
  film = join(dir, "film.mp4");
  registry = await PresetRegistry.load();
  await tone(440);
  const parsed = parseEdl({
    version: "1.6.0",
    output: { format: "long", width: 64, height: 36, fps: 30, video: { bitrateMbps: 1 }, audio: {} },
    sources: { a: { path: "a.mp4", durationS: 3, width: 64, height: 36, hasAudio: true } },
    video: [{ id: "main", clips: [{ id: "c", source: "a", in: 0, out: 2, at: 0 }] }],
    audio: [{ id: "sfx", clips: [{ id: "f", asset: "whoosh@1", in: 0, out: 0.4, at: 20 }] }],
    captions: [
      {
        ...{ id: "k", style: "karaoke-pop@1", fromFrame: 0, toFrame: 20 },
        words: [{ text: "UN", fromFrame: 0, toFrame: 20 }],
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  edl = parsed.edl;
});

describe("le son gardé à côté du film", () => {
  it("n'est refait que si ce qu'on entend change", async () => {
    expect(await made(edl)).toBe(true);
    const mix = await readFile(`${film}.mix.wav`);
    // A word, a drawing, the encoding of the pictures: seen, not heard.
    const seen = structuredClone(edl);
    (seen.captions[0]?.words[0] as { text: string }).text = "DEUX";
    seen.output.video.preset = "veryfast";
    expect(await made(seen)).toBe(false);
    expect((await readFile(`${film}.mix.wav`)).equals(mix)).toBe(true);

    const change = (f: (e: Edl) => void) => {
      const e = structuredClone(edl);
      f(e);
      return made(e);
    };
    expect(await change((e) => Object.assign(e.video[0]?.clips[0] ?? {}, { out: 1.9 }))).toBe(true);
    expect(await change((e) => Object.assign(e.audio[0]?.clips[0] ?? {}, { gainDb: -3 }))).toBe(true);
    expect(await change((e) => Object.assign(e.output.audio, { targetLufs: -16 }))).toBe(true);
    expect(await made(edl)).toBe(true);
    expect(await made(edl)).toBe(false);
  });

  it("est refait quand un rush est remplacé sous le même nom, ou qu'une piste est abîmée", async () => {
    await made(edl);
    await tone(660);
    expect(await made(edl)).toBe(true);
    expect(await made(edl)).toBe(false);
    await truncate(`${film}.voice.wav`, 1000);
    expect(await made(edl)).toBe(true);
  });
});
