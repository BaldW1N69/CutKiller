/**
 * Recorded sound effects from Freesound (whoosh, pop, impact, riser…), ported
 * from the Python line (modest-faraday, cutkiller/sounds/providers.py).
 *
 * Needs FREESOUND_API_KEY (free: https://freesound.org/apiv2/apply), sent as
 * `Authorization: Token <key>` so a proxy can inject it. Only CC0 and CC BY are
 * requested (commercial use and edits allowed); CC BY needs the credit, which
 * is always written to credits.txt. The HQ preview (MP3 ~128 kb/s) is what is
 * downloaded: the original file needs OAuth, and a preview is plenty for an
 * effect under a few seconds.
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tr } from "@cutkiller/core";
import { fetchPublic, fetchTimed, type HostResolver } from "./net";

const API = "https://freesound.org/apiv2/search/text/";
const MAX_SFX_BYTES = 20 * 1024 * 1024;
const UA = { "User-Agent": "cutkiller (https://github.com/BaldW1N69/CutKiller)" };

export interface Sfx {
  id: string;
  title: string;
  creator: string;
  /** cc0 | by */
  license: string;
  licenseUrl: string;
  durationS: number;
  url: string;
  page: string;
  tags: string[];
  credit: string;
}

interface FreesoundResult {
  id: number;
  name?: string;
  username?: string;
  license?: string;
  duration?: number;
  url?: string;
  tags?: string[];
  previews?: Record<string, string>;
}

export function freesoundLicense(url: string): string {
  const u = url.toLowerCase();
  if (u.includes("publicdomain/zero")) return "cc0";
  if (u.includes("by-nc")) return "by-nc";
  if (u.includes("sampling")) return "sampling+";
  if (u.includes("/by/")) return "by";
  return "unknown";
}

export interface SfxOptions {
  maxDurationS?: number;
  minDurationS?: number;
  limit?: number;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  resolveHost?: HostResolver;
}

/** Candidates for a query, Freesound's relevance order, commercial-safe licenses only. [] without a key. */
export async function searchSfx(query: string, opts: SfxOptions = {}): Promise<Sfx[]> {
  const key = (opts.env ?? process.env).FREESOUND_API_KEY?.trim();
  if (!key) return [];
  const filters = ['license:("Creative Commons 0" OR "Attribution")'];
  if (opts.maxDurationS !== undefined || opts.minDurationS !== undefined)
    filters.push(`duration:[${opts.minDurationS ?? 0} TO ${opts.maxDurationS ?? "*"}]`);
  const params = new URLSearchParams({
    query,
    page_size: String(Math.min((opts.limit ?? 10) * 2, 50)),
    fields: "id,name,previews,duration,license,username,url,tags",
    filter: filters.join(" "),
    sort: "score",
  });
  const res = await fetchTimed(opts.fetchImpl ?? fetch, `${API}?${params}`, {
    headers: { ...UA, Authorization: `Token ${key}` },
  });
  if (!res.ok) throw new Error(tr(`Freesound: HTTP ${res.status}`, `Freesound : HTTP ${res.status}`));
  const body = (await res.json()) as { results?: FreesoundResult[] };
  const out: Sfx[] = [];
  for (const r of body.results ?? []) {
    const url = r.previews?.["preview-hq-mp3"] ?? r.previews?.["preview-lq-mp3"];
    const license = freesoundLicense(r.license ?? "");
    if (!url || (license !== "cc0" && license !== "by")) continue;
    const durationS = r.duration ?? 0;
    if (opts.maxDurationS !== undefined && durationS > opts.maxDurationS) continue;
    if (opts.minDurationS !== undefined && durationS < opts.minDurationS) continue;
    const title = r.name ?? "untitled";
    const creator = r.username ?? "unknown";
    out.push({
      id: String(r.id),
      title,
      creator,
      license,
      licenseUrl: r.license ?? "",
      durationS,
      url,
      page: r.url ?? `https://freesound.org/s/${r.id}/`,
      tags: (r.tags ?? []).slice(0, 12),
      credit: `"${title}" by ${creator} (${license === "cc0" ? "CC0" : "CC BY"}) via Freesound (${r.url ?? ""})`,
    });
  }
  return out.slice(0, opts.limit ?? 10);
}

/** Downloads the best match into `dir` and appends its credit to `dir/credits.txt`. */
export async function fetchSfx(
  query: string,
  dir: string,
  opts: SfxOptions & { log?: (m: string) => void } = {},
): Promise<{ path: string; sfx: Sfx }> {
  const env = opts.env ?? process.env;
  if (!env.FREESOUND_API_KEY?.trim())
    throw new Error(
      tr(
        "FREESOUND_API_KEY is not set: put it in .env (see MEMOIRE.md, « Clés »)",
        "FREESOUND_API_KEY absente : la mettre dans .env (voir MEMOIRE.md, « Clés »)",
      ),
    );
  const sfx = (await searchSfx(query, { maxDurationS: 10, ...opts, limit: 5 }))[0];
  if (!sfx)
    throw new Error(tr(`no free sound found for « ${query} »`, `aucun son libre trouvé pour « ${query} »`));
  const res = await fetchPublic(sfx.url, {
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    ...(opts.resolveHost ? { resolveHost: opts.resolveHost } : {}),
  });
  if (!res.ok) throw new Error(`${sfx.url}: HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_SFX_BYTES) throw new Error(`${sfx.url}: ${body.length} bytes, over the limit`);
  await mkdir(dir, { recursive: true });
  const safe = sfx.title
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .slice(0, 50);
  const path = join(dir, `sfx-${safe || "sound"}-${sfx.id}.mp3`);
  await writeFile(path, body);
  await appendFile(join(dir, "credits.txt"), `Sound: ${sfx.credit}\n`);
  opts.log?.(
    tr(
      `♫ « ${query} » → ${sfx.title} by ${sfx.creator} (${sfx.license.toUpperCase()}, ${sfx.durationS.toFixed(1)} s)`,
      `♫ « ${query} » → ${sfx.title} par ${sfx.creator} (${sfx.license.toUpperCase()}, ${sfx.durationS.toFixed(1)} s)`,
    ),
  );
  return { path, sfx };
}
