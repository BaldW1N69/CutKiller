import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  aboutSpace,
  downloadPicture,
  findPicture,
  illustrate,
  namesTerm,
  relevance,
  sayings,
} from "../src/illustrate";

const publicHost = async () => ["93.184.216.34"];
const ws = (text: string) => text.split(" ").map((t) => ({ text: t }));

/** Fake network: Commons answers, the picture downloads are tiny JPEG bytes. */
function fakeFetch(pages: { title: string; license: string; width?: number }[], log: string[] = []) {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    log.push(url);
    if (url.startsWith("https://commons.wikimedia.org/w/api.php")) {
      const q = new URL(url).searchParams.get("gsrsearch") ?? "";
      const hits = pages.filter((p) => q.toLowerCase().includes(p.title.split(" ")[0]?.toLowerCase() ?? "§"));
      return Response.json({
        query: {
          pages: Object.fromEntries(
            hits.map((p, i) => [
              String(i),
              {
                title: `File:${p.title}.jpg`,
                index: i,
                imageinfo: [
                  {
                    url: `https://upload.example.org/${i}.jpg`,
                    thumburl: `https://upload.example.org/${i}-1600.jpg`,
                    width: p.width ?? 3000,
                    height: 2000,
                    extmetadata: { LicenseShortName: { value: p.license }, Artist: { value: "<b>Jane</b>" } },
                  },
                ],
              },
            ]),
          ),
        },
      });
    }
    if (url.startsWith("https://upload.example.org/"))
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
        headers: { "content-type": "image/jpeg" },
      });
    return Response.json({ results: [], collection: { items: [] } });
  }) as typeof fetch;
}

describe("keyword pictures", () => {
  it("keeps a picture only when its title names the thing itself", () => {
    expect(namesTerm("Crew Dragon at the ISS", "crew dragon")).toBe(true);
    expect(namesTerm("Space Shuttles on the pad", "space shuttle")).toBe(true);
    expect(namesTerm("Dragon fruit", "crew dragon")).toBe(false);
    expect(relevance("Space Shuttle Atlantis launch", "space shuttle")).toBeGreaterThan(0);
    expect(relevance("Space Shuttle IMU unit", "space shuttle")).toBeLessThan(0);
    expect(relevance("Space Shuttle patch", "space shuttle")).toBeLessThan(0);
  });

  it("wants a common word in the subject of the edit", () => {
    const topics = ["spacex", "dragon", "vehicle"];
    expect(relevance("Vehicle parked on a street", "vehicle", topics)).toBeLessThan(0);
    expect(relevance("SpaceX vehicle on the pad", "vehicle", topics)).toBe(2);
    // A name or a two-word term is precise enough on its own.
    expect(relevance("Space Shuttle Atlantis launch", "space shuttle", topics)).toBe(1);
    expect(relevance("Boeing 747 in flight", "boeing", topics, true)).toBe(1);
    expect(relevance("Vehicle parked on a street", "vehicle")).toBe(1);
  });

  it("skips the host's name and pictures off the subject", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const calls: string[] = [];
    const fetchImpl = fakeFetch(
      [
        { title: "Kristen portrait", license: "Public domain" },
        { title: "Vehicle parked on a street", license: "Public domain" },
        { title: "Vehicle of SpaceX on the pad", license: "Public domain" },
      ],
      calls,
    );
    const found = await illustrate(
      ws(
        "Hey, Kristen, look at the vehicle. It was made by SpaceX. SpaceX tested the vehicle. Then SpaceX tested the vehicle.",
      ),
      join(dir, "img"),
      { fetchImpl, resolveHost: publicHost, providers: ["commons"], language: "en", max: 3 },
    );
    expect(found.map((f) => f.term)).toContain("vehicle");
    expect(calls.some((u) => /kristen/i.test(decodeURIComponent(u)))).toBe(false);
    const credits = found.find((f) => f.term === "vehicle")?.credit;
    expect(credits).toMatch(/Vehicle of SpaceX on the pad/);
  });

  it("gives no picture to a word said in passing, and a label only to a name", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const calls: string[] = [];
    const fetchImpl = fakeFetch(
      [
        { title: "Road SpaceX expansion", license: "Public domain" },
        { title: "Vehicle of SpaceX on the pad", license: "Public domain" },
        { title: "Boeing SpaceX contract", license: "Public domain" },
      ],
      calls,
    );
    const found = await illustrate(
      ws(
        "The vehicle left the road. SpaceX tested the vehicle with Boeing. Then SpaceX tested the vehicle. It is from SpaceX.",
      ),
      join(dir, "img"),
      { fetchImpl, resolveHost: publicHost, providers: ["commons"], language: "en", max: 4 },
    );
    expect(found.map((f) => f.term)).toEqual(expect.arrayContaining(["vehicle", "boeing"]));
    expect(found.map((f) => f.term)).not.toContain("road");
    expect(calls.some((u) => /road/i.test(decodeURIComponent(u)))).toBe(false);
    expect(found.find((f) => f.term === "vehicle")?.label).toBeUndefined();
    expect(found.find((f) => f.term === "boeing")?.label).toBe("Boeing");
  });

  it("finds a free, relevant picture and skips share-alike and small ones", async () => {
    const fetchImpl = fakeFetch([
      { title: "Shuttle bus", license: "CC BY-SA 4.0" },
      { title: "Shuttle launch small", license: "Public domain", width: 300 },
      { title: "Shuttle launch STS-1", license: "Public domain" },
    ]);
    const pic = await findPicture("shuttle", "shuttle", { fetchImpl, providers: ["commons"] });
    expect(pic).toMatchObject({ provider: "commons", title: "Shuttle launch STS-1" });
    expect(pic?.credit).toMatch(/Jane, Public domain, via Wikimedia Commons/);
  });

  it("downloads pictures for the keywords and writes their credits", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const fetchImpl = fakeFetch([
      { title: "Crew Dragon docked", license: "Public domain" },
      { title: "SpaceX headquarters", license: "CC BY 2.0" },
    ]);
    const found = await illustrate(ws("and now this Crew Dragon built by SpaceX flies."), join(dir, "img"), {
      fetchImpl,
      resolveHost: publicHost,
      providers: ["commons"],
      language: "en",
      credits: join(dir, "credits.txt"),
    });
    expect(found.map((f) => f.term)).toEqual(["crew dragon", "spacex"]);
    expect(await readFile(found[0]?.file as string)).toHaveLength(4);
    expect(await readFile(join(dir, "credits.txt"), "utf8")).toMatch(
      /Image « spacex »: "SpaceX headquarters" by Jane, CC BY 2.0/,
    );
  });

  it("looks for a French word in English, and keeps the French label", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const calls: string[] = [];
    const fetchImpl = fakeFetch(
      [
        { title: "Ships at anchor", license: "Public domain" },
        { title: "Satellite phone in use", license: "Public domain" },
      ],
      calls,
    );
    const en: Record<string, string[]> = {
      bateaux: ["vessels", "ships"],
      "téléphone satellite": ["satellite phone"],
    };
    const asked: string[][] = [];
    const base = { fetchImpl, resolveHost: publicHost, providers: ["commons"] as const, language: "fr" };
    const text = ws(
      "Les bateaux ont un téléphone satellite. Je regarde les bateaux. Oui, les bateaux sont partis.",
    );
    const found = await illustrate(text, join(dir, "a"), {
      ...base,
      translate: async (terms) => terms.map((t) => en[t] ?? [t]),
      look: async (images, terms) => {
        asked.push([...terms]);
        return images.map(() => ({ matches: terms.map(() => 0.3), other: 0.2, otherLabel: "a car" }));
      },
    });
    expect(found.map((f) => [f.term, f.label]).sort()).toEqual([
      ["bateaux", undefined],
      ["téléphone satellite", "téléphone satellite"],
    ]);
    expect(asked.flat().sort()).toEqual(["satellite phone", "vessels"]);
    expect(calls.some((u) => /vessels/.test(decodeURIComponent(u)))).toBe(true);
    // Without the translation (offline first run), the words are searched as said.
    const asIs = await illustrate(text, join(dir, "b"), {
      ...base,
      translate: async () => {
        throw new Error("no model");
      },
    });
    expect(asIs).toEqual([]);
  });

  it("gives no picture to a French quality or notion said in passing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const found = await illustrate(
      ws(
        "Mon père dirige la polyvalente, une polyvalente promotionnelle. On parlait du matelas, un fameux matelas.",
      ),
      dir,
      {
        fetchImpl: fakeFetch([
          { title: "Polyvalente armored vehicle", license: "Public domain" },
          { title: "Promotionnelle ceremony", license: "Public domain" },
          { title: "Matelas in a shop", license: "Public domain" },
        ]),
        resolveHost: publicHost,
        providers: ["commons"],
        language: "fr",
      },
    );
    expect(found.map((f) => f.term)).toEqual(["matelas"]);
  });

  it("in French, falls back to the thing, never to what qualifies it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const found = await illustrate(ws("Je restais pas loin de la baie Saint-François, à côté."), dir, {
      fetchImpl: fakeFetch([{ title: "Saint-François statue", license: "Public domain" }]),
      resolveHost: publicHost,
      providers: ["commons"],
      language: "fr",
    });
    expect(found).toEqual([]);
  });

  it("searches the subject by every name it has, the same picture only once", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const found = await illustrate(ws(Array.from({ length: 6 }, () => "Les bateaux.").join(" ")), dir, {
      fetchImpl: fakeFetch([
        { title: "Vessels in port", license: "Public domain" },
        { title: "Ships at sea", license: "Public domain" },
        { title: "Boats ashore", license: "Public domain" },
      ]),
      resolveHost: publicHost,
      providers: ["commons"],
      language: "fr",
      translate: async (texts) => texts.map(() => ["vessels", "ships", "boats"]),
    });
    expect(found.map((f) => f.credit?.split('"')[1])).toEqual([
      "Vessels in port",
      "Ships at sea",
      "Boats ashore",
    ]);
  });

  it("asks NASA only when the edit is about space", async () => {
    expect(aboutSpace(ws("The shuttle left, and the astronauts waved."))).toBe(true);
    expect(aboutSpace(ws("Les bateaux ont un téléphone satellite, une place dans la cale."))).toBe(false);
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const calls: string[] = [];
    await illustrate(ws("Les bateaux, les bateaux, encore les bateaux."), dir, {
      fetchImpl: fakeFetch([], calls),
      resolveHost: publicHost,
      language: "fr",
      env: {},
    });
    expect(calls.some((u) => /wikimedia/.test(u))).toBe(true);
    expect(calls.some((u) => /nasa/.test(u))).toBe(false);
  });

  it("refuses what is not a picture, and private addresses", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const html = (async () =>
      new Response("<html>", { headers: { "content-type": "text/html" } })) as typeof fetch;
    const pic = {
      provider: "commons" as const,
      title: "x",
      url: "https://x.example.org/a.jpg",
      width: 1,
      height: 1,
      credit: "",
    };
    await expect(
      downloadPicture(pic, join(dir, "a.jpg"), { fetchImpl: html, resolveHost: publicHost }),
    ).rejects.toThrow(/not a picture/);
    await expect(
      downloadPicture(pic, join(dir, "a.jpg"), { fetchImpl: html, resolveHost: async () => ["10.0.0.1"] }),
    ).rejects.toThrow();
  });

  it("leaves out officials, buildings and dramas named after the thing", () => {
    // A sailor's boats are not a regatta, nor a tour of Paris; a mattress is not its shop.
    expect(relevance("Manning River Dragon Boat Regatta", "boat")).toBeLessThan(0);
    expect(relevance("Tourist Boat in Sundarbans", "boat")).toBeLessThan(0);
    expect(relevance("Mattress superstore", "mattress")).toBeLessThan(0);
    expect(relevance("Ambassador visits Boeing", "boeing", [], true)).toBeLessThan(0);
    expect(relevance("Vehicle Assembly Building at SpaceX", "vehicle", ["spacex"])).toBeLessThan(0);
    expect(relevance("Space Shuttle Challenger launch and breakup", "space shuttle")).toBeLessThan(0);
    // Behind something else.
    expect(relevance("Ares I-X and Space Shuttle Atlantis", "space shuttle")).toBeLessThan(0);
    expect(relevance("Space Shuttle Atlantis and Mir", "space shuttle")).toBeGreaterThan(0);
    expect(relevance("Plan de la Baie Saint François", "baie saint-françois", [], true)).toBeLessThan(0);
    expect(relevance("Naufrage du bateau", "bateau")).toBeLessThan(0);
    expect(relevance("U S Disables 2 More Vessels Violating Blockade", "vessels")).toBeLessThan(0);
    // The words of a name go together.
    expect(
      relevance(
        "Saint-Malo (Tombe de François-René, vue d'ensemble de la baie)",
        "baie saint-françois",
        [],
        true,
      ),
    ).toBeLessThan(0);
    expect(relevance("La baie de Saint-François", "baie saint-françois", [], true)).toBeGreaterThan(0);
    // Unless that is what is said.
    expect(relevance("Old building in Paris", "building")).toBeGreaterThan(0);
  });

  it("looks at the pictures: the right title on the wrong picture is left out", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ill-"));
    const fetchImpl = fakeFetch([
      { title: "Shuttle electric car", license: "Public domain" },
      { title: "Shuttle launch", license: "Public domain" },
      { title: "Boeing person in a mask", license: "Public domain" },
    ]);
    const asked: string[][] = [];
    const base = { fetchImpl, resolveHost: publicHost, providers: ["commons"] as const, language: "en" };
    const text = ws("We flew the Shuttle with Boeing.");
    const found = await illustrate(text, join(dir, "a"), {
      ...base,
      look: async (images, terms) => {
        asked.push([...terms]);
        const boeing = terms[0] === "Boeing";
        return images.map((_, k) => ({
          matches: terms.map(() => (boeing || k === 0 ? 0.19 : 0.3)),
          other: 0.23,
          otherLabel: "a car",
        }));
      },
    });
    expect(found.map((f) => [f.term, f.credit])).toEqual([
      ["shuttle", expect.stringContaining("Shuttle launch")],
    ]);
    expect(asked[0]?.[0]).toBe("Shuttle");
    expect((await readdir(join(dir, "a"))).filter((f) => f.startsWith("."))).toEqual([]);
    // Without the model, titles decide alone: pictures still come.
    const blind = await illustrate(text, join(dir, "b"), {
      ...base,
      look: async () => {
        throw new Error("no model");
      },
    });
    expect(blind.map((f) => f.term).sort()).toEqual(["boeing", "shuttle"]);
  });

  it("reads what is said around a term, within its sentence", () => {
    const text = ws(
      "Last summer I sold my car. I drove a Tesla across the country, twice. Yes! The Tesla broke.",
    );
    expect(sayings(text, "tesla")).toEqual([
      "I drove a Tesla across the country, twice.",
      "The Tesla broke.",
    ]);
    expect(sayings(text, "crew dragon")).toEqual([]);
  });

  it("shows the thing the edit speaks of, not another of the same name", async () => {
    const pages = ["Tesla by Sarony", "Tesla on the road", "Tesla bust"].map((title) => ({
      title,
      license: "Public domain",
    }));
    const base = {
      fetchImpl: fakeFetch(pages),
      resolveHost: publicHost,
      providers: ["commons"] as const,
      language: "en",
    };
    const heard: (readonly string[] | undefined)[] = [];
    const seen = (contexts: number[], more: { place?: number; archive?: boolean } = {}) => ({
      ...base,
      look: async (images: readonly string[], terms: readonly string[], context?: readonly string[]) => {
        heard.push(context);
        return images.map((_, k) => ({
          matches: terms.map(() => 0.32),
          other: 0.2,
          otherLabel: "a car",
          context: contexts[k] ?? 0,
          ...more,
        }));
      },
    });
    const text = "I drove a Tesla across the country. The Tesla was slow. I sold the Tesla.";
    const run = async (say: string, look: ReturnType<typeof seen>) =>
      (await illustrate(ws(say), await mkdtemp(join(tmpdir(), "ck-ill-")), look)).map(
        (f) => f.credit?.match(/"([^"]+)"/)?.[1],
      );
    // The inventor and his bust have the right title and the right name, not the right sense.
    expect(await run(text, seen([0.16, 0.22, 0.14]))).toEqual(["Tesla on the road"]);
    // A bare name is judged on the rest of the sentence, a thing on the whole of it.
    expect(heard[0]).toEqual(["I drove a across the country.", "The was slow.", "I sold the"]);
    // A place has one meaning: it may have nothing to do with the rest of the edit.
    expect(await run(text, seen([0.14, 0.12, 0.1], { place: 0.06 }))).toHaveLength(3);
    // Black and white is for an edit about the past.
    expect(await run(text, seen([0.28, 0.28, 0.28], { archive: true }))).toEqual([]);
    expect(await run(`During the war, ${text}`, seen([0.28, 0.28, 0.28], { archive: true }))).toHaveLength(3);
  });
});
