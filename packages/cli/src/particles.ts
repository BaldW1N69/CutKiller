import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { runWorker } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath, ffmpeg, probeSource, run } from "@cutkiller/media";
import { REPO_ROOT } from "@cutkiller/style";

export const PARTICLES = ["embers", "snow", "dust"] as const;
export type Particles = (typeof PARTICLES)[number];
const SCENE = join(REPO_ROOT, "effects", "particles", "scene.py");

export interface ParticleOptions {
  kind?: string | undefined;
  /** Seconds of the video; the whole of it without them. */
  from?: string | undefined;
  to?: string | undefined;
  /** 1 is the usual number of particles. */
  amount?: string | undefined;
  out?: string | undefined;
}

/** Where Blender may be, the one the user names first. It is run as its own program, never shipped. */
export async function blenderPlaces(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Promise<string[]> {
  if (env.CUTKILLER_BLENDER) return [env.CUTKILLER_BLENDER];
  const found = ["blender"];
  if (platform === "darwin") found.push("/Applications/Blender.app/Contents/MacOS/Blender");
  if (platform === "win32")
    for (const root of [env.ProgramFiles, env["ProgramFiles(x86)"]]) {
      if (!root) continue;
      const home = join(root, "Blender Foundation");
      const versions = await readdir(home).catch(() => []);
      for (const v of versions.sort().reverse()) found.push(join(home, v, "blender.exe"));
      found.push(join(root, "Steam", "steamapps", "common", "Blender", "blender.exe"));
    }
  return found;
}

/** A Blender of 5.0 or later. */
async function blender(): Promise<string> {
  for (const exe of await blenderPlaces(process.env, process.platform)) {
    if (exe !== "blender" && !existsSync(exe)) continue;
    const version = await run(exe, ["--version"]).then(
      (r) => Number(/Blender (\d+)/.exec(r.stdout.toString())?.[1] ?? 0),
      () => 0,
    );
    if (version >= 5) return exe;
  }
  throw new Error(
    tr(
      "Blender 5.0 or later not found: install it (blender.org) or set CUTKILLER_BLENDER to its path",
      "Blender 5.0 ou plus introuvable : l'installer (blender.org) ou donner son chemin dans CUTKILLER_BLENDER",
    ),
  );
}

/**
 * The stretch, the particles and the person cut out, as one FFmpeg graph. Particles are light, so
 * they are screened on the picture: black changes nothing. The far ones pass behind the person.
 * Inputs: the video, the far pictures, the near ones, and the matte of the stretch if there is one.
 */
export function particleGraph(o: {
  height: number;
  width: number;
  fps: number;
  first: number;
  person: boolean;
}): string {
  // Black before the stretch and after it: screened or as a matte, it does nothing.
  const placed = `fps=${o.fps},scale=${o.width}:${o.height},tpad=start=${o.first}:color=black:stop=-1:stop_mode=add`;
  const glow = (from: number, name: string) =>
    `[${from}:v]${placed},format=gbrp,split[${name}a][${name}b];` +
    `[${name}b]gblur=sigma=${(o.height / 110).toFixed(1)}[${name}g];[${name}a][${name}g]blend=all_mode=addition[${name}]`;
  const screen = "blend=all_mode=screen:shortest=1";
  return [
    glow(1, "far"),
    glow(2, "near"),
    `[0:v]fps=${o.fps},format=gbrp${o.person ? ",split[picture][self]" : "[picture]"}`,
    ...(o.person
      ? [
          `[3:v]${placed},format=gray[matte]`,
          "[self][matte]alphamerge[person]",
          `[picture][far]${screen}[behind]`,
          "[behind][person]overlay=format=gbrp:shortest=1[middle]",
          `[middle][near]${screen},format=yuv420p[out]`,
        ]
      : [`[picture][far]${screen}[behind]`, `[behind][near]${screen},format=yuv420p[out]`]),
  ].join(";");
}

/** `cutkiller particles`: embers, snow or dust in depth, drawn by Blender, around the person. */
export async function particlesText(video: string, o: ParticleOptions): Promise<string> {
  const path = confinePath(video);
  const kind = (o.kind ?? "embers") as Particles;
  if (!PARTICLES.includes(kind)) throw new Error(`--kind : ${PARTICLES.join(", ")}`);
  const probe = await probeSource(path);
  if (!probe.hasVideo || probe.still || !probe.width || !probe.height)
    throw new Error(tr("particles: a video is needed", "particules : il faut une vidéo"));
  const fps = Math.min(60, Math.round((probe.fps ?? 30) * 1000) / 1000);
  const [from, to] = [Number(o.from ?? 0), Math.min(probe.durationS, Number(o.to ?? probe.durationS))];
  if (!(from >= 0 && to > from))
    throw new Error(tr("--from and --to: seconds of the video", "--from et --to : des secondes de la vidéo"));
  const [first, frames] = [Math.round(from * fps), Math.max(1, Math.round((to - from) * fps))];
  const out = confinePath(o.out ?? join(dirname(path), `${basename(path, extname(path))}-${kind}.mp4`));
  const exe = await blender();
  const work = await mkdtemp(join(tmpdir(), "cutkiller-particles-"));
  try {
    const matte = join(work, "matte.mkv");
    console.error(tr("… the person, cut out", "… détourage de la personne"));
    const person = await runWorker<{ cover: number }>("matte", {
      spans: [{ path, start: from, frames }],
      fps,
      out: matte,
    });
    console.error(
      tr(`… Blender draws ${frames} pictures, twice`, `… Blender dessine ${frames} images, deux fois`),
    );
    const t0 = performance.now();
    const drawn = await run(exe, [
      ...["-b", "--factory-startup", "--python-exit-code", "1", "-P", SCENE, "--"],
      ...[`kind=${kind}`, `out=${work}`, `frames=${frames}`, `fps=${fps}`],
      ...[`w=${probe.width}`, `h=${probe.height}`, `amount=${Number(o.amount ?? 1)}`],
    ]);
    const card = /drawn by (.+)/.exec(drawn.stdout.toString())?.[1]?.trim() ?? "?";
    const minutes = ((performance.now() - t0) / 60000).toFixed(1);
    await mkdir(dirname(resolve(out)), { recursive: true });
    const shown = person.cover > 0.005;
    const rate = ["-framerate", String(fps)];
    await ffmpeg([
      ...["-v", "error", "-y", "-i", path],
      ...[...rate, "-i", join(work, "back", "%04d.png")],
      ...[...rate, "-i", join(work, "front", "%04d.png")],
      ...(shown ? ["-i", matte] : []),
      "-filter_complex",
      particleGraph({ width: probe.width, height: probe.height, fps, first, person: shown }),
      ...["-map", "[out]", "-map", "0:a?", "-c:a", "copy"],
      ...["-c:v", "libx264", "-preset", "medium", "-crf", "17", out],
    ]);
    return [
      `✔ ${out}`,
      tr(
        `${kind} from ${from.toFixed(1)} to ${to.toFixed(1)} s, drawn by ${card} in ${minutes} min`,
        `${kind} de ${from.toFixed(1)} à ${to.toFixed(1)} s, dessinées par ${card} en ${minutes} min`,
      ),
      shown
        ? tr("the far ones pass behind the person", "les plus lointaines passent derrière la personne")
        : tr("no person seen: all in front", "aucune personne vue : tout passe devant"),
    ].join("\n");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
