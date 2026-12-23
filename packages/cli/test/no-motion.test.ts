import {
  type Analysis,
  type Illustration,
  localizeProfile,
  runPasses,
  type StyleProfile,
} from "@cutkiller/core";
import { assembleEdl } from "@cutkiller/cut";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { PASSES } from "../src/pipeline";

/**
 * Whole edits planned without the animations (`graphics.motion`, its placement and its theme): the
 * snapshots were taken from `main` before it had them (dff2d65), `output.language` aside.
 * `--no-motion` must still give them.
 */
const FR = [
  "Aujourd'hui je vous montre comment on a fait grandir notre atelier.",
  "On est passés de 20 à 65 % de clients fidèles.",
  "D'abord filmer, ensuite monter, enfin publier.",
  "Ce n'est pas une voiture plus rapide, c'est un bateau.",
  "On a dépensé 5000 euros en trois mois.",
  "La navette décolle dans 40 minutes, la navette est prête.",
  "C'est la chose la plus importante de toute ma vie.",
  "Le résultat est absolument incroyable pour nous.",
];
const EN = [
  "You're now less than a month away from this launch.",
  "Quantum computers are not faster cars. They're boats.",
  "I came home in July of 2011 after 8.5 years.",
  "We raised 5 million dollars for the shuttle.",
  "It's been a long road for all of us.",
  "The shuttle is ready and 80 percent of people love it.",
  "We're beyond excited about this.",
  "First you film, then you edit, finally you publish.",
];
const TITLES = [
  "You're now less than a month away from this launch.",
  "So I was thinking about that with them and then we went over there again to see it.",
  "And there it was in front of us and nobody really knew what to do with it.",
  "It's been a long road.",
  "So they came with us and we talked about it for a while before going back there.",
  "And then I asked them what they would do if they were in the same place as me.",
  "We're beyond excited.",
];

function talk(lines: readonly string[], language: string, wide: boolean): Analysis {
  let t = 0.5;
  const words = lines.flatMap((l) => {
    const said = l.split(" ").map((text, k) => ({
      text,
      start: t + k * 0.28,
      end: t + k * 0.28 + 0.22,
      timing: "forced" as const,
      prob: 0.98,
    }));
    t += said.length * 0.28 + (wide ? 3 : 1);
    return said;
  });
  const durationS = Math.ceil(t);
  const [width, height] = wide ? [1920, 1080] : [1080, 1920];
  const source = { path: "/rush/s.mp4", durationS, hasVideo: true, hasAudio: true, width, height, fps: 30 };
  const face = {
    x: 0.35,
    y: 0.2,
    w: 0.3,
    h: 0.25,
    score: 0.9,
    rgb: [0.7, 0.5, 0.4] as [number, number, number],
  };
  return {
    sources: { s: source },
    transcripts: { s: { language, model: "test", durationS, words } },
    subjects: {
      s: {
        width,
        height,
        sampleFps: 2,
        samples: Array.from({ length: durationS * 2 }, (_, k) => ({
          t: k / 2,
          faces: [face],
          rgb: [0.4, 0.4, 0.4] as [number, number, number],
        })),
      },
    },
  };
}

const illustrations = (term: string): Illustration[] => [
  {
    term,
    file: "illustrations/01.mp4",
    credit: "NASA",
    topic: 3,
    video: { in: 1, out: 6, durationS: 9, width: 1920, height: 1080, fps: 30 },
  },
  { term, file: "illustrations/02.jpg", credit: "NASA", topic: 3 },
];

const plain = (p: StyleProfile): StyleProfile => ({
  ...p,
  graphics: { ...p.graphics, motion: { auto: false, maxPerMin: 4, minSpacingS: 6 } },
});

describe("an edit without animations", () => {
  for (const [name, analysis, pictures] of [
    ["short", talk(FR, "fr", false), illustrations("navette")],
    ["long", talk(EN, "en", true), illustrations("shuttle")],
    ["long without pictures", talk(TITLES, "en", true), []],
    ["cinematic", talk(EN, "en", true), []],
    ["short without speech", { sources: talk(FR, "fr", false).sources }, illustrations("navette")],
  ] as const)
    it(`${name}: the same as before, with --no-motion or without graphics.motion`, async () => {
      const profile = await loadProfile(name.split(" ")[0] as string);
      const presets = await PresetRegistry.load();
      const plan = (p: StyleProfile, noMotion?: boolean) => {
        const off = noMotion ? { noMotion } : {};
        const spoken = "transcripts" in analysis ? analysis.transcripts?.s?.language : undefined;
        const local = localizeProfile(p, spoken);
        const edl = assembleEdl(analysis, local, {
          edlDir: "/rush",
          ...(spoken && { language: spoken }),
          ...off,
        });
        const context = { analysis, profile: local, presets, illustrations: pictures, ...off };
        const { version: _, ...rest } = runPasses(edl, PASSES, context).edl;
        return rest;
      };
      const before = plan(plain(profile));
      expect(JSON.stringify(before, null, 1)).toMatchSnapshot();
      expect(plan(profile, true)).toEqual(before);
    });
});
