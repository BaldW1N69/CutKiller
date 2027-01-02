import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/** The command line, run as a person would. The long edits are one file each: Vitest spreads files over the cores. */
const MAIN = resolve(import.meta.dirname, "../src/main.ts");
export const cli = (...args: string[]) =>
  spawnSync("npx", ["tsx", MAIN, ...args], {
    encoding: "utf8",
    cwd: resolve(import.meta.dirname, "../../.."),
  });
