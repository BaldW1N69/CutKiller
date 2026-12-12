import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { loadGlCatalog, PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { fragmentSource, glUnavailableReason, render, ShaderMixer } from "../src";

const noGl = glUnavailableReason();

describe("catalogue de transitions GL", () => {
  it("expose chaque shader comme preset de transition gl-*", async () => {
    const registry = await PresetRegistry.load();
    const gl = registry.all().filter((p) => p.name.startsWith("gl-"));
    expect(gl.length).toBe((await loadGlCatalog()).length);
    expect(gl.length).toBeGreaterThanOrEqual(200);
    const zoom = registry.resolve("gl-cross-zoom@1");
    expect(zoom.kind).toBe("transition");
    expect(zoom.params).toMatchObject({ type: "gl", shader: "CrossZoom", durationMs: 450 });
  });
});

describe("source des shaders", () => {
  it("est en ASCII pur, même quand le catalogue contient des tirets cadratins", async () => {
    for (const s of await loadGlCatalog()) expect(fragmentSource(s.glsl)).toMatch(/^[\t\n\r -~]*$/);
  });
});

describe.skipIf(noGl !== undefined)("rendu des transitions GL", () => {
  it("compile tous les shaders du catalogue", async () => {
    const catalog = await loadGlCatalog();
    const made = ShaderMixer.create(8, 8, catalog);
    if ("error" in made) throw new Error(made.error);
    const from = new Uint8Array(8 * 8 * 4).fill(255);
    const to = new Uint8Array(8 * 8 * 4);
    const out = new Uint8Array(8 * 8 * 4);
    const failed: string[] = [];
    for (const s of catalog) {
      try {
        made.mixer.mix(s.name, from, to, 0.5, {}, out);
      } catch (e) {
        failed.push(`${s.name}: ${(e as Error).message}`);
      }
    }
    made.mixer.dispose();
    expect(failed).toEqual([]);
  });

  it("mélange les deux plans dans le bon sens (haut = plan entrant à mi-course)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-gl-"));
    const still = async (name: string, color: string) => {
      const path = join(dir, name);
      await ffmpeg(["-v", "error", "-f", "lavfi", "-i", `color=${color}:s=64x64`, "-frames:v", "1", path]);
      return path;
    };
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 64,
        height: 112,
        fps: 30,
        video: { bitrateMbps: 4, preset: "veryfast", crf: 10 },
        audio: {},
      },
      sources: {
        r: { path: await still("r.png", "red"), still: true, hasAudio: false },
        b: { path: await still("b.png", "blue"), still: true, hasAudio: false },
      },
      video: [
        {
          id: "main",
          clips: [
            { id: "c1", source: "r", in: 0, out: 1, at: 0 },
            { id: "c2", source: "b", in: 0, out: 1, at: 30 },
          ],
        },
      ],
      // Directional, direction (0, 1): at mid-course the incoming shot fills the top half.
      transitions: [{ id: "t1", atFrame: 30, preset: "gl-directional@1", durationFrames: 10 }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const out = join(dir, "gl.mp4");
    const log = await render(parsed.edl, { baseDir: dir, outPath: out });
    expect(log.warnings.filter((w) => w.includes("GL"))).toEqual([]);
    const { stdout } = await ffmpeg([
      "-v",
      "error",
      "-i",
      out,
      "-vf",
      "select='eq(n,30)',format=rgb24",
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-",
    ]);
    const at = (y: number) => {
      const i = (y * 64 + 32) * 3;
      return [stdout[i], stdout[i + 1], stdout[i + 2]] as number[];
    };
    const [rTop, , bTop] = at(20);
    const [rBottom, , bBottom] = at(92);
    expect(bTop).toBeGreaterThan(150);
    expect(rTop).toBeLessThan(80);
    expect(rBottom).toBeGreaterThan(150);
    expect(bBottom).toBeLessThan(80);
  });
});
