import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { fontEnv, mustStartAgain } from "./packages/render/src/windows-fonts";

// Read by the test processes, which start after this.
if (mustStartAgain()) Object.assign(process.env, fontEnv());

/**
 * The longest files, to start first. On a machine that has never run them Vitest starts with the
 * biggest files, and these are short to read but long to run: they came last, alone on the machine.
 */
const LONGEST =
  /\/(cli-(english|speech|rushes)|studio|montage|piece-cache|motion-(small|small-more|horizontal|vertical))\.test\.ts$/;

class LongestFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    const long = (f: TestSpecification) => Number(LONGEST.test(f.moduleId));
    return (await super.sort(files)).sort((a, b) => long(b) - long(a));
  }
}

export default defineConfig({
  test: {
    sequence: { sequencer: LongestFirst },
    include: ["packages/*/test/**/*.test.ts"],
    globalSetup: ["vitest.tmp.ts"],
    // headless-gl before canvas (see packages/render/src/preload.ts).
    setupFiles: ["packages/render/src/preload.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    // Existing assertions read French messages; English output has its own tests.
    // No network from the tests: keyword pictures (`graphics.images`) are tested with fakes.
    // Nor pieces drawn by an earlier run, which would hide what changed since.
    env: { CUTKILLER_LANG: "fr", CUTKILLER_NO_IMAGES: "1", CUTKILLER_NO_PIECE_CACHE: "1" },
  },
});
