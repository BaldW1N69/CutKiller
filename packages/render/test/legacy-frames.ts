import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { parseEdl } from "@cutkiller/core";
import { createCanvas, registerFont } from "canvas";
import { GraphicsPainter } from "../src";

/** One of each graphic drawn with text or strokes, as an EDL without theme nor language states it. */
const GRAPHICS: Record<string, object> = {
  counter: { type: "counter", to: 1234.5, decimals: 1, prefix: "$", suffix: " M", y: 0.4 },
  pop: { type: "pop", text: "WAVE" },
  slide: { type: "slide", text: "To Avoid", from: "right" },
  arrow: { type: "arrow", x: 0.5, y: 0.5 },
  circle: { type: "circle", x: 0.5, y: 0.5, sizeRel: 0.15 },
  cta: { type: "cta", text: "Subscribe", accent: "#FF0033" },
  image: { type: "image", src: "red.png", style: "full", label: "SHUTTLE" },
  card: { type: "image", src: "red.png", style: "card", label: "SHUTTLE" },
  versus: { type: "versus", left: "a faster car", right: "a boat", rightFrame: 20, winner: "right" },
  ...Object.fromEntries(
    ["full", "side"].map((style) => [
      `title-${style}`,
      {
        type: "title",
        style,
        x: 0.76,
        lines: [
          { accent: true, words: [{ text: "8.5", fromFrame: 5, count: 8.5 }] },
          {
            words: [
              { text: "YEARS", fromFrame: 10 },
              { text: "AGO", fromFrame: 30 },
            ],
          },
          { accent: true, words: [{ text: "Avoid", fromFrame: 40 }] },
        ],
      },
    ]),
  ),
};

/**
 * How this machine rasterises plain text, without any code of ours: glyph edges depend
 * on the system's hinting, and pixels only compare between machines that draw alike.
 */
export function rasterizer(): string {
  registerFont(resolve(import.meta.dirname, "../../../assets/fonts/poppins/Poppins-ExtraBold.ttf"), {
    family: "CK Canary",
  });
  const ctx = createCanvas(300, 80).getContext("2d");
  ctx.font = '31px "CK Canary"';
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 4;
  ctx.fillText("Wave 1 234.5", 10, 50);
  return createHash("sha256")
    .update(ctx.getImageData(0, 0, 300, 80).data)
    .digest("hex")
    .slice(0, 16);
}

/** Coming in, counting, settled, leaving. */
const TIMES = [3, 12.5, 24, 60, 86.5];
const SIZES = [
  { format: "short", width: 270, height: 480 },
  { format: "long", width: 480, height: 270 },
] as const;

/** Raw pixels (sha-256) of every graphic at a few moments, in both orientations. */
export async function legacyFrames(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const size of SIZES)
    for (const [name, graphic] of Object.entries(GRAPHICS)) {
      const parsed = parseEdl({
        version: "1.5.0",
        output: { ...size, fps: 30, video: { bitrateMbps: 4, preset: "veryfast", crf: 20 }, audio: {} },
        sources: { s: { path: "s.png", still: true, hasAudio: false } },
        video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 4, at: 0 }] }],
        graphics: [{ id: "g", fromFrame: 0, toFrame: 90, ...graphic }],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const painter = new GraphicsPainter(parsed.edl, size.width, size.height);
      await painter.load(dir);
      const hash = createHash("sha256");
      for (const t of TIMES) {
        const ctx = createCanvas(size.width, size.height).getContext("2d");
        ctx.fillStyle = "#48607A";
        ctx.fillRect(0, 0, size.width, size.height);
        painter.draw(ctx, t);
        hash.update(ctx.getImageData(0, 0, size.width, size.height).data);
      }
      out[`${size.format} ${name}`] = hash.digest("hex").slice(0, 16);
    }
  return out;
}
