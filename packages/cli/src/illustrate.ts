/**
 * Pictures of what is said: the keywords of an edit (« space shuttle », « Crew
 * Dragon ») get a free picture each, downloaded next to the EDL, with its credit
 * in credits.txt. The graphics pass then shows each picture on its word.
 *
 * Sources, in order: Pexels photos when PEXELS_API_KEY is set (Pexels license),
 * Wikimedia Commons (public domain, CC0, CC BY), Openverse (same licences), NASA
 * Image Library (public domain; NASA asks for a credit line). A picture is kept
 * only if its title names the keyword (no random car for « vehicle ») and, when the
 * `look` worker is there, if the picture itself shows it: « Space Shuttle » is also
 * the title of an electric car parked at Kennedy. The main terms also get footage
 * (`footage.ts`), shown full frame in place of the speaker.
 */
import { appendFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Illustration, tr } from "@cutkiller/core";
import { keywordCandidates, topicWords } from "@cutkiller/editorial";
import {
  aiMade,
  appeal,
  type Footage,
  type FootageProvider,
  findFootage,
  type LookFn,
  shows,
  VIDEO_PROVIDERS,
  whyNot,
} from "./footage";
import { commonsJson, fetchPublic, fetchTimed, type HostResolver, USER_AGENT } from "./net";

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
  /** Looks at the pictures themselves; without it, titles alone decide and there is no footage. */
  look?: LookFn;
  /**
   * Each term in English, in order: its translations, the best first. The libraries are titled
   * in English and the `look` model learnt English: « bateau » finds nothing there, « ship » does.
   */
  translate?: (terms: readonly string[]) => Promise<readonly (readonly string[])[]>;
  /** Most pieces of footage (default 0). */
  videos?: number;
  /** Longest time a piece of footage is shown, in seconds. */
  videoS?: number;
  /** The edit is wider than tall. */
  wide?: boolean;
  /** Width / height of the edit. */
  aspect?: number;
  videoProviders?: readonly FootageProvider[];
}

const UA = { "User-Agent": USER_AGENT };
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
    // Most are share-alike and left out: with 15, « Beirut » had none left.
    gsrlimit: "50",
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
  const body = await commonsJson<{ query?: { pages?: Record<string, Page> } }>(
    opts.fetchImpl ?? fetch,
    `https://commons.wikimedia.org/w/api.php?${params}`,
    { headers: UA },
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

const PROVIDERS = ["pexels", "commons", "openverse", "nasa"] as const;

/** Words that may stand between those of a term in a title (« baie de Saint-François »). */
const SPREAD = 2;

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean);

/**
 * Its title names the term: every word of it (« crew dragon »), plural or not, and close
 * together: « Tombe de François-René…, Saint-Malo, vue de la baie » is no « baie Saint-François ».
 */
export function namesTerm(title: string, term: string): boolean {
  const singular = (s: string) => words(s).map((w) => w.replace(/s$/, ""));
  const t = singular(title);
  const need = [...new Set(singular(term))];
  const span = need.length + SPREAD;
  return t.some((_, i) => need.every((w) => t.slice(i, i + span).includes(w)));
}

/** Words of a title that say the picture is a detail, a document or a diagram, not the thing. */
const NOT_THE_THING =
  /\b(unit|diagram|logo|map|patch|badge|insignia|detail|interior|component|part|model|drawing|schematic|chart|document|page|plaque|label|sign|poster|stamp|coin|toy|replica|icon|seal|emblem|graph|screenshot|seat|imu|panel|instrument|hardware|mockup|mock-up|simulator|inspection|tool|crate|container|box|cable|wiring|equipment|test|tests|testing|sample|specimen|close-up|closeup|illustration|cutaway|cross-section|blueprint|artwork|rendering|concept|infographic|assembly|building|museum|visitor|plan|carte|dessin|gravure|schéma|affiche|timbre|maquette|jouet|écusson|musée|tableau|peinture|engraving|painting)s?\b/i;

/** People gathered around the thing's name, not the thing. */
const OFFICIAL =
  /\b(visits?|visiting|announces?|announced|announcement|ambassador|minister|president|senator|governor|mayor|secretary|administrator|delegation|ceremony|signing|conference|briefing|meeting|portrait|headshot|award|awards|speaks|speech|remarks|interview|ministre|président|présidente|maire|préfet|cérémonie|conférence|réunion|inauguration|discours|visite)\b/i;

/** A drama is never an illustration: « Challenger launch and breakup » for « space shuttle ». */
const DRAMA =
  /\b(breakup|disaster|explosion|exploded|explodes|crash|crashed|accident|death|dead|funeral|memorial|victims?|killed|tragedy|wreck|wreckage|debris|corpse|autopsy|massacre|murder|suicide|shipwreck|sinking|catastrophe|naufrage|épave|incendie|morts?|décès|obsèques|victime|guerre|blockade|missiles?|air ?strikes?|strikes?|bomb(s|ed|ing|ings)?|shelling|combat|attacks?|attacked|battle|violating|disables|disabled|militia|basij|hostilities|on fire|attentat|bombardement|bataille)\b/i;

/** A leisure is not a trade: a regatta or a tourist boat for a sailor's « bateaux »; nor is a shop the thing. */
const LEISURE =
  /\b(regatta|racing|race|races|rowing|dragon|tourists?|touristic|sightseeing|parade|festival|carnival|parisiens?|mouches?|régates?|course|touristes?|touristiques?|défilé|(?<!\bin (?:a|the) )(?:stores?|superstore|shops?|showroom)|king of|queen of|(?<!\b(?:un|une|le|la) )(?:magasins?|boutiques?))\b/i;

/**
 * Whether a title shows the term itself (named, not a detail, a document or a
 * diagram), in the subject of the edit: -1 and the picture is left out, else 1,
 * or 2 when it also names a topic word. A single common word (« vehicle ») needs
 * a topic word: in a SpaceX talk it is a spacecraft, not any car.
 */
export function relevance(title: string, term: string, topics: readonly string[] = [], name = false): number {
  if (!namesTerm(title, term)) return -1;
  // « Ares I-X and Space Shuttle Atlantis » shows Ares I-X, the shuttle far behind.
  const flat = ` ${words(title.replace(/&/g, " and ")).join(" ")} `;
  if (new RegExp(` (and|with|et|avec) (the |la |le |les )?${words(term)[0]}`, "u").test(flat)) return -1;
  // The term's own words do not count (« building » said by an architect).
  const said = new Set(words(term).map((w) => w.replace(/s$/, "")));
  const rest = title
    .split(/\s+/)
    .filter((w) => !said.has((words(w)[0] ?? "").replace(/s$/, "")))
    .join(" ");
  if ([NOT_THE_THING, OFFICIAL, DRAMA, LEISURE].some((re) => re.test(rest))) return -1;
  const own = new Set(words(term).map((w) => w.replace(/s$/, "")));
  const others = topics.filter((t) => !own.has(t.replace(/s$/, "")));
  const onTopic = others.some((t) => namesTerm(title, t));
  if (!onTopic && others.length > 0 && !term.includes(" ") && !name) return -1;
  // Otherwise the provider's own ranking decides: it reads more than the title.
  return onTopic ? 2 : 1;
}

/**
 * An edit about space: NASA's library holds little else, and there « ship » is a cargo
 * spacecraft. « satellite » alone does not count (a phone).
 */
const SPACE =
  /^(nasa|esa|spacex|space|spaceship|spacecrafts?|astronauts?|cosmonauts?|rockets?|shuttles?|orbit|orbital|orbiter|apollo|lunar|galaxy|telescope|spatiale?s?|spatiaux|astronautes?|cosmonautes?|fus[ée]es?|navettes?|orbite|orbitale?|lunaire|galaxie|télescope)$/;
export const aboutSpace = (spoken: readonly { text: string }[]): boolean =>
  spoken.filter((w) => words(w.text).some((t) => SPACE.test(t))).length >= 2;

/** « polyvalente », « promotionnelle », « éducation »: a quality or a notion, not a thing. */
const FRENCH_QUALITY = /(ente|elle|ive|ique|ime|aire|euse|able|ible|(?<!\bsta)tion|sion)s?$/;

/** « -euse » that is someone, not a machine. */
const FRENCH_WOMAN =
  /^(chanteu|danseu|vendeu|serveu|coiffeu|acheteu|travailleu|joueu|nageu|coureu|voyageu|visiteu|entraîneu|programmeu|influenceu|youtubeu|streameu|rappeu|chercheu|menteu|voleu|tueu|amoureu|religieu|malheureu)se$/;

/** Terms whose footage is searched ahead. */
const AHEAD = 2;
/** Times a topic is said to be the subject of the edit, and the pictures it then gets. */
const SUBJECT_MENTIONS = 5;
const SUBJECT_PICTURES = 6;
/** Pictures looked at for one term. */
const LOOKED_AT = 5;

/** The most relevant, large enough pictures for a term, provider after provider, best first. */
export async function findPictures(
  term: string,
  query: string,
  opts: IllustrateOptions & { name?: boolean; relevant?: (title: string) => number },
  want = LOOKED_AT,
): Promise<Picture[]> {
  const providers = opts.providers ?? PROVIDERS;
  const found: { pic: Picture; r: number }[] = [];
  const relevant = opts.relevant ?? ((title) => relevance(title, term, opts.topics, opts.name));
  for (const p of providers) {
    try {
      found.push(
        ...(await SEARCH[p](query, opts))
          .filter((pic) => Math.min(pic.width, pic.height) >= MIN_SIDE && !aiMade(pic.title, pic.credit))
          .map((pic) => ({ pic, r: relevant(pic.title) }))
          .filter(({ r }) => r >= 0),
      );
      // Enough on topic: no need to ask the next provider.
      if (found.filter(({ r }) => r >= 2).length >= want) break;
    } catch (e) {
      opts.log?.(`⚠ [illustrate] ${p} « ${query} » : ${(e as Error).message}`);
    }
  }
  // « Pad abort (1) » and « Pad abort (2) » are one picture.
  const seen = new Set<string>();
  const same = (title: string) =>
    words(title)
      .filter((w) => !/\d/.test(w))
      .join(" ");
  return found
    .sort((a, b) => b.r - a.r)
    .filter(({ pic }) => !seen.has(same(pic.title)) && seen.add(same(pic.title)))
    .slice(0, want)
    .map(({ pic }) => pic);
}

export const findPicture = async (
  term: string,
  query: string,
  opts: IllustrateOptions & { name?: boolean },
) => (await findPictures(term, query, opts, 1))[0];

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

/** Words kept on each side of a term, and times it is read: what is said of it. */
const AROUND = 9;
const READ = 3;
/** The words around each mention of a term, within its sentence: « I drove a Tesla across the country ». */
export function sayings(spoken: readonly { text: string }[], term: string): string[] {
  const need = term.split(" ").map(stem);
  const end = (k: number) => /[.!?…]$/.test(spoken[k]?.text ?? ".");
  const out: string[] = [];
  spoken.forEach((_, i) => {
    if (out.length >= READ || !need.every((w, k) => stem(spoken[i + k]?.text ?? "") === w)) return;
    let from = i;
    while (from > 0 && i - from < AROUND && !end(from - 1)) from--;
    let to = i + need.length - 1;
    while (to < spoken.length - 1 && to - i < AROUND && !end(to)) to++;
    out.push(
      spoken
        .slice(from, to + 1)
        .map((w) => w.text)
        .join(" "),
    );
  });
  return out;
}

/** A picture less like what is said than this shows another thing of the same name (215 pictures sorted by eye). */
const FITS = 0.19;
/**
 * A name alone means many things: it is judged on the rest of the sentence. « I drove a … across
 * the country » is a car, not the inventor; « my phone is made by … » is no fruit.
 */
const FITS_NAME = 0.17;
/** A place has one meaning: an edit about astronauts may show Houston. */
const PLACE = 0.015;

/** The edit speaks of another time: its pictures may be in black and white. */
const PAST =
  /^(1[89]\d\d|19[0-7]0s|war|wars|wartime|century|centuries|ancestors?|guerres?|siècles?|ancêtres?|autrefois|jadis)$/;
const ofThePast = (spoken: readonly { text: string }[]) =>
  spoken.some((w, k) => {
    const t = words(w.text)[0] ?? "";
    return (
      (PAST.test(t) && !(/^1[89]\d\d$/.test(t) && Number(t) >= 1980)) ||
      (/^(années|the)$/.test(t) &&
        /^([1-7]0s?|twenties|thirties|forties|fifties|sixties)$/.test(
          words(spoken[k + 1]?.text ?? "")[0] ?? "",
        ))
    );
  });

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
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
  const french = /^fr/i.test(opts.language ?? "");
  const worth = (c: { term: string; proper: boolean }) => {
    if (c.proper || c.term.includes(" ")) return true;
    // However often it is said, « maritime » is a quality: its pictures are of anything.
    if (french && /(itime|ionnelle?|ative|itive)s?$/.test(c.term)) return false;
    const times = said.get(stem(c.term)) ?? 0;
    if (times >= 3) return true;
    // « la photocopieuse »: a machine, however few times it is said.
    if (french && machine(c.term)) return true;
    // In French, long words said once are mostly qualities and notions (« promotionnelles »):
    // said twice, a thing comes back in the story (« matelas »).
    return french
      ? times >= 2 && c.term.length >= 7 && !FRENCH_QUALITY.test(c.term)
      : c.term.length >= 8 && !c.term.includes("-");
  };
  const machine = (term: string) =>
    /^\p{L}{5,}euse$/u.test(term) &&
    !FRENCH_WOMAN.test(term) &&
    spoken.some((w, k) => stem(w.text) === stem(term) && /^(la|une|cette)$/i.test(spoken[k - 1]?.text ?? ""));
  const candidates = keywordCandidates(spoken, opts.language, max * 3)
    .filter(worth)
    .slice(0, max * 2);
  if (candidates.length === 0) return [];
  const topics = topicWords(spoken, opts.language);
  // Without a name (« SpaceX »), a common word means what it always means: « bateau » needs
  // no other word to be a boat, and asking for one left the subject without a picture.
  const named = topics.some((t) => t.proper);
  const topicList = opts.topics ?? (named ? topics.map((t) => t.word) : []);
  // The name said most gives the context of a common word (« vehicle » → « vehicle SpaceX »).
  const main = topics.find((t) => t.proper)?.word;
  const context = main
    ? spoken.map((w) => w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).find((w) => w.toLowerCase() === main)
    : undefined;
  /** What each term is called in English, when the edit speaks another language. */
  const english = new Map<string, readonly string[]>();
  const translateAll = async (terms: readonly string[]) => {
    const missing = [...new Set(terms)].filter((t) => !english.has(t));
    if (!opts.translate || missing.length === 0 || /^en/i.test(opts.language ?? "")) return;
    try {
      const done = await opts.translate(missing);
      missing.forEach((t, k) => {
        english.set(t, done[k]?.length ? done[k] : [t]);
      });
    } catch (e) {
      for (const t of missing) english.set(t, [t]);
      log(
        tr(
          `⚠ [illustrate] keywords not translated, searched as said: ${(e as Error).message.split("\n")[0]}`,
          `⚠ [illustrate] mots-clés non traduits, cherchés tels quels : ${(e as Error).message.split("\n")[0]}`,
        ),
      );
    }
  };
  /** Whole sentences in English; as they are when they cannot be translated. */
  const translated = async (said: readonly string[]): Promise<readonly string[]> => {
    if (!opts.translate || said.length === 0 || /^en/i.test(opts.language ?? "")) return said;
    const done = await opts.translate(said).catch(() => []);
    return said.map((s, k) => done[k]?.[0] ?? s);
  };
  const allEnglish = (display: string) => english.get(display) ?? [display];
  const inEnglish = (display: string) => allEnglish(display)[0] ?? display;
  await translateAll([...candidates.map((c) => c.display), ...topicList, ...(context ? [context] : [])]);
  const topicNames = [...new Set([...topicList, ...topicList.map((t) => inEnglish(t).toLowerCase())])];
  const space = aboutSpace(spoken);
  const usable = <P extends string>(list: readonly P[]) => list.filter((p) => space || p !== "nasa");
  const pictureOpts = { ...opts, topics: topicNames, providers: opts.providers ?? usable(PROVIDERS) };
  const videoProviders = opts.videoProviders ?? usable(VIDEO_PROVIDERS);
  /** A title may name the thing as it is said, or in English. */
  const titled = (c: { term: string; display: string }, name: boolean) => {
    const names = new Set([c.term, ...allEnglish(c.display).map((t) => t.toLowerCase())]);
    return (title: string) => Math.max(...[...names].map((t) => relevance(title, t, topicNames, name)));
  };
  await mkdir(dir, { recursive: true });
  const out: Illustration[] = [];
  const spare: Illustration[] = [];
  const queue = [...candidates.map((c) => ({ term: c.term, display: c.display }))];
  // Said with the picture only when it says more than the picture: a name or a two-word thing.
  const labelOf = (c: { term: string; display: string }) =>
    /\p{Lu}/u.test(c.display) || c.term.includes(" ") ? c.display : undefined;
  const credit = (line: string) => (opts.credits ? appendFile(opts.credits, `${line}\n`) : Promise.resolve());
  let look = opts.look;
  // The model may be missing (offline first run): titles decide alone, once said.
  const safeLook: LookFn = async (images, terms, context) => {
    if (!look) return images.map(() => null);
    try {
      return await look(images, terms, context);
    } catch (e) {
      look = undefined;
      log(
        tr(
          `⚠ [illustrate] pictures cannot be looked at, titles alone decide: ${(e as Error).message.split("\n")[0]}`,
          `⚠ [illustrate] images non regardées, seuls les titres décident : ${(e as Error).message.split("\n")[0]}`,
        ),
      );
      return images.map(() => null);
    }
  };
  const past = ofThePast(spoken);
  const contexts = new Map<string, Promise<readonly string[]>>();
  /** A name of one word: « Boeing », « Apple », not « Crew Dragon ». */
  const bareName = (c: Term) => /^\p{Lu}/u.test(c.display) && !c.term.includes(" ");
  /** What is said of a term, in English, then the subjects of the edit: without the term when it is a bare name. */
  const contextOf = (c: Term) => {
    const known = contexts.get(c.term);
    if (known) return known;
    const read = async () => {
      const bare = bareName(c);
      const said = sayings(spoken, c.term).map((s) =>
        bare
          ? s
              .split(" ")
              .filter((w) => stem(w) !== stem(c.term))
              .join(" ")
          : s,
      );
      const subjects = topicNames.filter((t) => stem(t) !== stem(c.term)).slice(0, 4);
      const about = [...(bare ? [] : [inEnglish(c.display)]), ...subjects].join(", ");
      return [...(await translated(said)), ...(subjects.length > 0 ? [about] : [])];
    };
    const job = read();
    contexts.set(c.term, job);
    return job;
  };
  /** Looks at pictures of a term, and judges whether they are of what the edit means by it. */
  const lookFor =
    (c: Term, named: boolean): LookFn =>
    async (images, terms) =>
      (await safeLook(images, terms, await contextOf(c))).map((l) => {
        if (!l) return l;
        const place = named && (l.place ?? 0) > PLACE;
        const fits = l.context === undefined || place || l.context >= (bareName(c) ? FITS_NAME : FITS);
        return { ...l, fits, archive: l.archive === true && !past };
      });
  let videos = opts.videos ?? 0;
  let n = 0;
  const name = (term: string, ext: string) =>
    join(dir, `${String(++n).padStart(2, "0")}-${slug(term)}.${ext}`);
  /** Times its topic words are said: 0 for a thing named in passing. */
  const weight = new Map(topics.map((t) => [stem(t.word), t.count]));
  const topicOf = (term: string): { topic?: number; about?: string[] } => {
    const w = term.split(" ").reduce((sum, x) => sum + (weight.get(stem(x)) ?? 0), 0);
    if (w === 0) return {};
    // What else the edit is about, but for the things that have pictures of their own.
    const other = new Set(
      candidates
        .filter((c) => c.term !== term)
        .flatMap((c) => c.term.split(" ").map(stem))
        .filter((x) => !term.split(" ").map(stem).includes(x)),
    );
    const about = topics.map((t) => t.word).filter((t) => !other.has(stem(t)));
    return { topic: w, ...(w >= SUBJECT_MENTIONS ? { about } : {}) };
  };
  /** What the edit is about, said again and again: it fills the stretches where nothing else is named. */
  const isSubject = (term: string) => (topicOf(term).topic ?? 0) >= SUBJECT_MENTIONS;
  const shownTitles = new Set<string>();
  type Term = { term: string; display: string };
  /** What to search for a term, and what its pictures must look like. */
  const plan = (c: Term) => {
    const parts = c.display.split(" ");
    const named = parts.some((d) => /^\p{Lu}/u.test(d));
    const seen = inEnglish(c.display);
    const about = context ? inEnglish(context) : undefined;
    const alone = !about || c.term.includes((context ?? "").toLowerCase());
    const inContext = !named && !alone ? [`${seen} ${about}`] : [];
    const queries = [
      ...new Set([
        ...inContext,
        ...allEnglish(c.display).slice(0, named ? 1 : isSubject(c.term) ? 3 : 2),
        c.display,
      ]),
    ];
    // What the picture must look like: the thing, or the thing as the edit speaks of it.
    // A lone common word is only that: « vehicle » alone would accept any lorry.
    const inEdit = alone ? undefined : `${about} ${seen}`;
    const shown = !inEdit ? [seen] : named || c.term.includes(" ") ? [seen, inEdit] : [inEdit];
    return { parts, named, queries, shown };
  };
  const footage = new Map<string, Promise<(Footage & { file: string }) | undefined>>();
  const footageOf = (c: Term) => {
    const known = footage.get(c.term);
    if (known) return known;
    const { named, queries, shown } = plan(c);
    const file = join(dir, `.footage-${footage.size}.mp4`);
    const search = async () => {
      for (const q of queries) {
        const found = await findFootage(q, shown, file, titled(c, named), lookFor(c, named), {
          ...opts,
          videoProviders,
          seconds: opts.videoS ?? 3.5,
        });
        if (found) return { ...found, file };
      }
      return undefined;
    };
    const job = search().catch((e: Error) => {
      log(`⚠ [illustrate] « ${c.display} » : ${e.message.split("\n")[0]}`);
      return undefined;
    });
    footage.set(c.term, job);
    return job;
  };
  const showFootage = async (c: Term, found: Footage & { file: string }) => {
    const file = name(c.term, "mp4");
    await rename(found.file, file);
    videos--;
    out.push({ term: c.term, file, credit: found.clip.credit, ...topicOf(c.term), video: found.video });
    await credit(`Video « ${c.term} »: ${found.clip.credit}`);
    log(`▶ « ${c.display} » → ${found.clip.title} (${found.clip.provider})`);
  };
  const tried = new Set<string>();
  while (queue.length > 0 && out.length < max) {
    const c = queue.shift() as { term: string; display: string };
    // « spacecraft » and « spacecrafts » are one picture.
    const key = c.term.replace(/s\b/g, "");
    if (tried.has(key) || out.some((o) => o.term.split(" ").includes(c.term))) continue;
    tried.add(key);
    const { parts, named, queries, shown } = plan(c);
    const label = labelOf(c);
    const before = out.length;
    if (videos > 0 && look) {
      // The next terms' footage is searched meanwhile: most of the time is spent on the network.
      const mine = footageOf(c);
      for (const next of queue.slice(0, AHEAD)) footageOf(next);
      const found = await mine;
      if (found) {
        await showFootage(c, found);
        // The subject of the edit is worth a second shot, from another clip.
        if (isSubject(c.term) && videos > 0) {
          const again = join(dir, ".footage-again.mp4");
          const rank = titled(c, named);
          const other = (title: string) => (title === found.clip.title ? -1 : rank(title));
          for (const q of [...queries].reverse()) {
            const more = await findFootage(q, shown, again, other, lookFor(c, named), {
              ...opts,
              videoProviders,
              seconds: opts.videoS ?? 3.5,
            }).catch(() => undefined);
            if (!more) continue;
            const second = name(c.term, "mp4");
            await rename(again, second);
            videos--;
            spare.push({
              term: c.term,
              file: second,
              credit: more.clip.credit,
              ...topicOf(c.term),
              video: more.video,
            });
            await credit(`Video « ${c.term} »: ${more.clip.credit}`);
            log(`▶ « ${c.display} » → ${more.clip.title} (${more.clip.provider})`);
            break;
          }
        }
      }
    }
    // Said again and again: a second picture for a later mention.
    const mentions = Math.min(...c.term.split(" ").map((w) => said.get(stem(w)) ?? 0));
    // The subject itself gets more: it may come back between two mentions.
    const subject = isSubject(c.term);
    const want = subject ? SUBJECT_PICTURES : (mentions >= 3 ? 2 : 1) + (topicOf(c.term).topic ? 1 : 0);
    let kept = 0;
    for (const q of queries) {
      // The subject is searched by every name it has (« vessels », « ships »), others by the first that answers.
      if (kept >= (subject ? want : 1)) break;
      const pics = await findPictures(
        c.term,
        q,
        { ...pictureOpts, relevant: (title) => (shownTitles.has(title) ? -1 : titled(c, named)(title)) },
        look ? LOOKED_AT : 1,
      );
      const files = await Promise.all(
        pics.map(async (pic, k) => {
          const ext = pic.url.match(/\.(png|webp)(?:$|\?)/i)?.[1]?.toLowerCase() ?? "jpg";
          const tmp = join(dir, `.look-${k}.${ext}`);
          try {
            await downloadPicture(pic, tmp, opts);
            return { pic, tmp, ext };
          } catch (e) {
            log(`⚠ [illustrate] « ${c.display} » : ${(e as Error).message}`);
            return undefined;
          }
        }),
      );
      const got = files.filter((f) => f !== undefined);
      const looks =
        got.length > 0
          ? await lookFor(c, named)(
              got.map((f) => f.tmp),
              shown,
            )
          : [];
      const good = look
        ? got
            .map((f, k) => ({ ...f, look: looks[k] }))
            .filter((f) => shows(f.look))
            .sort((a, b) => appeal(b.look) - appeal(a.look))
        : got;
      if (look && got.length > 0 && good.length === 0) {
        const reasons = [...new Set(looks.flatMap((l) => whyNot(l) ?? []))].join(", ");
        log(
          tr(
            `« ${q} »: ${got.length} picture(s) with the right title left out: ${reasons}`,
            `« ${q} » : ${got.length} image(s) au bon titre écartée(s) : ${reasons}`,
          ),
        );
      }
      for (const f of good.slice(0, want - kept)) {
        shownTitles.add(f.pic.title);
        const file = name(c.term, f.ext);
        await rename(f.tmp, file);
        const item = {
          term: c.term,
          file,
          credit: f.pic.credit,
          ...topicOf(c.term),
          ...(label ? { label } : {}),
        };
        // Every term gets its first picture before any gets a second.
        (out.length === before ? out : spare).push(item);
        kept++;
        await credit(`Image « ${c.term} »: ${f.pic.credit}`);
        log(`▣ « ${c.display} » → ${f.pic.title} (${f.pic.provider})`);
      }
      await Promise.all(got.map((f) => rm(f.tmp, { force: true })));
    }
    // No picture fits, but footage was found ahead: one more than wanted rather than none.
    const ahead = out.length === before ? await footage.get(c.term) : undefined;
    if (ahead) await showFootage(c, ahead);
    if (out.length > before) continue;
    log(tr(`no free picture for « ${c.display} »`, `aucune image libre pour « ${c.display} »`));
    // « SpaceX flies » found nothing: the name alone may (« flies » alone would be
    // insects). A full name (« Kristen Fisher ») stays whole: « Kristen » alone is anyone.
    // « vehicle left » found nothing: « vehicle », the thing the edit is about, may.
    const mixed = parts.length > 1 && parts.some((d) => !/^\p{Lu}/u.test(d));
    // In French the thing comes first, and what follows only qualifies it: « Saint-François »
    // alone is a statue, not the bay; « sociales » alone is not a connection.
    for (const d of french ? parts.slice(0, 1) : [...parts].reverse()) {
      const isName = /^\p{Lu}/u.test(d);
      if (mixed && d.length >= 4 && (isName || worth({ term: d.toLowerCase(), proper: false })))
        queue.unshift({ term: d.toLowerCase(), display: d });
    }
    await translateAll(queue.map((x) => x.display));
  }
  // Footage found ahead for a term that was not kept in the end.
  for (const job of footage.values()) {
    const f = await job;
    if (f) await rm(f.file, { force: true });
  }
  return [...out, ...spare].slice(0, max);
}
