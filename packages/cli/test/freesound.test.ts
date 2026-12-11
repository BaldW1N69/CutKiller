import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchSfx, freesoundLicense, searchSfx } from "../src/freesound";

const CC0 = "http://creativecommons.org/publicdomain/zero/1.0/";
const BY = "https://creativecommons.org/licenses/by/4.0/";
const NC = "https://creativecommons.org/licenses/by-nc/4.0/";

const hit = (name: string, license: string, duration = 1.2) => ({
  id: name.length,
  name,
  username: "maker",
  license,
  duration,
  url: `https://freesound.org/s/${name}/`,
  tags: ["whoosh"],
  previews: { "preview-hq-mp3": `https://cdn.freesound.org/${name}.mp3` },
});

const fakeFetch = (results: unknown[], seen: { auth?: string | null; url?: string } = {}): typeof fetch =>
  (async (url: string, init?: RequestInit) => {
    if (String(url).includes("freesound.org/apiv2")) {
      seen.url = String(url);
      seen.auth = new Headers(init?.headers).get("authorization");
      return new Response(JSON.stringify({ results }), { status: 200 });
    }
    return new Response(new Uint8Array([7, 7, 7]), { status: 200 });
  }) as typeof fetch;

describe("sound effects (Freesound)", () => {
  it("maps license URLs", () => {
    expect(freesoundLicense(CC0)).toBe("cc0");
    expect(freesoundLicense(BY)).toBe("by");
    expect(freesoundLicense(NC)).toBe("by-nc");
  });

  it("needs a key, sends it as a Token header and keeps only CC0 / CC BY", async () => {
    expect(await searchSfx("whoosh", { env: {}, fetchImpl: fakeFetch([hit("a", CC0)]) })).toEqual([]);
    const seen: { auth?: string | null; url?: string } = {};
    const sfx = await searchSfx("whoosh", {
      env: { FREESOUND_API_KEY: "k" },
      maxDurationS: 3,
      fetchImpl: fakeFetch([hit("free", CC0), hit("nc", NC), hit("long", BY, 9), hit("credit", BY)], seen),
    });
    expect(seen.auth).toBe("Token k");
    expect(seen.url).not.toContain("token=");
    expect(decodeURIComponent(seen.url ?? "").replace(/\+/g, " ")).toContain("duration:[0 TO 3]");
    expect(sfx.map((s) => s.title)).toEqual(["free", "credit"]);
    expect(sfx[1]?.credit).toContain("CC BY");
  });

  it("downloads the best match and writes its credit", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-sfx-"));
    const { path, sfx } = await fetchSfx("whoosh", dir, {
      env: { FREESOUND_API_KEY: "k" },
      fetchImpl: fakeFetch([hit("Big whoosh.wav", BY)]),
      resolveHost: async () => ["93.184.216.34"],
    });
    expect(path).toBe(join(dir, `sfx-Big-whoosh-${sfx.id}.mp3`));
    expect(await readFile(join(dir, "credits.txt"), "utf8")).toContain('"Big whoosh.wav" by maker (CC BY)');
  });

  it("says where to put the key when it is missing", async () => {
    await expect(fetchSfx("pop", ".", { env: {} })).rejects.toThrow(/FREESOUND_API_KEY/);
  });
});
