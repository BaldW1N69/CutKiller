import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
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
  /** The particles do not follow the camera of the shot. */
  "no-follow"?: boolean | undefined;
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

/** What the `camera-path` task reads: one `[right, down, size, turn]` per picture. */
interface CameraPath {
  moves: [number, number, number, number][];
  lost: number;
  travel: number;
}
const MOVES = 0.02; // in widths of the picture: under it, a camera on its feet

/** Blender sets each picture up on one core: the pictures are shared between several of them. */
export function shares(frames: number, cores: number): { layer: "back" | "front"; pictures: number[] }[] {
  const each = Math.min(frames, Math.max(1, Math.min(3, Math.floor(cores / 2))));
  return (["back", "front"] as const).flatMap((layer) =>
    Array.from({ length: each }, (_, k) => ({
      layer,
      pictures: Array.from({ length: frames }, (_, f) => f + 1).filter((f) => f % each === k),
    })),
  );
}

/** Faces seen at moments of the video, as the `subjects` task gives them (boxes in fractions). */
export interface FaceSample {
  t: number;
  faces: { x: number; y: number; w: number; h: number; score: number }[];
}
const HOLES = 8; // the mask is this many times smaller than the picture, then softened by the scaling
const SEEN = 0.7;

/**
 * Grey pictures of the stretch, white everywhere but over the faces: the near particles are
 * multiplied by them, so that none of them lands on a face. Undefined when no face is seen.
 */
export function faceHoles(
  samples: readonly FaceSample[],
  o: { from: number; fps: number; frames: number; width: number; height: number },
): { data: Buffer; width: number; height: number } | undefined {
  const [w, h] = [Math.max(2, Math.round(o.width / HOLES)), Math.max(2, Math.round(o.height / HOLES))];
  const data = Buffer.alloc(w * h * o.frames, 255);
  let any = false;
  for (let f = 0; f < o.frames; f++) {
    const t = o.from + f / o.fps;
    // Every place a face takes around this moment: it moves between two looks.
    const faces = samples.filter((s) => Math.abs(s.t - t) <= 0.25).flatMap((s) => s.faces);
    for (const face of faces) {
      if (face.score < SEEN) continue;
      any = true;
      const [cx, cy, rx, ry] = [face.x + face.w / 2, face.y + face.h / 2, face.w * 0.8, face.h * 0.75];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const d = Math.hypot(((x + 0.5) / w - cx) / rx, ((y + 0.5) / h - cy) / ry);
          const v = Math.round(255 * Math.min(1, Math.max(0, (d - 1) / 0.35)));
          const i = (f * h + y) * w + x;
          if (v < (data[i] as number)) data[i] = v;
        }
    }
  }
  return any ? { data, width: w, height: h } : undefined;
}

/**
 * The stretch, the particles and the person cut out, as one FFmpeg graph. Particles are light, so
 * they are screened on the picture: black changes nothing. The far ones pass behind the person.
 * Inputs: the video, the far pictures, the near ones, then the matte of the stretch and the mask
 * of the faces, if there are some.
 */
export function particleGraph(o: {
  height: number;
  width: number;
  fps: number;
  first: number;
  person: boolean;
  faces?: boolean;
  /** A halo around each: embers and lit dust have one, snow does not. */
  glow?: boolean;
  /** Seen only where the picture is lit, as dust is. */
  lit?: boolean;
}): string {
  // Black before the stretch and after it: screened or as a matte, it does nothing.
  const placed = `fps=${o.fps},scale=${o.width}:${o.height},tpad=start=${o.first}:color=black:stop=-1:stop_mode=add`;
  const glow = (from: number, name: string) =>
    o.glow === false
      ? `[${from}:v]${placed},format=gbrp[${name}]`
      : `[${from}:v]${placed},format=gbrp,split[${name}a][${name}b];` +
        `[${name}b]gblur=sigma=${(o.height / 110).toFixed(1)}[${name}g];[${name}a][${name}g]blend=all_mode=addition[${name}]`;
  const screen = "blend=all_mode=screen:shortest=1";
  const name = (n: string) => (o.lit ? `${n}-lit` : n);
  const [far, near] = [name("far"), name(o.faces ? "spared" : "near")];
  return [
    glow(1, "far"),
    glow(2, "near"),
    ...(o.faces
      ? [
          `[${o.person ? 4 : 3}:v]${placed},format=gbrp[faces]`,
          "[near][faces]blend=all_mode=multiply:shortest=1[spared]",
        ]
      : []),
    `[0:v]fps=${o.fps},format=gbrp${o.person ? ",split[picture][self]" : "[picture]"}`,
    ...(o.lit
      ? [
          // The light of the picture, softened: black where it is dark.
          "[picture]split[shown][light]",
          `[light]format=gray,gblur=sigma=${(o.height / 40).toFixed(1)},lut=c0='clip((val-25)*3\\,30\\,255)',` +
            "format=gbrp,split[light1][light2]",
          "[far][light1]blend=all_mode=multiply[far-lit]",
          `[${o.faces ? "spared" : "near"}][light2]blend=all_mode=multiply[${near}]`,
        ]
      : []),
    ...(o.person
      ? [
          `[3:v]${placed},format=gray[matte]`,
          "[self][matte]alphamerge[person]",
          `[${o.lit ? "shown" : "picture"}][${far}]${screen}[behind]`,
          "[behind][person]overlay=format=gbrp:shortest=1[middle]",
          `[middle][${near}]${screen},format=yuv420p[out]`,
        ]
      : [
          `[${o.lit ? "shown" : "picture"}][${far}]${screen}[behind]`,
          `[behind][${near}]${screen},format=yuv420p[out]`,
        ]),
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
    const { moves, travel, lost } = await runWorker<CameraPath>("camera-path", {
      path,
      start: from,
      frames,
      fps,
      ...(person.cover > 0.005 ? { matte } : {}),
    });
    const follows = !o["no-follow"] && travel > MOVES;
    const way = join(work, "path.json");
    if (follows) await writeFile(way, JSON.stringify(moves));
    console.error(
      tr(`… Blender draws ${frames} pictures, twice`, `… Blender dessine ${frames} images, deux fois`),
    );
    const t0 = performance.now();
    const drawn = await Promise.all(
      shares(frames, cpus().length).map(({ layer, pictures }) =>
        run(exe, [
          ...["-b", "--factory-startup", "--python-exit-code", "1", "-P", SCENE, "--"],
          ...[`kind=${kind}`, `out=${work}`, `frames=${frames}`, `fps=${fps}`],
          ...[`w=${probe.width}`, `h=${probe.height}`, `amount=${Number(o.amount ?? 1)}`],
          // The camera of the shot alone moves them: no drift of our own on top.
          ...(follows ? [`path=${way}`, "dolly=0"] : []),
          ...[`layer=${layer}`, `f=${pictures.join(",")}`],
        ]),
      ),
    );
    const card = /drawn by (.+)/.exec(drawn[0]?.stdout.toString() ?? "")?.[1]?.trim() ?? "?";
    const minutes = ((performance.now() - t0) / 60000).toFixed(1);
    await mkdir(dirname(resolve(out)), { recursive: true });
    const shown = person.cover > 0.005;
    const { samples } = await runWorker<{ samples: FaceSample[] }>("subjects", { path, fps: 5 });
    const holes = faceHoles(samples, { from, fps, frames, width: probe.width, height: probe.height });
    const mask = join(work, "faces.raw");
    if (holes) await writeFile(mask, holes.data);
    const rate = ["-framerate", String(fps)];
    await ffmpeg([
      ...["-v", "error", "-y", "-i", path],
      ...[...rate, "-i", join(work, "back", "%04d.png")],
      ...[...rate, "-i", join(work, "front", "%04d.png")],
      ...(shown ? ["-i", matte] : []),
      ...(holes
        ? ["-f", "rawvideo", "-pix_fmt", "gray", "-s", `${holes.width}x${holes.height}`, ...rate, "-i", mask]
        : []),
      "-filter_complex",
      particleGraph({
        width: probe.width,
        height: probe.height,
        fps,
        first,
        person: shown,
        faces: holes !== undefined,
        glow: kind !== "snow",
        lit: kind === "dust",
      }),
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
      ...(follows
        ? [tr("they follow the camera of the shot", "elles suivent la caméra du plan")]
        : o["no-follow"]
          ? []
          : [tr("the camera of the shot is still", "la caméra du plan ne bouge pas")]),
      ...(!o["no-follow"] && lost > 0.1
        ? [
            tr(
              `⚠ camera not read on ${Math.round(lost * 100)} % of the pictures: look at the result`,
              `⚠ caméra illisible sur ${Math.round(lost * 100)} % des images : à vérifier à l'œil`,
            ),
          ]
        : []),
      ...(holes ? [tr("the near ones spare the faces", "les proches épargnent les visages")] : []),
    ].join("\n");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
