import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editCaptionStyle } from "@cutkiller/captions";
import { parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { describe, expect, it, vi } from "vitest";
import { editPalette } from "../src/palette";

const registry = await PresetRegistry.load();
const { motion } = (await loadProfile("short")).graphics;

/** An edit of a rush blue at its start, red afterwards. */
async function edit(path = "s.mp4", from = 0) {
  const dir = await mkdtemp(join(tmpdir(), "ck-palette-"));
  const half = (c: string) => ["-f", "lavfi", "-i", `color=${c}:s=160x90:r=10:d=3`];
  await ffmpeg([
    ...half("0x2060B0"),
    ...half("0xB02020"),
    "-lavfi",
    "concat=n=2",
    "-g",
    "5",
    join(dir, "s.mp4"),
  ]);
  const parsed = parseEdl({
    version: "1.7.0",
    output: {
      format: "short",
      width: 108,
      height: 192,
      fps: 30,
      theme: "editorial@1",
      video: { bitrateMbps: 4 },
      audio: {},
    },
    sources: { s: { path } },
    video: [{ id: "main", clips: [{ id: "c1", source: "s", in: from, out: from + 2, at: 0 }] }],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return { edl: parsed.edl, edlPath: join(dir, "edit.edl.json") };
}
const ctx = { analysis: { sources: {} } };
const channels = (hex = "#000000") => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

describe("the palette of an edit", () => {
  it("comes from the parts of the rushes it keeps", async () => {
    const start = await edit();
    const [r, , b] = channels((await editPalette(start.edl, ctx, motion, start.edlPath))?.accent);
    expect(b).toBeGreaterThan(r as number);
    const end = await edit("s.mp4", 3.5);
    const [r2, , b2] = channels((await editPalette(end.edl, ctx, motion, end.edlPath))?.accent);
    expect(r2).toBeGreaterThan(b2 as number);
  });

  it("is the user's when they give a colour, the theme's when asked or when no picture can be read", async () => {
    const { edl, edlPath } = await edit("missing.mp4");
    const given = await editPalette(edl, ctx, { ...motion, palette: "#ffe14d" }, edlPath);
    expect(given?.accent).toBe("#FFE14D");
    expect(await editPalette(edl, ctx, { ...motion, palette: "theme" }, edlPath)).toBeUndefined();
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await editPalette(edl, ctx, motion, edlPath)).toBeUndefined();
    expect(said).toHaveBeenCalledWith(expect.stringContaining("[palette]"));
    said.mockRestore();
  });

  it("colours the captions of the look, not a style of its own", async () => {
    const { edl, edlPath } = await edit();
    const output = { ...edl.output, palette: await editPalette(edl, ctx, motion, edlPath) };
    const look = editCaptionStyle(registry, "look-editorial@2", output);
    expect([look.fill, look.strong?.fill]).toEqual([output.palette?.text, output.palette?.accent]);
    expect(editCaptionStyle(registry, "look-editorial@2", edl.output).strong?.fill).toBe("#FFE14D");
    const other = "look-classic@2";
    expect(editCaptionStyle(registry, other, output)).toEqual(editCaptionStyle(registry, other, edl.output));
  });
});
