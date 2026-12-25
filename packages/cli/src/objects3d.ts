/**
 * Real 3D objects for the gags: Objaverse, 46 000 models by their name, free to use when their
 * author is named. Only those anyone may use, sales included (CC BY and CC0), are offered.
 */
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { tr } from "@cutkiller/core";
import { contactSheet, objectViews } from "@cutkiller/render";
import { fetchPublic, USER_AGENT } from "./net";

/** The revision the paths below were read in: files do not move in it. */
const SET =
  "https://huggingface.co/datasets/allenai/objaverse/resolve/d77892b9b88fbd7967754d6f022fe8fe2bec15a9";
const DETAILS = "https://api.sketchfab.com/v3/models/";
/** Objects of a kind looked at, those offered, and asked for at once. */
const LOOKED = 40;
const OFFERED = 8;
const AT_ONCE = 5;
/** Most triangles of one: more is slow to draw and shows no more. */
const TRIANGLES = 400_000;
const HEAVIEST = 80e6;
const FREE: Record<string, string> = { by: "CC BY 4.0", cc0: "CC0" };

export interface Object3d {
  id: string;
  name: string;
  author: string;
  licence: string;
  likes: number;
  credit: string;
  thumbnail?: string;
}

type Net = { fetchImpl?: typeof fetch; cache?: string };
const cacheOf = (net: Net) =>
  net.cache ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "cutkiller", "objects");

async function get(url: string, net: Net): Promise<Buffer> {
  const res = await fetchPublic(url, {
    ...(net.fetchImpl && { fetchImpl: net.fetchImpl }),
    init: { headers: { "user-agent": USER_AGENT } },
  });
  if (!res.ok) throw new Error(`${new URL(url).hostname}: HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > HEAVIEST)
    throw new Error(tr("the model is too heavy", "le modèle est trop lourd"));
  return Buffer.from(await res.arrayBuffer());
}

/** A list of the set, kept once read. */
async function list<T>(name: string, net: Net): Promise<T> {
  const path = join(cacheOf(net), name);
  if (!existsSync(path)) {
    await mkdir(cacheOf(net), { recursive: true });
    const part = `${path}.${process.pid}.part`;
    await writeFile(part, await get(`${SET}/${name}`, net));
    await rename(part, path);
  }
  return JSON.parse(gunzipSync(await readFile(path)).toString("utf8")) as T;
}

const wordsOf = (s: string) => s.toLowerCase().match(/[a-z]+/g) ?? [];
/** Kinds of objects that go by this name (in English), the nearest first. */
export function kindsOf(query: string, kinds: readonly string[]): string[] {
  const asked = wordsOf(query);
  const near = (a: string, b: string) => a === b || `${a}s` === b || a === `${b}s`;
  return kinds
    .map((kind) => {
      const said = wordsOf(kind);
      const found = asked.filter((w) => said.some((k) => near(k, w))).length;
      return { kind, score: found / Math.max(1, asked.length) + found / (10 * said.length) };
    })
    .filter((k) => k.score > 0.4)
    .sort((a, b) => b.score - a.score)
    .map((k) => k.kind);
}

interface Details {
  name?: string;
  likeCount?: number;
  faceCount?: number;
  license?: { slug?: string } | null;
  user?: { displayName?: string };
  viewerUrl?: string;
  thumbnails?: { images?: { url: string; width: number }[] };
}

async function details(id: string, net: Net): Promise<Object3d | undefined> {
  const d = JSON.parse((await get(`${DETAILS}${id}`, net)).toString("utf8")) as Details;
  const licence = FREE[d.license?.slug ?? ""];
  if (!licence || (d.faceCount ?? 0) > TRIANGLES) return undefined;
  const [name, author] = [d.name ?? id, d.user?.displayName ?? "?"].map((s) =>
    s.replace(/\s+/g, " ").trim().slice(0, 80),
  ) as [string, string];
  const thumbnail = (d.thumbnails?.images ?? []).sort(
    (a, b) => Math.abs(a.width - 256) - Math.abs(b.width - 256),
  )[0]?.url;
  return {
    id,
    name,
    author,
    licence,
    likes: d.likeCount ?? 0,
    credit: `« ${name} », ${author}, ${licence}, https://sketchfab.com/3d-models/${id}`,
    ...(thumbnail && { thumbnail }),
  };
}

/** The best-liked free objects of that name; the kinds that were looked in, or that look like it. */
export async function findObjects(
  query: string,
  net: Net = {},
): Promise<{ found: Object3d[]; kinds: string[] }> {
  const all = await list<Record<string, string[]>>("lvis-annotations.json.gz", net);
  const kinds = kindsOf(query, Object.keys(all)).slice(0, 3);
  const ids = kinds.flatMap((k) => all[k] ?? []).slice(0, LOOKED);
  const found: Object3d[] = [];
  const next = async () => {
    for (let id = ids.shift(); id; id = ids.shift()) {
      // One that is gone, or not told in time, is one less.
      const one = await details(id, net).catch(() => undefined);
      if (one) found.push(one);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  return { found: found.sort((a, b) => b.likes - a.likes).slice(0, OFFERED), kinds };
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "object";

/** A sheet of what was found, to choose from. */
export async function offerObjects(query: string, outDir: string, net: Net = {}): Promise<string> {
  const { found, kinds } = await findObjects(query, net);
  if (found.length === 0)
    return `No free 3D object for « ${query} »${kinds.length ? ` (looked in: ${kinds.join(", ")})` : ""}. Say it in English, as one common noun (car, piggy bank, telephone…), or use a photo of the thing.`;
  await mkdir(outDir, { recursive: true });
  const pictures = await Promise.all(
    found.map(async (o, i) => ({
      picture: o.thumbnail ? await get(o.thumbnail, net).catch(() => Buffer.alloc(0)) : Buffer.alloc(0),
      label: `${i + 1}. ${o.name}`,
    })),
  );
  const path = await contactSheet(pictures, join(outDir, `${plain(query)}-objects.jpg`));
  return [
    `Look at the sheet, then ask again with the id of the one you choose: ${path}`,
    ...found.map((o, i) => `${i + 1}. ${o.id} « ${o.name} », ${o.author}, ${o.licence}, ${o.likes} likes`),
  ].join("\n");
}

/** Brings an object home with its credit, and shows it from eight sides. */
export async function fetchObject(id: string, outDir: string, net: Net = {}): Promise<string> {
  const paths = await list<Record<string, string>>("object-paths.json.gz", net);
  const at = Object.hasOwn(paths, id) ? paths[id] : undefined;
  if (!at) throw new Error(tr(`no such object: ${id}`, `objet inconnu : ${id}`));
  const about = await details(id, net);
  if (!about)
    throw new Error(
      tr("this object is not free to use, or is too heavy", "objet non libre de droits, ou trop lourd"),
    );
  await mkdir(outDir, { recursive: true });
  const name = `${plain(about.name)}-${id.slice(0, 8)}`;
  const path = join(outDir, `${name}.glb`);
  if (!existsSync(path)) {
    await writeFile(path, await get(`${SET}/${at}`, net));
    await appendFile(join(outDir, "credits.txt"), `${name}.glb: ${about.credit}\n`);
  }
  const turns = Array.from({ length: 8 }, (_, i) => 45 * i);
  const views = await objectViews(path, turns);
  const seen = await contactSheet(
    views.map((picture, i) => ({ picture, label: `turn: ${turns[i]}` })),
    join(outDir, `${name}-turns.jpg`),
  );
  return `${path}\nCredit: ${about.credit}\nLook at it from eight sides, and give the gag the "turn" that shows its good side: ${seen}`;
}
