/**
 * Third-party media URLs (Openverse, Wikimedia Commons, Pexels) come from API
 * responses: before CutKiller or FFmpeg downloads one, it must be https and
 * point at a public address — never this machine, its network or a cloud
 * metadata service (SSRF).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { tr } from "@cutkiller/core";

/**
 * Name given to the free libraries: generic, nothing about who runs CutKiller. Some
 * services ask for a contact: that is the user's choice, in CUTKILLER_USER_AGENT.
 */
export const USER_AGENT = process.env.CUTKILLER_USER_AGENT?.trim() || "video-editor/1.0";

export type HostResolver = (host: string) => Promise<string[]>;

const resolveAll: HostResolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** The 8 hextets of an IPv6 address (`::` expanded, a dotted IPv4 tail converted), or undefined. */
function ipv6Hextets(ip: string): number[] | undefined {
  let text = ip.toLowerCase().split("%")[0] ?? "";
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const [a = 0, b = 0, c = 0, d = 0] = (dotted[1] as string).split(".").map(Number);
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = text.split("::");
  const parse = (part: string) => (part ? part.split(":").map((h) => Number.parseInt(h, 16)) : []);
  const left = parse(head);
  const right = tail === undefined ? [] : parse(tail);
  const fill = 8 - left.length - right.length;
  if (fill < 0 || (tail === undefined && fill !== 0)) return undefined;
  const all = [...left, ...new Array<number>(fill).fill(0), ...right];
  return all.every((h) => Number.isInteger(h) && h >= 0 && h <= 0xffff) ? all : undefined;
}

function privateV4(ip: string): boolean {
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/**
 * Loopback, private, link-local, carrier-grade NAT, multicast, unspecified (IPv4 and
 * IPv6), and every IPv6 form that embeds an IPv4 address (mapped `::ffff:7f00:1` as
 * URL parsing writes it, compatible, NAT64, 6to4): the embedded address is judged.
 */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const h = ipv6Hextets(ip);
  if (!h) return true; // unreadable: refuse
  const [h0 = 0, h1 = 0, , , , h5 = 0, h6 = 0, h7 = 0] = h;
  const zeroPrefix = h.slice(0, 5).every((x) => x === 0);
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible, deprecated), :: and ::1 included.
  if (zeroPrefix && (h5 === 0xffff || h5 === 0)) {
    if (h5 === 0 && h6 === 0 && h7 <= 1) return true;
    return privateV4(v4From(h6, h7));
  }
  if (h0 === 0x64 && h1 === 0xff9b) return privateV4(v4From(h6, h7)); // NAT64
  if (h0 === 0x2002) return privateV4(v4From(h1, h[2] ?? 0)); // 6to4
  return (
    (h0 & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (h0 & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (h0 & 0xff00) === 0xff00 // multicast
  );
}

/** The URL, if it is https and every address of its host is public; throws otherwise. */
export async function publicHttpsUrl(url: string, resolveHost: HostResolver = resolveAll): Promise<string> {
  const u = new URL(url);
  const refuse = (why: string) => {
    throw new Error(tr(`refused download ${u.origin}: ${why}`, `téléchargement refusé ${u.origin} : ${why}`));
  };
  if (u.protocol !== "https:") refuse("https only");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await resolveHost(host);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) refuse("private or local address");
  return u.toString();
}

/** FFmpeg reading a remote media: https only, never local files or other protocols. */
export const REMOTE_INPUT_GUARD = ["-protocol_whitelist", "https,tls,tcp,crypto"];

/** Longest wait for a remote server to answer: past it the request fails instead of hanging. */
export const NET_TIMEOUT_MS = 30_000;

/** Times a request is sent again when the server says « too many requests ». */
const RETRIES = 3;
/** Longest pause a server may ask for before we do without its answer. */
const MAX_WAIT_S = 60;

/** Seconds asked by a Retry-After header (a number or a date), 2 s without one. */
export function retryAfterS(header: string | null, now = Date.now()): number {
  if (!header) return 2;
  const s = /^\d+$/.test(header.trim()) ? Number(header) : (Date.parse(header) - now) / 1000;
  return Number.isFinite(s) ? Math.max(1, s) : 2;
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * fetch() that gives up when no response headers arrive within `ms`
 * (a silent API used to block `auto --music` forever), and that waits as long as
 * the server asks when it answers « too many requests » (429, or 503 with a
 * Retry-After): free libraries limit the rate, and giving up lost the picture.
 */
export async function fetchTimed(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
  ms = NET_TIMEOUT_MS,
  sleep: (ms: number) => Promise<void> = pause,
): Promise<Response> {
  for (let k = 0; ; k++) {
    const res = await fetchOnce(fetchImpl, url, init, ms);
    const after = res.headers?.get("retry-after") ?? null;
    if (k >= RETRIES || !(res.status === 429 || (res.status === 503 && after))) return res;
    // Each refusal in a row waits a little longer than asked.
    const wait = retryAfterS(after) + k * 2;
    if (wait > MAX_WAIT_S) return res;
    await res.body?.cancel();
    await sleep(wait * 1000);
  }
}

/** What MediaWiki answers, with a code 200, when it will answer later. */
const BUSY = /too-busy|ratelimited|maxlag|readonly/;
let commonsTurn: Promise<unknown> = Promise.resolve();

/**
 * JSON of the Wikimedia Commons API. Requests go one after the other, as Wikimedia asks:
 * sent together they were refused, and one pause now serves all. « Search is too busy »
 * comes with a code 200: read as « no result », it silently left edits without footage.
 */
export function commonsJson<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
  sleep: (ms: number) => Promise<void> = pause,
): Promise<T> {
  const ask = async (): Promise<T> => {
    for (let k = 0; ; k++) {
      const res = await fetchTimed(fetchImpl, url, init, NET_TIMEOUT_MS, sleep);
      if (!res.ok) throw new Error(`Wikimedia Commons: HTTP ${res.status}`);
      const body = (await res.json()) as T & { error?: { code?: string } };
      if (!body.error) return body;
      const code = body.error.code ?? "?";
      if (k >= RETRIES || !BUSY.test(code)) throw new Error(`Wikimedia Commons: ${code}`);
      await sleep((retryAfterS(res.headers?.get("retry-after") ?? null) + 3 * (k + 1)) * 1000);
    }
  };
  const mine = commonsTurn.then(ask, ask);
  commonsTurn = mine.catch(() => {});
  return mine;
}

async function fetchOnce(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  ms: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(
    () =>
      ctrl.abort(
        new Error(tr(`no answer within ${ms / 1000} s: ${url}`, `pas de réponse en ${ms / 1000} s : ${url}`)),
      ),
    ms,
  );
  const signal = init.signal ? AbortSignal.any([init.signal, ctrl.signal]) : ctrl.signal;
  try {
    return await fetchImpl(url, { ...init, signal });
  } catch (e) {
    throw ctrl.signal.aborted ? ctrl.signal.reason : e;
  } finally {
    clearTimeout(timer);
  }
}

/** fetch() of a third-party URL, every redirect checked again (at most 5). */
export async function fetchPublic(
  url: string,
  opts: { fetchImpl?: typeof fetch; resolveHost?: HostResolver; init?: RequestInit } = {},
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    const target = await publicHttpsUrl(current, opts.resolveHost);
    const res = await fetchTimed(opts.fetchImpl ?? fetch, target, { ...opts.init, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location) return res;
    current = new URL(location, target).toString();
  }
  throw new Error(tr(`too many redirects: ${url}`, `trop de redirections : ${url}`));
}
