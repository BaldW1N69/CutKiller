/**
 * Draws a few pictures of an animation in a thread of its own, which `lottie.ts` can stop: in
 * the main one, a file made to be endless would block everything. Plain JavaScript, so that
 * the thread starts without the TypeScript loader.
 */
import { parentPort, workerData } from "node:worker_threads";
import { DotLottie } from "@lottiefiles/dotlottie-web";

const { wasm, data, width, height, pictures } = workerData;
DotLottie.setWasmUrl(wasm);
const player = new DotLottie({ canvas: { width, height }, autoplay: false, useFrameInterpolation: true });
await new Promise((done, fail) => {
  player.addEventListener("ready", done);
  player.addEventListener("loadError", (e) => fail(e.error));
});
// The time allowed runs from here: nothing of the file has been read yet.
parentPort.postMessage("ready");
player.load({ data, autoplay: false, useFrameInterpolation: true });
if (!player.isLoaded) throw new Error("not loaded");
const last = Math.max(0, player.totalFrames - 1);
for (let i = 0; i < pictures; i++) player.setFrame((last * i) / (pictures - 1));
parentPort.postMessage("drawn");
