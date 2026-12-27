/**
 * The sound a render leaves beside its film (`keepStems`), taken again by the next one when nothing
 * it is made of changed: a retouch of a word or a drawing does not mix the whole film again.
 */
import { createHash } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import type { Edl } from "@cutkiller/core";
import { ffmpeg, ffmpegBin, run } from "@cutkiller/media";
import type { PresetRegistry } from "@cutkiller/style";
import type { AudioMixLog } from "./audio";
import { contents } from "./piece-cache";
import { audioArgs } from "./video";

/** Bump whenever the same edit sounds otherwise. */
const MIXER = 1;
const FILES = ["mix.wav", "voice.wav", "music.wav", "music-dry.wav", "sfx.wav", "sound.m4a"];

/** The sound of a film as it is delivered, encoded once: that takes as long as mixing it. */
export const encodedSound = (film: string) => `${film}.sound.m4a`;

/** Everything the sound is made of: the edit without what is only seen, and what its files hold. */
async function soundKey(edl: Edl, baseDir: string, presets: PresetRegistry): Promise<string> {
  const { sources, audio, output } = edl;
  const version = (await run(ffmpegBin(), ["-version"])).stdout.toString();
  const heard = { sources, audio };
  const files = await contents(heard, baseDir, presets, new Map());
  const parts = [MIXER, version, output.fps, output.audio, heard, edl.video, files];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/** The files as they are now: a sound replaced or cut short since is not the one that was made. */
const stamps = (film: string) =>
  Promise.all(
    FILES.map(async (name) => {
      const file = await stat(`${film}.${name}`).catch(() => undefined);
      return file ? [name, file.size, file.mtimeMs] : [name];
    }),
  );

/**
 * The log of the sound of `film`: of the one already beside it when it is right, else of the one `make`
 * leaves there. `encodedSound` is then right too.
 */
export async function soundOf(
  edl: Edl,
  film: string,
  o: { baseDir: string; registry: PresetRegistry },
  make: () => Promise<AudioMixLog>,
): Promise<AudioMixLog> {
  const note = `${film}.sound.json`;
  const key = await soundKey(edl, o.baseDir, o.registry);
  try {
    const known = JSON.parse(await readFile(note, "utf8"));
    if (known.key === key && JSON.stringify(known.files) === JSON.stringify(await stamps(film)))
      return known.log;
  } catch {
    // None yet, or not readable: it is made.
  }
  const log = await make();
  await ffmpeg(["-v", "error", "-i", `${film}.mix.wav`, ...audioArgs(edl), "-y", encodedSound(film)]);
  // A file changed while it was heard: what was made is not what the key says.
  if ((await soundKey(edl, o.baseDir, o.registry)) === key)
    await writeFile(note, JSON.stringify({ key, files: await stamps(film), log }));
  return log;
}
