#!/usr/bin/env node
import "@cutkiller/render/windows-fonts";
import "@cutkiller/render/preload";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname as dirOf, join, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";
import { edlJsonSchema, fontLookLines, profileJsonSchema, tr } from "@cutkiller/core";
import { ffmpegVersion, probeSource } from "@cutkiller/media";
import type { Pace } from "@cutkiller/montage";
import {
  BEST_SCORE,
  captionLabels,
  compareFingerprints,
  fingerprint,
  fingerprintMarkdown,
  formatLabels,
  type Report,
  RULES,
  reportJsonSchema,
} from "@cutkiller/qa";
import { applyLooks, listLooks, loadProfile, PresetRegistry } from "@cutkiller/style";
import { calibrate, calibrationMarkdown } from "./calibrate";
import { decorText, readAsks } from "./decor";
import { doctor, doctorReport } from "./doctor";
import { loadUserEnv } from "./env";
import { fetchMusic } from "./music";
import { check, doRender, exportTimeline, placeDecor, plan, readEdl } from "./pipeline";

const USAGE_FR = `cutkiller <commande> [options]

  mcp                                       serveur MCP (stdio) pour Claude, Cursor, Codex…
  doctor                                    vérifie l'installation (FFmpeg, workers, modèles, GPU)
  probe <fichiers…>                         métadonnées des rushes
  plan <entrées…> -p <profil> -o edl.json   analyse + planification → EDL éditable
  validate <edl.json>                       vérifie une EDL (schéma + invariants)
  render <edl.json> -o out.mp4 [--draft]    rend une EDL
  export <edl.json> -o edit.otio|edit.xml   timeline pour DaVinci Resolve (.otio/.xml), Premiere Pro et Final Cut (.xml)
                                            graphismes en calques transparents (--no-layers : sans eux)
  parts <demande.json> -o <film.mp4>        les objets d'un plan s'allument, arrivent seuls ou laissent leur pose (docs/objets-du-plan.md)
  track <demande.json>                      suit des points d'un plan, pour y accrocher des noms (graphique « tracker »)
  filter <image|vidéo|edl.json> --with <filtre[:person|background][@début-fin]>… [-o sortie]
                                            filtres d'image ou de personne (docs/filtres.md) ; sans --with, la planche de tous les filtres
  object <nom en anglais | id> [-o dossier]  cherche un vrai objet 3D libre pour un gag, puis le télécharge
  decor <edl.json> <decors.json>            place la personne dans un décor filmé, avec des gags sur les mots choisis (docs/decors.md)
  check <vidéo> [--edl edl.json] -p <profil> [--json r.json] [--md r.md] [--min-score 65] [--min-technical 90] [--truth labels.txt]
  annotate <edl.json> -o labels.txt        mots surlignés à corriger à l'oreille (pistes d'étiquettes Audacity)
  music <recherche> [-o <dossier>]          musique libre (CC0 / CC BY : Jamendo avec JAMENDO_CLIENT_ID, Openverse) + crédit
  sfx <recherche> [-o <dossier>]            effet sonore enregistré sur Freesound (CC0 / CC BY, clé FREESOUND_API_KEY)
  auto <entrées…> -p <profil> -o <dossier> [--passage 12-20=dynamic]… [--broll b.mp4]… [--draft] [--min-score 65] [--min-technical 90]
  montage <plans…> --music <fichier|recherche> [--open plan.mp4[@2.5] [--from-start | --postcards [--sky ciel.mp4]… [--object fleur.mp4]]] [--title "A | B"] [--duration 20] [--variant 1] [--pace soft|moderate|driving] [--action] [--keep-sound] -p <profil> -o <video.mp4>
                                            montage sans parole qui suit la musique (8 à 60 s) : mosaïques, rafales, plans posés
  colour <vidéo> [--from slog3|clog3|vlog|applelog|hlg|pq…] [-o film.mov]   dit d'où vient la couleur ; avec -o, la ramène en Rec.709 (docs/couleur.md)
  colour-report <vidéo> [--from slog3…] [-o rapport.html]   mesure chaque plan : exposition, dominante, couleurs, peau, courbes (docs/couleur.md)
  joins <edit.edl.json> [-o autre.edl.json]   choisit chaque transition selon ce qui bouge de part et d'autre de la coupe, et dit pourquoi (docs/mouvement.md)
  colour-correct <vidéo> [--from slog3…] [--match] [--look auto|nom[:0.6]] [--plan corrige.json] [-o corrige.mp4]   corrige chaque plan (exposition, dominante, voile), accorde les plans d'une même scène (--match), puis pose un look si demandé, avec un avant/après (docs/couleur.md)
  motion-check <montage.edl.json> [--video film.mp4] [--fix] [--eye ok|"…"] [-o controle.html]   contrôle le mouvement du film (sauts, saccades, raccords, textes), chaque défaut à part ; --fix reprend les seuls fautifs (docs/mouvement.md)
  colour-check <étalonné> [--against original.mp4] [--plan corrige.json] [--fix] [--eye ok|"2: ciel trop vert"] [-o controle.html]   contrôle le film étalonné tel qu'il est écrit, chaque défaut à part ; --fix reprend les seuls plans fautifs (docs/couleur.md)
  particles <vidéo> [--kind embers|snow|dust] [--from s --to s] [--amount 1] [--no-follow] [-o out.mp4]   particules 3D (Blender), derrière et devant la personne
  camera <vidéo|photo> [--move parallax|travel-right|travel-left|crane-up|push-in|pull-out|dolly-zoom] [--at 0] [--duration 4] [--amount 1] [--size 1920x1080] [-o x.mp4]   met en mouvement un plan fixe ou une photo, en relief (docs/mouvement.md)
  looks                                     liste les styles d'image (--look)
  transitions [mot]                         liste les transitions (6 natives + 212 shaders gl-*), filtrables par mot
  reference <réf.mp4> [--against rendu.mp4] [--md r.md] [--json r.json]
                                            empreinte de style d'une vidéo (rythme, image, son), comparée à un rendu
  calibrate -o <dossier> [--only a,b]       calibre la QA : un défaut injecté par règle sur un montage propre
  schema --out <dossier>                    exporte les JSON Schemas (EDL, profil, rapport QA)

Profils : short (9:16), long (16:9), cinematic (16:9), cinematic-short (9:16), tutorial (captures d’écran 16:9), ou chemin vers un .yaml.
--music : « <recherche> » ajoute une musique libre trouvée sur Openverse (CC0 / CC BY), crédit dans credits.txt.
--draft : encodage rapide (preset veryfast) pour itérer.
--jobs n : processus de rendu en parallèle (par défaut : selon le processeur et la mémoire ; 1 = un seul).
--lang  : langue parlée (fr, en, es, de, it, pt, nl…) ; par défaut détectée automatiquement.
--target: <secondes> garde seulement les phrases les plus fortes jusqu'à cette durée (version courte d'une vidéo longue).
--ai    : Claude choisit les extraits (shorts, --target) et les animations (auto, plan, shorts) ; identifiants Anthropic requis.
--fast  : sans analyse de la parole ni des beats (assemblage brut).
--look  : polices (editorial, modern, classic, clean) et/ou style d'image (presets/look/) : film-print, bleach-grit (façon Fight Club), neon-80s (façon Vice City),
          teal-orange, night-blue (ville de nuit), cream (voyage), postcard (montagne, celui de --postcards), noir, clean ; « cutkiller looks » les décrit. Le style apporte sa texture (grain, halo…).
          Couleurs des titres et des mots forts : tirées des images ; "#RRGGBB" pour en imposer une, "#RRGGBB,#RRGGBB" pour deux.
--passage : <début>-<fin>=<style> (temps de la vidéo finie, secondes ou m:ss), répétable avec plan et auto : ce passage seul zoome, raccorde
          et anime autrement. Styles : cinematic, dynamic, documentary, shorts, storytelling, corporate, experimental.
--broll : plan d'illustration (répétable) : plans de coupe sur la parole, ou montage sur la musique s'il n'y a pas de parole
          (profils cinematic). Une vidéo sans parole est aussi traitée comme B-roll.
--broll-search : « <recherche> » plans de coupe libres (Pexels avec PEXELS_API_KEY, Pixabay avec PIXABAY_API_KEY, sinon Wikimedia Commons).
Images des mots-clés (profils short et long) : une image libre par mot-clé dit (Pexels, Wikimedia Commons, Openverse, NASA), crédits dans credits.txt ; --no-images pour s'en passer.
Animations (profils short et long) : listes, graphiques, chiffres et phrases dites, sans jamais couvrir un visage ; --no-motion pour s'en passer.
--min-technical : seuil sur la seule note technique (la note globale s'arrête à 80 : fichier propre 20, ce qu'on voit 35, éditorial 25).
Clés d'API : à écrire une fois dans ./.env ou dans le dossier de config (%APPDATA%\\cutkiller\\.env, ~/.config/cutkiller/.env).`;
const USAGE_EN = `cutkiller <command> [options]

  auto <inputs…> -p <profile> -o <dir> [--passage 12-20=dynamic]… [--broll b.mp4]… [--draft] [--min-score 65] [--min-technical 90]
                                            analysis + edit + render + quality report, in one go
  montage <shots…> --music <file|query> [--open shot.mp4[@2.5] [--from-start | --postcards [--sky sky.mp4]… [--object flower.mp4]]] [--title "A | B"] [--duration 20] [--variant 1] [--pace soft|moderate|driving] [--action] [--keep-sound] -p <profile> -o <video.mp4>
                                            edit without speech that follows the song (8 to 60 s): mosaics, bursts, held shots
  studio <inputs…> -p <profile> -o <dir> [--port 4317]
                                            local web page: untick sentences in the transcript, render, see the score
  plan <inputs…> -p <profile> -o edl.json   analysis + planning → editable EDL
  render <edl.json> -o out.mp4 [--draft]    renders an EDL
  parts <request.json> -o <film.mp4>        the objects of a take light up, come in alone or leave their pose (docs/objets-du-plan.md)
  track <request.json>                      follows points of a take, to hang names on (« tracker » graphic)
  filter <picture|video|edl.json> --with <filter[:person|background][@from-to]>… [-o out]
                                            filters over the picture or the person (docs/filtres.md); without --with, a board of them all
  object <name | id> [-o folder]            finds a real, free 3D object for a gag, then downloads it
  decor <edl.json> <decors.json>            sets the person in a filmed place, with gags on the words you choose (docs/decors.md)
  check <video> [--edl edl.json] -p <profile> [--json r.json] [--md r.md] [--min-score 65] [--min-technical 90] [--truth labels.txt]
                                            ${RULES.length}-rule quality check
  export <edl.json> -o edit.otio|edit.xml   timeline for DaVinci Resolve (.otio/.xml), Premiere Pro and Final Cut (.xml)
                                            graphics as transparent clips (--no-layers: without them)
  shorts <long video…> -p short -o <dir> [--count 5] [--min 15] [--max 60] [--ai]
                                            one long video → N Shorts chosen for their hook, edited, scored and ranked
                                            (--ai: Claude picks the clips and animations; needs Anthropic credentials)
  music <query> [-o <dir>]                  downloads free music (CC0 / CC BY: Jamendo with JAMENDO_CLIENT_ID, Openverse) and writes its credit
  sfx <query> [-o <dir>]                    downloads a recorded sound effect from Freesound (CC0 / CC BY, needs FREESOUND_API_KEY)
  validate <edl.json>                       checks an EDL (schema + invariants)
  doctor                                    checks the installation (FFmpeg, workers, models, GPU)
  mcp                                       MCP server (stdio) for Claude, Cursor, Codex…
  colour <video> [--from slog3|clog3|vlog|applelog|hlg|pq…] [-o film.mov]   tells where its colour comes from; with -o, brings it to Rec.709 (docs/couleur.md)
  colour-report <video> [--from slog3…] [-o report.html]   measures each shot: exposure, cast, colours, skin, scopes (docs/couleur.md)
  joins <edit.edl.json> [-o other.edl.json]   chooses each transition from what moves on each side of the cut, and says why (docs/mouvement.md)
  colour-correct <video> [--from slog3…] [--match] [--look auto|name[:0.6]] [--plan fixed.json] [-o fixed.mp4]   corrects each shot (exposure, cast, veil), matches the shots of a scene (--match), then lays a look if asked, with a before and after (docs/couleur.md)
  motion-check <edit.edl.json> [--video film.mp4] [--fix] [--eye ok|"…"] [-o check.html]   checks the movement of the film (jumps, stutters, joins, words), each fault on its own; --fix redoes only the faulty ones (docs/mouvement.md)
  colour-check <graded> [--against original.mp4] [--plan fixed.json] [--fix] [--eye ok|"2: sky too green"] [-o check.html]   checks the graded film as written, each fault on its own; --fix redoes only the faulty shots (docs/couleur.md)
  particles <video> [--kind embers|snow|dust] [--from s --to s] [--amount 1] [--no-follow] [-o out.mp4]   3D particles (Blender), behind and in front of the person
  camera <video|photo> [--move parallax|travel-right|travel-left|crane-up|push-in|pull-out|dolly-zoom] [--at 0] [--duration 4] [--amount 1] [--size 1920x1080] [-o x.mp4]   sets a still shot or a photo in motion, in depth (docs/mouvement.md)
  looks                                     lists image styles (--look)
  transitions [word]                        lists transitions (6 native + 212 gl-* shaders), filtered by a word
  probe <files…>                            rush metadata
  reference <ref.mp4> [--against render.mp4] [--md r.md] [--json r.json]
                                            style fingerprint of a video (rhythm, image, sound), compared with a render
  annotate <edl.json> -o labels.txt        words to check by ear (Audacity label tracks)
  calibrate -o <dir> [--only a,b]           calibrates the QA: one defect injected per rule into a clean edit
  schema --out <dir>                        exports the JSON Schemas (EDL, profile, QA report)

Profiles: short (9:16), long (16:9), cinematic (16:9), cinematic-short (9:16), tutorial (16:9 screen recordings), or a path to a .yaml.
--lang  : spoken language (en, fr, es, de, it, pt, nl…); detected by default.
--target: <seconds> keeps only the strongest sentences up to that length (a 60 s version of a long video).
--ai    : Claude picks the clips (shorts, --target) and the animations (auto, plan, shorts); needs Anthropic credentials.
--music : "<query>" adds free music found on Openverse (CC0 / CC BY), credit in credits.txt.
--draft : fast encode (veryfast preset) to iterate.
--jobs n : processes that render at once (default: from the processor and the memory; 1 = only one).
--fast  : no speech or beat analysis (raw assembly).
--look  : fonts (editorial, modern, classic, clean) and/or image style (presets/look/): film-print, bleach-grit, neon-80s, teal-orange, night-blue, cream, postcard, noir, clean; "cutkiller looks" describes them.
          Colours of the titles and strong words: taken from the pictures; "#RRGGBB" for one of your own, "#RRGGBB,#RRGGBB" for two.
--passage : <from>-<to>=<style> (times of the finished video, seconds or m:ss), repeatable with plan and auto: that passage alone punches
          in, joins and animates its own way. Styles: cinematic, dynamic, documentary, shorts, storytelling, corporate, experimental.
--broll : cutaway footage (repeatable): over the speech, or a montage on the music when there is no speech.
--broll-search : "<query>" finds free cutaways (Pexels with PEXELS_API_KEY, Pixabay with PIXABAY_API_KEY, else Wikimedia Commons: public domain, CC0, CC BY).
Keyword pictures (short and long profiles): one free picture per keyword said (Pexels, Wikimedia Commons, Openverse, NASA), credits in credits.txt; --no-images to skip them.
Animations (short and long profiles): lists, charts, figures and phrases said, never over a face; --no-motion to skip them.
--min-technical : threshold on the technical score only (the overall score stops at 80: clean file 20, on screen 35, editorial 25).
API keys: write them once in ./.env or in the user config folder (%APPDATA%\\cutkiller\\.env, ~/.config/cutkiller/.env).
Messages in French: CUTKILLER_LANG=fr.`;
const usage = () => tr(USAGE_EN, USAGE_FR);

function gate(report: Report, minScore: string | undefined, minTechnical?: string): void {
  if (minScore !== undefined && report.score < Number(minScore)) {
    console.error(
      Number(minScore) > BEST_SCORE
        ? tr(
            `✖ --min-score ${minScore} cannot be reached: the score stops at ${BEST_SCORE}, the rest is a person's to give`,
            `✖ --min-score ${minScore} est hors d'atteinte : la note s'arrête à ${BEST_SCORE}, le reste revient à une personne`,
          )
        : `✖ score ${report.score} < ${minScore}`,
    );
    process.exitCode = 1;
  }
  const technical = report.technicalScore ?? report.score;
  if (minTechnical !== undefined && technical < Number(minTechnical)) {
    console.error(`✖ technical score ${technical} < ${minTechnical}`);
    process.exitCode = 1;
  }
}

/** Inputs plus, with --music "<query>", a free track found on Openverse (credit in <dir>/credits.txt). */
/** With --target <seconds>: the editorial cut-down to keep; otherwise everything. */
async function targetRanges(inputs: string[], target: string | undefined, ai: boolean, language?: string) {
  if (!target) return undefined;
  const { cutdownRanges } = await import("./shorts");
  return cutdownRanges(inputs, Number(target), { ai, ...(language ? { language } : {}) });
}

/** --broll plus, with --broll-search "<query>", free footage found online (credits in <dir>/credits.txt). */
async function withBroll(
  broll: string[] | undefined,
  query: string | undefined,
  dir: string,
): Promise<string[]> {
  if (!query) return broll ?? [];
  const { fetchBroll } = await import("./stock");
  const found = await fetchBroll(query, join(dir, "broll"), { log: (m) => console.error(m) });
  return [...(broll ?? []), ...found];
}

async function withMusic(inputs: string[], query: string | undefined, dir: string): Promise<string[]> {
  if (!query) return inputs;
  const { path } = await fetchMusic(query, dir, { minDurationS: 60, log: (m) => console.error(m) });
  return [...inputs, path];
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      profile: { type: "string", short: "p" },
      out: { type: "string", short: "o" },
      with: { type: "string", multiple: true },
      at: { type: "string" },
      edl: { type: "string" },
      json: { type: "string" },
      md: { type: "string" },
      "min-score": { type: "string" },
      "min-technical": { type: "string" },
      "no-images": { type: "boolean" },
      open: { type: "string" },
      "from-start": { type: "boolean", default: false },
      postcards: { type: "boolean", default: false },
      sky: { type: "string", multiple: true },
      object: { type: "string" },
      "no-motion": { type: "boolean" },
      "no-layers": { type: "boolean" },
      draft: { type: "boolean", default: false },
      jobs: { type: "string" },
      fast: { type: "boolean", default: false },
      /** Accepted for compatibility: stems are always kept (the quality check needs the voice alone). */
      "keep-stems": { type: "boolean", default: true },
      only: { type: "string" },
      against: { type: "string" },
      video: { type: "string" },
      truth: { type: "string" },
      broll: { type: "string", multiple: true },
      passage: { type: "string", multiple: true },
      look: { type: "string", multiple: true },
      match: { type: "boolean" },
      lang: { type: "string" },
      music: { type: "string" },
      count: { type: "string" },
      min: { type: "string" },
      max: { type: "string" },
      ai: { type: "boolean", default: false },
      target: { type: "string" },
      port: { type: "string" },
      "broll-search": { type: "string" },
      title: { type: "string" },
      duration: { type: "string" },
      variant: { type: "string" },
      pace: { type: "string" },
      "keep-sound": { type: "boolean", default: false },
      action: { type: "boolean", default: false },
      from: { type: "string" },
      to: { type: "string" },
      kind: { type: "string" },
      "no-follow": { type: "boolean", default: false },
      plan: { type: "string" },
      fix: { type: "boolean", default: false },
      eye: { type: "string", multiple: true },
      force: { type: "boolean", default: false },
      move: { type: "string" },
      amount: { type: "string" },
      size: { type: "string" },
    },
  });
  /** The profile named by -p, with the looks of --look if any. */
  const profileOf = async () => {
    const profile = await loadProfile(need(values.profile, "profile"));
    return values.look ? applyLooks(profile, await PresetRegistry.load(), values.look) : profile;
  };
  if (values.look?.includes("list") || command === "looks") {
    console.log(`${fontLookLines().join("\n")}\n`);
    for (const l of listLooks(await PresetRegistry.load()))
      console.log(`${l.ref.padEnd(16)} ${l.description}`);
    return;
  }
  if (command === "transitions") {
    // Every transition preset; a word filters by name, tag or description (`transitions wipe`).
    const { loadGlCatalog } = await import("@cutkiller/style");
    const tags = new Map((await loadGlCatalog()).map((s) => [s.id, s.tags.join(", ")]));
    const filter = positionals.join(" ").toLowerCase();
    for (const p of (await PresetRegistry.load()).all()) {
      if (p.kind !== "transition") continue;
      const line = `${`${p.name}@${p.version.split(".")[0]}`.padEnd(30)} ${p.description ?? ""}`;
      if (filter && !`${line} ${tags.get(p.name) ?? ""}`.toLowerCase().includes(filter)) continue;
      console.log(line);
    }
    return;
  }
  const need = (v: string | undefined, name: string): string => {
    if (!v)
      throw new Error(
        tr(`option --${name} required\n\n${usage()}`, `option --${name} requise\n\n${usage()}`),
      );
    return v;
  };

  if (values.jobs) process.env.CUTKILLER_JOBS = values.jobs;
  if (values["no-images"]) process.env.CUTKILLER_NO_IMAGES = "1";
  if (values["no-motion"]) process.env.CUTKILLER_NO_MOTION = "1";
  switch (command) {
    case "probe":
      for (const p of positionals) console.log(JSON.stringify(await probeSource(p), null, 2));
      return;
    case "validate":
      await readEdl(need(positionals[0], "edl"));
      console.log(tr("✔ valid EDL", "✔ EDL valide"));
      return;
    case "plan": {
      const out = need(values.out, "out");
      const inputs = await withMusic(positionals, values.music, dirOf(resolvePath(out)));
      const ranges = await targetRanges(inputs, values.target, values.ai, values.lang);
      const edl = await plan(
        inputs,
        await profileOf(),
        out,
        !values.fast,
        await withBroll(values.broll, values["broll-search"], dirOf(resolvePath(out))),
        values.lang,
        ranges,
        values.ai,
        values.passage,
      );
      console.log(`✔ ${out} : ${edl.video[0]?.clips.length ?? 0} clip(s)`);
      return;
    }
    case "render": {
      const edlPath = need(positionals[0], "edl");
      await doRender(await readEdl(edlPath), edlPath, need(values.out, "out"), values.draft, true);
      return;
    }
    case "decor": {
      const edlPath = need(positionals[0], "edl");
      const asks = await readAsks(need(positionals[1], "decors.json"));
      const profile = values.profile ? await profileOf() : undefined;
      console.log(decorText(await placeDecor(edlPath, profile, asks), asks.length, edlPath));
      return;
    }
    case "filter": {
      const input = need(positionals[0], "input");
      const { filterFile, filterText, placeFilters, readFilterAsks } = await import("./filter");
      const asks = readFilterAsks(values.with ?? []);
      if (input.endsWith(".json")) {
        console.log(filterText(await placeFilters(input, asks), input));
        return;
      }
      console.log(await filterFile(input, asks, { out: values.out, at: Number(values.at ?? 0) }));
      return;
    }
    case "parts": {
      const { makeParts } = await import("./parts");
      console.log(await makeParts(need(positionals[0], "parts.json"), need(values.out, "out")));
      return;
    }
    case "colour": {
      const { colourText } = await import("./colour");
      console.log(await colourText(need(positionals[0], "video"), values));
      return;
    }
    case "colour-report": {
      const { colourReportText } = await import("./colour-report");
      console.log(await colourReportText(need(positionals[0], "video"), values));
      return;
    }
    case "joins": {
      const { rejoinEdit } = await import("./pipeline");
      const edit = need(positionals[0], "edit.edl.json");
      console.log(await rejoinEdit(edit, values.out ?? edit, values.profile ? await profileOf() : undefined));
      return;
    }
    case "particles": {
      const { particlesText } = await import("./particles");
      console.log(await particlesText(need(positionals[0], tr("video", "vidéo")), values));
      return;
    }
    case "camera": {
      const { cameraText } = await import("./camera");
      console.log(await cameraText(need(positionals[0], tr("video or photo", "vidéo ou photo")), values));
      return;
    }
    case "colour-correct": {
      const { colourCorrectText } = await import("./colour-correct");
      console.log(await colourCorrectText(need(positionals[0], "video"), values));
      return;
    }
    case "motion-check": {
      const { motionCheckText } = await import("./motion-check");
      console.log(await motionCheckText(need(positionals[0], "edit.edl.json"), values));
      return;
    }
    case "colour-check": {
      const { colourCheckText } = await import("./colour-check");
      console.log(await colourCheckText(need(positionals[0], "video"), values));
      return;
    }
    case "track": {
      const { trackText } = await import("./parts");
      console.log(await trackText(need(positionals[0], "track.json")));
      return;
    }
    case "object": {
      const asked = positionals.join(" ");
      const dir = values.out ?? "objects";
      const { fetchObject, offerObjects } = await import("./objects3d");
      console.log(
        /^[0-9a-f]{32}$/.test(asked)
          ? await fetchObject(asked, dir)
          : await offerObjects(need(asked || undefined, "name"), dir),
      );
      return;
    }
    case "check": {
      const video = need(positionals[0], "video");
      const report = await check(video, await profileOf(), values.edl, values);
      gate(report, values["min-score"], values["min-technical"]);
      return;
    }
    case "auto": {
      const dir = need(values.out, "out");
      const profile = await profileOf();
      const edlPath = join(dir, "edit.edl.json");
      const video = join(dir, "final.mp4");
      const inputs = await withMusic(positionals, values.music, dir);
      const ranges = await targetRanges(inputs, values.target, values.ai, values.lang);
      const edl = await plan(
        inputs,
        profile,
        edlPath,
        !values.fast,
        await withBroll(values.broll, values["broll-search"], dir),
        values.lang,
        ranges,
        values.ai,
        values.passage,
      );
      await doRender(edl, edlPath, video, values.draft, true);
      const report = await check(video, profile, edlPath, {
        json: join(dir, "quality.json"),
        md: join(dir, "quality.md"),
      });
      gate(report, values["min-score"], values["min-technical"]);
      return;
    }
    case "montage": {
      const video = need(values.out, "out");
      if (!/\.(mp4|mov|mkv)$/i.test(video))
        throw new Error(
          tr("montage: -o names the video (.mp4)", "montage : -o est le nom de la vidéo (.mp4)"),
        );
      const { checkOptions, heardLine, musicMontage, paceLine, storyboardLines } = await import("./montage");
      const options = {
        ...(values.title ? { title: values.title } : {}),
        ...(values.duration ? { durationS: Number(values.duration) } : {}),
        ...(values.variant ? { variant: Number(values.variant) } : {}),
        ...(values.pace ? { pace: values.pace as Pace } : {}),
        ...(values.action ? { action: true } : {}),
        ...(values.open ? { open: values.open } : {}),
        ...(values["from-start"] ? { fromStart: true } : {}),
        ...(values.postcards ? { postcards: true } : {}),
        ...(values.sky ? { sky: values.sky } : {}),
        ...(values.object ? { object: values.object } : {}),
        keepSound: values["keep-sound"],
      };
      // Before looking for a song or reading an hour of rushes.
      checkOptions(options);
      const file = values.music !== undefined && existsSync(values.music);
      // A mistyped path is not a search to send out.
      if (values.music && !file && /[\\/]|\.[a-z0-9]{2,4}$/i.test(values.music))
        throw new Error(tr(`music not found: ${values.music}`, `musique introuvable : ${values.music}`));
      const inputs = file
        ? [...positionals, values.music as string]
        : await withMusic(positionals, values.music, dirOf(resolvePath(video)));
      const edlPath = video.replace(/\.[^.]+$/, ".edl.json");
      const profile = await profileOf();
      const made = await musicMontage(inputs, profile, edlPath, options);
      const { edl, board, sheet } = made;
      console.log(
        [paceLine(board, sheet) ?? [], heardLine(made) ?? [], storyboardLines(board, sheet)]
          .flat()
          .join("\n"),
      );
      await doRender(edl, edlPath, video, values.draft, true);
      const side = video.replace(/\.[^.]+$/, "");
      const report = await check(video, profile, edlPath, {
        json: `${side}.quality.json`,
        md: `${side}.quality.md`,
      });
      gate(report, values["min-score"], values["min-technical"]);
      console.log(`✔ ${video}`);
      return;
    }
    case "annotate": {
      const edl = await readEdl(need(positionals[0], "edl"));
      const out = need(values.out, "out");
      await writeFile(out, formatLabels(captionLabels(edl)));
      console.log(
        `✔ ${out} : ${edl.captions.reduce((n, c) => n + c.words.length, 0)} mot(s). Audacity : Fichier → Importer → Étiquettes, sur l'audio du rendu ; placez chaque étiquette sur le début réel du mot, ajoutez « euh » sur chaque hésitation entendue, exportez, puis check --truth.`,
      );
      return;
    }
    case "reference": {
      const ref = await fingerprint(need(positionals[0], "reference video"));
      const ours = values.against ? await fingerprint(values.against) : undefined;
      const md = fingerprintMarkdown(ref, ours);
      if (values.md) await writeFile(values.md, md);
      if (values.json)
        await writeFile(
          values.json,
          `${JSON.stringify({ reference: ref, ours, comparison: ours ? compareFingerprints(ref, ours) : undefined }, null, 2)}\n`,
        );
      console.log(md);
      return;
    }
    case "calibrate": {
      const dir = need(values.out, "out");
      const result = await calibrate(dir, {
        ...(values.only ? { only: values.only.split(",") } : {}),
        log: (m) => console.error(m),
      });
      console.log(calibrationMarkdown(result));
      const { detected, defects, controls, controlsOk } = result.summary;
      if (detected < defects || controlsOk < controls) process.exitCode = 1;
      return;
    }
    case "schema": {
      const dir = need(values.out, "out");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "edl-1.schema.json"), `${JSON.stringify(edlJsonSchema(), null, 2)}\n`);
      await writeFile(
        join(dir, "profile-1.schema.json"),
        `${JSON.stringify(profileJsonSchema(), null, 2)}\n`,
      );
      await writeFile(join(dir, "report-1.schema.json"), `${JSON.stringify(reportJsonSchema(), null, 2)}\n`);
      console.log(tr(`✔ schemas written to ${dir}`, `✔ schémas écrits dans ${dir}`));
      return;
    }
    case "mcp": {
      const { serveMcp } = await import("./mcp");
      await serveMcp();
      return;
    }
    case "studio": {
      const dir = need(values.out, "out");
      const { studio } = await import("./studio");
      await studio(await withMusic(positionals, values.music, dir), await profileOf(), {
        dir,
        port: Number(values.port ?? 4317),
        ...(values.lang ? { language: values.lang } : {}),
      });
      await new Promise(() => {}); // serve until Ctrl+C
      return;
    }
    case "shorts": {
      const dir = need(values.out, "out");
      const inputs = await withMusic(positionals, values.music, dir);
      const { makeShorts } = await import("./shorts");
      const results = await makeShorts(inputs, await profileOf(), {
        dir,
        count: Number(values.count ?? 5),
        minS: Number(values.min ?? 15),
        maxS: Number(values.max ?? 60),
        ai: values.ai,
        draft: values.draft,
        ...(values.lang ? { language: values.lang } : {}),
      });
      for (const r of results)
        console.log(
          `${r.rank}. ${r.plan.title} — ${r.plan.durationS} s — ${r.rendered ? `${r.rendered.report.score}/100 — ${r.rendered.video}` : r.edl}`,
        );
      console.log(`✔ ${join(dir, "shorts.md")}`);
      return;
    }
    case "music": {
      const query = need(positionals.join(" ") || undefined, "query");
      const { path, track } = await fetchMusic(query, values.out ?? ".", { log: (m) => console.error(m) });
      console.log(`✔ ${path}\n${track.attribution}`);
      return;
    }
    case "sfx": {
      const query = need(positionals.join(" ") || undefined, "query");
      const { fetchSfx } = await import("./freesound");
      const { path, sfx } = await fetchSfx(query, values.out ?? ".", { log: (m) => console.error(m) });
      console.log(`✔ ${path}\n${sfx.credit}`);
      return;
    }
    case "docs": {
      const { writeRulesReference } = await import("./docs");
      const out = values.out ?? "docs/rules.md";
      await writeRulesReference(out);
      console.log(`✔ ${out}`);
      return;
    }
    case "export": {
      const edlPath = need(positionals[0], "edl");
      const out = need(values.out, "out");
      if (!/\.(xml|otio)$/i.test(out))
        throw new Error(
          tr(
            "export: -o must end with .otio (DaVinci Resolve, Avid…) or .xml (Premiere Pro, Final Cut Pro 7, Resolve)",
            "export : -o doit finir par .otio (DaVinci Resolve, Avid…) ou .xml (Premiere Pro, Final Cut Pro 7, Resolve)",
          ),
        );
      const done = await exportTimeline(edlPath, out, { layers: !values["no-layers"] });
      for (const m of done.problems) console.error(`⚠ ${m}`);
      console.log(
        tr(
          `✔ ${out}: ${done.shots} shot(s) — captions: use the .srt written next to the render`,
          `✔ ${out} : ${done.shots} plan(s) — sous-titres : le .srt écrit à côté du rendu`,
        ),
      );
      if (done.folder)
        console.log(
          tr(
            `✔ ${done.folder}: ${done.clips} transparent graphic clip(s), on their own tracks`,
            `✔ ${done.folder} : ${done.clips} calque(s) transparent(s), sur leurs pistes`,
          ),
        );
      return;
    }
    case "doctor": {
      const { text, ok } = doctorReport(await doctor());
      console.log(text);
      if (!ok) process.exitCode = 1;
      return;
    }
    case "version":
      console.log(`cutkiller 0.1.0 — ${(await ffmpegVersion()).raw}`);
      return;
    default:
      console.log(usage());
      if (command && command !== "help") process.exitCode = 2;
  }
}

loadUserEnv();
main(process.argv.slice(2)).catch((err: Error) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
