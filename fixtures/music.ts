import { ffmpeg } from "@cutkiller/media";

export interface TrackPart {
  beats: number;
  gain: number;
  bass: boolean;
  hats: boolean;
}

/**
 * A synthetic song (44.1 kHz WAV): a kick on every beat, lower on the first of
 * each four, plus a held bass note and off-beat hi-hats where asked.
 */
export async function writeTrack(path: string, parts: readonly TrackPart[], bpm: number): Promise<void> {
  const beat = 60 / bpm;
  let first = 0;
  const inputs: string[] = [];
  for (const part of parts) {
    const at = `mod(t,${beat})`;
    const kick = `sin(2*PI*if(mod(floor(t/${beat})+${first},4),70,45)*${at})*exp(-${at}*18)`;
    // The click gives the kick its attack: beat trackers would lock on the hi-hats without it.
    const click = `sin(2*PI*1500*${at})*exp(-${at}*90)`;
    const voices = [`0.6*${kick}`, `0.3*${click}`];
    if (part.bass) voices.push("0.2*sin(2*PI*110*t)");
    if (part.hats) voices.push(`0.08*(random(0)*2-1)*exp(-mod(t+${beat / 2},${beat})*90)`);
    const expr = `${part.gain}*(${voices.join("+")})`;
    inputs.push("-f", "lavfi", "-i", `aevalsrc='${expr}':s=44100:d=${part.beats * beat}`);
    first += part.beats;
  }
  const chain = `${parts.map((_, i) => `[${i}:a]`).join("")}concat=n=${parts.length}:v=0:a=1[a]`;
  await ffmpeg(["-v", "error", ...inputs, "-filter_complex", chain, "-map", "[a]", "-y", path]);
}
