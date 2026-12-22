// Technical proof of HyperFrames as the engine of the animated layers (docs/research/hyperframes-mesures.md).
// Installs the pinned engine in a folder, renders one block as a transparent ProRes 4444 clip, checks its alpha.
//
//   node packages/hyperframes/probe/probe.mjs "Mes vidéos é"
//
// Everything third-party (HyperFrames, its browser, GSAP, the block) is downloaded into that folder, never
// into the repository. Needs Node ≥ 22.19 and FFmpeg. Exit code ≠ 0 when a check fails.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkAlpha } from "./alpha.mjs";
import { buildPage } from "./page.mjs";

const HYPERFRAMES = "0.10.60";
const GSAP = "3.14.2";
const BLOCK = {
  name: "per-word-rise",
  // The tag, not `hyperframes add`: that command takes the blocks from `main`, which moves.
  url: `https://raw.githubusercontent.com/heygen-com/hyperframes/v${HYPERFRAMES}/registry/components/per-word-rise/per-word-rise.html`,
  sha256: "e093265396dba184e2b451eb8154d7bbf3d80a49edd33d3a84d6676702a190f7",
};
const GSAP_CDN = `https://cdn.jsdelivr.net/npm/gsap@${GSAP}/dist/gsap.min.js`;

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const DURATION_S = 2.5;
const STILL_S = 2.2; // every word has landed
const TEXT_COLOUR = [255, 225, 77];

const home = resolve(process.argv[2] ?? ".cache/motion probe é");
const engine = join(home, "moteur");
const project = join(home, "projet");
const layer = join(home, "calque été.mov");
const env = {
  ...process.env,
  DO_NOT_TRACK: "1",
  HYPERFRAMES_NO_TELEMETRY: "1",
  HYPERFRAMES_CACHE_DIR: join(home, "cache"),
  HYPERFRAMES_CONFIG_DIR: join(home, "config"),
};
// The pinned browser, not the machine's: HyperFrames would follow these first.
for (const name of ["PUPPETEER_EXECUTABLE_PATH", "CHROME_PATH", "CHROME_BIN"]) delete env[name];
const timings = {};

/** Seconds taken by `step`, kept for the report. */
async function timed(name, step) {
  const start = performance.now();
  const result = await step();
  timings[name] = Math.round((performance.now() - start) / 100) / 10;
  console.log(`✔ ${name} : ${timings[name]} s`);
  return result;
}

function hyperframes(...args) {
  // Through node, not npx: no .cmd file, so no shell quoting of the paths on Windows.
  const cli = join(engine, "node_modules/hyperframes/bin/hyperframes.mjs");
  const run = spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8", timeout: 600_000 });
  if (run.status !== 0)
    throw new Error(`hyperframes ${args[0]} : code ${run.status}\n${run.stdout}\n${run.stderr}`);
  return `${run.stdout}${run.stderr}`;
}

const ffmpeg = (args) =>
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { maxBuffer: 64 * 1024 * 1024 });

function megabytes(dir) {
  let bytes = 0;
  if (existsSync(dir))
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) bytes += statSync(join(entry.parentPath, entry.name)).size;
  return Math.round(bytes / 1e5) / 10;
}

function install() {
  mkdirSync(engine, { recursive: true });
  writeFileSync(join(engine, "package.json"), '{ "private": true }\n');
  // `npm` is npm.cmd on Windows and needs a shell there: one constant command, the folder goes through cwd.
  execFileSync(
    `npm install --ignore-scripts --save-exact --no-audit --no-fund hyperframes@${HYPERFRAMES} gsap@${GSAP}`,
    { cwd: engine, env, shell: true, stdio: "inherit" },
  );
}

async function writeProject() {
  const blocks = join(project, "blocks");
  mkdirSync(blocks, { recursive: true });
  const response = await fetch(BLOCK.url);
  if (!response.ok) throw new Error(`${BLOCK.url} : ${response.status}`);
  const source = await response.text();
  const sha256 = createHash("sha256").update(source).digest("hex");
  if (sha256 !== BLOCK.sha256) throw new Error(`${BLOCK.name} : empreinte inattendue ${sha256}`);
  // Nothing is downloaded during a render: GSAP comes from the npm package, next to the block.
  writeFileSync(join(blocks, `${BLOCK.name}.html`), source.replaceAll(GSAP_CDN, "gsap.min.js"));
  writeFileSync(
    join(blocks, "gsap.min.js"),
    readFileSync(join(engine, "node_modules/gsap/dist/gsap.min.js")),
  );
  writeFileSync(
    join(project, "index.html"),
    buildPage({
      width: WIDTH,
      height: HEIGHT,
      fps: FPS,
      durationS: DURATION_S,
      theme: {
        "--bg": "transparent",
        "--brand": `rgb(${TEXT_COLOUR.join(", ")})`,
        "--font-display": "Arial, sans-serif",
      },
      mounts: [
        {
          block: BLOCK.name,
          variables: { text: `L'été "déjà" <œuvre>`, cues: "0.8,1.2,1.6" },
          startS: 0,
          durationS: DURATION_S,
        },
      ],
    }),
  );
}

function check() {
  const stream = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_packets",
        "-show_entries",
        "stream=codec_name,pix_fmt,width,height,nb_read_packets",
      ].concat(["-of", "json", layer]),
      { encoding: "utf8" },
    ),
  ).streams[0];
  const failures = [];
  if (!stream.pix_fmt.startsWith("yuva444p")) failures.push(`format ${stream.pix_fmt}, yuva444p* attendu`);
  if (stream.width !== WIDTH || stream.height !== HEIGHT)
    failures.push(`taille ${stream.width}×${stream.height}`);
  if (Number(stream.nb_read_packets) !== Math.round(DURATION_S * FPS))
    failures.push(`${stream.nb_read_packets} images au lieu de ${Math.round(DURATION_S * FPS)}`);

  const still = ["-ss", String(STILL_S), "-i", layer];
  const raw = ["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"];
  const red = ["-f", "lavfi", "-i", `color=red:s=${WIDTH}x${HEIGHT}:r=${FPS},format=gbrp`];
  const overlay = ["-filter_complex", "[0:v][1:v]overlay=format=gbrp"];
  const alpha = checkAlpha({
    layer: ffmpeg([...still, ...raw]),
    onRed: ffmpeg([...red, ...still, ...overlay, ...raw]),
    width: WIDTH,
    height: HEIGHT,
    text: TEXT_COLOUR,
  });
  ffmpeg([...red, ...still, ...overlay, "-frames:v", "1", join(home, "sur-rouge.png")]);

  // Nothing on screen yet on the first frame: the layer does not flash in.
  const first = ffmpeg(["-i", layer, ...raw]);
  let firstAlpha = 0;
  for (let i = 3; i < first.length; i += 4) firstAlpha = Math.max(firstAlpha, first[i]);
  if (firstAlpha !== 0) failures.push(`première image : alpha ${firstAlpha} au lieu de 0`);

  return { stream, ...alpha, failures: [...failures, ...alpha.failures] };
}

console.log(`Node ${process.version}, ${process.platform} ${process.arch}, dossier « ${home} »`);
await timed("installation npm", install);
await timed("navigateur", () => hyperframes("browser", "ensure", "--force"));
await timed("page et bloc", writeProject);
const log = await timed("rendu du calque", () =>
  hyperframes("render", project, "--format", "mov", "-o", layer),
);
const capture = log.split(/\r?\n/).find((line) => /\bcapture ·/.test(line));
const report = {
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  timings,
  megabytes: { npm: megabytes(engine), browser: megabytes(join(home, "cache", "chrome")) },
  capture: capture?.trim(),
  ...check(),
};
report.megabytes.layer = Math.round(statSync(layer).size / 1e5) / 10;
writeFileSync(join(home, "mesures.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
if (report.failures.length > 0) {
  console.error(`✖ transparence refusée :\n- ${report.failures.join("\n- ")}`);
  process.exit(1);
}
console.log("✔ calque transparent, sans halo");
