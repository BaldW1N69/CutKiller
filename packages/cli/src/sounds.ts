/**
 * The user's own sounds: any audio file dropped in one of five folders of
 * `<config>/sons/` (%APPDATA%\\cutkiller\\sons on Windows, ~/.config/cutkiller/sons elsewhere),
 * named after the moment it is for. Each file is trimmed, levelled and measured once, then
 * plays in place of the sounds shipped with the repository. Nothing leaves the computer.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { prepareSample } from "@cutkiller/audio";
import { type StyleProfile, tr } from "@cutkiller/core";
import { decodeStereo, writeWavF32 } from "@cutkiller/media";
import { userConfigDir } from "@cutkiller/style";

/** Folder names, with how much of a sound is kept before and after its loudest instant (s). */
const ROLES = {
  /** Transitions, pictures coming in. */
  passage: { beforeS: 0.6, afterS: 0.9 },
  /** Titles, quotes, cards. */
  titre: { beforeS: 0.4, afterS: 0.8 },
  /** Lists, figures, words popping in. */
  detail: { beforeS: 0.2, afterS: 0.6 },
  /** A new section, just before the cut… */
  montee: { beforeS: 2, afterS: 0.3 },
  /** …and on it. */
  chute: { beforeS: 0.3, afterS: 2.4 },
} as const;
type Role = keyof typeof ROLES;
export type UserSounds = Partial<Record<Role, string[]>>;

const AUDIO = new Set([".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aif", ".aiff", ".opus"]);
const RATE = 48_000;

/** Prepares the new files of the user's folders; returns the preset of every file present, by moment. */
export async function userSounds(dir = join(userConfigDir(), "sons")): Promise<UserSounds> {
  const found: UserSounds = {};
  const out = join(dir, ".presets", "sfx");
  for (const role of Object.keys(ROLES) as Role[]) {
    const folder = join(dir, role);
    if (!existsSync(folder)) continue;
    const refs: string[] = [];
    for (const file of (await readdir(folder)).filter((f) => AUDIO.has(extname(f).toLowerCase())).sort()) {
      const data = await readFile(join(folder, file));
      const slug = basename(file, extname(file))
        .normalize("NFD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24);
      const hash = createHash("sha256").update(role).update(data).digest("hex").slice(0, 10);
      const name = `perso-${slug ? `${slug}-` : ""}${hash}`.replace(/-+/g, "-");
      const json = join(out, `${name}@1.0.0.json`);
      if (!existsSync(json)) {
        const sound = await decodeStereo(join(folder, file), RATE)
          .then((s) => prepareSample(s, RATE, ROLES[role]))
          .catch(() => undefined);
        if (!sound) {
          console.error(tr(`⚠ unreadable or silent sound: ${file}`, `⚠ son illisible ou muet : ${file}`));
          continue;
        }
        await mkdir(out, { recursive: true });
        const { samples, durationMs, hitMs } = sound;
        await writeWavF32(join(out, `${name}.wav`), { rate: RATE, channels: 2, samples });
        // Written last and in one go: a preset always has its sound, even with two edits at once.
        const params = { type: "sample", file: `${name}.wav`, durationMs, hitMs };
        const preset = { name, version: "1.0.0", kind: "sfx", description: file, params };
        const part = `${json}.${process.pid}.part`;
        await writeFile(part, JSON.stringify(preset, null, 2));
        await rename(part, json);
      }
      if (!refs.includes(`${name}@1`)) refs.push(`${name}@1`);
    }
    if (refs.length > 0) found[role] = refs;
  }
  return found;
}

/**
 * The profile with the user's sounds in place of its own. A single one takes turns with the
 * profile's. `key` (the edit) picks where a long list starts: not the same sounds in every video.
 */
export function withUserSounds(profile: StyleProfile, sounds: UserSounds, key = ""): StyleProfile {
  const sfx = profile.audio.sfx;
  const start = createHash("sha256").update(key).digest().readUInt32BE(0);
  const pick = (role: Role, own: string[]) => {
    const mine = sounds[role];
    if (!mine) return own;
    const turned = mine.map((_, i) => mine[(start + i) % mine.length] as string);
    return turned.length > 1 ? turned : [...turned, ...own];
  };
  const one = (role: Role, own: string | undefined) => own && (pick(role, [own])[0] as string);
  const passage = sfx.image === undefined ? undefined : pick("passage", [sfx.image].flat());
  const sweep = sounds.passage && passage?.[0];
  const m = sfx.motion;
  const [rise, drop, ...rest] = sfx.sectionChange;
  return {
    ...profile,
    audio: {
      ...profile.audio,
      sfx: {
        ...sfx,
        transitions: Object.fromEntries(
          Object.entries(sfx.transitions).map(([type, ref]) => [
            type,
            type === "glitch" ? ref : (sweep ?? ref),
          ]),
        ),
        ...(sfx.graphic ? { graphic: one("detail", sfx.graphic) } : {}),
        ...(passage ? { image: passage } : {}),
        sectionChange:
          rise && drop
            ? [one("montee", rise) ?? rise, one("chute", drop) ?? drop, ...rest]
            : sfx.sectionChange,
        ...(m
          ? {
              motion: {
                ...m,
                ...(m.text ? { text: pick("titre", m.text) } : {}),
                ...(m.card ? { card: pick("titre", m.card) } : {}),
                ...(m.number ? { number: pick("detail", m.number) } : {}),
                ...(m.list ? { list: pick("detail", m.list) } : {}),
              },
            }
          : {}),
      },
    },
  };
}
