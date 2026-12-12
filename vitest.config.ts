import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    // headless-gl before canvas (see packages/render/src/preload.ts).
    setupFiles: ["packages/render/src/preload.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    // Existing assertions read French messages; English output has its own tests.
    // No network from the tests: keyword pictures (`graphics.images`) are tested with fakes.
    env: { CUTKILLER_LANG: "fr", CUTKILLER_NO_IMAGES: "1" },
  },
});
