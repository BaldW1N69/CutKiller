/**
 * Draws the pictures of an animation in a thread of its own, which `lottie.ts` can stop: in the
 * main one, a file made to be endless would block everything. Plain JavaScript, so that the
 * thread starts without the TypeScript loader.
 */
import { parentPort, workerData } from "node:worker_threads";
import { DotLottie } from "@lottiefiles/dotlottie-web";

const { wasm, data, uses } = workerData;
DotLottie.setWasmUrl(wasm);
const surface = { width: 1, height: 1 };
const player = new DotLottie({ canvas: surface, autoplay: false, useFrameInterpolation: true });
await new Promise((done, fail) => {
  player.addEventListener("ready", done);
  player.addEventListener("loadError", (e) => fail(e.error));
});
// The time allowed runs from here: nothing of the file has been read yet.
parentPort.postMessage("ready");
for (const { w, h, pictures } of uses) {
  parentPort.postMessage("opening");
  Object.assign(surface, { width: w, height: h });
  player.load({ data, autoplay: false, useFrameInterpolation: true });
  if (!player.isLoaded) throw new Error("not loaded");
  for (const frame of pictures) {
    parentPort.postMessage("picture");
    player.setFrame(frame);
  }
}
parentPort.postMessage("drawn");
