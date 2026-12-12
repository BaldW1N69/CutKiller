/**
 * Pictures of what is said: the keywords of an edit (« space shuttle », « Crew
 * Dragon ») get a free picture each, downloaded next to the EDL, with its credit
 * in credits.txt. The graphics pass then shows each picture on its word.
 *
 * Sources, in order: Pexels photos when PEXELS_API_KEY is set (Pexels license),
 * Wikimedia Commons (public domain, CC0, CC BY), Openverse (same licences), NASA
 * Image Library (public domain; NASA asks for a credit line). A picture is kept
 * only if its title names the keyword: no random car for « vehicle ».
 */
import { appendFile, mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Illustration, tr } from "@cutkiller/core";
import { keywordCandidates, topicWords } from "@cutkiller/editorial";
import { fetchPublic, fetchTimed, type HostResolver } from "./net";

export interface Picture {
  provider: "pexels" | "commons" | "openverse" | "nasa";
  title: string;
  url: string;
  width: number;
  height: number;
  credit: string;
}

export interface IllustrateOptions {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
  env?: NodeJS.ProcessEnv;
  log?: (m: string) => void;
  /** Providers to ask, in order (default: all that are usable). */
  providers?: readonly Picture["provider"][];
  /**
   * What the edit is about (« spacex », « dragon »): a picture of a common word
   * must name one of them too, and a picture that does is preferred.
   */
  topics?: readonly string[];
}

const UA = { "User-Agent": "cutkiller (https://github.com/BaldW1N69/CutKiller)" };
const FREE = /^(public domain|pdm|cc0|cc-0|cc[ -]by[ -]\d)/i;
const MAX_BYTES = 12 * 1024 * 1024;
const MIN_SIDE = 600;

const strip = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

async function json<T>(url: string, opts: IllustrateOptions, init: RequestInit = {}): Promise<T> {
  const res = await fetchTimed(opts.fetchImpl ?? fetch, url, {
    ...init,
    headers: { ...UA, ...init.headers },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function searchPexelsPhotos(query: string, opts: IllustrateOptions): Promise<Picture[]> {
  const key = (opts.env ?? process.env).PEXELS_API_KEY;
  if (!key) return [];
  const params = new URLSearchParams({ query, per_page: "10" });
  const body = await json<{
    photos?: {
      width: number;
      height: number;
      alt?: string;
      url: string;
      photographer: string;
      src: { large2x?: string; large?: string };
    }[];
  }>(`https://api.pexels.com/v1/search?${params}`, opts, { headers: { Authorization: key } });
  return (body.photos ?? []).flatMap((p) => {
    const url = p.src.large2x ?? p.src.large;
    if (!url) return [];
    return [
      {
        provider: "pexels" as const,
        title: p.alt || (p.url.split("/").filter(Boolean).pop() ?? ""),
        url,
        width: p.width,
        height: p.height,
        credit: `Photo: ${p.photographer} / Pexels (${p.url})`,
      },
    ];
  });
}

export async function searchCommonsImages(query: string, opts: IllustrateOptions): Promise<Picture[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: "6",
    gsrlimit: "15",
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    iiurlwidth: "1600",
    iiextmetadatafilter: "LicenseShortName|Artist",
  });
  type Page = {
    title: string;
    index?: number;
    imageinfo?: {
      thumburl?: string;
      url: string;
      descriptionurl?: string;
      width?: number;
      height?: number;
      extmetadata?: Record<string, { value: string }>;
    }[];
  };
  const body = await json<{ query?: { pages?: Record<string, Page> } }>(
    `https://commons.wikimedia.org/w/api.php?${params}`,
    opts,
  );
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages.flatMap((p) => {
    const ii = p.imageinfo?.[0];
    const license = ii?.extmetadata?.LicenseShortName?.value ?? "";
    if (!ii || !FREE.test(license)) return [];
    const title = p.title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "");
    const artist = strip(ii.extmetadata?.Artist?.value ?? "unknown");
    return [
      {
        provider: "commons" as const,
        title,
        url: ii.thumburl ?? ii.url,
        width: ii.width ?? 0,
        height: ii.height ?? 0,
        credit: `"${title}" by ${artist}, ${license}, via Wikimedia Commons`,
      },
    ];
  });
}

export async function searchOpenverse(query: string, opts: IllustrateOptions): Promise<Picture[]> {
  const params = new URLSearchParams({ q: query, license: "cc0,pdm,by", page_size: "10", mature: "false" });
  const body = await json<{
    results?: {
      title?: string;
      url: string;
      creator?: string;
      license: string;
      license_version?: string;
      width?: number;
      height?: number;
      source?: string;
    }[];
  }>(`https://api.openverse.org/v1/images/?${params}`, opts);
  return (body.results ?? []).map((r) => {
    const license = r.license === "by" ? `CC BY ${r.license_version ?? ""}`.trim() : r.license.toUpperCase();
    return {
      provider: "openverse" as const,
      title: r.title ?? "",
      url: r.url,
      width: r.width ?? 0,
      height: r.height ?? 0,
      credit: `"${r.title ?? "untitled"}" by ${r.creator ?? "unknown"}, ${license}, via Openverse (${r.source ?? ""})`,
    };
  });
}

export async function searchNasa(query: string, opts: IllustrateOptions): Promise<Picture[]> {
  const params = new URLSearchParams({ q: query, media_type: "image", page_size: "10" });
  const body = await json<{
    collection?: {
      items?: { data?: { title?: string; nasa_id?: string }[]; links?: { href?: string }[] }[];
    };
  }>(`https://images-api.nasa.gov/search?${params}`, opts);
  return (body.collection?.items ?? []).flatMap((it) => {
    const d = it.data?.[0];
    const thumb = it.links?.[0]?.href;
    if (!d?.nasa_id || !thumb?.includes("~thumb")) return [];
    return [
      {
        provider: "nasa" as const,
        title: d.title ?? d.nasa_id,
        // ~large is about 1920 px; NASA does not give the size before download.
        url: thumb.replace("~thumb", "~large"),
        width: 1920,
        height: 1080,
        credit: `"${d.title ?? d.nasa_id}" — NASA (${d.nasa_id}), public domain`,
      },
    ];
  });
}

const SEARCH: Record<Picture["provider"], (q: string, o: IllustrateOptions) => Promise<Picture[]>> = {
  pexels: searchPexelsPhotos,
  commons: searchCommonsImages,
  openverse: searchOpenverse,
  nasa: searchNasa,
};

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean);

/** Its title names the term: every word of it (« crew dragon »), plural or not. */
export function namesTerm(title: string, term: string): boolean {
  const t = new Set(words(title).map((w) => w.replace(/s$/, "")));
  return words(term).every((w) => t.has(w.replace(/s$/, "")));
}

/** Words of a title that say the picture is a detail, a document or a diagram, not the thing. */
const NOT_THE_THING =
  /\b(unit|diagram|logo|map|patch|badge|insignia|detail|interior|component|part|model|drawing|schematic|chart|document|page|plaque|label|sign|poster|stamp|coin|toy|replica|icon|seal|emblem|graph|screenshot|seat|imu|panel|instrument|hardware|mockup|mock-up|simulator|inspection|tool|crate|container|box|cable|wiring|equipment|test|tests|testing|sample|specimen|close-up|closeup|illustration|cutaway|cross-section|blueprint|artwork|rendering|concept|infographic)s?\b/i;

/**
 * Whether a title shows the term itself (named, not a detail, a document or a
 * diagram), in the subject of the edit: -1 and the picture is left out, else 1,
 * or 2 when it also names a topic word. A single common word (« vehicle ») needs
 * a topic word: in a SpaceX talk it is a spacecraft, not any car.
 */
export function relevance(title: string, term: string, topics: readonly string[] = [], name = false): number {
  if (!namesTerm(title, term) || NOT_THE_THING.test(title)) return -1;
  const own = new Set(words(term).map((w) => w.replace(/s$/, "")));
  const others = topics.filter((t) => !own.has(t.replace(/s$/, "")));
  const onTopic = others.some((t) => namesTerm(title, t));
  if (!onTopic && others.length > 0 && !term.includes(" ") && !name) return -1;
  // Otherwise the provider's own ranking decides: it reads more than the title.
  return onTopic ? 2 : 1;
}

/** The most relevant, large enough picture for a term, provider after provider. */
export async function findPicture(
  term: string,
  query: string,
  opts: IllustrateOptions & { name?: boolean },
): Promise<Picture | undefined> {
  const providers = opts.providers ?? (["pexels", "commons", "openverse", "nasa"] as const);
  let best: { pic: Picture; r: number } | undefined;
  for (const p of providers) {
    try {
      const found = (await SEARCH[p](query, opts))
        .filter((pic) => Math.min(pic.width, pic.height) >= MIN_SIDE)
        .map((pic) => ({ pic, r: relevance(pic.title, term, opts.topics, opts.name) }))
        .filter(({ r }) => r >= 0)
        .sort((a, b) => b.r - a.r)[0];
      if (found && (!best || found.r > best.r)) best = found;
      // On topic: no need to ask the next provider.
      if (best && best.r >= 2) break;
    } catch (e) {
      opts.log?.(`⚠ [illustrate] ${p} « ${query} » : ${(e as Error).message}`);
    }
  }
  return best?.pic;
}

/** Downloads a picture (an image, at most 12 MB) to `path`. */
export async function downloadPicture(pic: Picture, path: string, opts: IllustrateOptions): Promise<void> {
  const fetchOpts = {
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    ...(opts.resolveHost ? { resolveHost: opts.resolveHost } : {}),
    init: { headers: UA },
  };
  let res = await fetchPublic(pic.url, fetchOpts);
  // NASA: not every picture has a ~large rendition.
  if (res.status === 404 && pic.provider === "nasa")
    res = await fetchPublic(pic.url.replace("~large", "~medium"), fetchOpts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!/^image\/(jpeg|png|webp)/.test(type)) throw new Error(`not a picture (${type || "unknown type"})`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) throw new Error(`too large (${size} bytes)`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) throw new Error(`too large (${bytes.byteLength} bytes)`);
  await writeFile(path, bytes);
}

/** A word as counted: lower case, bare, singular. */
const stem = (s: string) =>
  s
    .toLowerCase()
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")
    .replace(/'s$/, "")
    .replace(/s$/, "");

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "image";

/**
 * Pictures for the keywords of `spoken` (the words of the edit, in order): at
 * most `max`, saved in `dir`, credits appended to `credits`. Never throws: a
 * keyword without a picture is skipped, with a note.
 */
export async function illustrate(
  spoken: readonly { text: string }[],
  dir: string,
  opts: IllustrateOptions & { language?: string; max?: number; credits?: string } = {},
): Promise<Illustration[]> {
  const log = opts.log ?? (() => {});
  const max = opts.max ?? 6;
  // A common word alone is worth a picture only when the edit is about it: said again
  // and again (« vehicle »), or long and rare (« spacecraft »). « away », « road »,
  // « decade », « post-flight » said in passing get none: their picture adds nothing.
  const said = new Map<string, number>();
  for (const w of spoken) {
    const k = stem(w.text);
    said.set(k, (said.get(k) ?? 0) + 1);
  }
  const worth = (c: { term: string; proper: boolean }) =>
    c.proper ||
    c.term.includes(" ") ||
    (said.get(stem(c.term)) ?? 0) >= 3 ||
    (c.term.length >= 8 && !c.term.includes("-"));
  const candidates = keywordCandidates(spoken, opts.language, max * 3)
    .filter(worth)
    .slice(0, max * 2);
  if (candidates.length === 0) return [];
  const topics = topicWords(spoken, opts.language);
  const topicNames = opts.topics ?? topics.map((t) => t.word);
  const pictureOpts = { ...opts, topics: topicNames };
  // The name said most gives the context of a common word (« vehicle » → « vehicle SpaceX »).
  const main = topics.find((t) => t.proper)?.word;
  const context = main
    ? spoken.map((w) => w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).find((w) => w.toLowerCase() === main)
    : undefined;
  await mkdir(dir, { recursive: true });
  const out: Illustration[] = [];
  const queue = [...candidates.map((c) => ({ term: c.term, display: c.display }))];
  // Said with the picture only when it says more than the picture: a name or a two-word thing.
  const labelOf = (c: { term: string; display: string }) =>
    /\p{Lu}/u.test(c.display) || c.term.includes(" ") ? c.display : undefined;
  const tried = new Set<string>();
  while (queue.length > 0 && out.length < max) {
    const c = queue.shift() as { term: string; display: string };
    // « spacecraft » and « spacecrafts » are one picture.
    const key = c.term.replace(/s\b/g, "");
    if (tried.has(key) || out.some((o) => o.term.split(" ").includes(c.term))) continue;
    tried.add(key);
    const parts = c.display.split(" ");
    const named = parts.some((d) => /^\p{Lu}/u.test(d));
    const queries =
      !named && context && !c.term.includes(context.toLowerCase()) ? [`${c.display} ${context}`] : [];
    queries.push(c.display);
    let pic: Picture | undefined;
    for (const q of queries) {
      pic = await findPicture(c.term, q, { ...pictureOpts, name: named });
      if (pic) break;
    }
    if (!pic) {
      log(tr(`no free picture for « ${c.display} »`, `aucune image libre pour « ${c.display} »`));
      // « SpaceX flies » found nothing: the name alone may (« flies » alone would be
      // insects). A full name (« Kristen Fisher ») stays whole: « Kristen » alone is anyone.
      // « vehicle left » found nothing: « vehicle », the thing the edit is about, may.
      const mixed = parts.length > 1 && parts.some((d) => !/^\p{Lu}/u.test(d));
      for (const d of [...parts].reverse()) {
        const name = /^\p{Lu}/u.test(d);
        if (mixed && d.length >= 4 && (name || worth({ term: d.toLowerCase(), proper: false })))
          queue.unshift({ term: d.toLowerCase(), display: d });
      }
      continue;
    }
    const ext = pic.url.match(/\.(png|webp)(?:$|\?)/i)?.[1]?.toLowerCase() ?? "jpg";
    const file = join(dir, `${String(out.length + 1).padStart(2, "0")}-${slug(c.term)}.${ext}`);
    try {
      const done = await stat(file).catch(() => undefined);
      if (!done) await downloadPicture(pic, file, opts);
      const label = labelOf(c);
      out.push({ term: c.term, file, credit: pic.credit, ...(label ? { label } : {}) });
      if (opts.credits) await appendFile(opts.credits, `Image « ${c.term} »: ${pic.credit}\n`);
      log(`▣ « ${c.display} » → ${pic.title} (${pic.provider})`);
    } catch (e) {
      log(`⚠ [illustrate] « ${c.display} » : ${(e as Error).message}`);
    }
  }
  return out;
}
