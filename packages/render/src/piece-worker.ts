/** Draws pieces of an edit for pieces.ts, one after the other, until its parent is done or gone. */
import "./preload";
import { PresetRegistry } from "@cutkiller/style";
import { EncoderError } from "./encoder";
import type { PieceAnswer, PieceAsk, PieceSetup } from "./pieces";
import { renderVideo } from "./video";

const say = (m: PieceAnswer) => process.send?.(m);
let setup: PieceSetup | undefined;
const registry = new PresetRegistry();

process.on("disconnect", () => process.exit(1));
process.on("message", async (m: PieceSetup | PieceAsk) => {
  if ("edl" in m) {
    setup = m;
    for (const p of m.presets) registry.add(p);
    return;
  }
  if (!setup) return;
  const { edl, baseDir, looks, threads, encoder } = setup;
  try {
    const at = (n: number) => say({ at: n });
    const part = { from: m.from, to: m.to, threads, encoder };
    say({ done: await renderVideo(edl, baseDir, undefined, m.path, registry, at, new Map(looks), part) });
  } catch (e) {
    say({ error: (e as Error).message, encoder: e instanceof EncoderError });
  }
});
