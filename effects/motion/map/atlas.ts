/** Countries, lakes and towns of the world (Natural Earth, public domain), read the first time a map is asked for. */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

type Named = [names: string, iso: string, at: [lon: number, lat: number]];
interface Atlas {
  /** Degrees between two points of the grid outlines are written on. */
  grid: number;
  countries: [...Named, rings: number[][]][];
  lakes: number[][];
  cities: [...Named, people: number][];
}

let read: Atlas | undefined;
/** Rebuilt by `fixtures/atlas.py`. */
export function atlas(): Atlas {
  read ??= JSON.parse(gunzipSync(readFileSync(new URL("./atlas.json.gz", import.meta.url))).toString("utf8"));
  return read as Atlas;
}

export interface Place {
  name: string;
  /** Its country, when several places have that name. */
  in?: string | undefined;
  /** Latitude and longitude of a place the atlas does not know; they must fall in the country given. */
  at?: [number, number] | undefined;
}
export interface Found {
  lon: number;
  lat: number;
  /** Which country of the atlas it is, or is in. */
  country: number;
  /** A country as a whole, not a point in it. */
  whole: boolean;
}

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^(the|le|la|les|l['’])\s*/u, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const named = (names: string, wanted: string) => names.split("|").some((n) => plain(n) === wanted);

/** A ring in degrees, from its steps on the grid. */
export function* walk(ring: readonly number[], grid: number): Generator<[number, number]> {
  let [x, y] = [0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i] as number;
    y += ring[i + 1] as number;
    yield [x * grid, y * grid];
  }
}

function inside(rings: readonly number[][], grid: number, lon: number, lat: number): boolean {
  let odd = false;
  for (const ring of rings) {
    const points = [...walk(ring, grid)];
    let [px, py] = points.at(-1) as [number, number];
    for (const [x, y] of points) {
      if (y > lat !== py > lat && lon < ((px - x) * (lat - y)) / (py - y) + x) odd = !odd;
      [px, py] = [x, y];
    }
  }
  return odd;
}

/** Where a place is, or why it cannot be shown: never a guess. */
export function locate(place: Place): Found | string {
  const { countries, cities, grid } = atlas();
  const wanted = plain(place.name);
  const home = place.in === undefined ? undefined : plain(place.in);
  const land = countries.findIndex(([names]) => named(names, home ?? wanted));
  if (home !== undefined && land < 0) return `no country called « ${place.in} »`;
  const by = countries[land];
  if (place.at) {
    const [lat, lon] = place.at;
    if (!by || home === undefined) return `« ${place.name} »: with \`at\`, give its country in \`in\``;
    if (!inside(by[3], grid, lon, lat)) return `« ${place.name} »: ${lat}, ${lon} is not in ${place.in}`;
    return { lon, lat, country: land, whole: false };
  }
  if (home === undefined && by) return { lon: by[2][0], lat: by[2][1], country: land, whole: true };
  const found = cities.filter(([names, iso]) => named(names, wanted) && (!by || iso === by[1]));
  const [first, second] = found;
  if (!first)
    return `« ${place.name} » is not in the atlas: a larger town, its country, or \`in\` and \`at\``;
  // The largest is meant, unless another one is nearly as well known.
  if (home === undefined && second && second[1] !== first[1] && second[3] > 0.05 * first[3]) {
    const where = found.map(([, iso]) => countries.find((c) => c[1] === iso)?.[0].split("|")[0] ?? iso);
    return `« ${place.name} »: which one? Give its country in \`in\` (${[...new Set(where)].join(", ")})`;
  }
  const country = countries.findIndex((c) => c[1] === first[1]);
  return { lon: first[2][0], lat: first[2][1], country, whole: false };
}
