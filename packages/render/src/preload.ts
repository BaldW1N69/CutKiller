import { createRequire } from "node:module";

/*
 * Loads headless-gl (optional) before anything loads canvas. On Linux, canvas's
 * prebuilt binary ships an older libstdc++; once it is in the process, gl's binary
 * cannot load. Loaded first, the system libstdc++ (newer, compatible with both)
 * wins. Import this module before any other in an entry point.
 */
// A Windows laptop draws with the chip of its screen, the slow one, unless NVIDIA's driver reads this in the
// program that draws, or in the one that started it. It changes nothing elsewhere.
if (process.platform === "win32") process.env.SHIM_MCCOMPAT ??= "0x800000001";
try {
  createRequire(import.meta.url)("gl");
} catch {
  // Not installed or not loadable: shader transitions fall back to a cross-dissolve.
}
