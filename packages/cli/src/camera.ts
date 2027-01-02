/** `cutkiller camera shot.mp4 --move parallax`: the camera of a still shot, or of a photo, set in motion. */
import { mkdir } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { CAMERA_MOVES, type CameraMade, type CameraMove, moveCamera } from "@cutkiller/analyze";
import { tr } from "@cutkiller/core";
import { confinePath, probeSource } from "@cutkiller/media";

/** Faster than this by itself, a shot needs no other camera (picture widths per second). */
const MOVES_ALREADY = 0.04;

/** What to know before using it, in words. */
export function cautions(made: CameraMade): string[] {
  const said: string[] = [];
  if (made.moving > MOVES_ALREADY)
    said.push(
      tr(
        "this shot already moves: two cameras at once are seen, prefer it as filmed",
        "ce plan bouge déjà : deux caméras à la fois, ça se voit ; mieux vaut le garder tel que filmé",
      ),
    );
  if (made.amount < made.asked * 0.99)
    said.push(
      tr(
        `the move was brought down to ${Math.round((made.amount / made.asked) * 100)} %: more would show the edges or a soft picture`,
        `mouvement ramené à ${Math.round((made.amount / made.asked) * 100)} % : plus fort, on verrait les bords ou une image molle`,
      ),
    );
  if (made.enlarged > 1.2)
    said.push(
      tr(
        `picture enlarged ×${made.enlarged}: a larger source would be sharper`,
        `image agrandie ×${made.enlarged} : une source plus grande serait plus nette`,
      ),
    );
  return said;
}

/** « 1920x1080 », as asked. */
export function sizeOf(asked: string): [number, number] {
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(asked);
  if (!m) throw new Error(tr("--size is written 1920x1080", "--size s'écrit 1920x1080"));
  return [Math.round(Number(m[1]) / 2) * 2, Math.round(Number(m[2]) / 2) * 2];
}

export async function cameraText(
  file: string,
  ask: {
    move?: string | undefined;
    amount?: string | undefined;
    at?: string | undefined;
    duration?: string | undefined;
    size?: string | undefined;
    out?: string | undefined;
  },
): Promise<string> {
  const move = (ask.move ?? "parallax") as CameraMove;
  if (!CAMERA_MOVES.includes(move))
    throw new Error(tr(`--move: ${CAMERA_MOVES.join(", ")}`, `--move : ${CAMERA_MOVES.join(", ")}`));
  const number = (name: "amount" | "at" | "duration", least: number, most: number) => {
    if (ask[name] === undefined) return undefined;
    const v = Number(ask[name]);
    if (!(v >= least && v <= most))
      throw new Error(tr(`--${name}: from ${least} to ${most}`, `--${name} : de ${least} à ${most}`));
    return v;
  };
  const amount = number("amount", 0.1, 2) ?? 1;
  const path = confinePath(file);
  const { hasVideo, fps, durationS, still } = await probeSource(path);
  if (!hasVideo) throw new Error(tr("no picture in this file", "aucune image dans ce fichier"));
  const at = still ? 0 : (number("at", 0, Math.max(0, durationS - 0.5)) ?? 0);
  const seconds = Math.min(number("duration", 0.5, 30) ?? 4, still ? 30 : durationS - at);
  const out = resolve(ask.out ?? `${basename(file, extname(file))}-${move}.mp4`);
  if (out === path)
    throw new Error(tr("the shot itself is never written over", "le plan d'origine n'est jamais remplacé"));
  await mkdir(dirname(out), { recursive: true });
  const made = await moveCamera({
    path,
    out,
    move,
    photo: still === true,
    in: at,
    seconds,
    fps: still ? 25 : Math.min(60, fps ?? 25),
    ...(ask.size ? { size: sizeOf(ask.size) } : {}),
    amount,
  });
  return [out, ...cautions(made)].join("\n");
}
