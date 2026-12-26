import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { envelopePeak, SFX_PREROLL_S, SfxParamsSchema, synthesize } from "@cutkiller/audio";
import { decodeStereo, writeWavF32 } from "@cutkiller/media";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userSounds, withUserSounds } from "../src/sounds";

const RATE = 48_000;
/** 0.4 s of silence, a 440 Hz burst with its peak 100 ms in, silence again. */
async function burst(path: string, level = 0.05, hz = 440) {
  const samples = new Float32Array(RATE * 2 * 2);
  for (let i = 0; i < RATE * 0.3; i++) {
    const t = i / RATE;
    const v =
      level * Math.min(1, t / 0.1) * Math.exp(-Math.max(0, t - 0.1) * 20) * Math.sin(2 * Math.PI * hz * t);
    samples[(i + RATE * 0.4) * 2] = v;
    samples[(i + RATE * 0.4) * 2 + 1] = v;
  }
  await writeWavF32(path, { rate: RATE, channels: 2, samples });
}

describe("sons enregistrés", () => {
  let config: string;
  beforeEach(async () => {
    config = await mkdtemp(join(tmpdir(), "ck-sons-"));
    vi.stubEnv("XDG_CONFIG_HOME", config);
    vi.stubEnv("APPDATA", config);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(config, { recursive: true, force: true });
  });
  const folder = async (role: string) => {
    const dir = join(config, "cutkiller", "sons", role);
    await mkdir(dir, { recursive: true });
    return dir;
  };

  it("les sons livrés se décodent, impact là où il est annoncé, même niveau à 3 dB près", async () => {
    const samples = (await PresetRegistry.load()).all().filter((p) => p.params.type === "sample");
    expect(samples.length).toBeGreaterThanOrEqual(12);
    for (const preset of samples) {
      const params = SfxParamsSchema.parse(preset.params);
      if (params.type !== "sample") continue;
      const sound = synthesize(params, RATE, await decodeStereo(params.file, RATE));
      expect(Math.abs(envelopePeak(sound.samples, RATE) - sound.hitSample) / RATE, preset.name).toBeLessThan(
        0.005,
      );
      expect(sound.samples.length / 2 / RATE).toBeCloseTo(SFX_PREROLL_S + params.durationMs / 1000, 3);
      const peak = sound.samples.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      expect(peak, preset.name).toBeGreaterThan(0.2);
      expect(peak, preset.name).toBeLessThan(0.9);
    }
  });

  it("un fichier déposé est coupé, remonté, mesuré, puis joué à la place des sons livrés", async () => {
    const dir = await folder("passage");
    await burst(join(dir, "Mon Été !.wav"));
    await burst(join(dir, "autre.wav"), 0.5, 300);
    await writeFile(join(dir, "notes.txt"), "rien");
    const sounds = await userSounds();
    expect(sounds.passage).toHaveLength(2);
    expect(sounds.titre).toBeUndefined();
    const registry = await PresetRegistry.load();
    const params = SfxParamsSchema.parse(registry.resolve(sounds.passage?.[0] as string).params);
    expect(params.durationMs).toBeLessThan(400);
    expect(Math.abs(params.hitMs - 100)).toBeLessThan(15);

    const base = await loadProfile("short");
    const { sfx } = withUserSounds(base, sounds, "a").audio;
    expect([...(sfx.image as string[])].sort()).toEqual([...(sounds.passage as string[])].sort());
    expect(sounds.passage).toContain(sfx.transitions.push);
    expect(sfx.motion).toEqual(base.audio.sfx.motion);
    expect(sfx.sectionChange).toEqual(base.audio.sfx.sectionChange);
  });

  it("un seul son alterne avec ceux du profil ; sans dossier, rien ne change", async () => {
    const base = await loadProfile("short");
    expect(withUserSounds(base, await userSounds())).toEqual(base);
    await burst(join(await folder("titre"), "tissu.wav"));
    const sounds = await userSounds();
    expect(withUserSounds(base, sounds).audio.sfx.motion?.text).toEqual([
      ...(sounds.titre as string[]),
      ...(base.audio.sfx.motion?.text ?? []),
    ]);
  });

  it("un fichier muet ou illisible est signalé et ignoré ; un montage garde ses sons après suppression", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = await folder("detail");
    await writeFile(join(dir, "faux.mp3"), "pas du son");
    await burst(join(dir, "muet.wav"), 0);
    const good = join(dir, "clic.wav");
    await burst(good);
    const [ref] = (await userSounds()).detail as string[];
    expect(error).toHaveBeenCalledTimes(2);
    await rm(good);
    expect((await userSounds()).detail).toBeUndefined();
    const params = SfxParamsSchema.parse((await PresetRegistry.load()).resolve(ref as string).params);
    expect(params.type === "sample" && basename(params.file)).toMatch(/^perso-clic-.*\.wav$/);
    error.mockRestore();
  });
});
