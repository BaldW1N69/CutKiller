/**
 * Footage of what is said: a few seconds of free video (« space shuttle » → a real
 * launch) that replace the speaker on the word. Same sources as `--broll-search`
 * plus the NASA video library (public domain, no key).
 *
 * A title is not enough for a video: « Crew Dragon » is also an hour of press
 * conference. A few frames of each clip are looked at (CLIP, `look` worker); the
 * moment that shows the thing best is kept, within one shot, and checked again.
 */
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Illustration, tr } from "@cutkiller/core";
import {
  darkEdge,
  ffmpeg,
  ffmpegBin,
  ffprobeBin,
  MEDIA_FORMATS,
  mediaInput,
  probeSource,
  run,
} from "@cutkiller/media";
import { fetchTimed, type HostResolver, publicHttpsUrl, REMOTE_INPUT_GUARD, USER_AGENT } from "./net";
import { type StockClip, searchCommons, searchPexels, searchPixabay } from "./stock";

/** What the `look` worker says of a picture: how much it looks like each term, and like something else. */
export interface Look {
  matches: number[];
  other: number;
  otherLabel: string;
  /** Black bars on a side: an old 4:3 tape, a scan. */
  bars?: boolean;
  /** How much more it looks like a slate, a chart, a poster or a split screen than like a shot. */
  flat?: number;
  /** In black and white. */
  archive?: boolean;
  /** How much more it shows a place than a thing. */
  place?: number;
  /** Fine and sharp (above 0) or dark and blurred (below). */
  beauty?: number;
  /** How much it looks like the sentences the term is said in. */
  context?: number;
  /** Judged from `context`: false for the wrong « Tesla », the inventor in an edit about a car. */
  fits?: boolean;
}
/** `context`: the sentences the term is said in, in English. */
export type LookFn = (
  images: readonly string[],
  terms: readonly string[],
  context?: readonly string[],
) => Promise<(Look | null)[]>;

/** Under this, the picture does not show the term at all. */
export const MIN_MATCH = 0.22;

/**
 * How much more a picture shows the thing than something else (negative: it does
 * not show it). The first term is the thing itself; the next one, the thing with the
 * subject of the edit (« SpaceX commercial crew »), must win by more: that name alone
 * draws in whatever was filmed on the site.
 */
const CONTEXT_MARGIN = 0.05;
/** Beyond this it is laid out, not filmed; under this it is too dark or blurred to be shown (215 pictures sorted by eye). */
const FLAT = 0.025;
const UGLY = -0.055;
export const margin = (l: Look | null | undefined): number =>
  l && !l.bars && !l.archive && l.fits !== false && (l.flat ?? 0) < FLAT && (l.beauty ?? 0) > UGLY
    ? Math.max(
        ...l.matches.map((m, k) => (m < MIN_MATCH ? -1 : m - l.other - (k === 0 ? 0 : CONTEXT_MARGIN))),
      )
    : -1;
export const shows = (l: Look | null | undefined): l is Look => margin(l) >= 0;
/** Why a picture is left out, in words; undefined when it shows the thing. */
export function whyNot(l: Look | null | undefined): string | undefined {
  if (margin(l) >= 0) return undefined;
  if (!l) return tr("could not be read", "illisible");
  if (l.fits === false) return tr("another thing of the same name", "autre chose du même nom");
  if (l.bars) return tr("black bars", "bandes noires");
  if (l.archive) return tr("black and white", "noir et blanc");
  if ((l.flat ?? 0) >= FLAT) return tr("a slate or a collage", "un carton ou un collage");
  if ((l.beauty ?? 0) <= UGLY) return tr("dark or blurred", "sombre ou floue");
  if (Math.max(...l.matches) < l.other) return tr(`rather ${l.otherLabel}`, `plutôt ${l.otherLabel}`);
  return tr("the thing is hard to see", "on y voit mal la chose");
}
/** Which of the pictures that show it comes first: the clearest, the closest to what is said, the finest. */
export const appeal = (l: Look | null | undefined): number =>
  margin(l) + (l?.context ?? 0) + (l?.beauty ?? 0);

export type FootageProvider = StockClip["provider"] | "nasa";
export const VIDEO_PROVIDERS = ["pexels", "pixabay", "commons", "nasa"] as const;
export interface FootageClip extends Omit<StockClip, "provider"> {
  provider: FootageProvider;
  /** NASA: list of the renditions, read only for the clips that are kept. */
  manifest?: string;
}

/** Footage found: the clip it comes from and the window to show. */
export type Footage = Required<Pick<Illustration, "video">> & { clip: FootageClip };

export interface FootageOptions {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
  env?: NodeJS.ProcessEnv;
  log?: (m: string) => void;
  videoProviders?: readonly FootageProvider[];
  /** The edit is wider than tall: a clip filmed upright would lose two thirds of its picture. */
  wide?: boolean;
  /** Width / height of the edit: a wider clip is framed on the thing, not on its middle. */
  aspect?: number;
  /** Longest window kept, in seconds. */
  seconds?: number;
}

const UA = { "User-Agent": USER_AGENT };
/** People talking about the thing, not the thing. */
const TALK =
  /\b(interview|conference|briefing|speaking|speaks|talking|talks|news|podcast|episode|coverage|update|this week|behind the|introducing|meet|panel|discussion|speech|remarks|q&a|360|vr|lecture|webinar|trailer|teaser|honou?r(ed|s)?|ceremony|tribute|anniversary|testimony|hearing|vlog|report|event|explained|explainer|tutorial|animation|animated|cartoon|simulation|promo|promotional|advert(isement)?)\b/i;
const GENERATED =
  /\b(ai[- ]generated|(generated|made|created) (by|with|using) (an )?ai|dall[-· ]?e|midjourney|stable diffusion|génér[ée]e? par (une )?ia)\b/i;
const GENERATOR = /\b(sora|openai|midjourney|runwayml|dall[-· ]?e|stable diffusion)\b/i;
/**
 * Made by a machine: nothing of the sort ever existed, and an edit about real life is
 * not to show it. A title may name the maker (« OpenAI's offices »), an author may not.
 */
export const aiMade = (title: string, credit: string): boolean =>
  GENERATED.test(`${title} ${credit}`) || GENERATOR.test(credit.replace(title, ""));
/** A film or a series: actors in costume, not the thing (« Captain Kidd (1945) […], colorized » for a pilot). */
const FICTION =
  /\b(colou?ri[sz]ed|(feature|full|silent|short) (film|movie)|movie|film noir|sitcom|tv series)\b/i;
/** A news channel: its logo, its captions, and the news of the day instead of the thing. */
const NEWS_CHANNEL =
  /\b(news|voa(news)?|isna|irna|tasnim|fars|mehr|press ?tv|anadolu|xinhua|cgtn|news agency|voice of america|euronews|reuters|afp|bbc|cnn|al jazeera|france 24)\b/i;
const CLIPS = 6;
const SAMPLES = 6;
const MIN_SHOT_S = 2;
/** Least width / height of a clip for a wide edit (4:3 and up). */
const WIDE = 1.3;
/** Beyond this it is a raw stream (hours of an empty pad), and its length is often wrong. */
const MAX_CLIP_S = 2 * 3600;

export async function searchNasaVideos(query: string, opts: FootageOptions = {}): Promise<FootageClip[]> {
  const params = new URLSearchParams({ q: query, media_type: "video", page_size: "20" });
  const res = await fetchTimed(opts.fetchImpl ?? fetch, `https://images-api.nasa.gov/search?${params}`, {
    headers: UA,
  });
  if (!res.ok) throw new Error(`NASA: HTTP ${res.status}`);
  const body = (await res.json()) as {
    collection?: { items?: { href?: string; data?: { title?: string; nasa_id?: string }[] }[] };
  };
  return (body.collection?.items ?? []).flatMap((it) => {
    const d = it.data?.[0];
    if (!d?.nasa_id || !it.href) return [];
    const title = d.title ?? d.nasa_id;
    return [
      {
        provider: "nasa" as const,
        title,
        url: "",
        manifest: it.href.replace(/^http:/, "https:"),
        page: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
        width: 0,
        height: 0,
        durationS: 0,
        license: "Public domain",
        credit: `"${title}" — NASA (${d.nasa_id}), public domain`,
      },
    ];
  });
}

/** The MP4 of a NASA clip: ~large (720p or 1080p) first, the original is often several GB. */
async function nasaUrl(manifest: string, opts: FootageOptions): Promise<string | undefined> {
  const url = await publicHttpsUrl(encodeURI(decodeURI(manifest)), opts.resolveHost);
  const res = await fetchTimed(opts.fetchImpl ?? fetch, url, { headers: UA });
  if (!res.ok) return undefined;
  const files = (await res.json()) as unknown;
  if (!Array.isArray(files)) return undefined;
  const mp4 = files.filter((f): f is string => typeof f === "string" && /\.mp4$/i.test(f));
  const pick = ["~large.mp4", "~orig.mp4", "~medium.mp4"].flatMap((s) => mp4.filter((f) => f.endsWith(s)))[0];
  return pick ? encodeURI(decodeURI(pick)).replace(/^http:/, "https:") : undefined;
}

const remote = (url: string) => [
  // A server that stops answering fails after 20 s instead of hanging the edit.
  "-rw_timeout",
  "20000000",
  "-user_agent",
  UA["User-Agent"],
  // « Too many requests », « busy »: ask again after 1, 3, 7, 15 s.
  "-reconnect_on_http_error",
  "429,503",
  "-reconnect_delay_max",
  "16",
  ...REMOTE_INPUT_GUARD,
  "-format_whitelist",
  MEDIA_FORMATS,
  "-i",
  url,
];

async function remoteProbe(
  url: string,
): Promise<{ durationS: number; width: number; height: number } | undefined> {
  const r = await run(ffprobeBin(), [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "format=duration:stream=width,height",
    "-of",
    "json",
    ...remote(url),
  ]);
  const p = JSON.parse(r.stdout.toString()) as {
    format?: { duration?: string };
    streams?: { width?: number; height?: number }[];
  };
  const durationS = Number(p.format?.duration);
  return Number.isFinite(durationS)
    ? { durationS, width: p.streams?.[0]?.width ?? 0, height: p.streams?.[0]?.height ?? 0 }
    : undefined;
}

/** `fn` on every item, at most `n` at a time; a failure gives undefined. */
async function pool<T, R>(
  items: readonly T[],
  n: number,
  fn: (item: T, i: number) => Promise<R>,
): Promise<(R | undefined)[]> {
  const out: (R | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T, i).catch(() => undefined);
      }
    }),
  );
  return out;
}

/**
 * Wikimedia serves two files at a time to one visitor and refuses the rest: read all
 * at once, twenty frames of a clip failed and the clip was taken for a bad one.
 */
const WIKIMEDIA_SLOTS = 2;
let busy = 0;
const waiting: (() => void)[] = [];
const politely = async <T>(url: string, fn: () => Promise<T>): Promise<T> => {
  if (!new URL(url).hostname.endsWith("wikimedia.org")) return fn();
  if (busy >= WIKIMEDIA_SLOTS) await new Promise<void>((go) => waiting.push(go));
  else busy++;
  try {
    return await fn();
  } finally {
    // The slot goes to the next in line, or is given back.
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
};

const still = async (input: readonly string[], t: number, path: string): Promise<string> => {
  await ffmpeg([
    "-v",
    "error",
    "-ss",
    t.toFixed(2),
    ...input,
    "-frames:v",
    "1",
    "-vf",
    "scale=-2:360",
    "-y",
    path,
  ]);
  await stat(path); // past the end, FFmpeg writes nothing and still succeeds
  return path;
};

/** Step at which the picture is compared with itself: a dissolve shows as well as a hard cut. */
const STEP_S = 0.25;

/** Times by which the picture has changed (cut, dissolve, flash) since `STEP_S` before. */
export async function changeTimes(path: string): Promise<number[]> {
  const r = await run(ffmpegBin(), [
    "-v",
    "error",
    ...mediaInput(path),
    "-an",
    "-vf",
    `fps=${1 / STEP_S}:round=up,scale=320:-2,select='gt(scene,0.1)',metadata=print:file=-`,
    "-f",
    "null",
    "-",
  ]);
  return [...r.stdout.toString().matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

/** The part of the shot around `t`, at most `maxS` long, clear of the changes; undefined when too short. */
export function shotAround(
  t: number,
  changes: readonly number[],
  durationS: number,
  maxS: number,
): { in: number; out: number } | undefined {
  const a = Math.max(0, ...changes.filter((c) => c <= t).map((c) => c + 0.05));
  const b = Math.min(durationS, ...changes.filter((c) => c > t).map((c) => c - STEP_S)) - 0.05;
  if (b - a < MIN_SHOT_S) return undefined;
  const len = Math.min(maxS, b - a);
  const from = Math.min(Math.max(a, t - len / 3), b - len);
  return { in: Math.round(from * 1000) / 1000, out: Math.round((from + len) * 1000) / 1000 };
}

/**
 * A few seconds of free footage that show `terms` (the thing, with and without its
 * context), saved to `path`. `rank` judges a title (-1: out). Undefined when no
 * clip shows it: no footage is better than the wrong one.
 */
/** Whether nothing moves for two seconds in a part of a clip: a slate with names and phone numbers, not a shot. */
export async function standsStill(path: string, part: { in: number; out: number }): Promise<boolean> {
  const { stderr } = await run(ffmpegBin(), [
    "-hide_banner",
    "-ss",
    String(part.in),
    "-t",
    String(part.out - part.in),
    ...mediaInput(path),
    "-vf",
    "scale=320:-2,freezedetect=n=0.002:d=2",
    "-an",
    "-f",
    "null",
    "-",
  ]);
  return stderr.includes("freeze_start");
}

/** Where a narrower frame may look across a wider clip: the middle first, then the sides. */
export function framings(clip: number, frame: number): number[] {
  const half = frame / clip / 2;
  if (half > 0.45) return [];
  return [0.5, 0.25, 0.75, 0, 1].map((p) => Math.round((half + p * (1 - 2 * half)) * 1000) / 1000);
}

/** The middle is left only for a framing that shows the thing clearly better. */
const OFF_CENTRE = 0.05;
/**
 * The framing whose every frame shows the thing, the best first; undefined when none does:
 * the thing is in the clip, but would not be on the screen. `looks`: per framing, per frame.
 */
export function bestFraming(looks: readonly (readonly (Look | null)[])[]): number | undefined {
  const scores = looks.map((l, k) =>
    l.length > 0 && l.every(shows)
      ? l.reduce((sum, x) => sum + appeal(x), 0) / l.length - (k === 0 ? 0 : OFF_CENTRE)
      : -Infinity,
  );
  const top = Math.max(...scores);
  return Number.isFinite(top) ? scores.indexOf(top) : undefined;
}

export async function findFootage(
  query: string,
  terms: readonly string[],
  path: string,
  rank: (title: string) => number,
  look: LookFn,
  opts: FootageOptions = {},
): Promise<Footage | undefined> {
  const providers = opts.videoProviders ?? VIDEO_PROVIDERS;
  const search: Record<FootageProvider, () => Promise<FootageClip[]>> = {
    pexels: () => searchPexels(query, opts),
    pixabay: () => searchPixabay(query, opts),
    commons: () => searchCommons(query, opts),
    nasa: () => searchNasaVideos(query, opts),
  };
  const lists = await pool(providers, 4, (p) => search[p]());
  // Each source in turn, so that one of them never takes every place.
  const ranked = lists.map((l) =>
    (l ?? [])
      .filter(
        (c) =>
          !TALK.test(c.title) &&
          !FICTION.test(c.title) &&
          !NEWS_CHANNEL.test(c.credit) &&
          !aiMade(c.title, c.credit) &&
          c.durationS <= MAX_CLIP_S,
      )
      .filter((c) => !opts.wide || c.width >= c.height * WIDE)
      .map((clip) => ({ clip, r: rank(clip.title) }))
      .filter(({ r }) => r >= 0)
      .sort((a, b) => b.r - a.r),
  );
  const mixed = Array.from({ length: CLIPS }, (_, k) => ranked.flatMap((l) => (l[k] ? [l[k]] : [])))
    .flat()
    .sort((a, b) => b.r - a.r)
    .slice(0, CLIPS);
  if (mixed.length === 0) return undefined;

  const dir = await mkdtemp(join(tmpdir(), "ck-footage-"));
  try {
    const clips = (
      await pool(mixed, CLIPS, async ({ clip }) => {
        const found = clip.manifest ? await nasaUrl(clip.manifest, opts) : clip.url;
        if (!found) return undefined;
        const url = await publicHttpsUrl(found, opts.resolveHost);
        const probe = await politely(url, () => remoteProbe(url));
        if (!probe || probe.height < 720 || probe.durationS < 4 || probe.durationS > MAX_CLIP_S)
          return undefined;
        if (opts.wide && probe.width < probe.height * WIDE) return undefined;
        return { clip, url, durationS: probe.durationS };
      })
    ).filter((c) => c !== undefined);
    // Titles open a clip and credits close it: look between 10 % and 90 %.
    const moments = clips.flatMap((c, i) =>
      Array.from({ length: SAMPLES }, (_, k) => ({
        ...c,
        t: c.durationS * (0.1 + (0.8 * (k + 0.5)) / SAMPLES),
        file: join(dir, `${i}-${k}.jpg`),
      })),
    );
    const taken = (
      await pool(moments, 8, (m) => politely(m.url, () => still(remote(m.url), m.t, m.file)).then(() => m))
    ).filter((m) => m !== undefined);
    if (taken.length < moments.length || clips.length < mixed.length)
      opts.log?.(
        tr(
          `« ${query} »: ${clips.length} of ${mixed.length} clip(s) usable, ${taken.length} of ${moments.length} frame(s) read`,
          `« ${query} » : ${clips.length} vidéo(s) utilisables sur ${mixed.length}, ${taken.length} image(s) lues sur ${moments.length}`,
        ),
      );
    if (taken.length === 0) return undefined;
    const looks = await look(
      taken.map((m) => m.file),
      terms,
    );
    const best = taken
      .map((m, i) => ({ ...m, look: looks[i] }))
      .filter((m) => shows(m.look))
      .sort((a, b) => appeal(b.look) - appeal(a.look))
      .slice(0, 3);
    const seconds = opts.seconds ?? 4;
    for (const m of best) {
      const start = Math.max(0, m.t - seconds);
      try {
        await politely(m.url, () =>
          ffmpeg([
            "-v",
            "error",
            "-ss",
            start.toFixed(2),
            "-t",
            String(2 * seconds),
            ...remote(m.url),
            "-an",
            "-vf",
            "scale=-2:'min(1080,ih)'",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-y",
            path,
          ]),
        );
        const probe = await probeSource(path);
        const shot = shotAround(m.t - start, await changeTimes(path), probe.durationS, seconds);
        if (!shot || !probe.width || !probe.height || (await standsStill(path, shot))) continue;
        // The whole window must show it, not only the frame that was looked at.
        const checks = await Promise.all(
          [0.1, 0.5, 0.9].map((p, k) =>
            still(mediaInput(path), shot.in + p * (shot.out - shot.in), join(dir, `check-${k}.jpg`)),
          ),
        );
        if (!(await look(checks, terms)).every(shows)) continue;
        const aspect = opts.aspect ?? probe.width / probe.height;
        const views = framings(probe.width / probe.height, aspect);
        let focus: number | undefined;
        if (views.length > 0) {
          const files = await pool(
            views.flatMap((v, i) =>
              checks.map((from, k) => ({ v, from, to: join(dir, `view-${i}-${k}.jpg`) })),
            ),
            4,
            async ({ v, from, to }) => {
              const crop = `crop=ih*${aspect}:ih:iw*${v}-ow/2:0`;
              await ffmpeg(["-v", "error", "-i", from, "-vf", crop, "-y", to]);
              return to;
            },
          );
          const seen = await look(
            files.filter((f) => f !== undefined),
            terms,
          );
          if (seen.length < files.length) continue;
          const n = checks.length;
          const best = bestFraming(views.map((_, i) => seen.slice(i * n, (i + 1) * n)));
          if (best === undefined) continue;
          focus = views[best];
        }
        const edge = await darkEdge(probe);
        return {
          clip: m.clip,
          video: {
            ...shot,
            durationS: probe.durationS,
            width: probe.width,
            height: probe.height,
            ...(probe.fps ? { fps: probe.fps } : {}),
            ...(focus !== undefined && focus !== 0.5 ? { focus } : {}),
            ...(edge > 0 ? { darkEdge: edge } : {}),
          },
        };
      } catch (e) {
        opts.log?.(`⚠ [illustrate] ${m.clip.title} : ${(e as Error).message.split("\n")[0]}`);
      }
    }
    await rm(path, { force: true });
    return undefined;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
