/**
 * Free music from Openverse (CC0 and CC BY audio from Freesound, Jamendo,
 * Wikimedia…): the best match for a query is downloaded next to the edit and
 * its attribution written to credits.txt, ready to paste in a description.
 *
 * Only CC0 and CC BY are requested: both allow commercial use and edits; CC BY
 * requires the credit, which is why it is always written.
 *
 * With JAMENDO_CLIENT_ID set (free: https://devportal.jamendo.com), Jamendo's
 * own catalogue is searched first (ported from the Python line, modest-faraday);
 * most of it is NC or SA, so only its CC BY and public-domain tracks are kept.
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tr } from "@cutkiller/core";
import { fetchPublic, fetchTimed, type HostResolver } from "./net";

const API = "https://api.openverse.org/v1/audio/";
/** A music bed is a few MB; anything far larger is not one. */
const MAX_MUSIC_BYTES = 100 * 1024 * 1024;

export interface Track {
  id: string;
  title: string;
  creator: string;
  license: string;
  licenseVersion: string;
  /** Seconds. */
  duration: number;
  url: string;
  filetype: string;
  landingUrl: string;
  attribution: string;
}

interface OpenverseAudio {
  id: string;
  title?: string;
  creator?: string;
  license: string;
  license_version?: string;
  duration?: number | null;
  url: string;
  filetype?: string | null;
  foreign_landing_url?: string;
  attribution?: string;
  mature?: boolean;
}

/**
 * Candidates for a query, best first: long enough to cover the edit, then the
 * API's relevance order. Loops shorter than `minDurationS` are kept last (the
 * mixer can still use them, with a fade).
 */
export async function searchMusic(
  query: string,
  opts: {
    minDurationS?: number;
    licenses?: string[];
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<Track[]> {
  const jamendo: Track[] = await searchJamendo(query, opts).catch(() => []);
  const openverse = await searchOpenverse(query, opts);
  return rankByLength([...jamendo, ...openverse], opts.minDurationS ?? 0);
}

/** Long enough to cover the edit first (keeping the given order), then the longest of the rest. */
function rankByLength(tracks: Track[], min: number): Track[] {
  const long = tracks.filter((t) => t.duration >= min);
  const short = tracks.filter((t) => t.duration < min).sort((a, b) => b.duration - a.duration);
  return [...long, ...short];
}

interface JamendoTrack {
  id: string | number;
  name?: string;
  artist_name?: string;
  duration?: number | string;
  audio?: string;
  audiodownload?: string;
  audiodownload_allowed?: boolean;
  shareurl?: string;
  license_ccurl?: string;
}

/** "by", "by-sa", "by-nc-nd"…, or "cc0" for public domain; "" when unknown. */
export function ccFromUrl(url: string): { license: string; version: string } {
  const u = url.toLowerCase();
  if (u.includes("publicdomain")) return { license: "cc0", version: "1.0" };
  const m = /\/licenses\/([a-z-]+)\/([0-9.]+)?/.exec(u);
  return { license: m?.[1] ?? "", version: m?.[2] ?? "" };
}

export async function searchJamendo(
  query: string,
  opts: { fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv } = {},
): Promise<Track[]> {
  const id = (opts.env ?? process.env).JAMENDO_CLIENT_ID?.trim();
  if (!id) return [];
  const params = new URLSearchParams({
    client_id: id,
    format: "json",
    limit: "50",
    search: query,
    audioformat: "mp32",
    audiodlformat: "mp32",
    include: "musicinfo licenses",
    order: "relevance",
  });
  const res = await fetchTimed(opts.fetchImpl ?? fetch, `https://api.jamendo.com/v3.0/tracks/?${params}`, {
    headers: { "User-Agent": "cutkiller (https://github.com/BaldW1N69/CutKiller)" },
  });
  if (!res.ok) throw new Error(`Jamendo: HTTP ${res.status}`);
  const body = (await res.json()) as { results?: JamendoTrack[] };
  return (body.results ?? []).flatMap((r) => {
    const { license, version } = ccFromUrl(r.license_ccurl ?? "");
    const url = (r.audiodownload_allowed && r.audiodownload) || r.audio;
    if (!url || (license !== "by" && license !== "cc0")) return [];
    const title = r.name ?? "untitled";
    const creator = r.artist_name ?? "unknown";
    return [
      {
        id: `jamendo-${r.id}`,
        title,
        creator,
        license,
        licenseVersion: version,
        duration: Number(r.duration ?? 0),
        url,
        filetype: "mp3",
        landingUrl: r.shareurl ?? "",
        attribution: `"${title}" by ${creator} (${license === "cc0" ? "CC0" : `CC BY ${version}`}) via Jamendo`,
      },
    ];
  });
}

async function searchOpenverse(
  query: string,
  opts: { licenses?: string[]; fetchImpl?: typeof fetch },
): Promise<Track[]> {
  const params = new URLSearchParams({
    q: query,
    license: (opts.licenses ?? ["cc0", "by"]).join(","),
    page_size: "20",
    mature: "false",
  });
  const res = await fetchTimed(opts.fetchImpl ?? fetch, `${API}?${params}`, {
    headers: { "User-Agent": "cutkiller (https://github.com/BaldW1N69/CutKiller)" },
  });
  if (!res.ok) throw new Error(tr(`Openverse: HTTP ${res.status}`, `Openverse : HTTP ${res.status}`));
  const body = (await res.json()) as { results?: OpenverseAudio[] };
  return (body.results ?? [])
    .filter((r) => !r.mature && r.url && (r.filetype ?? "mp3").match(/mp3|wav|ogg|flac|m4a/i))
    .map((r) => ({
      id: r.id,
      title: r.title ?? "untitled",
      creator: r.creator ?? "unknown",
      license: r.license,
      licenseVersion: r.license_version ?? "",
      duration: (r.duration ?? 0) / 1000,
      url: r.url,
      filetype: (r.filetype ?? "mp3").toLowerCase(),
      landingUrl: r.foreign_landing_url ?? "",
      attribution:
        r.attribution ??
        `"${r.title}" by ${r.creator} (${r.license.toUpperCase()} ${r.license_version ?? ""})`,
    }));
}

/** Downloads the best match into `dir` and appends its credit to `dir/credits.txt`. Returns the file path. */
export async function fetchMusic(
  query: string,
  dir: string,
  opts: {
    minDurationS?: number;
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
    resolveHost?: HostResolver;
    log?: (m: string) => void;
  } = {},
): Promise<{ path: string; track: Track }> {
  const tracks = await searchMusic(query, opts);
  const track = tracks[0];
  if (!track)
    throw new Error(
      tr(`no free music found for « ${query} »`, `aucune musique libre trouvée pour « ${query} »`),
    );
  const res = await fetchPublic(track.url, {
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    ...(opts.resolveHost ? { resolveHost: opts.resolveHost } : {}),
  });
  if (!res.ok) throw new Error(`${track.url}: HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_MUSIC_BYTES) throw new Error(`${track.url}: ${declared} bytes, over the limit`);
  await mkdir(dir, { recursive: true });
  const safe = track.title
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .slice(0, 60);
  const ext = /^(mp3|wav|ogg|flac|m4a)$/i.test(track.filetype) ? track.filetype.toLowerCase() : "mp3";
  const id = track.id.replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 60);
  const path = join(dir, `music-${safe || id}.${ext}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_MUSIC_BYTES) throw new Error(`${track.url}: ${body.length} bytes, over the limit`);
  await writeFile(path, body);
  await appendFile(join(dir, "credits.txt"), `Music: ${track.attribution}\nSource: ${track.landingUrl}\n`);
  opts.log?.(
    tr(
      `♪ « ${query} » → ${track.title} by ${track.creator} (${track.license.toUpperCase()}, ${Math.round(track.duration)} s) — credit in credits.txt`,
      `♪ « ${query} » → ${track.title} par ${track.creator} (${track.license.toUpperCase()}, ${Math.round(track.duration)} s) — crédit dans credits.txt`,
    ),
  );
  return { path, track };
}
