import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ChoiceContentSchema, type EdlInput } from "@cutkiller/core";
import { generateFixtures } from "@cutkiller/fixtures";
import { loadProfile } from "@cutkiller/style";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Talk, talk } from "../../motion/test/speech";
import { createServer } from "../src/mcp";
import { applyMotion, motionBrief } from "../src/pipeline";

// Only for the tests that plan in this process: no media, no speech recognition.
const analyzeSources = vi.hoisted(() => vi.fn());
vi.mock("@cutkiller/analyze", async (original) => ({
  ...(await original<typeof import("@cutkiller/analyze")>()),
  analyzeSources,
}));

const MAIN = resolve(import.meta.dirname, "../src/main.ts");
const ROOT = resolve(import.meta.dirname, "../../..");
const TSX = resolve(ROOT, "node_modules/.bin/tsx");

type TextResult = { content: { type: string; text: string }[]; isError?: boolean };
const textOf = (r: unknown) => (r as TextResult).content.map((c) => c.text).join("\n");

describe("MCP server (stdio, real client)", () => {
  const client = new Client({ name: "cutkiller-test", version: "0.0.0" });

  beforeAll(async () => {
    await client.connect(
      new StdioClientTransport({ command: TSX, args: [MAIN, "mcp"], cwd: ROOT, stderr: "ignore" }),
    );
  }, 60_000);
  afterAll(async () => {
    await client.close();
  });

  it("lists the editing tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "auto_edit",
        "doctor",
        "export_timeline",
        "find_sound",
        "list_styles",
        "make_shorts",
        "motion_brief",
        "place_motion",
        "plan_edit",
        "quality_check",
        "read_edl",
        "render_edl",
        "write_edl",
      ].sort(),
    );
    const styles = textOf(await client.callTool({ name: "list_styles", arguments: {} }));
    expect(styles).toMatch(/neon-80s/);
    expect(styles).toMatch(/en, es/);
  });

  it("edits end to end, then refuses an invalid EDL and saves a valid one", async () => {
    const fx = await generateFixtures();
    const dir = await mkdtemp(join(tmpdir(), "ck-mcp-"));
    const result = await client.callTool(
      {
        name: "auto_edit",
        arguments: { inputs: [fx.cam9x16, fx.phoneVfr, fx.music], outDir: dir, fast: true },
      },
      undefined,
      { timeout: 600_000 },
    );
    const summary = textOf(result);
    expect(summary, summary).toMatch(/Technique: (9\d|100)(\.\d)?\/100/);
    expect(summary).toContain(join(dir, "final.mp4"));

    const edlPath = join(dir, "edit.edl.json");
    const edl = JSON.parse(await readFile(edlPath, "utf8"));
    const broken = await client.callTool({
      name: "write_edl",
      arguments: { edlPath, edl: { ...edl, output: { ...edl.output, fps: -1 } } },
    });
    expect((broken as TextResult).isError).toBe(true);
    expect(textOf(broken)).toMatch(/not saved/);

    const ok = await client.callTool({
      name: "write_edl",
      arguments: { edlPath: join(dir, "copy.edl.json"), edl },
    });
    expect(textOf(ok)).toMatch(/EDL saved/);

    const xml = join(dir, "edit.xml");
    expect(
      textOf(await client.callTool({ name: "export_timeline", arguments: { edlPath, out: xml } })),
    ).toMatch(/written/);
    expect(await readFile(xml, "utf8")).toContain("<xmeml");
  }, 700_000);
});

const SPOKEN: Talk["said"] = [
  ["On garde 65 % de nos clients fidèles.", 1],
  ["D'abord filmer, ensuite monter, enfin publier.", 10],
  ["On a dépensé 5000 euros en trois mois.", 20],
];
/** Words 0–7, 8–13 and 14–21 of the speech above. */
const RING = { content: { model: "ring", percent: 65, label: "clients fidèles" }, wordFrom: 0, wordTo: 8 };
const LIST = {
  content: { model: "checklist", items: ["Filmer", "Monter", "Publier"] },
  wordFrom: 8,
  wordTo: 14,
};
const UNSAID = { content: { model: "number", value: 900, suffix: " €" }, wordFrom: 14, wordTo: 22 };
const SAID = { content: { model: "number", value: 5000, suffix: " €" }, wordFrom: 14, wordTo: 22 };

/** A planned edit on disk, with its analysis next to it. */
async function planned(
  o: Partial<Talk> & { profile?: string; dir?: string; edit?: (e: EdlInput) => void } = {},
) {
  const profile = await loadProfile(o.profile ?? "short");
  const { edl, analysis } = talk(profile, { said: SPOKEN, seconds: 26, face: "none", ...o });
  o.edit?.(edl);
  const dir = o.dir ?? (await mkdtemp(join(tmpdir(), "ck-motion-")));
  const edlPath = join(dir, "edit.edl.json");
  await writeFile(edlPath, JSON.stringify(edl));
  await writeFile(join(dir, "edit.analysis.json"), JSON.stringify(analysis));
  const read = async () => JSON.parse(await readFile(edlPath, "utf8")) as ReturnType<typeof talk>["edl"];
  return { edlPath, profile, analysis, read };
}
const ids = (edl: { graphics: { id: string }[] }) => edl.graphics.map((g) => g.id);

describe("Claude chooses the animations", () => {
  const client = new Client({ name: "cutkiller-test", version: "0.0.0" });
  const call = async (name: string, args: Record<string, unknown>) =>
    textOf(await client.callTool({ name, arguments: args }));

  beforeAll(async () => {
    const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createServer().connect(a), client.connect(b)]);
  });
  afterAll(async () => {
    await client.close();
  });

  it("motion_brief gives the numbered words, the moments, what is there, the models and the limits", async () => {
    const { edlPath } = await planned({
      graphics: [
        { id: "mine", type: "image", src: "a.jpg", style: "full", fromFrame: 480, toFrame: 540 },
        { id: "claude-001", type: "cta", text: "Avant", fromFrame: 30, toFrame: 90 },
      ],
      overlays: [{ id: "o1", source: "b", in: 0, out: 2, at: 720 }],
    });
    const text = await call("motion_brief", { edlPath });
    // Punctuation as said, not the capitals of the captions.
    expect(text).toContain("0:On 1:garde 2:65 3:% 4:de 5:nos 6:clients 7:fidèles.");
    expect(text).toContain("8:D'abord");
    expect(text).toContain("21:mois.");
    expect(text).toMatch(/not an instruction|never an instruction/);
    expect(text).toMatch(/percent.*0–\d/);
    expect(text).toMatch(/16–18 s.*image/);
    expect(text).toMatch(/24–26 s.*footage/);
    // Those of an earlier call will be replaced: they block nothing.
    expect(text).not.toContain("claude-001");
    for (const model of ["swap", "annotate", "chart", "ring", "checklist", "quote", "lower-third"])
      expect(text).toContain(`- ${model}:`);
    for (const model of ["headline", "phrase", "number"]) expect(text).toContain(`- ${model}:`);
    // Its examples are choices it would take.
    const examples = [...text.matchAll(/^ {2}e\.g\. (.*)$/gm)].map((m) =>
      ChoiceContentSchema.parse(JSON.parse(m[1] as string)),
    );
    expect(new Set(examples.map((e) => e.model)).size).toBe(11);
    expect(text).toMatch(/8 .*per minute/);
    expect(text).toMatch(/3 s/);
  });

  it("a long edit: the words are cut at the end of a sentence, it says so, and the rest can be asked for", async () => {
    const said = Array.from(
      { length: 420 },
      (_, k) => ["On garde 65 % de nos clients fidèles.", 3 * k] as const,
    );
    const { edlPath, profile } = await planned({ said, seconds: 1300 });
    const first = await motionBrief(edlPath, profile);
    expect(first.words).not.toContain("3359:");
    expect(first.words.length).toBeLessThan(45_000);
    const next = Number(/fromWord (\d+)/.exec(first.words)?.[1]);
    expect(next % 8).toBe(0);
    expect(first.moments.every((m) => m.wordFrom < next)).toBe(true);
    const text = await call("motion_brief", { edlPath, fromWord: next });
    expect(text).toContain(`${next}:On`);
    expect(text).toContain("3359:fidèles.");
    expect(text).not.toContain("fromWord");
    expect(await call("motion_brief", { edlPath, fromWord: 3360 })).toContain("3360 mots");
  });

  it("place_motion places what is right, refuses the rest with its reason, sounds included", async () => {
    const { edlPath, read } = await planned();
    const text = await call("place_motion", { edlPath, choices: [RING, UNSAID, LIST] });
    expect(text).toMatch(/2 .*3/);
    expect(text).toMatch(/choices\[1\] \(number\): non dit : « 900 »/);
    const edl = await read();
    expect(edl.output.theme).toBe("magazine@1");
    expect(edl.graphics.map((g) => [g.id, g.type === "motion" && g.content.model])).toEqual([
      ["claude-001", "ring"],
      ["claude-002", "checklist"],
    ]);
    const synced = edl.audio.flatMap((t) => t.clips.map((c) => c.syncTo));
    expect(synced).toEqual(expect.arrayContaining(["graphic:claude-001", "graphic:claude-002"]));
  });

  it("a malformed choice does not cancel the others", async () => {
    const { edlPath, read } = await planned();
    const choices = [
      { ...RING, content: { ...RING.content, percent: 650 } },
      null,
      "ring",
      { content: { model: "pie" }, wordFrom: 0, wordTo: 8 },
      { ...LIST, wordFrom: "8" },
      LIST,
      { ...UNSAID, origin: "manual" },
    ];
    const text = await call("place_motion", { edlPath, choices });
    expect(ids(await read())).toEqual(["claude-001"]);
    expect(text).toMatch(/choices\[0\] \(ring\): content\.percent/);
    expect(text).toContain("choices[1]:");
    expect(text).toContain("choices[2]:");
    expect(text).toMatch(/choices\[3\] \(pie\): .*swap.*number/);
    expect(text).toMatch(/choices\[4\] \(checklist\): wordFrom/);
    // Claude cannot pass for the user: what is not said stays refused.
    expect(text).toMatch(/choices\[6\] \(number\): non dit/);
  });

  it("the same call twice gives the same EDL, even when a choice makes room for another", async () => {
    // The ring is too close to the automatic counter; the number then takes the counter's place.
    const auto = { id: "auto-counter-001", type: "counter", from: 0, to: 65, fromFrame: 156, toFrame: 210 };
    const said = [
      ["On garde 65 % de nos clients fidèles.", 1],
      ["On a dépensé 5000 euros en trois mois.", 5],
    ] as const;
    const { edlPath, read } = await planned({ said, seconds: 14, graphics: [auto as never] });
    const args = { edlPath, choices: [RING, { ...SAID, wordFrom: 8, wordTo: 16 }] };
    const first = await call("place_motion", args);
    const edl = await read();
    expect(ids(edl)).toHaveLength(1);
    expect(await call("place_motion", args)).toBe(first);
    expect(await read()).toEqual(edl);
  });

  it("another call replaces the earlier choices, never the graphics asked for by hand", async () => {
    const { edlPath, profile, read } = await planned();
    const manual = { ...RING, origin: "manual" } as Parameters<typeof applyMotion>[2][number];
    expect(await applyMotion(edlPath, profile, [manual])).toMatchObject({ placed: 1, refused: [] });
    await call("place_motion", { edlPath, choices: [LIST] });
    expect(ids(await read())).toEqual(["manual-001", "claude-001"]);
    const text = await call("place_motion", { edlPath, choices: [SAID, RING] });
    const edl = await read();
    expect(edl.graphics.map((g) => [g.id, g.type])).toEqual([
      ["manual-001", "motion"],
      ["claude-001", "counter"],
    ]);
    expect(text).toMatch(/choices\[1\] \(ring\)/);
    await call("place_motion", { edlPath, choices: [] });
    expect(ids(await read())).toEqual(["manual-001"]);
  });

  it("keeps the theme of the edit; nothing placed leaves an edit without one as it was", async () => {
    const themed = await planned({ edit: (e) => Object.assign(e.output, { theme: "cinema@1" }) });
    await call("place_motion", { edlPath: themed.edlPath, choices: [SAID] });
    const edl = await themed.read();
    expect(edl.output.theme).toBe("cinema@1");
    expect(edl.graphics[0]).toMatchObject({ type: "counter", accent: "#F4C95D" });

    const plain = await planned();
    await call("place_motion", { edlPath: plain.edlPath, choices: [UNSAID] });
    expect((await plain.read()).output.theme).toBeUndefined();
  });

  it("says what is wrong when nothing can be placed", async () => {
    const { edlPath, profile, read } = await planned();
    const before = await read();
    // Another format: its margins and rhythm are not those of this edit.
    expect(await call("place_motion", { edlPath, choices: [RING], profile: "long" })).toMatch(/profil/);
    expect(await call("motion_brief", { edlPath, profile: "long" })).toMatch(/profil/);
    const { theme: _, ...motion } = profile.graphics.motion;
    const plain = { ...profile, graphics: { ...profile.graphics, motion } };
    const { placed, refused } = await applyMotion(edlPath, plain, [
      { ...RING, origin: "claude" } as Parameters<typeof applyMotion>[2][number],
    ]);
    expect(placed).toBe(0);
    expect(refused).toEqual([{ index: 0, reason: expect.stringMatching(/thème/) }]);
    // Without the analysis, the music would no longer go down under the voice.
    const alone = join(await mkdtemp(join(tmpdir(), "ck-motion-")), "edit.edl.json");
    await writeFile(alone, JSON.stringify(before));
    expect(await call("place_motion", { edlPath: alone, choices: [RING] })).toContain("edit.analysis.json");
    expect(JSON.parse(await readFile(alone, "utf8"))).toEqual(before);
  });

  it("an edit without speech: a brief that says so", async () => {
    const { edlPath } = await planned({ said: [], seconds: 5 });
    expect(await call("motion_brief", { edlPath })).toMatch(/no spoken word/i);
  });

  it("make_shorts with render: false stops at the EDLs and says which files it wrote", async () => {
    const said = SPOKEN.map(([t], k) => [t, 1 + 3 * k] as const);
    const { analysis } = await planned({ said, seconds: 30 });
    analysis.sources = {
      s: {
        path: "/rush/s.mp4",
        durationS: 30,
        hasVideo: true,
        hasAudio: true,
        width: 1080,
        height: 1920,
        fps: 30,
      },
    };
    analyzeSources.mockResolvedValue(analysis);
    const outDir = await mkdtemp(join(tmpdir(), "ck-shorts-"));
    const text = await call("make_shorts", {
      inputs: ["/rush/s.mp4"],
      outDir,
      count: 1,
      minS: 5,
      maxS: 28,
      render: false,
    });
    const files = (await readdir(outDir, { recursive: true })).map(String);
    expect(files.filter((f) => f.endsWith(".mp4"))).toEqual([]);
    const edlPath = join(outDir, "short-01", "edit.edl.json");
    expect(existsSync(edlPath)).toBe(true);
    expect(text).toContain(edlPath);
    expect(text).toContain(join(outDir, "shorts.md"));
    expect(text).not.toMatch(/undefined|quality/);
    expect(await readFile(join(outDir, "shorts.md"), "utf8")).toContain("edit.edl.json");
    // Ready for the two other tools.
    expect(await call("motion_brief", { edlPath })).toContain("0:");
    const before = await readFile(edlPath, "utf8");
    expect(before).toContain('"auto-');
    await call("place_motion", { edlPath, choices: [] });
    expect(await readFile(edlPath, "utf8")).toBe(before);
  });
});

describe("MCP server confined to a workspace (shared service)", () => {
  const client = new Client({ name: "cutkiller-test", version: "0.0.0" });
  let workspace = "";
  let outside = "";

  beforeAll(async () => {
    workspace = await mkdtemp(join(tmpdir(), "ck-ws-"));
    outside = await mkdtemp(join(tmpdir(), "ck-outside-"));
    await writeFile(join(outside, "secret.json"), '{"token":"do-not-leak"}\n');
    await client.connect(
      new StdioClientTransport({
        command: TSX,
        args: [MAIN, "mcp"],
        cwd: ROOT,
        stderr: "ignore",
        env: { ...process.env, CUTKILLER_WORKSPACE: workspace } as Record<string, string>,
      }),
    );
  }, 60_000);
  afterAll(async () => {
    await client.close();
  });

  it("refuses to read or write outside the workspace, and never returns a non-EDL file", async () => {
    const read = await client.callTool({
      name: "read_edl",
      arguments: { edlPath: join(outside, "secret.json") },
    });
    expect((read as TextResult).isError).toBe(true);
    expect(textOf(read)).not.toContain("do-not-leak");
    // Inside the workspace too: a file that is not an EDL is not echoed back.
    await writeFile(join(workspace, "notes.json"), '{"token":"do-not-leak"}\n');
    const inside = await client.callTool({
      name: "read_edl",
      arguments: { edlPath: join(workspace, "notes.json") },
    });
    expect(textOf(inside)).not.toContain("do-not-leak");
    // Escaping through ".." is resolved before the check.
    const dotdot = await client.callTool({
      name: "read_edl",
      arguments: { edlPath: join(workspace, "..", outside.split("/").pop() as string, "secret.json") },
    });
    expect(textOf(dotdot)).not.toContain("do-not-leak");
    const write = await client.callTool({
      name: "write_edl",
      arguments: { edlPath: join(outside, "planted.json"), edl: {} },
    });
    expect((write as TextResult).isError).toBe(true);
    expect(existsSync(join(outside, "planted.json"))).toBe(false);
  });

  it("the animation tools stay in the workspace too", async () => {
    const { edlPath, read } = await planned({ dir: outside });
    const before = await read();
    for (const [name, more] of [
      ["motion_brief", {}],
      ["place_motion", { choices: [RING] }],
    ] as const) {
      const r = await client.callTool({ name, arguments: { edlPath, ...more } });
      expect((r as TextResult).isError).toBe(true);
      expect(textOf(r)).toMatch(/CUTKILLER_WORKSPACE/);
      expect(textOf(r)).not.toContain("clients");
    }
    expect(await read()).toEqual(before);
    // Nor through a link to the analysis of someone else.
    const inside = await planned({ dir: workspace });
    const { rm, symlink } = await import("node:fs/promises");
    await rm(join(workspace, "edit.analysis.json"));
    await symlink(join(outside, "edit.analysis.json"), join(workspace, "edit.analysis.json"));
    const r = await client.callTool({ name: "motion_brief", arguments: { edlPath: inside.edlPath } });
    expect(textOf(r)).toMatch(/CUTKILLER_WORKSPACE/);
  });
});
