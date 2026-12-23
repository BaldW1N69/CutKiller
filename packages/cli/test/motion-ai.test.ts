import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StyleProfile } from "@cutkiller/core";
import type { ClaudeLike } from "@cutkiller/editorial";
import { applyLooks, loadProfile, PresetRegistry } from "@cutkiller/style";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Talk, talk } from "../../motion/test/speech";
import { directMotion, readEdl } from "../src/pipeline";

const SPOKEN: Talk["said"] = [
  ["On garde 65 % de nos clients fidèles.", 1],
  ["On a dépensé 5000 euros en trois mois.", 12],
];
const RING = { content: { model: "ring", percent: 65, label: "clients fidèles" }, wordFrom: 0, wordTo: 8 };
const UNSAID = { content: { model: "number", value: 900, suffix: " €" }, wordFrom: 8, wordTo: 16 };

/** A planned edit on disk, its analysis next to it, and a fake client that answers `choices`. */
async function setup(choices: unknown[] | Error, said = SPOKEN, seconds = 26, look?: string) {
  const profile = await loadProfile("short");
  const { edl, analysis } = talk(profile, { said, seconds, face: "none" });
  for (const [id, x] of Object.entries(edl.sources))
    analysis.sources[id] = { path: x.path, durationS: x.durationS ?? 1, hasVideo: true, hasAudio: true };
  const edlPath = join(await mkdtemp(join(tmpdir(), "ck-ai-")), "edit.edl.json");
  const before = JSON.stringify(edl);
  await writeFile(edlPath, before);
  await writeFile(edlPath.replace(".edl.json", ".analysis.json"), JSON.stringify(analysis));
  const planned = await readEdl(edlPath);
  const create = vi.fn(async (_: { messages: { content: string }[] }) => {
    if (choices instanceof Error) throw choices;
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ choices, look }) }] };
  });
  const client = { beta: { messages: { create } } } as unknown as ClaudeLike;
  const logs: string[] = [];
  const run = (p: StyleProfile = profile) =>
    directMotion(edlPath, p, planned, { client, log: (m) => logs.push(m) });
  const file = () => readFile(edlPath, "utf8");
  return { run, create, logs, before, planned, file, profile };
}

describe("an edit with --ai", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("places Claude's choices, after one call that does not offer lottie", async () => {
    const t = await setup([RING, UNSAID]);
    const edl = await t.run();
    expect(edl.graphics.map((g) => g.id)).toEqual(["claude-001"]);
    expect(JSON.parse(await t.file()).graphics).toHaveLength(1);
    expect(t.create).toHaveBeenCalledTimes(1);
    const content = t.create.mock.calls[0]?.[0].messages[0]?.content as string;
    expect(content).toContain("0:On 1:garde");
    expect(content).not.toContain("lottie");
    expect(t.logs.join("\n")).toContain("900");
  });

  it.each([
    ["the call fails", new Error("boom")],
    ["nothing is chosen", []],
    ["nothing chosen can be placed", [UNSAID]],
  ])("%s: the edit of the rules is left as it is", async (_, choices) => {
    const t = await setup(choices);
    expect(await t.run()).toBe(t.planned);
    expect(await t.file()).toBe(t.before);
    expect(t.logs.length).toBeGreaterThan(0);
  });

  it("takes the look Claude picks, captions included, even without any animation", async () => {
    const t = await setup([], SPOKEN, 26, "modern");
    const edl = await t.run();
    expect(edl.output.theme).toBe("modern@1");
    expect(edl.captions[0]?.style).toBe("look-modern@1.0.0");
    expect(t.create.mock.calls[0]?.[0].messages[0]?.content).toContain("editorial: story, interview");
  });

  it("a look forced with --look stays, whatever Claude picks", async () => {
    const t = await setup([RING], SPOKEN, 26, "modern");
    const forced = applyLooks(t.profile, await PresetRegistry.load(), "classic");
    const edl = await t.run(forced);
    expect(edl.output.theme).not.toBe("modern@1");
    expect(edl.captions[0]?.style).not.toBe("look-modern@1.0.0");
  });

  it("no call with --no-motion, without a theme, or without speech", async () => {
    const t = await setup([RING]);
    const { theme: _, ...motion } = t.profile.graphics.motion;
    expect(await t.run({ ...t.profile, graphics: { ...t.profile.graphics, motion } })).toBe(t.planned);
    const silent = await setup([RING], []);
    expect(await silent.run()).toBe(silent.planned);
    vi.stubEnv("CUTKILLER_NO_MOTION", "1");
    expect(await t.run()).toBe(t.planned);
    expect(t.create).not.toHaveBeenCalled();
    expect(silent.create).not.toHaveBeenCalled();
  });

  it("a long edit: the cut brief is sent as it is, and the log says so", async () => {
    const said = Array.from({ length: 420 }, (_, k) => [SPOKEN[0]?.[0] as string, 3 * k] as const);
    const t = await setup([], said, 1300);
    await t.run();
    expect(t.create.mock.calls[0]?.[0].messages[0]?.content).toContain("[Cut here:");
    expect(t.logs.join("\n")).toMatch(/first words|premiers mots/);
  });
});
