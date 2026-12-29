import { defineConfig } from "vitest/config";
import { fontEnv, mustStartAgain } from "./packages/render/src/windows-fonts";

// Read by the test processes, which start after this.
if (mustStartAgain()) Object.assign(process.env, fontEnv());

export default defineConfig({
  test: {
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
