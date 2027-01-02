import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FILTERS, needsPerson, parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { loadImage } from "canvas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FilterPainter, glUnavailableReason, render } from "../src";

const [W, H] = [32, 16];
/** Bars of colour, with a person (alpha of the mask) in the left half. */
const picture = new Uint8Array(W * H * 4);
const mask = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const x = i % W;
  picture.set([x * 7, 200 - x * 5, (i >> 5) * 14, 255], i * 4);
  mask[i * 4 + 3] = x < W / 2 ? 255 : 0;
}
const pixel = (p: Uint8Array, x: number, y: number) => [...p.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)];

describe("fiches des filtres", () => {
  it("chaque dossier a sa fiche, son dessin et sa ligne dans la documentation", async () => {
    const doc = await readFile(new URL("../../../docs/filtres.md", import.meta.url), "utf8");
    expect(FILTERS.length).toBeGreaterThanOrEqual(30);
    for (const f of FILTERS) {
      expect(f.glsl, f.name).toContain("vec3 drawn(vec2 p, vec3 c, float m)");
      expect(doc, f.name).toContain(`\`${f.name}\``);
    }
  });
});

describe.skipIf(glUnavailableReason() !== undefined)("dessin des filtres", () => {
  let painter: FilterPainter;
  beforeAll(() => {
    painter = FilterPainter.open(W, H) as FilterPainter;
  });
  afterAll(() => painter.close());

  it("chacun change l'image, et la laisse telle quelle à force nulle", () => {
    for (const { name } of FILTERS) {
      expect(painter.paint(picture, { filter: name }, mask), name).not.toEqual(picture);
      expect(painter.paint(picture, { filter: name, amount: 0 }, mask), name).toEqual(picture);
    }
  });

  it("reste sur la personne, ou autour d'elle", () => {
    const person = painter.paint(picture, { filter: "thermal", on: "person" }, mask);
    const around = painter.paint(picture, { filter: "thermal", on: "background" }, mask);
    expect(pixel(person, 28, 8)).toEqual(pixel(picture, 28, 8));
    expect(pixel(person, 4, 8)).not.toEqual(pixel(picture, 4, 8));
    expect(pixel(around, 4, 8)).toEqual(pixel(picture, 4, 8));
    expect(pixel(around, 28, 8)).not.toEqual(pixel(picture, 28, 8));
  });

  it("garde le haut en haut", () => {
    // The row number is in the blue: the prism moves little, not from top to bottom.
    const out = painter.paint(picture, { filter: "prism" });
    expect(pixel(out, 16, 1)[2]).toBeLessThan(60);
    expect(pixel(out, 16, 14)[2]).toBeGreaterThan(150);
  });

  it("prend les couleurs demandées", () => {
    const white = new Uint8Array(W * H * 4).fill(255);
    const out = painter.paint(white, { filter: "duotone", colours: ["#000000", "#FF0000"] });
    expect(pixel(out, 5, 5)).toEqual([255, 0, 0]);
  });

  it("frappe à son arrivée, puis rend l'image telle quelle", () => {
    for (const filter of ["person-flash", "burst", "shake"]) {
      expect(painter.paint(picture, { filter, age: 0.04 }, mask), filter).not.toEqual(picture);
      expect(painter.paint(picture, { filter, age: 1 }, mask), filter).toEqual(picture);
    }
    expect(pixel(painter.paint(picture, { filter: "person-flash", age: 0 }, mask), 6, 8)).toEqual([
      255, 248, 234,
    ]);
  });

  it("ouvre et ferme les bandes noires sur toute sa durée", () => {
    const seen = (filter: string, life: number) =>
      Array.from({ length: H }, (_, y) => pixel(painter.paint(picture, { filter, life }), 16, y)).filter(
        (c) => Math.max(...c) > 0,
      ).length;
    expect([0, 0.5, 1].map((l) => seen("bars-close", l))).toEqual([H, H / 2, 0]);
    expect(seen("bars-open", 0.2)).toBeLessThan(seen("bars-open", 0.7));
    expect(seen("bars-open", 1)).toBe(H);
  });

  it("dit qu'il manque le détourage", () => {
    expect(needsPerson("sticker", "all")).toBe(true);
    expect(() => painter.paint(picture, { filter: "sticker" })).toThrow(/détour|cut out/);
    expect(() => painter.paint(picture, { filter: "comic", on: "person" })).toThrow(/détour|cut out/);
  });

  it("dans un montage : pendant sa plage seulement", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-filter-"));
    try {
      await ffmpeg([
        ...["-v", "error", "-f", "lavfi", "-i", "color=c=0xFFFFFF:s=160x90:r=25:d=1"],
        ...["-pix_fmt", "yuv420p", join(dir, "s.mp4")],
      ]);
      const parsed = parseEdl({
        version: "1.2.0",
        sources: { s: { path: "s.mp4", width: 160, height: 90, durationS: 1, fps: 25, hasAudio: false } },
        video: [{ id: "v", clips: [{ id: "c", source: "s", in: 0, out: 0.8, at: 0 }] }],
        graphics: [
          {
            id: "f",
            type: "filter",
            filter: "duotone",
            colours: ["#000000", "#FF0000"],
            fromFrame: 10,
            toFrame: 20,
          },
        ],
        output: { format: "long", width: 160, height: 90, fps: 25, video: { bitrateMbps: 2 }, audio: {} },
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const out = join(dir, "o.mp4");
      await render(parsed.edl, { baseDir: dir, outPath: out });
      const at = async (frame: number) => {
        const png = join(dir, `${frame}.png`);
        await ffmpeg(["-v", "error", "-i", out, "-vf", `select=eq(n\\,${frame})`, "-frames:v", "1", png]);
        const { createCanvas } = await import("canvas");
        const ctx = createCanvas(160, 90).getContext("2d");
        ctx.drawImage(await loadImage(png), 0, 0);
        return [...ctx.getImageData(80, 45, 1, 1).data.slice(0, 3)];
      };
      const [before, during] = [await at(4), await at(14)];
      expect(Math.min(...before)).toBeGreaterThan(240);
      expect(during[0]).toBeGreaterThan(200);
      expect(during[1]).toBeLessThan(40);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
